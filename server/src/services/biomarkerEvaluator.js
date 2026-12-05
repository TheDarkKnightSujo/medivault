// Biomarker Evaluation Engine for MediVault
const BIOMARKER_DICTIONARY = {
  // Lipid Profile
  chol_total: {
    id: 'chol_total',
    name: 'Total Cholesterol',
    category: 'Lipid Profile',
    unit: 'mg/dL',
    minMale: 125.0,
    maxMale: 200.0,
    minFemale: 125.0,
    maxFemale: 200.0
  },
  hdl: {
    id: 'hdl',
    name: 'HDL (Good Cholesterol)',
    category: 'Lipid Profile',
    unit: 'mg/dL',
    minMale: 40.0,
    maxMale: 60.0,
    minFemale: 50.0,
    maxFemale: 60.0
  },
  ldl: {
    id: 'ldl',
    name: 'LDL (Bad Cholesterol)',
    category: 'Lipid Profile',
    unit: 'mg/dL',
    minMale: 50.0,
    maxMale: 100.0,
    minFemale: 50.0,
    maxFemale: 100.0
  },
  triglycerides: {
    id: 'triglycerides',
    name: 'Triglycerides',
    category: 'Lipid Profile',
    unit: 'mg/dL',
    minMale: 35.0,
    maxMale: 150.0,
    minFemale: 35.0,
    maxFemale: 150.0
  },

  // Metabolic & Diabetes
  glucose_fasting: {
    id: 'glucose_fasting',
    name: 'Fasting Blood Sugar',
    category: 'Metabolic & Diabetes',
    unit: 'mg/dL',
    minMale: 70.0,
    maxMale: 99.0,
    minFemale: 70.0,
    maxFemale: 99.0
  },
  hba1c: {
    id: 'hba1c',
    name: 'HbA1c (Glycated Hemoglobin)',
    category: 'Metabolic & Diabetes',
    unit: '%',
    minMale: 4.0,
    maxMale: 5.6,
    minFemale: 4.0,
    maxFemale: 5.6
  },

  // Complete Blood Count (CBC)
  hemoglobin: {
    id: 'hemoglobin',
    name: 'Hemoglobin (Hb)',
    category: 'Complete Blood Count',
    unit: 'g/dL',
    minMale: 13.8,
    maxMale: 17.2,
    minFemale: 12.1,
    maxFemale: 15.1
  },
  wbc: {
    id: 'wbc',
    name: 'White Blood Cell Count (WBC)',
    category: 'Complete Blood Count',
    unit: '10^3/µL',
    minMale: 4.0,
    maxMale: 11.0,
    minFemale: 4.0,
    maxFemale: 11.0
  },
  rbc: {
    id: 'rbc',
    name: 'Red Blood Cell Count (RBC)',
    category: 'Complete Blood Count',
    unit: '10^6/µL',
    minMale: 4.7,
    maxMale: 6.1,
    minFemale: 4.2,
    maxFemale: 5.4
  },
  platelets: {
    id: 'platelets',
    name: 'Platelet Count',
    category: 'Complete Blood Count',
    unit: '10^3/µL',
    minMale: 150.0,
    maxMale: 450.0,
    minFemale: 150.0,
    maxFemale: 450.0
  },
  hematocrit: {
    id: 'hematocrit',
    name: 'Hematocrit (HCT)',
    category: 'Complete Blood Count',
    unit: '%',
    minMale: 40.7,
    maxMale: 50.3,
    minFemale: 36.1,
    maxFemale: 44.3
  },

  // Vitamins & Minerals
  vitamin_d: {
    id: 'vitamin_d',
    name: 'Vitamin D (25-OH)',
    category: 'Vitamins & Minerals',
    unit: 'ng/mL',
    minMale: 30.0,
    maxMale: 100.0,
    minFemale: 30.0,
    maxFemale: 100.0
  },
  vitamin_b12: {
    id: 'vitamin_b12',
    name: 'Vitamin B12',
    category: 'Vitamins & Minerals',
    unit: 'pg/mL',
    minMale: 200.0,
    maxMale: 900.0,
    minFemale: 200.0,
    maxFemale: 900.0
  },
  b12: {
    id: 'b12',
    name: 'Vitamin B12',
    category: 'Vitamins & Minerals',
    unit: 'pg/mL',
    minMale: 200.0,
    maxMale: 900.0,
    minFemale: 200.0,
    maxFemale: 900.0
  },

  // Thyroid Profile
  tsh: {
    id: 'tsh',
    name: 'Thyroid Stimulating Hormone (TSH)',
    category: 'Thyroid Profile',
    unit: 'mIU/L',
    minMale: 0.4,
    maxMale: 4.0,
    minFemale: 0.4,
    maxFemale: 4.0
  },
  t3: {
    id: 't3',
    name: 'Total T3 (Triiodothyronine)',
    category: 'Thyroid Profile',
    unit: 'ng/dL',
    minMale: 80.0,
    maxMale: 200.0,
    minFemale: 80.0,
    maxFemale: 200.0
  },
  t4: {
    id: 't4',
    name: 'Total T4 (Thyroxine)',
    category: 'Thyroid Profile',
    unit: 'µg/dL',
    minMale: 4.5,
    maxMale: 12.0,
    minFemale: 4.5,
    maxFemale: 12.0
  },

  // Liver Function Tests (LFT)
  alt: {
    id: 'alt',
    name: 'ALT (SGPT)',
    category: 'Liver Function (LFT)',
    unit: 'U/L',
    minMale: 7.0,
    maxMale: 56.0,
    minFemale: 7.0,
    maxFemale: 45.0
  },
  ast: {
    id: 'ast',
    name: 'AST (SGOT)',
    category: 'Liver Function (LFT)',
    unit: 'U/L',
    minMale: 10.0,
    maxMale: 40.0,
    minFemale: 9.0,
    maxFemale: 32.0
  },
  alp: {
    id: 'alp',
    name: 'Alkaline Phosphatase (ALP)',
    category: 'Liver Function (LFT)',
    unit: 'U/L',
    minMale: 44.0,
    maxMale: 147.0,
    minFemale: 44.0,
    maxFemale: 147.0
  },
  bilirubin_total: {
    id: 'bilirubin_total',
    name: 'Total Bilirubin',
    category: 'Liver Function (LFT)',
    unit: 'mg/dL',
    minMale: 0.1,
    maxMale: 1.2,
    minFemale: 0.1,
    maxFemale: 1.2
  },

  // Kidney Function Tests (KFT)
  creatinine: {
    id: 'creatinine',
    name: 'Serum Creatinine',
    category: 'Kidney Function (KFT)',
    unit: 'mg/dL',
    minMale: 0.74,
    maxMale: 1.35,
    minFemale: 0.59,
    maxFemale: 1.04
  },
  bun: {
    id: 'bun',
    name: 'Blood Urea Nitrogen (BUN)',
    category: 'Kidney Function (KFT)',
    unit: 'mg/dL',
    minMale: 7.0,
    maxMale: 20.0,
    minFemale: 7.0,
    maxFemale: 20.0
  },
  uric_acid: {
    id: 'uric_acid',
    name: 'Uric Acid',
    category: 'Kidney Function (KFT)',
    unit: 'mg/dL',
    minMale: 3.4,
    maxMale: 7.0,
    minFemale: 2.4,
    maxFemale: 6.0
  },
  egfr: {
    id: 'egfr',
    name: 'eGFR',
    category: 'Kidney Function (KFT)',
    unit: 'mL/min/1.73m²',
    minMale: 90.0,
    maxMale: 140.0,
    minFemale: 90.0,
    maxFemale: 140.0
  }
};

