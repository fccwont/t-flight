// C-17A flight deck: our own parts / edits on the FlightGear deck shell (c17fgdeck.js), after the reference photos
// (_dbg/c17ref): the FG shell is coarse, so
//   - window posts: the FG posts are slimmed into their axis (no holes) and covered by our bevelled, correctly
//     proportioned posts (light grey paint like the sidewalls)
//   - overhead: the FG overhead console strip (hung low into the windscreen view) is removed; our headliner plate
//     follows the roof slope from the centre post top aft, the overhead panel is mounted flush on it
//   - crew seats: the FG seats are removed; ours are sculpted (bulged cushions, side bolsters), blue-grey sheepskin
//     covers on the pan / back, grey leather headrest with wings, black frame, armrests, floor rails
//   - shell split by surface: glareshield top -> grey crinkle finish, floor -> dark rubber mat, rest -> sidewall paint
//   - sidewall trim panels (screwed, rounded) under the side windows, placed on the shell by ray casts
// All coordinates in the FG pit frame (X right, Y up, Z aft; eye at -0.5, 1.66, 2.48).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { panelTextures, panelMaterial, panelMesh } from './cockpitParts.js';
import { microSurface } from '../aircraft/pitLook.js';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// roof line over the pilots (FG shell, measured): y = 2.0 at z 2.0, rising 0.37 per metre aft
export const ROOF = { y0: 2.0, z0: 2.0, k: 0.37 };
export const roofY = (z) => ROOF.y0 + (z - ROOF.z0) * ROOF.k;
// window post axes (left side; mirrored), FG shell measured: [bottom], [top]
const POSTS = [
  [[-0.725, 1.585, 1.84], [-0.55, 1.915, 2.01]],
  [[-1.045, 1.46, 2.36], [-0.865, 1.93, 2.41]],
  [[-1.395, 1.46, 3.1], [-1.165, 1.96, 3.05]],
];
const CPOST = [[0, 1.575, 1.53], [0, 1.89, 1.8]];
// the bottom end run 7 cm down into the sill: the FG web where post and sill meet is pulled in under our post too
const lower = ([a, b], e = 0.07) => { const d = a.map((v, i) => v - b[i]), l = Math.hypot(...d); return [a.map((v, i) => v + (d[i] / l) * e), b]; };
export const postAxes = () => [...POSTS, ...POSTS.map(([a, b]) => [[-a[0], a[1], a[2]], [-b[0], b[1], b[2]]])].map((p) => lower(p)).concat([CPOST]);

// connected components of an indexed / non-indexed geometry (vertices welded by position): per-triangle label + boxes
function components(g) {
  const pos = g.attributes.position, idx = g.index, nT = (idx ? idx.count : pos.count) / 3;
  const vi = (t, k) => (idx ? idx.getX(3 * t + k) : 3 * t + k);
  const key = new Map(), rep = new Int32Array(pos.count);
  for (let v = 0; v < pos.count; v++) {
    const k = `${Math.round(pos.getX(v) * 2000)},${Math.round(pos.getY(v) * 2000)},${Math.round(pos.getZ(v) * 2000)}`;
    let r = key.get(k); if (r === undefined) key.set(k, (r = v)); rep[v] = r;
  }
  const par = new Int32Array(pos.count).map((_, i) => i);
  const f = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (let t = 0; t < nT; t++) { const a = f(rep[vi(t, 0)]), b = f(rep[vi(t, 1)]), c = f(rep[vi(t, 2)]); par[b] = a; par[f(c)] = a; }
  const lab = new Int32Array(nT), box = new Map();
  for (let t = 0; t < nT; t++) {
    const r = f(rep[vi(t, 0)]); lab[t] = r;
    let b = box.get(r); if (!b) box.set(r, (b = new THREE.Box3()));
    for (let k = 0; k < 3; k++) b.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, vi(t, k)));
  }
  return { lab, box, nT, vi };
}

