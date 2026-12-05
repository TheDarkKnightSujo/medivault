const { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt } = require('node:crypto');
const { promisify } = require('node:util');
const { parseReportSource, MAX_TEXT_LENGTH } = require('./reportSource');
const { normalizeBiomarkerId } = require('./biomarkerEvaluator');
const { normalizeReviewedMeasurements } = require('./measurementProvenance');

const deriveKey = promisify(scrypt);
const VERSION = 2;
const MAX_ARCHIVE_BYTES = 48 * 1024 * 1024;
const MAX_DRIVE_BYTES = Math.ceil(MAX_ARCHIVE_BYTES / 3) * 4 + 1024;
const MAX_REPORTS = 1000;
const aad = Buffer.from('MediVault Drive backup v2');

class RecoveryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
const sha256 = value => createHash('sha256').update(value).digest('hex');

function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (isObject(value)) return '{' + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  return JSON.stringify(value);
}

const checksum = value => sha256(canonicalJson(value));

function validatePassphrase(value) {
  if (typeof value !== 'string' || value.trim().length < 12 || Buffer.byteLength(value) > 256) {
    throw new RecoveryError(400, 'Enter a recovery passphrase of at least 12 characters and at most 256 bytes.');
  }
  return value;
}

function bytesFromBase64(value, maxLength, exactLength) {
  if (typeof value !== 'string' || value.length > Math.ceil(maxLength / 3) * 4) throw new Error('Invalid encoded bytes');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > maxLength || (exactLength && bytes.length !== exactLength) || bytes.toString('base64') !== value) {
    throw new Error('Invalid encoded bytes');
  }
  return bytes;
}

function serialize(value) {
  const bytes = Buffer.from(JSON.stringify(value));
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new RecoveryError(413, 'This package exceeds the 48 MiB archive limit.');
  return bytes;
}

async function encryptArchive(archive, passphrase) {
  validatePassphrase(passphrase);
  const data = serialize(archive);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(passphrase, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
    return {
      format: 'medivault-encrypted', version: VERSION,
      salt: salt.toString('base64'), iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64')
    };
  } finally {
    key.fill(0);
  }
}

async function decryptArchive(envelope, passphrase) {
  if (!envelope || envelope.format !== 'medivault-encrypted' || envelope.version !== VERSION) {
    throw new RecoveryError(422, 'This encrypted backup format or version is unsupported.');
  }
  validatePassphrase(passphrase);
  try {
    const salt = bytesFromBase64(envelope.salt, 16, 16);
    const iv = bytesFromBase64(envelope.iv, 12, 12);
    const tag = bytesFromBase64(envelope.tag, 16, 16);
    const ciphertext = bytesFromBase64(envelope.ciphertext, MAX_ARCHIVE_BYTES);
    const key = await deriveKey(passphrase, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
    } finally {
      key.fill(0);
    }
  } catch {
    throw new RecoveryError(422, 'The recovery passphrase is incorrect or the backup is damaged.');
  }
}

function buildArchive(vault, reports) {
  const manifest = {
    format: 'medivault-vault', version: VERSION, createdAt: new Date().toISOString(),
    vault: { id: vault.id, kind: vault.kind, name: vault.name },
    records: reports.map(report => ({ id: report.id, sha256: checksum(report) }))
  };
  return { manifest, manifestSha256: checksum(manifest), reports };
}

function boundedString(value, max) {
  return typeof value === 'string' && value.length <= max && !value.includes('\0');
}

function validateProvenance(record, id, value) {
  if (!isObject(record) || record.biomarkerId !== id || record.normalizedValue !== value ||
    !['reportedValue', 'reportedUnit', 'referenceRangeText'].every(key => boundedString(record[key], 160)) ||
    !record.reportedValue ||
    !['normalizedUnit', 'conversionVersion'].every(key => record[key] === null || boundedString(record[key], 160)) ||
    !['referenceRangeMin', 'referenceRangeMax'].every(key => record[key] === null || Number.isFinite(record[key])) ||
    (record.rangeComparison !== null && (!isObject(record.rangeComparison) ||
      typeof record.rangeComparison.below !== 'boolean' || typeof record.rangeComparison.above !== 'boolean'))) {
    throw new Error('Invalid measurement provenance');
  }
  const { biomarkerId, reportedValue, reportedUnit, referenceRangeText, normalizedValue,
    normalizedUnit, conversionVersion, referenceRangeMin, referenceRangeMax, rangeComparison } = record;
  return { biomarkerId, reportedValue, reportedUnit, referenceRangeText, normalizedValue, normalizedUnit,
    conversionVersion, referenceRangeMin, referenceRangeMax,
    rangeComparison: rangeComparison && { below: rangeComparison.below, above: rangeComparison.above } };
}

