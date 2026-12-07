const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const { reportChatReply } = require('../services/chatReplyReports');

function chatReplyReportsRouter(hasDatabase) {
  const router = Router();
  router.post('/', rateLimit({ windowMs: 10 * 60 * 1000, limit: 20 }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!hasDatabase()) return res.status(503).json({ message: 'Reply reporting is temporarily unavailable.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    return reportChatReply(req, body).then(ok => {
      if (!ok) return res.status(400).json({ message: 'This reply cannot be reported. Ask a new question and report the new reply if needed.' });
      return res.json({ success: true });
    }).catch(next);
  });
  return router;
}

module.exports = { chatReplyReportsRouter };
