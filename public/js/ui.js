// ── UI MODULE ──────────────────────────────────────────────────────────────
import { inventory, renderInv, getFiltered, updateBulkBar, updateCount, setIsNewTape, getIsNewTape, getWallMode, setWallMode, clearBulk, applyBulkStatus, deleteBulk, getSelectedId, getInventory, renderTagChips, esc, renderDetailPhotos } from './inventory.js';
import { dbAdd, dbPut, dbDel, dbUpdateTape, nextId } from './db.js';
import { toast, dl, playRewindSound, startStaticAnim, getSoundEnabled, toggleSound, fileToThumb } from './utils.js';
import { revPanel, showRevPanel, hideRevPanel } from './review.js';
import { apiKey, omdbKey, tmdbKey, apiProvider, ollamaUrl, ollamaModel, fastMode, cards, captureQueue, setApiKey, setOmdbKey, setTmdbKey, setApiProvider, setOllamaUrl, setOllamaModel, setFastMode, localAiUrl, setLocalAiUrl, setLocalAiModel, setVisionBackend, setVisionModel } from './state.js';
import { barcodeMode } from './camera.js';
import { checkOllama, updateAiBadge, callAI, lookupMetadata, getLastLookupFailure, findLocalAI, checkVisionBackends, populateVisionSelector, parseVisionSelection } from './ai.js';
import { setDbDot } from './db.js';
import { initTableUX, updateSortIndicators } from './modules/table-ux.js';
import { setSortValue, getSortValue, getIsReadOnly } from './modules/inventory-state.js';
import { isAuthEnabled, getUser } from './auth.js';

function csvCell(v) {
  const s = String(v ?? '');
  return `"${(/^[=+\-@]/.test(s) ? '\t' + s : s).replace(/"/g, '""')}"`;
}

function isSelfHosted() {
  return location.protocol === 'file:' ||
    /^(localhost|127\.|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/.test(location.hostname);
}

// ── TAB NAV ──────────────────────────────────────────────────────────────
export function setActiveTab(tab) {
  document.body.dataset.tab = tab;
  renderInv();
  ['capture', 'review', 'collect'].forEach(t => document.getElementById(`tab-${t}`)?.classList.toggle('active', t === tab));
  const onCapture = tab === 'capture';
  const btnCapEl = document.getElementById('btn-cap');
  const btnBcEl = document.getElementById('btn-barcode');
  if (btnCapEl) btnCapEl.disabled = !onCapture;
  if (btnBcEl) btnBcEl.disabled = !onCapture;
  if (tab === 'review' && cards.length && !revPanel.classList.contains('on')) showRevPanel();
}

export function updateTabBadge() {
  const badge = document.getElementById('tab-review-count');
  const tab = document.getElementById('tab-review');
  if (!badge) return;
  const n = cards.length;
  badge.textContent = n; badge.style.display = n ? '' : 'none';
  if (tab) tab.style.display = n ? '' : 'none';
  if (!n && document.body.dataset.tab === 'review') setActiveTab('capture');
}

export function openDrawer() { document.getElementById('hbr-drawer').classList.add('open'); document.getElementById('hbr-backdrop').classList.add('open'); }
export function closeDrawer() { document.getElementById('hbr-drawer').classList.remove('open'); document.getElementById('hbr-backdrop').classList.remove('open'); }

document.getElementById('tab-capture')?.addEventListener('click', () => setActiveTab('capture'));
document.getElementById('tab-review')?.addEventListener('click', () => setActiveTab('review'));
document.getElementById('tab-collect')?.addEventListener('click', () => {
  if (document.body.dataset.tab !== 'collect') playRewindSound();
  setActiveTab('collect');
});
setActiveTab('collect');
updateTabBadge();

// ── KEYBOARD ─────────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  const tag = document.activeElement?.tagName;
  const inp = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  const onCapture = document.body.dataset.tab === 'capture';
  if (e.code === 'Space' && !inp && !barcodeMode && onCapture) { e.preventDefault(); window.capture?.(); }
  if (e.code === 'Enter' && !inp && !barcodeMode && captureQueue.length && onCapture) { e.preventDefault(); window.processQueue?.(); }
  if (e.code === 'Escape') {
    if (document.getElementById('hbr-drawer')?.classList.contains('open')) { closeDrawer(); return; }
  }
  if (e.key === '?' && !inp) { document.getElementById('m-help').style.display = 'flex'; }
  if (e.key === 'n' && !inp) { window.openNewTapeModal?.(); }
  const selectedIds = window._getSelectedIds?.() || new Set();
  if (e.code === 'Escape' && selectedIds.size) { selectedIds.clear(); renderInv(); updateBulkBar(); return; }
});

