import { MedicalUseNotice } from '../components/MedicalUseNotice';
import { describeMeasurement, describeReferenceRange } from '../utils/measurementDisplay';
import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Platform
} from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import { useGoogleAuth } from '../hooks/useGoogleAuth';
import { apiService } from '../services/api';
import type { LabReport } from '../types';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';

export const ReportDetailScreen: React.FC = () => {
  const {
    selectedReportId,
    openReportComparison,
    openReminders,
    setScreen,
    setEditingReportId,
    selectBiomarkerForTrend,
    deleteReport,
    saveReportToDrive,
    googleAccessToken,
    setGoogleAccessToken,
    profile
  } = useMediVaultStore();
  const { theme } = useAppTheme();
  const vault = useCurrentVault();
  const canEdit = !vault || vault.permissions.includes('edit');
  const canDelete = !vault || vault.permissions.includes('delete');
  const canDownload = !vault || vault.permissions.includes('source');
  const [isDriveSaving, setIsDriveSaving] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [driveStatus, setDriveStatus] = useState<{ success: boolean; message: string } | null>(null);

  const [report, setReport] = useState<LabReport | null>(null);
  const [loading, setLoading] = useState(Boolean(selectedReportId));
  const { signInWithGoogle, isGoogleLoading } = useGoogleAuth(async result => {
    const state = useMediVaultStore.getState();
    if (!state.profile.isLoggedIn || state.profile.sessionToken !== profile.sessionToken ||
        state.currentScreen !== 'report_detail' || state.selectedReportId !== selectedReportId ||
        state.activeVaultId !== (vault?.kind === 'family' ? vault.id : null)) return;
    if (!result.googleAccessToken) {
      setDriveStatus({ success: false, message: 'Google Drive access was not granted. Reconnect and approve Drive access.' });
      return;
    }
    await setGoogleAccessToken(result.googleAccessToken);
    await exportToDrive(result.googleAccessToken);
  }, message => setDriveStatus({ success: false, message }), { requestDrive: true });

  function handleSaveToDrive() {
    setDriveStatus(null);
    if (googleAccessToken) void exportToDrive(googleAccessToken);
    else void signInWithGoogle();
  }
  useEffect(() => {
    let active = true;
    setReport(null);
    setDriveStatus(null);
    setLoading(Boolean(selectedReportId));
    if (selectedReportId) {
      apiService.getReport(selectedReportId)
        .then(result => { if (active) setReport(result); })
        .catch(() => {})
        .finally(() => { if (active) setLoading(false); });
    }
    return () => { active = false; };
  }, [selectedReportId]);

  if (loading) {
    return <ActivityIndicator color={theme.primary} style={{ marginTop: 20 }} />;
  }

  if (!report) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, justifyContent: 'center', alignItems: 'center', padding: 20 }]}>
        <Text style={{ color: theme.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: 12 }}>
          Report not found
        </Text>
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: theme.primary }]}
          onPress={() => setScreen('reports')}
        >
          <Text style={{ color: '#FFF', fontWeight: '700' }}>Back to Dashboard</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const handleEdit = () => {
    setEditingReportId(report.id);
    setScreen('add_report');
  };

  const handleDelete = () => {
    Alert.alert('Delete Report', `Delete "${report.title}" permanently?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const ok = await deleteReport(report.id);
          if (ok) {
            setScreen('dashboard');
          } else {
            Alert.alert('Error', 'Could not delete report.');
          }
        }
      }
    ]);
  };

  const handleDownloadOriginal = async () => {
    setIsDownloading(true);
    try {
      const original = await apiService.getReportOriginal(report.id);
      if (!original) throw new Error('Could not load the original report file.');
      if (Platform.OS === 'web') {
        const bytes = Uint8Array.from(atob(original.fileBase64), char => char.charCodeAt(0));
        const objectUrl = URL.createObjectURL(new Blob([bytes], { type: original.mimeType }));
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = original.filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      } else {
        if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is unavailable on this device.');
        const directory = new Directory(Paths.cache, randomUUID());
        directory.create();
        try {
          const file = new File(directory, original.filename);
          file.write(original.fileBase64, { encoding: 'base64' });
          await Sharing.shareAsync(file.uri, { mimeType: original.mimeType, dialogTitle: 'Save original report' });
        } finally {
          directory.delete();
        }
      }
    } catch (err) {
      Alert.alert('Download Failed', err instanceof Error ? err.message : 'Could not load the original report file.');
    } finally {
      setIsDownloading(false);
    }
  };

  async function exportToDrive(token: string) {
    if (!report) return;
    setIsDriveSaving(true);
    setDriveStatus(null);
    try {
      const result = await saveReportToDrive(report.id, token);
      const current = useMediVaultStore.getState();
      if (current.profile.sessionToken !== profile.sessionToken || current.selectedReportId !== report.id) return;
      if (result.requiresGoogleDriveAuth) await setGoogleAccessToken(null);
      setDriveStatus({
        success: result.success,
        message: result.message || (result.success ? 'Report saved to Google Drive.' : 'Could not save this report.')
      });
    } finally {
      setIsDriveSaving(false);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => setScreen('dashboard')}>
          <Text style={{ fontSize: 16, color: theme.primary, fontWeight: '700' }}>← Reports</Text>
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>Report Details</Text>
        {canEdit ? <TouchableOpacity onPress={handleEdit}>
          <Text style={{ fontSize: 15, color: theme.primary, fontWeight: '700' }}>Edit </Text>
        </TouchableOpacity> : <View />}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.reportTitle, { color: theme.textPrimary }]}>{report.title}</Text>
          <Text style={{ fontSize: 13, color: theme.textSecondary, marginTop: 4 }}>
            {report.labName} • {new Date(report.dateCollectedEpochMs).toLocaleDateString()}
          </Text>
          {report.notes ? (
            <View style={[styles.notesBox, { backgroundColor: theme.container, borderColor: theme.border }]}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.textPrimary, marginBottom: 2 }}>
                Clinical Notes
              </Text>
              <Text style={{ fontSize: 13, color: theme.textSecondary, lineHeight: 18 }}>{report.notes}</Text>
            </View>
          ) : null}
        </View>

        <MedicalUseNotice />
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            Evaluated Biomarkers ({report.measurements?.length || 0})
          </Text>
          <Text style={{ fontSize: 11, color: theme.textSecondary, marginBottom: 10 }}>
            Tap any biomarker to inspect its historical trajectory chart.
          </Text>

          {(!report.measurements || report.measurements.length === 0) ? (
            <Text style={{ fontSize: 13, color: theme.textSecondary, fontStyle: 'italic' }}>
              No numeric biomarker measurements recorded.
            </Text>
          ) : (
            report.measurements.map((m) => {
              const statusColor =
                m.status === 'OPTIMAL'
                  ? theme.optimalGreen
                  : m.status === 'CRITICAL_LOW' || m.status === 'CRITICAL_HIGH'
                  ? theme.criticalRed
                  : m.status === 'UNKNOWN' ? theme.textSecondary : theme.warningOrange;
              return (
                <TouchableOpacity
                  key={m.id}
                  style={[styles.bioRow, { borderBottomColor: theme.border }]}
                  onPress={() => {
                    selectBiomarkerForTrend(m.biomarkerId);
                    setScreen('trends');
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, color: theme.textSecondary }}>{m.category}</Text>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: theme.textPrimary }}>{m.biomarkerName}</Text>
                    {describeReferenceRange(m) ? (
                      <Text style={{ fontSize: 11, color: theme.textSecondary }}>
                        {describeReferenceRange(m)}
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: theme.textPrimary }}>
                      {describeMeasurement(m)}
                    </Text>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: statusColor, marginTop: 2 }}>
                      {m.statusLabel}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>

        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: theme.textPrimary, marginBottom: 8 }]}>Report actions</Text>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.actionBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
          onPress={() => openReportComparison(report.id)}>
          <Text style={[styles.actionBtnText, { color: theme.primary }]}>Compare with another report</Text>
        </TouchableOpacity>

        <TouchableOpacity accessibilityRole="button"
          style={[styles.actionBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
          onPress={() => openReminders(report.id)}>
          <Text style={[styles.actionBtnText, { color: theme.primary }]}>Set reminder</Text>
        </TouchableOpacity>

        {canDownload && report.sourceFilename && (
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
            disabled={isDownloading}
            onPress={handleDownloadOriginal}
          >
            {isDownloading
              ? <ActivityIndicator color={theme.primary} />
              : <Text style={[styles.actionBtnText, { color: theme.primary }]}>Download original</Text>}
          </TouchableOpacity>
        )}

        {vault?.kind !== 'family' && <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
          onPress={handleSaveToDrive}
          disabled={isDriveSaving || isGoogleLoading}
        >
          {isDriveSaving ? (
            <ActivityIndicator color={theme.primary} />
          ) : (
            <Text style={[styles.actionBtnText, { color: theme.primary }]}>{googleAccessToken ? 'Save PDF to Drive' : 'Connect Drive and save PDF'}</Text>
          )}
        </TouchableOpacity>}

        {driveStatus && <Text accessibilityRole={driveStatus.success ? undefined : 'alert'}
          accessibilityLiveRegion="polite" style={{ marginBottom: 10, color: driveStatus.success ? theme.textPrimary : theme.criticalRed }}>
          {driveStatus.message}
        </Text>}
        {canDelete && <TouchableOpacity
          style={[styles.deleteBtn, { borderColor: theme.criticalRed }]}
          onPress={handleDelete}
        >
          <Text style={{ color: theme.criticalRed, fontWeight: '800', fontSize: 14 }}>Delete Report</Text>
        </TouchableOpacity>}

        <View style={{ height: 32 }} />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'ios' ? 12 : 24,
    paddingBottom: 12,
    borderBottomWidth: 1
  },
  screenTitle: { fontSize: 16, fontWeight: '800' },
  scrollContent: { padding: 18, maxWidth: 800, width: '100%', alignSelf: 'center' },
  card: { padding: 14, borderRadius: 12, borderWidth: 1, marginBottom: 12 },
  reportTitle: { fontSize: 18, fontWeight: '800' },
  notesBox: { marginTop: 10, padding: 10, borderRadius: 8, borderWidth: 1 },
  sectionTitle: { fontSize: 15, fontWeight: '800', marginBottom: 2 },
  bioRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1 },
  actionBtn: { minHeight: 44, paddingVertical: 12, paddingHorizontal: 13, borderRadius: 8, borderWidth: 1, marginBottom: 8 },
  actionBtnText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  deleteBtn: { borderWidth: 1.2, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  btn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 }
});
