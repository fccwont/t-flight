// B-2A Spirit visuals: Sketchfab glTF (assets/models/b2.glb, "Northrop Grumman B-2 Spirit - FREE" by bohmerang,
// CC-BY-NC-SA-4.0) in the flight-model body frame. The model has no animation and only the landing gear, the
// gear doors and two elevons per side as separate parts, so the moving surfaces are cut out of the airframe mesh at
// load (meshsplit.js) along their hinge lines (measured on the model, see flight/b2.js / _shots/planform.html):
//   elevons (middle + outer: separate pieces; inboard: cut), split drag rudders on the raked tip trailing edge
//   (upper and lower halves open opposite ways: yaw / speedbrake), the centre "beaver tail" (GLAS),
//   2 x 2 bomb bay doors on the belly (key M), landing gear folding into the wells with the doors swapping
//   between the closed panels and the open doors.
// Effects: contrails from the four exhausts above ~28 000 ft, exhaust heat shimmer is left out (buried nozzles),
// nav / anti-collision lights, landing / taxi light, fireball + smoke when destroyed.
// Model space: nose +X, right +Z, up +Y, 0.1 m units; body = (0.1 mz, 0.1 (my - 1), -0.1 (mx + 2)).
import { loadF16Parts } from './f16parts.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { splitRegions, components, pickTris, dropTris, hinge } from './meshsplit.js';
import { B2Cockpit } from './b2cockpit.js';
import { B2Office } from './b2office.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const B2MODEL = { url: 'assets/models/b2.glb', scale: 0.1, cg: [-2, 1] };
export const B2CREDITS = '3D model (CC-BY-NC-SA-4.0): "Northrop Grumman B-2 Spirit - FREE" — bohmerang (sketchfab.com/bohmerang), https://sketchfab.com/3d-models/northrop-grumman-b-2-spirit-free-9cd6b00813c04401a5427ae71b7a0cdc' +
  ' · Kokpit parçaları (T-Flight için değiştirildi): gaz kolları C-17 — Delta Simulations (CC BY-NC 4.0); ACES II koltuklar "Grinnelli Designs F-22A Raptor" — Joseph Grinnelli, https://github.com/grinnellidesigns/f-22a (GPL-3.0 veya sonrası); yan konsollar, lövye ayakları ve pedallar FlightGear F-15 — Richard Harrison, Enrique Laso ("Flying toaster"), Nikolai V. Chr., Joshua Davidson, https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/F-15/ (GPL-2.0 veya sonrası); lövye başları FlightGear F-16 — Nikolai V. Chr. ve katılımcılar (GPL-2.0 veya sonrası)';

// planform regions (model x, z), right side; the left side is mirrored (z -> -z)
const INNER_ELEVON = [[-87, 63], [-43.2, 121.4], [-61.6, 135.2], [-105.4, 76.8]];
const INNER_HINGE = [[-87, 1.0, 63], [-43.2, 1.0, 121.4]];
const RUDDER = [[-106.2, 218.1], [-83.4, 248.9], [-102.6, 263.2], [-125.4, 232.4]];
const RUDDER_HINGE = [[-106.2, 1.0, 218.1], [-83.4, 1.0, 248.9]];
const GLAS = [[-86, -15.5], [-86, 15.5], [-116, 15.5], [-116, -15.5]];
const GLAS_HINGE = [[-86, 0.6, -15], [-86, 0.6, 15]];
const BAY_IN = [[24, 24.4], [24, 37.6], [-30, 37.6], [-30, 24.4]]; // hinged on the inboard edge (z 24.4)
const BAY_OUT = [[24, 37.8], [24, 50.6], [-30, 50.6], [-30, 37.8]]; // hinged on the outboard edge (z 50.6)
// separate elevon components: hinge lines (right side)
const MID_HINGE = [[-48.8, 1.2, 144.8], [-74.3, 1.2, 180.1]];
const OUT_HINGE = [[-73.64, 1.5, 181.97], [-101.6, 1.5, 221.1]];
const mirrorPoly = (p) => p.map(([x, z]) => [x, -z]);
const mirrorPt = ([x, y, z]) => [x, y, -z];