// ── HAMBURGER MENU ────────────────────────────────────────────────────────
document.getElementById('btn-menu').addEventListener('click', openDrawer);
[['btn-add-tape-mob', 'btn-add-tape'], ['btn-settings-mob', 'btn-settings'], ['btn-help-mob', 'btn-help'],
 ['btn-fill-data-mob', 'btn-fill-data']].forEach(([mob, desk]) => {
  const m = document.getElementById(mob), d = document.getElementById(desk);
  if (m && d) m.addEventListener('click', () => { closeDrawer(); d.click(); });
});

// ── HELP MODAL ───────────────────────────────────────────────────────────
document.getElementById('btn-help').addEventListener('click',()=>document.getElementById('m-help').style.display='flex');
document.getElementById('help-close').addEventListener('click',()=>document.getElementById('m-help').style.display='none');

// ── EASTER EGGS MODAL ────────────────────────────────────────────────────
document.getElementById('btn-eggs')?.addEventListener('click',()=>{closeDrawer();document.getElementById('m-eggs').style.display='flex';});
document.getElementById('eggs-close')?.addEventListener('click',()=>document.getElementById('m-eggs').style.display='none');

// ── SOUND TOGGLE ─────────────────────────────────────────────────────────
function updateSoundBtn(){
  const btn=document.getElementById('btn-sound');
  if(btn)btn.textContent=getSoundEnabled()?'🔊 Sounds':'🔇 Sounds Off';
}
document.getElementById('btn-sound')?.addEventListener('click',()=>{
  toggleSound();
  updateSoundBtn();
  closeDrawer();
});
updateSoundBtn();

// ── FULLSCREEN ───────────────────────────────────────────────────────────
document.getElementById('btn-fullscreen')?.addEventListener('click',()=>{
  const el=document.documentElement;
  if(el.requestFullscreen)el.requestFullscreen().catch(()=>{});
  else if(el.webkitRequestFullscreen)el.webkitRequestFullscreen();
  closeDrawer();
});

// ── SETTINGS MODAL ───────────────────────────────────────────────────────
document.getElementById('btn-settings').addEventListener('click',()=>{
  document.getElementById('s-apikey').value=apiKey;
  document.getElementById('s-omdb-key').value=omdbKey;
  document.getElementById('s-tmdb-key').value=tmdbKey;
  document.getElementById('s-api-provider').value=apiProvider;
  document.getElementById('s-ollama-url').value=ollamaUrl;
  document.getElementById('s-ollama-model').value=ollamaModel;
  document.getElementById('s-fast-mode').checked=fastMode;
  // Self-hosting options stay collapsed on a hosted site.
  document.getElementById('s-advanced').open=isSelfHosted();
  const visionSelEl=document.getElementById('s-vision-backend');
  if(visionSelEl)delete visionSelEl.dataset.touched;
  populateVisionSelector();
  if(isAuthEnabled()&&!getUser()){
    // Both checks need a session: say so instead of calling them.
    document.getElementById('vision-backend-status').textContent='Sign in to see scan options.';
    document.getElementById('ollama-dot').className='ai-dot off';
    document.getElementById('ollama-status-text').textContent='Sign in to check';
  }else{
    checkOllama();
    // Don't clobber a choice made while discovery is still in flight.
    checkVisionBackends().then(()=>populateVisionSelector(undefined,undefined,visionSelEl?.dataset.touched?visionSelEl.value:null));
  }
  const localAiResults=document.getElementById('local-ai-results');
  if(localAiResults){
    if(localAiUrl){localAiResults.style.display='block';localAiResults.textContent=`Connected to local AI at ${localAiUrl}`;}
    else{localAiResults.style.display='none';localAiResults.textContent='';}
  }
  document.getElementById('m-settings').style.display='flex';
});
document.getElementById('s-vision-backend')?.addEventListener('change',e=>{e.target.dataset.touched='1';});
document.getElementById('s-cancel').addEventListener('click',()=>document.getElementById('m-settings').style.display='none');
document.getElementById('s-save').addEventListener('click',()=>{
  const newKey=document.getElementById('s-apikey').value.trim();
  const newOmdb=document.getElementById('s-omdb-key').value.trim();
  const newTmdb=document.getElementById('s-tmdb-key').value.trim();
  const newProvider=document.getElementById('s-api-provider').value;
  const newUrl=document.getElementById('s-ollama-url').value.trim()||(location.protocol==='file:'?'http://localhost:11434':'/api/ollama');
  const newModel=document.getElementById('s-ollama-model').value;
  const newFast=document.getElementById('s-fast-mode').checked;
  const visionSel=document.getElementById('s-vision-backend');
  // Only persist the scan backend when the user actually changed it, so a
  // failed or partial discovery can't overwrite the saved choice.
  if(visionSel&&visionSel.dataset.touched){
    const {backend,model}=parseVisionSelection(visionSel.value);
    setVisionBackend(backend);setVisionModel(model);
    localStorage.setItem('vhs-vision-backend',backend);
    model?localStorage.setItem('vhs-vision-model',model):localStorage.removeItem('vhs-vision-model');
  }
  setApiKey(newKey); setOmdbKey(newOmdb); setTmdbKey(newTmdb); setApiProvider(newProvider); setOllamaUrl(newUrl); setOllamaModel(newModel); setFastMode(newFast);
  newKey?localStorage.setItem('vhs-apikey',newKey):localStorage.removeItem('vhs-apikey'); // codeql[js/clear-text-storage-of-sensitive-data]
  newOmdb?localStorage.setItem('vhs-omdb-key',newOmdb):localStorage.removeItem('vhs-omdb-key'); // codeql[js/clear-text-storage-of-sensitive-data]
  newTmdb?localStorage.setItem('vhs-tmdb-key',newTmdb):localStorage.removeItem('vhs-tmdb-key'); // codeql[js/clear-text-storage-of-sensitive-data]
  localStorage.setItem('vhs-api-provider',newProvider);
  localStorage.setItem('vhs-ollama-url',newUrl);
  localStorage.setItem('vhs-ollama-model',newModel);
  localStorage.setItem('vhs-fast-mode',String(newFast));
  updateAiBadge();
  document.getElementById('m-settings').style.display='none';
});

