const { Router } = require('express');
const db = require('../db');
const { parseReportSource } = require('../services/reportSource');
const { normalizeReviewedMeasurements } = require('../services/measurementProvenance');

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ttl = 14 * 86400000;
const limit = 20;

function summary(row) {
  const { title, labName, dateCollectedEpochMs } = row.report_data;
  return {
    id: row.id, title, labName, dateCollectedEpochMs, sourceFilename: row.filename,
    updatedAt: row.updated_at, expiresAt: row.expires_at
  };
}

function draftDetails(row) {
  return {
    ...summary(row),
    report: row.report_data,
    source: {
      ...(row.original_file && { filename: row.filename, fileBase64: row.original_file.toString('base64') }),
      text: row.extracted_text
    },
    mimeType: row.mime_type
  };
}

function reportDraftsRouter(hasDatabase) {
  const router = Router();
  const memory = new Map();
  const missing = res => res.status(404).json({ success: false, message: 'Report draft is unavailable.' });

  function getMemory(userId) {
    const now = Date.now();
    for (const row of memory.values()) if (row.expires_at <= now) memory.delete(row.id);
    return [...memory.values()].filter(row => row.user_id === userId).sort((a, b) => b.updated_at - a.updated_at);
  }

  function handle(handler) {
    return (req, res, next) => handler(req, res).catch(next);
  }

  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.param('id', (req, res, next, id) => uuid.test(id) ? next() : missing(res));

  router.get('/', handle(async (req, res) => {
    const rows = hasDatabase()
      ? (await db.query(`
        SELECT id, report_data, filename, updated_at, expires_at FROM report_drafts
        WHERE user_id = $1 AND vault_id = $2 AND expires_at > CURRENT_TIMESTAMP ORDER BY updated_at DESC
      `, [req.userId, req.vault.id])).rows
      : getMemory(req.userId);
    return res.json({ success: true, drafts: rows.map(summary) });
  }));

  router.get('/:id', handle(async (req, res) => {
    const row = hasDatabase()
      ? (await db.query('SELECT * FROM report_drafts WHERE id = $1 AND user_id = $2 AND vault_id = $3 AND expires_at > CURRENT_TIMESTAMP', [req.params.id, req.userId, req.vault.id])).rows[0]
      : getMemory(req.userId).find(draft => draft.id === req.params.id);
    return row ? res.json({ success: true, draft: draftDetails(row) }) : missing(res);
  }));

  router.put('/:id', handle(async (req, res) => {
    const input = req.body?.report;
    let source;
    let report;
    try {
      if (!input || typeof input !== 'object') throw new Error('Report draft data is required.');
      const { title = '', labName = '', notes = '', dateCollectedEpochMs = null, dateNeedsReview = false } = input;
      if (typeof title !== 'string' || typeof labName !== 'string' || typeof notes !== 'string'
        || (dateCollectedEpochMs !== null && !Number.isSafeInteger(dateCollectedEpochMs))
        || title.length > 255 || labName.length > 255 || notes.length > 10000) {
        throw new Error('Invalid report draft fields.');
      }
      const measurementRecords = normalizeReviewedMeasurements(input.measurementRecords || [])
        .map(({ biomarkerId, reportedValue, reportedUnit, referenceRangeText }) =>
          ({ biomarkerId, reportedValue, reportedUnit, referenceRangeText }));
      report = { title, labName, notes, dateCollectedEpochMs, dateNeedsReview: Boolean(dateNeedsReview), measurementRecords };
      source = parseReportSource(req.body.source);
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }

    const id = req.params.id;
    let saved;
    if (hasDatabase()) {
      saved = await db.transaction(async client => {
        await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.userId]);
        await client.query('DELETE FROM report_drafts WHERE user_id = $1 AND expires_at <= CURRENT_TIMESTAMP', [req.userId]);
        const existing = await client.query('SELECT id FROM report_drafts WHERE user_id = $1 AND vault_id = $2 LIMIT $3', [req.userId, req.vault.id, limit]);
        if (existing.rowCount >= limit && !existing.rows.some(row => row.id === id)) return null;
        const result = await client.query(`
          INSERT INTO report_drafts (id, user_id, report_data, filename, mime_type, original_file, extracted_text, vault_id)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (id) DO UPDATE SET report_data = EXCLUDED.report_data,
            filename = EXCLUDED.filename, mime_type = EXCLUDED.mime_type,
            original_file = EXCLUDED.original_file, extracted_text = EXCLUDED.extracted_text,
            updated_at = CURRENT_TIMESTAMP, expires_at = CURRENT_TIMESTAMP + INTERVAL '14 days'
          WHERE report_drafts.user_id = EXCLUDED.user_id AND report_drafts.vault_id = EXCLUDED.vault_id
          RETURNING id, report_data, filename, updated_at, expires_at
        `, [id, req.userId, report, source?.filename || null, source?.mimeType || null, source?.file || null, source?.text || '', req.vault.id]);
        return result.rows[0];
      });
    } else {
      const existing = getMemory(req.userId);
      const global = memory.get(id);
      if ((!global || global.user_id === req.userId) && (existing.length < limit || global)) {
        saved = {
          id, user_id: req.userId, report_data: report, filename: source?.filename || null,
          mime_type: source?.mimeType, original_file: source?.file, extracted_text: source?.text || '',
          updated_at: Date.now(), expires_at: Date.now() + ttl
        };
        memory.set(id, saved);
      }
    }
    if (!saved) return res.status(409).json({ success: false, message: 'Could not save this draft. Check your saved drafts.' });
    return res.json({ success: true, draft: summary(saved) });
  }));

  router.delete('/:id', handle(async (req, res) => {
    if (hasDatabase()) {
      await db.query('DELETE FROM report_drafts WHERE id = $1 AND user_id = $2 AND vault_id = $3', [req.params.id, req.userId, req.vault.id]);
    } else if (memory.get(req.params.id)?.user_id === req.userId) {
      memory.delete(req.params.id);
    }
    return res.json({ success: true });
  }));

  router.use((error, req, res, next) => {
    console.error('[Report drafts]', error.code || error.name);
    return res.status(500).json({ success: false, message: 'Could not process the draft.' });
  });
  return router;
}

module.exports = { reportDraftsRouter };
