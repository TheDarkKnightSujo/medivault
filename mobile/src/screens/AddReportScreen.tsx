import { MedicalUseNotice } from '../components/MedicalUseNotice';
import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  Modal,
  ActivityIndicator,
  Image,
  Platform,
  useWindowDimensions
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import type { ReportDuplicate, ReportSourceInput, ReviewedMeasurementInput, ReviewDraftInput, ReviewDraftSummary } from '../types';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import { apiService, ReportDuplicateError, reviewDraftApi } from '../services/api';
import {
  BIOMARKER_CATALOG,
  CATEGORY_TABS,
  BiomarkerCategoryKey,
  normalizeFrontendBiomarkerId
} from '../constants/biomarkers';

export const AddReportScreen: React.FC<{ startWithInbox?: boolean }> = ({ startWithInbox = false }) => {
  const {
    reports,
    editingReportId,
    setEditingReportId,
    addReport,
    updateReport,
    selectReport,
    setScreen
  } = useMediVaultStore();
  const { theme } = useAppTheme();

  const editingReport = useMemo(
    () => (editingReportId ? reports.find((r) => r.id === editingReportId) || null : null),
    [editingReportId, reports]
  );

  const [reportTitle, setReportTitle] = useState('');
  const [labName, setLabName] = useState('');
  const [notes, setNotes] = useState('');
  const [collectionDateMs, setCollectionDateMs] = useState<number>(Date.now());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [dateTextInput, setDateTextInput] = useState('');

  const [activeCategory, setActiveCategory] = useState<'ALL' | BiomarkerCategoryKey>('ALL');
  const [biomarkerValues, setBiomarkerValues] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [requestId, setRequestId] = useState(randomUUID);
  const [reviewFields, setReviewFields] = useState<Record<string, Omit<ReviewedMeasurementInput, 'biomarkerId' | 'reportedValue'>>>({});
  const [historicValues, setHistoricValues] = useState<Record<string, string>>({});
  const [dateNeedsReview, setDateNeedsReview] = useState(false);
  const [sourceReviewed, setSourceReviewed] = useState(false);
  const [showSource, setShowSource] = useState(true);
  const [showInbox, setShowInbox] = useState(startWithInbox);
  const [drafts, setDrafts] = useState<ReviewDraftSummary[]>([]);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState('');
  const [duplicateFile, setDuplicateFile] = useState<ReportDuplicate | null>(null);
  const [savedDraft, setSavedDraft] = useState(false);
  const { width } = useWindowDimensions();
  const [reportSource, setReportSource] = useState<ReportSourceInput>();

  // OCR Modal state
  const [isOcrModalVisible, setIsOcrModalVisible] = useState(false);
  const [ocrText, setOcrText] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [reviewPreviewUri, setReviewPreviewUri] = useState<string | null>(null);
  const [parsedProvider, setParsedProvider] = useState<string | null>(null);
  const [ocrStatusMessage, setOcrStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (editingReport) {
      setReportTitle(editingReport.title || '');
      setLabName(editingReport.labName || '');
      setNotes(editingReport.notes || '');
      setCollectionDateMs(editingReport.dateCollectedEpochMs || Date.now());
      const initialVals: Record<string, string> = {};
      Object.entries(editingReport.rawMeasurements || {}).forEach(([k, v]) => {
        initialVals[normalizeFrontendBiomarkerId(k)] = String(v);
      });
      const historic = { ...initialVals };
      const fields: typeof reviewFields = {};
      for (const record of editingReport.measurementRecords || []) {
        initialVals[record.biomarkerId] = record.reportedValue;
        delete historic[record.biomarkerId];
        fields[record.biomarkerId] = { reportedUnit: record.reportedUnit, referenceRangeText: record.referenceRangeText };
      }
      setBiomarkerValues(initialVals);
      setReviewFields(fields);
      setHistoricValues(historic);
    } else {
      setReportTitle('');
      setLabName('');
      setNotes('');
      setCollectionDateMs(Date.now());
      setBiomarkerValues({});
    }
  }, [editingReport]);

  useEffect(() => {
    if (!showInbox) return;
    let active = true;
    setDraftBusy(true);
    setDraftError('');
    reviewDraftApi.list().then(items => {
      if (active) setDrafts(items);
    }).catch(error => {
      if (active) setDraftError(error.message);
    }).finally(() => {
      if (active) setDraftBusy(false);
    });
    return () => { active = false; };
  }, [showInbox]);

  const visibleBiomarkers = useMemo(() => {
    if (activeCategory === 'ALL') return BIOMARKER_CATALOG;
    return BIOMARKER_CATALOG.filter((b) => b.category === activeCategory);
  }, [activeCategory]);

  const handleBack = () => {
    if (editingReportId) {
      setEditingReportId(null);
      setScreen('report_detail');
    } else {
      setScreen('dashboard');
    }
  };

  const handleBiomarkerChange = (id: string, text: string) => {
    setSourceReviewed(false);
    setBiomarkerValues((prev) => ({ ...prev, [id]: text }));
  };

  const enteredRecords = (): ReviewedMeasurementInput[] => Object.entries(biomarkerValues)
    .filter(([, value]) => value.trim())
    .map(([id, value]) => ({
      ...reviewFields[id], biomarkerId: normalizeFrontendBiomarkerId(id), reportedValue: value.trim()
    }));

  const draftData = (): ReviewDraftInput => ({
    title: reportTitle.trim(), labName: labName.trim(), notes: notes.trim(),
    dateCollectedEpochMs: collectionDateMs, dateNeedsReview, measurementRecords: enteredRecords()
  });

  const handleSaveDraft = async () => {
    setDraftBusy(true);
    setDraftError('');
    try {
      await reviewDraftApi.save(requestId, draftData(), reportSource);
      setSavedDraft(true);
      setShowInbox(true);
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : 'Unable to save draft.');
    } finally {
      setDraftBusy(false);
    }
  };

  const resumeDraft = async (id: string) => {
    setDraftBusy(true);
    setDraftError('');
    try {
      const saved = await reviewDraftApi.load(id);
      const draft = saved.report;
      setRequestId(id);
      setSavedDraft(true);
      setReportTitle(draft.title);
      setLabName(draft.labName);
      setNotes(draft.notes);
      setCollectionDateMs(draft.dateCollectedEpochMs ?? Date.now());
      setDateNeedsReview(draft.dateNeedsReview || draft.dateCollectedEpochMs === null);
      setBiomarkerValues(Object.fromEntries(draft.measurementRecords.map(record => [record.biomarkerId, record.reportedValue])));
      setReviewFields(Object.fromEntries(draft.measurementRecords.map(record => [record.biomarkerId, record])));
      setHistoricValues({});
      setReportSource(saved.source);
      setDuplicateFile(null);
      setSourceReviewed(false);
      setReviewPreviewUri(saved.mimeType?.startsWith('image/') && saved.source.fileBase64
        ? 'data:' + saved.mimeType + ';base64,' + saved.source.fileBase64
        : null);
      setShowSource(true);
      setShowInbox(false);
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : 'Unable to open draft.');
    } finally {
      setDraftBusy(false);
    }
  };

  const confirmDuplicate = (matches: ReportDuplicate[]) => {
    const titles = matches.map(match => (match.exact ? 'Same file: ' : 'Similar report: ') + match.title).join('\n');
    const message = titles + '\nKeep both reports?';
    if (Platform.OS === 'web') return Promise.resolve(window.confirm(message));
    return new Promise<boolean>(resolve => {
      Alert.alert('Possible Duplicate', message, [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Keep Both', onPress: () => resolve(true) }
      ], { cancelable: true, onDismiss: () => resolve(false) });
    });
  };

  const handleSaveReport = async () => {
    if ((reportSource?.fileBase64 || reportSource?.text) && !sourceReviewed) {
      setDraftError('Review the extracted results against the source and confirm before saving.');
      return;
    }
    if (dateNeedsReview) {
      setDraftError('Confirm the collection date before saving.');
      return;
    }
    const allRecords = enteredRecords();
    if (allRecords.length === 0 && !reportTitle.trim() && !notes.trim()) {
      setDraftError('Enter a report title, result, or note before saving.');
      return;
    }

    setIsSaving(true);
    setDraftError('');
    try {
      const unchangedLegacy = allRecords.filter(record => historicValues[record.biomarkerId] === record.reportedValue
        && !record.reportedUnit && !record.referenceRangeText);
      const legacyIds = new Set(unchangedLegacy.map(record => record.biomarkerId));
      const report = {
        title: reportTitle.trim() || 'Lab Test Report',
        labName: labName.trim() || 'Standard Diagnostics',
        dateCollectedEpochMs: collectionDateMs,
        notes: notes.trim(),
        measurements: Object.fromEntries(unchangedLegacy.map(record => [record.biomarkerId, Number(record.reportedValue)])),
        measurementRecords: allRecords.filter(record => !legacyIds.has(record.biomarkerId)),
        source: reportSource
      };

      if (editingReport) {
        const updated = await updateReport(editingReport.id, report);
        if (!updated) throw new Error('Could not update the report.');
        setEditingReportId(null);
        selectReport(updated.id);
        setScreen('report_detail');
        return;
      }

      let saved;
      try {
        saved = await addReport({ ...report, requestId, allowDuplicate: false });
      } catch (error) {
        if (!(error instanceof ReportDuplicateError)) throw error;
        if (!await confirmDuplicate(error.matches)) return;
        saved = await addReport({ ...report, requestId, allowDuplicate: true });
      }
      if (!saved) throw new Error('Unable to save the report. Please verify connectivity.');
      if (savedDraft) await reviewDraftApi.remove(requestId).catch(() => {});
      selectReport(saved.id);
      setScreen('report_detail');
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : 'Unable to save the report.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUploadReport = async (kind: 'pdf' | 'image') => {
    if (isScanning) return;
    setOcrStatusMessage(null);

    try {
      const pick = await DocumentPicker.getDocumentAsync({
        type: kind === 'pdf' ? 'application/pdf' : 'image/*',
        copyToCacheDirectory: true,
        base64: true
      });
      if (pick.canceled || !pick.assets.length) return;

      const asset = pick.assets[0];
      if (asset.size && asset.size > 10 * 1024 * 1024) {
        setOcrStatusMessage('Choose a report file up to 10 MiB.');
        return;
      }

      setIsScanning(true);
      setDraftError('');
      setOcrStatusMessage(kind === 'pdf' ? 'Reading the PDF…' : 'Reading the image…');
      const base64 = Platform.OS === 'web' ? asset.base64 : await new File(asset.uri).base64();
      if (!base64) {
        setOcrStatusMessage('Could not read this file. Choose it again or try another copy.');
        return;
      }

      const filename = asset.name || (kind === 'pdf' ? 'report.pdf' : 'report-image');
      const imageUri = kind === 'image' ? asset.uri : null;
      setPreviewUri(imageUri);
      const parsed = await apiService.scanReportFile(base64, filename);
      handleOcrParsed(parsed, { fileBase64: base64, filename }, imageUri);
    } catch {
      setOcrStatusMessage('Could not open the selected file. Try again with a PDF, PNG, or JPG.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleOcrParsed = (result: any, source?: ReportSourceInput, imageUri: string | null = null) => {
    if (source?.fileBase64 && (result?.sourceAccepted || (result && !result.error && result.measurements))) {
      setDuplicateFile(result.duplicates?.find((match: ReportDuplicate) => match.exact) ?? null);
    }
    if (result && !result.error && result.measurements) {
      if (source) setReportSource(previous => ({
        ...previous, ...source, ...(result.sourceFilename && { filename: result.sourceFilename }),
        text: result.extractedText
      }));
      if (source?.fileBase64) setReviewPreviewUri(imageUri);
      if (result.title) setReportTitle(result.title);
      if (result.labName) setLabName(result.labName);
      if (!result.dateNeedsReview && Number.isFinite(result.dateCollectedEpochMs)) {
        setCollectionDateMs(result.dateCollectedEpochMs);
      }
      setDateNeedsReview(Boolean(result.dateNeedsReview));
      setSourceReviewed(false);
      setShowSource(true);

      const draftRecords: ReviewedMeasurementInput[] = result.measurementRecords ||
        Object.entries(result.measurements).map(([id, value]) => ({ biomarkerId: id, reportedValue: String(value) }));
      setBiomarkerValues(previous => ({
        ...previous, ...Object.fromEntries(draftRecords.map(record => [record.biomarkerId, record.reportedValue]))
      }));
      setReviewFields(previous => ({
        ...previous, ...Object.fromEntries(draftRecords.map(record => [record.biomarkerId, record]))
      }));
      setHistoricValues(previous => Object.fromEntries(
        Object.entries(previous).filter(([id]) => !draftRecords.some(record => record.biomarkerId === id))
      ));

      const providerBadge =
        result.parsedBy === 'groq'
          ? 'Groq AI'
          : result.parsedBy === 'gemini'
          ? 'Gemini Flash'
          : result.parsedBy === 'gemini_vision'
          ? 'Gemini Vision'
          : 'Regex Parser';
      setParsedProvider(providerBadge);

      setOcrStatusMessage(`Detected ${result.totalBiomarkersDetected} biomarkers via ${providerBadge}!`);
      setTimeout(() => {
        setIsOcrModalVisible(false);
        setOcrStatusMessage(null);
        Alert.alert(
          'Auto-Fill Complete',
          `Detected ${result.totalBiomarkersDetected} biomarker(s) via ${providerBadge}. Review values before saving.`
        );
      }, 600);
    } else {
      if (result?.sourceAccepted && source?.fileBase64) {
        setReportSource({ ...source, filename: result.sourceFilename || source.filename });
        setReviewPreviewUri(imageUri);
        setSourceReviewed(false);
        setDateNeedsReview(true);
        setShowSource(true);
        setIsOcrModalVisible(false);
        setDraftError(result.message);
      }
      setOcrStatusMessage(result?.message || 'Could not detect biomarkers. Please check document text.');
    }
  };

  const handleRunOcrScan = async (sampleId?: string) => {
    setIsScanning(true);
    setOcrStatusMessage('Extracting biomarkers...');
    const result = await apiService.scanReportOCR({
      reportText: ocrText,
      sampleId
    });
    setIsScanning(false);
    handleOcrParsed(result, sampleId ? undefined : { text: ocrText });
  };

  const openDateSelector = () => {
    if (Platform.OS === 'web') {
      const iso = new Date(collectionDateMs).toISOString().slice(0, 10);
      setDateTextInput(iso);
    }
    setShowDatePicker(true);
  };

  const openOriginalPdf = async () => {
    if (!reportSource?.fileBase64) return;
    const base64 = reportSource.fileBase64.replace(/^data:[^;,]+;base64,/, '');
    try {
      if (Platform.OS === 'web') {
        const data = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
        window.open(url, '_blank', 'noopener,noreferrer');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        if (!await Sharing.isAvailableAsync()) throw new Error('PDF opening is unavailable on this device.');
        const directory = new Directory(Paths.cache, randomUUID());
        directory.create();
        try {
          const file = new File(directory, 'original-report.pdf');
          file.write(base64, { encoding: 'base64' });
          await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: 'Open original report' });
        } finally {
          directory.delete();
        }
      }
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : 'Could not open the PDF.');
    }
  };

  const enteredCount = Object.values(biomarkerValues).filter((v) => v.trim() !== '').length;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={handleBack}>
          <Text style={{ fontSize: 16, color: theme.primary, fontWeight: '700' }}>← Back</Text>
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>
          {editingReport ? 'Edit Lab Report' : 'New Lab Report'}
        </Text>
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: theme.primary, opacity: isSaving ? 0.6 : 1 }]}
          onPress={handleSaveReport}
          disabled={isSaving}
        >
          <Text style={styles.saveBtnText}>{isSaving ? '...' : 'Save'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {!editingReport && (
          <TouchableOpacity
            style={[styles.scanBanner, { backgroundColor: theme.container, borderColor: theme.border, borderWidth: 1 }]}
            onPress={() => setIsOcrModalVisible(true)}
          >

            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[styles.scanTitle, { color: theme.primaryDark }]}>Auto-Scan Report PDF or Photo</Text>
                <View style={styles.aiBadge}>
                  <Text style={styles.aiBadgeText}>AI OCR</Text>
                </View>
              </View>
              <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>
                {reportSource?.filename ? 'Selected file: ' + reportSource.filename : 'Extract biomarkers from camera photo, PDF, or text'}
              </Text>
            </View>
          </TouchableOpacity>
        )}

        {duplicateFile && (
          <View style={[styles.card, { backgroundColor: theme.container, borderColor: theme.border }]}>
            <Text accessibilityRole="alert" style={[styles.cardTitle, { color: theme.textPrimary }]}>
              This file is already in this vault
            </Text>
            <Text style={{ color: theme.textSecondary, marginBottom: 8 }}>
              The file matches a saved report, even if the filename is different.
            </Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => {
              selectReport(duplicateFile.id);
              setScreen('report_detail');
            }}>
              <Text style={{ color: theme.primary, fontWeight: '700' }}>Open {duplicateFile.title}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Basic Details Card */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Report Overview</Text>

          <Text style={[styles.label, { color: theme.textSecondary }]}>Report Title</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            placeholder="e.g. Annual Lipid & Metabolic Panel"
            placeholderTextColor={theme.textSecondary}
            value={reportTitle}
            onChangeText={setReportTitle}
          />

          <Text style={[styles.label, { color: theme.textSecondary }]}>Diagnostic Laboratory Name</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            placeholder="e.g. Apollo Diagnostics"
            placeholderTextColor={theme.textSecondary}
            value={labName}
            onChangeText={setLabName}
          />

          <Text style={[styles.label, { color: theme.textSecondary }]}>Collection Date</Text>
          <TouchableOpacity style={[styles.datePickerBtn, { borderColor: theme.border }]} onPress={openDateSelector}>
            <Text style={{ color: theme.textPrimary, fontSize: 14 }}>
              {new Date(collectionDateMs).toLocaleDateString()}
            </Text>
          </TouchableOpacity>

          <Text style={[styles.label, { color: theme.textSecondary }]}>Clinical Notes / Doctor Impressions</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary, minHeight: 68, textAlignVertical: 'top' }]}
            placeholder="Optional symptoms, fasting status, or physician remarks..."
            placeholderTextColor={theme.textSecondary}
            value={notes}
            onChangeText={setNotes}
            multiline
          />
        </View>

        {/* Native Date Picker */}
        {showDatePicker && Platform.OS !== 'web' && (
          <DateTimePicker
            value={new Date(collectionDateMs)}
            mode="date"
            display="default"
            maximumDate={new Date()}
            onChange={(event, selected) => {
              setShowDatePicker(Platform.OS === 'ios');
              if (selected) {
                setCollectionDateMs(selected.getTime());
                setDateNeedsReview(false);
              }
            }}
          />
        )}

        {/* Web Date Modal */}
        <Modal visible={showDatePicker && Platform.OS === 'web'} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
              <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>Collection Date (YYYY-MM-DD)</Text>
              <TextInput
                style={[styles.input, { borderColor: theme.border, color: theme.textPrimary, marginTop: 10 }]}
                value={dateTextInput}
                onChangeText={setDateTextInput}
                placeholder="YYYY-MM-DD"
              />
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <TouchableOpacity style={[styles.cancelModalBtn, { borderColor: theme.border }]} onPress={() => setShowDatePicker(false)}>
                  <Text style={{ color: theme.textSecondary, fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.runOcrBtn, { backgroundColor: theme.primary }]}
                  onPress={() => {
                    const parsed = Date.parse(dateTextInput);
                    if (!isNaN(parsed)) {
                      setCollectionDateMs(parsed);
                      setDateNeedsReview(false);
                      setShowDatePicker(false);
                    } else {
                      Alert.alert('Invalid Date', 'Please enter date as YYYY-MM-DD.');
                    }
                  }}
                >
                  <Text style={{ color: '#FFF', fontWeight: '800' }}>Apply Date</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {dateNeedsReview ? (
          <TouchableOpacity onPress={() => setDateNeedsReview(false)} accessibilityRole="button">
            <Text style={{ color: theme.warningOrange, paddingVertical: 8 }}>
              Collection date needs review. Confirm {new Date(collectionDateMs).toLocaleDateString()} or change it above.
            </Text>
          </TouchableOpacity>
        ) : null}
        {draftError ? <Text accessibilityLiveRegion="polite" style={{ color: theme.criticalRed, marginBottom: 12 }}>{draftError}</Text> : null}
        {!editingReport ? (
          <View style={{ flexDirection: 'row', gap: 20, paddingVertical: 10 }}>
            <TouchableOpacity onPress={() => setShowInbox(true)} accessibilityRole="button">
              <Text style={{ color: theme.primary, fontWeight: '700' }}>Scan Review Inbox</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleSaveDraft} disabled={draftBusy || isSaving} accessibilityRole="button">
              <Text style={{ color: theme.primary, fontWeight: '700' }}>{draftBusy ? 'Saving draft…' : 'Save for Later'}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        <View style={{ flexDirection: width >= 850 ? 'row' : 'column', gap: 12 }}>
          {reportSource && (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border, flex: width >= 850 ? 1 : undefined }]}>
              <TouchableOpacity onPress={() => setShowSource(value => !value)} accessibilityRole="button">
                <Text style={[styles.cardTitle, { color: theme.primary }]}>{showSource ? 'Hide Source' : 'Show Source'}</Text>
              </TouchableOpacity>
              {showSource && (
                <>
                  {reviewPreviewUri && <Image source={{ uri: reviewPreviewUri }} style={styles.reviewImage} resizeMode="contain" />}
                  {reportSource.filename?.toLowerCase().endsWith('.pdf') && (
                    <TouchableOpacity onPress={openOriginalPdf} accessibilityRole="button">
                      <Text style={{ color: theme.primary, marginBottom: 8 }}>Open original PDF</Text>
                    </TouchableOpacity>
                  )}
                  {reportSource.text ? (
                    <ScrollView style={{ maxHeight: 260 }} nestedScrollEnabled>
                      <Text selectable style={{ color: theme.textPrimary, lineHeight: 19 }}>{reportSource.text}</Text>
                    </ScrollView>
                  ) : <Text style={{ color: theme.textSecondary }}>No readable text was extracted.</Text>}
                </>
              )}
            </View>
          )}
        {/* Biomarkers Entry Card */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border, flex: width >= 850 && reportSource ? 2 : undefined }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={[styles.cardTitle, { color: theme.textPrimary, marginBottom: 0 }]}>
              Biomarkers ({enteredCount} entered)
            </Text>
            {parsedProvider && (
              <View style={{ backgroundColor: theme.container, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
                <Text style={{ fontSize: 10, fontWeight: '700', color: theme.primary }}>{parsedProvider}</Text>
              </View>
            )}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
            {CATEGORY_TABS.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={[
                    styles.catChip,
                    { borderColor: theme.border },
                    active && { backgroundColor: theme.primary, borderColor: theme.primary }
                  ]}
                  onPress={() => setActiveCategory(cat.id)}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#FFF' : theme.textPrimary }}>
                    {cat.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {visibleBiomarkers.map(bio => {
            const value = biomarkerValues[bio.id] || '';
            const fields = reviewFields[bio.id] || {};
            const needsReview = value && (!fields.reportedUnit || !fields.referenceRangeText);
            return (
              <View key={bio.id} style={{ borderBottomWidth: 1, borderColor: theme.border, paddingVertical: 8 }}>
                <View style={styles.biomarkerRow}>
                  <Text style={[styles.biomarkerLabel, { color: theme.textPrimary, flex: 1 }]}>{bio.name}</Text>
                  <TextInput
                    accessibilityLabel={bio.name + ' result'}
                    style={[styles.biomarkerInput, { borderColor: theme.border, color: theme.textPrimary }]}
                    placeholder="Result"
                    placeholderTextColor={theme.textSecondary}
                    value={value}
                    onChangeText={text => handleBiomarkerChange(bio.id, text)}
                    maxLength={160}
                  />
                </View>
                {Boolean(value) && (
                  <>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {(['reportedUnit', 'referenceRangeText'] as const).map(field => (
                        <TextInput
                          key={field}
                          accessibilityLabel={bio.name + (field === 'reportedUnit' ? ' lab unit' : ' lab reference range')}
                          style={[styles.input, { flex: 1, minWidth: 0, borderColor: theme.border, color: theme.textPrimary }]}
                          placeholder={field === 'reportedUnit' ? 'Unit as printed' : 'Lab range as printed'}
                          placeholderTextColor={theme.textSecondary}
                          value={fields[field] || ''}
                          onChangeText={text => {
                            setSourceReviewed(false);
                            setReviewFields(previous => ({
                              ...previous, [bio.id]: { ...previous[bio.id], [field]: text }
                            }));
                          }}
                          maxLength={160}
                        />
                      ))}
                    </View>
                    {needsReview ? (
                      <Text style={{ color: theme.warningOrange, fontSize: 12 }}>
                        {historicValues[bio.id] === value ? 'Original unit and range unavailable for this older result.' : 'Review missing unit or range against the source.'}
                      </Text>
                    ) : null}
                  </>
                )}
              </View>
            );
          })}
        </View>
        </View>

        {Boolean(reportSource?.fileBase64 || reportSource?.text) && (
          <TouchableOpacity
            accessibilityRole="checkbox"
            accessibilityState={{ checked: sourceReviewed }}
            onPress={() => { setSourceReviewed(value => !value); setDraftError(''); }}
            style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}
          >
            <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>
              {sourceReviewed ? '✓ ' : '○ '}I reviewed the readings, units, and ranges against the source
            </Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.saveReportLargeBtn, { backgroundColor: theme.primary, opacity: isSaving ? 0.6 : 1 }]}
          onPress={handleSaveReport}
          disabled={isSaving}
        >
          <Text style={styles.saveReportLargeText}>
            {isSaving ? 'Saving...' : editingReport ? 'Update Lab Report' : 'Save Lab Report to Vault'}
          </Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>

      <Modal transparent animationType="fade" visible={showInbox} onRequestClose={() => setShowInbox(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Scan Review Inbox</Text>
            <Text style={{ color: theme.textSecondary, marginBottom: 8 }}>Drafts are private and expire after 14 days.</Text>
            {draftError ? <Text style={{ color: theme.criticalRed }}>{draftError}</Text> : null}
            {draftBusy ? <ActivityIndicator color={theme.primary} /> : null}
            <ScrollView style={{ maxHeight: 320 }}>
              {drafts.map(draft => (
                <View key={draft.id} style={[styles.biomarkerRow, { borderColor: theme.border }]}>
                  <TouchableOpacity onPress={() => resumeDraft(draft.id)} disabled={draftBusy} style={{ flex: 1 }}>
                    <Text style={{ color: theme.primary, fontWeight: '700' }}>
                      {draft.title || draft.sourceFilename || 'Untitled report'}
                    </Text>
                    <Text style={{ color: theme.textSecondary }}>Updated {new Date(draft.updatedAt).toLocaleDateString()}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={async () => {
                      setDraftBusy(true);
                      try {
                        await reviewDraftApi.remove(draft.id);
                        setDrafts(items => items.filter(item => item.id !== draft.id));
                        if (draft.id === requestId) setSavedDraft(false);
                      } catch (error) {
                        setDraftError(error instanceof Error ? error.message : 'Unable to discard draft.');
                      } finally {
                        setDraftBusy(false);
                      }
                    }}
                    disabled={draftBusy}
                    accessibilityLabel={'Discard draft ' + (draft.title || 'untitled')}
                  >
                    <Text style={{ color: theme.criticalRed }}>Discard</Text>
                  </TouchableOpacity>
                </View>
              ))}
              {!draftBusy && drafts.length === 0 ? <Text style={{ color: theme.textSecondary }}>No saved drafts.</Text> : null}
            </ScrollView>
            <TouchableOpacity onPress={() => setShowInbox(false)} accessibilityRole="button" style={{ paddingTop: 12 }}>
              <Text style={{ color: theme.primary, fontWeight: '700' }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* OCR SCANNER MODAL */}
      <Modal
        visible={isOcrModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => { setIsOcrModalVisible(false); setPreviewUri(null); }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: theme.card, maxHeight: '95%' }]}>
            <ScrollView keyboardShouldPersistTaps="handled">
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>OCR & AI Report Scanner</Text>
              <TouchableOpacity onPress={() => setIsOcrModalVisible(false)}>
                <Text style={{ fontSize: 18, color: theme.textSecondary }}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={{ fontSize: 13, color: theme.textSecondary, marginBottom: 12 }}>
              Upload a lab report, paste its text, or try a preset.
            </Text>
            <MedicalUseNotice ai="scan" />

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              <TouchableOpacity
                style={[styles.presetBtn, { backgroundColor: '#EBF8FF', borderColor: '#3182CE' }]}
                onPress={() => handleRunOcrScan('apollo_lipid_vitamin')}
              >
                <Text style={{ fontSize: 12, color: '#2B6CB0', fontWeight: '700' }}>Apollo Preset</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.presetBtn, { backgroundColor: '#F0FFF4', borderColor: '#38A169' }]}
                onPress={() => handleRunOcrScan('metropolis_metabolic')}
              >
                <Text style={{ fontSize: 12, color: '#276749', fontWeight: '700' }}>Metropolis Preset</Text>
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={isScanning}
                style={[styles.actionBtn, { backgroundColor: theme.primary }]}
                onPress={() => handleUploadReport('image')}
              >
                <Text style={styles.uploadButtonText}>Upload Image</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={isScanning}
                style={[styles.actionBtn, { backgroundColor: theme.primary }]}
                onPress={() => handleUploadReport('pdf')}
              >
                <Text style={styles.uploadButtonText}>Upload PDF</Text>
              </TouchableOpacity>
            </View>
            <Text style={{ color: theme.textSecondary, fontSize: 12, marginBottom: 12 }}>
              Choose a PDF, PNG, or JPG up to 10 MiB.
            </Text>

            {Platform.OS !== 'web' && (
              <View style={{ flexDirection: 'row', marginBottom: 12 }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={isScanning}
                  style={[styles.actionBtn, { backgroundColor: theme.primary }]}
                  onPress={async () => {
                    try {
                      const perm = await ImagePicker.requestCameraPermissionsAsync();
                      if (!perm.granted) {
                        Alert.alert('Permission needed', 'Camera permission is required to take a photo.');
                        return;
                      }
                      const result = await ImagePicker.launchCameraAsync({ base64: true, quality: 0.7 });
                      if (!result.canceled && result.assets && result.assets.length > 0) {
                        const asset = result.assets[0];
                        setPreviewUri(asset.uri || null);
                        if (asset.base64) {
                          setIsScanning(true);
                          setOcrStatusMessage('Extracting text & parsing biomarkers...');
                          const parsed = await apiService.scanReportFile(asset.base64, 'camera_photo.jpg');
                          setIsScanning(false);
                          handleOcrParsed(parsed, { fileBase64: asset.base64, filename: 'camera_photo.jpg' }, asset.uri);
                        }
                      }
                    } catch (err) {
                      console.warn('Camera error:', err);
                      setIsScanning(false);
                      Alert.alert('Camera Error', 'Unable to capture photo.');
                    }
                  }}
                >
                  <Text style={{ color: '#FFF', fontWeight: '700' }}>Take Photo</Text>
                </TouchableOpacity>
              </View>
            )}

            {previewUri && (
              <Image
                source={{ uri: previewUri }}
                style={{ width: '100%', height: 140, borderRadius: 8, marginBottom: 8 }}
                resizeMode="cover"
              />
            )}

            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.textPrimary, marginBottom: 6 }}>
              Or Paste Report Text:
            </Text>
            <TextInput
              style={[styles.ocrTextArea, { borderColor: theme.border, color: theme.textPrimary }]}
              multiline
              numberOfLines={4}
              placeholder="e.g. Total Cholesterol: 220 mg/dL, HDL: 50 mg/dL, Vitamin D: 22 ng/mL..."
              placeholderTextColor="#A0AEC0"
              value={ocrText}
              onChangeText={setOcrText}
            />

            {isScanning && (
              <View style={styles.scanningBox}>
                <ActivityIndicator size="small" color={theme.primary} />
                <Text style={{ marginLeft: 8, fontSize: 12, color: theme.primary, fontWeight: '700' }}>
                  {ocrStatusMessage || 'Extracting biomarker metrics...'}
                </Text>
              </View>
            )}

            {ocrStatusMessage && !isScanning && (
              <Text accessibilityLiveRegion="polite" style={{ fontSize: 12, fontWeight: '700', color: theme.primary, marginTop: 8, textAlign: 'center' }}>
                {ocrStatusMessage}
              </Text>
            )}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity style={[styles.cancelModalBtn, { borderColor: theme.border }]} onPress={() => setIsOcrModalVisible(false)}>
                <Text style={{ color: theme.textSecondary, fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.runOcrBtn, { backgroundColor: theme.primary }]}
                onPress={() => handleRunOcrScan()}
                disabled={isScanning}
              >
                <Text style={{ color: '#FFF', fontWeight: '800' }}>Auto-Fill Form</Text>
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  reviewImage: { width: '100%', height: 180, marginBottom: 10 },
  container: { flex: 1 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingTop: Platform.OS === 'ios' ? 12 : 24, paddingBottom: 12, borderBottomWidth: 1 },
  screenTitle: { fontSize: 16, fontWeight: '800' },
  saveBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12 },
  saveBtnText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  scrollContent: { padding: 12 },
  scanBanner: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 12, marginBottom: 12 },
  scanTitle: { fontSize: 14, fontWeight: '800' },
  aiBadge: { backgroundColor: '#6B46C1', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginLeft: 6 },
  aiBadgeText: { color: '#FFF', fontSize: 10, fontWeight: '700' },
  card: { padding: 14, borderRadius: 12, borderWidth: 1, marginBottom: 12 },
  cardTitle: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 4, marginTop: 8 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  datePickerBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 10 },
  catChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, marginRight: 6 },
  biomarkerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 6 },
  biomarkerLabel: { fontSize: 13, fontWeight: '600' },
  biomarkerInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, width: 88, textAlign: 'center', fontSize: 13 },
  saveReportLargeBtn: { paddingVertical: 13, borderRadius: 10, alignItems: 'center', marginTop: 6 },
  saveReportLargeText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 14 },
  modalCard: { borderRadius: 14, padding: 16 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  modalTitle: { fontSize: 15, fontWeight: '800' },
  presetBtn: { paddingHorizontal: 8, paddingVertical: 8, borderRadius: 8, borderWidth: 1, flex: 1, alignItems: 'center' },
  actionBtn: { flex: 1, minHeight: 44, paddingHorizontal: 8, paddingVertical: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  uploadButtonText: { color: '#FFF', fontWeight: '700', textAlign: 'center' },
  ocrTextArea: { borderWidth: 1, borderRadius: 8, padding: 8, textAlignVertical: 'top', fontSize: 13, minHeight: 80 },
  scanningBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  cancelModalBtn: { flex: 1, paddingVertical: 10, borderWidth: 1, borderRadius: 8, alignItems: 'center' },
  runOcrBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center' }
});
