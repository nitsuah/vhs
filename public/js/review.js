// ── REVIEW PANEL ─────────────────────────────────────────────────────────
import { inventory, setInventory, renderInv, updateCount, esc, renderTagChips, initTagChips } from './inventory.js';
import { dbAdd, dbPut, nextId } from './db.js';
import { lookupMetadata, callAI, getLastLookupFailure } from './ai.js';
import { findDup, toast, rotateImage90CCW, triggerTapeInsertAnim, flashInvRow } from './utils.js';
import { cards, setCards, uidSeq, setUidSeq, nextUidSeq } from './state.js';
import { renderFillProposalCard, renderFillArtwork, attachFillProposalHandlers } from './modules/fill-proposals.js';

const revPanel = document.getElementById('review');
const revLoading = document.getElementById('rev-loading');
const revCardsEl = document.getElementById('rev-cards');
const revErr = document.getElementById('rev-err');
const revBulk = document.getElementById('rev-bulk');

// session-only set: prevents re-adding an item after confirm/discard within the same session
const seenJobIds = new Set();
function _seenAdd(id) { seenJobIds.add(id); }
function _seenDel(id) { seenJobIds.delete(id); }

export function addCard(data, source = null, thumb = null, expanded = false, jobId = null, processingState = 'ready', failReason = '') {
  cards.push({ uid: nextUidSeq(), data: { ...data }, source, thumb, expanded, jobId, processingState, failReason, _aiTitle: data.title || null });
}

