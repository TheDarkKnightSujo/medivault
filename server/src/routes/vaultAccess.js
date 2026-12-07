const { Router } = require('express');
const { notify } = require('../services/notifications');
const vaults = require('../db/vaultAccess');

const unavailable = res => res.status(404).json({ success: false, message: 'Vault or permission is unavailable.' });
const noDatabase = res => res.status(503).json({ success: false, message: 'Family vaults require database storage.' });

function validVaultId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

function validInvitationId(id) {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
}

function auditTarget(id) {
  return validVaultId(id) ? id : null;
}

function disposablePersonalVault(userId) {
  return { id: userId, name: 'Personal Vault', kind: 'personal', role: 'owner', permissions: vaults.permissions.owner };
}

function createVaultAuthorization(hasDatabase) {
  return (permission, event) => async (req, res, next) => {
    const vaultId = req.params.vaultId ?? req.get('X-Vault-Id') ?? req.userId;
    if (!validVaultId(vaultId)) return unavailable(res);
    try {
      const access = hasDatabase()
        ? await vaults.getVaultAccess(req.userId, vaultId)
        : vaultId === req.userId ? disposablePersonalVault(req.userId) : null;
      if (!access) return unavailable(res);
      const target = auditTarget(req.params.id);
      if (!access.permissions.includes(permission)) {
        if (event && hasDatabase()) await vaults.audit(vaultId, req.userId, event, target, 'denied');
        return unavailable(res);
      }
      req.vault = access;
      res.set('Cache-Control', 'private, no-store');
      if (event && hasDatabase()) {
        // Record what the API returned, without retaining request or response bodies.
        res.once('finish', () => {
          const outcome = res.statusCode < 400 ? 'success' : 'denied';
          vaults.audit(vaultId, req.userId, event, auditTarget(req.auditTarget) || target, outcome)
            .catch(error => console.error('[Vault audit]', error.code || error.name));
        });
      }
      return next();
    } catch (error) {
      console.error('[Vault authorization]', error.code || error.name);
      return res.status(503).json({ success: false, message: 'Could not verify vault access.' });
    }
  };
}

function vaultRouter(hasDatabase, authorize) {
  const router = Router();
  const handle = handler => (req, res, next) => handler(req, res).catch(next);

  router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  router.param('inviteId', (req, res, next, id) => validInvitationId(id) ? next() : unavailable(res));

  router.get('/', handle(async (req, res) => {
    const items = hasDatabase() ? await vaults.listVaults(req.userId) : [disposablePersonalVault(req.userId)];
    return res.json({ vaults: items });
  }));

  router.post('/', handle(async (req, res) => {
    if (!hasDatabase()) return noDatabase(res);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 120) return res.status(400).json({ message: 'Enter a vault name of up to 120 characters.' });
    return res.status(201).json({ vault: await vaults.createFamilyVault(req.userId, name) });
  }));

  router.get('/invitations', handle(async (req, res) => {
    return res.json({ invitations: hasDatabase() ? await vaults.listInvitations(req.userId) : [] });
  }));

  router.put('/invitations/:inviteId', handle(async (req, res) => {
    if (!hasDatabase()) return noDatabase(res);
    if (typeof req.body?.accept !== 'boolean') return res.status(400).json({ message: 'Choose whether to accept the invitation.' });
    const result = await vaults.respond(req.params.inviteId, req.userId, req.body.accept);
    if (result?.status === 'accepted') await notify('family_joined', { userId: req.userId });
    return result ? res.json(result) : unavailable(res);
  }));

  router.get('/:vaultId/members', authorize('manage'), handle(async (req, res) => {
    if (!hasDatabase()) return noDatabase(res);
    return res.json({ members: await vaults.members(req.vault.id) });
  }));

  router.post('/:vaultId/invitations', authorize('manage'), handle(async (req, res) => {
    if (!hasDatabase()) return noDatabase(res);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const role = req.body?.role;
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(email) || email.length > 255 || !['caregiver', 'manager', 'owner'].includes(role)) {
      return res.status(400).json({ message: 'Enter a recipient email and choose a role.' });
    }
    const invitation = await vaults.invite(req.vault.id, req.userId, email, role);
    if (invitation) await notify('family_invite', { email });
    return invitation ? res.status(201).json({ invitation })
      : res.status(409).json({ message: 'This recipient is already a member, has a pending invitation, or is ineligible. Ownership can only be transferred to an active manager.' });
  }));

  router.delete('/:vaultId/invitations/:inviteId', authorize('manage'), handle(async (req, res) => {
    if (!hasDatabase()) return noDatabase(res);
    return await vaults.revokeInvitation(req.vault.id, req.userId, req.params.inviteId)
      ? res.json({ success: true }) : unavailable(res);
  }));

  router.delete('/:vaultId/members/:memberId', authorize('manage'), handle(async (req, res) => {
    if (!hasDatabase()) return noDatabase(res);
    if (!await vaults.revokeMember(req.vault.id, req.userId, req.params.memberId)) return unavailable(res);
    await notify('family_removed', { userId: req.params.memberId });
    return res.json({ success: true });
  }));

  router.get('/:vaultId/history', authorize('audit'), handle(async (req, res) => {
    if (!hasDatabase()) return noDatabase(res);
    const before = req.query.before;
    if (before !== undefined && (typeof before !== 'string' || !/^\d{1,18}$/.test(before))) {
      return res.status(400).json({ message: 'Invalid history cursor.' });
    }
    return res.json(await vaults.history(req.vault.id, before || null));
  }));

  router.delete('/:vaultId', authorize('manage'), handle(async (req, res) => {
    if (!hasDatabase()) return noDatabase(res);
    if (typeof req.body?.confirmationName !== 'string' || req.body.confirmationName !== req.vault.name) {
      return res.status(400).json({ message: 'Enter the full family vault name to confirm deletion.' });
    }
    return await vaults.removeVault(req.vault.id, req.userId, req.body.confirmationName)
      ? res.json({ success: true }) : unavailable(res);
  }));

  router.use((error, req, res, next) => {
    console.error('[Vault]', error.code || error.name);
    return res.status(500).json({ message: 'Could not complete the vault request.' });
  });
  return router;
}

module.exports = { createVaultAuthorization, vaultRouter };
