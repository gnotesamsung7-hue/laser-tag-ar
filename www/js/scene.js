// One WebGL renderer shared by the menu (infinite grid + hologram) and the game.
import * as THREE from '../vendor/three.module.min.js';
import { buildBot } from './models.js';
export { THREE };

export const isPhone = matchMedia('(pointer: coarse)').matches;
export const S = { renderer: null, view: null, hidden: false, fx: 'full', dark: true, hue: 22, glow: 0.7 };
const views = new Set();
let last = performance.now(), acc = 0, cleared = false;

export function accentColor(hue, light = 0.56) { return new THREE.Color().setHSL(hue / 360, 1, light); }

export function initRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  r.setClearColor(0x000000, 0);
  S.renderer = r;
  resize();
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { S.hidden = document.hidden; last = performance.now(); });
  requestAnimationFrame(loop);
}
function resize() {
  const w = innerWidth, h = innerHeight;
  S.renderer.setSize(w, h, false);
  views.forEach(v => v.resize(w, h));
}
export function registerView(v) { views.add(v); v.resize(innerWidth, innerHeight); }
export function setView(v) { S.view = v; acc = 0; cleared = false; }

function loop(now) {
  requestAnimationFrame(loop);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (S.hidden) return;
  const v = S.view;
  if (!v) { if (!cleared) { S.renderer.clear(); cleared = true; } return; }
  cleared = false;
  const cap = v.fpsCap ? v.fpsCap() : 0;
  if (cap) { acc += dt; if (acc < 1 / cap - 0.002) return; dt = Math.min(0.1, acc); acc = 0; }
  v.update(dt, now / 1000);
  S.renderer.render(v.scene, v.camera);
}

