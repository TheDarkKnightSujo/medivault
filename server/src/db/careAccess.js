const db = require('./index');
const { randomUUID } = require('node:crypto');
const { audit } = require('./vaultAccess');

function mapGrant(row) {
  return {
    id: row.id, vaultId: row.vault_id, clinicianEmail: row.clinician_email, allowChat: row.allow_chat,
    status: row.effective_status || row.status,
    patientName: row.patient_name || undefined, patientEmail: row.patient_email || undefined,
    expiresAt: row.expires_at, accessEndsAt: row.access_ends_at, scope: row.scope,
    reportIds: row.report_ids, dateFrom: row.date_from_text, dateTo: row.date_to_text,
    includeFuture: row.include_future, revision: row.revision
  };
}

const dateFields = 'date_from::text AS date_from_text, date_to::text AS date_to_text';
const statusField = `CASE WHEN (status = 'pending' AND expires_at <= NOW())
  OR (status = 'active' AND access_ends_at <= NOW()) THEN 'expired' ELSE status END AS effective_status`;
const patientFields = "CASE WHEN v.kind = 'family' THEN v.name ELSE patient.name END AS patient_name, CASE WHEN v.kind = 'personal' THEN patient.email END AS patient_email";

async function listGrants(actorId, vaultId) {
  const [outgoing, incoming] = await Promise.all([
    vaultId ? db.query(`
      SELECT g.*, ${dateFields}, ${statusField}
      FROM clinician_grants g WHERE vault_id = $1 ORDER BY updated_at DESC
    `, [vaultId]) : { rows: [] },
    db.query(`
      SELECT g.*, ${dateFields}, ${patientFields}
      FROM clinician_grants g
      JOIN vaults v ON v.id = g.vault_id JOIN users patient ON patient.id = v.owner_user_id
      JOIN users clinician ON clinician.id = $1
      WHERE (g.status = 'active' AND g.clinician_id = clinician.id AND (g.access_ends_at IS NULL OR g.access_ends_at > NOW()))
        OR (g.status = 'pending' AND g.clinician_email = LOWER(TRIM(clinician.email))
            AND g.expires_at > NOW() AND (g.access_ends_at IS NULL OR g.access_ends_at > NOW())
            AND v.owner_user_id <> clinician.id)
      ORDER BY g.updated_at DESC
    `, [actorId])
  ]);
  return { outgoing: outgoing.rows.map(mapGrant), incoming: incoming.rows.map(mapGrant) };
}

async function validateSelectedReports(client, vaultId, scope) {
  if (scope?.scope !== 'reports') return true;
  const result = await client.query('SELECT id FROM reports WHERE vault_id = $1 AND id = ANY($2::text[])', [vaultId, scope.reportIds]);
  return result.rowCount === scope.reportIds.length;
}

function scopeValues(scope) {
  return [scope.scope, scope.reportIds, scope.dateFrom, scope.dateTo, scope.includeFuture, scope.accessEndsAt];
}

async function invite(vaultId, actorId, email, allowChat, scope) {
  return db.transaction(async client => {
    if (!await validateSelectedReports(client, vaultId, scope)) return null;
    const result = await client.query(`
      INSERT INTO clinician_grants (id, vault_id, patient_id, clinician_email, allow_chat, scope, report_ids, date_from, date_to, include_future, access_ends_at)
      SELECT $1::uuid, v.id, actor.id, $4::text, $5::boolean, $6::text, $7::text[], $8::date, $9::date, $10::boolean, $11::timestamptz
      FROM vaults v JOIN users actor ON actor.id = $3 JOIN users owner ON owner.id = v.owner_user_id
      WHERE v.id = $2 AND LOWER(TRIM(actor.email)) <> $4::text AND LOWER(TRIM(owner.email)) <> $4::text
      ON CONFLICT (vault_id, clinician_email) DO UPDATE SET id = EXCLUDED.id, patient_id = EXCLUDED.patient_id,
        clinician_id = NULL, allow_chat = EXCLUDED.allow_chat, status = 'pending',
        expires_at = EXCLUDED.expires_at, updated_at = NOW(), scope = EXCLUDED.scope,
        report_ids = EXCLUDED.report_ids, date_from = EXCLUDED.date_from, date_to = EXCLUDED.date_to,
        include_future = EXCLUDED.include_future, access_ends_at = EXCLUDED.access_ends_at,
        scope_set_at = NOW(), revision = clinician_grants.revision + 1
      WHERE clinician_grants.status IN ('declined', 'revoked')
        OR (clinician_grants.status = 'pending' AND clinician_grants.expires_at <= NOW())
        OR clinician_grants.access_ends_at <= NOW()
      RETURNING *, ${dateFields}
    `, [randomUUID(), vaultId, actorId, email, allowChat, ...scopeValues(scope)]);
    if (!result.rows[0]) return null;
    await audit(vaultId, actorId, 'clinician.invite', result.rows[0].id, 'success', client);
    return mapGrant(result.rows[0]);
  });
}

