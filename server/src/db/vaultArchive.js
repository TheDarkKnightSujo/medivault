const { randomUUID } = require('node:crypto');
const db = require('./index');
const { audit } = require('./vaultAccess');
const { buildArchive, checksum, sha256, RecoveryError, MAX_ARCHIVE_BYTES, MAX_REPORTS } = require('../services/vaultArchive');

async function ownedVault(client, vaultId, userId, lock = false) {
  const { rows: [vault] } = await client.query(
    'SELECT id, name, kind FROM vaults WHERE id = $1 AND owner_user_id = $2' + (lock ? ' FOR UPDATE' : ''),
    [vaultId, userId]
  );
  if (!vault) throw new RecoveryError(404, 'Only the vault owner can back up or restore this vault.');
  return vault;
}

async function archiveSizeEstimate(client, vaultId) {
  const { rows: [size] } = await client.query(`
    SELECT COUNT(*)::int AS count, COALESCE(SUM(
      512 + octet_length(r.title) + octet_length(r.lab_name) + COALESCE(octet_length(r.notes), 0)
      + COALESCE(octet_length(s.extracted_text), 0) + COALESCE(octet_length(s.original_file) * 4::bigint / 3 + 4, 0)
      + COALESCE(m.bytes, 0)
    ), 0) AS bytes FROM reports r
    LEFT JOIN report_sources s ON s.report_id = r.id
    LEFT JOIN LATERAL (
      SELECT SUM(160 + octet_length(biomarker_id) + COALESCE(octet_length(provenance::text), 0)) AS bytes
      FROM measurements WHERE report_id = r.id
    ) m ON true
    WHERE r.vault_id = $1
  `, [vaultId]);
  if (size.count > MAX_REPORTS || Number(size.bytes) > MAX_ARCHIVE_BYTES) {
    throw new RecoveryError(413, 'This vault exceeds the backup limit of 1,000 reports or 48 MiB.');
  }
  return Number(size.bytes);
}

async function loadRecords(client, vaultId, originals = false) {
  const { rows } = await client.query(`
    SELECT COALESCE(r.archive_record_id, r.id) AS id, r.title, r.lab_name AS "labName",
      r.date_collected_epoch_ms AS "dateCollectedEpochMs", COALESCE(r.notes, '') AS notes,
      COALESCE(m.readings, '[]'::jsonb) AS measurements,
      s.report_id AS source_id, s.filename, s.mime_type, s.extracted_text,
      s.file_fingerprint AS sha256 ${originals ? ', s.original_file' : ''}
    FROM reports r
    LEFT JOIN report_sources s ON s.report_id = r.id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
        'id', biomarker_id, 'value', val,
        'provenance', CASE WHEN provenance IS NULL THEN NULL
          ELSE provenance || jsonb_build_object('normalizedValue', val) END
      ) ORDER BY biomarker_id COLLATE "C") AS readings
      FROM (
        SELECT DISTINCT ON (biomarker_id) biomarker_id, val, provenance
        FROM measurements WHERE report_id = r.id
        ORDER BY biomarker_id, created_at DESC NULLS LAST, id DESC
      ) latest
    ) m ON true
    WHERE r.vault_id = $1
    ORDER BY r.id
  `, [vaultId]);
  return rows.map(({ source_id, filename, mime_type, extracted_text, sha256: fingerprint, original_file, ...report }) => ({
    ...report, dateCollectedEpochMs: Number(report.dateCollectedEpochMs),
    source: source_id ? {
      filename, mimeType: mime_type, text: extracted_text,
      fileBase64: original_file?.toString('base64') ?? null,
      sha256: original_file ? sha256(original_file) : fingerprint
    } : null
  }));
}

async function snapshotArchive(client, vault) {
  return buildArchive(vault, await loadRecords(client, vault.id, true));
}

async function prepareBackup(vaultId, userId) {
  return db.transaction(async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const vault = await ownedVault(client, vaultId, userId);
    await archiveSizeEstimate(client, vaultId);
    return snapshotArchive(client, vault);
  });
}

