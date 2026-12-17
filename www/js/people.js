// Spots real people in the camera view, on the phone, with no internet.
// Faces: BlazeFace. Upper bodies (PvP only): CenterNet "person" boxes. Both via the bundled Human library.
// Nothing is saved or sent: only boxes (and, in PvP, a shirt color name) are kept for the current frame.

export const SHIRTS = [
  { id: 'red', name: 'RED', hue: 0, css: '#FF3B3B' },
  { id: 'yellow', name: 'YELLOW', hue: 52, css: '#FFD21F' },
  { id: 'green', name: 'GREEN', hue: 125, css: '#2BD67B' },
  { id: 'blue', name: 'BLUE', hue: 215, css: '#3B8BFF' },
];
const SHIRT = Object.fromEntries(SHIRTS.map(s => [s.id, s]));

const CONFIG = {
  backend: 'webgl',
  modelBasePath: new URL('../vendor/human/models/', import.meta.url).href,
  async: true, warmup: 'none', cacheSensitivity: 0, debug: false,
  filter: { enabled: false },
  face: {
    enabled: true,
    detector: { modelPath: 'blazeface.json', rotation: false, maxDetected: 4, minConfidence: 0.45, skipFrames: 0, skipTime: 0, return: false },
    mesh: { enabled: false }, iris: { enabled: false }, emotion: { enabled: false }, description: { enabled: false },
    antispoof: { enabled: false }, liveness: { enabled: false }, attention: { enabled: false },
  },
  body: { enabled: false }, hand: { enabled: false }, gesture: { enabled: false }, segmentation: { enabled: false },
  object: { enabled: false, modelPath: 'centernet.json', minConfidence: 0.35, maxDetected: 6, skipFrames: 0, skipTime: 0 },
};

let human = null, loading = null, running = false, video = null, busy = false, timer = null;
let opts = { body: false, hz: 4 };
let mode = 'friendly', colorTag = {}, layer = null, external = false;
const boxes = [];
const cv = document.createElement('canvas');
cv.width = cv.height = 24;
const cx = cv.getContext('2d', { willReadFrequently: true });

export const people = { list: [], ok: false, failed: false };

export function loadPeople() {
  if (human) return Promise.resolve(true);
  if (!loading) {
    loading = import('../vendor/human/human.esm.js')
      .then(async mod => { const h = new mod.Human(CONFIG); await h.load(); human = h; people.ok = true; return true; })
      .catch(() => { people.failed = true; loading = null; return false; });
  }
  return loading;
}

// mode: 'friendly' (solo/co-op: green, shots blocked) or 'pvp' (shirt colors -> player tags).
export function startPeople(vid, o, m, tags) {
  video = vid; opts = o; mode = m; colorTag = tags || {};
  layer = document.getElementById('people');
  running = true; people.list = []; render();
  return loadPeople().then(ok => { if (ok && running) loop(); return ok; });
}
export function stopPeople() { running = false; external = false; clearTimeout(timer); people.list = []; render(); }

// Room-mapping mode: ARCore owns the camera, so faces come from the app (ML Kit) in screen coordinates.
export function usePeopleExternal(m) {
  stopPeople();
  external = true; running = true; mode = m || 'friendly';
  layer = document.getElementById('people');
}
export function externalFaces(list) {
  if (!external || people.test) return;
  people.list = list.map(f => { const p = { face: f, body: null, color: null }; p.hit = hitRect(p); return p; });
  render();
}

async function loop() {
  if (!running) return;
  const t0 = performance.now();
  if (!busy && !people.test && video && video.readyState >= 2 && video.videoWidth) {
    busy = true;
    try {
      const r = await human.detect(video, { object: { enabled: !!opts.body } });
      if (running && !people.test) { people.list = merge(r); render(); }
    } catch (e) { /* skip this frame */ }
    busy = false;
  }
  timer = setTimeout(loop, Math.max(10, 1000 / opts.hz - (performance.now() - t0)));
}

const inside = (px, py, b) => px >= b[0] && px <= b[0] + b[2] && py >= b[1] && py <= b[1] + b[3];
const clip = b => { const x = Math.max(0, b[0]), y = Math.max(0, b[1]); return [x, y, Math.max(0, Math.min(1, b[0] + b[2]) - x), Math.max(0, Math.min(1, b[1] + b[3]) - y)]; };

function merge(r) {
  const faces = (r.face || []).map(f => f.boxRaw).filter(Boolean);
  const bodies = (r.object || []).filter(o => o.label === 'person').map(o => o.boxRaw);
  const out = bodies.map(b => ({ face: null, body: b }));
  for (const f of faces) {
    const fx = f[0] + f[2] / 2, fy = f[1] + f[3] / 2;
    const owner = out.find(p => p.body && !p.face && inside(fx, fy, [p.body[0], p.body[1], p.body[2], p.body[3] * 0.45]));
    if (owner) owner.face = f; else out.push({ face: f, body: null });
  }
  out.forEach(p => {
    p.hit = hitRect(p);
    p.color = mode === 'pvp' ? sampleShirt(p) : null;
  });
  return out;
}

