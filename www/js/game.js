// The hunt: AR camera view, gyro aiming, crosshair + trigger, bots from 6 cm to 16 m,
// enemy shots, waves, hit storage, Wi-Fi co-op sync, 3-player PvP and the hidden hunter mode.
import { THREE, S, registerView, setView, gridMaterial, accentColor } from './scene.js';
import { buildBot, makeMats, HIT } from './models.js';
import { WEAPONS, BOTS, BOT_TYPES, SHOTS, PVP } from './config.js';
import { settings, progress, saveProgress, recordHit, flushHits } from './store.js';
import { audio } from './audio.js';
import { startPeople, stopPeople, personAt, SHIRTS } from './people.js';

const $ = id => document.getElementById(id);
const V = THREE.Vector3;
const EYE = new V(0, 1.45, 0);
const UP = new V(0, 1, 0);
const tmp = new V(), tmp2 = new V(), tmp3 = new V();
const rand = (a, b) => a + Math.random() * (b - a);
const r2 = v => Math.round(v * 100) / 100;
const WMAP = Object.fromEntries(WEAPONS.map(w => [w.id, w]));

let scene, camera, view, video, arena, shared, projGeo, projMat, barGeo, barBgMat;
const protos = {};
const enemyColor = new THREE.Color(), beamColor = new THREE.Color(), partnerColor = new THREE.Color();
const bots = [], projs = [], beams = [], sparks = [], rings = [];
const botById = new Map(), projById = new Map();
const IND = [];

const G = {
  active: false, mode: 'solo', link: null, paused: false, over: false,
  wave: 0, shield: 100, runPts: 0, runHits: 0, runShots: 0, runKills: 0,
  queue: [], spawnT: 0, interT: 0, waveState: 'idle', nextId: 1,
  firing: false, nextShot: 0, time: 0, shake: 0,
  gyro: false, qT: new THREE.Quaternion(), yawOff: 0, needCal: true, dragYaw: 0, dragPitch: 0,
  egg: { state: 'off', t: 0, taps: [], target: null, re: 0 },
  stream: null, snapT: 0, hudT: 0, saveT: 0, lastVibe: 0,
};
let onEnd = null;
export function setOnEnd(fn) { onEnd = fn; }
export const gameState = G;

