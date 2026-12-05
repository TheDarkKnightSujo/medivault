const db = require('./index');
const { getVaultAccess } = require('./vaultAccess');
const { reminderSchedule, visibleReminder, deviceSchedule } = require('../services/reminderSchedule');

class ReminderError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const unavailable = () => new ReminderError(404, 'This reminder or linked report is unavailable.');
const changed = () => new ReminderError(409, 'This reminder changed. Refresh it before trying again.');
const fields = `
  r.id, r.vault_id AS "vaultId", r.report_id AS "reportId", r.kind,
  r.local_date::text AS "localDate", r.local_time AS "localTime", r.time_zone AS "timeZone",
  r.recurrence, r.status, r.next_index AS "nextIndex", r.revision,
  r.last_completed_at AS "lastCompletedAt", r.updated_at AS "updatedAt"
`;
const readable = `
  (v.owner_user_id = r.user_id OR EXISTS (
    SELECT 1 FROM vault_memberships m WHERE m.vault_id = r.vault_id AND m.user_id = r.user_id
  ))
`;

async function listReminders(userId, vaultId) {
  const result = await db.query(`
    SELECT ${fields}, p.title AS "reportTitle"
    FROM follow_up_reminders r JOIN vaults v ON v.id = r.vault_id
    LEFT JOIN reports p ON p.id = r.report_id AND p.vault_id = r.vault_id
    WHERE r.user_id = $1 AND r.vault_id = $2 AND ${readable}
    ORDER BY (r.status = 'active') DESC, r.updated_at DESC, r.id DESC
    LIMIT 200
  `, [userId, vaultId]);
  const now = Date.now();
  return result.rows.map(reminder => visibleReminder(reminder, now))
    .sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
}

async function notificationsForUser(userId) {
  const result = await db.query(`
    SELECT ${fields} FROM follow_up_reminders r JOIN vaults v ON v.id = r.vault_id
    WHERE r.user_id = $1 AND r.status = 'active' AND ${readable}
  `, [userId]);
  return deviceSchedule(result.rows);
}

async function notificationTarget(userId, id, revision) {
  const result = await db.query(`
    SELECT r.id, r.vault_id AS "vaultId" FROM follow_up_reminders r JOIN vaults v ON v.id = r.vault_id
    WHERE r.id = $1 AND r.user_id = $2 AND r.revision = $3 AND r.status = 'active' AND ${readable}
  `, [id, userId, revision]);
  if (!result.rowCount) throw unavailable();
  return result.rows[0];
}

async function lockVault(client, userId, vaultId) {
  const locked = await client.query('SELECT id FROM vaults WHERE id = $1 FOR UPDATE', [vaultId]);
  if (!locked.rowCount || !(await getVaultAccess(userId, vaultId, client))?.permissions.includes('read')) throw unavailable();
}

async function getReminder(client, userId, vaultId, id) {
  const result = await client.query(`
    SELECT ${fields}, p.title AS "reportTitle"
    FROM follow_up_reminders r LEFT JOIN reports p ON p.id = r.report_id AND p.vault_id = r.vault_id
    WHERE r.id = $1 AND r.user_id = $2 AND r.vault_id = $3
  `, [id, userId, vaultId]);
  return result.rows[0];
}

async function checkReport(client, reportId, vaultId) {
  if (!reportId) return;
  const result = await client.query('SELECT id FROM reports WHERE id = $1 AND vault_id = $2 FOR KEY SHARE', [reportId, vaultId]);
  if (!result.rowCount) throw unavailable();
}

function checkFuture(input, now) {
  if (reminderSchedule(input).instant(0) <= now) throw new ReminderError(400, 'Choose a reminder time in the future.');
}

async function createReminder(userId, vaultId, id, input) {
  return db.transaction(async client => {
    await lockVault(client, userId, vaultId);
    const previous = await getReminder(client, userId, vaultId, id);
    if (previous) return visibleReminder(previous);
    checkFuture(input, Date.now());
    await checkReport(client, input.reportId, vaultId);
    const active = await client.query(`
      SELECT 1 FROM follow_up_reminders WHERE user_id = $1 AND vault_id = $2 AND status = 'active' OFFSET 99 LIMIT 1
    `, [userId, vaultId]);
    if (active.rowCount) throw new ReminderError(409, 'You can keep up to 100 active reminders in this vault.');
    const { kind, localDate, localTime, timeZone, recurrence, reportId } = input;
    const inserted = await client.query(`
      INSERT INTO follow_up_reminders (id,user_id,vault_id,kind,local_date,local_time,time_zone,recurrence,report_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING
    `, [id, userId, vaultId, kind, localDate, localTime, timeZone, recurrence, reportId]);
    if (!inserted.rowCount) throw unavailable();
    return visibleReminder(await getReminder(client, userId, vaultId, id));
  });
}

async function changeReminder(userId, vaultId, id, revision, change) {
  return db.transaction(async client => {
    await lockVault(client, userId, vaultId);
    const reminder = await getReminder(client, userId, vaultId, id);
    if (!reminder) throw unavailable();
    if (reminder.revision !== revision || reminder.status !== 'active') throw changed();

    const now = Date.now();
    if (change.type === 'edit') {
      const input = change.input;
      const rescheduled = ['localDate', 'localTime', 'timeZone', 'recurrence'].some(key => reminder[key] !== input[key]);
      if (rescheduled) checkFuture(input, now);
      await checkReport(client, input.reportId, vaultId);
      const { kind, localDate, localTime, timeZone, recurrence, reportId } = input;
      await client.query(`
        UPDATE follow_up_reminders SET kind=$2,local_date=$3,local_time=$4,time_zone=$5,recurrence=$6,report_id=$7,
          next_index = CASE WHEN $8 THEN 0 ELSE next_index END, revision=revision+1,updated_at=NOW()
        WHERE id=$1
      `, [id, kind, localDate, localTime, timeZone, recurrence, reportId, rescheduled]);
    } else if (change.type === 'cancel') {
      await client.query("UPDATE follow_up_reminders SET status='cancelled',revision=revision+1,updated_at=NOW() WHERE id=$1", [id]);
    } else {
      const current = visibleReminder(reminder, now);
      if (current.occurrenceIndex !== change.occurrenceIndex) throw changed();
      await client.query(`
        UPDATE follow_up_reminders SET status=$2,next_index=$3,revision=revision+1,
          updated_at=NOW(),last_completed_at=NOW() WHERE id=$1
      `, [id, reminder.recurrence === 'once' ? 'completed' : 'active', current.occurrenceIndex + 1]);
    }

    return visibleReminder(await getReminder(client, userId, vaultId, id), now);
  });
}

async function exportReminders(client, userId) {
  const result = await client.query(`
    SELECT ${fields} FROM follow_up_reminders r JOIN vaults v ON v.id = r.vault_id
    WHERE r.user_id = $1 AND ${readable} ORDER BY r.updated_at,r.id
  `, [userId]);
  return result.rows;
}

module.exports = { listReminders, notificationsForUser, notificationTarget, createReminder, changeReminder, exportReminders, ReminderError };
