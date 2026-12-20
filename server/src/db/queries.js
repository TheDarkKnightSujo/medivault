const db = require('./index');
const { normalizeReviewedMeasurements } = require('../services/measurementProvenance');
const { ReportDuplicateError, matchReportDuplicates } = require('../services/reportDuplicates');
const { createHash } = require('node:crypto');
const { v4: uuidv4 } = require('uuid');
const { normalizeBiomarkerId } = require('../services/biomarkerEvaluator');

const reportIndexFormat = 1;
const scopedReports = (grantId, clinicianId, revision, chat = false) => `
  (${grantId}::uuid IS NULL OR EXISTS (
    SELECT 1 FROM clinician_grants g
    WHERE g.id = ${grantId} AND g.vault_id = r.vault_id AND g.clinician_id = ${clinicianId}
      AND g.status = 'active' AND g.revision = ${revision} AND (g.access_ends_at IS NULL OR g.access_ends_at > NOW())
      ${chat ? 'AND g.allow_chat' : ''}
      AND (g.scope = 'reports' OR g.include_future OR r.created_at <= g.scope_set_at)
      AND (g.scope = 'all' OR (g.scope = 'reports' AND r.id = ANY(g.report_ids))
        OR (g.scope = 'dates' AND r.date_collected_epoch_ms >= EXTRACT(EPOCH FROM (g.date_from::timestamp AT TIME ZONE 'UTC')) * 1000
          AND r.date_collected_epoch_ms < EXTRACT(EPOCH FROM ((g.date_to + 1)::timestamp AT TIME ZONE 'UTC')) * 1000))
  ))
`;
const grantParams = grant => [grant?.id || null, grant?.clinicianId || null, grant?.revision || null];

function mapUserRow(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name || '',
    age: Number(u.age || 0),
    isMale: u.is_male !== undefined ? Boolean(u.is_male) : true,
    bloodGroup: u.blood_group || '',
    heightCm: Number(u.height_cm || 0),
    weightKg: Number(u.weight_kg || 0),
    medicalNotes: u.medical_notes || '',
    photoUri: u.photo_uri || null,
    emergencyContact: u.emergency_contact || '',
    email: u.email || '',
    googleUid: u.google_uid || '',
    phone: u.phone || '',
    themeMode: u.theme_mode || 'LIGHT',
    isLoggedIn: Boolean(u.is_logged_in),
    lastDriveSyncEpochMs: Number(u.last_drive_sync_epoch_ms || 0)
  };
}

// ================= USER QUERIES =================
async function getUserProfile(userId) {
  if (!userId) return null;
  const result = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
  if (result.rows.length === 0) return null;
  return mapUserRow(result.rows[0]);
}

async function updateUserProfile(userId, updates) {
  const current = await getUserProfile(userId);
  if (!current) return null;

  const name = updates.name !== undefined ? updates.name : current.name;
  const age = updates.age !== undefined ? Number(updates.age) : current.age;
  const isMale = updates.isMale !== undefined ? Boolean(updates.isMale) : current.isMale;
  const bloodGroup = updates.bloodGroup !== undefined ? updates.bloodGroup : current.bloodGroup;
  const heightCm = updates.heightCm !== undefined ? Number(updates.heightCm) : current.heightCm;
  const weightKg = updates.weightKg !== undefined ? Number(updates.weightKg) : current.weightKg;
  const medicalNotes = updates.medicalNotes !== undefined ? updates.medicalNotes : current.medicalNotes;
  const photoUri = updates.photoUri !== undefined ? updates.photoUri : current.photoUri;
  const emergencyContact = updates.emergencyContact !== undefined ? updates.emergencyContact : current.emergencyContact;
  const email = updates.email !== undefined ? updates.email : current.email;
  const googleUid = updates.googleUid !== undefined ? updates.googleUid : current.googleUid;
  const phone = updates.phone !== undefined ? updates.phone : current.phone;
  const themeMode = updates.themeMode !== undefined ? updates.themeMode : current.themeMode;
  const isLoggedIn = updates.isLoggedIn !== undefined ? Boolean(updates.isLoggedIn) : current.isLoggedIn;
  const lastDriveSyncEpochMs = updates.lastDriveSyncEpochMs !== undefined
    ? Number(updates.lastDriveSyncEpochMs)
    : current.lastDriveSyncEpochMs;

  await db.query(`
    UPDATE users SET
      name = $1,
      age = $2,
      is_male = $3,
      blood_group = $4,
      height_cm = $5,
      weight_kg = $6,
      medical_notes = $7,
      photo_uri = $8,
      emergency_contact = $9,
      email = $10,
      google_uid = $11,
      phone = $12,
      theme_mode = $13,
      is_logged_in = $14,
      last_drive_sync_epoch_ms = $15,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = $16
  `, [
    name, age, isMale, bloodGroup, heightCm, weightKg, medicalNotes, photoUri,
    emergencyContact, email, googleUid, phone, themeMode, isLoggedIn, lastDriveSyncEpochMs, userId
  ]);

  return getUserProfile(userId);
}

