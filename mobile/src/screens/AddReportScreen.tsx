import React, { useState } from 'react';
import { StyleSheet, Text, View, ScrollView, TextInput, TouchableOpacity, Alert } from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { lightTheme, darkTheme } from '../theme/colors';

export const AddReportScreen: React.FC = () => {
  const { profile, addReport, setScreen } = useMediVaultStore();
  const theme = profile.themeMode === 'DARK' ? darkTheme : lightTheme;

  const [reportTitle, setReportTitle] = useState('Lipid & Blood Checkup');
  const [labName, setLabName] = useState('Apollo Diagnostics');
  const [notes, setNotes] = useState('Quarterly routine blood test.');
  
  // Biomarkers state
  const [cholTotal, setCholTotal] = useState('210.0');
  const [hdl, setHdl] = useState('52.0');
  const [ldl, setLdl] = useState('118.0');
  const [triglycerides, setTriglycerides] = useState('140.0');
  const [glucose, setGlucose] = useState('92.0');
  const [vitaminD, setVitaminD] = useState('22.4');

  const handleSaveReport = () => {
    const newRepId = `rep_${Date.now()}`;
    const cholVal = parseFloat(cholTotal) || 200;
    const vitDVal = parseFloat(vitaminD) || 30;

    const newReport = {
      id: newRepId,
      title: reportTitle || 'Lab Test Report',
      labName: labName || 'Standard Lab',
      dateCollectedEpochMs: Date.now(),
      notes,
      measurements: [
        { id: `${newRepId}_chol`, reportId: newRepId, biomarkerId: 'chol_total', biomarkerName: 'Total Cholesterol', category: 'Lipid Profile', value: cholVal, unit: 'mg/dL', status: cholVal > 200 ? 'ELEVATED' as const : 'OPTIMAL' as const, statusLabel: cholVal > 200 ? 'Elevated' : 'Optimal', referenceRangeMin: 125, referenceRangeMax: 200 },
        { id: `${newRepId}_vitd`, reportId: newRepId, biomarkerId: 'vitamin_d', biomarkerName: 'Vitamin D (25-OH)', category: 'Vitamins & Minerals', value: vitDVal, unit: 'ng/mL', status: vitDVal < 30 ? 'LOW' as const : 'OPTIMAL' as const, statusLabel: vitDVal < 30 ? 'Low' : 'Optimal', referenceRangeMin: 30, referenceRangeMax: 100 }
      ],
      rawMeasurements: {
        'chol_total': cholVal,
        'hdl': parseFloat(hdl) || 50,
        'ldl': parseFloat(ldl) || 100,
        'triglycerides': parseFloat(triglycerides) || 130,
        'glucose_fasting': parseFloat(glucose) || 90,
        'vitamin_d': vitDVal
      }
    };

    addReport(newReport);
    Alert.alert('Report Saved', 'Blood test report saved to vault!');
    setScreen('dashboard');
  };

  const handleScanReport = () => {
    Alert.alert('PDF / Photo Scanner', 'Scanning document and extracting biomarker metrics...');
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => setScreen('dashboard')}>
          <Text style={{ fontSize: 18, color: theme.primary }}>← Back</Text>
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>New Blood Test Report</Text>
        <TouchableOpacity style={[styles.saveBtn, { backgroundColor: theme.primary }]} onPress={handleSaveReport}>
          <Text style={styles.saveBtnText}>Save</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* PDF / Photo Auto-Scan Banner */}
        <TouchableOpacity style={[styles.scanBanner, { backgroundColor: theme.container }]} onPress={handleScanReport}>
          <Text style={{ fontSize: 24, marginRight: 10 }}>📷</Text>
          <View style={{ flex: 1 }}>
            <Text style={[styles.scanTitle, { color: theme.primaryDark }]}>Auto-Scan Report PDF or Photo</Text>
            <Text style={{ fontSize: 12, color: theme.textSecondary }}>Tap to select document from gallery/files</Text>
          </View>
        </TouchableOpacity>

        {/* Basic Details Card */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Report Overview</Text>

          <Text style={[styles.label, { color: theme.textSecondary }]}>Report Title</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            value={reportTitle}
            onChangeText={setReportTitle}
          />

          <Text style={[styles.label, { color: theme.textSecondary }]}>Diagnostic Laboratory Name</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            value={labName}
            onChangeText={setLabName}
          />

          <Text style={[styles.label, { color: theme.textSecondary }]}>Collection Date</Text>
          <TouchableOpacity style={[styles.datePickerBtn, { borderColor: theme.border }]} onPress={() => Alert.alert('Calendar', 'Select test collection date')}>
            <Text style={{ color: theme.textPrimary, fontSize: 14 }}>📅 {new Date().toLocaleDateString()}</Text>
          </TouchableOpacity>
        </View>

        {/* Key Biomarkers Entry Card */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Biomarker Test Results</Text>

          <View style={styles.biomarkerRow}>
            <Text style={[styles.biomarkerLabel, { color: theme.textPrimary }]}>Total Cholesterol (mg/dL)</Text>
            <TextInput
              style={[styles.biomarkerInput, { borderColor: theme.border, color: theme.textPrimary }]}
              value={cholTotal}
              onChangeText={setCholTotal}
              keyboardType="decimal-pad"
            />
          </View>

          <View style={styles.biomarkerRow}>
            <Text style={[styles.biomarkerLabel, { color: theme.textPrimary }]}>HDL Cholesterol (mg/dL)</Text>
            <TextInput
              style={[styles.biomarkerInput, { borderColor: theme.border, color: theme.textPrimary }]}
              value={hdl}
              onChangeText={setHdl}
              keyboardType="decimal-pad"
            />
          </View>

          <View style={styles.biomarkerRow}>
            <Text style={[styles.biomarkerLabel, { color: theme.textPrimary }]}>LDL Cholesterol (mg/dL)</Text>
            <TextInput
              style={[styles.biomarkerInput, { borderColor: theme.border, color: theme.textPrimary }]}
              value={ldl}
              onChangeText={setLdl}
              keyboardType="decimal-pad"
            />
          </View>

          <View style={styles.biomarkerRow}>
            <Text style={[styles.biomarkerLabel, { color: theme.textPrimary }]}>Vitamin D 25-OH (ng/mL)</Text>
            <TextInput
              style={[styles.biomarkerInput, { borderColor: theme.border, color: theme.textPrimary }]}
              value={vitaminD}
              onChangeText={setVitaminD}
              keyboardType="decimal-pad"
            />
          </View>
        </View>

        <TouchableOpacity style={[styles.saveReportLargeBtn, { backgroundColor: theme.primary }]} onPress={handleSaveReport}>
          <Text style={styles.saveReportLargeText}>Save Lab Report to Vault</Text>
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
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20
  },
  saveBtnText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 13
  },
  scrollContent: {
    padding: 16
  },
  scanBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    marginBottom: 16
  },
  scanTitle: {
    fontSize: 15,
    fontWeight: '800'
  },
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
    marginTop: 6
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14
  },
  datePickerBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12
  },
  biomarkerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 6
  },
  biomarkerLabel: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1
  },
  biomarkerInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    width: 90,
    textAlign: 'center',
    fontSize: 14
  },
  saveReportLargeBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 8
  },
  saveReportLargeText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 16
  }
});
