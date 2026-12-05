import { Platform } from 'react-native';
import type * as ExpoNotifications from 'expo-notifications';
import { getStoredItem, removeStoredItem, setStoredItem } from '../utils/tokenStorage';
import { localReminderId, parseLocalReminderId, reconcileReminderJobs, reminderNotificationKind } from '../utils/reminderJobs';
import type { ReminderDeviceSchedule, ReminderNotificationTarget } from '../types';
import { CareRequestError, remindersApi } from './api';

const native: typeof ExpoNotifications | null = Platform.OS === 'ios' || Platform.OS === 'android'
  ? require('expo-notifications') : null;
const channelId = 'follow-up-reminders';
const preferenceKey = (id: string) => 'medivault_reminder_alerts_' + id;

export type ReminderAlerts =
  | { status: 'unsupported' | 'off' | 'denied' | 'waiting' | 'unavailable' }
  | { status: 'scheduled'; count: number; limited: boolean };

let snapshot: ReminderAlerts = { status: native ? 'waiting' : 'unsupported' };
const listeners = new Set<() => void>();
export const getReminderAlerts = () => snapshot;
export function subscribeReminderAlerts(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function publish(value: ReminderAlerts) {
  snapshot = value;
  for (const listener of listeners) listener();
}

native?.setNotificationHandler({
  handleNotification: async notification => {
    const show = notification.request.content.data?.kind === reminderNotificationKind;
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: false, shouldSetBadge: false };
  }
});

const emptySchedule: ReminderDeviceSchedule = { notifications: [], active: [], limited: false };
let generation = 0;
let work: Promise<void> = Promise.resolve();

function enqueue(task: (isCurrent: () => boolean) => Promise<void>) {
  const request = ++generation;
  const isCurrent = () => request === generation;
  work = work.catch(() => {}).then(async () => {
    if (!isCurrent()) return;
    try {
      await task(isCurrent);
    } catch {
      if (isCurrent()) publish({ status: 'unavailable' });
    }
  });
  return work;
}

async function applySchedule(plan: ReminderDeviceSchedule, isCurrent: () => boolean) {
  if (!native) return;
  const [pending, shown] = await Promise.all([
    native.getAllScheduledNotificationsAsync(), native.getPresentedNotificationsAsync()
  ]);
  if (!isCurrent()) return;
  const changes = reconcileReminderJobs(plan, pending.map(item => item.identifier),
    shown.map(item => item.request.identifier), Date.now());
  await Promise.all([
    ...changes.cancel.map(id => native.cancelScheduledNotificationAsync(id)),
    ...changes.dismiss.map(id => native.dismissNotificationAsync(id))
  ]);
  for (const job of changes.schedule) {
    if (!isCurrent()) return;
    if (job.fireAt <= Date.now()) continue;
    await native.scheduleNotificationAsync({
      identifier: localReminderId(job),
      content: {
        title: 'MediVault', body: 'You have a follow-up reminder.',
        data: { kind: reminderNotificationKind }
      },
      trigger: { type: native.SchedulableTriggerInputTypes.DATE, date: job.fireAt, channelId }
    });
  }
}

async function configureChannel() {
  if (Platform.OS !== 'android' || !native) return;
  await native.setNotificationChannelAsync(channelId, {
    name: 'Follow-up reminders',
    importance: native.AndroidImportance.DEFAULT,
    lockscreenVisibility: native.AndroidNotificationVisibility.PRIVATE
  });
}

async function isPermitted() {
  if (!native) return false;
  const permission = await native.getPermissionsAsync();
  const channel = Platform.OS === 'android' ? await native.getNotificationChannelAsync(channelId) : null;
  return channel?.importance !== native.AndroidImportance.NONE &&
    (permission.granted || permission.ios?.status === native.IosAuthorizationStatus.PROVISIONAL ||
      permission.ios?.status === native.IosAuthorizationStatus.EPHEMERAL);
}

export function clearReminderNotifications() {
  if (!native) return Promise.resolve();
  const request = ++generation;
  work = work.catch(() => {}).then(async () => {
    try {
      await applySchedule(emptySchedule, () => true);
      if (request === generation) publish({ status: 'off' });
    } catch {
      if (request === generation) publish({ status: 'unavailable' });
    }
  });
  return work;
}

export function syncReminderNotifications(accountId: string, token: string) {
  if (!native) return Promise.resolve();
  return enqueue(async isCurrent => {
    if (await getStoredItem(preferenceKey(accountId)) !== 'enabled') {
      await applySchedule(emptySchedule, isCurrent);
      if (isCurrent()) publish({ status: 'off' });
      return;
    }
    await configureChannel();
    if (!await isPermitted()) {
      await applySchedule(emptySchedule, isCurrent);
      if (isCurrent()) publish({ status: 'denied' });
      return;
    }
    let plan;
    try {
      plan = await remindersApi.deviceSchedule(token);
    } catch (error) {
      if (error instanceof CareRequestError && [401, 403, 404].includes(error.status)) {
        await applySchedule(emptySchedule, isCurrent);
      }
      throw error;
    }
    if (!isCurrent()) return;
    await applySchedule(plan, isCurrent);
    if (isCurrent()) publish({ status: 'scheduled', count: plan.notifications.length, limited: plan.limited });
  });
}

export async function enableReminderNotifications(accountId: string, token: string, isCurrent: () => boolean) {
  if (!native) return;
  await setStoredItem(preferenceKey(accountId), 'enabled');
  await configureChannel();
  if (!await isPermitted()) await native.requestPermissionsAsync();
  if (isCurrent()) await syncReminderNotifications(accountId, token);
}

export async function disableReminderNotifications(accountId: string) {
  await removeStoredItem(preferenceKey(accountId));
  await clearReminderNotifications();
}

export async function removeReminderAlertPreference(accountId: string) {
  await removeStoredItem(preferenceKey(accountId));
}

export function subscribeReminderTaps(onTap: (target: ReminderNotificationTarget) => void) {
  if (!native) return () => {};
  const notifications = native;
  function open(response: ExpoNotifications.NotificationResponse | null) {
    if (!response || response.actionIdentifier !== notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const request = response.notification.request;
    const target = parseLocalReminderId(request.identifier);
    if (request.content.data?.kind !== reminderNotificationKind || !target) return;
    notifications.clearLastNotificationResponse();
    onTap(target);
  }
  const subscription = notifications.addNotificationResponseReceivedListener(open);
  open(notifications.getLastNotificationResponse());
  return () => { subscription.remove(); };
}
