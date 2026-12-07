import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { File } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { AppointmentPacketPreview } from '../components/AppointmentPacketPreview';
import { ReportPicker } from '../components/ReportPicker';
import { reportSelectionApi } from '../services/api';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import type { AppointmentPacketRequest, AppointmentPacketSnapshot, PacketSelection, ReportPair } from '../types';
import { buildAppointmentPacketHtml } from '../utils/pdfExport';
import { printPacketOnWeb } from '../utils/printPacketOnWeb';
import { packetDateRange } from '../utils/reportComparison';

const pairKey = (pair: ReportPair) => [...pair].sort().join(':');

export function DoctorExportScreen() {
  const { theme } = useAppTheme();
  const vault = useCurrentVault();
  const { profile, reports, setScreen, appointmentPair } = useMediVaultStore();
  const vaultId = vault?.id || profile.id;
  const canExport = !vault || vault.permissions.includes('export');
  const personal = vault?.kind !== 'family';
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const [selectionMode, setSelectionMode] = useState<'reports' | 'dates'>('reports');
  const [reportIds, setReportIds] = useState<string[]>(appointmentPair ?? []);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [pairs, setPairs] = useState<ReportPair[]>(appointmentPair ? [appointmentPair] : []);
  const [picker, setPicker] = useState<'reports' | 'first' | 'second' | null>(null);
  const [withProfile, setWithProfile] = useState(false);
  const [withReadings, setWithReadings] = useState(true);
  const [withReportNotes, setWithReportNotes] = useState(false);
  const [withQuestions, setWithQuestions] = useState(true);
  const [questions, setQuestions] = useState('');
  const [previewState, setPreview] = useState<{ key: string; packet: AppointmentPacketSnapshot } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  let selection: PacketSelection | null = { kind: 'reports', reportIds };
  let dateError = '';
  if (selectionMode === 'dates') {
    try {
      selection = { kind: 'dates', ...packetDateRange(from, to) };
    } catch (err) {
      selection = null;
      dateError = err instanceof Error ? err.message : 'Choose a valid date range.';
    }
  }
  const candidates = reports.filter(report => {
    if (!selection) return false;
    if (selection.kind === 'reports') return selection.reportIds.includes(report.id);
    return (selection.fromEpochMs === null || report.dateCollectedEpochMs >= selection.fromEpochMs) &&
      (selection.beforeEpochMs === null || report.dateCollectedEpochMs < selection.beforeEpochMs);
  });
  const candidateIds = new Set(candidates.map(report => report.id));
  const comparisons = pairs.filter(pair => pair.every(id => candidateIds.has(id)));
  const options: AppointmentPacketRequest | null = selection ? {
    selection, comparisons, includeProfile: personal && withProfile
  } : null;
  const sections = { readings: withReadings, reportNotes: withReportNotes, questions: withQuestions ? questions : '' };
  const key = JSON.stringify({ options, sections });
  const preview = previewState?.key === key ? previewState.packet : null;
  const hasContent = preview && (preview.profile || preview.comparisons.length || sections.questions.trim() ||
    preview.reports.some(report => sections.readings || (sections.reportNotes && report.notes)));
  const detail = { color: theme.textSecondary, lineHeight: 20 };
  const heading = [styles.heading, { color: theme.textPrimary }];
  const field = [styles.field, { borderColor: theme.border, color: theme.textPrimary }];
  const panel = [styles.panel, { borderColor: theme.border, backgroundColor: theme.card }];

  function isCurrent() {
    const current = useMediVaultStore.getState();
    return mounted.current && current.currentScreen === 'doctor_export' && current.profile.isLoggedIn &&
      current.profile.sessionToken === profile.sessionToken && (current.activeVaultId || current.profile.id) === vaultId;
  }

  function button(label: string, onPress: () => void, enabled = !busy, primary = false) {
    return (
      <Pressable accessibilityRole="button" disabled={!enabled} onPress={onPress}
        style={[styles.button, { borderColor: theme.border, backgroundColor: primary ? theme.primary : theme.card,
          opacity: enabled ? 1 : 0.5 }]}>
        <Text style={[styles.label, { color: primary ? '#FFF' : theme.primary }]}>{label}</Text>
      </Pressable>
    );
  }

  function option(label: string, checked: boolean, change: (value: boolean) => void, radio = false) {
    return (
      <Pressable key={label} accessibilityRole={radio ? 'radio' : 'checkbox'} accessibilityState={{ checked }}
        onPress={() => change(!checked)} disabled={busy}
        style={[styles.option, { borderColor: checked ? theme.primary : theme.border }]}>
        <Text style={{ color: theme.textPrimary, flex: 1 }}>{label}</Text>
        <Text style={{ color: theme.primary, fontWeight: '700' }}>{checked ? (radio ? 'Selected' : 'Included') : 'Include'}</Text>
      </Pressable>
    );
  }

  function choosePair() {
    if (!candidateIds.has(first) || !candidateIds.has(second) || first === second) return;
    const pair: ReportPair = [first, second];
    if (pairs.some(item => pairKey(item) === pairKey(pair))) {
      setError('That comparison is already selected.');
      return;
    }
    setPairs([...pairs, pair]);
    setFirst('');
    setSecond('');
    setError('');
  }

  async function prepare(action?: 'print' | 'share') {
    if (!options) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const snapshot = await reportSelectionApi.appointmentPacket(options);
      if (!isCurrent() || snapshot.vaultId !== vaultId) return;
      setPreview({ key, packet: snapshot });
      if (!action) return;
      if (!preview || JSON.stringify(preview) !== JSON.stringify(snapshot)) {
        setNotice('The selected records changed. Review the updated packet before printing or sharing.');
        return;
      }
      const html = buildAppointmentPacketHtml(snapshot, sections);
      if (Platform.OS === 'web') {
        await printPacketOnWeb(html, isCurrent);
        return;
      }
      if (action === 'print') {
        await Print.printAsync({ html });
        return;
      }
      if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is unavailable. Use Print packet to save a PDF.');
      if (!isCurrent()) return;
      const { uri } = await Print.printToFileAsync({ html });
      try {
        if (isCurrent()) await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Share appointment packet'
        });
      } finally {
        const file = new File(uri);
        if (file.exists) file.delete();
      }
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : 'Could not prepare the appointment packet.');
    } finally {
      setBusy(false);
    }
  }

  const reportName = (id: string) => reports.find(report => report.id === id)?.title || 'Unavailable report';

  const reportPicker = picker && <ReportPicker
        title={picker === 'reports' ? 'Select reports for the packet' : picker === 'first' ? 'First report for comparison' : 'Second report for comparison'}
        reports={picker === 'reports' ? reports : candidates.filter(report => report.id !== (picker === 'first' ? second : first))}
        selectedIds={picker === 'reports' ? reportIds : [picker === 'first' ? first : second].filter(id => candidateIds.has(id))}
        limit={picker === 'reports' ? 100 : 1}
        onClose={() => setPicker(null)} onConfirm={ids => {
          if (picker === 'reports') setReportIds(ids);
          else if (picker === 'first') setFirst(ids[0]);
          else setSecond(ids[0]);
          setPicker(null);
          setError('');
        }} />;

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setScreen('reports')}>
        <Text style={[styles.label, { color: theme.primary }]}>← Reports</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>Appointment packet</Text>
      <Text style={detail}>Create a PDF for your appointment with selected lab reports, comparisons, and questions for your clinician.</Text>
      <Text style={detail}>{vault?.name || 'Personal Vault'}</Text>
      {canExport ? <>
        <View style={panel}>
          <Text accessibilityRole="header" style={heading}>Reports to include</Text>
          {option('Specific reports', selectionMode === 'reports', () => setSelectionMode('reports'), true)}
          {option('Collection date range', selectionMode === 'dates', () => setSelectionMode('dates'), true)}
          {selectionMode === 'reports' ? button('Choose reports · ' + reportIds.length + ' selected', () => setPicker(picker === 'reports' ? null : 'reports')) : <>
            <Text style={detail}>Enter local dates as YYYY-MM-DD. End dates are inclusive. Leave either date blank for an open range.</Text>
            <TextInput accessibilityLabel="First collection date" style={field} placeholder="From YYYY-MM-DD"
              placeholderTextColor={theme.textSecondary} autoCapitalize="none" maxLength={10}
              editable={!busy} value={from} onChangeText={setFrom} />
            <TextInput accessibilityLabel="Last collection date" style={field} placeholder="Through YYYY-MM-DD"
              placeholderTextColor={theme.textSecondary} autoCapitalize="none" maxLength={10}
              editable={!busy} value={to} onChangeText={setTo} />
            {dateError ? <Text accessibilityRole="alert" style={{ color: theme.criticalRed }}>{dateError}</Text>
              : <Text style={detail}>{candidates.length} reports match the date range.</Text>}
          </>}
        </View>
        {picker === 'reports' && reportPicker}
        <View style={panel}>
          <Text accessibilityRole="header" style={heading}>Comparisons</Text>
          {pairs.map(pair => (
            <View key={pairKey(pair)} style={[styles.option, { borderColor: theme.border }]}>
              <View style={styles.flex}>
                <Text style={{ color: theme.textPrimary }}>{pair.map(reportName).join(' / ')}</Text>
                {!pair.every(id => candidateIds.has(id)) && <Text style={detail}>Outside the current report selection</Text>}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={'Remove comparison ' + pair.map(reportName).join(' / ')}
                hitSlop={8} disabled={busy} onPress={() => setPairs(pairs.filter(other => pairKey(other) !== pairKey(pair)))}>
                <Text style={{ color: theme.primary }}>Remove</Text>
              </Pressable>
            </View>
          ))}
          {candidates.length < 2 ? <Text style={detail}>Choose at least two reports under Reports to include to add a comparison.</Text> : pairs.length >= 10
            ? <Text style={detail}>The packet can include up to 10 comparisons.</Text> : <>
              {button(candidateIds.has(first) ? 'First · ' + reportName(first) : 'Choose first report', () => setPicker('first'))}
              {button(candidateIds.has(second) ? 'Second · ' + reportName(second) : 'Choose second report', () => setPicker('second'))}
              {(picker === 'first' || picker === 'second') && reportPicker}
              {button('Add comparison', choosePair, !busy && candidateIds.has(first) && candidateIds.has(second) && first !== second)}
            </>}
        </View>
        <View style={panel}>
          <Text accessibilityRole="header" style={heading}>Packet sections</Text>
          {option('Lab report readings', withReadings, setWithReadings)}
          {option('Notes saved with lab reports', withReportNotes, setWithReportNotes)}
          {personal && option('Patient profile and profile notes', withProfile, setWithProfile)}
          {option('Questions and appointment notes', withQuestions, setWithQuestions)}
          {withQuestions && <TextInput accessibilityLabel="Questions and appointment notes" style={[field, styles.notes]}
            placeholder="Add questions or notes for your visit" placeholderTextColor={theme.textSecondary}
            value={questions} onChangeText={setQuestions} editable={!busy} multiline maxLength={4000} />}
        </View>
        {button(preview ? 'Refresh preview' : 'Preview packet', () => { void prepare(); }, !busy && Boolean(options), true)}
        {busy && <ActivityIndicator accessibilityLabel="Preparing packet" color={theme.primary} />}
        {!!error && <Text accessibilityRole="alert" style={{ color: theme.criticalRed }}>{error}</Text>}
        {!!notice && <Text accessibilityLiveRegion="polite" style={detail}>{notice}</Text>}
        {preview && <View style={panel}>
          <AppointmentPacketPreview packet={preview} sections={sections} />
          {hasContent ? <>
            {button('Print packet', () => { void prepare('print'); }, !busy, true)}
            {Platform.OS !== 'web' && button('Share PDF', () => { void prepare('share'); })}
          </> : <Text style={detail}>Add reports, questions, or profile information to prepare a packet.</Text>}
        </View>}
      </> : <Text style={detail}>Your role in this vault does not include packet export.</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 740, alignSelf: 'center' },
  panel: { padding: 12, borderWidth: 1, borderRadius: 10, gap: 9 },
  title: { fontSize: 27, fontWeight: '800' },
  heading: { fontSize: 18, fontWeight: '700' },
  label: { fontWeight: '700' },
  flex: { flex: 1 },
  option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 8, padding: 9 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', padding: 9, borderRadius: 8, borderWidth: 1 },
  field: { minHeight: 44, padding: 9, borderRadius: 8, borderWidth: 1 },
  notes: { minHeight: 100, textAlignVertical: 'top' }
});