// ---------- crosshairs ----------
export function crosshairSVG(style) {
  const s = 'stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round"';
  const hit = '<g class="hm" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M22 22l7 7M42 22l-7 7M22 42l7-7M42 42l-7-7"/></g>';
  const body = {
    classic: `<path ${s} d="M32 8v14M32 42v14M8 32h14M42 32h14"/><circle cx="32" cy="32" r="1.8" fill="currentColor"/>`,
    ring: `<circle ${s} cx="32" cy="32" r="16"/><circle cx="32" cy="32" r="2.2" fill="currentColor"/>`,
    chevron: `<path ${s} d="M20 40l12-12 12 12"/><circle cx="32" cy="22" r="1.8" fill="currentColor"/>`,
    scope: `<circle ${s} cx="32" cy="32" r="22"/><path ${s} d="M32 4v18M32 42v18M4 32h18M42 32h18"/><circle cx="32" cy="32" r="1.8" fill="currentColor"/>`,
  }[style] || '';
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${body}${hit}</svg>`;
}

// ---------- setup ----------
function init() {
  if (scene) return;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.02, 400);
  camera.position.copy(EYE);
  video = $('cam');
  shared = makeMats(0xffffff, 0x0b0812, 0xffffff);
  BOT_TYPES.forEach(t => { protos[t] = buildBot(t, shared); });

  const gm = gridMaterial();
  gm.uniforms.uCell.value = 1.5; gm.uniforms.uFog.value = 0.025; gm.uniforms.uCam.value.copy(EYE);
  arena = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), gm);
  arena.rotation.x = -Math.PI / 2; arena.visible = false;
  scene.add(arena);

  const bg = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true); bg.translate(0, 0.5, 0);
  for (let i = 0; i < 24; i++) {
    const m = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.visible = false; m.frustumCulled = false; scene.add(m);
    beams.push({ m, life: 0, max: 0.1 });
  }
  for (let i = 0; i < 14; i++) {
    const n = 18, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const p = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.05, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    p.visible = false; p.frustumCulled = false; scene.add(p);
    sparks.push({ p, vel: new Float32Array(n * 3), life: 0 });
  }
  const rg = new THREE.RingGeometry(0.85, 1, 40);
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.visible = false; scene.add(m);
    rings.push({ m, life: 0, size: 1 });
  }
  projGeo = new THREE.IcosahedronGeometry(1, 1);
  projMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  barGeo = new THREE.PlaneGeometry(1, 0.09);
  barBgMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthTest: false });

  for (let i = 0; i < 10; i++) { const d = document.createElement('div'); d.className = 'ind'; d.hidden = true; $('indicators').appendChild(d); IND.push(d); }

  view = {
    scene, camera, fpsCap: () => 0,
    resize(w, h) { camera.aspect = w / h; camera.fov = w < h ? 62 : 42; camera.updateProjectionMatrix(); },
    update,
  };
  registerView(view);
  wireInput();
}

function applyGameTheme() {
  enemyColor.copy(accentColor((S.hue + 180) % 360, 0.6));
  beamColor.copy(accentColor(S.hue, 0.6));
  partnerColor.copy(beamColor).lerp(new THREE.Color(0xffffff), 0.5);
  projMat.color.copy(enemyColor);
  arena.material.uniforms.uColor.value.copy(beamColor);
  arena.material.uniforms.uAlpha.value = 0.5;
  $('xhair').innerHTML = crosshairSVG(settings.xhair);
}

// ---------- input ----------
function wireInput() {
  const fireBtn = $('hFire');
  const down = e => { if (!G.active || G.paused || G.over) return; e.preventDefault(); G.firing = true; fireBtn.classList.add('held'); try { fireBtn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } };
  const up = () => { G.firing = false; fireBtn.classList.remove('held'); };
  fireBtn.addEventListener('pointerdown', down);
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => fireBtn.addEventListener(ev, up));
  addEventListener('keydown', e => {
    if (!G.active || G.paused) return;
    if (e.code === 'Space') { e.preventDefault(); if (!G.over) { G.firing = true; fireBtn.classList.add('held'); } }
    if (e.code === 'KeyR') recenter();
  });
  addEventListener('keyup', e => { if (e.code === 'Space') up(); });
  $('hWeapon').addEventListener('click', cycleWeapon);
  $('hRecenter').addEventListener('click', recenter);
  $('xhairZone').addEventListener('pointerdown', e => { e.stopPropagation(); eggTap(); });

  // Drag to look, used when the phone has no gyro (or on a computer).
  let drag = null;
  const zone = $('s-game');
  zone.addEventListener('pointerdown', e => {
    if (G.gyro || !G.active || e.target.closest('button,.modal,#xhairZone')) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  zone.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    G.dragYaw -= (e.clientX - drag.x) * 0.0045;
    G.dragPitch = Math.max(-1.3, Math.min(1.3, G.dragPitch - (e.clientY - drag.y) * 0.0045));
    drag.x = e.clientX; drag.y = e.clientY;
  });
  ['pointerup', 'pointercancel'].forEach(ev => zone.addEventListener(ev, () => { drag = null; }));
}

// Phone orientation to camera rotation (same math as three.js DeviceOrientationControls).
const zee = new V(0, 0, 1), eul = new THREE.Euler(), q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), qDev = new THREE.Quaternion(), qYaw = new THREE.Quaternion();
function onOrient(e) {
  if (e.alpha == null && e.beta == null) return;
  G.gyro = true;
  const d = THREE.MathUtils.DEG2RAD;
  const orient = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * d;
  eul.set((e.beta || 0) * d, (e.alpha || 0) * d, -(e.gamma || 0) * d, 'YXZ');
  qDev.setFromEuler(eul).multiply(q1).multiply(q0.setFromAxisAngle(zee, -orient));
  if (G.needCal) {
    const f = tmp3.set(0, 0, -1).applyQuaternion(qDev);
    G.yawOff = -Math.atan2(-f.x, -f.z);
    G.needCal = false;
    camera.quaternion.copy(qYaw.setFromAxisAngle(UP, G.yawOff)).multiply(qDev);
  }
  G.qT.copy(qYaw.setFromAxisAngle(UP, G.yawOff)).multiply(qDev);
}
export function recenter() { G.needCal = true; G.dragYaw = 0; G.dragPitch = 0; audio.ui('blip'); }

function weapon() { return WMAP[progress.equipped] || WEAPONS[0]; }
function cycleWeapon() {
  const list = WEAPONS.filter(w => progress.unlocked.includes(w.id));
  const i = list.findIndex(w => w.id === progress.equipped);
  progress.equipped = list[(i + 1) % list.length].id;
  saveProgress();
  $('hWeapon').textContent = weapon().name.toUpperCase();
}

function vibe(ms) {
  if (!settings.vibe || !navigator.vibrate) return;
  const now = performance.now();
  if (ms < 30 && now - G.lastVibe < 90) return;
  G.lastVibe = now;
  try { navigator.vibrate(ms); } catch (e) { /* ignore */ }
}

// ---------- bots ----------
function makeBar() {
  const g = new THREE.Group();
  const bg = new THREE.Mesh(barGeo, barBgMat);
  const fg = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: enemyColor, transparent: true, depthTest: false }));
  bg.renderOrder = 20; fg.renderOrder = 21; fg.position.z = 0.001;
  g.add(bg, fg); g.visible = false; scene.add(g);
  return { g, fg };
}

function makeBot(type, pos, id) {
  const def = BOTS[type];
  const g = protos[type].clone(true);
  const line = shared.line.clone(); line.color.copy(enemyColor);
  const body = shared.body.clone();
  const eye = shared.eye.clone(); eye.color.copy(enemyColor).lerp(new THREE.Color(0xffffff), 0.35);
  const parts = { legs: [], arms: [], rotors: [], eyes: [], spin: null };
  g.traverse(o => {
    if (o.material === shared.line) o.material = line;
    else if (o.material === shared.body) o.material = body;
    else if (o.material === shared.eye) o.material = eye;
    if (/^leg\d/.test(o.name)) parts.legs.push(o);
    if (/^arm\d/.test(o.name)) parts.arms.push(o);
    if (o.name === 'rotor') parts.rotors.push(o);
    if (o.name === 'eye') parts.eyes.push(o);
    if (o.name === 'spin') parts.spin = o;
  });
  g.scale.setScalar(def.size);
  g.position.copy(pos);
  g.lookAt(EYE.x, pos.y, EYE.z);
  scene.add(g);
  const hpMul = 1 + Math.max(0, G.wave - 1) * 0.06;
  const b = {
    id, type, def, g, line, body, eye, parts,
    hp: def.hp * hpMul, max: def.hp * hpMul, alive: true, die: 0, flash: 0,
    phase: Math.random() * 6.28, wp: 0, walk: 0, baseY: pos.y, strafe: Math.random() < 0.5 ? -1 : 1,
    fireT: def.fire ? rand(def.fire * 0.6, def.fire * 1.3) : 0, charging: false,
    mode: 'approach', zapT: 2, target: pos.clone(), last: pos.clone(), stepSign: 1,
    bar: def.size >= 0.25 ? makeBar() : null,
  };
  bots.push(b); botById.set(id, b);
  return b;
}
function removeBot(b) {
  scene.remove(b.g);
  if (b.bar) { scene.remove(b.bar.g); b.bar.fg.material.dispose(); }
  b.line.dispose(); b.body.dispose(); b.eye.dispose();
  botById.delete(b.id);
  const i = bots.indexOf(b); if (i >= 0) bots.splice(i, 1);
}
function centerOf(b, out) { const p = b.g.position; return out.set(p.x, p.y + HIT[b.type].cy * b.def.size, p.z); }

function spawnBot(type) {
  const def = BOTS[type];
  const spread = type === 'colossus' ? 40 : G.wave < 3 ? 70 : G.wave < 6 ? 120 : 180;
  const a = THREE.MathUtils.degToRad(rand(-spread, spread));
  const d = rand(def.dist[0], def.dist[1]);
  let y = 0;
  if (type === 'mite') y = rand(1.1, 1.8);
  else if (type === 'wasp') y = rand(1.4, 3.2);
  const b = makeBot(type, new V(Math.sin(a) * d, y, -Math.cos(a) * d), G.nextId++);
  if (type === 'colossus') { audio.play('giant'); G.shake = Math.max(G.shake, 0.6); }
  return b;
}

function composition(n) {
  const total = 4 + n * 2;
  const W = { mite: 1.2, wasp: 3, trooper: 2.2, hound: n >= 2 ? 2.5 : 0, brute: n >= 3 ? 0.6 + n * 0.15 : 0 };
  const keys = Object.keys(W), sum = keys.reduce((s, k) => s + W[k], 0);
  const list = [];
  for (let i = 0; i < total; i++) {
    let r = Math.random() * sum;
    for (const k of keys) { r -= W[k]; if (r <= 0) { list.push(k); break; } }
  }
  if (n % 5 === 0) list.unshift('colossus');
  return list;
}

function startWave(n) {
  G.wave = n; G.queue = composition(n); G.waveState = 'fight'; G.spawnT = 0.8;
  announce(`WAVE ${n}`, 'wave');
  if (n % 5 === 0) setTimeout(() => G.active && announce('⚠ COLOSSUS INBOUND · 5 STORIES TALL', null, 2600), 900);
}
function waveUpdate(dt) {
  if (G.waveState === 'inter') {
    G.interT -= dt;
    if (G.interT <= 0) startWave(G.wave + 1);
    return;
  }
  if (G.waveState !== 'fight') return;
  const alive = bots.filter(b => b.alive).length;
  G.spawnT -= dt;
  if (G.spawnT <= 0 && G.queue.length && alive < Math.min(6 + G.wave, 16)) {
    spawnBot(G.queue.shift());
    G.spawnT = Math.max(0.45, 1.1 - G.wave * 0.04);
  }
  if (!G.queue.length && alive === 0) {
    const bonus = 20 * G.wave;
    award(bonus);
    G.shield = Math.min(100, G.shield + 25);
    announce(`WAVE CLEAR +${bonus}`, null);
    audio.ui('chime');
    if (G.link) G.link.send({ k: 'wc', b: bonus });
    G.waveState = 'inter'; G.interT = 3.5;
  }
}

function aiBot(b, dt) {
  const d = b.def, p = b.g.position;
  const flat = Math.max(0.05, Math.hypot(p.x, p.z));
  b.walk = 0;
  if (b.type === 'hound') {
    if (b.mode === 'approach') {
      if (flat > 2.2) { const s = d.speed * dt; p.x -= p.x / flat * s; p.z -= p.z / flat * s; b.walk = d.speed; }
      else b.mode = 'lunge';
    } else if (b.mode === 'lunge') {
      const s = d.speed * 3 * dt; p.x -= p.x / flat * s; p.z -= p.z / flat * s; b.walk = d.speed * 3;
      if (flat < 1.1) { hurt(8); b.mode = 'retreat'; }
    } else {
      const s = d.speed * 1.5 * dt; p.x += p.x / flat * s; p.z += p.z / flat * s; b.walk = d.speed * 1.5;
      if (flat > 7) b.mode = 'approach';
    }
  } else {
    const minD = b.type === 'colossus' ? 30 : b.type === 'mite' ? 0.9 : d.dist[0] * 0.55;
    if (flat > minD) { const s = d.speed * dt; p.x -= p.x / flat * s; p.z -= p.z / flat * s; b.walk = d.speed; }
    else {
      const ang = Math.atan2(p.x, -p.z) + b.strafe * d.speed * 0.4 * dt / flat;
      p.x = Math.sin(ang) * flat; p.z = -Math.cos(ang) * flat; b.walk = d.speed * 0.4;
      if (Math.random() < dt * 0.15) b.strafe *= -1;
    }
  }
  if (d.fly) {
    p.y = b.baseY + Math.sin(G.time * 2 + b.phase) * (b.type === 'mite' ? 0.1 : 0.25);
    if (b.type === 'mite') { p.x += Math.sin(G.time * 7 + b.phase) * 0.2 * dt; p.z += Math.cos(G.time * 6 + b.phase) * 0.2 * dt; }
  }
  if (d.fire) {
    b.fireT -= dt;
    b.charging = b.fireT < 0.6;
    if (b.fireT <= 0) { spawnProj(b); b.fireT = d.fire * rand(0.7, 1.3); }
  }
  if (b.type === 'mite' && flat < 1.6) {
    b.zapT -= dt;
    if (b.zapT <= 0) { b.zapT = 2.2; hurt(2); centerOf(b, tmp); spawnBeam(tmp.clone(), camera.localToWorld(tmp2.set(0, -0.3, -0.2)), null, 'enemy'); }
  }
}

function animateBot(b, dt) {
  const d = b.def, p = b.g.position;
  if (G.mode === 'guest' && b.alive) {
    b.last.copy(p);
    p.lerp(b.target, 1 - Math.exp(-dt * 10));
    b.walk = dt > 0 ? b.last.distanceTo(p) / dt : 0;
  }
  b.g.lookAt(EYE.x, p.y, EYE.z);
  b.wp += dt * (b.walk / (d.size * 0.6 + 0.25)) * 2.2;
  const sw = b.walk > 0.01 ? 0.5 : 0;
  b.parts.legs.forEach((l, i) => { l.rotation.x = Math.sin(b.wp + (i % 2) * Math.PI + (i > 1 ? Math.PI : 0)) * sw; });
  b.parts.arms.forEach((a, i) => { a.rotation.x = b.charging && i === 1 ? -1.2 : Math.sin(b.wp + i * Math.PI) * sw * 0.6; });
  b.parts.rotors.forEach(r => { r.rotation.z += dt * 30; });
  if (b.parts.spin) { b.parts.spin.rotation.y += dt * 4; b.parts.spin.rotation.x += dt * 2.6; }
  const es = b.charging ? 1.6 + Math.sin(G.time * 30) * 0.2 : 1;
  b.parts.eyes.forEach(e => e.scale.setScalar(es));
  if (b.type === 'colossus' && b.walk > 0.01 && S.fx === 'full') {
    const sgn = Math.sign(Math.sin(b.wp));
    if (sgn !== b.stepSign) { b.stepSign = sgn; G.shake = Math.max(G.shake, 0.25); }
  }
  if (b.flash > 0) { b.flash -= dt; b.body.color.setHex(b.flash > 0 ? 0xffffff : 0x0b0812); }
  if (!b.alive) {
    b.die -= dt;
    const k = Math.max(0, b.die / 0.6);
    b.line.opacity = 0.95 * k; b.body.opacity = 0.8 * k; b.eye.transparent = true; b.eye.opacity = k;
    b.g.scale.setScalar(d.size * (1 + (1 - k) * 0.15));
    if (b.die <= 0) removeBot(b);
    return;
  }
  if (b.bar && b.bar.g.visible) {
    const f = Math.max(0, Math.min(1, b.hp / b.max));
    const w = Math.max(0.18, Math.min(7, d.size * 0.7));
    b.bar.g.position.set(p.x, p.y + d.size * 1.08 + w * 0.08, p.z);
    b.bar.g.quaternion.copy(camera.quaternion);
    b.bar.g.scale.set(w, w, 1);
    b.bar.fg.scale.x = Math.max(0.001, f);
    b.bar.fg.position.x = -(1 - f) / 2;
  }
}

// ---------- enemy shots ----------
function addProj(id, pos, vel, r, dmg, big) {
  const m = new THREE.Mesh(projGeo, projMat);
  m.scale.setScalar(r); m.position.copy(pos); scene.add(m);
  const p = { id, m, pos: pos.clone(), vel: vel.clone(), tgt: pos.clone(), r, dmg, big };
  projs.push(p); projById.set(id, p);
  return p;
}
function removeProj(p) {
  scene.remove(p.m); projById.delete(p.id);
  const i = projs.indexOf(p); if (i >= 0) projs.splice(i, 1);
}
function spawnProj(b) {
  const sd = SHOTS[b.type];
  const from = b.g.position.clone(); from.y += b.def.size * (b.def.fly ? 0.5 : 0.78);
  const target = EYE.clone().add(new V(rand(-0.3, 0.3), rand(-0.2, 0.2), rand(-0.3, 0.3)));
  const vel = target.sub(from).normalize().multiplyScalar(sd.speed);
  addProj(G.nextId++, from, vel, sd.r, sd.dmg, b.type === 'colossus');
}
function updateProjs(dt) {
  for (let i = projs.length - 1; i >= 0; i--) {
    const p = projs[i];
    if (G.mode === 'guest') {
      p.tgt.addScaledVector(p.vel, dt);
      p.pos.addScaledVector(p.vel, dt).lerp(p.tgt, 1 - Math.exp(-dt * 10));
    } else {
      p.pos.addScaledVector(p.vel, dt);
      const d = p.pos.distanceTo(EYE);
      if (d < 0.55 + p.r * 0.5) { hurt(p.dmg); removeProj(p); continue; }
      if (tmp.subVectors(p.pos, EYE).dot(p.vel) > 0 && d > 2) { removeProj(p); continue; }
    }
    p.m.position.copy(p.pos);
    p.m.scale.setScalar(p.r * (1 + Math.sin(G.time * 20 + p.id) * 0.15));
  }
}
function shootDownProj(p, mine) {
  spark(p.pos, p.r * 2, p.pos.distanceTo(EYE));
  if (mine) { award(5); floaterAt(p.pos, '+5', false); }
  if (G.mode === 'guest' && G.link) G.link.send({ k: 'pd', id: p.id });
  removeProj(p);
}

function hurt(dmg) {
  if (G.mode === 'guest' || G.over) return;
  G.shield = Math.max(0, G.shield - dmg);
  hurtFx();
  if (G.shield <= 0) gameOver();
}
function hurtFx() {
  const v = $('vignette');
  v.classList.remove('pulse'); void v.offsetWidth; v.classList.add('pulse');
  audio.play('hurt'); vibe(90);
  if (S.fx === 'full') G.shake = Math.max(G.shake, 0.3);
}

// ---------- firing ----------
function cast(o, dir, all) {
  const out = [];
  for (const b of bots) {
    if (!b.alive) continue;
    let best = Infinity;
    const s = b.def.size;
    for (const sp of HIT[b.type].s) {
      tmp.set(sp[0], sp[1], sp[2]).multiplyScalar(s).applyQuaternion(b.g.quaternion).add(b.g.position);
      tmp2.subVectors(tmp, o);
      const tca = tmp2.dot(dir);
      if (tca < 0) continue;
      const r = Math.max(sp[3] * s, tca * 0.013);
      const d2 = tmp2.lengthSq() - tca * tca;
      if (d2 > r * r) continue;
      const t = tca - Math.sqrt(r * r - d2);
      if (t < best) best = t;
    }
    if (best < Infinity) out.push({ kind: 'bot', obj: b, t: Math.max(0.05, best) });
  }
  for (const p of projs) {
    tmp2.subVectors(p.pos, o);
    const tca = tmp2.dot(dir);
    if (tca < 0) continue;
    const r = Math.max(p.r * 1.6, tca * 0.022);
    const d2 = tmp2.lengthSq() - tca * tca;
    if (d2 > r * r) continue;
    out.push({ kind: 'proj', obj: p, t: Math.max(0.05, tca - Math.sqrt(r * r - d2)) });
  }
  out.sort((a, b) => a.t - b.t);
  return all ? out : out.slice(0, 1);
}

function lockPoint(lock, out) { return lock.kind === 'bot' ? centerOf(lock.obj, out) : out.copy(lock.obj.pos); }

function fire(w, lock) {
  G.runShots++; progress.shots++;
  audio.play('fire', w.sound); vibe(12);
  camera.updateMatrixWorld();
  const o = camera.position.clone();
  const right = new V(1, 0, 0).applyQuaternion(camera.quaternion);
  const up = new V(0, 1, 0).applyQuaternion(camera.quaternion);
  const base = lock ? lockPoint(lock, new V()).sub(o).normalize() : new V(0, 0, -1).applyQuaternion(camera.quaternion);
  const dmgMap = new Map(), downs = new Set(), ends = [];
  for (let i = 0; i < w.pellets; i++) {
    const dir = base.clone();
    if (w.spread) {
      const a = THREE.MathUtils.degToRad(w.spread);
      if (w.id === 'twin') dir.addScaledVector(right, (i ? 1 : -1) * a * 0.5);
      else if (i > 0 || w.id === 'smg') { const t = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * a; dir.addScaledVector(right, Math.cos(t) * rr).addScaledVector(up, Math.sin(t) * rr); }
      dir.normalize();
    }
    const hits = cast(o, dir, w.pierce);
    const endT = hits.length ? (w.pierce ? Math.max(hits[hits.length - 1].t + 4, 30) : hits[0].t) : 80;
    const end = o.clone().addScaledVector(dir, endT);
    const muzzle = camera.localToWorld(new V(w.id === 'twin' && i ? -0.12 : 0.12, -0.17, -0.35));
    spawnBeam(muzzle, end, w, 'me');
    ends.push([r2(end.x), r2(end.y), r2(end.z)]);
    hits.forEach((h, k) => {
      const pt = o.clone().addScaledVector(dir, h.t);
      if (h.kind === 'bot') {
        spark(pt, h.obj.def.size, h.t);
        const mult = h.obj.def.size >= 4 ? w.giant : 1;
        const e = dmgMap.get(h.obj) || { dmg: 0, dist: h.t };
        e.dmg += w.dmg * mult; dmgMap.set(h.obj, e);
        if (w.splash && k === 0) splash(pt, h.t, w, dmgMap);
      } else downs.add(h.obj);
    });
  }
  downs.forEach(p => { if (projById.has(p.id)) shootDownProj(p, true); });
  dmgMap.forEach((e, b) => hitBot(b, e.dmg, e.dist, w));
  if (G.link) G.link.send({ k: 'fx', e: ends });
}

function splash(pt, dist, w, dmgMap) {
  const R = Math.max(1.5, dist * 0.1);
  ring(pt, R);
  for (const b of bots) {
    if (!b.alive) continue;
    if (centerOf(b, tmp).distanceTo(pt) < R + b.def.size * 0.5) {
      const e = dmgMap.get(b) || { dmg: 0, dist: pt.distanceTo(EYE) };
      e.dmg += w.dmg * 0.6 * (b.def.size >= 4 ? w.giant : 1);
      dmgMap.set(b, e);
    }
  }
}

function award(pts) { G.runPts += pts; progress.points += pts; progress.lifetime += pts; }

function hitBot(b, dmg, dist, w) {
  if (!b.alive) return;
  b.flash = 0.09;
  if (b.bar) b.bar.g.visible = true;
  G.runHits++; progress.hits++; progress.byBot[b.type].hits++;
  let killed = false, pts = 1;
  if (G.mode === 'guest') {
    if (G.link) G.link.send({ k: 'h', id: b.id, d: r2(dmg) });
    b.hp = Math.max(0.01, b.hp - dmg);
  } else {
    b.hp -= dmg;
    if (b.hp <= 0) { killed = true; pts += b.def.pts; killBot(b, true); }
  }
  award(pts);
  recordHit({ t: Date.now(), mode: G.mode, weapon: w.id, bot: b.type, dmg: r2(dmg), kill: killed, dist: Math.round(dist * 10) / 10, pts, auto: G.egg.state === 'on' });
  hitMarker(killed);
  floaterAt(centerOf(b, tmp), '+' + pts, killed);
  audio.play(killed ? 'kill' : 'hit');
  vibe(killed ? 40 : 18);
}

function killBot(b, mine) {
  if (!b.alive) return;
  b.alive = false; b.die = 0.6; b.charging = false;
  if (b.bar) b.bar.g.visible = false;
  const c = centerOf(b, new V());
  ring(c, b.def.size * 0.9);
  spark(c, b.def.size * 1.6, c.distanceTo(EYE));
  if (mine) { G.runKills++; progress.kills++; progress.byBot[b.type].kills++; }
  if (b.def.boss) {
    announce('COLOSSUS DOWN', null, 2000);
    if (S.fx === 'full') G.shake = 1.2;
    for (let i = 0; i < 3; i++) setTimeout(() => G.active && spark(c.clone().add(new V(rand(-3, 3), rand(-4, 4), rand(-3, 3))), 10, 50), 150 * i);
  }
  if (G.mode === 'host' && G.link) G.link.send({ k: 'kill', id: b.id, by: mine ? 'h' : 'g' });
}

// ---------- effects ----------
function spawnBeam(a, b, w, who) {
  const bm = beams.find(x => x.life <= 0) || beams[0];
  const len = a.distanceTo(b);
  const width = w ? w.beam : 0.006;
  bm.m.position.copy(a);
  bm.m.quaternion.setFromUnitVectors(UP, tmp.subVectors(b, a).normalize());
  bm.m.scale.set(width, len, width);
  bm.m.material.color.copy(who === 'enemy' ? enemyColor : who === 'partner' ? partnerColor : beamColor);
  bm.max = bm.life = w ? w.life : 0.15;
  bm.m.visible = true;
}
function spark(pt, size, dist) {
  const s = sparks.find(x => x.life <= 0) || sparks[0];
  const pos = s.p.geometry.attributes.position;
  const sp = Math.max(0.4, Math.min(12, size * 2));
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, pt.x, pt.y, pt.z);
    s.vel[i * 3] = rand(-1, 1) * sp; s.vel[i * 3 + 1] = rand(-0.5, 1.2) * sp; s.vel[i * 3 + 2] = rand(-1, 1) * sp;
  }
  pos.needsUpdate = true;
  s.p.material.size = Math.max(0.012, dist * 0.012);
  s.p.material.color.copy(beamColor);
  s.life = 0.45; s.p.visible = true;
}
function ring(pt, size) {
  const r = rings.find(x => x.life <= 0) || rings[0];
  r.m.position.copy(pt); r.size = size; r.life = 0.5; r.m.visible = true;
  r.m.material.color.copy(beamColor);
}
function updateFx(dt) {
  beams.forEach(b => {
    if (b.life <= 0) return;
    b.life -= dt;
    b.m.material.opacity = Math.max(0, b.life / b.max) * 0.95;
    if (b.life <= 0) b.m.visible = false;
  });
  sparks.forEach(s => {
    if (s.life <= 0) return;
    s.life -= dt;
    const pos = s.p.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      s.vel[i * 3 + 1] -= 4 * dt;
      pos.setXYZ(i, pos.getX(i) + s.vel[i * 3] * dt, pos.getY(i) + s.vel[i * 3 + 1] * dt, pos.getZ(i) + s.vel[i * 3 + 2] * dt);
    }
    pos.needsUpdate = true;
    s.p.material.opacity = Math.max(0, s.life / 0.45);
    if (s.life <= 0) s.p.visible = false;
  });
  rings.forEach(r => {
    if (r.life <= 0) return;
    r.life -= dt;
    const k = 1 - r.life / 0.5;
    r.m.scale.setScalar(r.size * (0.2 + k));
    r.m.quaternion.copy(camera.quaternion);
    r.m.material.opacity = Math.max(0, 1 - k);
    if (r.life <= 0) r.m.visible = false;
  });
}

// ---------- HUD ----------
let markT = null;
function hitMarker(kill) {
  const x = $('xhair');
  x.classList.remove('hit', 'kill'); void x.offsetWidth;
  x.classList.add(kill ? 'kill' : 'hit');
  clearTimeout(markT); markT = setTimeout(() => x.classList.remove('hit', 'kill'), kill ? 260 : 130);
}
function floaterAt(pos, text, big) {
  const layer = $('floaters');
  if (layer.childElementCount > 12) return;
  tmp3.copy(pos).project(camera);
  if (tmp3.z > 1) return;
  const d = document.createElement('div');
  d.className = 'floater' + (big ? ' big' : '');
  d.textContent = text;
  d.style.left = ((tmp3.x + 1) / 2 * innerWidth) + 'px';
  d.style.top = ((1 - tmp3.y) / 2 * innerHeight) + 'px';
  layer.appendChild(d);
  setTimeout(() => d.remove(), 850);
}
let alertT = null;
function announce(text, sound, ms = 1700) {
  const a = $('alert');
  a.textContent = text; a.classList.add('show');
  clearTimeout(alertT); alertT = setTimeout(() => a.classList.remove('show'), ms);
  if (sound) audio.play(sound);
  if (G.mode === 'host' && G.link) G.link.send({ k: 'a', t: text, s: sound || '' });
}
function updateHud() {
  const p = personAt();
  const x = $('xhair'), note = $('xhairNote');
  if (G.mode === 'pvp') {
    const s = p && p.color && SHIRTS.find(c => c.id === p.color);
    x.style.color = s && p.color !== (PV.players[PV.me] || {}).color ? s.css : '';
    note.textContent = '';
    return pvpHud();
  }
  x.style.color = p ? 'var(--ok)' : '';
  note.textContent = p ? 'FRIENDLY · HOLD FIRE' : '';
  $('hWave').textContent = G.wave;
  $('hPts').textContent = G.runPts;
  $('hHits').textContent = G.runHits;
  const f = $('hShield');
  f.style.width = G.shield + '%';
  f.classList.toggle('low', G.shield < 30);
  $('hPartner').hidden = !(G.link && G.link.open);
}
function updateIndicators() {
  const W = innerWidth, H = innerHeight;
  camera.updateMatrixWorld();
  const list = bots.filter(b => b.alive).sort((a, b) => a.g.position.lengthSq() - b.g.position.lengthSq());
  let n = 0;
  for (const b of list) {
    if (n >= IND.length) break;
    centerOf(b, tmp); tmp2.copy(tmp).project(camera);
    if (tmp2.z < 1 && Math.abs(tmp2.x) < 0.98 && Math.abs(tmp2.y) < 0.98) continue;
    tmp.applyMatrix4(camera.matrixWorldInverse);
    let ax = tmp.x, ay = tmp.y;
    if (Math.abs(ax) < 1e-3 && Math.abs(ay) < 1e-3) ay = -1;
    const ang = Math.atan2(ay, ax), c = Math.cos(ang), s = Math.sin(ang);
    const mx = W / 2 - 30, my = H / 2 - 110;
    const k = Math.min(mx / Math.max(1e-6, Math.abs(c)), my / Math.max(1e-6, Math.abs(s)));
    const el = IND[n++];
    el.hidden = false;
    el.className = 'ind' + (b.def.boss ? ' boss' : '');
    el.style.transform = `translate(${W / 2 + c * k}px,${H / 2 - s * k}px) translate(-50%,-50%) rotate(${-ang}rad)`;
  }
  for (; n < IND.length; n++) IND[n].hidden = true;
}

let blockT = 0;
function friendlyBlock() {
  const now = performance.now();
  if (now - blockT > 400) { blockT = now; audio.ui('buzz'); vibe(30); }
  $('xhairNote').textContent = 'FRIENDLY · HOLD FIRE';
}

// ---------- hidden hunter mode (triple-tap the crosshair) ----------
function eggTap() {
  if (!G.active || G.paused || G.over || G.mode === 'pvp') return;
  const now = performance.now(), e = G.egg;
  e.taps = e.taps.filter(t => now - t < 900);
  e.taps.push(now);
  if (e.taps.length < 3) return;
  e.taps = [];
  if (e.state === 'off') {
    e.state = 'on'; e.t = 20; e.re = 0;
    $('xhairZone').classList.add('egg-on');
    audio.play('egg'); vibe(60);
    progress.eggCount = (progress.eggCount || 0) + 1;
    saveProgress();
    announce(progress.eggCount === 1 ? '▲ HUNTER MODE · SECRET FOUND' : '▲ HUNTER MODE', null, 1800);
  } else if (e.state === 'cool') {
    $('eggTimer').textContent = 'RECHARGING ' + Math.ceil(e.t);
    $('xhairZone').classList.add('egg-cool');
    setTimeout(() => $('xhairZone').classList.remove('egg-cool'), 1200);
  }
}
function lockValid(l) { return l && (l.kind === 'bot' ? l.obj.alive : projById.has(l.obj.id)); }
function pickTarget() {
  let best = null, bs = Infinity;
  for (const b of bots) {
    if (!b.alive) continue;
    centerOf(b, tmp); tmp2.copy(tmp).project(camera);
    if (tmp2.z > 1 || Math.abs(tmp2.x) > 0.95 || Math.abs(tmp2.y) > 0.95) continue;
    if (personAt((tmp2.x + 1) / 2 * innerWidth, (1 - tmp2.y) / 2 * innerHeight)) continue; // never aim through a real person
    const s = tmp2.x * tmp2.x + tmp2.y * tmp2.y;
    if (s < bs) { bs = s; best = { kind: 'bot', obj: b }; }
  }
  for (const p of projs) {
    if (p.pos.distanceTo(EYE) > 14) continue;
    tmp2.copy(p.pos).project(camera);
    if (tmp2.z > 1 || Math.abs(tmp2.x) > 0.95 || Math.abs(tmp2.y) > 0.95) continue;
    const s = tmp2.x * tmp2.x + tmp2.y * tmp2.y - 2;
    if (s < bs) { bs = s; best = { kind: 'proj', obj: p }; }
  }
  return best;
}
function showLock(l) {
  const box = $('lockBox');
  if (!l) { box.hidden = true; return; }
  const c = lockPoint(l, tmp);
  const dist = Math.max(0.1, c.distanceTo(camera.position));
  tmp2.copy(c).project(camera);
  if (tmp2.z > 1) { box.hidden = true; return; }
  const rad = l.kind === 'bot' ? l.obj.def.size * 0.55 : l.obj.r * 2;
  const px = rad / dist * (innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const size = Math.max(34, Math.min(260, px * 2));
  box.hidden = false;
  box.style.width = box.style.height = size + 'px';
  box.style.transform = `translate(${(tmp2.x + 1) / 2 * innerWidth}px,${(1 - tmp2.y) / 2 * innerHeight}px) translate(-50%,-50%)`;
}
function eggUpdate(dt) {
  const e = G.egg;
  if (e.state === 'on') {
    e.t -= dt; e.re -= dt;
    if (e.re <= 0 || !lockValid(e.target)) { e.re = 0.12; e.target = pickTarget(); }
    showLock(e.target);
    $('eggTimer').textContent = Math.ceil(e.t);
    if (e.target && G.time >= G.nextShot) {
      const w = weapon();
      G.nextShot = G.time + 1 / Math.max(w.rate, 3);
      fire(w, e.target);
    }
    if (e.t <= 0) {
      e.state = 'cool'; e.t = 40; e.target = null; showLock(null);
      $('xhairZone').classList.remove('egg-on'); $('eggTimer').textContent = '';
    }
  } else if (e.state === 'cool') {
    e.t -= dt;
    if (e.t <= 0) { e.state = 'off'; $('eggTimer').textContent = ''; }
  }
}

// ---------- co-op messages ----------
function onMsg(m) {
  if (!G.active) return;
  switch (m.k) {
    case 'h': { const b = botById.get(m.id); if (b && b.alive && G.mode === 'host') { b.hp -= m.d; b.flash = 0.09; if (b.bar) b.bar.g.visible = true; if (b.hp <= 0) killBot(b, false); } break; }
    case 'pd': { const p = projById.get(m.id); if (p) { spark(p.pos, p.r * 2, p.pos.distanceTo(EYE)); removeProj(p); } break; }
    case 'fx': (m.e || []).forEach(e => spawnBeam(new V(0.6, 1.2, 0.2), new V(e[0], e[1], e[2]), WEAPONS[0], 'partner')); break;
    case 's': applySnap(m); break;
    case 'kill': {
      const b = botById.get(m.id);
      if (b && b.alive) {
        if (m.by === 'g') {
          award(b.def.pts); G.runKills++; progress.kills++; progress.byBot[b.type].kills++;
          floaterAt(centerOf(b, tmp), '+' + b.def.pts, true); audio.play('kill'); hitMarker(true);
        }
        b.alive = false; b.die = 0.6; if (b.bar) b.bar.g.visible = false;
        const c = centerOf(b, new V()); ring(c, b.def.size * 0.9); spark(c, b.def.size * 1.6, c.distanceTo(EYE));
      }
      break;
    }
    case 'a': { const a = $('alert'); a.textContent = m.t; a.classList.add('show'); clearTimeout(alertT); alertT = setTimeout(() => a.classList.remove('show'), 1700); if (m.s) audio.play(m.s); break; }
    case 'wc': award(m.b || 0); audio.ui('chime'); break;
    case 'over': gameOver(); break;
  }
}
function sendSnap() {
  G.link.send({
    k: 's', w: G.wave, sh: Math.round(G.shield),
    b: bots.filter(b => b.alive).map(b => [b.id, BOT_TYPES.indexOf(b.type), r2(b.g.position.x), r2(b.g.position.y), r2(b.g.position.z), r2(b.hp / b.max), b.charging ? 1 : 0]),
    p: projs.map(p => [p.id, r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r2(p.vel.x), r2(p.vel.y), r2(p.vel.z), p.r, p.big ? 1 : 0]),
  });
}
function applySnap(m) {
  G.wave = m.w;
  if (m.sh < G.shield - 0.5) hurtFx();
  G.shield = m.sh;
  const seen = new Set();
  for (const [id, ti, x, y, z, hp, ch] of m.b) {
    seen.add(id);
    let b = botById.get(id);
    if (!b) { b = makeBot(BOT_TYPES[ti], new V(x, y, z), id); if (BOT_TYPES[ti] === 'colossus') audio.play('giant'); }
    if (!b.alive) continue;
    b.target.set(x, y, z);
    b.hp = hp * b.max;
    if (hp < 0.999 && b.bar) b.bar.g.visible = true;
    b.charging = !!ch;
  }
  bots.forEach(b => { if (b.alive && !seen.has(b.id)) { b.alive = false; b.die = 0.6; } });
  const seenP = new Set();
  for (const [id, x, y, z, vx, vy, vz, r, big] of m.p) {
    seenP.add(id);
    const p = projById.get(id);
    if (!p) addProj(id, new V(x, y, z), new V(vx, vy, vz), r, 0, !!big);
    else { p.tgt.set(x, y, z); p.vel.set(vx, vy, vz); }
  }
  projs.slice().forEach(p => { if (!seenP.has(p.id)) removeProj(p); });
}
function onLinkDown() {
  if (!G.active) return;
  $('hPartner').hidden = true;
  if (G.mode === 'guest') { announce('HOST DISCONNECTED', null, 2200); gameOver(); }
  else { announce('PARTNER LEFT · HUNT GOES ON', null, 2200); G.link = null; }
}

// ---------- loop ----------
function update(dt) {
  if (!G.active) return;
  if (G.gyro) camera.quaternion.slerp(G.qT, Math.min(1, dt * 22));
  else camera.quaternion.setFromEuler(eul.set(G.dragPitch, G.dragYaw, 0, 'YXZ'));
  if (G.shake > 0 && S.fx !== 'off') {
    G.shake = Math.max(0, G.shake - dt * 1.8);
    camera.position.set(EYE.x + rand(-1, 1) * G.shake * 0.03, EYE.y + rand(-1, 1) * G.shake * 0.03, EYE.z);
  } else camera.position.copy(EYE);
  camera.updateMatrixWorld();

  if (!G.paused && !G.over) {
    G.time += dt;
    if (G.mode === 'pvp') pvpUpdate(dt);
    else if (G.mode !== 'guest') { waveUpdate(dt); for (const b of bots) if (b.alive) aiBot(b, dt); }
    updateProjs(dt);
    if (G.firing && G.time >= G.nextShot) {
      const w = weapon(); G.nextShot = G.time + 1 / w.rate;
      if (G.mode === 'pvp') pvpFire(w);
      else if (personAt()) friendlyBlock();
      else fire(w, null);
    }
    eggUpdate(dt);
    if (G.mode === 'host' && G.link && G.link.open) { G.snapT -= dt; if (G.snapT <= 0) { G.snapT = 0.1; sendSnap(); } }
  }
  for (let i = bots.length - 1; i >= 0; i--) animateBot(bots[i], G.paused ? 0 : dt);
  updateFx(dt);
  updateIndicators();
  G.hudT -= dt; if (G.hudT <= 0) { G.hudT = 0.1; updateHud(); }
  G.saveT -= dt; if (G.saveT <= 0) { G.saveT = 3; saveProgress(); }
}

// ---------- camera feed ----------
async function startCamera() {
  $('hCamNote').hidden = true;
  arena.visible = false;
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no camera api');
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (!G.active) { s.getTracks().forEach(t => t.stop()); return; }
    G.stream = s; video.srcObject = s;
    video.play().catch(() => {});
    document.body.classList.add('camon');
  } catch (e) {
    arena.visible = true;
    $('hCamNote').hidden = false;
    document.body.classList.remove('camon');
  }
}
function stopCamera() {
  if (G.stream) { G.stream.getTracks().forEach(t => t.stop()); G.stream = null; }
  if (video) video.srcObject = null;
  document.body.classList.remove('camon');
}

function clearWorld() {
  bots.slice().forEach(removeBot);
  projs.slice().forEach(removeProj);
  beams.forEach(b => { b.life = 0; b.m.visible = false; });
  sparks.forEach(s => { s.life = 0; s.p.visible = false; });
  rings.forEach(r => { r.life = 0; r.m.visible = false; });
  $('floaters').innerHTML = '';
}

// ---------- PvP: 2-3 players, every player for themselves ----------
// The host phone keeps health, tags and the clock. Guests send "I tagged player X" and get the results back.
const PV = { role: null, me: null, links: [], hostLink: null, players: {}, left: 0, sendT: 0, colorTag: {} };
const shirtOf = c => SHIRTS.find(s => s.id === c);
const nameOf = id => { const p = PV.players[id]; const s = p && shirtOf(p.color); return s ? s.name : String(id).toUpperCase(); };
const rows = () => Object.values(PV.players).map(p => [p.id, p.color, Math.round(p.hp), p.tags, p.outs, p.deaths, Math.round(p.down * 10) / 10, p.gone ? 1 : 0]);
function applyRows(rs) {
  for (const [id, color, hp, tags, outs, deaths, down, gone] of rs) {
    PV.players[id] = Object.assign(PV.players[id] || {}, { id, color, hp, tags, outs, deaths, down, gone: !!gone });
  }
}
function pvpBroadcast(m) { PV.links.forEach(l => l.link.send(m)); }

function pvpStart(pv) {
  PV.role = pv.role; PV.me = pv.me; PV.left = pv.dur || PVP.duration; PV.sendT = 0;
  PV.players = {}; PV.colorTag = {};
  pv.players.forEach(p => {
    PV.players[p.id] = { id: p.id, color: p.color, hp: 100, tags: 0, outs: 0, deaths: 0, down: 0, gone: false };
    PV.colorTag[p.color] = p.id.toUpperCase();
  });
  PV.links = pv.links || []; PV.hostLink = pv.link || null;
  if (PV.role === 'host') {
    PV.links.forEach(l => {
      l.link.onmsg = m => pvpMsg(m, l.id);
      if (!l.link.psPvpDown) { l.link.on('down', () => pvpLinkDown(l.link)); l.link.psPvpDown = true; }
    });
  } else if (PV.hostLink) {
    PV.hostLink.onmsg = m => pvpMsg(m, 'p1');
    if (!PV.hostLink.psPvpDown) { PV.hostLink.on('down', () => pvpLinkDown(PV.hostLink)); PV.hostLink.psPvpDown = true; }
  }
}
function pvpStop() {
  PV.links.forEach(l => { l.link.onmsg = null; });
  if (PV.hostLink) PV.hostLink.onmsg = null;
  PV.role = null;
}
function pvpLinkDown(link) {
  if (!G.active || G.mode !== 'pvp' || G.over) return;
  if (PV.role === 'guest') { announce('HOST DISCONNECTED', null, 2200); pvpEnd(null); return; }
  const l = PV.links.find(x => x.link === link);
  if (!l || !PV.players[l.id]) return;
  PV.players[l.id].gone = true;
  announce(`${nameOf(l.id)} LEFT THE MATCH`, null, 2000);
  if (Object.values(PV.players).filter(p => !p.gone).length < 2) { const r = rows(); pvpBroadcast({ k: 'pend', ps: r }); pvpEnd(r); }
}
function pvpMsg(m, fromId) {
  if (!G.active || G.mode !== 'pvp') return;
  if (PV.role === 'host' && m.k === 'tag') pvpTag(fromId, m.to, Math.min(100, +m.d || 0), m.w);
  if (PV.role === 'guest') {
    if (m.k === 'pst') { applyRows(m.ps); PV.left = m.left; }
    if (m.k === 'ev') pvpEvent(m);
    if (m.k === 'pend') pvpEnd(m.ps);
  }
}
function pvpTag(from, to, d, wid) {
  const A = PV.players[from], B = PV.players[to];
  if (!A || !B || A === B || A.down > 0 || B.down > 0 || B.gone || PV.left <= 0 || G.over) return;
  B.hp = Math.max(0, B.hp - d); A.tags++;
  let out = false;
  if (B.hp <= 0) { out = true; B.down = PVP.respawn; A.outs++; B.deaths++; }
  const ev = { k: 'ev', from, to, d, out, w: wid };
  pvpBroadcast(ev);
  pvpEvent(ev);
}
function pvpEvent(ev) {
  if (PV.role === 'guest') {
    const B = PV.players[ev.to];
    if (B) { B.hp = Math.max(0, B.hp - ev.d); if (ev.out) B.down = PVP.respawn; }
  }
  const front = () => camera.localToWorld(new V(0, 0.08, -1));
  if (ev.from === PV.me) {
    const pts = 10 + (ev.out ? 50 : 0);
    award(pts);
    G.runHits++; progress.hits++; progress.pvpTags++;
    if (ev.out) { G.runKills++; progress.pvpOuts++; }
    const target = PV.players[ev.to];
    recordHit({ t: Date.now(), mode: 'pvp', weapon: ev.w, bot: 'player', color: target ? target.color : '', dmg: ev.d, kill: !!ev.out, dist: 0, pts, auto: false });
    hitMarker(ev.out);
    floaterAt(front(), '+' + pts, ev.out);
    audio.play(ev.out ? 'kill' : 'hit');
    vibe(ev.out ? 40 : 18);
    if (ev.out) announce(`${nameOf(ev.to)} TAGGED OUT`, null, 1400);
  }
  if (ev.to === PV.me) {
    hurtFx();
    announce(ev.out ? `TAGGED OUT BY ${nameOf(ev.from)}` : `HIT BY ${nameOf(ev.from)}`, null, ev.out ? 2000 : 900);
  }
}
function pvpFire(w) {
  const me = PV.players[PV.me];
  if (!me || me.down > 0) return;
  G.runShots++; progress.shots++;
  audio.play('fire', w.sound); vibe(12);
  const dir = new V(0, 0, -1).applyQuaternion(camera.quaternion);
  spawnBeam(camera.localToWorld(new V(0.12, -0.17, -0.35)), camera.position.clone().addScaledVector(dir, 6), w, 'me');
  const p = personAt();
  if (!p) return;
  const front = camera.localToWorld(new V(0, 0.12, -1));
  if (!p.color) { floaterAt(front, 'COLOR?', false); return; }
  if (p.color === me.color) return;
  const to = Object.values(PV.players).find(q => q.color === p.color && !q.gone);
  if (!to) { floaterAt(front, 'NOT IN MATCH', false); return; }
  if (PV.role === 'host') pvpTag(PV.me, to.id, w.pvp, w.id);
  else if (PV.hostLink) PV.hostLink.send({ k: 'tag', to: to.id, d: w.pvp, w: w.id });
}
function pvpUpdate(dt) {
  PV.left = Math.max(0, PV.left - dt);
  Object.values(PV.players).forEach(p => {
    if (p.down > 0) { p.down = Math.max(0, p.down - dt); if (p.down === 0 && PV.role === 'host') p.hp = 100; }
  });
  if (PV.role !== 'host') return;
  PV.sendT -= dt;
  if (PV.sendT <= 0) { PV.sendT = 0.25; pvpBroadcast({ k: 'pst', left: Math.round(PV.left * 10) / 10, ps: rows() }); }
  if (PV.left <= 0) { const r = rows(); pvpBroadcast({ k: 'pend', ps: r }); pvpEnd(r); }
}
function pvpHud() {
  const me = PV.players[PV.me] || { hp: 0, down: 0 };
  const sec = Math.ceil(PV.left);
  $('hWave').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  $('hPts').textContent = G.runPts;
  $('hHits').textContent = G.runHits;
  const f = $('hShield');
  f.style.width = me.hp + '%';
  f.classList.toggle('low', me.hp < 30);
  $('hFire').disabled = me.down > 0;
  $('eggTimer').textContent = me.down > 0 ? 'BACK IN ' + Math.ceil(me.down) : '';
  $('pvpBoard').innerHTML = Object.values(PV.players).map(p => {
    const s = shirtOf(p.color);
    return `<span class="${p.gone ? 'gone' : ''}${p.id === PV.me ? ' me' : ''}" style="--c:${s ? s.css : '#fff'}"><i></i>${p.id === PV.me ? 'YOU' : s ? s.name : p.id} ${p.outs}</span>`;
  }).join('');
}
function pvpEnd(rs) {
  if (G.over) return;
  if (rs) applyRows(rs);
  G.over = true; G.firing = false;
  $('hFire').classList.remove('held'); $('hFire').disabled = false;
  const rank = Object.values(PV.players).sort((a, b) => b.outs - a.outs || b.tags - a.tags || a.deaths - b.deaths);
  const place = rank.findIndex(p => p.id === PV.me) + 1;
  if (place === 1) { award(200); progress.pvpWins++; }
  progress.pvpMatches++; progress.games++;
  saveProgress(); flushHits();
  audio.play(place === 1 ? 'unlock' : 'over');
  $('ovTitle').textContent = place === 1 ? 'YOU WIN · +200' : `MATCH OVER · ${['', '1ST', '2ND', '3RD'][place] || ''} PLACE`;
  $('ovStats').hidden = true; $('ovBoard').hidden = false;
  $('ovBoard').innerHTML = '<tr><th>#</th><th>Player</th><th class="n">Tag-outs</th><th class="n">Tags</th><th class="n">Out</th></tr>' +
    rank.map((p, i) => { const s = shirtOf(p.color); return `<tr><td>${i + 1}</td><td><i class="dot" style="background:${s ? s.css : '#fff'}"></i> ${s ? s.name : p.id}${p.id === PV.me ? ' (you)' : ''}${p.gone ? ' · left' : ''}</td><td class="n">${p.outs}</td><td class="n">${p.tags}</td><td class="n">${p.deaths}</td></tr>`; }).join('');
  $('pausePanel').hidden = true;
  $('overPanel').hidden = false;
  if (onEnd) onEnd({ mode: 'pvp', role: PV.role });
}

// ---------- public ----------
export async function startGame(mode, link, pv) {
  init();
  stopCamera();
  clearWorld();
  Object.assign(G, {
    active: true, mode, link: link || null, paused: false, over: false,
    wave: 0, shield: 100, runPts: 0, runHits: 0, runShots: 0, runKills: 0,
    queue: [], spawnT: 0, interT: 1.6, waveState: mode === 'guest' || mode === 'pvp' ? 'idle' : 'inter', nextId: 1,
    firing: false, nextShot: 0, time: 0, shake: 0, needCal: true, dragYaw: 0, dragPitch: 0, snapT: 0, hudT: 0,
  });
  G.egg = { state: 'off', t: 0, taps: [], target: null, re: 0 };
  $('xhairZone').classList.remove('egg-on', 'egg-cool'); $('eggTimer').textContent = ''; $('lockBox').hidden = true;
  $('pausePanel').hidden = true; $('overPanel').hidden = true;
  $('hWeapon').textContent = weapon().name.toUpperCase();
  $('pauseCoopNote').hidden = mode === 'solo';
  const pvp = mode === 'pvp';
  $('hWaveL').textContent = pvp ? 'TIME' : 'WAVE';
  $('hShieldL').textContent = pvp ? 'HEALTH' : 'SHIELD';
  $('hHitsL').textContent = pvp ? 'TAGS' : 'HITS';
  $('pvpBoard').hidden = !pvp;
  $('xhair').style.color = ''; $('xhairNote').textContent = ''; $('hFire').disabled = false;
  if (pvp) pvpStart(pv);
  applyGameTheme();
  document.body.classList.add('ingame');
  setView(view);
  view.resize(innerWidth, innerHeight);
  addEventListener('deviceorientation', onOrient);
  if (link) {
    link.onmsg = onMsg;
    if (!link.psDownHooked) { link.on('down', onLinkDown); link.psDownHooked = true; }
  }
  updateHud();
  announce(pvp ? 'PVP MATCH · 5 MINUTES' : mode === 'solo' ? 'HUNT STARTED' : 'CO-OP HUNT', null, 1300);
  await startCamera();
  if (!G.active) return;
  if (G.stream) {
    // Spot real people the whole game: friendly markers vs bots, shirt colors in PvP.
    startPeople(video, { body: pvp, hz: pvp ? 8 : 4 }, pvp ? 'pvp' : 'friendly', PV.colorTag).then(ok => {
      if (!ok && G.active) announce(pvp ? 'PLAYER DETECTION FAILED ON THIS PHONE' : 'FACE DETECTION OFF ON THIS PHONE', null, 2200);
    });
  } else if (pvp) announce('PVP NEEDS THE CAMERA · ALLOW IT IN SETTINGS', null, 3000);
}
export function stopGame() {
  G.active = false; G.firing = false;
  $('hFire').classList.remove('held');
  removeEventListener('deviceorientation', onOrient);
  stopPeople();
  stopCamera();
  clearWorld();
  if (G.link) G.link.onmsg = null;
  pvpStop();
  document.body.classList.remove('ingame');
  saveProgress(); flushHits();
}
export function pauseGame(on) {
  if (!G.active || G.over) return;
  G.paused = G.mode === 'solo' ? on : false;
  G.firing = false;
  $('pausePanel').hidden = !on;
}
function gameOver() {
  if (G.over) return;
  if (G.mode === 'pvp') { pvpEnd(null); return; }
  $('ovBoard').hidden = true; $('ovStats').hidden = false; $('ovTitle').textContent = 'HUNT OVER';
  G.over = true; G.firing = false;
  $('hFire').classList.remove('held');
  progress.bestWave = Math.max(progress.bestWave, G.wave);
  progress.games++;
  saveProgress(); flushHits();
  audio.play('over');
  if (G.mode === 'host' && G.link) G.link.send({ k: 'over' });
  const acc = G.runShots ? Math.round(G.runHits / G.runShots * 100) : 0;
  $('ovWave').textContent = G.wave; $('ovKills').textContent = G.runKills; $('ovHits').textContent = G.runHits;
  $('ovAcc').textContent = acc + '%'; $('ovPts').textContent = G.runPts; $('ovBest').textContent = progress.bestWave;
  $('pausePanel').hidden = true;
  $('overPanel').hidden = false;
  if (onEnd) onEnd({ mode: G.mode });
}

// Test hooks for the sandbox (not used by the game itself).
export const debug = {
  G, bots, projs,
  spawn: type => spawnBot(type),
  aimAt(b) { const c = centerOf(b, new V()); const d = c.sub(EYE).normalize(); G.dragYaw = Math.atan2(-d.x, -d.z); G.dragPitch = Math.asin(d.y); },
  fireOnce() { fire(weapon(), null); },
  eggTap,
  gameOver,
  PV,
};
