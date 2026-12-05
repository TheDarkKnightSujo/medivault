const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const compiled = mkdtempSync(path.join(tmpdir(), 'medivault-reminders-test-'));
after(() => rmSync(compiled, { recursive: true, force: true }));
execFileSync(process.execPath, [
  require.resolve('typescript/bin/tsc'), '--ignoreConfig', '--outDir', compiled, '--target', 'es2022',
  '--module', 'commonjs', 'src/utils/reminderJobs.ts'
], { cwd: path.resolve(__dirname, '..') });
writeFileSync(path.join(compiled, 'package.json'), '{"type":"commonjs"}');
const { localReminderId, parseLocalReminderId, reconcileReminderJobs } = require(path.join(compiled, 'utils/reminderJobs.js'));

const a = 'bc7e87da-57e1-48a6-9a61-e2027c790960';
const b = '99e4e080-81c8-49c2-81d7-ab2bb64aac74';
const now = 1800000000000;
const job = { id: a, revision: 2, fireAt: now + 1000 };
const id = localReminderId(job);
const stale = localReminderId({ ...job, revision: 1 });
const anotherAccount = localReminderId({ ...job, id: b });
const due = localReminderId({ ...job, fireAt: now - 500 });
const plan = { active: [job], limited: false, notifications: [job] };

test('restart keeps matching OS jobs, replaces stale schedules, and scopes tap metadata to the reminder', () => {
  assert.deepEqual(parseLocalReminderId(id), { id: a, revision: 2 });
  assert.equal(parseLocalReminderId('other-app:1'), null);
  assert.deepEqual(reconcileReminderJobs(plan, [stale, anotherAccount, 'unrelated'], [due, stale, 'unrelated'], now), {
    cancel: [stale, anotherAccount], dismiss: [stale], schedule: [job]
  });
  assert.deepEqual(reconcileReminderJobs(plan, [id], [due], now), { cancel: [], dismiss: [], schedule: [] });
  const timezoneUpdate = { ...job, fireAt: job.fireAt - 600 };
  assert.deepEqual(reconcileReminderJobs({ ...plan, notifications: [timezoneUpdate, timezoneUpdate] }, [id], [], now), {
    cancel: [id], dismiss: [], schedule: [timezoneUpdate]
  });
});

test('permission denial, logout, and access revocation clear managed jobs and delivered notifications', () => {
  const empty = { active: [], limited: false, notifications: [] };
  assert.deepEqual(reconcileReminderJobs(empty, [id, 'unrelated'], [due, 'unrelated'], now), {
    cancel: [id], dismiss: [due], schedule: []
  });
  assert.deepEqual(reconcileReminderJobs(plan, [id], [due], job.fireAt + 1), {
    cancel: [id], dismiss: [], schedule: []
  });
});
