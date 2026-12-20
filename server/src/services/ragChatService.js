// MediVault Clinical RAG Chat Service (Pillar 3)
// Combines Neon DB pgvector Cosine Search + Multi-tier LLM (Groq / Gemini)

require('dotenv').config();
const { embedQuery, getEmbeddingProvider } = require('./embeddingService');
const dbQueries = require('../db/queries');

/**
 * Builds system prompt with clinical guidelines & retrieved records grounding
 */
function buildRagSystemPrompt(profile, retrievedChunks) {
  const profileInfo = profile
    ? `Patient: ${profile.name || 'Primary Patient'} | Gender: ${profile.isMale ? 'Male' : 'Female'} | Age: ${profile.age || 'N/A'} | Blood Group: ${profile.bloodGroup || 'N/A'}${profile.medicalNotes ? ` | Clinical Notes: ${profile.medicalNotes}` : ''}`
    : 'Patient: Registered User';

  let contextBlocks = '';
  if (retrievedChunks.length === 0) {
    contextBlocks = 'NO RELEVANT MEDICAL REPORT RECORDS FOUND IN DATABASE.';
  } else {
    retrievedChunks.forEach((c, idx) => {
      const dateStr = c.dateCollectedEpochMs
        ? new Date(Number(c.dateCollectedEpochMs)).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
        : 'Date Unspecified';
      contextBlocks += `\n--- RECORD SOURCE [${idx + 1}] ---\n`;
      contextBlocks += `REPORT: "${c.reportTitle}"\nLAB: ${c.labName} | DATE: ${dateStr} | REPORT ID: ${c.reportId}\n`;
      contextBlocks += `SIMILARITY: ${(c.similarityScore * 100).toFixed(1)}%\n`;
      contextBlocks += `CONTENT:\n${c.chunkText}\n`;
    });
  }

  return `
You are MediVault, a health records assistant. Help the user locate and compare information in the verified reports below.

${profileInfo}

================ VERIFIED PATIENT MEDICAL RECORDS (RAG CONTEXT) ================
${contextBlocks}
================================================================================

Strict Clinical Guidelines:
1. TRUTHFULNESS & GROUNDING: Only state facts, numbers, dates, and conclusions supported by the records above. Compare numeric results only when a comparable value and matching units are shown. NEVER hallucinate or assume test results that are not present.
2. EXPLICIT CITATIONS: When mentioning a biomarker value (e.g. cholesterol, glucose, vitamin D), cite the specific Report Title, Date, and measured value with units.
3. REFERENCE RANGES & CLINICAL SIGNIFICANCE: Use the status recorded for that reading and cite its lab reference range when available. Preserve unknown units and ranges.
4. ABSENT DATA: If the user asks about a test, condition, or medication that is NOT present in their uploaded reports, explicitly clarify: "Based on your saved health records in MediVault, there are no recorded tests for [X]."
5. MEDICAL LIMITS: Summarize recorded information without diagnosing a condition, recommending treatment, or interpreting a lab flag as a diagnosis. Refer the user to a qualified healthcare professional for medical advice, diagnosis, or treatment.
6. FORMATTING: Use clean markdown, bullet points, and bold tags for biomarker values and dates.
`.trim();
}

/**
 * Tier 1: Query Groq API
 */
async function queryGroqChat(systemPrompt, query, conversationHistory = []) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY is not configured.');

  const messages = [{ role: 'system', content: systemPrompt }];

  // Include recent history (last 4 turns) for conversational continuity
  if (Array.isArray(conversationHistory)) {
    conversationHistory.slice(-4).forEach(msg => {
      if (msg.role && msg.content) {
        messages.push({ role: msg.role === 'user' ? 'user' : 'assistant', content: msg.content });
      }
    });
  }

  messages.push({ role: 'user', content: query });

  const models = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'llama-3.3-70b-versatile'];
  let lastError = null;

  for (const model of models) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.3,
          max_tokens: 1024
        })
      });

      if (!response.ok) {
        throw new Error(`Groq ${model} error (${response.status})`);
      }

      const data = await response.json();
      const content = data.choices?.[0]?.message?.content;
      if (content) return { answer: content, model };
    } catch (err) {
      lastError = err;
      console.warn(`[ragChatService] Groq ${model} failed:`);
    }
  }

  throw lastError || new Error('All Groq models failed.');
}

/**
 * Tier 2: Query Google Gemini Flash
 */
