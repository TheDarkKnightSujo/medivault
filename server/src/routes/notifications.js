const { Router } = require('express');
const db = require('../db');
const { listGrants } = require('../db/careAccess');
const { listInvitations } = require('../db/vaultAccess');
const { messages } = require('../services/notifications');

function notificationsRouter(hasDatabase) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  const handle = work => (req, res, next) => {
    if (!hasDatabase()) return res.status(503).json({ message: 'Notifications require database storage.' });
    return work(req, res).catch(next);
  };
  router.get('/', handle(async (req, res) => {
    const [inbox, care, invitations] = await Promise.all([
      db.query('SELECT id, kind, created_at, read_at FROM account_notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [req.userId]),
      listGrants(req.userId, null),
      listInvitations(req.userId)
    ]);
    return res.json({
      items: inbox.rows.map(row => ({
        id: String(row.id), kind: row.kind, title: messages[row.kind][0], body: messages[row.kind][1],
        createdAt: row.created_at, unread: !row.read_at
      })),
      clinicianInvitations: care.incoming.filter(grant => grant.status === 'pending').length,
      familyInvitations: invitations.filter(invitation => !invitation.outgoing).length
    });
  }));
  router.post('/read', handle(async (req, res) => {
    const id = req.body?.id;
    if (typeof id !== 'string' || !/^\d{1,18}$/.test(id)) return res.status(400).json({ message: 'Choose a notification.' });
    await db.query('UPDATE account_notifications SET read_at = NOW() WHERE user_id = $1 AND id = $2 AND read_at IS NULL', [req.userId, id]);
    return res.json({ success: true });
  }));
  return router;
}
module.exports = { notificationsRouter };
