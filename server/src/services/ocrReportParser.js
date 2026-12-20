const { readNumber } = require('./measurementProvenance');
const { BIOMARKER_DICTIONARY, normalizeBiomarkerId } = require('./biomarkerEvaluator');

// Comprehensive Alias Map for Lab Reports
const BIOMARKER_ALIASES = {
  chol_total: ['total cholesterol', 's. cholesterol', 'serum cholesterol', 'cholesterol, total', 'cholesterol total'],
  hdl: ['hdl cholesterol', 'hdl-c', 'serum hdl', 'good cholesterol', 'high density lipoprotein', 'hdl'],
  ldl: ['ldl cholesterol', 'ldl-c', 'serum ldl', 'bad cholesterol', 'low density lipoprotein', 'ldl'],
  triglycerides: ['triglycerides', 'triglyceride', 's.triglycerides', 'serum triglycerides', 'tg'],
  glucose_fasting: ['fasting blood sugar', 'fasting glucose', 'fbs', 'glucose - fasting', 'blood sugar fasting', 'glucose fasting'],
  hba1c: ['hba1c', 'glycated hemoglobin', 'glyco hemoglobin', 'hb a1c', 'a1c'],
  hemoglobin: ['hemoglobin', 'haemoglobin', 'total hemoglobin', 'hb'],
  wbc: ['white blood cell', 'wbc count', 'total wbc', 'total leukocyte', 'tlc', 'wbc'],
  rbc: ['red blood cell', 'rbc count', 'total rbc', 'rbc'],
  platelets: ['platelet count', 'platelets', 'thrombocytes', 'plt'],
  hematocrit: ['hematocrit', 'haematocrit', 'pcv', 'packed cell volume', 'hct'],
  vitamin_d: ['25-oh vitamin d', '25-hydroxy vitamin d', 'vitamin d3', 'vitamin d', 'vit d'],
  vitamin_b12: ['vitamin b12', 'b12', 'cobalamin', 'cyanocobalamin'],
  tsh: ['thyroid stimulating hormone', 's.tsh', 'serum tsh', 'tsh'],
  t3: ['total t3', 'triiodothyronine', 'serum t3'],
  t4: ['total t4', 'thyroxine', 'serum t4'],
  alt: ['alt', 'sgpt', 'alanine aminotransferase', 'alanine transaminase'],
  ast: ['ast', 'sgot', 'aspartate aminotransferase', 'aspartate transaminase'],
  alp: ['alkaline phosphatase', 'alp'],
  bilirubin_total: ['total bilirubin', 'bilirubin, total', 's. bilirubin', 'serum bilirubin'],
  creatinine: ['serum creatinine', 's. creatinine', 'creatinine'],
  bun: ['blood urea nitrogen', 'bun'],
  uric_acid: ['uric acid', 'serum uric acid'],
  egfr: ['egfr', 'estimated gfr', 'glomerular filtration rate']
};

// Known Lab Names
const KNOWN_LABS = [
  'Apollo Diagnostics',
  'Dr Lal PathLabs',
  'Metropolis Healthcare',
  'Thyrocare',
  'Suburban Diagnostics',
  'Max Lab',
  'SRL Diagnostics',
  'Quest Diagnostics',
  'Labcorp'
];

/**
 * Parses raw text extracted via OCR / PDF extraction and extracts structured biomarker data.
 */