// Test lookup button in settings
document.getElementById('s-test-lookup')?.addEventListener('click', async () => {
  const btn = document.getElementById('s-test-lookup');
  const resultEl = document.getElementById('s-test-result');
  const provider = document.getElementById('s-api-provider').value;
  const omdbKey = document.getElementById('s-omdb-key').value.trim();
  const tmdbKey = document.getElementById('s-tmdb-key').value.trim();
  
  if ((provider === 'omdb' && !omdbKey) || (provider === 'tmdb' && !tmdbKey)) {
    resultEl.textContent = `No ${provider.toUpperCase()} key set`;
    resultEl.style.color = 'var(--yellow)';
    return;
  }
  
  btn.disabled = true;
  btn.textContent = '🔍 Testing…';
  resultEl.textContent = '';
  
  try {
    const res = await fetch(`/api/lookup?title=The%20Matrix&provider=${provider}`, {
      headers: provider === 'tmdb' ? { 'x-tmdb-key': tmdbKey } : { 'x-omdb-key': omdbKey }
    });
    const data = await res.json();
    if (data.error) {
      resultEl.textContent = `Failed: ${data.reasons ? JSON.stringify(data.reasons) : data.message || data.error}`;
      resultEl.style.color = 'var(--red)';
    } else {
      resultEl.textContent = `OK: ${data.year || '?'} · ${data.label || '?'} · IMDB: ${data.imdb_id || 'none'}`;
      resultEl.style.color = 'var(--green)';
    }
  } catch (e) {
    resultEl.textContent = `Error: ${e.message}`;
    resultEl.style.color = 'var(--red)';
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 Test Lookup';
  }
});

// ── FIND LOCAL AI (Priority 3b) ──────────────────────────────────────────
document.getElementById('btn-find-local-ai')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-find-local-ai');
  const resultsEl = document.getElementById('local-ai-results');
  const customUrl = document.getElementById('s-local-ai-custom')?.value.trim() || '';
  const orig = btn.textContent;
  btn.disabled = true; btn.textContent = '🔎 Searching…';
  resultsEl.style.display = 'block';
  resultsEl.innerHTML = 'Checking known local endpoints…';
  try {
    const results = await findLocalAI(customUrl);
    const rejected = results.find(r => r.rejected);
    const found = results.filter(r => r.found);
    resultsEl.innerHTML = '';
    if (rejected) {
      const warn = document.createElement('div');
      warn.style.cssText = 'color:var(--yellow);margin-bottom:6px';
      warn.textContent = `"${rejected.url}" was not checked — custom URLs must be a loopback address (localhost/127.0.0.1). Captured photos are sent to whatever this connects to, so non-local hosts are refused.`;
      resultsEl.appendChild(warn);
    }
    if (!found.length) {
      const msg = document.createElement('div');
      msg.textContent = 'No local AI responded. Either nothing is running on these ports, or your browser blocked the connection for security ' +
        "(Chrome enforces Private Network Access checks that most local AI servers don't yet answer — Firefox does not enforce this, so it's worth trying there). " +
        'You can also enter a custom URL above and try again.';
      resultsEl.appendChild(msg);
      return;
    }
    found.forEach(r => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:4px';
      const modelPart = r.model ? ` (${esc(r.model)})` : '';
      row.innerHTML = `<span style="color:var(--green)">✓ ${esc(r.label)} found at ${esc(r.url)}${modelPart}</span>`;
      const connectBtn = document.createElement('button');
      connectBtn.className = 'hbtn';
      connectBtn.style.cssText = 'font-size:11px;padding:4px 9px';
      connectBtn.textContent = 'Connect';
      connectBtn.addEventListener('click', () => {
        if (r.kind === 'ollama') {
          document.getElementById('s-ollama-url').value = r.url;
          setOllamaUrl(r.url);
          localStorage.setItem('vhs-ollama-url', r.url);
          checkOllama();
        } else {
          setLocalAiUrl(r.url);
          setLocalAiModel(r.model || '');
          localStorage.setItem('vhs-local-ai-url', r.url);
          localStorage.setItem('vhs-local-ai-model', r.model || '');
        }
        updateAiBadge();
        connectBtn.textContent = '✓ Connected';
        connectBtn.disabled = true;
        toast(`Connected to ${r.label} at ${r.url}`, 'ok');
      });
      row.appendChild(connectBtn);
      resultsEl.appendChild(row);
    });
  } finally {
    btn.disabled = false; btn.textContent = orig;
  }
});
if (localAiUrl) {
  const customInput = document.getElementById('s-local-ai-custom');
  if (customInput) customInput.value = localAiUrl;
}

