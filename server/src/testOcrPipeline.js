// Automated Verification Script for MediVault Pillar 1 Pipeline
// Verifies Tesseract v7, PDF Parser, Groq Llama 3.3, Gemini Flash, and End-to-End Ingestion

require('dotenv').config();
const { createWorker } = require('tesseract.js');
const pdfParse = require('pdf-parse');
const { parseMedicalReport, parseWithGroq, parseWithGemini } = require('./services/llmReportParser');

const SAMPLE_LAB_TEXT = `
APOLLO DIAGNOSTICS - CLINICAL BIOCHEMISTRY REPORT
Patient: Ramesh Kumar | Age: 45 | Gender: Male
Collection Date: 2026-09-18

LIPID PROFILE
Total Cholesterol: 235.0 mg/dL    (Desirable: < 200)
HDL Cholesterol: 42.0 mg/dL      (Optimal: > 40)
LDL Cholesterol: 148.0 mg/dL     (Optimal: < 100)
Triglycerides: 185.0 mg/dL       (Normal: < 150)

METABOLIC PANEL
Fasting Blood Sugar: 108.0 mg/dL (Normal: 70 - 99)
HbA1c: 6.2 %                     (Normal: < 5.7)

VITAMINS & THYROID
25-OH Vitamin D: 16.5 ng/mL      (Deficiency: < 20)
TSH: 2.85 mIU/L                  (Normal: 0.4 - 4.2)
`;

// Minimal valid single-page PDF containing searchable text
function createMinimalPdfBuffer(textContent) {
  const stream = `BT /F1 12 Tf 72 712 Td (${textContent.replace(/[()]/g, '')}) Tj ET`;
  const pdfString = [
    '%PDF-1.4',
    '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj',
    '2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj',
    '3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources <</Font <</F1 5 0 R>>>>>> endobj',
    `4 0 obj <</Length ${stream.length}>> stream\n${stream}\nendstream endobj`,
    '5 0 obj <</Type /Font /Subtype /Type1 /BaseFont /Helvetica>> endobj',
    'xref',
    '0 6',
    '0000000000 65535 f ',
    '0000000010 00000 n ',
    '0000000060 00000 n ',
    '0000000117 00000 n ',
    '0000000240 00000 n ',
    '0000000340 00000 n ',
    'trailer <</Size 6 /Root 1 0 R>>',
    'startxref',
    '415',
    '%%EOF'
  ].join('\n');
  return Buffer.from(pdfString, 'utf-8');
}