// drop the connected pieces whose bounding box lies inside one of the boxes [x0, y0, z0, x1, y1, z1]
export function cutPieces(g, boxes) {
  const { lab, box, nT, vi } = components(g);
  const inside = (b) => boxes.some((q) => b.min.x >= q[0] && b.min.y >= q[1] && b.min.z >= q[2] && b.max.x <= q[3] && b.max.y <= q[4] && b.max.z <= q[5]);
  const drop = new Set([...box].filter(([, b]) => inside(b)).map(([r]) => r));
  const keep = [];
  for (let t = 0; t < nT; t++) if (!drop.has(lab[t])) keep.push(vi(t, 0), vi(t, 1), vi(t, 2));
  g.setIndex(keep);
  return drop.size;
}

// pull the FG window posts in toward their axis (they stay closed; ours cover them)
export function slimPosts(g, axes, R = 0.085, k = 0.68) {
  const pos = g.attributes.position, p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), ab = new THREE.Vector3(), c = new THREE.Vector3();
  for (let v = 0; v < pos.count; v++) {
    p.fromBufferAttribute(pos, v);
    for (const [A, B] of axes) {
      a.set(...A); b.set(...B); ab.subVectors(b, a);
      const t = p.clone().sub(a).dot(ab) / ab.lengthSq();
      if (t < 0 || t > 1) continue;
      c.copy(a).addScaledVector(ab, t);
      const d = p.distanceTo(c);
      if (d > R) continue;
      const w = sstep(0, 0.16, t) * sstep(1, 0.84, t) * (1 - sstep(R * 0.68, R, d));
      if (w <= 0) continue;
      p.sub(c).multiplyScalar(1 - k * w).add(c);
      pos.setXYZ(v, p.x, p.y, p.z);
      break;
    }
  }
  pos.needsUpdate = true;
}

// split the shell mesh by surface class (centroid / face normal): glareshield top, floor, the rest
export function splitShell(mesh, mats) {
  const g = mesh.geometry, pos = g.attributes.position, idx = g.index;
  const n = idx ? idx.count : pos.count, L = { wall: [], glare: [], floor: [] };
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), M = new THREE.Vector3();
  for (let t = 0; t < n; t += 3) {
    const ia = idx ? idx.getX(t) : t, ib = idx ? idx.getX(t + 1) : t + 1, ic = idx ? idx.getX(t + 2) : t + 2;
    A.fromBufferAttribute(pos, ia); B.fromBufferAttribute(pos, ib); C.fromBufferAttribute(pos, ic);
    N.subVectors(B, A).cross(C.clone().sub(A)).normalize();
    M.copy(A).add(B).add(C).multiplyScalar(1 / 3);
    const up = Math.abs(N.y);
    let cl = 'wall';
    if (M.y < 0.42 && up > 0.7) cl = 'floor';
    else if (M.y > 1.25 && M.y < 1.66 && M.z < 2.45 && Math.abs(M.x) < 1.25 && up > 0.6) cl = 'glare';
    L[cl].push(ia, ib, ic);
  }
  g.setIndex(L.wall);
  const out = [];
  for (const k of ['glare', 'floor']) {
    if (!L[k].length) continue;
    const gg = new THREE.BufferGeometry();
    for (const [nm, at] of Object.entries(g.attributes)) gg.setAttribute(nm, at);
    gg.setIndex(L[k]);
    const me = new THREE.Mesh(gg, mats[k]);
    me.name = 'c17-shell-' + k;
    me.position.copy(mesh.position); me.quaternion.copy(mesh.quaternion); me.scale.copy(mesh.scale);
    me.receiveShadow = true;
    mesh.parent.add(me);
    out.push(me);
  }
  return out;
}

