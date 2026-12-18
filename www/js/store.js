// Settings and progress in localStorage; every hit and custom sounds in IndexedDB.
import { WEAPONS, BOT_TYPES } from './config.js';

const LS_SET = 'ps.settings';
const LS_PRO = 'ps.progress';

const DEF_SET = { theme: null, fx: null, vol: 0.6, mute: false, hue: 22, glow: 0.7, xhair: 'classic', vibe: true, bootVer: '' };
function defProgress() {
  const byBot = {};
  BOT_TYPES.forEach(t => { byBot[t] = { hits: 0, kills: 0 }; });
  return { points: 0, lifetime: 0, hits: 0, kills: 0, shots: 0, bestWave: 0, games: 0, unlocked: ['pulse'], equipped: 'pulse', eggCount: 0, byBot, pvpTags: 0, pvpOuts: 0, pvpWins: 0, pvpMatches: 0, drones: {}, droneHits: 0, portals: 0 };
}

function load(key, def) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v && typeof v === 'object' ? Object.assign(def, v) : def;
  } catch (e) { return def; }
}
function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage blocked */ } }

export const settings = load(LS_SET, { ...DEF_SET });
export function saveSettings() { save(LS_SET, settings); }

export const progress = load(LS_PRO, defProgress());
// Fill gaps left by older saves.
(() => {
  const d = defProgress();
  BOT_TYPES.forEach(t => { if (!progress.byBot[t]) progress.byBot[t] = d.byBot[t]; });
  if (!Array.isArray(progress.unlocked) || !progress.unlocked.includes('pulse')) progress.unlocked = ['pulse'].concat(progress.unlocked || []);
  if (!WEAPONS.some(w => w.id === progress.equipped)) progress.equipped = 'pulse';
})();
export function saveProgress() { save(LS_PRO, progress); }
export function resetProgress() {
  const d = defProgress();
  Object.keys(progress).forEach(k => delete progress[k]);
  Object.assign(progress, d);
  saveProgress();
  return clearHits();
}

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (!('indexedDB' in window)) { rej(new Error('no indexedDB')); return; }
    const r = indexedDB.open('predator-scope', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('hits')) d.createObjectStore('hits', { autoIncrement: true });
      if (!d.objectStoreNames.contains('sounds')) d.createObjectStore('sounds');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  dbp.catch(() => {});
  return dbp;
}
function run(store, mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req && 'result' in req ? req.result : undefined);
    t.onerror = () => rej(t.error);
  }));
}

// Hits are queued and written in small batches so firing never stutters.
let queue = [];
let timer = null;
export function recordHit(h) {
  queue.push(h);
  if (!timer) timer = setTimeout(flushHits, 700);
}
export function flushHits() {
  clearTimeout(timer); timer = null;
  if (!queue.length) return Promise.resolve();
  const batch = queue; queue = [];
  return db().then(d => new Promise(res => {
    const t = d.transaction('hits', 'readwrite');
    const s = t.objectStore('hits');
    batch.forEach(h => s.add(h));
    t.oncomplete = res; t.onerror = res;
  })).catch(() => {});
}
export function hitCount() { return flushHits().then(() => run('hits', 'readonly', s => s.count())).catch(() => 0); }
export function recentHits(n = 40) {
  return flushHits().then(() => db()).then(d => new Promise(res => {
    const out = [];
    const c = d.transaction('hits', 'readonly').objectStore('hits').openCursor(null, 'prev');
    c.onsuccess = () => {
      const cur = c.result;
      if (cur && out.length < n) { out.push(cur.value); cur.continue(); } else res(out);
    };
    c.onerror = () => res(out);
  })).catch(() => []);
}
export function clearHits() { queue = []; return run('hits', 'readwrite', s => s.clear()).catch(() => {}); }

export function putSound(key, blob) { return run('sounds', 'readwrite', s => s.put(blob, key)); }
export function delSound(key) { return run('sounds', 'readwrite', s => s.delete(key)).catch(() => {}); }
export function allSounds() {
  return db().then(d => new Promise(res => {
    const out = {};
    const c = d.transaction('sounds', 'readonly').objectStore('sounds').openCursor();
    c.onsuccess = () => { const cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } else res(out); };
    c.onerror = () => res(out);
  })).catch(() => ({}));
}

addEventListener('pagehide', () => { flushHits(); saveProgress(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { flushHits(); saveProgress(); } });
