// ── UI: ADD TAPE AND DETAIL MODAL ACTIONS ────────────────────────────────
import { inventory, renderInv, updateCount, setIsNewTape, getIsNewTape, getSelectedId, getInventory, renderTagChips, renderDetailPhotos } from '../inventory.js';
import { dbAdd, dbPut, dbDel, dbUpdateTape, nextId } from '../db.js';
import { toast, fileToThumb } from '../utils.js';
import { lookupMetadata, getLastLookupFailure } from '../ai.js';
import { getIsReadOnly } from '../modules/inventory-state.js';
import { isAuthEnabled, getUser } from '../auth.js';

// ── ADD TAPE MANUALLY ────────────────────────────────────────────────────
async function openNewTapeModal() {
  const newId = await nextId();
  setIsNewTape(true);
  ['d-title','d-year','d-label','d-barcode','d-value-low','d-value-high','d-sold-price','d-notes'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  document.getElementById('d-format').value = 'VHS';
  document.getElementById('d-cond').value = 'good';
  document.getElementById('d-status').value = 'in_collection';
  document.getElementById('d-id').value = newId;
  document.getElementById('d-scanned').value = new Date().toLocaleString();
  const th = document.getElementById('detail-thumb');
  if (th) { th.src = ''; th.style.display = 'none'; }
  const tagWrap = document.getElementById('d-tag-chips');
  if (tagWrap) tagWrap.innerHTML = renderTagChips([]);
  window._resetDetailTabs?.();
  document.getElementById('d-delete').style.display = 'none';
  document.getElementById('m-detail').style.display = 'flex';
}
window.openNewTapeModal = openNewTapeModal;
document.getElementById('btn-add-tape')?.addEventListener('click', () => openNewTapeModal());

// ── DETAIL MODAL SAVE / CANCEL / DELETE / LOOKUP ─────────────────────────
document.getElementById('d-cancel')?.addEventListener('click', () => {
  setIsNewTape(false);
  document.getElementById('d-delete').style.display = '';
  document.getElementById('m-detail').style.display = 'none';
});

document.getElementById('d-save')?.addEventListener('click', async () => {
  const id = document.getElementById('d-id').value;
  const isNew = getIsNewTape();
  const inv = getInventory();
  const existing = inv.find(t => t.id === id) || {};
  const tags = existing.tags || [];
  const rec = {
    ...existing,
    id,
    title: document.getElementById('d-title').value.trim(),
    year: document.getElementById('d-year').value.trim(),
    label: document.getElementById('d-label').value.trim(),
    format: document.getElementById('d-format').value,
    barcode: document.getElementById('d-barcode').value.trim(),
    value_low: document.getElementById('d-value-low').value.trim(),
    value_high: document.getElementById('d-value-high').value.trim(),
    condition: document.getElementById('d-cond').value,
    status: document.getElementById('d-status').value,
    sold_price: document.getElementById('d-sold-price').value.trim(),
    condition_notes: document.getElementById('d-notes').value.trim(),
    tags,
    scanned_at: existing.scanned_at || new Date().toISOString(),
  };
  try {
    if (isNew) {
      await dbAdd(rec);
      inventory.push(rec);
    } else {
      await dbPut(rec);
      const idx = inventory.findIndex(t => t.id === id);
      if (idx >= 0) inventory[idx] = rec;
    }
    setIsNewTape(false);
    renderInv(); updateCount();
    document.getElementById('m-detail').style.display = 'none';
  } catch (e) {
    toast('Save failed: ' + e.message, 'err');
  }
});

// ── EBAY LISTING VALUATION ───────────────────────────────────────────────
// Saved tapes valuate-and-store via POST /api/tapes/:id/valuate; an unsaved
// new tape gets a preview from GET /api/valuate (nothing to persist onto yet).
// Figures are asking prices from ACTIVE listings, not sold prices — the copy
// below must not imply otherwise.
document.getElementById('d-ebay')?.addEventListener('click', async () => {
  const btn = document.getElementById('d-ebay');
  const id = document.getElementById('d-id').value;
  const title = document.getElementById('d-title').value.trim();
  const year = document.getElementById('d-year').value.trim();
  const format = document.getElementById('d-format').value;
  if (!title) { toast('Enter a title first', 'warn'); return; }

  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '🛒 …';
  try {
    let valuation;
    if (getIsNewTape()) {
      const qs = new URLSearchParams({ title, year, format });
      const r = await fetch(`/api/valuate?${qs}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || d.error || `HTTP ${r.status}`);
      valuation = d;
    } else {
      const r = await fetch(`/api/tapes/${encodeURIComponent(id)}/valuate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, year, format }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || d.error || `HTTP ${r.status}`);
      valuation = d.valuation;
      const idx = inventory.findIndex(t => t.id === id);
      if (idx >= 0 && d.tape) inventory[idx] = d.tape;
      renderInv();
    }

    if (!valuation || !valuation.sample_size) {
      toast(`No eBay listings found for "${valuation?.query || title}"`, 'warn', 5000);
      return;
    }
    document.getElementById('d-value-low').value = valuation.low;
    document.getElementById('d-value-high').value = valuation.high;
    toast(
      `eBay asking: $${valuation.low}–$${valuation.high} · avg $${valuation.average} ` +
      `(${valuation.sample_size} active listings, not sold prices)`,
      'ok', 7000
    );
  } catch (e) {
    toast('eBay lookup failed: ' + e.message, 'err', 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
});

document.getElementById('d-delete')?.addEventListener('click', () => {
  const title = document.getElementById('d-title').value || 'this tape';
  document.getElementById('del-text').textContent = `Delete "${title}"? This cannot be undone.`;
  document.getElementById('m-del-confirm').style.display = 'flex';
});

document.getElementById('del-cancel')?.addEventListener('click', () => {
  document.getElementById('m-del-confirm').style.display = 'none';
});

document.getElementById('del-ok')?.addEventListener('click', async () => {
  const id = getSelectedId();
  try {
    await dbDel(id);
    const idx = inventory.findIndex(t => t.id === id);
    if (idx >= 0) inventory.splice(idx, 1);
    renderInv(); updateCount();
    document.getElementById('m-del-confirm').style.display = 'none';
    document.getElementById('m-detail').style.display = 'none';
  } catch (e) {
    toast('Delete failed: ' + e.message, 'err');
  }
});

// ── ADD PHOTO ─────────────────────────────────────────────────────────────
document.getElementById('d-add-photo-file')?.addEventListener('click', () => {
  document.getElementById('d-photo-input')?.click();
});
document.getElementById('d-photo-input')?.addEventListener('change', async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  if (getIsReadOnly() || (isAuthEnabled() && !getUser())) {
    toast('Sign in to add photos', 'warn');
    return;
  }
  const id = document.getElementById('d-id').value;
  const t = inventory.find(x => x.id === id);
  if (!t) { toast('Save this tape before adding photos', 'warn'); return; }
  try {
    const thumbs = await Promise.all(files.map(f => fileToThumb(f)));
    await dbUpdateTape(id, current => {
      const photos = [...(current.photos || []), ...thumbs];
      return { ...current, photos, photo_thumbnail: current.photo_thumbnail || photos[0] };
    });
    const saved = inventory.find(x => x.id === id);
    if (saved) {
      if (getSelectedId() === id) renderDetailPhotos(saved);
      renderInv();
    }
  } catch (err) {
    toast('Add photo failed: ' + err.message, 'err');
  }
});

document.getElementById('d-lookup')?.addEventListener('click', async () => {
  const title = document.getElementById('d-title').value.trim();
  if (!title) return;
  const btn = document.getElementById('d-lookup');
  const orig = btn.textContent;
  btn.textContent = '…';
  try {
    const result = await lookupMetadata(title);
    if (result) {
      // Add to review queue so user can see the result and choose to apply
      const { addCard, showRevPanel } = await import('../review.js');
      addCard({
        title,
        year: result.year || '',
        label: result.label || '',
        format: result.format || 'VHS',
        value_low: result.value_low || '',
        value_high: result.value_high || '',
        imdb_id: result.imdb_id || '',
        poster: result.poster || '',
        status: 'in_collection'
      }, 'lookup', null, true);
      showRevPanel();
      toast('Metadata found — added to review queue', 'ok');
      if (getLastLookupFailure()) toast(getLastLookupFailure(), 'warn', 5000);
    } else {
      toast(getLastLookupFailure() || 'No metadata found for this title', 'warn', 5000);
    }
  } catch (e) {
    toast('Lookup failed: ' + e.message, 'err');
  } finally {
    btn.textContent = orig;
  }
});

// ── DETAIL MODAL TABS ────────────────────────────────────────────────────
(function(){
  function switchDetailTab(tab){
    document.querySelectorAll('#m-detail .modal-tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
    document.querySelectorAll('#m-detail .modal-tab-pane').forEach(p=>p.classList.toggle('active',p.id===`dtab-${tab}`));
  }
  document.querySelectorAll('#m-detail .modal-tab').forEach(btn=>btn.addEventListener('click',()=>switchDetailTab(btn.dataset.tab)));
  window._resetDetailTabs=()=>switchDetailTab('main');
})();