// ── SYSTEM HEALTH PANEL ───────────────────────────────────────────────────
async function runHealthCheck(){
  const dbDotEl=document.getElementById('health-db-dot');
  const dbMsg=document.getElementById('health-db-msg');
  const ollamaDotEl=document.getElementById('health-ollama-dot');
  const ollamaMsg=document.getElementById('health-ollama-msg');
  const remedEl=document.getElementById('health-remediation');
  const tsEl=document.getElementById('health-ts');
  dbDotEl.className='ai-dot spin2';dbMsg.textContent='Checking…';
  const visionDotEl=document.getElementById('health-vision-dot');
  const visionMsg=document.getElementById('health-vision-msg');
  ollamaDotEl.className='ai-dot spin2';ollamaMsg.textContent='Checking…';
  if(visionDotEl){visionDotEl.className='ai-dot spin2';visionMsg.textContent='Checking…';}
  remedEl.style.display='none';
  try{
    const h=await fetch('/api/health',{signal:AbortSignal.timeout(8000)}).then(r=>r.json());
    if(h.db==='ok'){dbDotEl.className='ai-dot ok';dbMsg.textContent='Connected to Neon';}
    else{dbDotEl.className='ai-dot off';dbMsg.textContent='Error: '+(h.dbError||'unknown');}
    if(h.ollama==='ok'){
      ollamaDotEl.className='ai-dot ok';
      const models=(h.ollamaModels||[]).join(', ')||'(no models pulled)';
      ollamaMsg.textContent='Connected · '+models;
    }else{
      ollamaDotEl.className='ai-dot off';
      ollamaMsg.textContent='Unreachable: '+(h.ollamaError||'unknown');
    }
    const v=h.vision||{};
    if(visionDotEl){
      if(v.workersAi==='ok'){
        visionDotEl.className='ai-dot ok';
        const left=(v.scansToday!==null&&v.scansToday!==undefined)?` · ${Math.max(0,(v.scanCap||0)-v.scansToday)}/${v.scanCap} free scans left today`:'';
        visionMsg.textContent=`Ready · ${v.model||'Llama 3.2 Vision'}${left}`;
      }else if(v.workersAi==='capped'){
        visionDotEl.className='ai-dot off';visionMsg.textContent=`Daily free cap of ${v.scanCap} scans reached — resets 00:00 UTC`;
      }else{
        visionDotEl.className='ai-dot off';visionMsg.textContent='Not available here (Cloudflare deployment only)';
      }
    }
    const remeds=[];
    if(h.db!=='ok')remeds.push('• DB: Check DATABASE_URL in .env and that Neon is reachable.');
    if(h.ollama!=='ok'&&v.workersAi!=='ok')remeds.push('• Ollama: Ensure the ollama container is running. Pull a model with "ollama pull llava:7b".');
    if(remeds.length){remedEl.style.display='';remedEl.innerHTML=remeds.join('<br>');}
    if(h.ts)tsEl.textContent='Checked '+new Date(h.ts).toLocaleTimeString();
    setDbDot(h.db==='ok'?'ok':'err');
  }catch(e){
    dbDotEl.className='ai-dot off';dbMsg.textContent='Health check failed: '+e.message;
    ollamaDotEl.className='ai-dot off';ollamaMsg.textContent='Could not reach server';
    if(visionDotEl){visionDotEl.className='ai-dot off';visionMsg.textContent='Could not reach server';}
    remedEl.style.display='';remedEl.textContent='• Server may be down or unreachable. Try refreshing the page.';
  }
}
document.getElementById('btn-health')?.addEventListener('click',()=>{
  closeDrawer();
  document.getElementById('m-health').style.display='flex';
  runHealthCheck();
});
document.getElementById('health-retry')?.addEventListener('click',runHealthCheck);
document.getElementById('health-close')?.addEventListener('click',()=>document.getElementById('m-health').style.display='none');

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
      const { addCard, showRevPanel } = await import('./review.js');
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