function dotTex(soft = 0.5) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(soft, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class B2Aircraft {
  constructor({ scene, renderer, world, fm, quality }) {
    Object.assign(this, { scene, renderer, world, fm, quality });
    this.root = new THREE.Group();
    this.root.name = 'b2';
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.eye = new THREE.Vector3(...fm.spec.pilotEye);
    this.inside = false;
    this.fx = [];
    this.dot = dotTex(0.35);
    this.smokeTex = dotTex(0.6);
    this.bayPos = 0;
    this.ladderPos = 0;
    this.surf = {};
  }

  async load(progress = () => {}) {
    const gltf = await new GLTFLoader().loadAsync(B2MODEL.url, (e) => e.total && progress(e.loaded / e.total, 'B-2 modeli yükleniyor…'));
    const src = gltf.scene;
    src.updateMatrixWorld(true);
    const s = B2MODEL.scale, cg = B2MODEL.cg;
    // model space group (x fwd, y up, z right, model units) inside the body frame
    const M = new THREE.Group();
    M.rotation.y = Math.PI / 2; // (x, y, z) -> (z, y, -x)
    M.scale.setScalar(s);
    M.position.set(0, -cg[1] * s, cg[0] * s); // body = R(model * s) + (0, -0.1, -0.2)
    this.model = M;
    this.body.add(M);
    // bake every mesh into model space
    const baked = {};
    src.traverse((o) => {
      if (!o.isMesh) return;
      const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      const name = o.parent?.name || o.name;
      (baked[name] ||= []).push({ geo, mat: o.material });
    });
    const mats = {};
    for (const list of Object.values(baked)) for (const { mat } of list) mats[mat.name] = mat;
    for (const m of Object.values(mats)) {
      // the skin is one shell: seen from inside (back faces) it must look like the cabin lining, not the livery
      if (!m.transparent && /airframe/i.test(m.name)) {
        m.side = THREE.DoubleSide;
        const prev = m.onBeforeCompile;
        m.onBeforeCompile = (sh, r) => {
          prev?.call(m, sh, r);
          sh.vertexShader = 'varying vec3 vMPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vMPos = position;');
          sh.fragmentShader = 'varying vec3 vMPos;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
            if (!gl_FrontFacing) {
              // cabin lining: frames every 0.4 m fore-aft, stringers every 0.5 m, rivet rows beside the frames,
              // insulation blanket panels in between (model units: 0.1 m)
              float df = abs(fract(vMPos.x * 0.25) - 0.5) * 4.0;          // distance to the nearest frame (units)
              float ds = abs(fract(vMPos.z * 0.2) - 0.5) * 5.0;           // distance to the nearest stringer
              float frame = 1.0 - smoothstep(0.18, 0.32, df);
              float edge = smoothstep(0.32, 0.4, df) * (1.0 - smoothstep(0.4, 0.5, df));
              float str = 1.0 - smoothstep(0.08, 0.18, ds);
              float rv = step(df, 0.55) * step(0.42, df) * step(0.7, fract(vMPos.z * 2.5));
              vec3 blanket = vec3(0.038, 0.04, 0.038) * (0.9 + 0.1 * sin(vMPos.z * 3.1) * sin(vMPos.x * 2.3));
              vec3 c = mix(blanket, vec3(0.07, 0.072, 0.075), max(frame, str * 0.7));
              c *= 1.0 - 0.45 * edge;
              c = mix(c, vec3(0.14), rv * 0.5);
              diffuseColor.rgb = c;
            }`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            if (!gl_FrontFacing) roughnessFactor = 0.95;`)
            .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
            if (!gl_FrontFacing) metalnessFactor = 0.0;`)
            // the enclosed cabin gets far less sky light than the outside skin: damp the lining's lighting
            .replace('#include <opaque_fragment>', `if (!gl_FrontFacing) outgoingLight *= 0.45;
            #include <opaque_fragment>`);
        };
        m.customProgramCacheKey = () => 'b2skin3';
        m.needsUpdate = true;
      }
      if (m.map) m.map.anisotropy = 8;
      this.world.setupMaterial?.(m);
    }
    const airMat = mats['B-2-airframe'];
    const mk = (geo, mat, parent = M) => { const me = new THREE.Mesh(geo, mat); me.castShadow = me.receiveShadow = true; parent.add(me); return me; };
    // ---- airframe: pull out the separately modelled elevons, then cut the other surfaces ----
    const airEntry = Object.entries(baked).find(([n]) => /airframe/i.test(n));
    let air = airEntry[1][0].geo;
    const comps = components(air);
    const elevonComps = comps.filter((c) => c.tris.length > 40 && Math.abs((c.box.min.z + c.box.max.z) / 2) > 130);
    const pieces = {};
    for (const c of elevonComps) {
      const zc = (c.box.min.z + c.box.max.z) / 2, side = zc > 0 ? 'R' : 'L', outer = Math.abs(zc) > 176;
      pieces[(outer ? 'elevonO' : 'elevonM') + side] = pickTris(air, c.tris);
    }
    air = dropTris(air, elevonComps.flatMap((c) => c.tris));
    // the model's own crude crew-station interior (low-res panel / consoles textured with the airframe atlas) is
    // replaced by b2cockpit.js: in the crew station box, drop every triangle that has more skin above it - the outer
    // skin (and the window frames, which only have glass above them) is the only surface with nothing over it
    // (its glareshield under the panes has only glass above it: with the new crew station it is kept as a part of its own,
    // seen from afar only)
    const office = new URLSearchParams(location.search).get('pit') !== 'old';
    {
      const pa = air.attributes.position, drop = [], under = [], lid = new THREE.Group();
      if (office) for (const [n, list] of Object.entries(baked)) if (/canopy/i.test(n)) for (const { geo } of list) lid.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
      lid.updateMatrixWorld(true);
      const probe = new THREE.Group();
      probe.add(new THREE.Mesh(air, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
      probe.updateMatrixWorld(true);
      const rc = new THREE.Raycaster(), o = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      for (let t = 0; t < pa.count / 3; t++) {
        let x = 0, y = 0, z = 0;
        for (let v = 0; v < 3; v++) { x += pa.getX(t * 3 + v) / 3; y += pa.getY(t * 3 + v) / 3; z += pa.getZ(t * 3 + v) / 3; }
        const bx = 0.1 * z, by = 0.1 * (y - 1), bz = -0.1 * (x + 2); // body coordinates
        if (!(Math.abs(bx) < 1.7 && by > -0.6 && bz > -8.3 && bz < -3.4)) continue;
        rc.set(o.set(x, y + 0.05, z), up);
        rc.far = 40;
        if (rc.intersectObject(probe, true).some((h) => h.faceIndex !== t || h.object.geometry !== air)) drop.push(t);
        else if (office && rc.intersectObject(lid, true).length) under.push(t);
      }
      if (under.length) this.crude = mk(pickTris(air, under), airMat);
      air = dropTris(air, [...drop, ...under]);
    }
    const regions = [
      { name: 'elevonIR', poly: INNER_ELEVON }, { name: 'elevonIL', poly: mirrorPoly(INNER_ELEVON) },
      { name: 'rudderUR', poly: RUDDER, skin: 'top' }, { name: 'rudderDR', poly: RUDDER },
      { name: 'rudderUL', poly: mirrorPoly(RUDDER), skin: 'top' }, { name: 'rudderDL', poly: mirrorPoly(RUDDER) },
      { name: 'glas', poly: GLAS },
      { name: 'bayInR', poly: BAY_IN, skin: 'bottom', yMax: -8 }, { name: 'bayOutR', poly: BAY_OUT, skin: 'bottom', yMax: -8 },
      { name: 'bayInL', poly: mirrorPoly(BAY_IN), skin: 'bottom', yMax: -8 }, { name: 'bayOutL', poly: mirrorPoly(BAY_OUT), skin: 'bottom', yMax: -8 },
    ];
    const split = splitRegions(air, regions);
    Object.assign(pieces, split.parts);
    for (const g of Object.values(pieces)) g.computeBoundingBox();
    mk(split.rest, airMat);
    // dark bay interior behind the doors (visible when open)
    const bayMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.85, metalness: 0.2, side: THREE.DoubleSide });
    for (const sz of [1, -1]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(54, 9, 26.2), bayMat);
      box.position.set(-3, (pieces[sz > 0 ? 'bayInR' : 'bayInL'].boundingBox.max.y || -12) + 4.6, sz * 37.5);
      M.add(box);
    }
    // ---- hinged surfaces: mesh + hinge + sign so that + = trailing edge down (doors: + = open) ----
    const hingeOf = (name, geo, p0, p1, sign0) => {
      const mesh = mk(geo, airMat, M);
      const h = hinge(M, mesh, p0, p1);
      // sign: rotating + must move the piece's centre down
      const c = new THREE.Vector3(); geo.boundingBox.getCenter(c);
      const c0 = c.clone().sub(new THREE.Vector3(...p0));
      const moved = c0.clone().applyAxisAngle(h.axis, 0.2).y - c0.y;
      h.sign = (moved < 0 ? 1 : -1) * (sign0 ?? 1);
      this.surf[name] = h;
      return h;
    };
    const bayHingeY = (g) => g.boundingBox.max.y;
    hingeOf('elevonMR', pieces.elevonMR, MID_HINGE[0], MID_HINGE[1]);
    hingeOf('elevonML', pieces.elevonML, mirrorPt(MID_HINGE[0]), mirrorPt(MID_HINGE[1]));
    hingeOf('elevonOR', pieces.elevonOR, OUT_HINGE[0], OUT_HINGE[1]);
    hingeOf('elevonOL', pieces.elevonOL, mirrorPt(OUT_HINGE[0]), mirrorPt(OUT_HINGE[1]));
    hingeOf('elevonIR', pieces.elevonIR, INNER_HINGE[0], INNER_HINGE[1]);
    hingeOf('elevonIL', pieces.elevonIL, mirrorPt(INNER_HINGE[0]), mirrorPt(INNER_HINGE[1]));
    hingeOf('rudderUR', pieces.rudderUR, RUDDER_HINGE[0], RUDDER_HINGE[1]);
    hingeOf('rudderDR', pieces.rudderDR, RUDDER_HINGE[0], RUDDER_HINGE[1]);
    hingeOf('rudderUL', pieces.rudderUL, mirrorPt(RUDDER_HINGE[0]), mirrorPt(RUDDER_HINGE[1]));
    hingeOf('rudderDL', pieces.rudderDL, mirrorPt(RUDDER_HINGE[0]), mirrorPt(RUDDER_HINGE[1]));
    hingeOf('glas', pieces.glas, GLAS_HINGE[0], GLAS_HINGE[1]);
    for (const sd of ['R', 'L']) {
      const m = sd === 'R' ? 1 : -1;
      const gi = pieces['bayIn' + sd], go = pieces['bayOut' + sd], yi = bayHingeY(gi), yo = bayHingeY(go);
      hingeOf('bayIn' + sd, gi, [24, yi, m * 24.4], [-30, yi, m * 24.4]);
      hingeOf('bayOut' + sd, go, [24, yo, m * 50.6], [-30, yo, m * 50.6]);
    }
    // ---- canopy (crew windows): dark tinted glass outside, a light filter from inside ----
    for (const [n, list] of Object.entries(baked)) {
      if (!/canopy/i.test(n)) continue;
      for (const { geo, mat } of list) {
        const out = mat.clone();
        out.transparent = true; out.opacity = 0.55; out.depthWrite = false; out.roughness = 0.05; out.metalness = 0.3;
        out.color?.setRGB(0.25, 0.27, 0.3);
        const me = mk(geo, out); me.renderOrder = 6;
        me.castShadow = false; // transparent windows must not put the whole crew station in the sun's shadow
        me.userData.outMat = out;
        me.userData.inMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.86, 0.85, 0.8), transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide });
        (this.canopyGlass ||= []).push(me);
      }
    }
    // ---- landing gear: each leg folds into its well about the top of the strut and sinks into it as it folds;
    // fold angle + sink fitted so no part comes out through the top skin (_shots/b2gearfit.js) ----
    this.gear = [];
    const gearDef = [['LGFront', [83, 0, 0], new THREE.Vector3(0, 0, 1), -1, 90, -7], ['LG-RightBack', [-11, 0, 60.5], new THREE.Vector3(0, 0, 1), 1, 80, -7], ['LG-LeftBack', [-11, 0, -60.5], new THREE.Vector3(0, 0, 1), 1, 80, -7]];
    for (const [key, pv, axis, dir, ang, drop] of gearDef) {
      const entry = Object.entries(baked).find(([n]) => n.startsWith(key));
      if (!entry) continue;
      const g = new THREE.Group(); g.position.set(...pv); M.add(g);
      for (const { geo, mat } of entry[1]) { const me = mk(geo, mat, g); me.position.set(-pv[0], -pv[1], -pv[2]); }
      this.gear.push({ g, axis, dir, p0: g.position.clone(), ang, drop });
    }
    // ---- gear doors: the model has them twice (closed panels / open doors, same vertex order). Each door is
    // matched closed -> open and turned into a hinged part: the hinge line and angle are solved from the two poses
    // (the vertices on the hinge do not move), so the doors swing open exactly into the modelled open pose.
    this.doors = [];
    const offE = Object.entries(baked).find(([n]) => /landingOff/i.test(n)), onE = Object.entries(baked).find(([n]) => /LandingOn/i.test(n));
    if (offE && onE) {
      const off = offE[1][0].geo, on = onE[1][0].geo, mat = offE[1][0].mat;
      const po = off.attributes.position, pn = on.attributes.position;
      // groups: closed order = [left main 0-5, right main 6-11, nose 12-33]; open order = [nose 0-21, left 22-27, right 28-33]
      const groups = [{ c: [0, 6], o: 22 }, { c: [6, 12], o: 28 }, { c: [12, 34], o: 0 }];
      const idx = off.index ? off.index.array : null;
      for (const gdef of groups) {
        const [c0, c1] = gdef.c, map = (i) => gdef.o + (i - c0);
        const A = [], B = [];
        for (let i = c0; i < c1; i++) { A.push(new THREE.Vector3().fromBufferAttribute(po, i)); B.push(new THREE.Vector3().fromBufferAttribute(pn, map(i))); }
        // hinge = the two vertices that move least, farthest apart
        const moves = A.map((a, k) => ({ k, d: a.distanceTo(B[k]) })).sort((x, y) => x.d - y.d);
        const still = moves.filter((m) => m.d < 1.5).map((m) => A[m.k]);
        let h0 = still[0], h1 = still[1], best = 0;
        for (const a of still) for (const b of still) { const d = a.distanceTo(b); if (d > best) { best = d; h0 = a; h1 = b; } }
        const axis = h1.clone().sub(h0).normalize();
        // angle from the vertex that moves most (projected on the plane normal to the axis)
        const far = moves[moves.length - 1].k;
        const va = A[far].clone().sub(h0), vb = B[far].clone().sub(h0);
        va.addScaledVector(axis, -va.dot(axis)); vb.addScaledVector(axis, -vb.dot(axis));
        let ang = va.angleTo(vb);
        if (va.clone().cross(vb).dot(axis) < 0) ang = -ang;
        // geometry of this door (closed pose)
        const tris = [];
        const nTri = (idx ? idx.length : po.count) / 3;
        for (let t = 0; t < nTri; t++) { const v0 = idx ? idx[t * 3] : t * 3; if (v0 >= c0 && v0 < c1) tris.push(t); }
        const geo = pickTris(off, tris);
        const mesh = mk(geo, mat, M);
        const h = hinge(M, mesh, h0.toArray(), h1.toArray());
        this.doors.push({ h, ang, nose: gdef.c[0] === 12 });
      }
    }
    M.updateMatrixWorld(true);
    this._buildFx();
    // crew station put together from real parts (b2office.js); ?pit=old: the former one, drawn in the page
    if (office) {
      try {
        const C = new B2Office({ fm: this.fm, body: this.body, eye: this.eye, world: this.world });
        await C.load(this.renderer, (k) => progress(0.5 + 0.5 * k, 'B-2 kokpiti yükleniyor…'));
        this.body.add(C.group); this.cockpit = C;
      } catch (e) { console.error('B-2 cockpit', e); }
    }
    if (!this.cockpit) { await loadF16Parts(); this.cockpit = new B2Cockpit({ fm: this.fm, body: this.body, eye: this.eye, world: this.world }); this.cockpit.build(); }
    this.cockpit.group.visible = false;
    this.scene.add(this.root);
    progress(1, 'B-2 hazır');
  }

  _buildFx() {
    const L = (color, pos, size = 0.6) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.fromArray(pos); s.scale.setScalar(size); this.body.add(s); return s;
    };
    this.lightsNav = [L(0xff2a1a, [-26.1, 0.0, 9.6]), L(0x22ff55, [26.1, 0.0, 9.6]), L(0xffffff, [0, 0.1, 10.9], 0.5)];
    this.strobes = [L(0xff3020, [0, 2.2, -1.2], 1.0), L(0xff3020, [0, -1.6, -1.0], 1.0)];
    this.landSpot = new THREE.SpotLight(0xfff4e0, 0, 400, 0.32, 0.5, 1.5);
    this.landSpot.position.set(0, -2.6, -8.3);
    this.landSpot.target.position.set(0, -10, -80);
    this.body.add(this.landSpot, this.landSpot.target);
    // contrails: 4 ribbons of points behind the exhausts
    this.trails = this.fm.spec.engines.map((e) => {
      const n = 160, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6 * 3), 3)); // 6 points per sample (interpolated)
      const mat = new THREE.PointsMaterial({ map: this.smokeTex, color: 0xffffff, size: 7, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.scene.add(pts);
      return { pts, n, list: [], src: new THREE.Vector3(e.pos[0], e.pos[1] + 0.2, e.pos[2] + 7), t: 0 };
    });
  }

  reset() {
    for (const f of this.fx) this.scene.remove(f.s);
    this.fx = [];
    this.boom = false;
    for (const t of this.trails) t.list = [];
    this.model.visible = true;
  }

  setInterior(inside) {
    if (this.inside !== inside) for (const o of this.canopyGlass || []) o.material = inside ? o.userData.inMat : o.userData.outMat;
    this.inside = inside; this.cockpit?.setInside?.(inside);
  }

  _set(name, deg) { const h = this.surf[name]; if (h) h.set(deg * DEG * h.sign); }

  // s: { gearPos, sb, flap, n2, lights, landLight, night, simTime, fcs, bay, paused, camDist }
  update(dt, s) {
    const fm = this.fm;
    this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
    this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const sf = fm.surf;
    // elevons: pitch (elevator, + = nose up -> trailing edges up) + roll (aileron, + = right wing down)
    const el = -sf.elevator * 22, ai = sf.aileron * 25, droop = (s.flap || 0) * 6;
    this._set('elevonIR', el - ai * 0.4 + droop); this._set('elevonIL', el + ai * 0.4 + droop);
    this._set('elevonMR', el - ai * 0.8 + droop); this._set('elevonML', el + ai * 0.8 + droop);
    this._set('elevonOR', el - ai + droop); this._set('elevonOL', el + ai + droop);
    this._set('glas', el * 0.8);
    // split drag rudders: yaw opens one side, the speedbrake opens both (upper half up, lower half down)
    const yaw = sf.rudder || 0, sb = s.sb || 0;
    const openR = clamp(sb * 45 + Math.max(0, yaw) * 45, 0, 60), openL = clamp(sb * 45 + Math.max(0, -yaw) * 45, 0, 60);
    this._set('rudderUR', -openR); this._set('rudderDR', openR);
    this._set('rudderUL', -openL); this._set('rudderDL', openL);
    // bomb bay doors (open 90 deg in ~2.5 s)
    this.bayPos = clamp(this.bayPos + (s.bay ? 1 : -1) * dt / 2.5, 0, 1);
    const bay = this.bayPos * 88;
    for (const n of ['bayInR', 'bayOutR', 'bayInL', 'bayOutL']) this._set(n, bay);
    // landing gear sequence (gp 0 = up .. 1 = down; the same curve plays backwards on retraction):
    //   doors swing open 0..0.28, legs extend 0.18..1 (eased), doors stay open with the gear down (like the real
    //   aircraft: they only close again after the legs are stowed)
    const gp = clamp(s.gearPos ?? 1, 0, 1);
    const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
    const doorT = ease(gp / 0.28), legT = ease((gp - 0.18) / 0.82);
    for (const { g, axis, dir, p0, ang, drop } of this.gear) {
      g.quaternion.setFromAxisAngle(axis, dir * (1 - legT) * ang * DEG);
      g.position.set(p0.x, p0.y + (1 - legT) * drop, p0.z); // sinks into the well as it folds (model units)
      g.visible = doorT > 0.3; // hidden once the doors are mostly shut (the stowed legs sit just inside them)
    }
    for (const d of this.doors) d.h.set(d.ang * doorT);
    // lights
    const t = s.simTime || 0;
    for (const l of this.lightsNav) { l.visible = s.lights; l.material.opacity = s.night ? 1 : 0.55; }
    for (const l of this.strobes) l.visible = s.lights && (t % 1.4) < 0.08;
    this.landSpot.intensity = s.landLight && gp > 0.98 ? (s.night ? 1500 : 400) : 0;
    // contrails above ~28 000 ft (thicker the colder), on while the engines run
    this.root.updateMatrixWorld(true);
    const alt = fm.pos[1] * 3.28084, con = fm.engineRunning === false ? 0 : clamp((alt - 28000) / 4000, 0, 1);
    for (const tr of this.trails) {
      tr.t += dt;
      if (tr.t > 0.06 && !s.paused) {
        tr.t = 0;
        if (con > 0) { tr.list.unshift(tr.src.clone().applyMatrix4(this.body.matrixWorld)); if (tr.list.length > tr.n) tr.list.pop(); }
        else if (tr.list.length) tr.list.pop();
      }
      // fill the gaps between samples (the jet covers ~20 m per sample at cruise) with interpolated puffs
      const arr = tr.pts.geometry.attributes.position.array, L = tr.list;
      let k = 0;
      for (let i = 0; i + 1 < L.length; i++) {
        const a = L[i], c = L[i + 1];
        for (let j = 0; j < 6; j++) { const f = j / 6; arr[k++] = a.x + (c.x - a.x) * f; arr[k++] = a.y + (c.y - a.y) * f; arr[k++] = a.z + (c.z - a.z) * f; }
      }
      tr.pts.geometry.attributes.position.needsUpdate = true;
      tr.pts.geometry.setDrawRange(0, k / 3);
      tr.pts.material.opacity += ((con * 0.7) - tr.pts.material.opacity) * Math.min(1, dt * 2);
      tr.pts.visible = tr.list.length > 1;
    }
    if (this.cockpit) {
      this.cockpit.group.visible = this.inside || (s.camDist ?? 1e9) < 18;
      if (this.crude) this.crude.visible = !(this.cockpit.group.visible && this.cockpit instanceof B2Office);
      if (this.cockpit.group.visible) this.cockpit.update(dt, s);
    }
    if (fm.damage.destroyed && !this.boom && !this.noExplode && !s.paused) { this.boom = true; this._explode(); }
    if (this.fx.length) this._updateFx(dt);
  }

  _explode() {
    const p = new THREE.Vector3(...this.fm.pos), inWater = this.fm.pos[1] < 3;
    for (let i = 0; i < 40; i++) {
      const fire = i < 22;
      const m = new THREE.SpriteMaterial({ map: this.smokeTex, color: fire ? 0xffa040 : inWater ? 0xeef4ff : 0x2b2b2b, transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: fire ? 1 : 0.7 });
      const sp = new THREE.Sprite(m);
      sp.position.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * 30, Math.random() * 4, (Math.random() - 0.5) * 20));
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
