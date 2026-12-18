// The hunt: AR camera view, gyro aiming, crosshair + trigger, bots from 6 cm to 16 m,
// enemy shots, waves, hit storage, Wi-Fi co-op sync, 3-player PvP, ARCore room mapping, QR portals,
// the co-op anchor, PvP badges, drone sentries and the hidden hunter mode.
import { THREE, S, registerView, setView, gridMaterial, accentColor } from './scene.js';
import { buildBot, makeMats, HIT, GLB } from './models.js';
import { WEAPONS, BOTS, BOT_TYPES, SHOTS, PVP, DRONES, MARKERS } from './config.js';
import { startMarkerScan, stopMarkerScan, readRegion } from './markers.js';
import { settings, progress, saveProgress, recordHit, flushHits } from './store.js';
import { audio } from './audio.js';
import { startPeople, stopPeople, personAt, SHIRTS, usePeopleExternal, externalFaces } from './people.js';
import { AR, arSupported, arStart, arStop } from './ar.js';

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
  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x30283c, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(3, 8, 4);
  scene.add(sun);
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
    resize(w, h) { if (ROOM.on) return; camera.aspect = w / h; camera.fov = w < h ? 62 : 42; camera.updateProjectionMatrix(); },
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
export function recenter() {
  if (ROOM.on) { announce('ROOM MAPPING KEEPS YOUR REAL DIRECTION', null, 1500); return; }
  G.needCal = true; G.dragYaw = 0; G.dragPitch = 0; audio.ui('blip');
}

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

// One bot's look: the Blender model (models/<type>.glb) when loaded, else the built-in block shapes.
// Every bot gets its own materials so hits can flash and kills can fade one bot only.
function instBot(type, neonColor, eyeColor) {
  const mats = { body: [], neon: [], eye: [], all: [] };
  const parts = { legs: [], arms: [], rotors: [], eyes: [], spin: null, glb: !!GLB[type] };
  let g;
  if (GLB[type]) {
    g = new THREE.Group();
    g.add(GLB[type].clone(true));
    const made = new Map();
    g.traverse(o => {
      if (!o.isMesh) return;
      let m = made.get(o.material);
      if (!m) {
        const n = o.material.name;
        if (n === 'Neon' || n === 'Wing') {
          m = new THREE.MeshBasicMaterial({ color: neonColor, transparent: n === 'Wing', opacity: n === 'Wing' ? 0.35 : 1, side: n === 'Wing' ? THREE.DoubleSide : THREE.FrontSide, depthWrite: n !== 'Wing' });
          mats.neon.push(m);
        } else if (n === 'Eye' || n === 'Core') {
          m = new THREE.MeshBasicMaterial({ color: eyeColor });
          mats.eye.push(m);
        } else {
          m = o.material.clone();
          mats.body.push(m);
        }
        made.set(o.material, m); mats.all.push(m);
      }
      o.material = m;
    });
  } else {
    g = protos[type].clone(true);
    const line = shared.line.clone(); line.color.copy(neonColor);
    const body = shared.body.clone();
    const eye = shared.eye.clone(); eye.color.copy(eyeColor);
    g.traverse(o => {
      if (o.material === shared.line) o.material = line;
      else if (o.material === shared.body) o.material = body;
      else if (o.material === shared.eye) o.material = eye;
    });
    Object.assign(mats, { body: [body], neon: [line], eye: [eye], all: [line, body, eye] });
  }
  g.traverse(o => {
    if (/^leg\d/.test(o.name)) parts.legs.push(o);
    if (/^arm\d/.test(o.name)) parts.arms.push(o);
    if (/^rotor/.test(o.name)) parts.rotors.push(o);
    if (/^eye/.test(o.name)) parts.eyes.push(o);
    if (o.name === 'spin') parts.spin = o;
  });
  return { g, mats, parts };
}
function setFlash(mats, on) {
  mats.body.forEach(m => { if (m.emissive) m.emissive.setHex(on ? 0x666666 : 0x000000); else m.color.setHex(on ? 0xffffff : 0x0b0812); });
}