// ── CRT SCANLINES TOGGLE ─────────────────────────────────────────────────
(function(){
  const btn=document.getElementById('btn-crt');
  function setCrt(on){
    document.body.classList.toggle('crt-on',on);
    btn.classList.toggle('active',on);
    localStorage.setItem('vhs-crt',on?'1':'');
  }
  if(localStorage.getItem('vhs-crt')==='1')setCrt(true);
  btn.addEventListener('click',()=>setCrt(!document.body.classList.contains('crt-on')));
})();

document.getElementById('btn-import-mob')?.addEventListener('click',()=>{closeDrawer();document.getElementById('import-input').click();});
document.getElementById('btn-revalidate-mob')?.addEventListener('click',()=>{closeDrawer();document.getElementById('btn-revalidate').click();});
document.getElementById('btn-export-mob')?.addEventListener('click',e=>{
  e.stopPropagation();
  document.getElementById('exp-dd-mob').classList.toggle('open');
});
[['exp-json-mob','exp-json'],['exp-csv-mob','exp-csv'],['exp-sell-mob','exp-sell'],['exp-drafts-mob','exp-drafts'],['exp-print-mob','exp-print']].forEach(([mob,desk])=>{
  document.getElementById(mob)?.addEventListener('click',()=>{closeDrawer();document.getElementById(desk)?.click();});
});

// ── IMPORT ────────────────────────────────────────────────────────────────
document.getElementById('btn-import').addEventListener('click',()=>document.getElementById('import-input').click());
document.getElementById('import-input').setAttribute('accept','.json,.csv');
function parseImportCsv(text){
  const lines=text.trim().split(/\r?\n/);if(lines.length<2)return[];
  const headers=lines[0].split(',').map(h=>h.replace(/^"|"$/g,'').trim());
  return lines.slice(1).map(line=>{
    const vals=[];let cur='',inQ=false;
    for(let i=0;i<line.length;i++){
      const c=line[i];
      if(c==='"'){if(inQ&&line[i+1]==='"'){cur+='"';i++;}else inQ=!inQ;}
      else if(c===','&&!inQ){vals.push(cur);cur='';}
      else cur+=c;
    }
    vals.push(cur);
    const obj={};
    headers.forEach((h,i)=>obj[h]=vals[i]||'');
    return {
      id:obj['id']||obj['ID']||'',title:obj['title']||obj['Title']||'',
      year:obj['year']||obj['Year']||'',label:obj['label']||obj['Label']||'',
      format:obj['format']||obj['Format']||'VHS',condition:obj['condition']||obj['Condition']||'great',
      condition_notes:obj['condition_notes']||obj['Notes']||'',
      status:(obj['status']||obj['Status']||'in_collection').toLowerCase().replace(/\s+/g,'_'),
      barcode:obj['barcode']||obj['Barcode']||'',
      value_low:obj['value_low']||obj['Est. Low ($)']||'',
      value_high:obj['value_high']||obj['Est. High ($)']||'',
      tags:[],photos:[],photo_thumbnail:'',photo_face:null,photo_spine:null,
      scanned_at:obj['scanned_at']||new Date().toISOString(),
    };
  }).filter(r=>r.title);
}
document.getElementById('import-input').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    const text=await file.text();
    let data;
    if(file.name.endsWith('.csv')){
      data=parseImportCsv(text);
    }else{
      data=JSON.parse(text);
      if(!Array.isArray(data))throw new Error('Expected a JSON array');
    }
    const existingIds=new Set(inventory.map(t=>t.id));
    let added=0,skipped=0;
    for(const item of data){
      if(!item.title){skipped++;continue;}
      if(existingIds.has(item.id)){skipped++;continue;}
      const rec={
        id:item.id||await nextId(),
        title:item.title||'',year:item.year||'',label:item.label||'',
        format:item.format||'VHS',condition:item.condition||'great',
        condition_notes:item.condition_notes||'',status:item.status||'in_collection',
        barcode:item.barcode||'',tags:item.tags||[],
        value_low:item.value_low||'',value_high:item.value_high||'',
        imdb_id:item.imdb_id||'',
        photos:item.photos||[],photo_thumbnail:item.photo_thumbnail||'',
        photo_face:item.photo_face||null,photo_spine:item.photo_spine||null,
        photo_crop:item.photo_crop||null,
        scanned_at:item.scanned_at||new Date().toISOString(),
      };
      await dbAdd(rec);inventory.push(rec);existingIds.add(rec.id);added++;
    }
    renderInv();updateCount();
    toast(`Imported ${added} tape${added!==1?'s':''}${skipped?` (${skipped} skipped)`:''}`, added?'ok':'');
  }catch(err){
    toast('Import failed: '+err.message,'err',5000);
  }
  e.target.value='';
});