function normalizeBiomarkerId(id) {
  if (!id || typeof id !== 'string') return id;
  const lower = id.trim().toLowerCase();
  if (lower === 'b12') return 'vitamin_b12';
  if (lower === 'sgpt') return 'alt';
  if (lower === 'sgot') return 'ast';
  return lower;
}

function evaluateBiomarker(id, val, isMale = true) {
  const canonicalId = normalizeBiomarkerId(id);
  const def = BIOMARKER_DICTIONARY[canonicalId] || BIOMARKER_DICTIONARY[id];
  if (!def) {
    return { status: 'OPTIMAL', label: 'Normal', minNormal: null, maxNormal: null };
  }

  const minVal = isMale ? def.minMale : def.minFemale;
  const maxVal = isMale ? def.maxMale : def.maxFemale;

  let status = 'OPTIMAL';
  let label = 'Optimal';

  if (minVal !== null && val < minVal) {
    status = val < minVal * 0.7 ? 'CRITICAL_LOW' : 'LOW';
    label = status === 'CRITICAL_LOW' ? 'Critical Low' : 'Low';
  } else if (maxVal !== null && val > maxVal) {
    status = val > maxVal * 1.3 ? 'CRITICAL_HIGH' : 'ELEVATED';
    label = status === 'CRITICAL_HIGH' ? 'Critical High' : 'Elevated';
  }

  return { status, label, minNormal: minVal, maxNormal: maxVal };
}

module.exports = {
  BIOMARKER_DICTIONARY,
  normalizeBiomarkerId,
  evaluateBiomarker
};