function makeBot(type, pos, id) {
  const def = BOTS[type];
  const { g, mats, parts } = instBot(type, enemyColor, new THREE.Color().copy(enemyColor).lerp(new THREE.Color(0xffffff), 0.35));
  g.scale.setScalar(def.size);
  g.position.copy(pos);
  g.lookAt(EYE.x, pos.y, EYE.z);
  scene.add(g);
  const hpMul = 1 + Math.max(0, G.wave - 1) * 0.06;
  const b = {
    id, type, def, g, mats, parts, emerge: null,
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
  b.mats.all.forEach(m => m.dispose());
  botById.delete(b.id);
  const i = bots.indexOf(b); if (i >= 0) bots.splice(i, 1);
}
function centerOf(b, out) { const p = b.g.position; return out.set(p.x, p.y + HIT[b.type].cy * b.def.size, p.z); }

function spawnBot(type) {
  const def = BOTS[type];
  const spread = type === 'colossus' ? 40 : G.wave < 3 ? 70 : G.wave < 6 ? 120 : 180;
  let y = 0;
  if (type === 'mite') y = rand(1.1, 1.8);
  else if (type === 'wasp') y = rand(1.4, 3.2);
  if (ROOM.on && (type === 'hound' || type === 'trooper') && ROOM.walls.length && Math.random() < 0.35) {
    const b = wallBurst(type);
    if (b) return b;
  }
  if (PORTALS.size && type !== 'colossus' && Math.random() < 0.6) return portalSpawn(type);
  const base = ROOM.on ? facingYaw() : 0;
  let a = 0, d = 0;
  for (let tries = 0; tries < 6; tries++) {
    a = base + THREE.MathUtils.degToRad(rand(-spread, spread));
    d = rand(def.dist[0], def.dist[1]);
    if (!ROOM.on || def.boss) break;
    // Indoors: stay on the near side of a mapped wall.
    const t = rayWall(tmp.set(EYE.x, 1, EYE.z), tmp2.set(Math.sin(a), 0, -Math.cos(a)));
    if (t > d + 0.5) break;
    if (t > 2.2) { d = t - 0.7; break; }
  }
  const b = makeBot(type, new V(EYE.x + Math.sin(a) * d, y, EYE.z - Math.cos(a) * d), G.nextId++);
  if (type === 'colossus') { audio.play('giant'); G.shake = Math.max(G.shake, 0.6); if (ROOM.on) seeThroughWalls(b); }
  else if (ROOM.on && (type === 'trooper' || type === 'brute') && Math.random() < 0.6) takeCover(b);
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
  if (G.waveState === 'mapping') {
    if (ROOM.floor || G.time > 8) { G.waveState = 'inter'; G.interT = 1; $('hCamNote').hidden = true; }
    return;
  }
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
  if (b.emerge) { emergeUpdate(b, dt); return; }
  const d = b.def, p = b.g.position;
  // Everything is measured from the player, who can walk around in room-mapping mode.
  const dx = p.x - EYE.x, dz = p.z - EYE.z;
  const flat = Math.max(0.05, Math.hypot(dx, dz));
  b.walk = 0;
  if (b.cover) {
    coverMove(b, dt);
  } else if (b.type === 'hound') {
    if (b.mode === 'approach') {
      if (flat > 2.2) { const s = d.speed * dt; p.x -= dx / flat * s; p.z -= dz / flat * s; b.walk = d.speed; }
      else b.mode = 'lunge';
    } else if (b.mode === 'lunge') {
      const s = d.speed * 3 * dt; p.x -= dx / flat * s; p.z -= dz / flat * s; b.walk = d.speed * 3;
      if (flat < 1.1) { hurt(8); b.mode = 'retreat'; }
    } else {
      const s = d.speed * 1.5 * dt; p.x += dx / flat * s; p.z += dz / flat * s; b.walk = d.speed * 1.5;
      if (flat > 7) b.mode = 'approach';
    }
  } else {
    const minD = b.type === 'colossus' ? 30 : b.type === 'mite' ? 0.9 : d.dist[0] * 0.55;
    if (flat > minD) { const s = d.speed * dt; p.x -= dx / flat * s; p.z -= dz / flat * s; b.walk = d.speed; }
    else {
      const ang = Math.atan2(dx, -dz) + b.strafe * d.speed * 0.4 * dt / flat;
      p.x = EYE.x + Math.sin(ang) * flat; p.z = EYE.z - Math.cos(ang) * flat; b.walk = d.speed * 0.4;
      if (Math.random() < dt * 0.15) b.strafe *= -1;
    }
  }
  if (d.fly) {
    p.y = b.baseY + Math.sin(G.time * 2 + b.phase) * (b.type === 'mite' ? 0.1 : 0.25);
    if (b.type === 'mite') { p.x += Math.sin(G.time * 7 + b.phase) * 0.2 * dt; p.z += Math.cos(G.time * 6 + b.phase) * 0.2 * dt; }
  }
  if (d.fire) {
    b.fireT -= dt;
    const canShoot = !b.cover || b.cover.peeking;
    b.charging = b.fireT < 0.6 && canShoot;
    if (b.fireT <= 0) {
      if (canShoot && clearShot(b)) { spawnProj(b); b.fireT = d.fire * rand(0.7, 1.3); }
      else b.fireT = 0.5;
    }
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
  b.parts.rotors.forEach(r => { if (b.parts.glb) r.rotation.y += dt * 30; else r.rotation.z += dt * 30; });
  if (b.parts.spin) { b.parts.spin.rotation.y += dt * 4; b.parts.spin.rotation.x += dt * 2.6; }
  const es = b.charging ? 1.6 + Math.sin(G.time * 30) * 0.2 : 1;
  b.parts.eyes.forEach(e => e.scale.setScalar(es));
  if (b.type === 'colossus' && b.walk > 0.01 && S.fx === 'full') {
    const sgn = Math.sign(Math.sin(b.wp));
    if (sgn !== b.stepSign) { b.stepSign = sgn; G.shake = Math.max(G.shake, 0.25); }
  }
  if (b.flash > 0) { b.flash -= dt; setFlash(b.mats, b.flash > 0); }
  if (!b.alive) {
    b.die -= dt;
    const k = Math.max(0, b.die / 0.6);
    b.mats.all.forEach(m => { m.transparent = true; m.opacity = k; });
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
      if (ROOM.on && !p.big && ROOM.walls.length) {
        const step = p.vel.length() * dt;
        const wt = rayWall(p.pos, tmp3.copy(p.vel).normalize());
        if (wt <= step) { spark(p.pos.clone().addScaledVector(tmp3, wt), p.r * 2, p.pos.distanceTo(EYE)); removeProj(p); continue; }
      }
      p.pos.addScaledVector(p.vel, dt);
      if (droneBlock(p)) { removeProj(p); continue; }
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
  if (ROOM.on && ROOM.walls.length) {
    // Walls stop shots, except at the Colossus, which is too big to hide.
    const wt = rayWall(o, dir);
    const kept = out.filter(h => h.t < wt || (h.kind === 'bot' ? h.obj.def.boss : h.obj.big));
    const bossFirst = kept.length && (kept[0].kind === 'bot' ? kept[0].obj.def.boss : kept[0].obj.big);
    if (wt < 80 && !bossFirst && (all || !kept.length || kept[0].t > wt)) kept.wall = wt;
    return all ? kept : Object.assign(kept.slice(0, 1), { wall: kept.wall });
  }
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
    let endT = hits.length ? (w.pierce ? Math.max(hits[hits.length - 1].t + 4, 30) : hits[0].t) : 80;
    if (hits.wall !== undefined && (!hits.length || w.pierce)) {
      endT = Math.min(endT, hits.wall);
      spark(o.clone().addScaledVector(dir, hits.wall), 0.3, hits.wall);
    }
    const end = o.clone().addScaledVector(dir, endT);
    const muzzle = camera.localToWorld(new V(w.id === 'twin' && i ? -0.12 : 0.12, -0.17, -0.35));
    spawnBeam(muzzle, end, w, 'me');
    const se = toShared(end, new V());
    ends.push([r2(se.x), r2(se.y), r2(se.z)]);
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
  if (G.link) { const o = toShared(camera.position, new V()); G.link.send({ k: 'fx', e: ends, a: ANCHOR.set ? 1 : 0, o: [r2(o.x), r2(o.y), r2(o.z)] }); }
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
function spawnBeam(a, b, w, who, color) {
  const bm = beams.find(x => x.life <= 0) || beams[0];
  const len = a.distanceTo(b);
  const width = w ? w.beam : 0.006;
  bm.m.position.copy(a);
  bm.m.quaternion.setFromUnitVectors(UP, tmp.subVectors(b, a).normalize());
  bm.m.scale.set(width, len, width);
  bm.m.material.color.copy(color || (who === 'enemy' ? enemyColor : who === 'partner' ? partnerColor : beamColor));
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
    case 'fx': {
      // With both phones anchored, the partner's beam starts where the partner really stands.
      const both = m.a && ANCHOR.set;
      const from = both && m.o ? fromShared(new V(m.o[0], m.o[1] - 0.2, m.o[2]), new V()) : new V(0.6, 1.2, 0.2);
      (m.e || []).forEach(e => spawnBeam(from, both ? fromShared(new V(e[0], e[1], e[2]), new V()) : new V(e[0], e[1], e[2]), WEAPONS[0], 'partner'));
      break;
    }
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
  const sh = v => toShared(v, tmp), sv = v => toShared(v, tmp2, true);
  G.link.send({
    k: 's', w: G.wave, sh: Math.round(G.shield), a: ANCHOR.set ? 1 : 0,
    b: bots.filter(b => b.alive).map(b => { const q = sh(b.g.position); return [b.id, BOT_TYPES.indexOf(b.type), r2(q.x), r2(q.y), r2(q.z), r2(b.hp / b.max), b.charging ? 1 : 0, b.emerge ? r2(b.g.scale.x / b.def.size) : 1]; }),
    p: projs.map(p => { const q = sh(p.pos), v = sv(p.vel); return [p.id, r2(q.x), r2(q.y), r2(q.z), r2(v.x), r2(v.y), r2(v.z), p.r, p.big ? 1 : 0]; }),
    pt: [...PORTALS.values()].map(p => { const q = sh(p.pos); return [p.id, r2(q.x), r2(q.y), r2(q.z), r2(p.yaw - (ANCHOR.set ? ANCHOR.yaw : 0))]; }),
  });
}
function applySnap(m) {
  G.wave = m.w;
  if (m.sh < G.shield - 0.5) hurtFx();
  G.shield = m.sh;
  const seen = new Set();
  const conv = !!m.a; // positions are relative to the shared anchor
  for (const [id, ti, x0, y0, z0, hp, ch, sc] of m.b) {
    seen.add(id);
    const { x, y, z } = conv ? fromShared(tmp3.set(x0, y0, z0), new V()) : { x: x0, y: y0, z: z0 };
    let b = botById.get(id);
    if (!b) { b = makeBot(BOT_TYPES[ti], new V(x, y, z), id); if (BOT_TYPES[ti] === 'colossus') audio.play('giant'); }
    if (!b.alive) continue;
    b.g.scale.setScalar(b.def.size * (sc || 1));
    b.target.set(x, y, z);
    b.hp = hp * b.max;
    if (hp < 0.999 && b.bar) b.bar.g.visible = true;
    b.charging = !!ch;
  }
  bots.forEach(b => { if (b.alive && !seen.has(b.id)) { b.alive = false; b.die = 0.6; } });
  const seenP = new Set();
  for (const [id, x0, y0, z0, vx0, vy0, vz0, r, big] of m.p) {
    seenP.add(id);
    const q = conv ? fromShared(tmp3.set(x0, y0, z0), new V()) : new V(x0, y0, z0);
    const w = conv ? fromShared(tmp2.set(vx0, vy0, vz0), new V(), true) : new V(vx0, vy0, vz0);
    const [x, y, z, vx, vy, vz] = [q.x, q.y, q.z, w.x, w.y, w.z];
    const p = projById.get(id);
    if (!p) addProj(id, new V(x, y, z), new V(vx, vy, vz), r, 0, !!big);
    else { p.tgt.set(x, y, z); p.vel.set(vx, vy, vz); }
  }
  projs.slice().forEach(p => { if (!seenP.has(p.id)) removeProj(p); });
  for (const [pid, x, y, z, yaw] of m.pt || []) {
    const q = conv ? fromShared(tmp3.set(x, y, z), new V()) : new V(x, y, z);
    ensurePortal(pid, q, yaw + (conv && ANCHOR.set ? ANCHOR.yaw : 0), false);
  }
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
  if (ROOM.on) roomUpdate(dt);
  else if (G.gyro) camera.quaternion.slerp(G.qT, Math.min(1, dt * 22));
  else camera.quaternion.setFromEuler(eul.set(G.dragPitch, G.dragYaw, 0, 'YXZ'));
  if (ROOM.on) { /* the phone's real position is the camera */ }
  else if (G.shake > 0 && S.fx !== 'off') {
    G.shake = Math.max(0, G.shake - dt * 1.8);
    camera.position.set(EYE.x + rand(-1, 1) * G.shake * 0.03, EYE.y + rand(-1, 1) * G.shake * 0.03, EYE.z);
  } else camera.position.copy(EYE);
  camera.updateMatrixWorld();

  if (!G.paused && !G.over) {
    G.time += dt;
    if (G.mode === 'pvp') pvpUpdate(dt);
    else if (G.mode !== 'guest') { waveUpdate(dt); for (const b of bots) if (b.alive) aiBot(b, dt); }
    if (G.mode !== 'pvp') { portalsUpdate(dt); dronesUpdate(dt); }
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
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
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
  PORTALS.forEach(p => scene.remove(p.obj));
  PORTALS.clear();
  Object.assign(ANCHOR, { set: false, pos: new V(), yaw: 0 });
  clearDrones();
}

// ---------- ARCore room mapping: real floor, walls, cover, wall bursts, neon scan grid ----------
// ARCore's world is in meters with y up. The game keeps its floor at y = 0, so everything is shifted by ROOM.ground.
const ROOM = { on: false, ground: null, ground0: null, floor: false, ver: -1, imgVer: -1, walls: [], surf: new Map(), cracks: [], gridMat: null, occMat: null };
const tmpM = new THREE.Matrix4(), tmpS = new V();

function roomMats() {
  if (ROOM.gridMat) return;
  ROOM.gridMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0.55 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying vec2 vP;
      void main(){ vec2 q = vP / 0.4; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q);
        float l = 1.0 - min(min(g.x, g.y), 1.0); gl_FragColor = vec4(uColor, (l * 0.9 + 0.05) * uAlpha); }`,
  });
  // Invisible walls that still hide whatever is behind them.
  ROOM.occMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
}
function enterRoom() {
  roomMats();
  ROOM.gridMat.uniforms.uColor.value.copy(beamColor);
  Object.assign(ROOM, { on: true, ground: null, ground0: null, floor: false, ver: -1, imgVer: -1, walls: [] });
  document.body.classList.add('ar');
  arena.visible = false;
  G.gyro = true; // no drag-to-look: the phone's real movement aims
  if (G.mode !== 'guest') G.waveState = 'mapping';
  $('hCamNote').textContent = 'MAPPING ROOM · MOVE YOUR PHONE SLOWLY';
  $('hCamNote').hidden = false;
  usePeopleExternal('friendly');
  AR.onFaces = externalFaces;
}
function leaveRoom() {
  if (!ROOM.on) return;
  arStop();
  AR.onFaces = null;
  ROOM.on = false;
  ROOM.surf.forEach(s => { scene.remove(s.grid); if (s.occ) scene.remove(s.occ); s.geo.dispose(); });
  ROOM.surf.clear(); ROOM.walls = [];
  ROOM.cracks.forEach(c => { scene.remove(c.l); c.l.geometry.dispose(); c.l.material.dispose(); });
  ROOM.cracks = [];
  document.body.classList.remove('ar');
  $('hCamNote').textContent = 'No camera · holo arena mode';
  view.resize(innerWidth, innerHeight);
}
function facingYaw() { const f = tmp3.set(0, 0, -1).applyQuaternion(camera.quaternion); return Math.atan2(f.x, -f.z); }

function roomUpdate(dt) {
  if (!AR.view) return;
  tmpM.fromArray(AR.view).invert();
  tmpM.decompose(camera.position, camera.quaternion, tmpS);
  if (ROOM.ground0 === null) ROOM.ground0 = camera.position.y - 1.45; // until a real floor is found
  if (AR.planesVer !== ROOM.ver) syncSurfaces(camera.position.y);
  if (AR.imagesVer !== ROOM.imgVer) {
    ROOM.imgVer = AR.imagesVer;
    const g = ROOM.ground !== null ? ROOM.ground : (ROOM.ground0 || 0);
    for (const [name, m] of Object.entries(AR.images)) {
      const code = name === 'anchor' ? 'PSM|ANCHOR' : 'PSM|P|' + name.slice(-1);
      seeMarker(code, { pos: new V(m[12], m[13] - g, m[14]), yaw: Math.atan2(-m[2], m[0]) });
    }
  }
  camera.position.y -= ROOM.ground !== null ? ROOM.ground : ROOM.ground0;
  camera.projectionMatrix.fromArray(AR.proj);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(1 / AR.proj[5]));
  EYE.copy(camera.position);
  for (let i = ROOM.cracks.length - 1; i >= 0; i--) {
    const c = ROOM.cracks[i];
    c.life -= dt;
    c.l.material.opacity = Math.max(0, c.life / 1.5);
    if (c.life <= 0) { scene.remove(c.l); c.l.geometry.dispose(); c.l.material.dispose(); ROOM.cracks.splice(i, 1); }
  }
}

function syncSurfaces(camY) {
  ROOM.ver = AR.planesVer;
  // The floor is the lowest big upward surface well below the phone (not a table top).
  for (const p of AR.planes) {
    if (p.t !== 'f' || p.x * p.z < 0.3 || camY - p.m[13] < 0.6) continue;
    if (ROOM.ground === null || p.m[13] < ROOM.ground - 0.05) ROOM.ground = p.m[13];
    if (!ROOM.floor) { ROOM.floor = true; $('hCamNote').hidden = true; announce('FLOOR LOCKED', null, 1000); }
  }
  const g = ROOM.ground !== null ? ROOM.ground : (ROOM.ground0 || 0);
  const seen = new Set();
  ROOM.walls = [];
  for (const p of AR.planes) {
    seen.add(p.id);
    let s = ROOM.surf.get(p.id);
    if (!s || Math.abs(s.x - p.x) > 0.05 || Math.abs(s.z - p.z) > 0.05) {
      if (s) { scene.remove(s.grid); if (s.occ) scene.remove(s.occ); s.geo.dispose(); }
      const geo = new THREE.PlaneGeometry(p.x, p.z).rotateX(-Math.PI / 2);
      s = { x: p.x, z: p.z, geo, grid: new THREE.Mesh(geo, ROOM.gridMat), occ: p.t === 'w' ? new THREE.Mesh(geo, ROOM.occMat) : null };
      [s.grid, s.occ].forEach(m => { if (m) { m.matrixAutoUpdate = false; m.frustumCulled = false; scene.add(m); } });
      if (s.occ) s.occ.renderOrder = -1;
      ROOM.surf.set(p.id, s);
    }
    tmpM.fromArray(p.m);
    tmpM.elements[13] -= g;
    s.grid.matrix.copy(tmpM); s.grid.matrixWorldNeedsUpdate = true;
    if (s.occ) { s.occ.matrix.copy(tmpM); s.occ.matrixWorldNeedsUpdate = true; }
    if (p.t === 'w') {
      const e = tmpM.elements;
      ROOM.walls.push({
        c: new V(e[12], e[13], e[14]), ax: new V(e[0], e[1], e[2]).normalize(), n: new V(e[4], e[5], e[6]).normalize(),
        az: new V(e[8], e[9], e[10]).normalize(), hx: p.x / 2, hz: p.z / 2,
      });
    }
  }
  ROOM.surf.forEach((s, id) => { if (!seen.has(id)) { scene.remove(s.grid); if (s.occ) scene.remove(s.occ); s.geo.dispose(); ROOM.surf.delete(id); } });
}

// Distance along a ray to the nearest mapped wall, or Infinity.
function rayWall(o, dir) {
  let best = Infinity;
  for (const w of ROOM.walls) {
    const den = w.n.dot(dir);
    if (Math.abs(den) < 1e-4) continue;
    const t = w.n.x * (w.c.x - o.x) + w.n.y * (w.c.y - o.y) + w.n.z * (w.c.z - o.z);
    const tt = t / den;
    if (tt <= 0.02 || tt >= best) continue;
    const px = o.x + dir.x * tt - w.c.x, py = o.y + dir.y * tt - w.c.y, pz = o.z + dir.z * tt - w.c.z;
    if (Math.abs(px * w.ax.x + py * w.ax.y + pz * w.ax.z) <= w.hx && Math.abs(px * w.az.x + py * w.az.y + pz * w.az.z) <= w.hz) best = tt;
  }
  return best;
}
function clearShot(b) {
  if (!ROOM.on || b.def.boss || !ROOM.walls.length) return true;
  const from = centerOf(b, new V());
  const to = new V().subVectors(EYE, from);
  const dist = to.length();
  return rayWall(from, to.normalize()) >= dist;
}

// The Colossus towers over the room: drawn through walls, and walls don't stop shots at it.
function seeThroughWalls(b) {
  b.mats.all.forEach(m => { m.depthTest = false; });
  b.g.traverse(o => { o.renderOrder = 5; });
}

// Cover: hide behind a wall, step out past its edge to shoot, step back.
function takeCover(b) {
  const p = b.g.position;
  let wall = null, bd = 15;
  for (const w of ROOM.walls) { const d = Math.hypot(w.c.x - p.x, w.c.z - p.z); if (d < bd && w.hx > 0.4) { bd = d; wall = w; } }
  if (!wall) return;
  const side = Math.sign(wall.n.dot(tmp.subVectors(EYE, wall.c))) || 1; // which side the player is on
  const behind = wall.c.clone().addScaledVector(wall.n, -side * 0.8);
  const u = rand(-0.5, 0.5) * wall.hx;
  const dir = Math.random() < 0.5 ? -1 : 1;
  b.cover = {
    hide: new V(behind.x + wall.ax.x * u, 0, behind.z + wall.ax.z * u),
    peek: new V(behind.x + wall.ax.x * dir * (wall.hx + 0.6), 0, behind.z + wall.ax.z * dir * (wall.hx + 0.6)),
    peeking: false, t: rand(2, 3.5),
  };
}
function coverMove(b, dt) {
  const c = b.cover, p = b.g.position;
  const target = c.peeking ? c.peek : c.hide;
  const dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz);
  if (d > 0.05) { const s = Math.min(d, b.def.speed * 1.4 * dt); p.x += dx / d * s; p.z += dz / d * s; b.walk = b.def.speed; }
  else { c.t -= dt; if (c.t <= 0) { c.peeking = !c.peeking; c.t = c.peeking ? rand(1.5, 2.5) : rand(2, 4); } }
}

// Some bots break out of a real wall on the player's side.
function wallBurst(type) {
  const ws = ROOM.walls.filter(w => w.hx > 0.4 && Math.hypot(w.c.x - EYE.x, w.c.z - EYE.z) < 12);
  if (!ws.length) return null;
  const w = ws[Math.floor(Math.random() * ws.length)];
  const side = Math.sign(w.n.dot(tmp.subVectors(EYE, w.c))) || 1;
  const u = rand(-0.7, 0.7) * w.hx;
  const onWall = w.c.clone().addScaledVector(w.ax, u);
  const pos = new V(onWall.x + w.n.x * side * 0.35, 0, onWall.z + w.n.z * side * 0.35);
  if (Math.hypot(pos.x - EYE.x, pos.z - EYE.z) < 1.5) return null;
  const size = BOTS[type].size;
  const at = new V(onWall.x, Math.min(size * 0.55, w.c.y + w.hz), onWall.z).addScaledVector(w.n, side * 0.01);
  crack(at, w, Math.max(0.5, size * 0.8));
  spark(at, size, at.distanceTo(EYE));
  audio.play('crack');
  if (S.fx === 'full') G.shake = Math.max(G.shake, 0.3);
  return makeBot(type, pos, G.nextId++);
}
function crack(at, w, R) {
  const pts = [];
  for (let i = 0; i < 11; i++) {
    let a = i / 11 * Math.PI * 2 + rand(-0.2, 0.2), r0 = 0;
    let px = 0, py = 0;
    while (r0 < R) {
      const r1 = Math.min(R, r0 + rand(0.08, 0.2) * R);
      a += rand(-0.5, 0.5);
      const nx = Math.cos(a) * r1, ny = Math.sin(a) * r1;
      pts.push(at.clone().addScaledVector(w.ax, px).addScaledVector(w.az, py), at.clone().addScaledVector(w.ax, nx).addScaledVector(w.az, ny));
      px = nx; py = ny; r0 = r1;
    }
  }
  const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: beamColor, transparent: true, blending: THREE.AdditiveBlending, depthTest: false }));
  l.renderOrder = 6;
  scene.add(l);
  ROOM.cracks.push({ l, life: 1.5 });
}

// ---------- Printed markers: QR portals and the co-op anchor ----------
const PORTALS = new Map(); // 'A'..'D' -> { id, pos, yaw, obj, open, parts }
const ANCHOR = { set: false, pos: new V(), yaw: 0 };

// Web camera: QR corners (video pixels) -> where the marker lies in the world.
function coverMap() {
  const W = innerWidth, H = innerHeight, vw = video.videoWidth || W, vh = video.videoHeight || H;
  const s = Math.max(W / vw, H / vh);
  return { s, ox: (W - vw * s) / 2, oy: (H - vh * s) / 2 };
}
function cornerRay(pt, c) {
  const x = c.ox + pt.x * c.s, y = c.oy + pt.y * c.s;
  return new V((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
}
export function markerPose(corners, size) {
  camera.updateMatrixWorld();
  const c = coverMap();
  const rays = corners.map(p => cornerRay(p, c));
  let ang = 0;
  for (let i = 0; i < 4; i++) ang += rays[i].angleTo(rays[(i + 1) % 4]);
  const dist = size / Math.max(1e-4, ang / 4);
  const mid = rays.reduce((a, r) => a.add(r), new V()).normalize();
  const center = camera.position.clone().addScaledVector(mid, dist);
  // The marker lies flat (table or floor): meet each corner ray with that flat plane to get its turn.
  const hit = r => (Math.abs(r.y) < 1e-3 ? null : camera.position.clone().addScaledVector(r, (center.y - camera.position.y) / r.y));
  const tl = hit(rays[0]), tr = hit(rays[1]);
  const yaw = tl && tr ? Math.atan2(-(tr.z - tl.z), tr.x - tl.x) : facingYaw();
  return { pos: center, yaw };
}
function onWebMarker(text, corners) {
  if (!G.active) return;
  if (text.startsWith('PSM|P|')) seeMarker(text, markerPose(corners, MARKERS.portalQR));
  else if (text === 'PSM|ANCHOR') seeMarker(text, markerPose(corners, MARKERS.anchorQR));
}
function seeMarker(text, pose) {
  if (G.mode === 'pvp') return;
  if (text === 'PSM|ANCHOR') {
    if (!ANCHOR.set) { announce('ANCHOR LOCKED', null, 1300); audio.ui('chime'); }
    if (ANCHOR.set) { ANCHOR.pos.lerp(pose.pos, 0.3); ANCHOR.yaw = pose.yaw; } else { ANCHOR.pos.copy(pose.pos); ANCHOR.yaw = pose.yaw; }
    ANCHOR.set = true;
    return;
  }
  const id = text.slice(-1);
  if (!/[A-D]/.test(id) || G.mode === 'guest') return; // the host decides where bots come from
  ensurePortal(id, pose.pos, pose.yaw, true);
}
function ensurePortal(id, pos, yaw, smooth) {
  let p = PORTALS.get(id);
  if (!p) {
    p = { id, pos: pos.clone(), yaw, obj: makeRift(), open: 0 };
    scene.add(p.obj);
    PORTALS.set(id, p);
    progress.portals = (progress.portals || 0) + 1;
    const a = $('alert'); a.textContent = `PORTAL ${id} OPEN`; a.classList.add('show'); setTimeout(() => a.classList.remove('show'), 1400);
    audio.play('crack');
  } else if (smooth) { p.pos.lerp(pos, 0.3); p.yaw = yaw; } else { p.pos.copy(pos); p.yaw = yaw; }
  p.obj.position.set(p.pos.x, p.pos.y + 0.002, p.pos.z);
  p.obj.rotation.y = p.yaw;
}
function makeRift() {
  const size = MARKERS.portalImg * 1.5;
  let obj;
  if (GLB.rift) {
    obj = instBot('rift', enemyColor, new THREE.Color().copy(enemyColor).lerp(new THREE.Color(0x8a2be2), 0.5)).g;
  } else {
    obj = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: enemyColor, side: THREE.DoubleSide }));
  }
  obj.userData.size = size;
  obj.scale.setScalar(0.001);
  return obj;
}
function portalsUpdate(dt) {
  PORTALS.forEach(p => {
    p.open = Math.min(1, p.open + dt * 1.6);
    const k = 1 - Math.pow(1 - p.open, 3);
    p.obj.scale.setScalar(p.obj.userData.size * Math.max(0.001, k) * (1 + Math.sin(G.time * 6) * 0.03));
    const shards = p.obj.getObjectByName('shards');
    if (shards) shards.rotation.y += dt * 0.8;
  });
}
// Bots crawl out of a portal: they rise out of the rift growing to full size, then drop to the floor.
function portalSpawn(type) {
  const list = [...PORTALS.values()];
  const p = list[Math.floor(Math.random() * list.length)];
  const b = makeBot(type, p.pos.clone(), G.nextId++);
  b.emerge = { t: 0, dur: type === 'brute' ? 1.8 : type === 'trooper' ? 1.4 : 1.0, y0: p.pos.y, vy: 0, falling: false };
  b.g.scale.setScalar(b.def.size * 0.06);
  b.baseY = p.pos.y + (b.def.fly ? 0.4 : 0);
  spark(p.pos, 0.3, p.pos.distanceTo(EYE));
  audio.play('crack');
  return b;
}
function emergeUpdate(b, dt) {
  const e = b.emerge, pos = b.g.position;
  if (!e.falling) {
    e.t += dt;
    const k = Math.min(1, e.t / e.dur);
    b.g.scale.setScalar(b.def.size * (0.06 + 0.94 * (1 - Math.pow(1 - k, 2))));
    pos.y = e.y0 + (b.def.fly ? k * 0.4 : 0);
    b.walk = b.def.speed * 0.6;
    if (k < 1) return;
    if (!b.def.fly && e.y0 > 0.15) { e.falling = true; return; } // jumps off the table
    b.emerge = null;
    return;
  }
  e.vy -= 9.8 * dt;
  pos.y += e.vy * dt;
  if (pos.y <= 0) { pos.y = 0; b.emerge = null; spark(pos.clone(), b.def.size, pos.distanceTo(EYE)); if (S.fx === 'full' && b.def.size > 1) G.shake = Math.max(G.shake, 0.4); }
}

// Shared frame for co-op: positions relative to the printed anchor, so both phones agree.
function rotY(x, z, a) { const c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; }
function toShared(v, out, dir = false) {
  if (!ANCHOR.set) return out.copy(v);
  const [x, z] = rotY(v.x - (dir ? 0 : ANCHOR.pos.x), v.z - (dir ? 0 : ANCHOR.pos.z), -ANCHOR.yaw);
  return out.set(x, v.y, z);
}
function fromShared(v, out, dir = false) {
  if (!ANCHOR.set) return out.copy(v);
  const [x, z] = rotY(v.x, v.z, ANCHOR.yaw);
  return out.set(x + (dir ? 0 : ANCHOR.pos.x), v.y, z + (dir ? 0 : ANCHOR.pos.z));
}

// PvP: read a chest badge inside the person's box (or the middle of the view when nobody is spotted).
async function readBadge(area) {
  if (!G.stream) return null;
  const r = area ? [area[0] - area[2] * 0.15, area[1], area[2] * 1.3, area[3] * 1.15] : [0.3, 0.3, 0.4, 0.4];
  const text = await readRegion(video, r[0], r[1], r[2], r[3]);
  const m = text && /^PSM\|B\|(P[1-3])$/.exec(text);
  return m ? m[1].toLowerCase() : null;
}

// ---------- Drone sentries (bought in the Armory; never in PvP) ----------
const DRN = [];
function droneStat(def, key) { const lv = ((progress.drones || {})[def.id] || {})[key] || 0; return def[key] * (1 + 0.25 * lv); }
function spawnDrones() {
  clearDrones();
  DRONES.filter(d => ((progress.drones || {})[d.id] || {}).owned).forEach((def, i) => {
    const color = accentColor(def.hue, 0.58);
    let g, mats, parts;
    if (GLB.drone) {
      ({ g, mats, parts } = instBot('drone', color, new THREE.Color(0xffffff)));
      ['pod_scout', 'pod_guardian', 'pod_striker'].forEach(n => { const o = g.getObjectByName(n); if (o) o.visible = n === def.pod; });
      parts.glb = true;
    } else {
      g = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshBasicMaterial({ color }));
      mats = { all: [g.material] }; parts = { rotors: [], glb: false };
    }
    g.scale.setScalar(1.4); // real size is ~15 cm; a bit bigger reads better on a phone
    g.position.copy(EYE).add(new V(0, 0.3, 0));
    scene.add(g);
    const max = droneStat(def, 'armor');
    DRN.push({ def, g, mats, parts, hp: max, max, next: rand(0.2, 0.8), slot: DRONES.indexOf(def), down: false, wave: G.wave, color });
  });
  updateDroneHud();
}
function clearDrones() { DRN.forEach(d => { scene.remove(d.g); d.mats.all.forEach(m => m.dispose()); }); DRN.length = 0; updateDroneHud(); }
function dronesUpdate(dt) {
  for (const d of DRN) {
    if (d.down) {
      if (G.wave !== d.wave) { d.down = false; d.hp = d.max; d.g.visible = true; announce(`${d.def.name.toUpperCase()} BACK ONLINE`, null, 1000); updateDroneHud(); }
      continue;
    }
    // Each drone keeps its own spot in front of you (left, middle, right), a little above eye level.
    const a = facingYaw() + (d.slot - 1) * 0.75 + Math.sin(G.time * 0.6 + d.slot) * 0.12;
    const want = tmp.set(EYE.x + Math.sin(a) * 0.85, EYE.y + 0.3 + Math.sin(G.time * 2 + d.slot) * 0.04, EYE.z - Math.cos(a) * 0.85);
    d.g.position.lerp(want, 1 - Math.exp(-dt * 4));
    d.parts.rotors.forEach(r => { r.rotation.y += dt * 40; });
    d.next -= dt;
    if (d.next > 0) continue;
    const range = droneStat(d.def, 'range');
    let best = null, bd = range;
    for (const b of bots) {
      if (!b.alive) continue;
      const c = centerOf(b, tmp2);
      const dist = c.distanceTo(d.g.position);
      if (dist > bd) continue;
      if (ROOM.on && !b.def.boss && rayWall(d.g.position, tmp3.subVectors(c, d.g.position).normalize()) < dist) continue;
      tmp3.copy(c).project(camera);
      if (tmp3.z < 1 && personAt((tmp3.x + 1) / 2 * innerWidth, (1 - tmp3.y) / 2 * innerHeight)) continue; // never through a real person
      best = b; bd = dist;
    }
    if (!best) { d.next = 0.3; continue; }
    d.next = 1 / droneStat(d.def, 'rate');
    const c = centerOf(best, new V());
    d.g.lookAt(c.x, d.g.position.y, c.z);
    spawnBeam(d.g.position.clone(), c, { beam: 0.006, life: 0.1 }, 'drone', d.color);
    audio.play('fire', 'smg');
    droneHit(best, droneStat(d.def, 'dmg'), d, bd);
  }
}
function droneHit(b, dmg, d, dist) {
  if (!b.alive) return;
  b.flash = 0.09;
  if (b.bar) b.bar.g.visible = true;
  progress.droneHits = (progress.droneHits || 0) + 1;
  let killed = false, pts = 1;
  if (G.mode === 'guest') { if (G.link) G.link.send({ k: 'h', id: b.id, d: r2(dmg) }); b.hp = Math.max(0.01, b.hp - dmg); }
  else { b.hp -= dmg; if (b.hp <= 0) { killed = true; pts += b.def.pts; killBot(b, true); } }
  award(pts);
  recordHit({ t: Date.now(), mode: G.mode, weapon: 'drone-' + d.def.id, bot: b.type, dmg: r2(dmg), kill: killed, dist: Math.round(dist * 10) / 10, pts, auto: true });
  if (killed) floaterAt(centerOf(b, tmp), '+' + pts, true);
}
// A drone flying in the way takes the hit. The Guardian's shield ring covers a wide area around it.
function droneBlock(p) {
  for (const d of DRN) {
    if (d.down) continue;
    const r = d.def.id === 'guardian' ? 0.6 : 0.2;
    if (p.pos.distanceTo(d.g.position) > r + p.r) continue;
    d.hp -= p.dmg;
    spark(p.pos, 0.3, p.pos.distanceTo(EYE));
    if (d.hp <= 0) {
      d.down = true; d.wave = G.wave; d.g.visible = false;
      ring(d.g.position.clone(), 0.4);
      announce(`${d.def.name.toUpperCase()} DOWN · BACK NEXT WAVE`, null, 1500);
    }
    updateDroneHud();
    return true;
  }
  return false;
}
function updateDroneHud() {
  const el = $('droneHud');
  if (!el) return;
  el.innerHTML = DRN.map(d => `<span style="--c:#${d.color.getHexString()}" class="${d.down ? 'down' : ''}"><i style="width:${Math.max(0, d.hp / d.max * 100)}%"></i>${d.def.name.toUpperCase()}</span>`).join('');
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
  const front = camera.localToWorld(new V(0, 0.12, -1));
  // 1) A printed chest badge inside the targeted person (or the middle of the view) says exactly who it is.
  readBadge(p ? p.hit : null).then(badge => {
    if (!G.active || G.over) return;
    let to = badge ? PV.players[badge] : null;
    if (to && (to.id === PV.me || to.gone)) return;
    // 2) Otherwise the shirt color.
    if (!to) {
      if (!p) return;
      if (!p.color) { floaterAt(front, 'COLOR?', false); return; }
      if (p.color === me.color) return;
      to = Object.values(PV.players).find(q => q.color === p.color && !q.gone);
    }
    if (!to) { floaterAt(front, 'NOT IN MATCH', false); return; }
    if (PV.role === 'host') pvpTag(PV.me, to.id, w.pvp, w.id);
    else if (PV.hostLink) PV.hostLink.send({ k: 'tag', to: to.id, d: w.pvp, w: w.id });
  });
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
    firing: false, nextShot: 0, time: 0, shake: 0, gyro: false, needCal: true, dragYaw: 0, dragPitch: 0, snapT: 0, hudT: 0,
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
  $('droneHud').hidden = pvp;
  $('xhair').style.color = ''; $('xhairNote').textContent = ''; $('hFire').disabled = false;
  if (pvp) pvpStart(pv);
  applyGameTheme();
  if (!pvp) spawnDrones();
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
  if (!pvp && arSupported()) {
    const st = await arStart();
    if (!G.active) { arStop(); return; }
    if (st === 'ok') { enterRoom(); return; }
    announce(st === 'install' ? 'INSTALLING AR SUPPORT · ROOM MAPPING NEXT HUNT' : 'ROOM MAPPING NOT AVAILABLE', null, 2600);
  }
  await startCamera();
  if (!G.active) return;
  if (G.stream && !pvp) startMarkerScan(video, onWebMarker);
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
  stopMarkerScan();
  leaveRoom();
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
  ROOM,
  rayWall,
  place: (type, x, y, z) => makeBot(type, new V(x, y, z), G.nextId++),
  seeMarker: (text, x, y, z, yaw = 0) => seeMarker(text, { pos: new V(x, y, z), yaw }),
  markerPose,
  onWebMarker,
  PORTALS, ANCHOR, DRN,
  portalSpawn,
  spawnDrones,
  shoot: (x, y, z, vx, vy, vz) => addProj(G.nextId++, new V(x, y, z), new V(vx, vy, vz), 0.1, 6, false),
  wallBurst,
  takeCover,
  clearShot,
};
