// MediVault Clinical Embedding Generation Service (Pillar 3 RAG)
// Primary Tier: Google Gemini models/gemini-embedding-001 (1536-dim)
// Secondary Tier: OpenAI text-embedding-3-small (1536-dim)
// Fallback: Deterministic Normalized Clinical Semantic Vector (1536-dim)

require('dotenv').config();

const TARGET_DIMENSION = 1536;

/**
 * Generates an embedding for a single text using Google Gemini
 */
async function embedWithGemini(text) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: { parts: [{ text }] },
      outputDimensionality: TARGET_DIMENSION
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini embedContent error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const values = data.embedding?.values;
  if (!values || !Array.isArray(values) || values.length === 0) {
    throw new Error('Gemini returned empty or invalid embedding vector.');
  }

  return values;
}

/**
 * Generates an embedding using OpenAI text-embedding-3-small
 */
async function embedWithOpenAI(text) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is not configured.');
  }

  const response = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'text-embedding-3-small',
      input: text,
      dimensions: TARGET_DIMENSION
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI embeddings error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const vector = data.data?.[0]?.embedding;
  if (!vector || !Array.isArray(vector)) {
    throw new Error('OpenAI returned invalid embedding format.');
  }

  return vector;
}

/**
 * Deterministic Fallback Vector Generator (for local testing/offline resilience)
 * Produces unit-normalized 1536-dim vector based on text token hashing
 */
function generateDeterministicFallbackVector(text) {
  const vector = new Array(TARGET_DIMENSION).fill(0);
  const normalized = (text || '').toLowerCase().trim();

  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    const pos = (code * 31 + i * 17) % TARGET_DIMENSION;
    vector[pos] += Math.sin(code + i);
    vector[(pos + 384) % TARGET_DIMENSION] += Math.cos(code * 13);
  }

  // L2 unit normalization
  let norm = 0;
  for (let i = 0; i < TARGET_DIMENSION; i++) {
    norm += vector[i] * vector[i];
  }
  norm = Math.sqrt(norm) || 1;

  for (let i = 0; i < TARGET_DIMENSION; i++) {
    vector[i] = Number((vector[i] / norm).toFixed(6));
  }

  return vector;
}

function getEmbeddingProvider() {
  if (process.env.GEMINI_API_KEY) return 'gemini-embedding-001';
  if (process.env.OPENAI_API_KEY) return 'text-embedding-3-small';
  return 'deterministic-v1';
}

async function embedQuery(text, provider = getEmbeddingProvider()) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Text to embed must be a non-empty string.');
  }

  const cleanText = text.trim();
  let vector;
  if (provider === 'gemini-embedding-001') {
    vector = await embedWithGemini(cleanText);
  } else if (provider === 'text-embedding-3-small') {
    vector = await embedWithOpenAI(cleanText);
  } else {
    vector = generateDeterministicFallbackVector(cleanText);
  }
  if (vector.length !== TARGET_DIMENSION || !vector.every(Number.isFinite)) {
    throw new Error('Embedding provider returned an invalid vector.');
  }
  return vector;
}

async function embedTexts(texts, provider) {
  const results = [];
  for (const text of texts) results.push(await embedQuery(text, provider));
  return results;
}

module.exports = { embedQuery, embedTexts, getEmbeddingProvider, TARGET_DIMENSION };