async function runPipelineVerification() {
  console.log('========================================================');
  console.log('   MEDIVAULT PILLAR 1 PIPELINE VERIFICATION SUITE       ');
  console.log('========================================================\n');

  let passes = 0;
  let totalTests = 5;

  // Test 1: Tesseract.js v7 Worker Initialization
  console.log('[Test 1/5] Verifying Tesseract.js v7 Worker Initialization...');
  try {
    const worker = await createWorker('eng');
    if (typeof worker.recognize === 'function') {
      console.log('  ✅ SUCCESS: Tesseract v7 worker created & initialized cleanly.');
      await worker.terminate();
      passes++;
    } else {
      console.error('  ❌ FAILED: Worker does not have recognize function.');
    }
  } catch (err) {
    console.error('  ❌ FAILED: Tesseract initialization error:', err.message);
  }

  // Test 2: PDF Parser Ingestion
  console.log('\n[Test 2/5] Verifying PDF Digital Text Extraction (pdf-parse)...');
  try {
    const pdfBuf = createMinimalPdfBuffer('Apollo Diagnostics Fasting Glucose: 105 mg/dL Total Cholesterol: 220 mg/dL');
    let extracted = '';
    if (typeof pdfParse === 'function') {
      const res = await pdfParse(pdfBuf);
      extracted = res.text || '';
    } else if (pdfParse && pdfParse.PDFParse) {
      const parser = new pdfParse.PDFParse({ data: pdfBuf });
      const res = await parser.getText();
      extracted = res.text || '';
      await parser.destroy();
    }
    if (extracted && extracted.includes('Cholesterol')) {
      console.log('  ✅ SUCCESS: pdf-parse extracted clinical text successfully.');
      console.log(`     Sample extracted: "${extracted.trim().substring(0, 70)}..."`);
      passes++;
    } else {
      console.error('  ❌ FAILED: pdf-parse did not extract expected text.');
    }
  } catch (err) {
    console.error('  ❌ FAILED: PDF parsing error:', err.message);
  }

  // Test 3: Groq LLM Medical Parser (Primary Tier)
  console.log('\n[Test 3/5] Verifying Groq Llama 3.3 / GPT-OSS Medical Parser...');
  try {
    const groqResult = await parseWithGroq(SAMPLE_LAB_TEXT);
    if (groqResult && groqResult.measurements && groqResult.measurements.chol_total === 235) {
      console.log('  ✅ SUCCESS: Groq extracted exact structured clinical measurements:');
      console.log('     Lab Name:', groqResult.labName);
      console.log('     Title:', groqResult.title);
      console.log('     Measurements:', JSON.stringify(groqResult.measurements));
      passes++;
    } else {
      console.error('  ❌ FAILED: Groq output missing expected biomarkers:', groqResult);
    }
  } catch (err) {
    console.error('  ❌ FAILED: Groq parsing error:', err.message);
  }

  // Test 4: Gemini Flash LLM Medical Parser (Secondary Tier)
  console.log('\n[Test 4/5] Verifying Google Gemini Flash 3.6 Medical Parser...');
  try {
    const geminiResult = await parseWithGemini(SAMPLE_LAB_TEXT);
    if (geminiResult && geminiResult.measurements && (geminiResult.measurements.chol_total === 235 || geminiResult.measurements.glucose_fasting === 108)) {
      console.log('  ✅ SUCCESS: Gemini Flash extracted structured clinical measurements:');
      console.log('     Lab Name:', geminiResult.labName);
      console.log('     Measurements:', JSON.stringify(geminiResult.measurements));
      passes++;
    } else {
      console.error('  ❌ FAILED: Gemini Flash output missing expected biomarkers:', geminiResult);
    }
  } catch (err) {
    console.error('  ❌ FAILED: Gemini Flash parsing error:', err.message);
  }

  // Test 5: Full Waterfall Orchestrator & Biomarker Evaluation Engine
  console.log('\n[Test 5/5] Verifying parseMedicalReport & Clinical Evaluation Engine...');
  try {
    const report = await parseMedicalReport(SAMPLE_LAB_TEXT, { isMale: true });
    if (
      report.totalBiomarkersDetected >= 5 &&
      report.extractedDetails.length > 0 &&
      (report.parsedBy === 'groq' || report.parsedBy === 'gemini')
    ) {
      console.log(`  ✅ SUCCESS: Full pipeline resolved via [${report.parsedBy.toUpperCase()}]`);
      console.log(`     Total Biomarkers Detected: ${report.totalBiomarkersDetected}`);
      console.log('     Sample Evaluated Biomarkers:');
      report.extractedDetails.slice(0, 4).forEach(b => {
        console.log(`       - ${b.biomarkerName}: ${b.detectedValue} ${b.unit} [${b.statusLabel}] (Confidence: ${b.confidence * 100}%)`);
      });
      passes++;
    } else {
      console.error('  ❌ FAILED: Report structure incomplete:', report);
    }
  } catch (err) {
    console.error('  ❌ FAILED: parseMedicalReport error:', err.message);
  }

  console.log('\n========================================================');
  console.log(`   PILLAR 1 TEST RESULTS: ${passes}/${totalTests} TESTS PASSED`);
  console.log('========================================================\n');

  if (passes === totalTests) {
    console.log('🎉 ALL PILLAR 1 REQUIREMENTS ARE 100% OPERATIONAL!');
    process.exit(0);
  } else {
    console.error('⚠️ Some tests failed. Please review the errors above.');
    process.exit(1);
  }
}

runPipelineVerification();
