// Reads the printed Predator Scope markers with the web camera, when ARCore isn't running.
// Codes: "PSM|P|A".."D" portals, "PSM|ANCHOR" co-op anchor, "PSM|B|P1".."P3" PvP chest badges.
// Readers, best first: the phone's built-in BarcodeDetector (ML Kit via Google Play services, good with tilted
// markers), then jsQR, then ZXing (also on a copy stretched 1.5x tall, which helps with markers lying flat).
/* global jsQR, ZXing */

const cv = document.createElement('canvas');
const cx = cv.getContext('2d', { willReadFrequently: true });
let video = null, running = false, timer = null, onFound = null;
let bd = null, bdChecked = false, zx = null;

async function builtIn() {
  if (bdChecked) return bd;
  bdChecked = true;
  try {
    if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
      bd = new window.BarcodeDetector({ formats: ['qr_code'] });
    }
  } catch (e) { bd = null; }
  return bd;
}

// Returns { text, corners: [tl, tr, br, bl] } in canvas pixels, or null.
async function decode(canvas, ctx) {
  const det = await builtIn();
  if (det) {
    try {
      const r = (await det.detect(canvas)).find(c => (c.rawValue || '').startsWith('PSM|') || (c.rawValue || '').startsWith('PS1|'));
      if (r && r.cornerPoints && r.cornerPoints.length === 4) return { text: r.rawValue, corners: r.cornerPoints.map(p => ({ x: p.x, y: p.y })) };
    } catch (e) { /* fall through to the JavaScript readers */ }
  }
  const w = canvas.width, h = canvas.height;
  const img = ctx.getImageData(0, 0, w, h);
  const j = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
  if (j) { const L = j.location; return { text: j.data, corners: [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner] }; }
  return zxing(img.data, w, h, 1) || zxing(img.data, w, h, 1.5);
}

function zxing(rgba, w, h, stretch) {
  if (typeof ZXing === 'undefined') return null;
  if (!zx) zx = { reader: new ZXing.QRCodeReader(), hints: new Map([[ZXing.DecodeHintType.TRY_HARDER, true]]) };
  const H = Math.round(h * stretch), lum = new Uint8ClampedArray(w * H);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, Math.floor(y / stretch)) * w;
    for (let x = 0; x < w; x++) { const i = (sy + x) * 4; lum[y * w + x] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8; }
  }
  try {
    const r = zx.reader.decode(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.RGBLuminanceSource(lum, w, H))), zx.hints);
    // ZXing gives the 3 finder-pattern centers (bottom-left, top-left, top-right); widen them out to the code's corners.
    const p = r.getResultPoints().slice(0, 3).map(q => ({ x: q.getX(), y: q.getY() / stretch }));
    if (p.length < 3) return null;
    const [bl, tl, tr] = p, br = { x: tr.x + bl.x - tl.x, y: tr.y + bl.y - tl.y };
    const c = { x: (tl.x + br.x) / 2, y: (tl.y + br.y) / 2 }, k = 21 / 14; // centers sit 3.5 modules in from each corner
    const out = q => ({ x: c.x + (q.x - c.x) * k, y: c.y + (q.y - c.y) * k });
    return { text: r.getText(), corners: [out(tl), out(tr), out(br), out(bl)] };
  } catch (e) { return null; }
}

// Continuous scan (~3 per second). onFound(text, corners) gets the 4 QR corners in video pixels:
// top-left, top-right, bottom-right, bottom-left.
export function startMarkerScan(vid, cb) {
  video = vid; onFound = cb; running = true;
  clearTimeout(timer);
  loop();
}
export function stopMarkerScan() { running = false; clearTimeout(timer); }

async function loop() {
  if (!running) return;
  try { await scanOnce(); } catch (e) { /* skip this frame */ }
  if (running) timer = setTimeout(loop, 300);
}
async function scanOnce() {
  const vw = video && video.videoWidth, vh = video && video.videoHeight;
  if (!vw) return;
  const s = Math.min(1, 1280 / Math.max(vw, vh));
  cv.width = Math.round(vw * s); cv.height = Math.round(vh * s);
  cx.drawImage(video, 0, 0, cv.width, cv.height);
  const r = await decode(cv, cx);
  if (!r || !r.text.startsWith('PSM|')) return;
  onFound(r.text, r.corners.map(p => ({ x: p.x / s, y: p.y / s })));
}

// One read of a part of the camera image (0..1 video coordinates), used for PvP badges.
export async function readRegion(vid, x, y, w, h) {
  const vw = vid && vid.videoWidth, vh = vid && vid.videoHeight;
  if (!vw) return null;
  const sx = Math.max(0, x) * vw, sy = Math.max(0, y) * vh;
  const sw = Math.min(1 - Math.max(0, x), w) * vw, sh = Math.min(1 - Math.max(0, y), h) * vh;
  if (sw < 24 || sh < 24) return null;
  const s = Math.min(1, 900 / Math.max(sw, sh));
  cv.width = Math.round(sw * s); cv.height = Math.round(sh * s);
  cx.drawImage(vid, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  const r = await decode(cv, cx);
  return r ? r.text : null;
}
