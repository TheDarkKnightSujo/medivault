import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';

export function WorkspaceMenu({ kind }: { kind: 'sharing' | 'more' }) {
  const { theme } = useAppTheme();
  const { setScreen, openClinicianInvitations, openReminders } = useMediVaultStore();
  const entries = kind === 'sharing' ? [
    { title: 'Clinician access', detail: 'Manage read-only access to reports.', open: () => setScreen('care_access') },
    { title: 'Shared with me', detail: 'Accept invitations and reopen shared reports.', open: openClinicianInvitations },
    { title: 'Family vaults', detail: 'Switch vaults, invite caregivers, or manage roles.', open: () => setScreen('vault_access') }
  ] : [
    { title: 'Follow-up reminders', detail: 'Schedule a test, upload, or appointment reminder.', open: () => openReminders() },
    { title: 'Backup and account data', detail: 'Back up to Drive, restore reports, or manage account data.', open: () => setScreen('recovery') },
    { title: 'Profile and settings', detail: 'Update your profile, emergency contact, or appearance.', open: () => setScreen('profile') }
  ];

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>
        {kind === 'sharing' ? 'Sharing' : 'More'}
      </Text>
      <View style={[styles.list, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {entries.map((entry, index) => (
          <Pressable key={entry.title} accessibilityRole="button" onPress={entry.open}
            style={[styles.row, { borderColor: theme.border, borderTopWidth: index ? 1 : 0 }]}>
            <View style={styles.text}>
              <Text style={[styles.label, { color: theme.textPrimary }]}>{entry.title}</Text>
              <Text style={[styles.detail, { color: theme.textSecondary }]}>{entry.detail}</Text>
            </View>
            <Text style={{ color: theme.primary, fontSize: 22 }} accessibilityElementsHidden>›</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 800, alignSelf: 'center', padding: 20, gap: 16 },
  title: { fontSize: 31, fontWeight: '800', letterSpacing: -0.8 },
  list: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  row: { minHeight: 70, padding: 15, gap: 12, flexDirection: 'row', alignItems: 'center' },
  text: { flex: 1, gap: 4 },
  label: { fontSize: 16, fontWeight: '700' },
  detail: { fontSize: 13, lineHeight: 18 }
});
