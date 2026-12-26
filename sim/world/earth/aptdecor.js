// Airport lights + decor for the earth airport generator (sim/world/earth/aptgen.js, docs/EARTH_WORLD.md):
//  * flood-light pools: mast positions painted into the B channel of the per-airport grounds mask; the pavement,
//    terrain (AG_PARS), airliner and decor shaders add albedo × pool as night emission (POOL_PARS / POOL_EMIS) —
//    no real lights, one texture fetch
//  * light masts with proper heads (high-mast ring / flood bar), red obstruction lights on tall buildings
//  * VDGS stand guidance boards on the terminal facade ahead of every contact stand (canvas atlas; vdgs() shows the
//    docked type / OK after the static aircraft are placed)
//  * fences (Gateway fence facades + the aerodrome perimeter, alpha-tested chain link), jet blast fences
//  * terminal kerb: landside road strip, taxis / buses, luggage trolleys, trees; ULD rows at cargo terminals
//  * car-park cars (bevelled extruded body + glass cabin, near LOD per cell, box LOD for all)
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';
import { MODE } from '../lights.js';

const pip = (pts, x, z) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const rnd = (seed) => { let s = seed >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// ------------------------------------------------------------------------------------------------ light pools
// GLSL for non-terrain materials (the terrain declares the same uniforms in AG_PARS)
export const POOL_PARS = /* glsl */ `
uniform vec4 uAgRect0; uniform vec4 uAgRect1; uniform sampler2D uAgMask0; uniform sampler2D uAgMask1;
float agPool(vec2 P) {
  float p = 0.0;
  vec2 q = (P - uAgRect0.xy) / uAgRect0.zw;
  if (uAgRect0.z > 0.0 && q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) p = texture(uAgMask0, q).b;
  q = (P - uAgRect1.xy) / uAgRect1.zw;
  if (uAgRect1.z > 0.0 && q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) p = max(p, texture(uAgMask1, q).b);
  return p;
}
`;
export const POOL_COL = 'vec3(1.0, 0.9, 0.74)';
// emission of a lit object under the masts (light from above: tops brighter)
export const POOL_EMIS = `totalEmissiveRadiance += diffuseColor.rgb * ${POOL_COL} * agPool(vWPos.xz) * uNight * 1.1 * (0.35 + 0.65 * max(vWNrm.y, 0.0));`;
export function poolUniforms(gen) {
  const t = gen.terrainUniforms();
  return { uAgRect0: t.uAgRect0, uAgRect1: t.uAgRect1, uAgMask0: t.uAgMask0, uAgMask1: t.uAgMask1 };
}

// masts: [x, z, H, intensity] -> mask B (d = RGBA bytes MW×MH, S m/px, origin bb.x0/z0)
export function paintPools(masts, d, MW, MH, S, bb) {
  if (!masts || !masts.length) return;
  const acc = new Float32Array(MW * MH);
  for (const [x, z, H, I] of masts) {
    const r = Math.max(30, H * 3.8), cx = (x - bb.x0) / S - 0.5, cz = (z - bb.z0) / S - 0.5, rp = r / S;
    const x0 = Math.max(0, Math.floor(cx - rp)), x1 = Math.min(MW - 1, Math.ceil(cx + rp)), z0 = Math.max(0, Math.floor(cz - rp)), z1 = Math.min(MH - 1, Math.ceil(cz + rp));
    for (let pz = z0; pz <= z1; pz++) for (let px = x0; px <= x1; px++) {
      const q = ((px - cx) ** 2 + (pz - cz) ** 2) / (rp * rp);
      if (q >= 1) continue;
      acc[pz * MW + px] += I * Math.pow(1 - q, 1.3) * 0.85;
    }
  }
  for (let k = 0; k < MW * MH; k++) if (acc[k] > 0) d[k * 4 + 2] = Math.min(255, Math.round(255 * acc[k] / (1 + 0.35 * acc[k]) * 0.8));
}

// mast + head as instanced boxes (box = aptgen box(x, y, z, sx, sy, sz, yaw, col)), lamp sprites, pool entry
export function mast(b, box, ls, x, gy, z, H, yaw, kind = 'high') {
  const grey = [0.58, 0.59, 0.6], dark = [0.2, 0.21, 0.22];
  const c = Math.cos(yaw), s = Math.sin(yaw);
  (b.masts ||= []);
  (b.mastFeet ||= []).push([x, z, H >= 18 ? 1.0 : 0.4]); // (aptgen _aircraft fits(): no aircraft over a mast)
  if (H >= 18) {
    // tapered high mast (3 sections), ring head with 6 flood lamps facing out
    box(x, gy, z, 0.9, H * 0.4, 0.9, yaw, grey);
    box(x, gy + H * 0.4, z, 0.68, H * 0.35, 0.68, yaw, grey);
    box(x, gy + H * 0.75, z, 0.5, H * 0.25, 0.5, yaw, grey);
    box(x, gy, z, 1.6, 0.6, 1.6, yaw, [0.5, 0.5, 0.48]); // footing
    box(x, gy + H - 0.3, z, 3.4, 0.25, 3.4, yaw + Math.PI / 4, dark); // ring frame
    box(x, gy + H + 0.6, z, 0.3, 1.2, 0.3, yaw, grey);
    for (let k = 0; k < 6; k++) {
      const an = yaw + k / 6 * Math.PI * 2, ex = Math.sin(an), ez = Math.cos(an);
      box(x + ex * 1.5, gy + H - 0.75, z + ez * 1.5, 0.9, 0.45, 0.6, an, dark);
      if (k % 2 === 0) ls.add([x + ex * 1.6, gy + H - 0.85, z + ez * 1.6], [1, 0.9, 0.74], 0.75, 0.7, MODE.STEADY, 0, 0);
    }
    if (H >= 26) ls.add([x, gy + H + 1.3, z], [1, 0.06, 0.03], 0.35, 2.2, MODE.STEADY, 0, 0); // obstruction light
    b.masts.push([x, z, H, 1.0]);
  } else {
    // pole + bar with two flood heads (apron edge / car park / road)
    box(x, gy, z, 0.35, H, 0.35, yaw, grey);
    box(x, gy + H - 0.2, z, 0.25, 0.2, 2.6, yaw, dark);
    for (const o of [-1.1, 1.1]) {
      box(x + s * o, gy + H - 0.55, z + c * o, 0.7, 0.35, 0.55, yaw, dark);
      ls.add([x + s * o, gy + H - 0.65, z + c * o], [1, 0.9, 0.74], 0.5, 0.6, MODE.STEADY, 0, 0);
    }
    b.masts.push([x, z, H, kind === 'road' ? 0.45 : 0.8]);
  }
}

// ------------------------------------------------------------------------------------------------ geometry helpers
function colorize(g, c) {
  g = g.index ? g.toNonIndexed() : g;
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
function merge(list) {
  const P = [], N = [], C = [];
  for (const g of list) { P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); C.push(...g.attributes.color.array); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeBoundingSphere();
  return g;
}
const BX = (sx, sy, sz, x, y, z, c, ry = 0) => { const g = new THREE.BoxGeometry(sx, sy, sz); if (ry) g.rotateY(ry); g.translate(x, y, z); return colorize(g, c); };
// side profile (x along the length, nose = -x… mapped to -z) extruded across the width with a bevel
function prof(pts, width, c, bevel = 0.06) {
  const sh = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 2 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(Math.PI / 2); // profile u (length) -> -z … +z
  return colorize(g, c);
}
const wheel = (r, w, x, y, z) => { const g = new THREE.CylinderGeometry(r, r, w, 8); g.rotateZ(Math.PI / 2); g.translate(x, y, z); return colorize(g, [0.05, 0.05, 0.05]); };

// passenger car, nose -z, 4.4 m; body tinted by the instance colour (vertex colour 1), glass dark
export function carGeo(lod = 0) {
  if (lod) return merge([BX(1.66, 0.62, 4.15, 0, 0.62, 0, [1, 1, 1]), BX(1.4, 0.48, 2.1, 0, 1.15, 0.2, [0.12, 0.13, 0.15])]);
  const body = prof([[-2.2, 0.32], [2.2, 0.32], [2.22, 0.72], [2.05, 0.92], [1.1, 0.98], [-1.2, 0.98], [-2.15, 0.82], [-2.22, 0.55]], 1.78, [1, 1, 1], 0.07);
  const cab = prof([[-1.05, 0.95], [1.35, 0.95], [1.05, 1.42], [-0.35, 1.45]], 1.56, [0.1, 0.11, 0.13], 0.05);
  const roof = prof([[-0.25, 1.4], [0.98, 1.4], [0.96, 1.47], [-0.22, 1.49]], 1.42, [1, 1, 1], 0.03);
  const parts = [body, cab, roof];
  for (const zz of [-1.35, 1.35]) for (const xx of [-0.78, 0.78]) parts.push(wheel(0.32, 0.24, xx, 0.32, zz));
  parts.push(BX(1.5, 0.12, 0.05, 0, 0.62, -2.24, [0.9, 0.9, 0.85]), BX(1.5, 0.12, 0.05, 0, 0.66, 2.25, [0.5, 0.05, 0.04])); // lamps
  return merge(parts);
}
function busGeo() {
  const body = prof([[-6.0, 0.35], [6.0, 0.35], [6.0, 3.05], [5.8, 3.2], [-5.8, 3.2], [-6.0, 3.0]], 2.5, [1, 1, 1], 0.08);
  const parts = [body, BX(2.52, 1.1, 10.6, 0, 2.1, 0.3, [0.08, 0.1, 0.12]), BX(2.3, 1.6, 0.05, 0, 2.0, -6.02, [0.08, 0.1, 0.12])];
  for (const zz of [-3.9, 3.9]) for (const xx of [-1.05, 1.05]) parts.push(wheel(0.5, 0.3, xx, 0.5, zz));
  return merge(parts);
}
function trolleyRowGeo(n = 6) {
  const parts = [];
  for (let k = 0; k < n; k++) {
    const z = k * 0.42;
    parts.push(BX(0.55, 0.04, 0.85, 0, 0.32, z, [0.75, 0.76, 0.78]), BX(0.55, 0.45, 0.04, 0, 0.6, z + 0.42, [0.7, 0.71, 0.73]), BX(0.04, 0.9, 0.04, -0.26, 0.55, z + 0.45, [0.7, 0.71, 0.73]), BX(0.04, 0.9, 0.04, 0.26, 0.55, z + 0.45, [0.7, 0.71, 0.73]), BX(0.6, 0.06, 0.06, 0, 1.0, z + 0.48, [0.9, 0.2, 0.1]));
    for (const xx of [-0.22, 0.22]) for (const zz of [-0.35, 0.35]) parts.push(BX(0.05, 0.14, 0.14, xx, 0.07, z + zz, [0.05, 0.05, 0.05]));
  }
  return merge(parts);
}
function treeGeo() {
  const parts = [colorize(new THREE.CylinderGeometry(0.12, 0.18, 2.6, 5).translate(0, 1.3, 0), [0.16, 0.11, 0.07])];
  for (const [x, y, z, s] of [[0, 3.6, 0, 1.7], [0.6, 3.0, 0.3, 1.2], [-0.5, 3.1, -0.4, 1.25], [0.1, 4.3, 0.2, 1.1]]) {
    const g = new THREE.IcosahedronGeometry(s, 0); g.translate(x, y, z);
    const n = g.toNonIndexed(); n.computeVertexNormals();
    // soften: normals towards the crown centre
    const p = n.attributes.position, nr = n.attributes.normal, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.set(p.getX(i), p.getY(i) - 3.4, p.getZ(i)).normalize(); nr.setXYZ(i, v.x, v.y, v.z); }
    parts.push(colorize(n, [0.11, 0.17, 0.06]));
  }
  return merge(parts);
}
// LD3 container: contoured profile (slanted lower-left edge on one side), extruded 1.53 m deep
function uldGeo() {
  const g = prof([[0, 0.12], [1.56, 0.12], [1.56, 1.63], [-0.45, 1.63], [-0.45, 0.95], [0, 0.5]], 1.53, [1, 1, 1], 0.02);
  return merge([g, BX(1.6, 0.12, 2.0, 0, 0.06, 0.55, [0.25, 0.25, 0.26]), BX(1.5, 0.6, 0.02, 0, 1.0, -0.78, [0.15, 0.15, 0.16])]);
}

let decoMat = null, fenceMat = null, vdgsGeoMat = null;
function decoMaterial(gen) {
  if (decoMat) return decoMat;
  decoMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
  extendStandard(decoMat, { uniforms: poolUniforms(gen), fragPars: POOL_PARS, emissive: POOL_EMIS, key: 'apt-deco' });
  return decoMat;
}
function fenceMaterial(gen) {
  if (fenceMat) return fenceMat;
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(150,155,158,1)'; g.lineWidth = 1.6;
  for (let k = -128; k < 256; k += 9) { g.beginPath(); g.moveTo(k, 22); g.lineTo(k + 106, 128); g.stroke(); g.beginPath(); g.moveTo(k + 106, 22); g.lineTo(k, 128); g.stroke(); }
  g.fillStyle = 'rgba(120,124,126,1)'; g.fillRect(0, 20, 128, 4); g.fillRect(0, 124, 128, 4); // rails
  g.fillStyle = 'rgba(105,108,110,1)'; g.fillRect(0, 0, 4, 128); // post
  g.strokeStyle = 'rgba(90,92,94,1)'; g.lineWidth = 1.2; for (const y of [4, 10, 16]) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  fenceMat = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 });
  extendStandard(fenceMat, { uniforms: poolUniforms(gen), fragPars: POOL_PARS, emissive: POOL_EMIS, key: 'apt-fence' });
  return fenceMat;
}

