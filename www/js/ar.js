// Bridge to the native ARCore layer (Android app only). The app calls window.PS_AR.* with:
//   status('ok'|'install'|'denied'|'error'|'unsupported'), frame({tr, v, p, pl}), faces([[x,y,w,h], ...])
// v = view matrix, p = projection matrix (column-major), pl = planes {id, t:'f'|'w', m:pose matrix, x, z},
// im = printed markers ARCore is tracking {n:'portal-A'|..|'anchor', m:pose matrix}.

export const AR = { active: false, tracking: false, view: null, proj: null, planes: [], planesVer: 0, faces: [], onFaces: null, images: {}, imagesVer: 0 };
let pending = null;

window.PS_AR = {
  status(s) { if (pending) { const p = pending; pending = null; p(s); } },
  frame(d) {
    if (!AR.active) return;
    AR.tracking = !!d.tr; AR.view = d.v; AR.proj = d.p;
    if (d.pl) { AR.planes = d.pl; AR.planesVer++; }
    if (d.im && d.im.length) { d.im.forEach(i => { AR.images[i.n] = i.m; }); AR.imagesVer++; }
  },
  faces(list) { if (!AR.active) return; AR.faces = list || []; if (AR.onFaces) AR.onFaces(AR.faces); },
};

export function arSupported() {
  try { return !!(window.PSAndroid && window.PSAndroid.arStatus && window.PSAndroid.arStatus() === 'supported'); }
  catch (e) { return false; }
}

// Resolves with the status word. Gives up after 15 s (e.g. the install screen stayed open).
export function arStart() {
  return new Promise(res => {
    pending = s => { AR.active = s === 'ok'; res(s); };
    setTimeout(() => { if (pending) { pending = null; res('timeout'); } }, 15000);
    try { window.PSAndroid.arStart(); } catch (e) { pending = null; res('error'); }
  });
}

export function arStop() {
  if (!AR.active) return;
  AR.active = false; AR.tracking = false; AR.view = null; AR.planes = []; AR.planesVer++; AR.faces = []; AR.images = {}; AR.imagesVer++;
  try { window.PSAndroid.arStop(); } catch (e) { /* ignore */ }
}
