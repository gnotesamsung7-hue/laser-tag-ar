// QR codes: draw with qrcode-generator, read with jsQR (both bundled in www/vendor).
/* global qrcode, jsQR */

export function qrSVG(text, ecl = 'M') {
  const q = qrcode(0, ecl);
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
}
export function qrInto(el, text, ecl) {
  el.innerHTML = qrSVG(text, ecl);
  const svg = el.querySelector('svg');
  if (svg) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code'); }
}

export class Scanner {
  constructor(video) { this.video = video; this.stream = null; this.on = false; this.cv = document.createElement('canvas'); this.cx = this.cv.getContext('2d', { willReadFrequently: true }); }
  async start(onText) {
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 } }, audio: false });
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => {});
    this.on = true;
    let lastT = 0;
    const tick = t => {
      if (!this.on) return;
      requestAnimationFrame(tick);
      if (t - lastT < 120) return;
      lastT = t;
      const v = this.video, w = v.videoWidth, h = v.videoHeight;
      if (!w || !h) return;
      const s = Math.min(1, 640 / Math.max(w, h));
      this.cv.width = Math.round(w * s); this.cv.height = Math.round(h * s);
      this.cx.drawImage(v, 0, 0, this.cv.width, this.cv.height);
      const img = this.cx.getImageData(0, 0, this.cv.width, this.cv.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (code && code.data) onText(code.data);
    };
    requestAnimationFrame(tick);
  }
  stop() {
    this.on = false;
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    if (this.video) this.video.srcObject = null;
  }
}
