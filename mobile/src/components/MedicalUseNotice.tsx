import React from 'react';
import { Text, View } from 'react-native';
import { useAppTheme } from '../theme/useAppTheme';
import { PrivacyPolicyLink } from './PrivacyPolicyLink';

export function MedicalUseNotice({ ai }: { ai?: 'chat' | 'scan' } = {}) {
  const { theme } = useAppTheme();
  const copy = { fontSize: 12, lineHeight: 18, color: theme.textSecondary };
  return (
    <View style={{ backgroundColor: theme.container, borderColor: theme.border, borderWidth: 1,
      borderRadius: 8, padding: 10, marginBottom: 12, gap: 5 }}>
      <Text style={[copy, { color: theme.textPrimary, fontWeight: '700' }]}>Medical use</Text>
      <Text style={copy}>
        MediVault is not a medical device and does not diagnose, treat, cure, or prevent any medical condition.
        Consult a qualified healthcare professional for medical advice, diagnosis, or treatment.
      </Text>
      {ai && <>
        <Text style={copy}>
          {ai === 'chat'
            ? 'When you ask a question, MediVault may send it and relevant report excerpts to its AI providers. Check the reply against your original report.'
            : 'When you scan a report, MediVault may send extracted text or the document itself to its AI providers. Review the extracted readings before saving.'}
        </Text>
        <PrivacyPolicyLink />
      </>}
    </View>
  );
}
