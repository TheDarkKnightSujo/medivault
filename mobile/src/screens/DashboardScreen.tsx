import React, { useState } from 'react';
import { StyleSheet, Text, View, ScrollView, TouchableOpacity, Alert, Modal, Image } from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { lightTheme, darkTheme } from '../theme/colors';

export const DashboardScreen: React.FC = () => {
  const { profile, reports, setScreen, selectBiomarkerForTrend, deleteReport, logout, syncGoogleDrive, setThemeMode } = useMediVaultStore();
  const theme = profile.themeMode === 'DARK' ? darkTheme : lightTheme;

  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const sortedReports = [...reports].sort((a, b) => b.dateCollectedEpochMs - a.dateCollectedEpochMs);

  const handleTriggerSos = () => {
    Alert.alert(
      '🚨 EMERGENCY SOS CALL',
      `Dialing emergency helpline (${profile.emergencyContact || '9833283993'})...`,
      [{ text: 'OK' }]
    );
  };

  const handleGoogleDriveSync = () => {
    syncGoogleDrive();
    Alert.alert('Cloud Backup', `MediVault vault backed up to Google Drive (${profile.email}) successfully!`);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Top Header Bar */}
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <View>
          <Text style={[styles.brandTitle, { color: theme.primaryDark }]}>MediVault</Text>
          <Text style={[styles.brandTagline, { color: theme.primary }]}>Your health reports, anytime.</Text>
        </View>

        <View style={styles.headerActions}>
          {/* COMPACT SOS BUTTON (No danger triangle, no raw phone number display) */}
          <TouchableOpacity style={styles.compactSosBtn} onPress={handleTriggerSos}>
            <Text style={styles.compactSosText}>🚨 SOS</Text>
          </TouchableOpacity>

          {/* PhonePe-Style Profile Avatar Button */}
          <TouchableOpacity style={[styles.avatarBtn, { backgroundColor: theme.primary }]} onPress={() => setShowProfileMenu(true)}>
            {profile.photoUri ? (
              <Image source={{ uri: profile.photoUri }} style={styles.avatarImage} />
            ) : (
              <Text style={styles.avatarText}>{profile.name.charAt(0)}</Text>
            )}
          </TouchableOpacity>

          {/* Doctor Summary PDF Export Button */}
          <TouchableOpacity style={[styles.iconBtn, { backgroundColor: theme.container }]} onPress={() => setScreen('doctor_export')}>
            <Text style={{ fontSize: 18 }}>📄</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Patient Summary Card */}
        <TouchableOpacity style={[styles.patientCard, { backgroundColor: theme.container }]} onPress={() => setScreen('profile')}>
          <View style={styles.patientAvatarBox}>
            <Text style={{ fontSize: 24, color: '#FFF' }}>👤</Text>
          </View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={[styles.patientName, { color: theme.primaryDark }]}>{profile.name}</Text>
            <Text style={[styles.patientSub, { color: theme.textSecondary }]}>
              {profile.isMale ? 'Male' : 'Female'}, {profile.age} Yrs • {profile.bloodGroup}
            </Text>
          </View>
          <Text style={{ color: theme.primary, fontWeight: '700', fontSize: 13 }}>Edit ✏️</Text>
        </TouchableOpacity>

        {/* Health Status Summary Cards */}
        <View style={styles.summaryRow}>
          <View style={[styles.statusBox, { backgroundColor: '#2E7D3215' }]}>
            <Text style={[styles.statusCount, { color: theme.optimalGreen }]}>14</Text>
            <Text style={[styles.statusLabel, { color: theme.textSecondary }]}>Optimal</Text>
          </View>
          <View style={[styles.statusBox, { backgroundColor: '#EF6C0015' }]}>
            <Text style={[styles.statusCount, { color: theme.warningOrange }]}>2</Text>
            <Text style={[styles.statusLabel, { color: theme.textSecondary }]}>Out of Range</Text>
          </View>
          <View style={[styles.statusBox, { backgroundColor: '#D32F2F15' }]}>
            <Text style={[styles.statusCount, { color: theme.criticalRed }]}>0</Text>
            <Text style={[styles.statusLabel, { color: theme.textSecondary }]}>Critical</Text>
          </View>
        </View>

        {/* Biomarkers Needing Attention */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Biomarkers Needing Attention</Text>
          <TouchableOpacity onPress={() => setScreen('trends')}>
            <Text style={{ color: theme.primary, fontWeight: '700' }}>View Trends 📈</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={[styles.attentionCard, { backgroundColor: theme.card, borderColor: theme.border }]} onPress={() => { selectBiomarkerForTrend('chol_total'); setScreen('trends'); }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 11, color: theme.textSecondary }}>Lipid Profile</Text>
            <Text style={[styles.biomarkerName, { color: theme.textPrimary }]}>Total Cholesterol</Text>
            <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>Target: 125 - 200 mg/dL</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[styles.biomarkerValue, { color: theme.warningOrange }]}>210.0 mg/dL</Text>
            <View style={styles.warningBadge}>
              <Text style={{ color: theme.warningOrange, fontSize: 11, fontWeight: '700' }}>Elevated</Text>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.attentionCard, { backgroundColor: theme.card, borderColor: theme.border }]} onPress={() => { selectBiomarkerForTrend('vitamin_d'); setScreen('trends'); }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 11, color: theme.textSecondary }}>Vitamins & Minerals</Text>
            <Text style={[styles.biomarkerName, { color: theme.textPrimary }]}>Vitamin D (25-OH)</Text>
            <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>Target: 30 - 100 ng/mL</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[styles.biomarkerValue, { color: theme.warningOrange }]}>22.4 ng/mL</Text>
            <View style={styles.warningBadge}>
              <Text style={{ color: theme.warningOrange, fontSize: 11, fontWeight: '700' }}>Low</Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* Saved Reports Section */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Saved Lab Reports ({sortedReports.length})</Text>
          <TouchableOpacity style={[styles.addReportBtn, { backgroundColor: theme.primary }]} onPress={() => setScreen('add_report')}>
            <Text style={styles.addReportBtnText}>+ Add Report</Text>
          </TouchableOpacity>
        </View>

        {sortedReports.map((report) => (
          <View key={report.id} style={[styles.reportItem, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={[styles.reportIconBox, { backgroundColor: theme.container }]}>
              <Text style={{ fontSize: 20 }}>📋</Text>
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={[styles.reportTitle, { color: theme.textPrimary }]}>{report.title}</Text>
              <Text style={{ fontSize: 12, color: theme.textSecondary }}>{report.labName} • {new Date(report.dateCollectedEpochMs).toLocaleDateString()}</Text>
            </View>
            <TouchableOpacity onPress={() => deleteReport(report.id)} style={{ padding: 6 }}>
              <Text style={{ color: theme.criticalRed, fontSize: 16 }}>🗑️</Text>
            </TouchableOpacity>
          </View>
        ))}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* PHONEPE-STYLE PROFILE DROPDOWN MODAL MENU */}
      <Modal visible={showProfileMenu} transparent animationType="fade">
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowProfileMenu(false)}>
          <View style={[styles.dropdownMenu, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.menuProfileHeader}>
              <Text style={[styles.menuHeaderName, { color: theme.textPrimary }]}>{profile.name}</Text>
              <Text style={{ fontSize: 12, color: theme.textSecondary }}>{profile.email}</Text>
            </View>
            <View style={styles.menuDivider} />

            {/* 1. Edit Profile */}
            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); setScreen('profile'); }}>
              <Text style={styles.menuItemText}>✏️ Edit Health Profile</Text>
            </TouchableOpacity>

            {/* 2. Gmail Account */}
            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); setScreen('profile'); }}>
              <Text style={styles.menuItemText}>📧 Gmail: {profile.email}</Text>
            </TouchableOpacity>

            {/* 3. Emergency SOS Number */}
            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); handleTriggerSos(); }}>
              <Text style={[styles.menuItemText, { color: theme.criticalRed }]}>🚨 SOS Number: {profile.emergencyContact}</Text>
            </TouchableOpacity>

            {/* 4. Google Drive Cloud Backup */}
            <TouchableOpacity style={styles.menuItem} onPress={() => { setShowProfileMenu(false); handleGoogleDriveSync(); }}>
              <Text style={styles.menuItemText}>☁️ Backup Vault to Google Drive</Text>
            </TouchableOpacity>

            {/* 5. Theme Mode Quick Toggle */}
            <TouchableOpacity style={styles.menuItem} onPress={() => { setThemeMode(profile.themeMode === 'LIGHT' ? 'DARK' : 'LIGHT'); }}>
              <Text style={styles.menuItemText}>
                🎨 Theme: {profile.themeMode === 'LIGHT' ? '☀️ Light' : '🌙 Dark'} (Tap to Switch)
              </Text>
            </TouchableOpacity>

            <View style={styles.menuDivider} />

            {/* 6. Logout */}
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
  container: {
    flex: 1
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 44,
    paddingBottom: 14,
    borderBottomWidth: 1
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: '800'
  },
  brandTagline: {
    fontSize: 11,
    fontWeight: '600'
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  compactSosBtn: {
    backgroundColor: '#D32F2F',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    marginRight: 8
  },
  compactSosText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 12
  },
  avatarBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8
  },
  avatarImage: {
    width: 34,
    height: 34,
    borderRadius: 17
  },
  avatarText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 14
  },
  iconBtn: {
    padding: 6,
    borderRadius: 18
  },
  scrollContent: {
    padding: 16
  },
  patientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    marginBottom: 16
  },
  patientAvatarBox: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#0066FF',
    justifyContent: 'center',
    alignItems: 'center'
  },
  patientName: {
    fontSize: 18,
    fontWeight: '800'
  },
  patientSub: {
    fontSize: 12,
    marginTop: 2
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20
  },
  statusBox: {
    flex: 1,
    marginHorizontal: 4,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center'
  },
  statusCount: {
    fontSize: 18,
    fontWeight: '800'
  },
  statusLabel: {
    fontSize: 11,
    marginTop: 2
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    marginTop: 8
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700'
  },
  attentionCard: {
    flexDirection: 'row',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
    alignItems: 'center'
  },
  biomarkerName: {
    fontSize: 15,
    fontWeight: '700',
    marginTop: 2
  },
  biomarkerValue: {
    fontSize: 16,
    fontWeight: '800'
  },
  warningBadge: {
    backgroundColor: '#EF6C0015',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginTop: 4
  },
  addReportBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16
  },
  addReportBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '700'
  },
  reportItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10
  },
  reportIconBox: {
    width: 40,
    height: 40,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center'
  },
  reportTitle: {
    fontSize: 14,
    fontWeight: '700'
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 80,
    paddingRight: 16
  },
  dropdownMenu: {
    width: 260,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10
  },
  menuProfileHeader: {
    paddingBottom: 10
  },
  menuHeaderName: {
    fontSize: 16,
    fontWeight: '800'
  },
  menuDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 8
  },
  menuItem: {
    paddingVertical: 10
  },
  menuItemText: {
    fontSize: 13,
    fontWeight: '600'
  }
});
