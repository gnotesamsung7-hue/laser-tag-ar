// Predator Scope: screens, settings, armory, hit log, neon theme, sound studio, share, co-op pairing and the PvP lobby.
import { VERSION, APK_URL, WEAPONS, BOTS, BOT_TYPES, NEON, CROSSHAIRS, ART, PVP, DRONES, DRONE_UPS, DRONE_UP_COST, DRONE_MAX_LV } from './config.js';
import { settings, saveSettings, progress, saveProgress, resetProgress, hitCount, recentHits, clearHits } from './store.js';
import { audio, EVENTS, recordClip } from './audio.js';
import { S, initRenderer, createMenuView, setView } from './scene.js';
import { startGame, stopGame, pauseGame, recenter, setOnEnd, crosshairSVG, debug as gameDebug, gameState } from './game.js';
import { Link } from './net.js';
import { qrInto, Scanner } from './qr.js';
import { runBoot, initCursor, toast, confirmBox } from './fx.js';
import { SHIRTS, injectPeople, classify, people } from './people.js';
import { loadModels, GLB } from './models.js';

const $ = id => document.getElementById(id);
const $$ = sel => [...document.querySelectorAll(sel)];
const html = document.documentElement;

// ---------- theme + colors ----------
function hsl2rgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}
function lum([r, g, b]) {
  const c = v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const css = (h, s, l) => `hsl(${Math.round(h)} ${s}% ${l}%)`;

function isDark() { return settings.theme ? settings.theme === 'dark' : !matchMedia('(prefers-color-scheme: light)').matches; }
function fxLevel() { return settings.fx || (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'lite' : 'full'); }

function applyTheme() {
  const dark = isDark(), h = +settings.hue;
  html.dataset.theme = dark ? 'dark' : 'light';
  html.style.setProperty('--hue', h);
  html.style.setProperty('--glow', settings.glow);
  // Accent fill; text on it picks black or white, whichever reads better.
  const aL = dark ? 56 : 50;
  const acc = hsl2rgb(h, 100, aL), la = lum(acc);
  html.style.setProperty('--accent', css(h, 100, aL));
  html.style.setProperty('--on-accent', contrast(la, 0.004) >= contrast(la, 1) ? '#0B0910' : '#FFFFFF');
  // Accent-colored text: adjust lightness until it passes WCAG AA (4.5:1) on the background.
  const bgL = dark ? lum([7 / 255, 6 / 255, 12 / 255]) : lum([242 / 255, 240 / 255, 247 / 255]);
  let L = dark ? 66 : 36;
  while (contrast(lum(hsl2rgb(h, 100, L)), bgL) < 4.6 && L > 5 && L < 95) L += dark ? 2 : -2;
  html.style.setProperty('--ink', css(h, 100, L));
  html.style.setProperty('--enemy', css((h + 180) % 360, 100, dark ? 60 : 40));
  document.querySelector('meta[name=theme-color]').content = dark ? '#07060C' : '#F2F0F7';
  $$('.themeToggle').forEach(b => { b.textContent = dark ? '☀' : '☾'; b.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme'); });
  $$('#segTheme button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === (dark ? 'dark' : 'light'))));
  S.dark = dark; S.hue = h; S.glow = +settings.glow;
  if (menu) menu.theme();
}
function applyFx() {
  const lvl = fxLevel();
  html.dataset.fx = lvl; S.fx = lvl;
  $$('#segFx button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === lvl)));
  if (current !== 'game') setView(lvl === 'off' ? null : menu);
  if (menu) menu.setRect(holoRect());
}

// ---------- navigation ----------
let current = 'title';
const stack = ['title'];
let menu = null;
function holoRect() { return current === 'title' ? $('holoZone').getBoundingClientRect() : null; }

function show(id, push = true) {
  if (id === current) return;
  if (current === 'game') stopGame();
  if (current === 'coop' && id !== 'game') leaveCoop();
  if (current === 'pvp' && id !== 'game') { pvpScanner.stop(); pvpScanCb = null; if (!pvp.inMatch) leavePvp(); }
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 's-' + id));
  if (push) stack.push(id);
  current = id;
  audio.ui('whoosh');
  if (id !== 'game') setView(S.fx === 'off' ? null : menu);
  requestAnimationFrame(() => menu && menu.setRect(holoRect()));
  ({ title: renderTitle, armory: renderArmory, hitlog: renderLog, theme: renderTheme, studio: renderStudio, share: renderShare, settings: renderSettings, coop: renderCoop, pvp: renderPvp }[id] || (() => {}))();
}
function back() {
  if (!$('confirm').hidden) { $('cfNo').click(); return true; }
  if (current === 'game') {
    if (!$('overPanel').hidden) { goMenu(); return true; }
    pauseGame($('pausePanel').hidden); return true;
  }
  if (current === 'coop' && !$('coopScanner').hidden) { $('scanCancel').click(); return true; }
  if (current === 'pvp' && !$('pvpScanner').hidden) { $('pvpScanCancel').click(); return true; }
  if (stack.length > 1) { stack.pop(); show(stack[stack.length - 1], false); return true; }
  return false;
}
function goMenu() { stack.length = 1; show('title', false); if (pvp.role) { pvp.inMatch = false; leavePvp(); } }
window.PS_back = () => back();

// ---------- title ----------
function renderTitle() { $('tPts').textContent = progress.points.toLocaleString(); }

// ---------- armory ----------
const WICON = {
  pulse: '<path d="M8 26h16l4-4h6v4l-4 4H16l-3 5H9l2-5"/>',
  twin: '<path d="M6 22h18l3-3h6M6 28h18l3 3h6M12 22v6"/>',
  smg: '<path d="M6 24h24l3-3h3v6h-6l-3 3H18l-2 6h-4l2-6"/><path d="M14 30v-6"/>',
  scatter: '<path d="M6 25h14M20 25l14-8M20 25h14M20 25l14 8"/>',
  rail: '<path d="M4 25h32M8 21h24v8H8zM14 21v8M20 21v8M26 21v8"/>',
  nova: '<circle cx="28" cy="25" r="6"/><path d="M4 25h18M28 15v3M28 32v3M18 25h0M36 25h2"/>',
  titan: '<path d="M4 20h22l6 5-6 5H4zM10 20v10M26 20v10"/>',
};
let armTab = 'weapons';
$('armTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { armTab = b.dataset.t; renderArmory(); } });
const DRONE_ICON = '<svg viewBox="0 0 40 40"><circle cx="9" cy="10" r="6"/><circle cx="31" cy="10" r="6"/><circle cx="9" cy="30" r="6"/><circle cx="31" cy="30" r="6"/><rect x="15" y="12" width="10" height="16" rx="3"/></svg>';
function droneData(id) { progress.drones = progress.drones || {}; return progress.drones[id] || (progress.drones[id] = { owned: false, dmg: 0, rate: 0, range: 0, armor: 0 }); }
function renderDrones() {
  $('droneList').innerHTML = DRONES.map(d => {
    const st = droneData(d.id);
    const ups = DRONE_UPS.map(u => {
      const lv = st[u.id] || 0, cost = DRONE_UP_COST[lv];
      const pips = Array.from({ length: DRONE_MAX_LV }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
      const btn = lv >= DRONE_MAX_LV ? '<button class="btn" disabled>MAX</button>'
        : `<button class="btn" data-up="${d.id}:${u.id}" ${!st.owned || progress.points < cost ? 'disabled' : ''} aria-label="Upgrade ${u.name}">+ ◆ ${cost.toLocaleString()}</button>`;
      return `<div class="dstat"><span>${u.name}</span><div class="pips">${pips}</div>${btn}</div>`;
    }).join('');
    const buy = st.owned ? '<button class="btn" disabled>IN YOUR SQUAD</button>'
      : `<button class="btn primary" data-dbuy="${d.id}" ${progress.points < d.cost ? 'disabled' : ''}>BUY · ◆ ${d.cost.toLocaleString()}</button>`;
    return `<div class="card weapon${st.owned ? ' equipped' : ''}"><div class="wicon" style="--ink:hsl(${d.hue} 100% 55%)">${DRONE_ICON}</div>
      <div><h4>${d.name.toUpperCase()}</h4><p>${d.info}</p>${ups}</div>${buy}</div>`;
  }).join('');
}
$('droneList').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.dbuy) {
    const d = DRONES.find(x => x.id === b.dataset.dbuy), st = droneData(d.id);
    if (progress.points < d.cost) return;
    progress.points -= d.cost; st.owned = true; saveProgress();
    audio.play('unlock'); toast(`${d.name} joined your squad`);
  }
  if (b.dataset.up) {
    const [id, key] = b.dataset.up.split(':'), st = droneData(id), lv = st[key] || 0, cost = DRONE_UP_COST[lv];
    if (!st.owned || lv >= DRONE_MAX_LV || progress.points < cost) return;
    progress.points -= cost; st[key] = lv + 1; saveProgress();
    audio.ui('chime');
  }
  renderArmory();
});
function renderArmory() {
  $$('.ptsNow').forEach(e => { e.textContent = progress.points.toLocaleString(); });
  $$('#armTabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === armTab)));
  $('armoryList').hidden = armTab !== 'weapons';
  $('droneList').hidden = armTab !== 'drones';
  $('armNote').textContent = armTab === 'weapons' ? 'Earn points by hitting bots. Spend them here to unlock weapons.'
    : 'Drone sentries fly with you and shoot bots for you. Buy up to 3, then upgrade them. They sit out PvP.';
  if (armTab === 'drones') { renderDrones(); return; }
  const maxDmg = Math.max(...WEAPONS.map(w => w.dmg * w.pellets));
  $('armoryList').innerHTML = WEAPONS.map(w => {
    const own = progress.unlocked.includes(w.id), eq = progress.equipped === w.id;
    const icon = ART.weapons ? `<img src="img/weapons/${w.id}.png" alt="">` : `<svg viewBox="0 0 40 50">${WICON[w.id]}</svg>`;
    const btn = eq ? '<button class="btn" disabled>EQUIPPED</button>'
      : own ? `<button class="btn" data-eq="${w.id}">EQUIP</button>`
        : `<button class="btn primary" data-buy="${w.id}" ${progress.points < w.cost ? 'disabled' : ''}>UNLOCK · ◆ ${w.cost.toLocaleString()}</button>`;
    return `<div class="card weapon${eq ? ' equipped' : ''}">
      <div class="wicon">${icon}</div>
      <div><h4>${w.name.toUpperCase()}</h4><p>${w.info}</p>
        <div class="stat"><span>Damage</span><div class="bar"><i style="width:${Math.round(w.dmg * w.pellets / maxDmg * 100)}%"></i></div></div>
        <div class="stat"><span>Speed</span><div class="bar"><i style="width:${Math.round(w.rate / 10 * 100)}%"></i></div></div></div>
      ${btn}</div>`;
  }).join('');
}
$('armoryList').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.eq) { progress.equipped = b.dataset.eq; saveProgress(); audio.ui('chime'); renderArmory(); }
  if (b.dataset.buy) {
    const w = WEAPONS.find(x => x.id === b.dataset.buy);
    if (progress.points < w.cost) { audio.ui('buzz'); return; }
    progress.points -= w.cost; progress.unlocked.push(w.id); progress.equipped = w.id; saveProgress();
    audio.play('unlock'); toast(`${w.name} unlocked and equipped`);
    renderArmory();
  }
});

