// ── WALL VIEW RENDER ──────────────────────────────────────────────────────────
import { getInventory, getWallMode, getSelectedId, getSelectedIds, getIsReadOnly } from './inventory-state.js';
import { getFiltered } from './filtering.js';
import { esc, _cropStyle, _eggAttrs, _genresAttr, statusLabel, rateLimitNote, lookupTitle } from './render-helpers.js';
import { attachCardInteraction } from './selection.js';
import { attachTitleEggHover, startTitleEggPreview, stopTitleEggPreview } from './title-eggs.js';

function httpsArtwork(url) {
  return typeof url === 'string' && url.startsWith('https://') ? url : '';
}

export function renderWall() {
  const items = getFiltered();
  const selectedId = getSelectedId();
  const selectedIds = getSelectedIds();
  const wall = document.getElementById('wall-view');
  if (!wall) return;

  const mode = getWallMode();

  if (mode === 1) { // StacksUp — upright spines, books-on-shelf
    wall.className = 'on stacksup-mode';
    wall.innerHTML = items.map(t => {
      const sel = t.id === selectedId;
      const bulk = selectedIds.has(t.id);
      const pinned = t.photo_spine;
      const external = httpsArtwork(t.artwork_links?.spine?.url);
      const src = pinned || external || t.photo_thumbnail;
      const inner = src
        ? `<img class="su-img${pinned ? ' su-img-spine' : ''}" src="${esc(src)}" alt=""${pinned ? _cropStyle(t, 'spine', true) : ''}>`
        : `<div class="su-ph"><span class="su-ph-txt">${esc(t.title)}</span></div>`;
      return `<div class="su-card${sel ? ' sel' : ''}${bulk ? ' bulk-sel' : ''}" data-id="${esc(t.id)}"${_eggAttrs(t)}${_genresAttr(t)}><div class="cover-wrap">${inner}</div><div class="su-lbl">${esc(t.title)}</div></div>`;
    }).join('');

  } else if (mode === 2) { // Spine landscape
    wall.className = 'on spine-mode';
    wall.innerHTML = items.map(t => {
      const sel = t.id === selectedId;
      const bulk = selectedIds.has(t.id);
      const pinned = t.photo_spine;
      const src = pinned || httpsArtwork(t.artwork_links?.spine?.url) || t.photo_thumbnail;
      // External artwork is a raw link: only local pins receive crop metadata.
      const inner = src
        ? `<img class="spine-img" src="${esc(src)}" alt=""${pinned ? _cropStyle(t, 'spine', false) : ''}>`
        : `<div class="spine-ph"><span>${esc(t.title)}</span></div>`;
      return `<div class="spine-card${sel ? ' sel' : ''}${bulk ? ' bulk-sel' : ''}" data-id="${esc(t.id)}"${_eggAttrs(t)}${_genresAttr(t)}><div class="cover-wrap">${inner}</div></div>`;
    }).join('');

  } else if (mode === 3) { // Covers — face/portrait images
    wall.className = 'on covers-mode';
    wall.innerHTML = items.map(t => {
      const sel = t.id === selectedId;
      const bulk = selectedIds.has(t.id);
      const pinned = t.photo_face;
      const src = pinned || httpsArtwork(t.artwork_links?.face?.url) || t.photo_thumbnail;
      const inner = src
        ? `<img class="cover-img" src="${esc(src)}" alt=""${pinned ? _cropStyle(t, 'face', false) : ''}>`
        : `<div class="cover-ph"><span class="cover-ph-txt">${esc(t.title)}</span></div>`;
      return `<div class="cover-card${sel ? ' sel' : ''}${bulk ? ' bulk-sel' : ''}" data-id="${esc(t.id)}"${_eggAttrs(t)}${_genresAttr(t)}><div class="cover-wrap">${inner}</div><div class="cover-lbl">${esc(t.title)}</div></div>`;
    }).join('');

  } else {
    return;
  }

  // Desktop hover for both easter-egg kinds: genre effects are pure CSS
  // (:hover, keyed off data-genres — nothing to wire here), title-triggered
  // effects (Jaws/Ghostbusters/NOTLD/Speed Racer) need JS since they're
  // sound, not just CSS.
  wall.querySelectorAll('.su-card, .spine-card, .cover-card').forEach(c => attachTitleEggHover(c));

  const readOnly = getIsReadOnly();

  // Single click/tap opens detail; dblclick or hold toggles multi-select —
  // same gesture as the table view (selection.js), so wall/stacks/spine/cover
  // cards now support multi-select too (previously single-select only).
  // A hold that continues past the multi-select trigger also previews this
  // card's easter egg (genre CSS via .egg-active, title effects via JS) —
  // mobile has no :hover, so this is its substitute.
  wall.querySelectorAll('.su-card, .spine-card, .cover-card').forEach(c => {
    attachCardInteraction(c, {
      getId: () => c.dataset.id,
      onOpen: id => {
        if (readOnly) return;
        if (typeof window.openDetail === 'function') window.openDetail(id);
        else window.dispatchEvent(new CustomEvent('open-detail', { detail: id }));
      },
      onToggleSelect: id => {
        if (readOnly) return;
        const ids = getSelectedIds();
        ids.has(id) ? ids.delete(id) : ids.add(id);
        renderWall();
        window.updateBulkBar?.();
      },
      onLongPress: id => {
        const fbi = document.getElementById('fbi-overlay');
        const label = document.getElementById('fbi-tape-label');
        const youtubeWrap = document.getElementById('fbi-youtube-wrap');
        const tape = getInventory().find(t => t.id === id);
        if (fbi && label && youtubeWrap && tape) {
          label.textContent = tape.title || 'Untitled';
          fbi.classList.remove('youtube-mode');
          fbi.style.display = 'flex';
          searchYoutubeTrailer(tape.title, youtubeWrap, fbi);
        }
      },
      onEggPreview: () => { c.classList.add('egg-active'); startTitleEggPreview(c); },
      onEggPreviewEnd: () => { c.classList.remove('egg-active'); stopTitleEggPreview(c); },
    });
  });
}

