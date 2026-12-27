// Concorde (British Airways, Chatham Dockyard livery) for the civil page: exterior assets/models/concorde.glb (Sketchfab
// "Concorde 3D Model" by thomas333, CC-BY-4.0, packed by tools/gltf/pack_concorde.mjs). Same interface as
// An225Aircraft / B737Aircraft: load(progress), root, eye, update(dt, readouts), setInterior(inside), pointer(), guide(),
// resetDamage(), dispose(), nextSeat(), effects.
//
// The model has no animations and every movable part is baked into a few static meshes, so everything is rigged here:
//   - droop nose (0 / 5 / 12.5 deg, hinge low behind the nose cone) carrying the retractable visor (slides forward and
//     down into the nose before the nose droops), driven by the nose / visor lever = fm.flap (FS.CONCORDE flapNotches)
//   - 6 elevons (inner / middle / outer per side, pitch + roll mixed) and the two-section rudder, cut out of the skin
//     with meshsplit.js along the hinge lines
//   - main gear: inward retraction with the leg shortening first (the real Concorde shortens the long main legs to fit
//     the wells), bogie oleo stroke from fm.gearState, nose gear forward retraction with steering, tail bumper gear,
//     the model's closed door panels hinged open / closed around their outer edges, all 10 wheels rolling (fm omega)
//   - Olympus 593: "eyelid" secondary nozzle buckets close for reverse thrust on the ground, reheat flames (shock
//     diamonds, much brighter at night) from fm.reheat
// Model space: nose -Z, right +X, up +Y (metres / 1.02): body = S * (m - CG) (FS.CONCORDE).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { splitRegions, components, pickTris, hinge } from '../../f22/meshsplit.js';
import { glowTexture } from '../livery.js';
import { applyLivery, resolveLivery } from '../liveries.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';
import { ConcordeExterior } from './concordeExterior.js';

const MODEL_URL = new URL('../../../assets/models/concorde.glb', import.meta.url).href;
export const CONCORDECREDITS = '3D model (CC-BY-4.0): "Concorde 3D Model" — thomas333 (sketchfab.com/thomas333), https://sketchfab.com/3d-models/concorde-3d-model-d2222f34152d4850afff0124872fc9ba · flight deck (GPL-2.0+): FlightGear Concorde — Christian Le Moigne & the FlightGear Concorde contributors (BAWV12 textures)';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---- model geometry (model units) ----
const SKIN = ['Object_42', 'Object_43', 'Object_45', 'Object_46', 'Object_48', 'Object_49', 'Object_51', 'Object_52', 'Object_54'];
const HINGE_Z = 13.43; // elevon hinge line (straight across the span)
const ELEVONS = [['I', 1.65, 3.83], ['M', 6.65, 9.3], ['O', 9.3, 12.3]]; // |x| ranges
const RUD_Z = 21.8, RUD_Y = [3.75, 6.15, 8.7]; // rudder hinge z, lower / upper section split
// droop nose: everything ahead of the line (y 1.23, z -25.87) - (y 2.45, z -25.06), vertical above y 2.45; hinge low
const DROOP_PIVOT = [0, 0.98, -25.95];
const zDroop = (y) => Math.min(-25.87 + 0.664 * (y - 1.23), -25.06);
const VISOR_DOWN = [0, -0.42, -0.55];
// forward passenger door (left, L1) and service door (right, R1): plug doors cut out of the skin, (y, z) outline
// (left L1 and right R1 are painted at slightly different stations)
const DOORS = { L: { y0: 1.6, y1: 2.99, z0: -19.0, z1: -18.09, r: 0.14 }, R: { y0: 1.62, y1: 3.0, z0: -19.64, z1: -18.77, r: 0.14 } };
const doorPoly = (D) => {
  const { y0, y1, z0, z1, r } = D, c = r * 0.29;
  return [[y0 + r, z0], [y1 - r, z0], [y1 - c, z0 + c], [y1, z0 + r], [y1, z1 - r], [y1 - c, z1 - c], [y1 - r, z1], [y0 + r, z1], [y0 + c, z1 - c], [y0, z1 - r], [y0, z0 + r], [y0 + c, z0 + c]];
}; // visor travel (model units, droop-nose frame) and its slight nose-down tilt
const NOZ = [[-5.92, 0.66, 15.5], [-4.57, 0.66, 15.5], [4.57, 0.66, 15.5], [5.92, 0.66, 15.5]]; // nozzle exits (model)
const GEAR = {
  nose: { pivot: [0, 1.45, -12.95], axis: [1, 0, 0], ang: 92, axleZ: -13.11, tire: -2.22, shorten: 0 },
  left: { pivot: [-3.565, 1.25, 4.4], axis: [0, 0, 1], ang: 90, tire: -2.63, shorten: 0.36 },
  right: { pivot: [3.565, 1.25, 4.4], axis: [0, 0, 1], ang: -90, tire: -2.63, shorten: 0.36 },
  tail: { pivot: [0, 2.42, 22.48], axis: [1, 0, 0], ang: -55 },
};

// reheat flame (short, natural: a yellow-white core with faint shock diamonds, orange-blue fringe; weak in daylight)
const PLUME_VS = /* glsl */ `
  varying vec3 vP;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }`;
