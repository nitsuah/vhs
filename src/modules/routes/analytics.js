// ── SCAN ANALYTICS ────────────────────────────────────────────────────────────
'use strict';

const { pool } = require('../db');
const { ownerFilter } = require('../queue-owner');
const { serverError } = require('../http-errors');

async function analyticsOutcomeHandler(req, res) {
  const { job_id, action, final_title, final_year, final_label, imdb_id } = req.body;
  if (!job_id || !action) return res.status(400).json({ error: 'job_id & action required' });
  try {
    const f = ownerFilter(req, 7);
    await pool.query(
      `UPDATE scan_analytics SET action=$1, final_title=$2, final_year=$3, final_label=$4, imdb_id=$5 WHERE job_id=$6${f.sql}`,
      [action, final_title || null, final_year || null, final_label || null, imdb_id || null, job_id, ...f.params]
    );
    res.json({ ok: true });
  } catch (err) {
    serverError(res, err);
  }
}

module.exports = { analyticsOutcomeHandler };
