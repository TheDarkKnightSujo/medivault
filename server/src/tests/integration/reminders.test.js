const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');

assert.ok(process.env.MEDIVAULT_TEST_DATABASE_URL, 'Use a disposable pgvector database.');
process.env.DATABASE_URL = process.env.MEDIVAULT_TEST_DATABASE_URL;
process.env.PORT = '0';
for (const key of ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'GROQ_API_KEY']) process.env[key] = '';

const db = require('../../db');
const queries = require('../../db/queries');
const { runMigrations } = require('../../db/initDb');
const { createFamilyVault, revokeMember } = require('../../db/vaultAccess');
const { getJwtSecret } = require('../../services/authService');
const { startServer } = require('../../server');

test('reminders are private to their creator and vault, with scoped links, completion and revocation', { timeout: 30000 }, async () => {
  const userIds = [];
  let server;
  try {
    await runMigrations();
    server = await startServer();
    if (!server.listening) await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api/reminders';
    async function account(name) {
      const user = await queries.findOrCreateVerifiedEmailUser({ email: randomUUID() + '@reminders.example.invalid', name });
      userIds.push(user.id);
      const jti = randomUUID();
      await queries.createSession(jti, user.id, Date.now() + 3600000);
      return { ...user, token: jwt.sign({ sub: user.id, authVersion: 2 }, getJwtSecret(), { jwtid: jti, expiresIn: '1h' }) };
    }
    async function call(actor, path = '', method = 'GET', body, vaultId) {
      const res = await fetch(base + path, {
        method,
        headers: {
          'Content-Type': 'application/json', Authorization: 'Bearer ' + actor.token,
          ...(vaultId ? { 'X-Vault-Id': vaultId } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      });
      return { status: res.status, body: await res.json() };
    }

    const owner = await account('Vault owner');
    const caregiver = await account('Caregiver');
    const family = await createFamilyVault(owner.id, 'Family follow-ups');
    await db.query("INSERT INTO vault_memberships (vault_id,user_id,role) VALUES ($1,$2,'caregiver')", [family.id, caregiver.id]);
    const own = await queries.createReport(caregiver.id, { title: 'Personal lab' });
    const report = await queries.createReport(family.id, { title: 'Family lab' }, db, owner.id);
    const date = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const input = {
      id: randomUUID(), kind: 'repeat_test', localDate: date(2), localTime: '10:15',
      timeZone: 'Asia/Kolkata', recurrence: 'once', reportId: report.id
    };
    assert.equal((await call(caregiver, '', 'POST', { ...input, reportId: own.id }, family.id)).status, 404);
    assert.equal((await call(caregiver, '', 'POST', { ...input, localDate: date(-2) }, family.id)).status, 400);
    const saved = await call(caregiver, '', 'POST', input, family.id);
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    const initial = saved.body.reminder;
    assert.equal(initial.reportTitle, 'Family lab');
    assert.equal((await call(caregiver, '', 'POST', input, family.id)).body.reminder.id, input.id);
    assert.equal((await call(caregiver, '', 'GET', undefined, family.id)).body.reminders.length, 1);
    assert.equal((await call(owner, '', 'GET', undefined, family.id)).body.reminders.length, 0);
    assert.equal((await call(caregiver)).body.reminders.length, 0);

    const opened = await call(caregiver, '/notification', 'POST', { id: input.id, revision: 1 });
    assert.deepEqual(opened.body, { id: input.id, vaultId: family.id });
    assert.equal((await call(owner, '/notification', 'POST', { id: input.id, revision: 1 })).status, 404);

    const updated = await call(caregiver, '/' + input.id, 'PUT', {
      action: 'edit', revision: 1, ...input, localDate: date(3), recurrence: 'weekly'
    }, family.id);
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.equal(updated.body.reminder.revision, 2);
    assert.equal((await call(caregiver, '/notification', 'POST', { id: input.id, revision: 1 })).status, 404);
    assert.equal((await call(caregiver, '/' + input.id, 'PUT', { action: 'cancel', revision: 1 }, family.id)).status, 409);
    const completed = await call(caregiver, '/' + input.id, 'PUT', { action: 'complete', revision: 2, occurrenceIndex: 0 }, family.id);
    assert.equal(completed.body.reminder.status, 'active');
    assert.equal(completed.body.reminder.occurrenceIndex, 1);

    const oneTimeId = randomUUID();
    const personal = await call(caregiver, '', 'POST', { ...input, id: oneTimeId, reportId: own.id });
    assert.equal(personal.status, 201);
    assert.equal((await call(caregiver, '/' + oneTimeId, 'PUT',
      { action: 'complete', revision: 1, occurrenceIndex: 0 })).body.reminder.status, 'completed');
    const cancelId = randomUUID();
    assert.equal((await call(caregiver, '', 'POST', { ...input, id: cancelId, reportId: null })).status, 201);
    assert.equal((await call(caregiver, '/' + cancelId, 'PUT', { action: 'cancel', revision: 1 })).body.reminder.status, 'cancelled');

    await queries.deleteReport(report.id, family.id);
    assert.equal((await call(caregiver, '', 'GET', undefined, family.id)).body.reminders[0].reportId, null);
    const beforeRevoke = await call(caregiver, '/device-schedule');
    assert.ok(beforeRevoke.body.notifications.length > 1);
    assert.ok(beforeRevoke.body.notifications.every(({ id, revision }) => id === input.id && revision === 3));
    assert.equal(await revokeMember(family.id, owner.id, caregiver.id), true);
    assert.equal((await call(caregiver, '/notification', 'POST', { id: input.id, revision: 3 })).status, 404);
    assert.equal((await call(caregiver, '', 'GET', undefined, family.id)).status, 404);
    assert.deepEqual((await call(caregiver, '/device-schedule')).body.notifications, []);
    await db.query("INSERT INTO vault_memberships (vault_id,user_id,role) VALUES ($1,$2,'caregiver')", [family.id, caregiver.id]);
    assert.equal((await call(caregiver, '', 'GET', undefined, family.id)).body.reminders[0].status, 'cancelled');

    await db.query('DELETE FROM users WHERE id = $1', [caregiver.id]);
    assert.equal((await db.query('SELECT id FROM follow_up_reminders WHERE user_id=$1', [caregiver.id])).rowCount, 0);
    assert.equal((await call(caregiver, '/device-schedule')).status, 401);
  } finally {
    if (server) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
    for (const userId of userIds) await db.query('DELETE FROM users WHERE id = $1', [userId]);
    await db.pool.end();
  }
});