function instanced(geo, mat, list, ox, oz, shadow = false) {
  // list: [x, y, z, yaw, r, g, b, sx?]
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  list.forEach((q, i) => { Q.setFromAxisAngle(Y, q[3]); V.set(q[0] - ox, q[1], q[2] - oz); const s = q[7] || 1; S.set(s, s, s); M.compose(V, Q, S); m.setMatrixAt(i, M); m.setColorAt(i, C.setRGB(q[4], q[5], q[6])); });
  m.castShadow = shadow; m.receiveShadow = true;
  m.computeBoundingSphere();
  return m;
}
// near-LOD meshes per 400 m cell: drawn only when the camera is within `near` m of the cell (count toggled in
// onBeforeRender — no per-frame hook in the generator)
function cellLod(group, geo, mat, list, ox, oz, near, shadow = false) {
  const cells = new Map();
  for (const q of list) { const k = Math.floor(q[0] / 400) + ',' + Math.floor(q[2] / 400); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(q); }
  const V = new THREE.Vector3();
  for (const L of cells.values()) {
    const m = instanced(geo, mat, L, ox, oz, shadow), n = L.length;
    let cx = 0, cz = 0; for (const q of L) { cx += q[0]; cz += q[2]; } cx = cx / n - ox; cz = cz / n - oz;
    m.onBeforeRender = (r, s, cam) => { if (cam.isOrthographicCamera) return; V.setFromMatrixPosition(group.matrixWorld); const dx = cam.position.x - V.x - cx, dz = cam.position.z - V.z - cz, dy = cam.position.y - V.y; m.count = dx * dx + dz * dz + dy * dy < near * near ? n : 0; };
    m.userData.shared = true;
    group.add(m);
  }
}

