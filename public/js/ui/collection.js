// ── UI: SEARCH, SORT, ZOOM, BULK, WALL MODE ──────────────────────────────
import { renderInv, getWallMode, setWallMode, clearBulk, applyBulkStatus, deleteBulk } from '../inventory.js';
import { initTableUX, updateSortIndicators } from '../modules/table-ux.js';
import { setSortValue, getSortValue } from '../modules/inventory-state.js';

// ── COLLECT TAB: SEARCH / SORT / ZOOM / BULK ─────────────────────────────────
document.getElementById('search')?.addEventListener('input', () => renderInv());
document.getElementById('btn-search')?.addEventListener('click', () => { document.getElementById('search')?.focus(); renderInv(); });
(function initSort() {
  const sel = document.getElementById('sort-sel');
  if (!sel) return;
  const saved = getSortValue();
  if ([...sel.options].some(o => o.value === saved)) sel.value = saved;
  sel.addEventListener('change', () => {
    setSortValue(sel.value);
    renderInv();
    updateSortIndicators();
  });
})();
initTableUX();

(function initZoom() {
  // Shared across every collection view (Table + StacksUp/Spines/Covers) — a
  // single persisted value drives both CSS vars so zoom carries across
  // view switches with no per-view state to reconcile.
  const slider = document.getElementById('zoom-slider');
  if (!slider) return;
  const saved = localStorage.getItem('vhs-collection-zoom') || '1';
  document.documentElement.style.setProperty('--tbl-zoom', saved);
  document.documentElement.style.setProperty('--inv-zoom', saved);
  slider.value = saved;
  slider.addEventListener('input', () => {
    localStorage.setItem('vhs-collection-zoom', slider.value);
    document.documentElement.style.setProperty('--tbl-zoom', slider.value);
    document.documentElement.style.setProperty('--inv-zoom', slider.value);
  });
})();

document.getElementById('bulk-clear')?.addEventListener('click', () => clearBulk());
document.getElementById('bulk-apply')?.addEventListener('click', async () => {
  const status = document.getElementById('bulk-status-sel')?.value;
  if (status) await applyBulkStatus(status);
});
document.getElementById('bulk-del')?.addEventListener('click', async () => { await deleteBulk(); });

// ── WALL MODE TOGGLE ─────────────────────────────────────────────────────────
(function(){
  const btn = document.getElementById('btn-wall');
  // Mode 0=Table, 1=StacksUp (upright spines), 2=Spines (landscape), 3=Covers (face art)
  const labels = ['📋 Table', '📚 StacksUp', '⊠ Spines', '⊟ Covers'];
  if (!btn) return;
  function updateWallBtn() {
    const m = getWallMode();
    btn.textContent = labels[m];
    const hint = `View: ${labels[m].replace(/^\S+ /, '')}. Click to change view`;
    btn.title = hint;
    btn.setAttribute('aria-label', hint);
    btn.classList.toggle('active', m > 0);
  }
  btn.addEventListener('click', () => {
    setWallMode((getWallMode() + 1) % 4);
    updateWallBtn();
    renderInv();
  });
  updateWallBtn();
})();