async function findOrCreateVerifiedEmailUser({ email, name, photoUri = null }) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await findUserByEmail(normalizedEmail);
  if (existing) {
    const result = await db.query('UPDATE users SET is_logged_in = true, is_email_verified = true WHERE id = $1 RETURNING *', [existing.id]);
    return mapUserRow(result.rows[0]);
  }

  const emailHash = createHash('sha256').update(normalizedEmail).digest('hex');
  const userId = 'usr_' + emailHash.slice(0, 48);
  await db.query(
    'INSERT INTO users (id, name, email, photo_uri, is_logged_in, is_email_verified) VALUES ($1, $2, $3, $4, true, true) ON CONFLICT (id) DO NOTHING',
    [userId, name || 'MediVault User', normalizedEmail, photoUri]
  );
  return getUserProfile(userId);
}

// ================= REPORT & MEASUREMENT QUERIES =================
// Read each report and its measurements in one snapshot without loading attachment bytes.
const reportFields = `
  r.id, r.user_id, r.vault_id, r.title, r.lab_name, r.date_collected_epoch_ms, r.notes,
  s.filename AS source_filename,
  COALESCE((
    SELECT json_agg(json_build_object('id', m.biomarker_id, 'value', m.val, 'provenance', m.provenance) ORDER BY m.created_at, m.id)
    FROM measurements m WHERE m.report_id = r.id
  ), '[]'::json) AS measurements
`;

function mapReportRow(row) {
  const rawMeasurements = Object.fromEntries(row.measurements
    .filter(item => item.value !== null)
    .map(item => [normalizeBiomarkerId(item.id), Number(item.value)]));
  const measurementRecords = row.measurements.filter(item => item.provenance)
    .map(item => ({ ...item.provenance, normalizedValue: item.value === null ? null : Number(item.value) }));
  return {
    id: row.id,
    userId: row.user_id,
    vaultId: row.vault_id,
    title: row.title,
    labName: row.lab_name,
    dateCollectedEpochMs: Number(row.date_collected_epoch_ms),
    notes: row.notes || '',
    sourceFilename: row.source_filename || null,
    rawMeasurements,
    measurementRecords
  };
}

async function getAllReports(vaultId, executor = db, grant = null) {
  if (!vaultId) return [];
  const result = await executor.query(`
    SELECT ${reportFields} FROM reports r
    LEFT JOIN report_sources s ON s.report_id = r.id
    WHERE r.vault_id = $1 AND ${scopedReports('$2', '$3', '$4')}
    ORDER BY r.date_collected_epoch_ms DESC
  `, [vaultId, ...grantParams(grant)]);
  return result.rows.map(mapReportRow);
}

async function getSelectedReports(vaultId, selection, limit) {
  const byIds = selection.kind === 'reports';
  const selected = byIds ? selection.reportIds : null;
  const from = byIds ? null : selection.fromEpochMs;
  const before = byIds ? null : selection.beforeEpochMs;
  const result = await db.query(`
    SELECT ${reportFields} FROM reports r
    LEFT JOIN report_sources s ON s.report_id = r.id
    WHERE r.vault_id = $1 AND ($2::text[] IS NULL OR r.id = ANY($2))
      AND ($3::bigint IS NULL OR r.date_collected_epoch_ms >= $3)
      AND ($4::bigint IS NULL OR r.date_collected_epoch_ms < $4)
    ORDER BY r.date_collected_epoch_ms DESC, r.id DESC
    LIMIT $5
  `, [vaultId, selected, from, before, limit]);
  return result.rows.map(mapReportRow);
}

