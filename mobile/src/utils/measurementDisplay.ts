import type { BiomarkerMeasurement } from '../types';

export function describeMeasurement(measurement: BiomarkerMeasurement): string {
  if (measurement.reportedValue !== null && measurement.reportedValue !== undefined) {
    return [measurement.reportedValue, measurement.reportedUnit].filter(Boolean).join(' ');
  }
  const legacy = [measurement.value, measurement.unit].filter(value => value !== null && value !== '').join(' ');
  return measurement.unit ? legacy + ' (catalog unit)' : legacy;
}

export function describeReferenceRange(measurement: BiomarkerMeasurement): string {
  if (measurement.referenceRangeText) return 'Lab range: ' + measurement.referenceRangeText;
  if (measurement.referenceRangeSource !== 'catalog') return '';
  const { referenceRangeMin: min, referenceRangeMax: max } = measurement;
  const range = min !== null && max !== null ? min + '–' + max : min !== null ? '≥ ' + min : max !== null ? '≤ ' + max : '';
  return range ? ['Catalog range:', range, measurement.unit].filter(Boolean).join(' ') : '';
}
