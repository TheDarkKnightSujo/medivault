const { randomUUID } = require('node:crypto');
const db = require('./index');

const permissions = {
  owner: ['read', 'source', 'upload', 'edit', 'delete', 'export', 'chat', 'share', 'manage', 'audit'],
  manager: ['read', 'source', 'upload', 'edit', 'delete', 'export', 'chat', 'share', 'audit'],
  caregiver: ['read', 'upload']
};

function describeVault(row) {
  return { id: row.id, name: row.name, kind: row.kind, role: row.role, permissions: permissions[row.role] };
}

const membershipSelect = `
  SELECT v.*, CASE WHEN v.owner_user_id = $1 THEN 'owner' ELSE m.role END AS role
  FROM vaults v LEFT JOIN vault_memberships m ON m.vault_id = v.id AND m.user_id = $1
  WHERE (v.owner_user_id = $1 OR m.user_id IS NOT NULL)
`;

async function getVaultAccess(userId, expectedId = userId, executor = db) {
  const result = await executor.query(membershipSelect + ' AND v.id = $2', [userId, expectedId]);
  return result.rows[0] ? describeVault(result.rows[0]) : null;
}

async function listVaults(userId) {
  const result = await db.query(membershipSelect + " ORDER BY (v.kind = 'personal') DESC, v.name, v.id", [userId]);
  return result.rows.map(describeVault);
}

function audit(vaultId, actorId, action, targetId = null, outcome = 'success', executor = db) {
  return executor.query(`
    INSERT INTO vault_audit_events (vault_id, actor_user_id, action, target_id, outcome)
    VALUES ($1, $2, $3, $4, $5)
  `, [vaultId, actorId, action, targetId, outcome]);
}

async function history(vaultId, beforeId) {
  const result = await db.query(`
    SELECT e.id, e.actor_user_id AS "actorId", NULLIF(actor.name, '') AS "actorName",
           actor.email AS "actorEmail", e.action, e.target_id AS "targetId",
           e.outcome, e.created_at AS "createdAt"
    FROM vault_audit_events e LEFT JOIN users actor ON actor.id = e.actor_user_id
    WHERE e.vault_id = $1 AND ($2::bigint IS NULL OR e.id < $2)
    ORDER BY e.id DESC LIMIT 51
  `, [vaultId, beforeId]);
  const events = result.rows.slice(0, 50);
  return { events, next: result.rows.length > 50 ? events.at(-1).id : null };
}

async function createFamilyVault(actor, name) {
  return db.transaction(async client => {
    const { rows: [row] } = await client.query(`
      INSERT INTO vaults (id, owner_user_id, kind, name) VALUES ($1, $2, 'family', $3)
      RETURNING id, name, kind, 'owner'::text AS role
    `, ['vlt_' + randomUUID(), actor, name]);
    await audit(row.id, actor, 'vault.create', row.id, 'success', client);
    return describeVault(row);
  });
}

async function members(vaultId) {
  const result = await db.query(`
    SELECT member.id, member.name, member.email, 'owner' AS role
    FROM vaults v JOIN users member ON member.id = v.owner_user_id WHERE v.id = $1
    UNION ALL
    SELECT member.id, member.name, member.email, m.role
    FROM vault_memberships m JOIN users member ON member.id = m.user_id WHERE m.vault_id = $1
    ORDER BY role DESC, email
  `, [vaultId]);
  return result.rows;
}

async function listInvitations(actorId) {
  const { rows } = await db.query(`
    SELECT i.id, i.vault_id AS "vaultId", v.name AS "vaultName", i.email, i.role,
      i.status, i.expires_at AS "expiresAt", (v.owner_user_id = actor.id) AS outgoing
    FROM vault_invitations i JOIN vaults v ON v.id = i.vault_id
    JOIN users actor ON actor.id = $1
    WHERE i.status = 'pending' AND i.expires_at > CURRENT_TIMESTAMP
      AND (v.owner_user_id = actor.id OR i.email = LOWER(TRIM(actor.email)))
    ORDER BY i.created_at DESC
  `, [actorId]);
  return rows;
}

async function invite(vaultId, actorId, email, role) {
  return db.transaction(async client => {
    const vault = await client.query("SELECT id FROM vaults WHERE id = $1 AND owner_user_id = $2 AND kind = 'family' FOR UPDATE", [vaultId, actorId]);
    if (!vault.rowCount) return null;
    const pending = await client.query(`
      SELECT id FROM vault_invitations
      WHERE vault_id = $1 AND status = 'pending' AND expires_at > CURRENT_TIMESTAMP AND (email = $2 OR (role = 'owner' AND $3 = 'owner'))
    `, [vaultId, email, role]);
    if (pending.rowCount) return null;
    const eligible = await client.query(`
      SELECT 1 FROM users actor WHERE actor.id = $2 AND LOWER(TRIM(actor.email)) <> $3
        AND CASE WHEN $4 = 'owner' THEN EXISTS (
          SELECT 1 FROM vault_memberships m JOIN users recipient ON recipient.id = m.user_id
          WHERE m.vault_id = $1 AND m.role = 'manager' AND LOWER(TRIM(recipient.email)) = $3
        ) ELSE NOT EXISTS (
          SELECT 1 FROM vault_memberships m JOIN users recipient ON recipient.id = m.user_id
          WHERE m.vault_id = $1 AND LOWER(TRIM(recipient.email)) = $3
        ) END
    `, [vaultId, actorId, email, role]);
    if (!eligible.rowCount) return null;
    const { rows: [invitation] } = await client.query(`
      INSERT INTO vault_invitations (id, vault_id, invited_by, email, role) VALUES ($1, $2, $3, $4, $5)
      RETURNING id, vault_id AS "vaultId", email, role, status, expires_at AS "expiresAt"
    `, [randomUUID(), vaultId, actorId, email, role]);
    await audit(vaultId, actorId, role === 'owner' ? 'ownership.invite' : 'member.invite', invitation.id, 'success', client);
    return invitation;
  });
}

