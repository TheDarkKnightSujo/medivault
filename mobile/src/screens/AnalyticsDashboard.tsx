import { MedicalUseNotice } from '../components/MedicalUseNotice';
import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
  Platform
} from 'react-native';
import { LineChart } from 'react-native-gifted-charts';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import { TimeframeFilter, BiomarkerTrendPoint } from '../types';
import {
  BIOMARKER_CATALOG,
  CATEGORY_TABS,
  BiomarkerCatalogItem,
  normalizeFrontendBiomarkerId
} from '../constants/biomarkers';

export { BIOMARKER_CATALOG };
export type { BiomarkerCatalogItem };

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const TIMEFRAMES: Array<{ id: TimeframeFilter; label: string }> = [
  { id: '6M', label: '6 Months' },
  { id: '1Y', label: '1 Year' },
  { id: '2Y', label: '2 Years' },
  { id: 'ALL', label: 'All Time' }
];

export const AnalyticsDashboard: React.FC = () => {
  const {
    selectedBiomarkerId,
    selectBiomarkerForTrend,
    trendData,
    isLoadingTrends,
    selectedTimeframe,
    setTimeframe,
    fetchTrends,
    setScreen,
    openAppointmentPacket
  } = useMediVaultStore();

  const { theme } = useAppTheme();
  const vault = useCurrentVault();
  const canExport = !vault || vault.permissions.includes('export');

  // Active category filter
  const [activeCategory, setActiveCategory] = useState<string>('ALL');

  // Currently inspected data point on chart
  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);

  // Active selected biomarker object
  const currentBiomarker = useMemo(() => {
    const canonical = selectedBiomarkerId ? normalizeFrontendBiomarkerId(selectedBiomarkerId) : '';
    return (
      BIOMARKER_CATALOG.find((b) => b.id === canonical) ||
      BIOMARKER_CATALOG[0]
    );
  }, [selectedBiomarkerId]);

  // Initial trend fetch on mount or when biomarker changes
  useEffect(() => {
    if (!selectedBiomarkerId) {
      selectBiomarkerForTrend('chol_total');
    } else {
      fetchTrends(selectedBiomarkerId, selectedTimeframe);
    }
  }, [selectedBiomarkerId]);

  // Filtered biomarkers for category chips
  const filteredBiomarkers = useMemo(() => {
    if (activeCategory === 'ALL') return BIOMARKER_CATALOG;
    return BIOMARKER_CATALOG.filter((b) => b.category === activeCategory);
  }, [activeCategory]);

  // Active trend points from store cache
  const activePoints: BiomarkerTrendPoint[] = useMemo(() => {
    return trendData[currentBiomarker.id] || [];
  }, [trendData, currentBiomarker.id]);

  const firstPoint = activePoints[0];
  const seriesUnit = firstPoint?.unit || currentBiomarker.unit;
  const sharedRange = firstPoint?.referenceRangeSource && activePoints.every(point =>
    point.referenceRangeSource === firstPoint.referenceRangeSource
    && point.minNormal === firstPoint.minNormal && point.maxNormal === firstPoint.maxNormal
  );
  const rangeMin = sharedRange ? firstPoint.minNormal : null;
  const rangeMax = sharedRange ? firstPoint.maxNormal : null;
  const rangeTitle = sharedRange && (rangeMin !== null || rangeMax !== null)
    ? firstPoint.referenceRangeSource === 'catalog' ? 'Catalog reference' : 'Lab reference'
    : activePoints.some(point => point.referenceRangeSource === 'lab') ? 'Reference varies by report' : 'No confirmed lab range';
  const rangeText = rangeMin !== null && rangeMax !== null ? rangeMin + '–' + rangeMax
    : rangeMin !== null ? 'Min ' + rangeMin : rangeMax !== null ? 'Max ' + rangeMax : '';

  // Format date helper
  const formatDateLabel = (epochMs: number) => {
    const d = new Date(epochMs);
    const month = d.toLocaleString('default', { month: 'short' });
    const yearShort = String(d.getFullYear()).slice(-2);
    return `${month} '${yearShort}`;
  };

  const formatFullDate = (epochMs: number) => {
    const d = new Date(epochMs);
    return d.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  // Trajectory analytics calculations
  const trajectoryAnalytics = useMemo(() => {
    if (activePoints.length === 0) return null;

    const values = activePoints.map((p) => p.value);
    const latestPoint = activePoints[activePoints.length - 1];
    const previousPoint = activePoints.length > 1 ? activePoints[activePoints.length - 2] : null;

    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const avgVal = values.reduce((sum, v) => sum + v, 0) / values.length;

    let deltaVal = 0;
    let deltaPercent = 0;
    let deltaDirection: 'UP' | 'DOWN' | 'FLAT' = 'FLAT';

    if (previousPoint) {
      deltaVal = Number((latestPoint.value - previousPoint.value).toFixed(1));
      deltaPercent = previousPoint.value > 0 ? Number(((deltaVal / previousPoint.value) * 100).toFixed(1)) : 0;
      if (deltaVal > 0) deltaDirection = 'UP';
      else if (deltaVal < 0) deltaDirection = 'DOWN';
    }

    return {
      latestPoint,
      previousPoint,
      minVal,
      maxVal,
      avgVal: Number(avgVal.toFixed(1)),
      deltaVal,
      deltaPercent,
      deltaDirection
    };
  }, [activePoints]);

  // Format data for gifted-charts LineChart
  const chartConfig = useMemo(() => {
    if (activePoints.length === 0) return null;

    const points = activePoints;
    const values = points.map((p) => p.value);
    const minVal = Math.min(...values, rangeMin ?? Infinity);
    const maxVal = Math.max(...values, rangeMax ?? -Infinity);

    // Padding for Y-axis bounds
    const rangeSpan = Math.max(10, maxVal - minVal);
    const chartMaxY = Math.ceil(maxVal + rangeSpan * 0.25);
    const chartMinY = Math.max(0, Math.floor(minVal - rangeSpan * 0.25));

    const lineData = points.map((pt, idx) => {
      const isSelected = selectedPointIndex === idx;
      let dotColor = pt.status === 'OPTIMAL' ? theme.optimalGreen : theme.textSecondary;
      if (pt.status === 'LOW' || pt.status === 'ELEVATED') {
        dotColor = theme.warningOrange;
      } else if (pt.status === 'CRITICAL_LOW' || pt.status === 'CRITICAL_HIGH') {
        dotColor = theme.criticalRed;
      }

      return {
        value: pt.value,
        label: formatDateLabel(pt.dateEpochMs),
        dataPointColor: dotColor,
        dataPointRadius: isSelected ? 8 : 6,
        textColor: theme.textPrimary,
        textFontSize: 11,
        showDataPoint: true,
        onPress: () => setSelectedPointIndex(idx)
      };
    });

    return {
      lineData,
      chartMinY,
      chartMaxY
    };
  }, [activePoints, rangeMin, rangeMax, selectedPointIndex, theme]);

  const currentlyInspectedPoint = useMemo(() => {
    if (activePoints.length === 0) return null;
    if (selectedPointIndex !== null && activePoints[selectedPointIndex]) {
      return activePoints[selectedPointIndex];
    }
    return activePoints[activePoints.length - 1];
  }, [activePoints, selectedPointIndex]);

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* 1. TOP APP BAR */}
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => setScreen('dashboard')}>
          <Text style={{ fontSize: 16, color: theme.primary, fontWeight: '700' }}>← Dashboard</Text>
        </TouchableOpacity>

        <View style={{ alignItems: 'center' }}>
          <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>Biomarker Trajectory</Text>
          <Text style={{ fontSize: 11, color: theme.textSecondary }}>Visual Clinical Trends</Text>
        </View>

        {canExport && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Prepare appointment packet"
          style={[styles.exportBtn, { backgroundColor: theme.container }]} onPress={() => openAppointmentPacket()}>
          <Text style={{ fontSize: 14 }}>Packet</Text>
        </TouchableOpacity>}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <MedicalUseNotice />
        {/* 2. CATEGORY TABS SELECTOR */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoryRow}>
          {CATEGORY_TABS.map((cat) => {
            const isCatActive = activeCategory === cat.id;
            return (
              <TouchableOpacity
                key={cat.id}
                style={[
                  styles.categoryTab,
                  { borderColor: theme.border },
                  isCatActive && { backgroundColor: theme.primary, borderColor: theme.primary }
                ]}
                onPress={() => setActiveCategory(cat.id)}
              >
                <Text
                  style={[
                    styles.categoryTabText,
                    isCatActive ? { color: '#FFF' } : { color: theme.textPrimary }
                  ]}
                >
                  {cat.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* 3. BIOMARKER CHIPS SELECTOR */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll}>
          {filteredBiomarkers.map((b) => {
            const isSelected = b.id === currentBiomarker.id;
            return (
              <TouchableOpacity
                key={b.id}
                style={[
                  styles.biomarkerChip,
                  { backgroundColor: theme.card, borderColor: theme.border },
                  isSelected && { backgroundColor: theme.primary, borderColor: theme.primary }
                ]}
                onPress={() => {
                  setSelectedPointIndex(null);
                  selectBiomarkerForTrend(b.id);
                }}
              >
                <Text
                  style={[
                    styles.biomarkerChipText,
                    isSelected ? { color: '#FFF' } : { color: theme.textPrimary }
                  ]}
                >
                  {b.shortName}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* 4. ACTIVE BIOMARKER OVERVIEW CARD */}
        <View style={[styles.overviewCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.overviewHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.biomarkerMainTitle, { color: theme.textPrimary }]}>{currentBiomarker.name}</Text>
              <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>{currentBiomarker.description}</Text>
            </View>
            <View style={[styles.targetBadge, { backgroundColor: '#EBF8FF', borderColor: '#3182CE' }]}>
              <Text style={{ fontSize: 10, color: '#2B6CB0', fontWeight: '800' }}>{rangeTitle}</Text>
              {rangeText ? <Text style={{ fontSize: 12, color: '#2C5282', fontWeight: '800' }}>{rangeText} {seriesUnit}</Text> : null}
            </View>
          </View>

          {/* Timeframe Selector Buttons */}
          <View style={[styles.timeframeBar, { backgroundColor: theme.container }]}>
            {TIMEFRAMES.map((tf) => {
              const isTfActive = selectedTimeframe === tf.id;
              return (
                <TouchableOpacity
                  key={tf.id}
                  style={[
                    styles.timeframeBtn,
                    isTfActive && { backgroundColor: theme.primary }
                  ]}
                  onPress={() => setTimeframe(tf.id)}
                >
                  <Text
                    style={[
                      styles.timeframeBtnText,
                      isTfActive ? { color: '#FFF' } : { color: theme.textSecondary }
                    ]}
                  >
                    {tf.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* 5. VISUAL GRAPH CANVAS WITH REFERENCE ZONES */}
          {isLoadingTrends ? (
            <View style={styles.loaderContainer}>
              <ActivityIndicator size="large" color={theme.primary} />
              <Text style={{ color: theme.textSecondary, fontSize: 12, marginTop: 8 }}>
                Loading {currentBiomarker.name} trend trajectory...
              </Text>
            </View>
          ) : activePoints.length === 0 ? (
            <View style={[styles.emptyChartBox, { backgroundColor: theme.container }]}>

              <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>No Comparable Results</Text>
              <Text style={{ fontSize: 12, color: theme.textSecondary, textAlign: 'center', marginTop: 4, paddingHorizontal: 20 }}>
                Only results with comparable numeric units can appear in this chart.
              </Text>
              <TouchableOpacity
                style={[styles.addReportCtaBtn, { backgroundColor: theme.primary }]}
                onPress={() => setScreen('add_report')}
              >
                <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>+ Add Lab Report</Text>
              </TouchableOpacity>
            </View>
          ) : chartConfig ? (
            <View style={styles.chartWrapper}>
              <Text style={{ color: theme.textSecondary, fontSize: 12 }}>
                {firstPoint.valueSource === 'legacy'
                  ? 'Older readings use catalog display units. Original lab units are unconfirmed.'
                  : 'Chart values use comparable units. Each reading uses its own lab reference range.'}
              </Text>

              {/* The LineChart View */}
              <View style={styles.chartInner}>
                <LineChart
                  data={chartConfig.lineData}
                  curved
                  color={theme.primary}
                  thickness={3}
                  startFillColor={theme.primary}
                  endFillColor={theme.background}
                  startOpacity={0.25}
                  endOpacity={0.02}
                  areaChart
                  spacing={activePoints.length === 1 ? 140 : Math.max(55, Math.min(100, (SCREEN_WIDTH - 110) / activePoints.length))}
                  initialSpacing={24}
                  endSpacing={24}
                  noOfSections={4}
                  yAxisColor={theme.border}
                  xAxisColor={theme.border}
                  yAxisTextStyle={{ color: theme.textSecondary, fontSize: 10 }}
                  xAxisLabelTextStyle={{ color: theme.textSecondary, fontSize: 10, width: 60 }}
                  showReferenceLine1={rangeMin !== null}
                  referenceLine1Position={rangeMin ?? undefined}
                  referenceLine1Config={{
                    color: theme.optimalGreen,
                    dashWidth: 4,
                    dashGap: 4,
                    thickness: 1.5,
                    labelText: `Min: ${rangeMin}`,
                    labelTextStyle: { color: theme.optimalGreen, fontSize: 9, fontWeight: '700' }
                  }}
                  showReferenceLine2={rangeMax !== null}
                  referenceLine2Position={rangeMax ?? undefined}
                  referenceLine2Config={{
                    color: theme.warningOrange,
                    dashWidth: 4,
                    dashGap: 4,
                    thickness: 1.5,
                    labelText: `Max: ${rangeMax}`,
                    labelTextStyle: { color: theme.warningOrange, fontSize: 9, fontWeight: '700' }
                  }}
                  isAnimated
                  animationDuration={600}
                  height={190}
                  width={SCREEN_WIDTH - 64}
                />
              </View>

              {/* Point Detail Inspector Callout */}
              {currentlyInspectedPoint && (
                <View style={[styles.inspectorBox, { backgroundColor: theme.container, borderColor: theme.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, color: theme.textSecondary }}>
                      {formatFullDate(currentlyInspectedPoint.dateEpochMs)} • {currentlyInspectedPoint.reportTitle}
                    </Text>
                    <Text style={[styles.inspectorValue, { color: theme.textPrimary }]}>
                      {currentlyInspectedPoint.value}{' '}
                      <Text style={{ fontSize: 14, fontWeight: '600', color: theme.textSecondary }}>
                        {currentlyInspectedPoint.unit}
                      </Text>
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor:
                          currentlyInspectedPoint.status === 'UNKNOWN' ? theme.container : currentlyInspectedPoint.status === 'OPTIMAL'
                            ? '#C6F6D5'
                            : currentlyInspectedPoint.status === 'LOW' || currentlyInspectedPoint.status === 'ELEVATED'
                            ? '#FEEBC8'
                            : '#FED7D7'
                      }
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        {
                          color:
                            currentlyInspectedPoint.status === 'UNKNOWN' ? theme.textSecondary : currentlyInspectedPoint.status === 'OPTIMAL'
                              ? '#22543D'
                              : currentlyInspectedPoint.status === 'LOW' || currentlyInspectedPoint.status === 'ELEVATED'
                              ? '#7B341E'
                              : '#742A2A'
                        }
                      ]}
                    >
                      {currentlyInspectedPoint.statusLabel}
                    </Text>
                  </View>
                </View>
              )}
            </View>
          ) : null}
        </View>

        {/* 6. CLINICAL TRAJECTORY INSIGHTS & STATS */}
        {trajectoryAnalytics && (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.cardSectionTitle, { color: theme.textPrimary }]}>Clinical Trajectory Insights</Text>

            {/* Delta / Trajectory Status Row */}
            <View style={styles.trajectoryRow}>
              <View style={styles.trajectoryCol}>
                <Text style={{ fontSize: 11, color: theme.textSecondary }}>Latest Reading</Text>
                <Text style={[styles.statValue, { color: theme.textPrimary }]}>
                  {trajectoryAnalytics.latestPoint.value} {seriesUnit}
                </Text>
              </View>

              {trajectoryAnalytics.previousPoint ? (
                <View style={styles.trajectoryCol}>
                  <Text style={{ fontSize: 11, color: theme.textSecondary }}>Trajectory Delta</Text>
                  <Text
                    style={[
                      styles.statValue,
                      {
                        color:
                          trajectoryAnalytics.deltaDirection === 'DOWN'
                            ? theme.primary
                            : trajectoryAnalytics.deltaDirection === 'UP'
                            ? theme.warningOrange
                            : theme.textPrimary
                      }
                    ]}
                  >
                    {trajectoryAnalytics.deltaVal > 0 ? `+${trajectoryAnalytics.deltaVal}` : trajectoryAnalytics.deltaVal}{' '}
                    ({trajectoryAnalytics.deltaPercent > 0 ? `+${trajectoryAnalytics.deltaPercent}%` : `${trajectoryAnalytics.deltaPercent}%`})
                  </Text>
                </View>
              ) : null}

              <View style={styles.trajectoryCol}>
                <Text style={{ fontSize: 11, color: theme.textSecondary }}>Latest Lab Status</Text>
                <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>
                  {trajectoryAnalytics.latestPoint.statusLabel}
                </Text>
              </View>
            </View>

            {/* Range Statistics (Min, Max, Avg, Count) */}
            <View style={[styles.statsGrid, { backgroundColor: theme.container }]}>
              <View style={styles.statsGridItem}>
                <Text style={styles.gridLabel}>Lowest</Text>
                <Text style={[styles.gridValue, { color: theme.optimalGreen }]}>
                  {trajectoryAnalytics.minVal}
                </Text>
              </View>
              <View style={styles.statsGridItem}>
                <Text style={styles.gridLabel}>Highest</Text>
                <Text style={[styles.gridValue, { color: theme.criticalRed }]}>
                  {trajectoryAnalytics.maxVal}
                </Text>
              </View>
              <View style={styles.statsGridItem}>
                <Text style={styles.gridLabel}>Historical Avg</Text>
                <Text style={[styles.gridValue, { color: theme.primary }]}>
                  {trajectoryAnalytics.avgVal}
                </Text>
              </View>
              <View style={styles.statsGridItem}>
                <Text style={styles.gridLabel}>Total Reports</Text>
                <Text style={[styles.gridValue, { color: theme.textPrimary }]}>
                  {activePoints.length}
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* 7. CHRONOLOGICAL READINGS LOG */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardSectionTitle, { color: theme.textPrimary }]}>Historical Readings Log</Text>

          {activePoints.length === 0 ? (
            <Text style={{ fontSize: 13, color: theme.textSecondary, textAlign: 'center', paddingVertical: 14 }}>
              No log entries recorded yet.
            </Text>
          ) : (
            activePoints
              .slice()
              .reverse()
              .map((pt, idx) => (
                <View
                  key={`${pt.reportId}_${idx}`}
                  style={[
                    styles.logRow,
                    { borderBottomColor: theme.border },
                    idx === activePoints.length - 1 && { borderBottomWidth: 0 }
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.logDate, { color: theme.textPrimary }]}>
                      {formatFullDate(pt.dateEpochMs)}
                    </Text>
                    <Text style={{ fontSize: 11, color: theme.textSecondary, marginTop: 1 }}>
                      {pt.reportTitle}
                    </Text>
                  </View>

                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.logVal, { color: theme.textPrimary }]}>
                      {pt.value} {pt.unit}
                    </Text>
                    <View
                      style={[
                        styles.logStatusBadge,
                        {
                          backgroundColor:
                            pt.status === 'UNKNOWN' ? theme.textSecondary : pt.status === 'OPTIMAL'
                              ? '#C6F6D5'
                              : pt.status === 'LOW' || pt.status === 'ELEVATED'
                              ? '#FEEBC8'
                              : '#FED7D7'
                        }
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: '800',
                          color:
                            pt.status === 'UNKNOWN' ? theme.textSecondary : pt.status === 'OPTIMAL'
                              ? '#22543D'
                              : pt.status === 'LOW' || pt.status === 'ELEVATED'
                              ? '#744210'
                              : '#742A2A'
                        }}
                      >
                        {pt.statusLabel}
                      </Text>
                    </View>
                  </View>
                </View>
              ))
          )}
        </View>

        <View style={{ height: 40 }} />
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
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'ios' ? 12 : 24,
    paddingBottom: 12,
    borderBottomWidth: 1
  },
  backBtn: {
    paddingVertical: 6,
    paddingRight: 8
  },
  screenTitle: {
    fontSize: 16,
    fontWeight: '800'
  },
  exportBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8
  },
  scrollContent: {
    padding: 12
  },
  categoryRow: {
    marginBottom: 8
  },
  categoryTab: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    marginRight: 6
  },
  categoryTabText: {
    fontSize: 12,
    fontWeight: '700'
  },
  chipsScroll: {
    marginBottom: 12
  },
  biomarkerChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    marginRight: 8
  },
  biomarkerChipText: {
    fontSize: 12,
    fontWeight: '700'
  },
  overviewCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12
  },
  overviewHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12
  },
  biomarkerMainTitle: {
    fontSize: 18,
    fontWeight: '800'
  },
  targetBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    marginLeft: 8
  },
  timeframeBar: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 4,
    marginBottom: 12
  },
  timeframeBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center'
  },
  timeframeBtnText: {
    fontSize: 11,
    fontWeight: '700'
  },
  loaderContainer: {
    height: 180,
    justifyContent: 'center',
    alignItems: 'center'
  },
  emptyChartBox: {
    borderRadius: 12,
    paddingVertical: 28,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 8
  },
  addReportCtaBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    marginTop: 14
  },
  chartWrapper: {
    marginTop: 4
  },
  referenceLegendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingHorizontal: 4
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  legendIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6
  },
  legendLabel: {
    fontSize: 11,
    fontWeight: '700'
  },
  chartInner: {
    paddingVertical: 8,
    alignItems: 'center',
    overflow: 'hidden'
  },
  inspectorBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    marginTop: 10
  },
  inspectorValue: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 2
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '800'
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12
  },
  cardSectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 10
  },
  trajectoryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12
  },
  trajectoryCol: {
    flex: 1
  },
  statValue: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 2
  },
  trendBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 2,
    alignSelf: 'flex-start'
  },
  statsGrid: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 8
  },
  statsGridItem: {
    flex: 1,
    alignItems: 'center'
  },
  gridLabel: {
    fontSize: 10,
    color: '#718096',
    fontWeight: '600'
  },
  gridValue: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2
  },
  logRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1
  },
  logDate: {
    fontSize: 13,
    fontWeight: '700'
  },
  logVal: {
    fontSize: 14,
    fontWeight: '800'
  },
  logStatusBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 2
  }
});