const PLUME_FS = /* glsl */ `
  uniform float uAB, uTime, uLayer, uDay;
  varying vec3 vP;
  #include <logdepthbuf_pars_fragment>
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    #include <logdepthbuf_fragment>
    float t = clamp(vP.z, 0.0, 1.0);
    float dia = pow(0.5 + 0.5 * cos(t * 5.0 * 6.2832 * (1.0 - 0.2 * t)), 8.0) * (1.0 - t) * smoothstep(0.02, 0.12, t);
    float flick = 0.88 + 0.12 * hash(floor(uTime * 35.0) + uLayer * 9.0);
    float fade = pow(1.0 - t, 1.8);
    vec3 core = vec3(1.0, 0.86, 0.62);
    vec3 outer = mix(vec3(1.0, 0.52, 0.2), vec3(0.45, 0.5, 0.9), 0.5 * uLayer);
    vec3 col = mix(core, outer, smoothstep(0.0, 0.8, t + 0.45 * uLayer));
    float a = uAB * fade * flick * (0.22 + 0.75 * dia) * (1.0 - 0.55 * uLayer) * mix(1.0, 0.45, uDay);
    gl_FragColor = vec4(col * (0.8 + 1.4 * dia), clamp(a, 0.0, 1.0));
  }`;

export class ConcordeAircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL, livery = 'default' } = {}) {
    this.livery = resolveLivery('concorde', livery)?.id || 'default';
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.CONCORDE;
    const sp = this.spec;
    this.S = sp.modelScale;
    [this.CGZ, this.CGY] = sp.modelCG;
    this.root = new THREE.Group();
    this.root.name = 'aircraft';
    this.eye = new THREE.Vector3(...sp.pilotEye);
    const e = this.eye;
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() },
      { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
      { name: 'Uçuş mühendisi (sağ arka, yan panel)', eye: new THREE.Vector3(0.55, e.y + 0.05, e.z + 1.5), yaw: -Math.PI / 2 },
    ];
    this.seatIndex = 0;
    this.viewPitch = -9 * DEG;
    this.inside = false;
    this.time = 0;
    this.ext = { parts: {} };
    this.surf = {};
    this.wheels = [];
    this.legs = {};
    this.doors = [];
    this.buckets = [];
    this.plumes = [];
    this.rev = [0, 0];
    this._q = new THREE.Quaternion();
    scene?.add(this.root);
  }

  // model point -> body
  B(x, y, z) { const S = this.S; return new THREE.Vector3(x * S, (y - this.CGY) * S, (z - this.CGZ) * S); }

  async load(progress = () => {}) {
    progress(0.02, 'Concorde modeli yükleniyor…');
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.7 * e.loaded) / e.total, 'Concorde modeli yükleniyor…'));
    progress(0.75, 'Hareketli yüzeyler hazırlanıyor…');
    this._build(gltf);
    if (this.livery !== 'default') await applyLivery(this.root, 'concorde', this.livery, this.renderer);
    this._buildLights();
    this._buildCockpit();
    // FlightGear Concorde flight deck (assets/models/concorde_pit.glb); the box placeholder stays only as fallback
    try {
      const { ConcordeCockpit, PIT_EYE, pitToBody } = await import('./concordeCockpit.js');
      this.cockpit = new ConcordeCockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, renderer: this.renderer });
      await this.cockpit.load((f, t) => progress(0.78 + f * 0.18, t));
      this.root.remove(this.pit);
      this.pit = null;
      const cap = pitToBody(PIT_EYE.captain), fo = pitToBody(PIT_EYE.fo), fe = pitToBody(PIT_EYE.engineer);
      this.eye.copy(cap);
      this.seats[0].eye.copy(cap);
      this.seats[1].eye.copy(fo);
      this.seats[2].eye.copy(fe);
    } catch (e) {
      console.warn('Concorde: FG cockpit unavailable', e);
      this.cockpit = null;
    }
    try {
      const ex = NOZ.map((p) => this.B(p[0], p[1], p[2] - 0.3).toArray());
      this.fx = this.effects = createJetEffects(this, ex);
    } catch (e) {
      console.warn('Concorde: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Concorde hazır');
    return this;
  }

  // ------------------------------------------------------------------------------------------------------------
  _build(gltf) {
    const src = gltf.scene;
    src.updateMatrixWorld(true);
    const mesh = {};
    src.traverse((o) => { if (o.isMesh) mesh[o.name] = o; });
    const mats = this._materials(mesh);
    // baked, float (dequantized) model-space geometry of a node
    const bake = (name) => {
      const m = mesh[name], g0 = m.geometry, g = new THREE.BufferGeometry();
      for (const [n, a] of Object.entries(g0.attributes)) {
        const s = a.itemSize, arr = new Float32Array(a.count * s), get = ['getX', 'getY', 'getZ', 'getW'];
        for (let i = 0; i < a.count; i++) for (let k = 0; k < s; k++) arr[i * s + k] = a[get[k]](i);
        g.setAttribute(n, new THREE.BufferAttribute(arr, s));
      }
      if (g0.index) g.setIndex(Array.from(g0.index.array));
      g.applyMatrix4(m.matrixWorld);
      return g.index ? g.toNonIndexed() : g;
    };
    const S = this.S, M = new THREE.Group();
    M.scale.setScalar(S);
    M.position.set(0, -this.CGY * S, -this.CGZ * S);
    this.model = M;
    this.root.add(M);
    const add = (geo, mat, parent = M, shadow = true) => {
      if (!geo || !geo.attributes.position.count) return null;
      const me = new THREE.Mesh(geo, mat);
      me.castShadow = shadow; me.receiveShadow = true;
      parent.add(me);
      return me;
    };
    const sub = (geo, comps, pred) => pickTris(geo, comps.filter(pred).flatMap((c) => c.tris));
    const center = (c) => c.box.getCenter(new THREE.Vector3());

    // ---- airframe skin: elevons, droop nose, rudder sections cut out ----
    let skin = mergeGeometries(SKIN.filter((n) => mesh[n]).map(bake));
    const regs = [];
    for (const s of [-1, 1]) {
      for (const [k, a, b] of ELEVONS) regs.push({ name: `el${k}${s < 0 ? 'L' : 'R'}`, poly: [[s * a, HINGE_Z], [s * b, HINGE_Z], [s * b, 17], [s * a, 17]], yMin: 0.15, yMax: 1.9 });
    }
    let sp = splitRegions(skin, regs);
    skin = sp.rest;
    const surfRoot = new THREE.Group();
    M.add(surfRoot);
    for (const r of regs) {
      const g = sp.parts[r.name];
      if (!g.attributes.position.count) continue;
      const me = add(g, mats.skin, surfRoot);
      const [p0, p1] = [r.poly[0], r.poly[1]].map(([x, z]) => this._edgePoint(g, x, z));
      const h = hinge(surfRoot, me, p0, p1);
      const c = new THREE.Box3().setFromBufferAttribute(g.attributes.position).getCenter(new THREE.Vector3()).sub(h.group.position);
      h.sign = c.clone().applyAxisAngle(h.axis, 0.2).y - c.y < 0 ? 1 : -1; // set(+sign * a) = trailing edge DOWN
      this.surf[r.name] = h;
    }
    // swap x <-> y: lets the planform splitter cut in the (y, z) side plane (droop line, rudder sections)
    const SW = new THREE.Matrix4().set(0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
    const sideSplit = (geo, regions) => {
      geo.applyMatrix4(SW);
      const r = splitRegions(geo, regions);
      r.rest.applyMatrix4(SW);
      for (const k in r.parts) r.parts[k].applyMatrix4(SW);
      return r;
    };
    const droopPoly = [[0.2, -40], [0.2, zDroop(0.2)], [2.45, zDroop(2.45)], [5, zDroop(5)], [5, -40]];
    sp = sideSplit(skin, [
      { name: 'droop', poly: droopPoly },
      { name: 'rudL', poly: [[RUD_Y[0], RUD_Z], [RUD_Y[1], RUD_Z], [RUD_Y[1], 26], [RUD_Y[0], 26]], yMin: -0.5, yMax: 0.5 },
      { name: 'rudU', poly: [[RUD_Y[1], RUD_Z], [RUD_Y[2], RUD_Z], [RUD_Y[2], 26], [RUD_Y[1], 26]], yMin: -0.5, yMax: 0.5 },
      { name: 'doorL', poly: doorPoly(DOORS.L), yMax: -0.8 },
      { name: 'doorR', poly: doorPoly(DOORS.R), yMin: 0.8 },
      // flight-deck section of the skin (window posts / frames, the floor-level skin poking into the footwells): hidden from inside, where it does not
      // line up with the FG deck's windows (a white post showed through the captain's side window)
      { name: 'deck', poly: [[1.15, zDroop(1.15)], [2.45, zDroop(2.45)], [4.2, zDroop(2.45)], [4.2, -21.5], [1.15, -21.5]] },
    ]);
    skin = sp.rest;
    if (sp.parts.deck?.attributes.position.count) this.deckSkin = add(sp.parts.deck, mats.skin);
    this._doorCuts = ['doorL', 'doorR'].map((k) => ({ geos: [[sp.parts[k], 'skin']], side: k === 'doorL' ? -1 : 1, box: { ...DOORS[k[4]] } }));
    this.skin = add(skin, mats.skin);
    for (const k of ['rudL', 'rudU']) {
      const g = sp.parts[k];
      if (!g.attributes.position.count) continue;
      const me = add(g, mats.skin, surfRoot);
      const i = k === 'rudL' ? 0 : 1, y0 = RUD_Y[i], y1 = Math.min(RUD_Y[i + 1], 8.4);
      const h = hinge(surfRoot, me, [0, y0, this._finEdge(g, y0 + 0.05)], [0, y1, this._finEdge(g, y1 - 0.05)]);
      const c = new THREE.Box3().setFromBufferAttribute(g.attributes.position).getCenter(new THREE.Vector3()).sub(h.group.position);
      h.sign = c.clone().applyAxisAngle(h.axis, 0.2).x - c.x > 0 ? 1 : -1; // set(+sign * a) = trailing edge RIGHT
      this.surf[k] = h;
    }

    // ---- droop nose + visor ----
    const droop = (this.droop = new THREE.Group());
    droop.position.set(...DROOP_PIVOT);
    M.add(droop);
    const inDroop = (g) => { g.translate(-DROOP_PIVOT[0], -DROOP_PIVOT[1], -DROOP_PIVOT[2]); return g; };
    add(inDroop(sp.parts.droop), mats.skin, droop);
    // nose probe / vanes from RandomStuff (nosegear material) + the visor fairing (main_gear material node)
    {
      const g = bake('Object_57'), comps = components(g);
      add(inDroop(sub(g, comps, (c) => center(c).z < -25.2)), mats.nosegear, droop, false);
      add(sub(g, comps, (c) => center(c).z >= -25.2), mats.nosegear, M, false);
      add(inDroop(bake('Object_59')), mats.main_gear, droop, false);
    }
    // visor: frame + its glass (glass components starting ahead of the windscreen)
    const visor = (this.visor = new THREE.Group());
    droop.add(visor);
    add(inDroop(bake('Object_64')), mats.visor, visor);
    {
      const g = bake('Object_24'), comps = components(g);
      add(inDroop(sub(g, comps, (c) => c.box.min.z < -25.5)), mats.glass, visor, false);
      this.glass = add(sub(g, comps, (c) => c.box.min.z >= -25.5), mats.glass, M, false);
    }
    // droop joint bulkheads: an elliptic cap in the slanted cut plane on both sides of the joint, so the wedge that
    // opens at 5 / 12.5 deg shows structure instead of the sky through the nose
    {
      const phi = Math.atan(0.664), zc = -25.55, yc = 1.71;
      const cap = (dz) => {
        const g = new THREE.CircleGeometry(1, 28);
        g.scale(0.9, 0.78, 1);
        g.rotateX(phi);
        g.translate(0, yc, zc + dz);
        return g;
      };
      const bm = new THREE.MeshStandardMaterial({ color: 0x4d5054, roughness: 0.9, side: THREE.DoubleSide });
      this.world?.setupMaterial?.(bm);
      add(cap(0.04), bm, M, false);
      add(inDroop(cap(-0.04)), bm, droop, false);
    }
    // ---- fixed parts ----
    // exterior flight-deck section: the outside skin stays, its inner hull is hidden from the cockpit view
    {
      // the forward fuselage section skin (Object_9) carries the door paint too: cut it the same way
      const r = sideSplit(bake('Object_9'), [{ name: 'doorL', poly: doorPoly(DOORS.L), yMax: -0.8 }, { name: 'doorR', poly: doorPoly(DOORS.R), yMin: 0.8 }]);
      this.cockpitExt = add(r.rest, mats.cockpit_ext);
      this._doorCuts[0].geos.push([r.parts.doorL, 'cockpit_ext']);
      this._doorCuts[1].geos.push([r.parts.doorR, 'cockpit_ext']);
    }
    this.cockpitHull = add(bake('Object_12'), mats.cockpithull, M, false);
    for (const n of ['Object_15', 'Object_17']) add(bake(n), mats[n === 'Object_15' ? 'EnginesRight' : 'EnginesLeft']);
    add(bake('Object_21'), mats.black, M, false);
    add(bake('Object_61'), mats.black, M, false);
    add(bake('Object_40'), mats.black, M, false); // wheel wells

    // ---- engine nozzles: secondary "eyelid" buckets (reverse) cut from the nozzle shells ----
    {
      const g = bake('Object_19');
      const br = [];
      NOZ.forEach(([x, y], i) => {
        for (const half of ['U', 'D']) br.push({ name: `b${i}${half}`, poly: [[x - 0.78, 14.25], [x + 0.78, 14.25], [x + 0.78, 15.7], [x - 0.78, 15.7]], ...(half === 'U' ? { yMin: y } : { yMax: y }) });
      });
      const r = splitRegions(g, br);
      add(r.rest, mats.EnginesBlackPart);
      NOZ.forEach(([x, y], i) => {
        for (const half of ['U', 'D']) {
          const pg = r.parts[`b${i}${half}`];
          if (!pg.attributes.position.count) continue;
          const bb = new THREE.Box3().setFromBufferAttribute(pg.attributes.position);
          const hy = half === 'U' ? bb.max.y : bb.min.y;
          const me = add(pg, mats.EnginesBlackPart, M);
          // hinge on the bucket's forward outer edge (lateral axis): the trailing edges swing in to meet behind
          const h = hinge(M, me, [x - 1, hy, bb.min.z], [x + 1, hy, bb.min.z]);
          const c = bb.getCenter(new THREE.Vector3()).sub(h.group.position);
          const dy = c.clone().applyAxisAngle(h.axis, 0.2).y - c.y;
          h.sign = (half === 'U' ? dy < 0 : dy > 0) ? 1 : -1; // + = towards the jet axis
          h.side = x < 0 ? 0 : 1;
          this.buckets.push(h);
        }
      });
    }

    // ---- landing gear ----
    const gears = { nose: [], left: [], right: [], tail: [] };
    const sideOf = (c) => { const p = center(c); return p.z < -10 ? 'nose' : p.z > 20 ? 'tail' : p.x < 0 ? 'left' : 'right'; };
    for (const [n, mat] of [['Object_27', 'nosegear'], ['Object_29', 'main_gear'], ['Object_31', 'wheel']]) {
      const g = bake(n);
      for (const c of components(g)) gears[sideOf(c)].push({ g, c, mat, wheel: n === 'Object_31' });
    }
    for (const key of ['nose', 'left', 'right', 'tail']) {
      const G = GEAR[key], parts = gears[key];
      const leg = hinge(M, new THREE.Group(), G.pivot, G.pivot.map((v, k) => v + G.axis[k]));
      leg.def = G;
      const lower = new THREE.Group(); // oleo piston + bogie / axle + wheels: slides along the strut
      leg.group.add(lower);
      const lowerOf = (c) => (key === 'nose' ? center(c).y < 0 : key === 'tail' ? false : center(c).y < -0.4);
      const steer = new THREE.Group(); // nose: turns about the strut axis
      if (key === 'nose') { steer.position.set(0, 0, G.axleZ - G.pivot[2]); lower.add(steer); }
      const byMat = {};
      for (const p of parts) {
        if (p.wheel) continue;
        const k = p.mat + (lowerOf(p.c) ? ':L' : ':U');
        (byMat[k] ||= { g: p.g, mat: p.mat, low: lowerOf(p.c), tris: [] }).tris.push(...p.c.tris);
      }
      const off = (geo, grp) => { geo.translate(-G.pivot[0], -G.pivot[1], -G.pivot[2]); if (grp === steer) geo.translate(0, 0, -(G.axleZ - G.pivot[2])); return geo; };
      for (const b of Object.values(byMat)) {
        const grp = b.low ? (key === 'nose' ? steer : lower) : leg.group;
        add(off(pickTris(b.g, b.tris), grp), mats[b.mat], grp, key !== 'tail');
      }
      // wheels: one mesh per axle (both wheels of an axle turn together)
      const axles = {};
      for (const p of parts.filter((q) => q.wheel)) {
        const cz = center(p.c).z.toFixed(1);
        (axles[cz] ||= { g: p.g, tris: [], box: new THREE.Box3() }).tris.push(...p.c.tris);
        axles[cz].box.union(p.c.box);
      }
      for (const a of Object.values(axles)) {
        const grp = key === 'nose' ? steer : key === 'tail' ? leg.group : lower;
        const ctr = a.box.getCenter(new THREE.Vector3());
        const geo = off(pickTris(a.g, a.tris), grp);
        const lc = ctr.clone().sub(new THREE.Vector3(...G.pivot));
        if (grp === steer) lc.z -= G.axleZ - G.pivot[2];
        geo.translate(-lc.x, -lc.y, -lc.z);
        const w = new THREE.Group();
        w.position.copy(lc);
        grp.add(w);
        add(geo, mats.wheel, w, key !== 'tail');
        this.wheels.push({ o: w, gear: key === 'nose' ? 0 : key === 'left' ? 1 : key === 'right' ? 2 : -1, ang: Math.random() * 6 });
      }
      leg.lower = lower;
      leg.steer = steer;
      this.legs[key] = leg;
    }
    // doors: the model's CLOSED panels hinged at their outer edges (the OPEN copies are dropped, except the nose leg
    // door which rides on the leg and the small tail-bumper doors which are swapped)
    {
      const g = bake('Object_34'), comps = components(g);
      const door = (geo, p0, p1, open) => {
        const me = add(geo, mats.skin, M, false);
        const h = hinge(M, me, p0, p1);
        h.open = open;
        this.doors.push(h);
      };
      const nose = comps.filter((c) => center(c).z < -10 && c.box.max.x - c.box.min.x > 1);
      if (nose.length) {
        const ng = pickTris(g, nose.flatMap((c) => c.tris));
        const r = splitRegions(ng, [{ name: 'L', poly: [[-2, -20], [0, -20], [0, -5], [-2, -5]] }]);
        const bb = new THREE.Box3().setFromBufferAttribute(ng.attributes.position);
        door(r.parts.L, [bb.min.x, bb.max.y, bb.min.z], [bb.min.x, bb.max.y, bb.max.z], -88 * DEG);
        door(r.rest, [bb.max.x, bb.max.y, bb.max.z], [bb.max.x, bb.max.y, bb.min.z], -88 * DEG);
      }
      for (const c of comps.filter((q) => Math.abs(center(q).z - 4.6) < 2)) {
        const x = center(c).x < 0 ? c.box.min.x : c.box.max.x, y = c.box.max.y;
        // left door: hinge axis +z, right door -z: a negative angle swings the inner edge down
        door(pickTris(g, c.tris), center(c).x < 0 ? [x, y, c.box.min.z] : [x, y, c.box.max.z], center(c).x < 0 ? [x, y, c.box.max.z] : [x, y, c.box.min.z], -90 * DEG);
      }
      this.tailClosed = add(sub(g, comps, (c) => center(c).z > 20), mats.skin, M, false);
      const go = bake('Object_37'), oc = components(go);
      this.tailOpen = add(sub(go, oc, (c) => center(c).z > 20), mats.skin, M, false);
      // nose leg door (rides on the leg)
      const nl = this.legs.nose, P = GEAR.nose.pivot;
      const ld = sub(go, oc, (c) => center(c).z > -12.8 && center(c).z < -12 && Math.abs(center(c).x) < 0.3);
      ld.translate(-P[0], -P[1], -P[2]);
      add(ld, mats.skin, nl.group, false);
    }

    // ---- reheat plumes ----
    for (const [x, y, z] of NOZ) {
      const g = new THREE.Group();
      g.position.set(x, y, z + 0.05);
      const layers = [];
      for (let i = 0; i < 3; i++) {
        const r0 = 0.5 - i * 0.1;
        const geo = new THREE.CylinderGeometry(r0 * (0.2 + 0.2 * i), r0, 1, 20, 12, true);
        geo.rotateX(Math.PI / 2);
        geo.translate(0, 0, 0.5);
        const mat = new THREE.ShaderMaterial({
          uniforms: { uAB: { value: 0 }, uTime: { value: 0 }, uLayer: { value: i / 2 }, uDay: { value: 1 } },
          vertexShader: PLUME_VS, fragmentShader: PLUME_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        });
        const m = new THREE.Mesh(geo, mat);
        m.frustumCulled = false;
        m.renderOrder = 10;
        g.add(m);
        layers.push(m);
      }
      g.userData.layers = layers;
      g.visible = false;
      M.add(g);
      this.plumes.push(g);
    }
    // intakes / compressor faces, retractable landing lights, doors, vortex condensation (concordeExterior.js)
    this.ext = Object.assign(new ConcordeExterior(this, M), { parts: this.ext.parts });
    for (const d of this._doorCuts || []) {
      const g = new THREE.Group();
      for (const [geo, m] of d.geos) if (geo.attributes.position.count) add(geo, mats[m], g);
      this.ext.addDoor(g, d.side, d.box);
    }
    this.abLight = new THREE.PointLight(0xff9a50, 0, 60, 2);
    this.abLight.position.copy(this.B(0, 0.6, 19));
    this.root.add(this.abLight);
    this.root.updateMatrixWorld(true);
  }

  // mid-thickness point of a cut part near planform (x, z)
  _edgePoint(geo, x, z) {
    const p = geo.attributes.position;
    let lo = Infinity, hi = -Infinity, best = Infinity, by = 0;
    for (let i = 0; i < p.count; i++) {
      const dx = p.getX(i) - x, dz = p.getZ(i) - z, d = dx * dx + dz * dz;
      if (d < best) { best = d; by = p.getY(i); }
      if (Math.abs(dx) < 0.4 && Math.abs(dz) < 0.3) { lo = Math.min(lo, p.getY(i)); hi = Math.max(hi, p.getY(i)); }
    }
    return [x, lo < hi ? (lo + hi) / 2 : by, z];
  }

  // forward edge (hinge) z of a rudder section at height y
  _finEdge(geo, y) {
    const p = geo.attributes.position;
    let z = Infinity;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - y) < 0.25) z = Math.min(z, p.getZ(i));
    return Number.isFinite(z) ? z : RUD_Z;
  }

  _materials(mesh) {
    const setup = (m) => { this.world?.setupMaterial?.(m); return m; };
    const out = {};
    const seen = new Map();
    for (const me of Object.values(mesh)) {
      const m = me.material;
      if (seen.has(m.name)) continue;
      seen.set(m.name, m);
      m.side = THREE.FrontSide;
      out[m.name] = m;
    }
    const F = out.Fuselage;
    if (F) {
      // BA paint: glossy white dielectric (the metal/roughness map of the model is a flat grey), panel-line normals
      F.metalnessMap = null;
      F.roughnessMap = null;
      F.metalness = 0.0;
      F.roughness = 0.34;
      if (F.normalMap) F.normalScale = new THREE.Vector2(0.6, 0.6);
      F.side = THREE.FrontSide;
    }
    const tune = (n, o) => { if (out[n]) Object.assign(out[n], o); };
    tune('cockpit_ext', { metalness: 0.3, roughness: 0.38 });
    tune('cockpithull', { roughness: 0.8, side: THREE.DoubleSide });
    tune('EnginesRight', { metalness: 0.15, roughness: 0.42 });
    tune('EnginesLeft', { metalness: 0.15, roughness: 0.42 });
    tune('EnginesBlackPart', { metalness: 0.75, roughness: 0.42 });
    tune('black', { metalness: 0, roughness: 0.75, side: THREE.DoubleSide });
    tune('nosegear', { metalness: 0.45, roughness: 0.45 });
    tune('main_gear', { metalness: 0.45, roughness: 0.45 });
    tune('wheel', { metalness: 0.1, roughness: 0.82 });
    tune('visor', { metalness: 0.3, roughness: 0.32 });
    // glass: dark, sharply reflective; see-through from the cockpit (setInterior)
    const glass = new THREE.MeshStandardMaterial({ color: 0x0b1116, metalness: 0.0, roughness: 0.04, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    glass.name = 'Glass';
    out.glass = glass;
    for (const m of Object.values(out)) setup(m);
    out.skin = F;
    return out;
  }

  _buildCockpit() {
    // placeholder flight deck (the real cockpit is a later pass): glareshield, panels, pedestal, overhead, floor
    const g = (this.pit = new THREE.Group());
    g.visible = false;
    const e = this.eye;
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.8 });
    const scr = new THREE.MeshStandardMaterial({ color: 0x06080a, roughness: 0.2, emissive: 0x0a1418, emissiveIntensity: 0.5 });
    this.world?.setupMaterial?.(dark); this.world?.setupMaterial?.(scr);
    const box = (w, h, d, x, y, z, rx = 0) => { const b = new THREE.BoxGeometry(w, h, d); if (rx) b.rotateX(rx); b.translate(x, y, z); return b; };
    const z0 = e.z - 1.0;
    g.add(new THREE.Mesh(mergeGeometries([
      box(2.0, 0.06, 0.45, 0, e.y - 0.42, z0 - 0.05),
      box(2.0, 0.55, 0.08, 0, e.y - 0.74, z0 + 0.1, -0.2),
      box(0.45, 0.45, 1.0, 0, e.y - 0.95, z0 + 0.65),
      box(2.3, 0.05, 2.6, 0, e.y - 1.2, e.z + 0.2),
      box(0.9, 0.05, 1.2, 0, e.y + 0.62, e.z - 0.2),
    ]), dark));
    const gauges = [];
    for (const x of [-0.75, -0.45, 0.45, 0.75]) gauges.push(box(0.26, 0.22, 0.01, x, e.y - 0.7, z0 + 0.05, -0.2));
    g.add(new THREE.Mesh(mergeGeometries(gauges), scr));
    this.root.add(g);
  }

  _buildLights() {
    const glow = canvasTex(glowTexture(128), this.renderer);
    const R = this.root;
    const sprite = (pos, color, size) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.position.copy(pos); s.scale.setScalar(size);
      Object.assign(s.userData, { size, color: new THREE.Color(color) });
      s.renderOrder = 10; s.visible = false;
      R.add(s);
      return s;
    };
    const B = (...a) => this.B(...a);
    this.spr = {
      navL: sprite(B(-12.2, 0.62, 14.1), 0xff2010, 0.9), navR: sprite(B(12.2, 0.62, 14.1), 0x20ff40, 0.9),
      tail: sprite(B(0, 3.42, 28.5), 0xffffff, 0.7),
      strobeL: sprite(B(-12.22, 0.62, 14.5), 0xffffff, 3.0), strobeR: sprite(B(12.22, 0.62, 14.5), 0xffffff, 3.0),
      beaconT: sprite(B(0, 3.95, -2), 0xff2010, 1.6), beaconB: sprite(B(0, 0.62, 2), 0xff2010, 1.6),
      landL: sprite(B(-1.5, 0.95, -8), 0xfff1d8, 1.4), landR: sprite(B(1.5, 0.95, -8), 0xfff1d8, 1.4),
      taxi: sprite(B(0, -0.6, -13.45), 0xfff1d8, 0.6),
    };
    const spot = (pos, angle, pitchDown, dist) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5);
      s.position.copy(pos);
      const t = new THREE.Object3D();
      t.position.set(pos.x, pos.y - Math.tan(pitchDown) * 10, pos.z - 10);
      R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(B(0, 0.9, -8), 10 * DEG, 4 * DEG, 1500);
    this.taxiLight = spot(B(0, -0.6, -13.5), 26 * DEG, 8 * DEG, 300);
  }

  _spr(s, on, k) {
    s.visible = on > 0.001;
    if (s.visible) s.material.color.copy(s.userData.color).multiplyScalar(on * k * (this._night ? 3 : 1.6));
    // in daylight a light is a small bright point, not a glowing ball
    if (s.visible && s.userData.size) s.scale.setScalar(s.userData.size * (this.inside ? 0.25 : 1) * (this._night ? 1 : 0.5));
  }

  _updateLights(r) {
    const st = this.sys?.state, lt = st?.lights || {};
    const powered = (r?.volts ?? (st?.electrical?.battery ? 24 : 0)) > 10;
    const nav = powered && !!lt.nav, strobeOn = powered && !!lt.strobe, beaconOn = powered && !!lt.beacon;
    const land = powered && !!lt.landing, taxi = powered && !!lt.taxi;
    const gearDown = (this.fm?.gearPos ?? 1) > 0.9;
    this._night = this.world?.isNight ? 1 : 0;
    const t = this.time, day = this._night ? 1 : 0.35, out = !this.inside;
    for (const k of ['navL', 'navR', 'tail']) this._spr(this.spr[k], nav ? 1 : 0, day);
    const sp = t % 1.2;
    this._spr(this.spr.strobeL, strobeOn && (sp < 0.05 || (sp > 0.11 && sp < 0.16)) ? 1 : 0, this._night ? 2.5 : 0.9);
    this._spr(this.spr.strobeR, strobeOn && (sp < 0.05 || (sp > 0.11 && sp < 0.16)) ? 1 : 0, this._night ? 2.5 : 0.9);
    const bp = t % 1;
    this._spr(this.spr.beaconT, beaconOn ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0, 2.2);
    this._spr(this.spr.beaconB, beaconOn ? Math.max(0, Math.sin((bp + 0.5) * Math.PI * 2)) ** 6 : 0, 2.2);
    // retractable landing lights (concordeExterior.js): lit once extended, glow at the lens
    const ext = this.ext?.landExt || [1, 1];
    ['landL', 'landR'].forEach((k, i) => {
      const s = this.spr[k];
      if (this.ext?.lamps) { this.ext.lampPos(i, s.position); this.root.worldToLocal(s.position); }
      this._spr(s, land && ext[i] > 0.97 && out ? 1 : 0, 1.3);
    });
    this._spr(this.spr.taxi, taxi && gearDown && out ? 1 : 0, 1.2);
    this.landingLight.intensity = land && Math.max(ext[0], ext[1]) > 0.97 ? 8000 : 0;
    if (this.ext?.lamps) for (const L of this.ext.lamps) L.lens.emissiveIntensity = land ? 1.5 : 0;
    this.taxiLight.intensity = taxi && gearDown ? 900 : 0;
  }

  update(dt, readouts) {
    if (!this.model) return;
    const fm = this.fm, r = readouts || {};
    this.time += dt;
    if (fm?.pos) {
      this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
      this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    }
    this._animate(dt, fm, r);
    this.ext?.update?.(dt, fm, r);
    this._updateLights(r);
    this.cockpit?.update(dt, r, this.inside);
    if (this.fx) this.fx.update(dt);
  }

  // nose / visor positions from the lever (fm.flap): visor 0..1 (1 = down), nose deg
  noseState(f = this.fm?.flap || 0) {
    const visor = smooth(0, 1, clamp(f * 3, 0, 1));
    const nose = f <= 1 / 3 ? 0 : f <= 2 / 3 ? 5 * (f - 1 / 3) * 3 : 5 + 7.5 * (f - 2 / 3) * 3;
    return { visor, nose };
  }

  _animate(dt, fm, r) {
    const gs = fm?.gearState || [];
    const S = this.S;
    // ---- droop nose + visor ----
    const ns = this.noseState();
    this.droop.quaternion.setFromAxisAngle(_X, -ns.nose * DEG);
    this.visor.position.set(VISOR_DOWN[0] * ns.visor, VISOR_DOWN[1] * ns.visor, VISOR_DOWN[2] * ns.visor);
    this.visor.quaternion.setFromAxisAngle(_X, -2.5 * DEG * ns.visor);

    // ---- landing gear: doors open first / close last, legs shorten before they fold ----
    const g = clamp(fm?.gearPos ?? 1, 0, 1);
    const doorT = smooth(0, 0.14, g), legT = clamp((g - 0.14) / 0.86, 0, 1);
    const fold = smooth(0, 0.82, legT), ext = smooth(0.8, 1, legT);
    for (const d of this.doors) d.set(d.open * doorT);
    this.tailClosed.visible = doorT < 0.5;
    this.tailOpen.visible = doorT >= 0.5;
    const ground = g > 0.999;
    for (const key of ['nose', 'left', 'right', 'tail']) {
      const L = this.legs[key], G = L.def;
      L.set((1 - fold) * G.ang * DEG);
      L.group.visible = g > 0.001;
      if (key === 'tail') continue;
      const i = key === 'nose' ? 0 : key === 'left' ? 1 : 2, sg = fm?.spec?.gear?.[i];
      // oleo: visual tire bottom follows the physics tire (extended position + compression)
      let dy = 0;
      if (sg && ground) dy = (sg.pos[1] / S + this.CGY) + (gs[i]?.compression || 0) / S - G.tire;
      else if (sg) dy = (sg.pos[1] / S + this.CGY) - G.tire;
      dy += G.shorten * (1 - ext);
      L.lower.position.y = dy;
      if (key === 'nose') L.steer.quaternion.setFromAxisAngle(_Y, -(fm?._steer || 0) * (ground ? 1 : 0));
    }
    // wheels roll (fm.gearState omega), spin down in the wells
    for (const w of this.wheels) {
      const om = w.gear >= 0 ? gs[w.gear]?.omega || 0 : 0;
      if (dt) w.ang = (w.ang + om * dt) % (Math.PI * 2);
      w.o.quaternion.setFromAxisAngle(_X, -w.ang);
    }

    // ---- elevons (pitch + roll) and rudder ----
    const s = fm?.surf || {};
    const el = clamp(s.elevator || 0, -1, 1), ail = clamp(s.aileron || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1);
    const ROLL = { I: 0.5, M: 1, O: 1 };
    for (const k of ['I', 'M', 'O']) {
      for (const sd of ['L', 'R']) {
        const h = this.surf[`el${k}${sd}`];
        if (!h) continue;
        const down = clamp(-el + (sd === 'L' ? 1 : -1) * ail * ROLL[k], -1, 1); // + = trailing edge down
        h.set(down * 20 * DEG * h.sign);
      }
    }
    for (const k of ['rudL', 'rudU']) this.surf[k]?.set(rud * 25 * DEG * this.surf[k].sign);

    // ---- reverse buckets + reheat ----
    const rp = r.reverserPos || [r.reverse || 0, r.reverse || 0];
    for (let i = 0; i < 2; i++) this.rev[i] += ((+rp[i] || 0) - this.rev[i]) * (dt ? Math.min(1, dt * 6) : 1);
    for (const b of this.buckets) b.set(this.rev[b.side] * 24 * DEG * b.sign);
    const ab = fm?.reheat || [0, 0];
    const night = this.world?.isNight ? 1 : 0;
    let abMax = 0;
    this.plumes.forEach((p, i) => {
      const a = clamp(+ab[i < 2 ? 0 : 1] || 0, 0, 1);
      abMax = Math.max(abMax, a);
      p.visible = a > 0.01 && this.rev[i < 2 ? 0 : 1] < 0.1;
      if (!p.visible) return;
      const len = (6 + 6 * a) * (0.95 + 0.05 * Math.sin(this.time * 31 + i));
      p.scale.set(0.85 + 0.1 * a, 0.85 + 0.1 * a, len);
      for (const m of p.userData.layers) {
        const u = m.material.uniforms;
        u.uAB.value = a;
        u.uTime.value = this.time;
        u.uDay.value = night ? 0 : 1;
      }
    });
    this.abLight.intensity = abMax * (night ? 40 : 12) * (0.9 + 0.1 * Math.random());
  }

  setInterior(inside) {
    this.inside = !!inside;
    if (this.pit) this.pit.visible = this.inside;
    this.cockpit?.setVisible(this.inside);
    // FG flight deck: its own window glass + frames replace the exterior's from inside (outside look untouched)
    if (this.cockpit) for (const m of [this.cockpitHull, this.cockpitExt, this.glass]) if (m) m.visible = !this.inside;
    // the exterior visor (frame + glass) does not line up with the FG windscreen: its edges showed as stray light frame
    // lines across the view from inside, so the FG deck's own windows stand alone
    if (this.cockpit && this.visor) this.visor.visible = !this.inside;
    if (this.cockpit && this.deckSkin) this.deckSkin.visible = !this.inside;
    if (this.glass && !this.cockpit) { this.glass.material.opacity = this.inside ? 0.18 : 0.9; }
    if (this.spr) for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  resetDamage() { this.fx?.reset(); }

  dispose() {
    this.scene?.remove(this.root);
    if (this.fx) for (const m of [this.fx.particles?.mesh, this.fx.marks?.mesh]) if (m) this.scene?.remove(m);
    const seen = new Set();
    this.root.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
      for (const m of [].concat(o.material || [])) {
        if (seen.has(m)) continue;
        seen.add(m);
        for (const k in m) if (m[k]?.isTexture && !seen.has(m[k]) && !/liveries\//.test(m[k].name || '')) { seen.add(m[k]); m[k].dispose(); }
        m.dispose();
      }
    });
  }

  // passenger / service doors (U key via main.js toggleCargoDoor): only on the ground, (nearly) stopped
  toggleDoors() {
    const fm = this.fm, gs = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    if (!this.doorsOpen && (!(fm?.onGround ?? true) || gs > 2.6)) return false;
    this.doorsOpen = !this.doorsOpen;
    return true;
  }
  toggleCargoDoor() {
    const was = !!this.doorsOpen;
    if (!this.toggleDoors()) return 'Kapılar yalnızca yerde, uçak dururken açılır';
    return was ? 'Yolcu ve servis kapıları KAPANIYOR' : 'Yolcu (sol ön) ve servis (sağ ön) kapıları AÇILIYOR';
  }

  // HUD configuration label: [lever name, actual state] e.g. ['BURUN', '5°'], ['VİZÖR', 'YUKARI']
  noseLabel() {
    const ns = this.noseState();
    if (ns.nose > 0.2) return ['BURUN', `${ns.nose.toFixed(Math.abs(ns.nose - Math.round(ns.nose)) < 0.05 ? 0 : 1).replace('.', ',')}°`];
    return ['VİZÖR', ns.visor > 0.98 ? 'AŞAĞI' : ns.visor < 0.02 ? 'YUKARI' : 'HAREKETTE'];
  }

  nextSeat() {
    this.seatIndex = (this.seatIndex + 1) % this.seats.length;
    const st = this.seats[this.seatIndex];
    this.eye.copy(st.eye);
    return st;
  }

  pointer(type, raycaster, event) {
    return this.cockpit?.pointer(type, raycaster, event) || { consumed: false, cursor: '', label: '' };
  }
  guide(prefix) { return this.cockpit?.guide(prefix) ?? null; }
}
const _X = new THREE.Vector3(1, 0, 0), _Y = new THREE.Vector3(0, 1, 0);