async function getReportById(reportId, vaultId = null, executor = db) {
  const result = await executor.query(`
    SELECT ${reportFields} FROM reports r
    LEFT JOIN report_sources s ON s.report_id = r.id
    WHERE r.id = $1 AND ($2::text IS NULL OR r.vault_id = $2)
  `, [reportId, vaultId]);
  return result.rows[0] ? mapReportRow(result.rows[0]) : null;
}

async function getReportOriginal(reportId, vaultId) {
  const result = await db.query(`
    SELECT s.filename, s.mime_type AS "mimeType", s.original_file AS file
    FROM report_sources s JOIN reports r ON r.id = s.report_id
    WHERE r.id = $1 AND r.vault_id = $2 AND s.original_file IS NOT NULL
  `, [reportId, vaultId]);
  return result.rows[0] || null;
}

async function insertMeasurements(client, reportId, measurements, records = []) {
  const measurementsById = new Map();
  for (const [id, value] of Object.entries(measurements || {})) {
    if (value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value))) {
      measurementsById.set(normalizeBiomarkerId(id), Number(value));
    }
  }

  const provenanceById = new Map();
  for (const record of records) {
    measurementsById.set(record.biomarkerId, record.normalizedValue);
    provenanceById.set(record.biomarkerId, record);
  }

  for (const [id, value] of measurementsById) {
    await client.query(
      'INSERT INTO measurements (id, report_id, biomarker_id, val, provenance) VALUES ($1, $2, $3, $4, $5)',
      [uuidv4(), reportId, id, value, provenanceById.get(id) || null]
    );
  }
}

async function saveReportSource(client, reportId, source) {
  await client.query(`
    INSERT INTO report_sources (report_id, filename, mime_type, original_file, extracted_text, file_fingerprint)
    VALUES ($1, $2, $3, $4, $5, encode(sha256($4::bytea), 'hex'))
    ON CONFLICT (report_id) DO UPDATE SET
      filename = COALESCE(EXCLUDED.filename, report_sources.filename),
      mime_type = COALESCE(EXCLUDED.mime_type, report_sources.mime_type),
      original_file = COALESCE(EXCLUDED.original_file, report_sources.original_file),
      file_fingerprint = COALESCE(EXCLUDED.file_fingerprint, report_sources.file_fingerprint),
      extracted_text = EXCLUDED.extracted_text
  `, [reportId, source.filename || null, source.mimeType || null, source.file || null, source.text]);
}

async function getReportFileDuplicates(vaultId, file, executor = db) {
  if (!file) return [];
  const fingerprint = createHash('sha256').update(file).digest('hex');
  const { rows } = await executor.query(`
    SELECT r.id, r.title, r.date_collected_epoch_ms
    FROM report_sources s JOIN reports r ON r.id = s.report_id
    WHERE r.vault_id = $1 AND s.file_fingerprint = $2
    ORDER BY r.date_collected_epoch_ms DESC, r.id
    LIMIT 5
  `, [vaultId, fingerprint]);
  return rows.map(row => ({
    id: row.id, title: row.title, dateCollectedEpochMs: Number(row.date_collected_epoch_ms), exact: true
  }));
}

