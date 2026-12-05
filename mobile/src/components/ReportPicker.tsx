import React, { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
    .some(value => value.toLowerCase().includes(search)));

  function toggle(id: string) {
    if (limit === 1) return setSelected([id]);
    setSelected(current => current.includes(id) ? current.filter(value => value !== id) :
      current.length < limit ? [...current, id] : current);
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.frame, { backgroundColor: theme.background }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={10}>
            <Text style={{ color: theme.primary, fontWeight: '700' }}>Cancel</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>{title}</Text>
        </View>
        <TextInput accessibilityLabel="Search reports" placeholder="Search by report, lab, or date"
          placeholderTextColor={theme.textSecondary} value={query} onChangeText={setQuery}
          style={[styles.search, { color: theme.textPrimary, backgroundColor: theme.card, borderColor: theme.border }]} />
        <FlatList keyboardShouldPersistTaps="handled" data={data} keyExtractor={report => report.id}
          contentContainerStyle={styles.list} extraData={selected}
          ListEmptyComponent={<Text style={{ color: theme.textSecondary }}>No reports match.</Text>}
          renderItem={({ item }) => {
            const checked = selected.includes(item.id);
            const disabled = limit > 1 && selected.length >= limit && !checked;
            return (
              <Pressable accessibilityRole={limit === 1 ? 'radio' : 'checkbox'} accessibilityState={{ checked, disabled }}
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
          }} />
        <Pressable accessibilityRole="button" disabled={limit === 1 && selected.length === 0}
          style={[styles.done, { backgroundColor: theme.primary, opacity: limit === 1 && selected.length === 0 ? 0.5 : 1 }]}
          onPress={() => onConfirm(selected)}>
          <Text style={styles.doneText}>{limit === 1 ? 'Use report' : 'Use ' + selected.length + ' selected reports'}</Text>
        </Pressable>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, padding: 16 },
  header: { gap: 12, marginBottom: 12 },
  title: { fontSize: 22, fontWeight: '800' },
  search: { borderWidth: 1, borderRadius: 8, minHeight: 44, padding: 10, marginBottom: 12 },
  list: { gap: 8, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 8, padding: 12 },
  name: { fontSize: 15, fontWeight: '700', marginBottom: 3 },
  done: { minHeight: 46, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  doneText: { color: '#FFF', fontWeight: '700' }
});
