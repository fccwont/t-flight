// Lockheed SR-71A Blackbird visuals: Sketchfab glTF (assets/models/sr71.glb, "Lockheed SR-71 Blackbird" by helijah,
// Sketchfab Standard license). The file is a handful of merged meshes with no animation, so every moving part is
// picked out here (connected components by position, inner elevons clipped out of the airframe skin with
// meshsplit.js) and driven from the flight model:
//   - 4 elevons (pitch + roll), the two all-moving canted fins (yaw) about their spindles
//   - landing gear: the 3-wheel main bogies swing inboard into the fuselage, the nose leg forward; outer main doors
//     ride on the legs, the nose doors close over the well; oleos compress, wheels roll, nose wheel steers
//   - inlet spikes translate aft with Mach (fully forward below M1.6, 0.66 m aft at M3.2)
//   - afterburner plumes with shock diamonds, a dull heat glow on the nacelles / tail cone at high Mach
//   - drag chute (the model's own deployed chute) blossoms behind the tail when the "speedbrake" (= chute) is
//     pulled on the ground / below 200 kt, collapses after the rollout and is jettisoned above 220 kt
// Everything is baked into the body frame (FS.SR71.modelToBody: body = (-mz, my + 0.9, mx - 5.25)).
import { loadF16Parts } from './f16parts.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { splitRegions, components, pickTris } from './meshsplit.js';
import { SR71Cockpit } from './sr71cockpit.js';
import { SR71Office } from './sr71office.js';

const DEG = Math.PI / 180, KT = 1.943844;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const _eye = new THREE.Vector3();
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
export const SR71MODEL = { url: 'assets/models/sr71.glb' };
export const SR71CREDITS = '3D model (Sketchfab Standard): "Lockheed SR-71 Blackbird" — helijah (sketchfab.com/helijah), https://sketchfab.com/3d-models/lockheed-sr-71-blackbird-1850c7bb7ac54902bd9868381ff8b652 · Cockpit: own model after the declassified flight manual SR-71A-1; shell of the tub and the instruments of the older cockpit: FlightGear FGAddon "Lockheed-SR71" — Emmanuel Baranger (helijah), GPL-2.0-or-later, https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/Lockheed-SR71/';

// body-frame layout (metres)
const MAIN = { pivotY: -0.12, pivotZ: 1.15, x: 2.24, wheelY: -1.795, wheelZ: 1.24 };
const NOSE = { pivot: [0, -0.3, -11.12], wheel: [0, -1.805, -11.095] };
const ENG = { x: 4.2, y: 0.42, nozzleZ: 8.82 };
// inner trailing edge between fuselage and nacelle: z of the edge at |x|
const TE_IN = (x) => 9.68 - 0.4565 * (x - 1.0);

function dotTex(soft = 0.5) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(soft, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// J58 plume: round, long, blue-white core with strong shock diamonds in full afterburner
const PLUME_VS = /* glsl */ `
  varying vec3 vP;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }`;
const PLUME_FS = /* glsl */ `
  uniform float uAB, uTime, uLayer, uThin;
  varying vec3 vP;
  #include <logdepthbuf_pars_fragment>
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    #include <logdepthbuf_fragment>
    float t = clamp(vP.z, 0.0, 1.0);
    float dia = pow(0.5 + 0.5 * cos(t * 6.0 * 6.2832 * (1.0 - 0.3 * t)), 8.0) * (1.0 - t) * uAB;
    float flick = 0.88 + 0.12 * hash(floor(uTime * 45.0) + uLayer * 5.0);
    float fade = pow(1.0 - t, 1.3);
    vec3 core = mix(vec3(0.85, 0.9, 1.0), vec3(1.0, 0.72, 0.45), uLayer);
    vec3 outer = mix(vec3(1.0, 0.5, 0.15), vec3(0.9, 0.3, 0.1), t);
    vec3 col = mix(core, outer, smoothstep(0.05, 0.8, t + 0.4 * uLayer));
    // thin air at altitude: a long, transparent, mostly-diamond plume
    float a = fade * flick * uAB * ((0.3 + 1.2 * dia) * (1.0 - 0.5 * uLayer)) * (1.0 - 0.45 * uThin);
    gl_FragColor = vec4(col * (0.8 + 2.0 * dia), clamp(a, 0.0, 1.0));
  }`;
function makePlume() {
  const g = new THREE.Group(), layers = [];
  for (let i = 0; i < 3; i++) {
    const r0 = 0.5 - i * 0.1;
    const geo = new THREE.CylinderGeometry(r0 * (0.45 + 0.25 * i), r0, 1, 28, 16, true);
    geo.rotateX(Math.PI / 2); // axis along z, height 1 -> z 0..1
    geo.translate(0, 0, 0.5);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uAB: { value: 0 }, uTime: { value: 0 }, uLayer: { value: i / 2 }, uThin: { value: 0 } },
      vertexShader: PLUME_VS, fragmentShader: PLUME_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.renderOrder = 10;
    g.add(m); layers.push(m);
  }
  g.userData.layers = layers;
  return g;
}