async function createReport(vaultId, reportData, executor = db, actorId = vaultId) {
  const { title, labName, dateCollectedEpochMs, notes, measurements, measurementRecords, source, requestId, allowDuplicate } = reportData;
  const reportId = requestId
    ? 'rep_' + createHash('sha256').update(JSON.stringify(vaultId === actorId ? [vaultId, requestId] : [vaultId, actorId, requestId])).digest('hex').slice(0, 48)
    : 'rep_' + uuidv4();
  const write = async client => {
    if (allowDuplicate === false) {
      await client.query('SELECT id FROM vaults WHERE id = $1 FOR UPDATE', [vaultId]);
      const previous = await getReportById(reportId, vaultId, client);
      if (previous) return previous;
      const exact = await getReportFileDuplicates(vaultId, source?.file, client);
      const matches = matchReportDuplicates(reportData, await getAllReports(vaultId, client), exact.map(report => report.id));
      if (matches.length) throw new ReportDuplicateError(matches);
    }
    const inserted = await client.query(`
      INSERT INTO reports (id, user_id, title, lab_name, date_collected_epoch_ms, notes, vault_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (id) DO NOTHING
    `, [reportId, actorId, title || 'Blood Test Report', labName || 'Standard Diagnostics', dateCollectedEpochMs || Date.now(), notes || '', vaultId]);

    if (inserted.rowCount) {
      if (measurements || measurementRecords) await insertMeasurements(client, reportId, measurements, measurementRecords);
      if (source) await saveReportSource(client, reportId, source);
      if (requestId) await client.query('DELETE FROM report_drafts WHERE id::text = $1 AND user_id = $2 AND vault_id = $3', [requestId, actorId, vaultId]);
    }
    return getReportById(reportId, vaultId, client);
  };
  return executor === db ? db.transaction(write) : write(executor);
}

async function updateReport(reportId, reportData, vaultId = null) {
  const { title, labName, dateCollectedEpochMs, notes, measurements, measurementRecords, source } = reportData;
  return db.transaction(async client => {
    const result = await client.query(`
      UPDATE reports SET
        title = COALESCE($1, title),
        lab_name = COALESCE($2, lab_name),
        date_collected_epoch_ms = COALESCE($3, date_collected_epoch_ms),
        notes = CASE WHEN $4 THEN $5 ELSE notes END,
        updated_at = CURRENT_TIMESTAMP,
        index_revision = index_revision + 1,
        next_index_attempt_at = CURRENT_TIMESTAMP
      WHERE id = $6 AND ($7::text IS NULL OR vault_id = $7)
    `, [title, labName, dateCollectedEpochMs, notes !== undefined, notes, reportId, vaultId]);
    if (!result.rowCount) return null;

    if (measurementRecords || measurements) {
      // Old clients can update legacy readings without discarding reviewed values.
      const preserved = !measurementRecords ? (await getReportById(reportId, vaultId, client)).measurementRecords : [];
      await client.query('DELETE FROM measurements WHERE report_id = $1', [reportId]);
      await insertMeasurements(client, reportId, measurements, measurementRecords || preserved);
    }
    if (source) await saveReportSource(client, reportId, source);
    return getReportById(reportId, vaultId, client);
  });
}

async function restoreReports(vaultId, reports, measurementsMap, actorId = vaultId) {
  return db.transaction(async client => {
    // Serialize restores for this vault so repeated or overlapping restores cannot duplicate a report.
    await client.query('SELECT id FROM vaults WHERE id = $1 FOR UPDATE', [vaultId]);
    const existing = await client.query('SELECT title, lab_name, date_collected_epoch_ms FROM reports WHERE vault_id = $1', [vaultId]);
    const keys = new Set(existing.rows.map(row => JSON.stringify([row.title, row.lab_name, Number(row.date_collected_epoch_ms)])));
    let restoredCount = 0;
    for (const report of reports) {
      const key = JSON.stringify([report.title, report.labName, Number(report.dateCollectedEpochMs)]);
      if (keys.has(key)) continue;
      await createReport(vaultId, { ...report, source: undefined, requestId: undefined, allowDuplicate: undefined,
        measurementRecords: report.measurementRecords ? normalizeReviewedMeasurements(report.measurementRecords) : undefined,
        measurements: measurementsMap[report.id] || report.rawMeasurements }, client, actorId);
      keys.add(key);
      restoredCount++;
    }
    return restoredCount;
  });
}

async function deleteReport(reportId, vaultId = null) {
  const result = vaultId
    ? await db.query('DELETE FROM reports WHERE id = $1 AND vault_id = $2', [reportId, vaultId])
    : await db.query('DELETE FROM reports WHERE id = $1', [reportId]);
  return result.rowCount > 0;
}

