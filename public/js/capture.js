// ── BATCH UPLOAD ─────────────────────────────────────────────────────────
import { inventory, renderInv, updateCount, getSelectedIds } from './inventory.js';
import { dbAdd, nextId } from './db.js';
import { findDup } from './utils.js';
import { lookupBarcode, callAI, getLastLookupFailure, visionJobOptions, serverBackendForced, visionBackendLabel, checkVisionBackends } from './ai.js';
import { addCard, addProposalCard, showRevPanel, renderCards, setRevLoading, setRevMsg, cards, _seenAdd, _seenDel, seenJobIds } from './review.js';
import { captureQueue, setCaptureQueue, nextUidSeq } from './state.js';
import { apiKey, localAiUrl, apiProvider, omdbKey, tmdbKey } from './state.js';
import { fileToScanB64, fileToThumb } from './utils.js';
import { isCapturing, barcodeMode, cropEl, vidWrap, btnCap, video, cropFrac } from './camera.js';
import { toast, flashInvRow } from './utils.js';

const fileInput = document.getElementById('file-input');

document.getElementById('btn-upload').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  if (!fileInput.files.length) return;
  const files = [...fileInput.files]; fileInput.value = '';
  let unreadable = 0;
  for (const f of files) {
    try {
      const [b64, thumb] = await Promise.all([fileToScanB64(f), fileToThumb(f)]);
      captureQueue.push({ base64: b64, thumb });
    } catch (e) { unreadable++; console.warn('Upload stage error:', e); }
  }
  if (unreadable) toast(`${unreadable} file${unreadable > 1 ? 's' : ''} could not be read as an image`, 'err', 5000);
  renderQueue();
});

// ── CAPTURE QUEUE RENDER ──────────────────────────────────────────────────
const queueStrip = document.getElementById('queue-strip');
queueStrip?.addEventListener('click', e => e.stopPropagation());

function renderQueue() {
  if (!queueStrip) return;
  if (!captureQueue.length) { queueStrip.classList.remove('on'); queueStrip.innerHTML = ''; return; }
  queueStrip.classList.add('on');
  const n = captureQueue.length;
  const imgs = [...captureQueue].reverse().map((item, displayIdx) => {
    const origIdx = n - 1 - displayIdx;
    const preview = item.thumb
      ? `<img src="${item.thumb}" alt="">`
      : `<span style="font-size:20px;width:60px;height:42px;display:flex;align-items:center;justify-content:center;border-radius:4px;border:1px solid var(--border2);background:var(--bg3);pointer-events:none;flex-shrink:0">📼</span>`;
    return `<div class="q-item">${preview}<button class="q-rm" data-i="${origIdx}">×</button></div>`;
  }).join('');
  queueStrip.innerHTML =
    `<div class="q-actions"><button id="btn-process-q">⬤ Analyze ${n}</button>${n > 1 ? `<button id="btn-clear-q">Clear</button>` : ''}<span class="q-count">Space=stage · Enter=analyze</span></div><div class="q-imgs">${imgs}</div>`;
  queueStrip.querySelectorAll('.q-rm').forEach(btn => btn.addEventListener('click', e => {
    e.stopPropagation(); captureQueue.splice(+btn.dataset.i, 1); renderQueue();
  }));
  document.getElementById('btn-process-q')?.addEventListener('click', e => { e.stopPropagation(); processQueue(); });
  document.getElementById('btn-clear-q')?.addEventListener('click', e => { e.stopPropagation(); setCaptureQueue([]); renderQueue(); });
}

