// MediVault RAG Ingestion & Semantic Chunking Service (Pillar 3)
// Converts medical reports into contextual vector-embedded chunks in Neon DB

const { embedTexts, getEmbeddingProvider } = require('./embeddingService');
const dbQueries = require('../db/queries');
const { formatReportMeasurements } = require('./measurementProvenance');

/**
 * Creates structured, contextual chunks from a medical report
 */
function createReportChunks(report, rawMeasurements = {}, ocrText = '', isMale = true) {
  const chunks = [];
  const dateStr = report.dateCollectedEpochMs
    ? new Date(Number(report.dateCollectedEpochMs)).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Date Unspecified';

  const headerPrefix = `CLINICAL REPORT: "${report.title || 'Blood Test Report'}"\nLABORATORY: ${report.labName || 'Standard Diagnostics'}\nDATE OF COLLECTION: ${dateStr}\nREPORT ID: ${report.id}\n`;

  // 1. Structured Biomarkers Panel Chunk
  const entries = formatReportMeasurements(report.id, rawMeasurements, isMale, report.measurementRecords).measurements;
  const measurementsSummary = entries.map(item => {
    const range = item.referenceRangeText ? ' | Lab reference: ' + item.referenceRangeText : '';
    if (item.valueSource === 'legacy') {
      return '- ' + item.biomarkerName + ': ' + item.value + ' (catalog display unit: ' + item.unit + '; original unit unconfirmed)';
    }
    const original = [item.reportedValue, item.reportedUnit].filter(Boolean).join(' ');
    const normalized = item.value === null ? ' | No comparable numeric result'
      : ' | Comparable value: ' + item.value + ' ' + item.unit;
    return '- ' + item.biomarkerName + ': ' + original + range + normalized + ' | ' + item.statusLabel;
  }).join('\n');

  const notesText = report.notes ? `\nCLINICAL NOTES / IMPRESSIONS:\n${report.notes}\n` : '';

  const primaryChunkText = `${headerPrefix}\n${measurementsSummary}${notesText}`.trim();
  chunks.push({
    chunkText: primaryChunkText,
    metadata: {
      type: 'structured_measurements',
      reportId: report.id,
      dateCollectedEpochMs: report.dateCollectedEpochMs,
      biomarkerCount: entries.length
    }
  });

  // Bound each chunk while retaining the full extracted text across chunks.
  const normalizedText = ocrText.trim().replace(/\r\n/g, '\n');
  const chunkSize = 3200;
  let offset = 0;
  while (offset < normalizedText.length) {
    let end = Math.min(offset + chunkSize, normalizedText.length);
    const lineBreak = normalizedText.lastIndexOf('\n', end);
    if (end < normalizedText.length && lineBreak > offset + chunkSize / 2) end = lineBreak + 1;
    const excerpt = normalizedText.slice(offset, end).trim();
    offset = end;
    if (!excerpt) continue;
    chunks.push({
      chunkText: `${headerPrefix}\nADDITIONAL REPORT EXCERPT:\n${excerpt}`,
      metadata: { type: 'ocr_excerpt', reportId: report.id, sectionIndex: chunks.length }
    });
  }

  return chunks;
}

async function indexReport(vaultId, reportId, revision, provider = getEmbeddingProvider()) {
  const input = await dbQueries.getReportIndexInput(reportId, vaultId);
  if (!input || (revision !== undefined && input.revision !== revision)) return 0;

  const chunks = createReportChunks(input.report, input.report.rawMeasurements, input.text, input.isMale);
  const vectors = await embedTexts(chunks.map(chunk => chunk.chunkText), provider);
  const embeddedChunks = chunks.map((chunk, index) => ({ ...chunk, embedding: vectors[index] }));
  return dbQueries.replaceReportIndex(vaultId, reportId, input.revision, provider, embeddedChunks);
}

function startReportIndexWorker() {
  let stopped = false;
  let timer;
  async function run() {
    try {
      const provider = getEmbeddingProvider();
      for (let count = 0; count < 5 && !stopped; count++) {
        const job = await dbQueries.claimPendingReport(provider);
        if (!job) break;
        try {
          await indexReport(job.vault_id, job.id, job.index_revision, provider);
        } catch (error) {
          // The claim expires so a failed or interrupted job can be retried.
          console.warn('[RAG] Indexing report failed:', job.id, error.message);
        }
      }
    } catch (error) {
      console.warn('[RAG] Could not poll pending reports:', error.message);
    } finally {
      if (!stopped) timer = setTimeout(run, 3000).unref();
    }
  }

  run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

module.exports = { createReportChunks, indexReport, startReportIndexWorker };
