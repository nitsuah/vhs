'use strict';

const { searchStreamingOptions } = require('../streaming');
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
      pending = searchStreamingOptions(v.title)
        .then(options => {
          const kind = options.length ? 'ok' : 'miss';
          const stored = { options, kind };
          cache.set(key, stored, kind === 'ok' ? OK_TTL_MS : MISS_TTL_MS);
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
