import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import { describeMeasurement } from '../utils/measurementDisplay';
import { collectionDate } from '../utils/reportComparison';

const flaggedStatuses = new Set(['LOW', 'ELEVATED', 'CRITICAL_LOW', 'CRITICAL_HIGH']);

export function DashboardScreen({ mode = 'overview' }: { mode?: 'overview' | 'reports' }) {
  const {
    reports, setScreen, selectReport, openReportComparison, openAppointmentPacket,
    setEditingReportId, selectBiomarkerForTrend, isLoadingBackend
  } = useMediVaultStore();
  const { theme, isDark } = useAppTheme();
  const vault = useCurrentVault();
  const [search, setSearch] = useState('');
  const sorted = [...reports].sort((a, b) => b.dateCollectedEpochMs - a.dateCollectedEpochMs);
  const canUpload = !vault || vault.permissions.includes('upload');
  const canChat = !vault || vault.permissions.includes('chat');
  const canExport = !vault || vault.permissions.includes('export');
  const overview = mode === 'overview';
  const query = search.trim().toLowerCase();
  const visibleReports = overview ? sorted.slice(0, 3) : sorted.filter(report =>
    [report.title, report.labName, collectionDate(report)].some(value => (value || '').toLowerCase().includes(query)));
  const latest = sorted[0];
  const readings = latest?.measurements || [];
  const flagged = readings.filter(reading => flaggedStatuses.has(reading.status));
  const muted = { color: theme.textSecondary };
  const title = { color: theme.textPrimary };
  const panel = [styles.panel, { backgroundColor: theme.card, borderColor: theme.border }];

  function openReport(id: string) {
    selectReport(id);
    setScreen('report_detail');
  }

  function button(label: string, onPress: () => void, primary = false) {
    return (
      <Pressable accessibilityRole="button" onPress={onPress}
        style={[styles.button, { backgroundColor: primary ? theme.primary : theme.card, borderColor: primary ? theme.primary : theme.border }]}>
        <Text style={{ fontWeight: '700', color: primary ? (isDark ? theme.background : '#FFF') : theme.primary }}>{label}</Text>
      </Pressable>
    );
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <View style={styles.headingRow}>
        <View style={styles.headingCopy}>
          <Text accessibilityRole="header" style={[styles.title, title]}>{overview ? 'Overview' : 'Lab reports'}</Text>
          <Text style={[styles.subtitle, muted]}>{overview
            ? (latest ? 'Latest collection · ' + collectionDate(latest) : 'Track your lab results here.')
            : sorted.length + (sorted.length === 1 ? ' saved report' : ' saved reports')}</Text>
        </View>
        {canUpload && button('Add report', () => {
          setEditingReportId(null);
          setScreen('add_report');
        }, true)}
      </View>

      {overview ? <>
        {!!latest && (
          <View style={panel}>
            <View style={styles.metrics}>
              <View style={styles.metric}>
                <Text style={[styles.metricValue, title]}>{readings.length}</Text>
                <Text style={[styles.meta, muted]}>Readings</Text>
              </View>
              <View style={[styles.metric, styles.metricDivider, { borderColor: theme.border }]}>
                <Text style={[styles.metricValue, { color: flagged.length ? theme.criticalRed : theme.textPrimary }]}>{flagged.length}</Text>
                <Text style={[styles.meta, muted]}>Out of range</Text>
              </View>
              <View style={[styles.metric, styles.metricDivider, { borderColor: theme.border }]}>
                <Text style={[styles.metricValue, title]}>{sorted.length}</Text>
                <Text style={[styles.meta, muted]}>Reports</Text>
              </View>
            </View>
          </View>
        )}
        <View style={styles.actions}>
          {button('View trends', () => setScreen('trends'))}
          {canChat && button('Ask MediVault', () => setScreen('chat'))}
        </View>
        {!!flagged.length && (
          <View>
            <Text accessibilityRole="header" style={[styles.sectionTitle, title]}>Flagged in latest report</Text>
            <View style={panel}>
              {flagged.map((reading, index) => (
                <Pressable accessibilityRole="button" key={reading.id} onPress={() => {
                  selectBiomarkerForTrend(reading.biomarkerId);
                  setScreen('trends');
                }} style={[styles.row, { borderTopWidth: index ? 1 : 0, borderColor: theme.border }]}>
                  <View style={styles.rowCopy}>
                    <Text style={[styles.rowTitle, title]}>{reading.biomarkerName}</Text>
                    <Text style={[styles.meta, muted]}>{reading.statusLabel}</Text>
                  </View>
                  <Text style={{ color: theme.criticalRed, fontWeight: '700' }}>{describeMeasurement(reading)}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
      </> : <>
        <TextInput accessibilityLabel="Search lab reports" value={search} onChangeText={setSearch}
          placeholder="Search by report, lab, or date" placeholderTextColor={theme.textSecondary}
          style={[styles.search, { backgroundColor: theme.card, borderColor: theme.border, color: theme.textPrimary }]} />
        <View style={styles.actions}>
          {sorted.length > 1 && button('Compare', () => openReportComparison())}
          {canExport && button('Appointment PDF', () => openAppointmentPacket())}
          {canUpload && button('Review drafts', () => { setEditingReportId(null); setScreen('scan_review'); })}
        </View>
      </>}

      <View>
        {overview && <View style={styles.sectionBar}>
          <Text accessibilityRole="header" style={[styles.sectionTitle, title]}>Recent reports</Text>
          <Pressable accessibilityRole="button" onPress={() => setScreen('reports')} style={styles.link}>
            <Text style={{ color: theme.primary, fontWeight: '700' }}>View all</Text>
          </Pressable>
        </View>}
        <View style={panel}>
          {!visibleReports.length && <Text style={[styles.empty, muted]}>{isLoadingBackend ? 'Loading reports…'
            : query ? 'No matching reports.' : 'No lab reports yet.'}</Text>}
          {visibleReports.map((report, index) => (
            <Pressable accessibilityRole="button" key={report.id} onPress={() => openReport(report.id)}
              style={[styles.row, { borderTopWidth: index ? 1 : 0, borderColor: theme.border }]}>
              <View style={styles.rowCopy}>
                <Text style={[styles.rowTitle, title]}>{report.title}</Text>
                <Text style={[styles.meta, muted]}>{[report.labName, collectionDate(report)].filter(Boolean).join(' · ')}</Text>
              </View>
              <Text style={{ color: theme.primary, fontSize: 20 }} accessibilityElementsHidden>›</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 800, alignSelf: 'center', padding: 20, gap: 22 },
  headingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  headingCopy: { flexGrow: 1, flexShrink: 1 },
  title: { fontSize: 31, fontWeight: '800', letterSpacing: -0.8 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  panel: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  metrics: { flexDirection: 'row', paddingVertical: 16 },
  metric: { flex: 1, alignItems: 'center', paddingHorizontal: 5, gap: 4 },
  metricDivider: { borderLeftWidth: 1 },
  metricValue: { fontSize: 24, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 44, justifyContent: 'center', borderRadius: 9, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 8 },
  search: { minHeight: 46, borderRadius: 9, borderWidth: 1, paddingHorizontal: 12 },
  sectionBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 8 },
  link: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 61, padding: 13 },
  rowCopy: { flex: 1, minWidth: 0, gap: 3 },
  rowTitle: { fontSize: 15, fontWeight: '700' },
  empty: { fontSize: 14, padding: 16 }
});