// ---------- shared shaders ----------
export function gridMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color() }, uOff: { value: 0 }, uFog: { value: 0.03 }, uAlpha: { value: 0.6 }, uCam: { value: new THREE.Vector3() }, uCell: { value: 2 } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uColor; uniform float uOff, uFog, uAlpha, uCell; uniform vec3 uCam; varying vec3 vW;
      void main(){
        vec2 p = vec2(vW.x, vW.z + uOff) / uCell;
        vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        float d = length(vW.xz - uCam.xz);
        float fog = exp(-d * uFog);
        gl_FragColor = vec4(uColor, line * fog * uAlpha);
      }`,
  });
}

// ---------- menu view ----------
export function createMenuView() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
  const camBase = new THREE.Vector3(0, 2.4, 9);
  const lookAt = new THREE.Vector3(0, 1.6, -10);

  // Infinite grid floor: lines come from fract(), the offset wraps by one cell, so there is no seam.
  const gridMat = gridMaterial();
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), gridMat);
  grid.rotation.x = -Math.PI / 2;
  scene.add(grid);

  // Horizon glow band.
  const horizonMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0.5 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main(){ float a = pow(1.0 - abs(vUv.y - 0.35) * 2.0, 3.0); gl_FragColor = vec4(uColor, max(a,0.0) * uAlpha); }',
  });
  const horizon = new THREE.Mesh(new THREE.PlaneGeometry(700, 60), horizonMat);
  horizon.position.set(0, 8, -150);
  scene.add(horizon);

  // Particles in 3 depth layers; z wraps in the shader and fades at both ends, so the loop never pops.
  const layers = [];
  [[260, 0.6, 2.0], [180, 1.2, 3.2], [90, 2.2, 4.6]].forEach(([n, speed, size]) => {
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 60; pos[i * 3 + 1] = Math.random() * 16 + 0.3; pos[i * 3 + 2] = Math.random() * 90; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uSpeed: { value: speed }, uSize: { value: size }, uColor: { value: new THREE.Color() }, uAlpha: { value: 0.8 } },
      vertexShader: `uniform float uT, uSpeed, uSize; varying float vA;
        void main(){ vec3 p = position; float z = mod(p.z + uT * uSpeed, 90.0); p.z = z - 80.0;
          vA = smoothstep(0.0, 18.0, z) * (1.0 - smoothstep(76.0, 90.0, z));
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = uSize * (30.0 / -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if(d > 0.5) discard; gl_FragColor = vec4(uColor, (1.0 - d * 2.0) * vA * uAlpha); }',
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts); layers.push(mat);
  });

  // Hologram of the Colossus with scanlines, flicker and a light-cone base.
  const holoLine = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const holoBody = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color() }, uT: { value: 0 }, uAlpha: { value: 0.16 } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 uColor; uniform float uT, uAlpha; varying vec3 vW; void main(){ float s = 0.55 + 0.45 * step(0.5, fract(vW.y * 14.0 - uT * 1.5)); gl_FragColor = vec4(uColor, uAlpha * s); }',
  });
  const holoEye = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending });
  const holo = new THREE.Group();
  const model = new THREE.Group();
  model.add(buildBot('colossus', { line: holoLine, body: holoBody, eye: holoEye }));
  holo.add(model);
  const coneMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0.16 } },
    vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying float vY; void main(){ gl_FragColor = vec4(uColor, (1.0 - vY) * uAlpha); }',
  });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.14, 1.05, 32, 1, true), coneMat);
  cone.position.y = 0.52;
  holo.add(cone);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.46, 48), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.005;
  holo.add(ring);
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.51, 48), ringMat);
  ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.005;
  holo.add(ring2);
  scene.add(holo);

  const st = { rotY: 0.6, zoom: 1, rect: null, holoOn: true, parX: 0, parY: 0, px: 0, py: 0, t: 0, flick: 1 };

  function placeHolo() {
    // Fit the hologram inside the empty #holoZone area of the title screen.
    const r = st.rect, w = innerWidth, h = innerHeight;
    camera.position.copy(camBase); camera.lookAt(lookAt); camera.updateMatrixWorld();
    if (!r || r.height < 10) { holo.visible = false; return; }
    const z = 0;
    const ndcY = 1 - ((r.top + r.height / 2) / h) * 2;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, ndcY), camera);
    const t = (z - ray.ray.origin.z) / ray.ray.direction.z;
    const center = ray.ray.origin.clone().addScaledVector(ray.ray.direction, t);
    const dist = camera.position.distanceTo(center);
    const visH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const size = Math.max(0.6, (r.height / h) * visH * 0.8) * st.zoom;
    holo.scale.setScalar(size);
    holo.position.set(0, center.y - size * 0.44, z);
    holo.visible = st.holoOn && S.fx !== 'off';
  }

  const view = {
    scene, camera,
    fpsCap() { return S.fx === 'lite' ? 15 : (isPhone ? 30 : 60); },
    resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix(); placeHolo(); },
    update(dt) {
      const full = S.fx === 'full';
      if (!st.frozen) st.t += dt * (full ? 1 : 0.08);
      gridMat.uniforms.uOff.value = (st.t * 1.6) % 2; // wraps by exactly one cell
      layers.forEach(m => { m.uniforms.uT.value = st.t; });
      st.px += (st.parX - st.px) * Math.min(1, dt * 3);
      st.py += (st.parY - st.py) * Math.min(1, dt * 3);
      camera.position.set(camBase.x + st.px * 0.35, camBase.y + st.py * 0.2, camBase.z);
      camera.lookAt(lookAt);
      gridMat.uniforms.uCam.value.copy(camera.position);
      if (full) st.rotY += dt * 0.35;
      model.rotation.y = st.rotY;
      holoBody.uniforms.uT.value = st.t;
      const fl = full ? (0.82 + Math.random() * 0.12 + (Math.random() < 0.015 ? -0.35 : 0)) : 0.9;
      holoLine.opacity = fl;
      ring.rotation.z += dt * (full ? 0.5 : 0);
      ring2.rotation.z -= dt * (full ? 0.3 : 0);
    },
    setRect(rect) { st.rect = rect; placeHolo(); },
    // Test hooks: freeze time, jump to a moment, hide particles and hologram (used to prove the loop has no seam).
    testFreeze(t, bare) { st.frozen = t != null; if (t != null) st.t = t; scene.children.forEach(o => { if (o.isPoints || o === holo) o.visible = !bare; }); if (!bare) placeHolo(); },
    setHolo(on) { st.holoOn = on; placeHolo(); },
    // Swap in the Blender model, drawn as a hologram: scanline fill + glowing edges.
    useModel(src) {
      model.clear();
      const m = src.clone(true);
      const lines = [];
      m.traverse(o => {
        if (!o.isMesh) return;
        const glow = /^(Neon|Eye)$/.test(o.material.name);
        o.material = glow ? holoEye : holoBody;
        if (!glow) lines.push(o);
      });
      lines.forEach(o => o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 35), holoLine)));
      model.add(m);
    },
    drag(dx) { st.rotY += dx * 0.012; },
    zoom(f) { st.zoom = Math.min(1.5, Math.max(0.6, st.zoom * f)); placeHolo(); },
    parallax(x, y) { st.parX = Math.max(-1, Math.min(1, x)); st.parY = Math.max(-1, Math.min(1, y)); },
    theme() {
      const acc = accentColor(S.hue, S.dark ? 0.56 : 0.45);
      gridMat.uniforms.uColor.value.copy(acc);
      gridMat.uniforms.uAlpha.value = (S.dark ? 0.55 : 0.4) * (0.5 + S.glow * 0.5);
      horizonMat.uniforms.uColor.value.copy(accentColor(S.hue, S.dark ? 0.5 : 0.62));
      horizonMat.uniforms.uAlpha.value = S.dark ? 0.35 + S.glow * 0.3 : 0.25;
      layers.forEach(m => { m.uniforms.uColor.value.copy(acc); m.uniforms.uAlpha.value = S.dark ? 0.8 : 0.5; });
      const hc = accentColor(S.hue, S.dark ? 0.6 : 0.42);
      holoLine.color.copy(hc); holoEye.color.copy(hc);
      holoBody.uniforms.uColor.value.copy(hc);
      holoBody.uniforms.uAlpha.value = S.dark ? 0.16 : 0.22;
      coneMat.uniforms.uColor.value.copy(hc);
      ringMat.color.copy(hc);
      // Additive blending vanishes on a light sky; use normal blending there.
      const blend = S.dark ? THREE.AdditiveBlending : THREE.NormalBlending;
      [holoLine, holoBody, holoEye, coneMat, ringMat, horizonMat].forEach(m => { m.blending = blend; m.needsUpdate = true; });
      layers.forEach(m => { m.blending = blend; m.needsUpdate = true; });
      placeHolo();
    },
  };
  registerView(view);
  return view;
}
