// ── VHS SHELF SCANNER SERVER ──────────────────────────────────────────────────
'use strict';

const express = require('express');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

// Local modules
const { optionalAuth, requireAuth, refuseTunneledOpenMode } = require('./modules/auth');
const { pool, runMigrations } = require('./modules/db');
// certs.js shells out to openssl (child_process + fs). Load it lazily so the
// Cloudflare Worker bundle (worker/index.js) never executes it.
const ensureCerts = (...args) => require('./modules/certs').ensureCerts(...args);
const { logActivity } = require('./modules/activity-log');
const { healthHandler } = require('./modules/routes/health');
const { jobId, reviewItemId, analyticsId } = require('./modules/ids');
const { enhancedLookup, callOmdb, normalizeTitleForLookup, levenshteinDistance } = require('./modules/omdb');
const { artworkSearchHandler } = require('./modules/routes/artwork');
const { logScanAnalytics } = require('./modules/analytics');
const { processJobs } = require('./modules/worker');
const { callOllamaServer } = require('./modules/ollama');
const { parseJsonArray } = require('./modules/json-parser');
const { withRetry } = require('./modules/retry');
const {
  tapesGetHandler,
  tapesPostHandler,
  tapesPutHandler,
  tapesFillProposalsHandler,
  tapesDeleteHandler
} = require('./modules/routes/tapes');
const { valuatePreviewHandler, valuateTapeHandler } = require('./modules/routes/valuate');
const { trailerHandler } = require('./modules/routes/trailer');
const { streamingHandler } = require('./modules/routes/streaming');
const { createPublicMetaLimiter } = require('./modules/routes/public-meta');
const { reviewCreateHandler, reviewPendingHandler, reviewDeleteHandler } = require('./modules/routes/review');
const {
  jobStatusHandler, jobInflightHandler, jobRetryFailedHandler, jobRetryHandler, jobGetHandler, jobDeleteHandler,
} = require('./modules/routes/jobs');
const { registerStaticAndProxy } = require('./modules/routes/system');
const { logsHandler, systemInfoHandler, caCertHandler } = require('./modules/routes/ops');
const { authMeHandler, googleStartHandler, googleCallbackHandler, logoutHandler } = require('./modules/routes/auth');
const { shareUpdateHandler, shareGetHandler, publicShareHandler } = require('./modules/routes/share');
const { barcodeLookupHandler, titleLookupHandler } = require('./modules/routes/lookup');
const { fillProposalsHandler } = require('./modules/routes/fill');
const { visionBackendsHandler, jobCreateHandler, jobsReadyHandler } = require('./modules/routes/scan');
const { fetchImageHandler } = require('./modules/routes/fetch-image');
const { analyticsOutcomeHandler } = require('./modules/routes/analytics');
const { startServer } = require('./modules/boot');

