import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { vaultApi } from '../services/api';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import type { VaultAuditEvent, VaultInvitation, VaultMember } from '../types';

const actionLabels: Record<string, string> = {
  'vault.create': 'Vault created',
  'member.invite': 'Family invitation sent',
  'member.accept': 'Family invitation accepted',
  'member.decline': 'Family invitation declined',
  'member.revoke': 'Family access removed',
  'ownership.invite': 'Ownership transfer invited',
  'ownership.accept': 'Ownership transferred',
  'ownership.decline': 'Ownership transfer declined',
  'invitation.revoke': 'Family invitation revoked',
  'clinician.invite': 'Clinician invitation sent',
  'clinician.accept': 'Clinician invitation accepted',
  'clinician.decline': 'Clinician invitation declined',
  'clinician.permissions': 'Clinician permissions changed',
  'clinician.revoke': 'Clinician access revoked',
  'clinician.read': 'Shared reports requested',
  'clinician.chat': 'Shared report chat requested',
  'report.read': 'Vault reports requested',
  'report.detail': 'Report opened',
  'report.download': 'Original report requested',
  'report.export': 'Report export requested',
  'report.create': 'Report added',
  'report.edit': 'Report edited',
  'report.delete': 'Report deleted',
  'report.trends': 'Report trends requested',
  'report.reindex': 'Report indexing requested',
  'report.chat': 'Report chat requested',
  'backup.export': 'Backup exported',
  'backup.restore': 'Backup restored'
};

function Button({ label, onPress, disabled, danger }: {
  label: string; onPress: () => void; disabled?: boolean; danger?: boolean;
}) {
  const { theme } = useAppTheme();
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={[styles.button, { borderColor: theme.border, opacity: disabled ? 0.5 : 1 }]}>
      <Text style={{ color: danger ? theme.criticalRed : theme.primary, fontWeight: '700' }}>{label}</Text>
    </TouchableOpacity>
  );
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Unable to complete the request.';
}

