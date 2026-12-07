const { timingSafeEqual } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { getIndexBacklog } = require('../db/queries');
const { publicDeletionRouter } = require('./publicDeletion');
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

function publicPages(env, notice = '', done = false) {
  const {
    MEDIVAULT_PRIVACY_POLICY_FILE: file,
    MEDIVAULT_PRIVACY_POLICY_TEXT: text,
    MEDIVAULT_DELETION_EMAIL: email
  } = env;
  if (email && !/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)) {
    throw new Error('Set MEDIVAULT_DELETION_EMAIL to a monitored email address.');
  }
  if (file && text) throw new Error('Set one privacy policy source, either MEDIVAULT_PRIVACY_POLICY_FILE or MEDIVAULT_PRIVACY_POLICY_TEXT.');
  const policy = (file ? readFileSync(file, 'utf8') : text || '').trim();
  if ((file || text) && !policy) throw new Error('The configured privacy policy is empty.');
  if (env.NODE_ENV === 'production' && /\[DRAFT|\[PUBLISHER|\[CONTACT|\[EFFECTIVE|\[VERIFY/i.test(policy)) {
    throw new Error('Replace all placeholders before publishing the privacy policy.');
  }
  const page = (title, body) => '<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>main{max-width:45rem;margin:2rem auto;padding:0 1rem;font:1rem/1.6 system-ui,sans-serif;color:#162441}' +
    'input,button{font:inherit;padding:.35rem .5rem;margin:.25rem 0}input{max-width:100%;box-sizing:border-box}' +
    'h1,h2{line-height:1.2}h2{font-size:1.25rem;margin-top:1.5rem}</style>' +
    '<title>' + title + '</title><main><h1>' + title + '</h1>' + body + '</main></html>';
  return {
    privacy: policy ? page('MediVault privacy policy', '<div style="white-space:pre-wrap">' + escapeHtml(policy) + '</div>') : null,
    deletion: email ? page('Delete your MediVault account',
      '<p><a href="mailto:' + escapeHtml(email) + '?subject=MediVault%20account%20deletion">Request account and data deletion by email</a></p>' +
      (notice ? '<p role="status">' + escapeHtml(notice) + '</p>' : '') +
      (done ? '' :
        '<p>Use your verified account email to delete your account and its personal data from this page.</p>' +
        '<h2>1. Request an email code</h2>' +
        '<form method="post" action="/delete-account/request"><label>Account email ' +
        '<input name="email" type="email" required maxlength="255" autocomplete="email"></label> ' +
        '<button type="submit">Send verification code</button></form>' +
        '<h2>2. Confirm permanent deletion</h2>' +
        '<p>This removes your personal vault, reports and drafts. Family vault ownership must be transferred first.</p>' +
        '<form method="post" action="/delete-account/confirm"><p><label>Account email ' +
        '<input name="email" type="email" required maxlength="255" autocomplete="email"></label></p>' +
        '<p><label>Six-digit email code <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label></p>' +
        '<p><label>Type DELETE to confirm <input name="confirmation" required pattern="DELETE" maxlength="6"></label></p>' +
        '<p><button type="submit">Permanently delete account</button></p></form>') +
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
  if (privacy) app.get('/privacy', (_req, res) => res.set({
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff'
  }).type('html').send(privacy));
  if (deletion) {
    app.use('/delete-account', publicDeletionRouter(hasDatabase,
      (notice, done) => publicPages(process.env, notice, done).deletion, process.env.MEDIVAULT_DELETION_EMAIL));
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