// ---------- hit log ----------
async function renderLog() {
  const total = await hitCount();
  const acc = progress.shots ? Math.round(progress.hits / progress.shots * 100) : 0;
  const stats = [[total.toLocaleString(), 'Hits saved'], [progress.kills.toLocaleString(), 'Kills'], [acc + '%', 'Accuracy'],
    [progress.lifetime.toLocaleString(), 'Points earned'], [progress.bestWave, 'Best wave'], [progress.games, 'Hunts']];
  if (progress.pvpMatches) stats.push([progress.pvpTags, 'Player tags'], [progress.pvpOuts, 'Tag-outs'], [progress.pvpWins, 'PvP wins']);
  if (progress.droneHits) stats.push([progress.droneHits, 'Drone hits']);
  if (progress.portals) stats.push([progress.portals, 'Portals opened']);
  if (progress.eggCount) stats.push([progress.eggCount, 'Hunter mode']);
  $('logStats').innerHTML = stats.map(s => `<div><b>${s[0]}</b><span>${s[1]}</span></div>`).join('');
  $('logBots').innerHTML = '<tr><th>Bot</th><th>Size</th><th class="n">Hits</th><th class="n">Kills</th></tr>' +
    BOT_TYPES.map(t => `<tr><td>${ART.bots ? `<img src="img/bots/${t}.png" alt="" width="24" height="24" style="vertical-align:middle"> ` : ''}${BOTS[t].name}</td><td class="muted">${BOTS[t].label}</td><td class="n">${progress.byBot[t].hits}</td><td class="n">${progress.byBot[t].kills}</td></tr>`).join('');
  const list = await recentHits(40);
  const wn = Object.fromEntries(WEAPONS.map(w => [w.id, w.name]).concat(DRONES.map(d => ['drone-' + d.id, d.name + ' drone'])));
  $('logList').innerHTML = list.length
    ? '<tr><th>Time</th><th>Bot</th><th>Weapon</th><th class="n">Pts</th></tr>' + list.map(h => {
      const d = new Date(h.t);
      return `<tr><td class="muted">${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</td><td>${h.bot === 'player' ? `Player${h.color ? ' (' + h.color + ')' : ''}` : BOTS[h.bot] ? BOTS[h.bot].name : h.bot}${h.kill ? ` <span class="chip">${h.bot === 'player' ? 'TAG-OUT' : 'KILL'}</span>` : ''}</td><td>${wn[h.weapon] || h.weapon}${h.mode === 'pvp' ? ' <span class="chip">PVP</span>' : h.mode !== 'solo' ? ' <span class="chip">CO-OP</span>' : ''}</td><td class="n">+${h.pts}</td></tr>`;
    }).join('')
    : '<tr><td class="muted">No hits yet. Go hunt!</td></tr>';
}
$('logClear').addEventListener('click', async () => {
  if (!(await confirmBox('Clear hit log?', 'This deletes every saved hit. Your points and weapons stay.', 'CLEAR'))) return;
  await clearHits(); toast('Hit log cleared'); renderLog();
});