export class SR71Aircraft {
  constructor({ scene, renderer, world, fm, quality }) {
    Object.assign(this, { scene, renderer, world, fm, quality });
    this.root = new THREE.Group();
    this.root.name = 'sr71';
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.eye = new THREE.Vector3(...fm.spec.pilotEye);
    this.inside = false;
    this.fx = [];
    this.dot = dotTex(0.35);
    this.smokeTex = dotTex(0.6);
    this.surf = {};
    this.spikePos = 0;
    this.chute = { state: 'stowed', t: 0, bloom: 0 }; // stowed | deploy | open | collapse | gone
    this.heat = { value: 0 };
  }

  async load(progress = () => {}) {
    const gltf = await new GLTFLoader().loadAsync(SR71MODEL.url, (e) => e.total && progress(e.loaded / e.total, 'SR-71 modeli yükleniyor…'));
    const src = gltf.scene;
    src.updateMatrixWorld(true);
    const xf = this.fm.spec.modelToBody;
    const B = new THREE.Matrix4().compose(new THREE.Vector3(...xf.offset), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), xf.rotY), new THREE.Vector3(1, 1, 1));
    const M = (this.model = new THREE.Group());
    M.name = 'sr71-model';
    this.body.add(M);
    const baked = [];
    src.traverse((o) => {
      if (!o.isMesh && !o.isLineSegments && !o.isLine) return;
      if (!o.isMesh) return; // stray line segment
      baked.push({ name: o.name, geo: o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(B, o.matrixWorld)), mat: o.material });
    });
    this._materials(baked);
    const mk = (geo, mat, parent = M) => { const me = new THREE.Mesh(geo, mat); me.castShadow = me.receiveShadow = true; parent.add(me); return me; };
    const byName = (n) => baked.find((b) => b.name === n);
    const cen = new THREE.Vector3(), size = new THREE.Vector3();
    const used = new Set();
    // cockpit furniture (seat, panel, instruments, consoles) -> cockpit group, shown near / inside
    this.pitMeshes = [];
    for (const b of baked) {
      if (/_(panel|seat|interior|ai|ai2|altimeter|aoa|asi|clock|divers|egt|fuel|fuelflow|hsi|mach|mag-compass|oilpressure|oiltemp|radar|rpm|trim|vsi)\.png$/.test(b.mat.name)) {
        this.pitMeshes.push(mk(b.geo, b.mat)); used.add(b);
      }
    }
    // ---------------- landing gear groups ----------------
    const G = {};
    for (const [sd, s] of [['L', -1], ['R', 1]]) {
      const leg = new THREE.Group(); leg.position.set(s * MAIN.x, MAIN.pivotY, MAIN.pivotZ); M.add(leg);
      const oleo = new THREE.Group(); leg.add(oleo);
      const spin = new THREE.Group(); spin.position.set(0, MAIN.wheelY - MAIN.pivotY, MAIN.wheelZ - MAIN.pivotZ); oleo.add(spin);
      G[sd] = { leg, oleo, spin, side: s, origin: leg.position.clone() };
    }
    {
      const leg = new THREE.Group(); leg.position.set(...NOSE.pivot); M.add(leg);
      const steer = new THREE.Group(); leg.add(steer);
      const oleo = new THREE.Group(); steer.add(oleo);
      const spin = new THREE.Group(); spin.position.set(0, NOSE.wheel[1] - NOSE.pivot[1], NOSE.wheel[2] - NOSE.pivot[2]); oleo.add(spin);
      G.N = { leg, steer, oleo, spin, origin: leg.position.clone() };
    }
    this.gear = G;
    // attach a piece (body-frame geometry) to a group: the mesh is offset by the group's body position
    const attach = (geo, mat, grp) => {
      const me = mk(geo, mat, grp);
      const p = new THREE.Vector3(); grp.updateMatrixWorld(true);
      // grp world == body here (root at the origin while loading)
      grp.getWorldPosition(p);
      const q = grp.getWorldQuaternion(new THREE.Quaternion());
      me.position.copy(p).negate().applyQuaternion(q.clone().invert());
      return me;
    };
    this.noseDoors = [];
    this.elevPieces = { L: null, R: null };
    this.finPieces = [];
    this.spikes = [];
    // per mesh: split into connected components and route them
    for (const name of ['Object_29', 'Object_30', 'Object_31', 'Object_32']) {
      const b = byName(name);
      if (!b) continue;
      used.add(b);
      const comps = components(b.geo, 1e-3);
      const rest = [];
      const groups = new Map(); // target -> tris
      const add = (key, tris) => { (groups.get(key) || groups.set(key, []).get(key)).push(...tris); };
      for (const c of comps) {
        c.box.getCenter(cen); c.box.getSize(size);
        const n = c.tris.length, ax = Math.abs(cen.x), sd = cen.x < 0 ? 'L' : 'R';
        const isNose = Math.abs(cen.z + 11.1) < 0.45 && ax < 0.4 && cen.y < -0.25;
        const isMain = Math.abs(cen.z - 1.2) < 0.45 && ax > 1.9 && ax < 2.8 && cen.y < -0.1 && c.box.max.y < 0.15;
        if (name === 'Object_29' && n > 2000) { rest.push(...c.tris); continue; } // airframe: handled below
        if ((name === 'Object_29' || name === 'Object_30') && n === 1600 && size.y > 0.6) {
          // tires
          if (ax < 0.5) add('N.spin', c.tris); else add(sd + '.spin', c.tris);
          continue;
        }
        if (name === 'Object_29' && n < 80 && n > 40 && cen.y < 0.5 && Math.abs(cen.z + 3.1) < 1.4 && ax > 3.2 && ax < 5.3) { add('spike' + sd, c.tris); continue; }
        if (name === 'Object_29' && n < 80 && n > 40 && cen.y > 2.0 && ax > 3.2) { add('fin' + sd, c.tris); continue; }
        if (name === 'Object_31' && n > 60 && n < 90 && ax < 0.1 && Math.abs(cen.z + 15.48) < 0.2) { add('canopy', c.tris); continue; }
        if (name === 'Object_31' && n === 84 && ax > 4.8) { add('elevO' + sd, c.tris); continue; }
        if (name === 'Object_31' && n === 60 && Math.abs(cen.z + 11.98) < 0.6 && ax > 0.3 && ax < 0.6) { add('ndoor' + sd, c.tris); continue; }
        if (isNose) { add(cen.y < -1.0 ? 'N.oleo' : 'N.leg', c.tris); continue; }
        if (isMain) { add(sd + (cen.y < -1.0 && size.y < 0.9 ? '.oleo' : '.leg'), c.tris); continue; }
        if (name === 'Object_32') { add(sd + '.leg', c.tris); continue; }
        rest.push(...c.tris);
      }
      for (const [key, tris] of groups) {
        const geo = pickTris(b.geo, tris);
        const [k, part] = key.split('.');
        if (part) { attach(geo, b.mat, G[k][part]); continue; }
        if (key.startsWith('spike')) {
          const me = mk(geo, b.mat);
          this.spikes.push(me);
        } else if (key.startsWith('fin')) this.finPieces.push({ geo, mat: b.mat, side: key.endsWith('L') ? -1 : 1 });
        else if (key.startsWith('elevO')) this.elevPieces[key.slice(-1)] = { geo, mat: b.mat };
        else if (key === 'canopy') this._canopyPart(mk(geo, b.mat));
        else if (key.startsWith('ndoor')) this.noseDoors.push({ geo, mat: b.mat, s: key.endsWith('L') ? -1 : 1 });
      }
      if (name === 'Object_29') {
        // airframe skin: clip the inboard elevons out of the trailing edge between fuselage and nacelles
        const geo = pickTris(b.geo, rest);
        const regs = [-1, 1].map((s) => ({ name: s < 0 ? 'L' : 'R', s, poly: [[s * 1.25, TE_IN(1.25) - 1.35], [s * 3.0, TE_IN(3.0) - 1.35], [s * 3.0, TE_IN(3.0) + 0.6], [s * 1.25, TE_IN(1.25) + 0.6]] }));
        const sp = splitRegions(geo, regs);
        this.airframe = mk(sp.rest, b.mat);
        for (const r of regs) this._hinged('elevI' + r.name, sp.parts[r.name], b.mat, [r.s * 1.25, TE_IN(1.25) - 1.35], [r.s * 3.0, TE_IN(3.0) - 1.35]);
      } else if (rest.length) mk(pickTris(b.geo, rest), b.mat);
    }
    // outer elevons: hinge along their leading edge
    for (const sd of ['L', 'R']) {
      const p = this.elevPieces[sd];
      if (!p) continue;
      const pa = p.geo.attributes.position;
      let zmin = 1e9;
      for (let i = 0; i < pa.count; i++) zmin = Math.min(zmin, pa.getZ(i));
      let a = null, c = null;
      for (let i = 0; i < pa.count; i++) {
        if (pa.getZ(i) > zmin + 0.25) continue;
        const v = [pa.getX(i), pa.getZ(i)];
        if (!a || Math.abs(v[0]) < Math.abs(a[0])) a = v;
        if (!c || Math.abs(v[0]) > Math.abs(c[0])) c = v;
      }
      this._hinged('elevO' + sd, p.geo, p.mat, a, c);
    }
    // all-moving fins: spindle from the root (40 % chord) up the fin span
    for (const f of this.finPieces) {
      f.geo.computeBoundingBox();
      const bb = f.geo.boundingBox, pa = f.geo.attributes.position;
      let root = [0, 0, 0], tip = [0, 0, 0], nr = 0, nt = 0;
      for (let i = 0; i < pa.count; i++) {
        const v = [pa.getX(i), pa.getY(i), pa.getZ(i)];
        if (v[1] < bb.min.y + 0.15) { root[0] += v[0]; root[1] += v[1]; root[2] += v[2]; nr++; }
        if (v[1] > bb.max.y - 0.15) { tip[0] += v[0]; tip[1] += v[1]; tip[2] += v[2]; nt++; }
      }
      root = root.map((v) => v / Math.max(nr, 1)); tip = tip.map((v) => v / Math.max(nt, 1));
      const pivot = new THREE.Group(); pivot.position.set(...root); M.add(pivot);
      const me = mk(f.geo, f.mat, pivot); me.position.set(-root[0], -root[1], -root[2]);
      const axis = new THREE.Vector3(tip[0] - root[0], tip[1] - root[1], tip[2] - root[2]).normalize();
      this.surf['fin' + (f.side < 0 ? 'L' : 'R')] = { pivot, axis, sign: 1 };
    }
    // nose gear doors: hinged on their top outer edge, close inboard over the well
    for (const d of this.noseDoors) {
      d.geo.computeBoundingBox();
      const bb = d.geo.boundingBox, hx = d.s < 0 ? bb.min.x : bb.max.x;
      const piv = new THREE.Group(); piv.position.set(hx, bb.max.y, 0); M.add(piv);
      const me = mk(d.geo, d.mat, piv); me.position.set(-hx, -bb.max.y, 0);
      d.piv = piv;
    }
    // spikes translate along the nacelle axis
    for (const s of this.spikes) s.userData.z0 = s.position.z;
    // drag chute: the model's own (deployed) chute, scaled from its compartment on the spine
    const chute = byName('Object_34');
    if (chute) {
      used.add(chute);
      chute.geo.computeBoundingBox();
      const bb = chute.geo.boundingBox;
      const anchor = new THREE.Vector3(0, 1.1, 4.76);
      const g = new THREE.Group(); g.position.copy(anchor); M.add(g); this.chuteHome = M; this.chuteAt = anchor;
      const m = chute.mat; m.transparent = true; m.opacity = 0.96; m.side = THREE.DoubleSide; m.depthWrite = true;
      m.color?.setRGB(0.85, 0.82, 0.74);
      const me = mk(chute.geo, m, g); me.position.copy(anchor).negate(); me.castShadow = true;
      this.chuteG = g;
      this.chuteLen = bb.max.z - anchor.z;
      g.visible = false;
    }
    // canopy glass: dark tinted outside, a light filter from inside
    for (const b of baked) {
      if (used.has(b)) continue;
      const me = mk(b.geo, b.mat);
      if (b.mat.name === 'Transparent') {
        b.mat.transparent = true; b.mat.opacity = 0.35; b.mat.depthWrite = false; b.mat.roughness = 0.05; b.mat.metalness = 0.5;
        b.mat.color?.setRGB(0.35, 0.36, 0.38); me.renderOrder = 6; me.castShadow = false;
        me.userData.outMat = b.mat;
        me.userData.inMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.92, 0.92, 0.9), transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide });
        (this.canopyGlass ||= []).push(me);
        this.pitMeshes.push(me);
      }
    }
    this._buildFx();
    // front office after the flight manual (sr71office.js); ?pit=old: the cockpit before December 2026, also taken when the new one fails to load
    const P = { fm: this.fm, body: this.body, eye: this.eye, world: this.world, renderer: this.renderer, scene: this.scene, ac: this };
    if (new URLSearchParams(location.search).get('pit') !== 'old') try { const o = new SR71Office(P); await o.load(this.renderer, (e) => progress(0.5 + 0.5 * e, 'SR-71 kokpiti yükleniyor…')); this.body.add(o.group); this.cockpit = this.office = o; } catch (e) { console.error('SR-71 office', e); }
    // the mesh of the canopy glass also holds the glasses of the model's old dials (they would float in front of the new panel) and the
    // panes of the windshield: only the side panes open with the canopy
    if (this.office) for (const me of [...(this.canopyGlass || [])]) {
      const L = components(me.geometry, 1e-3).filter((c) => c.box.getSize(size).length() > 0.3), side = L.filter((c) => c.box.getCenter(cen).z > -16), g = me.geometry;
      const p = me.clone(); p.userData = me.userData; p.geometry = pickTris(g, side.flatMap((c) => c.tris)); this._canopyPart(p); this.canopyGlass.push(p); this.pitMeshes.push(p);
      me.geometry = pickTris(g, L.filter((c) => !side.includes(c)).flatMap((c) => c.tris));
    }
    if (!this.cockpit) {
      await loadF16Parts();
      this.cockpit = new SR71Cockpit(P);
      this.cockpit.build();
      // FlightGear front-panel instruments (GPL, helijah): gauge-for-gauge over the procedural office
      try { await this.cockpit.loadFG(); } catch (e) { console.warn('SR-71 FG instruments unavailable, keeping the canvas dials', e); }
    }
    this.cockpit.group.visible = false;
    this.scene.add(this.root);
    progress(1, 'SR-71 hazır');
  }

  // part of the opening canopy: hinge at its rear upper edge (same as in sr71office.js); it stays shut with the older cockpit
  _canopyPart(me) {
    const H = [0, 1.069, -14.866]; if (!this.canopyPiv) { this.canopyPiv = new THREE.Group(); this.canopyPiv.position.set(...H); this.model.add(this.canopyPiv); }
    me.position.set(-H[0], -H[1], -H[2]); this.canopyPiv.add(me);
  }

  // a surface clipped / picked out of the skin, hinged on the line a -> b given in the (x, z) plane (y = mid-thickness)
  _hinged(name, geo, mat, a, b) {
    const pa = geo.attributes.position;
    const near = (p) => { let s = 0, n = 0; for (let i = 0; i < pa.count; i++) if (Math.abs(pa.getX(i) - p[0]) < 0.4) { s += pa.getY(i); n++; } return n ? s / n : 0; };
    const p0 = new THREE.Vector3(a[0], near(a), a[1]), p1 = new THREE.Vector3(b[0], near(b), b[1]);
    const pivot = new THREE.Group(); pivot.position.copy(p0); this.model.add(pivot);
    const me = new THREE.Mesh(geo, mat); me.castShadow = me.receiveShadow = true; me.position.copy(p0).negate(); pivot.add(me);
    const axis = p1.clone().sub(p0).normalize();
    const box = new THREE.Box3().setFromBufferAttribute(pa), c = box.getCenter(new THREE.Vector3()).sub(p0);
    const moved = c.clone().applyAxisAngle(axis, 0.2).y - c.y;
    this.surf[name] = { pivot, axis, sign: moved < 0 ? 1 : -1 }; // + = trailing edge down
  }

  _materials(baked) {
    const setup = (m) => { this.world?.setupMaterial?.(m); return m; };
    const heat = this.heat;
    for (const b of baked) {
      const m = b.mat;
      if (m.userData.sr) continue;
      m.userData.sr = true;
      if (m.map) m.map.anisotropy = 8;
      if (m.name === 'DefaultWhite_texture.png') {
        // titanium skin in "iron ball" black paint: slightly metallic satin, a dull glow on the hot aft nacelles
        m.roughness = 0.52; m.metalness = 0.35; m.color.setRGB(0.92, 0.94, 1.0);
        m.side = THREE.DoubleSide; // the cockpit tub is open below: from inside, the skin's back faces close it
        m.onBeforeCompile = (sh) => {
          sh.uniforms.uHeat = heat;
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPB = position;');
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPB; uniform float uHeat;')
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
              // nacelle afterbodies / ejector shrouds only (below the fins), strongest at the nozzles
              float hot = uHeat * smoothstep(5.0, 8.8, vPB.z) * (1.0 - smoothstep(1.05, 1.35, vPB.y)) * smoothstep(3.1, 3.5, abs(vPB.x)) * (1.0 - smoothstep(5.0, 5.4, abs(vPB.x)));
              totalEmissiveRadiance += vec3(0.5, 0.12, 0.03) * hot * hot * 0.12;`);
        };
        m.customProgramCacheKey = () => 'sr71-skin';
      }
      setup(m);
    }
  }

  _buildFx() {
    const L = (color, pos, size = 0.4) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.fromArray(pos); s.scale.setScalar(size); this.body.add(s); return s;
    };
    this.lightsNav = [L(0xff2a1a, [-8.4, -0.3, 8.0]), L(0x22ff55, [8.4, -0.3, 8.0]), L(0xffffff, [0, -0.2, 11.7], 0.3)];
    this.strobes = [L(0xff3020, [0, 1.3, -2.0], 0.8), L(0xff3020, [0, -1.55, 0.5], 0.8)];
    this.landSpot = new THREE.SpotLight(0xfff4e0, 0, 500, 0.28, 0.5, 1.5);
    this.landSpot.position.set(0, -1.7, -11.6);
    this.landSpot.target.position.set(0, -10, -80);
    this.body.add(this.landSpot, this.landSpot.target);
    this.plumes = [-1, 1].map((s) => { const p = makePlume(); p.position.set(s * ENG.x, ENG.y, ENG.nozzleZ); this.body.add(p); return p; });
    this.trails = this.fm.spec.engines.map((e) => {
      const n = 200, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6 * 3), 3));
      const mat = new THREE.PointsMaterial({ map: this.smokeTex, color: 0xffffff, size: 5, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.scene.add(pts);
      return { pts, n, list: [], src: new THREE.Vector3(e.pos[0], ENG.y, ENG.nozzleZ + 2), t: 0 };
    });
  }

  reset() {
    for (const f of this.fx) this.scene.remove(f.s);
    this.fx = [];
    this.boom = false;
    for (const t of this.trails) t.list = [];
    this.model.visible = true;
    this.chute = { state: 'stowed', t: 0, bloom: 0 };
    this._packChute();
  }

  setInterior(inside) {
    this.inside = inside; this._glass();
  }
  // clear panes from the seat and for somebody who looks into the open cockpit
  _glass() { const on = this.inside || !!this.lookIn; if (on !== !!this._clear) { this._clear = on; for (const o of this.canopyGlass || []) o.material = on ? o.userData.inMat : o.userData.outMat; } }

  _set(name, deg) { const h = this.surf[name]; if (h) h.pivot.quaternion.setFromAxisAngle(h.axis, deg * DEG * h.sign); }

  // s: { gearPos, sb, flap, ab, abLit, n2, lights, landLight, night, simTime, paused, camDist, onGround, cockpit }
  update(dt, s) {
    const fm = this.fm, G = this.gear;
    this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
    this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const sf = fm.surf, mach = fm.mach || 0;
    // elevons: + elevator = nose up -> TE up; + aileron = roll right -> left TE down
    const el = -sf.elevator * 20, ai = sf.aileron * 18, droop = (s.flap || 0) * 4;
    this._set('elevIL', el + ai * 0.6 + droop); this._set('elevIR', el - ai * 0.6 + droop);
    this._set('elevOL', el + ai + droop); this._set('elevOR', el - ai + droop);
    // all-moving fins (yaw): + rudder = nose right -> trailing edges to the right
    const fin = clamp(sf.rudder || 0, -1, 1) * 15 * DEG;
    for (const k of ['finL', 'finR']) { const h = this.surf[k]; if (h) h.pivot.quaternion.setFromAxisAngle(h.axis, fin * Math.sign(h.axis.y)); }
    // inlet spikes: forward below M1.6, 0.66 m aft at M3.2 (26 in, as the real inlet control)
    const spikeT = clamp((mach - 1.6) / 1.6, 0, 1);
    this.spikePos += (spikeT - this.spikePos) * Math.min(1, dt * 0.8);
    for (const sp of this.spikes) sp.position.z = this.spikePos * 0.66;
    // landing gear (gp 0 up .. 1 down): nose doors open first, legs swing down, nose doors stay open while down
    const gp = clamp(s.gearPos ?? 1, 0, 1), legT = ease((gp - 0.12) / 0.88), doorT = ease(gp / 0.2);
    const up = 1 - legT, gs = fm.gearState || [];
    const dmg = fm.damage || {};
    for (const sd of ['L', 'R']) {
      const g = G[sd], i = sd === 'L' ? 1 : 2;
      const collapsed = dmg[sd === 'L' ? 'leftGear' : 'rightGear'] === 'collapsed';
      g.leg.rotation.z = collapsed ? -g.side * 45 * DEG : -g.side * up * 90 * DEG;
      g.oleo.position.y = clamp((gs[i]?.compression || 0) - 0.02, 0, 0.33) * legT;
    }
    {
      const g = G.N;
      g.leg.rotation.x = dmg.noseGear === 'collapsed' ? 55 * DEG : up * 92 * DEG;
      g.oleo.position.y = clamp((gs[0]?.compression || 0) - 0.02, 0, 0.28) * legT;
      g.steer.rotation.y = legT > 0.99 ? clamp(-(fm._steer || 0), -1, 1) : 0;
    }
    for (const d of this.noseDoors) d.piv.rotation.z = -d.s * (1 - doorT) * 88 * DEG;
    if (!s.paused) {
      this.spin = this.spin || [0, 0, 0];
      for (let i = 0; i < 3; i++) this.spin[i] = (this.spin[i] + (gs[i]?.omega || 0) * dt) % (Math.PI * 2);
      G.N.spin.rotation.x = -this.spin[0]; G.L.spin.rotation.x = -this.spin[1]; G.R.spin.rotation.x = -this.spin[2];
    }
    // afterburner plumes: longer and thinner-looking up high; heat glow on the aft nacelles with Mach
    const ab = s.abLit ? 0.25 + 0.75 * (s.ab || 0) : 0;
    const thin = clamp((fm.pos[1] * 3.28084 - 30000) / 40000, 0, 1);
    for (const p of this.plumes) {
      p.visible = ab > 0.01 && !fm.damage.destroyed;
      p.scale.set(1 + 0.25 * thin, 1 + 0.25 * thin, 6 + ab * 5 + thin * 6);
      for (const l of p.userData.layers) { l.material.uniforms.uAB.value = ab; l.material.uniforms.uTime.value = s.simTime || 0; l.material.uniforms.uThin.value = thin; }
    }
    this.heat.value += (clamp((mach - 1.8) / 1.4, 0, 1) - this.heat.value) * Math.min(1, dt * 0.05);
    // drag chute (= fm speedbrake): blossoms on the ground / slow, collapses after the rollout, sheds when fast
    this._chute(dt, s);
    // lights
    const t = s.simTime || 0;
    for (const l of this.lightsNav) { l.visible = !!s.lights; l.material.opacity = s.night ? 1 : 0.55; }
    for (const l of this.strobes) l.visible = !!s.lights && (t % 1.2) < 0.07;
    this.landSpot.intensity = s.landLight && gp > 0.98 ? (s.night ? 1400 : 300) : 0;
    // contrails above ~35 000 ft (the real jet leaves long white trails up high)
    this.root.updateMatrixWorld(true);
    const alt = fm.pos[1] * 3.28084, con = fm.engineRunning === false ? 0 : clamp((alt - 35000) / 5000, 0, 1) * (1 - 0.5 * clamp((alt - 70000) / 10000, 0, 1));
    for (const tr of this.trails) {
      tr.t += dt;
      if (tr.t > 0.05 && !s.paused) {
        tr.t = 0;
        if (con > 0) { tr.list.unshift(tr.src.clone().applyMatrix4(this.body.matrixWorld)); if (tr.list.length > tr.n) tr.list.pop(); }
        else if (tr.list.length) tr.list.pop();
      }
      const arr = tr.pts.geometry.attributes.position.array, Lst = tr.list;
      let k = 0;
      for (let i = 0; i + 1 < Lst.length; i++) {
        const a = Lst[i], c = Lst[i + 1];
        for (let j = 0; j < 6; j++) { const f = j / 6; arr[k++] = a.x + (c.x - a.x) * f; arr[k++] = a.y + (c.y - a.y) * f; arr[k++] = a.z + (c.z - a.z) * f; }
      }
      tr.pts.geometry.attributes.position.needsUpdate = true;
      tr.pts.geometry.setDrawRange(0, k / 3);
      tr.pts.material.opacity += ((con * 0.55) - tr.pts.material.opacity) * Math.min(1, dt * 2);
      tr.pts.visible = tr.list.length > 1;
    }
    if (this.office && this.canopyPiv) this.canopyPiv.rotation.x = (s.canopy || 0) * 38 * DEG;
    // cockpit furniture only near / inside (the dark canopy hides it from afar)
    const near = this.inside || (s.camDist ?? 1e9) < 14;
    if (near !== this._pitShown) { this._pitShown = near; for (const m of this.pitMeshes) if (m.material?.name !== 'Transparent' && !this.canopyGlass?.includes(m)) m.visible = near && !this.office; }
    if (this.cockpit) {
      // from outside too while the canopy is open and the camera is near (camDist counts from the middle of the aircraft, 15 m behind the seat)
      const cam = globalThis.sim?.camera; this.lookIn = !this.inside && !!this.office && !!s.cockpit && (s.canopy || 0) > 0.02 && !!cam && cam.position.distanceTo(this.body.localToWorld(_eye.copy(this.eye))) < 30; this._glass();
      this.cockpit.group.visible = this.inside || this.lookIn || (s.camDist ?? 1e9) < 10;
      if (this.cockpit.group.visible) this.cockpit.update(dt, s);
    }
    if (fm.damage.destroyed && !this.boom && !this.noExplode && !s.paused) { this.boom = true; this._explode(); }
    if (this.fx.length) this._updateFx(dt);
  }

  _chute(dt, s) {
    const fm = this.fm, c = this.chute, g = this.chuteG;
    if (!g) return;
    const ias = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]) * Math.sqrt(window.FS.airDensity(fm.pos[1]) / 1.225) * KT;
    const gs = Math.hypot(fm.vel[0], fm.vel[2]) * KT;
    const want = (fm.speedbrakePos || 0) > 0.05, held = (fm.controls.speedbrake || 0) > 0.05;
    const drop = () => { Object.assign(c, { state: 'drop', t: 0, b0: g.scale.x }); this.scene.attach(g); c.y0 = g.position.y; fm.speedbrakePos = 0; };
    if (c.state === 'stowed' && want) {
      if (ias > 220) { fm.controls.speedbrake = 0; } // would shear off at once: the handle is locked out
      else { c.state = 'deploy'; c.t = 0; }
    }
    if ((c.state === 'deploy' || c.state === 'open') && (ias > 230)) { fm.controls.speedbrake = 0; drop(); } // shear pin
    if ((c.state === 'deploy' || c.state === 'open') && fm.onGround && gs < 30) { c.state = 'collapse'; c.t = 0; }
    if ((c.state === 'deploy' || c.state === 'open') && !held) drop(); // released by the pilot
    if (c.state === 'gone' && held) { fm.controls.speedbrake = 0; fm.speedbrakePos = 0; } // nothing left to pull: the handle goes back
    if (c.state === 'collapse') { fm.controls.speedbrake = 0; if (gs < 2) { c.state = 'gone'; c.t = 0; } }
    c.t += dt;
    if (c.state === 'drop') { // it stays behind, sinks to the ground and folds up
      const k = ease(c.t / 1.4), y = fm.onGround ? fm.pos[1] - fm.spec.restHeight + 0.1 : c.y0 - c.t * 7;
      g.position.y = fm.onGround ? c.y0 + (y - c.y0) * k : y;
      g.scale.set(Math.max(0.1, c.b0 * (1 - c.t / 2.6)), Math.max(0.05, c.b0 * (1 - c.t / 1.8)), 1 - 0.3 * k);
      if (c.t > 8) { this._packChute(); c.state = 'gone'; c.t = 0; }
      return;
    }
    let len = 0, bloom = 0;
    if (c.state === 'deploy') { len = ease(c.t / 0.8); bloom = ease((c.t - 0.6) / 1.1); if (c.t > 1.8) c.state = 'open'; }
    else if (c.state === 'open') { len = 1; bloom = 1 + 0.04 * Math.sin(c.t * 9) + 0.03 * Math.sin(c.t * 13.7); }
    else if (c.state === 'collapse') { len = 1; bloom = Math.max(0.25, 1 - c.t * 0.6); }
    g.visible = len > 0.01;
    if (g.visible) {
      // canopy follows the airflow: droops toward the ground as the airplane slows down
      g.scale.set(Math.max(0.05, bloom), Math.max(0.05, bloom), Math.max(0.05, len));
      const sag = c.state === 'collapse' ? clamp(c.t * 0.4, 0, 0.25) : clamp((80 - gs) / 400, 0, 0.15);
      g.rotation.x = -sag;
      g.rotation.y = Math.sin(c.t * 1.7) * 0.02;
    }
    // reset for the next landing once on the ramp / airborne again with the handle stowed
    if (c.state === 'gone' && !want && !held && (!fm.onGround || (gs < 1 && c.t > 5))) c.state = 'stowed';
  }
  // back into its compartment
  _packChute() { const g = this.chuteG; if (!g) return; this.chuteHome.add(g); g.position.copy(this.chuteAt); g.rotation.set(0, 0, 0); g.visible = false; }

  _explode() {
    const p = new THREE.Vector3(...this.fm.pos), inWater = this.fm.pos[1] < 3;
    for (let i = 0; i < 40; i++) {
      const fire = i < 24;
      const m = new THREE.SpriteMaterial({ map: this.smokeTex, color: fire ? 0xffa040 : inWater ? 0xeef4ff : 0x2b2b2b, transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: fire ? 1 : 0.7 });
      const sp = new THREE.Sprite(m);
      sp.position.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * 20, Math.random() * 3, (Math.random() - 0.5) * 20));
      sp.scale.setScalar(5); this.scene.add(sp);
      this.fx.push({ s: sp, fire, age: -Math.random() * (fire ? 0.3 : 1.5), life: fire ? 2 + Math.random() : 12 + Math.random() * 8, vel: new THREE.Vector3((Math.random() - 0.5) * 8, fire ? 5 + Math.random() * 6 : 2 + Math.random() * 3, (Math.random() - 0.5) * 8), grow: fire ? 13 : 6 });
    }
    this.model.visible = !inWater;
  }

  _updateFx(dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.age += dt;
      if (f.age < 0) { f.s.visible = false; continue; }
      f.s.visible = true;
      const k = f.age / f.life;
      if (k >= 1) { this.scene.remove(f.s); this.fx.splice(i, 1); continue; }
      f.s.position.addScaledVector(f.vel, dt); f.vel.multiplyScalar(1 - dt * 0.6);
      f.s.scale.setScalar(5 + f.grow * Math.sqrt(f.age) * 2);
      f.s.material.opacity = (f.fire ? 1 - k : 0.7 * (1 - k)) * (f.fire ? 1 : Math.min(1, f.age * 2));
    }
  }
}
