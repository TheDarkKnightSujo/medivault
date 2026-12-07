import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { notificationApi } from '../services/api';
import type { NotificationInbox } from '../services/api';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';

export function NotificationsScreen({ inbox, refresh }: { inbox: NotificationInbox | null; refresh(): Promise<void> }) {
  const { theme } = useAppTheme();
  const { setScreen, openClinicianInvitations } = useMediVaultStore();
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try { await refresh(); }
    catch { setError('Could not load notifications. Try refreshing.'); }
  }

  function row(title: string, body: string, onPress: () => void, key = title) {
    return (
      <Pressable accessibilityRole="button" key={key} onPress={onPress}
        style={[styles.row, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={{ color: theme.primary, fontWeight: '700' }}>{title}</Text>
        <Text style={{ color: theme.textSecondary }}>{body}</Text>
      </Pressable>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Pressable accessibilityRole="button" onPress={() => setScreen('dashboard')}>
        <Text style={{ color: theme.primary, fontWeight: '700' }}>← Back to vault</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.heading, { color: theme.textPrimary }]}>Notifications</Text>
      <Pressable accessibilityRole="button" onPress={() => { void load(); }}>
        <Text style={{ color: theme.primary }}>Refresh</Text>
      </Pressable>
      {!!error && <Text accessibilityRole="alert" style={{ color: theme.criticalRed }}>{error}</Text>}
      {inbox && inbox.clinicianInvitations > 0 && row('Clinician invitations', inbox.clinicianInvitations + ' waiting for your response', openClinicianInvitations)}
      {inbox && inbox.familyInvitations > 0 && row('Vault invitations', inbox.familyInvitations + ' waiting for your response', () => setScreen('vault_access'))}
      {!inbox && !error && <Text style={{ color: theme.textSecondary }}>Loading notifications…</Text>}
      {inbox && !inbox.items.length && !inbox.clinicianInvitations && !inbox.familyInvitations &&
        <Text style={{ color: theme.textSecondary }}>You have no notifications yet.</Text>}
      {inbox?.items.map(item => row(item.title + (item.unread ? ' · Unread' : ''), item.body, () => {
        void (async () => {
          try {
            const sessionToken = useMediVaultStore.getState().profile.sessionToken;
            if (item.unread) await notificationApi.markRead(item.id);
            if (sessionToken !== useMediVaultStore.getState().profile.sessionToken) return;
            void refresh().catch(() => {});
            if (item.kind === 'chat_reply') setScreen('chat');
            else if (item.kind.startsWith('family_')) setScreen('vault_access');
            else if (item.kind === 'clinician_accepted') setScreen('care_access');
            else openClinicianInvitations();
          } catch {
            setError('Could not open this notification. Try again.');
          }
        })();
      }, item.id))}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  content: { width: '100%', alignSelf: 'center', maxWidth: 740, padding: 16, gap: 12 },
  heading: { fontSize: 25, fontWeight: '800' },
  row: { borderWidth: 1, borderRadius: 10, padding: 12, minHeight: 44, gap: 5 }
});
