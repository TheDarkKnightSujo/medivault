const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const testDatabase = process.env.MEDIVAULT_TEST_DATABASE_URL;
assert.ok(testDatabase, 'Set MEDIVAULT_TEST_DATABASE_URL to a disposable PostgreSQL database with pgvector.');
process.env.DATABASE_URL = testDatabase;
process.env.GROQ_API_KEY = '';
process.env.GEMINI_API_KEY = '';
process.env.OPENAI_API_KEY = '';
process.env.PORT = '0';

const db = require('../../db');
const queries = require('../../db/queries');
const { runMigrations } = require('../../db/initDb');
const { startServer } = require('../../server');
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../../services/authService');

test('review draft resumes, detects duplicates, saves corrections, and serves the same measurements to trends and chat', { timeout: 30000 }, async () => {
  const users = [];
  let server;
  try {
    await runMigrations();
    server = await startServer();
    if (!server.listening) await once(server, 'listening');
    const baseUrl = 'http://127.0.0.1:' + server.address().port + '/api';
    async function createUser() {
      const user = await queries.findOrCreateVerifiedEmailUser({ email: randomUUID() + '@example.invalid' });
      users.push(user.id);
      const jti = randomUUID();
      await queries.createSession(jti, user.id, Date.now() + 3600000);
      return jwt.sign({ sub: user.id, authVersion: 2 }, getJwtSecret(), { jwtid: jti, expiresIn: '1h' });
    }
    async function request(token, path, method = 'GET', payload) {
      const response = await fetch(baseUrl + path, {
        method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload)
      });
      return { status: response.status, body: await response.json() };
    }

    const owner = await createUser();
    const outsider = await createUser();
    const requestId = randomUUID();
    const draftPath = '/report-drafts/' + requestId;
    const source = { filename: 'panel.pdf', fileBase64: readFileSync(path.join(__dirname, '../fixtures/release/synthetic-panel.pdf')).toString('base64'), text: 'Synthetic source' };
    const oldDate = Date.UTC(2025, 0, 3);
    const report = {
      title: 'First lab panel', labName: 'Sample Lab', dateCollectedEpochMs: oldDate,
      measurementRecords: [
        { biomarkerId: 'glucose_fasting', reportedValue: '5,2', reportedUnit: 'mmol/L', referenceRangeText: '4,0–5,5' },
        { biomarkerId: 'hdl', reportedValue: '<5', reportedUnit: 'mg/dL' }
      ]
    };
    assert.equal((await request(owner, draftPath, 'PUT', { report, source })).status, 200);
    assert.equal((await request(outsider, draftPath)).status, 404);
    const reopened = await request(owner, draftPath);
    assert.equal(reopened.body.draft.source.fileBase64, source.fileBase64);
    assert.equal(reopened.body.draft.report.measurementRecords[0].reportedValue, '5,2');

    const correction = { ...report, requestId, allowDuplicate: false, source, measurementRecords: [
      { ...report.measurementRecords[0], reportedValue: '5,3' },
      report.measurementRecords[1]
    ] };
    const saved = await request(owner, '/reports', 'POST', correction);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await request(owner, draftPath)).status, 404);
    const reportId = saved.body.report.id;
    assert.equal((await request(owner, '/reports', 'POST', correction)).body.report.id, reportId);
    assert.equal(saved.body.report.rawMeasurements.glucose_fasting, 95.478);
    assert.ok(saved.body.report.measurements.some(item => item.reportedValue === '<5' && item.value === null));

    const renamedUpload = { reportImageBase64: source.fileBase64, filename: 'renamed-panel.pdf' };
    const scanned = await request(owner, '/reports/ocr-upload', 'POST', renamedUpload);
    assert.equal(scanned.body.success, true);
    assert.deepEqual(scanned.body.data.duplicates, [{
      id: reportId, title: report.title, dateCollectedEpochMs: oldDate, exact: true
    }]);
    assert.equal((await request(owner, '/reports')).body.reports.length, 1);
    const outsiderScan = await request(outsider, '/reports/ocr-upload', 'POST', renamedUpload);
    assert.equal(outsiderScan.body.success, true);
    assert.deepEqual(outsiderScan.body.data.duplicates, []);

    const exact = await request(owner, '/reports', 'POST', {
      ...correction, requestId: randomUUID(), source: { ...source, filename: renamedUpload.filename }
    });
    assert.equal(exact.status, 409);
    assert.equal(exact.body.duplicates[0].exact, true);
    const likely = await request(owner, '/reports', 'POST', { ...correction, source: undefined, requestId: randomUUID() });
    assert.equal(likely.status, 409);
    assert.equal(likely.body.duplicates[0].exact, false);
    assert.equal((await request(outsider, '/reports', 'POST', { ...correction, requestId: randomUUID() })).status, 200);

    const newDate = Date.UTC(2025, 1, 3);
    const second = await request(owner, '/reports', 'POST', {
      ...correction, title: 'Second lab panel', requestId: randomUUID(), dateCollectedEpochMs: newDate, allowDuplicate: true,
      measurementRecords: [{ biomarkerId: 'glucose_fasting', reportedValue: '100', reportedUnit: 'mg/dL' }]
    });
    assert.equal(second.status, 200);
    await request(owner, '/reports', 'POST', {
      title: 'Legacy numeric panel', dateCollectedEpochMs: oldDate - 86400000, measurements: { glucose_fasting: 92 }
    });
    const trends = await request(owner, '/trends/glucose_fasting');
    assert.deepEqual(trends.body.trendPoints.map(point => point.value), [95.478, 100]);
    assert.deepEqual((await request(owner, '/trends/hdl')).body.trendPoints, []);
    const answer = await request(owner, '/chat/ask', 'POST', { query: 'Compare my fasting glucose readings over time' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.match(answer.body.answer, /\+4\.522 mg\/dL/);
    assert.deepEqual(answer.body.citations.map(citation => citation.reportId), [reportId, second.body.report.id]);

    const earlierReading = { biomarkerId: 'glucose_fasting', reportedValue: '92', reportedUnit: 'mg/dL' };
    const edited = await request(owner, '/reports/' + reportId, 'PUT', { measurementRecords: [earlierReading] });
    assert.equal(edited.status, 200);
    assert.equal((await request(owner, '/reports/' + reportId)).body.report.rawMeasurements.glucose_fasting, 92);
    const reopenedOriginal = await request(owner, '/reports/' + reportId + '/source');
    assert.equal(reopenedOriginal.status, 200);
    assert.equal(reopenedOriginal.body.fileBase64, source.fileBase64);
    const editedLater = await request(owner, '/reports/' + second.body.report.id, 'PUT', {
      measurementRecords: [{ ...earlierReading, reportedValue: '102' }]
    });
    assert.equal(editedLater.status, 200);
    const ordered = await request(owner, '/trends/glucose_fasting');
    assert.deepEqual(ordered.body.trendPoints.map(({ dateEpochMs, value }) => [dateEpochMs, value]), [
      [oldDate, 92], [newDate, 102]
    ]);

    const expired = randomUUID();
    await request(owner, '/report-drafts/' + expired, 'PUT', { report });
    await db.query("UPDATE report_drafts SET expires_at = NOW() - INTERVAL '1 day' WHERE id = $1", [expired]);
    assert.equal((await request(owner, '/report-drafts/' + expired)).status, 404);
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    if (users.length) await db.query('DELETE FROM users WHERE id = ANY($1)', [users]);
    await db.pool.end();
  }
});
