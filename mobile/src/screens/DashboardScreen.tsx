import React, { useState } from 'react';
import { StyleSheet, Text, View, ScrollView, TouchableOpacity, Alert, Modal, Image, Linking } from 'react-native';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';

export const DashboardScreen: React.FC = () => {
  const {
    profile,
    reports,
    setScreen,
    selectReport,
    openReportComparison,
    openReminders,
    openAppointmentPacket,
    setEditingReportId,
    selectBiomarkerForTrend,
    deleteReport,
    logout,
    setThemeMode
  } = useMediVaultStore();
  const { theme } = useAppTheme();
  const vault = useCurrentVault();
  const personal = vault?.kind !== 'family';
  const canChat = !vault || vault.permissions.includes('chat');
  const canExport = !vault || vault.permissions.includes('export');
  const canDelete = !vault || vault.permissions.includes('delete');

  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const sortedReports = [...reports].sort((a, b) => b.dateCollectedEpochMs - a.dateCollectedEpochMs);

  let optimalCount = 0;
  let outOfRangeCount = 0;
  let criticalCount = 0;
  const attentionItems: Array<{
    biomarkerName: string;
    category: string;
    value: number;
    unit: string;
    statusLabel: string;
    biomarkerId: string;
    refRangeMin?: number | null;
    refRangeMax?: number | null;
  }> = [];

  reports.forEach((report) => {
    report.measurements?.forEach((m) => {
      if (m.status === 'OPTIMAL') {
        optimalCount++;
      } else if (m.value !== null && (m.status === 'ELEVATED' || m.status === 'LOW')) {
        outOfRangeCount++;
        attentionItems.push({
          biomarkerId: m.biomarkerId,
          biomarkerName: m.biomarkerName,
          category: m.category,
          value: m.value,
          unit: m.unit,
          statusLabel: m.statusLabel,
          refRangeMin: m.referenceRangeMin,
          refRangeMax: m.referenceRangeMax
        });
      } else if (m.value !== null && (m.status === 'CRITICAL_LOW' || m.status === 'CRITICAL_HIGH')) {
        criticalCount++;
        attentionItems.push({
          biomarkerId: m.biomarkerId,
          biomarkerName: m.biomarkerName,
          category: m.category,
          value: m.value,
          unit: m.unit,
          statusLabel: m.statusLabel,
          refRangeMin: m.referenceRangeMin,
          refRangeMax: m.referenceRangeMax
        });
      }
    });
  });

  const handleTriggerSos = async () => {
    const contact = (profile.emergencyContact || '').trim();
    if (!contact) {
      Alert.alert(
        'Emergency Contact Not Set',
        'Please set an emergency SOS phone number in your Health Profile first.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Profile', onPress: () => setScreen('profile') }
        ]
      );
      return;
    }

    const telUrl = `tel:${contact.replace(/\s+/g, '')}`;
    try {
      const supported = await Linking.canOpenURL(telUrl);
      if (supported) {
        await Linking.openURL(telUrl);
      } else {
        Alert.alert('Emergency SOS', `Call emergency contact: ${contact}`);
      }
    } catch {
      Alert.alert('Emergency SOS', `Unable to launch dialer. Emergency contact: ${contact}`);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <View>
          <Text style={[styles.brandTitle, { color: theme.primaryDark }]}>MediVault</Text>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.compactSosBtn} onPress={handleTriggerSos}>
            <Text style={styles.compactSosText}>🚨 SOS</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.avatarBtn, { backgroundColor: theme.primary }]} onPress={() => setShowProfileMenu(true)}>
            {profile.photoUri ? (
              <Image source={{ uri: profile.photoUri }} style={styles.avatarImage} />
            ) : (
              <Text style={styles.avatarText}>{(profile.name || profile.email || 'U').charAt(0).toUpperCase()}</Text>
            )}
          </TouchableOpacity>

          {canChat && <TouchableOpacity style={[styles.iconBtn, { backgroundColor: theme.container, marginRight: 6 }]} onPress={() => setScreen('chat')}>
            <Text style={{ fontSize: 18 }}>💬</Text>
          </TouchableOpacity>}

          {canExport && <TouchableOpacity style={[styles.iconBtn, { backgroundColor: theme.container }]} onPress={() => openAppointmentPacket()} accessibilityRole="button" accessibilityLabel="Prepare appointment packet">
            <Text style={{ fontSize: 18 }}>📄</Text>
          </TouchableOpacity>}
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {personal && <TouchableOpacity style={[styles.patientCard, { backgroundColor: theme.container, borderColor: theme.border }]} onPress={() => setScreen('profile')}>
          <View style={[styles.patientAvatarBox, { backgroundColor: theme.primary }]}>
            {profile.photoUri ? (
              <Image source={{ uri: profile.photoUri }} style={styles.patientAvatarImg} />
            ) : (
              <Text style={{ fontSize: 22, color: '#FFF' }}>👤</Text>
            )}
          </View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={[styles.patientName, { color: theme.primaryDark }]}>{profile.name || 'User Profile'}</Text>
            <Text style={[styles.patientSub, { color: theme.textSecondary }]}>
              {profile.isMale ? 'Male' : 'Female'}, {profile.age ? `${profile.age} Yrs` : 'Age N/A'} • {profile.bloodGroup || 'Blood Group N/A'}
            </Text>
          </View>
          <Text style={{ color: theme.primary, fontWeight: '700', fontSize: 13 }}>Edit ✏️</Text>
        </TouchableOpacity>}

        <View style={styles.summaryRow}>
          <View style={[styles.statusBox, { backgroundColor: '#2E7D3215' }]}>
            <Text style={[styles.statusCount, { color: theme.optimalGreen }]}>{optimalCount}</Text>
            <Text style={[styles.statusLabel, { color: theme.textSecondary }]}>Optimal</Text>
          </View>
          <View style={[styles.statusBox, { backgroundColor: '#EF6C0015' }]}>
            <Text style={[styles.statusCount, { color: theme.warningOrange }]}>{outOfRangeCount}</Text>
            <Text style={[styles.statusLabel, { color: theme.textSecondary }]}>Out of Range</Text>
          </View>
          <View style={[styles.statusBox, { backgroundColor: '#D32F2F15' }]}>
            <Text style={[styles.statusCount, { color: theme.criticalRed }]}>{criticalCount}</Text>
            <Text style={[styles.statusLabel, { color: theme.textSecondary }]}>Critical</Text>
          </View>
        </View>

        {canChat && <TouchableOpacity style={[styles.aiBannerCard, { backgroundColor: theme.card, borderColor: theme.border }]} onPress={() => setScreen('chat')}>
          <View style={[styles.aiBannerIconBox, { backgroundColor: theme.primary + '18' }]}>
            <Text style={{ fontSize: 24 }}>🤖</Text>
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[styles.aiBannerTitle, { color: theme.textPrimary }]}>Ask MediVault AI</Text>
              <View style={styles.aiPillBadge}>
                <Text style={styles.aiPillText}>RAG Engine</Text>
              </View>
            </View>
            <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>
              Ask about reports in this vault
            </Text>
          </View>
          <Text style={{ fontSize: 18, color: theme.primary, fontWeight: '800' }}>→</Text>
        </TouchableOpacity>}

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Biomarkers Needing Attention</Text>
          <TouchableOpacity onPress={() => setScreen('trends')}>
            <Text style={{ color: theme.primary, fontWeight: '700' }}>View Trends 📈</Text>
          </TouchableOpacity>
        </View>

        {attentionItems.length === 0 ? (
          <View style={[styles.attentionCard, { backgroundColor: theme.card, borderColor: theme.border, paddingVertical: 18, justifyContent: 'center' }]}>
            <Text style={{ color: theme.textSecondary, fontSize: 13, textAlign: 'center' }}>
              {reports.length === 0
                ? 'No lab reports saved yet. Tap "+ Add Report" below to get started!'
                : 'No reviewed readings are flagged outside their lab range.'}
            </Text>
          </View>
        ) : (
          attentionItems.map((item, idx) => (
            <TouchableOpacity
              key={`${item.biomarkerId}_${idx}`}
              style={[styles.attentionCard, { backgroundColor: theme.card, borderColor: theme.border }]}
              onPress={() => { selectBiomarkerForTrend(item.biomarkerId); setScreen('trends'); }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: theme.textSecondary }}>{item.category}</Text>
                <Text style={[styles.biomarkerName, { color: theme.textPrimary }]}>{item.biomarkerName}</Text>
                {item.refRangeMin !== undefined && item.refRangeMax !== undefined && item.refRangeMin !== null && (
                  <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>
                    Target: {item.refRangeMin} - {item.refRangeMax} {item.unit}
                  </Text>
                )}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.biomarkerValue, { color: theme.warningOrange }]}>
                  {item.value} {item.unit}
                </Text>
                <View style={styles.warningBadge}>
                  <Text style={{ color: theme.warningOrange, fontSize: 11, fontWeight: '700' }}>{item.statusLabel}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))
        )}

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Saved Lab Reports ({sortedReports.length})</Text>
          <TouchableOpacity
            style={[styles.addReportBtn, { backgroundColor: theme.primary }]}
            onPress={() => {
              setEditingReportId(null);
              setScreen('add_report');
            }}
          >
            <Text style={styles.addReportBtnText}>+ Add Report</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity accessibilityRole="button" onPress={() => openReminders()}
          style={[styles.reportItem, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={{ color: theme.primary, fontWeight: '700' }}>Follow-up reminders</Text>
        </TouchableOpacity>

        {sortedReports.length >= 2 && (
          <TouchableOpacity accessibilityRole="button"
            style={[styles.reportItem, { backgroundColor: theme.card, borderColor: theme.border }]}
            onPress={() => openReportComparison()}>
            <Text style={{ color: theme.primary, fontWeight: '700' }}>Compare reports</Text>
          </TouchableOpacity>
        )}

        {sortedReports.length === 0 ? (
          <View style={[styles.reportItem, { backgroundColor: theme.card, borderColor: theme.border, paddingVertical: 18, justifyContent: 'center' }]}>
            <Text style={{ color: theme.textSecondary, fontSize: 13, textAlign: 'center' }}>
              📋 No reports added yet. Tap "+ Add Report" to save your first blood test.
            </Text>
          </View>
        ) : (
          sortedReports.map((report) => (
            <TouchableOpacity
              key={report.id}
              style={[styles.reportItem, { backgroundColor: theme.card, borderColor: theme.border }]}
              onPress={() => {
                selectReport(report.id);
                setScreen('report_detail');
              }}
            >
              <View style={[styles.reportIconBox, { backgroundColor: theme.container }]}>
                <Text style={{ fontSize: 20 }}>📋</Text>
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={[styles.reportTitle, { color: theme.textPrimary }]}>{report.title}</Text>
                <Text style={{ fontSize: 12, color: theme.textSecondary }}>
                  {report.labName} • {new Date(report.dateCollectedEpochMs).toLocaleDateString()} • {report.measurements?.length || 0} tests
                </Text>
              </View>
              {canDelete && <TouchableOpacity
                onPress={() => {
                  Alert.alert('Delete Report', `Delete "${report.title}"?`, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => deleteReport(report.id) }
                  ]);
                }}
                style={{ padding: 6 }}
              >
                <Text style={{ color: theme.criticalRed, fontSize: 16 }}>🗑️</Text>
              </TouchableOpacity>}
            </TouchableOpacity>
          ))
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      <Modal visible={showProfileMenu} transparent animationType="fade">
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowProfileMenu(false)}>
          <View style={[styles.dropdownMenu, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.menuProfileHeader}>
              <Text style={[styles.menuHeaderName, { color: theme.textPrimary }]}>{profile.name || 'MediVault User'}</Text>
              <Text style={{ fontSize: 12, color: theme.textSecondary }}>{profile.email}</Text>
            </View>
            <View style={[styles.menuDivider, { backgroundColor: theme.border }]} />

            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); setScreen('profile'); }}>
              <Text style={[styles.menuItemText, { color: theme.textPrimary }]}>✏️ Edit Health Profile</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); setScreen('profile'); }}>
              <Text style={[styles.menuItemText, { color: theme.textPrimary }]}>📧 Account: {profile.email || 'Not set'}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); setScreen('care_access'); }}>
              <Text style={[styles.menuItemText, { color: theme.textPrimary }]}>Clinician Access</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); setEditingReportId(null); setScreen('scan_review'); }}>
              <Text style={[styles.menuItemText, { color: theme.textPrimary }]}>Scan Review Inbox</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); handleTriggerSos(); }}>
              <Text style={[styles.menuItemText, { color: theme.criticalRed }]}>
                🚨 SOS: {profile.emergencyContact || 'Configure'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); setScreen('recovery'); }}>
              <Text style={[styles.menuItemText, { color: theme.textPrimary }]}>Backup and account</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setThemeMode(profile.themeMode === 'LIGHT' ? 'DARK' : 'LIGHT');
              }}
            >
              <Text style={[styles.menuItemText, { color: theme.textPrimary }]}>
                🎨 Theme: {profile.themeMode === 'LIGHT' ? '☀️ Light' : profile.themeMode === 'DARK' ? '🌙 Dark' : '📱 System'}
              </Text>
            </TouchableOpacity>

            <View style={[styles.menuDivider, { backgroundColor: theme.border }]} />

            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); logout(); }}>
              <Text style={[styles.menuItemText, { color: theme.criticalRed, fontWeight: '800' }]}>🚪 Log Out</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1
  },
  brandTitle: { fontSize: 18, fontWeight: '800' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  compactSosBtn: {
    backgroundColor: '#D32F2F',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
    marginRight: 8
  },
  compactSosText: { color: '#FFF', fontWeight: '800', fontSize: 11 },
  avatarBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8
  },
  avatarImage: { width: 34, height: 34, borderRadius: 17 },
  avatarText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  iconBtn: { padding: 6, borderRadius: 18 },
  scrollContent: { padding: 16 },
  patientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    marginBottom: 12,
    borderWidth: 1
  },
  patientAvatarBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden'
  },
  patientAvatarImg: { width: 42, height: 42 },
  patientName: { fontSize: 18, fontWeight: '800' },
  patientSub: { fontSize: 12, marginTop: 2 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  statusBox: { flex: 1, marginHorizontal: 4, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  statusCount: { fontSize: 17, fontWeight: '800' },
  statusLabel: { fontSize: 11, marginTop: 2 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    marginTop: 8
  },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  attentionCard: {
    flexDirection: 'row',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
    alignItems: 'center'
  },
  biomarkerName: { fontSize: 14, fontWeight: '700', marginTop: 2 },
  biomarkerValue: { fontSize: 14, fontWeight: '700' },
  warningBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginTop: 4 },
  addReportBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
  addReportBtnText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  reportItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8
  },
  reportIconBox: { width: 36, height: 36, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  reportTitle: { fontSize: 14, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 72,
    paddingRight: 16
  },
  dropdownMenu: { width: 240, borderRadius: 12, borderWidth: 1, padding: 12 },
  menuProfileHeader: { paddingBottom: 8 },
  menuHeaderName: { fontSize: 15, fontWeight: '700' },
  menuDivider: { height: 1, marginVertical: 8 },
  menuItem: { paddingVertical: 8 },
  menuItemText: { fontSize: 13, fontWeight: '600' },
  aiBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12
  },
  aiBannerIconBox: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  aiBannerTitle: { fontSize: 15, fontWeight: '800' },
  aiPillBadge: { backgroundColor: '#6B46C1', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginLeft: 6 },
  aiPillText: { color: '#FFF', fontSize: 10, fontWeight: '700' }
});