// ------------------------------------------------------------------------------------------------ cars
let carGeos = null;
export function carMeshes(gen, cars, ox, oz) {
  // cars: flat [x, y, z, yaw, r, g, b] * n (y = ground + 0.12 from aptgen)
  carGeos ||= [carGeo(0), carGeo(1)];
  const g = new THREE.Group();
  const list = [];
  for (let i = 0; i < cars.length; i += 7) list.push([cars[i], cars[i + 1] - 0.12, cars[i + 2], cars[i + 3] + Math.PI / 2, cars[i + 4], cars[i + 5], cars[i + 6]]);
  const far = instanced(carGeos[1], decoMaterial(gen), list, ox, oz);
  far.userData.shared = true;
  g.add(far);
  cellLod(g, carGeos[0], decoMaterial(gen), list, ox, oz, 650);
  return g;
}
// X-Plane parking facades (rows of cars along the line) and Row_of_Cars objects -> car list
export function xpCars(XP, L, w, R, cars, rng) {
  const col = [[0.85, 0.85, 0.85], [0.06, 0.06, 0.07], [0.55, 0.56, 0.58], [0.32, 0.33, 0.35], [0.5, 0.08, 0.06], [0.1, 0.18, 0.4], [0.82, 0.82, 0.8], [0.7, 0.7, 0.72]];
  // Row_of_Cars objects: ~8 cars side by side across the heading
  for (const o of XP.objs || []) {
    if (!/Row_of_Cars/.test(o.d)) continue;
    const [cx, cz] = L(o.lat, o.lon), h = o.hdg * Math.PI / 180, fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
    for (let k = -3.5; k <= 3.5; k++) {
      if (rng() > 0.85) continue;
      const x = cx + rx * k * 2.6, z = cz + rz * k * 2.6, v = R.at(x, z);
      if (v === 1 || v === 2 || v === 3) continue;
      const c = col[(rng() * col.length) | 0];
      cars.push(x, w.terrainHeight(x, z) + 0.12, z, Math.atan2(rz, -rx) + (rng() - 0.5) * 0.06, c[0], c[1], c[2]);
    }
  }
  for (const f of XP.facs || []) {
    if (!/Parking\/Parking_\d|Fenced_Parking/.test(f.d)) continue;
    const pts = []; for (let i = 0; i + 1 < f.ring.length; i += 2) pts.push(L(f.ring[i], f.ring[i + 1]));
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], l = Math.hypot(x1 - x0, z1 - z0);
      if (l < 3) continue;
      const ux = (x1 - x0) / l, uz = (z1 - z0) / l;
      for (let u = 1.3; u < l - 1; u += 2.6) {
        if (rng() > 0.78) continue;
        // car nose perpendicular to the row, 2.6 m left of the facade line (X-Plane facade side)
        const x = x0 + ux * u - uz * 2.5, z = z0 + uz * u + ux * 2.5, v = R.at(x, z);
        if (v === 1 || v === 2 || v === 3) continue;
        const c = col[(rng() * col.length) | 0];
        cars.push(x, w.terrainHeight(x, z) + 0.12, z, Math.atan2(-uz, ux) + (rng() < 0.5 ? 0 : Math.PI) + (rng() - 0.5) * 0.06, c[0], c[1], c[2]);
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ decor
// ctx: { a, XP, L, yF, w, R, box, ls, group, ox, oz, terminals, mats }
export function decor(gen, b, ctx) {
  const { a, XP, L, w, R, box, ls, group, ox, oz } = ctx;
  const rng = rnd((a.id.charCodeAt(0) * 7919 + a.id.charCodeAt(3) * 31 + a.id.charCodeAt(2)) | 0);
  const bR = (b.bldRings || []).map((r) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { r, x0, x1, z0, z1 }; });
  const inBld = (x, z, m = 0) => bR.some((q) => x > q.x0 - m && x < q.x1 + m && z > q.z0 - m && z < q.z1 + m && pip(q.r, x, z));
  const tH = (x, z) => w.terrainHeight(x, z);
  const airside = (x, z) => { const v = R.at(x, z); return v === 1 || v === 2 || v === 3; };
  b.decor = { fence: 0, blast: 0, vdgs: 0, kerb: 0, trees: 0, uld: 0, obst: 0, items: [] }; // items: [x, z, r] for the checker

  // ---------------- red obstruction lights on tall buildings (corners of the bounding box, on the roof edge)
  for (const r of b.bldRings || []) {
    if (!(r.h >= 22) && !(r.kind === 'hangar' && r.h >= 16)) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, i0 = 0, i1 = 0, i2 = 0, i3 = 0;
    r.forEach(([x, z], i) => { if (x < x0) { x0 = x; i0 = i; } if (x > x1) { x1 = x; i1 = i; } if (z < z0) { z0 = z; i2 = i; } if (z > z1) { z1 = z; i3 = i; } });
    const ids = [...new Set((x1 - x0) * (z1 - z0) > 3000 ? [i0, i1, i2, i3] : [i0, i1])];
    for (const i of ids) { const [x, z] = r[i]; ls.add([x, r.top + 0.6, z], [1, 0.06, 0.03], 0.3, 2.0, MODE.STEADY, 0, 0); b.decor.obst++; }
  }

  // ---------------- fences: Gateway fence facades (+ walls), the aerodrome perimeter; jet blast fences
  const FB = { P: [], N: [], U: [], I: [] }; // chain-link strips
  // (no perimeter fence along the terminal frontage: the boundary often runs over the kerb / forecourt)
  const TR = (ctx.terminals || []).map((t) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of t.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { r: t.outer, x0: x0 - 90, x1: x1 + 90, z0: z0 - 90, z1: z1 + 90 }; });
  const nearTerm = (x, z) => TR.some((t) => { if (x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) return false; if (pip(t.r, x, z)) return true; for (let i = 0; i < t.r.length; i++) { const [ax, az] = t.r[i], [bx, bz] = t.r[(i + 1) % t.r.length], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, f = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); if ((ax + dx * f - x) ** 2 + (az + dz * f - z) ** 2 < 8100) return true; } return false; });
  const fenceLine = (pts, H, closed = false) => {
    const n = pts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % n], l = Math.hypot(x1 - x0, z1 - z0);
      if (l < 0.5) continue;
      const nx = -(z1 - z0) / l, nz = (x1 - x0) / l, segs = Math.max(1, Math.ceil(l / 12));
      let prev = null;
      for (let k = 0; k <= segs; k++) {
        const f = k / segs, x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
        // no fence across pavement or water; restart the strip after a gap
        const ok = !airside(x, z) && !inBld(x, z) && tH(x, z) > 0.3 && !(closed && nearTerm(x, z));
        if (!ok) { prev = null; continue; }
        const y = tH(x, z) - 0.05, u = (b.decor.fenceU = (b.decor.fenceU || 0) + (prev ? l / segs : 0)) / 3.0;
        const base = FB.P.length / 3;
        FB.P.push(x - ox, y, z - oz, x - ox, y + H, z - oz); FB.N.push(nx, 0, nz, nx, 0, nz); FB.U.push(u, 0, u, 1);
        if (prev != null) FB.I.push(prev, prev + 1, base + 1, prev, base + 1, base);
        prev = base;
        b.decor.fence++;
      }
    }
  };
  const blast = [];
  for (const f of XP ? XP.facs || [] : []) {
    const pts = []; for (let i = 0; i + 1 < f.ring.length; i += 2) pts.push(L(f.ring[i], f.ring[i + 1]));
    if (pts.length < 2) continue;
    if (/Jet_Blast_Shield/.test(f.d)) blast.push([pts, Math.min(8, Math.max(3, f.h || 5))]);
    else if (/[Ff]ence|Fenced_Parking/.test(f.d) && !/Wall/.test(f.d)) fenceLine(pts, /High|tall/i.test(f.d) ? 3.4 : 2.6);
    else if (/fence_Wall/.test(f.d)) {
      for (let i = 0; i + 1 < pts.length; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], l = Math.hypot(x1 - x0, z1 - z0); if (l < 1) continue; const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; box(mx, tH(mx, mz) - 0.2, mz, 0.25, 2.2, l, Math.atan2(x1 - x0, z1 - z0), [0.66, 0.65, 0.62]); }
    }
  }
  // perimeter: real boundary polygons only (not the generated square fallback)
  if ((a._det && a._det.boundary && a._det.boundary.length) || (XP && XP.boundary && XP.boundary.length)) {
    for (const r of a._bnd || []) if (r.length >= 4) fenceLine(r, 2.8, true);
  }
  if (FB.I.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(FB.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(FB.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(FB.U, 2));
    g.setIndex(FB.I); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, fenceMaterial(gen)); m.receiveShadow = true;
    group.add(m);
  }
  // blast fences: grey slatted panels leaning back, red / white top band
  if (blast.length) {
    const parts = [];
    for (const [pts, H] of blast) for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], l = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(l / 3));
      for (let k = 0; k < n; k++) {
        const f = (k + 0.5) / n, x = x0 + (x1 - x0) * f - ox, z = z0 + (z1 - z0) * f - oz, y = tH(x + ox, z + oz) - 0.1, yaw = Math.atan2(x1 - x0, z1 - z0);
        const g = new THREE.BoxGeometry(0.12, H, l / n - 0.08); g.translate(0, H / 2, 0); g.rotateZ(0.42); g.rotateY(yaw + Math.PI / 2 - Math.PI / 2); g.translate(x, y, z);
        parts.push(colorize(g, [0.52, 0.54, 0.55]));
        const t = new THREE.BoxGeometry(0.14, 0.5, l / n - 0.08); t.translate(0, H - 0.25, 0); t.rotateZ(0.42); t.rotateY(yaw); t.translate(x, y, z);
        parts.push(colorize(t, k % 2 ? [0.85, 0.1, 0.08] : [0.92, 0.92, 0.9]));
        const s = new THREE.BoxGeometry(0.2, H * 0.8, 0.2); s.translate(-H * 0.25, H * 0.4, 0); s.rotateY(yaw); s.translate(x, y, z);
        parts.push(colorize(s, [0.4, 0.4, 0.42]));
        b.decor.blast++;
      }
    }
    // (rotateY(yaw) maps the local x (lean direction) across the fence line)
    const m = new THREE.Mesh(merge(parts), decoMaterial(gen)); m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }

  // ---------------- VDGS boards ahead of the contact stands (on the facade the aircraft noses into)
  vdgsBuild(gen, b, ctx, inBld);

  // ---------------- stand floodlighting where no mast covers a stand: floods on the facade the stand faces (contact
  // gates), else a high mast on the nose line half-way to the neighbouring stand (remote stands)
  {
    const masts = (b.masts ||= []), stands = b.stands || [];
    const covered = (x, z) => masts.some((m) => { const r = Math.max(30, m[2] * 3.8) * 0.6; return Math.abs(m[0] - x) < r && Math.abs(m[1] - z) < r && Math.hypot(m[0] - x, m[1] - z) < r; });
    for (const s of stands) {
      const cx = s.x - s.dx * 12, cz = s.z - s.dz * 12;
      if (covered(cx, cz)) continue;
      let hit = -1;
      for (let d = 6; d <= 70; d++) if (inBld(s.x + s.dx * d, s.z + s.dz * d)) { hit = d; break; }
      if (hit > 0) {
        const hx = s.x + s.dx * hit, hz = s.z + s.dz * hit, q = bR.find((o) => pip(o.r, hx, hz)), g0 = tH(hx, hz);
        const y = Math.min(q && q.r.top ? q.r.top : g0 + 14, g0 + 22) - 0.6, lx = hx - s.dx * 0.8, lz = hz - s.dz * 0.8;
        if (y < g0 + 7) continue;
        const rx = -s.dz, rz = s.dx;
        for (const o of [-1.2, 1.2]) { box(lx + rx * o, y - 0.2, lz + rz * o, 0.9, 0.5, 0.7, Math.atan2(s.dx, s.dz), [0.2, 0.21, 0.22]); ls.add([lx + rx * o - s.dx * 0.4, y - 0.1, lz + rz * o - s.dz * 0.4], [1, 0.9, 0.74], 0.6, 1.1, MODE.STEADY, 0, 0); }
        masts.push([s.x + s.dx * (hit - 24), s.z + s.dz * (hit - 24), Math.max(18, y - g0), 0.9]);
      } else if (!s.gate) {
        const sp = Math.max(20, (s.space || 40) / 2);
        for (const sd of [1, -1]) {
          const x = s.x + s.dx * 12 - s.dz * sp * sd, z = s.z + s.dz * 12 + s.dx * sp * sd, v = R.at(x, z);
          if ((v !== 1 && v !== 0) || inBld(x, z, 4) || stands.some((o) => Math.hypot(o.x - x, o.z - z) < 16)) continue;
          if ([[3, 0], [-3, 0], [0, 3], [0, -3]].some(([ex, ez]) => R.at(x + ex, z + ez) === 2 || R.at(x + ex, z + ez) === 3)) continue;
          mast(b, box, ls, x, tH(x, z), z, 25, Math.atan2(s.dx, s.dz));
          b.decor.items.push([x, z, 1.5]);
          break;
        }
      }
    }
  }

  // ---------------- terminal kerb (landside): road strip, taxis / buses, trolleys, trees
  const taxis = [], buses = [], trolleys = [], trees = [], kerbQuads = [];
  let kerbLen = 0;
  const T = (ctx.terminals || []).filter((q) => q.kind === 1 || q.area > 15000).sort((p, q) => q.area - p.area);
  for (const t of T) {
    if (kerbLen > 2400) break;
    for (let i = 0; i < t.outer.length; i++) {
      const p0 = t.outer[i], p1 = t.outer[(i + 1) % t.outer.length], l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (l < 45) continue;
      let nx = (p1[1] - p0[1]) / l, nz = -(p1[0] - p0[0]) / l;
      const mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
      if (pip(t.outer, mx + nx * 2, mz + nz * 2)) { nx = -nx; nz = -nz; }
      // landside: no airside pavement within 120 m out, nothing built over the kerb
      if ([20, 40, 70, 120].some((o) => airside(mx + nx * o, mz + nz * o))) continue;
      const ux = (p1[0] - p0[0]) / l, uz = (p1[1] - p0[1]) / l, yaw = Math.atan2(ux, uz);
      const y0 = tH(mx + nx * 8, mz + nz * 8);
      const free = (u, o) => { const x = p0[0] + ux * u + nx * o, z = p0[1] + uz * u + nz * o; return !inBld(x, z, 0.5) && !airside(x, z) && Math.abs(tH(x, z) - y0) < 2.5 ? [x, z] : null; };
      let run0 = null;
      const flush = (u1) => { if (run0 != null && u1 - run0 > 20) { kerbQuads.push([p0[0] + ux * run0, p0[1] + uz * run0, p0[0] + ux * u1, p0[1] + uz * u1, nx, nz]); kerbLen += u1 - run0; } run0 = null; };
      for (let u = 4; u <= l - 4; u += 4) { const ok = free(u, 1.5) && free(u, 9) && free(u, 17.5); if (ok && run0 == null) run0 = u; if (!ok) flush(u - 4); }
      flush(l - 4);
    }
  }
  const KB = { P: [], N: [], A: [], I: [] };
  const kq = (pts, kind) => { const base = KB.P.length / 3; for (const [x, z] of pts) { KB.P.push(x - ox, tH(x, z) + 0.08, z - oz); KB.N.push(0, 1, 0); KB.A.push(kind, 0, 0, 0); } KB.I.push(base, base + 1, base + 2, base, base + 2, base + 3); };
  if (kerbQuads.length) b.decor.kerbAt = kerbQuads[0];
  if (blast.length) b.decor.blastAt = blast[0][0][0];
  for (const [ax0, az0, ax1, az1, nx, nz] of kerbQuads) {
    const l = Math.hypot(ax1 - ax0, az1 - az0), ux = (ax1 - ax0) / l, uz = (az1 - az0) / l, yaw = Math.atan2(ux, uz);
    for (let u = 0; u < l; u += 10) {
      const u1 = Math.min(l, u + 10), P = (uu, o) => [ax0 + ux * uu + nx * o, az0 + uz * uu + nz * o];
      kq([P(u, 0.6), P(u1, 0.6), P(u1, 5.5), P(u, 5.5)], 1); // pavement (sidewalk, concrete)
      kq([P(u, 5.5), P(u1, 5.5), P(u1, 17), P(u, 17)], 3);  // kerb road (landside asphalt)
    }
    // trolley rows along the facade, taxis / buses at the kerb, trees on the outer verge
    for (let u = 8; u < l - 6; u += 26 + rng() * 20) { const [x, z] = P2(ax0, az0, ux, uz, nx, nz, u, 3.2); trolleys.push([x, tH(x, z) + 0.08, z, yaw + (rng() < 0.5 ? 0 : Math.PI), 1, 1, 1]); }
    let u = 6 + rng() * 10;
    while (u < l - 8) {
      const bus = rng() < 0.18;
      const [x, z] = P2(ax0, az0, ux, uz, nx, nz, u + (bus ? 6 : 2.2), 7.8);
      if (bus) { buses.push([x, tH(x, z) + 0.08, z, yaw + Math.PI, ...[[0.92, 0.92, 0.9], [0.1, 0.32, 0.6], [0.75, 0.1, 0.08]][(rng() * 3) | 0]]); u += 14; }
      else if (rng() < 0.75) { taxis.push([x, tH(x, z) + 0.08, z, yaw + Math.PI, 0.95, 0.72, 0.05]); u += 5.6; } else u += 6 + rng() * 8;
    }
    for (let u2 = 5; u2 < l - 4; u2 += 11 + rng() * 5) { const [x, z] = P2(ax0, az0, ux, uz, nx, nz, u2, 20 + rng() * 3); if (!inBld(x, z, 2) && !airside(x, z)) trees.push([x, tH(x, z) - 0.1, z, rng() * 6.28, 0.85 + rng() * 0.3, 0.9 + rng() * 0.2, 0.8 + rng() * 0.2, 0.8 + rng() * 0.5]); }
    b.decor.items.push(...[...taxis, ...buses].map((q) => [q[0], q[2], 3]));
  }
  b.decor.kerb = Math.round(kerbLen); b.decor.trees = trees.length;
  if (KB.I.length && ctx.mats.land) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(KB.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(KB.N, 3));
    g.setAttribute('aP', new THREE.Float32BufferAttribute(KB.A, 4));
    g.setIndex(KB.I);
    // winding: up
    for (let i = 0; i < KB.I.length; i += 3) { const [a0, b0, c0] = [KB.I[i], KB.I[i + 1], KB.I[i + 2]], P = KB.P; const cy = (P[c0 * 3 + 2] - P[a0 * 3 + 2]) * (P[b0 * 3] - P[a0 * 3]) - (P[b0 * 3 + 2] - P[a0 * 3 + 2]) * (P[c0 * 3] - P[a0 * 3]); if (cy < 0) { KB.I[i + 1] = c0; KB.I[i + 2] = b0; } }
    g.setIndex(KB.I); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, ctx.mats.land); m.receiveShadow = true;
    group.add(m);
  }
  const dm = decoMaterial(gen);
  if (taxis.length) { carGeos ||= [carGeo(0), carGeo(1)]; const m = instanced(carGeos[0], dm, taxis, ox, oz); m.userData.shared = true; group.add(m); }
  if (buses.length) { const m = instanced(geoCache('bus', busGeo), dm, buses, ox, oz, true); m.userData.shared = true; group.add(m); }
  if (trolleys.length) { const m = instanced(geoCache('trolley', trolleyRowGeo), dm, trolleys, ox, oz); m.userData.shared = true; group.add(m); }
  if (trees.length) { const m = instanced(geoCache('tree', treeGeo), dm, trees, ox, oz, true); m.userData.shared = true; group.add(m); }

  // ---------------- ULD rows beside cargo terminals (only where the Gateway authored no cargo containers)
  const hasUld = XP && (XP.objs || []).some((o) => /Cargo_Container|Cargo_Pod_Lot|Cargo_Pallete_Pkng/.test(o.d));
  if (!hasUld) {
    const cargo = [];
    for (const f of XP ? XP.facs || [] : []) if (/Cargo_Terminal/.test(f.d)) { const r = []; for (let i = 0; i + 1 < f.ring.length; i += 2) r.push(L(f.ring[i], f.ring[i + 1])); if (r.length > 2) cargo.push(r); }
    for (const bd of (a._det && a._det.buildings) || []) if (/cargo|kargo/i.test(bd.name || '')) { const r = []; for (let i = 0; i + 1 < bd.outer.length; i += 2) r.push(L(bd.outer[i], bd.outer[i + 1])); if (r.length > 2) cargo.push(r); }
    const ulds = [], stands = b.stands || [];
    for (const r of cargo.slice(0, 6)) for (let i = 0; i < r.length; i++) {
      const p0 = r[i], p1 = r[(i + 1) % r.length], l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (l < 30) continue;
      let nx = (p1[1] - p0[1]) / l, nz = -(p1[0] - p0[0]) / l;
      if (pip(r, (p0[0] + p1[0]) / 2 + nx * 2, (p0[1] + p1[1]) / 2 + nz * 2)) { nx = -nx; nz = -nz; }
      const ux = (p1[0] - p0[0]) / l, uz = (p1[1] - p0[1]) / l;
      for (let u = 6; u < l - 6; u += 2.1) for (const o of [5, 7.2]) {
        const x = p0[0] + ux * u + nx * o, z = p0[1] + uz * u + nz * o;
        if (R.at(x, z) !== 1 || inBld(x, z, 1) || stands.some((s) => Math.hypot(s.x - x, s.z - z) < 70)) continue;
        if (rng() < 0.2) continue;
        const c = rng() < 0.7 ? [0.72, 0.73, 0.74] : rng() < 0.5 ? [0.2, 0.3, 0.55] : [0.7, 0.45, 0.12];
        ulds.push([x, tH(x, z) + 0.02, z, Math.atan2(nx, nz) + (rng() - 0.5) * 0.05, ...c]);
        if (rng() < 0.3 && ulds.length) ulds.push([x, tH(x, z) + 1.67, z, Math.atan2(nx, nz) + (rng() - 0.5) * 0.08, ...c]); // stacked
      }
    }
    if (ulds.length) { const m = instanced(geoCache('uld', uldGeo), dm, ulds.slice(0, 1500), ox, oz, true); m.userData.shared = true; group.add(m); b.decor.uld = Math.min(1500, ulds.length); b.decor.items.push(...ulds.map((q) => [q[0], q[2], 1.2])); }
  }
}
const P2 = (x0, z0, ux, uz, nx, nz, u, o) => [x0 + ux * u + nx * o, z0 + uz * u + nz * o];
const GC = {};
const geoCache = (k, f) => (GC[k] ||= f());

