const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');

assert.ok(process.env.MEDIVAULT_TEST_DATABASE_URL, 'Set MEDIVAULT_TEST_DATABASE_URL to a disposable pgvector database.');
process.env.DATABASE_URL = process.env.MEDIVAULT_TEST_DATABASE_URL;
process.env.GEMINI_API_KEY = '';
process.env.OPENAI_API_KEY = '';
process.env.GROQ_API_KEY = '';
process.env.PORT = '0';

const db = require('../../db');
const queries = require('../../db/queries');
const { runMigrations } = require('../../db/initDb');
const { createFamilyVault } = require('../../db/vaultAccess');
const { getJwtSecret } = require('../../services/authService');
const { normalizeReviewedMeasurements } = require('../../services/measurementProvenance');
const { startServer } = require('../../server');

test('comparison and appointment packet apply vault scope, selection, and current permissions', { timeout: 30000 }, async () => {
  let server;
  const users = [];
  try {
    await runMigrations();
    server = await startServer();
    if (!server.listening) await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api/reports/';
    async function identity(name) {
      const user = await queries.findOrCreateVerifiedEmailUser({ name, email: randomUUID() + '@packet.example.invalid' });
      users.push(user.id);
      const jti = randomUUID();
      await queries.createSession(jti, user.id, Date.now() + 3600000);
      return { ...user, token: jwt.sign({ sub: user.id, authVersion: 2 }, getJwtSecret(), { jwtid: jti, expiresIn: '1h' }) };
    }
    async function call(user, route, body, vaultId) {
      const response = await fetch(base + route, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', Authorization: 'Bearer ' + user.token,
          ...(vaultId ? { 'X-Vault-Id': vaultId } : {})
        },
        body: JSON.stringify(body)
      });
      if (response.ok) assert.match(response.headers.get('cache-control'), /no-store/);
      return { status: response.status, body: await response.json() };
    }
    const owner = await identity('Packet owner');
    const manager = await identity('Vault manager');
    const caregiver = await identity('Vault caregiver');
    const stranger = await identity('Other vault');
    const family = await createFamilyVault(owner.id, 'Family comparison');
    await db.query("INSERT INTO vault_memberships (vault_id,user_id,role) VALUES ($1,$2,'manager'),($1,$3,'caregiver')",
      [family.id, manager.id, caregiver.id]);
    const start = Date.UTC(2026, 0, 10);
    const nextDay = Date.UTC(2026, 0, 11);
    const a = await queries.createReport(family.id, {
      title: 'Earlier', dateCollectedEpochMs: start, notes: 'Report notes', measurementRecords: normalizeReviewedMeasurements([
        { biomarkerId: 'glucose_fasting', reportedValue: '5.5', reportedUnit: 'mmol/L', referenceRangeText: '3.9–5.5' },
        { biomarkerId: 'hdl', reportedValue: '46', reportedUnit: 'mg/dL' },
        { biomarkerId: 'b12', reportedValue: '425', reportedUnit: 'pg/mL' }
      ])
    }, db, owner.id);
    const b = await queries.createReport(family.id, {
      title: 'Later', dateCollectedEpochMs: nextDay - 1, measurementRecords: normalizeReviewedMeasurements([
        { biomarkerId: 'glucose_fasting', reportedValue: '104', reportedUnit: 'mg/dL', referenceRangeText: '70–100' }
      ])
    }, db, owner.id);
    const outside = await queries.createReport(family.id, { title: 'Outside date range', dateCollectedEpochMs: nextDay }, db, owner.id);
    const noEvidenceResponse = await fetch(base.replace('/reports/', '/chat/ask'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + stranger.token },
      body: JSON.stringify({ query: 'Do any of my reports discuss an MRI?' })
    });
    assert.equal(noEvidenceResponse.status, 200);
    const noEvidence = await noEvidenceResponse.json();
    assert.match(noEvidence.answer, /could not find report evidence/);
    assert.deepEqual(noEvidence.citations, []);
    const other = await queries.createReport(stranger.id, { title: 'Private report', dateCollectedEpochMs: start });
    const pair = [a.id, b.id];
    const compare = await call(caregiver, 'compare', { reportIds: pair }, family.id);
    assert.equal(compare.status, 200, JSON.stringify(compare.body));
    const earlier = compare.body.reports.find(report => report.id === a.id);
    assert.equal(earlier.notes, undefined);
    const reading = earlier.measurements.find(measurement => measurement.biomarkerId === 'glucose_fasting');
    assert.equal(reading.reportedValue, '5.5');
    assert.equal(reading.reportedUnit, 'mmol/L');
    assert.equal(reading.referenceRangeText, '3.9–5.5');
    assert.equal(reading.normalizedUnit, 'mg/dL');
    assert.ok(earlier.measurements.some(measurement => measurement.biomarkerId === 'vitamin_b12'));
    assert.equal((await call(caregiver, 'compare', { reportIds: [a.id, a.id] }, family.id)).status, 400);
    assert.equal((await call(owner, 'compare', { reportIds: [a.id, other.id] }, family.id)).status, 404);
    assert.equal((await call(stranger, 'compare', { reportIds: pair }, family.id)).status, 404);

    const chosen = { selection: { kind: 'reports', reportIds: pair }, comparisons: [pair], includeProfile: true };
    assert.equal((await call(caregiver, 'appointment-packet', chosen, family.id)).status, 404);
    const packet = await call(manager, 'appointment-packet', chosen, family.id);
    assert.equal(packet.status, 200, JSON.stringify(packet.body));
    assert.deepEqual(packet.body.reports.map(report => report.id), [b.id, a.id]);
    assert.deepEqual(packet.body.comparisons, [pair]);
    assert.equal(packet.body.profile, null);
    assert.equal(packet.body.reports[1].notes, 'Report notes');

    const dates = { selection: { kind: 'dates', fromEpochMs: start, beforeEpochMs: nextDay }, comparisons: [pair] };
    assert.deepEqual((await call(owner, 'appointment-packet', dates, family.id)).body.reports.map(report => report.id), [b.id, a.id]);
    assert.equal((await call(owner, 'appointment-packet', { ...dates, comparisons: [[a.id, outside.id]] }, family.id)).status, 404);
    assert.equal((await call(owner, 'appointment-packet', { ...chosen, comparisons: [[a.id, other.id]] }, family.id)).status, 404);
    assert.equal((await call(owner, 'appointment-packet', {
      selection: { kind: 'reports', reportIds: [a.id, other.id] }
    }, family.id)).status, 404);
    assert.equal((await call(owner, 'appointment-packet', { ...chosen, comparisons: [pair, [...pair].reverse()] }, family.id)).status, 400);
    assert.equal((await call(owner, 'appointment-packet', {
      selection: { kind: 'dates', fromEpochMs: nextDay, beforeEpochMs: start }
    }, family.id)).status, 400);
    const profileOnly = { selection: { kind: 'reports', reportIds: [] }, includeProfile: true };
    const personal = await call(owner, 'appointment-packet', profileOnly);
    assert.deepEqual(personal.body.reports, []);
    assert.equal(personal.body.profile.name, owner.name);
    assert.equal(personal.body.profile.photoUri, undefined);

    await queries.updateReport(a.id, { notes: 'Updated before generation' }, family.id);
    const updated = await call(manager, 'appointment-packet', chosen, family.id);
    assert.equal(updated.body.reports.find(report => report.id === a.id).notes, 'Updated before generation');
    await db.query('DELETE FROM vault_memberships WHERE vault_id = $1 AND user_id = $2', [family.id, manager.id]);
    assert.equal((await call(manager, 'appointment-packet', chosen, family.id)).status, 404);
  } finally {
    if (server) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
    for (const id of users) await db.query('DELETE FROM users WHERE id = $1', [id]);
    await db.pool.end();
  }
});
