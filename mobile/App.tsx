import React, { useCallback, useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useCurrentVault, useMediVaultStore } from './src/store/useMediVaultStore';
import { useAppTheme } from './src/theme/useAppTheme';
import { AuthScreen } from './src/screens/AuthScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { WorkspaceMenu } from './src/screens/WorkspaceMenu';
import type { ScreenName } from './src/store/useMediVaultStore';
import { AccountRecoveryScreen } from './src/screens/AccountRecoveryScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { AddReportScreen } from './src/screens/AddReportScreen';
import { useReminderLifecycle } from './src/hooks/useReminderLifecycle';
import { RemindersScreen } from './src/screens/RemindersScreen';
import { ReportComparisonScreen } from './src/screens/ReportComparisonScreen';
import { ReportDetailScreen } from './src/screens/ReportDetailScreen';
import { AnalyticsDashboard } from './src/screens/AnalyticsDashboard';
import { VaultAccessScreen } from './src/screens/VaultAccessScreen';
import { CareAccessScreen } from './src/screens/CareAccessScreen';
import { DoctorExportScreen } from './src/screens/DoctorExportScreen';
import { MedicalChatScreen } from './src/screens/MedicalChatScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { notificationApi } from './src/services/api';
import type { NotificationInbox } from './src/services/api';

const navigation: { label: string; screen: ScreenName; children: ScreenName[] }[] = [
  { label: 'Overview', screen: 'dashboard', children: ['chat', 'trends'] },
  { label: 'Reports', screen: 'reports', children: ['add_report', 'scan_review', 'report_detail', 'report_comparison', 'doctor_export'] },
  { label: 'Sharing', screen: 'sharing', children: ['care_access', 'vault_access'] },
  { label: 'More', screen: 'more', children: ['reminders', 'recovery', 'profile', 'notifications'] }
];

