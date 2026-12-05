// Automated Verification Test for MediVault Pillar 3 RAG Pipeline
// Tests: Embedding generation, Vector chunk indexing, Cosine similarity search, and RAG Chat response

require('dotenv').config();
const { initDb } = require('./db/initDb');
const dbQueries = require('./db/queries');
const { embedQuery, getEmbeddingProvider } = require('./services/embeddingService');
const { indexReport } = require('./services/ragIngestionService');
const { askMedicalAssistant } = require('./services/ragChatService');

async function runRagVerification() {
  console.log('========================================================');
  console.log('   MEDIVAULT PILLAR 3 RAG PIPELINE VERIFICATION SUITE   ');
  console.log('========================================================\n');

  let passes = 0;
  const totalTests = 4;

  // Step 1: Database & pgvector Initialization
  console.log('[Test 1/4] Verifying Neon DB pgvector & document_chunks table...');
  const dbReady = await initDb();
  if (dbReady) {
    console.log('  ✅ SUCCESS: Neon DB connected with pgvector active.');
    passes++;
  } else {
    console.error('  ❌ FAILED: Database could not be initialized.');
    process.exit(1);
  }

  // Step 2: Embedding Generation (Gemini 1536-dim)
  console.log('\n[Test 2/4] Verifying 1536-dimensional Embedding Generation...');
  try {
    const vector = await embedQuery('Has the patient ever had elevated liver enzymes or cholesterol?');
    if (Array.isArray(vector) && vector.length === 1536) {
      console.log(`  ✅ SUCCESS: Generated vector of exact dimension ${vector.length}. Sample: [${vector.slice(0, 3).map(v => v.toFixed(4)).join(', ')}...]`);
      passes++;
    } else {
      console.error(`  ❌ FAILED: Vector dimension mismatch. Expected 1536, got ${vector?.length}`);
    }
  } catch (err) {
    console.error('  ❌ FAILED: Embedding generation error:', err.message);
  }

  // Step 3: Ingest Test Report and Execute Cosine Similarity Search
  console.log('\n[Test 3/4] Ingesting clinical report and testing Cosine Similarity (<=>) Retrieval...');
  let testReportId = null;
  try {
    const testMeasurements = {
      chol_total: 228.0,
      ldl: 142.0,
      hdl: 44.0,
      triglycerides: 165.0,
      glucose_fasting: 92.0,
      vitamin_d: 19.5
    };

    const created = await dbQueries.createReport('primary_user', {
      title: 'Comprehensive Lipid & Metabolic Panel',
      labName: 'Apollo Diagnostics',
      dateCollectedEpochMs: Date.now() - 30 * 24 * 60 * 60 * 1000,
      notes: 'Patient exhibits borderline hypercholesterolemia with low vitamin D levels.',
      measurements: testMeasurements
    });
    testReportId = created.id;

    // Index report into vector store
    const chunksIndexed = await indexReport('primary_user', created.id);
    console.log(`  -> Indexed ${chunksIndexed} vector chunks for test report.`);

    // Query for cholesterol
    const queryVec = await embedQuery('What was the total cholesterol and LDL reading in the Apollo report?');
    const matchedChunks = await dbQueries.findSimilarChunks('primary_user', queryVec, 3, getEmbeddingProvider());

    if (matchedChunks.length > 0 && matchedChunks[0].reportId === testReportId) {
      console.log('  ✅ SUCCESS: Cosine vector search retrieved the exact matching report chunk!');
      console.log(`     Top Match Similarity: ${(matchedChunks[0].similarityScore * 100).toFixed(1)}%`);
      console.log(`     Report Title: "${matchedChunks[0].reportTitle}"`);
      console.log(`     Excerpt Snippet: "${matchedChunks[0].chunkText.substring(0, 100).replace(/\n/g, ' ')}..."`);
      passes++;
    } else {
      console.error('  ❌ FAILED: Expected top match to be testReportId, got:', matchedChunks[0]);
    }
  } catch (err) {
    console.error('  ❌ FAILED: Ingestion / Retrieval error:', err.message);
  }

  // Step 4: End-to-End Clinical RAG Query with LLM (Groq / Gemini)
  console.log('\n[Test 4/4] Verifying End-to-End RAG Chat with LLM Medical Reasoning...');
  try {
    const result = await askMedicalAssistant(
      'primary_user',
      'What was my total cholesterol and was it elevated in my Apollo report?'
    );

    if (result && result.answer && result.citations && result.citations.length > 0) {
      console.log(`  ✅ SUCCESS: RAG Chat answered via [${result.model}] with ${result.citations.length} verified citations!`);
      console.log('  ----------------- RAG ASSISTANT RESPONSE -----------------');
      console.log(result.answer.trim().substring(0, 280) + '...\n');
      console.log('  Citations:', result.citations.map(c => `[${c.reportTitle}: ${c.similarityScore * 100}%]`).join(', '));
      passes++;
    } else {
      console.error('  ❌ FAILED: RAG answer or citations missing:', result);
    }
  } catch (err) {
    console.error('  ❌ FAILED: RAG Chat error:', err.message);
  }

  // Cleanup test report
  if (testReportId) {
    await dbQueries.deleteReport(testReportId).catch(() => {});
    await dbQueries.deleteDocumentChunksByReportId(testReportId).catch(() => {});
  }

  console.log('\n========================================================');
  console.log(`   PILLAR 3 TEST RESULTS: ${passes}/${totalTests} TESTS PASSED`);
  console.log('========================================================\n');

  if (passes === totalTests) {
    console.log('🎉 ALL PILLAR 3 BACKEND RAG REQUIREMENTS ARE 100% OPERATIONAL!');
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runRagVerification().catch(err => {
  console.error('Verification failed:', err);
  process.exit(1);
});
