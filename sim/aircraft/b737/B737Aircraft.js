// Boeing 737-800 for the civil page: exterior (assets/models/b737.glb, Sketchfab "Boeing 737 MAX 8" by Dlourine,
// CC-BY-4.0) + flight deck (assets/models/b737pit.glb, "Boeing 737-800 Cockpit" by hakai315, CC-BY-4.0, see
// b737Cockpit.js). Same interface as JetAircraft (sim/aircraft/jet/JetAircraft.js): load(progress), root, eye,
// update(dt, readouts), setInterior(inside), pointer(), guide(), resetDamage(), dispose(), nextSeat(), effects.
//
// The exterior file is a static, untextured model with everything baked into a few big meshes, so all moving parts
// are made here: every mesh is baked into the body frame (FS.B737.modelToBody: metres, nose -Z, right +X, origin =
// CG), then
//   - wing: inboard / outboard double-slotted flaps (Fowler travel + rotation), ailerons, 4 flight + 2 ground
//     spoilers per side, 4 leading-edge slats per side and the inboard Krueger flaps are clipped out of the wing skin
//     (meshsplit.js, exact clipping in the planform), stabilizer (trim) + elevators and the rudder likewise;
//   - landing gear: mains swing inboard about their trunnion, the nose leg swings forward and its doors close; oleo
//     struts follow the flight model's compression, wheels spin, the nose wheels steer;
//   - engines: fan + spinner spin with N1, translating-sleeve thrust reversers slide aft and uncover the cascades;
//   - livery (painted in a shader from body position: white, grey belly, navy tail / engines / winglets, titles),
//     nav / strobe / beacon / logo / landing / taxi lights.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { splitRegions, components, pickTris, dropTris } from '../../f22/meshsplit.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';

