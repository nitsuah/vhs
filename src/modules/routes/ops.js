// ── ACTIVITY LOG, SYSTEM INFO, CA CERT ──────────────────────────────────────────
'use strict';

const path = require('path');
const fs = require('fs');
const { pool } = require('../db');
const { getActivityLog, getLogClients } = require('../activity-log');
const { pingOllama } = require('../ollama');
const { ownerFilter } = require('../queue-owner');
const { serverError } = require('../http-errors');

// ── Activity log SSE endpoint ──────────────────────────────────────────────────
// Exposes scan/review detail (tape titles, upstream errors) — requireAuth is a
// no-op when auth is disabled (single-user mode), so this only actually gates
// access once Google OAuth is configured.
function logsHandler(req, res) {
  const wantsSSE = req.headers.accept?.includes('text/event-stream');
  if (!wantsSSE) {
    // Regular request: return log array
    return res.json(getActivityLog());
  }
  // SSE stream
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  // Send existing log
  getActivityLog().forEach(entry => {
    res.write(`data: ${JSON.stringify(entry)}\n\n`);
  });

  // Register client
  getLogClients().add(res);
  req.on('close', () => getLogClients().delete(res));
}

// ── System info ────────────────────────────────────────────────────────────────
async function systemInfoHandler(req, res) {
  try {
    const ollamaOk = await pingOllama();
    const f = ownerFilter(req, 1);
    const { rows: tapeCount } = await pool.query(
      `SELECT COUNT(*) FROM tapes WHERE TRUE${f.sql}`, f.params);
    const { rows: reviewCount } = await pool.query(
      `SELECT COUNT(*) FROM review_items WHERE status='pending'${f.sql}`, f.params);
    const { rows: jobStats } = await pool.query(
      `SELECT status, COUNT(*) c FROM upload_jobs WHERE TRUE${f.sql} GROUP BY status`, f.params);
    const stats = { pending: 0, processing: 0, done: 0, failed: 0 };
    jobStats.forEach(r => { stats[r.status] = parseInt(r.c, 10); });

    res.json({
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      node: process.version,
      ollama: ollamaOk ? 'ok' : 'unreachable',
      db: 'ok',
      tapes: parseInt(tapeCount[0]?.count || '0', 10),
      reviewPending: parseInt(reviewCount[0]?.count || '0', 10),
      jobs: stats,
      ts: new Date().toISOString()
    });
  } catch (e) {
    serverError(res, e);
  }
}

// ── CA cert download ───────────────────────────────────────────────────────────
function caCertHandler(req, res) {
  const caCert = path.join('/app/certs', 'ca.crt');
  if (!fs.existsSync(caCert)) return res.status(404).json({ error: 'CA cert not found' });
  res.setHeader('Content-Type', 'application/x-x509-ca-cert');
  res.setHeader('Content-Disposition', 'attachment; filename="vhs-scanner-ca.crt"');
  res.sendFile(caCert);
}

module.exports = { logsHandler, systemInfoHandler, caCertHandler };