async function respond(invitationId, actorId, accept) {
  return db.transaction(async client => {
    // Lock the vault before the invitation, in the same order as invite and revoke.
    const target = await client.query('SELECT vault_id FROM vault_invitations WHERE id = $1', [invitationId]);
    const vaultId = target.rows[0]?.vault_id;
    if (!vaultId) return null;
    const locked = await client.query('SELECT owner_user_id FROM vaults WHERE id = $1 FOR UPDATE', [vaultId]);
    const previousOwner = locked.rows[0]?.owner_user_id;
    if (!previousOwner || previousOwner === actorId) return null;
    const result = await client.query(`
      SELECT i.* FROM vault_invitations i JOIN users recipient ON recipient.id = $2
      WHERE i.id = $1 AND i.status = 'pending' AND i.expires_at > CURRENT_TIMESTAMP
        AND i.invited_by = $3 AND i.email = LOWER(TRIM(recipient.email))
      FOR UPDATE OF i
    `, [invitationId, actorId, previousOwner]);
    const invitation = result.rows[0];
    if (!invitation) return null;

    if (accept && invitation.role === 'owner') {
      const manager = await client.query("DELETE FROM vault_memberships WHERE vault_id = $1 AND user_id = $2 AND role = 'manager'", [vaultId, actorId]);
      if (!manager.rowCount) return null;
      await client.query('UPDATE vaults SET owner_user_id = $2 WHERE id = $1', [vaultId, actorId]);
      await client.query("INSERT INTO vault_memberships (vault_id, user_id, role) VALUES ($1, $2, 'manager')", [vaultId, previousOwner]);
      await client.query("UPDATE vault_invitations SET status = 'revoked' WHERE vault_id = $1 AND id <> $2 AND status = 'pending'", [vaultId, invitationId]);
    } else if (accept) {
      await client.query('INSERT INTO vault_memberships (vault_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [vaultId, actorId, invitation.role]);
    }

    await client.query('UPDATE vault_invitations SET status = $2 WHERE id = $1', [invitationId, accept ? 'accepted' : 'declined']);
    const action = invitation.role === 'owner' ? 'ownership' : 'member';
    await audit(vaultId, actorId, action + (accept ? '.accept' : '.decline'), invitationId, 'success', client);
    return { vaultId, status: accept ? 'accepted' : 'declined' };
  });
}

async function revokeMember(vaultId, actorId, memberId) {
  return db.transaction(async client => {
    const locked = await client.query('SELECT id FROM vaults WHERE id = $1 AND owner_user_id = $2 FOR UPDATE', [vaultId, actorId]);
    if (!locked.rowCount) return false;
    const result = await client.query('DELETE FROM vault_memberships WHERE vault_id = $1 AND user_id = $2 RETURNING user_id', [vaultId, memberId]);
    if (!result.rowCount) return false;
    await client.query("UPDATE follow_up_reminders SET status='cancelled',revision=revision+1,updated_at=NOW() " +
      "WHERE vault_id=$1 AND user_id=$2 AND status='active'", [vaultId, memberId]);
    await client.query(`
      UPDATE vault_invitations SET status = 'revoked'
      WHERE vault_id = $1 AND status = 'pending' AND email = (SELECT LOWER(TRIM(email)) FROM users WHERE id = $2)
    `, [vaultId, memberId]);
    await audit(vaultId, actorId, 'member.revoke', memberId, 'success', client);
    return true;
  });
}

async function revokeInvitation(vaultId, actorId, invitationId) {
  return db.transaction(async client => {
    const locked = await client.query('SELECT id FROM vaults WHERE id = $1 AND owner_user_id = $2 FOR UPDATE', [vaultId, actorId]);
    if (!locked.rowCount) return false;
    const result = await client.query("UPDATE vault_invitations SET status = 'revoked' WHERE vault_id = $1 AND id = $2 AND status = 'pending'", [vaultId, invitationId]);
    if (!result.rowCount) return false;
    await audit(vaultId, actorId, 'invitation.revoke', invitationId, 'success', client);
    return true;
  });
}

async function removeVault(vaultId, actorId, confirmationName) {
  const result = await db.query("DELETE FROM vaults WHERE id = $1 AND owner_user_id = $2 AND kind = 'family' AND name = $3",
    [vaultId, actorId, confirmationName]);
  return result.rowCount > 0;
}

module.exports = { permissions, getVaultAccess, listVaults, audit, history, createFamilyVault, members, listInvitations, invite, respond, revokeMember, revokeInvitation, removeVault };