// ---------- neon theme ----------
function renderTheme() {
  $('hueRange').value = settings.hue; $('glowRange').value = settings.glow;
  $('swatches').innerHTML = NEON.map(n => {
    const ink = contrast(lum(hsl2rgb(n.hue, 100, 55)), 0.004) >= 4.5 ? '#0B0910' : '#FFFFFF';
    return `<button class="sw" data-hue="${n.hue}" aria-pressed="${+settings.hue === n.hue}" style="background:hsl(${n.hue} 100% 55%);color:${ink}">${n.name.toUpperCase()}</button>`;
  }).join('');
  $('xopts').innerHTML = CROSSHAIRS.map(x => `<button class="xopt" data-x="${x}" aria-pressed="${settings.xhair === x}" aria-label="${x} crosshair">${crosshairSVG(x)}</button>`).join('');
  $('pvX').innerHTML = crosshairSVG(settings.xhair);
}
function setHue(h) { settings.hue = Math.round(h); saveSettings(); applyTheme(); $$('#swatches .sw').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.hue === settings.hue))); }
$('hueRange').addEventListener('input', e => setHue(+e.target.value));
$('glowRange').addEventListener('input', e => { settings.glow = +e.target.value; saveSettings(); applyTheme(); });
$('swatches').addEventListener('click', e => { const b = e.target.closest('.sw'); if (b) { setHue(+b.dataset.hue); $('hueRange').value = settings.hue; } });
$('xopts').addEventListener('click', e => { const b = e.target.closest('.xopt'); if (b) { settings.xhair = b.dataset.x; saveSettings(); renderTheme(); } });