// ================= BIOMARKER TRENDS =================
async function getBiomarkerTrendPoints(vaultId, biomarkerId, grant = null) {
  const canonical = normalizeBiomarkerId(biomarkerId);
  const query = `
    SELECT
      r.id as report_id,
      r.title as report_title,
      r.lab_name,
      r.date_collected_epoch_ms as date_epoch_ms,
      m.val as value,
      m.provenance
    FROM reports r
    JOIN measurements m ON r.id = m.report_id
    WHERE r.vault_id = $1 AND m.val IS NOT NULL AND ${scopedReports('$4', '$5', '$6', true)} AND (
      m.biomarker_id = $2
      OR m.biomarker_id = $3
      OR ($3 = 'vitamin_b12' AND m.biomarker_id = 'b12')
    )
    ORDER BY r.date_collected_epoch_ms ASC
  `;

  const res = await db.query(query, [vaultId, biomarkerId, canonical, ...grantParams(grant)]);
  return res.rows.map(r => ({
    reportId: r.report_id,
    reportTitle: r.report_title,
    labName: r.lab_name,
    dateEpochMs: Number(r.date_epoch_ms),
    value: Number(r.value),
    provenance: r.provenance ? { ...r.provenance, normalizedValue: Number(r.value) } : null
  }));
}

// ================= EMAIL & PASSWORD AUTH QUERIES =================
async function findUserByEmail(email) {
  if (!email) return null;
  const res = await db.query('SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 2', [email.trim().toLowerCase()]);
  if (res.rows.length === 0) return null;
  if (res.rows.length > 1) throw new Error('Multiple accounts have the same sign-in email.');
  const u = res.rows[0];
  return {
    ...mapUserRow(u),
    passwordHash: u.password_hash || '',
    passwordEmailVerified: u.password_email_verified
  };
}

async function registerVerifiedPassword(email, passwordHash, name) {
  const user = await findOrCreateVerifiedEmailUser({ email, name });
  const result = await db.query(
    'UPDATE users SET password_hash = $2, password_email_verified = true, is_email_verified = true WHERE id = $1 AND NOT password_email_verified RETURNING *',
    [user.id, passwordHash]
  );
  return mapUserRow(result.rows[0]);
}

// ================= EMAIL VERIFICATION QUERIES =================
async function saveEmailVerificationCode(email, code, ttlMs = 10 * 60 * 1000) {
  const normalizedEmail = email.trim().toLowerCase();
  const expiresAt = Date.now() + ttlMs;
  await db.query(`
    INSERT INTO email_verifications (email, code, expires_at, is_verified, created_at)
    VALUES ($1, $2, $3, false, CURRENT_TIMESTAMP)
    ON CONFLICT (email) DO UPDATE SET code = $2, expires_at = $3, is_verified = false, created_at = CURRENT_TIMESTAMP
  `, [normalizedEmail, code, expiresAt]);
}

async function verifyEmailCode(email, code) {
  const normalizedEmail = email.trim().toLowerCase();
  const result = await db.query(
    'UPDATE email_verifications SET is_verified = true WHERE email = $1 AND code = $2 AND expires_at > $3 AND NOT is_verified',
    [normalizedEmail, code, Date.now()]
  );
  return result.rowCount === 1;
}

// ================= RAG VECTOR QUERIES (Pillar 3) =================
async function insertDocumentChunk(chunk, executor = db) {
  const { id, userId, reportId, chunkText, metadata, embedding } = chunk;
  const chunkId = id || `chk_${Date.now()}_${uuidv4().substring(0, 6)}`;
  const vectorString = Array.isArray(embedding) ? `[${embedding.join(',')}]` : embedding;

  await executor.query(`
    INSERT INTO document_chunks (id, user_id, report_id, chunk_text, metadata, embedding)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (id) DO UPDATE SET
      chunk_text = $4,
      metadata = $5,
      embedding = $6
  `, [chunkId, userId, reportId, chunkText, JSON.stringify(metadata || {}), vectorString]);

  return chunkId;
}

async function deleteDocumentChunksByReportId(reportId) {
  const res = await db.query('DELETE FROM document_chunks WHERE report_id = $1', [reportId]);
  return res.rowCount;
}

