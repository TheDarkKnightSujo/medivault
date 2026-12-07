const { timingSafeEqual } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { getIndexBacklog } = require('../db/queries');
const { getEmbeddingProvider } = require('../services/embeddingService');

const features = Object.freeze({
  backup: 'MEDIVAULT_BACKUP_ENABLED',
  family: 'MEDIVAULT_FAMILY_ENROLLMENT_ENABLED',
  reminders: 'MEDIVAULT_REMINDER_WRITES_ENABLED'
});

function pilotEnabled(feature, env = process.env) {
  const value = env[features[feature]];
  if (value === undefined || value === 'true') return true;
  if (value === 'false') return false;
  throw new Error('Set ' + features[feature] + ' to true or false.');
}

function pauseFeature(feature, affected = () => true) {
  return (req, res, next) => {
    if (pilotEnabled(feature) || !affected(req)) return next();
    return res.status(503).json({ success: false, message: 'This feature is temporarily paused. Your saved data is retained.' });
  };
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function publicPages(env) {
  const { MEDIVAULT_PRIVACY_POLICY_FILE: file, MEDIVAULT_DELETION_EMAIL: email } = env;
  if (email && !/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)) {
    throw new Error('Set MEDIVAULT_DELETION_EMAIL to a monitored email address.');
  }
  const policy = file ? readFileSync(file, 'utf8').trim() : '';
  if (file && !policy) throw new Error('The configured privacy policy file is empty.');
  const page = (title, body) => '<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + title + '</title><main><h1>' + title + '</h1>' + body + '</main></html>';
  return {
    privacy: policy ? page('MediVault privacy policy', '<div style="white-space:pre-wrap">' + escapeHtml(policy) + '</div>') : null,
    deletion: email ? page('Delete your MediVault account',
      '<p><a href="mailto:' + escapeHtml(email) + '?subject=MediVault%20account%20deletion">Request account and data deletion by email</a></p>' +
      '<p>Send the request from the email address you use for MediVault. We will verify ownership before processing it.</p>' +
      '<p>In the app, choose Backup and account, then Review account deletion. Transfer ownership of any family vaults you own before deletion. Contact support if a transfer is blocking your request.</p>' +
      '<p>Copies you saved or shared outside MediVault, including your Google Drive backups, remain under your control.</p>' +
      (policy ? '<p><a href="/privacy">MediVault privacy policy</a></p>' : '')) : null
  };
}

function matchesToken(expected, authorization) {
  if (!expected || typeof authorization !== 'string') return false;
  const a = Buffer.from('Bearer ' + expected);
  const b = Buffer.from(authorization);
  return a.length === b.length && timingSafeEqual(a, b);
}

function mountReleaseControls(app, hasDatabase) {
  for (const feature of Object.keys(features)) pilotEnabled(feature);
  const { privacy, deletion } = publicPages(process.env);
  for (const [path, html] of [['/privacy', privacy], ['/delete-account', deletion]]) {
    if (!html) continue;
    app.get(path, (_req, res) => res.set({
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff'
    }).type('html').send(html));
  }

  const counts = {};
  const monitored = {
    '/api/auth/google-login': 'auth',
    '/api/auth/email-login': 'auth',
    '/api/auth/passwordless-verify': 'auth',
    '/api/reports/ocr-upload': 'import',
    '/api/reports/ocr-scan': 'import',
    '/api/chat/ask': 'chat',
    '/api/drive/archive': 'backup',
    '/api/drive/archive/restore': 'restore',
    '/api/drive/archive/preview': 'restore'
  };
  app.use((req, res, next) => {
    const operation = monitored[req.path] || (/^\/api\/(reports|vaults|care|drive|reminders)(\/|$)/.test(req.path) ? 'vault' : null);
    if (operation) {
      res.once('finish', () => {
        const status = res.statusCode;
        const key = 'medivault_http_total{operation="' + operation + '",status_class="' + Math.floor(status / 100) + 'xx"}';
        counts[key] = (counts[key] || 0) + 1;
        if (status >= 400 && (operation !== 'vault' || [401, 403, 404, 500, 503].includes(status))) {
          console.warn(JSON.stringify({ event: 'medivault_request_failed', operation, status }));
        }
      });
    }
    next();
  });
  app.get('/ops/metrics', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!matchesToken(process.env.MEDIVAULT_METRICS_TOKEN, req.get('Authorization'))) return res.sendStatus(404);
    try {
      const result = hasDatabase() ? await getIndexBacklog(getEmbeddingProvider()) : null;
      const metrics = Object.entries(counts).map(([key, total]) => key + ' ' + total);
      if (result) {
        metrics.push('medivault_pending_report_indexes ' + result.pending);
        metrics.push('medivault_oldest_pending_index_seconds ' + Math.max(0, Number(result.age)));
      }
      return res.type('text/plain').send(metrics.join('\n') + '\n');
    } catch {
      return res.sendStatus(503);
    }
  });
}

module.exports = { mountReleaseControls, pauseFeature, pilotEnabled, publicPages, matchesToken };