// ---------- sound studio ----------
let recording = null;
function renderStudio() {
  $('studioList').innerHTML = EVENTS.map(ev => `<div class="snd" data-ev="${ev.id}">
    <div><div>${ev.label}</div><div class="muted" style="font-size:14px">${audio.hasCustom(ev.id) ? 'Your recording' : 'Built-in sound'}</div></div>
    <div class="row"><button class="iconbtn rec" data-a="rec" aria-label="Record ${ev.label}">●</button><button class="iconbtn" data-a="play" aria-label="Play ${ev.label}">▶</button><button class="iconbtn" data-a="reset" aria-label="Use built-in sound for ${ev.label}">↺</button></div></div>`).join('');
}
$('studioList').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const ev = b.closest('.snd').dataset.ev;
  audio.ensure();
  if (b.dataset.a === 'play') { audio.play(ev, 'pulse'); return; }
  if (b.dataset.a === 'reset') { await audio.resetCustom(ev); toast('Built-in sound restored'); renderStudio(); return; }
  if (recording) {
    const r = recording; recording = null;
    b.classList.remove('on'); b.textContent = '●';
    const blob = await r.stop();
    if (await audio.setCustom(ev, blob)) { toast('Saved. Tap ▶ to hear it.'); audio.play(ev); } else toast('Could not save that recording', 'err');
    renderStudio();
    return;
  }
  try {
    recording = await recordClip(3000);
    recording.ev = ev;
    b.classList.add('on'); b.textContent = '■';
    recording.finished.then(async blob => {
      if (!recording || recording.ev !== ev) return;
      recording = null;
      if (await audio.setCustom(ev, blob)) toast('Saved. Tap ▶ to hear it.');
      renderStudio();
    });
  } catch (err) { recording = null; toast('Microphone is blocked. Allow it in phone settings.', 'err'); }
});

// ---------- share ----------
function renderShare() {
  qrInto($('shareQR'), APK_URL);
  $('shareUrl').textContent = APK_URL;
}
$('shareBtn').addEventListener('click', async () => {
  const text = `Predator Scope — AR laser hunt. Download: ${APK_URL}`;
  try {
    if (window.PSAndroid && window.PSAndroid.share) { window.PSAndroid.share(text); return; }
    if (navigator.share) { await navigator.share({ title: 'Predator Scope', text, url: APK_URL }); return; }
    await navigator.clipboard.writeText(APK_URL); toast('Link copied');
  } catch (e) { toast('Could not share. Show the QR code instead.'); }
});
$('cardBtn').addEventListener('click', () => { location.href = 'qr-card.html'; });
$('sheetsBtn').addEventListener('click', () => { location.href = 'sheets.html'; });