async function findSimilarChunks(vaultId, queryVector, limit, provider, grant = null) {
  const vectorString = Array.isArray(queryVector) ? `[${queryVector.join(',')}]` : queryVector;
  const query = `
    SELECT
      c.id,
      c.report_id,
      c.chunk_text,
      c.metadata,
      r.title as report_title,
      r.lab_name as lab_name,
      r.date_collected_epoch_ms,
      (c.embedding <=> $1) as distance
    FROM document_chunks c
    JOIN reports r ON c.report_id = r.id
    WHERE r.vault_id = $2 AND ${scopedReports('$6', '$7', '$8', true)} AND r.indexed_revision = r.index_revision AND r.index_provider = $4 AND r.index_format = $5
    ORDER BY c.embedding <=> $1 ASC
    LIMIT $3
  `;
  const res = await db.query(query, [vectorString, vaultId, limit, provider, reportIndexFormat, ...grantParams(grant)]);
  return res.rows.map(r => ({
    id: r.id,
    reportId: r.report_id,
    reportTitle: r.report_title || 'Medical Report',
    labName: r.lab_name || 'Standard Lab',
    dateCollectedEpochMs: Number(r.date_collected_epoch_ms || 0),
    chunkText: r.chunk_text,
    metadata: r.metadata,
    distance: Number(r.distance),
    similarityScore: Number(Math.max(0, 1 - Number(r.distance)).toFixed(4))
  }));
}

async function searchReportText(vaultId, question, grant) {
  const result = await db.query(`
    SELECT r.id, r.title, r.lab_name, r.date_collected_epoch_ms, c.chunk_text,
      ts_rank(to_tsvector('english', c.chunk_text), q) AS rank
    FROM document_chunks c JOIN reports r ON c.report_id = r.id
    CROSS JOIN plainto_tsquery('english', $2) q
    WHERE r.vault_id = $1 AND r.indexed_revision = r.index_revision
      AND ${scopedReports('$3', '$4', '$5', true)}
      AND to_tsvector('english', c.chunk_text) @@ q
    ORDER BY rank DESC, r.date_collected_epoch_ms DESC LIMIT 5
  `, [vaultId, question, ...grantParams(grant)]);
  return result.rows.map(row => ({
    reportId: row.id, reportTitle: row.title, labName: row.lab_name,
    dateCollectedEpochMs: Number(row.date_collected_epoch_ms),
    chunkText: row.chunk_text, similarityScore: 0
  }));
}

async function getChunksCount(vaultId, provider) {
  const res = await db.query(`
    SELECT COUNT(*) as cnt FROM document_chunks c JOIN reports r ON r.id = c.report_id
    WHERE r.vault_id = $1 AND r.indexed_revision = r.index_revision AND r.index_provider = $2 AND r.index_format = $3
  `, [vaultId, provider, reportIndexFormat]);
  return Number(res.rows[0]?.cnt || 0);
}

async function claimPendingReport(provider) {
  const result = await db.query(`
    WITH pending AS (
      SELECT id FROM reports
      WHERE (indexed_revision < index_revision OR index_provider IS DISTINCT FROM $1 OR index_format <> $2)
        AND next_index_attempt_at <= CURRENT_TIMESTAMP
      ORDER BY next_index_attempt_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE reports r SET next_index_attempt_at = CURRENT_TIMESTAMP + INTERVAL '5 minutes'
    FROM pending WHERE r.id = pending.id
    RETURNING r.id, r.vault_id, r.index_revision
  `, [provider, reportIndexFormat]);
  return result.rows[0] || null;
}

async function getReportIndexInput(reportId, vaultId) {
  const result = await db.query(`
    SELECT ${reportFields}, s.extracted_text, u.is_male, r.index_revision
    FROM reports r LEFT JOIN users u ON u.id = r.vault_id
    LEFT JOIN report_sources s ON s.report_id = r.id
    WHERE r.id = $1 AND r.vault_id = $2
  `, [reportId, vaultId]);
  const row = result.rows[0];
  return row ? { report: mapReportRow(row), text: row.extracted_text || '', isMale: row.is_male, revision: row.index_revision } : null;
}

async function replaceReportIndex(vaultId, reportId, revision, provider, chunks) {
  return db.transaction(async client => {
    const result = await client.query(`
      UPDATE reports SET indexed_revision = $3, index_provider = $4, index_format = $5, next_index_attempt_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND vault_id = $2 AND index_revision = $3
        AND (indexed_revision < $3 OR index_provider IS DISTINCT FROM $4 OR index_format <> $5)
      RETURNING user_id
    `, [reportId, vaultId, revision, provider, reportIndexFormat]);
    if (!result.rowCount) return 0;
    await client.query('DELETE FROM document_chunks WHERE report_id = $1', [reportId]);
    for (const chunk of chunks) await insertDocumentChunk({ ...chunk, userId: result.rows[0].user_id, reportId }, client);
    return chunks.length;
  });
}