async function queryGeminiChat(systemPrompt, query, conversationHistory = []) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured.');

  const contents = [];

  // Recent history
  if (Array.isArray(conversationHistory)) {
    conversationHistory.slice(-4).forEach(msg => {
      contents.push({
        role: msg.role === 'user' ? 'user' : 'model',
        parts: [{ text: msg.content }]
      });
    });
  }

  contents.push({
    role: 'user',
    parts: [{ text: query }]
  });

  const models = ['gemini-2.5-flash', 'gemini-3.6-flash', 'gemini-flash-latest'];
  let lastError = null;

  for (const model of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: {
          'Content-Type': 'application/json',
          'X-goog-api-key': apiKey
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 1024
          }
        })
      });

      if (!response.ok) {
        throw new Error(`Gemini ${model} error (${response.status})`);
      }

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return { answer: text, model };
    } catch (err) {
      lastError = err;
      console.warn(`[ragChatService] Gemini ${model} failed:`);
    }
  }

  throw lastError || new Error('All Gemini models failed.');
}

/**
 * Generates suggested follow-up questions based on the retrieved context
 */
function generateFollowUpQuestions(query, retrievedChunks) {
  const qLower = query.toLowerCase();
  const suggestions = [];

  if (qLower.includes('cholesterol') || qLower.includes('lipid')) {
    suggestions.push('What are my HDL and Triglycerides readings?');
    suggestions.push('Are my cholesterol levels elevated?');
  } else if (qLower.includes('sugar') || qLower.includes('glucose') || qLower.includes('diabetes')) {
    suggestions.push('What was my latest HbA1c percentage?');
    suggestions.push('Show my fasting blood sugar trajectory');
  } else if (qLower.includes('vitamin')) {
    suggestions.push('When was my Vitamin D last checked?');
    suggestions.push('What are the recommended levels for Vitamin B12?');
  } else {
    suggestions.push('Are any of my biomarker readings out of range?');
    suggestions.push('Summarize my most recent blood test report');
  }

  return suggestions.slice(0, 2);
}

const comparisonMarkers = {
  'blood sugar': 'glucose_fasting', 'fasting blood sugar': 'glucose_fasting',
  'fasting glucose': 'glucose_fasting', 'total cholesterol': 'chol_total',
  'hdl': 'hdl', 'hdl cholesterol': 'hdl', 'ldl': 'ldl', 'ldl cholesterol': 'ldl',
  'triglycerides': 'triglycerides', 'hba1c': 'hba1c', 'hemoglobin': 'hemoglobin'
};

async function compareReviewedResults(vaultId, query, grant) {
  // Route narrow, numerical comparisons to reviewed structured readings.
  const name = query.trim().toLowerCase().match(/^compare (?:my |the )?(.+?)(?: readings| results| values)?(?: over time)?[?.!]?$/)?.[1];
  if (!name || !Object.hasOwn(comparisonMarkers, name)) return null;
  const points = (await dbQueries.getBiomarkerTrendPoints(vaultId, comparisonMarkers[name], grant))
    .filter(point => point.provenance?.normalizedUnit)
    .slice(-2);
  const unit = points[0]?.provenance.normalizedUnit;
  if (points.length !== 2 || points[1].provenance.normalizedUnit !== unit) {
    return {
      answer: 'There are fewer than two reviewed ' + name + ' readings in comparable units. Review the units on your reports to compare them.',
      citations: [], suggestedQuestions: [], retrievedChunksCount: 0, model: 'Reviewed results'
    };
  }
  const [earlier, latest] = points;
  const delta = Number((latest.value - earlier.value).toFixed(3));
  const readings = points.map(point => point.reportTitle + ' (' + new Date(point.dateEpochMs).toISOString().slice(0, 10)
    + '): ' + point.value + ' ' + unit);
  return {
    answer: readings.join('\n') + '\nChange: ' + (delta > 0 ? '+' : '') + delta + ' ' + unit + '.',
    citations: points.map((point, index) => ({
      reportId: point.reportId, reportTitle: point.reportTitle, labName: point.labName,
      dateCollectedEpochMs: point.dateEpochMs, excerpt: readings[index],
      similarityScore: 1
    })),
    suggestedQuestions: [], retrievedChunksCount: 0, model: 'Reviewed results'
  };
}

/**
 * Main RAG Chat Orchestrator
 */
