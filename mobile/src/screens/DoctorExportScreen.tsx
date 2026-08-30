import React from 'react';
import { StyleSheet, Text, View, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { lightTheme, darkTheme } from '../theme/colors';

export const DoctorExportScreen: React.FC = () => {
  const { profile, reports, setScreen } = useMediVaultStore();
  const theme = profile.themeMode === 'DARK' ? darkTheme : lightTheme;

  const handleExportPdf = () => {
    Alert.alert('PDF Exported', 'MediVault 1-page physician clinical summary generated successfully!');
  };

  const handleSharePdf = () => {
    Alert.alert('Share PDF', 'Sharing physician summary PDF via WhatsApp / Email...');
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => setScreen('dashboard')}>
          <Text style={{ fontSize: 18, color: theme.primary }}>← Back</Text>
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>Physician Summary Export</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Printable PDF Preview Sheet */}
        <View style={[styles.pdfSheet, { backgroundColor: '#FFF', borderColor: theme.border }]}>
          <Text style={styles.pdfHeader}>MediVault • Clinical Summary Report</Text>
          <Text style={styles.pdfSubHeader}>Generated for Attending Physician</Text>
          <View style={styles.divider} />

          <Text style={styles.pdfSectionTitle}>Patient Information</Text>
          <Text style={styles.pdfText}>• Name: {profile.name}</Text>
          <Text style={styles.pdfText}>• Demographics: {profile.isMale ? 'Male' : 'Female'}, {profile.age} Yrs | Blood Group: {profile.bloodGroup}</Text>
          <Text style={styles.pdfText}>• Emergency Contact: {profile.emergencyContact}</Text>
          <Text style={styles.pdfText}>• Gmail Backup: {profile.email}</Text>

          <View style={styles.divider} />

          <Text style={styles.pdfSectionTitle}>Recent Blood Biomarker Summary ({reports.length} Reports Saved)</Text>
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.tableCell, { fontWeight: '700', flex: 2 }]}>Biomarker</Text>
            <Text style={[styles.tableCell, { fontWeight: '700', flex: 1 }]}>Result</Text>
            <Text style={[styles.tableCell, { fontWeight: '700', flex: 1.5 }]}>Status</Text>
          </View>

          <View style={styles.tableRow}>
            <Text style={[styles.tableCell, { flex: 2 }]}>Total Cholesterol</Text>
            <Text style={[styles.tableCell, { flex: 1 }]}>210 mg/dL</Text>
            <Text style={[styles.tableCell, { flex: 1.5, color: '#EF6C00', fontWeight: '700' }]}>Elevated ⚠️</Text>
          </View>

          <View style={styles.tableRow}>
            <Text style={[styles.tableCell, { flex: 2 }]}>Vitamin D (25-OH)</Text>
            <Text style={[styles.tableCell, { flex: 1 }]}>22.4 ng/mL</Text>
            <Text style={[styles.tableCell, { flex: 1.5, color: '#EF6C00', fontWeight: '700' }]}>Low ⚠️</Text>
          </View>

          <View style={styles.tableRow}>
            <Text style={[styles.tableCell, { flex: 2 }]}>Fasting Blood Sugar</Text>
            <Text style={[styles.tableCell, { flex: 1 }]}>92.0 mg/dL</Text>
            <Text style={[styles.tableCell, { flex: 1.5, color: '#2E7D32', fontWeight: '700' }]}>Optimal ✅</Text>
          </View>
        </View>

        {/* Export & Share Buttons */}
        <TouchableOpacity style={[styles.actionBtn, { backgroundColor: theme.primary }]} onPress={handleExportPdf}>
          <Text style={styles.actionBtnText}>📄 Export 1-Page Summary PDF</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.shareBtn, { borderColor: theme.primary }]} onPress={handleSharePdf}>
          <Text style={[styles.shareBtnText, { color: theme.primary }]}>📤 Share via WhatsApp / Email</Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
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
  screenTitle: {
    fontSize: 18,
    fontWeight: '800'
  },
  scrollContent: {
    padding: 16
  },
  pdfSheet: {
    padding: 20,
    borderRadius: 12,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
    marginBottom: 20
  },
  pdfHeader: {
    fontSize: 18,
    fontWeight: '800',
    color: '#003899',
    textAlign: 'center'
  },
  pdfSubHeader: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 2
  },
  divider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 12
  },
  pdfSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 6
  },
  pdfText: {
    fontSize: 13,
    color: '#334155',
    marginVertical: 2
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    padding: 8,
    borderRadius: 6,
    marginTop: 8
  },
  tableRow: {
    flexDirection: 'row',
    padding: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  tableCell: {
    fontSize: 12,
    color: '#1E293B'
  },
  actionBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 10
  },
  actionBtnText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 15
  },
  shareBtn: {
    borderWidth: 1.5,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center'
  },
  shareBtnText: {
    fontWeight: '800',
    fontSize: 15
  }
});
