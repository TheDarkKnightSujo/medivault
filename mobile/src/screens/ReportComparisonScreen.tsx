import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ReportPicker } from '../components/ReportPicker';
import { reportSelectionApi } from '../services/api';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import type { BiomarkerMeasurement, PacketReport } from '../types';
import { collectionDate, compareReports, comparisonLabRange, comparisonReading } from '../utils/reportComparison';

export function ReportComparisonScreen() {
  const { theme } = useAppTheme();
  const { width } = useWindowDimensions();
  const vault = useCurrentVault();
  const canExport = !vault || vault.permissions.includes('export');
  const reports = useMediVaultStore(state => state.reports);
  const startId = useMediVaultStore(state => state.comparisonStartId);
  const { setScreen, selectReport, openAppointmentPacket } = useMediVaultStore();
  const [firstId, setFirstId] = useState(startId ?? '');
  const [secondId, setSecondId] = useState('');
  const [picking, setPicking] = useState<'first' | 'second' | null>(null);
  const [comparison, setComparison] = useState<ReturnType<typeof compareReports> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function runComparison() {
    setBusy(true);
    setError('');
    setComparison(null);
    try {
      const [first, second] = await reportSelectionApi.compare([firstId, secondId]);
      setComparison(compareReports(first, second));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not compare the selected reports.');
    } finally {
      setBusy(false);
    }
  }

  function reportChoice(which: 'first' | 'second', id: string) {
    const report = reports.find(item => item.id === id);
    return (
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setPicking(which)}
        style={[styles.choice, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.label, { color: theme.primary }]}>
          {which === 'first' ? 'Choose first report' : 'Choose second report'}
        </Text>
        {report && <Text style={{ color: theme.textPrimary }}>{report.title} · {collectionDate(report)}</Text>}
      </Pressable>
    );
  }

  function openReport(report: PacketReport) {
    selectReport(report.id);
    setScreen('report_detail');
  }

  function reading(report: PacketReport, measurement: BiomarkerMeasurement | null, label: string) {
    return (
      <Pressable accessibilityRole="link" onPress={() => openReport(report)}
        accessibilityLabel={'Open source report, ' + label + ', ' + report.title}
        style={[styles.reading, { backgroundColor: theme.container }]}>
        <Text style={{ color: theme.primary, fontWeight: '700' }}>{label} · {collectionDate(report)}</Text>
        <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>{comparisonReading(measurement)}</Text>
        {measurement && <Text style={{ color: theme.textSecondary }}>{comparisonLabRange(measurement)}</Text>}
      </Pressable>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Pressable accessibilityRole="button" onPress={() => {
        if (startId) selectReport(startId);
        setScreen(startId ? 'report_detail' : 'dashboard');
      }}>
        <Text style={[styles.label, { color: theme.primary }]}>← {startId ? 'Back to report' : 'Back to vault'}</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>Compare reports</Text>
      <Text style={{ color: theme.textSecondary }}>{vault?.name || 'Personal Vault'}</Text>
      {reports.length < 2 && <Text style={{ color: theme.textSecondary }}>Save two reports in this vault to compare them.</Text>}
      {reportChoice('first', firstId)}
      {reportChoice('second', secondId)}
      <Pressable accessibilityRole="button" disabled={busy || !firstId || !secondId}
        onPress={() => { void runComparison(); }}
        style={[styles.action, { backgroundColor: theme.primary, opacity: busy || !firstId || !secondId ? 0.5 : 1 }]}>
        {busy ? <ActivityIndicator accessibilityLabel="Loading comparison" color="#FFF" />
          : <Text style={styles.actionText}>Compare selected reports</Text>}
      </Pressable>
      {!!error && <Text accessibilityRole="alert" style={{ color: theme.criticalRed }}>{error}</Text>}
      {comparison && <>
        <View style={[styles.choice, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.label, { color: theme.textPrimary }]}>Results by test</Text>
          <Text style={{ color: theme.textSecondary }}>
            {comparison.earlierLabel} · {comparison.earlier.title} · {comparison.earlier.labName} · {collectionDate(comparison.earlier)}
          </Text>
          <Text style={{ color: theme.textSecondary }}>
            {comparison.laterLabel} · {comparison.later.title} · {comparison.later.labName} · {collectionDate(comparison.later)}
          </Text>
          <Text style={{ color: theme.textSecondary }}>
            Numerical changes use confirmed values converted to a common unit. Tap a result to open its source report.
          </Text>
          {canExport && <Pressable accessibilityRole="button"
            onPress={() => openAppointmentPacket([comparison.earlier.id, comparison.later.id])}>
            <Text style={[styles.label, { color: theme.primary }]}>Include in appointment packet</Text>
          </Pressable>}
        </View>
        {!comparison.rows.length && <Text style={{ color: theme.textSecondary }}>These reports have no saved readings.</Text>}
        {comparison.rows.map(row => (
          <View key={row.id} style={[styles.choice, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text accessibilityRole="header" style={[styles.label, { color: theme.textPrimary }]}>{row.name}</Text>
            <View style={[styles.readings, width < 390 && { flexDirection: 'column' }]}>
              {reading(comparison.earlier, row.earlier, comparison.earlierLabel)}
              {reading(comparison.later, row.later, comparison.laterLabel)}
            </View>
            <Text style={[styles.label, { color: theme.textPrimary }]}>{row.change}</Text>
            {row.rangeChange && <Text style={{ color: theme.textSecondary }}>{row.rangeChange}</Text>}
          </View>
        ))}
      </>}
      {picking && <ReportPicker title={picking === 'first' ? 'First report' : 'Second report'}
        reports={reports.filter(report => report.id !== (picking === 'first' ? secondId : firstId))}
        selectedIds={(picking === 'first' ? firstId : secondId) ? [picking === 'first' ? firstId : secondId] : []} limit={1}
        onClose={() => setPicking(null)} onConfirm={([id]) => {
          if (picking === 'first') setFirstId(id);
          else setSecondId(id);
          setPicking(null);
          setComparison(null);
          setError('');
        }} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 760, alignSelf: 'center' },
  title: { fontWeight: '800', fontSize: 26 },
  label: { fontWeight: '700', fontSize: 15 },
  choice: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 6, minHeight: 44 },
  readings: { flexDirection: 'row', gap: 8 },
  reading: { flex: 1, borderRadius: 6, padding: 9, gap: 4, minHeight: 44 },
  action: { borderRadius: 8, alignItems: 'center', justifyContent: 'center', minHeight: 46, padding: 10 },
  actionText: { color: '#FFF', fontWeight: '700' }
});
