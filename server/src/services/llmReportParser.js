// MediVault LLM Medical Report Parsing Service (Pillar 1)
// Multi-tier Waterfall: Groq -> Google Gemini Flash (Text & Multimodal Vision) -> Deterministic Regex Fallback

const { BIOMARKER_DICTIONARY, normalizeBiomarkerId } = require('./biomarkerEvaluator');
const { parseReportText } = require('./ocrReportParser');

const BIOMARKER_PROMPT_KEYS = `
- chol_total: Total Cholesterol (mg/dL)
- hdl: High-Density Lipoprotein / HDL (mg/dL)
- ldl: Low-Density Lipoprotein / LDL (mg/dL)
- triglycerides: Triglycerides (mg/dL)
- glucose_fasting: Fasting Blood Sugar / Glucose (mg/dL)
- hba1c: Glycated Hemoglobin / HbA1c (%)
- hemoglobin: Hemoglobin / Hb (g/dL)
- wbc: White Blood Cell Count / WBC (10^3/uL)
- rbc: Red Blood Cell Count / RBC (10^6/uL)
- platelets: Platelet Count (10^3/uL)
- hematocrit: Hematocrit / PCV (%)
- vitamin_d: 25-OH Vitamin D (ng/mL)
- vitamin_b12: Vitamin B12 (pg/mL)
- tsh: Thyroid Stimulating Hormone (mIU/L)
- t3: Total T3 (ng/dL)
- t4: Total T4 (ug/dL)
- alt: ALT / SGPT (U/L)
- ast: AST / SGOT (U/L)
- alp: Alkaline Phosphatase / ALP (U/L)
- bilirubin_total: Total Bilirubin (mg/dL)
- creatinine: Serum Creatinine (mg/dL)
- bun: Blood Urea Nitrogen / BUN (mg/dL)
- uric_acid: Uric Acid (mg/dL)
- egfr: eGFR (mL/min/1.73m2)
`;

const JSON_SCHEMA_INSTRUCTIONS = `
You are a deterministic medical laboratory report parser.
Extract the clinical report information and numeric biomarker test values from the report below.
Strictly return a valid JSON object matching this exact schema:

{
  "title": "Report title (e.g. 'Lipid Profile & Glucose Panel', 'Comprehensive Metabolic Panel')",
  "labName": "Diagnostic Laboratory name (e.g. 'Apollo Diagnostics', 'Metropolis Healthcare', 'Quest Diagnostics')",
  "dateCollected": "YYYY-MM-DD or standard collection date if mentioned, else null",
  "measurementRecords": [ { "biomarkerId": "canonical test ID", "reportedValue": "printed result", "reportedUnit": "printed unit or empty string", "referenceRangeText": "printed interval or empty string" } ],
  "measurements": {
    "chol_total": number or null,
    "hdl": number or null,
    "ldl": number or null,
    "triglycerides": number or null,
    "glucose_fasting": number or null,
    "hba1c": number or null,
    "hemoglobin": number or null,
    "wbc": number or null,
    "rbc": number or null,
    "platelets": number or null,
    "hematocrit": number or null,
    "vitamin_d": number or null,
    "vitamin_b12": number or null,
    "tsh": number or null,
    "t3": number or null,
    "t4": number or null,
    "alt": number or null,
    "ast": number or null,
    "alp": number or null,
    "bilirubin_total": number or null,
    "creatinine": number or null,
    "bun": number or null,
    "uric_acid": number or null,
    "egfr": number or null
  }
}

Important parsing rules:
1. ONLY return pure JSON. Do not include extra conversational text.
2. Measurements MUST be numeric values (e.g. 218.5), NEVER strings with units.
3. If a biomarker is not present in the report, set its value to null. Leave dateCollected blank unless a collection date is printed.
4. Include a "measurementRecords" array with objects containing "biomarkerId", "reportedValue",
   "reportedUnit", and "referenceRangeText". Transcribe the printed result, including comparators and
   qualitative results, without converting it. Leave missing units and reference ranges blank.
5. Only extract biomarkers present in this list:
${BIOMARKER_PROMPT_KEYS}
`;

function buildPrompt(rawText) {
  return `${JSON_SCHEMA_INSTRUCTIONS}\nRaw text to parse:\n"""\n${rawText}\n"""`;
}

