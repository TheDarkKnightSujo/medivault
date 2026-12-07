const { Router, urlencoded } = require('express');
const { rateLimit } = require('express-rate-limit');
const account = require('../db/accountRecovery');
const { getEmailTransport, sendVerificationEmail } = require('../services/authService');
const { RecoveryError } = require('../services/vaultArchive');

function publicDeletionRouter(hasDatabase, render, email) {
  const router = Router();
  const message = 'If the address matches a verified MediVault account, we will email a code. Enter it below to continue.';
  const limiter = limit => rateLimit({
    windowMs: 10 * 60 * 1000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => respond(res, 429, 'Too many requests. Wait a few minutes and try again.')
  });
  const respond = (res, status = 200, notice = '', done = false) => res.status(status).type('html').send(render(notice, done));

  router.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    });
    next();
  });
  router.get('/', (_req, res) => respond(res));
  router.use((req, res, next) => {
    if (req.get('Sec-Fetch-Site') === 'cross-site') return respond(res, 403, 'Open the MediVault account deletion page to continue.');
    if (!hasDatabase() || !getEmailTransport()) {
      return respond(res, 503, 'Online deletion is temporarily unavailable. Contact ' + email + ' to request account deletion.');
    }
    next();
  }, urlencoded({ extended: false, limit: '4kb', parameterLimit: 8 }));

  function requestEmail(req) {
    const address = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return address.length <= 255 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address) ? address : null;
  }

  router.post('/request', limiter(12), async (req, res) => {
    const address = requestEmail(req);
    if (!address) return respond(res, 400, 'Enter your MediVault account email address.');
    // Respond the same way for known and unknown addresses. Do not wait on email delivery.
    void account.issueChallenge(address, 'web-delete').then(async challenge => {
      if (!challenge?.code) return;
      try {
        const result = await sendVerificationEmail(challenge.email, challenge.code, 'delete');
        if (!['smtp', 'gmail'].includes(result.deliveredVia)) await challenge.discard();
      } catch (error) {
        await challenge.discard();
        throw error;
      }
    }).catch(error => console.warn('[Web deletion verification]', error.code || error.name));
    return respond(res, 200, message);
  });

  router.post('/confirm', limiter(25), async (req, res) => {
    const address = requestEmail(req);
    const { code, confirmation } = req.body || {};
    if (!address || typeof code !== 'string' || !/^\d{6}$/.test(code) || confirmation !== 'DELETE') {
      return respond(res, 400, 'Enter your email, the six-digit code, and DELETE to confirm.');
    }
    try {
      if (await account.deleteAccountFromWeb(address, code)) {
        return respond(res, 200, 'Your MediVault account and associated personal data were deleted.', true);
      }
      return respond(res, 400, 'The verification code is incorrect, expired, or already used.');
    } catch (error) {
      if (error instanceof RecoveryError && error.status === 409) return respond(res, 409, error.message);
      console.warn('[Web deletion]', error.code || error.name);
      return respond(res, 503, 'Could not complete the request. Try again or contact support.');
    }
  });
  return router;
}

module.exports = { publicDeletionRouter };
