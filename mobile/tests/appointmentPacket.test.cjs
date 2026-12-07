const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const compiled = mkdtempSync(path.join(tmpdir(), 'medivault-packet-test-'));
after(() => rmSync(compiled, { recursive: true, force: true }));
execFileSync(process.execPath, [
  require.resolve('typescript/bin/tsc'), '--ignoreConfig', '--outDir', compiled, '--target', 'es2022',
  '--module', 'commonjs', 'src/utils/pdfExport.ts'
], { cwd: path.resolve(__dirname, '..') });
writeFileSync(path.join(compiled, 'package.json'), JSON.stringify({ type: 'commonjs' }));
const { buildAppointmentPacketHtml } = require(path.join(compiled, 'utils/pdfExport.js'));
const { compareReports, packetDateRange } = require(path.join(compiled, 'utils/reportComparison.js'));

function reading(id, overrides = {}) {
  return {
    id, biomarkerId: id, biomarkerName: id, reportedValue: '5.5', reportedUnit: 'mmol/L', value: 99.081,
    normalizedUnit: 'mg/dL', referenceRangeText: '3.9–5.5', valueSource: 'reviewed',
    referenceRangeSource: 'lab', statusLabel: 'Within lab range', ...overrides
  };
}

const a = {
  id: 'earlier', title: 'Earlier lab <A>', labName: 'First lab', dateCollectedEpochMs: Date.UTC(2026, 0, 1),
  notes: '<img src=x onerror=alert(1)>',
  measurements: [
    reading('glucose_fasting'),
    reading('hdl'),
    reading('legacy', { valueSource: 'legacy', reportedValue: null, unit: 'mg/dL' }),
    reading('qualitative', { reportedValue: 'Negative', value: null, reportedUnit: null, normalizedUnit: null })
  ]
};
const b = {
  id: 'later', title: 'Later lab & B', labName: 'Second lab', dateCollectedEpochMs: Date.UTC(2026, 1, 1),
  measurements: [
    reading('glucose_fasting', { reportedValue: '104', reportedUnit: 'mg/dL', value: 104, referenceRangeText: '70–100' }),
    reading('new_test'), reading('legacy'),
    reading('qualitative', { reportedValue: '<5', value: null, reportedUnit: 'mg/dL' })
  ]
};

test('comparison aligns canonical biomarker IDs and shows deltas only for confirmed numeric values', () => {
  const result = compareReports(b, a);
  assert.equal(result.earlier.id, a.id);
  assert.equal(result.later.id, b.id);
  const rows = Object.fromEntries(result.rows.map(row => [row.id, row]));
  assert.equal(rows.glucose_fasting.change, '+4.919 mg/dL');
  const glucose = (report, value) => ({
    ...report,
    measurements: [reading('glucose_fasting', { value, reportedValue: String(value), reportedUnit: 'mg/dL' })]
  });
  assert.equal(compareReports(glucose(b, 102), glucose(a, 92)).rows[0].change, '+10 mg/dL');
  assert.equal(rows.glucose_fasting.rangeChange, 'Reported lab ranges differ');
  assert.equal(rows.glucose_fasting.earlier.reportedUnit, 'mmol/L');
  assert.equal(rows.hdl.change, 'Missing from later report');
  assert.equal(rows.new_test.change, 'Newly present');
  assert.equal(rows.legacy.change, 'Manual review needed');
  assert.equal(rows.qualitative.change, 'Manual review needed');
  assert.equal(compareReports(a, { ...b, measurements: [reading('glucose_fasting', {
    normalizedUnit: 'mmol/L'
  })] }).rows.find(row => row.id === 'glucose_fasting').change, 'Manual review needed');
});

test('equal collection timestamps show an unsigned difference in the chosen order', () => {
  const result = compareReports({ ...b, dateCollectedEpochMs: a.dateCollectedEpochMs }, a);
  assert.equal(result.earlier.id, b.id);
  assert.equal(result.earlierLabel, 'First');
  assert.equal(result.laterLabel, 'Second');
  assert.equal(result.rows.find(row => row.id === 'glucose_fasting').change, 'Difference: 4.919 mg/dL');
  assert.equal(result.rows.find(row => row.id === 'hdl').change, 'Only in second report');
});

test('date range covers the selected local days and rejects invalid dates', () => {
  const boundaries = packetDateRange('2026-03-08', '2026-03-08');
  assert.equal(boundaries.fromEpochMs, new Date(2026, 2, 8).getTime());
  assert.equal(boundaries.beforeEpochMs, new Date(2026, 2, 9).getTime());
  assert.deepEqual(packetDateRange('', ''), { fromEpochMs: null, beforeEpochMs: null });
  assert.throws(() => packetDateRange('2026-02-29', ''), /valid calendar/);
  assert.throws(() => packetDateRange('2026-04-02', '2026-04-01'), /on or before/);
});

test('packet HTML escapes user text, renders original values, and honors section selection', () => {
  const packet = {
    vaultName: 'Family <Vault>', reports: [a, b], comparisons: [[a.id, b.id], [a.id, 'unselected-report']], profile: null
  };
  const sections = { readings: true, reportNotes: true, questions: 'Can I ask about <this> & that?\nFollow-up' };
  const html = buildAppointmentPacketHtml(packet, sections);
  assert.match(html, /Family &lt;Vault&gt;/);
  assert.match(html, /Earlier lab &lt;A&gt;/);
  assert.match(html, /Later lab &amp; B/);
  assert.match(html, /5\.5 mmol\/L/);
  assert.match(html, /3\.9–5\.5/);
  assert.match(html, /104 mg\/dL/);
  assert.match(html, /70–100/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /Can I ask about &lt;this&gt; &amp; that\?\nFollow-up/);
  assert.doesNotMatch(html, /<img|unselected-report|Patient profile/);

  const onlyComparison = buildAppointmentPacketHtml(packet, { readings: false, reportNotes: false, questions: '' });
  assert.match(onlyComparison, /Report comparisons/);
  assert.doesNotMatch(onlyComparison, /Selected lab reports|Questions and appointment notes|onerror/);

  const onlySelected = buildAppointmentPacketHtml({ ...packet, reports: [b], comparisons: [] }, {
    readings: true, reportNotes: false, questions: ''
  });
  assert.match(onlySelected, /Later lab &amp; B/);
  assert.doesNotMatch(onlySelected, /Earlier lab|Report comparisons|onerror/);
});