// ── App setup ──────────────────────────────────────────────────────────────────
// nosemgrep: javascript.express.security.audit.express-check-csurf-middleware-usage.express-check-csurf-middleware-usage — auth cookie vhs_token is SameSite-restricted (see CSRF notes below)
const app = express();
// Only trust X-Forwarded-For from an explicitly listed proxy, never `true` (a client could
// then pick its own address). config/docker-compose.yml pins the tunnel's cloudflared to a
// fixed address and sets TRUST_PROXY to it, so per-IP limits see real tunnel clients.
if (process.env.TRUST_PROXY) {
  const trusted = process.env.TRUST_PROXY.split(',').map(s => s.trim()).filter(Boolean);
  if (trusted.some(v => v === 'true' || v === '*')) throw new Error('TRUST_PROXY must list proxy addresses, not true/*');
  app.set('trust proxy', trusted);
}
// vhs#203: on every response, Express-served or forwarded by the Worker. Hosted static files get the same pair from public/_headers.
app.use((req, res, next) => {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use(refuseTunneledOpenMode);
// codeql[js/missing-csrf-middleware] SameSite=lax on vhs_token limits cross-site cookie submission for state-changing routes
// codeql[js/missing-token-validation] SameSite=strict on vhs_token limits cross-site cookie submission for state-changing routes
app.use(cookieParser());
// codeql[js/missing-rate-limiting] optionalAuth is read-only middleware; all auth and mutation routes carry explicit per-route limiters
app.use(optionalAuth); // sets req.user from JWT cookie when auth is enabled
// Body limits: small by default; photo-bearing routes get a larger cap and are
// authenticated before their body is parsed.
const jsonDefault = express.json({ limit: '1mb' });
const jsonTapes = express.json({ limit: '5mb' });
const jsonImages = express.json({ limit: '15mb' });
app.use((req, res, next) => {
  if (req.method === 'POST' && (req.path === '/api/jobs' || req.path === '/api/review')) {
    return requireAuth(req, res, err => (err ? next(err) : jsonImages(req, res, next)));
  }
  if (req.path === '/api/tapes' || req.path.startsWith('/api/tapes/')) return jsonTapes(req, res, next);
  if (req.path === '/api/ollama' || req.path.startsWith('/api/ollama/')) return next(); // own parser after auth
  return jsonDefault(req, res, next);
});

// ── Activity log SSE endpoint ──────────────────────────────────────────────────
// Exposes scan/review detail (tape titles, upstream errors) — requireAuth is a
// no-op when auth is disabled (single-user mode), so this only actually gates
// access once Google OAuth is configured.
app.get('/api/logs', requireAuth, logsHandler);

// ── API rate limiters ────────────────────────────────────────────────────────────
const tapeLimiter = rateLimit({
  windowMs: 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false
});
const tapeWriteLimiter = rateLimit({
  windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false
});
const defaultLimiter = rateLimit({
  windowMs: 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false
});

// ── Health ─────────────────────────────────────────────────────────────────────
app.get('/api/health', healthHandler);

// ── System info ────────────────────────────────────────────────────────────────
app.get('/api/system', defaultLimiter, requireAuth, systemInfoHandler);

// ── CA cert download ───────────────────────────────────────────────────────────
app.get('/api/ca-cert', defaultLimiter, caCertHandler);

// ── Auth ───────────────────────────────────────────────────────────────────────
app.get('/auth/me', defaultLimiter, authMeHandler);
app.get('/auth/google', defaultLimiter, googleStartHandler);
app.get('/auth/google/callback', defaultLimiter, googleCallbackHandler);
app.post('/auth/logout', defaultLimiter, logoutHandler);

// Update sharing settings: toggle collection_public, get/generate share_slug
// codeql[js/missing-csrf-middleware] SameSite=lax on vhs_token blocks cross-site POST; requireAuth enforces authentication
app.put('/api/auth/share', defaultLimiter, requireAuth, shareUpdateHandler);

// Get current user's share settings
app.get('/api/auth/share', defaultLimiter, requireAuth, shareGetHandler);

// ── Public share endpoint ───────────────────────────────────────────────────────
app.get('/api/share/:slug', defaultLimiter, publicShareHandler);

// ── Tapes CRUD ─────────────────────────────────────────────────────────────────
app.get('/api/tapes', tapeLimiter, tapesGetHandler);
// codeql[js/missing-csrf-middleware] SameSite=lax on vhs_token blocks cross-site POST; requireAuth enforces authentication
app.post('/api/tapes', tapeLimiter, requireAuth, tapesPostHandler);
// codeql[js/missing-csrf-middleware] SameSite=lax on vhs_token blocks cross-site PUT; requireAuth enforces authentication
app.put('/api/tapes/:id', tapeWriteLimiter, requireAuth, tapesPutHandler);
// codeql[js/missing-csrf-middleware] SameSite=lax on vhs_token blocks cross-site PATCH; requireAuth enforces authentication
app.patch('/api/tapes/:id/fill-proposals', tapeWriteLimiter, requireAuth, tapesFillProposalsHandler);
// codeql[js/missing-csrf-middleware] SameSite=lax on vhs_token blocks cross-site DELETE; requireAuth enforces authentication
app.delete('/api/tapes/:id', tapeWriteLimiter, requireAuth, tapesDeleteHandler);

// ── Valuation (eBay active listings) ───────────────────────────────────────────
// Tighter limit than the other routes: each call spends an upstream eBay quota unit.
// Both routes carry requireAuth so anonymous clients cannot burn the application's
// eBay quota — a per-IP limiter alone does not stop distributed exhaustion.
// requireAuth is a no-op when auth is disabled.
const valuateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false
});
app.get('/api/valuate', valuateLimiter, requireAuth, valuatePreviewHandler);
// codeql[js/missing-csrf-middleware] SameSite=lax on vhs_token blocks cross-site POST; requireAuth enforces authentication
app.post('/api/tapes/:id/valuate', valuateLimiter, requireAuth, valuateTapeHandler);

