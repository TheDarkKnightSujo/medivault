import React from 'react';
import { Alert, Linking, Text, TouchableOpacity } from 'react-native';
import { useAppTheme } from '../theme/useAppTheme';

export function PrivacyPolicyLink() {
  const { theme } = useAppTheme();
  const url = process.env.EXPO_PUBLIC_PRIVACY_URL;
  if (!url?.startsWith('https://')) return null;
  return (
    <TouchableOpacity accessibilityRole="link" onPress={() => {
      void Linking.openURL(url).catch(() => Alert.alert('Privacy policy unavailable', 'Try opening the link again.'));
    }} style={{ paddingVertical: 10, alignItems: 'center' }}>
      <Text style={{ color: theme.primary, fontWeight: '700' }}>Privacy policy</Text>
    </TouchableOpacity>
  );
}