// ── CAPTURE → STAGE ───────────────────────────────────────────────────────
function cropFrame() {
  if (!video.srcObject || video.readyState < 2) return null;
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const cr = vidWrap.getBoundingClientRect();
  const vAR = vw / vh, cAR = cr.width / cr.height;
  let dw, dh, dx, dy;
  if (vAR > cAR) { dh = cr.height; dw = cr.height * vAR; dx = (cr.width - dw) / 2; dy = 0; }
  else { dw = cr.width; dh = cr.width / vAR; dx = 0; dy = (cr.height - dh) / 2; }
  const bx = cropFrac.x * cr.width, by = cropFrac.y * cr.height, bw = cropFrac.w * cr.width, bh = cropFrac.h * cr.height;
  const sx = Math.max(0, (bx - dx) / dw * vw), sy = Math.max(0, (by - dy) / dh * vh);
  const sw = Math.min(vw - sx, bw / dw * vw), sh = Math.min(vh - sy, bh / dh * vh);
  const c = document.createElement('canvas');
  c.width = Math.round(sw); c.height = Math.round(sh);
  c.getContext('2d').drawImage(video, Math.round(sx), Math.round(sy), Math.round(sw), Math.round(sh), 0, 0, c.width, c.height);
  return c;
}

function capture() {
  if (isCapturing || barcodeMode) return;
  const frame = cropFrame(); if (!frame) return;
  const fullThumb = frame.toDataURL('image/jpeg', .6);
  document.getElementById('thumb-img').src = fullThumb;
  document.getElementById('thumb-wrap').style.display = 'flex';
  if (cropEl.dataset.preset === 'multispine') {
    const N = 5;
    const sliceW = Math.round(frame.width / N);
    for (let i = 0; i < N; i++) {
      const c = document.createElement('canvas');
      c.width = sliceW; c.height = frame.height;
      c.getContext('2d').drawImage(frame, i * sliceW, 0, sliceW, frame.height, 0, 0, sliceW, frame.height);
      captureQueue.push({ base64: c.toDataURL('image/jpeg', .92).split(',')[1], thumb: c.toDataURL('image/jpeg', .6) });
    }
    toast(`Staged ${N} spine slices`, 'ok', 2000);
  } else {
    captureQueue.push({ base64: frame.toDataURL('image/jpeg', .92).split(',')[1], thumb: fullThumb });
  }
  renderQueue();
}
btnCap.addEventListener('click', capture);
window.capture = capture;

// ── BARCODE CARD ─────────────────────────────────────────────────────────
async function addBarcodeCard(code) {
  const meta = await lookupBarcode(code).catch(() => null);

  if (meta && meta.title) {
    const dup = findDup(meta.title, inventory);
    if (dup) { toast(`Already in collection: "${dup.title}"`, 'err', 5000); return; }
    const bcDup = inventory.find(t => t.barcode === code);
    if (bcDup) { toast(`Already in collection: "${bcDup.title || code}"`, 'err', 5000); return; }

    const useUpcId = code && /^\d{8,14}$/.test(code) && !inventory.find(t => t.id === code);
    const recId = useUpcId ? code : await nextId();
    const rec = {
      id: recId, title: meta.title, year: meta.year || '', label: meta.label || '',
      format: 'VHS', condition: 'good', condition_notes: '', status: 'in_collection',
      barcode: code, tags: [], value_low: '', value_high: '', imdb_id: meta.imdb_id || '',
      photos: [], photo_thumbnail: '', photo_spine: null, photo_face: null,
      scanned_at: new Date().toISOString(),
    };
    await dbAdd(rec);
    inventory.push(rec);
    renderInv(); updateCount();
    toast(`Added: ${rec.title}`, 'ok', 3000);
    flashInvRow(rec.id);
  } else {
    const uid = nextUidSeq();
    const card = { uid, data: { barcode: code, format: 'VHS', condition: 'good', status: 'in_collection', notes: '' }, source: 'barcode', thumb: null, expanded: true, jobId: null, processingState: 'ready', failReason: '' };
    cards.push(card);
    showRevPanel();
    renderCards();
    toast(getLastLookupFailure() || `No match for ${code} — enter title manually`, 'warn', 4500);
  }
}