// ---------- settings ----------
function renderSettings() {
  $('volRange').value = settings.vol; $('muteChk').checked = settings.mute; $('vibeChk').checked = settings.vibe;
  applyTheme(); applyFx();
}
$('segTheme').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { settings.theme = b.dataset.v; saveSettings(); applyTheme(); } });
$('segFx').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { settings.fx = b.dataset.v; saveSettings(); applyFx(); } });
$('volRange').addEventListener('input', e => { settings.vol = +e.target.value; saveSettings(); audio.applyVol(); });
$('volRange').addEventListener('change', () => audio.ui('blip'));
$('muteChk').addEventListener('change', e => { settings.mute = e.target.checked; saveSettings(); audio.applyVol(); });
$('vibeChk').addEventListener('change', e => { settings.vibe = e.target.checked; saveSettings(); });
$('resetBtn').addEventListener('click', async () => {
  if (!(await confirmBox('Reset everything?', 'Points, unlocked weapons and the hit log will be deleted.', 'RESET'))) return;
  await resetProgress(); toast('Progress reset'); renderTitle();
});
$$('.themeToggle').forEach(b => b.addEventListener('click', () => { settings.theme = isDark() ? 'light' : 'dark'; saveSettings(); applyTheme(); }));

// ---------- co-op ----------
let link = new Link();
const scanner = new Scanner($('scanVideo'));
let scanCb = null, scanReturn = null;

function coopPart(id) { ['coopChoose', 'coopHost', 'coopJoin', 'coopScanner', 'coopReady'].forEach(p => { $(p).hidden = p !== id; }); }
function linkState() {
  const on = link.open;
  $('linkState').classList.toggle('on', on);
  $('linkText').textContent = on ? (link.role === 'host' ? 'LINKED · YOU ARE HOST' : 'LINKED · YOU ARE PLAYER 2') : 'NOT CONNECTED';
}
function renderCoop() {
  if (link.open) { coopPart('coopReady'); $('coopStart').hidden = link.role !== 'host'; $('guestWait').hidden = link.role === 'host'; }
  else { coopPart('coopChoose'); $('joinAnswer').hidden = true; $('joinScan').hidden = false; }
  linkState();
}
function leaveCoop() { scanner.stop(); scanCb = null; }

function openScanner(cb, returnTo) {
  scanCb = cb; scanReturn = returnTo;
  coopPart('coopScanner');
  scanner.start(text => handleScan(text)).catch(() => {
    toast('Camera is blocked. Allow it in phone settings.', 'err');
    coopPart(returnTo);
  });
}
async function handleScan(text) {
  if (!scanCb) return;
  if (!String(text).startsWith('PS1|')) { toast('That is not a Predator Scope code'); return; }
  const cb = scanCb; scanCb = null;
  scanner.stop();
  try { await cb(text); } catch (e) { toast('That code did not work. Try again.', 'err'); coopPart(scanReturn); }
}
$('scanCancel').addEventListener('click', () => { scanner.stop(); scanCb = null; coopPart(scanReturn || 'coopChoose'); });

$('coopHostBtn').addEventListener('click', async () => {
  coopPart('coopHost');
  $('hostQR').innerHTML = '<p style="color:#333;text-align:center;margin:40px 0">Making code…</p>';
  try { const code = await link.host(); qrInto($('hostQR'), code, 'L'); window.PS.code = code; }
  catch (e) { toast('Could not start hosting on this phone', 'err'); coopPart('coopChoose'); }
});
$('hostScan').addEventListener('click', () => openScanner(async text => {
  if (!text.startsWith('PS1|A|')) throw new Error('need answer');
  await link.accept(text);
  if (!link.open) { coopPart('coopHost'); toast('Connecting…'); } // the link can already be up on a fast network
}, 'coopHost'));
$('coopJoinBtn').addEventListener('click', () => { coopPart('coopJoin'); $('joinAnswer').hidden = true; $('joinScan').hidden = false; $('joinStep').hidden = false; });
$('joinScan').addEventListener('click', () => openScanner(async text => {
  if (!text.startsWith('PS1|O|')) throw new Error('need offer');
  const ans = await link.join(text);
  coopPart('coopJoin');
  $('joinScan').hidden = true; $('joinStep').hidden = true; $('joinAnswer').hidden = false;
  qrInto($('joinQR'), ans, 'L'); window.PS.code = ans;
}, 'coopJoin'));

