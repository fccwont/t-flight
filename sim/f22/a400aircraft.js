// Airbus A400M Atlas visuals: Sketchfab glTF (assets/models/a400m.glb, "Airbus A400M Atlas - ZM403" by mgg8, CC0) in
// the flight-model body frame. The model has no animation; everything that moves is separated here at load:
//   - 4 x 8-blade propellers (blades + spinners picked out of the palette meshes by connected components), spinning
//     with the engines, "down between engines" (the two props on each wing turn opposite ways), blur disc at speed
//   - landing gear: the 2 x 6 main wheels retract straight up into the sponsons, the twin nose wheels fold forward
//   - elevators (separate pieces) and rudder (separate piece) on their hinge lines
//   - Fowler flaps (2 segments per side) and ailerons cut out of the wing skins along the trailing edge (meshsplit.js)
//   - rear cargo ramp (hinged at its front, level for airdrops, down to the ground when parked) and the upper cargo
//     door (swings up into the tail), cut out of the fuselage skins; inside: cabin lining (back faces), cargo floor
//     and the pallets still on board
// Effects: nav / strobe / beacon lights, landing light, contrails above ~28 000 ft, fireball + smoke when destroyed.
// Model space: nose +Z, left +X, up +Y, metres, tires on y = 0; body = (-mx, my - 3.6, 5.4 - mz).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { splitRegions, components, pickTris, dropTris, hinge } from './meshsplit.js';
import { A400Cockpit } from './a400cockpit.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
export const A400MODEL = { url: 'assets/models/a400m.glb', cg: [5.4, 3.6] };
export const A400CREDITS = '3D model (CC0): "Airbus A400M Atlas — ZM403" — mgg8 (sketchfab.com/mgg8), https://sketchfab.com/3d-models/airbus-a400m-atlas-zm403-31265c33e48146c28124fdd11e34a674 · Flight deck: A380X cockpit by FlyByWire Simulations (flybywiresim.com), CC BY-NC 4.0, changed; not endorsed by FlyByWire';

// wing planform (left wing, model x -> trailing / leading edge z), measured on the skin
const TE = [[3, 1.61], [4, 1.52], [6, 1.39], [8, 1.26], [10, 1.1], [12, 0.98], [14, 0.82], [16, 0.7], [18, 0.54], [20, 0.41], [21, 0.33]];
const LE = [[3, 8.99], [4, 8.66], [6, 7.9], [8, 7.3], [10, 6.65], [12, 5.95], [14, 5.19], [16, 4.62], [18, 3.9], [20, 3.27], [21, 2.92]];
const tab = (t, x) => { for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (x - t[i - 1][0])) / (t[i][0] - t[i - 1][0]); return t[t.length - 1][1]; };
// trailing-edge surfaces: [name, x0, x1, chord fraction]
const TES = [['flapI', 3.1, 8.9, 0.3], ['flapO', 9.1, 14.5, 0.3], ['ail', 14.7, 20.6, 0.27]];
// propellers: hub (x, y) and the z range of the blades / spinner
const PROPS = [
  { name: 'eng1', hub: [12.735, 4.395], z: [8.9, 9.45, 10.55], dir: 1 }, { name: 'eng2', hub: [6.825, 4.725], z: [10.6, 11.15, 12.25], dir: -1 },
  { name: 'eng3', hub: [-6.825, 4.725], z: [10.6, 11.15, 12.25], dir: 1 }, { name: 'eng4', hub: [-12.735, 4.395], z: [8.9, 9.45, 10.55], dir: -1 },
];
const RAMP = { z0: -2.5, z1: -9.6, y0: 2.08 }; // ramp hinge at its front edge
const DOOR = { z0: -9.6, z1: -15.9, y1: 6.0 }; // cargo door hinge at its aft edge