async function respondToInvite(id, clinicianId, accept) {
  return db.transaction(async client => {
    const result = await client.query(`
      UPDATE clinician_grants g SET clinician_id = clinician.id, status = $3, updated_at = NOW()
      FROM users clinician, vaults v
      WHERE g.id = $1 AND clinician.id = $2 AND v.id = g.vault_id AND v.owner_user_id <> clinician.id
        AND g.clinician_email = LOWER(TRIM(clinician.email))
        AND g.status = 'pending' AND g.expires_at > NOW()
        AND (g.access_ends_at IS NULL OR g.access_ends_at > NOW())
      RETURNING g.*, ${dateFields}
    `, [id, clinicianId, accept ? 'active' : 'declined']);
    if (!result.rows[0]) return null;
    await audit(result.rows[0].vault_id, clinicianId, accept ? 'clinician.accept' : 'clinician.decline', id, 'success', client);
    return { ...mapGrant(result.rows[0]), invitedBy: result.rows[0].patient_id };
  });
}

async function setPermissions(id, vaultId, actorId, allowChat, scope) {
  return db.transaction(async client => {
    if (!await validateSelectedReports(client, vaultId, scope)) return null;
    const result = await client.query(`
      UPDATE clinician_grants SET allow_chat = $3, updated_at = NOW(), revision = revision + 1,
        scope = COALESCE($4::text, scope), report_ids = COALESCE($5::text[], report_ids),
        date_from = CASE WHEN $4::text IS NULL THEN date_from ELSE $6::date END,
        date_to = CASE WHEN $4::text IS NULL THEN date_to ELSE $7::date END,
        scope_set_at = CASE WHEN include_future AND $8::boolean = false THEN NOW() ELSE scope_set_at END,
        include_future = COALESCE($8::boolean, include_future),
        access_ends_at = CASE WHEN $4::text IS NULL THEN access_ends_at ELSE $9::timestamptz END
      WHERE id = $1 AND vault_id = $2
        AND (status = 'active' OR (status = 'pending' AND expires_at > NOW()))
        AND (access_ends_at IS NULL OR access_ends_at > NOW())
      RETURNING *, ${dateFields}
    `, [id, vaultId, allowChat, ...(scope ? scopeValues(scope) : Array(6).fill(null))]);
    if (!result.rows[0]) return null;
    await audit(vaultId, actorId, 'clinician.permissions', id, 'success', client);
    return mapGrant(result.rows[0]);
  });
}

async function revoke(id, vaultId, actorId) {
  return db.transaction(async client => {
    const result = await client.query(`
      UPDATE clinician_grants SET status = 'revoked', updated_at = NOW(), revision = revision + 1
      WHERE id = $1 AND vault_id = $2 AND status IN ('active', 'pending') RETURNING clinician_email
    `, [id, vaultId]);
    if (result.rowCount) await audit(vaultId, actorId, 'clinician.revoke', id, 'success', client);
    return result.rows[0] || null;
  });
}

async function getActiveGrant(id, clinicianId) {
  const result = await db.query(`
    SELECT g.*, ${dateFields}, ${patientFields}
    FROM clinician_grants g JOIN vaults v ON v.id = g.vault_id JOIN users patient ON patient.id = v.owner_user_id
    WHERE g.id = $1 AND g.clinician_id = $2 AND g.status = 'active' AND (g.access_ends_at IS NULL OR g.access_ends_at > NOW())
  `, [id, clinicianId]);
  const row = result.rows[0];
  return row ? { vaultId: row.vault_id, patientId: row.patient_id, grant: { ...mapGrant(row), clinicianId } } : null;
}

async function auditGrantResult(vaultId, clinicianId, grantId, revision, requireChat) {
  const action = requireChat ? 'clinician.chat' : 'clinician.read';
  const result = await db.query(`
    INSERT INTO vault_audit_events (vault_id, actor_user_id, action, target_id, outcome)
    SELECT v.id, $2::text, $5::text, $3::uuid::text, CASE WHEN EXISTS (
      SELECT 1 FROM clinician_grants g WHERE g.id = $3 AND g.vault_id = v.id AND g.clinician_id = $2::text
        AND g.status = 'active' AND g.revision = $4::integer AND (g.access_ends_at IS NULL OR g.access_ends_at > NOW())
        AND (NOT $6::boolean OR g.allow_chat)
    ) THEN 'success' ELSE 'denied' END
    FROM vaults v WHERE v.id = $1 RETURNING outcome
  `, [vaultId, clinicianId, grantId, revision, action, requireChat]);
  return result.rows[0]?.outcome === 'success';
}

module.exports = { listGrants, invite, respondToInvite, setPermissions, revoke, getActiveGrant, auditGrantResult };
