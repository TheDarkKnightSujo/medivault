import React, { useState } from 'react';
import { StyleSheet, Text, View, ScrollView, TouchableOpacity } from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { lightTheme, darkTheme } from '../theme/colors';

const AVAILABLE_BIOMARKERS = [
  { id: 'chol_total', name: 'Total Cholesterol', unit: 'mg/dL', target: '125 - 200' },
  { id: 'hdl', name: 'HDL Cholesterol', unit: 'mg/dL', target: '40 - 60' },
  { id: 'vitamin_d', name: 'Vitamin D 25-OH', unit: 'ng/mL', target: '30 - 100' },
  { id: 'glucose_fasting', name: 'Fasting Blood Sugar', unit: 'mg/dL', target: '70 - 99' }
];

export const TrendAnalyticsScreen: React.FC = () => {
  const { profile, selectedBiomarkerId, selectBiomarkerForTrend, setScreen } = useMediVaultStore();
  const theme = profile.themeMode === 'DARK' ? darkTheme : lightTheme;

  const currentBio = AVAILABLE_BIOMARKERS.find(b => b.id === selectedBiomarkerId) || AVAILABLE_BIOMARKERS[0];

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => setScreen('dashboard')}>
          <Text style={{ fontSize: 18, color: theme.primary }}>← Back</Text>
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>Biomarker Trajectory Trends</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Biomarker Chips Selector */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
          {AVAILABLE_BIOMARKERS.map((b) => (
            <TouchableOpacity
              key={b.id}
              style={[
                styles.chip,
                { borderColor: theme.border },
                selectedBiomarkerId === b.id && { backgroundColor: theme.primary, borderColor: theme.primary }
              ]}
              onPress={() => selectBiomarkerForTrend(b.id)}
            >
              <Text
                style={[
                  styles.chipText,
                  selectedBiomarkerId === b.id ? { color: '#FFF' } : { color: theme.textPrimary }
                ]}
              >
                {b.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Selected Biomarker Overview */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>{currentBio.name}</Text>
          <Text style={{ fontSize: 13, color: theme.textSecondary }}>Standard Target: {currentBio.target} {currentBio.unit}</Text>

          {/* Interactive Trajectory Graph Representation */}
          <View style={[styles.chartContainer, { backgroundColor: theme.container }]}>
            <View style={styles.chartShadedBand}>
              <Text style={{ fontSize: 10, color: theme.optimalGreen, fontWeight: '700', alignSelf: 'flex-end', paddingRight: 6 }}>
                Normal Range Band ({currentBio.target})
              </Text>
            </View>

            <View style={styles.plotPointsRow}>
              <View style={styles.plotPointBox}>
                <View style={[styles.dot, { backgroundColor: theme.primary }]} />
                <Text style={[styles.dotLabel, { color: theme.textPrimary }]}>195</Text>
                <Text style={{ fontSize: 10, color: theme.textSecondary }}>15 Jan</Text>
              </View>

              <View style={styles.plotPointBox}>
                <View style={[styles.dot, { backgroundColor: theme.warningOrange }]} />
                <Text style={[styles.dotLabel, { color: theme.warningOrange }]}>210</Text>
                <Text style={{ fontSize: 10, color: theme.textSecondary }}>20 Aug</Text>
              </View>
            </View>
          </View>

          <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 10 }}>
            💡 <Text style={{ fontWeight: '700' }}>Clinical Note:</Text> Total Cholesterol is currently slightly elevated above target (200 mg/dL). Consider lifestyle modifications and re-check in 90 days.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 44,
    paddingBottom: 14,
    borderBottomWidth: 1
  },
  screenTitle: {
    fontSize: 18,
    fontWeight: '800'
  },
  scrollContent: {
    padding: 16
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    marginRight: 8
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700'
  },
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800'
  },
  chartContainer: {
    height: 180,
    borderRadius: 12,
    marginTop: 14,
    justifyContent: 'center',
    paddingHorizontal: 20,
    overflow: 'hidden'
  },
  chartShadedBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 40,
    height: 90,
    backgroundColor: '#388E3C15',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#388E3C40'
  },
  plotPointsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center'
  },
  plotPointBox: {
    alignItems: 'center'
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginBottom: 4
  },
  dotLabel: {
    fontWeight: '800',
    fontSize: 14
  }
});
