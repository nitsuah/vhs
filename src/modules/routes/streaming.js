'use strict';

const { searchStreamingOptionsDetailed } = require('../streaming');
const {
  validateTitle, normalizeTitle, createCache, setCacheHeaders,
  OK_TTL_MS, MISS_TTL_MS, FAIL_TTL_MS,
} = require('./public-meta');

// Public route: one anonymous request fans out to four upstream sites, so results are
// cached by normalized title and concurrent identical requests share one fan-out.
const cache = createCache();
const inflight = new Map();

async function streamingHandler(req, res) {
  const v = validateTitle(req.query.title);
  if (v.error) return res.status(400).json({ error: v.error });
  const key = normalizeTitle(v.title);

  let entry = cache.get(key);
  if (!entry) {
    let pending = inflight.get(key);
    if (!pending) {
      pending = searchStreamingOptionsDetailed(v.title)
        .then(({ options, failed, total }) => {
          // Every platform failed: an outage, not "no match". Some failed: keep what was
          // found but treat it as incomplete, so recovery is picked up within a minute.
          let kind;
          if (failed >= total) kind = 'fail';
          else if (failed > 0) kind = 'partial';
          else kind = options.length ? 'ok' : 'miss';
          const stored = { options, kind };
          const ttl = kind === 'ok' ? OK_TTL_MS : kind === 'miss' ? MISS_TTL_MS : FAIL_TTL_MS;
          cache.set(key, stored, ttl);
          return stored;
        })
        .catch(err => {
          console.error('[streaming] handler error:', err.message);
          const stored = { options: [], kind: 'fail' };
          cache.set(key, stored, FAIL_TTL_MS);
          return stored;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    entry = await pending;
  }
  setCacheHeaders(res, entry.kind);
  if (entry.kind === 'fail') return res.status(502).json({ error: 'streaming search unavailable', options: [] });
  res.json({ options: entry.options });
}

module.exports = { streamingHandler, _clearStreamingCache: () => { cache.clear(); inflight.clear(); } };
