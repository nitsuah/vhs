// ── BARCODE SCANNER ────────────────────────────────────────────────────────────
import { cropFrac, CROP_PRESETS, cards, captureQueue } from '../state.js';
import { inventory } from '../inventory.js';
import { toast, beep, buzz } from '../utils.js';

// Camera / barcode state — exported so capture.js and ui.js can read live bindings
export let barcodeMode = false;
export let isCapturing = false;
export let barcodeRdr = null;
export let lastCode = { val: '', t: 0 };
export let bcZoom = 0.7;
export let torchOn = false;
export let dragging = false, resizing = false;
export let dragOrig = {};

const barcodeOverlay = document.getElementById('barcode-overlay');
const btnBarcode = document.getElementById('btn-barcode');
const btnCap = document.getElementById('btn-cap');
const _barcodeBtnHTML = btnBarcode.innerHTML; // preserve the SVG icon

export async function toggleBarcodeMode(video, currentFacing, startStream, checkTorch, startBarcodeLoop) {
  const btnTorch = document.getElementById('btn-torch');
  if (barcodeMode) {
    barcodeMode = false;
    btnBarcode.classList.remove('active');
    btnBarcode.innerHTML = _barcodeBtnHTML;
    barcodeOverlay.classList.remove('on');
    // cropEl and btnCap are in camera.js scope, will need to be passed or accessed differently
    btnCap.disabled = false;
    barcodeRdr = null;
    if (torchOn) {
      torchOn = false;
      btnTorch.classList.remove('active');
      btnTorch.textContent = '🔦';
    }
    // Use currentFacing (not stale camSel) so rear camera is restored
    await startStream(null);
    checkTorch();
  } else {
    btnBarcode.innerHTML = '<span style="font-size:11px">⟳</span>';
    btnBarcode.disabled = true;
    try {
      await loadScript('https://unpkg.com/@zxing/library@0.20.0/umd/index.min.js');
    } catch {
      btnBarcode.innerHTML = _barcodeBtnHTML;
      btnBarcode.disabled = false;
      return;
    }
    barcodeMode = true;
    btnBarcode.classList.add('active');
    btnBarcode.innerHTML = _barcodeBtnHTML;
    btnBarcode.disabled = false;
    barcodeOverlay.classList.add('on');
    // cropEl.style.display = 'none'; // handled in camera.js
    btnCap.disabled = false;
    currentFacing = 'environment';
    await startBarcodeStream(video, currentFacing);
    checkTorch();
    startBarcodeLoop(video);
  }
  return { barcodeMode, currentFacing };
}

export async function startBarcodeStream(video, currentFacing, isMobile, cameraDevices, camIdx) {
  if (video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
  try {
    const vidConstraint = isMobile && cameraDevices[camIdx]
      ? { deviceId: { exact: cameraDevices[camIdx].deviceId } }
      : isMobile
        ? { facingMode: { ideal: currentFacing }, width: { ideal: 1920 }, height: { ideal: 1080 } }
        : { width: { ideal: 1920 }, height: { ideal: 1080 } };
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: vidConstraint, audio: false });
    await video.play();
    document.getElementById('no-cam').style.display = 'none';
    video.style.display = '';
  } catch {
    // fallback handled by caller
  }
}

export function updateBcTarget() {
  const t = document.getElementById('bc-target');
  if (t) { t.style.width = bcZoom * 100 + '%'; t.style.height = bcZoom * 40 + '%'; }
  const lbl = document.getElementById('bc-zoom-label');
  if (lbl) lbl.textContent = Math.round(bcZoom * 100) + '%';
}

export function bcAdaptiveThreshold(imgData) {
  const d = imgData.data, n = d.length;
  let sum = 0;
  for (let i = 0; i < n; i += 4) sum += d[i];
  const mean = sum / (n / 4);
  for (let i = 0; i < n; i += 4) { const v = d[i] < mean ? 0 : 255; d[i] = d[i + 1] = d[i + 2] = v; }
  return imgData;
}

export function bcSharpen(imgData) {
  const w = imgData.width, h = imgData.height, d = imgData.data;
  const src = new Uint8ClampedArray(d);
  const k = [0, -1, 0, -1, 5, -1, 0, -1, 0];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (let c = 0; c < 3; c++) {
    let v = 0;
    for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++)
      v += src[((y + ky) * w + (x + kx)) * 4 + c] * k[(ky + 1) * 3 + (kx + 1)];
    d[(y * w + x) * 4 + c] = Math.max(0, Math.min(255, v));
  }
  return imgData;
}