async function processQueue() {
  if (!captureQueue.length) return;
  const queue = [...captureQueue];
  setCaptureQueue([]); renderQueue();

  const barcodeItems = queue.filter(item => item.barcode);
  const imageItems = queue.filter(item => !item.barcode);

  for (const item of barcodeItems) {
    await addBarcodeCard(item.barcode);
  }

  if (!imageItems.length) return;

  // Browser-side Claude / local AI handles scans unless the user picked a
  // specific server backend in Settings (Workers AI, Ollama, manual).
  await checkVisionBackends().catch(() => null);
  if ((apiKey || localAiUrl) && !serverBackendForced()) {
    showRevPanel(); setRevLoading(true);
    for (let i = 0; i < imageItems.length; i++) {
      setRevMsg(`Analyzing image ${i + 1} of ${imageItems.length}…`);
      let results = [];
      try { results = await callAI(imageItems[i].base64); }
      catch (e) { console.warn('Queue process (client):', e); }
      const wasEmpty = !cards.length;
      results.forEach((d, j) => addCard({ ...d, condition: d.condition || 'good', status: 'in_collection', notes: '' }, null, imageItems[i].thumb, wasEmpty && i === 0 && j === 0));
      // A photo nothing was read from still gets a card, so it is not lost.
      if (!results.length) addCard({ title: '', format: 'VHS', condition: 'good', status: 'in_collection', notes: '' }, null, imageItems[i].thumb, false, null, 'ready', 'No tapes could be read from this photo — add the title from the picture.');
      renderCards();
    }
    setRevLoading(false);
    return;
  }

  let submitted = 0;
  const jobOpts = visionJobOptions();
  const unsent = [];
  let unsentWhy = '';
  for (const item of imageItems) {
    if (unsentWhy) { unsent.push(item); continue; }
    try {
      const r = await fetch('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: item.base64, thumb: item.thumb, ...jobOpts }) });
      if (r.status === 401) { unsentWhy = 'Sign in to queue scans'; unsent.push(item); continue; }
      if (r.status === 429) { unsentWhy = 'Too many scans at once. Wait a minute'; unsent.push(item); continue; }
      if (r.ok) {
        const { id: uploadJobId } = await r.json();
        const card = { uid: nextUidSeq(), data: { format: 'VHS', condition: 'good', status: 'in_collection', notes: '' }, source: null, thumb: item.thumb, expanded: false, jobId: uploadJobId, srcJobId: uploadJobId, processingState: submitted === 0 && !barcodeItems.length ? 'processing' : 'queued', failReason: '', inflightSince: new Date().toISOString() };
        cards.push(card);
        submitted++;
      } else { unsent.push(item); }
    } catch (e) { unsent.push(item); console.warn('Job submit error:', e); }
  }
  // Keep what the server did not take, so no photo is lost.
  if (unsent.length) {
    setCaptureQueue([...unsent, ...captureQueue]); renderQueue();
    toast(`${unsentWhy || 'Upload failed'}: ${unsent.length} photo${unsent.length > 1 ? 's' : ''} kept in the queue`, 'err', 6000);
  }
  if (submitted) {
    showRevPanel();
    renderCards();
    toast(jobOpts.backend === 'manual'
      ? `${submitted} image${submitted > 1 ? 's' : ''} saved for manual review`
      : `${submitted} image${submitted > 1 ? 's' : ''} queued — ${visionBackendLabel()} is analyzing…`, 'ok', 4000);
  }
}
window.processQueue = processQueue;
// camera.js calls this via window (not a direct import) to avoid a circular
// module dependency — see the comment above camera.js's own imports.
window.addBarcodeCard = addBarcodeCard;


// ── PROPOSAL-ONLY FILL REVIEW ─────────────────────────────────────────────
const fillButton = document.getElementById('bulk-fill');
let fillRequestActive = false;
const FILL_FAILURE_CODES = new Set(['not_configured', 'no_match', 'unreachable', 'provider_error', 'skipped']);

function safeFillFailureText(failures) {
  return Object.entries(failures || {}).filter(([provider, code]) =>
    ['omdb', 'tmdb', 'ollama'].includes(provider) && FILL_FAILURE_CODES.has(code))
    .map(([provider, code]) => provider + ': ' + code).join(' · ');
}

fillButton?.addEventListener('click', requestFillProposals);

async function requestFillProposals() {
  if (fillRequestActive) return;
  const selected = [...getSelectedIds()].map(id => inventory.find(t => String(t.id) === String(id))).filter(Boolean);
  if (!selected.length) { toast('Select tapes to generate Fill proposals.', 'warn'); return; }

  fillRequestActive = true;
  fillButton.disabled = true;
  const status = document.getElementById('fill-review-status');
  if (status) { status.style.display = 'block'; status.textContent = 'Generating proposals…'; }
  showRevPanel(); setRevLoading(true);
  const noProposalNotes = [];
  let proposalCount = 0;
  let artworkTapes = 0;
  try {
    for (let i = 0; i < selected.length; i++) {
      const tape = selected[i];
      const title = String(tape.title || '').trim();
      setRevMsg('Generating proposals ' + (i + 1) + ' of ' + selected.length + '…');
      if (status) { status.style.display = 'block'; status.textContent = 'Generating proposals ' + (i + 1) + ' of ' + selected.length + '…'; }
      if (!title) { noProposalNotes.push('Tape ' + String(tape.id || '') + ': title_required'); continue; }
      const requestTape = {
        label: title, year: tape.year ?? '', format: tape.format ?? '',
        value_low: tape.value_low ?? '', value_high: tape.value_high ?? '',
        barcode: tape.barcode ?? '', imdb_id: tape.imdb_id ?? '',
      };
      const headers = { 'Content-Type': 'application/json' };
      if (omdbKey) headers['x-omdb-key'] = omdbKey;
      if (tmdbKey) headers['x-tmdb-key'] = tmdbKey;
      try {
        const response = await fetch('/api/fill/proposals', {
          method: 'POST', headers,
          body: JSON.stringify({ tape: requestTape, provider: apiProvider === 'tmdb' ? 'tmdb' : 'omdb', noai: false }),
        });
        if (!response.ok) {
          const failure = response.status === 429 ? await response.json().catch(() => null) : null;
          // Further tapes would be refused too, so stop and say why.
          if (failure?.error === 'daily_limit') { noProposalNotes.push(failure.message); break; }
          noProposalNotes.push(title + ': request_failed'); continue;
        }
        const result = await response.json();
        if (!Array.isArray(result.proposals)) { noProposalNotes.push(title + ': invalid_response'); continue; }
        const card = addProposalCard(tape, result.proposals, result.partialFailures);
        if (card) { proposalCount += card.proposals.length; if (Object.keys(card.artwork || {}).length) artworkTapes++; }
        else noProposalNotes.push(title + ': no_proposals' + (safeFillFailureText(result.partialFailures) ? ' (' + safeFillFailureText(result.partialFailures) + ')' : ''));
      } catch {
        noProposalNotes.push(title + ': request_failed');
      }
    }
  } finally {
    setRevLoading(false); setRevMsg('');
    renderCards();
    if (status) {
      status.style.display = 'block';
      const artNote = artworkTapes ? artworkTapes + ' tape(s) missing cover/spine artwork: use Find artwork on each card. ' : '';
      status.textContent = (proposalCount || artworkTapes)
        ? artNote + 'Generated ' + proposalCount + ' field proposal(s). Review only; nothing saved.' + (noProposalNotes.length ? ' ' + noProposalNotes.join(' · ') : '')
        : 'No proposals generated. ' + (noProposalNotes.join(' · ') || 'No missing or suspicious fields were found.') + ' Nothing saved.';
    }
    if (!cards.length) showRevPanel();
    fillRequestActive = false;
    fillButton.disabled = false;
  }
}

// ── JOB POLLING ──────────────────────────────────────────────────────────
let jobPollTimer = null;

async function pollReviewItems() {
  try {
    const items = await fetch('/api/review/pending').then(r => (r.status === 401 ? null : r.json()));
    if (!Array.isArray(items)) return;
    let changed = 0;
    for (const item of items) {
      if (seenJobIds.has(item.id) || seenJobIds.has(item.job_id)) continue;
      const existing = cards.find(c => c.srcJobId === item.job_id && (c.processingState === 'processing' || c.processingState === 'queued'));
      if (!existing && cards.some(c => c.jobId === item.id)) continue;
      const data = { ...((typeof item.data === 'object' ? item.data : {}) || {}), condition: item.data?.condition || 'good', status: item.data?.status || 'in_collection' };
      if (existing) {
        const userTitle = (existing.data.title || '').trim();
        existing.jobId = item.id;
        existing.data = userTitle ? { ...data, title: userTitle } : data;
        existing.processingState = item.status === 'failed' ? 'failed' : 'ready';
        existing.failReason = item.fail_reason || '';
        const nextQueued = cards.find(c => c.processingState === 'queued');
        if (nextQueued) nextQueued.processingState = 'processing';
      } else {
        const wasEmpty = !cards.length;
        addCard(data, item.source || 'scan', item.thumb, wasEmpty, item.id, item.status === 'failed' ? 'failed' : 'ready', item.fail_reason || '');
        showRevPanel();
      }
      changed++;
    }
    if (changed) renderCards();
  } catch (e) { console.warn('Review poll error:', e); }
}

async function resumeInflightJobs() {
  try {
    const jobs = await fetch('/api/jobs/inflight').then(r => (r.status === 401 ? null : r.json()));
    if (!Array.isArray(jobs) || !jobs.length) return;
    let added = 0;
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      if (seenJobIds.has(job.id) || cards.some(c => c.srcJobId === job.id || c.jobId === job.id)) continue;
      const state = job.status === 'processing' ? 'processing' : 'queued';
      const card = { uid: nextUidSeq(), data: { format: 'VHS', condition: 'good', status: 'in_collection', notes: '' }, source: null, thumb: job.thumb, expanded: false, jobId: job.id, srcJobId: job.id, processingState: state, failReason: '', inflightSince: job.created_at };
      cards.push(card);
      added++;
    }
    if (added) { showRevPanel(); renderCards(); }
  } catch (e) { console.warn('Resume inflight error:', e); }
}

