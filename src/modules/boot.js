// ── BOOT (direct `node src/server.js` only; never runs in the Worker) ──────────
'use strict';

const path = require('path');
const https = require('https');
const fs = require('fs');
const { PORT, HTTPS_PORT } = require('./config');
const { pool, runMigrations } = require('./db');
const { reviewItemId } = require('./ids');
const { processJobs } = require('./worker');

function startServer(app, ensureCerts) {
  if (!process.env.DATABASE_URL) {
    console.error('ERROR: DATABASE_URL not set. Copy .env.example to .env and add Neon connection string.');
    process.exit(1);
  }

  ensureCerts();

  runMigrations()
    .then(async () => {
      // Backfill: convert pre-migration 'done' upload_jobs into review_items
      const { rows: done } = await pool.query("SELECT id, result, thumb, created_at, owner_id FROM upload_jobs WHERE status='done'");
      if (done.length) {
        console.log(`⟳ Backfilling ${done.length} done upload_jobs → review_items…`);
        for (const job of done) {
          const items = Array.isArray(job.result) ? job.result : [job.result].filter(Boolean);
          for (const item of items) {
            await pool.query(
              'INSERT INTO review_items(id,job_id,data,thumb,source,status,created_at,owner_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
              [reviewItemId(), job.id, JSON.stringify({ ...item, condition: item.condition || 'good', status: 'in_collection' }), job.thumb, 'scan', 'pending', job.created_at, job.owner_id || null]
            );
          }
        }
      }

      // Start HTTP
      app.listen(PORT, '0.0.0.0', () => console.log(`✓ HTTP server listening on :${PORT}`));

      // Start HTTPS if certs exist
      const caCert = path.join('/app/certs', 'ca.crt');
      const srvCrt = path.join('/app/certs', 'server.crt');
      const srvKey = path.join('/app/certs', 'server.key');
      if (fs.existsSync(caCert) && fs.existsSync(srvCrt) && fs.existsSync(srvKey)) {
        const server = https.createServer({
          cert: fs.readFileSync(srvCrt),
          key: fs.readFileSync(srvKey),
          ca: fs.readFileSync(caCert),
          requestCert: false
        }, app);
        server.listen(HTTPS_PORT, '0.0.0.0', () => console.log(`✓ HTTPS server listening on :${HTTPS_PORT}`));
      }

      // Start worker loop
      setInterval(processJobs, 3000);
    })
    .catch(err => {
      console.error('Fatal startup error:', err);
      process.exit(1);
    });
}

module.exports = { startServer };