// What counts as a hit: the face (a little bigger) plus the top 60% of the body box.
function hitRect(p) {
  const rs = [];
  if (p.face) { const f = p.face; rs.push([f[0] - f[2] * 0.15, f[1] - f[3] * 0.15, f[2] * 1.3, f[3] * 1.3]); }
  if (p.body) { const b = p.body; rs.push([b[0], b[1], b[2], b[3] * 0.6]); }
  const x0 = Math.min(...rs.map(r => r[0])), y0 = Math.min(...rs.map(r => r[1]));
  const x1 = Math.max(...rs.map(r => r[0] + r[2])), y1 = Math.max(...rs.map(r => r[1] + r[3]));
  return [x0, y0, x1 - x0, y1 - y0];
}

// Shirt area: just under the face, or the chest part of the body box.
export function shirtRect(p) {
  if (p.face) { const f = p.face; return clip([f[0] + f[2] / 2 - f[2] * 0.9, f[1] + f[3] * 1.35, f[2] * 1.8, f[3] * 1.5]); }
  const b = p.body; return clip([b[0] + b[2] * 0.3, b[1] + b[3] * 0.25, b[2] * 0.4, b[3] * 0.25]);
}
function sampleShirt(p) {
  const r = shirtRect(p), vw = video.videoWidth, vh = video.videoHeight;
  if (r[2] * vw < 4 || r[3] * vh < 4) return null;
  cx.drawImage(video, r[0] * vw, r[1] * vh, r[2] * vw, r[3] * vh, 0, 0, 24, 24);
  return classify(cx.getImageData(0, 0, 24, 24).data);
}

// Count bright, colorful pixels near each shirt hue. Needs at least 18% of the area to agree.
export function classify(data) {
  const counts = Object.fromEntries(SHIRTS.map(s => [s.id, 0]));
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (mx < 0.25 || d / mx < 0.35) continue;
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    for (const s of SHIRTS) { const dh = Math.min(Math.abs(h - s.hue), 360 - Math.abs(h - s.hue)); if (dh < 28) counts[s.id]++; }
  }
  let best = null, bc = 0;
  for (const k in counts) if (counts[k] > bc) { bc = counts[k]; best = k; }
  return bc / n >= 0.18 ? best : null;
}

// Map between camera-frame coordinates (0..1) and the screen (video uses object-fit: cover).
function cover() {
  if (external) return { s: 1, vw: innerWidth, vh: innerHeight, ox: 0, oy: 0 };
  const W = innerWidth, H = innerHeight, vw = (video && video.videoWidth) || W, vh = (video && video.videoHeight) || H;
  const s = Math.max(W / vw, H / vh);
  return { s, vw, vh, ox: (W - vw * s) / 2, oy: (H - vh * s) / 2 };
}
function toScreen(b) { const c = cover(); return [c.ox + b[0] * c.vw * c.s, c.oy + b[1] * c.vh * c.s, b[2] * c.vw * c.s, b[3] * c.vh * c.s]; }

// The person under a screen point (default: the crosshair in the middle), or null.
export function personAt(x = innerWidth / 2, y = innerHeight / 2) {
  if (!people.list.length) return null;
  const c = cover();
  const nx = (x - c.ox) / (c.vw * c.s), ny = (y - c.oy) / (c.vh * c.s);
  return people.list.find(p => inside(nx, ny, p.hit)) || null;
}

function render() {
  if (!layer) return;
  while (boxes.length < people.list.length) {
    const d = document.createElement('div'); d.className = 'pbox'; d.innerHTML = '<span></span>';
    layer.appendChild(d); boxes.push(d);
  }
  boxes.forEach((d, i) => {
    const p = people.list[i];
    if (!p || !running) { d.hidden = true; return; }
    const r = toScreen(p.hit);
    d.hidden = false;
    d.style.transform = `translate(${r[0]}px,${r[1]}px)`;
    d.style.width = r[2] + 'px'; d.style.height = r[3] + 'px';
    let label = 'FRIENDLY', col = 'var(--ok)';
    if (mode === 'pvp') {
      const s = p.color && SHIRT[p.color];
      col = s ? s.css : '#FFFFFF';
      label = s ? (colorTag[p.color] ? `${colorTag[p.color]} · ${s.name}` : s.name) : 'COLOR?';
    }
    d.style.setProperty('--pc', col);
    d.firstChild.textContent = label;
    d.firstChild.style.left = Math.max(-2, -r[0] + 4) + 'px'; // keep the label on screen
  });
}

// Test hook: show made-up detections without a camera person.
export function injectPeople(list) {
  people.test = true;
  people.list = list.map(p => Object.assign({ face: null, body: null, color: null }, p, { hit: hitRect(p) }));
  render();
}
export function setPeopleMode(m, tags) { mode = m; colorTag = tags || {}; render(); }