// convex hull of 2-D points (monotone chain)
function hull2(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function bez2(a, b, c, u, o) { return o.set((1 - u) ** 2 * a.x + 2 * (1 - u) * u * b.x + u * u * c.x, (1 - u) ** 2 * a.y + 2 * (1 - u) * u * b.y + u * u * c.y, (1 - u) ** 2 * a.z + 2 * (1 - u) * u * b.z + u * u * c.z); }

function dotTex(soft = 0.5) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(soft, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// propeller blur disc: dark grey, denser toward the blade roots, faint yellow tip ring
function discTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d'), gr = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(20,22,24,0)'); gr.addColorStop(0.16, 'rgba(20,22,24,0.55)'); gr.addColorStop(0.5, 'rgba(26,28,30,0.35)');
  gr.addColorStop(0.9, 'rgba(30,32,34,0.25)'); gr.addColorStop(0.93, 'rgba(200,170,40,0.35)'); gr.addColorStop(0.985, 'rgba(200,170,40,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class A400Aircraft {
  constructor({ scene, renderer, world, fm, quality, ai = false }) {
    Object.assign(this, { scene, renderer, world, fm, quality, ai }); // ai: a computer-flown A400M (no flight deck)
    this.root = new THREE.Group();
    this.root.name = 'a400m';
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.eye = new THREE.Vector3(...fm.spec.pilotEye);
    this.inside = false;
    this.fx = [];
    this.dot = dotTex(0.35);
    this.smokeTex = dotTex(0.6);
    this.bayPos = 0; // cargo ramp 0 (closed) .. 1 (open), the combat layer's "bay"
    this.doorPos = 0;
    this.surf = {};
    this.props = [];
    this.propAngle = 0;
    this.cargoLeft = 6;
  }

  async load(progress = () => {}) {
    const gltf = await new GLTFLoader().loadAsync(A400MODEL.url, (e) => e.total && progress(e.loaded / e.total, 'A400M modeli yükleniyor…'));
    const src = gltf.scene;
    src.updateMatrixWorld(true);
    const [cgZ, cgY] = A400MODEL.cg;
    // model space group inside the body frame: (x, y, z) -> (-x, y - cgY, cgZ - z)
    const M = new THREE.Group();
    M.rotation.y = Math.PI;
    M.position.set(0, -cgY, cgZ);
    this.model = M;
    this.body.add(M);
    // bake every mesh into model space
    const baked = [];
    src.traverse((o) => { if (o.isMesh) baked.push({ name: o.name, geo: o.geometry.clone().applyMatrix4(o.matrixWorld), mat: o.material }); });
    for (const b of baked) {
      const m = b.mat;
      if (m.map) m.map.anisotropy = 8;
      this.world.setupMaterial?.(m);
    }
    // fuselage skins: one closed shell; seen from inside (open ramp, cockpit) the back faces are the cabin lining
    for (const b of baked) if (/fus_paint/.test(b.mat.name)) this._lining(b.mat);
    const mk = (geo, mat, parent = M) => { const me = new THREE.Mesh(geo, mat); me.castShadow = me.receiveShadow = true; parent.add(me); return me; };
    const byMat = (re) => baked.filter((b) => re.test(b.mat.name));
    const cen = new THREE.Vector3();

    // ---- propellers + landing gear: picked out of the palette meshes ----
    const props = PROPS.map((p) => ({ ...p, parts: [] }));
    const gear = { L: [], R: [], N: [] };
    const panes = [];
    const staticPal = [];
    for (const b of byMat(/^PaletteMaterial001$/)) {
      const comps = components(b.geo, 2e-3), take = [];
      for (const c of comps) {
        c.box.getCenter(cen);
        const n = c.tris.length;
        let owner = null;
        for (const p of props) {
          const d = Math.hypot(cen.x - p.hub[0], cen.y - p.hub[1]);
          if (d > 2.9 || c.box.min.z < p.z[0] - 0.05 || c.box.max.z > p.z[2] + 0.05) continue;
          const blade = cen.z < p.z[1] && (n >= 300 || n <= 20);
          if (d < 0.15 || blade) owner = p;
        }
        if (owner) { owner.parts.push({ b, tris: c.tris }); take.push(...c.tris); continue; }
        // flight deck windows: the dark panes in front of / beside the pilots
        const ax0 = Math.abs(cen.x);
        if ((cen.z > 18.9 && cen.z < 21 && cen.y > 4.4 && cen.y < 5.3 && ax0 < 2.1 && n >= 200) || (ax0 > 2.05 && ax0 < 2.35 && cen.y > 3.3 && cen.y < 3.7 && cen.z > 18.7 && cen.z < 19.5)) {
          panes.push({ b, tris: c.tris, box: c.box.clone().expandByScalar(0.07) }); take.push(...c.tris); continue;
        }
        if (c.box.max.y < 1.45) {
          const ax = Math.abs(cen.x);
          if (ax > 2.3 && ax < 4.0 && cen.z > 1.3 && cen.z < 6.7) { gear[cen.x > 0 ? 'L' : 'R'].push({ b, tris: c.tris, c: cen.clone(), box: c.box.clone(), n }); take.push(...c.tris); }
          else if (ax < 0.6 && cen.z > 16.5 && cen.z < 18.5) { gear.N.push({ b, tris: c.tris, c: cen.clone(), box: c.box.clone(), n }); take.push(...c.tris); }
        }
      }
      staticPal.push({ b, take });
    }
    for (const { b, take } of staticPal) { b.orig = b.geo; b.geo = dropTris(b.geo, take); }
    // windows: the modelled dark panes outside; from the flight deck they are clear, and the skin behind each pane
    // is cut away: first a horizontal band at window height is clipped out of the nose skin (clipping works in the
    // x-z plane, so the geometry is turned y -> x for it), then the band is split along each pane's outline
    // (convex hull in x-z) into "behind a pane" (hidden inside) and the posts between the panes
    this.canopyGlass = [];
    const hulls = [];
    for (const pn of panes) {
      const me = mk(pickTris(pn.b.orig, pn.tris), pn.b.mat);
      me.userData.outMat = pn.b.mat;
      this.canopyGlass.push(me);
      const pa = me.geometry.attributes.position, pts = [];
      for (let i = 0; i < pa.count; i++) pts.push([pa.getX(i), pa.getZ(i)]);
      hulls.push(hull2(pts));
    }
    const toX = new THREE.Matrix4().makeRotationZ(-Math.PI / 2), fromX = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
    const BAND = [[4.42, 18.4], [5.3, 18.4], [5.3, 21.3], [4.42, 21.3]]; // (y, z)
    this.windowSkin = new THREE.Group();
    M.add(this.windowSkin);
    for (const b of byMat(/fus_paint/)) {
      const sp = splitRegions(b.geo.clone().applyMatrix4(toX), [{ name: 'band', poly: BAND }]);
      b.geo = sp.rest.applyMatrix4(fromX);
      const band = sp.parts.band.applyMatrix4(fromX);
      const sp2 = splitRegions(band, hulls.map((h, i) => ({ name: 'w' + i, poly: h })));
      mk(sp2.rest, b.mat); // window posts
      for (let i = 0; i < hulls.length; i++) mk(sp2.parts['w' + i], b.mat, this.windowSkin);
    }
    const discMat = new THREE.MeshBasicMaterial({ map: discTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
    // ---- fuselage: cargo ramp + door cut out of the three skins ----
    const fusRegions = [
      { name: 'ramp', poly: [[-3.2, RAMP.z0], [3.2, RAMP.z0], [3.2, RAMP.z1], [-3.2, RAMP.z1]], skin: 'bottom' },
      { name: 'door', poly: [[-3.2, DOOR.z0], [3.2, DOOR.z0], [3.2, DOOR.z1], [-3.2, DOOR.z1]], skin: 'bottom' },
    ];
    const rampG = new THREE.Group(), doorG = new THREE.Group();
    const noseDoors = [];
    for (const b of byMat(/fus_paint/)) {
      // nose gear doors: two thin open panels hanging beside the nose wheels (hinged along their top edge)
      const nd = components(b.geo, 2e-3).filter((c) => { c.box.getCenter(cen); return c.tris.length <= 24 && Math.abs(cen.x) > 0.4 && Math.abs(cen.x) < 0.6 && cen.z > 16 && cen.z < 18.3 && c.box.max.y < 1.4; });
      for (const c of nd) {
        c.box.getCenter(cen);
        const sx = Math.sign(cen.x), g = new THREE.Group();
        g.position.set(cen.x, c.box.max.y, 0);
        M.add(g);
        const me = mk(pickTris(b.geo, c.tris), b.mat, g);
        me.position.set(-cen.x, -c.box.max.y, 0);
        noseDoors.push({ g, sx });
      }
      if (nd.length) b.geo = dropTris(b.geo, nd.flatMap((c) => c.tris));
      const sp = splitRegions(b.geo, fusRegions);
      b.geo = sp.rest;
      mk(sp.parts.ramp, b.mat, rampG); mk(sp.parts.door, b.mat, doorG);
    }
    // ---- wing: flaps + ailerons cut out of the top / bottom skins; elevators are separate pieces ----
    const teRegions = [];
    for (const [name, x0, x1, f] of TES) for (const s of [1, -1]) {
      const p = (x, k) => [s * x, k ? tab(TE, x) + f * (tab(LE, x) - tab(TE, x)) : tab(TE, x) - 0.4];
      teRegions.push({ name: name + (s > 0 ? 'L' : 'R'), poly: [p(x0, 0), p(x1, 0), p(x1, 1), p(x0, 1)], x0, x1, f, s });
    }
    const teG = Object.fromEntries(teRegions.map((r) => [r.name, new THREE.Group()]));
    const elevG = { L: new THREE.Group(), R: new THREE.Group() };
    for (const b of byMat(/^a400_wing_paint_(top|bottom)$/)) {
      const comps = components(b.geo, 2e-3), el = [];
      for (const c of comps) {
        c.box.getCenter(cen);
        if (c.box.min.y > 13.2 && Math.abs(cen.x) > 0.6 && Math.abs(cen.x) < 8.8 && c.box.max.z < -17.7 && c.tris.length > 500) {
          mk(pickTris(b.geo, c.tris), b.mat, elevG[cen.x > 0 ? 'L' : 'R']);
          el.push(...c.tris);
        }
      }
      const rest = dropTris(b.geo, el);
      const sp = splitRegions(rest, teRegions);
      b.geo = sp.rest;
      for (const r of teRegions) mk(sp.parts[r.name], b.mat, teG[r.name]);
    }
    // ---- rudder: separate piece of the fin ----
    const rudG = new THREE.Group();
    for (const b of byMat(/^a400_fin_paint_side$/)) {
      const comps = components(b.geo, 2e-3);
      const rud = comps.find((c) => c.box.min.y > 7 && c.box.max.y < 13.7 && c.box.max.x < 0.35 && c.box.min.z < -20.5 && c.tris.length > 1000);
      if (rud) { mk(pickTris(b.geo, rud.tris), b.mat, rudG); b.geo = dropTris(b.geo, rud.tris); }
    }
    // ---- static airframe (the palette meshes minus the props / gear picked out above) ----
    for (const b of baked) if (!/^PaletteMaterial001$/.test(b.mat.name)) {
      const me = mk(b.geo, b.mat);
      if (/^PaletteMaterial00[23]$/.test(b.mat.name)) me.visible = false; // nav light lenses: replaced by sprites
    }
    for (const { b } of staticPal) mk(b.geo, b.mat);

    // ---- hinged surfaces: + = trailing edge down (ramp: + = down / open, door: + = up / open) ----
    const hingeOf = (name, grp, p0, p1, wantDown = true) => {
      M.add(grp);
      const box = new THREE.Box3();
      grp.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox); } });
      box.getCenter(cen);
      const h = hinge(M, grp, p0, p1);
      const c0 = cen.clone().sub(new THREE.Vector3(...p0));
      const moved = c0.clone().applyAxisAngle(h.axis, 0.2).y - c0.y;
      h.sign = (moved < 0) === wantDown ? 1 : -1;
      this.surf[name] = h;
      return h;
    };
    const hingeY = (grp, x) => {
      // mean height of the piece's vertices near span station x (the hinge sits mid-thickness)
      let s = 0, n = 0;
      grp.traverse((o) => {
        if (!o.isMesh) return;
        const p = o.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x) < 0.35) { s += p.getY(i); n++; }
      });
      return n ? s / n : 5.5;
    };
    for (const r of teRegions) {
      const g = teG[r.name], zh = (x) => tab(TE, x) + r.f * (tab(LE, x) - tab(TE, x));
      const xa = r.s * r.x0, xb = r.s * r.x1;
      const h = hingeOf(r.name, g, [xa, hingeY(g, xa), zh(r.x0)], [xb, hingeY(g, xb), zh(r.x1)]);
      h.chord = r.f * (tab(LE, (r.x0 + r.x1) / 2) - tab(TE, (r.x0 + r.x1) / 2));
    }
    hingeOf('elevL', elevG.L, [0.62, 13.55, -17.85], [8.73, 13.55, -21.52]);
    hingeOf('elevR', elevG.R, [-0.62, 13.55, -17.85], [-8.73, 13.55, -21.52]);
    hingeOf('rudder', rudG, [0, 7.4, -14.57], [0, 13.4, -18.87], false);
    hingeOf('ramp', rampG, [-2.9, RAMP.y0, RAMP.z0], [2.9, RAMP.y0, RAMP.z0], true);
    hingeOf('door', doorG, [-2.9, DOOR.y1, DOOR.z1], [2.9, DOOR.y1, DOOR.z1], false);
    // ---- propellers ----
    for (const p of props) {
      const pivot = new THREE.Group();
      pivot.position.set(p.hub[0], p.hub[1], 0);
      M.add(pivot);
      const spin = new THREE.Group();
      pivot.add(spin);
      const bySrc = new Map();
      for (const { b, tris } of p.parts) { if (!bySrc.has(b)) bySrc.set(b, []); bySrc.get(b).push(...tris); }
      const bladeMats = [];
      for (const [b, tris] of bySrc) {
        const mat = b.mat.clone();
        mat.transparent = true;
        bladeMats.push(mat);
        const me = mk(pickTris(b.orig, tris), mat, spin);
        me.position.set(-p.hub[0], -p.hub[1], 0);
      }
      const disc = new THREE.Mesh(new THREE.CircleGeometry(2.68, 48), discMat.clone());
      disc.position.set(0, 0, (p.z[0] + p.z[1]) / 2);
      disc.renderOrder = 5;
      pivot.add(disc);
      this.props.push({ spin, disc, dir: p.dir, mats: bladeMats, angle: Math.random() * 6 });
    }
    // ---- landing gear ----
    // mains: per side three trailing legs (one per twin-wheel row): leg (pivot at the strut top) > oleo slide
    // (shock strut stroke) > wheel spin groups. Nose: fold (pivot at the bay) > steer (strut axis) > oleo > wheels.
    const meshOf = (list, parent, origin) => {
      const bySrc = new Map();
      for (const { b, tris } of list) { if (!bySrc.has(b)) bySrc.set(b, []); bySrc.get(b).push(...tris); }
      for (const [b, tris] of bySrc) { const me = mk(pickTris(b.orig, tris), b.mat, parent); me.position.copy(origin).negate(); }
    };
    const wheelsOf = (list, slide, slideO) => {
      // tyres (big components) and hubs grouped by wheel position; each wheel spins about its own axle (model x)
      const groups = new Map();
      for (const it of list.filter((q) => q.n >= 400)) {
        const k = Math.round(it.c.x * 5) + ':' + Math.round(it.c.z * 2);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(it);
      }
      const out = [];
      for (const items of groups.values()) {
        const tyre = items.reduce((a, q) => (q.n > a.n ? q : a));
        const wc = new THREE.Vector3(); tyre.box.getCenter(wc);
        const sp = new THREE.Group(); sp.position.copy(wc).sub(slideO); slide.add(sp);
        meshOf(items, sp, wc);
        out.push(sp);
      }
      return { out, rest: list.filter((q) => q.n < 400) };
    };
    this.gear = [];
    for (const k of ['L', 'R']) {
      const sx = k === 'L' ? 1 : -1;
      for (let row = 0; row < 3; row++) {
        const list = gear[k].filter((q) => (q.c.z < 3 ? 0 : q.c.z < 5 ? 1 : 2) === row);
        if (!list.length) continue;
        const strut = list.find((q) => q.n === 64) || list[0];
        const piv = new THREE.Vector3(strut.c.x, 1.36, strut.c.z);
        const leg = new THREE.Group(); leg.position.copy(piv); M.add(leg);
        const slide = new THREE.Group(); leg.add(slide);
        const w = wheelsOf(list, slide, piv);
        meshOf(w.rest, slide, piv);
        this.gear.push({ kind: 'main', idx: k === 'L' ? 1 : 2, row, sx, leg, slide, wheels: w.out, p0: piv.clone() });
      }
    }
    {
      const fold = new THREE.Group(), fp = new THREE.Vector3(0, 1.3, 17.3);
      fold.position.copy(fp); M.add(fold);
      const sp = new THREE.Vector3(0, 1.3, 17.33); // steering axis (strut centreline)
      const steer = new THREE.Group(); steer.position.copy(sp).sub(fp); fold.add(steer);
      const slide = new THREE.Group(); steer.add(slide);
      const brace = gear.N.filter((q) => q.n === 40), upper = gear.N.filter((q) => q.n === 64 && q.box.max.y > 1.2);
      const lower = gear.N.filter((q) => !brace.includes(q) && !upper.includes(q));
      meshOf(brace, fold, fp);
      meshOf(upper, steer, sp);
      const w = wheelsOf(lower, slide, sp);
      meshOf(w.rest, slide, sp);
      this.gear.push({ kind: 'nose', idx: 0, leg: fold, steer, slide, wheels: w.out, p0: fp.clone() });
    }
    this.noseDoors = noseDoors;
    // ---- cabin: cargo floor + the pallets on board (visible through the open ramp) ----
    this._cabin(M);
    this._pods(M);
    M.updateMatrixWorld(true);
    this._buildFx();
    if (!this.ai) {
      // flight deck: the A380 one the real A400M's was developed from (a400xcockpit.js); ?pit=fg / ?pit=proc and cards
      // without block-compressed textures get the older ones below
      if (!/pit=(proc|fg)/.test(location.search)) try {
        const { A400XCockpit, a400xSupported } = await import('./a400xcockpit.js');
        if (a400xSupported(this.renderer)) { const ck = new A400XCockpit({ fm: this.fm, body: this.body, eye: this.eye, world: this.world }); ck.build(); await ck.load(this.renderer, (f) => progress(0.55 + 0.42 * f, 'A400M kokpiti yükleniyor…')); this.cockpit = ck; this.eye.set(...ck.fgEye); }
      } catch (e) { console.warn('A400M flight deck not loaded, older deck used', e); this.body.children.filter((o) => o.name === 'a400x-pit').forEach((o) => this.body.remove(o)); }
      if (!this.cockpit) {
        this.cockpit = new A400Cockpit({ fm: this.fm, body: this.body, eye: this.eye, world: this.world });
        this.cockpit.build();
        if (!/[?&]pit=proc/.test(location.search)) try { await (await import('./a400fgdeck.js')).loadA400Deck(this.cockpit, this); } catch (e) { console.warn('A400M FG deck unavailable, keeping the procedural one', e); }
      }
      this.cockpit.group.visible = false;
    }
    this.scene.add(this.root);
    progress(1, 'A400M hazır');
  }

  // back faces of the fuselage skin = cabin lining: frames every 0.5 m along the fuselage, stringers, insulation
  _lining(m) {
    m.side = THREE.DoubleSide;
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.uniforms.uPit = (this.uPit ||= { value: 0 });
      sh.vertexShader = 'varying vec3 vMPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vMPos = position;');
      sh.fragmentShader = 'uniform float uPit;\nvarying vec3 vMPos;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        if (uPit > 0.5 && vMPos.z > 16.6 && vMPos.y > 2.9) discard; // from the flight deck: the FlightGear deck shell is the interior
        if (!gl_FrontFacing) {
          float df = abs(fract(vMPos.z * 2.0) - 0.5) * 2.0;
          float ds = abs(fract(vMPos.y * 2.5 + vMPos.x * 0.3) - 0.5) * 2.0;
          float frame = 1.0 - smoothstep(0.08, 0.16, df);
          float str = 1.0 - smoothstep(0.04, 0.1, ds);
          vec3 blanket = vec3(0.17, 0.18, 0.17) * (0.92 + 0.08 * sin(vMPos.z * 5.1) * sin(vMPos.y * 4.3));
          vec3 c = mix(blanket, vec3(0.11, 0.115, 0.12), max(frame, str * 0.6));
          // flight deck (nose, above its floor): Airbus blue-grey trim panels with fine seams; the window posts and
          // sills (window band) dark grey, not the cabin's frame / stringer pattern or the exterior paint
          if (vMPos.z > 17.0 && vMPos.y > 3.2) {
            float seam = 1.0 - smoothstep(0.004, 0.012, abs(fract(vMPos.z * 1.6) - 0.5) * 0.625);
            float hseam = 1.0 - smoothstep(0.004, 0.012, abs(vMPos.y - 4.3));
            c = vec3(0.24, 0.265, 0.285) * (0.96 + 0.04 * sin(vMPos.z * 7.3 + vMPos.y * 3.1)) * (1.0 - 0.45 * max(seam, hseam));
            if (vMPos.y > 4.36 && vMPos.y < 5.36 && vMPos.z > 18.3) c = vec3(0.13, 0.142, 0.152);
          }
          diffuseColor.rgb = c;
        }`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // inside the closed fuselage most of the sky is occluded: damp the env (ambient) light on the lining
        if (!gl_FrontFacing) { reflectedLight.indirectDiffuse *= (vMPos.z > 17.0 && vMPos.y > 3.2) ? 0.9 : 0.5; reflectedLight.indirectSpecular *= 0.25; }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (!gl_FrontFacing) roughnessFactor = (vMPos.z > 17.0 && vMPos.y > 3.2) ? 0.8 : 0.95;`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        if (!gl_FrontFacing) metalnessFactor = 0.0;`)
        .replace('#include <opaque_fragment>', `if (!gl_FrontFacing && !(vMPos.z > 17.0 && vMPos.y > 3.2)) outgoingLight *= 0.6;
        #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'a400skin4';
    m.needsUpdate = true;
  }

  _cabin(M) {
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x4a4d4f, roughness: 0.8, metalness: 0.3 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x8a8e90, roughness: 0.4, metalness: 0.8 });
    this.world.setupMaterial?.(floorMat); this.world.setupMaterial?.(railMat);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.08, 17.5), floorMat);
    floor.position.set(0, 2.0, 6.3); floor.receiveShadow = true; M.add(floor);
    for (const x of [-1.25, -0.4, 0.4, 1.25]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 17.5), railMat); r.position.set(x, 2.06, 6.3); M.add(r); }
    // the floor continues on the ramp (moves with it)
    const rf = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.06, 7.3), floorMat);
    const rampG = this.surf.ramp.group;
    rf.position.copy(new THREE.Vector3(0, 3.24, -6.05).sub(rampG.position));
    rf.rotation.x = Math.atan2(4.1 - 2.08, 7.1); // laid on the ramp's inner skin (the ramp slopes up aft)
    rampG.add(rf);
    this.rampFloor = rf;
    // pallets: 6 x (wooden pallet + cargo net box), aft one first out
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x5b5a3e, roughness: 0.85 });
    const palMat = new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.9 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0xc8a020, roughness: 0.7 });
    for (const m of [crateMat, palMat, strapMat]) this.world.setupMaterial?.(m);
    this.palletTpl = A400Aircraft.pallet(crateMat, palMat, strapMat);
    this.pallets = [];
    for (let i = 0; i < 6; i++) {
      const p = this.palletTpl.clone();
      p.position.set(0, 2.04, -0.9 + i * 2.5);
      M.add(p);
      this.pallets.push(p);
    }
  }

  // air-to-air refuelling: a hose-and-drogue pod under each outer wing (pylon, ram-air turbine at the nose), the
  // hose (chain of short segments on a sagging curve) and the drogue (coupling + basket). Body frame.
  _pods(M) {
    const W = this.world;
    const podMat = new THREE.MeshStandardMaterial({ color: 0x9ea6ac, roughness: 0.5, metalness: 0.35 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.6, metalness: 0.4 });
    const hoseMat = new THREE.MeshStandardMaterial({ color: 0x1c1d1e, roughness: 0.75, metalness: 0.1 });
    const basketMat = new THREE.MeshStandardMaterial({ color: 0xe6e6e0, roughness: 0.8, side: THREE.DoubleSide });
    const ringMat = new THREE.MeshStandardMaterial({ color: 0xd8b020, roughness: 0.5, metalness: 0.3 });
    for (const m of [podMat, darkMat, hoseMat, basketMat, ringMat]) W.setupMaterial?.(m);
    const prof = [[0, 1.75], [0.12, 1.7], [0.3, 1.4], [0.38, 0.9], [0.38, -1.2], [0.3, -1.6], [0.2, -1.75], [0, -1.75]].map(([r, y]) => new THREE.Vector2(r, y));
    const podGeo = new THREE.LatheGeometry(prof, 24).rotateX(Math.PI / 2); // nose toward model +z
    this.hoses = [];
    const segGeo = new THREE.CylinderGeometry(0.065, 0.065, 1, 8, 1, true).rotateX(Math.PI / 2);
    const basketGeo = new THREE.LatheGeometry([[0.1, 0], [0.16, 0.35], [0.36, 0.85], [0.6, 1.25]].map(([r, y]) => new THREE.Vector2(r, y)), 20).rotateX(Math.PI / 2);
    for (const sx of [1, -1]) {
      // pod in model space (left wing = +x)
      const pod = new THREE.Mesh(podGeo, podMat);
      pod.position.set(sx * 16.4, 4.5, 2.95); pod.castShadow = true; M.add(pod);
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 2.2), podMat);
      pylon.position.set(sx * 16.4, 4.98, 3.3); M.add(pylon);
      const rat = new THREE.Group(); rat.position.set(sx * 16.4, 4.5, 4.75); M.add(rat);
      for (let k = 0; k < 2; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.62, 0.03), darkMat); b.rotation.z = k * Math.PI / 2; rat.add(b); }
      const exitPt = new THREE.Vector3(-sx * 16.4, 4.5 - 3.6, 5.4 - 1.2); // pod tail, body frame
      const segs = [];
      for (let i = 0; i < 26; i++) { const sg = new THREE.Mesh(segGeo, hoseMat); sg.visible = false; this.body.add(sg); segs.push(sg); }
      const drogue = new THREE.Group();
      const coup = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.5, 14).rotateX(Math.PI / 2), darkMat); coup.position.z = 0.25; drogue.add(coup);
      const basket = new THREE.Mesh(basketGeo, basketMat); basket.position.z = 0.3; drogue.add(basket);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.035, 8, 28), ringMat); lip.position.z = 1.55; drogue.add(lip);
      drogue.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      drogue.visible = false;
      this.body.add(drogue);
      this.hoses.push({ rat, exit: exitPt, segs, drogue, len: 0, pos: exitPt.clone(), bob: Math.random() * 6, kick: new THREE.Vector3() });
    }
    this.hoseOut = 0;
  }

  // world position of drogue i's coupling (where the probe locks)
  drogueWorld(i, out = new THREE.Vector3()) { return out.copy(this.hoses[i].pos).applyMatrix4(this.body.matrixWorld); }
  // the drogue's free-trailing position (world), hose fully out
  drogueFree(i, out = new THREE.Vector3()) { return out.copy(this._freePos(this.hoses[i], 1, 0)).applyMatrix4(this.body.matrixWorld); }
  _freePos(h, len, t) {
    return new THREE.Vector3(h.exit.x + Math.sin(t * 0.9 + h.bob) * 0.18 * len, h.exit.y - 6.2 * len + Math.sin(t * 1.3 + h.bob * 2) * 0.12 * len, h.exit.z + 23 * len);
  }
  // s.hose: trail the hoses; s.attach[i]: world point the drogue is held at (a receiver's probe) or null
  _updateHoses(dt, s) {
    if (!this.hoses) return;
    this.hoseOut = clamp(this.hoseOut + (s.hose ? 1 : -1) * dt / 7, 0, 1);
    const t = s.simTime || 0, inv = this._inv || (this._inv = new THREE.Matrix4());
    inv.copy(this.body.matrixWorld).invert();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
    this.hoses.forEach((h, i) => {
      h.rat.rotation.z += dt * (s.hose ? 40 : 6);
      const len = ease(this.hoseOut);
      const show = len > 0.01;
      h.drogue.visible = show;
      const free = this._freePos(h, len, t);
      h.kick.multiplyScalar(Math.exp(-dt * 2.5));
      free.add(h.kick);
      const att = s.attach?.[i];
      if (att && show) h.pos.copy(att).applyMatrix4(inv);
      else h.pos.lerp(free, Math.min(1, dt * 6));
      // hose: quadratic curve exit -> drogue, sagging, leaving the pod aft
      a.copy(h.exit); c.copy(h.pos);
      b.set((a.x + c.x) / 2, a.y - 0.4 - 0.25 * Math.abs(c.z - a.z) * 0.1, a.z + (c.z - a.z) * 0.45);
      const n = h.segs.length;
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n;
        const bez = (u, o) => o.set((1 - u) ** 2 * a.x + 2 * (1 - u) * u * b.x + u * u * c.x, (1 - u) ** 2 * a.y + 2 * (1 - u) * u * b.y + u * u * c.y, (1 - u) ** 2 * a.z + 2 * (1 - u) * u * b.z + u * u * c.z);
        bez(t0, p); bez(t1, q);
        const sg = h.segs[k];
        sg.visible = show;
        if (!show) continue;
        sg.position.copy(p).add(q).multiplyScalar(0.5);
        const L = p.distanceTo(q);
        sg.scale.set(1, 1, L + 0.02);
        sg.lookAt(sg.position.clone().add(q.clone().sub(p)).applyMatrix4(this.body.matrixWorld)); // lookAt takes a world target
      }
      if (show) {
        h.drogue.position.copy(h.pos);
        // basket trails along the hose end (local +z = aft, the open side)
        bez2(a, b, c, 0.97, p);
        h.drogue.lookAt(h.pos.clone().multiplyScalar(2).sub(p).applyMatrix4(this.body.matrixWorld));
      }
    });
  }

  // one airdrop pallet (model metres, base on y = 0, long side along z)
  static pallet(crateMat, palMat, strapMat) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 2.0), palMat); base.position.y = 0.075; g.add(base);
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.4, 1.8), crateMat); box.position.y = 0.85; g.add(box);
    for (const z of [-0.5, 0.5]) { const s = new THREE.Mesh(new THREE.BoxGeometry(2.04, 1.44, 0.08), strapMat); s.position.set(0, 0.85, z); g.add(s); }
    for (const x of [-0.6, 0.6]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.44, 1.84), strapMat); s.position.set(x, 0.85, 0); g.add(s); }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }

  _buildFx() {
    const L = (color, pos, size = 0.6) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.fromArray(pos); s.scale.setScalar(size); this.body.add(s); return s;
    };
    // body = (-mx, my - 3.6, 5.4 - mz): left tip red, right tip green, tail cone white
    this.lightsNav = [L(0xff2a1a, [-21.2, 1.41, 3.23]), L(0x22ff55, [21.2, 1.41, 3.23]), L(0xffffff, [0, 2.85, 22.5], 0.5)];
    this.strobes = [L(0xffffff, [-21.2, 1.45, 3.6], 1.1), L(0xffffff, [21.2, 1.45, 3.6], 1.1)];
    this.beacons = [L(0xff3020, [0, 3.35, -1.5], 1.0), L(0xff3020, [0, -2.45, 4.0], 1.0)];
    this.landSpot = new THREE.SpotLight(0xfff4e0, 0, 500, 0.3, 0.5, 1.5);
    this.landSpot.position.set(0, -2.2, -12.5);
    this.landSpot.target.position.set(0, -12, -90);
    this.body.add(this.landSpot, this.landSpot.target);
    // contrails: one ribbon of points behind each nacelle
    this.trails = this.fm.spec.engines.map((e) => {
      const n = 160, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6 * 3), 3));
      const mat = new THREE.PointsMaterial({ map: this.smokeTex, color: 0xffffff, size: 6, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.scene.add(pts);
      return { pts, n, list: [], src: new THREE.Vector3(e.pos[0], e.pos[1] + 0.4, e.pos[2] + 9), t: 0 };
    });
  }

  reset() {
    for (const f of this.fx) this.scene.remove(f.s);
    this.fx = [];
    this.boom = false;
    for (const t of this.trails) t.list = [];
    this.model.visible = true;
    this.setCargo(6);
  }

  // pallets still on board (the aft ones leave first)
  setCargo(n) {
    this.cargoLeft = n;
    this.pallets?.forEach((p, i) => (p.visible = i >= this.pallets.length - n));
  }
  // world position / quaternion of the ramp's trailing edge (where a pallet leaves the aircraft)
  rampExit(out = new THREE.Vector3()) {
    return out.set(0, -1.3, 15.4).applyMatrix4(this.body.matrixWorld);
  }

  setInterior(inside) {
    // from the flight deck: clear windows (no pane, no skin behind it)
    for (const o of this.canopyGlass || []) o.visible = !inside;
    if (this.windowSkin) this.windowSkin.visible = !inside;
    this.inside = inside;
    if (this.uPit) this.uPit.value = inside && this.cockpit?.fgDeck ? 1 : 0;
  }

  _set(name, deg) { const h = this.surf[name]; if (h) h.set(deg * DEG * h.sign); }

  // s: { gearPos, sb, flap, n2, lights, landLight, night, simTime, fcs, bay, paused, camDist, onGround }
  update(dt, s) {
    const fm = this.fm;
    this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
    this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const sf = fm.surf;
    // elevators (+ elevator = nose up -> trailing edge up), ailerons (+ = right wing down), rudder (+ = nose right)
    const el = -sf.elevator * 25, ai = sf.aileron * 22, ru = (sf.rudder || 0) * 28;
    this._set('elevL', el); this._set('elevR', el);
    this._set('ailL', ai); this._set('ailR', -ai); // + aileron = right wing down: left TE down, right TE up
    this._set('rudder', ru);
    // Fowler flaps: run aft on their tracks and turn down
    const fl = clamp(s.flap || 0, 0, 1);
    for (const n of ['flapIL', 'flapIR', 'flapOL', 'flapOR']) {
      const h = this.surf[n];
      if (!h) continue;
      if (!h.base) h.base = h.group.position.clone();
      this._set(n, fl * 32);
      h.group.position.set(h.base.x, h.base.y - fl * 0.12, h.base.z - fl * h.chord * 0.35);
    }
    // cargo ramp: level for an airdrop, down to the ground when parked; the door goes up first / closes last
    const want = s.bay ? 1 : 0;
    this.bayPos = clamp(this.bayPos + (want ? 1 : -1) * dt / 6, 0, 1);
    const rampT = ease((this.bayPos - 0.25) / 0.75), doorT = ease(this.bayPos / 0.5);
    const rampDown = s.onGround ? 29 : 13;
    this._set('ramp', rampT * rampDown);
    this._set('door', doorT * 13);
    this.doorPos = doorT;
    // propellers: ~14 rev/s at flight idle and above; blades fade into a blur disc
    const rps = s.n2 > 1 ? 14 * clamp(s.n2 / 70, 0, 1) ** 2 : 0;
    const vis = Math.min(rps, 2.2); // drawn rotation (fast blades alias anyway)
    const blur = clamp((rps - 2) / 6, 0, 1);
    for (const p of this.props) {
      p.angle += p.dir * (vis + blur * 9.3) * 2 * Math.PI * dt;
      p.spin.rotation.z = p.angle;
      p.disc.material.opacity = blur * 0.9;
      p.disc.visible = blur > 0.01;
      for (const m of p.mats) { m.opacity = 1 - blur * 0.82; m.depthWrite = blur < 0.5; }
    }
    // landing gear (gp 0 = up .. 1 = down): the main legs swing aft on their trailing arms and rise into the
    // sponsons (front row first on retraction), the nose leg folds forward. On the ground the shock struts compress
    // with the load (fm.gearState compression), the wheels roll (omega) and the nose wheels steer with the tiller.
    const gp = clamp(s.gearPos ?? 1, 0, 1);
    const gs = fm.gearState || [];
    for (const gr of this.gear) {
      const st = gs[gr.idx];
      const comp = st ? clamp(0.15 - (st.compression || 0), -0.28, 0.15) : 0; // + = strut extended (in the air)
      if (gr.kind === 'main') {
        const lt = ease((gp - gr.row * 0.08) / 0.84);
        gr.leg.rotation.x = (1 - lt) * 35 * DEG;
        gr.leg.position.set(gr.p0.x, gr.p0.y + (1 - lt) * 1.0, gr.p0.z);
        gr.slide.position.y = -comp * lt;
        gr.leg.visible = gp > 0.02;
      } else {
        const lt = ease(gp);
        gr.leg.rotation.x = -(1 - lt) * 90 * DEG;
        gr.leg.position.set(gr.p0.x, gr.p0.y + (1 - lt) * 0.75, gr.p0.z);
        gr.slide.position.y = -comp * lt;
        gr.steer.rotation.y = lt > 0.99 ? clamp(-(fm._steer || 0), -1, 1) : 0;
        gr.leg.visible = gp > 0.02;
      }
      if (st && !s.paused) { gr.spin = ((gr.spin || 0) + (st.omega || 0) * dt) % (Math.PI * 2); for (const w of gr.wheels) w.rotation.x = gr.spin; }
    }
    // nose gear doors: open while the leg moves, fold flat under the bay once it is up
    const shut = 1 - ease(gp * 5);
    for (const d of this.noseDoors) d.g.rotation.z = -d.sx * shut * 88 * DEG;
    // lights
    const t = s.simTime || 0;
    for (const l of this.lightsNav) { l.visible = s.lights; l.material.opacity = s.night ? 1 : 0.55; }
    for (const l of this.strobes) l.visible = s.lights && (t % 1.2) < 0.06;
    for (const l of this.beacons) l.visible = s.lights && ((t + 0.3) % 1.0) < 0.12;
    this.landSpot.intensity = s.landLight && gp > 0.98 ? (s.night ? 1800 : 400) : 0;
    // contrails above ~28 000 ft
    this.root.updateMatrixWorld(true);
    const alt = fm.pos[1] * 3.28084, con = fm.engineRunning === false ? 0 : clamp((alt - 28000) / 4000, 0, 1);
    for (const tr of this.trails) {
      tr.t += dt;
      if (tr.t > 0.06 && !s.paused) {
        tr.t = 0;
        if (con > 0) { tr.list.unshift(tr.src.clone().applyMatrix4(this.body.matrixWorld)); if (tr.list.length > tr.n) tr.list.pop(); }
        else if (tr.list.length) tr.list.pop();
      }
      const arr = tr.pts.geometry.attributes.position.array, L = tr.list;
      let k = 0;
      for (let i = 0; i + 1 < L.length; i++) {
        const a = L[i], c = L[i + 1];
        for (let j = 0; j < 6; j++) { const f = j / 6; arr[k++] = a.x + (c.x - a.x) * f; arr[k++] = a.y + (c.y - a.y) * f; arr[k++] = a.z + (c.z - a.z) * f; }
      }
      tr.pts.geometry.attributes.position.needsUpdate = true;
      tr.pts.geometry.setDrawRange(0, k / 3);
      tr.pts.material.opacity += ((con * 0.65) - tr.pts.material.opacity) * Math.min(1, dt * 2);
      tr.pts.visible = tr.list.length > 1;
    }
    this._updateHoses(dt, s);
    if (this.cockpit) {
      this.cockpit.group.visible = this.inside || (s.camDist ?? 1e9) < 20; // small windows: the office only shows from close by
      if (this.cockpit.group.visible) this.cockpit.update(dt, s);
    }
    if (fm.damage.destroyed && !this.boom && !this.noExplode && !s.paused) { this.boom = true; this._explode(); }
    if (this.fx.length) this._updateFx(dt);
  }

  _explode() {
    const p = new THREE.Vector3(...this.fm.pos), inWater = this.fm.pos[1] < 3;
    for (let i = 0; i < 44; i++) {
      const fire = i < 24;
      const m = new THREE.SpriteMaterial({ map: this.smokeTex, color: fire ? 0xffa040 : inWater ? 0xeef4ff : 0x2b2b2b, transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: fire ? 1 : 0.7 });
      const sp = new THREE.Sprite(m);
      sp.position.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * 30, Math.random() * 5, (Math.random() - 0.5) * 30));
      sp.scale.setScalar(5); this.scene.add(sp);
      this.fx.push({ s: sp, fire, age: -Math.random() * (fire ? 0.3 : 1.5), life: fire ? 2 + Math.random() : 12 + Math.random() * 8, vel: new THREE.Vector3((Math.random() - 0.5) * 10, fire ? 5 + Math.random() * 7 : 2 + Math.random() * 3, (Math.random() - 0.5) * 10), grow: fire ? 14 : 6 });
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
