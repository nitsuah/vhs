'use strict';

async function trailerHandler(req, res) {
  const title = (req.query.title || '').trim();
  if (!title) return res.status(400).json({ error: 'title required' });
  try {
    const query = encodeURIComponent(`${title} - official trailer`);
    const r = await fetch(`https://www.youtube.com/results?search_query=${query}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) return res.json({ videoId: null });
    const html = await r.text();
    const m = html.match(/"videoRenderer"\s*:\s*{"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/);
    const fallback = !m ? html.match(/"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/) : null;
    res.json({ videoId: (m || fallback)?.[1] || null });
  } catch {
    res.json({ videoId: null });
  }
}

module.exports = { trailerHandler };
