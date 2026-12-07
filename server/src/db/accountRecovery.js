const { createHmac, randomBytes, randomInt, timingSafeEqual } = require('node:crypto');
const db = require('./index');
const { exportReminders } = require('./reminders');
const { getJwtSecret, hashPassword } = require('../services/authService');
const { RecoveryError, sha256, serialize, MAX_ARCHIVE_BYTES } = require('../services/vaultArchive');
const { archiveSizeEstimate, snapshotArchive } = require('./vaultArchive');

const challengeDigest = (user, purpose, jti, code) => createHmac('sha256', getJwtSecret())
  .update(JSON.stringify(['account-recovery', user.id, user.email, purpose, jti, code])).digest('hex');

async function findRecoveryUser(client, lookup, purpose) {
  const { rows } = await client.query(`
    SELECT id, LOWER(TRIM(email)) AS email FROM users
    WHERE ${purpose === 'reset' ? "LOWER(TRIM(email)) = $1 AND password_email_verified AND COALESCE(password_hash, '') <> ''" :
      purpose === 'web-delete' ? 'LOWER(TRIM(email)) = $1 AND (is_email_verified OR password_email_verified)' :
        "id = $1 AND (is_email_verified OR password_email_verified) AND COALESCE(email, '') <> ''"}
    LIMIT 2
  `, [lookup]);
  return rows.length === 1 ? rows[0] : null;
}

async function assertActiveSession(client, userId, jti) {
  const result = await client.query(`
    SELECT jti FROM sessions WHERE jti = $1 AND user_id = $2 AND revoked IS NOT TRUE AND expires_at > $3 FOR UPDATE
  `, [jti, userId, Date.now()]);
  if (!result.rowCount) throw new RecoveryError(401, 'Your session expired. Sign in again.');
}

async function issueChallenge(lookup, purpose, jti = '') {
  const user = await findRecoveryUser(db, lookup, purpose);
  if (!user) return null;
  const code = String(randomInt(0, 1000000)).padStart(6, '0');
  const hash = challengeDigest(user, purpose, jti, code);
  const { rowCount } = await db.query(`
    INSERT INTO account_challenges (user_id, purpose, session_id, digest, expires_at)
    VALUES ($1, $2, $3, $4, NOW() + INTERVAL '10 minutes')
    ON CONFLICT (user_id, purpose) DO UPDATE SET
      session_id = EXCLUDED.session_id, digest = EXCLUDED.digest, expires_at = EXCLUDED.expires_at, attempts = 0
    WHERE account_challenges.expires_at <= NOW() + INTERVAL '9 minutes'
  `, [user.id, purpose, jti, hash]);
  return { email: user.email, code: rowCount ? code : null, discard: () =>
    db.query('DELETE FROM account_challenges WHERE user_id = $1 AND purpose = $2 AND digest = $3', [user.id, purpose, hash])
  };
}

async function consumeChallenge(client, user, purpose, jti, code) {
  if (!user || typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
  const params = [user.id, purpose, jti];
  const { rows: [challenge] } = await client.query(`
    SELECT digest FROM account_challenges
    WHERE user_id = $1 AND purpose = $2 AND session_id = $3 AND expires_at > NOW() AND attempts < 5
    FOR UPDATE
  `, params);
  if (!challenge) return false;
  const expected = challengeDigest(user, purpose, jti, code);
  const matched = timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(challenge.digest, 'hex'));
  if (matched) {
    // Retain the issue cooldown after consumption without retaining a usable credential.
    await client.query("UPDATE account_challenges SET attempts = 5, digest = repeat('0', 64) WHERE user_id = $1 AND purpose = $2", params.slice(0, 2));
  } else {
    await client.query('UPDATE account_challenges SET attempts = attempts + 1 WHERE user_id = $1 AND purpose = $2', params.slice(0, 2));
  }
  return matched;
}

async function resetPassword(email, code, password) {
  return db.transaction(async client => {
    const user = await findRecoveryUser(client, email, 'reset');
    if (!user) return false;
    if (!(await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [user.id])).rowCount) return false;
    if (!await consumeChallenge(client, user, 'reset', '', code)) return false;
    await client.query('UPDATE users SET password_hash = $2, is_logged_in = false, updated_at = NOW() WHERE id = $1',
      [user.id, hashPassword(password)]);
    await client.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
    await client.query("DELETE FROM account_challenges WHERE user_id = $1 AND purpose <> 'reset'", [user.id]);
    return true;
  });
}

