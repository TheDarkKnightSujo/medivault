const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const { createHmac, timingSafeEqual } = require('node:crypto');
const db = require('../db');
const account = require('../db/accountRecovery');
const { audit } = require('../db/vaultAccess');
const { ownedVault, prepareBackup, restoreArchive } = require('../db/vaultArchive');
const { readArchive, encryptArchive, decryptArchive, validatePassphrase, RecoveryError,
  MAX_ARCHIVE_BYTES, MAX_DRIVE_BYTES } = require('../services/vaultArchive');
const { getJwtSecret, sendVerificationEmail } = require('../services/authService');
const { listVaultBackups, uploadVaultBackup, loadVaultBackup } = require('../services/googleDriveService');

const invalidCode = () => new RecoveryError(401, 'The code is incorrect, expired, or already used.');
const authEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validEmail = email => email.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const resetMessage = 'If this email has a verified MediVault password, a reset code will be sent.';

function noStore(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  next();
}

function databaseOnly(hasDatabase) {
  return (req, res, next) => {
    if (!hasDatabase()) return res.status(503).json({ success: false, message: 'Account recovery requires database storage.' });
    next();
  };
}

function limiter(limit) {
  return rateLimit({
    windowMs: 10 * 60 * 1000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { success: false, message: 'Too many attempts. Try again in a few minutes.' }
  });
}

function run(handler) {
  return (req, res) => handler(req, res).catch(error => {
    if (error instanceof RecoveryError) return res.status(error.status).json({ success: false, message: error.message });
    console.error('[Account recovery]', error.code || error.name);
    return res.status(500).json({ success: false, message: 'The request could not be completed. Try again.' });
  });
}

async function deliver(challenge, purpose) {
  try {
    return await sendVerificationEmail(challenge.email, challenge.code, purpose);
  } catch (error) {
    await challenge.discard();
    throw error;
  }
}

function passwordResetRouter(hasDatabase) {
  const router = Router();
  router.use(noStore, databaseOnly(hasDatabase));
  router.post('/request', limiter(20), run(async (req, res) => {
    const email = authEmail(req.body?.email);
    if (!validEmail(email)) throw new RecoveryError(400, 'Enter a valid email address.');
    const challenge = await account.issueChallenge(email, 'reset');
    if (challenge?.code) {
      // Respond consistently regardless of account existence and mail provider latency.
      deliver(challenge, 'reset').catch(error => console.error('[Password reset email]', error.code || error.name));
    }
    return res.status(202).json({ success: true, message: resetMessage });
  }));
  router.post('/confirm', limiter(50), run(async (req, res) => {
    const { code, password } = req.body || {};
    const email = authEmail(req.body?.email);
    if (!validEmail(email) || typeof password !== 'string' || password.length < 8 || password.length > 128 ||
        typeof code !== 'string' || !/^\d{6}$/.test(code)) {
      throw new RecoveryError(400, 'Use a valid email, a six-digit code, and a password of 8–128 characters.');
    }
    if (!await account.resetPassword(email, code, password)) throw invalidCode();
    return res.json({ success: true, message: 'Password updated. Sign in with your new password.' });
  }));
  return router;
}

function accountRecoveryRouter(hasDatabase) {
  const router = Router();
  const confirmLimit = limiter(40);
  router.use(noStore, databaseOnly(hasDatabase));
  router.post('/reauth/request', limiter(20), run(async (req, res) => {
    const purpose = req.body?.purpose;
    if (!['export', 'delete'].includes(purpose)) throw new RecoveryError(400, 'Choose an account action.');
    const challenge = await account.issueChallenge(req.userId, purpose, req.jti);
    if (!challenge) throw new RecoveryError(409, 'Sign in using a verified email to continue.');
    if (!challenge.code) throw new RecoveryError(429, 'A code was sent recently. Wait a minute before requesting another.');
    let delivery;
    try {
      delivery = await deliver(challenge, purpose);
    } catch (error) {
      console.warn('[Account verification delivery]', error.code || error.name);
      throw new RecoveryError(503, 'Could not send the verification code. Try again or contact support if the problem continues.');
    }
    return res.json({ success: true, deliveredVia: delivery.deliveredVia });
  }));
  router.post('/export', confirmLimit, run(async (req, res) => {
    const ticket = await account.createExportTicket(req.userId, req.jti, req.body?.code);
    if (!ticket) throw invalidCode();
    return res.json({ success: true, ticket, expiresInSeconds: 300 });
  }));
  router.post('/export/download', limiter(12), run(async (req, res) => {
    const bytes = await account.downloadExport(req.userId, req.jti, req.body?.ticket);
    if (!bytes) throw new RecoveryError(410, 'The download expired or was already used. Request a new export.');
    return res.attachment('medivault-account-export.json').type('application/json').send(bytes);
  }));
  router.get('/deletion-impact', run(async (req, res) => {
    const impact = await account.deletionImpact(db, req.userId);
    return res.json({ success: true, impact });
  }));
  router.post('/delete', confirmLimit, run(async (req, res) => {
    if (req.body?.confirmation !== 'DELETE') throw new RecoveryError(400, 'Type DELETE to confirm account deletion.');
    if (!await account.deleteAccount(req.userId, req.jti, req.body?.code)) throw invalidCode();
    return res.json({ success: true });
  }));
  return router;
}

function previewSignature(req, digest, expires) {
  return createHmac('sha256', getJwtSecret()).update(JSON.stringify([
    'vault-restore-preview', req.userId, req.jti, req.vault.id, digest, expires
  ])).digest('hex');
}

