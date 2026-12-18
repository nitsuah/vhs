// ── CAMERA ───────────────────────────────────────────────────────────────
import { cropFrac, CROP_PRESETS, cards, captureQueue } from './state.js';
import { inventory } from './inventory.js';
import { toast, beep, buzz } from './utils.js';
import { barcodeMode, isCapturing, lastCode, bcZoom, torchOn, dragging, resizing, dragOrig,
         toggleBarcodeMode, startBarcodeStream, startBarcodeLoop, toggleTorch, snapAndDecode,
         decodeBarcodeFromFile, updateBcTarget, _barcodeBtnHTML } from './modules/barcode-scanner.js';

// Camera / barcode state — re-exported so capture.js and ui.js can read live bindings
export { barcodeMode, isCapturing, barcodeRdr, lastCode, bcZoom, torchOn, dragging, resizing, dragOrig };

const video = document.getElementById('video');
const camSel = document.getElementById('camera-select');
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

function showNoCam(msg) {
  document.getElementById('no-cam-msg').textContent = msg || 'Camera unavailable';
  document.getElementById('no-cam').style.display = 'flex';
  video.style.display = 'none';
  document.getElementById('crop').style.display = 'none';
}

function hideNoCam() {
  document.getElementById('no-cam').style.display = 'none';
  video.style.display = '';
  document.getElementById('crop').style.display = '';
}

const btnEnableCam = document.getElementById('btn-enable-cam');

function camApiBlocked() {
  return location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1';
}

let currentFacing = 'environment';
let cameraDevices = [];
let camIdx = 0;

async function startStream(forceFacing) {
  if (video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
  try {
    if (barcodeMode) {
      return startBarcodeStream(video, forceFacing || currentFacing, isMobile, cameraDevices, camIdx);
    }
    const vidConstraint = isMobile && cameraDevices[camIdx]
      ? { deviceId: { exact: cameraDevices[camIdx].deviceId } }
      : isMobile
        ? { facingMode: { ideal: forceFacing || currentFacing }, width: { ideal: 1920 }, height: { ideal: 1080 } }
        : { width: { ideal: 1920 }, height: { ideal: 1080 } };
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: vidConstraint, audio: false });
    await video.play();
    hideNoCam();
  } catch {
    showNoCam('Camera unavailable');
  }
}

function checkTorch() {
  const btnTorch = document.getElementById('btn-torch');
  const track = video.srcObject?.getVideoTracks()[0];
  if (!track) { btnTorch.style.display = 'none'; return; }
  track.getCapabilities().torch ? btnTorch.style.display = '' : btnTorch.style.display = 'none';
}