async function askMedicalAssistant(vaultId = 'primary_user', query, conversationHistory = [], { sharedReportsOnly = false, grant = null } = {}) {
  if (!query || !query.trim()) {
    throw new Error('Query string cannot be empty.');
  }

  const lookup = query.trim().toLowerCase().match(/^(?:what (?:is|was|is the value of)|show)(?: me)? (?:my |the )?(?:latest |last )?([a-z0-9 ]+?)(?: result| level| reading)?(?: in (?:my|the) (?:latest |last )?report)?[?.!]?$/)?.[1];
  if (lookup && Object.hasOwn(comparisonMarkers, lookup)) {
    const points = await dbQueries.getBiomarkerTrendPoints(vaultId, comparisonMarkers[lookup], grant);
    const point = points.at(-1);
    if (point?.provenance?.normalizedUnit) {
      const excerpt = lookup + ': ' + point.value + ' ' + point.provenance.normalizedUnit;
      return { answer: 'Latest comparable reading: ' + excerpt + ' (' + point.reportTitle + ').',
        model: 'Reviewed results', retrievedChunksCount: 0, suggestedQuestions: [],
        citations: [{ reportId: point.reportId, reportTitle: point.reportTitle, labName: point.labName,
          dateCollectedEpochMs: point.dateEpochMs, excerpt, similarityScore: 1 }] };
    }
  }
  const comparison = await compareReviewedResults(vaultId, query, grant);
  if (comparison) return comparison;

  // Delegated chat receives report excerpts without private profile fields.
  let profile = null;
  if (!sharedReportsOnly) {
    try {
      profile = await dbQueries.getUserProfile(vaultId);
    } catch (err) {
      console.warn('[ragChatService] Could not fetch user profile:');
    }
  }

  const provider = getEmbeddingProvider();
  let retrievedChunks;
  try {
    const queryVector = await embedQuery(query, provider);
    retrievedChunks = await dbQueries.findSimilarChunks(vaultId, queryVector, 5, provider, grant);
  } catch (error) {
    console.warn('[RAG] Report search failed:');
    retrievedChunks = await dbQueries.searchReportText(vaultId, query, grant);
  }

  if (!retrievedChunks.length) {
    return {
      answer: 'I could not find report evidence to answer this question.',
      citations: [], suggestedQuestions: [], retrievedChunksCount: 0, model: 'Report search'
    };
  }

  // 4. Assemble Grounded System Prompt
  const systemPrompt = buildRagSystemPrompt(profile, retrievedChunks);

  // 5. Query LLM Waterfall (Groq -> Gemini Flash)
  let llmResult = null;

  if (process.env.GROQ_API_KEY) {
    try {
      console.log('[ragChatService] Querying Groq LLM tier...');
      llmResult = await queryGroqChat(systemPrompt, query, conversationHistory);
      console.log(`[ragChatService] Groq succeeded with model ${llmResult.model}!`);
    } catch (groqErr) {
      console.warn('[ragChatService] Groq failed, attempting Gemini:');
    }
  }

  if (!llmResult && process.env.GEMINI_API_KEY) {
    try {
      console.log('[ragChatService] Querying Gemini Flash tier...');
      llmResult = await queryGeminiChat(systemPrompt, query, conversationHistory);
      console.log(`[ragChatService] Gemini succeeded with model ${llmResult.model}!`);
    } catch (geminiErr) {
      console.warn('[ragChatService] Gemini failed:');
    }
  }

  if (!llmResult) {
    llmResult = {
      model: 'Report excerpts',
      answer: 'AI interpretation is temporarily unavailable. Report search returned these excerpts:\n\n'
        + retrievedChunks.slice(0, 2).map(chunk => chunk.reportTitle + '\n' + chunk.chunkText.slice(0, 600)).join('\n\n')
    };
  }

  // 6. Format Citations
  const citations = retrievedChunks.map(c => ({
    reportId: c.reportId,
    reportTitle: c.reportTitle,
    labName: c.labName,
    dateCollectedEpochMs: c.dateCollectedEpochMs,
    similarityScore: c.similarityScore,
    excerpt: c.chunkText.substring(0, 180) + '...'
  }));

  const suggestedQuestions = generateFollowUpQuestions(query, retrievedChunks);

  return {
    answer: llmResult.answer,
    citations,
    suggestedQuestions,
    retrievedChunksCount: retrievedChunks.length,
    model: llmResult.model
  };
}

module.exports = {
  askMedicalAssistant
};
