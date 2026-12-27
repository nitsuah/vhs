// ── LIST VIEW RENDER ──────────────────────────────────────────────────────────
import { getInventory, getSelectedId, getSelectedIds, getWallMode, getIsReadOnly, getColFilters } from './inventory-state.js';
import { getFiltered } from './filtering.js';
import { esc, _cropStyle, _eggAttrs, statusLabel, renderTagChips, rateLimitNote, lookupTitle } from './render-helpers.js';
import { openDetail as openDetailModal, renderDetailPhotos, initTagChips } from './detail-modal.js';
import { renderWall, loadStreamingOptions } from './wall-view.js';
import { attachCardInteraction } from './selection.js';
import { attachTitleEggHover, startTitleEggPreview, stopTitleEggPreview } from './title-eggs.js';

export function renderList() {
  const items = getFiltered();
  const selectedId = getSelectedId();
  const selectedIds = getSelectedIds();
  const tbl = document.getElementById('inv-tbl');
  if (!tbl) return;

  if (!items.length) {
    tbl.innerHTML = '';
    return;
  }

  const rows = items.map(t => {
    const sel = t.id === selectedId;
    const bulk = selectedIds.has(t.id);
    const tagStr = (t.tags || []).map(tag => `<span class="tag-chip small">${esc(tag)}</span>`).join('');
    // Table thumbnails should always be uniform — ignore per-role crop adjustments
    // (pan/zoom/rotation) so all rows align. Crop edits only affect Wall views.
    const thumbCropStyle = '';

    return `<tr class="tape-row${sel ? ' sel' : ''}${bulk ? ' bulk-sel' : ''}" data-id="${esc(t.id)}"${_eggAttrs(t)}>
      <td class="mc-2">${t.photo_thumbnail ? `<img class="tbl-thumb" src="${esc(t.photo_thumbnail)}" alt=""${thumbCropStyle}>` : `<div class="tbl-thumb-ph">📼</div>`}</td>
      <td class="cell-title mc-3"><span class="title-text">${esc(t.title)}</span></td>
      <td class="cell-year mc-4">${esc(t.year || '')}</td>
      <td class="cell-label mc-5">${esc(t.label || '')}</td>
      <td class="cell-format mc-6">${esc(t.format || 'VHS')}</td>
      <td class="cell-cond mc-7"><span class="cond-${esc(t.condition || 'good')}">${esc(t.condition || 'good')}</span></td>
      <td class="cell-status mc-8">${esc(statusLabel(t.status))}</td>
      <td class="cell-val mc-9">${esc(t.value_low || t.value_high ? `$${t.value_low || '?'}–$${t.value_high || '?'}` : '')}</td>
      <td class="cell-tags mc-10">${tagStr}</td>
    </tr>`;
  }).join('');

  tbl.innerHTML = rows;
  tbl.querySelectorAll('.tape-row').forEach(row => attachTitleEggHover(row));
  attachRowEvents(tbl);
}

function toggleSelected(id) {
  const set = getSelectedIds();
  set.has(id) ? set.delete(id) : set.add(id);
  renderList();
  updateBulkBar();
}

function modifierSelect(id, e, tbl) {
  if (e.shiftKey) {
    const ids = Array.from(tbl.querySelectorAll('.tape-row')).map(r => r.dataset.id);
    const a = ids.indexOf(getSelectedId());
    const b = ids.indexOf(id);
    if (a < 0) {
      getSelectedIds().clear();
      getSelectedIds().add(id);
    } else {
      const [lo, hi] = a < b ? [a, b] : [b, a];
      ids.slice(lo, hi + 1).forEach(i => getSelectedIds().add(i));
    }
  } else {
    const set = getSelectedIds();
    set.has(id) ? set.delete(id) : set.add(id);
  }
  renderList();
  updateBulkBar();
}

export function attachRowEvents(tbl) {
  // Read-only share pages keep the harmless gestures (long-press trailer,
  // held-egg preview) but drop open-detail and multi-select (#86).
  const readOnly = getIsReadOnly();
  tbl.querySelectorAll('.tape-row').forEach(row => {
    attachCardInteraction(row, {
      getId: () => row.dataset.id,
      onOpen: id => { if (!readOnly) openDetail(id); },
      onToggleSelect: id => { if (!readOnly) toggleSelected(id); },
      onLongPress: (id) => showTrailer(id),
      onModifierSelect: readOnly ? undefined : (id, e) => modifierSelect(id, e, tbl),
      onEggPreview: () => startTitleEggPreview(row),
      onEggPreviewEnd: () => stopTitleEggPreview(row),
    });
  });
}

function showTrailer(id) {
  const tape = getInventory().find(t => t.id === id);
  if (!tape) return;
  
  const fbi = document.getElementById('fbi-overlay');
  const label = document.getElementById('fbi-tape-label');
  const youtubeWrap = document.getElementById('fbi-youtube-wrap');
  
  if (!fbi || !label || !youtubeWrap) return;
  
  label.textContent = tape.title || 'Untitled';
  fbi.classList.remove('youtube-mode');
  fbi.style.display = 'flex';
  
  // Search YouTube for trailer
  searchYoutubeTrailer(tape.title, youtubeWrap, fbi);
}

