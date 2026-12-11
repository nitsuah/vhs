// ── UI: TABS, DRAWER, KEYBOARD, HEADER BUTTONS ───────────────────────────
import { renderInv, updateBulkBar } from '../inventory.js';
import { playRewindSound, getSoundEnabled, toggleSound } from '../utils.js';
import { revPanel, showRevPanel } from '../review.js';
import { cards, captureQueue } from '../state.js';
import { barcodeMode } from '../camera.js';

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