export function buildBcVariant(vw, vh, v, fullFrame = false) {
  const sw = fullFrame ? vw : Math.round(vw * bcZoom);
  const sh = fullFrame ? vh : Math.round(vh * bcZoom * .4);
  const sx = fullFrame ? 0 : Math.round((vw - sw) / 2);
  const sy = fullFrame ? 0 : Math.round((vh - sh) / 2);
  const scale = v === 1 ? 2 : 1;
  const c = document.createElement('canvas');
  c.width = sw * scale; c.height = sh * scale;
  const ctx = c.getContext('2d');
  if (v === 0) {
    ctx.filter = 'grayscale(100%) contrast(220%) brightness(110%)';
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
  } else if (v === 1) {
    ctx.filter = 'grayscale(100%) contrast(300%) brightness(108%)';
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
  } else if (v === 2) {
    ctx.filter = 'grayscale(100%)';
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
    ctx.putImageData(bcAdaptiveThreshold(ctx.getImageData(0, 0, c.width, c.height)), 0, 0);
  } else {
    ctx.filter = 'grayscale(100%)';
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
    ctx.putImageData(bcAdaptiveThreshold(bcSharpen(ctx.getImageData(0, 0, c.width, c.height))), 0, 0);
  }
  return c;
}

export function flashBcTarget() {
  const t = document.getElementById('bc-target');
  if (!t) return;
  t.classList.remove('hit');
  void t.offsetWidth;
  t.classList.add('hit');
  setTimeout(() => t.classList.remove('hit'), 500);
}

export function _fireBarcodeResult(code) {
  const now = Date.now();
  if (code === lastCode.val && now - lastCode.t < 4000) return;
  lastCode = { val: code, t: now };
  flashBcTarget();
  const bcLabelEl = document.getElementById('bc-label');
  const bcDup = inventory.find(t => t.barcode && t.barcode === code);
  if (bcDup) {
    buzz();
    if (bcLabelEl) bcLabelEl.textContent = `✗ ${code}`;
    setTimeout(() => { if (bcLabelEl) bcLabelEl.textContent = 'Hold barcode in box — or tap 📷'; }, 3500);
    toast(`Already in collection: "${bcDup.title || code}"`, 'err', 5000);
    return;
  }
  beep();
  if (bcLabelEl) bcLabelEl.textContent = `✓ ${code}`;
  setTimeout(() => { if (bcLabelEl) bcLabelEl.textContent = 'Hold barcode in box — or tap 📷'; }, 3500);
  // Skip queue — immediately open a review card and run lookup in background.
  // Guard against scanning the same barcode twice while lookup is in flight.
  if (Array.isArray(cards) && cards.some(c => c.data && c.data.barcode === code)) return;
  if (typeof window.addBarcodeCard === 'function') window.addBarcodeCard(code);
  else { captureQueue.push({ barcode: code }); toast(`Barcode staged: ${code}`, 'ok', 2500); }
}

export function startBarcodeLoop(video) {
  const useNativeDetector = 'BarcodeDetector' in window;
  let nativeDetector = null;
  if (useNativeDetector) {
    try {
      nativeDetector = new BarcodeDetector({ formats: ['ean_13', 'upc_a', 'upc_e', 'ean_8', 'code_128', 'code_39', 'itf'] });
    } catch { nativeDetector = null; }
  }

  if (!nativeDetector) {
    if (!window.ZXing) return;
    const hints = new Map([
      [ZXing.DecodeHintType.TRY_HARDER, true],
      [ZXing.DecodeHintType.POSSIBLE_FORMATS, [
        ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.UPC_A, ZXing.BarcodeFormat.UPC_E,
        ZXing.BarcodeFormat.EAN_8, ZXing.BarcodeFormat.CODE_128,
        ZXing.BarcodeFormat.CODE_39, ZXing.BarcodeFormat.ITF,
      ]]
    ]);
    barcodeRdr = new ZXing.BrowserMultiFormatReader(hints);
  }

  let busy = false;
  const candidates = new Map();
  let noDetectSince = Date.now();

  const loop = async () => {
    if (!barcodeMode) return;
    if (!busy && video.readyState >= 2 && video.videoWidth > 0) {
      busy = true;
      try {
        let code = null;
        if (nativeDetector) {
          const results = await nativeDetector.detect(video).catch(() => []);
          if (results.length) code = results[0].rawValue;
        } else {
          const vw = video.videoWidth, vh = video.videoHeight;
          let result = null;
          for (let v = 0; v < 5 && !result; v++) {
            try { result = await barcodeRdr.decodeFromCanvas(buildBcVariant(vw, vh, v % 4, v === 4)); } catch { }
          }
          if (result) {
            const raw = result.getText(), now = Date.now();
            const prev = candidates.get(raw) || { count: 0, firstSeen: now };
            if (now - prev.firstSeen > 2000) { candidates.set(raw, { count: 1, firstSeen: now }); }
            else {
              const c = prev.count + 1;
              candidates.set(raw, { count: c, firstSeen: prev.firstSeen });
              if (c >= 2) code = raw;
            }
          }
        }
        if (code) {
          candidates.clear();
          noDetectSince = Date.now();
          _fireBarcodeResult(code);
        } else {
          const bcLbl = document.getElementById('bc-label');
          if (bcLbl && Date.now() - noDetectSince > 8000) {
            bcLbl.textContent = 'No barcode found — try the 📷 button';
          }
        }
      } catch { }
      busy = false;
    }
    if (barcodeMode) setTimeout(loop, nativeDetector ? 80 : 120);
  };
  loop();
}