function cleanJsonString(content) {
  let str = (content || '').trim();
  if (str.startsWith('```json')) {
    str = str.substring(7);
  } else if (str.startsWith('```')) {
    str = str.substring(3);
  }
  if (str.endsWith('```')) {
    str = str.substring(0, str.length - 3);
  }
  return str.trim();
}

/**
 * Tier 1: Groq API Parser
 */
async function parseWithGroq(rawText) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is missing in environment variables.');
  }

  const prompt = buildPrompt(rawText);
  const models = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];
  let lastError = null;

  for (const model of models) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: 'You are a deterministic medical JSON extraction engine. Always output pure, valid JSON without markdown wrapping.'
            },
            { role: 'user', content: prompt }
          ],
          temperature: 0.0
        })
      });

      if (!response.ok) {
        throw new Error(`Groq model ${model} error (${response.status})`);
      }

      const data = await response.json();
      const rawContent = data.choices?.[0]?.message?.content;
      if (!rawContent) {
        throw new Error(`Groq model ${model} returned empty content.`);
      }

      return JSON.parse(cleanJsonString(rawContent));
    } catch (err) {
      lastError = err;
      console.warn(`[llmReportParser] Groq model ${model} attempt failed:`);
    }
  }

  throw lastError || new Error('All Groq models failed.');
}

/**
 * Tier 2: Google Gemini Flash Parser (Text)
 */
async function parseWithGemini(rawText) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in environment variables.');
  }

  const prompt = buildPrompt(rawText);
  const models = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.6-flash', 'gemini-flash-latest'];
  let lastError = null;

  for (const model of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.0,
            responseMimeType: 'application/json'
          }
        })
      });

      if (!response.ok) {
        throw new Error(`Gemini model ${model} error (${response.status})`);
      }

      const data = await response.json();
      const candidate = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!candidate) {
        throw new Error(`Gemini model ${model} returned empty candidate content.`);
      }

      return JSON.parse(cleanJsonString(candidate));
    } catch (err) {
      lastError = err;
      console.warn(`[llmReportParser] Gemini model ${model} attempt failed:`);
    }
  }

  throw lastError || new Error('All Gemini models failed.');
}

/**
 * Multimodal Gemini Vision Parser for scanned PDFs or lab report photos.
 */
async function parseWithGeminiVision(base64Data, mimeType = 'image/jpeg') {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in environment variables.');
  }

  const models = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-latest'];
  let lastError = null;

  for (const model of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: `${JSON_SCHEMA_INSTRUCTIONS}\nParse the attached medical lab report document. Also include an "extractedText" JSON string transcribing the visible report text, retaining line breaks where possible.` },
              {
                inlineData: {
                  mimeType,
                  data: base64Data
                }
              }
            ]
          }],
          generationConfig: {
            temperature: 0.0,
            responseMimeType: 'application/json'
          }
        })
      });

      if (!response.ok) {
        throw new Error(`Gemini Vision ${model} error (${response.status})`);
      }

      const data = await response.json();
      const candidate = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!candidate) {
        throw new Error(`Gemini Vision ${model} returned empty candidate content.`);
      }

      return JSON.parse(cleanJsonString(candidate));
    } catch (err) {
      lastError = err;
      console.warn(`[llmReportParser] Gemini Vision ${model} failed:`);
    }
  }

  throw lastError || new Error('All Gemini Vision models failed.');
}

/**
 * Normalizes raw LLM output and enriches it with biomarker dictionary metadata & reference evaluations.
 */
