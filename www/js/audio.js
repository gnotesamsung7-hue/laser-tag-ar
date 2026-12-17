// All default sounds are synthesized with Web Audio (no audio files).
// Custom recordings from the Sound Studio replace the default for that event.
import { settings, putSound, delSound, allSounds } from './store.js';

export const EVENTS = [
  { id: 'fire',   label: 'Laser shot' },
  { id: 'hit',    label: 'Target hit' },
  { id: 'kill',   label: 'Bot destroyed' },
  { id: 'hurt',   label: 'You get hit' },
  { id: 'wave',   label: 'New wave' },
  { id: 'giant',  label: 'Giant arrives' },
  { id: 'unlock', label: 'Weapon unlocked' },
  { id: 'over',   label: 'Game over' },
];

class Engine {
  constructor() { this.ctx = null; this.master = null; this.custom = {}; this.nb = null; this.loaded = false; }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.applyVol();
      this.loadCustom();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  applyVol() { if (this.master) this.master.gain.value = settings.mute ? 0 : settings.vol * 0.55; }

  async loadCustom() {
    const all = await allSounds();
    for (const k of Object.keys(all)) await this.setCustom(k, all[k], false);
    this.loaded = true;
  }
  async setCustom(key, blob, store = true) {
    const c = this.ensure();
    if (!c || !blob) return false;
    try {
      const buf = await c.decodeAudioData(await blob.arrayBuffer());
      this.custom[key] = buf;
      if (store) await putSound(key, blob);
      return true;
    } catch (e) { return false; }
  }
  async resetCustom(key) { delete this.custom[key]; await delSound(key); }
  hasCustom(key) { return !!this.custom[key]; }

  // ---------- building blocks ----------
  noiseBuf() {
    if (!this.nb) {
      const c = this.ctx, n = c.sampleRate;
      this.nb = c.createBuffer(1, n, n);
      const d = this.nb.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.nb;
  }
  osc(type, f0, f1, dur, vol, at = 0, filt = null) {
    const c = this.ctx, t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.012, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (filt) { const f = c.createBiquadFilter(); f.type = filt[0]; f.frequency.value = filt[1]; f.Q.value = filt[2] || 1; node.connect(f); node = f; }
    node.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.03);
  }
  noise(dur, vol, type, f0, f1, at = 0) {
    const c = this.ctx, t = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf();
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = 0.9;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.03);
  }
  playBuf(buf) {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.connect(this.master); s.start();
  }

  // ---------- events ----------
  play(ev, variant) {
    if (!this.ctx || settings.mute) return;
    if (this.custom[ev]) { this.playBuf(this.custom[ev]); return; }
    if (ev === 'fire') return this.laser(variant || 'pulse');
    switch (ev) {
      case 'hit': this.osc('triangle', 1400, 950, 0.07, 0.16); this.noise(0.04, 0.08, 'highpass', 5000, 3000); break;
      case 'kill': this.noise(0.45, 0.32, 'lowpass', 2400, 120); this.osc('sine', 160, 40, 0.35, 0.3); break;
      case 'hurt': this.osc('sawtooth', 110, 60, 0.3, 0.22, 0, ['lowpass', 900]); this.noise(0.2, 0.14, 'lowpass', 700, 200); break;
      case 'wave': this.osc('square', 440, 440, 0.11, 0.07); this.osc('square', 660, 660, 0.16, 0.07, 0.13); break;
      case 'giant': this.osc('sawtooth', 55, 46, 1.6, 0.22, 0, ['lowpass', 380]); this.osc('sawtooth', 82, 70, 1.6, 0.13, 0.05, ['lowpass', 500]); break;
      case 'unlock': [523, 659, 784, 1046].forEach((f, i) => this.osc('sine', f, f, 0.16, 0.12, i * 0.08)); break;
      case 'over': this.osc('sawtooth', 440, 110, 0.9, 0.14, 0, ['lowpass', 1400]); break;
      case 'crack':
        this.noise(0.35, 0.3, 'bandpass', 3000, 400); this.osc('sine', 90, 35, 0.4, 0.35);
        [0, 0.05, 0.11].forEach(t => this.noise(0.03, 0.25, 'highpass', 5000, 3000, t));
        break;
      case 'egg':
        [0, 0.09, 0.18].forEach(t => { this.noise(0.025, 0.3, 'highpass', 3000, 2500, t); this.osc('triangle', 2600, 1700, 0.025, 0.09, t); });
        this.noise(0.6, 0.12, 'lowpass', 320, 90, 0.28);
        break;
      default: this.ui(ev);
    }
  }
  laser(kind) {
    switch (kind) {
      case 'twin': this.laser('pulse'); this.osc('square', 1850, 260, 0.14, 0.12, 0.045, ['lowpass', 3200]); break;
      case 'smg': this.osc('sawtooth', 2300, 650, 0.065, 0.1, 0, ['bandpass', 1500, 1.2]); break;
      case 'scatter': this.noise(0.18, 0.22, 'bandpass', 2600, 600); this.osc('square', 900, 150, 0.14, 0.08); break;
      case 'rail': this.osc('sawtooth', 4200, 90, 0.45, 0.14, 0, ['lowpass', 5000]); this.osc('sine', 130, 40, 0.35, 0.3); this.noise(0.08, 0.15, 'highpass', 4000, 2000); break;
      case 'nova': this.osc('sine', 190, 35, 0.5, 0.4); this.noise(0.4, 0.3, 'lowpass', 1300, 100); this.osc('square', 800, 100, 0.2, 0.06); break;
      case 'titan': this.osc('sawtooth', 300, 1800, 0.16, 0.1); this.osc('sawtooth', 1800, 60, 0.55, 0.18, 0.15, ['lowpass', 3000]); this.osc('sine', 95, 30, 0.6, 0.4, 0.15); this.noise(0.5, 0.25, 'lowpass', 1500, 80, 0.15); break;
      default: this.osc('square', 1600, 220, 0.16, 0.14, 0, ['lowpass', 3200]); this.osc('sine', 3200, 420, 0.1, 0.06);
    }
  }
  ui(kind) {
    if (!this.ctx || settings.mute) return;
    switch (kind) {
      case 'blip': this.osc('sine', 880, 1320, 0.05, 0.06); break;
      case 'tick': this.osc('sine', 2100, 2000, 0.015, 0.025); break;
      case 'chime': this.osc('sine', 660, 660, 0.2, 0.08); this.osc('sine', 990, 990, 0.28, 0.07, 0.09); break;
      case 'buzz': this.osc('square', 140, 120, 0.18, 0.07, 0, ['lowpass', 900]); break;
      case 'whoosh': this.noise(0.22, 0.06, 'bandpass', 400, 2400); break;
      case 'boot': this.osc('sine', 55, 110, 1.2, 0.1); this.osc('sine', 220, 230, 0.8, 0.035, 0.3); break;
    }
  }
}
export const audio = new Engine();

// Record a short clip with the mic. Returns { stop(): Promise<Blob> }.
export async function recordClip(maxMs = 3000) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  let done;
  const finished = new Promise(res => { done = res; });
  rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); done(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); };
  rec.start();
  const auto = setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, maxMs);
  return {
    finished,
    stop() { clearTimeout(auto); if (rec.state !== 'inactive') rec.stop(); return finished; },
  };
}