function _claimJob(card) {
  if (!card) return;
  const id = card.jobId; if (!id) return;
  _seenAdd(id);
  if (card.processingState === 'processing' || card.processingState === 'queued') {
    fetch(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  } else {
    fetch(`/api/review/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  }
}

function _reportOutcome(card, action) {
  const srcId = card.srcJobId || card.jobId;
  if (!srcId) return;
  fetch('/api/analytics/outcome', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      job_id: srcId,
      action,
      final_title: card.data.title || null,
      final_year: card.data.year || null,
      final_label: card.data.label || null,
      imdb_id: card.data.imdb_id || null,
    })
  }).catch(() => {});
}

export function showRevPanel() {
  revPanel.classList.add('on');
  revLoading.style.display = 'none';
  revErr.style.display = 'none';
  revCardsEl.style.display = '';
  revBulk.style.display = '';
  document.getElementById('rev-title').textContent = 'Pending Review';
  window.updateTabBadge?.();
}

export function hideRevPanel() {
  revPanel.classList.remove('on');
  setCards([]);
  revCardsEl.innerHTML = ''; revBulk.classList.remove('on');
  document.getElementById('rev-title').textContent = 'Pending Review';
  window.updateTabBadge?.();
}

export function showRevErr(m) { revErr.style.display = 'block'; revErr.textContent = m; }

export function renderCards() {
  window.updateTabBadge?.();
  const readyCount = cards.filter(c => c.processingState === 'ready').length;
  const procCount = cards.filter(c => c.processingState === 'processing' || c.processingState === 'queued').length;
  revBulk.classList.toggle('on', readyCount > 0 || procCount > 0);
  const stopBtn = document.getElementById('btn-stop-proc');
  if (stopBtn) stopBtn.style.display = procCount ? '' : 'none';
  const discardAllBtn = document.getElementById('btn-discard-all');
  if (discardAllBtn) discardAllBtn.style.display = readyCount ? '' : 'none';
  const totalN = cards.length;
  if (!totalN) {
    revCardsEl.innerHTML = ''; revBulk.classList.remove('on');
    document.getElementById('rev-title').textContent = 'Pending Review';
    if (!revErr.style.display || revErr.style.display === 'none') revPanel.classList.remove('on');
    return;
  }
  revCardsEl.innerHTML = '<table class="rev-table"><thead><tr>' +
    '<th style="width:170px"></th>' +
    '<th>Title</th><th style="width:120px"></th>' +
  '</tr></thead><tbody>' + cards.map(card => {
    const proc = card.processingState === 'processing';
    const queued = card.processingState === 'queued';
    const fail = card.processingState === 'failed';
    const ready = card.processingState === 'ready';
    const confirmBtnEl = document.getElementById('btn-confirm-' + card.uid);
    if (card.source === 'fill-proposal') return renderFillProposalCard(card);
    const thumb = card.thumb ? `<img class="rev-thumb" src="${esc(card.thumb)}" alt="">` : '';
    const titleHtml = card.data.title ? esc(card.data.title) : '<em>Untitled</em>';
    const sourceBadge = card.source === 'scan' ? '<span class="rev-src">scanned</span>' :
      card.source === 'fill' ? '<span class="rev-src">fill</span>' :
      card.source === 'revalidate' ? '<span class="rev-src">reval</span>' :
      card.source === 'manual' ? '<span class="rev-src">manual</span>' : '';
    const metaBits = [];
    if (card.data.year) metaBits.push(`Year: ${esc(card.data.year)}`);
    if (card.data.label) metaBits.push(`Label: ${esc(card.data.label)}`);
    if (card.data.format) metaBits.push(`Format: ${esc(card.data.format)}`);
    if (card.data.value_low != null || card.data.value_high != null) {
      const lo = card.data.value_low != null ? `$${Number(card.data.value_low).toLocaleString()}` : '—';
      const hi = card.data.value_high != null ? `$${Number(card.data.value_high).toLocaleString()}` : '—';
      metaBits.push(`Value: ${lo}–${hi}`);
    }
    if (card.data.imdb_id) metaBits.push(`IMDb: ${esc(card.data.imdb_id)}`);
    const metaHtml = metaBits.length ? '<div class="rev-meta">' + metaBits.join(' · ') + '</div>' : '';
    const stateBadge = proc ? '<span class="rev-state proc">⏳ Processing…</span>' :
      queued ? '<span class="rev-state queued">⏳ Queued…</span>' :
      fail ? '<span class="rev-state fail">✗ Failed</span>' :
      ready ? '<span class="rev-state ok">Ready to confirm</span>' : '';
    const confirmDisabled = (proc || queued) && !card.data.title?.trim();
    return '<tr class="rev-card" data-uid="' + card.uid + '">' +
      '<td class="rev-thumb-cell">' + thumb + '</td>' +
      '<td class="rev-title-cell">' +
        '<div class="rev-title-row">' + titleHtml + sourceBadge + '</div>' +
        metaHtml + stateBadge +
      '</td>' +
      '<td class="rev-actions-cell">' +
        '<div class="rev-btn-row">' +
          '<button type="button" id="btn-confirm-' + card.uid + '" class="btn btn-ok" ' +
            'data-uid="' + card.uid + '" ' + (confirmDisabled ? 'disabled' : '') + '>Confirm</button>' +
          '<button type="button" class="btn btn-x" data-uid="' + card.uid + '" aria-label="Discard">Discard</button>' +
          (proc || queued ? '<button type="button" class="btn" data-uid="' + card.uid + '" aria-label="Retry" disabled>Retry</button>' : '') +
        '</div>' +
        (fail && card.failReason ? '<div class="rev-fail" role="alert">' + esc(card.failReason) + '</div>' : '') +
      '</td>' +
    '</tr>';
  }).join('') + '</tbody></table>';

  revCardsEl.querySelectorAll('.rev-card .btn-ok').forEach(btn => btn.addEventListener('click', () => confirmCard(+btn.dataset.uid)));
  revCardsEl.querySelectorAll('.rev-card .btn-x').forEach(btn => btn.addEventListener('click', () => discardCard(+btn.dataset.uid)));

  attachFillProposalHandlers(revCardsEl, renderCards, discardCard);
}

function syncCard(uid) {
  const card = cards.find(c => c.uid === uid);
  if (!card) return;
  revCardsEl.querySelectorAll(`[data-uid="${uid}"].c-f`).forEach(el => {
    if (el.dataset.f === 'tags') {
      card.data.tags = el.value ? el.value.split(',').map(s => s.trim()).filter(Boolean) : [];
    } else {
      card.data[el.dataset.f] = el.value;
    }
  });
}

export async function confirmCard(uid) {
  syncCard(uid);
  const card = cards.find(c => c.uid === uid);
  if (!card) return;
  if (card.source === 'fill-proposal') return;
  if ((card.processingState === 'processing' || card.processingState === 'queued') && !card.data.title?.trim()) return;
  const confirmBtnEl = document.getElementById('btn-confirm-' + uid);
  if (card.source === 'fill' || card.source === 'revalidate') {
    const tapeId = card.data.tape_id;
    const t = inventory.find(x => x.id === tapeId);
    if (!t) { toast('Tape not found — may been deleted', 'err'); discardCard(uid); return; }
    const APPLY_FIELDS = ['title', 'year', 'label', 'format', 'value_low', 'value_high', 'imdb_id'];
    const rec = { id: tapeId };
    for (const f of APPLY_FIELDS) if (card.data[f] != null) rec[f] = card.data[f];
    if (card.data.tags?.length) rec.tags = card.data.tags;
    const thumb = card.thumb;
    if (thumb) { rec.photos = [thumb]; rec.scanned_at = new Date().toISOString(); rec.photo_thumbnail = thumb; rec.photo_spine = thumb; }
    await Promise.all([dbAdd(rec), new Promise(r => setTimeout(r, 280))]);
    const aiTitle = card._aiTitle || null;
    const action = aiTitle && aiTitle !== rec.title ? 'corrected' : 'accepted';
    _reportOutcome(card, action);
    _claimJob(card);
    inventory.push(rec);
    renderInv();
    updateCount();
    triggerTapeInsertAnim(confirmBtnEl?.getBoundingClientRect());
    toast(`Saved: ${rec.title}`, 'ok');
    const confirmedIdx = cards.findIndex(c => c.uid === uid);
    setCards(cards.filter(c => c.uid !== uid));
    if (!cards.length) { hideRevPanel(); flashInvRow(rec.id); return; }
    const nextCard = cards[confirmedIdx] || cards[confirmedIdx - 1];
    if (nextCard) nextCard.expanded = true;
    renderCards();
    const nextEl = revCardsEl.querySelectorAll('.rev-card')[Math.min(confirmedIdx, cards.length - 1)];
    if (nextEl) nextEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    flashInvRow(rec.id);
  }
  if (card.source === 'scan' || card.source === 'manual') {
    const rec = { ...card.data, id: nextId() };
    if (card.thumb) { rec.photos = [card.thumb]; rec.scanned_at = new Date().toISOString(); rec.photo_thumbnail = card.thumb; rec.photo_spine = card.thumb; }
    await Promise.all([dbAdd(rec), new Promise(r => setTimeout(r, 280))]);
    const aiTitle = card._aiTitle || null;
    const action = aiTitle && aiTitle !== rec.title ? 'corrected' : 'accepted';
    _reportOutcome(card, action);
    _claimJob(card);
    inventory.push(rec);
    renderInv();
    updateCount();
    triggerTapeInsertAnim(confirmBtnEl?.getBoundingClientRect());
    toast(`Saved: ${rec.title}`, 'ok');
    const confirmedIdx = cards.findIndex(c => c.uid === uid);
    setCards(cards.filter(c => c.uid !== uid));
    if (!cards.length) { hideRevPanel(); flashInvRow(rec.id); return; }
    const nextCard = cards[confirmedIdx] || cards[confirmedIdx - 1];
    if (nextCard) nextCard.expanded = true;
    renderCards();
    const nextEl = revCardsEl.querySelectorAll('.rev-card')[Math.min(confirmedIdx, cards.length - 1)];
    if (nextEl) nextEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    flashInvRow(rec.id);
  }
}

export function discardCard(uid) {
  const card = cards.find(c => c.uid === uid);
  if (card && card.source === 'scan') _reportOutcome(card, 'discarded');
  _claimJob(card);
  setCards(cards.filter(c => c.uid !== uid));
  if (!cards.length) hideRevPanel();
  else renderCards();
}

document.getElementById('btn-confirm-all').addEventListener('click', async () => {
  for (const card of [...cards]) {
    if (card.source === 'fill-proposal' || card.processingState === 'processing' || card.processingState === 'queued') continue;
    syncCard(card.uid);
    if (card.data.title.trim()) await confirmCard(card.uid);
  }
});

document.getElementById('btn-discard-all').addEventListener('click', () => {
  for (const card of [...cards]) {
    if (card.source === 'fill-proposal') continue;
    discardCard(card.uid);
  }
});

document.getElementById('btn-stop-proc').addEventListener('click', async () => {
  for (const card of [...cards]) {
    if (card.processingState === 'processing' || card.processingState === 'queued') {
      if (card.jobId) await fetch(`/api/jobs/${encodeURIComponent(card.jobId)}`, { method: 'DELETE' });
      discardCard(card.uid);
    }
  }
});

function askDup(card, existingId) {
  const modal = document.createElement('div');
  modal.className = 'modal dup-modal';
  modal.innerHTML = '<div class="modal-inner"><h2>Duplicate detected</h2><p>A tape with the same title/year already exists.</p><div class="modal-actions"><button class="btn btn-ok" data-action="replace">Replace existing</button><button class="btn" data-action="keep-both">Keep both</button><button class="btn btn-x" data-action="cancel">Cancel</button></div></div>';
  document.body.appendChild(modal);
  return new Promise(resolve => {
    modal.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
      modal.remove();
      resolve(btn.dataset.action);
    }));
  });
}

revCardsEl.querySelectorAll('.rev-card .btn-ok').forEach(btn => btn.addEventListener('click', async () => {
  const uid = +btn.dataset.uid;
  const card = cards.find(c => c.uid === uid);
  if (!card || card.source !== 'scan') return confirmCard(uid);
  const existing = inventory.find(t => t.title?.toLowerCase() === card.data.title?.toLowerCase() && t.year === card.data.year);
  if (!existing) return confirmCard(uid);
  const choice = await askDup(card, existing.id);
  if (choice === 'cancel') return;
  if (choice === 'replace') { inventory.splice(inventory.indexOf(existing), 1); await dbPut(existing.id, { deleted: true }); }
  confirmCard(uid);
}));

export { _claimJob, _reportOutcome };