async function queueUserReportsForIndexing(vaultId) {
  const result = await db.query(`
    UPDATE reports SET index_revision = index_revision + 1, next_index_attempt_at = CURRENT_TIMESTAMP
    WHERE vault_id = $1
  `, [vaultId]);
  return result.rowCount;
}

async function getIndexBacklog(provider) {
  const { rows } = await db.query(
    'SELECT COUNT(*) AS pending, COALESCE(EXTRACT(EPOCH FROM NOW() - MIN(updated_at)), 0) AS age ' +
    'FROM reports WHERE indexed_revision < index_revision OR index_provider IS DISTINCT FROM $1 OR index_format <> $2',
    [provider, reportIndexFormat]
  );
  return rows[0];
}

async function getPendingReportCount(vaultId, provider) {
  const result = await db.query(
    'SELECT COUNT(*) AS count FROM reports WHERE vault_id = $1 AND (indexed_revision < index_revision OR index_provider IS DISTINCT FROM $2 OR index_format <> $3)',
    [vaultId, provider, reportIndexFormat]
  );
  return Number(result.rows[0].count);
}

// ================= SESSION QUERIES IMPLEMENTATION (jti-based) =================
async function createSession(jti, userId, expiresAt, verifiedPasswordHash) {
  if (!jti || !userId || !expiresAt) return false;
  const write = executor => executor.query(`
    INSERT INTO sessions (jti, user_id, expires_at, revoked)
    VALUES ($1, $2, $3, false)
    ON CONFLICT (jti) DO UPDATE SET user_id = $2, expires_at = $3, revoked = false, created_at = CURRENT_TIMESTAMP
  `, [jti, userId, Number(expiresAt)]);
  if (verifiedPasswordHash === undefined) {
    await write(db);
    return true;
  }
  return db.transaction(async client => {
    const check = await client.query('SELECT id FROM users WHERE id = $1 AND password_hash = $2 FOR UPDATE', [userId, verifiedPasswordHash]);
    if (!check.rowCount) return false;
    await write(client);
    return true;
  });
}

async function invalidateSession(jti) {
  if (!jti) return false;
  const res = await db.query('UPDATE sessions SET revoked = true WHERE jti = $1', [jti]);
  return res.rowCount > 0;
}

async function invalidateSessionsForUser(userId) {
  if (!userId) return false;
  const res = await db.query('UPDATE sessions SET revoked = true WHERE user_id = $1', [userId]);
  return res.rowCount > 0;
}

async function isSessionValid(jti, userId) {
  if (!jti) return false;
  const res = await db.query('SELECT jti, expires_at, revoked FROM sessions WHERE jti = $1 AND user_id = $2', [jti, userId]);
  if (res.rows.length === 0) return false;
  const row = res.rows[0];
  if (row.revoked) return false;
  if (Number(row.expires_at) < Date.now()) return false;
  return true;
}

function deleteExpiredDrafts() {
  return db.query('DELETE FROM report_drafts WHERE expires_at <= CURRENT_TIMESTAMP');
}

module.exports = {
  deleteExpiredDrafts,
  getUserProfile,
  updateUserProfile,
  findOrCreateVerifiedEmailUser,
  getAllReports,
  getSelectedReports,
  getReportById,
  getReportOriginal,
  restoreReports,
  getReportFileDuplicates,
  createReport,
  updateReport,
  deleteReport,
  getBiomarkerTrendPoints,
  findUserByEmail,
  registerVerifiedPassword,
  saveEmailVerificationCode,
  verifyEmailCode,
  createSession,
  invalidateSession,
  invalidateSessionsForUser,
  isSessionValid,
  insertDocumentChunk,
  deleteDocumentChunksByReportId,
  findSimilarChunks,
  searchReportText,
  getChunksCount,
  claimPendingReport,
  getReportIndexInput,
  replaceReportIndex,
  queueUserReportsForIndexing,
  getPendingReportCount
};
