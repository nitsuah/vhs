'use strict';

const PLATFORMS = [
  { name: 'tubi', searchUrl: 'https://tubitv.com/search', pathParam: true, type: 'free' },
  { name: 'youtube', searchUrl: 'https://www.youtube.com/results', param: 'search_query', type: 'free' },
  { name: 'vimeo', searchUrl: 'https://vimeo.com/search', param: 'q', type: 'free' },
  { name: 'dailymotion', searchUrl: 'https://www.dailymotion.com/search', param: 'q', type: 'free' },
];

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function extractYouTubeVideoId(html) {
  const m = html.match(/"videoRenderer"\s*:\s*{"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/);
  const fallback = !m ? html.match(/"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/) : null;
  return (m || fallback)?.[1] || null;
}

function extractTubiSlug(html) {
  const m = html.match(/"content"\s*:\s*{"id"\s*:\s*"([^"]+)"/);
  return m?.[1] || null;
}

function extractVimeoId(html) {
  const m = html.match(/"clip_id"\s*:\s*"(\d+)"/);
  return m?.[1] || null;
}

function extractDailymotionId(html) {
  const m = html.match(/"(x(?=[a-z]*\d)[0-9a-z]{5,6})"/);
  return m?.[1] || null;
}

// Marks a platform whose upstream request failed (as opposed to finding nothing).
const FAILED = Symbol('streaming-search-failed');

async function searchPlatform(platform, title) {
  const query = encodeURIComponent(title);
  const url = platform.pathParam
    ? `${platform.searchUrl}/${query}`
    : `${platform.searchUrl}?${platform.param}=${query}`;
  try {
    const html = await fetchHtml(url);
    let resultId = null;
    switch (platform.name) {
      case 'youtube': resultId = extractYouTubeVideoId(html); break;
      case 'tubi': resultId = extractTubiSlug(html); break;
      case 'vimeo': resultId = extractVimeoId(html); break;
      case 'dailymotion': resultId = extractDailymotionId(html); break;
    }
    if (!resultId) return null;
    const urls = {
      youtube: `https://www.youtube.com/watch?v=${resultId}`,
      tubi: `https://tubitv.com/movies/${resultId}`,
      vimeo: `https://vimeo.com/${resultId}`,
      dailymotion: `https://www.dailymotion.com/video/${resultId}`,
    };
    return { platform: platform.name, url: urls[platform.name], type: platform.type };
  } catch (err) {
    console.warn('[streaming] %s search failed: %s', platform.name, err.message);
    return FAILED;
  }
}

// Like searchStreamingOptions, but also reports how many platforms failed upstream, so
// callers can tell an incomplete search (outage) from a completed one with no match.
async function searchStreamingOptionsDetailed(title) {
  if (!title || !title.trim()) return { options: [], failed: 0, total: PLATFORMS.length };
  const trimmed = title.trim();
  const results = await Promise.all(
    PLATFORMS.map(p => searchPlatform(p, trimmed))
  );
  const failed = results.filter(r => r === FAILED).length;
  return { options: results.filter(r => r && r !== FAILED), failed, total: PLATFORMS.length };
}

async function searchStreamingOptions(title) {
  return (await searchStreamingOptionsDetailed(title)).options;
}

module.exports = { searchStreamingOptions, searchStreamingOptionsDetailed, PLATFORMS };
