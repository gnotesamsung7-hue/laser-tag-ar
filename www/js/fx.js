// FX pack pieces that live in the page: boot sequence, cursor HUD, touch ripples, toasts, confirm box.
const $ = id => document.getElementById(id);

const LINES = [
  ['THERMAL OPTICS', 'OK'], ['TARGET MATRIX', 'ONLINE'], ['PLASMA CELLS', 'CHARGED'],
  ['BOT SIGNATURES', '6 CLASSES'], ['HUNT PROTOCOL', 'ARMED'],
];

// Full: ~2.8 s (first launch / after update). Quick: 1 s. Off: none. Any tap or key skips.
export function runBoot(level, full, version) {
  return new Promise(res => {
    const el = $('boot');
    if (!el) { res(); return; }
    if (level === 'off') { el.remove(); res(); return; }
    const dur = full ? 2800 : 1000;
    el.classList.add(full ? 'full' : 'quick');
    el.style.setProperty('--dur', dur + 'ms');
    $('bootVer').textContent = 'v' + version;
    const logo = $('bootLogo');
    let n = 0;
    logo.innerHTML = ['PREDATOR', 'SCOPE'].map(w => `<div>${[...w].map(c => `<span style="--i:${n++}">${c}</span>`).join('')}</div>`).join('');
    const timers = [];
    if (full) {
      const box = $('bootLines');
      LINES.forEach((l, i) => timers.push(setTimeout(() => {
        const d = document.createElement('div');
        d.innerHTML = `<span>${l[0]}</span><i></i><b>${l[1]}</b>`;
        box.appendChild(d);
      }, 500 + i * 380)));
    }
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      timers.forEach(clearTimeout);
      removeEventListener('pointerdown', finish, true); removeEventListener('keydown', finish, true);
      el.classList.add('out');
      setTimeout(() => { el.remove(); res(); }, 260);
    };
    addEventListener('pointerdown', finish, true);
    addEventListener('keydown', finish, true);
    timers.push(setTimeout(finish, dur));
  });
}

// Cursor HUD: reticle + trail + lock bracket on buttons + click ripple (mouse);
// ripple + bracket where the finger taps (touch). Never blocks clicks.
export function initCursor(getFx) {
  const layer = $('fxLayer');
  const fine = matchMedia('(pointer: fine)').matches;
  let ret = null, trail = [], mx = -100, my = -100, hoverEl = null;
  if (fine) {
    document.documentElement.classList.add('fine');
    ret = document.createElement('div'); ret.className = 'reticle'; layer.appendChild(ret);
    for (let i = 0; i < 5; i++) { const t = document.createElement('i'); t.className = 'trail'; layer.appendChild(t); trail.push({ el: t, x: -100, y: -100 }); }
    addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      mx = e.clientX; my = e.clientY;
      const t = e.target;
      const typing = t && t.closest && t.closest('input[type=text],textarea,[contenteditable]');
      ret.style.display = typing ? 'none' : '';
      const hit = t && t.closest ? t.closest('button,a,input,select,[data-lock]') : null;
      if (hit !== hoverEl) { hoverEl = hit; ret.classList.toggle('lock', !!hit); }
    }, { passive: true });
    document.addEventListener('mouseleave', () => { mx = my = -100; });
    const step = () => {
      ret.style.transform = `translate(${mx}px,${my}px)`;
      const fx = getFx();
      let px = mx, py = my;
      trail.forEach((p, i) => {
        p.x += (px - p.x) * 0.45; p.y += (py - p.y) * 0.45;
        p.el.style.transform = `translate(${p.x}px,${p.y}px)`;
        p.el.style.opacity = fx === 'full' ? String(0.5 - i * 0.09) : '0';
        px = p.x; py = p.y;
      });
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  addEventListener('pointerdown', e => {
    if (getFx() === 'off') return;
    const r = document.createElement('div');
    r.className = 'ripple' + (e.pointerType === 'mouse' ? '' : ' touch');
    r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
    layer.appendChild(r);
    setTimeout(() => r.remove(), 520);
  }, { passive: true });
}

let toastT = null;
export function toast(msg, kind = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'show ' + kind;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.className = ''; }, 2600);
}

export function confirmBox(title, text, okLabel = 'YES') {
  return new Promise(res => {
    const m = $('confirm');
    $('cfTitle').textContent = title; $('cfText').textContent = text; $('cfOk').textContent = okLabel;
    m.hidden = false;
    const done = v => { m.hidden = true; $('cfOk').onclick = $('cfNo').onclick = null; res(v); };
    $('cfOk').onclick = () => done(true);
    $('cfNo').onclick = () => done(false);
  });
}