// ---- materials
let MT = null;
export function partMats() {
  if (MT) return MT;
  const std = (o) => { const m = new THREE.MeshStandardMaterial(o); m.envMapIntensity = 0.5; return m; };
  MT = {
    // sidewall / post paint: light-medium grey (reference photos), satin
    paint: std({ color: 0x9ea3a6, roughness: 0.62, metalness: 0, name: 'c17-paint' }),
    glare: std({ color: 0x84898c, roughness: 0.9, metalness: 0, name: 'c17-glare' }),
    floor: std({ color: 0x2a2c2e, roughness: 0.95, metalness: 0, name: 'c17-floor' }),
    trim: null,
    frame: std({ color: 0x232527, roughness: 0.5, metalness: 0.25, name: 'c17-seatframe' }),
    leather: std({ color: 0x5a5e61, roughness: 0.52, metalness: 0, name: 'c17-leather' }),
    fleece: new THREE.MeshPhysicalMaterial({ map: fleeceTex(), color: 0xffffff, roughness: 1, metalness: 0, sheen: 1, sheenColor: new THREE.Color(0xb4c3d8), sheenRoughness: 0.75, name: 'c17-fleece' }),
    rail: std({ color: 0x8c9196, roughness: 0.35, metalness: 0.85, name: 'c17-rail' }),
    glareTop: std({ color: 0x7b8083, roughness: 0.92, metalness: 0, name: 'c17-glaretop' }),
  };
  microSurface(MT.glareTop, 0.2, 3.2, 1.3);
  MT.fleece.envMapIntensity = 0.35;
  microSurface(MT.paint, 0.16, 0.6);
  microSurface(MT.glare, 0.2, 3.2, 1.3); // crinkle (wrinkle) finish
  microSurface(MT.floor, 0.1, 3, 2);
  microSurface(MT.frame, 0.25, 0.3);
  microSurface(MT.leather, 0.2, 2.5, 2.2); // leather grain
  microSurface(MT.fleece, 0.08, 5, 1.7); // sheepskin tufts
  return MT;
}

// sheepskin cover: blue-grey, curly tufts
function fleeceTex() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#6a7b94'; g.fillRect(0, 0, 512, 512);
  let s = 77; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9000; i++) {
    const x = r() * 512, y = r() * 512, l = 3 + r() * 7, a = r() * 6.28, v = r();
    const col = v < 0.45 ? `rgba(${70 + r() * 20},${84 + r() * 20},${104 + r() * 22},0.55)` : `rgba(${128 + r() * 40},${142 + r() * 40},${166 + r() * 36},0.4)`;
    g.strokeStyle = col; g.lineWidth = 1.2 + r() * 1.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + 1) * l, y + Math.sin(a + 1) * l, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5, 1.5); t.anisotropy = 8;
  return t;
}

// rounded box with the +z face bulged out (cushions): w x h x d, bulge b
function cushion(w, h, d, r, b, mat, seg = 5) {
  const g = new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    if (z <= -d * 0.2) continue;
    const fx = 1 - (2 * p.getX(i) / w) ** 2, fy = 1 - (2 * p.getY(i) / h) ** 2;
    p.setZ(i, z + b * Math.max(0, fx) * Math.max(0, fy) * ((z + d * 0.2) / (d * 0.7)));
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// one crew seat (pit frame group at the seat reference: centre line x, floor y 0.34, z of the pan centre)
export function crewSeat() {
  const M = partMats(), S = new THREE.Group();
  const add = (o, x, y, z, rx = 0, ry = 0, rz = 0) => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; o.receiveShadow = true; S.add(o); return o; };
  const box = (w, h, d, r, m) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)), m);
  // floor rails + base
  for (const sx of [-0.17, 0.17]) add(box(0.04, 0.025, 0.78, 0.006, M.rail), sx, 0.01, 0.05);
  add(box(0.36, 0.05, 0.5, 0.01, M.frame), 0, 0.045, 0.06);
  add(box(0.24, 0.34, 0.3, 0.03, M.frame), 0, 0.23, 0.08);
  add(box(0.5, 0.06, 0.5, 0.015, M.frame), 0, 0.42, 0.02);
  // seat pan cushion (bulges up), thigh bolsters
  add(cushion(0.47, 0.5, 0.1, 0.04, 0.03, M.fleece), 0, 0.5, 0.0, -Math.PI / 2);
  // back: shell, cushion (bulges forward = -z), side bolsters, headrest with wings
  const back = new THREE.Group(); back.position.set(0, 0.48, 0.26); back.rotation.x = 0.18; S.add(back);
  const bk = (o, x, y, z, rx = 0, ry = 0) => { o.position.set(x, y, z); o.rotation.set(rx, ry, 0); o.castShadow = true; o.receiveShadow = true; back.add(o); return o; };
  bk(box(0.5, 0.78, 0.07, 0.025, M.frame), 0, 0.4, 0.05);
  bk(cushion(0.42, 0.66, 0.1, 0.04, 0.035, M.fleece), 0, 0.38, -0.02, 0, Math.PI);
  for (const sx of [-1, 1]) bk(cushion(0.075, 0.6, 0.13, 0.03, 0.015, M.fleece), sx * 0.235, 0.36, -0.04, 0, Math.PI + sx * 0.32);
  bk(cushion(0.34, 0.2, 0.11, 0.04, 0.02, M.leather), 0, 0.9, -0.0, 0, Math.PI);
  for (const sx of [-1, 1]) bk(cushion(0.08, 0.2, 0.1, 0.03, 0.01, M.leather), sx * 0.19, 0.9, -0.035, 0, Math.PI + sx * 0.5);
  bk(box(0.3, 0.05, 0.05, 0.015, M.frame), 0, 0.77, 0.03);
  // armrests (stowed down) on pivots at the back
  for (const sx of [-1, 1]) {
    add(box(0.055, 0.06, 0.34, 0.02, M.leather), sx * 0.285, 0.66, 0.02);
    add(box(0.035, 0.2, 0.04, 0.01, M.frame), sx * 0.285, 0.55, 0.17);
  }
  // seat-adjust handles
  add(box(0.02, 0.02, 0.12, 0.008, M.frame), 0.255, 0.4, -0.18);
  return S;
}

