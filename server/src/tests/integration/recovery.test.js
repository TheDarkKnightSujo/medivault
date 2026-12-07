const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');

assert.ok(process.env.MEDIVAULT_TEST_DATABASE_URL, 'Use a disposable PostgreSQL database with pgvector.');
process.env.DATABASE_URL = process.env.MEDIVAULT_TEST_DATABASE_URL;
process.env.GROQ_API_KEY = 'test-only';
process.env.GEMINI_API_KEY = '';
process.env.OPENAI_API_KEY = '';
process.env.PORT = '0';
process.env.MEDIVAULT_DELETION_EMAIL = 'privacy@example.invalid';
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_USER = 'synthetic-mail-user';
process.env.SMTP_PASS = 'synthetic-mail-password';
process.env.MEDIVAULT_NOTIFICATION_EMAIL_ENABLED = 'false';
process.env.MEDIVAULT_BACKUP_KEY = 'b3'.repeat(32);

const db = require('../../db');
const queries = require('../../db/queries');
const { createFamilyVault } = require('../../db/vaultAccess');
const { runMigrations } = require('../../db/initDb');
const auth = require('../../services/authService');
const sent = new Map();
let deliveryMode = 'smtp';
auth.sendVerificationEmail = async (email, code, purpose) => {
  if (deliveryMode === 'error') throw new Error('Synthetic mail outage');
  sent.set(email + ':' + purpose, code);
  return { deliveredVia: deliveryMode };
};
const { startServer, extractPdfText } = require('../../server');
const { indexReport } = require('../../services/ragIngestionService');
const { parseReportSource } = require('../../services/reportSource');
const { normalizeReviewedMeasurements } = require('../../services/measurementProvenance');
const { readArchive, decryptArchive, sha256 } = require('../../services/vaultArchive');