function verifyPreview(req, digest) {
  const token = req.body?.previewToken;
  if (typeof token === 'string' && /^\d{13}\.[0-9a-f]{64}$/.test(token)) {
    const [expires, signature] = token.split('.');
    if (Number(expires) > Date.now() && timingSafeEqual(Buffer.from(signature, 'hex'),
      Buffer.from(previewSignature(req, digest, expires), 'hex'))) return;
  }
  throw new RecoveryError(409, 'The backup, destination, or preview changed. Preview the restore again.');
}

function managedBackupPassphrase(userId) {
  const key = process.env.MEDIVAULT_BACKUP_KEY?.trim();
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) {
    throw new RecoveryError(503, 'Encrypted backups are temporarily unavailable. The server backup key is not configured.');
  }
  return createHmac('sha256', Buffer.from(key, 'hex'))
    .update(JSON.stringify(['medivault-drive-backup-v1', userId])).digest('hex');
}

async function driveRequest(action) {
  try {
    return await action();
  } catch (error) {
    const reasons = error.reasons || [];
    if (reasons.some(reason => ['accessNotConfigured', 'SERVICE_DISABLED', 'API_DISABLED'].includes(reason))) {
      throw new RecoveryError(502, 'Google Drive API is disabled for MediVault. Enable it in the Google Cloud project used for Google sign-in.');
    }
    if (reasons.includes('storageQuotaExceeded')) throw new RecoveryError(409, 'Google Drive is out of storage.');
    if (error.statusCode === 429 || reasons.some(reason => ['rateLimitExceeded', 'userRateLimitExceeded'].includes(reason))) {
      throw new RecoveryError(429, 'Google Drive is busy. Wait a moment and try again.');
    }
    if (error.statusCode === 401 || reasons.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
      reasons.includes('insufficientPermissions')) {
      throw new RecoveryError(424, 'Reconnect Google Drive and grant MediVault access when prompted.');
    }
    if (error.statusCode === 403) throw new RecoveryError(403, 'Google Drive denied access. Check that this account can use Drive and write to the MediVault folder.');
    if (error.statusCode === 404) throw new RecoveryError(404, 'This backup is unavailable in the connected Google Drive.');
    if (error.statusCode === 413 || error.statusCode === 422) throw new RecoveryError(error.statusCode, error.message);
    throw new RecoveryError(502, 'Google Drive could not complete the request. Try again.');
  }
}

function vaultArchiveRouter(hasDatabase, authorizeVault) {
  const router = Router();
  router.use(noStore, databaseOnly(hasDatabase), authorizeVault('export'), limiter(40), (req, res, next) => {
    if (req.vault.role !== 'owner') return res.status(404).json({ success: false, message: 'Only the vault owner can back up or restore this vault.' });
    const token = req.get('X-Google-Access-Token');
    if (!token || token.length > 4096) return res.status(424).json({ success: false, message: 'Connect Google Drive to continue.' });
    req.driveToken = token;
    next();
  });

  router.get('/', run(async (req, res) => {
    const backups = await driveRequest(() => listVaultBackups(req.driveToken));
    return res.json({ success: true, backups });
  }));
  router.post('/', limiter(10), run(async (req, res) => {
    const managed = req.body?.passphrase === undefined;
    const passphrase = managed ? managedBackupPassphrase(req.userId) : validatePassphrase(req.body.passphrase);
    const archive = await prepareBackup(req.vault.id, req.userId);
    readArchive(archive);
    const envelope = await encryptArchive(archive, passphrase);
    await ownedVault(db, req.vault.id, req.userId);
    const file = await driveRequest(() => uploadVaultBackup(req.driveToken, req.vault.id, envelope, managed));
    if (req.vault.kind === 'personal') {
      await db.query('UPDATE users SET last_drive_sync_epoch_ms = $1 WHERE id = $2', [Date.now(), req.userId])
        .catch(error => console.error('[Backup timestamp]', error.code || error.name));
    }
    await audit(req.vault.id, req.userId, 'backup.export', null, 'success')
      .catch(error => console.error('[Backup audit]', error.code || error.name));
    return res.json({ success: true, file, reportCount: archive.reports.length });
  }));

  async function load(req) {
    const loaded = await driveRequest(() => loadVaultBackup(req.driveToken, req.body?.fileId, MAX_DRIVE_BYTES));
    if (!loaded) throw new RecoveryError(404, 'Choose a MediVault backup from the connected Google Drive.');
    if (loaded.legacy && Buffer.byteLength(JSON.stringify(loaded.value)) > MAX_ARCHIVE_BYTES) {
      throw new RecoveryError(413, 'This legacy backup exceeds the supported archive size.');
    }
    if (loaded.legacy && req.vault.kind !== 'personal') {
      throw new RecoveryError(422, 'Legacy personal backups can only be imported into a personal vault.');
    }
    if (loaded.legacy) return readArchive(loaded.value);
    const passphrase = loaded.managed ? managedBackupPassphrase(req.userId) : req.body?.passphrase;
    return readArchive(await decryptArchive(loaded.value, passphrase));
  }

  router.post('/preview', run(async (req, res) => {
    const { stats, digest } = await restoreArchive(req.vault.id, req.userId, await load(req));
    const expires = String(Date.now() + 5 * 60 * 1000);
    return res.json({ success: true, ...stats, previewToken: expires + '.' + previewSignature(req, digest, expires) });
  }));
  router.post('/restore', run(async (req, res) => {
    const { stats } = await restoreArchive(req.vault.id, req.userId, await load(req), digest => verifyPreview(req, digest));
    return res.json({ success: true, restoredCount: stats.toRestore, duplicates: stats.duplicates, conflicts: stats.conflicts });
  }));
  return router;
}

module.exports = { passwordResetRouter, accountRecoveryRouter, vaultArchiveRouter };
