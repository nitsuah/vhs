'use strict';

const { pool } = require('../db');
const { serverError } = require('../http-errors');
const { ENABLED: AUTH_ENABLED } = require('../auth');
const { ownerFilter } = require('../queue-owner');

async function jobStatusHandler(req, res) {
  try {
    const f = ownerFilter(req, 1);
    const [jobsRes, reviewRes] = await Promise.all([
      pool.query(`SELECT status, COUNT(*) c FROM upload_jobs WHERE TRUE${f.sql} GROUP BY status`, f.params),
      pool.query(`SELECT COUNT(*) c FROM review_items WHERE status='pending'${f.sql}`, f.params)
    ]);
    const counts = { pending: 0, processing: 0, done: 0, failed: 0, review_pending: 0 };
    jobsRes.rows.forEach(r => { counts[r.status] = parseInt(r.c || r.count || '0', 10); });
    counts.review_pending = parseInt(reviewRes.rows[0]?.c || reviewRes.rows[0]?.count || '0', 10);
    res.json(counts);
  } catch (err) {
    serverError(res, err);
  }
}

async function jobInflightHandler(req, res) {
  try {
    const f = ownerFilter(req, 1);
    const { rows } = await pool.query(
      `SELECT id, thumb, created_at FROM upload_jobs WHERE status IN ('pending','processing')${f.sql} ORDER BY created_at`,
      f.params
    );
    res.json(rows);
  } catch (err) {
    serverError(res, err);
  }
}

async function jobRetryFailedHandler(req, res) {
  try {
    const f = ownerFilter(req, 1);
    const { rowCount } = await pool.query(
      `UPDATE upload_jobs SET status='pending' WHERE status='failed' AND retry_count<3${f.sql}`, f.params
    );
    res.json({ ok: true, requeued: rowCount });
  } catch (err) {
    serverError(res, err);
  }
}

async function jobRetryHandler(req, res) {
  try {
    const f = ownerFilter(req, 2);
    const { rowCount } = await pool.query(
      `UPDATE upload_jobs SET status='pending', error=NULL, retry_count=retry_count+1 WHERE id=$1 AND status='failed' AND retry_count<3${f.sql}`,
      [req.params.id, ...f.params]
    );
    if (!rowCount) return res.status(404).json({ error: 'not found or not retryable' });
    res.json({ ok: true });
  } catch (err) {
    serverError(res, err);
  }
}

async function jobGetHandler(req, res) {
  try {
    const f = ownerFilter(req, 2);
    const { rows } = await pool.query(
      `SELECT id, status, result, error, retry_count FROM upload_jobs WHERE id=$1${f.sql}`,
      [req.params.id, ...f.params]
    );
    if (!rows.length) return res.status(404).json({ error: 'not found' });
    res.json(rows[0]);
  } catch (err) {
    serverError(res, err);
  }
}

async function jobDeleteHandler(req, res) {
  try {
    const f = ownerFilter(req, 2);
    const { rowCount } = await pool.query(
      `DELETE FROM upload_jobs WHERE id=$1${f.sql}`, [req.params.id, ...f.params]
    );
    if (AUTH_ENABLED && !rowCount) return res.status(404).json({ error: 'not found' });
    res.json({ ok: true });
  } catch (err) {
    serverError(res, err);
  }
}

module.exports = {
  jobStatusHandler, jobInflightHandler, jobRetryFailedHandler, jobRetryHandler, jobGetHandler, jobDeleteHandler,
};
