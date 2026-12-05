import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useCurrentVault, useMediVaultStore } from './src/store/useMediVaultStore';
import { useAppTheme } from './src/theme/useAppTheme';
import { AuthScreen } from './src/screens/AuthScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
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

export default function App() {
  const { profile, currentScreen, fetchInitialData, refreshVaults, switchVault, activeVaultId, setScreen } = useMediVaultStore();
  const vault = useCurrentVault();
  const { theme, isDark } = useAppTheme();

  const [sessionLoaded, setSessionLoaded] = useState(false);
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
        {profile.isLoggedIn && currentScreen !== 'login' && currentScreen !== 'care_access' && currentScreen !== 'recovery' && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Switch vault or manage family access"
            onPress={() => setScreen('vault_access')} style={[styles.vaultBar, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <Text style={{ color: theme.primary, fontWeight: '700' }}>{vault?.name || 'Personal Vault'} · Switch vault</Text>
          </TouchableOpacity>
        )}
        <View key={profile.id + ':' + (activeVaultId || 'personal') + ':' + (vault?.role || 'owner')} style={{ flex: 1 }}>
          {renderScreen()}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  vaultBar: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderBottomWidth: 1 },
  container: {
    flex: 1
  }
});