export default function App() {
  const { profile, currentScreen, fetchInitialData, refreshVaults, switchVault, activeVaultId, setScreen } = useMediVaultStore();
  const vault = useCurrentVault();
  const { theme, isDark } = useAppTheme();

  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [noticeState, setNoticeState] = useState<{ session: string | undefined; inbox: NotificationInbox } | null>(null);
  const token = profile.sessionToken;
  const refreshNotifications = useCallback(async () => {
    const inbox = await notificationApi.list();
    const current = useMediVaultStore.getState().profile;
    if (current.isLoggedIn && current.sessionToken === token) setNoticeState({ session: token, inbox });
  }, [token]);
  const inbox = profile.isLoggedIn && noticeState?.session === token ? noticeState?.inbox ?? null : null;
  const unread = inbox ? inbox.items.filter(item => item.unread).length + inbox.clinicianInvitations + inbox.familyInvitations : 0;

  useEffect(() => {
    if (!profile.isLoggedIn || !sessionLoaded) return;
    const refresh = () => { void refreshNotifications().catch(() => {}); };
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => clearInterval(timer);
  }, [profile.isLoggedIn, sessionLoaded, currentScreen, refreshNotifications]);
  useReminderLifecycle(sessionLoaded);

  useEffect(() => {
    fetchInitialData().finally(() => setSessionLoaded(true));
  }, [fetchInitialData]);

  useEffect(() => {
    if (!profile.isLoggedIn) return;
    refreshVaults().catch(() => {});
    const timer = setInterval(() => {
      refreshVaults().catch(() => {
        if (useMediVaultStore.getState().activeVaultId === activeVaultId) switchVault(null);
      });
    }, 10000);
    return () => clearInterval(timer);
  }, [profile.id, profile.isLoggedIn, activeVaultId, refreshVaults, switchVault]);

  const renderScreen = () => {
    if (!profile.isLoggedIn || currentScreen === 'login') {
      return <AuthScreen />;
    }

    switch (currentScreen) {
      case 'dashboard':
        return <DashboardScreen />;
      case 'reports':
        return <DashboardScreen key="reports" mode="reports" />;
      case 'sharing':
      case 'more':
        return <WorkspaceMenu kind={currentScreen} />;
      case 'profile':
        return <ProfileScreen />;
      case 'recovery':
        return <AccountRecoveryScreen />;
      case 'scan_review':
        return <AddReportScreen key="scan_review" startWithInbox />;
      case 'add_report':
        return <AddReportScreen />;
      case 'reminders':
        return <RemindersScreen />;
      case 'report_comparison':
        return <ReportComparisonScreen />;
      case 'report_detail':
        return <ReportDetailScreen />;
      case 'trends':
        return <AnalyticsDashboard />;
      case 'vault_access':
        return <VaultAccessScreen />;
      case 'care_access':
        return <CareAccessScreen key={profile.id} />;
      case 'doctor_export':
        return <DoctorExportScreen />;
      case 'notifications':
        return <NotificationsScreen inbox={inbox} refresh={refreshNotifications} />;
      case 'chat':
        return <MedicalChatScreen />;
      default:
        return <DashboardScreen />;
    }
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        {profile.isLoggedIn && currentScreen !== 'login' && (
          <View style={[styles.chrome, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <View style={styles.header}>
              <View style={styles.brandGroup}>
                <Pressable accessibilityRole="button" accessibilityLabel="MediVault overview" onPress={() => setScreen('dashboard')}>
                  <Text style={[styles.wordmark, { color: theme.primaryDark }]}>
                    Medi<Text style={{ color: theme.criticalRed }}>Vault</Text>
                  </Text>
                </Pressable>
                {currentScreen !== 'care_access' && (
                  <Pressable accessibilityRole="button" accessibilityLabel="Switch vault" onPress={() => setScreen('vault_access')}
                    style={styles.vaultAction}>
                    <Text numberOfLines={1} style={{ color: theme.primary, fontSize: 12, fontWeight: '600' }}>
                      {vault?.name || 'Personal Vault'} ▾
                    </Text>
                  </Pressable>
                )}
              </View>
              <View style={styles.headerActions}>
                <Pressable accessibilityRole="button"
                  accessibilityLabel={'Inbox' + (unread ? ', ' + unread + ' unread or pending' : '')}
                  onPress={() => setScreen('notifications')} style={styles.topAction}>
                  <Text style={[styles.link, { color: theme.primary }]}>Inbox{unread ? ' (' + unread + ')' : ''}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Emergency contact"
                  onPress={() => {
                    const phone = (profile.emergencyContact || '').replace(/[^+0-9]/g, '');
                    if (!phone) return setScreen('profile');
                    void Linking.openURL('tel:' + phone).catch(() => setScreen('profile'));
                  }} style={styles.topAction}>
                  <Text style={[styles.link, { color: theme.criticalRed }]}>SOS</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
        <View key={profile.id + ':' + (activeVaultId || 'personal') + ':' + (vault?.role || 'owner')} style={{ flex: 1 }}>
          {renderScreen()}
        </View>
        {profile.isLoggedIn && currentScreen !== 'login' && (
          <View style={[styles.navigation, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <View style={styles.tabRow}>
              {navigation.map(tab => {
                const selected = currentScreen === tab.screen || tab.children.includes(currentScreen);
                return (
                  <Pressable key={tab.screen} accessibilityRole="tab" accessibilityState={{ selected }}
                    onPress={() => setScreen(tab.screen)} style={styles.tab}>
                    <View style={[styles.tabFill, selected && { backgroundColor: theme.container }]}>
                      <Text style={[styles.tabLabel, { color: selected ? theme.primary : theme.textSecondary }]}>{tab.label}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  chrome: { borderBottomWidth: 1 },
  header: { minHeight: 54, maxWidth: 820, width: '100%', alignSelf: 'center', paddingHorizontal: 20,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  brandGroup: { flex: 1, minWidth: 0, paddingTop: 5, paddingBottom: 3 },
  vaultAction: { alignSelf: 'flex-start', maxWidth: '100%', minHeight: 28, justifyContent: 'center' },
  wordmark: { fontSize: 23, fontWeight: '800', letterSpacing: -0.8 },
  headerActions: { flexDirection: 'row', gap: 14 },
  topAction: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: 14, fontWeight: '700' },
  navigation: { borderTopWidth: 1 },
  tabRow: { width: '100%', maxWidth: 820, alignSelf: 'center', flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 4 },
  tab: { flex: 1, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  tabFill: { alignItems: 'center', justifyContent: 'center', borderRadius: 8, paddingHorizontal: 7, minHeight: 35, width: '92%' },
  tabLabel: { fontSize: 13, fontWeight: '700' },
  container: {
    flex: 1
  }
});
