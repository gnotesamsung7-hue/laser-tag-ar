// Procedural neon bot models. Every model is built 1 unit tall, facing +Z,
// and scaled to its real size (Mite 6 cm … Colossus 16 m).
import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const edgeCache = new WeakMap();
function edges(g) {
  let e = edgeCache.get(g);
  if (!e) { e = new THREE.EdgesGeometry(g, 25); edgeCache.set(g, e); }
  return e;
}
function box(w, h, d, pivotTop = false) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (pivotTop) g.translate(0, -h / 2, 0);
  return g;
}
function add(parent, geo, m, x, y, z, name) {
  const mesh = new THREE.Mesh(geo, m.body);
  mesh.position.set(x, y, z);
  if (name) mesh.name = name;
  mesh.add(new THREE.LineSegments(edges(geo), m.line));
  parent.add(mesh);
  return mesh;
}
function glow(parent, geo, m, x, y, z, name = 'eye') {
  const mesh = new THREE.Mesh(geo, m.eye);
  mesh.position.set(x, y, z);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

export function makeMats(lineColor, bodyColor, eyeColor) {
  return {
    line: new THREE.LineBasicMaterial({ color: lineColor, transparent: true, opacity: 0.95 }),
    body: new THREE.MeshBasicMaterial({ color: bodyColor, transparent: true, opacity: 0.8 }),
    eye: new THREE.MeshBasicMaterial({ color: eyeColor }),
  };
}

const Y = new THREE.Vector3(0, 1, 0);

export function buildBot(type, m) {
  const g = new THREE.Group();
  switch (type) {
    case 'mite': {
      const core = add(g, new THREE.IcosahedronGeometry(0.3, 0), m, 0, 0.5, 0, 'spin');
      const spike = new THREE.ConeGeometry(0.06, 0.28, 4);
      [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach(d => {
        const s = add(core, spike, m, d[0] * 0.38, d[1] * 0.38, d[2] * 0.38);
        s.quaternion.setFromUnitVectors(Y, new THREE.Vector3(...d));
      });
      glow(g, new THREE.SphereGeometry(0.11, 8, 6), m, 0, 0.5, 0.3);
      break;
    }
    case 'wasp': {
      add(g, box(0.5, 0.16, 0.34), m, 0, 0.5, 0);
      add(g, box(0.08, 0.08, 0.3), m, 0, 0.5, -0.3);
      add(g, box(0.9, 0.04, 0.06), m, 0, 0.58, 0);
      const ring = new THREE.TorusGeometry(0.17, 0.015, 4, 16);
      [-0.45, 0.45].forEach(x => { const r = add(g, ring, m, x, 0.62, 0, 'rotor'); r.rotation.x = Math.PI / 2; });
      add(g, box(0.04, 0.04, 0.18), m, 0, 0.4, 0.2);
      glow(g, box(0.22, 0.05, 0.02), m, 0, 0.5, 0.18);
      break;
    }
    case 'hound': {
      add(g, box(0.36, 0.32, 0.9), m, 0, 0.6, 0);
      add(g, box(0.3, 0.26, 0.34), m, 0, 0.78, 0.55);
      add(g, box(0.22, 0.08, 0.28), m, 0, 0.62, 0.6);
      const tail = add(g, box(0.05, 0.05, 0.35), m, 0, 0.72, -0.58); tail.rotation.x = 0.5;
      const leg = box(0.09, 0.5, 0.09, true);
      [[-0.14, 0.32], [0.14, 0.32], [-0.14, -0.3], [0.14, -0.3]].forEach((p, i) => add(g, leg, m, p[0], 0.5, p[1], 'leg' + i));
      glow(g, box(0.2, 0.05, 0.02), m, 0, 0.83, 0.725);
      break;
    }
    case 'trooper': {
      const leg = box(0.13, 0.46, 0.13, true);
      add(g, leg, m, -0.1, 0.48, 0, 'leg0'); add(g, leg, m, 0.1, 0.48, 0, 'leg1');
      add(g, box(0.3, 0.1, 0.18), m, 0, 0.5, 0);
      add(g, box(0.42, 0.32, 0.24), m, 0, 0.72, 0);
      add(g, box(0.28, 0.24, 0.1), m, 0, 0.74, -0.17);
      add(g, box(0.2, 0.17, 0.19), m, 0, 0.96, 0);
      const arm = box(0.09, 0.38, 0.09, true);
      add(g, arm, m, -0.27, 0.86, 0, 'arm0');
      const a1 = add(g, arm, m, 0.27, 0.86, 0, 'arm1');
      add(a1, box(0.07, 0.07, 0.32), m, 0, -0.32, 0.12);
      glow(g, box(0.16, 0.04, 0.02), m, 0, 0.97, 0.1);
      break;
    }
    case 'brute': {
      const leg = box(0.2, 0.36, 0.2, true);
      add(g, leg, m, -0.2, 0.38, 0, 'leg0'); add(g, leg, m, 0.2, 0.38, 0, 'leg1');
      add(g, box(0.5, 0.12, 0.3), m, 0, 0.4, 0);
      add(g, box(0.85, 0.42, 0.5), m, 0, 0.66, 0);
      add(g, box(0.22, 0.15, 0.22), m, 0, 0.92, 0.08);
      const arm = box(0.2, 0.5, 0.2, true);
      [-0.55, 0.55].forEach((x, i) => {
        const a = add(g, arm, m, x, 0.84, 0, 'arm' + i);
        add(a, box(0.26, 0.18, 0.26), m, 0, -0.55, 0);
      });
      const can = box(0.14, 0.14, 0.42);
      add(g, can, m, -0.32, 0.94, 0.05); add(g, can, m, 0.32, 0.94, 0.05);
      glow(g, box(0.18, 0.04, 0.02), m, 0, 0.93, 0.195);
      break;
    }
    case 'colossus': {
      const thigh = box(0.12, 0.25, 0.13, true), shin = box(0.1, 0.24, 0.11, true), foot = box(0.16, 0.03, 0.24);
      [-0.13, 0.13].forEach((x, i) => {
        const t = add(g, thigh, m, x, 0.52, 0, 'leg' + i);
        const s = add(t, shin, m, 0, -0.25, 0);
        add(s, foot, m, 0, -0.24, 0.04);
      });
      add(g, box(0.36, 0.08, 0.2), m, 0, 0.53, 0);
      add(g, box(0.44, 0.3, 0.28), m, 0, 0.71, 0);
      // Five floor bands: the giant reads as a 5-story building.
      const band = box(0.47, 0.01, 0.31);
      for (let i = 0; i < 5; i++) add(g, band, m, 0, 0.59 + i * 0.06, 0);
      add(g, box(0.18, 0.1, 0.16), m, 0, 0.92, 0);
      const arm = box(0.1, 0.26, 0.1, true);
      [-0.28, 0.28].forEach((x, i) => {
        const a = add(g, arm, m, x, 0.84, 0, 'arm' + i);
        add(a, box(0.08, 0.08, 0.3), m, 0, -0.28, 0.1);
      });
      const plate = box(0.16, 0.06, 0.18);
      add(g, plate, m, -0.28, 0.875, 0); add(g, plate, m, 0.28, 0.875, 0);
      add(g, new THREE.CylinderGeometry(0.006, 0.006, 0.08, 4), m, 0.06, 1.0, 0);
      glow(g, new THREE.SphereGeometry(0.014, 6, 4), m, 0.06, 1.045, 0, 'beacon');
      glow(g, box(0.15, 0.03, 0.02), m, 0, 0.925, 0.085);
      break;
    }
  }
  g.userData.type = type;
  return g;
}

// Hit spheres [x, y, z, r] in model units, and the lock-on center height.
export const HIT = {
  mite:     { s: [[0, 0.5, 0, 0.55]], cy: 0.5 },
  wasp:     { s: [[0, 0.52, 0, 0.45]], cy: 0.5 },
  hound:    { s: [[0, 0.6, 0.25, 0.32], [0, 0.6, -0.22, 0.32], [0, 0.78, 0.55, 0.2]], cy: 0.62 },
  trooper:  { s: [[0, 0.25, 0, 0.17], [0, 0.62, 0, 0.24], [0, 0.93, 0, 0.14]], cy: 0.7 },
  brute:    { s: [[0, 0.22, 0, 0.26], [0, 0.62, 0, 0.45], [0, 0.92, 0, 0.17]], cy: 0.66 },
  colossus: { s: [[0, 0.14, 0, 0.16], [0, 0.38, 0, 0.17], [0, 0.6, 0, 0.23], [0, 0.78, 0, 0.23], [0, 0.93, 0, 0.11]], cy: 0.72 },
};

// Blender-made models (tools/make_models.py). Missing or broken files fall back to buildBot().
export const GLB = {};
export function loadModels() {
  const loader = new GLTFLoader();
  const names = ['mite', 'wasp', 'hound', 'trooper', 'brute', 'colossus', 'drone', 'rift'];
  return Promise.all(names.map(n => loader.loadAsync(new URL(`../models/${n}.glb`, import.meta.url).href)
    .then(gl => { GLB[n] = gl.scene; })
    .catch(() => { /* keep the block-shape fallback */ })));
}