async function initCamera() {
  if (camApiBlocked()) {
    showNoCam('Camera blocked — use https:// or localhost');
    btnEnableCam.addEventListener('click', () => initCamera());
    return;
  }
  btnEnableCam.addEventListener('click', () => initCamera());

  // ── CROP BOX ─────────────────────────────────────────────────────────────
  const vidWrap = document.getElementById('vid-wrap');
  const cropEl = document.getElementById('crop');
  const cropHandle = document.getElementById('crop-handle');

  function updateCrop() {
    const r = vidWrap.getBoundingClientRect();
    cropEl.style.left = cropFrac.x * r.width + 'px';
    cropEl.style.top = cropFrac.y * r.height + 'px';
    cropEl.style.width = cropFrac.w * r.width + 'px';
    cropEl.style.height = cropFrac.h * r.height + 'px';
  }

  function startDrag(cx, cy) {
    dragging = true;
    const r = vidWrap.getBoundingClientRect();
    dragOrig = { mx: cx, my: cy, fx: cropFrac.x, fy: cropFrac.y, rw: r.width, rh: r.height };
  }

  function startResize(cx, cy) {
    resizing = true;
    const r = vidWrap.getBoundingClientRect();
    dragOrig = { mx: cx, my: cy, fw: cropFrac.w, fh: cropFrac.h, rw: r.width, rh: r.height };
  }

  function onMove(cx, cy) {
    if (dragging) {
      const dx = (cx - dragOrig.mx) / dragOrig.rw, dy = (cy - dragOrig.my) / dragOrig.rh;
      cropFrac.x = Math.max(0, Math.min(dragOrig.fx + dx, 1 - cropFrac.w));
      cropFrac.y = Math.max(0, Math.min(dragOrig.fy + dy, 1 - cropFrac.h));
      updateCrop();
    }
    if (resizing) {
      const dx = (cx - dragOrig.mx) / dragOrig.rw, dy = (cy - dragOrig.my) / dragOrig.rh;
      cropFrac.w = Math.max(0.1, Math.min(dragOrig.fw + dx, 1 - cropFrac.x));
      cropFrac.h = Math.max(0.08, Math.min(dragOrig.fh + dy, 1 - cropFrac.y));
      updateCrop();
    }
  }

  function onUp() { dragging = false; resizing = false; }

  vidWrap.addEventListener('mousedown', e => { if (e.target === cropHandle) startResize(e.clientX, e.clientY); else if (e.target === cropEl || e.target === vidWrap) startDrag(e.clientX, e.clientY); });
  vidWrap.addEventListener('touchstart', e => { const t = e.touches[0]; if (e.target === cropHandle) startResize(t.clientX, t.clientY); else if (e.target === cropEl || e.target === vidWrap) startDrag(t.clientX, t.clientY); }, { passive: true });
  window.addEventListener('mousemove', e => onMove(e.clientX, e.clientY));
  window.addEventListener('touchmove', e => onMove(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  window.addEventListener('mouseup', onUp);
  window.addEventListener('touchend', onUp);

  // ── CAMERA FLIP ───────────────────────────────────────────────────────────
  document.getElementById('btn-cam-flip')?.addEventListener('click', async () => {
    currentFacing = currentFacing === 'environment' ? 'user' : 'environment';
    await startStream(currentFacing);
    checkTorch();
  });

  // Populate camera selector
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    cameraDevices = devices.filter(d => d.kind === 'videoinput');
    cameraDevices.forEach((d, i) => {
      const opt = document.createElement('option');
      opt.value = i; opt.textContent = d.label || `Camera ${i + 1}`;
      camSel.appendChild(opt);
    });
    camSel.addEventListener('change', async () => { camIdx = +camSel.value; await startStream(); checkTorch(); });
  } catch { camSel.style.display = 'none'; }

  // ── CROP PRESETS ─────────────────────────────────────────────────────────
  const MODE_HINTS = {
    default: 'Free crop: drag box around what to read.',
    cover: 'Cover crop: fit one tape cover in the frame.',
    spine: 'Single spine: line one spine up in the frame.',
    multispine: 'Multi-spine: fit up five spines side by side.',
    barcode: 'Barcode mode: hold barcode in box.',
  };

  function showModeHint() {
    const el = document.getElementById('cam-mode-label');
    if (el) el.textContent = MODE_HINTS[barcodeMode ? 'barcode' : (cropEl.dataset.preset || 'default')];
  }

  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      if (!CROP_PRESETS[p]) return;
      Object.assign(cropFrac, CROP_PRESETS[p]);
      updateCrop();
      cropEl.dataset.preset = p;
      showModeHint();
      document.querySelectorAll('.preset-btn').forEach(b => b.classList.toggle('active', b.dataset.preset === p));
    });
  });

  // ── TAP-TO-SNAP ───────────────────────────────────────────────────────────
  const vidWrapEl = document.getElementById('vid-wrap');
  vidWrapEl.addEventListener('click', e => {
    if (!video.srcObject) return;
    if (e.target.id === 'crop' || e.target.closest('#barcode-overlay') || e.target.id === 'crop-handle' || e.target.closest('#queue-strip') || e.target.closest('#queue-status')) return;
    if (barcodeMode) { snapAndDecode(video); }
    else { document.getElementById('btn-cap').click(); }
  });

  document.getElementById('btn-nocam-upload')?.addEventListener('click', () => document.getElementById('btn-upload').click());

  await startStream();
  checkTorch();
  updateCrop();
  showModeHint();

  // Barcode button handler
  document.getElementById('btn-barcode')?.addEventListener('click', async () => {
    const result = await toggleBarcodeMode(video, currentFacing, startStream, checkTorch, startBarcodeLoop);
    currentFacing = result.currentFacing;
    showModeHint();
  });

  // Export for use by other modules
  window.toggleBarcodeMode = () => toggleBarcodeMode(video, currentFacing, startStream, checkTorch, startBarcodeLoop);
  window.snapAndDecode = () => snapAndDecode(video);
  window.decodeBarcodeFromFile = decodeBarcodeFromFile;
}

export { video, vidWrap, cropEl, btnCap, initCamera, updateCrop, cropFrac };
EOF