link.on('up', () => {
  linkState(); audio.ui('chime');
  if (current === 'coop') { coopPart('coopReady'); $('coopStart').hidden = link.role !== 'host'; $('guestWait').hidden = link.role === 'host'; }
});
link.on('down', () => { linkState(); if (current === 'coop') { toast('Link lost. Try pairing again.', 'err'); coopPart('coopChoose'); } });
link.on('msg', m => {
  if (m.k === 'start' && link.role === 'guest') {
    if (current === 'game') { stopGame(); current = 'coop'; }
    show('game'); startGame('guest', link);
  }
});
$('coopStart').addEventListener('click', () => { link.send({ k: 'start' }); show('game'); startGame('host', link); });

// ---------- PvP lobby (host + up to 2 guests, each paired by QR) ----------
const pvp = { role: null, me: null, players: [], hostLink: null, pending: null, inMatch: false };
const pvpScanner = new Scanner($('pvpScanVideo'));
let pvpScanCb = null, pvpScanReturn = null;
const PV_PARTS = ['pvpChoose', 'pvpHost', 'pvpJoin', 'pvpScanner', 'pvpLobby'];
function pvpPart(id) { PV_PARTS.forEach(p => { $(p).hidden = p !== id; }); }
function lobbyList() { return pvp.players.map(p => ({ id: p.id, color: p.color })); }

function renderPvp() {
  if (pvp.role && (pvp.players.length > 1 || pvp.role === 'guest' && pvp.hostLink && pvp.hostLink.open)) { pvpPart('pvpLobby'); renderLobby(); }
  else pvpPart('pvpChoose');
}
function renderLobby() {
  const shirt = id => SHIRTS.find(c => c.id === id);
  $('pvpPlayers').innerHTML = pvp.players.map(p => {
    const s = shirt(p.color);
    return `<div class="pl"><i class="dot" style="background:${s ? s.css : 'transparent'};border:1px solid var(--line)"></i><b>${p.id.toUpperCase()}${p.id === pvp.me ? ' · YOU' : ''}${p.id === 'p1' ? ' · HOST' : ''}</b><span class="muted">badge ${p.id.toUpperCase()} · ${s ? s.name : 'picking…'}</span></div>`;
  }).join('') || '<p class="muted" style="margin:0">Connecting…</p>';
  const mine = (pvp.players.find(p => p.id === pvp.me) || {}).color;
  $('pvpColors').innerHTML = SHIRTS.map(c => {
    const taken = pvp.players.some(p => p.color === c.id && p.id !== pvp.me);
    return `<button class="sw" data-c="${c.id}" aria-pressed="${mine === c.id}" ${taken ? 'disabled' : ''} style="background:${c.css}">${c.name}</button>`;
  }).join('');
  const host = pvp.role === 'host';
  $('pvpAdd').hidden = !host || pvp.players.length >= PVP.maxPlayers;
  $('pvpStart').hidden = !host;
  $('pvpStart').disabled = !(pvp.players.length >= 2 && pvp.players.every(p => p.color));
  $('pvpWait').textContent = (host ? 'Everyone picks a different color, then start.' : 'Pick your color. The host starts the match.') +
    (pvp.me ? ` Printed badges? Wear badge ${pvp.me.toUpperCase()}.` : '');
}
function broadcastLobby() {
  pvp.players.forEach(p => { if (p.link) p.link.send({ k: 'lobby', you: p.id, ps: lobbyList() }); });
  if (current === 'pvp') renderLobby();
}
function setColor(id, c) {
  if (!SHIRTS.some(s => s.id === c) || pvp.players.some(p => p.color === c && p.id !== id)) { broadcastLobby(); return; }
  const p = pvp.players.find(x => x.id === id);
  if (p) { p.color = c; broadcastLobby(); }
}
function leavePvp() {
  pvp.players.forEach(p => { if (p.link) p.link.close(); });
  if (pvp.pending) pvp.pending.close();
  if (pvp.hostLink) pvp.hostLink.close();
  Object.assign(pvp, { role: null, me: null, players: [], hostLink: null, pending: null, inMatch: false });
}

function pvpOpenScanner(cb, returnTo) {
  pvpScanCb = cb; pvpScanReturn = returnTo;
  pvpPart('pvpScanner');
  pvpScanner.start(text => pvpHandleScan(text)).catch(() => { toast('Camera is blocked. Allow it in phone settings.', 'err'); pvpPart(returnTo); });
}
async function pvpHandleScan(text) {
  if (!pvpScanCb) return;
  if (!String(text).startsWith('PS1|')) { toast('That is not a Predator Scope code'); return; }
  const cb = pvpScanCb; pvpScanCb = null;
  pvpScanner.stop();
  try { await cb(text); } catch (e) { toast('That code did not work. Try again.', 'err'); pvpPart(pvpScanReturn); }
}
$('pvpScanCancel').addEventListener('click', () => { pvpScanner.stop(); pvpScanCb = null; pvpPart(pvpScanReturn || 'pvpChoose'); if (pvpScanReturn === 'pvpLobby') renderLobby(); });

