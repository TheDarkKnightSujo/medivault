const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeReminder, reminderSchedule, visibleReminder, deviceSchedule } = require('../services/reminderSchedule');

function reminder(overrides = {}) {
  return { id: 'test', revision: 1, status: 'active', nextIndex: 0, ...normalizeReminder({
    kind: 'repeat_test', localDate: '2026-03-07', localTime: '02:30',
    timeZone: 'America/New_York', recurrence: 'daily', ...overrides
  }) };
}

test('calendar recurrence keeps the saved wall time through daylight saving and month ends', () => {
  const spring = reminderSchedule(reminder());
  assert.equal(spring.instant(0), Date.parse('2026-03-07T07:30Z'));
  assert.equal(spring.instant(1), Date.parse('2026-03-08T07:30Z'));
  assert.equal(spring.instant(2), Date.parse('2026-03-09T06:30Z'));
  const fall = reminderSchedule(reminder({ localDate: '2026-11-01', localTime: '01:30' }));
  assert.equal(fall.instant(0), Date.parse('2026-11-01T05:30Z'));
  assert.equal(fall.instant(1), Date.parse('2026-11-02T06:30Z'));
  const month = reminderSchedule(reminder({ localDate: '2026-01-31', localTime: '09:00', timeZone: 'UTC', recurrence: 'monthly' }));
  assert.equal(month.instant(1), Date.parse('2026-02-28T09:00Z'));
  assert.equal(month.instant(2), Date.parse('2026-03-31T09:00Z'));
  assert.throws(() => reminder({ localDate: '2026-02-29' }), /valid calendar date/);
  assert.throws(() => reminder({ timeZone: '+06:30' }), /Enter a time zone/);
});

test('the notification plan skips overdue occurrences, keeps future one-time reminders, and limits the local queue', () => {
  const now = Date.parse('2026-03-09T08:00Z');
  const repeating = reminder();
  assert.equal(visibleReminder(repeating, now).occurrenceIndex, 2);
  assert.equal(visibleReminder({ ...repeating, nextIndex: 3 }, now).dueAt, Date.parse('2026-03-10T06:30Z'));
  const longTerm = { ...reminder({ recurrence: 'once', localDate: '2026-12-01' }), id: 'long' };
  const plan = deviceSchedule([repeating, longTerm], now);
  assert.equal(plan.notifications[0].fireAt, Date.parse('2026-03-10T06:30Z'));
  assert.equal(plan.notifications.at(-1).id, 'long');
  const limited = deviceSchedule([repeating, { ...repeating, id: 'another' }], now);
  assert.equal(limited.notifications.length, 48);
  assert.equal(limited.limited, true);
  assert.equal(new Set(limited.notifications.map(job => job.id + ':' + job.fireAt)).size, 48);
});
