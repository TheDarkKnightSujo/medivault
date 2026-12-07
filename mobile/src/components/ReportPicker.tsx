import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAppTheme } from '../theme/useAppTheme';
import type { ReportLabel } from '../types';
import { collectionDate } from '../utils/reportComparison';

interface Props {
  title: string;
  reports: ReportLabel[];
  selectedIds: string[];
  limit: number;
  onConfirm(ids: string[]): void;
  onClose(): void;
}

export function ReportPicker({ title, reports, selectedIds, limit, onConfirm, onClose }: Props) {
  const { theme } = useAppTheme();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(selectedIds);
  const search = query.trim().toLowerCase();
  const data = reports.filter(report => [report.title, report.labName, collectionDate(report)]
    .some(value => (value || '').toLowerCase().includes(search)));

  function toggle(id: string) {
    if (limit === 1) return onConfirm([id]);
    setSelected(current => current.includes(id) ? current.filter(value => value !== id) :
      current.length < limit ? [...current, id] : current);
  }

  return (
    <View style={[styles.frame, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={10}>
            <Text style={{ color: theme.primary, fontWeight: '700' }}>Cancel</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>{title}</Text>
        </View>
        <TextInput accessibilityLabel="Search reports" placeholder="Search by report, lab, or date"
          placeholderTextColor={theme.textSecondary} value={query} onChangeText={setQuery}
          style={[styles.search, { color: theme.textPrimary, backgroundColor: theme.card, borderColor: theme.border }]} />
        <View style={styles.list}>
          {!data.length && <Text style={{ color: theme.textSecondary }}>
            {reports.length ? 'No reports match.' : 'No other saved reports are available in this vault.'}
          </Text>}
          {data.map(item => {
            const checked = selected.includes(item.id);
            const disabled = limit > 1 && selected.length >= limit && !checked;
            return (
              <Pressable key={item.id} accessibilityRole={limit === 1 ? 'radio' : 'checkbox'} accessibilityState={{ checked, disabled }}
                onPress={() => toggle(item.id)} disabled={disabled}
                style={[styles.row, { borderColor: checked ? theme.primary : theme.border,
                  backgroundColor: checked ? theme.container : theme.card, opacity: disabled ? 0.55 : 1 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: theme.textPrimary }]}>{item.title}</Text>
                  <Text style={{ color: theme.textSecondary }}>{item.labName} · {collectionDate(item)}</Text>
                </View>
                <Text style={{ color: theme.primary, fontWeight: '700' }}>{checked ? 'Selected' : 'Select'}</Text>
              </Pressable>
            );
          })}
        </View>
        {limit > 1 && <Pressable accessibilityRole="button"
          style={[styles.done, { backgroundColor: theme.primary }]} onPress={() => onConfirm(selected)}>
          <Text style={styles.doneText}>Use {selected.length} selected reports</Text>
        </Pressable>}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderWidth: 1, borderRadius: 10, padding: 16 },
  header: { gap: 12, marginBottom: 12 },
  title: { fontSize: 22, fontWeight: '800' },
  search: { borderWidth: 1, borderRadius: 8, minHeight: 44, padding: 10, marginBottom: 12 },
  list: { gap: 8, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 8, padding: 12 },
  name: { fontSize: 15, fontWeight: '700', marginBottom: 3 },
  done: { minHeight: 46, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  doneText: { color: '#FFF', fontWeight: '700' }
});