// Host: one QR pairing per guest.
async function hostSlot() {
  const n = pvp.players.length + 1, id = 'p' + n;
  const link = new Link();
  if (pvp.pending) pvp.pending.close();
  pvp.pending = link;
  $('pvpHostStep1').textContent = `STEP 1 · PLAYER ${n} SCANS THIS`;
  $('pvpHostStep2').textContent = `STEP 2 · SCAN PLAYER ${n}'S CODE`;
  $('pvpHostScan').textContent = `SCAN PLAYER ${n}'S CODE`;
  $('pvpHostQR').innerHTML = '<p style="color:#333;text-align:center;margin:40px 0">Making code…</p>';
  pvpPart('pvpHost');
  link.on('up', () => {
    if (pvp.pending === link) pvp.pending = null;
    pvp.players.push({ id, color: null, link });
    audio.ui('chime'); toast(`Player ${n} joined`);
    if (current === 'pvp') pvpPart('pvpLobby');
    broadcastLobby();
  });
  link.on('msg', m => { if (m.k === 'col') setColor(id, m.c); });
  link.on('down', () => {
    if (pvp.inMatch) return;
    const i = pvp.players.findIndex(p => p.link === link);
    if (i >= 0) { pvp.players.splice(i, 1); toast(`${id.toUpperCase()} left`); broadcastLobby(); }
  });
  try { const code = await link.host(); qrInto($('pvpHostQR'), code, 'L'); window.PS.code = code; }
  catch (e) { toast('Could not host on this phone', 'err'); pvpPart(pvp.players.length > 1 ? 'pvpLobby' : 'pvpChoose'); }
}
$('pvpHostBtn').addEventListener('click', () => {
  leavePvp();
  Object.assign(pvp, { role: 'host', me: 'p1', players: [{ id: 'p1', color: null, link: null }] });
  hostSlot();
});
$('pvpHostScan').addEventListener('click', () => pvpOpenScanner(async text => {
  if (!text.startsWith('PS1|A|') || !pvp.pending) throw new Error('need answer');
  const l = pvp.pending;
  await l.accept(text);
  if (!l.open) { pvpPart('pvpHost'); toast('Connecting…'); } // the link can already be up on a fast network
}, 'pvpHost'));
$('pvpAdd').addEventListener('click', () => hostSlot());

// Guest: scan the host, show an answer code, then pick a color.
$('pvpJoinBtn').addEventListener('click', () => {
  leavePvp();
  const link = new Link();
  Object.assign(pvp, { role: 'guest', hostLink: link });
  link.on('up', () => { audio.ui('chime'); if (current === 'pvp') { pvpPart('pvpLobby'); renderLobby(); } });
  link.on('msg', m => {
    if (m.k === 'lobby') { pvp.me = m.you; pvp.players = m.ps; if (current === 'pvp') renderLobby(); }
    if (m.k === 'pstart') {
      pvp.me = m.you; pvp.players = m.ps; pvp.inMatch = true;
      if (current === 'game') { stopGame(); current = 'pvp'; }
      show('game'); startGame('pvp', null, { role: 'guest', me: m.you, link, players: m.ps, dur: m.dur });
    }
  });
  link.on('down', () => { if (!pvp.inMatch && pvp.hostLink === link) { toast('Lost the host. Join again.', 'err'); leavePvp(); if (current === 'pvp') pvpPart('pvpChoose'); } });
  pvpPart('pvpJoin');
  $('pvpJoinAnswer').hidden = true; $('pvpJoinScan').hidden = false; $('pvpJoinStep').hidden = false;
});
$('pvpJoinScan').addEventListener('click', () => pvpOpenScanner(async text => {
  if (!text.startsWith('PS1|O|')) throw new Error('need offer');
  const ans = await pvp.hostLink.join(text);
  pvpPart('pvpJoin');
  $('pvpJoinScan').hidden = true; $('pvpJoinStep').hidden = true; $('pvpJoinAnswer').hidden = false;
  qrInto($('pvpJoinQR'), ans, 'L'); window.PS.code = ans;
}, 'pvpJoin'));

