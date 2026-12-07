const { Router } = require('express');
const { issueReplyReceipt } = require('../services/chatReplyReports');
const { notify } = require('../services/notifications');
const access = require('../db/careAccess');
const dbQueries = require('../db/queries');
const { audit, getVaultAccess } = require('../db/vaultAccess');
const ragChat = require('../services/ragChatService');

function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : null;
}

function parseScope(input) {
  const scope = input.scope ?? 'all';
  if (!['all', 'reports', 'dates'].includes(scope)) throw new Error('Choose a supported sharing scope.');
  const reportIds = scope === 'reports' ? input.reportIds : [];
  if (!Array.isArray(reportIds) || (scope === 'reports' && (!reportIds.length || reportIds.length > 200
    || reportIds.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id))))) {
    throw new Error('Choose up to 200 reports to share.');
  }
  const dateFrom = scope === 'dates' ? parseDate(input.dateFrom) : null;
  const dateTo = scope === 'dates' ? parseDate(input.dateTo) : null;
  if (scope === 'dates' && (!dateFrom || !dateTo || dateFrom > dateTo)) throw new Error('Enter a valid report date range.');
  if (input.includeFuture !== undefined && typeof input.includeFuture !== 'boolean') throw new Error('Choose whether to include future reports.');
  const includeFuture = scope !== 'reports' && (input.includeFuture ?? true);
  let accessEndsAt = null;
  if (input.accessEndsAt != null && input.accessEndsAt !== '') {
    if (typeof input.accessEndsAt !== 'string') throw new Error('Enter a valid future access end date.');
    const time = Date.parse(input.accessEndsAt);
    if (!Number.isFinite(time) || time <= Date.now()) throw new Error('Enter a valid future access end date.');
    accessEndsAt = new Date(time).toISOString();
  }
  return { scope, reportIds: [...new Set(reportIds)], dateFrom, dateTo, includeFuture, accessEndsAt };
}

function careAccessRouter(formatReportMeasurements, authorize) {
  const router = Router();
  const unavailable = res => res.status(404).json({ success: false, message: 'Sharing access is unavailable.' });

  router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  router.param('id', (req, res, next, id) => {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return unavailable(res);
    next();
  });
  const handle = handler => (req, res, next) => handler(req, res).catch(next);

  router.get('/', handle(async (req, res) => {
    const vault = await getVaultAccess(req.userId, req.get('X-Vault-Id') ?? req.userId);
    return res.json(await access.listGrants(req.userId, vault?.permissions.includes('share') ? vault.id : null));
  }));

  router.post('/outgoing', authorize('share'), handle(async (req, res) => {
    const { email, allowChat } = req.body || {};
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (normalized.length > 255 || !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(normalized) || typeof allowChat !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Enter a valid clinician email and select the chat permission.' });
    }
    let scope;
    try { scope = parseScope(req.body); } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
    const grant = await access.invite(req.vault.id, req.userId, normalized, allowChat, scope);
    if (grant) await notify('clinician_invite', { email: normalized });
    return grant ? res.status(201).json(grant)
      : res.status(409).json({ success: false, message: 'This invitation is already active, the recipient is ineligible, or a selected report is unavailable.' });
  }));

  router.put('/outgoing/:id/permissions', authorize('share'), handle(async (req, res) => {
    const { allowChat } = req.body || {};
    if (typeof allowChat !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Select whether chat is allowed.' });
    }
    let scope = null;
    try { if (req.body.scope !== undefined) scope = parseScope(req.body); } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
    const grant = await access.setPermissions(req.params.id, req.vault.id, req.userId, allowChat, scope);
    if (grant) await notify('clinician_updated', { email: grant.clinicianEmail });
    return grant ? res.json(grant) : unavailable(res);
  }));

  router.delete('/outgoing/:id', authorize('share'), handle(async (req, res) => {
    const revoked = await access.revoke(req.params.id, req.vault.id, req.userId);
    if (!revoked) return unavailable(res);
    await notify('clinician_revoked', { email: revoked.clinician_email });
    return res.json({ success: true });
  }));

  router.put('/incoming/:id', handle(async (req, res) => {
    const { accept } = req.body || {};
    if (typeof accept !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Choose whether to accept the invitation.' });
    }
    const grant = await access.respondToInvite(req.params.id, req.userId, accept);
    if (!grant) return unavailable(res);
    const { invitedBy, ...visibleGrant } = grant;
    if (accept) await notify('clinician_accepted', { userId: invitedBy });
    return res.json(visibleGrant);
  }));

  router.get('/incoming/:id', handle(async (req, res) => {
    const active = await access.getActiveGrant(req.params.id, req.userId);
    return active ? res.json(active.grant) : unavailable(res);
  }));

  router.get('/incoming/:id/reports', handle(async (req, res) => {
    const active = await access.getActiveGrant(req.params.id, req.userId);
    if (!active) return unavailable(res);
    const reports = await dbQueries.getAllReports(active.vaultId, undefined, active.grant);
    if (!await access.auditGrantResult(active.vaultId, req.userId, req.params.id, active.grant.revision, false)) {
      return unavailable(res);
    }
    return res.json({
      reports: reports.map(({ id, title, labName, notes, dateCollectedEpochMs, rawMeasurements, measurementRecords }) => ({
        id, title, labName, notes, dateCollectedEpochMs, ...formatReportMeasurements(id, rawMeasurements, true, measurementRecords)
      }))
    });
  }));

  router.post('/incoming/:id/chat', handle(async (req, res) => {
    const active = await access.getActiveGrant(req.params.id, req.userId);
    if (!active) return unavailable(res);
    if (!active.grant.allowChat) {
      await audit(active.vaultId, req.userId, 'clinician.chat', req.params.id, 'denied');
      return unavailable(res);
    }
    const { query, history = [] } = req.body || {};
    if (typeof query !== 'string' || !query.trim() || query.length > 2000 || !Array.isArray(history) || history.length > 12
      || history.some(message => !['user', 'assistant'].includes(message?.role)
        || typeof message.content !== 'string' || message.content.length > 4000)) {
      return res.status(400).json({ success: false, message: 'Enter a question of up to 2,000 characters.' });
    }

    // Prior replies could cite reports that were removed from this grant. Only
    // current, database-scoped evidence is sent to the model for delegated chat.
    const result = await ragChat.askMedicalAssistant(active.vaultId, query.trim(), [], {
      sharedReportsOnly: true, grant: active.grant
    });
    const allowed = await access.auditGrantResult(active.vaultId, req.userId, req.params.id, active.grant.revision, true);
    if (!allowed) return unavailable(res);
    await notify('clinician_chat_reply', { userId: req.userId });
    return res.json({ success: true, ...result, replyReceipt: issueReplyReceipt(req, result.answer) });
  }));

  router.use((error, req, res, next) => {
    console.error('[Care access]', error.code || error.name);
    return res.status(500).json({ success: false, message: 'Unable to complete this sharing request. Try again.' });
  });
  return router;
}

module.exports = { careAccessRouter };
