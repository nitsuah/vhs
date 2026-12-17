'use strict';

const {
  validateTitle, normalizeTitle, createCache, setCacheHeaders,
  OK_TTL_MS, MISS_TTL_MS, FAIL_TTL_MS,
} = require('./public-meta');

// Public route: only a title goes upstream. Results are cached by normalized title so
// repeated anonymous hits never re-scrape YouTube; concurrent identical requests share
// one upstream fetch.
const cache = createCache();
const inflight = new Map();

async function scrapeTrailer(title) {
  const query = encodeURIComponent(`${title} - official trailer`);
  const r = await fetch(`https://www.youtube.com/results?search_query=${query}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) return { videoId: null, failed: true };
  const html = await r.text();
  const m = html.match(/"videoRenderer"\s*:\s*{"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/);
  const fallback = !m ? html.match(/"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/) : null;
  return { videoId: (m || fallback)?.[1] || null, failed: false };
}

async function trailerHandler(req, res) {
  const v = validateTitle(req.query.title);
  if (v.error) return res.status(400).json({ error: v.error });
  const key = normalizeTitle(v.title);

  let entry = cache.get(key);
  if (!entry) {
    let pending = inflight.get(key);
    if (!pending) {
      pending = scrapeTrailer(v.title)
        .catch(() => ({ videoId: null, failed: true }))
        .then(result => {
          const kind = result.videoId ? 'ok' : result.failed ? 'fail' : 'miss';
          const stored = { videoId: result.videoId, kind };
          cache.set(key, stored, kind === 'ok' ? OK_TTL_MS : kind === 'miss' ? MISS_TTL_MS : FAIL_TTL_MS);
          return stored;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    entry = await pending;
  }
  setCacheHeaders(res, entry.kind);
  res.json({ videoId: entry.videoId });
}

module.exports = { trailerHandler, _clearTrailerCache: () => { cache.clear(); inflight.clear(); } };