// ── Lookup endpoints ───────────────────────────────────────────────────────────
// Each lookup can spend the server's OMDB/TMDB keys and Ollama compute, so it gets a
// tighter budget than other routes, counted per signed-in user (per IP in open mode).
const lookupLimiter = rateLimit({
  windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  // ipKeyGenerator (express-rate-limit >= 8) takes the IP string, not req; it is absent in 7.x.
  keyGenerator: req => req.user?.sub || rateLimit.ipKeyGenerator?.(req.ip) || req.ip,
  handler: (req, res, _next, options) => {
    const retryAfter = Math.max(1, Math.ceil((req.rateLimit?.resetTime ? req.rateLimit.resetTime - Date.now() : options.windowMs) / 1000));
    res.set('Retry-After', String(retryAfter));
    res.status(options.statusCode).json({
      error: 'rate_limited', retryAfter,
      message: `Too many lookups, try again in ${retryAfter}s`,
    });
  },
});
app.get('/api/lookup/barcode/:code', defaultLimiter, requireAuth, lookupLimiter, barcodeLookupHandler);
app.get('/api/lookup', defaultLimiter, requireAuth, lookupLimiter, titleLookupHandler);

// ── Wikimedia Commons artwork search ─────────────────────────────────────────
app.get('/api/artwork/search', defaultLimiter, requireAuth, artworkSearchHandler);

// ── Proposal-only Fill API ────────────────────────────────────────────────────
app.post('/api/fill/proposals', defaultLimiter, requireAuth, fillProposalsHandler);

// ── YouTube trailer search ─────────────────────────────────────────────────────
// Both stay public (read-only and shared views need them) but each call can trigger
// upstream scraping, so they get a stricter per-IP budget than the default and a
// server-side cache (see routes/public-meta.js). They take only a public title.
app.get('/api/trailer', defaultLimiter, createPublicMetaLimiter(30, 'trailer'), trailerHandler);

// ── Streaming options search ───────────────────────────────────────────────────
app.get('/api/streaming', defaultLimiter, createPublicMetaLimiter(10, 'streaming'), streamingHandler);

// ── Rate limiter for job creation ───────────────────────────────────────────
const jobsCreateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false
});

// ── Job endpoints ──────────────────────────────────────────────────────────────
// Which scan backends can run right now (Workers AI + remaining daily cap,
// Ollama + its models, manual review). Drives the UI backend selector.
app.get('/api/vision/backends', defaultLimiter, requireAuth, visionBackendsHandler);
app.post('/api/jobs', jobsCreateLimiter, requireAuth, jobCreateHandler);
app.get('/api/fetch-image', defaultLimiter, requireAuth, fetchImageHandler);
app.get('/api/jobs/ready', defaultLimiter, requireAuth, jobsReadyHandler);

// ── Review endpoints ───────────────────────────────────────────────────────────
app.post('/api/review', defaultLimiter, requireAuth, reviewCreateHandler);
app.get('/api/review/pending', defaultLimiter, requireAuth, reviewPendingHandler);
app.delete('/api/review/:id', defaultLimiter, requireAuth, reviewDeleteHandler);

app.get('/api/jobs/status', defaultLimiter, requireAuth, jobStatusHandler);
app.get('/api/jobs/inflight', defaultLimiter, requireAuth, jobInflightHandler);
app.post('/api/jobs/retry-failed', defaultLimiter, requireAuth, jobRetryFailedHandler);
app.post('/api/jobs/:id/retry', defaultLimiter, requireAuth, jobRetryHandler);
app.get('/api/jobs/:id', defaultLimiter, requireAuth, jobGetHandler);
app.delete('/api/jobs/:id', defaultLimiter, requireAuth, jobDeleteHandler);

// ── Analytics ──────────────────────────────────────────────────────────────────
app.post('/api/analytics/outcome', defaultLimiter, requireAuth, analyticsOutcomeHandler);

// ── Static files, Ollama proxy, SPA catch-all ──────────────────────────────────
registerStaticAndProxy(app);

// ── Boot ───────────────────────────────────────────────────────────────────────
if (require.main === module) {
  startServer(app, ensureCerts);
}

// ── Exports for tests ──────────────────────────────────────────────────────────
module.exports = {
  app, pool, processJobs, ensureCerts, runMigrations, callOllamaServer, callOmdb,
  parseJsonArray, jobId, reviewItemId, analyticsId, logScanAnalytics, logActivity,
  withRetry, normalizeTitleForLookup, levenshteinDistance, enhancedLookup
};
