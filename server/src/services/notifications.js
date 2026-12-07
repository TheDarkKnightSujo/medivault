const db = require('../db');
const { sendSmtpEmail } = require('./authService');

const messages = {
  clinician_invite: ['Clinician invitation', 'Open MediVault and go to Clinician Access → Shared With Me to review your invitation.'],
  family_invite: ['Vault invitation', 'Open MediVault and go to Switch vault to review your invitation.'],
  clinician_updated: ['Clinician access updated', 'Open Clinician Access in MediVault to see your current permissions.'],
  clinician_revoked: ['Clinician access ended', 'Open MediVault to review your current access.'],
  clinician_accepted: ['Clinician invitation accepted', 'Open Clinician Access in MediVault to review your sharing settings.'],
  family_joined: ['Vault role assigned', 'Open MediVault to review your vault membership.'],
  family_removed: ['Vault access ended', 'Open MediVault to review your current vaults.'],
  chat_reply: ['New chat reply', 'Open MediVault AI to view your conversation.'],
  clinician_chat_reply: ['New shared report chat reply', 'Open Clinician Access to return to shared report chat.']
};

async function notify(kind, { userId, email } = {}) {
  try {
    if (!userId && kind !== 'clinician_invite' && kind !== 'family_invite' && email) {
      const result = await db.query('SELECT id FROM users WHERE LOWER(TRIM(email)) = $1 AND is_email_verified', [email]);
      userId = result.rows[0]?.id;
    }
    if (userId && kind !== 'clinician_invite' && kind !== 'family_invite') {
      await db.query('INSERT INTO account_notifications (user_id, kind) SELECT id, $2 FROM users WHERE id = $1', [userId, kind]);
    }
  } catch (error) {
    console.warn('[Notification inbox]', error.code || error.name);
  }

  if (kind.endsWith('chat_reply') || process.env.NODE_ENV === 'test' ||
    process.env.MEDIVAULT_NOTIFICATION_EMAIL_ENABLED !== 'true') return;
  void (async () => {
    if (!email && userId) {
      const result = await db.query('SELECT email FROM users WHERE id = $1 AND is_email_verified', [userId]);
      email = result.rows[0]?.email;
    }
    if (!email || /\.(?:invalid|test|example|localhost)$/i.test(email)) return;
    const [subject, body] = messages[kind];
    await sendSmtpEmail({ to: email, subject: 'MediVault: ' + subject, text: body });
  })().catch(error => console.warn('[Notification email]', error.code || error.name));
}

async function purgeNotifications() {
  await db.query("DELETE FROM account_notifications WHERE created_at < NOW() - INTERVAL '90 days'");
}

module.exports = { notify, messages, purgeNotifications };
