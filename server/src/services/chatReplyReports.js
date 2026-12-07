const { createHmac, randomUUID, timingSafeEqual } = require('node:crypto');
const db = require('../db');
const { getJwtSecret } = require('./authService');

const reasons = ['incorrect', 'unsafe', 'offensive', 'other'];
const maxLength = 16000;
const validityMs = 6 * 60 * 60 * 1000;
const removeNull = value => value.replace(/\0/g, '');
const signature = (actor, id, expires, reply) => createHmac('sha256', getJwtSecret())
  .update(JSON.stringify(['chat-reply-report', actor.userId, actor.jti, id, expires, reply])).digest('hex');

function issueReplyReceipt(actor, reply) {
  const id = randomUUID();
  const expires = Date.now() + validityMs;
  return [id, expires, signature(actor, id, expires, removeNull(reply.slice(0, maxLength)))].join('.');
}

async function reportChatReply(actor, { receipt, reply, reason } = {}, executor = db) {
  const parts = typeof receipt === 'string' && /^([0-9a-f-]{36})\.(\d{13})\.([0-9a-f]{64})$/.exec(receipt);
  if (!parts || typeof reply !== 'string' || !reply.trim() || reply.length > maxLength ||
    !reasons.includes(reason)) return false;
  const cleanReply = removeNull(reply);
  if (!cleanReply.trim()) return false;
  const [, id, expiry, proof] = parts;
  const expires = Number(expiry);
  const now = Date.now();
  if (expires <= now || expires > now + validityMs ||
    !timingSafeEqual(Buffer.from(proof, 'hex'), Buffer.from(signature(actor, id, expires, cleanReply), 'hex'))) return false;

  await executor.query(`
    INSERT INTO chat_reply_reports (id, user_id, reason, reply) VALUES ($1, $2, $3, $4)
    ON CONFLICT (id) DO NOTHING
  `, [id, actor.userId, reason, cleanReply]);
  return true;
}

async function purgeChatReplyReports() {
  await db.query("DELETE FROM chat_reply_reports WHERE created_at < NOW() - INTERVAL '30 days'");
}

module.exports = { issueReplyReceipt, reportChatReply, purgeChatReplyReports };
