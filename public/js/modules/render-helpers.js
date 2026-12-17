// ── RENDER HELPERS ────────────────────────────────────────────────────────────
export const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

// includeRotate: pass true only when this image is also getting the
// StacksUp-mode sideways layout rotation (.su-img-spine's CSS class) —
// an inline crop-adjustment style overrides that CSS transform outright,
// so it must replicate the same rotation there or the image would render
// upright-in-a-sideways-card. Every other context (table thumbnail, plain
// Spine-landscape view, cover art) must pass false/omit it, since those
// never apply a layout rotation and stacking one on top of a crop
// adjustment would visibly rotate the image incorrectly.
export function _cropStyle(t, role, includeRotate) {
  const c = (t.photo_crop || {})[role];
  if (!c) return '';
  // photo_crop comes from stored tape data, which a JSON/CSV import can set
  // to arbitrary values — coerce to numbers and reject anything non-finite
  // before it reaches the HTML string below (this is later assigned via
  // innerHTML by callers), then clamp to the same ranges the crop editor
  // itself enforces (0-100 for position, 1-4 for zoom, 0-3 for rotation).
  const x = Number(c.x ?? 50), y = Number(c.y ?? 50), s = Number(c.s ?? 1), r = Number(c.r ?? 0);
  if (![x, y, s, r].every(Number.isFinite)) return '';
  const cx = Math.max(0, Math.min(100, x)), cy = Math.max(0, Math.min(100, y)), cs = Math.max(1, Math.min(4, s)), cr = Math.max(0, Math.min(3, r));
  if (cx === 50 && cy === 50 && cs <= 1 && cr === 0) return '';
  const parts = [];
  if (includeRotate) parts.push('rotate(90deg)');
  if (cr) parts.push(`rotate(${cr * 90}deg)`);
  if (cs > 1) parts.push(`scale(${cs})`);
  return ` style="object-position:${cx}% ${cy}%${parts.length ? `;transform:${parts.join(' ')}` : ''}"`;
}

export function _eggAttrs(t) {
  const attrs = [];
  if (/jaws/i.test(t.title)) attrs.push('data-jaws');
  if (/ghostbusters/i.test(t.title)) attrs.push('data-ghostbusters');
  if (/night of the living dead/i.test(t.title)) attrs.push('data-notld');
  if (/speed racer/i.test(t.title)) attrs.push('data-speedracer');
  return attrs.length ? ' ' + attrs.join(' ') : '';
}

// Drives the genre easter-egg CSS ([data-genres~="horror"] etc., app.css) —
// tags ARE this app's genre vocabulary, so any tag (predefined or a custom
// one the user typed) that normalizes to a supported CSS key triggers its
// effect. A couple of tag labels don't literally match their CSS key
// (plural "Sports" vs. singular "sport" in the CSS) — aliased explicitly.
const GENRE_ALIASES = { sports: 'sport' };
export function _genresAttr(t) {
  const norm = (t.tags || [])
    .map(g => String(g).toLowerCase().replace(/[^a-z0-9]/g, ''))
    .map(g => GENRE_ALIASES[g] || g)
    .filter(Boolean);
  const uniq = [...new Set(norm)];
  return uniq.length ? ` data-genres="${esc(uniq.join(' '))}"` : '';
}

export function statusLabel(s) {
  return {
    in_collection: 'In Coll.',
    for_sale: 'For Sale',
    sold: 'Sold',
    donated: 'Donated',
    missing: 'Missing',
    wanted: 'Wanted'
  }[s] || s;
}

const GENRES = ['Horror','Comedy','Action','Drama','Sci-Fi','Thriller','Documentary','Animation','Romance','Mystery','Western','Musical','Fantasy','Crime','Family','Foreign','Anime','SOV','Cult','Sports'];

export function renderTagChips(activeTags, editable = true) {
  return GENRES.map(g => {
    const on = activeTags.includes(g);
    return `<span class="tag-chip${on ? ' on' : ''}" data-tag="${esc(g)}">${esc(g)}</span>`;
  }).join('') +
  (editable ? `<input class="tag-add-input" placeholder="custom…" title="Add custom tag" style="margin-left:2px" value="">` : '') +
  (activeTags.filter(t => !GENRES.includes(t)).map(t =>
    `<span class="tag-chip on" data-tag="${esc(t)}">${esc(t)} ×</span>`).join(''));
}

// Shown when a public route (/api/trailer, /api/streaming) answers 429.
// Reads the server's Retry-After (seconds); null when the response is not a 429.
// The public trailer/streaming routes accept only letters, numbers and common title
// punctuation (src/modules/routes/public-meta.js). Saved titles can hold anything, and a
// read-only viewer cannot edit them, so search with the unsupported characters turned
// into spaces instead of sending a title the server will refuse.
const LOOKUP_DISALLOWED = /[^\p{L}\p{N}\p{M} .,:;'’!?&()\-–—"“”/#+*@_]+/gu;
export function lookupTitle(title) {
  return String(title ?? '').replace(LOOKUP_DISALLOWED, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

export function rateLimitNote(res) {
  if (!res || res.status !== 429) return null;
  const secs = parseInt(res.headers?.get?.('Retry-After'), 10);
  return secs > 0 ? `Too many requests, try again in ${secs}s` : 'Too many requests, try again shortly';
}