function normalizeAndEnrich(parsedJson, provider = 'groq', isMale = true, rawText = '') {
  const cleanMeasurements = {};
  const extractedDetails = [];

  const rawMeasurements = parsedJson.measurements || {};
  for (const [key, val] of Object.entries(rawMeasurements)) {
    if (val !== null && val !== undefined && val !== '' && !isNaN(Number(val))) {
      const canonicalId = normalizeBiomarkerId(key);
      const numVal = Number(val);
      cleanMeasurements[canonicalId] = numVal;

      const def = BIOMARKER_DICTIONARY[canonicalId];

      extractedDetails.push({
        biomarkerId: canonicalId,
        biomarkerName: def ? def.name : canonicalId,
        detectedValue: numVal,
        unit: '',
        confidence: null,
        status: 'UNKNOWN',
        statusLabel: 'Review extracted result'
      });
    }
  }

  let dateEpoch = Date.now();
  if (parsedJson.dateCollected) {
    const parsedEpoch = Date.parse(parsedJson.dateCollected);
    if (!isNaN(parsedEpoch)) dateEpoch = parsedEpoch;
  }

  const measurementRecords = new Map();
  // Numeric-only provider output remains reviewable with unknown units and ranges.
  for (const [biomarkerId, value] of Object.entries(cleanMeasurements)) {
    measurementRecords.set(biomarkerId, { biomarkerId, reportedValue: String(value), reportedUnit: '', referenceRangeText: '' });
  }
  if (Array.isArray(parsedJson.measurementRecords)) {
    for (const item of parsedJson.measurementRecords) {
      const id = normalizeBiomarkerId(item?.biomarkerId);
      if (Object.hasOwn(BIOMARKER_DICTIONARY, id) && (typeof item.reportedValue === 'string' && item.reportedValue.trim() || Number.isFinite(item.reportedValue))) {
        measurementRecords.set(id, {
          biomarkerId: id, reportedValue: String(item.reportedValue),
          reportedUnit: typeof item.reportedUnit === 'string' ? item.reportedUnit : '',
          referenceRangeText: typeof item.referenceRangeText === 'string' ? item.referenceRangeText : ''
        });
      }
    }
  }
  for (const literal of parseReportText(rawText).measurementRecords) {
    const existing = measurementRecords.get(literal.biomarkerId);
    const proposed = existing?.reportedValue === literal.reportedValue ? existing : null;
    measurementRecords.set(literal.biomarkerId, {
      ...literal,
      reportedUnit: literal.reportedUnit || proposed?.reportedUnit || '',
      referenceRangeText: literal.referenceRangeText || proposed?.referenceRangeText || ''
    });
  }

  return {
    labName: parsedJson.labName || 'Standard Diagnostics',
    title: parsedJson.title || 'Blood Test Report',
    dateCollectedEpochMs: dateEpoch,
    dateNeedsReview: !parsedJson.dateCollected || !Number.isFinite(Date.parse(parsedJson.dateCollected)),
    measurementRecords: [...measurementRecords.values()],
    measurements: cleanMeasurements,
    extractedDetails,
    totalBiomarkersDetected: measurementRecords.size,
    ...(typeof parsedJson.extractedText === 'string' && { extractedText: parsedJson.extractedText }),
    parsedBy: provider
  };
}

/**
 * Master parser orchestrator implementing the multi-tier waterfall:
 * Groq -> Gemini Flash -> Regex Fallback
 */
async function parseMedicalReport(rawText, options = {}) {
  const isMale = options.isMale !== undefined ? Boolean(options.isMale) : true;

  if (process.env.GROQ_API_KEY) {
    try {
      console.log('[llmReportParser] Attempting Groq parsing...');
      const groqResult = await parseWithGroq(rawText);
      console.log('[llmReportParser] Groq parsing succeeded!');
      return normalizeAndEnrich(groqResult, 'groq', isMale, rawText);
    } catch (groqErr) {
      console.warn('[llmReportParser] Groq parsing failed:');
    }
  }

  if (process.env.GEMINI_API_KEY) {
    try {
      console.log('[llmReportParser] Attempting Google Gemini Flash parsing...');
      const geminiResult = await parseWithGemini(rawText);
      console.log('[llmReportParser] Gemini Flash parsing succeeded!');
      return normalizeAndEnrich(geminiResult, 'gemini', isMale, rawText);
    } catch (geminiErr) {
      console.warn('[llmReportParser] Gemini Flash parsing failed:');
    }
  }

  console.log('[llmReportParser] Falling back to deterministic regex parser...');
  const regexResult = parseReportText(rawText, { isMale });
  return {
    ...regexResult,
    parsedBy: 'regex'
  };
}

async function parseMedicalDocumentWithVision(base64Data, mimeType, options = {}) {
  const isMale = options.isMale !== undefined ? Boolean(options.isMale) : true;
  const result = await parseWithGeminiVision(base64Data, mimeType);
  return normalizeAndEnrich(result, 'gemini_vision', isMale, typeof result.extractedText === 'string' ? result.extractedText : '');
}

module.exports = {
  parseMedicalReport,
  parseMedicalDocumentWithVision,
  parseWithGroq,
  parseWithGemini,
  parseWithGeminiVision,
  normalizeAndEnrich
};