export async function toggleTorch(video) {
  const btnTorch = document.getElementById('btn-torch');
  const track = video.srcObject?.getVideoTracks()[0];
  if (!track) return;
  torchOn = !torchOn;
  try {
    await track.applyConstraints({ advanced: [{ torch: torchOn }] });
    btnTorch.classList.toggle('active', torchOn);
    btnTorch.textContent = '🔦';
  } catch {
    toast('Torch not supported on this camera', 'err');
    torchOn = false;
    btnTorch.classList.remove('active');
  }
}

export async function snapAndDecode(video) {
  if (!video.videoWidth) return;
  let code = null;
  if ('BarcodeDetector' in window) {
    try {
      const det = new BarcodeDetector({ formats: ['ean_13', 'upc_a', 'upc_e', 'ean_8', 'code_128', 'code_39', 'itf'] });
      const results = await det.detect(video);
      if (results.length) code = results[0].rawValue;
    } catch { }
  }
  if (!code && window.ZXing && barcodeRdr) {
    const vw = video.videoWidth, vh = video.videoHeight;
    for (let v = 0; v < 5 && !code; v++) {
      try { const r = await barcodeRdr.decodeFromCanvas(buildBcVariant(vw, vh, v % 4, v === 4)); if (r) code = r.getText(); } catch { }
    }
  }
  if (code) { _fireBarcodeResult(code); }
  else { buzz(); toast('No barcode detected — try adjusting zoom or lighting', 'err'); }
}

export function buildBcVariantFromSrc(src, vw, vh, v) {
  const scale = v === 1 ? 2 : 1;
  const c = document.createElement('canvas');
  c.width = vw * scale; c.height = vh * scale;
  const ctx = c.getContext('2d');
  if (v === 0) {
    ctx.filter = 'grayscale(100%) contrast(220%) brightness(110%)';
    ctx.drawImage(src, 0, 0, c.width, c.height);
  } else if (v === 1) {
    ctx.filter = 'grayscale(100%) contrast(300%) brightness(108%)';
    ctx.drawImage(src, 0, 0, c.width, c.height);
  } else if (v === 2) {
    ctx.filter = 'grayscale(100%)';
    ctx.drawImage(src, 0, 0, c.width, c.height);
    ctx.putImageData(bcAdaptiveThreshold(ctx.getImageData(0, 0, c.width, c.height)), 0, 0);
  } else {
    ctx.filter = 'grayscale(100%)';
    ctx.drawImage(src, 0, 0, c.width, c.height);
    ctx.putImageData(bcAdaptiveThreshold(bcSharpen(ctx.getImageData(0, 0, c.width, c.height))), 0, 0);
  }
  return c;
}

export async function decodeBarcodeFromFile(file) {
  const url = URL.createObjectURL(file);
  try {
    await loadScript('https://unpkg.com/@zxing/library@0.20.0/umd/index.min.js');
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const hints = new Map([[ZXing.DecodeHintType.POSSIBLE_FORMATS, [
      ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.UPC_A, ZXing.BarcodeFormat.UPC_E,
      ZXing.BarcodeFormat.EAN_8, ZXing.BarcodeFormat.CODE_128, ZXing.BarcodeFormat.CODE_39,
    ]]]);
    const rdr = new ZXing.BrowserMultiFormatReader(hints);
    let result = null;
    for (let v = 0; v < 4 && !result; v++) {
      try { result = rdr.decodeFromCanvas(buildBcVariantFromSrc(img, img.naturalWidth, img.naturalHeight, v)); } catch { }
    }
    if (!result) {
      const stripH = Math.round(img.naturalHeight * .15);
      const stripY = Math.round((img.naturalHeight - stripH) / 2);
      for (let v = 0; v < 4 && !result; v++) {
        const strip = document.createElement('canvas');
        strip.width = img.naturalWidth; strip.height = stripH;
        strip.getContext('2d').drawImage(img, 0, stripY, img.naturalWidth, stripH, 0, 0, img.naturalWidth, stripH);
        try { result = rdr.decodeFromCanvas(buildBcVariantFromSrc(strip, img.naturalWidth, stripH, v)); } catch { }
      }
    }
    return result?.getText() || null;
  } finally { URL.revokeObjectURL(url); }
}

// Event listeners for torch and barcode buttons
document.getElementById('btn-torch')?.addEventListener('click', () => toggleTorch(document.getElementById('video')));
btnBarcode?.addEventListener('click', () => toggleBarcodeMode(
  document.getElementById('video'),
  'environment',
  () => { }, // startStream - will be overridden
  () => { }, // checkTorch
  () => { }  // startBarcodeLoop
));

export { _barcodeBtnHTML };
