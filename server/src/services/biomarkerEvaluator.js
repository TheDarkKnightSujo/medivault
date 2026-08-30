// Biomarker Evaluation Engine for MediVault
const BIOMARKER_DICTIONARY = {
  "chol_total": {
    id: "chol_total",
    name: "Total Cholesterol",
    category: "Lipid Profile",
    unit: "mg/dL",
    minMale: 125.0,
    maxMale: 200.0,
    minFemale: 125.0,
    maxFemale: 200.0
  },
  "hdl": {
    id: "hdl",
    name: "HDL (Good Cholesterol)",
    category: "Lipid Profile",
    unit: "mg/dL",
    minMale: 40.0,
    maxMale: 60.0,
    minFemale: 50.0,
    maxFemale: 60.0
  },
  "ldl": {
    id: "ldl",
    name: "LDL (Bad Cholesterol)",
    category: "Lipid Profile",
    unit: "mg/dL",
    minMale: 50.0,
    maxMale: 100.0,
    minFemale: 50.0,
    maxFemale: 100.0
  },
  "triglycerides": {
    id: "triglycerides",
    name: "Triglycerides",
    category: "Lipid Profile",
    unit: "mg/dL",
    minMale: 35.0,
    maxMale: 150.0,
    minFemale: 35.0,
    maxFemale: 150.0
  },
  "glucose_fasting": {
    id: "glucose_fasting",
    name: "Fasting Blood Sugar",
    category: "Metabolic & Diabetes",
    unit: "mg/dL",
    minMale: 70.0,
    maxMale: 99.0,
    minFemale: 70.0,
    maxFemale: 99.0
  },
  "hba1c": {
    id: "hba1c",
    name: "HbA1c (Glycated Hemoglobin)",
    category: "Metabolic & Diabetes",
    unit: "%",
    minMale: 4.0,
    maxMale: 5.6,
    minFemale: 4.0,
    maxFemale: 5.6
  },
  "hemoglobin": {
    id: "hemoglobin",
    name: "Hemoglobin (Hb)",
    category: "Complete Blood Count",
    unit: "g/dL",
    minMale: 13.8,
    maxMale: 17.2,
    minFemale: 12.1,
    maxFemale: 15.1
  },
  "vitamin_d": {
    id: "vitamin_d",
    name: "Vitamin D (25-OH)",
    category: "Vitamins & Minerals",
    unit: "ng/mL",
    minMale: 30.0,
    maxMale: 100.0,
    minFemale: 30.0,
    maxFemale: 100.0
  },
  "vitamin_b12": {
    id: "vitamin_b12",
    name: "Vitamin B12",
    category: "Vitamins & Minerals",
    unit: "pg/mL",
    minMale: 200.0,
    maxMale: 900.0,
    minFemale: 200.0,
    maxFemale: 900.0
  },
  "tsh": {
    id: "tsh",
    name: "Thyroid Stimulating Hormone (TSH)",
    category: "Thyroid Profile",
    unit: "mIU/L",
    minMale: 0.4,
    maxMale: 4.0,
    minFemale: 0.4,
    maxFemale: 4.0
  }
};

function evaluateBiomarker(id, val, isMale = true) {
  const def = BIOMARKER_DICTIONARY[id];
  if (!def) {
    return { status: "OPTIMAL", label: "Normal", minNormal: null, maxNormal: null };
  }

  const minVal = isMale ? def.minMale : def.minFemale;
  const maxVal = isMale ? def.maxMale : def.maxFemale;

  let status = "OPTIMAL";
  let label = "Optimal";

  if (minVal !== null && val < minVal) {
    status = val < minVal * 0.7 ? "CRITICAL_LOW" : "LOW";
    label = status === "CRITICAL_LOW" ? "Critical Low" : "Low";
  } else if (maxVal !== null && val > maxVal) {
    status = val > maxVal * 1.3 ? "CRITICAL_HIGH" : "ELEVATED";
    label = status === "CRITICAL_HIGH" ? "Critical High" : "Elevated";
  }

  return { status, label, minNormal: minVal, maxNormal: maxVal };
}

module.exports = {
  BIOMARKER_DICTIONARY,
  evaluateBiomarker
};
