'use strict';

const { pool } = require('../db');
const { reviewItemId } = require('../ids');
const { logActivity } = require('../activity-log');
const { serverError } = require('../http-errors');
const { ENABLED: AUTH_ENABLED } = require('../auth');
const { queueOwnerId, ownerFilter } = require('../queue-owner');

async function reviewCreateHandler(req, res) {
  const { data, source, thumb } = req.body;
  if (!data) return res.status(400).json({ error: 'data required' });
  const id = reviewItemId();
  const now = new Date().toISOString();
  try {
    await pool.query(
      'INSERT INTO review_items(id,job_id,data,thumb,source,status,created_at,owner_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [id, null, JSON.stringify(data), thumb || null, source || 'manual', 'pending', now, queueOwnerId(req)]
    );
    logActivity('info', `Review proposal created: ${id} source=${source || 'manual'} title=${data.title || '?'}`);
    res.status(201).json({ id });
  } catch (err) {
    serverError(res, err);
  }
}

async function reviewPendingHandler(req, res) {
  try {
    const f = ownerFilter(req, 1);
    const { rows } = await pool.query(
      `SELECT id, job_id, data, thumb, source, status, fail_reason, created_at FROM review_items WHERE status IN ('pending','failed')${f.sql} ORDER BY created_at DESC`,
      f.params
    );
    res.json(rows);
  } catch (err) {
    serverError(res, err);
  }
}

async function reviewDeleteHandler(req, res) {
  try {
    const f = ownerFilter(req, 2);
    const { rowCount } = await pool.query(
      `DELETE FROM review_items WHERE id=$1${f.sql}`, [req.params.id, ...f.params]
    );
    if (AUTH_ENABLED && !rowCount) return res.status(404).json({ error: 'not found' });
    res.json({ ok: true });
  } catch (err) {
    serverError(res, err);
  }
}

module.exports = { reviewCreateHandler, reviewPendingHandler, reviewDeleteHandler };