let _pollInterval = 5000;
export function startJobPoller() {
  if (jobPollTimer) return;
  const schedulePoll = () => {
    jobPollTimer = setTimeout(async () => {
      const t0 = Date.now();
      await Promise.all([pollReviewItems(), updateQueueStatus()]);
      const elapsed = Date.now() - t0;
      const total = cards.length;
      if (total >= 75) console.info(`[vhs-queue] ${total} cards in review, poll took ${elapsed}ms`);
      if (total >= 100) _pollInterval = Math.min(15000, _pollInterval + 1000);
      else _pollInterval = 5000;
      schedulePoll();
    }, _pollInterval);
  };
  resumeInflightJobs();
  pollReviewItems();
  updateQueueStatus();
  schedulePoll();
}

// ── QUEUE STATUS ─────────────────────────────────────────────────────────
const queueStatusEl = document.getElementById('queue-status');
let queueBusy = false;
async function updateQueueStatus() {
  if (queueBusy) return; queueBusy = true;
  try {
    const s = await fetch('/api/jobs/status').then(r => (r.status === 401 ? null : r.json()));
    if (!s) { queueStatusEl.style.display = 'none'; return; }
    const active = (s.pending || 0) + (s.processing || 0);
    const retrying = s.failed || 0;
    const newReady = s.review_pending || 0;
    if (!active && !retrying && !newReady) { queueStatusEl.style.display = 'none'; return; }
    queueStatusEl.style.display = 'flex';
    const parts = [];
    if (s.pending) parts.push(`<span class="qs-badge qs-pending">⏳ ${s.pending} queued</span>`);
    if (s.processing) parts.push(`<span class="qs-badge qs-proc">⟳ ${s.processing} analyzing</span>`);
    if (retrying) parts.push(`<span class="qs-badge qs-pending">↺ ${retrying} retrying</span>`);
    if (newReady) parts.push(`<span class="qs-badge" style="background:rgba(61,187,61,.15);color:var(--green);border:1px solid rgba(61,187,61,.3);cursor:pointer" title="Click to open review panel" id="qs-ready-btn">✓ ${newReady} ready</span>`);
    queueStatusEl.innerHTML = `<span style="font-size:10px;color:var(--text3)">Queue:</span>${parts.join('')}`;
    document.getElementById('qs-ready-btn')?.addEventListener('click', () => { pollReviewItems(); showRevPanel(); window.setActiveTab?.('review'); });
  } catch { } finally { queueBusy = false; }
}

export { captureQueue, addBarcodeCard, processQueue };
