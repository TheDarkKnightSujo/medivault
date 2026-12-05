import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../theme/useAppTheme';
import type { AppointmentPacketSnapshot } from '../types';
import type { PacketSections } from '../utils/pdfExport';
import { describeMeasurement, describeReferenceRange } from '../utils/measurementDisplay';
import { collectionDate, compareReports, comparisonLabRange, comparisonReading } from '../utils/reportComparison';

export function AppointmentPacketPreview({ packet, sections }: {
  packet: AppointmentPacketSnapshot;
  sections: PacketSections;
}) {
  const { theme } = useAppTheme();
  const [expanded, setExpanded] = useState<string | null>(null);
  const detailStyle = { color: theme.textSecondary, lineHeight: 20 };
  const titleStyle = { color: theme.textPrimary, fontWeight: '700' as const };
  const selected = new Map(packet.reports.map(report => [report.id, report]));
  const profile = packet.profile;
  const reports = packet.reports.filter(report => sections.readings || (sections.reportNotes && report.notes));

  function item(key: string, label: string, context: string, children: () => React.ReactNode) {
    const open = expanded === key;
    return (
      <View key={key} style={[styles.item, { borderColor: theme.border }]}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setExpanded(open ? null : key)}
          style={styles.summary}>
          <View style={styles.label}>
            <Text style={titleStyle}>{label}</Text>
            <Text style={detailStyle}>{context}</Text>
          </View>
          <Text style={{ color: theme.primary }}>{open ? 'Hide' : 'View'}</Text>
        </Pressable>
        {open && children()}
      </View>
    );
  }

  return (
    <View style={styles.preview}>
      <Text accessibilityRole="header" style={[styles.heading, titleStyle]}>Packet preview</Text>
      <Text style={detailStyle}>{packet.vaultName} · {reports.length} report section(s) · {packet.comparisons.length} comparison(s)</Text>
      {profile && item('profile', 'Patient profile', profile.name || 'Personal vault', () => <>
        <Text style={detailStyle}>{profile.email || 'Email unavailable'}</Text>
        <Text style={detailStyle}>{profile.age ? profile.age + ' years' : 'Age unavailable'} · {profile.isMale ? 'Male' : 'Female'}</Text>
        <Text style={detailStyle}>Blood group {profile.bloodGroup || 'unavailable'}</Text>
        <Text style={detailStyle}>
          Height {profile.heightCm ? profile.heightCm + ' cm' : 'unavailable'} · Weight {profile.weightKg ? profile.weightKg + ' kg' : 'unavailable'}
        </Text>
        <Text style={detailStyle}>Emergency contact {profile.emergencyContact || 'unavailable'}</Text>
        {!!profile.medicalNotes && <Text style={detailStyle}>{profile.medicalNotes}</Text>}
      </>)}
      {!!sections.questions.trim() && item('questions', 'Questions and appointment notes', 'Your notes', () =>
        <Text style={detailStyle}>{sections.questions.trim()}</Text>)}
      {packet.comparisons.map(([first, second]) => {
        const a = selected.get(first);
        const b = selected.get(second);
        if (!a || !b) return null;
        const { earlier, later, rows, earlierLabel, laterLabel } = compareReports(a, b);
        return item(first + ':' + second, earlier.title + ' / ' + later.title,
          collectionDate(earlier) + ' – ' + collectionDate(later), () => rows.length ? rows.map(row => (
            <View key={row.id} style={[styles.line, { borderColor: theme.border }]}>
              <Text style={titleStyle}>{row.name} · {row.change}</Text>
              <Text style={detailStyle}>{earlierLabel} · {comparisonReading(row.earlier)}{row.earlier ? ' · ' + comparisonLabRange(row.earlier) : ''}</Text>
              <Text style={detailStyle}>{laterLabel} · {comparisonReading(row.later)}{row.later ? ' · ' + comparisonLabRange(row.later) : ''}</Text>
              {row.rangeChange && <Text style={detailStyle}>{row.rangeChange}</Text>}
            </View>
          )) : <Text style={detailStyle}>No readings saved in these reports.</Text>);
      })}
      {reports.map(report => item(report.id, report.title, report.labName + ' · ' + collectionDate(report), () => <>
        {sections.reportNotes && !!report.notes && <Text style={detailStyle}>{report.notes}</Text>}
        {sections.readings && (report.measurements.length ? report.measurements.map(reading => (
          <View key={reading.id} style={[styles.line, { borderColor: theme.border }]}>
            <Text style={titleStyle}>{reading.biomarkerName} · {describeMeasurement(reading) || 'Unavailable'}</Text>
            <Text style={detailStyle}>{[describeReferenceRange(reading), reading.statusLabel].filter(Boolean).join(' · ')}</Text>
          </View>
        )) : <Text style={detailStyle}>No readings saved.</Text>)}
      </>))}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { gap: 8 },
  heading: { fontSize: 20 },
  item: { borderWidth: 1, borderRadius: 8, padding: 10, gap: 6 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  label: { flex: 1, gap: 4 },
  line: { borderTopWidth: 1, paddingTop: 6, gap: 3 }
});