async function searchYoutubeTrailer(title, container, fbiOverlay) {
  // #fbi-loading sits in the overlay, beside (not inside) the iframe wrapper.
  const loading = (fbiOverlay || container).querySelector('#fbi-loading');
  if (loading) loading.style.display = 'block';

  if (fbiOverlay) loadStreamingOptions(title, fbiOverlay);
  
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

export function openDetail(id) {
  openDetailModal(id);
}

export function updateBulkBar() {
  const count = getSelectedIds().size;
  const bar = document.getElementById('bulk-bar');
  if (!bar) return;
  if (count) {
    bar.style.display = 'flex';
    bar.querySelector('.bulk-count').textContent = count;
  } else {
    bar.style.display = 'none';
  }
}

export function renderStatsChips() {
  const root = document.getElementById('stats-chips');
  if (!root) return;
  const filters = getColFilters();
  const status = filters.status, condition = filters.condition;
  filters.status = '';
  const statusItems = getFiltered();
  filters.status = status;
  filters.condition = '';
  const conditionItems = getFiltered();
  filters.condition = condition;
  root.querySelectorAll('button[data-stats-filter]').forEach(button => {
    const key = button.dataset.statsFilter;
    const value = button.dataset.value;
    const items = key === 'status' ? statusItems : conditionItems;
    button.querySelector('.stats-count').textContent = items.filter(t => t[key] === value).length;
    button.setAttribute('aria-pressed', String(filters[key] === value));
  });
}

const EXPORT_BUTTONS = ['exp-json', 'exp-csv', 'exp-sell', 'exp-drafts', 'exp-tags', 'exp-print',
  'exp-json-mob', 'exp-csv-mob', 'exp-sell-mob', 'exp-drafts-mob', 'exp-print-mob'];

function syncExports(count) {
  EXPORT_BUTTONS.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = !count;
    el.title = count ? '' : 'No tapes yet';
  });
}

// One empty state for the table and every wall view: nothing saved yet, or
// nothing matching the current search and filters.
export function updateEmptyState() {
  const empty = document.getElementById('empty-state');
  if (!empty) return;
  const signedOut = document.getElementById('signed-out-landing')?.classList.contains('on');
  const total = getInventory().length;
  const show = !signedOut && !getFiltered().length;
  empty.style.display = show ? 'flex' : 'none';
  document.getElementById('inv-panel')?.classList.toggle('is-empty', show);
  if (!show) return;
  document.getElementById('empty-none').style.display = total ? 'none' : '';
  document.getElementById('empty-nomatch').style.display = total ? '' : 'none';
  const readOnly = getIsReadOnly();
  ['empty-steps', 'empty-add'].forEach(id => {
    document.getElementById(id).style.display = readOnly ? 'none' : '';
  });
}

export function updateCount() {
  const all = getInventory().length;
  syncExports(all);
  const filtered = getFiltered();
  const n = filtered.length;
  const isFiltered = n < all;
  let lo = 0, hi = 0, valCount = 0;
  for (const t of filtered) {
    if (t.value_low || t.value_high) {
      lo += parseFloat(t.value_low) || 0;
      hi += parseFloat(t.value_high) || 0;
      valCount++;
    }
  }
  const valStr = valCount ? ` <span style="color:var(--green);font-size:10px">$${Math.round(lo)}–$${Math.round(hi)}</span>` : '';
  const cnt = isFiltered ? `${n}<span style="color:var(--text3);font-size:10px">/${all}</span>` : String(all);
  const badge = document.getElementById('count-badge');
  if (badge) badge.innerHTML = `📼 ${cnt}${valStr}`;
  const lbl = document.getElementById('collect-count');
  if (lbl) lbl.textContent = isFiltered ? `${n}/${all}` : String(all);
}

window.quickFilter = function (status, cond) {
  const f = getColFilters();
  if (status !== undefined && status !== null) f.status = status;
  if (cond !== undefined && cond !== null) f.condition = cond;
  renderInv();
  updateCount();
};

export function renderInv() {
  renderStatsChips();
  syncExports(getInventory().length);
  if (document.body.dataset.tab === 'collect') {
    const list = document.getElementById('inv-list');
    const wall = document.getElementById('wall-view');
    if (getWallMode() === 0) {
      if (wall) wall.className = '';
      if (list) list.style.display = '';
      renderList();
    } else {
      if (list) list.style.display = 'none';
      renderWall();
    }
    updateEmptyState();
  }
}

document.getElementById('empty-add')?.addEventListener('click', () => window.openNewTapeModal?.());
document.getElementById('empty-clear')?.addEventListener('click', () => {
  const search = document.getElementById('search');
  if (search) search.value = '';
  const filters = getColFilters();
  Object.keys(filters).forEach(key => { filters[key] = ''; });
  renderInv();
  updateCount();
});

// FBI trailer close button
document.getElementById('fbi-youtube-close')?.addEventListener('click', () => {
  const fbi = document.getElementById('fbi-overlay');
  const wrap = document.getElementById('fbi-youtube-wrap');
  if (fbi) {
    fbi.classList.remove('youtube-mode');
    fbi.style.display = 'none';
  }
  if (wrap) {
    const iframe = wrap.querySelector('iframe');
    if (iframe) iframe.remove();
  }
});

document.getElementById('stats-chips')?.addEventListener('click', event => {
  const button = event.target.closest('button[data-stats-filter]');
  if (!button) return;
  const filters = getColFilters();
  const key = button.dataset.statsFilter;
  filters[key] = filters[key] === button.dataset.value ? '' : button.dataset.value;
  window.quickFilter(null, null);
});
