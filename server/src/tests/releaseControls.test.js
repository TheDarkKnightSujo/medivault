const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { test } = require('node:test');
const { matchesToken, pauseFeature, pilotEnabled, publicPages } = require('../routes/releaseControls');

test('release controls allow reads and cleanup while selected writes are paused', () => {
  assert.equal(pilotEnabled('backup', {}), true);
  assert.throws(() => pilotEnabled('backup', { MEDIVAULT_BACKUP_ENABLED: 'off' }), /true or false/);
  const previous = process.env.MEDIVAULT_REMINDER_WRITES_ENABLED;
  process.env.MEDIVAULT_REMINDER_WRITES_ENABLED = 'false';
  try {
    const gate = pauseFeature('reminders', req => req.body?.action === 'edit');
    let forwarded = 0;
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    gate({ body: { action: 'cancel' } }, res, () => forwarded++);
    gate({ body: { action: 'edit' } }, res, () => forwarded++);
    assert.equal(forwarded, 1);
    assert.equal(res.code, 503);
  } finally {
    if (previous === undefined) delete process.env.MEDIVAULT_REMINDER_WRITES_ENABLED;
    else process.env.MEDIVAULT_REMINDER_WRITES_ENABLED = previous;
  }
});

test('privacy copy is inert HTML and the deletion page points to the configured mailbox', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mv-release-test-'));
  try {
    const file = join(dir, 'policy.txt');
    writeFileSync(file, 'MediVault <script>never run</script>');
    const pages = publicPages({ MEDIVAULT_PRIVACY_POLICY_FILE: file, MEDIVAULT_DELETION_EMAIL: 'privacy@example.invalid' });
    assert.match(pages.privacy, /&lt;script&gt;/);
    assert.doesNotMatch(pages.privacy, /<script>/);
    assert.match(pages.deletion, /mailto:privacy@example.invalid/);
    assert.match(pages.deletion, /href="\/privacy"/);
    assert.match(pages.deletion, /action="\/delete-account\/confirm"/);
    assert.throws(() => publicPages({ MEDIVAULT_DELETION_EMAIL: 'a@example.invalid?cc=b@example.invalid' }), /monitored email/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an approved multiline environment policy is escaped and production drafts are rejected', () => {
  const env = { NODE_ENV: 'production', MEDIVAULT_PRIVACY_POLICY_TEXT: 'Approved policy\n<example>' };
  assert.match(publicPages(env).privacy, /Approved policy\n&lt;example&gt;/);
  assert.throws(() => publicPages({ ...env, MEDIVAULT_PRIVACY_POLICY_TEXT: '[DRAFT]' }), /placeholders/);
  assert.throws(() => publicPages({ ...env, MEDIVAULT_PRIVACY_POLICY_TEXT: ' ' }), /empty/);
  assert.throws(() => publicPages({ ...env, MEDIVAULT_PRIVACY_POLICY_FILE: 'policy.txt' }), /one privacy policy source/);
});

test('metrics authentication rejects missing, incorrect and non-bearer tokens', () => {
  assert.equal(matchesToken('secret', 'Bearer secret'), true);
  assert.equal(matchesToken('secret', 'Bearer changed'), false);
  assert.equal(matchesToken('secret', 'secret'), false);
  assert.equal(matchesToken('', 'Bearer '), false);
});
