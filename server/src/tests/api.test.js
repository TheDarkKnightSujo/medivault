const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
// Keep the default suite offline even on a developer machine with real credentials.
for (const key of ['DATABASE_URL', 'GROQ_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'GMAIL_SENDER_EMAIL']) {
  process.env[key] = '';
}
process.env.NODE_ENV = 'test';

const { app } = require('../server');
const authService = require('../services/authService');
const { hashPassword, verifyPassword } = authService;
const { evaluateBiomarker, normalizeBiomarkerId } = require('../services/biomarkerEvaluator');

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}/api`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

async function apiReq(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function requestCode(email) {
  const response = await apiReq('/auth/send-email-verification', { method: 'POST', body: { email } });
  assert.equal(response.status, 200);
  assert.match(response.json.devPreviewCode, /^\d{6}$/);
  return response.json.devPreviewCode;
}

describe('Auth Service & Biomarker Evaluator Unit Tests', () => {
  it('hashes and verifies passwords with scrypt and rejects wrong passwords', () => {
    const hash = hashPassword('Sup3rSecret!');
    assert.ok(hash.includes(':'));
    assert.equal(verifyPassword('Sup3rSecret!', hash), true);
    assert.equal(verifyPassword('WrongPass!', hash), false);
    assert.equal(verifyPassword('Sup3rSecret!', 'not-a-valid-hash'), false);
  });

  it('normalizes aliases and evaluates gender-specific biomarker ranges', () => {
    assert.equal(normalizeBiomarkerId('b12'), 'vitamin_b12');
    assert.equal(normalizeBiomarkerId('SGPT'), 'alt');
    assert.equal(normalizeBiomarkerId('sgot'), 'ast');

    const hbFemale = evaluateBiomarker('hemoglobin', 12.8, false);
    const hbMale = evaluateBiomarker('hemoglobin', 12.8, true);
    assert.equal(hbFemale.status, 'OPTIMAL');
    assert.equal(hbMale.status, 'LOW');

    const altHigh = evaluateBiomarker('alt', 95, true);
    assert.equal(altHigh.status, 'CRITICAL_HIGH');
  });
});

describe('API Integration Tests (Auth, Multi-User Isolation, Reports, Trends, OCR, Drive)', () => {
  let tokenA = '';
  let tokenB = '';
  let reportAId = '';

  it('rejects unauthenticated access to protected endpoints', async () => {
    const prof = await apiReq('/profile');
    assert.equal(prof.status, 401);

    const reps = await apiReq('/reports');
    assert.equal(reps.status, 401);

    const ocr = await apiReq('/reports/ocr-scan', { method: 'POST', body: { sampleId: 'apollo_lipid_vitamin' } });
    assert.equal(ocr.status, 401);
  });

  it('signs up User A, enforces password verification on login, and rejects duplicate emails', async () => {
    const credentials = { email: 'alice@medivault.test', password: 'Password123', name: 'Alice' };
    const unverified = await apiReq('/auth/email-signup', { method: 'POST', body: credentials });
    assert.equal(unverified.status, 400);

    const code = await requestCode(credentials.email);
    const wrongCode = code === '123456' ? '654321' : '123456';
    const wrongSignup = await apiReq('/auth/email-signup', {
      method: 'POST', body: { ...credentials, code: wrongCode }
    });
    assert.equal(wrongSignup.status, 401);
    assert.equal(wrongSignup.json.token, undefined);

    const signup = await apiReq('/auth/email-signup', { method: 'POST', body: { ...credentials, code } });
    assert.equal(signup.status, 200);
    assert.ok(signup.json.token);
    tokenA = signup.json.token;

    const replay = await apiReq('/auth/email-signup', { method: 'POST', body: { ...credentials, code } });
    assert.equal(replay.status, 401);
    const newCode = await requestCode(credentials.email);
    const duplicate = await apiReq('/auth/email-signup', {
      method: 'POST', body: { ...credentials, code: newCode }
    });
    assert.equal(duplicate.status, 409);

    const wrongPass = await apiReq('/auth/email-login', {
      method: 'POST',
      body: { email: 'alice@medivault.test', password: 'WrongPassword' }
    });
    assert.equal(wrongPass.status, 401);

    const rightPass = await apiReq('/auth/email-login', {
      method: 'POST',
      body: { email: 'alice@medivault.test', password: 'Password123' }
    });
    assert.equal(rightPass.status, 200);
    assert.ok(rightPass.json.token);
    tokenA = rightPass.json.token;
  });

  it('enforces real OTP verification without 123456 bypass', async () => {
    const email = 'otpuser@medivault.test';
    const code = await requestCode(email);
    const wrongCode = code === '123456' ? '654321' : '123456';

    const badVerify = await apiReq('/auth/verify-email-code', {
      method: 'POST', body: { email, code: wrongCode }
    });
    assert.equal(badVerify.status, 400);

    const goodVerify = await apiReq('/auth/passwordless-verify', {
      method: 'POST', body: { email, code }
    });
    assert.equal(goodVerify.status, 200);
    assert.ok(goodVerify.json.token);

    // Replay of same OTP must fail
    const replay = await apiReq('/auth/passwordless-verify', {
      method: 'POST',
      body: { email, code }
    });
    assert.equal(replay.status, 401);
  });

  it('limits code requests and attempts across email case variants and auth routes', async () => {
    const email = 'limited@medivault.test';
    await requestCode(email);
    await requestCode(email);
    const latestCode = await requestCode(email);
    const excessSend = await apiReq('/auth/send-email-verification', {
      method: 'POST', body: { email: email.toUpperCase() }
    });
    assert.equal(excessSend.status, 429);

    const wrongCode = latestCode === '123456' ? '654321' : '123456';
    for (let attempt = 0; attempt < 5; attempt++) {
      const failed = await apiReq('/auth/passwordless-verify', {
        method: 'POST', body: { email, code: wrongCode }
      });
      assert.equal(failed.status, 401);
    }
    const excessAttempt = await apiReq('/auth/email-signup', {
      method: 'POST', body: { email: email.toUpperCase(), code: latestCode, password: 'Password123' }
    });
    assert.equal(excessAttempt.status, 429);
  });

  it('creates Google sessions only from verified Firebase identities', async (t) => {
    const clientProfile = { email: 'alice@medivault.test', name: 'Alice', uid: 'client-uid' };
    const noToken = await apiReq('/auth/google-login', { method: 'POST', body: clientProfile });
    assert.equal(noToken.status, 400);
    const invalid = await apiReq('/auth/google-login', { method: 'POST', body: { idToken: 'invalid-token' } });
    assert.equal(invalid.status, 401);

    const verifier = t.mock.method(authService, 'verifyFirebaseIdentity', async () => ({
      email: 'bob@medivault.test', name: 'Bob'
    }));
    const login = await apiReq('/auth/google-login', {
      method: 'POST', body: { ...clientProfile, idToken: 'firebase-id-token' }
    });
    assert.equal(verifier.mock.calls[0].arguments[0], 'firebase-id-token');
    assert.equal(login.status, 200);
    assert.equal(login.json.user.email, 'bob@medivault.test');
    tokenB = login.json.token;

    const updated = await apiReq('/profile', {
      method: 'PUT', token: tokenB, body: { email: clientProfile.email, name: 'Bob Smith' }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.profile.email, 'bob@medivault.test');
    assert.equal(updated.json.profile.name, 'Bob Smith');
  });

  it('lets a passwordless user set a password after a fresh email verification', async () => {
    const email = 'otpuser@medivault.test';
    const code = await requestCode(email);
    const result = await apiReq('/auth/email-signup', {
      method: 'POST', body: { email, code, password: 'NewPassword123' }
    });
    assert.equal(result.status, 200);
    const login = await apiReq('/auth/email-login', {
      method: 'POST', body: { email, password: 'NewPassword123' }
    });
    assert.equal(login.status, 200);
    assert.equal(login.json.user.id, result.json.user.id);
  });

  it('isolates profile, reports, and trends per user', async () => {
    // User A creates a report including legacy b12 alias
    const createdA = await apiReq('/reports', {
      method: 'POST',
      token: tokenA,
      body: {
        title: 'Alice Annual Checkup',
        labName: 'Apollo Diagnostics',
        dateCollectedEpochMs: Date.now() - 86400000,
        notes: 'Fasting sample',
        measurements: { chol_total: 220, b12: 350 }
      }
    });
    assert.equal(createdA.status, 200);
    reportAId = createdA.json.report.id;
    assert.equal(createdA.json.report.rawMeasurements.vitamin_b12, 350);

    // User B must NOT see Alice's report
    const listB = await apiReq('/reports', { token: tokenB });
    assert.equal(listB.status, 200);
    assert.equal(listB.json.reports.length, 0);

    // User B must NOT be able to edit or delete Alice's report
    const editB = await apiReq(`/reports/${reportAId}`, {
      method: 'PUT',
      token: tokenB,
      body: { title: 'Hacked' }
    });
    assert.equal(editB.status, 404);

    const delB = await apiReq(`/reports/${reportAId}`, {
      method: 'DELETE',
      token: tokenB
    });
    assert.equal(delB.status, 404);

    // Alice can update her own report and fetch trends for vitamin_b12 and b12
    const editA = await apiReq(`/reports/${reportAId}`, {
      method: 'PUT',
      token: tokenA,
      body: { title: 'Alice Updated Checkup', measurements: { chol_total: 195, vitamin_b12: 410 } }
    });
    assert.equal(editA.status, 200);
    assert.equal(editA.json.report.title, 'Alice Updated Checkup');

    const trendA = await apiReq('/trends/b12?timeframe=1y', { token: tokenA });
    assert.equal(trendA.status, 200);
    assert.equal(trendA.json.biomarkerId, 'vitamin_b12');
    assert.equal(trendA.json.trendPoints.length, 1);
    assert.equal(trendA.json.trendPoints[0].value, 410);
  });

  it('retains the original file through retries and edits, and scopes downloads to its owner', async () => {
    const requestId = '1ebff749-118a-4acf-8c80-a4d10884f710';
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/6XVKVEAAAAASUVORK5CYII=';
    const reportData = {
      requestId,
      title: 'Scanned panel',
      measurements: { hdl: 52 },
      source: { filename: 'panel.png', fileBase64: pngBase64, text: 'HDL and narrative notes' }
    };
    const created = await apiReq('/reports', { method: 'POST', token: tokenA, body: reportData });
    assert.equal(created.status, 200);
    assert.equal(created.json.report.sourceFilename, 'panel.png');
    const reportId = created.json.report.id;

    const retried = await apiReq('/reports', { method: 'POST', token: tokenA, body: reportData });
    assert.equal(retried.json.report.id, reportId);
    const edited = await apiReq('/reports/' + reportId, {
      method: 'PUT', token: tokenA, body: { title: 'Reviewed panel' }
    });
    assert.equal(edited.json.report.sourceFilename, 'panel.png');

    const sourcePath = '/reports/' + reportId + '/source';
    const owner = await apiReq(sourcePath, { token: tokenA });
    assert.equal(owner.status, 200);
    assert.equal(owner.json.fileBase64, pngBase64);
    assert.equal((await apiReq(sourcePath, { token: tokenB })).status, 404);
    assert.equal((await apiReq('/reports/' + reportId, { method: 'DELETE', token: tokenA })).status, 200);
    assert.equal((await apiReq(sourcePath, { token: tokenA })).status, 404);
  });

  it('rejects unsupported attachments without creating a report', async () => {
    const before = await apiReq('/reports', { token: tokenA });
    const result = await apiReq('/reports', {
      method: 'POST',
      token: tokenA,
      body: { source: { filename: 'fake.pdf', fileBase64: 'dW5zdXBwb3J0ZWQ=' } }
    });
    assert.equal(result.status, 400);
    const after = await apiReq('/reports', { token: tokenA });
    assert.equal(after.json.reports.length, before.json.reports.length);
  });

  it('parses OCR preset when authenticated', async () => {
    const ocr = await apiReq('/reports/ocr-scan', {
      method: 'POST',
      token: tokenA,
      body: { sampleId: 'apollo_lipid_vitamin' }
    });
    assert.equal(ocr.status, 200);
    assert.equal(ocr.json.success, true);
    assert.match(ocr.json.data.extractedText, /APOLLO DIAGNOSTICS/);
    assert.ok(ocr.json.data.totalBiomarkersDetected >= 6);
    assert.ok(ocr.json.data.measurements.vitamin_b12 !== undefined);
  });

  it('retires unencrypted Drive sync and requires the preview flow for legacy restores', async () => {
    const sync = await apiReq('/drive/sync', { method: 'POST', token: tokenA });
    assert.equal(sync.status, 410);

    const restore = await apiReq('/drive/restore', { method: 'POST', token: tokenA });
    assert.equal(restore.status, 410);
  });

  it('revokes session token on logout', async () => {
    const logoutRes = await apiReq('/auth/logout', { method: 'POST', token: tokenA });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await apiReq('/profile', { token: tokenA });
    assert.equal(afterLogout.status, 401);
  });
});
