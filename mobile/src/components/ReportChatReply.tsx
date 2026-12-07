import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { chatReplyReportApi } from '../services/api';
import { useAppTheme } from '../theme/useAppTheme';
import type { ChatReplyReportReason } from '../types';

const reasons: { value: ChatReplyReportReason; label: string }[] = [
  { value: 'incorrect', label: 'Incorrect' },
  { value: 'unsafe', label: 'Unsafe' },
  { value: 'offensive', label: 'Offensive' },
  { value: 'other', label: 'Other' }
];

export function ReportChatReply({ reply, receipt }: { reply: string; receipt: string }) {
  const { theme } = useAppTheme();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ChatReplyReportReason>();
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  async function report() {
    if (!reason || status !== 'idle') return;
    setStatus('sending');
    setError('');
    try {
      await chatReplyReportApi.submit(receipt, reply.slice(0, 16000), reason);
      setStatus('sent');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not send the report.');
      setStatus('idle');
    }
  }

  if (status === 'sent') return <Text accessibilityLiveRegion="polite" style={{ color: theme.textSecondary }}>Reply reported.</Text>;
  return (
    <View style={styles.root}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open, disabled: status === 'sending' }}
        disabled={status === 'sending'} onPress={() => { setOpen(value => !value); setError(''); }} style={styles.button}>
        <Text style={{ color: theme.primary, fontWeight: '700' }}>{open ? 'Cancel report' : 'Report this reply'}</Text>
      </Pressable>
      {open && <>
        <Text style={{ color: theme.textSecondary, fontSize: 12, lineHeight: 17 }}>
          This sends the selected reply to MediVault for review. The reply may contain health information.
        </Text>
        <View style={styles.buttons}>
          {reasons.map(item => (
            <Pressable key={item.value} accessibilityRole="radio" accessibilityState={{ checked: reason === item.value }}
              disabled={status === 'sending'} onPress={() => setReason(item.value)}
              style={[styles.button, styles.reason, { borderColor: reason === item.value ? theme.primary : theme.border }]}>
              <Text style={{ color: theme.textPrimary }}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable accessibilityRole="button" disabled={!reason || status === 'sending'} onPress={() => { void report(); }}
          style={[styles.button, { opacity: reason ? 1 : 0.5 }]}>
          <Text style={{ color: theme.primary, fontWeight: '700' }}>{status === 'sending' ? 'Sending…' : 'Send report'}</Text>
        </Pressable>
        {!!error && <Text accessibilityRole="alert" style={{ color: theme.criticalRed }}>{error}</Text>}
      </>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginTop: 7, gap: 5 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  button: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  reason: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 8 }
});