const MODEL_URL = new URL('../../../assets/models/b737.glb', import.meta.url).href;
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerpTab = (tab, x) => {
  if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) { const [x0, y0] = tab[i - 1], [x1, y1] = tab[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  return tab[tab.length - 1][1];
};
// node names as three.js sanitizes them ('Cylinder.008_34' -> 'Cylinder008_34')
const key = (s) => String(s || '').replace(/\s/g, '_').replace(/[[\].:/]/g, '');

// ---- planform of the left wing (|x| -> z, body metres; z grows aft) ----
const LE = [[1.9, -4.2], [2.0, -4.1], [2.6, -3.45], [3.3, -2.99], [4.2, -2.46], [5.1, -1.92], [9.2, 0.33], [11.7, 1.68], [16.5, 4.65]];
const TE = [[1.9, 2.5], [5.1, 2.5], [9.2, 3.62], [11.7, 4.38], [16.5, 5.99]];
// stabilizer (|x| -> z) and fin (y -> z)
const HLE = [[0.3, 15.45], [1.6, 16.23], [7.1, 20.03]], HTE = [[0.3, 18.9], [1.6, 19.4], [7.1, 20.84]];
const FLE = (y) => 10.48 + 0.93 * (y - 0.3), FTE = (y) => 18.13 + 0.258 * (y - 0.3);
// trailing edge: [name, |x| from, to, chord fraction from the TE]
const TES = [['flapIn', 1.95, 5.15, 0.27], ['flapOut', 5.25, 11.55, 0.3], ['ail', 11.65, 15.9, 0.27]];
const SPOILERS = [[2.2, 3.85, 'g'], [3.85, 5.1, 'g'], [6.2, 7.5, 'f'], [7.5, 8.8, 'f'], [8.8, 10.1, 'f'], [10.1, 11.4, 'f']];
const SLATS = [[6.3, 8.8], [8.8, 11.3], [11.3, 13.8], [13.8, 16.3]];
const KRUEGER = [2.3, 4.25];
// gear (body metres)
const MAIN = { pivot: [3.0, -0.85, 1.15], wheel: [2.87, -2.525, 0.975], r: 0.565 };
const NOSE = { pivot: [0, -1.3, -14.33], wheel: [0, -2.69, -14.595], r: 0.34, strutZ: -14.33 };
const ENG_X = 4.84, ENG_Y = -1.42;

export class B737Aircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL, livery = 'default' } = {}) {
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.livery = 'default'; // MAX 8 (?b737model=max): house colours only; real airline liveries are on the FG 737-800 (B737FgAircraft.js)
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.B737;
    this.root = new THREE.Group();
    this.root.name = 'aircraft';
    this.eye = new THREE.Vector3(...(this.spec?.pilotEye || [-0.53, 0.66, -14.75]));
    const e = this.eye;
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() },
      { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
      { name: 'Gözlemci koltuğu', eye: new THREE.Vector3(0.25, e.y + 0.08, e.z + 1.25) },
    ];
    this.seatIndex = 0;
    this.viewPitch = -12 * DEG;
    this.inside = false;
    this.time = 0;
    this.ext = { parts: {} };
    this.surf = {};
    this.fans = [];
    this.lamps = {};
    this.slatPos = 0;
    this.kruegerPos = 0;
    this.revPos = [0, 0];
    this.doorPos = 0;
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._camPos = new THREE.Vector3(0, 1e6, 0);
    scene?.add(this.root);
  }

  async load(progress = () => {}) {
    progress(0.02, 'Boeing 737 modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.4 * e.loaded) / e.total, 'Boeing 737 modeli yükleniyor…'));
    progress(0.45, 'Uçuş yüzeyleri hazırlanıyor…');
    this._build(gltf.scene);
    this._buildLights();
    progress(0.55, 'Kokpit yükleniyor…');
    try {
      // default: the FlightGear 737-800YV deck (b737FgCockpit.js); ?pit=hakai keeps the old Sketchfab deck
      const hakai = typeof location !== 'undefined' && new URLSearchParams(location.search).get('pit') === 'hakai';
      const Pit = hakai ? (await import('./b737Cockpit.js')).B737Cockpit : (await import('./b737FgCockpit.js')).B737FgCockpit;
      this.cockpit = new Pit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, renderer: this.renderer });
      await this.cockpit.load((f, t) => progress(0.55 + f * 0.42, t));
    } catch (e) {
      console.warn('B737: cockpit unavailable', e);
      this.cockpit = null;
    }
    try {
      this.fx = this.effects = createJetEffects(this, [[-ENG_X, ENG_Y, -0.3], [ENG_X, ENG_Y, -0.3]]);
    } catch (e) {
      console.warn('B737: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Boeing 737 hazır');
    return this;
  }

  // ------------------------------------------------------------------------------------------------------------
  _build(src) {
    const sp = this.spec, xf = sp.modelToBody;
    const B = new THREE.Matrix4().compose(new THREE.Vector3(...xf.offset), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), xf.rotY), new THREE.Vector3(xf.scale, xf.scale, xf.scale));
    src.updateMatrixWorld(true);
    const baked = [];
    src.traverse((o) => {
      if (!o.isMesh) return;
      let n = o;
      while (n.parent && /^Object_\d+$/.test(n.name)) n = n.parent;
      const geo = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(B, o.matrixWorld));
      geo.computeBoundingBox();
      baked.push({ name: n.name, geo, mat: o.material, box: geo.boundingBox });
    });
    const M = (this.model = new THREE.Group());
    M.name = 'b737-model';
    this.root.add(M);
    this._materials(baked);
    const mk = (geo, mat, parent = M) => { const me = new THREE.Mesh(geo, mat); me.castShadow = me.receiveShadow = true; parent.add(me); return me; };
    const is = (b, ...names) => names.some((n) => b.name === key(n));
    const used = new Set();
    const take = (b) => { used.add(b); return b; };
    // stray objects far off the aircraft (loose ladder / stand parts of the source scene)
    for (const b of baked) if (b.box.max.x < -20 || b.box.min.x > 20) used.add(b);

    // ---------------- wing ----------------
    const wing = baked.find((b) => is(b, 'Cylinder.008_34'));
    this.wingMat = wing.mat;
    const teRegions = [], spRegions = [], leRegions = [];
    for (const s of [-1, 1]) {
      const sd = s < 0 ? 'L' : 'R';
      for (const [name, x0, x1, f] of TES) {
        const p = (x, k) => [s * x, k ? lerpTab(TE, x) - f * (lerpTab(TE, x) - lerpTab(LE, x)) : lerpTab(TE, x) + 0.6];
        teRegions.push({ name: name + sd, poly: [p(x0, 0), p(x1, 0), p(x1, 1), p(x0, 1)], x0, x1, f, s });
      }
      SPOILERS.forEach(([x0, x1, kind], i) => {
        const fA = x0 < 5.2 ? 0.27 : 0.3, fB = fA + 0.15;
        const p = (x, f) => [s * x, lerpTab(TE, x) - f * (lerpTab(TE, x) - lerpTab(LE, x))];
        spRegions.push({ name: `sp${i}${sd}`, poly: [p(x0, fA), p(x1, fA), p(x1, fB), p(x0, fB)], skin: 'top', x0, x1, fA, fB, s, kind });
      });
      SLATS.forEach(([x0, x1], i) => {
        const p = (x, k) => [s * x, k ? lerpTab(LE, x) + 0.14 * (lerpTab(TE, x) - lerpTab(LE, x)) : lerpTab(LE, x) - 0.6];
        leRegions.push({ name: `slat${i}${sd}`, poly: [p(x0, 0), p(x1, 0), p(x1, 1), p(x0, 1)], x0, x1, s });
      });
      const [k0, k1] = KRUEGER;
      const pk = (x, k) => [s * x, k ? lerpTab(LE, x) + 0.13 * (lerpTab(TE, x) - lerpTab(LE, x)) : lerpTab(LE, x) - 0.6];
      leRegions.push({ name: `kru${sd}`, poly: [pk(k0, 0), pk(k1, 0), pk(k1, 1), pk(k0, 1)], skin: 'bottom', x0: k0, x1: k1, s });
    }
    take(wing);
    // the winglet / wing tip region is outside every polygon (|x| > 16.3)
    let wg = wing.geo;
    const s1 = splitRegions(wg, [...teRegions, ...spRegions]);
    const s2 = splitRegions(s1.rest, leRegions);
    mk(s2.rest, wing.mat);
    const vertsNear = (geo, test) => { const p = geo.attributes.position, out = []; for (let i = 0; i < p.count; i++) { const v = [p.getX(i), p.getY(i), p.getZ(i)]; if (test(v)) out.push(v); } return out; };
    const meanY = (geo, x, z, r = 0.45) => { const vs = vertsNear(geo, (v) => Math.abs(v[0] - x) < r && Math.abs(v[2] - z) < 0.6); return vs.length ? vs.reduce((a, v) => a + v[1], 0) / vs.length : null; };
    const wingY = (x) => meanY(wing.geo, x, (lerpTab(LE, Math.abs(x)) + lerpTab(TE, Math.abs(x))) / 2, 0.6) ?? (-0.6 + 0.085 * (Math.abs(x) - 2));
    // a surface: mesh pieces under a pivot group on the hinge line p0 -> p1 (body)
    const surface = (name, geo, mat, p0, p1) => {
      const pivot = new THREE.Group();
      pivot.position.set(...p0);
      M.add(pivot);
      const me = mk(geo, mat, pivot);
      me.position.set(-p0[0], -p0[1], -p0[2]);
      const axis = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize();
      // aft direction in the planform, perpendicular to the hinge
      const aft = new THREE.Vector3(0, 1, 0).cross(axis).normalize();
      if (aft.z < 0) aft.negate();
      const box = new THREE.Box3().setFromBufferAttribute(geo.attributes.position);
      const c = box.getCenter(new THREE.Vector3()).sub(new THREE.Vector3(...p0));
      // sign so that + angle moves the piece's centre DOWN
      const moved = c.clone().applyAxisAngle(axis, 0.2).y - c.y;
      const h = { pivot, mesh: me, axis, aft, p0: new THREE.Vector3(...p0), sign: moved < 0 ? 1 : -1, geo };
      this.surf[name] = h;
      return h;
    };
    for (const r of teRegions) {
      const g = s1.parts[r.name];
      const zf = (x) => lerpTab(TE, x) - r.f * (lerpTab(TE, x) - lerpTab(LE, x));
      const y0 = (meanY(g, r.s * (r.x0 + 0.3), zf(r.x0 + 0.3), 0.3) ?? wingY(r.s * r.x0)), y1 = (meanY(g, r.s * (r.x1 - 0.3), zf(r.x1 - 0.3), 0.3) ?? wingY(r.s * r.x1));
      const h = surface(r.name, g, wing.mat, [r.s * r.x0, y0, zf(r.x0)], [r.s * r.x1, y1, zf(r.x1)]);
      h.chord = r.f * (lerpTab(TE, (r.x0 + r.x1) / 2) - lerpTab(LE, (r.x0 + r.x1) / 2));
      if (!r.name.startsWith('flap')) continue;
      // shroud: the wing's upper skin over the front ~60 % of the flap stays put, so the extending flap slides out
      // from under the trailing edge (as on the real wing) instead of leaving a see-through hole in the wing
      const zc = (x) => zf(x) + 0.6 * r.f * (lerpTab(TE, x) - lerpTab(LE, x));
      const cv = splitRegions(g, [{ name: 'cove', poly: [[r.s * r.x0, zf(r.x0) - 0.05], [r.s * r.x1, zf(r.x1) - 0.05], [r.s * r.x1, zc(r.x1)], [r.s * r.x0, zc(r.x0)]], skin: 'top' }]).parts.cove;
      const cove = mk(cv, wing.mat);
      cove.position.y = 0.006;
      cove.visible = false;
      (this.coves ||= []).push(cove);
      // cove floor seen from below while the flap is out
      const fl = mk(splitRegions(g, [{ name: 'c', poly: [[r.s * r.x0, zf(r.x0) - 0.05], [r.s * r.x1, zf(r.x1) - 0.05], [r.s * r.x1, zc(r.x1)], [r.s * r.x0, zc(r.x0)]], skin: 'bottom' }]).parts.c, this.darkMat);
      fl.position.y = 0.12;
      fl.visible = false;
      this.coves.push(fl);
    }
    for (const r of spRegions) {
      const g = s1.parts[r.name];
      const zf = (x) => lerpTab(TE, x) - r.fB * (lerpTab(TE, x) - lerpTab(LE, x));
      const top = (x) => { const vs = vertsNear(g, (v) => Math.abs(v[0] - r.s * x) < 0.35); return vs.length ? Math.max(...vs.map((v) => v[1])) : wingY(r.s * x) + 0.2; };
      const h = surface(r.name, g, this.wingMat, [r.s * r.x0, top(r.x0 + 0.2), zf(r.x0)], [r.s * r.x1, top(r.x1 - 0.2), zf(r.x1)]);
      h.kind = r.kind; h.side = r.s;
      // a dark gap shows under a raised panel: the cavity floor
      const floor = new THREE.Mesh(g.clone(), this.darkMat);
      floor.position.y = -0.03;
      M.add(floor);
    }
    for (const r of leRegions) {
      const g = s2.parts[r.name];
      if (r.name.startsWith('kru')) {
        // Krueger: hinged at the leading edge, swings down and forward under the wing
        const zf = (x) => lerpTab(LE, x) + 0.01;
        const bot = (x) => { const vs = vertsNear(g, (v) => Math.abs(v[0] - r.s * x) < 0.35); return vs.length ? Math.min(...vs.map((v) => v[1])) : wingY(r.s * x) - 0.2; };
        const h = surface(r.name, g, this.slatMat, [r.s * r.x0, bot(r.x0 + 0.2), zf(r.x0)], [r.s * r.x1, bot(r.x1 - 0.2), zf(r.x1)]);
        continue;
      }
      // slat: hinge at its aft edge, extends forward + droops
      const za = (x) => lerpTab(LE, x) + 0.14 * (lerpTab(TE, x) - lerpTab(LE, x));
      surface(r.name, g, this.slatMat, [r.s * r.x0, wingY(r.s * (r.x0 + 0.4)), za(r.x0)], [r.s * r.x1, wingY(r.s * (r.x1 - 0.4)), za(r.x1)]);
    }

    // ---------------- stabilizer + elevators (the whole stab trims) ----------------
    const stab = baked.find((b) => is(b, 'Cylinder.017_41'));
    take(stab);
    this.stabG = new THREE.Group();
    this.stabG.position.set(0, 1.45, 19.2); // trim jackscrew pivot (rear spar)
    M.add(this.stabG);
    const SG = new THREE.Group();
    SG.position.set(0, -1.45, -19.2);
    this.stabG.add(SG);
    const elRegions = [-1, 1].map((s) => {
      const p = (x, k) => [s * x, k ? lerpTab(HTE, x) - 0.3 * (lerpTab(HTE, x) - lerpTab(HLE, x)) : lerpTab(HTE, x) + 0.5];
      return { name: s < 0 ? 'elevL' : 'elevR', poly: [p(0.9, 0), p(6.9, 0), p(6.9, 1), p(0.9, 1)], s };
    });
    const ss = splitRegions(stab.geo, elRegions);
    mk(ss.rest, stab.mat, SG);
    for (const r of elRegions) {
      const zf = (x) => lerpTab(HTE, x) - 0.3 * (lerpTab(HTE, x) - lerpTab(HLE, x));
      const g = ss.parts[r.name];
      const y0 = meanY(g, r.s * 1.1, zf(1.1), 0.3) ?? 1.15, y1 = meanY(g, r.s * 6.7, zf(6.7), 0.3) ?? 1.85;
      const h = surface(r.name, g, stab.mat, [r.s * 0.9, y0, zf(0.9)], [r.s * 6.9, y1, zf(6.9)]);
      // re-parent into the trimmed stab
      SG.add(h.pivot);
    }

    // ---------------- fin + rudder (clipped in the (y, z) plane: geometry turned y -> x) ----------------
    const fin = baked.find((b) => is(b, 'Cylinder.007_33'));
    take(fin);
    const toX = new THREE.Matrix4().makeRotationZ(-Math.PI / 2), fromX = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
    // after toX: x' = y, y' = -x
    const rz = (y) => FTE(y) - 0.3 * (FTE(y) - FLE(y));
    const rudPoly = [[1.9, rz(1.9)], [8.75, rz(8.75)], [8.75, FTE(8.75) + 0.6], [1.9, FTE(1.9) + 0.6]];
    const fs = splitRegions(fin.geo.clone().applyMatrix4(toX), [{ name: 'rud', poly: rudPoly }]);
    mk(fs.rest.applyMatrix4(fromX), this.finMat);
    {
      const g = fs.parts.rud.applyMatrix4(fromX);
      const h = surface('rudder', g, this.finMat, [0, 1.9, rz(1.9)], [0, 8.75, rz(8.75)]);
      h.sign = 1;
    }

    // ---------------- fuselage (nose part separate: hidden from the flight deck) ----------------
    const fus = baked.find((b) => is(b, 'Cylinder_25'));
    take(fus);
    const fsp = splitRegions(fus.geo, [{ name: 'nose', poly: [[-3, -25], [3, -25], [3, -11.6], [-3, -11.6]] }]);
    mk(fsp.rest, this.fusMat);
    this.noseParts = [mk(fsp.parts.nose, this.fusMat)];

    // ---------------- engines: fans, spinners, reverser sleeves ----------------
    const fanSrc = baked.filter((b) => is(b, 'Cylinder.020_48', 'Cylinder.018_46', 'Cylinder.019_47'));
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(s * ENG_X, ENG_Y, -4.4);
      M.add(g);
      this.fans.push({ obj: g, engine: s < 0 ? 0 : 1, angle: 0 });
    }
    for (const b of fanSrc) {
      take(b);
      const comps = components(b.geo, 1e-3);
      const bySide = [[], []];
      const c = new THREE.Vector3();
      for (const k of comps) { k.box.getCenter(c); bySide[c.x < 0 ? 0 : 1].push(...k.tris); }
      bySide.forEach((tris, i) => {
        if (!tris.length) return;
        const me = mk(pickTris(b.geo, tris), b.mat, this.fans[i].obj);
        me.position.copy(this.fans[i].obj.position).negate();
        me.castShadow = false;
      });
    }
    // fan centre from the fan disc bounds
    {
      const fan = baked.find((b) => is(b, 'Cylinder.020_48'));
      if (fan) for (const f of this.fans) {
        const vs = vertsNear(fan.geo, (v) => Math.sign(v[0]) === (f.engine ? 1 : -1));
        if (!vs.length) continue;
        const mn = [0, 1, 2].map((k) => Math.min(...vs.map((v) => v[k]))), mx = [0, 1, 2].map((k) => Math.max(...vs.map((v) => v[k])));
        const cx = (mn[0] + mx[0]) / 2, cy = (mn[1] + mx[1]) / 2;
        const d = new THREE.Vector3(cx, cy, f.obj.position.z).sub(f.obj.position);
        f.obj.position.add(d);
        f.obj.children.forEach((m) => m.position.sub(d));
      }
    }
    this.revs = [0, 1].map(() => ({ sleeve: new THREE.Group(), cascade: null }));
    const nac = baked.filter((b) => /^BL\|737-8_Front_View_curve_0(02|15)_/.test(b.name));
    const sleeveZ = [-3.05, -1.85];
    for (const b of nac) {
      take(b);
      const regs = [-1, 1].map((s) => ({ name: s < 0 ? 'L' : 'R', poly: [[s * (ENG_X - 1.6), sleeveZ[0]], [s * (ENG_X + 1.6), sleeveZ[0]], [s * (ENG_X + 1.6), sleeveZ[1]], [s * (ENG_X - 1.6), sleeveZ[1]]] }));
      const r = splitRegions(b.geo, regs);
      mk(r.rest, b.mat);
      mk(r.parts.L, b.mat, this.revs[0].sleeve);
      mk(r.parts.R, b.mat, this.revs[1].sleeve);
    }
    const nacV = nac.length ? vertsNear(nac[0].geo, (v) => v[0] < 0 && v[2] > sleeveZ[0] && v[2] < sleeveZ[0] + 0.15) : [];
    const sleeveR = nacV.length ? Math.max(...nacV.map((v) => Math.hypot(v[0] + ENG_X, v[1] - ENG_Y))) : 0.95;
    this.revs.forEach((rv, i) => {
      M.add(rv.sleeve);
      // cascade vanes: a dark ribbed band revealed when the sleeve slides aft
      const casc = new THREE.Mesh(new THREE.CylinderGeometry(sleeveR * 0.96, sleeveR * 0.96, 0.55, 40, 1, true), this.cascadeMat);
      casc.rotation.x = Math.PI / 2;
      casc.position.set((i ? 1 : -1) * ENG_X, ENG_Y, sleeveZ[0] + 0.28);
      casc.visible = false;
      M.add(casc);
      rv.cascade = casc;
    });

    // ---------------- landing gear ----------------
    const gearBits = { L: [], R: [], N: [], doors: [] };
    const c = new THREE.Vector3();
    for (const b of baked) {
      if (used.has(b)) continue;
      const bx = b.box;
      if (is(b, 'Plane.002_76')) { gearBits.doors.push(b); take(b); continue; }
      if (bx.max.y < -1.2 && bx.min.z > -17.2 && bx.max.z < -13.4 && Math.abs(bx.min.x) < 0.7 && Math.abs(bx.max.x) < 0.7) { gearBits.N.push(b); take(b); continue; }
      if (bx.max.y < -0.6 && bx.min.z > 0.3 && bx.max.z < 1.95 && Math.max(Math.abs(bx.min.x), Math.abs(bx.max.x)) < 3.8 && Math.max(Math.abs(bx.min.x), Math.abs(bx.max.x)) > 2.2) {
        // both legs in one mesh: split by side
        const comps = components(b.geo, 1e-3), sides = [[], []];
        for (const k of comps) { k.box.getCenter(c); sides[c.x < 0 ? 0 : 1].push(...k.tris); }
        if (sides[0].length) gearBits.L.push({ ...b, geo: pickTris(b.geo, sides[0]) });
        if (sides[1].length) gearBits.R.push({ ...b, geo: pickTris(b.geo, sides[1]) });
        take(b);
      }
    }
    this.gear = {};
    const isWheel = (b) => { b.geo.computeBoundingBox(); const bb = b.geo.boundingBox; return Math.abs((bb.min.y + bb.max.y) / 2 - MAIN.wheel[1]) < 0.12 && Math.abs((bb.min.z + bb.max.z) / 2 - MAIN.wheel[2]) < 0.25 && bb.max.y - bb.min.y < 1.25; };
    const isPiston = (b) => { const bb = b.geo.boundingBox; return !isWheel(b) && bb.min.y < -2.3 && bb.max.y < -1.9; };
    for (const [sd, s] of [['L', -1], ['R', 1]]) {
      const P = new THREE.Vector3(s * MAIN.pivot[0], MAIN.pivot[1], MAIN.pivot[2]);
      const leg = new THREE.Group(); leg.position.copy(P); M.add(leg);
      const oleo = new THREE.Group(); leg.add(oleo);
      const W = new THREE.Vector3(s * MAIN.wheel[0], MAIN.wheel[1], MAIN.wheel[2]);
      const spin = new THREE.Group(); spin.position.copy(W).sub(P); oleo.add(spin);
      for (const b of gearBits[sd]) {
        b.geo.computeBoundingBox();
        if (isWheel(b)) { const me = mk(b.geo, b.mat, spin); me.position.copy(W).negate(); }
        else if (isPiston(b)) { const me = mk(b.geo, b.mat, oleo); me.position.copy(P).negate(); }
        else { const me = mk(b.geo, b.mat, leg); me.position.copy(P).negate(); }
      }
      this.gear[sd] = { leg, oleo, spin, side: s };
    }
    {
      const P = new THREE.Vector3(...NOSE.pivot);
      const leg = new THREE.Group(); leg.position.copy(P); M.add(leg);
      const steer = new THREE.Group(); steer.position.set(0, 0, NOSE.strutZ - P.z); leg.add(steer);
      const oleo = new THREE.Group(); steer.add(oleo);
      const W = new THREE.Vector3(...NOSE.wheel);
      const spin = new THREE.Group(); spin.position.copy(W).sub(P).sub(steer.position); oleo.add(spin);
      const SO = P.clone().add(steer.position);
      for (const b of gearBits.N) {
        b.geo.computeBoundingBox();
        const bb = b.geo.boundingBox;
        if (bb.max.y < -2.3 && bb.min.y < -2.6 && (bb.max.x - bb.min.x) < 0.35 && Math.abs((bb.min.z + bb.max.z) / 2 - W.z) < 0.4) { const me = mk(b.geo, b.mat, spin); me.position.copy(W).negate(); }
        else if (bb.min.y < -2.45) { const me = mk(b.geo, b.mat, oleo); me.position.copy(SO).negate(); }
        else { const me = mk(b.geo, b.mat, leg); me.position.copy(P).negate(); }
      }
      this.gear.N = { leg, steer, oleo, spin };
      // nose wheel well doors: hinged along their top outer edge
      this.noseDoors = [];
      for (const b of gearBits.doors) {
        const comps = components(b.geo, 1e-3);
        const sides = [[], []];
        for (const k of comps) { k.box.getCenter(c); sides[c.x < 0 ? 0 : 1].push(...k.tris); }
        sides.forEach((tris, i) => {
          if (!tris.length) return;
          const g = pickTris(b.geo, tris);
          g.computeBoundingBox();
          const bb = g.boundingBox, s = i ? 1 : -1;
          const hx = s > 0 ? bb.max.x : bb.min.x;
          const piv = new THREE.Group(); piv.position.set(hx, bb.max.y, 0); M.add(piv);
          const me = mk(g, b.mat, piv); me.position.set(-hx, -bb.max.y, 0);
          this.noseDoors.push({ piv, s });
        });
      }
    }
    // taxi light on the nose leg + runway turnoff lights
    this.taxiLamp = new THREE.Vector3(0, -2.2, -14.75).sub(new THREE.Vector3(...NOSE.pivot));

    // ---------------- everything else static ----------------
    for (const b of baked) {
      if (used.has(b)) continue;
      const me = mk(b.geo, b.mat);
      if (b.box.max.z < -11.6) this.noseParts.push(me);
    }
    M.traverse((o) => { if (o.isMesh) o.updateMatrix(); });
  }

  // ---- materials + livery ----
  _materials(baked) {
    const setup = (m) => { this.world?.setupMaterial?.(m); return m; };
    const navy = new THREE.Color(0x14264a), red = new THREE.Color(0xb3122a);
    this.darkMat = setup(new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.8, metalness: 0.3 }));
    this.cascadeMat = setup(new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.7, metalness: 0.5, side: THREE.DoubleSide }));
    this.slatMat = setup(new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.32, metalness: 0.75 }));
    const titles = this._titleTex();
    const logo = this._logoTex();
    const paint = (base, fn, extra = {}) => {
      const m = new THREE.MeshStandardMaterial({ color: base, roughness: 0.32, metalness: 0.05, ...extra });
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uTitles: { value: titles }, uLogo: { value: logo }, uNavy: { value: navy }, uRed: { value: red }, uLogoLit: this._logoLit || (this._logoLit = { value: 0 }) });
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPB; varying vec3 vNB;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPB = position; vNB = normal;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vPB; varying vec3 vNB;
uniform sampler2D uTitles; uniform sampler2D uLogo; uniform vec3 uNavy; uniform vec3 uRed; uniform float uLogoLit;`)
          .replace('#include <color_fragment>', `#include <color_fragment>\n${fn}`);
      };
      m.customProgramCacheKey = () => 'b737-' + this.livery + fn.length + fn.slice(0, 40);
      return setup(m);
    };
    // fuselage: white, grey belly, navy + red cheat stripes low on the sides, titles above the windows, registration aft
    this.fusMat = paint(0xf4f5f6, `
      vec3 p = vPB; float side = step(0.25, abs(vNB.x));
      float belly = smoothstep(-1.05, -1.2, p.y);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.74, 0.77), belly);
      float sweep = -0.62 + 0.11 * max(p.z - 9.0, 0.0);
      float st = smoothstep(sweep - 0.17, sweep - 0.15, p.y) * (1.0 - smoothstep(sweep - 0.01, sweep + 0.01, p.y)) * step(-15.5, p.z);
      float st2 = smoothstep(sweep - 0.25, sweep - 0.235, p.y) * (1.0 - smoothstep(sweep - 0.205, sweep - 0.19, p.y)) * step(-15.5, p.z);
      diffuseColor.rgb = mix(diffuseColor.rgb, uNavy, st * side);
      diffuseColor.rgb = mix(diffuseColor.rgb, uRed, st2 * side);
      // titles (z -10.8 .. -3.4, y 1.0 .. 1.62) and registration (z 12.2 .. 14.6, y 0.72 .. 1.12)
      float zr = p.x > 0.0 ? 1.0 : 0.0;
      vec2 uv = vec2(mix((p.z + 11.4) / 8.6, (-2.8 - p.z) / 8.6, zr), (p.y - 1.0) / 0.78);
      if (side > 0.5 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) { vec4 t = texture2D(uTitles, vec2(uv.x, 0.5 + uv.y * 0.5)); diffuseColor.rgb = mix(diffuseColor.rgb, t.rgb, t.a); }
      vec2 ur = vec2(mix((p.z - 12.2) / 2.4, (14.6 - p.z) / 2.4, zr), (p.y - 0.72) / 0.4);
      if (side > 0.5 && ur.x > 0.0 && ur.x < 1.0 && ur.y > 0.0 && ur.y < 1.0) { vec4 t = texture2D(uTitles, vec2(ur.x * 0.32, ur.y * 0.5)); diffuseColor.rgb = mix(diffuseColor.rgb, t.rgb, t.a); }
    `);
    // fin: navy with the white "T" emblem (projected from the side), lit by the logo lights at night
    this.finMat = paint(0xf4f5f6, `
      vec3 p = vPB;
      diffuseColor.rgb = mix(diffuseColor.rgb, uNavy, smoothstep(1.75, 1.95, p.y + 0.12 * (p.z - 14.0)));
      vec2 uv = vec2(p.x > 0.0 ? (20.2 - p.z) / 6.0 : (p.z - 14.2) / 6.0, (p.y - 2.3) / 6.0);
      if (abs(vNB.x) > 0.3 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) { vec4 t = texture2D(uLogo, uv); diffuseColor.rgb = mix(diffuseColor.rgb, t.rgb, t.a); }
    `, { emissive: 0x000000 });
    this.finMat.onBeforeCompile = ((prev) => (sh) => {
      prev(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uLogoLit * smoothstep(1.6, 3.5, vPB.y) * (1.0 - smoothstep(6.5, 9.0, vPB.y));');
    })(this.finMat.onBeforeCompile);
    // wing / stab: light grey; winglets navy with a red tip
    this.wingMat = paint(0xbfc3c8, `
      vec3 p = vPB;
      float wl = smoothstep(16.45, 16.6, abs(p.x));
      diffuseColor.rgb = mix(diffuseColor.rgb, uNavy, wl);
      diffuseColor.rgb = mix(diffuseColor.rgb, uRed, wl * smoothstep(2.45, 2.55, p.y));
    `, { roughness: 0.45, metalness: 0.2 });
    const nacMat = paint(0x14264a, '', { roughness: 0.3, metalness: 0.1 });
    const glass = setup(new THREE.MeshStandardMaterial({ color: 0x0b1016, roughness: 0.04, metalness: 0.2, envMapIntensity: 1.6 }));
    const cabinWin = setup(new THREE.MeshStandardMaterial({ color: 0x101418, roughness: 0.1, metalness: 0.1, envMapIntensity: 1.2 }));
    for (const b of baked) {
      const n = b.name;
      if (n === key('Cylinder_25')) b.mat = this.fusMat;
      else if (n === key('Cylinder.008_34') || n === key('NACA2411_26')) b.mat = this.wingMat;
      else if (n === key('Cylinder.017_41')) b.mat = this.wingMat;
      else if (n === key('Cylinder.007_33')) b.mat = this.finMat;
      else if (n === key('BL|737-8 Front View_curve_.002_9')) b.mat = nacMat;
      else if (n === key('Cylinder.005_31') || n === key('Cylinder.006_32')) b.mat = glass;
      else if (n === key('Cylinder.011_38')) b.mat = cabinWin;
      else if (n === key('Cylinder.016_40') || n === key('Cylinder.010_35') || n === key('Cylinder.015_39')) { b.mat = b.mat.clone(); b.mat.color.setHex(0x8a8f95); setup(b.mat); }
      else if (!b.mat.userData.b737) {
        const m = b.mat;
        m.userData.b737 = true;
        if (m.color && m.color.getHex() === 0xffffff) { m.color.setHex(0xeceef0); m.roughness = 0.4; m.metalness = 0.1; }
        setup(m);
      }
    }
  }

  _titleTex() {
    // top half: titles; bottom-left third: registration
    const cv = document.createElement('canvas');
    cv.width = 2048; cv.height = 512;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, 2048, 512);
    // titles (upper half, canvas y 0..256 = v 1..0.5)
    g.fillStyle = '#14264a';
    g.textBaseline = 'middle';
    // titles fill the width: 8.6 m x 0.78 m on the fuselage (canvas 2048 x 256 -> stretch x 1.35 compensated)
    g.save();
    g.scale(1 / 1.35, 1);
    g.font = 'bold 200px "Segoe UI", Arial, sans-serif';
    g.fillText('T-ENGINE', 40, 118);
    const w = g.measureText('T-ENGINE ').width;
    g.font = '300 200px "Segoe UI", Arial, sans-serif';
    g.fillText('AIR', 40 + w, 118);
    g.fillStyle = '#b3122a';
    g.fillRect(44, 222, w * 0.5, 16);
    g.restore();
    // registration (lower half, left 32 %)
    g.fillStyle = '#2a2e35';
    g.font = 'bold 150px "Segoe UI", Arial, sans-serif';
    g.fillText('TC-JTE', 18, 384);
    return canvasTex(cv, this.renderer);
  }

  _logoTex() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 512;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, 512, 512);
    // stylised "T": a sweeping bar + stem, with a thin red underline (white on the navy fin)
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(110, 150); g.quadraticCurveTo(260, 95, 430, 120); g.lineTo(425, 175); g.quadraticCurveTo(275, 160, 120, 205); g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(245, 160); g.lineTo(300, 152); g.lineTo(272, 395); g.lineTo(220, 395); g.closePath(); g.fill();
    g.fillStyle = '#d0263b';
    g.beginPath();
    g.moveTo(170, 420); g.quadraticCurveTo(280, 400, 380, 415); g.lineTo(378, 432); g.quadraticCurveTo(280, 420, 168, 440); g.closePath(); g.fill();
    return canvasTex(cv, this.renderer);
  }

  // ---- lights ----
  _buildLights() {
    const glow = canvasTex(glowTexture(128), this.renderer);
    const R = this.root;
    const sprite = (pos, color, size, parent = R) => {
      const m = new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
      const s = new THREE.Sprite(m);
      s.position.copy(pos);
      s.scale.setScalar(size);
      s.userData.size = size;
      s.userData.color = new THREE.Color(color);
      s.renderOrder = 10;
      s.visible = false;
      parent.add(s);
      return s;
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    this.spr = {
      navL: sprite(V(-16.62, 0.86, 4.85), 0xff2010, 0.9), navR: sprite(V(16.62, 0.86, 4.85), 0x20ff40, 0.9),
      tailL: sprite(V(-16.6, 0.86, 6.1), 0xffffff, 0.7), tailR: sprite(V(16.6, 0.86, 6.1), 0xffffff, 0.7),
      strobeL: sprite(V(-16.66, 0.9, 5.0), 0xffffff, 3.0), strobeR: sprite(V(16.66, 0.9, 5.0), 0xffffff, 3.0),
      strobeT: sprite(V(0, 1.5, 20.35), 0xffffff, 2.4),
      beaconT: sprite(V(0, 2.45, -4.6), 0xff2010, 1.5), beaconB: sprite(V(0, -1.8, 1.9), 0xff2010, 1.5),
      landL: sprite(V(-2.4, -0.82, -3.7), 0xfff1d8, 1.4), landR: sprite(V(2.4, -0.82, -3.7), 0xfff1d8, 1.4),
      turnL: sprite(V(-1.95, -0.7, -4.0), 0xfff1d8, 0.9), turnR: sprite(V(1.95, -0.7, -4.0), 0xfff1d8, 0.9),
      taxi: sprite(this.taxiLamp.clone(), 0xfff1d8, 1.0, this.gear.N.leg),
    };
    const spot = (pos, angle, pitchDown, yaw, dist = 1400) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5);
      s.position.copy(pos);
      const t = new THREE.Object3D();
      t.position.set(pos.x + Math.sin(yaw) * 10, pos.y - Math.tan(pitchDown) * 10, pos.z - 10);
      R.add(s, t);
      s.target = t;
      s.castShadow = false;
      return s;
    };
    this.landingLight = spot(V(0, -1.2, -19.2), 9 * DEG, 2.5 * DEG, 0);
    this.taxiLight = spot(V(0, -1.6, -19.0), 26 * DEG, 6 * DEG, 0, 400);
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
    const gearDown = (this.fm?.gearPos ?? 1) > 0.9;
    const land = powered && !!lt.landing, taxi = powered && !!lt.taxi;
    const night = this.world?.isNight ? 1 : 0;
    this._night = night;
    const t = this.time, day = night ? 1 : 0.35, out = !this.inside;
    for (const k of ['navL', 'navR', 'tailL', 'tailR']) this._spr(this.spr[k], nav ? 1 : 0, day);
    const sp = t % 1.0;
    const strobe = strobeOn && (sp < 0.05 || (sp > 0.11 && sp < 0.16)) ? 1 : 0;
    this._spr(this.spr.strobeL, strobe, this._night ? 2.5 : 0.9);
    this._spr(this.spr.strobeR, strobe, this._night ? 2.5 : 0.9);
    this._spr(this.spr.strobeT, strobeOn && sp > 0.5 && sp < 0.55 ? 1 : 0, this._night ? 2.5 : 0.9);
    const bp = (t * 1.0) % 1;
    this._spr(this.spr.beaconT, beaconOn ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0, 2.2);
    this._spr(this.spr.beaconB, beaconOn ? Math.max(0, Math.sin((bp + 0.5) * Math.PI * 2)) ** 6 : 0, 2.2);
    for (const k of ['landL', 'landR']) this._spr(this.spr[k], land && out ? 1 : 0, 1.3);
    for (const k of ['turnL', 'turnR']) this._spr(this.spr[k], taxi && out ? 1 : 0, 1.0);
    this._spr(this.spr.taxi, taxi && gearDown && out ? 1 : 0, 1.1);
    this.landingLight.intensity = land ? 6000 : 0;
    this.taxiLight.intensity = taxi && gearDown ? 2200 : 0;
    if (this._logoLit) this._logoLit.value = nav && night ? 0.55 : 0;
  }

  // ---- per frame ----
  update(dt, readouts) {
    if (!this.model) return;
    const fm = this.fm, r = readouts || {};
    this.time += dt;
    if (fm?.pos) {
      this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
      this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    }
    this._updateGear(dt, fm);
    this._updateSurfaces(dt, fm);
    this._updateEngines(dt, r);
    this._updateLights(r);
    if (this.fx) this.fx.update(dt);
    this.cockpit?.update(dt, r, this.inside);
  }

  _updateGear(dt, fm) {
    const pos = clamp(fm?.gearPos ?? (fm?.controls?.gear === 0 ? 0 : 1), 0, 1);
    const dmg = fm?.damage || {}, gs = fm?.gearState || [];
    if (!this._gi) {
      const spec = fm?.spec?.gear || [];
      const find = (re, i) => { const k = spec.findIndex((g) => re.test(g?.name || '')); return k >= 0 ? k : i; };
      this._gi = { N: find(/nose/i, 0), L: find(/left/i, 1), R: find(/right/i, 2) };
    }
    // retraction: the legs move over the middle of the gear cycle, the nose doors at the ends
    const legT = smooth(0.12, 0.92, pos);
    for (const sd of ['L', 'R']) {
      const G = this.gear[sd], st = gs[this._gi[sd]] || {};
      const collapsed = dmg[sd === 'L' ? 'leftGear' : 'rightGear'] === 'collapsed';
      G.leg.rotation.z = collapsed ? -G.side * 50 * DEG : -G.side * (1 - legT) * 88 * DEG;
      G.oleo.position.y = clamp((st.compression || 0) - 0.03, 0, 0.36);
      G.spin.rotation.x += (st.omega || 0) * dt * -1;
    }
    {
      const G = this.gear.N, st = gs[this._gi.N] || {};
      const collapsed = dmg.noseGear === 'collapsed';
      G.leg.rotation.x = collapsed ? 60 * DEG : (1 - legT) * 94 * DEG;
      G.oleo.position.y = clamp((st.compression || 0) - 0.02, 0, 0.3);
      G.steer.rotation.y = -(fm?._steer || 0) * (pos > 0.99 ? 1 : 0);
      G.spin.rotation.x += (st.omega || 0) * dt * -1;
      // doors: open while the leg is moving or down; closed only when fully up
      const open = pos > 0.02 ? smooth(0.0, 0.1, pos) : 0;
      for (const d of this.noseDoors) d.piv.rotation.z = -d.s * (1 - open) * (d.s > 0 ? 88 : 89) * DEG;
    }
  }

  _hingeSet(h, ang, slide = 0, drop = 0) {
    if (!h) return;
    h.pivot.quaternion.setFromAxisAngle(h.axis, h.sign * ang);
    h.pivot.position.copy(h.p0).addScaledVector(h.aft, slide);
    h.pivot.position.y -= drop;
  }

  _updateSurfaces(dt, fm) {
    const s = fm?.surf || { aileron: 0, elevator: 0, rudder: 0 }, S = this.surf;
    const flap = clamp(fm?.flap || 0, 0, 1);
    const flapDeg = flap * (this.spec?.flapMaxDeg || 40);
    // Fowler travel mostly in the first detents, deflection grows with the detent
    const travel = smooth(0, 15, flapDeg);
    for (const m of this.coves || []) m.visible = flap > 0.002;
    for (const k of ['flapInL', 'flapInR', 'flapOutL', 'flapOutR']) {
      const h = S[k];
      if (h) this._hingeSet(h, flapDeg * 0.95 * DEG, travel * h.chord * 0.42, travel * 0.1);
    }
    // ailerons ±20°, elevators 22° up / 15° down, rudder ±26°
    const ail = clamp(s.aileron || 0, -1, 1);
    this._hingeSet(S.ailL, ail * 20 * DEG);
    this._hingeSet(S.ailR, -ail * 20 * DEG);
    const el = s.elevator || 0;
    const elA = -el * (el > 0 ? 22 : 15) * DEG;
    this._hingeSet(S.elevL, elA);
    this._hingeSet(S.elevR, elA);
    if (S.rudder) S.rudder.pivot.quaternion.setFromAxisAngle(S.rudder.axis, (s.rudder || 0) * 26 * DEG);
    // stabilizer trim: leading edge down = nose up
    const trim = fm?.controls?.trim || 0;
    this.stabG.rotation.x = -trim * (this.spec?.stabTrim || 4.5) * DEG * 0.5;
    // spoilers: speedbrake (flight detent 50 %, on the ground all panels to 60°) + roll spoilers on the up-aileron side
    const sb = clamp(fm?.speedbrakePos ?? fm?.controls?.speedbrake ?? 0, 0, 1);
    const ground = fm?.onGround !== false && (fm?.gearState || []).some((g) => g?.contact);
    for (let i = 0; i < SPOILERS.length; i++) for (const sd of ['L', 'R']) {
      const h = S[`sp${i}${sd}`];
      if (!h) continue;
      let a = 0;
      if (h.kind === 'g') a = ground ? sb * 60 : 0;
      else {
        a = sb * (ground ? 60 : 32);
        const roll = sd === 'L' ? -ail : ail; // left spoilers up for a left roll (ail < 0)
        a = Math.max(a, smooth(0.1, 1, roll) * 38);
      }
      this._hingeSet(h, -a * DEG);
    }
    // slats: extended with flaps 1-5, fully down beyond 10; Kruegers out with any flap
    const slatT = flapDeg < 0.3 ? 0 : flapDeg < 9 ? 0.6 : 1;
    this.slatPos = approach(this.slatPos, slatT, (dt || 0) / 6);
    this.kruegerPos = approach(this.kruegerPos, flapDeg > 0.3 ? 1 : 0, (dt || 0) / 5);
    for (let i = 0; i < SLATS.length; i++) for (const sd of ['L', 'R']) {
      const h = S[`slat${i}${sd}`];
      if (h) this._hingeSet(h, this.slatPos * 20 * DEG, -this.slatPos * 0.42, this.slatPos * 0.12);
    }
    for (const sd of ['L', 'R']) this._hingeSet(S['kru' + sd], this.kruegerPos * 105 * DEG);
  }

  _updateEngines(dt, r) {
    if (!dt) return;
    const n1 = r.n1;
    for (const f of this.fans) {
      const pct = (Array.isArray(n1) ? n1[f.engine] : n1) || 0;
      f.angle = (f.angle + dt * (pct / 100) * 52) % (Math.PI * 2);
      f.obj.rotation.z = f.angle * (f.engine ? -1 : 1);
    }
    const rp = r.reverserPos, all = r.reverse ?? this.sys?.state?.engine?.reverse ?? 0;
    this.revs.forEach((rv, i) => {
      const tgt = clamp(Array.isArray(rp) ? rp[i] ?? 0 : all, 0, 1);
      this.revPos[i] = Array.isArray(rp) ? tgt : approach(this.revPos[i], tgt, dt * 1.2);
      rv.sleeve.position.z = this.revPos[i] * 0.55;
      rv.cascade.visible = this.revPos[i] > 0.03;
    });
  }

  // ---- views ----
  setInterior(inside) {
    this.inside = !!inside;
    for (const m of this.noseParts || []) m.visible = !this.inside;
    this.cockpit?.setVisible?.(this.inside);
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
        for (const k in m) if (m[k]?.isTexture && !seen.has(m[k])) { seen.add(m[k]); m[k].dispose(); }
        m.dispose();
      }
    });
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
