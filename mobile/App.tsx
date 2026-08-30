import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, StyleSheet, View } from 'react-native';
import { useMediVaultStore } from './src/store/useMediVaultStore';
import { AuthScreen } from './src/screens/AuthScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { AddReportScreen } from './src/screens/AddReportScreen';
import { TrendAnalyticsScreen } from './src/screens/TrendAnalyticsScreen';
import { DoctorExportScreen } from './src/screens/DoctorExportScreen';
import { lightTheme, darkTheme } from './src/theme/colors';

export default function App() {
  const { profile, currentScreen } = useMediVaultStore();
  const theme = profile.themeMode === 'DARK' ? darkTheme : lightTheme;

  const renderScreen = () => {
    if (!profile.isLoggedIn || currentScreen === 'login') {
      return <AuthScreen />;
    }

    switch (currentScreen) {
      case 'dashboard':
        return <DashboardScreen />;
      case 'profile':
        return <ProfileScreen />;
      case 'add_report':
        return <AddReportScreen />;
      case 'trends':
        return <TrendAnalyticsScreen />;
      case 'doctor_export':
        return <DoctorExportScreen />;
      default:
        return <DashboardScreen />;
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar style={profile.themeMode === 'DARK' ? 'light' : 'dark'} />
      <View style={{ flex: 1 }}>
        {renderScreen()}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1
  }
});
