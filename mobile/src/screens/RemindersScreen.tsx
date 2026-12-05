import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator, AppState, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View
} from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ReportPicker } from '../components/ReportPicker';
import { remindersApi } from '../services/api';
import {
  disableReminderNotifications, enableReminderNotifications, getReminderAlerts, subscribeReminderAlerts, syncReminderNotifications
} from '../services/reminderNotifications';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import type { FollowUpReminder, ReminderInput, ReminderKind, ReminderRecurrence } from '../types';

const kinds: Record<ReminderKind, string> = {
  repeat_test: 'Repeat a test',
  upload_result: 'Upload a result',
  prepare_appointment: 'Prepare for an appointment'
};
const recurrences: Record<ReminderRecurrence, string> = {
  once: 'Once', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly'
};
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const pad = (value: number) => String(value).padStart(2, '0');

function defaultReminder(reportId: string | null): ReminderInput {
  const date = new Date(Date.now() + 60 * 60000);
  return {
    kind: 'repeat_test', recurrence: 'once', timeZone: deviceZone(), reportId,
    localDate: [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-'),
    localTime: pad(date.getHours()) + ':' + pad(date.getMinutes())
  };
}

function displayTime(epochMs: number, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone
  }).format(epochMs);
}

interface Draft {
  input: ReminderInput;
  id: string;
  original: FollowUpReminder | null;
}

const newDraft = (reportId: string | null = null): Draft => ({
  input: defaultReminder(reportId), id: randomUUID(), original: null
});