function parseReportText(text = '') {
  const normalizedText = text.toLowerCase();

  // 1. Detect Lab Name
  let detectedLabName = 'Standard Diagnostics';
  for (const lab of KNOWN_LABS) {
    if (normalizedText.includes(lab.toLowerCase())) {
      detectedLabName = lab;
      break;
    }
  }

  // 2. Detect Report Title
  let detectedTitle = 'Blood Test Report';
  if (normalizedText.includes('lipid')) {
    detectedTitle = 'Lipid Profile Test Report';
  } else if (normalizedText.includes('metabolic') || normalizedText.includes('diabetes')) {
    detectedTitle = 'Metabolic & Diabetes Panel';
  } else if (normalizedText.includes('liver')) {
    detectedTitle = 'Liver Function Panel (LFT)';
  } else if (normalizedText.includes('kidney') || normalizedText.includes('renal')) {
    detectedTitle = 'Kidney Function Panel (KFT)';
  } else if (normalizedText.includes('vitamin')) {
    detectedTitle = 'Vitamin & Mineral Assessment';
  } else if (normalizedText.includes('thyroid')) {
    detectedTitle = 'Thyroid Function Test';
  } else if (normalizedText.includes('comprehensive') || normalizedText.includes('checkup')) {
    detectedTitle = 'Comprehensive Health Check';
  }

  // 3. Detect Collection Date if mentioned
  let dateCollectedEpochMs = Date.now();
  const isoDateMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const dmyDateMatch = text.match(/\b(\d{1,2}[-\/](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[-\/]20\d{2})\b/i);
  const rawDateCandidate = isoDateMatch?.[1] || dmyDateMatch?.[1];
  if (rawDateCandidate) {
    const parsedEpoch = Date.parse(rawDateCandidate);
    if (!isNaN(parsedEpoch)) {
      dateCollectedEpochMs = parsedEpoch;
    }
  }

  // Capture the printed value and adjacent fields before interpreting any number.
  const detectedMeasurements = {};
  const extractedDetails = [];
  const measurementRecords = [];
  const lines = text.split(/\r?\n|;/).map(line => line
    .replace(/\|/g, ' ')
    .replace(/(\d)\s+[HL]\b(?=\s)/gi, '$1')
    .replace(/\s*\/\s*/g, '/'));
  for (const [bioId, aliases] of Object.entries(BIOMARKER_ALIASES)) {
    const id = normalizeBiomarkerId(bioId);
    const names = [...aliases, BIOMARKER_DICTIONARY[id]?.name].filter(Boolean).sort((a, b) => b.length - a.length)
      .map(alias => alias.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|');
    const row = new RegExp('(?:^|[|;])\\s*(?:' + names
      + ')(?![a-z0-9])(?:\\s*\\([a-zA-Z -]+\\))?\\s*[:=|\\t ]*([<>≤≥]=?\\s*[+-]?\\d[\\d.,]*|[+-]?\\d[\\d.,]*|non[- ]reactive|negative|positive|reactive|detected|not detected)(?![0-9.,])([^|;]*)', 'i');
    const match = lines.map(line => row.exec(line)).find(Boolean);
    if (!match) continue;
    const reportedValue = match[1].trim();
    const tail = match[2].trim();
    const candidateUnit = tail.match(/^[%\p{L}\d^µ]+(?:[/.^-][%\p{L}\d^µ]+)*(?=\s|$|\()/u)?.[0] || '';
    const reportedUnit = /^(?:ref|range|low|high|normal|abnormal|[HL])$/i.test(candidateUnit) || !/[%\p{L}]/u.test(candidateUnit)
      ? '' : candidateUnit;
    const afterUnit = tail.slice(reportedUnit.length).trim();
    const referenceRangeText = afterUnit.match(/(?:ref(?:erence)?(?:\s+range)?[:\s]+|^\(?\s*)((?:[<>≤≥]=?\s*)?[+-]?\d[\d.,]*(?:\s*(?:[-–—]|\bto\b)\s*[+-]?\d[\d.,]*)?)/i)?.[1] || '';
    measurementRecords.push({ biomarkerId: id, reportedValue, reportedUnit, referenceRangeText });

    const value = readNumber(reportedValue);
    if (value === null) continue;
    detectedMeasurements[id] = value;
    extractedDetails.push({
      biomarkerId: id, biomarkerName: BIOMARKER_DICTIONARY[id]?.name || id,
      detectedValue: value, unit: reportedUnit, confidence: null,
      status: 'UNKNOWN', statusLabel: 'Review extracted result'
    });
  }

  return {
    labName: detectedLabName,
    title: detectedTitle,
    dateCollectedEpochMs,
    dateNeedsReview: !rawDateCandidate || !Number.isFinite(Date.parse(rawDateCandidate)),
    measurementRecords,
    measurements: detectedMeasurements,
    extractedDetails,
    totalBiomarkersDetected: measurementRecords.length
  };
}

module.exports = {
  parseReportText
};
