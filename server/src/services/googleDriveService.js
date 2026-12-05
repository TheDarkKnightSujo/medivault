// Google Drive REST API v3 Integration Service for MediVault

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

async function driveFetch(url, accessToken, options = {}) {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    ...(options.headers || {})
  };
  const res = await fetch(url, { signal: AbortSignal.timeout(90_000), redirect: 'error', ...options, headers });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Google Drive API error (${res.status}): ${errText || res.statusText}`);
    err.statusCode = res.status;
    throw err;
  }
  return res;
}

/**
 * Find or create the visible "MediVault" folder in the user's Google Drive.
 */
async function ensureMediVaultFolder(accessToken) {
  const q = encodeURIComponent(`name = 'MediVault' and mimeType = '${FOLDER_MIME}' and trashed = false`);
  const listRes = await driveFetch(`${DRIVE_FILES_URL}?q=${q}&fields=files(id,name)&spaces=drive`, accessToken);
  const listJson = await listRes.json();
  if (listJson.files && listJson.files.length > 0) {
    return listJson.files[0].id;
  }

  const createRes = await driveFetch(DRIVE_FILES_URL, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'MediVault',
      mimeType: FOLDER_MIME
    })
  });
  const created = await createRes.json();
  return created.id;
}

async function findFileInFolder(accessToken, folderId, fileName) {
  const safeName = fileName.replace(/'/g, "\\'");
  const q = encodeURIComponent(`name = '${safeName}' and '${folderId}' in parents and trashed = false`);
  const res = await driveFetch(`${DRIVE_FILES_URL}?q=${q}&fields=files(id,name,modifiedTime)&spaces=drive`, accessToken);
  const json = await res.json();
  return json.files && json.files.length > 0 ? json.files[0] : null;
}

function buildMultipartBody(metadata, jsonPayload, boundary) {
  const metadataStr = JSON.stringify(metadata);
  const contentStr = JSON.stringify(jsonPayload, null, 2);

  return [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadataStr,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    contentStr,
    `--${boundary}--`,
    ''
  ].join('\r\n');
}

/**
 * Create or update a JSON file inside the user's MediVault Google Drive folder.
 */
async function upsertDriveJsonFile(accessToken, folderId, fileName, payloadObj) {
  const existing = await findFileInFolder(accessToken, folderId, fileName);
  const boundary = `medivault_${Date.now()}`;

  if (existing) {
    const body = buildMultipartBody({ name: fileName }, payloadObj, boundary);
    const res = await driveFetch(`${DRIVE_UPLOAD_URL}/${existing.id}?uploadType=multipart&fields=id,name,modifiedTime`, accessToken, {
      method: 'PATCH',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body
    });
    return res.json();
  }

  const body = buildMultipartBody({ name: fileName, parents: [folderId] }, payloadObj, boundary);
  const res = await driveFetch(`${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,modifiedTime`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body
  });
  return res.json();
}

const LEGACY_NAME = 'medivault_backup.json';
const archiveName = vaultId => 'medivault-archive-' + vaultId + '.json';
const archiveFile = name => /^medivault-archive-[A-Za-z0-9_-]{1,64}\.json$/.test(name);
const validDriveId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);

async function listVaultBackups(token) {
  const query = new URLSearchParams({
    q: "trashed = false and (name = '" + LEGACY_NAME + "' or name contains 'medivault-archive-')",
    fields: 'nextPageToken,files(id,name,modifiedTime)', orderBy: 'modifiedTime desc', pageSize: '100', spaces: 'drive'
  });
  const backups = [];
  for (let pageNumber = 0; pageNumber < 5; pageNumber++) {
    const page = await (await driveFetch(DRIVE_FILES_URL + '?' + query, token)).json();
    for (const file of page.files || []) {
      if (validDriveId(file.id) && (file.name === LEGACY_NAME || archiveFile(file.name))) {
        backups.push({ id: file.id, name: file.name, modifiedTime: file.modifiedTime, legacy: file.name === LEGACY_NAME });
      }
    }
    if (!page.nextPageToken || backups.length >= 100) break;
    query.set('pageToken', page.nextPageToken);
  }
  return backups.slice(0, 100);
}

async function uploadVaultBackup(token, vaultId, envelope) {
  const folderId = await ensureMediVaultFolder(token);
  const name = archiveName(vaultId);
  const existing = await findFileInFolder(token, folderId, name);
  const body = Buffer.from(JSON.stringify(envelope));
  const init = await driveFetch(DRIVE_UPLOAD_URL + (existing ? '/' + encodeURIComponent(existing.id) : '') +
    '?uploadType=resumable&fields=id,name,modifiedTime', token, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'application/json', 'X-Upload-Content-Length': String(body.length)
    },
    body: JSON.stringify(existing ? { name } : { name, parents: [folderId] })
  });
  const location = new URL(init.headers.get('location') || 'invalid', DRIVE_UPLOAD_URL);
  if (location.origin !== 'https://www.googleapis.com' || !location.searchParams.has('upload_id')) {
    throw new Error('Invalid Drive upload session');
  }
  const uploaded = await driveFetch(location, token, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body
  });
  return uploaded.json();
}

async function loadVaultBackup(token, id, limit) {
  if (!validDriveId(id)) return null;
  const url = DRIVE_FILES_URL + '/' + id;
  const metadata = await (await driveFetch(url + '?fields=name,trashed,size', token)).json();
  if (metadata.trashed || (!archiveFile(metadata.name) && metadata.name !== LEGACY_NAME)) return null;
  function payloadTooLarge() {
    const error = new Error('The backup exceeds the supported archive size.');
    error.statusCode = 413;
    return error;
  }
  if (Number(metadata.size) > limit) throw payloadTooLarge();
  const downloaded = await driveFetch(url + '?alt=media', token);
  let size = 0;
  const chunks = [];
  for await (const chunk of downloaded.body) {
    size += chunk.byteLength;
    if (size > limit) throw payloadTooLarge();
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks));
  } catch {
    const error = new Error('The backup file is damaged.');
    error.statusCode = 422;
    throw error;
  }
  return { value, legacy: metadata.name === LEGACY_NAME };
}

module.exports = {
  ensureMediVaultFolder,
  upsertDriveJsonFile,
  listVaultBackups,
  uploadVaultBackup,
  loadVaultBackup
};
