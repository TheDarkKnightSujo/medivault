export type BiomarkerCategoryKey =
  | 'LIPIDS'
  | 'METABOLIC'
  | 'CBC'
  | 'VITAMINS'
  | 'THYROID'
  | 'LFT'
  | 'KFT';

export interface BiomarkerCatalogItem {
  id: string;
  name: string;
  shortName: string;
  category: BiomarkerCategoryKey;
  categoryLabel: string;
  unit: string;
  minMale: number;
  maxMale: number;
  minFemale: number;
  maxFemale: number;
  description: string;
}

export const BIOMARKER_CATALOG: BiomarkerCatalogItem[] = [
  // Lipids
  {
    id: 'chol_total',
    name: 'Total Cholesterol',
    shortName: 'Cholesterol',
    category: 'LIPIDS',
    categoryLabel: 'Lipid Profile',
    unit: 'mg/dL',
    minMale: 125,
    maxMale: 200,
    minFemale: 125,
    maxFemale: 200,
    description: 'Measures all types of cholesterol in your blood. Optimal levels protect against cardiovascular blockages.'
  },
  {
    id: 'hdl',
    name: 'HDL (Good Cholesterol)',
    shortName: 'HDL',
    category: 'LIPIDS',
    categoryLabel: 'Lipid Profile',
    unit: 'mg/dL',
    minMale: 40,
    maxMale: 60,
    minFemale: 50,
    maxFemale: 60,
    description: 'High-Density Lipoprotein removes bad cholesterol from arterial walls and transports it back to the liver.'
  },
  {
    id: 'ldl',
    name: 'LDL (Bad Cholesterol)',
    shortName: 'LDL',
    category: 'LIPIDS',
    categoryLabel: 'Lipid Profile',
    unit: 'mg/dL',
    minMale: 50,
    maxMale: 100,
    minFemale: 50,
    maxFemale: 100,
    description: 'Low-Density Lipoprotein can cause plaque buildup in arteries when elevated, increasing coronary risk.'
  },
  {
    id: 'triglycerides',
    name: 'Triglycerides',
    shortName: 'Triglycerides',
    category: 'LIPIDS',
    categoryLabel: 'Lipid Profile',
    unit: 'mg/dL',
    minMale: 35,
    maxMale: 150,
    minFemale: 35,
    maxFemale: 150,
    description: 'Fatty lipids from calories your body does not need right away. High levels correlate with metabolic syndrome.'
  },

  // Metabolic & Diabetes
  {
    id: 'glucose_fasting',
    name: 'Fasting Blood Sugar',
    shortName: 'Fasting Glucose',
    category: 'METABOLIC',
    categoryLabel: 'Metabolic & Diabetes',
    unit: 'mg/dL',
    minMale: 70,
    maxMale: 99,
    minFemale: 70,
    maxFemale: 99,
    description: 'Measures blood glucose after an 8-hour fast to screen for prediabetes and insulin resistance.'
  },
  {
    id: 'hba1c',
    name: 'HbA1c (Glycated Hb)',
    shortName: 'HbA1c',
    category: 'METABOLIC',
    categoryLabel: 'Metabolic & Diabetes',
    unit: '%',
    minMale: 4.0,
    maxMale: 5.6,
    minFemale: 4.0,
    maxFemale: 5.6,
    description: 'Reflects your average blood sugar levels over the past 2 to 3 months. Essential diabetes benchmark.'
  },

  // Vitamins & Minerals
  {
    id: 'vitamin_d',
    name: 'Vitamin D (25-OH)',
    shortName: 'Vitamin D',
    category: 'VITAMINS',
    categoryLabel: 'Vitamins & Minerals',
    unit: 'ng/mL',
    minMale: 30,
    maxMale: 100,
    minFemale: 30,
    maxFemale: 100,
    description: 'Essential for calcium absorption, bone strength, hormone synthesis, and immune resilience.'
  },
  {
    id: 'vitamin_b12',
    name: 'Vitamin B12',
    shortName: 'Vitamin B12',
    category: 'VITAMINS',
    categoryLabel: 'Vitamins & Minerals',
    unit: 'pg/mL',
    minMale: 200,
    maxMale: 900,
    minFemale: 200,
    maxFemale: 900,
    description: 'Vital nutrient for neurological conduction, DNA synthesis, and red blood cell production.'
  },

  // Complete Blood Count (CBC)
  {
    id: 'hemoglobin',
    name: 'Hemoglobin (Hb)',
    shortName: 'Hemoglobin',
    category: 'CBC',
    categoryLabel: 'Complete Blood Count',
    unit: 'g/dL',
    minMale: 13.8,
    maxMale: 17.2,
    minFemale: 12.1,
    maxFemale: 15.1,
    description: 'The protein in red blood cells that carries oxygen from your lungs to the rest of your body.'
  },
  {
    id: 'wbc',
    name: 'White Blood Cell Count (WBC)',
    shortName: 'WBC',
    category: 'CBC',
    categoryLabel: 'Complete Blood Count',
    unit: '10^3/µL',
    minMale: 4.0,
    maxMale: 11.0,
    minFemale: 4.0,
    maxFemale: 11.0,
    description: 'Immune system cells that defend against infections and inflammation.'
  },
  {
    id: 'rbc',
    name: 'Red Blood Cell Count (RBC)',
    shortName: 'RBC',
    category: 'CBC',
    categoryLabel: 'Complete Blood Count',
    unit: '10^6/µL',
    minMale: 4.7,
    maxMale: 6.1,
    minFemale: 4.2,
    maxFemale: 5.4,
    description: 'Oxygen-carrying cells in blood. Low levels indicate anemia; high levels may reflect dehydration.'
  },
  {
    id: 'platelets',
    name: 'Platelet Count',
    shortName: 'Platelets',
    category: 'CBC',
    categoryLabel: 'Complete Blood Count',
    unit: '10^3/µL',
    minMale: 150,
    maxMale: 450,
    minFemale: 150,
    maxFemale: 450,
    description: 'Cell fragments essential for blood clotting and wound healing.'
  },
  {
    id: 'hematocrit',
    name: 'Hematocrit (HCT)',
    shortName: 'Hematocrit',
    category: 'CBC',
    categoryLabel: 'Complete Blood Count',
    unit: '%',
    minMale: 40.7,
    maxMale: 50.3,
    minFemale: 36.1,
    maxFemale: 44.3,
    description: 'Proportion of blood volume occupied by red blood cells.'
  },

  // Thyroid
  {
    id: 'tsh',
    name: 'Thyroid Stimulating Hormone',
    shortName: 'TSH',
    category: 'THYROID',
    categoryLabel: 'Thyroid Profile',
    unit: 'mIU/L',
    minMale: 0.4,
    maxMale: 4.0,
    minFemale: 0.4,
    maxFemale: 4.0,
    description: 'Secreted by the pituitary gland to regulate thyroid hormone output.'
  },
  {
    id: 't3',
    name: 'Total T3 (Triiodothyronine)',
    shortName: 'T3',
    category: 'THYROID',
    categoryLabel: 'Thyroid Profile',
    unit: 'ng/dL',
    minMale: 80,
    maxMale: 200,
    minFemale: 80,
    maxFemale: 200,
    description: 'Active thyroid hormone governing basal metabolic rate and energy.'
  },
  {
    id: 't4',
    name: 'Total T4 (Thyroxine)',
    shortName: 'T4',
    category: 'THYROID',
    categoryLabel: 'Thyroid Profile',
    unit: 'µg/dL',
    minMale: 4.5,
    maxMale: 12.0,
    minFemale: 4.5,
    maxFemale: 12.0,
    description: 'Primary hormone produced by the thyroid gland.'
  },

  // Liver Function (LFT)
  {
    id: 'alt',
    name: 'ALT (SGPT)',
    shortName: 'ALT',
    category: 'LFT',
    categoryLabel: 'Liver Function (LFT)',
    unit: 'U/L',
    minMale: 7,
    maxMale: 56,
    minFemale: 7,
    maxFemale: 45,
    description: 'Liver enzyme; elevations often indicate hepatocellular stress or fatty liver.'
  },
  {
    id: 'ast',
    name: 'AST (SGOT)',
    shortName: 'AST',
    category: 'LFT',
    categoryLabel: 'Liver Function (LFT)',
    unit: 'U/L',
    minMale: 10,
    maxMale: 40,
    minFemale: 9,
    maxFemale: 32,
    description: 'Enzyme found in liver and muscle tissue used to evaluate liver health.'
  },
  {
    id: 'alp',
    name: 'Alkaline Phosphatase (ALP)',
    shortName: 'ALP',
    category: 'LFT',
    categoryLabel: 'Liver Function (LFT)',
    unit: 'U/L',
    minMale: 44,
    maxMale: 147,
    minFemale: 44,
    maxFemale: 147,
    description: 'Enzyme linked to bile ducts and bone turnover.'
  },
  {
    id: 'bilirubin_total',
    name: 'Total Bilirubin',
    shortName: 'Bilirubin',
    category: 'LFT',
    categoryLabel: 'Liver Function (LFT)',
    unit: 'mg/dL',
    minMale: 0.1,
    maxMale: 1.2,
    minFemale: 0.1,
    maxFemale: 1.2,
    description: 'Byproduct of red blood cell breakdown processed by the liver.'
  },

  // Kidney Function (KFT)
  {
    id: 'creatinine',
    name: 'Serum Creatinine',
    shortName: 'Creatinine',
    category: 'KFT',
    categoryLabel: 'Kidney Function (KFT)',
    unit: 'mg/dL',
    minMale: 0.74,
    maxMale: 1.35,
    minFemale: 0.59,
    maxFemale: 1.04,
    description: 'Waste product filtered by the kidneys; primary indicator of renal filtration.'
  },
  {
    id: 'bun',
    name: 'Blood Urea Nitrogen (BUN)',
    shortName: 'BUN',
    category: 'KFT',
    categoryLabel: 'Kidney Function (KFT)',
    unit: 'mg/dL',
    minMale: 7,
    maxMale: 20,
    minFemale: 7,
    maxFemale: 20,
    description: 'Measures nitrogen from urea in blood to evaluate kidney clearance and hydration.'
  },
  {
    id: 'uric_acid',
    name: 'Uric Acid',
    shortName: 'Uric Acid',
    category: 'KFT',
    categoryLabel: 'Kidney Function (KFT)',
    unit: 'mg/dL',
    minMale: 3.4,
    maxMale: 7.0,
    minFemale: 2.4,
    maxFemale: 6.0,
    description: 'Purine metabolism byproduct; high levels increase gout and kidney stone risk.'
  },
  {
    id: 'egfr',
    name: 'eGFR',
    shortName: 'eGFR',
    category: 'KFT',
    categoryLabel: 'Kidney Function (KFT)',
    unit: 'mL/min/1.73m²',
    minMale: 90,
    maxMale: 140,
    minFemale: 90,
    maxFemale: 140,
    description: 'Estimated Glomerular Filtration Rate measuring overall kidney filtration capacity.'
  }
];

export const CATEGORY_TABS: Array<{ id: 'ALL' | BiomarkerCategoryKey; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'LIPIDS', label: 'Lipids' },
  { id: 'METABOLIC', label: 'Metabolic' },
  { id: 'CBC', label: 'CBC' },
  { id: 'VITAMINS', label: 'Vitamins' },
  { id: 'THYROID', label: 'Thyroid' },
  { id: 'LFT', label: 'Liver (LFT)' },
  { id: 'KFT', label: 'Kidney (KFT)' }
];

export function normalizeFrontendBiomarkerId(id: string): string {
  const lower = id.trim().toLowerCase();
  if (lower === 'b12') return 'vitamin_b12';
  if (lower === 'sgpt') return 'alt';
  if (lower === 'sgot') return 'ast';
  return lower;
}

export function getBiomarkerTargetRange(item: BiomarkerCatalogItem, isMale: boolean): { min: number; max: number; text: string } {
  const min = isMale ? item.minMale : item.minFemale;
  const max = isMale ? item.maxMale : item.maxFemale;
  return { min, max, text: `${min} - ${max}` };
}