test('Phase 3 recovery API with a disposable database and synthetic services', { timeout: 45000 }, async t => {
  const accounts = [];
  const files = new Map();
  const uploadSessions = new Map();
  const passphrase = 'correct vault recovery sentence';
  const realFetch = global.fetch;
  let driveError;
  const original = readFileSync(path.join(__dirname, '../fixtures/release/synthetic-panel.pdf'));
  const extractedText = 'Synthetic OCR marker is present.';
  const reading = normalizeReviewedMeasurements([
    { biomarkerId: 'glucose_fasting', reportedValue: '5.5', reportedUnit: 'mmol/L', referenceRangeText: '3.9–5.5' }
  ]);
  let api;
  let base;

  async function newSession(user) {
    const jti = randomUUID();
    await queries.createSession(jti, user.id, Date.now() + 3600000);
    return { ...user, jti, token: jwt.sign({ sub: user.id, authVersion: 2 }, auth.getJwtSecret(), { jwtid: jti, expiresIn: '1h' }) };
  }

  async function newAccount(name, password) {
    const email = randomUUID() + '@recovery.example.invalid';
    const user = password ? await queries.registerVerifiedPassword(email, auth.hashPassword(password), name)
      : await queries.findOrCreateVerifiedEmailUser({ email, name });
    accounts.push(user.id);
    return newSession(user);
  }

  async function call(actor, path, body, vaultId, drive = false) {
    const response = await realFetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(actor && { Authorization: 'Bearer ' + actor.token }),
        ...(vaultId && { 'X-Vault-Id': vaultId }),
        ...(drive && { 'X-Google-Access-Token': 'test-drive-only' })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, headers: response.headers, body: await response.json() };
  }

  const json = (body, options = {}) => new Response(JSON.stringify(body), options);

  global.fetch = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.hostname, 'www.googleapis.com');
    if (driveError) return json({ error: { errors: [{ reason: driveError }] } }, { status: 403 });
    assert.equal(options.headers.Authorization, 'Bearer test-drive-only');
    if (url.pathname === '/drive/v3/files') {
      const query = url.searchParams.get('q') || '';
      if (query.includes('application/vnd.google-apps.folder')) return json({ files: [{ id: 'synthetic-folder' }] });
      const exactName = query.match(/^name = '([^']+)'/i)?.[1];
      return json({ files: [...files].filter(([, file]) => !exactName || exactName === file.name)
        .map(([id, file]) => ({ id, name: file.name, modifiedTime: '2026-01-01T00:00:00Z' })) });
    }
    if (url.pathname.startsWith('/upload/drive/v3/files')) {
      if (options.method === 'PUT') {
        const id = url.searchParams.get('upload_id');
        const name = uploadSessions.get(id);
        assert.ok(name);
        if (options.headers['Content-Type'] === 'application/pdf') {
          assert.match(name, /\.pdf$/);
          const pdf = Buffer.from(options.body);
          assert.match(pdf.subarray(0, 8).toString(), /^%PDF-/);
          const text = await extractPdfText(pdf);
          assert.match(text, /Fasting Blood Sugar/i);
          assert.ok(text.includes('5.5 mmol/L'));
          return json({ id: 'readable-report' });
        }
        const raw = Buffer.from(options.body).toString('utf8');
        assert.ok(!raw.includes(extractedText) && !raw.includes(passphrase) && !raw.includes(original.toString('base64')));
        files.set(id, { name, value: JSON.parse(raw) });
        return json({ id, name });
      }
      const id = options.method === 'PATCH' ? url.pathname.split('/').at(-1) : randomUUID();
      assert.equal(url.searchParams.get('uploadType'), 'resumable');
      const metadata = JSON.parse(options.body);
      assert.equal(metadata.mimeType, options.headers['X-Upload-Content-Type']);
      uploadSessions.set(id, metadata.name);
      return new Response(null, {
        headers: { Location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=' + id }
      });
    }
    const file = files.get(url.pathname.split('/').at(-1));
    if (!file) return json({}, { status: 404 });
    return json(url.searchParams.get('alt') === 'media' ? file.value : { name: file.name, size: '4096' });
  };

  try {
    await runMigrations();
    api = await startServer();
    if (!api.listening) await once(api, 'listening');
    base = 'http://127.0.0.1:' + api.address().port + '/api';

    await t.test('Drive restores originals, ids, and reviewed metadata, with preview, rollback, and reindexing', async () => {
      const owner = await newAccount('Vault owner');
      const other = await newAccount('Unrelated vault');
      const family = await createFamilyVault(owner.id, 'Clean family vault');
      const source = parseReportSource({ fileBase64: original.toString('base64'), filename: 'verified.pdf', text: extractedText });
      const a = await queries.createReport(owner.id, { title: 'One', labName: 'Synthetic lab',
        dateCollectedEpochMs: 1750000000000, measurementRecords: reading, source });
      await queries.createReport(owner.id, { title: 'Interrupt this report', labName: 'Synthetic lab',
        dateCollectedEpochMs: 1750000000001, measurementRecords: reading });
      // A second report with identical content remains a separate stable record.
      await queries.createReport(owner.id, { title: 'One', labName: 'Synthetic lab',
        dateCollectedEpochMs: 1750000000000, measurementRecords: reading, source });
      const readablePath = '/reports/' + a.id + '/save-to-drive';
      driveError = 'insufficientPermissions';
      const reconnect = await call(owner, readablePath, {}, owner.id, true);
      assert.equal(reconnect.status, 424);
      assert.equal(reconnect.body.requiresGoogleDriveAuth, true);
      driveError = 'accessNotConfigured';
      const blockedExport = await call(owner, readablePath, {}, owner.id, true);
      assert.equal(blockedExport.status, 502);
      assert.equal(blockedExport.body.requiresGoogleDriveAuth, false);
      driveError = undefined;
      const readableExport = await call(owner, readablePath, {}, owner.id, true);
      assert.equal(readableExport.status, 200, JSON.stringify(readableExport.body));
      assert.equal(readableExport.body.driveFileId, 'readable-report');
      driveError = 'accessNotConfigured';
      const disabled = await call(owner, '/drive/archive', {}, owner.id, true);
      assert.equal(disabled.status, 502);
      assert.match(disabled.body.message, /Drive API is disabled/);
      driveError = undefined;
      const create = await call(owner, '/drive/archive', { passphrase }, owner.id, true);
      assert.equal(create.status, 200, JSON.stringify(create.body));
      assert.equal(create.body.reportCount, 3);
      const fileId = create.body.file.id;
      const envelope = files.get(fileId).value;
      const plaintext = await decryptArchive(envelope, passphrase);
      assert.equal(readArchive(plaintext).reports.find(report => report.id === a.id).source.sha256, sha256(original));
      const managed = await call(owner, '/drive/archive', {}, owner.id, true);
      assert.equal(managed.status, 200);
      const managedId = managed.body.file.id;
      assert.notEqual(managedId, fileId);
      const list = (await call(owner, '/drive/archive', undefined, family.id, true)).body.backups;
      assert.equal(list.find(item => item.id === managedId).requiresPassphrase, false);
      assert.equal(list.find(item => item.id === fileId).requiresPassphrase, true);
      const destination = await createFamilyVault(owner.id, 'Passphrase-free restore');
      const managedPreview = await call(owner, '/drive/archive/preview', { fileId: managedId }, destination.id, true);
      assert.equal(managedPreview.status, 200);
      assert.equal((await call(other, '/drive/archive/preview', { fileId: managedId }, other.id, true)).status, 422);
      const managedRestore = await call(owner, '/drive/archive/restore', { fileId: managedId, previewToken: managedPreview.body.previewToken }, destination.id, true);
      assert.equal(managedRestore.body.restoredCount, 3);
      const managedRepeat = await call(owner, '/drive/archive/preview', { fileId: managedId }, destination.id, true);
      assert.equal(managedRepeat.body.toRestore, 0);
      const corruptManifest = structuredClone(plaintext);
      corruptManifest.reports[0].notes = 'tampered';
      assert.throws(() => readArchive(corruptManifest), /validation/);
      assert.equal((await call(owner, '/drive/archive', undefined, family.id, true)).body.backups[0].id, fileId);
      assert.equal((await call(other, '/drive/archive', undefined, family.id, true)).status, 404);

      const previewPath = '/drive/archive/preview';
      const restorePath = '/drive/archive/restore';
      const payload = { fileId, passphrase };
      assert.equal((await call(owner, previewPath, { fileId, passphrase: 'wrong vault recovery sentence' }, family.id, true)).status, 422);
      files.get(fileId).value = { ...envelope, tag: Buffer.alloc(16).toString('base64') };
      assert.equal((await call(owner, previewPath, payload, family.id, true)).status, 422);
      files.get(fileId).value = envelope;
      const preview = await call(owner, previewPath, payload, family.id, true);
      assert.equal(preview.status, 200, JSON.stringify(preview.body));
      assert.deepEqual([preview.body.destination.id, preview.body.archiveVersion, preview.body.total, preview.body.toRestore],
        [family.id, 2, 3, 3]);
      const restoreBody = { ...payload, previewToken: preview.body.previewToken };
      assert.equal((await call(owner, restorePath, restoreBody, owner.id, true)).status, 409);
      assert.equal((await call(await newSession(owner), restorePath, restoreBody, family.id, true)).status, 409);

      await db.query("ALTER TABLE reports ADD CONSTRAINT test_restore_interrupted CHECK (vault_id <> '" +
        family.id + "' OR title <> 'Interrupt this report') NOT VALID");
      try {
        const interrupted = await call(owner, restorePath, restoreBody, family.id, true);
        assert.equal(interrupted.status, 500);
        assert.equal((await queries.getAllReports(family.id)).length, 0);
      } finally {
        await db.query('ALTER TABLE reports DROP CONSTRAINT test_restore_interrupted');
      }
      const restored = await call(owner, restorePath, restoreBody, family.id, true);
      assert.equal(restored.status, 200, JSON.stringify(restored.body));
      assert.equal(restored.body.restoredCount, 3);
      const { rows: [mapping] } = await db.query(
        'SELECT id, indexed_revision FROM reports WHERE vault_id = $1 AND archive_record_id = $2', [family.id, a.id]);
      assert.notEqual(mapping.id, a.id);
      const restoredOriginal = await queries.getReportOriginal(mapping.id, family.id);
      assert.deepEqual(restoredOriginal.file, original);
      assert.match(await extractPdfText(restoredOriginal.file), /Glucose/i);
      assert.equal(restoredOriginal.filename, source.filename);
      const input = await queries.getReportIndexInput(mapping.id, family.id);
      assert.equal(input.text, extractedText);
      assert.deepEqual(input.report.measurementRecords, reading);
      // The normal index job writes both structured and OCR chunks.
      assert.ok(await indexReport(family.id, mapping.id) > 0);
      const { rows: chunks } = await db.query('SELECT chunk_text FROM document_chunks WHERE report_id = $1', [mapping.id]);
      assert.ok(chunks.some(chunk => chunk.chunk_text.includes(extractedText)));
      assert.equal((await queries.getAllReports(owner.id)).length, 3);
      assert.equal((await queries.getAllReports(other.id)).length, 0);

      assert.equal((await call(owner, restorePath, restoreBody, family.id, true)).status, 409);
      const repeat = await call(owner, previewPath, payload, family.id, true);
      assert.deepEqual([repeat.body.toRestore, repeat.body.duplicates, repeat.body.conflicts], [0, 3, 0]);
      assert.equal((await call(owner, restorePath, { ...payload, previewToken: repeat.body.previewToken }, family.id, true)).body.restoredCount, 0);
      await queries.updateReport(mapping.id, { notes: 'New note' }, family.id);
      const conflict = await call(owner, previewPath, payload, family.id, true);
      assert.equal(conflict.body.conflicts, 1);

      await queries.deleteReport(a.id, owner.id);
      const sameVault = await call(owner, previewPath, payload, owner.id, true);
      assert.equal(sameVault.body.toRestore, 1);
      assert.equal((await call(owner, restorePath, { ...payload, previewToken: sameVault.body.previewToken }, owner.id, true)).status, 200);
      const { rows: [recovered] } = await db.query('SELECT id FROM reports WHERE vault_id = $1 AND archive_record_id = $2', [owner.id, a.id]);
      assert.ok(recovered);
      assert.notEqual(recovered.id, a.id);

      files.set('legacy-file', { name: 'medivault_backup.json', value: {
        app: 'MediVault', version: '1.0', reports: [
          { id: 'legacy-report', title: 'Legacy report', labName: 'Legacy lab', dateCollectedEpochMs: 1600000000000 }
        ], measurements: { 'legacy-report': { hdl: 55 } }
      } });
      const legacy = await call(other, previewPath, { fileId: 'legacy-file' }, other.id, true);
      assert.equal(legacy.status, 200, JSON.stringify(legacy.body));
      assert.equal(legacy.body.archiveVersion, '1.0');
      assert.equal((await call(other, restorePath, { fileId: 'legacy-file', previewToken: legacy.body.previewToken },
        other.id, true)).body.restoredCount, 1);
      assert.equal((await queries.getAllReports(other.id))[0].rawMeasurements.hdl, 55);
    });

    await t.test('browser deletion requires the emailed code without an app or login session', async () => {
      const disposable = await newAccount('Browser deletion test');
      const root = base.slice(0, -4) + '/delete-account';
      const page = await realFetch(root);
      assert.equal(page.status, 200);
      assert.equal(page.headers.get('cache-control'), 'no-store');
      assert.match(await page.text(), /action="\/delete-account\/confirm"/);
      const postForm = (path, form, headers) => realFetch(root + '/' + path, {
        method: 'POST', body: new URLSearchParams(form), headers
      });
      assert.equal((await postForm('request', { email: disposable.email }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
      const requested = await postForm('request', { email: disposable.email });
      assert.equal(requested.status, 200);
      const unknown = await postForm('request', { email: 'unknown-account@example.invalid' });
      assert.equal(await requested.text(), await unknown.text());
      for (let tick = 0; tick < 60 && !sent.has(disposable.email + ':delete'); tick++) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      const code = sent.get(disposable.email + ':delete');
      assert.match(code, /^\d{6}$/);
      assert.equal((await postForm('confirm', { email: disposable.email, code, confirmation: 'delete' })).status, 400);
      assert.equal((await postForm('confirm', { email: disposable.email, code: code === '111111' ? '222222' : '111111', confirmation: 'DELETE' })).status, 400);
      assert.equal((await call(disposable, '/account/delete', { code, confirmation: 'DELETE' })).status, 401);
      assert.equal((await postForm('confirm', { email: disposable.email, code, confirmation: 'DELETE' })).status, 200);
      assert.equal((await call(disposable, '/profile')).status, 401);
      assert.equal((await postForm('confirm', { email: disposable.email, code, confirmation: 'DELETE' })).status, 400);
    });

    await t.test('account export is scoped, reset revokes sessions, and deletion preserves family data', async () => {
      const owner = await newAccount('Account to delete', 'original password');
      const member = await newAccount('Family owner');
      const otherSession = await newSession(owner);
      const ownedFamily = await createFamilyVault(owner.id, 'Transfer before deletion');
      const otherFamily = await createFamilyVault(member.id, 'Family records stay here');
      await db.query("INSERT INTO vault_memberships (vault_id,user_id,role) VALUES ($1,$2,'manager')", [otherFamily.id, owner.id]);
      const personal = await queries.createReport(owner.id, { title: 'Personal export report',
        source: parseReportSource({ fileBase64: original.toString('base64'), text: extractedText }) });
      const shared = await queries.createReport(otherFamily.id, { title: 'Shared record stays', measurements: { hdl: 48 } }, db, owner.id);
      const draftId = randomUUID();
      await db.query('INSERT INTO report_drafts (id,user_id,vault_id,report_data) VALUES ($1,$2,$3,$4)',
        [draftId, owner.id, otherFamily.id, { title: 'My draft' }]);
      const exportCode = async actor => {
        const delivery = await call(actor, '/account/reauth/request', { purpose: 'export' });
        assert.equal(delivery.status, 200);
        assert.deepEqual(delivery.body, { success: true, deliveredVia: deliveryMode });
        return sent.get(actor.email + ':export');
      };
      deliveryMode = 'error';
      assert.equal((await call(owner, '/account/reauth/request', { purpose: 'export' })).status, 503);
      deliveryMode = 'console';
      const exportOtp = await exportCode(owner);
      deliveryMode = 'smtp';
      const ticketRequest = await call(owner, '/account/export', { code: exportOtp });
      assert.equal(ticketRequest.status, 200, JSON.stringify(ticketRequest.body));
      const ticket = ticketRequest.body.ticket;
      assert.equal((await call(otherSession, '/account/export/download', { ticket })).status, 410);
      const download = await call(owner, '/account/export/download', { ticket });
      assert.equal(download.status, 200, JSON.stringify(download.body));
      assert.match(download.headers.get('cache-control'), /no-store/);
      assert.equal(download.body.format, 'medivault-account-export');
      assert.deepEqual(download.body.vaults.map(vault => vault.manifest.vault.id), [owner.id, ownedFamily.id]);
      assert.equal(download.body.vaults[0].reports[0].source.fileBase64, original.toString('base64'));
      assert.equal(download.body.drafts[0].id, draftId);
      assert.equal(download.body.profile.password_hash, undefined);
      assert.equal((await call(owner, '/account/export/download', { ticket })).status, 410);
      assert.equal((await call(owner, '/account/export', { code: exportOtp })).status, 401);

      const reset = '/auth/password-reset';
      const generic = await call(null, reset + '/request', { email: 'missing@recovery.example.invalid' });
      const known = await call(null, reset + '/request', { email: owner.email });
      assert.equal(known.status, 202);
      assert.deepEqual(known.body, generic.body);
      const resetOtp = sent.get(owner.email + ':reset');
      const wrongCode = resetOtp === '123456' ? '123457' : '123456';
      const resetInput = { email: owner.email, code: resetOtp, password: 'new secure password' };
      assert.equal((await call(null, reset + '/confirm', { ...resetInput, code: wrongCode })).status, 401);
      assert.equal((await call(null, reset + '/confirm', resetInput)).status, 200);
      assert.equal((await call(null, reset + '/confirm', resetInput)).status, 401);
      assert.equal((await call(owner, '/profile')).status, 401);
      assert.equal((await call(otherSession, '/profile')).status, 401);
      assert.equal((await call(null, '/auth/email-login', { email: owner.email, password: 'original password' })).status, 401);
      const loggedIn = await call(null, '/auth/email-login', { email: owner.email, password: resetInput.password });
      assert.equal(loggedIn.status, 200);
      const active = { ...owner, token: loggedIn.body.token };
      assert.equal((await call(null, reset + '/request', { email: member.email })).status, 202);
      assert.equal(sent.get(member.email + ':reset'), undefined);
      assert.equal((await call(null, '/auth/send-email-verification', { email: member.email })).status, 200);
      assert.equal((await call(null, '/auth/passwordless-verify', { email: member.email, code: sent.get(member.email + ':undefined') })).status, 200);
      const issued = randomUUID();
      const pendingRecipient = randomUUID() + '@recovery.example.invalid';
      await db.query('INSERT INTO clinician_grants (id,patient_id,vault_id,clinician_email) VALUES ($1,$2,$3,$4)',
        [issued, owner.id, otherFamily.id, pendingRecipient]);
      const impact = await call(active, '/account/deletion-impact');
      assert.equal(impact.body.impact.canDelete, false);
      assert.equal(impact.body.impact.familyShares, 1);
      assert.equal((await call(active, '/account/delete', { confirmation: 'DELETE', code: resetOtp })).status, 409);
      await db.query('UPDATE vaults SET owner_user_id = $1 WHERE id = $2', [member.id, ownedFamily.id]);
      await db.query('INSERT INTO vault_audit_events (vault_id,actor_user_id,action,target_id,outcome) VALUES ($1,$2,$3,$4,$5)',
        [otherFamily.id, owner.id, 'member.activity', owner.id, 'success']);
      assert.equal((await call(active, '/account/reauth/request', { purpose: 'delete' })).status, 200);
      const deleteOtp = sent.get(owner.email + ':delete');
      assert.equal((await call(active, '/account/delete', { confirmation: 'delete', code: deleteOtp })).status, 400);
      assert.equal((await call(active, '/account/export', { code: deleteOtp })).status, 401);
      assert.equal((await call(active, '/account/delete', { confirmation: 'DELETE', code: deleteOtp })).status, 200);
      assert.equal((await call(active, '/profile')).status, 401);
      assert.equal(await queries.getReportById(personal.id, owner.id), null);
      assert.equal(await queries.getReportOriginal(personal.id, owner.id), null);
      const saved = await queries.getReportById(shared.id, otherFamily.id);
      assert.equal(saved.title, 'Shared record stays');
      assert.equal(saved.userId, null);
      assert.equal((await db.query('SELECT id FROM report_drafts WHERE id = $1', [draftId])).rowCount, 0);
      assert.deepEqual((await db.query("SELECT actor_user_id,target_id FROM vault_audit_events WHERE vault_id = $1 AND action = 'member.activity'",
        [otherFamily.id])).rows, [{ actor_user_id: null, target_id: null }]);
      assert.deepEqual((await db.query('SELECT patient_id,status FROM clinician_grants WHERE id = $1', [issued])).rows,
        [{ patient_id: null, status: 'revoked' }]);
      assert.ok(await queries.getUserProfile(member.id));
    });
  } finally {
    if (api) {
      const closed = once(api, 'close');
      api.close();
      await closed;
    }
    global.fetch = realFetch;
    for (const id of accounts) await db.query('DELETE FROM users WHERE id = $1', [id]);
    await db.pool.end();
  }
});
