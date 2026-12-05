const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const testDatabase = process.env.MEDIVAULT_TEST_DATABASE_URL;
assert.ok(testDatabase, 'Set MEDIVAULT_TEST_DATABASE_URL to a disposable PostgreSQL database with pgvector.');
process.env.DATABASE_URL = testDatabase;
process.env.GEMINI_API_KEY = '';
process.env.OPENAI_API_KEY = '';
const db = require('../../db');
const queries = require('../../db/queries');
const { runMigrations } = require('../../db/initDb');
const { indexReport } = require('../../services/ragIngestionService');
const { embedQuery, getEmbeddingProvider } = require('../../services/embeddingService');

test('report storage is atomic, idempotent, private, and searchable only at the current revision', async () => {
  const userIds = [];
  try {
    await runMigrations();
    const owner = await queries.findOrCreateVerifiedEmailUser({ email: randomUUID() + '@example.invalid' });
    userIds.push(owner.id);
    const other = await queries.findOrCreateVerifiedEmailUser({ email: randomUUID() + '@example.invalid' });
    userIds.push(other.id);
    const provider = getEmbeddingProvider();
    const source = {
      filename: 'synthetic.pdf',
      mimeType: 'application/pdf',
      file: Buffer.from('%PDF-1.4 synthetic bytes'),
      text: 'Synthetic OCR narrative for retrieval'
    };

    await assert.rejects(queries.createReport(owner.id, { title: 'Failed save', measurements: { hdl: 53, ldl: 99999999 } }), /numeric field overflow/);
    assert.deepEqual(await queries.getAllReports(owner.id), []);
    const input = { requestId: randomUUID(), title: 'Synthetic panel', measurements: { hdl: 55 }, source };
    const report = await queries.createReport(owner.id, input);
    assert.equal((await queries.createReport(owner.id, input)).id, report.id);
    assert.deepEqual((await queries.getReportOriginal(report.id, owner.id)).file, source.file);
    assert.equal(await queries.getReportOriginal(report.id, other.id), null);

    const initial = await queries.getReportIndexInput(report.id, owner.id);
    const queryVector = await embedQuery(source.text, provider);
    assert.ok(await indexReport(owner.id, report.id, initial.revision, provider) > 0);
    assert.ok((await queries.findSimilarChunks(owner.id, queryVector, 5, provider)).some(
      chunk => chunk.chunkText.includes(source.text)
    ));
    assert.deepEqual(await queries.findSimilarChunks(other.id, queryVector, 5, provider), []);

    await db.query('UPDATE reports SET index_format = 0 WHERE id = $1', [report.id]);
    assert.deepEqual(await queries.findSimilarChunks(owner.id, queryVector, 5, provider), []);
    assert.equal(await queries.getPendingReportCount(owner.id, provider), 1);
    assert.ok(await indexReport(owner.id, report.id, initial.revision, provider) > 0);

    await assert.rejects(queries.updateReport(report.id, { title: 'Failed edit', measurements: { hdl: 61, ldl: 99999999 } }, owner.id), /numeric field overflow/);
    assert.equal((await queries.getReportById(report.id, owner.id)).title, input.title);
    assert.equal((await queries.getReportById(report.id, owner.id)).rawMeasurements.hdl, 55);
    await queries.updateReport(report.id, { title: 'Reviewed panel', measurements: { hdl: 61 } }, owner.id);
    assert.deepEqual(await queries.findSimilarChunks(owner.id, queryVector, 5, provider), []);
    assert.equal(await indexReport(owner.id, report.id, initial.revision, provider), 0);

    const revised = await queries.getReportIndexInput(report.id, owner.id);
    assert.equal(revised.text, source.text);
    await assert.rejects(queries.replaceReportIndex(owner.id, report.id, revised.revision, provider, [
      { chunkText: 'A valid chunk', embedding: queryVector },
      { chunkText: 'Invalid vector size', embedding: [1] }
    ]), /dimensions/i);
    assert.equal(await queries.getPendingReportCount(owner.id, provider), 1);
    await indexReport(owner.id, report.id, revised.revision, provider);
    assert.equal(await queries.getPendingReportCount(owner.id, provider), 0);
    assert.ok((await queries.findSimilarChunks(owner.id, queryVector, 5, provider)).every(chunk => chunk.reportTitle === 'Reviewed panel'));

    const restore = { id: 'legacy', title: 'Restored synthetic panel', labName: 'Test lab', dateCollectedEpochMs: 1000 };
    assert.equal(await queries.restoreReports(owner.id, [restore, restore], {}), 1);
    assert.equal(await queries.restoreReports(owner.id, [restore], {}), 0);
    await queries.deleteReport(report.id, owner.id);
    assert.equal(await queries.getReportOriginal(report.id, owner.id), null);
    assert.deepEqual(await queries.findSimilarChunks(owner.id, queryVector, 5, provider), []);
  } finally {
    if (userIds.length) await db.query('DELETE FROM users WHERE id = ANY($1)', [userIds]);
    await db.pool.end();
  }
});
