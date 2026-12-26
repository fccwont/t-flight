// Boeing 737-800 flight deck look: the hakai315 pit ships as ~100 flat untextured colours. This restyles it by
// material role (Boeing grey panels, anti-glare glareshield, black satin knobs, chrome toggle bats, lens-glass
// annunciators, cabin lining, fabric seats, carpet), adds a procedural paint / plastic micro-surface (roughness
// breakup + fine bump, object space so no UVs are needed), backlit legends and a night panel flood, and glossy
// display glass. Call restyle(model) before batching; night(k) each frame (0 day .. 1 night, panel lights on).
import * as THREE from 'three';
import { microSurface as micro } from '../pitLook.js';

// role per source material (found with _shots/b737view.html?hl=Material.xxx)
const ROLE = {
  'Material.457': 'panel', 'Material.354': 'panel', 'Material.261': 'panel', 'Material.103': 'panel', 'Material.209': 'panelDark',
  'Material.481': 'glare', 'Material.014': 'lining', 'Material.424': 'carpet', 'Material.194': 'trim',
  'Material.166': 'black', 'Material.033': 'knob', 'Material.136': 'column', 'Material.162': 'column',
  'Material.257': 'chrome', 'Material.268': 'chrome', 'Material.340': 'screw',
  'Material.058': 'lens', 'Material.279': 'lens', 'Material.028': 'lens',
  'Material.207': 'pedal', 'Material.265': 'redGuard', 'Material.263': 'redGuard', 'Material.367': 'redGuard', 'Material.328': 'redGuard',
};
// [colour (sRGB), roughness, metalness, micro: [roughness noise, bump]]
const STYLE = {
  panel: ['#62686d', 0.62, 0.0, [0.22, 0]],
  panelDark: ['#40464b', 0.7, 0.0, [0.2, 0]],
  glare: ['#141516', 0.93, 0.0, [0.08, 0.8]],
  lining: ['#c3bdb2', 0.86, 0.0, [0.1, 0]],
  carpet: ['#2e3236', 1.0, 0.0, [0.0, 1.2]],
  trim: ['#4d5359', 0.6, 0.0, [0.2, 0]],
  seat: ['#353b44', 0.95, 0.0, [0.05, 1.0]],
  black: ['#18191b', 0.48, 0.0, [0.25, 0]],
  pedal: ['#2a2c2f', 0.72, 0.15, [0.2, 1.1]],
  knob: ['#1d1e20', 0.42, 0.0, [0.2, 0]],
  column: ['#2a2d31', 0.45, 0.3, [0.2, 0]],
  chrome: ['#d8d9db', 0.22, 1.0, [0.12, 0]],
  screw: ['#8c9094', 0.42, 0.85, [0.1, 0]],
  lens: ['#0b0c0d', 0.1, 0.0, [0.04, 0.0]],
  redGuard: ['#b0221c', 0.32, 0.0, [0.1, 0]],
  legend: ['#eceee8', 0.5, 0.0, [0, 0]],
};

function make(role, src) {
  const [col, rough, metal, mic] = STYLE[role];
  const m = new THREE.MeshStandardMaterial({ name: `b737:${role}`, color: new THREE.Color(col), roughness: rough, metalness: metal, side: src?.side ?? THREE.FrontSide });
  if (mic[0] || mic[1]) micro(m, mic[0], mic[1]);
  m.userData.role = role;
  return m;
}

