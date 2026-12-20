const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseReportText } = require('../services/ocrReportParser');
const { normalizeReviewedMeasurements, formatReportMeasurements } = require('../services/measurementProvenance');
const { createReportChunks } = require('../services/ragIngestionService');

test('scan preserves flagged table cells and isolates an absent unit from other readings', () => {
  const parsed = parseReportText('LDL Cholesterol | 137 | H | mg/dL | < 100\nHDL | 48\nWBC | 6.8 | 10^3/uL | 4-11');
  const rows = Object.fromEntries(normalizeReviewedMeasurements(parsed.measurementRecords).map(row => [row.biomarkerId, row]));
  assert.equal(rows.ldl.normalizedValue, 137);
  assert.equal(rows.ldl.referenceRangeText, '< 100');
  assert.equal(rows.hdl.normalizedValue, null);
  assert.equal(rows.wbc.normalizedValue, 6.8);
});

test('OCR keeps decimal commas, qualifiers, qualitative results and printed ranges for review', () => {
  const parsed = parseReportText([
    'Collection date 2025-01-03',
    'Fasting Glucose: 5,3 mmol/L (Ref Range: 4,0 - 5,5)',
    'HDL: <5 mg/dL',
    'AST: Negative',
    'LDL: 4 mmol/L'
  ].join('\n'));
  assert.equal(parsed.dateNeedsReview, false);
  assert.equal(parseReportText('HDL: 5 mg/dL').dateNeedsReview, true);
  const byId = Object.fromEntries(normalizeReviewedMeasurements(parsed.measurementRecords)
    .map(record => [record.biomarkerId, record]));
  assert.equal(byId.glucose_fasting.reportedValue, '5,3');
  assert.equal(byId.glucose_fasting.normalizedValue, 95.478);
  assert.equal(byId.glucose_fasting.referenceRangeText, '4,0 - 5,5');
  assert.equal(byId.hdl.normalizedValue, null);
  assert.equal(byId.hdl.reportedValue, '<5');
  assert.equal(byId.ast.reportedValue, 'Negative');
  assert.equal(byId.ldl.normalizedUnit, 'mg/dL');
});

test('ambiguous, incompatible, and missing units stay unclassified while historic values stay readable', () => {
  const records = normalizeReviewedMeasurements([
    { biomarkerId: 'hdl', reportedValue: '50', reportedUnit: 'IU/mL', referenceRangeText: '40-60' },
    { biomarkerId: 'ldl', reportedValue: '1,234', reportedUnit: 'mg/dL' },
    { biomarkerId: 'alt', reportedValue: '22', reportedUnit: '' },
    { biomarkerId: 'ast', reportedValue: '35', reportedUnit: 'U/L', referenceRangeText: '<35' },
    { biomarkerId: 'chol_total', reportedValue: '150', reportedUnit: 'mg/dL' }
  ]);
  const presented = formatReportMeasurements('r', { b12: 400 }, true, records);
  const byId = Object.fromEntries(presented.measurements.map(item => [item.biomarkerId, item]));
  assert.equal(byId.hdl.status, 'UNKNOWN');
  assert.equal(byId.hdl.value, null);
  assert.equal(byId.ldl.value, null);
  assert.equal(byId.alt.value, null);
  assert.equal(byId.ast.status, 'ELEVATED');
  assert.equal(byId.chol_total.status, 'UNKNOWN');
  assert.equal(byId.vitamin_b12.valueSource, 'legacy');
  assert.equal(byId.vitamin_b12.referenceRangeSource, 'catalog');
  assert.equal(byId.vitamin_b12.reportedUnit, null);
  const chunks = createReportChunks({ id: 'r', measurementRecords: records }, presented.rawMeasurements);
  assert.match(chunks[0].chunkText, /50 IU\/mL \| Lab reference: 40-60 \| No comparable numeric result/);
});