async function searchYoutubeTrailer(title, container, fbiOverlay) {
  // #fbi-loading sits in the overlay, beside (not inside) the iframe wrapper.
  const loading = (fbiOverlay || container).querySelector('#fbi-loading');
  if (loading) loading.style.display = 'block';
  loadStreamingOptions(title, fbiOverlay);

  try {
    const res = await fetch(`/api/trailer?title=${encodeURIComponent(lookupTitle(title))}`);
    const limited = rateLimitNote(res);
    if (limited) { if (loading) loading.textContent = limited; return; }
    if (!res.ok) throw new Error('Search failed');
    
    const data = await res.json();
    if (!data.videoId) throw new Error('No video found');
    
    // Embed YouTube iframe
    const existing = container.querySelector('iframe');
    if (existing) existing.remove();
    
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube.com/embed/${data.videoId}?autoplay=1`;
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = 'none';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    iframe.allowFullscreen = true;
    
    container.appendChild(iframe);
    if (loading) loading.style.display = 'none';
    
    // Switch to youtube mode: hide warning, show video
    if (fbiOverlay) fbiOverlay.classList.add('youtube-mode');
  } catch (err) {
    console.error('Trailer search failed:', err);
    if (loading) loading.textContent = 'Trailer not found';
  }
}

// Pure builder: /api/streaming responds { options: [{ platform, url, type }] }.
// Only https URLs become links; anything else is dropped.
export function streamingLinksHtml(options) {
  if (!Array.isArray(options)) return '';
  return options
    .filter(o => o && typeof o.platform === 'string' && typeof o.url === 'string' && o.url.startsWith('https://'))
    .map(o => `<a class="fbi-stream-link" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">${esc(o.platform)}</a>`)
    .join('');
}

const streamingGen = new WeakMap();

export async function loadStreamingOptions(title, overlay) {
  const gen = (streamingGen.get(overlay) || 0) + 1;
  streamingGen.set(overlay, gen);
  const prior = overlay.querySelector('.fbi-stream-links');
  if (prior) prior.remove();
  try {
    const res = await fetch(`/api/streaming?title=${encodeURIComponent(lookupTitle(title))}`);
    const limited = rateLimitNote(res);
    if (limited) {
      // Streaming has its own, tighter budget, and Detail calls it without a trailer,
      // so it explains its own wait. The next load removes this row like any other.
      if (gen !== streamingGen.get(overlay)) return;
      const note = document.createElement('div');
      note.className = 'fbi-stream-links fbi-stream-note';
      note.textContent = limited;
      overlay.appendChild(note);
      return;
    }
    if (!res.ok) throw new Error('Streaming search failed');
    const data = await res.json();
    if (gen !== streamingGen.get(overlay)) return; // stale response
    const html = streamingLinksHtml(data.options);
    if (!html) return;
    const row = document.createElement('div');
    row.className = 'fbi-stream-links';
    row.innerHTML = html;
    overlay.appendChild(row);
  } catch (err) {
    console.error('Streaming search failed:', err);
  }
}