// bevelled window post between two points (pit frame), its thin side toward the eye
export function postMesh(A, B, eye, w = 0.058, d = 0.072) {
  const M = partMats();
  if (Math.abs(A[0]) > 0.1) A = A.map((v, i) => v + (v - B[i]) * 0.45); // down through the liner's sill
  const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B), ax = b.clone().sub(a), L = ax.length() + 0.08;
  ax.normalize();
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const view = mid.clone().sub(eye); view.addScaledVector(ax, -view.dot(ax)).normalize(); // depth along the line of sight
  const side = new THREE.Vector3().crossVectors(ax, view).normalize();
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, L, d, 4, 0.016), M.paint);
  m.matrix.makeBasis(side, ax, view).setPosition(mid);
  m.matrix.decompose(m.position, m.quaternion, m.scale);
  m.castShadow = true; m.receiveShadow = true;
  m.name = 'c17-post';
  return m;
}

// headliner plate on the roof line over the centre (covers the removed FG overhead strip), x +-0.36, z 1.84 .. 2.96
export function headliner() {
  const M = partMats(), a = Math.atan(ROOF.k), L = 1.2, z = 2.4;
  const m = new THREE.Mesh(new RoundedBoxGeometry(0.74, 0.024, L, 3, 0.01), M.paint);
  m.position.set(0, roofY(z) - 0.008, z);
  m.rotation.x = -a;
  m.receiveShadow = true; m.castShadow = true; m.name = 'c17-headliner';
  // side valances (the console edge rails) so the panel sits in a frame
  const G = new THREE.Group(); G.add(m);
  for (const sx of [-1, 1]) {
    const v = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.06, L - 0.04, 3, 0.01), M.paint);
    v.position.set(sx * 0.345, roofY(z) - 0.035, z); v.rotation.x = -a; v.castShadow = true; v.receiveShadow = true; G.add(v);
  }
  return G;
}

// glareshield top (replaces the FG one: lumpy normals): crinkle-finish plate sloping down to the windscreen from the
// aft coaming lip over the AFCS panel, x +-0.67
export function glareTop() {
  const M = partMats(), G = new THREE.Group(), a = Math.atan2(0.22, 0.48), L = Math.hypot(0.22, 0.48) + 0.02;
  const p = new THREE.Mesh(new RoundedBoxGeometry(1.34, 0.024, L, 3, 0.01), M.glareTop);
  p.position.set(0, 1.5 - 0.012, 1.56); p.rotation.x = -a; G.add(p);
  const lip = new THREE.Mesh(new RoundedBoxGeometry(1.36, 0.04, 0.05, 4, 0.018), M.glareTop);
  lip.position.set(0, 1.607, 1.795); G.add(lip);
  G.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  G.name = 'c17-glaretop';
  return G;
}

