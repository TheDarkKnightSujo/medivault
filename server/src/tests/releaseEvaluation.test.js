const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { createWorker } = require('tesseract.js');
const { extractPdfText } = require('../server');
const { parseReportText } = require('../services/ocrReportParser');
const { normalizeReviewedMeasurements } = require('../services/measurementProvenance');
const { matchReportDuplicates } = require('../services/reportDuplicates');

const fixture = name => path.join(__dirname, 'fixtures', 'release', name);

test('digital and scanned synthetic reports preserve the reviewed result, units and range', { timeout: 30000 }, async () => {
  const worker = await createWorker('eng', 1, { langPath: path.resolve(__dirname, '../..'), gzip: false, cacheMethod: 'none' });
  try {
    const pdf = await extractPdfText(await readFile(fixture('synthetic-panel.pdf')));
    const clean = (await worker.recognize(fixture('synthetic-scan.png'))).data.text;
    for (const text of [pdf, clean]) {
      const report = parseReportText(text);
      assert.equal(report.dateNeedsReview, false);
      const measurements = normalizeReviewedMeasurements(report.measurementRecords);
      const glucose = measurements.find(item => item.biomarkerId === 'glucose_fasting');
      assert.equal(glucose.reportedValue, '5.3');
      assert.equal(glucose.reportedUnit, 'mmol/L');
      assert.equal(glucose.referenceRangeText, '4.0 - 5.5');
      assert.equal(glucose.normalizedValue, 95.478);
      const result = measurements.find(item => item.biomarkerId === 'hdl');
      assert.equal(result.normalizedValue, null);
    }
    const unreadable = parseReportText((await worker.recognize(fixture('unreadable-scan.png'))).data.text);
    assert.equal(unreadable.dateNeedsReview, true);
    assert.deepEqual(unreadable.measurementRecords, []);
    const saved = { id: 'synthetic', title: 'Evaluation', labName: 'Synthetic lab',
      dateCollectedEpochMs: Date.UTC(2026, 0, 3), rawMeasurements: { glucose_fasting: 95.478 } };
    assert.equal(matchReportDuplicates(saved, [saved], ['synthetic'])[0].exact, true);
  } finally {
    await worker.terminate();
  }
});