export function RemindersScreen() {
  const { theme } = useAppTheme();
  const { profile, reminderReportId, focusedReminderId, reports, selectReport, setScreen } = useMediVaultStore();
  const vault = useCurrentVault();
  const vaultId = vault?.id ?? profile.id;
  const [items, setItems] = useState<FollowUpReminder[]>([]);
  const [draft, setDraft] = useState<Draft | null>(() => reminderReportId ? newDraft(reminderReportId) : null);
  const [showReports, setShowReports] = useState(false);
  const [cancelId, setCancelId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [alertBusy, setAlertBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const alertStatus = useSyncExternalStore(subscribeReminderAlerts, getReminderAlerts, getReminderAlerts);
  const mounted = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const listGeneration = useRef(0);

  async function load() {
    const request = ++listGeneration.current;
    try {
      const result = await remindersApi.list();
      if (mounted.current && request === listGeneration.current) setItems(result);
    } catch (err) {
      if (mounted.current && request === listGeneration.current) {
        setItems([]);
        setError(err instanceof Error ? err.message : 'Could not load reminders.');
      }
    } finally {
      if (mounted.current && request === listGeneration.current) setLoading(false);
    }
  }

  useEffect(() => {
    mounted.current = true;
    void load();
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') void load();
    });
    const poll = setInterval(() => { if (AppState.currentState === 'active') void load(); }, 60000);
    return () => { mounted.current = false; clearInterval(poll); foreground.remove(); };
  }, []);

  function isCurrent() {
    const current = useMediVaultStore.getState();
    return current.profile.sessionToken === profile.sessionToken &&
      (current.activeVaultId || current.profile.id) === vaultId && current.profile.isLoggedIn;
  }

  async function change(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
      if (!mounted.current || !isCurrent()) return;
      if (profile.sessionToken) void syncReminderNotifications(profile.id, profile.sessionToken);
      await load();
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : 'Could not save this reminder.');
      await load();
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function configureAlerts(enable: boolean) {
    if (!profile.sessionToken) return;
    setAlertBusy(true);
    setError('');
    try {
      if (enable) await enableReminderNotifications(profile.id, profile.sessionToken, isCurrent);
      else await disableReminderNotifications(profile.id);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : 'Could not update device alerts.');
    } finally {
      if (mounted.current) setAlertBusy(false);
    }
  }

  function changeDraft<K extends keyof ReminderInput>(key: K, value: ReminderInput[K]) {
    setDraft(current => current ? { ...current, input: { ...current.input, [key]: value } } : null);
  }

  const active = items.filter(item => item.status === 'active');
  const history = items.filter(item => item.status !== 'active');
  const visibleActive = [...active].sort((a, b) => Number(b.id === focusedReminderId) - Number(a.id === focusedReminderId));
  const detail = { color: theme.textSecondary, lineHeight: 20 };
  const heading = [styles.heading, { color: theme.textPrimary }];
  const panel = [styles.panel, { backgroundColor: theme.card, borderColor: theme.border }];

  function action(label: string, press: () => void, primary = false, disabled = busy) {
    return <Pressable accessibilityRole="button" disabled={disabled} onPress={press}
      style={[styles.action, { backgroundColor: primary ? theme.primary : theme.card,
        borderColor: theme.border, opacity: disabled ? 0.55 : 1 }]}>
      <Text style={{ color: primary ? '#FFF' : theme.primary, fontWeight: '700' }}>{label}</Text>
    </Pressable>;
  }

  function fields<K extends 'localDate' | 'localTime' | 'timeZone'>(key: K, label: string, placeholder: string) {
    return <View style={styles.fieldGroup}>
      <Text style={detail}>{label}</Text>
      <TextInput accessibilityLabel={label} value={draft?.input[key]} placeholder={placeholder} placeholderTextColor={theme.textSecondary}
        editable={!busy} onChangeText={value => changeDraft(key, value)} autoCapitalize="none" autoCorrect={false}
        style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]} />
    </View>;
  }

  function options<T extends string>(labels: Record<T, string>, selected: T, set: (value: T) => void) {
    return <View style={styles.options}>
      {(Object.entries(labels) as [T, string][]).map(([value, label]) => (
        <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: selected === value }}
          disabled={busy} onPress={() => set(value)} style={[styles.option, {
            borderColor: selected === value ? theme.primary : theme.border,
            backgroundColor: selected === value ? theme.container : theme.card
          }]}>
          <Text style={{ color: selected === value ? theme.primary : theme.textPrimary }}>{label}</Text>
        </Pressable>
      ))}
    </View>;
  }

  return (
    <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Pressable accessibilityRole="button" onPress={() => {
        if (reminderReportId) selectReport(reminderReportId);
        setScreen(reminderReportId ? 'report_detail' : 'dashboard');
      }}>
        <Text style={{ color: theme.primary, fontWeight: '700' }}>← {reminderReportId ? 'Back to report' : 'Back to vault'}</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>Follow-up reminders</Text>
      <Text style={detail}>{vault?.name ?? 'Personal Vault'}</Text>
      {alertStatus.status === 'unsupported' ?
        <Text style={detail}>Reminders appear here. Device alerts are available in the mobile app.</Text> :
        <View style={panel}>
          <Text accessibilityRole="header" style={heading}>Alerts on this device</Text>
          <Text style={detail}>
            {alertStatus.status === 'scheduled' ? 'Device alerts enabled. Lock-screen text is generic.' :
              alertStatus.status === 'denied' ? 'Notifications are blocked in device settings. Your reminders are still saved here.' :
                alertStatus.status === 'unavailable' ? 'The device schedule could not be refreshed. Your saved reminders are still available here.' :
                  'Enable generic lock-screen alerts for your reminders across the vaults you can access.'}
          </Text>
          {alertStatus.status === 'scheduled' && alertStatus.limited &&
            <Text style={detail}>The next alerts are scheduled first. Open MediVault to refresh later alerts.</Text>}
          {alertStatus.status === 'denied' && action('Open device settings', () => { void Linking.openSettings(); }, false, alertBusy)}
          {alertStatus.status === 'unavailable' &&
            action('Refresh device alerts', () => { if (profile.sessionToken) void syncReminderNotifications(profile.id, profile.sessionToken); }, false, alertBusy)}
          {alertStatus.status === 'off' ? action('Enable device alerts', () => { void configureAlerts(true); }, false, alertBusy) :
            alertStatus.status !== 'waiting' && action('Turn off device alerts', () => { void configureAlerts(false); }, false, alertBusy)}
        </View>}
      {!draft && action('Add reminder', () => { setDraft(newDraft()); setError(''); }, true)}
      {draft && <View style={panel}>
        <Text accessibilityRole="header" style={heading}>{draft.original ? 'Edit reminder' : 'New reminder'}</Text>
        {options(kinds, draft.input.kind, value => changeDraft('kind', value))}
        <View style={styles.options}>
          {fields('localDate', 'Date', 'YYYY-MM-DD')}
          {fields('localTime', 'Time (24 hour)', 'HH:mm')}
        </View>
        {fields('timeZone', 'Time zone', 'Asia/Kolkata')}
        {action('Use device time zone', () => changeDraft('timeZone', deviceZone()))}
        <Text style={detail}>Recurring reminders keep this time zone even when you travel.</Text>
        {options(recurrences, draft.input.recurrence, value => changeDraft('recurrence', value))}
        <Text style={detail}>Linked report (optional)</Text>
        {draft.input.reportId && <Text style={{ color: theme.textPrimary }}>
          {reports.find(report => report.id === draft.input.reportId)?.title ?? draft.original?.reportTitle ?? 'Selected report'}
        </Text>}
        <View style={styles.options}>
          {action(draft.input.reportId ? 'Change report' : 'Choose a report', () => setShowReports(true), false, busy || !reports.length)}
          {draft.input.reportId && action('Remove report link', () => changeDraft('reportId', null))}
        </View>
        {action('Save reminder', () => { void change(async () => {
          const input = { ...draft.input, localDate: draft.input.localDate.trim(),
            localTime: draft.input.localTime.trim(), timeZone: draft.input.timeZone.trim() };
          if (draft.original) await remindersApi.edit(draft.original, input);
          else await remindersApi.create(draft.id, input);
          setDraft(null);
          setNotice('Reminder saved.');
        }); }, true)}
        {action('Close editor', () => setDraft(null))}
      </View>}
      {!!error && <Text accessibilityRole="alert" style={{ color: theme.criticalRed }}>{error}</Text>}
      {!!notice && <Text accessibilityLiveRegion="polite" style={detail}>{notice}</Text>}
      <Text accessibilityRole="header" style={heading}>Active reminders</Text>
      {loading ? <ActivityIndicator color={theme.primary} /> : !active.length && <Text style={detail}>No active reminders in this vault.</Text>}
      {visibleActive.map(reminder => (
        <View key={reminder.id} style={[...panel, reminder.id === focusedReminderId && { borderColor: theme.primary, borderWidth: 2 }]}>
          <Text style={heading}>{kinds[reminder.kind]}</Text>
          <Text style={detail}>{reminder.dueAt !== null && displayTime(reminder.dueAt, reminder.timeZone)} · {reminder.timeZone}</Text>
          <Text style={detail}>{recurrences[reminder.recurrence]}{reminder.dueAt !== null && reminder.dueAt < Date.now() ? ' · Due' : ''}</Text>
          {reminder.reportId && reminder.reportTitle &&
            <Pressable accessibilityRole="link" onPress={() => { selectReport(reminder.reportId); setScreen('report_detail'); }}>
              <Text style={{ color: theme.primary, fontWeight: '700' }}>Open {reminder.reportTitle}</Text>
            </Pressable>}
          {cancelId === reminder.id ? <View style={styles.options}>
            {action('Confirm cancellation', () => { void change(async () => {
              await remindersApi.change(reminder, 'cancel');
              setCancelId('');
              setNotice('Reminder cancelled.');
            }); })}
            {action('Keep reminder', () => setCancelId(''))}
          </View> : <View style={styles.options}>
            {action('Edit', () => {
              setDraft({ id: reminder.id, original: reminder, input: reminder });
              setError('');
              scroll.current?.scrollTo({ y: 0, animated: true });
            })}
            {action(reminder.recurrence === 'once' ? 'Complete' : 'Complete occurrence', () => {
              void change(async () => {
                await remindersApi.change(reminder, 'complete');
                setNotice(reminder.recurrence === 'once' ? 'Reminder completed.' : 'Occurrence completed. The series is still active.');
              });
            })}
            {action('Cancel reminder', () => { setCancelId(reminder.id); })}
          </View>}
        </View>
      ))}
      {!!history.length && <>
        <Text accessibilityRole="header" style={heading}>Recent history</Text>
        {history.map(reminder => <View key={reminder.id} style={panel}>
          <Text style={heading}>{kinds[reminder.kind]}</Text>
          <Text style={detail}>{reminder.status === 'completed' ? 'Completed' : 'Cancelled'} · {displayTime(Date.parse(reminder.updatedAt), reminder.timeZone)}</Text>
        </View>)}
      </>}
      {showReports && draft && <ReportPicker title="Link a report to this reminder" reports={reports}
        selectedIds={draft.input.reportId ? [draft.input.reportId] : []} limit={1}
        onClose={() => setShowReports(false)} onConfirm={([id]) => {
          changeDraft('reportId', id);
          setShowReports(false);
        }} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 740, alignSelf: 'center' },
  title: { fontSize: 24, fontWeight: '800' },
  heading: { fontSize: 16, fontWeight: '700' },
  panel: { padding: 12, borderWidth: 1, borderRadius: 10, gap: 8 },
  fieldGroup: { flexGrow: 1, minWidth: 120, gap: 4 },
  input: { borderWidth: 1, borderRadius: 8, padding: 9, minHeight: 44 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { padding: 8, borderWidth: 1, borderRadius: 8, minHeight: 44, justifyContent: 'center' },
  action: { paddingHorizontal: 10, paddingVertical: 8, minHeight: 44, borderWidth: 1, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center' }
});