// HUD units on the glareshield (replace the FG lumpy boxes): dark grey body with a sloped top and the combiner mount
export function hudUnit(sx) {
  const M = partMats(), G = new THREE.Group();
  if (!MT.hud) { MT.hud = new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.55, metalness: 0.2, name: 'c17-hudunit' }); MT.hud.envMapIntensity = 0.5; microSurface(MT.hud, 0.2, 0.4); }
  const body = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.1, 0.19, 4, 0.016), MT.hud);
  body.position.set(sx * 0.52, 1.535, 1.84); body.rotation.x = -0.12; G.add(body);
  const face = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.05, 0.012, 3, 0.004), M.frame);
  face.position.set(sx * 0.52, 1.53, 1.936); G.add(face);
  G.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return G;
}

// overhead panel placement (pit frame): flush under the headliner, front edge at z 2.0 (behind the windscreen header)
export function overheadPose(scale, Lpanel = 1.12, depth = 0.05) {
  const a = Math.atan(ROOF.k), half = (Lpanel * scale) / 2, zc = 2.02 + half * Math.cos(a);
  const t = (depth * scale) / 2 + 0.006;
  return { pos: new THREE.Vector3(0, roofY(zc) - 0.02 - t * Math.cos(a), zc + t * Math.sin(a)), rx: Math.PI / 2 - a };
}

// sidewall trim panel (screwed, rounded) for the rays' hit points
export function trimPanel(w, h) {
  const tx = panelTextures({ w, h, color: '#8b9093', screws: true, px: 600, wear: 0.15, border: true, shade: { top: 0.4, amount: 0.25 } });
  const m = panelMesh(w, h, 0.006, panelMaterial(tx), { r: 0.025, bevel: 0.002, sideMat: partMats().paint });
  m.receiveShadow = true;
  return m;
}