async function createExportTicket(userId, jti, code) {
  return db.transaction(async client => {
    await assertActiveSession(client, userId, jti);
    const user = await findRecoveryUser(client, userId);
    if (!await consumeChallenge(client, user, 'export', jti, code)) return null;
    const ticket = randomBytes(32).toString('hex');
    await client.query(`
      INSERT INTO account_export_tickets (digest, user_id, session_id, expires_at)
      VALUES ($1, $2, $3, NOW() + INTERVAL '5 minutes')
    `, [sha256(ticket), userId, jti]);
    return ticket;
  });
}

async function downloadExport(userId, jti, ticket) {
  if (typeof ticket !== 'string' || !/^[0-9a-f]{64}$/.test(ticket)) return null;
  // Claim the download in a short transaction before generating the package.
  const claimed = await db.transaction(async client => {
    await assertActiveSession(client, userId, jti);
    const result = await client.query(`
      DELETE FROM account_export_tickets WHERE digest = $1 AND user_id = $2 AND session_id = $3 AND expires_at > NOW()
    `, [sha256(ticket), userId, jti]);
    return Boolean(result.rowCount);
  });
  if (!claimed) return null;
  const payload = await db.transaction(async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: [profile] } = await client.query(`
      SELECT id,name,email,age,is_male AS "isMale",blood_group AS "bloodGroup",
        height_cm AS "heightCm",weight_kg AS "weightKg",medical_notes AS "medicalNotes",
        photo_uri AS "photoUri",emergency_contact AS "emergencyContact",phone,theme_mode AS "themeMode",
        created_at AS "createdAt",updated_at AS "updatedAt"
      FROM users WHERE id = $1
    `, [userId]);
    if (!profile) return null;
    const { rows: owns } = await client.query('SELECT id,name,kind FROM vaults WHERE owner_user_id = $1 ORDER BY kind DESC,id', [userId]);
    const { rows: memberships } = await client.query(`
      SELECT v.id,v.name,m.role,m.created_at AS "joinedAt" FROM vault_memberships m
      JOIN vaults v ON v.id = m.vault_id WHERE m.user_id = $1 ORDER BY v.id
    `, [userId]);
    const draftsWhere = `
      FROM report_drafts d JOIN vaults v ON v.id = d.vault_id WHERE d.user_id = $1 AND d.expires_at > NOW()
        AND (v.owner_user_id = $1 OR EXISTS (SELECT 1 FROM vault_memberships m WHERE m.vault_id = v.id AND m.user_id = $1))
    `;
    const { rows: [draftSize] } = await client.query(`
      SELECT COALESCE(SUM(512 + octet_length(d.report_data::text) + octet_length(d.extracted_text)
        + COALESCE(octet_length(d.original_file) * 4::bigint / 3 + 4, 0)), 0) AS bytes ${draftsWhere}
    `, [userId]);
    let size = Number(draftSize.bytes) + Buffer.byteLength(JSON.stringify({ profile, memberships }));
    for (const vault of owns) size += await archiveSizeEstimate(client, vault.id);
    if (size > MAX_ARCHIVE_BYTES) throw new RecoveryError(413, 'This export exceeds 48 MiB. You can back up owned vaults individually in Google Drive.');
    const { rows: drafts } = await client.query(`
      SELECT d.id, d.vault_id AS "vaultId",d.report_data AS report,d.updated_at AS "updatedAt",
        d.expires_at AS "expiresAt",d.filename,d.mime_type AS "mimeType",
        d.extracted_text AS "extractedText",d.original_file ${draftsWhere} ORDER BY d.id
    `, [userId]);
    const vaults = [];
    for (const vault of owns) vaults.push(await snapshotArchive(client, vault));
    return serialize({
      format: 'medivault-account-export', version: 1, exportedAt: new Date().toISOString(),
      profile, memberships, vaults, reminders: await exportReminders(client, userId),
      drafts: drafts.map(({ original_file: file, ...draft }) => ({
        ...draft, fileBase64: file?.toString('base64') ?? null, sha256: file ? sha256(file) : null
      }))
    });
  });
  await db.transaction(client => assertActiveSession(client, userId, jti));
  return payload;
}

