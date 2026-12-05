const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');

const testDatabase = process.env.MEDIVAULT_TEST_DATABASE_URL;
assert.ok(testDatabase, 'Set MEDIVAULT_TEST_DATABASE_URL to a disposable PostgreSQL database with pgvector.');
process.env.DATABASE_URL = testDatabase;
process.env.GROQ_API_KEY = 'test-only';
process.env.GEMINI_API_KEY = '';
process.env.OPENAI_API_KEY = '';
process.env.PORT = '0';

const db = require('../../db');
const queries = require('../../db/queries');
const { runMigrations } = require('../../db/initDb');
const { startServer } = require('../../server');
const { indexReport } = require('../../services/ragIngestionService');
const { getJwtSecret } = require('../../services/authService');
const jwt = require('jsonwebtoken');

test('family vault roles, ownership transfer, clinician scopes, and access history enforce the active vault', { timeout: 30000 }, async t => {
  const accountIds = [];
  let server;
  try {
    await runMigrations();
    server = await startServer();
    if (!server.listening) await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    const realFetch = global.fetch;

    async function account(name) {
      const email = randomUUID() + '@example.invalid';
      const profile = await queries.findOrCreateVerifiedEmailUser({ email, name });
      accountIds.push(profile.id);
      const jti = randomUUID();
      await queries.createSession(jti, profile.id, Date.now() + 3600000);
      return { ...profile, token: jwt.sign({ sub: profile.id, authVersion: 2 }, getJwtSecret(), { jwtid: jti, expiresIn: '1h' }) };
    }

    async function call(actor, path, method = 'GET', body, vaultId) {
      const headers = { Authorization: 'Bearer ' + actor.token, 'Content-Type': 'application/json' };
      if (vaultId) headers['X-Vault-Id'] = vaultId;
      const response = await realFetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    }

    async function familyInvite(owner, familyId, recipient, role) {
      const response = await call(owner, '/vaults/' + familyId + '/invitations', 'POST', { email: recipient.email, role });
      assert.equal(response.status, 201, JSON.stringify(response.body));
      return response.body.invitation.id;
    }

    const owner = await account('Family owner');
    const other = await account('Other vault owner');
    const caregiver = await account('Caregiver');
    const clinician = await account('Clinician');
    const manager = await account('Manager');

    const familyResponse = await call(owner, '/vaults', 'POST', { name: 'Family Record' });
    const familyId = familyResponse.body.vault.id;
    assert.equal(familyResponse.status, 201);
    const secondFamily = await call(other, '/vaults', 'POST', { name: 'Other Family' });
    const secondId = secondFamily.body.vault.id;
    assert.equal((await call(other, '/reports', 'GET', undefined, familyId)).status, 404);

    const caregiverInvite = await familyInvite(owner, familyId, caregiver, 'caregiver');
    assert.equal((await call(other, '/vaults/invitations/' + caregiverInvite, 'PUT', { accept: true })).status, 404);
    assert.equal((await call(caregiver, '/vaults/invitations/' + caregiverInvite, 'PUT', { accept: true })).status, 200);
    const declineInvite = await familyInvite(owner, familyId, other, 'caregiver');
    assert.equal((await call(other, '/vaults/invitations/' + declineInvite, 'PUT', { accept: false })).status, 200);
    assert.equal((await call(other, '/reports', 'GET', undefined, familyId)).status, 404);

    const secondInvite = await familyInvite(other, secondId, caregiver, 'caregiver');
    assert.equal((await call(caregiver, '/vaults/invitations/' + secondInvite, 'PUT', { accept: true })).status, 200);
    const caregiverVaults = (await call(caregiver, '/vaults')).body.vaults;
    assert.deepEqual(new Set(caregiverVaults.map(vault => vault.id)), new Set([caregiver.id, familyId, secondId]));

    const payload = {
      title: 'Shared fasting glucose',
      dateCollectedEpochMs: Date.UTC(2025, 0, 5),
      source: { filename: 'test.pdf', fileBase64: Buffer.from('%PDF-1.4 synthetic').toString('base64'), text: 'SYNTHETIC ALLOWED EXCERPT' },
      measurementRecords: [{ biomarkerId: 'glucose_fasting', reportedValue: '95', reportedUnit: 'mg/dL' }]
    };
    const uploaded = await call(caregiver, '/reports', 'POST', payload, familyId);
    assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
    const reportId = uploaded.body.report.id;
    const disallowed = await call(owner, '/reports', 'POST', {
      ...payload, title: 'PRIVATE OUTSIDE GRANT', dateCollectedEpochMs: Date.UTC(2025, 1, 10),
      source: { ...payload.source, text: 'PRIVATE OUTSIDE GRANT EXCERPT' }
    }, familyId);
    assert.equal(disallowed.status, 200);
    assert.deepEqual((await call(caregiver, '/reports')).body.reports, []);
    assert.deepEqual((await call(caregiver, '/reports', 'GET', undefined, secondId)).body.reports, []);
    assert.equal((await call(other, '/reports/' + reportId + '/source', 'GET', undefined, secondId)).status, 404);
    assert.equal((await call(caregiver, '/reports/' + reportId + '/source', 'GET', undefined, familyId)).status, 404);
    assert.equal((await call(caregiver, '/reports/' + reportId, 'PUT', { title: 'Unauthorized' }, familyId)).status, 404);
    assert.equal((await call(caregiver, '/reports/export', 'GET', undefined, familyId)).status, 404);
    assert.equal((await call(caregiver, '/chat/ask', 'POST', { query: 'Show glucose' }, familyId)).status, 404);

    const draftId = randomUUID();
    assert.equal((await call(caregiver, '/report-drafts/' + draftId, 'PUT', { report: payload }, familyId)).status, 200);
    assert.equal((await call(caregiver, '/report-drafts/' + draftId, 'GET', undefined, secondId)).status, 404);
    assert.equal((await call(owner, '/report-drafts/' + draftId, 'GET', undefined, familyId)).status, 404);
    assert.equal((await call(owner, '/reports/export', 'GET', undefined, familyId)).body.kind, 'family');
    assert.equal((await call(owner, '/drive/archive', 'GET', undefined, familyId)).status, 424);
    assert.equal((await call(manager, '/drive/archive', 'GET', undefined, familyId)).status, 404);

    const scopeRequest = { email: clinician.email, allowChat: true, scope: 'reports', reportIds: [reportId] };
    assert.equal((await call(other, '/care/outgoing', 'POST', scopeRequest, secondId)).status, 409);
    const offered = await call(owner, '/care/outgoing', 'POST', scopeRequest, familyId);
    assert.equal(offered.status, 201, JSON.stringify(offered.body));
    const grantId = offered.body.id;
    const incoming = '/care/incoming/' + grantId;
    const permissions = '/care/outgoing/' + grantId + '/permissions';
    assert.equal((await call(clinician, incoming, 'PUT', { accept: true })).status, 200);
    assert.deepEqual((await call(clinician, incoming + '/reports')).body.reports.map(report => report.id), [reportId]);

    await indexReport(familyId, reportId);
    await indexReport(familyId, disallowed.body.report.id);
    let prompt;
    t.mock.method(global, 'fetch', async (url, options) => {
      assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
      prompt = JSON.parse(options.body).messages[0].content;
      return Response.json({ choices: [{ message: { content: 'The shared report contains a fasting glucose reading.' } }] });
    });
    const chat = await call(clinician, incoming + '/chat', 'POST', { query: 'What was recorded?', history: [{ role: 'user', content: 'PRIVATE PREVIOUS HISTORY' }] });
    assert.equal(chat.status, 200);
    assert.ok(chat.body.citations.some(citation => citation.reportId === reportId));
    assert.ok(chat.body.citations.every(citation => citation.reportId === reportId));
    assert.match(prompt, /SYNTHETIC ALLOWED EXCERPT/);
    assert.doesNotMatch(prompt, /PRIVATE OUTSIDE GRANT|PRIVATE PREVIOUS HISTORY/);
    const structured = await call(clinician, incoming + '/chat', 'POST', { query: 'Compare fasting glucose' });
    assert.match(structured.body.answer, /fewer than two/);

    const dates = await call(owner, permissions, 'PUT', {
      allowChat: true, scope: 'dates', dateFrom: '2025-01-01', dateTo: '2025-01-31', includeFuture: false
    }, familyId);
    assert.equal(dates.status, 200, JSON.stringify(dates.body));
    const backdated = await call(owner, '/reports', 'POST', { ...payload, title: 'Later upload, earlier specimen' }, familyId);
    assert.equal(backdated.status, 200);
    assert.deepEqual((await call(clinician, incoming + '/reports')).body.reports.map(report => report.id), [reportId]);
    assert.equal((await call(owner, permissions, 'PUT', {
      allowChat: true, scope: 'dates', dateFrom: '2025-01-01', dateTo: '2025-01-31', includeFuture: true
    }, familyId)).status, 200);
    const dated = (await call(clinician, incoming + '/reports')).body.reports;
    assert.deepEqual(new Set(dated.map(report => report.id)), new Set([reportId, backdated.body.report.id]));
    await db.query("UPDATE clinician_grants SET access_ends_at = NOW() - INTERVAL '1 second' WHERE id = $1", [grantId]);
    assert.equal((await call(clinician, incoming + '/reports')).status, 404);

    const history = await call(owner, '/vaults/' + familyId + '/history');
    assert.equal(history.status, 200);
    assert.ok(history.body.events.some(event => event.action === 'clinician.chat' && event.actorId === clinician.id));
    assert.ok(history.body.events.some(event => event.action === 'report.export'));
    assert.doesNotMatch(JSON.stringify(history.body), /SYNTHETIC ALLOWED EXCERPT|What was recorded/);

    const managerInvite = await familyInvite(owner, familyId, manager, 'manager');
    assert.equal((await call(manager, '/vaults/invitations/' + managerInvite, 'PUT', { accept: true })).status, 200);
    const transfer = await familyInvite(owner, familyId, manager, 'owner');
    assert.equal((await call(manager, '/vaults/invitations/' + transfer, 'PUT', { accept: true })).status, 200);
    assert.equal((await call(manager, '/vaults')).body.vaults.find(vault => vault.id === familyId).role, 'owner');
    assert.equal((await call(owner, '/vaults')).body.vaults.find(vault => vault.id === familyId).role, 'manager');
    assert.equal((await call(owner, '/vaults/' + familyId, 'DELETE', { confirmationName: 'Family Record' })).status, 404);
    assert.equal((await call(manager, '/vaults/' + familyId, 'DELETE', { confirmationName: 'Wrong' })).status, 400);
    assert.equal((await call(manager, '/vaults/' + familyId + '/members/' + caregiver.id, 'DELETE')).status, 200);
    assert.equal((await call(caregiver, '/reports', 'GET', undefined, familyId)).status, 404);
    assert.equal((await call(caregiver, '/reports', 'GET', undefined, secondId)).status, 200);
    assert.equal((await call(manager, '/vaults/' + familyId, 'DELETE', { confirmationName: 'Family Record' })).status, 200);
    assert.equal((await queries.getReportById(reportId, familyId)), null);
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    try {
      if (accountIds.length) await db.query('DELETE FROM users WHERE id = ANY($1)', [accountIds]);
    } finally {
      await db.pool.end();
    }
  }
});