export function VaultAccessScreen() {
  const { theme } = useAppTheme();
  const { vaults, refreshVaults, switchVault, setScreen, profile } = useMediVaultStore();
  const active = useCurrentVault();
  const [invitations, setInvitations] = useState<VaultInvitation[]>([]);
  const [members, setMembers] = useState<VaultMember[]>([]);
  const [events, setEvents] = useState<VaultAuditEvent[]>([]);
  const [nextEvent, setNextEvent] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [name, setName] = useState('');
  const [recipient, setRecipient] = useState('');
  const [role, setRole] = useState<'manager' | 'caregiver'>('caregiver');
  const [deleteName, setDeleteName] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const canManage = active?.kind === 'family' && active.role === 'owner';

  const refresh = useCallback(async () => {
    const [updated, invites] = await Promise.all([refreshVaults(), vaultApi.invitations()]);
    setInvitations(invites);
    const current = updated.find(item => item.id === active?.id);
    setMembers(current?.kind === 'family' && current.role === 'owner' ? await vaultApi.members(current.id) : []);
  }, [active?.id, refreshVaults]);

  useEffect(() => {
    let open = true;
    refresh().catch(error => { if (open) setNotice(message(error)); });
    return () => { open = false; };
  }, [refresh]);

  async function run(operation: () => Promise<unknown>, success: string) {
    setBusy(true);
    setNotice('');
    try {
      await operation();
      setNotice(success);
      await refresh();
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }

  const confirm = (title: string, description: string, accept: () => void) => {
    if (Platform.OS === 'web') {
      if (window.confirm(description)) accept();
    } else {
      Alert.alert(title, description, [
        { text: 'Cancel', style: 'cancel' }, { text: 'Confirm', style: 'destructive', onPress: accept }
      ]);
    }
  };

  async function loadHistory(before?: string) {
    if (!active) return;
    setBusy(true);
    setNotice('');
    try {
      const page = await vaultApi.history(active.id, before);
      setEvents(current => before ? [...current, ...page.events] : page.events);
      setNextEvent(page.next);
      setShowHistory(true);
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }

  const input = [styles.input, { color: theme.textPrimary, borderColor: theme.border }];
  const card = [styles.card, { backgroundColor: theme.card, borderColor: theme.border }];
  const label = { color: theme.textPrimary, fontWeight: '800' as const, fontSize: 17 };
  const text = { color: theme.textSecondary };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={[styles.header, { borderColor: theme.border }]}>
        <Button label="Back to sharing" onPress={() => setScreen('sharing')} />
        <Text style={label}>Vaults and Family Access</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {notice ? <Text accessibilityLiveRegion="polite" style={{ color: theme.textPrimary }}>{notice}</Text> : null}
        {busy && <ActivityIndicator color={theme.primary} />}
        <View style={card}>
          <Text style={label}>Your vaults</Text>
          {vaults.map(vault => (
            <View key={vault.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>{vault.name}</Text>
                <Text style={text}>{vault.role}</Text>
              </View>
              <Button
                label={active?.id === vault.id ? 'Active vault' : 'Switch to vault'}
                disabled={busy || active?.id === vault.id}
                onPress={() => switchVault(vault.id === profile.id ? null : vault.id)}
              />
            </View>
          ))}
          <TextInput value={name} onChangeText={setName} maxLength={120} accessibilityLabel="Family vault name"
            placeholder="Family vault name" placeholderTextColor={theme.textSecondary} style={input} />
          <Button label="Create Family Vault" disabled={!name.trim() || busy} onPress={() => run(async () => {
            const created = await vaultApi.create(name.trim());
            await refreshVaults();
            await switchVault(created.id);
          }, 'Family vault created.')} />
        </View>

        {invitations.some(item => !item.outgoing) && (
          <View style={card}>
            <Text style={label}>Invitations for you</Text>
            {invitations.filter(item => !item.outgoing).map(item => (
              <View key={item.id} style={{ gap: 6 }}>
                <Text style={{ color: theme.textPrimary }}>{item.vaultName} · {item.role === 'owner' ? 'Ownership transfer' : item.role}</Text>
                {item.role === 'owner' && <Text style={text}>Accepting makes you responsible for sharing and managing this vault.</Text>}
                <View style={styles.actions}>
                  <Button label="Accept" disabled={busy} onPress={() => run(() => vaultApi.respond(item.id, true), 'Invitation accepted.')} />
                  <Button label="Decline" disabled={busy} onPress={() => run(() => vaultApi.respond(item.id, false), 'Invitation declined.')} />
                </View>
              </View>
            ))}
          </View>
        )}

        {canManage && active && (
          <>
            <View style={card}>
              <Text style={label}>Manage {active.name}</Text>
              <Text style={text}>Caregivers can view reports and upload new ones. Managers can also edit, share, export, and use report chat.</Text>
              <TextInput value={recipient} onChangeText={setRecipient} keyboardType="email-address" autoCapitalize="none"
                autoCorrect={false} maxLength={255} accessibilityLabel="Family member email"
                placeholder="Family member email" placeholderTextColor={theme.textSecondary} style={input} />
              <View style={styles.actions}>
                <Button label={role === 'caregiver' ? 'Caregiver selected' : 'Caregiver'} onPress={() => setRole('caregiver')} />
                <Button label={role === 'manager' ? 'Manager selected' : 'Manager'} onPress={() => setRole('manager')} />
                <Button label="Send Invitation" disabled={busy || !recipient.trim()} onPress={() => run(async () => {
                  await vaultApi.invite(active.id, recipient.trim(), role);
                  setRecipient('');
                }, 'Invitation created. The recipient can accept it in MediVault.')} />
              </View>
              {invitations.filter(item => item.outgoing && item.vaultId === active.id).map(item => (
                <View key={item.id} style={styles.row}>
                  <Text style={[text, { flex: 1 }]}>{item.email} · {item.role === 'owner' ? 'Transfer pending' : 'Invitation pending'}</Text>
                  <Button label="Cancel Invitation" disabled={busy}
                    onPress={() => run(() => vaultApi.revokeInvite(active.id, item.id), 'Invitation cancelled.')} />
                </View>
              ))}
              {members.map(member => (
                <View key={member.id} style={{ gap: 6 }}>
                  <Text style={{ color: theme.textPrimary }}>{member.name || member.email} · {member.role}</Text>
                  {member.role !== 'owner' && (
                    <View style={styles.actions}>
                      <Button label="Remove Access" danger disabled={busy} onPress={() => confirm('Remove access?',
                        'This member will lose access to this family vault.',
                        () => run(() => vaultApi.revokeMember(active.id, member.id), 'Member access removed.'))} />
                      {member.role === 'manager' && (
                        <Button label="Offer Ownership" disabled={busy} onPress={() => confirm('Transfer ownership?',
                          'If this manager accepts, they become the owner and you become a manager.',
                          () => run(() => vaultApi.invite(active.id, member.email, 'owner'), 'Ownership transfer invitation created.'))} />
                      )}
                    </View>
                  )}
                </View>
              ))}
            </View>

            <View style={card}>
              <Text style={label}>Delete family vault</Text>
              <Text style={text}>This permanently deletes the reports, drafts, and sharing permissions in this vault. Type its full name to confirm.</Text>
              <TextInput value={deleteName} onChangeText={setDeleteName} accessibilityLabel="Confirm family vault name"
                style={input} placeholder={active.name} placeholderTextColor={theme.textSecondary} />
              <Button label="Delete Family Vault" danger disabled={busy || deleteName !== active.name} onPress={() =>
                confirm('Delete family vault?', 'Permanently delete "' + active.name + '" and its records?', () => run(async () => {
                  await vaultApi.deleteVault(active.id, deleteName);
                  await refreshVaults();
                }, 'Family vault deleted.'))} />
            </View>
          </>
        )}

        {active?.permissions.includes('audit') && (
          <View style={card}>
            <Text style={label}>Access History</Text>
            <Button label={showHistory ? 'Refresh History' : 'Show History'} disabled={busy} onPress={() => loadHistory()} />
            {showHistory && events.length === 0 && <Text style={text}>No access events yet.</Text>}
            {showHistory && events.map(event => (
              <View key={event.id} style={[styles.history, { borderColor: theme.border }]}>
                <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>
                  {actionLabels[event.action] || event.action}{event.outcome === 'denied' ? ' · Denied' : ''}
                </Text>
                <Text style={text}>
                  {event.actorName || event.actorEmail || 'Former account'} · {new Date(event.createdAt).toLocaleString()}
                </Text>
              </View>
            ))}
            {nextEvent && <Button label="Load Older Events" disabled={busy} onPress={() => loadHistory(nextEvent)} />}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderBottomWidth: 1 },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: 16, paddingBottom: 40, gap: 14 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  button: { minHeight: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, alignSelf: 'flex-start', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { minHeight: 44, padding: 10, borderWidth: 1, borderRadius: 8 },
  history: { borderTopWidth: 1, paddingTop: 8, gap: 4 }
});
