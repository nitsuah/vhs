'use strict';

// Shared hardening for the two PUBLIC, title-only routes (/api/trailer, /api/streaming).
// They take nothing but a public title string: no tape id, user id or share token, and
// they never read the database, so there is no per-user data to expose. Because they stay
// anonymous they must not be a free proxy: input is validated, results are cached
// server-side by normalized title, and each IP has a tight request budget.

const rateLimit = require('express-rate-limit');

const MAX_TITLE_LENGTH = 200;
// Letters, numbers, marks, spaces and the punctuation real titles use. No control
// characters, angle brackets, backslashes, braces or other markup.
const TITLE_RE = /^[\p{L}\p{N}\p{M} .,:;'’!?&()\-–—"“”/#+*@_]+$/u;

// Returns { title } with the trimmed title, or { error } with a client-safe message.
function validateTitle(raw) {
  if (typeof raw !== 'string') return { error: 'title required' };
  const title = raw.trim();
  if (!title) return { error: 'title required' };
  if (title.length > MAX_TITLE_LENGTH) return { error: `title must be at most ${MAX_TITLE_LENGTH} characters` };
  if (!TITLE_RE.test(title)) return { error: 'title contains unsupported characters' };
  return { title };
}

function normalizeTitle(title) {
  return title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Small in-memory LRU with per-entry TTL. Map keeps insertion order, so the first key
// is the least recently used once get() re-inserts on every hit.
function createCache({ max = 500, ttlMs = 6 * 60 * 60 * 1000 } = {}) {
  const store = new Map();
  return {
    get(key) {
      const hit = store.get(key);
      if (!hit) return undefined;
      if (hit.expires <= Date.now()) { store.delete(key); return undefined; }
      store.delete(key); store.set(key, hit);
      return hit.value;
    },
    set(key, value, ttl = ttlMs) {
      store.delete(key);
      store.set(key, { value, expires: Date.now() + ttl });
      while (store.size > max) store.delete(store.keys().next().value);
    },
    clear() { store.clear(); },
    get size() { return store.size; },
  };
}

// Same JSON 429 shape as the lookup limiter. ipKeyGenerator (express-rate-limit >= 8)
// takes the IP string, not req; it is absent in 7.x, so fall back to the raw IP.
function createPublicMetaLimiter(max, what) {
  return rateLimit({
    windowMs: 60 * 1000, max, standardHeaders: true, legacyHeaders: false,
    keyGenerator: req => rateLimit.ipKeyGenerator?.(req.ip) || req.ip,
    handler: (req, res, _next, options) => {
      const retryAfter = Math.max(1, Math.ceil((req.rateLimit?.resetTime ? req.rateLimit.resetTime - Date.now() : options.windowMs) / 1000));
      res.set('Retry-After', String(retryAfter));
      res.status(options.statusCode).json({
        error: 'rate_limited', retryAfter,
        message: `Too many ${what} requests, try again in ${retryAfter}s`,
      });
    },
  });
}

const OK_TTL_MS = 6 * 60 * 60 * 1000;
const MISS_TTL_MS = 10 * 60 * 1000;   // nothing found: retry sooner
const FAIL_TTL_MS = 60 * 1000;        // upstream failed: only damp bursts

// Cache-Control for pure-metadata responses. `no-store`-ish for failures so a shared
// cache does not pin a transient upstream error.
function setCacheHeaders(res, kind) {
  res.set('Vary', 'Accept-Encoding');
  if (kind === 'ok') res.set('Cache-Control', 'public, max-age=3600');
  else if (kind === 'miss') res.set('Cache-Control', 'public, max-age=300');
  else res.set('Cache-Control', 'no-store');
}

// Trust X-Forwarded-For only from explicitly listed proxies (comma-separated addresses,
// CIDRs or Express names such as `loopback`), never `true`/`*`: a client could then pick
// its own address and dodge per-IP limits. config/docker-compose.yml pins the tunnel's
// cloudflared to a fixed address and sets TRUST_PROXY to it.
function applyTrustProxy(app, value) {
  if (!value) return;
  const trusted = String(value).split(',').map(s => s.trim()).filter(Boolean);
  if (trusted.some(v => v === 'true' || v === '*')) throw new Error('TRUST_PROXY must list proxy addresses, not true/*');
  app.set('trust proxy', trusted);
}

module.exports = {
  applyTrustProxy,
  validateTitle, normalizeTitle, createCache, createPublicMetaLimiter, setCacheHeaders,
  MAX_TITLE_LENGTH, OK_TTL_MS, MISS_TTL_MS, FAIL_TTL_MS,
};