// ------------------------------------------------------------------------------------------------ VDGS
const CW = 2048, CELL_W = 128, CELL_H = 176;
function vdgsBuild(gen, b, ctx, inBld) {
  const { w, group, ox, oz } = ctx;
  const boards = [];
  for (const s of b.stands || []) {
    if (!s.gate) continue;
    // march along the nose direction to the facade
    let hit = -1;
    for (let d = 8; d <= 70; d += 1) if (inBld(s.x + s.dx * d, s.z + s.dz * d)) { hit = d; break; }
    if (hit < 0) continue;
    const d = hit - 0.6, x = s.x + s.dx * d, z = s.z + s.dz * d;
    if (boards.some((q) => Math.hypot(q.x - x, q.z - z) < 3.5)) continue;
    boards.push({ x, z, dx: s.dx, dz: s.dz, s, name: String(s.ref || '').replace(/[-_ ]?\(?[A-F]\)?$|[-_](M|HJ|J|H)$/i, '').slice(0, 6) });
  }
  if (!boards.length) return;
  const cols = CW / CELL_W, rows = Math.ceil(boards.length / cols), CH = Math.min(4096, 1 << Math.ceil(Math.log2(rows * CELL_H)));
  const c = document.createElement('canvas'); c.width = CW; c.height = CH;
  const g = c.getContext('2d');
  g.fillStyle = '#050505'; g.fillRect(0, 0, CW, CH);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const P = [], N = [], UV = [], C = [], I = [];
  const quad = (pts, n, uv, col) => { const b0 = P.length / 3; for (let i = 0; i < 4; i++) { P.push(...pts[i]); N.push(...n); UV.push(...uv[i]); C.push(...col); } I.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3); };
  const dark = [(CW - 2) / CW, 1 - 2 / CH];
  boards.forEach((q, i) => {
    q.cell = [(i % cols) * CELL_W, Math.floor(i / cols) * CELL_H];
    q.y0 = w.terrainHeight(q.x, q.z) + 6.2;
    const Wd = 1.5, Hd = Wd * CELL_H / CELL_W, fx = -q.dx, fz = -q.dz, rx = fz, rz = -fx; // front faces the aircraft
    const X = q.x - ox, Z = q.z - oz, y0 = q.y0, y1 = y0 + Hd, dp = 0.45;
    const Cn = (s1, s2, y) => [X + rx * s1 + fx * s2, y, Z + rz * s1 + fz * s2];
    const [cx0, cy0] = q.cell, u0 = cx0 / CW, u1 = (cx0 + CELL_W) / CW, v1 = 1 - cy0 / CH, v0 = 1 - (cy0 + CELL_H) / CH;
    const hw = Wd / 2 + 0.12;
    quad([Cn(-Wd / 2, dp + 0.01, y0), Cn(Wd / 2, dp + 0.01, y0), Cn(Wd / 2, dp + 0.01, y1), Cn(-Wd / 2, dp + 0.01, y1)], [fx, 0, fz], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], [1, 1, 1]);
    // housing (dark grey, no display)
    const hc = [0.0, 0.0, 0.0];
    quad([Cn(-hw, dp, y0 - 0.15), Cn(hw, dp, y0 - 0.15), Cn(hw, dp, y1 + 0.15), Cn(-hw, dp, y1 + 0.15)].map((p) => [p[0] - fx * 0.005, p[1], p[2] - fz * 0.005]), [fx, 0, fz], [dark, dark, dark, dark], hc);
    quad([Cn(-hw, 0, y1 + 0.15), Cn(hw, 0, y1 + 0.15), Cn(hw, dp, y1 + 0.15), Cn(-hw, dp, y1 + 0.15)], [0, 1, 0], [dark, dark, dark, dark], hc);
    quad([Cn(-hw, 0, y0 - 0.15), Cn(-hw, dp, y0 - 0.15), Cn(-hw, dp, y1 + 0.15), Cn(-hw, 0, y1 + 0.15)], [-rx, 0, -rz], [dark, dark, dark, dark], hc);
    quad([Cn(hw, dp, y0 - 0.15), Cn(hw, 0, y0 - 0.15), Cn(hw, 0, y1 + 0.15), Cn(hw, dp, y1 + 0.15)], [rx, 0, rz], [dark, dark, dark, dark], hc);
    quad([Cn(-hw, dp, y0 - 0.15), Cn(-hw, 0, y0 - 0.15), Cn(hw, 0, y0 - 0.15), Cn(hw, dp, y0 - 0.15)], [0, -1, 0], [dark, dark, dark, dark], hc);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  for (let i = 0; i < I.length; i += 3) {
    const a0 = I[i], b0 = I[i + 1], c0 = I[i + 2];
    const ux = P[b0 * 3] - P[a0 * 3], uy = P[b0 * 3 + 1] - P[a0 * 3 + 1], uz = P[b0 * 3 + 2] - P[a0 * 3 + 2], vx = P[c0 * 3] - P[a0 * 3], vy = P[c0 * 3 + 1] - P[a0 * 3 + 1], vz = P[c0 * 3 + 2] - P[a0 * 3 + 2];
    if ((uy * vz - uz * vy) * N[a0 * 3] + (uz * vx - ux * vz) * N[a0 * 3 + 1] + (ux * vy - uy * vx) * N[a0 * 3 + 2] < 0) { I[i + 1] = c0; I[i + 2] = b0; }
  }
  geo.setIndex(I); geo.computeBoundingSphere();
  // display: LEDs readable by day (moderate), bright at night; housing = vertex colour 0 -> dark metal
  const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.35, metalness: 0.3 });
  extendStandard(mat, { emissive: 'totalEmissiveRadiance += texture(map, vMapUv).rgb * vColor.r * (0.45 + uNight * 1.3);', key: 'apt-vdgs',
    onShader: (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(vec3(0.07), diffuseColor.rgb * 0.25, vColor.r);'); } });
  const m = new THREE.Mesh(geo, mat); m.castShadow = true;
  group.add(m);
  b.vdgs = { boards, g, tex };
  b.decor.vdgs = boards.length;
  for (const q of boards) drawBoard(g, q, null);
  tex.needsUpdate = true;
}
function drawBoard(g, q, p) {
  const [x, y] = q.cell;
  g.fillStyle = '#060606'; g.fillRect(x, y, CELL_W, CELL_H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (!p) {
    // idle: stand number in amber, dim
    g.fillStyle = '#d98a10'; g.font = 'bold 40px Arial, Helvetica, sans-serif';
    g.fillText(q.name || '—', x + CELL_W / 2, y + 52);
    g.fillStyle = '#5a3a08'; g.font = 'bold 22px Arial, Helvetica, sans-serif'; g.fillText('STAND', x + CELL_W / 2, y + 18);
    return;
  }
  const TYPE = { a320: 'A320', b737: 'B737', b779: 'B777', b744: 'B747', a380: 'A380' };
  g.fillStyle = '#f2c21a'; g.font = 'bold 34px Arial, Helvetica, sans-serif'; g.fillText(TYPE[p.m] || 'ACFT', x + CELL_W / 2, y + 26);
  g.fillStyle = '#d98a10'; g.font = 'bold 22px Arial, Helvetica, sans-serif'; g.fillText(q.name || '', x + CELL_W / 2, y + 58);
  g.fillStyle = p.docked ? '#22d04a' : '#ff2a1a'; g.font = 'bold 42px Arial, Helvetica, sans-serif'; g.fillText(p.docked ? 'OK' : 'STOP', x + CELL_W / 2, y + 112);
  g.fillStyle = p.docked ? '#22d04a' : '#ff2a1a'; g.fillRect(x + 14, y + 146, CELL_W - 28, 8);
}
// after the static aircraft are placed (aptgen _aircraft): occupied stands show type + OK
export function vdgs(b, place) {
  const V = b.vdgs;
  if (!V) return;
  for (const q of V.boards) drawBoard(V.g, q, place.find((p) => p.s === q.s) || null);
  V.tex.needsUpdate = true;
}
