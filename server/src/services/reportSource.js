const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_LENGTH = 250_000;

function detectMimeType(file) {
  const header = file.subarray(0, 12);
  if (header.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (header.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (header.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (/^GIF8[79]a/.test(header.toString())) return 'image/gif';
  if (header.subarray(0, 2).toString() === 'BM') return 'image/bmp';
  if (['49492a00', '4d4d002a'].includes(header.subarray(0, 4).toString('hex'))) return 'image/tiff';
  if (header.subarray(0, 4).toString() === 'RIFF' && header.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (header.subarray(4, 8).toString() === 'ftyp' && /^(heic|heix|mif1)$/.test(header.subarray(8, 12).toString())) return 'image/heic';
  return null;
}

const fileExtensions = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/tiff': '.tiff',
  'image/webp': '.webp',
  'image/heic': '.heic'
};

function parseReportSource(input) {
  if (input === undefined) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid report source.');
  const rawText = input.text ?? '';
  if (typeof rawText !== 'string' || rawText.length > MAX_TEXT_LENGTH) {
    throw new Error('Report source text must be at most 250,000 characters.');
  }
  const text = rawText.replace(/\0/g, '');
  if (input.fileBase64 === undefined) return text.trim() ? { text } : undefined;
  if (typeof input.fileBase64 !== 'string') throw new Error('Invalid report file.');

  const base64 = input.fileBase64.replace(/^data:[^;,]+;base64,/, '');
  if (!base64 || base64.length > Math.ceil(MAX_FILE_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new Error('Report files must use base64 encoding and be at most 10 MiB.');
  }
  const file = Buffer.from(base64, 'base64');
  const mimeType = detectMimeType(file);
  if (file.length > MAX_FILE_BYTES || file.toString('base64').replace(/=+$/, '') !== base64.replace(/=+$/, '')) {
    throw new Error('Invalid report file encoding or file exceeds 10 MiB.');
  }
  if (!mimeType) throw new Error('Unsupported report file. Choose a PDF or a supported image.');

  const name = typeof input.filename === 'string' ? input.filename : '';
  const basename = name.split(/[\\/]/).pop().replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} ._-]/gu, '_').trim().slice(0, 120);
  return { filename: (basename || 'lab-report') + fileExtensions[mimeType], mimeType, file, text };
}

module.exports = { parseReportSource, MAX_TEXT_LENGTH };