// per-vertex baked occlusion (attribute _occ: 0 open .. 1 closed; a mesh without it reads 0): darkens the sky / bounce
// light fully and the direct light and panel flood partly (the sun shadow map is too coarse for contact shadows)
const AO = { value: 1 };
function aoPatch(m) {
  if (!m?.isMeshStandardMaterial || m.userData.aoPatched || m.transparent) return;
  m.userData.aoPatched = true;
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  const lit = m.userData.role === 'legend' ? 0.0 : 0.55;
  m.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    sh.uniforms.uAO = AO;
    sh.vertexShader = 'attribute float _occ;\nvarying float vOcc;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvOcc = _occ;');
    sh.fragmentShader = 'varying float vOcc;\nuniform float uAO;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
	{ float ao = clamp(1.0 - 1.15 * uAO * vOcc, 0.12, 1.0); ao = ao * ao * (3.0 - 2.0 * ao);
	  reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao;
	  reflectedLight.directDiffuse *= mix(1.0, ao, 0.4); reflectedLight.directSpecular *= mix(1.0, ao, 0.7);
	  totalEmissiveRadiance *= mix(1.0, ao, ${lit.toFixed(2)}); }`);
  };
  m.customProgramCacheKey = () => 'b737ao|' + prevKey;
  m.needsUpdate = true;
}

export class B737Look {
  constructor() {
    this.mats = {};
    this.legends = null;
    this.flood = [];
    this.k = -1;
  }

  _mat(role, src) { return (this.mats[role] ??= make(role, src)); }

  restyle(model) {
    const box = new THREE.Box3(), size = new THREE.Vector3();
    model.updateMatrixWorld(true);
    model.traverse((o) => {
      if (!o.isMesh) return;
      const src = o.material, name = src?.name || '';
      let role = ROLE[name];
      if (/^Text/.test(o.name)) role = 'legend';
      if (name === 'Material.048') {
        // the same light grey is used for the seats (big) and the rotary knobs (small)
        box.setFromObject(o).getSize(size);
        role = Math.max(size.x, size.y, size.z) > 0.12 ? 'seat' : 'knob';
      }
      if (!role) {
        // untagged neutral mid greys are panel pieces; leave colours (labels, lamps, placards) alone
        const c = src?.color;
        if (c && Math.abs(c.r - c.g) < 0.02 && Math.abs(c.g - c.b) < 0.02 && c.r > 0.12 && c.r < 0.5 && !src.vertexColors) {
          box.setFromObject(o).getSize(size);
          if (Math.max(size.x, size.y, size.z) > 0.08) role = 'panel';
        }
      }
      if (!role) {
        if (src?.isMeshStandardMaterial && !src.userData.b737) { src.userData.b737 = true; src.roughness = Math.min(src.roughness, 0.75); }
        return;
      }
      o.material = this._mat(role, src);
    });
    // baked AO (tools/gltf/b737_aobake.mjs → per-vertex _occ) on every opaque material of the pit
    model.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) aoPatch(m); });
    this.legends = this.mats.legend || null;
    if (this.legends) { this.legends.emissive = new THREE.Color(0xfff1d6); this.legends.emissiveIntensity = 0; }
    // a faint fill on the panel paint only (the real flood comes from the lights in floodLights())
    for (const r of ['panel', 'panelDark', 'trim']) if (this.mats[r]) this.flood.push(this.mats[r]);
    for (const m of this.flood) m.emissive = m.color.clone().lerp(new THREE.Color(0xffe2b8), 0.2);
    for (const m of this.flood) m.emissiveIntensity = 0;
    return this;
  }

  // Dzus fasteners: four slotted quarter-turn screws in the corners of every rectangular panel module (the real 737
  // panels are built from such modules). The module face = the biggest flat face of a panel-coloured mesh that faces
  // the crew; placed as ONE InstancedMesh (group frame). meshes: [{o}] not taken by controls, eye: body point.
  fasteners(meshes, group, eye) {
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
    const spots = [], seen = new Set(), seam = [], seamN = [];
    for (const { o } of meshes) {
      const role = o.material?.userData?.role;
      if (role !== 'panel' && role !== 'panelDark') continue;
      const g = o.geometry, pos = g.attributes.position, idx = g.index;
      const nt = (idx ? idx.count : pos.count) / 3;
      if (nt > 4000) continue;
      const M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      // world triangles, area-weighted normal buckets
      const T = [], buckets = new Map();
      const ctr = new THREE.Vector3();
      for (let t = 0; t < nt; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(M); b.fromBufferAttribute(pos, i1).applyMatrix4(M); c.fromBufferAttribute(pos, i2).applyMatrix4(M);
        n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
        const ar = n.length() / 2; if (ar < 1e-9) continue;
        n.normalize();
        ctr.copy(a).add(b).add(c).multiplyScalar(1 / 3);
        if (n.dot(e1.subVectors(eye, ctr).normalize()) < 0.25) continue;
        T.push({ a: a.clone(), b: b.clone(), c: c.clone(), n: n.clone(), ar });
        const k = `${Math.round(n.x * 20)},${Math.round(n.y * 20)},${Math.round(n.z * 20)}`;
        buckets.set(k, (buckets.get(k) || 0) + ar);
      }
      if (!T.length) continue;
      let bk = null, bA = 0;
      for (const [k, v] of buckets) if (v > bA) { bA = v; bk = k; }
      const N = new THREE.Vector3(...bk.split(',').map(Number)).normalize();
      // refine the normal, collect the face
      const F = T.filter((t) => t.n.dot(N) > 0.99);
      const NN = new THREE.Vector3(); let A = 0;
      for (const t of F) { NN.addScaledVector(t.n, t.ar); A += t.ar; }
      NN.normalize();
      const U = (Math.abs(NN.dot(X)) < 0.8 ? X.clone() : Y.clone()).addScaledVector(NN, -NN.dot(Math.abs(NN.dot(X)) < 0.8 ? X : Y)).normalize();
      const V = new THREE.Vector3().crossVectors(NN, U);
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, d = 0;
      for (const t of F) for (const p of [t.a, t.b, t.c]) { const u = p.dot(U), v = p.dot(V); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); d = Math.max(d, p.dot(NN)); }
      const w = u1 - u0, h = v1 - v0;
      if (w < 0.06 || h < 0.045 || w > 0.75 || h > 0.5 || A / (w * h) < 0.86) continue;
      // module seam: a thin dark line just inside the face outline (the gap between neighbouring modules)
      {
        const sw = 0.0012, e = 0.0004, o = d + 0.00025;
        const P = (u, v) => new THREE.Vector3().addScaledVector(U, u).addScaledVector(V, v).addScaledVector(NN, o);
        const quad = (a0, a1, a2, a3) => { for (const q of [a0, a1, a2, a0, a2, a3]) { seam.push(q.x, q.y, q.z); seamN.push(NN.x, NN.y, NN.z); } };
        quad(P(u0 + e, v0 + e), P(u1 - e, v0 + e), P(u1 - e, v0 + e + sw), P(u0 + e, v0 + e + sw));
        quad(P(u0 + e, v1 - e - sw), P(u1 - e, v1 - e - sw), P(u1 - e, v1 - e), P(u0 + e, v1 - e));
        quad(P(u0 + e, v0 + e), P(u0 + e + sw, v0 + e), P(u0 + e + sw, v1 - e), P(u0 + e, v1 - e));
        quad(P(u1 - e - sw, v0 + e), P(u1 - e, v0 + e), P(u1 - e, v1 - e), P(u1 - e - sw, v1 - e));
      }
      const ins = 0.0085;
      for (const [u, v] of [[u0 + ins, v0 + ins], [u1 - ins, v0 + ins], [u0 + ins, v1 - ins], [u1 - ins, v1 - ins]]) {
        const p = new THREE.Vector3().addScaledVector(U, u).addScaledVector(V, v).addScaledVector(NN, d + 0.0002);
        const key = `${Math.round(p.x * 150)},${Math.round(p.y * 150)},${Math.round(p.z * 150)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        spots.push({ p, n: NN.clone() });
      }
    }
    if (!spots.length) return 0;
    if (seam.length) {
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(seam, 3));
      sg.setAttribute('normal', new THREE.Float32BufferAttribute(seamN, 3));
      const sm = new THREE.MeshStandardMaterial({ name: 'b737:seam', color: 0x16181a, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
      sm.userData.noWorld = true;
      const me = new THREE.Mesh(sg, sm);
      me.name = 'b737-seams';
      me.receiveShadow = true;
      group.add(me);
    }
    // slotted head: low cylinder, cap UVs planar -> slot drawn across the texture centre
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g2 = cv.getContext('2d');
    const gr = g2.createRadialGradient(28, 26, 4, 32, 32, 32); gr.addColorStop(0, '#9aa0a5'); gr.addColorStop(1, '#5d6368');
    g2.fillStyle = gr; g2.fillRect(0, 0, 64, 64);
    g2.fillStyle = '#1b1d1f'; g2.fillRect(6, 28, 52, 8);
    g2.fillStyle = 'rgba(255,255,255,0.25)'; g2.fillRect(6, 36, 52, 2);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const geo = new THREE.CylinderGeometry(0.0036, 0.0039, 0.0011, 14, 1, false);
    geo.rotateX(Math.PI / 2); // axis along +z
    const mat = new THREE.MeshStandardMaterial({ name: 'b737:dzus', map: tex, roughness: 0.42, metalness: 0.55 });
    mat.userData.noWorld = true;
    const im = new THREE.InstancedMesh(geo, mat, spots.length);
    const q = new THREE.Quaternion(), qs = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), one = new THREE.Vector3(1, 1, 1), m4 = new THREE.Matrix4();
    spots.forEach((s, i) => {
      q.setFromUnitVectors(Z, s.n).multiply(qs.setFromAxisAngle(Z, ((i * 2.399) % 3.1416)));
      im.setMatrixAt(i, m4.compose(s.p, q, one));
    });
    im.name = 'b737-dzus';
    im.receiveShadow = true;
    im.userData.noLOD = true;
    group.add(im);
    this.dzus = im;
    return spots.length;
  }

  // display glass: black, additive → only the sun / sky reflection is added over the live screen
  glass(parent, screens) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.06, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.55 });
    mat.userData.noWorld = true;
    for (const s of Object.values(screens)) {
      const me = s.mesh;
      const g = new THREE.Mesh(me.geometry, mat);
      g.position.copy(me.position);
      g.rotation.copy(me.rotation);
      g.translateZ(0.0012);
      g.renderOrder = 2;
      parent.add(g);
    }
  }

  // night flood like the real deck: strip lights under the glareshield wash the main panel and pedestal, a dim dome
  // light above the centre console; no shadows (cheap), off (intensity 0) by day
  floodLights(group) {
    this.lamps = [];
    for (const x of [-0.42, 0.42]) {
      const l = new THREE.SpotLight(0xffe4c0, 0, 1.7, 1.0, 0.9, 2);
      l.position.set(x, 0.6, -16.4);
      l.target.position.set(x * 0.85, 0.18, -16.6);
      group.add(l, l.target);
      this.lamps.push([l, 1.25]);
    }
    const dome = new THREE.PointLight(0xffe9cc, 0, 2.2, 2);
    dome.position.set(0, 1.12, -15.95);
    group.add(dome);
    this.lamps.push([dome, 0.18]);
  }

  // k: 0 day .. 1 dark; lights: panel / flood knobs on
  night(k, lit = true) {
    const v = lit ? k : 0;
    if (Math.abs(v - this.k) < 0.01) return;
    this.k = v;
    if (this.legends) this.legends.emissiveIntensity = 2.4 * v;
    for (const m of this.flood) m.emissiveIntensity = 0.05 * v;
    for (const [l, i] of this.lamps || []) l.intensity = i * v;
  }
}