// ambient occlusion baked into vertex colours: the shell voxelised (4 cm), short hemisphere marches per vertex
// (sill / wall joins, under the glareshield, around the posts and consoles darken; the FG map has almost none)
export function bakeAO(g, strength = 0.55) {
  const pos = g.attributes.position, idx = g.index, nrm = g.attributes.normal;
  if (!nrm) g.computeVertexNormals();
  const N = g.attributes.normal;
  const c = 0.04, o = [-1.75, 0.2, 0.9], nx = 90, ny = 60, nz = 72, occ = new Uint8Array(nx * ny * nz);
  const cell = (x, y, z) => { const i = Math.floor((x - o[0]) / c), j = Math.floor((y - o[1]) / c), k = Math.floor((z - o[2]) / c); return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (k * ny + j) * nx + i; };
  const n = idx ? idx.count : pos.count, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let t = 0; t < n; t += 3) {
    A.fromBufferAttribute(pos, idx ? idx.getX(t) : t); B.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1); C.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2);
    const s = Math.max(1, Math.ceil(Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)) / (c * 0.5)));
    for (let a = 0; a <= s; a++) for (let b = 0; a + b <= s; b++) {
      const u = a / s, v = b / s, w = 1 - u - v;
      const q = cell(A.x * u + B.x * v + C.x * w, A.y * u + B.y * v + C.y * w, A.z * u + B.z * v + C.z * w);
      if (q >= 0) occ[q] = 1;
    }
  }
  // 14 fixed directions (cube faces + corners), only those in the normal's hemisphere
  const D = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) D.push([x / 1.732, y / 1.732, z / 1.732]);
  const col = new Float32Array(pos.count * 3);
  for (let v = 0; v < pos.count; v++) {
    const px = pos.getX(v), py = pos.getY(v), pz = pos.getZ(v), qx = N.getX(v), qy = N.getY(v), qz = N.getZ(v);
    let sum = 0, wsum = 0;
    for (const d of D) {
      const dn = d[0] * qx + d[1] * qy + d[2] * qz;
      if (dn < 0.2) continue;
      let hit = 0;
      for (let s = 2; s <= 14; s++) {
        const r = s * c * 0.75, q = cell(px + qx * c * 1.1 + d[0] * r, py + qy * c * 1.1 + d[1] * r, pz + qz * c * 1.1 + d[2] * r);
        if (q >= 0 && occ[q]) { hit = 1 - (s - 2) / 13; break; }
      }
      sum += hit * dn; wsum += dn;
    }
    const ao = 1 - strength * (wsum ? sum / wsum : 0);
    col[3 * v] = col[3 * v + 1] = col[3 * v + 2] = ao;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

// ---- sidewall liner (left side, mirrored): replaces the FG shell's crumpled sill / sidewall and its open lower front
// corner. Stations along z, measured on the FG shell: [z, sill x, sill y, x at y 1.0, x at the floor]
const LINER = [
  [1.28, 0.60, 1.40, 0.66, 0.95], [1.42, 0.66, 1.43, 0.73, 1.00], [1.6, 0.74, 1.45, 0.83, 1.06], [1.75, 0.80, 1.45, 0.90, 1.10], [1.9, 0.87, 1.435, 0.96, 1.14],
  [2.1, 0.97, 1.40, 1.07, 1.22], [2.32, 1.10, 1.35, 1.18, 1.31], [2.5, 1.20, 1.33, 1.27, 1.38], [2.8, 1.35, 1.32, 1.42, 1.50], [3.0, 1.43, 1.32, 1.50, 1.57], [3.3, 1.49, 1.32, 1.56, 1.62], [3.5, 1.50, 1.32, 1.56, 1.62],
];
const FLOOR_Y = 0.335;
function liner(z) {
  let i = 0; while (i < LINER.length - 2 && z > LINER[i + 1][0]) i++;
  const p = LINER[Math.max(0, i - 1)], a = LINER[i], b = LINER[i + 1], n = LINER[Math.min(LINER.length - 1, i + 2)], h = b[0] - a[0], t = Math.min(1, Math.max(0, (z - a[0]) / h)), t2 = t * t, t3 = t2 * t;
  return a.map((v, k) => { // cubic Hermite
    const m0 = ((b[k] - p[k]) / Math.max(1e-3, b[0] - p[0])) * h, m1 = ((n[k] - v) / Math.max(1e-3, n[0] - a[0])) * h;
    return (2 * t3 - 3 * t2 + 1) * v + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[k] + (t3 - t2) * m1;
  });
}
export function linerX(y, z) { // |x| of the wall
  const [, xs, ys, xm, xf] = liner(z);
  return y >= 1 ? xm + (xs - xm) * Math.min(1, (y - 1) / (ys - 1)) : xf + (xm - xf) * Math.max(0, (y - FLOOR_Y) / (1 - FLOOR_Y));
}
// drop the FG shell's sidewall / sill triangles the liner replaces (everything from 5 cm inboard of it outward)
export function cutSides(g) {
  const pos = g.attributes.position, idx = g.index, n = idx ? idx.count : pos.count, keep = [], c = [0, 0, 0];
  for (let t = 0; t < n; t += 3) {
    const v = [0, 1, 2].map((k) => (idx ? idx.getX(t + k) : t + k));
    for (let k = 0; k < 3; k++) c[k] = (pos.getComponent(v[0], k) + pos.getComponent(v[1], k) + pos.getComponent(v[2], k)) / 3;
    const [x, y, z] = [Math.abs(c[0]), c[1], c[2]];
    if (y > FLOOR_Y + 0.02 && z > (y < 1.15 ? 1.46 : 1.3) && z < 3.4 && ((y < 1.12 && x > linerX(y, z) - 0.05) || (y >= 1.12 && y < 1.6 && x > Math.max(0.62, liner(z)[1] - 0.2)))) continue;
    keep.push(...v);
  }
  g.setIndex(keep);
}
function sweep(prof, z0, z1, mat, step = 0.04) { // prof(z) -> [[x, y], ...]; left side at -x
  const n = Math.ceil((z1 - z0) / step), P = [], I = []; let m = 0;
  for (let i = 0; i <= n; i++) { const z = z0 + ((z1 - z0) * i) / n, p = prof(z); m = p.length; for (const [x, y] of p) P.push(-x, y, z); }
  for (let i = 0; i < n; i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + 1, c = a + m, d = c + 1; I.push(a, b, c, b, d, c); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
  g = toCreasedNormals(g, 0.6);
  // faces look at the cabin: flip where the winding came out the other way
  const nr = g.attributes.normal; let s = 0; for (let i = 0; i < nr.count; i++) s += nr.getX(i) + nr.getY(i);
  if (s < 0) { const q = g.attributes.position; for (let i = 0; i < q.count; i += 3) for (const at of [q, nr]) for (let k = 0; k < 3; k++) { const u = at.getComponent(i, k); at.setComponent(i, k, at.getComponent(i + 1, k)); at.setComponent(i + 1, k, u); } for (let i = 0; i < nr.array.length; i++) nr.array[i] *= -1; }
  const me = new THREE.Mesh(g, mat); me.castShadow = me.receiveShadow = true; return me;
}
export function sideLiner(sx) {
  const M = partMats(), G = new THREE.Group(); G.name = 'c17-liner';
  if (!MT.wall) {
    MT.wall = new THREE.MeshStandardMaterial({ color: 0x999fa2, roughness: 0.66, metalness: 0, name: 'c17-liner', side: THREE.DoubleSide });
    MT.sill = new THREE.MeshStandardMaterial({ color: 0x4a4e51, roughness: 0.8, metalness: 0, name: 'c17-sill', side: THREE.DoubleSide }); microSurface(MT.sill, 0.2, 3.2, 1.3);
    MT.rubber = new THREE.MeshStandardMaterial({ color: 0x17191a, roughness: 0.92, metalness: 0, name: 'c17-rubber', side: THREE.DoubleSide });
    for (const k of ['wall', 'sill', 'rubber']) MT[k].envMapIntensity = 0.5;
  }
  const L = new THREE.Group(); G.add(L);
  // sill cap with a rolled inner lip, window seal at its outer edge
  L.add(sweep((z) => { const [, x, y] = liner(z), a = []; a.push([x + 0.2, y + 0.012], [x + 0.03, y + 0.004]); for (let k = 0; k <= 8; k++) { const w = Math.PI / 2 + (k / 8) * Math.PI; a.push([x - 0.045 + Math.cos(w) * 0.022, y - 0.02 + Math.sin(w) * 0.022]); } a.push([x - 0.012, y - 0.045]); return a; }, 1.3, 3.48, MT.sill));
  L.add(sweep((z) => { const [, x, y] = liner(z); return [[x + 0.105, y + 0.004], [x + 0.1, y + 0.03], [x + 0.085, y + 0.034], [x + 0.075, y + 0.028], [x + 0.072, y + 0.002]]; }, 1.3, 3.48, MT.rubber));
  // defog duct: raised strip with a slot row
  L.add(sweep((z) => { const [, x, y] = liner(z); return [[x + 0.058, y], [x + 0.056, y + 0.013], [x + 0.022, y + 0.013], [x + 0.018, y]]; }, 1.95, 3.35, MT.sill));
  const slot = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 0.002, 0.045), MT.rubber, 22), D = new THREE.Object3D();
  const along = (z) => { const a = liner(z - 0.02), b = liner(z + 0.02); return Math.atan2(-(b[1] - a[1]), 0.04); }; // yaw of the wall line (left side)
  for (let i = 0; i < 22; i++) { const z = 2.0 + i * 0.06, [, x, y] = liner(z); D.position.set(-x - 0.039, y + 0.0135, z); D.rotation.set(0, along(z), 0); D.updateMatrix(); slot.setMatrixAt(i, D.matrix); }
  L.add(slot);
  // wall, kick strip
  L.add(sweep((z) => { const [, xs, ys, xm, xf] = liner(z), a = [[xs - 0.012, ys - 0.045]]; for (const y of [1.26, 1.2, 1.1, 1.0, 0.85, 0.7, 0.55, 0.45]) a.push([linerX(y, z), y]); a.push([xf, FLOOR_Y]); return a; }, 1.27, 3.5, MT.wall));
  L.add(sweep((z) => [[linerX(0.47, z) - 0.012, 0.47], [linerX(0.47, z) - 0.018, 0.462], [linerX(0.36, z) - 0.018, 0.36], [linerX(FLOOR_Y, z) - 0.06, FLOOR_Y + 0.004]], 1.27, 3.5, MT.rubber));
  // equipment on the wall: map case, oxygen regulator box, goose-neck lamp, cup holder, louvred conditioned-air outlet
  const at = (o, z, y, off) => { const x = linerX(y, z); o.position.set(-x + off, y, z); o.rotation.order = 'YXZ'; o.rotation.set(0, Math.PI / 2 + along(z), 0); o.traverse((q) => { if (q.isMesh) { q.castShadow = true; q.receiveShadow = true; } }); L.add(o); return o; };
  const bx = (w, h, d, r, m) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m);
  const mc = new THREE.Group(); { const f = bx(0.36, 0.2, 0.012, 0.005, M.frame), b = bx(0.36, 0.012, 0.075, 0.005, M.frame), l = bx(0.012, 0.2, 0.075, 0.005, M.frame), r = l.clone(), k = bx(0.36, 0.25, 0.01, 0.004, M.frame); f.position.z = 0.07; b.position.set(0, -0.1, 0.035); l.position.set(-0.175, 0, 0.035); r.position.set(0.175, 0, 0.035); k.position.set(0, 0.025, 0.0); mc.add(f, b, l, r, k);
    for (let i = 0; i < 4; i++) { const s = bx(0.3 - i * 0.02, 0.24, 0.006, 0.002, new THREE.MeshStandardMaterial({ color: [0x2f4a6d, 0xb9b7ae, 0x7a2d28, 0xc9c6ba][i], roughness: 0.85 })); s.position.set((i % 2) * 0.01, 0.03 + i * 0.006, 0.016 + i * 0.013); mc.add(s); } }
  at(mc, 2.98, 0.72, 0.012);
  const tx = panelTextures({ w: 0.2, h: 0.13, color: '#26292b', screws: true, px: 500, wear: 0.3, border: true, legends: [{ t: 'OXYGEN', x: 0, y: 0.045, s: 0.011 }, { t: '100%', x: -0.055, y: -0.045, s: 0.008 }, { t: 'EMERGENCY', x: 0.04, y: -0.045, s: 0.008 }] });
  const ox = new THREE.Group(), pl = panelMesh(0.2, 0.13, 0.05, panelMaterial(tx), { r: 0.008, bevel: 0.002, sideMat: M.frame }); ox.add(pl);
  for (const [x, c] of [[-0.055, 0xd8d8d4], [0.0, 0x7fae6a], [0.055, 0xb23a30]]) { const h = bx(0.012, 0.034, 0.016, 0.004, new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 })); h.position.set(x, 0.0, 0.058); ox.add(h); }
  at(ox, 2.58, 1.12, 0.03);
  const ve = new THREE.Group(); ve.add(bx(0.17, 0.075, 0.014, 0.006, M.frame)); for (let i = 0; i < 5; i++) { const s = bx(0.15, 0.005, 0.014, 0.002, M.rail); s.position.set(0, -0.024 + i * 0.012, 0.008); s.rotation.x = 0.6; ve.add(s); } at(ve, 2.18, 1.14, 0.012);
  const pc = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.006, 8, 28), M.frame), pcG = new THREE.Group(); pc.rotation.x = Math.PI / 2; pc.position.z = 0.055; pcG.add(pc, bx(0.03, 0.05, 0.012, 0.004, M.frame)); at(pcG, 2.74, 1.02, 0.01);
  if (sx > 0) { // mirrored copy: bake the flip so the lighting stays right
    L.scale.x = -1;
  }
  return G;
}
