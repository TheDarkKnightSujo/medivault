const { Temporal } = require('@js-temporal/polyfill');

const kinds = ['repeat_test', 'upload_result', 'prepare_appointment'];
const recurrences = ['once', 'daily', 'weekly', 'monthly'];
const dayMs = 86400000;
const notificationLimit = 48;
const recurringWindowMs = 30 * dayMs;

function normalizeReminder(input) {
  const { kind, localDate, localTime, timeZone, recurrence, reportId = null } = input || {};
  if (!kinds.includes(kind) || !recurrences.includes(recurrence)) throw new Error('Choose a reminder and repeat frequency.');
  if (typeof localDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(localDate) ||
      typeof localTime !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(localTime)) {
    throw new Error('Use a calendar date in YYYY-MM-DD format and a time in 24-hour HH:mm format.');
  }
  if (reportId !== null && (typeof reportId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(reportId))) {
    throw new Error('Choose a valid report.');
  }
  let zone;
  try {
    if (typeof timeZone !== 'string' || !/^[A-Za-z][A-Za-z0-9_+/-]{0,99}$/.test(timeZone)) throw new Error();
    zone = new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
  } catch {
    throw new Error('Enter a time zone such as Asia/Kolkata or America/New_York.');
  }
  try {
    Temporal.PlainDate.from(localDate);
  } catch {
    throw new Error('Choose a valid calendar date.');
  }
  return { kind, localDate, localTime, timeZone: zone, recurrence, reportId };
}

function reminderSchedule(reminder) {
  const anchor = Temporal.PlainDateTime.from(reminder.localDate + 'T' + reminder.localTime);
  const { recurrence, timeZone } = reminder;
  function instant(index) {
    let dateTime = anchor;
    if (index) {
      if (recurrence === 'monthly') dateTime = anchor.add({ months: index });
      else dateTime = anchor.add({ days: index * (recurrence === 'weekly' ? 7 : 1) });
    }
    return dateTime.toZonedDateTime(timeZone, { disambiguation: 'compatible' }).epochMilliseconds;
  }

  function currentIndex(now) {
    if (recurrence === 'once') return 0;
    const today = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(timeZone).toPlainDate();
    const firstDate = anchor.toPlainDate();
    const roughIndex = recurrence === 'monthly'
      ? (today.year - firstDate.year) * 12 + today.month - firstDate.month
      : Math.floor(firstDate.until(today).days / (recurrence === 'weekly' ? 7 : 1));
    const cursor = reminder.nextIndex || 0;
    let index = Math.max(cursor, roughIndex);
    if (index > cursor && instant(index) > now) index--;
    while (instant(index + 1) <= now) index++;
    return index;
  }

  return { instant, currentIndex };
}

function visibleReminder(reminder, now = Date.now()) {
  if (reminder.status !== 'active') return { ...reminder, occurrenceIndex: null, dueAt: null };
  const schedule = reminderSchedule(reminder);
  const occurrenceIndex = schedule.currentIndex(now);
  return { ...reminder, occurrenceIndex, dueAt: schedule.instant(occurrenceIndex) };
}

function deviceSchedule(reminders, now = Date.now()) {
  const window = now + recurringWindowMs;
  const planned = [];
  for (const reminder of reminders) {
    const schedule = reminderSchedule(reminder);
    let index = schedule.currentIndex(now);
    if (reminder.recurrence === 'once') {
      const fireAt = schedule.instant(0);
      if (fireAt > now) planned.push({ id: reminder.id, revision: reminder.revision, fireAt });
      continue;
    }
    while (schedule.instant(index) <= now) index++;
    let fireAt = schedule.instant(index);
    planned.push({ id: reminder.id, revision: reminder.revision, fireAt });
    for (let next = index + 1; next <= index + notificationLimit; next++) {
      const nextAt = schedule.instant(next);
      if (nextAt > window) break;
      if (nextAt !== fireAt) planned.push({ id: reminder.id, revision: reminder.revision, fireAt: nextAt });
      fireAt = nextAt;
    }
  }
  planned.sort((a, b) => a.fireAt - b.fireAt || a.id.localeCompare(b.id));
  return {
    notifications: planned.slice(0, notificationLimit),
    active: reminders.map(({ id, revision }) => ({ id, revision })),
    limited: planned.length > notificationLimit
  };
}

module.exports = { normalizeReminder, reminderSchedule, visibleReminder, deviceSchedule };