const measurementOrder = (a, b) => Buffer.compare(Buffer.from(a.id), Buffer.from(b.id));

function reportContent(report) {
  const { id, ...content } = report;
  if (content.source) content.source = { ...content.source, fileBase64: null };
  content.measurements = [...content.measurements].sort(measurementOrder);
  return checksum(content);
}

const legacyRecordKey = report => JSON.stringify([report.title, report.labName, report.dateCollectedEpochMs]);

function planRestore(archive, existing) {
  const byId = new Map(existing.map(record => [record.id, reportContent(record)]));
  const byContent = new Set(archive.version === '1.0' ? byId.values() : []);
  const legacyKeys = new Set(archive.version === '1.0' ? existing.map(legacyRecordKey) : []);
  return archive.reports.map(record => {
    const content = reportContent(record);
    const existingContent = byId.get(record.id);
    const legacyKey = legacyRecordKey(record);
    let action = 'add';
    if (existingContent === content) action = 'duplicate';
    else if (existingContent) action = 'conflict';
    else if (byContent.has(content)) action = 'duplicate';
    else if (legacyKeys.has(legacyKey)) action = 'conflict';

    if (action === 'add' && archive.version === '1.0') {
      byContent.add(content);
      legacyKeys.add(legacyKey);
    }
    return { record, action };
  });
}

async function insertRecoveredReport(client, vaultId, actorId, record) {
  // Keep the archive identity while assigning a new storage ID. This prevents old
  // selected-report grants or an in-flight index job from reaching a recovered row.
  const id = 'rep_' + randomUUID();
  await client.query(`
    INSERT INTO reports (id, vault_id, user_id, title, lab_name, date_collected_epoch_ms, notes, archive_record_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  `, [id, vaultId, actorId, record.title, record.labName, record.dateCollectedEpochMs, record.notes, record.id]);
  if (record.measurements.length) {
    const rows = record.measurements.map(item => ({
      id: randomUUID(), biomarker_id: item.id, val: item.value, provenance: item.provenance
    }));
    await client.query(`
      INSERT INTO measurements (id, report_id, biomarker_id, val, provenance)
      SELECT id, $1, biomarker_id, val, provenance
      FROM jsonb_to_recordset($2::jsonb) AS m(id text, biomarker_id text, val numeric, provenance jsonb)
    `, [id, JSON.stringify(rows)]);
  }
  if (record.source) {
    const { filename, mimeType, fileBase64, text, sha256: fingerprint } = record.source;
    await client.query(`
      INSERT INTO report_sources (report_id, filename, mime_type, original_file, extracted_text, file_fingerprint)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [id, filename, mimeType, fileBase64 === null ? null : Buffer.from(fileBase64, 'base64'), text, fingerprint]);
  }
  // The report row uses the same default pending index state as a newly saved report.
}

async function restoreArchive(vaultId, userId, archive, verifyPreview) {
  return db.transaction(async client => {
    if (!verifyPreview) await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const vault = await ownedVault(client, vaultId, userId, Boolean(verifyPreview));
    if (verifyPreview) await client.query('SELECT id FROM reports WHERE vault_id = $1 ORDER BY id FOR UPDATE', [vaultId]);
    const plan = planRestore(archive, await loadRecords(client, vaultId));
    const stats = {
      archiveVersion: archive.version, sourceName: archive.sourceName, destination: vault,
      total: plan.length, toRestore: 0, duplicates: 0, conflicts: 0
    };
    for (const { action } of plan) stats[{ add: 'toRestore', duplicate: 'duplicates', conflict: 'conflicts' }[action]]++;
    const digest = checksum([archive.digest, vault, plan.map(({ record, action }) => [record.id, action])]);
    if (verifyPreview) {
      verifyPreview(digest);
      for (const { record, action } of plan) {
        if (action === 'add') await insertRecoveredReport(client, vaultId, userId, record);
      }
      await audit(vaultId, userId, 'backup.restore', null, 'success', client);
    }
    return { stats, digest };
  });
}

module.exports = { ownedVault, archiveSizeEstimate, snapshotArchive, prepareBackup, restoreArchive, planRestore };
