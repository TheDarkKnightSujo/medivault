import { MedicalUseNotice } from '../components/MedicalUseNotice';
import { ReportChatReply } from '../components/ReportChatReply';
import { describeMeasurement } from '../utils/measurementDisplay';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Switch,
  Text, TextInput, TouchableOpacity, View
} from 'react-native';
import { careApi, CareRequestError } from '../services/api';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import type { ChatAskResponse, ClinicianGrant, ClinicianGrants, ClinicianScope, LabReport } from '../types';

type Section = 'outgoing' | 'incoming';
type ChatTurn = { question: string; response: ChatAskResponse };

const grantStatus = {
  pending: 'Invitation pending',
  active: 'Active',
  expired: 'Invitation expired',
  declined: 'Invitation declined',
  revoked: 'Access revoked'
};

function patientLabel(grant: ClinicianGrant) {
  return grant.patientName || grant.patientEmail || 'Shared vault';
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unable to connect. Try again.';
}

function Action({ label, onPress, disabled, selected, destructive }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  destructive?: boolean;
}) {
  const { theme } = useAppTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      onPress={onPress}
      disabled={disabled}
      style={[styles.action, {
        borderColor: selected ? theme.primary : theme.border,
        backgroundColor: selected ? theme.container : theme.card,
        opacity: disabled ? 0.6 : 1
      }]}
    >
      <Text style={[styles.actionLabel, { color: destructive ? theme.criticalRed : theme.primary }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function shareLabel(grant: ClinicianGrant) {
  const scope = grant.scope === 'reports' ? (grant.reportIds?.length || 0) + ' selected reports'
    : grant.scope === 'dates' ? grant.dateFrom + ' to ' + grant.dateTo
    : 'All reports';
  return scope + (grant.includeFuture ? ' · Future matching reports included' : ' · Existing reports only');
}

function inclusiveEndDate(value: string) {
  if (!value.trim()) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Enter the access end date as YYYY-MM-DD.');
  const day = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== value) {
    throw new Error('Enter a valid access end date.');
  }
  return new Date(day + 86400000).toISOString();
}

export function CareAccessScreen() {
  const { theme } = useAppTheme();
  const setScreen = useMediVaultStore(state => state.setScreen);
  const reports = useMediVaultStore(state => state.reports);
  const vault = useCurrentVault();
  const canShare = !vault || vault.permissions.includes('share');
  const requestedIncoming = useMediVaultStore(state => state.openIncomingCare);
  const [section, setSection] = useState<Section>(requestedIncoming || !canShare ? 'incoming' : 'outgoing');
  const scroll = useRef<ScrollView>(null);
  const [editing, setEditing] = useState<ClinicianGrant>();
  const [scope, setScope] = useState<ClinicianScope['scope']>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [accessEnd, setAccessEnd] = useState('');
  const [includeFuture, setIncludeFuture] = useState(false);
  const [grants, setGrants] = useState<ClinicianGrants>({ outgoing: [], incoming: [] });
  const [opened, setOpened] = useState<ClinicianGrant>();
  const [email, setEmail] = useState('');
  const [allowChat, setAllowChat] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setGrants(await careApi.list());
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await refresh();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (requestedIncoming) setSection('incoming'); }, [requestedIncoming]);
  const pendingCount = grants.incoming.filter(grant => grant.status === 'pending').length;

  async function change(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage('');
    try {
      await action();
      setMessage(success);
      await refresh();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const closeSharedVault = useCallback((messageText = '') => {
    setOpened(undefined);
    setSection('incoming');
    setMessage(messageText);
    if (messageText) load();
  }, [load]);

  function confirmRevoke(grant: ClinicianGrant) {
    const description = grant.clinicianEmail + ' will lose access to your shared reports and chat.';
    const revoke = () => change(() => careApi.revoke(grant.id), 'Access revoked.');
    if (Platform.OS === 'web') {
      if (window.confirm(description)) revoke();
    } else {
      Alert.alert('Revoke access?', description, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Revoke', style: 'destructive', onPress: revoke }
      ]);
    }
  }

  function startEdit(grant?: ClinicianGrant) {
    setEditing(grant);
    setScope(grant?.scope || 'all');
    setSelectedIds(grant?.reportIds?.filter(id => reports.some(report => report.id === id)) || []);
    setDateFrom(grant?.dateFrom || '');
    setDateTo(grant?.dateTo || '');
    setAccessEnd(grant?.accessEndsAt ? new Date(Date.parse(grant.accessEndsAt) - 1).toISOString().slice(0, 10) : '');
    setIncludeFuture(Boolean(grant?.includeFuture));
    setAllowChat(Boolean(grant?.allowChat));
    scroll.current?.scrollTo({ y: 0, animated: true });
  }

  async function saveScope() {
    const settings: ClinicianScope = {
      scope, reportIds: selectedIds, dateFrom, dateTo, includeFuture,
      accessEndsAt: inclusiveEndDate(accessEnd.trim())
    };
    if (editing) await careApi.setPermissions(editing.id, allowChat, settings);
    else await careApi.invite(email, allowChat, settings);
    setEmail('');
    startEdit();
  }

  if (opened) {
    return <SharedVault key={opened.id} grant={opened} onBack={closeSharedVault} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { borderColor: theme.border }]}>
        <Action label="Back to sharing" onPress={() => setScreen('sharing')} />
        <Text style={[styles.heading, { color: theme.textPrimary }]}>Clinician Access</Text>
      </View>
      <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={{ color: theme.textSecondary }}>Current vault: {vault?.name || 'Personal Vault'}</Text>
        <View style={styles.actions}>
          {canShare && <Action label="Share My Vault" selected={section === 'outgoing'} onPress={() => setSection('outgoing')} />}
          <Action label={'Shared With Me' + (pendingCount ? ' (' + pendingCount + ' pending)' : '')}
            selected={section === 'incoming'} onPress={() => { setSection('incoming'); void load(); }} />
          <Action label="Refresh" disabled={loading || busy} onPress={() => { setMessage(''); load(); }} />
        </View>

        {section === 'outgoing' && pendingCount > 0 && (
          <Action label="View incoming invitations" onPress={() => setSection('incoming')} />
        )}

        {canShare && section === 'outgoing' && (
          <View style={[styles.card, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <Text style={[styles.title, { color: theme.textPrimary }]}>{editing ? "Edit " + editing.clinicianEmail : "Invite a clinician"}</Text>
            <Text style={{ color: theme.textSecondary }}>
              They’ll see the invitation when they sign in to MediVault with this email.
              Choose which read-only reports the clinician can access.
            </Text>
            {!editing && (            <TextInput
              accessibilityLabel="Clinician email address"
              placeholder="Clinician email address"
              placeholderTextColor={theme.textSecondary}
              style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={255}
            />
            )}
            <View style={styles.actions}>
              <Action label="All Reports" selected={scope === 'all'} onPress={() => setScope('all')} />
              <Action label="Selected Reports" selected={scope === 'reports'} onPress={() => setScope('reports')} />
              <Action label="Date Range" selected={scope === 'dates'} onPress={() => setScope('dates')} />
            </View>
            {scope === 'reports' && (
              <View style={styles.actions}>
                {reports.map(report => (
                  <Action key={report.id} label={report.title + ' · ' + new Date(report.dateCollectedEpochMs).toLocaleDateString()}
                    selected={selectedIds.includes(report.id)}
                    onPress={() => setSelectedIds(ids => ids.includes(report.id) ? ids.filter(id => id !== report.id) : [...ids, report.id])} />
                ))}
                {reports.length === 0 && <Text style={{ color: theme.textSecondary }}>No reports to select.</Text>}
              </View>
            )}
            {scope === 'dates' && (
              <View style={styles.actions}>
                <TextInput accessibilityLabel="First collection date" value={dateFrom} onChangeText={setDateFrom}
                  placeholder="First date YYYY-MM-DD" placeholderTextColor={theme.textSecondary}
                  style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]} />
                <TextInput accessibilityLabel="Last collection date" value={dateTo} onChangeText={setDateTo}
                  placeholder="Last date YYYY-MM-DD" placeholderTextColor={theme.textSecondary}
                  style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]} />
              </View>
            )}
            {scope !== 'reports' && (
              <View style={styles.permission}>
                <Text style={[styles.permissionText, { color: theme.textPrimary }]}>Include future matching reports</Text>
                <Switch accessibilityLabel="Include future matching reports" value={includeFuture} onValueChange={setIncludeFuture} />
              </View>
            )}
            <TextInput accessibilityLabel="Access end date in UTC" value={accessEnd} onChangeText={setAccessEnd}
              placeholder="Access ends YYYY-MM-DD (optional, UTC)" placeholderTextColor={theme.textSecondary}
              style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]} />
            <View style={styles.permission}>
              <View style={styles.permissionText}>
                <Text style={[styles.label, { color: theme.textPrimary }]}>Allow report chat</Text>
                <Text style={{ color: theme.textSecondary }}>
                  Chat can use your report results, notes, and extracted document text.
                </Text>
              </View>
              <Switch accessibilityLabel="Allow report chat" value={allowChat} onValueChange={setAllowChat} />
            </View>
            <View style={styles.actions}>
              <Action label={editing ? 'Save Permissions' : 'Create Invitation'}
                disabled={busy || (!editing && !email.trim()) || (scope === 'reports' && !selectedIds.length)}
                onPress={() => change(saveScope, editing ? 'Permissions updated.' : 'Invitation created.')} />
              {editing && <Action label="Cancel Edit" onPress={() => startEdit()} />}
            </View>
          </View>
        )}

        {message ? <Text accessibilityLiveRegion="polite" style={{ color: theme.textPrimary }}>{message}</Text> : null}
        {(loading || busy) && <ActivityIndicator color={theme.primary} />}
        {!loading && grants[section].length === 0 && (
          <Text style={{ color: theme.textSecondary }}>
            {section === 'outgoing' ? 'No clinician invitations yet.' : 'No invitations or shared vaults yet.'}
          </Text>
        )}
        {grants[section].map(grant => (
          <View key={grant.id} style={[styles.card, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              {section === 'outgoing' ? grant.clinicianEmail : patientLabel(grant)}
            </Text>
            {section === 'incoming' && grant.patientName && grant.patientEmail && (
              <Text style={{ color: theme.textSecondary }}>{grant.patientEmail}</Text>
            )}
            <Text style={{ color: theme.textSecondary }}>
              {grantStatus[grant.status]} · {grant.allowChat ? 'Reports and chat' : 'Read-only reports'}
            </Text>
            <Text style={{ color: theme.textSecondary }}>{shareLabel(grant)}</Text>
            {grant.accessEndsAt && (
              <Text style={{ color: theme.textSecondary }}>Access ends {new Date(grant.accessEndsAt).toLocaleString()}</Text>
            )}
            {grant.status === 'pending' && (
              <Text style={{ color: theme.textSecondary }}>
                Expires {new Date(grant.expiresAt).toLocaleDateString()}
              </Text>
            )}
            {section === 'outgoing' && (grant.status === 'active' || grant.status === 'pending') && (
              <View style={styles.actions}>
                <Action label="Edit Permissions" disabled={busy} onPress={() => startEdit(grant)} />
                <Action label="Revoke" disabled={busy} destructive onPress={() => confirmRevoke(grant)} />
              </View>
            )}
            {section === 'incoming' && grant.status === 'pending' && (
              <View style={styles.actions}>
                <Action label="Accept" disabled={busy} onPress={() => change(() => careApi.respond(grant.id, true), 'Invitation accepted.')} />
                <Action label="Decline" disabled={busy} onPress={() => change(() => careApi.respond(grant.id, false), 'Invitation declined.')} />
              </View>
            )}
            {section === 'incoming' && grant.status === 'active' && (
              <Action label="Open Shared Vault" onPress={() => setOpened(grant)} />
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function SharedVault({ grant, onBack }: { grant: ClinicianGrant; onBack: (message?: string) => void }) {
  const { theme } = useAppTheme();
  const [permission, setPermission] = useState(grant);
  const permissionRevision = useRef(grant.revision);
  const [reports, setReports] = useState<LabReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string>();
  const [showChat, setShowChat] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const selectedReport = reports.find(report => report.id === selectedReportId);

  const checkError = useCallback((error: unknown) => {
    if (error instanceof CareRequestError && [401, 404].includes(error.status)) {
      onBack('This vault is no longer available.');
    } else {
      setMessage(errorMessage(error));
    }
  }, [onBack]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      setReports((await careApi.getReports(grant.id)).reports);
      setMessage('');
    } catch (error) {
      checkError(error);
    } finally {
      setLoading(false);
    }
  }, [grant.id, checkError]);

  useEffect(() => {
    loadReports();
    let disposed = false;
    const checkPermission = async () => {
      try {
        const current = await careApi.getGrant(grant.id);
        if (disposed) return;
        if (current.revision !== permissionRevision.current) {
          permissionRevision.current = current.revision;
          setReports([]);
          setSelectedReportId(undefined);
          setTurns([]);
          setShowChat(false);
          loadReports();
        }
        setPermission(current);
        if (!current.allowChat) {
          setTurns([]);
          setShowChat(false);
        }
      } catch (error) {
        if (disposed) return;
        if (error instanceof CareRequestError && [401, 404].includes(error.status)) {
          checkError(error);
        } else {
          onBack('Could not verify access to this shared vault. Reopen it to try again.');
        }
      }
    };
    checkPermission();
    const timer = setInterval(checkPermission, 10000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [grant.id, loadReports, checkError, onBack]);

  function openReport(id: string) {
    if (!reports.some(report => report.id === id)) loadReports();
    setSelectedReportId(id);
    setShowChat(false);
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { borderColor: theme.border, flexDirection: 'column', alignItems: 'flex-start' }]}>
        <Action label="Back to Clinician Access" onPress={() => onBack()} />
        <Text style={[styles.heading, { color: theme.textPrimary }]}>{patientLabel(grant)}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.actions}>
          <Action label="Reports" selected={!showChat} onPress={() => { setShowChat(false); setSelectedReportId(undefined); }} />
          {permission.allowChat && <Action label="Report Chat" selected={showChat} onPress={() => setShowChat(true)} />}
          <Action label="Refresh Reports" disabled={loading} onPress={loadReports} />
        </View>
        {message ? <Text accessibilityLiveRegion="polite" style={{ color: theme.textPrimary }}>{message}</Text> : null}
        {showChat && permission.allowChat ? (
          <SharedReportChat
            grantId={grant.id}
            turns={turns}
            onAnswer={turn => setTurns(previous => [...previous, turn])}
            onOpenReport={openReport}
          />
        ) : selectedReport ? (
          <View style={[styles.card, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <MedicalUseNotice />
            <Action label="Back to shared reports" onPress={() => setSelectedReportId(undefined)} />
            <Text style={[styles.title, { color: theme.textPrimary }]}>{selectedReport.title}</Text>
            <Text style={{ color: theme.textSecondary }}>
              {selectedReport.labName} · {new Date(selectedReport.dateCollectedEpochMs).toLocaleDateString()}
            </Text>
            {selectedReport.notes ? <Text style={{ color: theme.textPrimary }}>{selectedReport.notes}</Text> : null}
            {selectedReport.measurements.map(measurement => (
              <View key={measurement.id} style={[styles.measurement, { borderColor: theme.border }]}>
                <Text style={[styles.label, { color: theme.textPrimary }]}>{measurement.biomarkerName}</Text>
                <Text style={{ color: theme.textPrimary }}>{describeMeasurement(measurement)}</Text>
                <Text style={{ color: theme.textSecondary }}>{measurement.statusLabel}</Text>
              </View>
            ))}
            {selectedReport.measurements.length === 0 && <Text style={{ color: theme.textSecondary }}>No numeric measurements.</Text>}
          </View>
        ) : loading ? (
          <ActivityIndicator color={theme.primary} />
        ) : reports.length === 0 ? (
          <Text style={{ color: theme.textSecondary }}>No shared reports yet.</Text>
        ) : reports.map(report => (
          <TouchableOpacity
            accessibilityRole="button"
            key={report.id}
            style={[styles.card, { borderColor: theme.border, backgroundColor: theme.card }]}
            onPress={() => openReport(report.id)}
          >
            <Text style={[styles.title, { color: theme.textPrimary }]}>{report.title}</Text>
            <Text style={{ color: theme.textSecondary }}>
              {report.labName} · {new Date(report.dateCollectedEpochMs).toLocaleDateString()}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

function SharedReportChat({ grantId, turns, onAnswer, onOpenReport }: {
  grantId: string;
  turns: ChatTurn[];
  onAnswer: (turn: ChatTurn) => void;
  onOpenReport: (id: string) => void;
}) {
  const { theme } = useAppTheme();
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');


  async function send() {
    const query = question.trim();
    if (!query || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await careApi.ask(grantId, query);
      onAnswer({ question: query, response });
      setQuestion('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.chat}>
      <MedicalUseNotice ai="chat" />
      {turns.map(({ question: asked, response }, index) => (
        <View key={index} style={[styles.card, { borderColor: theme.border, backgroundColor: theme.card }]}>
          <Text style={[styles.title, { color: theme.textPrimary }]}>{asked}</Text>
          <Text selectable style={[styles.answer, { color: theme.textPrimary }]}>{response.answer}</Text>
          {response.replyReceipt && <ReportChatReply reply={response.answer} receipt={response.replyReceipt} />}
          {response.citations.map((citation, citationIndex) => (
            <Action key={citation.reportId + citationIndex} label={citation.reportTitle} onPress={() => onOpenReport(citation.reportId)} />
          ))}
        </View>
      ))}
      {error ? <Text accessibilityLiveRegion="polite" style={{ color: theme.criticalRed }}>{error}</Text> : null}
      <TextInput
        accessibilityLabel="Question about the shared reports"
        placeholder="Ask about these reports"
        placeholderTextColor={theme.textSecondary}
        value={question}
        onChangeText={setQuestion}
        editable={!busy}
        multiline
        maxLength={2000}
        style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]}
      />
      <Action label={busy ? 'Waiting for Answer' : 'Ask'} onPress={send} disabled={busy || !question.trim()} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderBottomWidth: 1 },
  heading: { fontSize: 20, fontWeight: '800' },
  content: { padding: 16, paddingBottom: 40, gap: 14, width: '100%', maxWidth: 720, alignSelf: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  actionLabel: { fontWeight: '700', fontSize: 14 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 9 },
  title: { fontWeight: '800', fontSize: 16 },
  input: { borderWidth: 1, borderRadius: 8, padding: 12, minHeight: 44, fontSize: 15 },
  permission: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  permissionText: { flex: 1 },
  label: { fontWeight: '700' },
  measurement: { borderTopWidth: 1, paddingTop: 8, gap: 3 },
  chat: { gap: 12 },
  answer: { fontSize: 15, lineHeight: 22 }
});
