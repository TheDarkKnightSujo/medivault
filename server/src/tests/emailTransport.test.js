const assert = require('node:assert/strict');
const { test } = require('node:test');
const { getEmailTransport, sendVerificationEmail } = require('../services/authService');

test('Gmail delivers verification codes over HTTPS with scoped OAuth credentials', async t => {
  const previousEnv = process.env;
  process.env = {
    NODE_ENV: 'production',
    GMAIL_CLIENT_ID: 'synthetic-client',
    GMAIL_CLIENT_SECRET: 'synthetic-secret',
    GMAIL_REFRESH_TOKEN: 'synthetic-refresh',
    GMAIL_SENDER_EMAIL: 'sender@example.invalid'
  };
  t.after(() => { process.env = previousEnv; });
  assert.equal(getEmailTransport(), 'gmail');

  let deliveryStatus = 200;
  const deliver = t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(options.body.get('refresh_token'), 'synthetic-refresh');
      assert.equal(options.body.get('grant_type'), 'refresh_token');
      return Response.json({ access_token: 'synthetic-access' });
    }
    assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-access');
    const { raw } = JSON.parse(options.body);
    const mime = Buffer.from(raw, 'base64url').toString();
    assert.match(mime, /From: MediVault <sender@example\.invalid>/);
    assert.match(mime, /To: user@example\.invalid/);
    assert.match(mime, /012345/);
    return new Response('synthetic provider response', { status: deliveryStatus });
  });

  assert.deepEqual(await sendVerificationEmail('user@example.invalid', '012345', 'delete'), {
    deliveredVia: 'gmail'
  });
  assert.equal(deliver.mock.callCount(), 2);
  deliveryStatus = 429;
  await assert.rejects(
    sendVerificationEmail('user@example.invalid', '012345'),
    { message: 'Gmail delivery failed with HTTP 429.' }
  );
  delete process.env.GMAIL_REFRESH_TOKEN;
  assert.equal(getEmailTransport(), null);
  await assert.rejects(sendVerificationEmail('user@example.invalid', '012345'), /not configured/);
});
