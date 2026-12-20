const { BIOMARKER_DICTIONARY, normalizeBiomarkerId, evaluateBiomarker } = require('./biomarkerEvaluator');

// CDC NHANES Standard Biochemistry Profile and Plasma Fasting Glucose documentation.
// https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2011/DataFiles/BIOPRO_G.htm
// https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2021/DataFiles/GLU_L.htm
const conversions = Object.freeze({
  chol_total: 0.02586, hdl: 0.02586, ldl: 0.02586,
  triglycerides: 0.01129, glucose_fasting: 0.05551
});
const conversionVersion = 'nhanes-mass-to-molar-v1';

function cleanText(value) {
  return typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, 160) : '';
}

function unitKey(unit) {
  return unit.replace(/([0-9])³/g, '$1^3').replace(/([0-9])⁶/g, '$1^6').normalize('NFKC').replace(/\u03bc/g, 'µ').replace(/\s/g, '').toLowerCase().replace(/\/ul$/, '/µl');
}

function readNumber(text) {
  if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(text)) return null;
  // A lone comma followed by exactly three digits can be a thousands separator.
  if (/^[+-]?[1-9]\d*,\d{3}$/.test(text)) return null;
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

function readRange(text) {
  const interval = text.match(/^([+-]?\d+(?:[.,]\d+)?)\s*(?:[-–—]|\bto\b)\s*([+-]?\d+(?:[.,]\d+)?)$/i);
  if (interval) {
    const min = readNumber(interval[1]);
    const max = readNumber(interval[2]);
    if (min !== null && max !== null && min <= max) return { min, max, minExclusive: false, maxExclusive: false };
  }
  const limit = text.match(/^(<=|>=|<|>|≤|≥)\s*([+-]?\d+(?:[.,]\d+)?)$/);
  if (!limit) return null;
  const value = readNumber(limit[2]);
  if (value === null) return null;
  return {
    min: /^[>≥]/.test(limit[1]) ? value : null,
    max: /^[<≤]/.test(limit[1]) ? value : null,
    minExclusive: limit[1] === '>',
    maxExclusive: limit[1] === '<'
  };
}

function normalizeReviewedMeasurements(input) {
  if (!Array.isArray(input) || input.length > 100) throw new Error('Expected a list of up to 100 reviewed measurements.');
  const records = new Map();
  for (const item of input) {
    const biomarkerId = normalizeBiomarkerId(cleanText(item?.biomarkerId));
    const reportedValue = cleanText(item?.reportedValue);
    if (!/^[a-z0-9_]{1,100}$/.test(biomarkerId) || !reportedValue) throw new Error('Each reviewed measurement requires a test and a reported result.');
    const reportedUnit = cleanText(item.reportedUnit);
    const referenceRangeText = cleanText(item.referenceRangeText);
    const originalNumber = readNumber(reportedValue);
    const range = readRange(referenceRangeText);
    const standardUnit = BIOMARKER_DICTIONARY[biomarkerId]?.unit || '';
    const key = unitKey(reportedUnit);
    const factor = standardUnit && key === unitKey(standardUnit) ? 1
      : key === 'mmol/l' && Object.hasOwn(conversions, biomarkerId) ? 1 / conversions[biomarkerId] : null;
    const comparable = originalNumber !== null && factor !== null;
    const convert = value => value === null ? null : Number((value * factor).toFixed(3));
    const normalizedValue = comparable ? convert(originalNumber) : null;
    if (normalizedValue !== null && Math.abs(normalizedValue) >= 10_000_000) throw new Error('A normalized measurement is outside the supported numeric range.');

    records.set(biomarkerId, {
      biomarkerId, reportedValue, reportedUnit, referenceRangeText,
      normalizedValue,
      normalizedUnit: comparable ? standardUnit : null,
      conversionVersion: comparable ? (factor === 1 ? 'same-unit-v1' : conversionVersion) : null,
      referenceRangeMin: comparable && range ? convert(range.min) : null,
      referenceRangeMax: comparable && range ? convert(range.max) : null,
      rangeComparison: comparable && range ? {
        below: range.min !== null && (originalNumber < range.min || (range.minExclusive && originalNumber === range.min)),
        above: range.max !== null && (originalNumber > range.max || (range.maxExclusive && originalNumber === range.max))
      } : null
    });
  }
  return [...records.values()];
}

function presentMeasurement(id, value, record, isMale) {
  const def = BIOMARKER_DICTIONARY[id];
  const base = { biomarkerId: id, biomarkerName: def?.name || id, category: def?.category || 'General' };
  if (record) {
    const range = record.rangeComparison;
    return {
      ...base,
      value: record.normalizedValue,
      unit: record.normalizedUnit || '',
      reportedValue: record.reportedValue,
      reportedUnit: record.reportedUnit || null,
      normalizedUnit: record.normalizedUnit,
      conversionVersion: record.conversionVersion,
      referenceRangeText: record.referenceRangeText || null,
      referenceRangeSource: record.referenceRangeText ? 'lab' : null,
      referenceRangeMin: record.referenceRangeMin,
      referenceRangeMax: record.referenceRangeMax,
      status: !range ? 'UNKNOWN' : range.below ? 'LOW' : range.above ? 'ELEVATED' : 'OPTIMAL',
      statusLabel: !range ? 'Range or unit unconfirmed' : range.below ? 'Below lab range' : range.above ? 'Above lab range' : 'Within lab range',
      valueSource: 'reviewed'
    };
  }

  const range = def ? evaluateBiomarker(id, value, isMale) : { minNormal: null, maxNormal: null };
  return {
    ...base, value, unit: def?.unit || '', reportedValue: null, reportedUnit: null,
    normalizedUnit: null, conversionVersion: null, referenceRangeText: null,
    referenceRangeSource: def ? 'catalog' : null,
    referenceRangeMin: range.minNormal, referenceRangeMax: range.maxNormal,
    status: 'UNKNOWN', statusLabel: 'Original unit unconfirmed', valueSource: 'legacy'
  };
}

function formatReportMeasurements(reportId, rawMap, isMale, records = []) {
  const values = new Map();
  for (const [id, value] of Object.entries(rawMap || {})) {
    if (value !== null && value !== '' && Number.isFinite(Number(value))) values.set(normalizeBiomarkerId(id), Number(value));
  }
  const measurements = new Map([...values].map(([id, val]) => [id, presentMeasurement(id, val, null, isMale)]));
  for (const record of records) {
    const id = record.biomarkerId;
    measurements.set(id, presentMeasurement(id, record.normalizedValue, record, isMale));
    if (record.normalizedValue === null) values.delete(id);
    else values.set(id, record.normalizedValue);
  }
  return {
    rawMeasurements: Object.fromEntries(values),
    measurements: [...measurements].map(([id, data]) => ({ id: reportId + '_' + id, reportId, ...data }))
  };
}

module.exports = { normalizeReviewedMeasurements, presentMeasurement, formatReportMeasurements, readNumber };
