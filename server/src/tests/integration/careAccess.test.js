const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');

const testDatabase = process.env.MEDIVAULT_TEST_DATABASE_URL;
assert.ok(testDatabase, 'Set MEDIVAULT_TEST_DATABASE_URL to a disposable PostgreSQL database with pgvector.');

test('clinician access enforces invitation ownership, report scope, chat consent, and revocation', {
  timeout: 30000
}, async t => {
  process.env.DATABASE_URL = testDatabase;
  process.env.GROQ_API_KEY = 'test-only';
  process.env.GEMINI_API_KEY = '';
  process.env.OPENAI_API_KEY = '';
  process.env.PORT = '0';

  const db = require('../../db');
  const { runMigrations } = require('../../db/initDb');
  const queries = require('../../db/queries');
  const { startServer } = require('../../server');
  const { getJwtSecret } = require('../../services/authService');
  const { indexReport } = require('../../services/ragIngestionService');
  const jwt = require('jsonwebtoken');

  let server;
  const accountIds = [];
  let finishHeldAnswer;
  try {
    await runMigrations();
    server = await startServer();
    if (!server.listening) await once(server, 'listening');
    const baseUrl = 'http://127.0.0.1:' + server.address().port + '/api';
    const realFetch = global.fetch;

    async function request(path, actor, method = 'GET', body) {
      const headers = { 'Content-Type': 'application/json' };
      if (actor) headers.Authorization = 'Bearer ' + actor.token;
      const res = await realFetch(baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, data: await res.json() };
    }

    async function newAccount(label) {
      const email = label + '-' + randomUUID() + '@example.invalid';
      const account = await queries.findOrCreateVerifiedEmailUser({ email, name: label });
      accountIds.push(account.id);
      const jti = randomUUID();
      await queries.createSession(jti, account.id, Date.now() + 3_600_000);
      const token = jwt.sign({ sub: account.id, authVersion: 2 }, getJwtSecret(), { jwtid: jti, expiresIn: '1h' });
      return { ...account, token };
    }

    const patient = await newAccount('patient');
    const clinician = await newAccount('clinician');
    const stranger = await newAccount('stranger');
    await queries.updateUserProfile(patient.id, { medicalNotes: 'PRIVATE PROFILE NOTE' });
    const report = await queries.createReport(patient.id, {
      title: 'Consented patient lab report',
      measurements: { hdl: 55 },
      source: { filename: 'private.png', mimeType: 'image/png', file: Buffer.from('synthetic original'), text: 'OCR report context' }
    });
    const unrelated = await queries.createReport(stranger.id, { title: 'OTHER PATIENT REPORT', measurements: { hdl: 55 } });
    await indexReport(patient.id, report.id);
    await indexReport(stranger.id, unrelated.id);

    assert.equal((await request('/care')).status, 401);
    assert.equal((await request('/care/outgoing', patient, 'POST', { email: patient.email, allowChat: false })).status, 409);
    assert.equal((await request('/care/outgoing', patient, 'POST', { email: clinician.email })).status, 400);

    const invitation = await request('/care/outgoing', patient, 'POST', { email: clinician.email.toUpperCase(), allowChat: false });
    assert.equal(invitation.status, 201);
    const id = invitation.data.id;
    assert.equal((await request('/notifications', clinician)).data.clinicianInvitations, 1);
    assert.equal((await request('/notifications', stranger)).data.clinicianInvitations, 0);
    const incoming = '/care/incoming/' + id;
    const outgoing = '/care/outgoing/' + id;
    assert.equal((await request('/care/outgoing', patient, 'POST', { email: clinician.email, allowChat: true })).status, 409);
    assert.deepEqual((await request('/care', stranger)).data.incoming, []);
    assert.equal((await request('/care', clinician)).data.incoming[0].status, 'pending');
    assert.equal((await request(incoming + '/reports', clinician)).status, 404);
    assert.equal((await request(incoming, stranger, 'PUT', { accept: true })).status, 404);
    assert.equal((await request(incoming, clinician, 'PUT', { accept: true })).status, 200);
    assert.equal((await request('/notifications', clinician)).data.clinicianInvitations, 0);
    assert.ok((await request('/notifications', patient)).data.items.some(item => item.kind === 'clinician_accepted'));

    const shared = await request(incoming + '/reports', clinician);
    assert.equal(shared.status, 200);
    assert.deepEqual(shared.data.reports.map(item => item.id), [report.id]);
    assert.equal(shared.data.reports[0].rawMeasurements.hdl, 55);
    assert.equal(shared.data.reports[0].sourceFilename, undefined);
    assert.equal((await request(incoming + '/reports', stranger)).status, 404);
    assert.equal((await request('/reports/' + report.id + '/source', clinician)).status, 404);
    assert.equal((await request('/reports/' + report.id, clinician, 'PUT', { title: 'Unauthorized edit' })).status, 404);
    assert.equal((await request(outgoing + '/permissions', clinician, 'PUT', { allowChat: true })).status, 404);
    assert.equal((await request(outgoing, stranger, 'DELETE')).status, 404);
    assert.equal((await request(incoming + '/chat', clinician, 'POST', { query: 'What was HDL?' })).status, 404);

    let providerPayload;
    let onHeldRequest;
    t.mock.method(global, 'fetch', async (url, options) => {
      assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
      providerPayload = JSON.parse(options.body);
      if (onHeldRequest) {
        await new Promise(resolve => {
          finishHeldAnswer = resolve;
          onHeldRequest();
        });
      }
      return Response.json({ choices: [{ message: { content: 'The shared report recorded an HDL of 55 mg/dL.' } }] });
    });
    assert.equal((await request(outgoing + '/permissions', patient, 'PUT', { allowChat: true })).status, 200);
    const answer = await request(incoming + '/chat', clinician, 'POST', { query: 'What was HDL?' });
    assert.equal(answer.status, 200);
    assert.ok(answer.data.citations.some(citation => citation.reportId === report.id));
    const feedback = { receipt: answer.data.replyReceipt, reply: answer.data.answer, reason: 'incorrect' };
    assert.equal((await request('/chat/reports', stranger, 'POST', feedback)).status, 400);
    assert.equal((await request('/chat/reports', clinician, 'POST', { ...feedback, reply: 'Replaced answer' })).status, 400);
    assert.equal((await request('/chat/reports', clinician, 'POST', feedback)).status, 200);
    assert.equal((await request('/chat/reports', clinician, 'POST', feedback)).status, 200);
    const { rows: reports } = await db.query('SELECT reply, reason FROM chat_reply_reports WHERE id = $1', [feedback.receipt.split('.')[0]]);
    assert.deepEqual(reports, [{ reply: feedback.reply, reason: 'incorrect' }]);
    const notices = (await request('/notifications', clinician)).data.items;
    const reply = notices.find(item => item.kind === 'clinician_chat_reply');
    assert.equal(reply.unread, true);
    assert.doesNotMatch(JSON.stringify(notices), /55 mg\/dL|OCR report context/);
    await request('/notifications/read', stranger, 'POST', { id: reply.id });
    assert.equal((await request('/notifications', clinician)).data.items.find(item => item.id === reply.id).unread, true);
    await request('/notifications/read', clinician, 'POST', { id: reply.id });
    assert.equal((await request('/notifications', clinician)).data.items.find(item => item.id === reply.id).unread, false);
    const prompt = providerPayload.messages[0].content;
    assert.match(prompt, /OCR report context/);
    assert.doesNotMatch(prompt, /PRIVATE PROFILE NOTE|OTHER PATIENT REPORT/);

    assert.equal((await request(outgoing + '/permissions', patient, 'PUT', { allowChat: false })).status, 200);
    assert.equal((await request(incoming + '/chat', clinician, 'POST', { query: 'What was HDL?' })).status, 404);
    assert.equal((await request(incoming + '/reports', clinician)).status, 200);
    assert.equal((await request(outgoing + '/permissions', patient, 'PUT', { allowChat: true })).status, 200);

    const held = new Promise(resolve => { onHeldRequest = resolve; });
    const inFlight = request(incoming + '/chat', clinician, 'POST', { query: 'What was HDL?' });
    await held;
    try {
      assert.equal((await request(outgoing, patient, 'DELETE')).status, 200);
    } finally {
      finishHeldAnswer();
    }
    assert.equal((await inFlight).status, 404);
    assert.equal((await request(incoming + '/reports', clinician)).status, 404);
    assert.equal((await request(incoming, clinician, 'PUT', { accept: true })).status, 404);
    assert.deepEqual((await request('/care', clinician)).data.incoming, []);

    const reinvite = await request('/care/outgoing', patient, 'POST', { email: clinician.email, allowChat: false });
    assert.equal(reinvite.status, 201);
    assert.notEqual(reinvite.data.id, id);
    await db.query("UPDATE clinician_grants SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [reinvite.data.id]);
    assert.equal((await request('/care', patient)).data.outgoing[0].status, 'expired');
    assert.equal((await request('/care/incoming/' + reinvite.data.id, clinician, 'PUT', { accept: true })).status, 404);
  } finally {
    finishHeldAnswer?.();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    if (accountIds.length) await db.query('DELETE FROM users WHERE id = ANY($1)', [accountIds]);
    await db.pool.end();
  }
});