function validateReport(report) {
  if (!isObject(report) || !validId(report.id) || !boundedString(report.title, 255) ||
    !boundedString(report.labName, 255) || !Number.isSafeInteger(report.dateCollectedEpochMs) ||
    Math.abs(report.dateCollectedEpochMs) > 8.64e15 ||
    !boundedString(report.notes, MAX_ARCHIVE_BYTES) || !Array.isArray(report.measurements) || report.measurements.length > 1000) {
    throw new Error('Invalid report');
  }
  const ids = new Set();
  const measurements = report.measurements.map(item => {
    if (!isObject(item) || !boundedString(item.id, 100) || !item.id || ids.has(item.id) ||
      (item.value !== null && (!Number.isFinite(item.value) || Math.abs(item.value) >= 10_000_000))) {
      throw new Error('Invalid measurement');
    }
    ids.add(item.id);
    return { id: item.id, value: item.value,
      provenance: item.provenance === null ? null : validateProvenance(item.provenance, item.id, item.value) };
  });
  let source = null;
  if (report.source !== null) {
    const input = report.source;
    if (!isObject(input) || !boundedString(input.text, MAX_TEXT_LENGTH) ||
      !['filename', 'mimeType'].every(key => input[key] === null || boundedString(input[key], 255))) {
      throw new Error('Invalid source');
    }
    const file = input.fileBase64 === null ? null : parseReportSource({ fileBase64: input.fileBase64 });
    if ((file && (input.mimeType !== file.mimeType || input.sha256 !== sha256(file.file))) ||
      (!file && input.sha256 !== null)) throw new Error('Original checksum does not match');
    source = { filename: input.filename, mimeType: input.mimeType, text: input.text,
      fileBase64: file ? file.file.toString('base64') : null, sha256: input.sha256 };
  }
  return {
    id: report.id, title: report.title, labName: report.labName, dateCollectedEpochMs: report.dateCollectedEpochMs,
    notes: report.notes, measurements, source
  };
}

function readLegacyArchive(value) {
  if (value.app !== 'MediVault' || value.version !== '1.0' || !Array.isArray(value.reports) ||
    value.reports.length > MAX_REPORTS || (value.measurements != null && !isObject(value.measurements))) {
    throw new Error('Invalid legacy archive');
  }
  return value.reports.map(report => {
    if (!isObject(report) || !['string', 'number'].includes(typeof report.dateCollectedEpochMs) ||
      String(report.dateCollectedEpochMs).trim() === '') throw new Error('Invalid legacy report date');
    const raw = value.measurements && Object.hasOwn(value.measurements, report.id)
      ? value.measurements[report.id] : report.rawMeasurements ?? {};
    if (!isObject(raw) || Object.keys(raw).length > 1000) throw new Error('Invalid legacy measurements');
    const measurements = new Map(Object.entries(raw).map(([key, number]) => {
      if (!['string', 'number'].includes(typeof number) || String(number).trim() === '' ||
        !Number.isFinite(Number(number))) throw new Error('Invalid legacy measurement value');
      const id = normalizeBiomarkerId(key);
      return [id, { id, value: Number(Number(number).toFixed(3)), provenance: null }];
    }));
    for (const provenance of normalizeReviewedMeasurements(report.measurementRecords ?? [])) {
      const id = provenance.biomarkerId;
      measurements.set(id, { id, value: provenance.normalizedValue, provenance });
    }
    return {
      id: report.id, title: report.title || 'Blood Test Report', labName: report.labName || 'Standard Diagnostics',
      dateCollectedEpochMs: Number(report.dateCollectedEpochMs), notes: report.notes ?? '',
      measurements: [...measurements.values()], source: null
    };
  });
}

function readArchive(value) {
  try {
    if (!isObject(value)) throw new Error('Invalid archive');
    const legacy = value.version === '1.0';
    const manifest = value.manifest;
    if (!legacy && (manifest?.format !== 'medivault-vault' || manifest.version !== VERSION)) {
      throw new RecoveryError(422, 'This archive version is unsupported.');
    }
    const reports = legacy ? readLegacyArchive(value) : value.reports;
    if (!Array.isArray(reports) || reports.length > MAX_REPORTS) throw new Error('Invalid report list');
    if (!legacy && (!validId(manifest.vault?.id) || !['personal', 'family'].includes(manifest.vault.kind) ||
      !boundedString(manifest.vault.name, 120) || !Number.isFinite(Date.parse(manifest.createdAt)) ||
      !Array.isArray(manifest.records) || manifest.records.length !== reports.length ||
      value.manifestSha256 !== checksum(manifest) ||
      reports.some((report, i) => manifest.records[i]?.id !== report?.id || manifest.records[i]?.sha256 !== checksum(report)))) {
      throw new Error('Manifest checksum does not match');
    }
    const validated = reports.map(validateReport);
    if (new Set(validated.map(report => report.id)).size !== validated.length) throw new Error('Repeated report identifier');
    return {
      version: legacy ? '1.0' : VERSION,
      sourceName: legacy ? 'Legacy Google Drive backup' : manifest.vault.name,
      digest: checksum(legacy ? validated : manifest),
      reports: validated
    };
  } catch (error) {
    if (error instanceof RecoveryError) throw error;
    throw new RecoveryError(422, 'The archive failed validation. No reports were restored.');
  }
}

module.exports = {
  buildArchive, readArchive, encryptArchive, decryptArchive, serialize, validatePassphrase, checksum, sha256,
  validId, RecoveryError, MAX_ARCHIVE_BYTES, MAX_DRIVE_BYTES, MAX_REPORTS
};
