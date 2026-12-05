import type { BiomarkerMeasurement, PacketReport } from '../types';
import { describeMeasurement } from './measurementDisplay';

export function collectionDate(report: { dateCollectedEpochMs: number }): string {
  return new Date(report.dateCollectedEpochMs).toLocaleDateString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric'
  });
}

function localDay(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error('Enter dates as YYYY-MM-DD.');
  const [, y, m, d] = match.map(Number);
  const date = new Date(0);
  date.setFullYear(y, m - 1, d);
  date.setHours(0, 0, 0, 0);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    throw new Error('Enter valid calendar dates.');
  }
  return date;
}

export function packetDateRange(from: string, to: string) {
  const start = from.trim() ? localDay(from.trim()) : null;
  const end = to.trim() ? localDay(to.trim()) : null;
  if (start && end && start > end) throw new Error('The start date must be on or before the end date.');
  if (end) end.setDate(end.getDate() + 1);
  return { fromEpochMs: start?.getTime() ?? null, beforeEpochMs: end?.getTime() ?? null };
}

type ComparisonRow = {
  id: string;
  name: string;
  earlier: BiomarkerMeasurement | null;
  later: BiomarkerMeasurement | null;
  change: string;
  rangeChange: string | null;
};

function reviewedValue(measurement: BiomarkerMeasurement): measurement is BiomarkerMeasurement & { value: number; normalizedUnit: string } {
  return measurement.valueSource === 'reviewed' && typeof measurement.value === 'number' &&
    Number.isFinite(measurement.value) && Boolean(measurement.normalizedUnit && measurement.reportedUnit);
}

function compareResult(earlier: BiomarkerMeasurement | null, later: BiomarkerMeasurement | null, sameTime: boolean) {
  if (!earlier) return sameTime ? 'Only in second report' : 'Newly present';
  if (!later) return sameTime ? 'Only in first report' : 'Missing from later report';
  if (!reviewedValue(earlier) || !reviewedValue(later) || earlier.normalizedUnit !== later.normalizedUnit) {
    return 'Manual review needed';
  }
  const delta = Number((later.value - earlier.value).toFixed(3));
  if (delta === 0) return 'No numerical difference';
  if (sameTime) return 'Difference: ' + Math.abs(delta) + ' ' + later.normalizedUnit;
  return (delta > 0 ? '+' : '') + delta + ' ' + later.normalizedUnit;
}

const printedRangeKey = (measurement: BiomarkerMeasurement) =>
  (measurement.referenceRangeText || '').normalize('NFKC').toLowerCase().replace(/[–—−]/g, '-').replace(/\s+/g, '') +
  '|' + (measurement.reportedUnit || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');

function compareRange(earlier: BiomarkerMeasurement | null, later: BiomarkerMeasurement | null, sameTime: boolean) {
  if (!earlier || !later) return null;
  if (!earlier.referenceRangeText && later.referenceRangeText) return 'Lab range supplied in ' + (sameTime ? 'second' : 'later') + ' report only';
  if (earlier.referenceRangeText && !later.referenceRangeText) return 'Lab range supplied in ' + (sameTime ? 'first' : 'earlier') + ' report only';
  return earlier.referenceRangeText && printedRangeKey(earlier) !== printedRangeKey(later)
    ? 'Reported lab ranges differ' : null;
}

export function comparisonReading(measurement: BiomarkerMeasurement | null) {
  return measurement ? describeMeasurement(measurement) || 'Result unavailable' : 'Test absent';
}

export function comparisonLabRange(measurement: BiomarkerMeasurement) {
  return measurement.referenceRangeText ? 'Lab range: ' + measurement.referenceRangeText : 'Lab range unavailable';
}

export function compareReports(a: PacketReport, b: PacketReport) {
  const sameTime = a.dateCollectedEpochMs === b.dateCollectedEpochMs;
  const [earlier, later] = a.dateCollectedEpochMs <= b.dateCollectedEpochMs ? [a, b] : [b, a];
  const earlierMeasurements = new Map(earlier.measurements.map(measurement => [measurement.biomarkerId, measurement]));
  const laterMeasurements = new Map(later.measurements.map(measurement => [measurement.biomarkerId, measurement]));
  const ids = new Set([...earlierMeasurements.keys(), ...laterMeasurements.keys()]);
  const rows: ComparisonRow[] = [...ids].map(id => {
    const before = earlierMeasurements.get(id) ?? null;
    const after = laterMeasurements.get(id) ?? null;
    return {
      id, name: before?.biomarkerName || after?.biomarkerName || id, earlier: before, later: after,
      change: compareResult(before, after, sameTime), rangeChange: compareRange(before, after, sameTime)
    };
  });
  rows.sort((first, second) => first.name.localeCompare(second.name) || first.id.localeCompare(second.id));
  return { earlier, later, rows, earlierLabel: sameTime ? 'First' : 'Earlier', laterLabel: sameTime ? 'Second' : 'Later' };
}