$('pvpColors').addEventListener('click', e => {
  const b = e.target.closest('.sw'); if (!b || b.disabled) return;
  if (pvp.role === 'host') setColor('p1', b.dataset.c);
  else if (pvp.hostLink) { pvp.hostLink.send({ k: 'col', c: b.dataset.c }); const me = pvp.players.find(p => p.id === pvp.me); if (me) me.color = b.dataset.c; renderLobby(); }
});
function pvpStartMatch() {
  pvp.players = pvp.players.filter(p => !p.link || p.link.open);
  if (pvp.players.length < 2 || !pvp.players.every(p => p.color)) { toast('Need 2+ players with different colors'); return; }
  if (pvp.pending) { pvp.pending.close(); pvp.pending = null; }
  pvp.inMatch = true;
  const ps = lobbyList();
  pvp.players.forEach(p => { if (p.link) p.link.send({ k: 'pstart', you: p.id, ps, dur: PVP.duration }); });
  if (current !== 'game') show('game');
  startGame('pvp', null, { role: 'host', me: 'p1', links: pvp.players.filter(p => p.link).map(p => ({ id: p.id, link: p.link })), players: ps, dur: PVP.duration });
}
$('pvpStart').addEventListener('click', pvpStartMatch);

// ---------- game buttons ----------
$('btnSolo').addEventListener('click', () => { show('game'); startGame('solo', null); });
$('hPause').addEventListener('click', () => pauseGame(true));
$('pResume').addEventListener('click', () => pauseGame(false));
$('pRecenter').addEventListener('click', () => { recenter(); pauseGame(false); });
$('pQuit').addEventListener('click', goMenu);
$('ovMenu').addEventListener('click', goMenu);
$('ovArmory').addEventListener('click', () => { stack.length = 1; show('armory'); });
$('ovAgain').addEventListener('click', () => {
  const mode = gameState.mode;
  if (mode === 'pvp') { if (pvp.role === 'host') pvpStartMatch(); else toast('The host starts the next match'); return; }
  if (mode === 'guest') { toast('The host starts the next hunt'); return; }
  if (mode === 'host' && link.open) link.send({ k: 'start' });
  startGame(mode === 'host' && link.open ? 'host' : 'solo', mode === 'host' && link.open ? link : null);
});
setOnEnd(r => {
  $('ovAgain').hidden = gameState.mode === 'guest' || (r.mode === 'pvp' && r.role !== 'host');
});

// ---------- global wiring ----------
$$('[data-go]').forEach(b => b.addEventListener('click', () => show(b.dataset.go)));
$$('[data-back]').forEach(b => b.addEventListener('click', back));
document.addEventListener('click', e => { if (e.target.closest('.btn,.iconbtn,.sw,.xopt,.seg button')) audio.ui('blip'); });
let lastTick = 0;
document.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  if (e.target.closest && e.target.closest('.btn,.iconbtn') && performance.now() - lastTick > 60) { lastTick = performance.now(); audio.ui('tick'); }
});
let unlocked = false;
addEventListener('pointerdown', () => {
  if (unlocked) return;
  unlocked = true;
  if (audio.ensure()) audio.ui('boot');
}, true);

// Hologram: drag to turn, pinch or scroll to zoom.
(() => {
  const z = $('holoZone'), pts = new Map();
  let pinch = 0;
  z.addEventListener('pointerdown', e => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); z.setPointerCapture(e.pointerId); });
  z.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return;
    if (pts.size === 1) menu.drag(e.clientX - p.x);
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) menu.zoom(d / pinch);
      pinch = d;
    }
  });
  const end = e => { pts.delete(e.pointerId); pinch = 0; };
  z.addEventListener('pointerup', end); z.addEventListener('pointercancel', end);
  z.addEventListener('wheel', e => { e.preventDefault(); menu.zoom(e.deltaY < 0 ? 1.06 : 0.94); }, { passive: false });
})();
// Gentle parallax: mouse on a computer, tilt on a phone.
addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && menu) menu.parallax(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight * 2 - 1)); }, { passive: true });
addEventListener('deviceorientation', e => { if (current !== 'game' && menu && e.gamma != null) menu.parallax(e.gamma / 30, (e.beta - 45) / 40); });
addEventListener('resize', () => menu && menu.setRect(holoRect()));
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (!settings.theme) applyTheme(); });

// ---------- start ----------
$$('.verText').forEach(e => { e.textContent = VERSION; });
initRenderer($('gl'));
menu = createMenuView();
loadModels().then(() => { if (GLB.colossus) menu.useModel(GLB.colossus); });
applyTheme();
applyFx();
renderTitle();
initCursor(() => S.fx);
const firstRun = settings.bootVer !== VERSION;
runBoot(fxLevel(), firstRun && fxLevel() === 'full', VERSION).then(() => {
  settings.bootVer = VERSION; saveSettings();
  menu.setRect(holoRect());
});

// Hooks used by the sandbox tests.
window.PS = { version: VERSION, link, show, game: gameDebug, gameState, settings, progress, scan: text => handleScan(text), menu,
  pvp, pvpScan: text => pvpHandleScan(text), injectPeople, classify, people };