// ── EXPORT ───────────────────────────────────────────────────────────────
document.getElementById('btn-export').addEventListener('click',e=>{e.stopPropagation();document.getElementById('exp-dd').classList.toggle('on');});
document.addEventListener('click',()=>document.getElementById('exp-dd').classList.remove('on'));
document.getElementById('exp-json').addEventListener('click',()=>{
  const data=inventory.map(t=>({
    id:t.id,title:t.title,year:t.year||'',label:t.label||'',
    format:t.format||'VHS',condition:t.condition||'',condition_notes:t.condition_notes||'',
    barcode:t.barcode||'',tags:t.tags||[],status:t.status,scanned_at:t.scanned_at,
    value_low:t.value_low||'',value_high:t.value_high||'',imdb_id:t.imdb_id||'',
    photos:t.photos||[],photo_thumbnail:t.photo_thumbnail||'',
    photo_face:t.photo_face||null,photo_spine:t.photo_spine||null,
    photo_crop:t.photo_crop||null,
  }));
  dl(JSON.stringify(data,null,2),'vhs-inventory.json','application/json');
  document.getElementById('exp-dd').classList.remove('on');
});
document.getElementById('exp-csv').addEventListener('click',()=>{
  const cols=['id','title','year','label','format','condition','condition_notes','barcode','value_low','value_high','status','scanned_at'];
  const csv=[cols.join(','),...inventory.map(t=>cols.map(c=>csvCell(t[c])).join(','))].join('\n');
  dl(csv,'vhs-inventory.csv','text/csv');
  document.getElementById('exp-dd').classList.remove('on');
});
document.getElementById('exp-sell').addEventListener('click',()=>{
  const forSale=inventory.filter(t=>t.status==='for_sale');
  if(!forSale.length){alert('No tapes marked For Sale.');return;}
  const condMap={great:'Like New',good:'Good',fair:'Acceptable',poor:'For Parts or Not Working'};
  const cols=['Title','Year','Label','Format','Condition','Notes','Barcode','Est. Low ($)','Est. High ($)','eBay Condition'];
  const rows=forSale.map(t=>[
    t.title,t.year||'',t.label||'',t.format||'VHS',t.condition||'',
    t.condition_notes||'',t.barcode||'',t.value_low||'',t.value_high||'',
    condMap[t.condition]||''
  ].map(csvCell).join(','));
  dl([cols.map(c=>`"${c}"`).join(','),...rows].join('\n'),'vhs-for-sale.csv','text/csv');
  document.getElementById('exp-dd').classList.remove('on');
});
// ── SELL QUEUE: eBay/Mercari draft template generator ───────────────────
// One-command generator for `for_sale` tapes — produces a ready-to-paste
// title + description + suggested price per tape, so listing on eBay or
// Mercari is copy/paste rather than retyping from the collection.
// `condition` is a physical-condition grade only (like-new/good/fair/poor) —
// there's no recorded playback test-status field on a tape, so the wording
// here must not claim "tested and working". Listing a tape as tested when
// it hasn't actually been played is a real return/dispute risk, not just a
// wording nitpick.
const CONDITION_WORDING = {
  great: 'Like new, minimal wear.',
  good: 'Good used condition, normal shelf wear.',
  fair: 'Fair condition, visible wear (see photos).',
  poor: 'For parts/not working, or heavy wear — sold as-is.',
};
function buildSellDraft(t) {
  const bits = [t.title, t.year, t.label].filter(Boolean).join(' ');
  const title = `${bits}${t.format && t.format !== 'VHS' ? ` (${t.format})` : ' VHS'}`.slice(0, 80);
  const price = t.value_low && t.value_high ? `$${t.value_low}–$${t.value_high}`
    : t.value_low ? `$${t.value_low}` : t.value_high ? `$${t.value_high}` : 'price TBD — see comps';
  const cond = CONDITION_WORDING[t.condition] || CONDITION_WORDING.good;
  const tagLine = (t.tags || []).length ? `\nTags: ${t.tags.join(', ')}` : '';
  const notesLine = t.condition_notes ? `\nNotes: ${t.condition_notes}` : '';
  const desc = `${t.title}${t.year ? ` (${t.year})` : ''}${t.label ? ` — ${t.label}` : ''}\n`
    + `${cond}\nSuggested price: ${price}${tagLine}${notesLine}\n`
    + `From a smoke-free home. Ships securely, fast combined shipping on multiple tapes.`;
  return { id: t.id, title, desc, price };
}
document.getElementById('exp-drafts')?.addEventListener('click', () => {
  const forSale = inventory.filter(t => t.status === 'for_sale');
  if (!forSale.length) { toast('No tapes marked For Sale', 'err'); document.getElementById('exp-dd').classList.remove('on'); return; }
  const drafts = forSale.map(buildSellDraft);
  const cards = drafts.map(d => `<div class="draft-card">
    <div class="draft-id">${esc(d.id)}</div>
    <div class="draft-title">${esc(d.title)}</div>
    <pre class="draft-desc">${esc(d.desc)}</pre>
    <button class="draft-copy" data-id="${esc(d.id)}">📋 Copy listing text</button>
  </div>`).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Sell Drafts</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;color:#222;background:#f7f7f7}
h1{margin-bottom:2px}p{color:#777;font-size:13px;margin-bottom:18px}
.grid{display:flex;flex-direction:column;gap:14px;max-width:760px}
.draft-card{background:#fff;border:1px solid #ddd;border-radius:8px;padding:14px 16px}
.draft-id{font-family:monospace;font-size:10px;color:#999;margin-bottom:4px}
.draft-title{font-weight:700;font-size:14px;margin-bottom:8px}
.draft-desc{white-space:pre-wrap;font-family:inherit;font-size:12.5px;background:#fafafa;border:1px solid #eee;border-radius:5px;padding:8px 10px;margin:0 0 8px}
.draft-copy{padding:6px 12px;background:#222;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:12px}
.draft-copy.copied{background:#2a7}
@media print{.draft-copy{display:none}}</style></head>
<body><h1>Sell Drafts</h1><p>${drafts.length} tape${drafts.length !== 1 ? 's' : ''} marked For Sale — copy each listing into eBay or Mercari.</p>
<div class="grid">${cards}</div>
<script>
function fallbackCopy(text){
  var ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.focus(); ta.select();
  var ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  document.body.removeChild(ta);
  return ok;
}
document.querySelectorAll('.draft-copy').forEach(function(btn){
  btn.addEventListener('click', function(){
    var card = btn.closest('.draft-card');
    var text = card.querySelector('.draft-title').textContent + '\\n\\n' + card.querySelector('.draft-desc').textContent;
    function flash(ok){
      btn.textContent = ok ? '✓ Copied' : '✗ Copy failed — select text manually';
      btn.classList.toggle('copied', ok);
      setTimeout(function(){ btn.textContent = '📋 Copy listing text'; btn.classList.remove('copied'); }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function(){ flash(true); }, function(){ flash(fallbackCopy(text)); });
    } else {
      flash(fallbackCopy(text));
    }
  });
});
</script>
</body></html>`;
  const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close(); }
  document.getElementById('exp-dd').classList.remove('on');
});

document.getElementById('exp-tags')?.addEventListener('click',()=>{

  const items=inventory.filter(t=>t.status==='for_sale');
  if(!items.length){toast('No tapes marked For Sale','err');document.getElementById('exp-dd').classList.remove('on');return;}
  const tags=items.map(t=>{
    const price=t.value_low&&t.value_high?`$${esc(t.value_low)}–$${esc(t.value_high)}`:t.value_low?`$${esc(t.value_low)}`:t.value_high?`$${esc(t.value_high)}`:'$________';
    const meta=[t.year,t.label,t.condition].filter(Boolean).join(' · ');
    return `<div class="tag"><div class="t-title">${esc(t.title)}</div>${meta?`<div class="t-meta">${esc(meta)}</div>`:''}<div class="t-price">${price}</div><div class="t-id">${esc(t.id)}</div></div>`;
  }).join('');
  const html=`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Price Tags</title>
<style>@page{size:letter;margin:.4in}body{font-family:Arial,sans-serif;margin:0}
button{margin-bottom:12px;padding:7px 18px;background:#222;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:13px}
.grid{display:flex;flex-wrap:wrap;gap:8px}.tag{width:2.4in;border:1.5px dashed #aaa;padding:9px 11px;box-sizing:border-box;break-inside:avoid}
.t-title{font-size:13px;font-weight:700;line-height:1.3;margin-bottom:3px}.t-meta{font-size:10px;color:#666;margin-bottom:6px}
.t-price{font-size:22px;font-weight:900;color:#111}.t-id{font-size:9px;color:#bbb;margin-top:4px}
@media print{button{display:none}}</style></head>
<body><button onclick="window.print()">🖨 Print</button><div class="grid">${tags}</div></body></html>`;
  const w=window.open('','_blank');if(w){w.document.write(html);w.document.close();}
  document.getElementById('exp-dd').classList.remove('on');
});
document.getElementById('exp-print').addEventListener('click',()=>{
  const items=getFiltered();
  const condBadge={great:'✅ Great',good:'👍 Good',fair:'⚠️ Fair',poor:'❌ Poor'};
  const rows=items.map((t,i)=>`<tr style="background:${i%2?'#f9f9f9':'#fff'}">
    <td style="padding:6px 10px;font-family:monospace;font-size:11px;color:#666">${esc(t.id)}</td>
    <td style="padding:6px 10px;font-weight:600">${esc(t.title)}</td>
    <td style="padding:6px 10px;color:#555">${esc(t.year)}</td>
    <td style="padding:6px 10px;color:#555">${esc(t.label)}</td>
    <td style="padding:6px 10px">${condBadge[t.condition]||esc(t.condition)}</td>
    <td style="padding:6px 10px;color:#2a7">${(t.value_low||t.value_high)?`$${esc(t.value_low||'?')}–$${esc(t.value_high||'?')}`:''}</td>
    <td style="padding:6px 10px;font-size:11px;color:#777">${esc((t.tags||[]).join(', '))}</td>
  </tr>`).join('');
  const html=`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>VHS Inventory</title>
<style>body{font-family:system-ui,sans-serif;margin:30px;color:#222}h1{margin-bottom:4px}p{color:#777;font-size:13px;margin-bottom:20px}
table{width:100%;border-collapse:collapse;font-size:13px}th{background:#222;color:#fff;padding:8px 10px;text-align:left}
tr:hover{background:#f0f0f0!important}@media print{button{display:none}}</style></head>
<body><h1>VHS Collection</h1><p>Exported ${new Date().toLocaleDateString()} · ${items.length} tape${items.length!==1?'s':''}</p>
<button onclick="window.print()" style="margin-bottom:16px;padding:8px 18px;background:#222;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px">🖨 Print</button>
<table><tr><th>ID</th><th>Title</th><th>Year</th><th>Label</th><th>Condition</th><th>Est. Value</th><th>Tags</th></tr>${rows}</table></body></html>`;
  const w=window.open('','_blank');if(w){w.document.write(html);w.document.close();}
  document.getElementById('exp-dd').classList.remove('on');
});

// ── ACTIVITY LOG PANEL ───────────────────────────────────────────────────
(function(){
  const logPanel=document.getElementById('log-panel');
  const logOutput=document.getElementById('log-output');
  const followChk=document.getElementById('log-follow');
  const LEVEL_COLOR={'info':'#888','warn':'#c8a040','error':'#e84040'};
  let sse=null;
  function appendEntry(e){
    const ts=e.ts?esc(e.ts.slice(11,19)):'';
    const color=LEVEL_COLOR[e.level]||'#888';
    const msgEsc=esc(e.msg||'');
    const row=document.createElement('div');
    row.innerHTML=`<span style="color:#444">${ts}</span> <span style="color:${color}">${msgEsc}</span>`;
    logOutput.appendChild(row);
    if(followChk?.checked)logOutput.scrollTop=logOutput.scrollHeight;
    if(logOutput.children.length>300)logOutput.removeChild(logOutput.firstChild);
  }
  function openLogs(){
    logPanel.style.display='flex';
    if(sse)return;
    const es=new EventSource('/api/logs');
    sse=es;
    let _closeTimer=null;
    es.onmessage=e=>{try{appendEntry(JSON.parse(e.data));}catch{}};
    es.onopen=()=>{if(_closeTimer){clearTimeout(_closeTimer);_closeTimer=null;}};
    es.onerror=()=>{if(_closeTimer){clearTimeout(_closeTimer);_closeTimer=null;}_closeTimer=setTimeout(()=>{es.close();if(sse===es)sse=null;_closeTimer=null;},2000);};
  }
  document.getElementById('btn-logs')?.addEventListener('click',openLogs);
  document.getElementById('log-close')?.addEventListener('click',()=>{if(sse){sse.close();sse=null;}});
})();

// ── VHS EASTER EGGS ──────────────────────────────────────────────────────
if(Math.random()<1/50)setTimeout(()=>toast('📼 Be Kind, Rewind!','vhs-sticker',5000),1500);

// Shake to static (mobile)
(function(){
  let _lastShake=0,_px=0,_py=0,_pz=0;
  function onMotion(e){
    const a=e.accelerationIncludingGravity;if(!a)return;
    const now=Date.now();
    if(now-_lastShake<4000)return;
    const d=Math.abs(a.x-_px)+Math.abs(a.y-_py)+Math.abs(a.z-_pz);
    _px=a.x;_py=a.y;_pz=a.z;
    if(d>35){
      _lastShake=now;
      const c=document.getElementById('static-canvas');
      if(c)startStaticAnim(c,1000);
      setTimeout(()=>setActiveTab('capture'),400);
    }
  }
  if(typeof DeviceMotionEvent!=='undefined'){
    if(typeof DeviceMotionEvent.requestPermission==='function'){
      document.addEventListener('touchstart',()=>{
        DeviceMotionEvent.requestPermission().then(p=>{if(p==='granted')window.addEventListener('devicemotion',onMotion);}).catch(()=>{});
      },{once:true});
    }else{
      window.addEventListener('devicemotion',onMotion);
    }
  }
})();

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

// Expose for external callers
window.setActiveTab = setActiveTab;
window.updateTabBadge = updateTabBadge;
window.closeDrawer = closeDrawer;