async function deletionImpact(client, actor) {
  const { rows: [personal] } = await client.query(`
    SELECT v.id, v.name,
      (SELECT COUNT(*)::int FROM reports r WHERE r.vault_id = v.id) AS reports,
      (SELECT COUNT(*)::int FROM clinician_grants g WHERE g.vault_id = v.id AND g.status IN ('active','pending')) AS shares
    FROM vaults v WHERE v.owner_user_id = $1 AND v.kind = 'personal'
  `, [actor]);
  const { rows: family } = await client.query(`
    SELECT v.id,v.name,CASE WHEN v.owner_user_id = $1 THEN 'owner' ELSE m.role END AS role
    FROM vaults v LEFT JOIN vault_memberships m ON m.vault_id = v.id AND m.user_id = $1
    WHERE v.kind = 'family' AND (v.owner_user_id = $1 OR m.user_id = $1)
    ORDER BY v.name,v.id
  `, [actor]);
  const { rows: [counts] } = await client.query(`
    SELECT (SELECT COUNT(*)::int FROM report_drafts d WHERE d.user_id = $1) AS drafts,
      (SELECT COUNT(*)::int FROM follow_up_reminders r WHERE r.user_id = $1) AS "reminders",
      (SELECT COUNT(*)::int FROM clinician_grants g WHERE g.clinician_id = $1 AND g.status = 'active') AS "clinicianAccess",
      (SELECT COUNT(*)::int FROM clinician_grants g JOIN vaults v ON v.id = g.vault_id
        WHERE g.patient_id = $1 AND v.kind = 'family' AND g.status IN ('active','pending')) AS "familyShares"
  `, [actor]);
  return { personal, family, ...counts, canDelete: family.every(vault => vault.role !== 'owner') };
}

async function deleteAccount(userId, jti, code) {
  return deleteVerifiedAccount(userId, jti, code, 'delete');
}

async function deleteAccountFromWeb(email, code) {
  const user = await findRecoveryUser(db, email, 'web-delete');
  if (!user) return false;
  return deleteVerifiedAccount(user.id, '', code, 'web-delete');
}

async function deleteVerifiedAccount(userId, jti, code, purpose) {
  return db.transaction(async client => {
    await client.query("SELECT id FROM vaults WHERE owner_user_id = $1 AND kind = 'personal' FOR UPDATE", [userId]);
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (purpose === 'delete') await assertActiveSession(client, userId, jti);
    const user = await findRecoveryUser(client, userId);
    if (purpose === 'web-delete' && !await consumeChallenge(client, user, purpose, jti, code)) return false;
    const impact = await deletionImpact(client, userId);
    if (!impact.canDelete) throw new RecoveryError(409, 'Transfer ownership of your family vaults before deleting your account.');
    if (purpose === 'delete' && !await consumeChallenge(client, user, purpose, jti, code)) return false;
    await client.query('DELETE FROM email_verifications WHERE email = $1', [user.email]);
    await client.query('DELETE FROM vault_invitations WHERE email = $1 OR (invited_by = $2 AND status = \'pending\')', [user.email, userId]);
    await client.query('DELETE FROM clinician_grants WHERE clinician_email = $1', [user.email]);
    await client.query(`
      UPDATE clinician_grants SET status = 'revoked', revision = revision + 1, updated_at = NOW()
      WHERE patient_id = $1 AND status IN ('active','pending')
    `, [userId]);
    await client.query('UPDATE vault_audit_events SET target_id = NULL WHERE target_id = $1', [userId]);
    await client.query('DELETE FROM users WHERE id = $1', [userId]);
    return true;
  });
}

async function purgeExpiredAccountRecovery() {
  await db.query('DELETE FROM account_challenges WHERE expires_at <= NOW()');
  await db.query('DELETE FROM account_export_tickets WHERE expires_at <= NOW()');
}

module.exports = {
  issueChallenge, resetPassword, createExportTicket, downloadExport, deletionImpact, deleteAccount, deleteAccountFromWeb, purgeExpiredAccountRecovery
};
