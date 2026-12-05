import type { ReminderDeviceSchedule, ReminderNotificationTarget, ReminderOccurrence } from '../types';

export const reminderNotificationKind = 'medivault-reminder';
const uuidPattern = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const scopedIdPattern = new RegExp('^' + reminderNotificationKind + ':(' + uuidPattern + '):([1-9][0-9]*):([1-9][0-9]*)$');

export function localReminderId(occurrence: ReminderOccurrence) {
  return [reminderNotificationKind, occurrence.id, occurrence.revision, occurrence.fireAt].join(':');
}

export function parseLocalReminderId(identifier: string): ReminderNotificationTarget | null {
  const match = scopedIdPattern.exec(identifier);
  if (!match) return null;
  const revision = Number(match[2]);
  return Number.isSafeInteger(revision) ? { id: match[1], revision } : null;
}

export function reconcileReminderJobs(plan: ReminderDeviceSchedule, pending: string[], presented: string[], now: number) {
  const future = new Map(plan.notifications.filter(job => job.fireAt > now).map(job => [localReminderId(job), job]));
  const existing = new Set(pending);
  const active = new Map(plan.active.map(target => [target.id, target.revision]));
  return {
    cancel: pending.filter(id => parseLocalReminderId(id) && !future.has(id)),
    dismiss: presented.filter(id => {
      const details = parseLocalReminderId(id);
      return details && active.get(details.id) !== details.revision;
    }),
    schedule: [...future].filter(([id]) => !existing.has(id)).map(([, job]) => job)
  };
}
