// ── BARCODE AND TITLE LOOKUP ──────────────────────────────────────────────────
'use strict';

const { OMDB_API_KEY } = require('../config');
const { enhancedLookup, callOmdb } = require('../omdb');
const { tmdbLookup } = require('../tmdb');
const { resolveOllamaUrl } = require('../ollama');
const { takeLookup } = require('../user-quota');

async function barcodeLookupHandler(req, res) {
  const code = req.params.code.trim().replace(/\s/g, '');
  if (!code) return res.status(400).json({ error: 'code required' });
  if (!(await takeLookup(req, res))) return;
  const omdbKey = (req.headers['x-omdb-key'] || OMDB_API_KEY).trim();

  let found = null;
  // Tracked so a 404 can tell the difference between "checked, no match"
  // (a real miss) and "the upstream API itself failed" (rate-limited trial
  // tier, network error, bad response shape) — previously both looked
  // identical to the client.
  let upcReason = 'no_match', openLibraryReason = 'skipped';

  // 1. UPC Item DB
  try {
    const r = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(code)}`, {
      signal: AbortSignal.timeout(5000)
    });
    if (!r.ok) {
      upcReason = `error (HTTP ${r.status})`;
    } else {
      const d = await r.json();
      if (d.items?.length) {
        const item = d.items[0];
        found = {
          title: item.title || '',
          year: (item.publish_date || '').match(/\d{4}/)?.[0] || '',
          label: item.brand || '',
          barcode: code,
          source: 'upcitemdb'
        };
      }
    }
  } catch (e) { upcReason = 'unreachable'; console.warn('UPC Item DB lookup:', e.message); }

  // 2. Open Library fallback
  if (!found) {
    openLibraryReason = 'no_match';
    try {
      const r = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${code}&format=json&jscmd=data`, {
        signal: AbortSignal.timeout(5000)
      });
      if (!r.ok) {
        openLibraryReason = `error (HTTP ${r.status})`;
      } else {
        const d = await r.json();
        const key = `ISBN:${code}`;
        // Handle both formats: { ISBN:... } and direct response
        const b = d[key] || d;
        if (b && (b.title || b.publishers?.length)) {
          found = {
            title: b.title || '',
            year: (b.publish_date || '').match(/\d{4}/)?.[0] || '',
            label: b.publishers?.[0]?.name || '',
            barcode: code,
            source: 'openlibrary'
          };
        }
      }
    } catch (e) { openLibraryReason = 'unreachable'; console.warn('Open Library lookup:', e.message); }
  }

  if (!found) {
    return res.status(404).json({
      error: 'not_found',
      reasons: { upcitemdb: upcReason, openlibrary: openLibraryReason }
    });
  }

  // 3. Enrich with OMDb
  if (omdbKey && found.title) {
    const omdb = await callOmdb({ title: found.title }, omdbKey).catch(() => null);
    if (omdb?.imdb_id) {
      found = { ...found, year: omdb.year || found.year, imdb_id: omdb.imdb_id };
    }
  }

  res.json(found);
}

async function titleLookupHandler(req, res) {
  const title = (req.query.title || '').trim();
  if (!title) return res.status(400).json({ error: 'title required' });
  if (!(await takeLookup(req, res))) return;
  const provider = (req.query.provider || 'omdb').toLowerCase(); // 'omdb' or 'tmdb'
  const omdbKey = (req.headers['x-omdb-key'] || OMDB_API_KEY).trim();
  const tmdbKey = (req.headers['x-tmdb-key'] || process.env.TMDB_KEY || '').trim();
  const noai = req.query.noai === '1';

  const safeTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const prompt = `You are VHS collectibles expert. For title: "${safeTitle}"
Return ONLY JSON object — no other text:
{"year":"1984","label":"Orion Pictures","format":"VHS","value_low":"8","value_high":"25"}
Rules: year=4-digit release year, label=VHS distributor/studio, value_low/value_high=USD resale range in good condition.
Omit fields you're unsure about. Return {} if completely unknown.`;

  // Skip AI for TMDB provider or when the caller explicitly requests noai=1,
  // otherwise attempt Ollama
  let ollamaReason;
  let ollamaPromise;
  if (provider === 'tmdb' || noai) {
    ollamaReason = 'skipped';
    ollamaPromise = Promise.resolve({});
  } else {
    ollamaReason = 'ok';
    ollamaPromise = resolveOllamaUrl()
      .then(upstream => fetch(`${upstream}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: process.env.OLLAMA_MODEL || 'llava:7b', prompt, stream: false, options: { num_predict: 64 } }),
        signal: AbortSignal.timeout(30000)
      }))
      .then(r => {
        if (!r.ok) { ollamaReason = `error (HTTP ${r.status})`; return {}; }
        ollamaReason = 'ok';
        return r.json();
      })
      .catch(() => { ollamaReason = 'unreachable'; return {}; });
  }
  let omdbReason = omdbKey ? 'ok' : 'not_configured';
  let tmdbReason = tmdbKey ? 'ok' : 'no_match';
  // No extra override needed; tmdbReason stays 'ok' only when key present
  let omdb = null;
  let tmdb = null;

  if (provider === 'tmdb') {
    if (tmdbKey) {
      tmdb = await tmdbLookup({ title }, tmdbKey).catch(e => { tmdbReason = 'error: ' + e.message; return null; });
    }
  } else {
    if (omdbKey) {
      omdb = await enhancedLookup({ title }, omdbKey).catch(e => { omdbReason = 'error: ' + e.message; return null; });
    }
  }

  const [ollamaRes] = await Promise.all([ollamaPromise]);

  let ai = {};
  try { ai = JSON.parse(ollamaRes.response || '{}'); } catch {}
  if (ollamaReason === 'ok' && Object.keys(ai).length === 0) ollamaReason = 'no_match';
  if (provider === 'tmdb') {
    if (tmdbReason === 'ok' && !tmdb) tmdbReason = 'no_match';
  } else {
    if (omdbReason === 'ok' && !omdb) omdbReason = 'no_match';
  }

  // If both fail, report which backends were attempted and why
  const hasMetadata = provider === 'tmdb' ? tmdb : omdb;
  if (!hasMetadata && (!ai || Object.keys(ai).length === 0)) {
    const reasons = {};
    if (ollamaReason !== 'skipped') reasons.ollama = ollamaReason;
    if (provider === 'tmdb') reasons.tmdb = tmdbReason;
    else reasons.omdb = omdbReason;
    return res.json({ error: 'no_metadata_found', reasons });
  }

  const metadata = provider === 'tmdb' ? tmdb : omdb;
  const result = {
    title,
    year: metadata?.year || ai.year || '',
    label: metadata?.label || ai.label || '',
    format: ai.format || 'VHS',
    value_low: ai.value_low || '',
    value_high: ai.value_high || '',
    imdb_id: metadata?.imdb_id || '',
    poster: metadata?.poster && metadata.poster !== 'N/A' ? metadata.poster : undefined,
    source: metadata ? `${provider}_enhanced` : 'ai'
  };

  // Remove undefined poster
  if (result.poster === undefined) delete result.poster;

  res.json(result);
}

module.exports = { barcodeLookupHandler, titleLookupHandler };
