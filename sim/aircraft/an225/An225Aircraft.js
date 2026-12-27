// Antonov An-225 Mriya (UR-82060) for the civil page: exterior assets/models/an225.glb (Sketchfab "Antonov An-225
// Mriya" by Giallovero, CC-BY-4.0, packed by tools/gltf/pack_an225.mjs). Same interface as B737Aircraft / JetAircraft:
// load(progress), root, eye, update(dt, readouts), setInterior(inside), pointer(), guide(), resetDamage(), dispose(),
// nextSeat(), effects.
//
// The model is one skin (235 bones) with 9 clips. Each clip gets its own AnimationMixer and the mixers are evaluated in
// a fixed order every frame, so a later clip overrides the bones it shares with an earlier one (the Sketchfab export
// writes every bone in every clip; blending them in one mixer averaged the poses):
//   Landing Gear (2.5 s full cycle: 0 up, extension, held DOWN mid clip, retraction, 2.5 up; doors), LandingGear_Front/Back_Absorbers (oleo / trailing-link stroke
//   from fm.gearState compression), LandingGear_Front_Steering (fm._steer), LandingGear Back Steering (aft 4 pairs,
//   opposite to the nose), Nose Hatch (visor = cargo door, ac.cargoDoor), Fowler Flaps (fm.flap), Stabilisers
//   (elevators), Trail Fins (4 rudder sections). Pose clips are 11 frames: neutral in the middle.
// Procedural on top: the six D-18T fans + spinners spin with N1 (their "Helix" bones), all 32 wheels roll (wheel bones,
// fm.gearState omega), ailerons (2 per side) and 6 roll / ground spoilers per side are cut out of the airframe skin
// with meshsplit.js. Livery: object-space shader (UR-82060, 2009-2022 scheme): white, grey belly, blue-over-yellow
// cheatline, ANTONOV titles, "Мрія" nose art, registration, Ukrainian flag on both fins, metal leading edges / lips /
// exhausts, panel lines + rivet rows, windows, door outlines, light exhaust soot and gear-bay grime.
// Model space: nose +Z, left +X, up +Y, 1.988 units / m -> body = S * (-mx, my - CGY, CGZ - mz) (FS.AN225).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { splitRegions, hinge } from '../../f22/meshsplit.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { createJetEffects } from '../jet/jetEffects.js';

const MODEL_URL = new URL('../../../assets/models/an225.glb', import.meta.url).href;
export const AN225CREDITS = '3D model (CC-BY-4.0): "Antonov An-225 Mriya" — Giallovero (sketchfab.com/Giallovero), https://sketchfab.com/3d-models/antonov-an-225-mriya-1b315978f1f74759814786db7c8ae893';
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const POSE = 1 / 6; // pose clips: 11 frames over 0.1667 s, neutral at the middle

// ---- wing planform (model units, left wing x > 0; z grows forward) ----
const wingLE = (x) => 34.2 - 0.604 * (x - 8);
const wingTE = (x) => { // fixed trailing edge (ahead of the Fowler flaps / ailerons)
  const T = [[22, -0.6], [32, -1.1], [40, -3.5], [54, -8.1], [68, -12.7], [88, -20.7]];
  for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [x0, z0] = T[i - 1], [x1, z1] = T[i]; return z0 + ((z1 - z0) * (x - x0)) / (x1 - x0); }
  return -20.7;
};
const ailTE = (x) => -14.4 - 0.3125 * (x - 68);
const ailHinge = (x) => { const te = ailTE(x), le = -2.4 - 0.59 * (x - 68); return te + 0.27 * (le - te); };
const AILERONS = [[69.0, 78.0], [78.0, 86.6]];
const SPOILERS = [[24, 30.5], [30.5, 37], [41, 47], [47, 53], [55.5, 60.5], [60.5, 65.5]]; // gaps at the pylons
// engines (model): centre x / y, nacelle front / rear z
const ENG = [{ x: 19.68, y: -8.12, f: 36.14, r: 23.05 }, { x: 35.09, y: -8.92, f: 26.91, r: 13.81 }, { x: 49.85, y: -9.52, f: 18.02, r: 4.93 }];

export class An225Aircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL } = {}) {
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.spec = fm?.spec || globalThis.FS?.AN225;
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
      { name: 'Kıdemli uçuş mühendisi (СБИ) — motor marşı, yakıt, hidrolik', eye: new THREE.Vector3(0.88, e.y + 0.02, -26.45), yaw: -Math.PI / 2 },
      { name: 'Elektrik mühendisi — akü, jeneratörler, ПНК', eye: new THREE.Vector3(0.88, e.y + 0.02, -24.95), yaw: -Math.PI / 2 },
      { name: 'Seyrüseferci (штурман)', eye: new THREE.Vector3(-0.88, e.y + 0.02, -26.45), yaw: Math.PI / 2 },
    ];
    this.seatIndex = 0;
    this.viewPitch = -10 * DEG;
    this.inside = false;
    this.time = 0;
    this.ext = { parts: {} };
    this.surf = {};
    this.fans = [];
    this.wheels = [];
    this.cargoDoor = false;
    this.doorPos = 0;
    this.sbPos = [0, 0];
    this._v = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    scene?.add(this.root);
  }

  // model point -> body
  B(x, y, z) { const S = this.S; return new THREE.Vector3(-x * S, (y - this.CGY) * S, (this.CGZ - z) * S); }

  async load(progress = () => {}) {
    progress(0.02, 'An-225 Mriya modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.6 * e.loaded) / e.total, 'An-225 Mriya modeli yükleniyor…'));
    progress(0.65, 'Hareketli yüzeyler hazırlanıyor…');
    this._build(gltf);
    this._buildLights();
    try {
      progress(0.7, 'An-225 kokpiti…');
      const { An225Cockpit } = await import('./an225Cockpit.js');
      this.cockpit = new An225Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, renderer: this.renderer });
      await this.cockpit.load((f, t) => progress(0.7 + f * 0.25, t));
    } catch (e) {
      console.warn('An-225: cockpit unavailable, placeholder used', e);
      this.cockpit = null;
      this._buildCockpit();
    }
    try {
      const ex = [];
      for (const s of [1, -1]) for (const E of ENG) ex.push(this.B(s * E.x, E.y, E.r - 1).toArray());
      this.fx = this.effects = createJetEffects(this, ex);
    } catch (e) {
      console.warn('An-225: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'An-225 hazır');
    return this;
  }

  // ------------------------------------------------------------------------------------------------------------
  _build(gltf) {
    const src = (this.src = gltf.scene);
    src.updateMatrixWorld(true);
    const byName = (n) => src.getObjectByName(n);
    const mats = this._materials();
    this._paint = mats.paint;
    // ---- materials per mesh ----
    const KIND = {
      Object_284: 'nac', Object_290: 'nac', Object_296: 'nac',
      Object_302: 'fan', Object_305: 'fan', Object_308: 'fan', Object_242: 'spin', Object_245: 'spin', Object_248: 'spin',
      Object_317: 'gear', Object_320: 'gear', Object_323: 'gear',
      Object_329: 'wheel', Object_332: 'wheel', Object_335: 'wheel', Object_338: 'wheel', Object_339: 'wheel',
    };
    src.traverse((o) => {
      if (!o.isMesh) return;
      const k = KIND[o.name] || 'paint';
      o.material = mats[k];
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false; // skinned: the bind-pose bounds do not follow the bones
    });

    // ---- ailerons + spoilers out of the airframe skin (wing region is bound to the static Main bone) ----
    const fus = byName('Object_311');
    const regs = [];
    for (const s of [1, -1]) {
      const sd = s > 0 ? 'L' : 'R';
      AILERONS.forEach(([a, b], i) => regs.push({ name: `ail${i}${sd}`, poly: [[s * a, ailHinge(a)], [s * b, ailHinge(b)], [s * b, ailTE(b) - 2], [s * a, ailTE(a) - 2]], yMin: -9.5, yMax: -3 }));
      SPOILERS.forEach(([a, b], i) => regs.push({ name: `sp${i}${sd}`, poly: [[s * a, wingTE(a) + 3.3], [s * b, wingTE(b) + 3.3], [s * b, wingTE(b) + 0.15], [s * a, wingTE(a) + 0.15]], skin: 'top', yMin: -7, yMax: -0.5 }));
    }
    // shadow pass: from inside, sunlight enters only through the model's real flight-deck panes (aWin 2, classified at
    // load), not through the wider inside-view cut-out (that let the noon sun wash the main panel out)
    {
      const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      dm.onBeforeCompile = (sh) => {
        sh.uniforms.uInside = this._U.uInside;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aWin; varying float vWin;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWin = aWin;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWin; uniform float uInside;').replace('void main() {', `void main() {
          if (uInside > 0.5 && vWin > 1.5) discard;`);
      };
      fus.customDepthMaterial = dm;
    }
    const sp = splitRegions(fus.geometry, regs);
    fus.geometry = sp.rest;
    fus.geometry.setAttribute('aWin', new THREE.BufferAttribute(windowMask(fus.geometry.attributes.position.array), 1));
    const surfRoot = new THREE.Group();
    src.add(surfRoot);
    const mm = fus.matrixWorld.clone(); // bind space -> src (identity for this file)
    for (const r of regs) {
      const g = sp.parts[r.name];
      if (!g.attributes.position.count) continue;
      g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight');
      g.applyMatrix4(mm);
      const me = new THREE.Mesh(g, mats.paint);
      me.castShadow = me.receiveShadow = true;
      const isAil = r.name.startsWith('ail');
      // hinge: forward edge of the cut polygon, mid thickness
      const [p0, p1] = [r.poly[0], r.poly[1]].map(([x, z]) => this._edgePoint(g, x, z));
      const h = hinge(surfRoot, me, p0, p1);
      // sign: + = trailing edge down (ailerons) / up (spoilers)
      const c = new THREE.Box3().setFromBufferAttribute(g.attributes.position).getCenter(new THREE.Vector3()).sub(h.group.position);
      const dy = c.clone().applyAxisAngle(h.axis, 0.2).y - c.y;
      h.sign = (isAil ? dy < 0 : dy > 0) ? 1 : -1;
      h.mesh = me;
      this.surf[r.name] = h;
    }

    // ---- clips: one mixer each, filtered to the bones the clip is about ----
    const keep = {
      Stabilisers: /^Flaps_Stabilizers/,
      'LandingGear Back Steering': /^LandingGear_Back00[3-6][LR]_\d+\.quaternion$/,
    };
    // Sampled directly (track interpolants written straight to the bones) instead of AnimationMixers: a mixer only
    // writes a property when its own value changed since its previous update, so a clip whose pose stayed constant
    // (gear held down, absorbers at a steady stroke) silently lost to whichever clip wrote the shared bones last.
    this.mix = {};
    for (const clip of gltf.animations) {
      const re = keep[clip.name];
      const tracks = [];
      for (const t of clip.tracks) {
        if (re && !re.test(t.name)) continue;
        const pn = THREE.PropertyBinding.parseTrackName(t.name), o = THREE.PropertyBinding.findNode(src, pn.nodeName);
        const prop = o?.[pn.propertyName];
        if (!prop?.fromArray) continue;
        tracks.push({ prop, it: t.createInterpolant() });
      }
      this.mix[clip.name] = { tracks, dur: clip.duration };
    }
    // bones spun procedurally: rest quaternion + spin axis (local) that maps to model +x (wheels) / +z (fans)
    const srcInv = new THREE.Quaternion().copy(src.quaternion).invert();
    const localAxis = (bone, world) => {
      const qb = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(srcInv);
      return world.clone().applyQuaternion(qb.invert()).normalize();
    };
    src.traverse((o) => {
      if (!o.isBone) return;
      if (/^Wheels_(Back|Front)/.test(o.name)) this.wheels.push({ o, q0: o.quaternion.clone(), axis: localAxis(o, new THREE.Vector3(1, 0, 0)), nose: /Front/.test(o.name), ang: 0 });
      if (/^Helix/.test(o.name)) this.fans.push({ o, q0: o.quaternion.clone(), axis: localAxis(o, new THREE.Vector3(0, 0, 1)), left: /L_\d+$/.test(o.name), ang: Math.random() * 6 });
    });
    // clip directions (sign of the pose clips' first frame), measured on a test point carried by the bone
    const probe = (clip, bone, pt, t) => {
      const M = this.mix[clip], b = byName(bone);
      src.updateMatrixWorld(true);
      const inv = b.matrixWorld.clone().invert(), p = new THREE.Vector3(...pt).applyMatrix4(inv);
      this._clip(clip, t); src.updateMatrixWorld(true);
      const out = p.applyMatrix4(b.matrixWorld);
      this._clip(clip, M.dur / 2); src.updateMatrixWorld(true);
      return out.sub(new THREE.Vector3(...pt));
    };
    // elevator TE (model y) at frame 0: + = TE up
    this.dirElev = probe('Stabilisers', 'Flaps_StabilizersL_115', [15, 1, -72], 0).y > 0 ? 1 : -1;
    // rudder TE at frame 0 toward +x (left) means nose-left
    this.dirRud = probe('Trail Fins', 'Flaps_Rudder_TopL_116', [29, 10, -80], 0).x > 0 ? 1 : -1;
    // nose wheels: a point ahead of the leg at frame 0 moving to +x (left) = steering left
    this.dirSteer = probe('LandingGear_Front_Steering', 'LandingGear_FrontL_131', [2.18, -17.3, 67], 0).x > 0 ? 1 : -1;

    // ---- model -> body ----
    const S = this.S, M = new THREE.Group();
    M.rotation.y = Math.PI;
    M.scale.setScalar(S);
    M.position.set(0, -this.CGY * S, this.CGZ * S);
    M.add(src);
    this.model = M;
    this.root.add(M);
    this.root.updateMatrixWorld(true);
  }

  // mean of the upper / lower skin y near a planform point (hinge lines at mid thickness)
  _edgePoint(geo, x, z) {
    const p = geo.attributes.position;
    let lo = Infinity, hi = -Infinity, best = Infinity, by = 0;
    for (let i = 0; i < p.count; i++) {
      const dx = p.getX(i) - x, dz = p.getZ(i) - z, d = dx * dx + dz * dz;
      if (d < best) { best = d; by = p.getY(i); }
      if (Math.abs(dx) < 1.5 && Math.abs(dz) < 1.2) { lo = Math.min(lo, p.getY(i)); hi = Math.max(hi, p.getY(i)); }
    }
    return [x, lo < hi ? (lo + hi) / 2 : by, z];
  }

  // ---- materials + livery ----
  _materials() {
    const setup = (m) => { this.world?.setupMaterial?.(m); return m; };
    const tex = this._livTex();
    const U = (this._U = { uTitle: { value: tex.title }, uNose: { value: tex.nose }, uReg: { value: tex.reg }, uInside: { value: 0 } });
    const paint = (kind, base, extra = {}) => {
      const m = new THREE.MeshStandardMaterial({ color: base, roughness: 0.4, metalness: 0.0, ...extra });
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPB; varying vec3 vNB; attribute float aWin; varying float vWin;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPB = position; vNB = normal; vWin = aWin;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n#define KIND ${kind}\n${LIVERY}`)
          .replace('#include <color_fragment>', '#include <color_fragment>\nlivery(diffuseColor.rgb);')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gMetal;');
      };
      m.customProgramCacheKey = () => 'an225-' + kind; m.userData.paintKind = kind;
      return setup(m);
    };
    return {
      paint: paint(0, 0xffffff),
      nac: paint(1, 0xffffff),
      gear: paint(2, 0xffffff),
      wheel: paint(3, 0xffffff),
      fan: setup(new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.35, metalness: 0.85 })),
      spin: setup(new THREE.MeshStandardMaterial({ color: 0x9a9da2, roughness: 0.3, metalness: 0.9 })),
    };
  }

  _livTex() {
    const mk = (w, h, draw) => {
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const g = cv.getContext('2d');
      g.clearRect(0, 0, w, h);
      g.textBaseline = 'middle';
      draw(g, w, h);
      return canvasTex(cv, this.renderer);
    };
    // "ANTONOV": Antonov blue, bold geometric sans (fills the 20 x 4.2 unit panel)
    const title = mk(1024, 216, (g, w, h) => {
      g.fillStyle = '#123f8c';
      g.font = 'bold 196px "Segoe UI", "Arial Black", Arial, sans-serif';
      const tw = g.measureText('ANTONOV').width;
      g.save(); g.translate(w / 2, h / 2 + 6); g.scale((w * 0.97) / tw, 1); g.textAlign = 'center'; g.fillText('ANTONOV', 0, 0); g.restore();
    });
    // nose art: "Мрія" (script) over a small "Mriya"
    const nose = mk(768, 384, (g, w, h) => {
      g.fillStyle = '#1659b8';
      g.font = 'italic bold 230px "Segoe Script", "Palatino Linotype", Georgia, serif';
      g.textAlign = 'center';
      g.fillText('Мрія', w / 2, h * 0.4);
      g.fillStyle = '#f2c11c';
      g.fillRect(w * 0.18, h * 0.69, w * 0.64, 10);
      g.fillStyle = '#1659b8';
      g.font = 'bold 74px "Segoe UI", Arial, sans-serif';
      g.fillText('MRIYA', w / 2, h * 0.86);
    });
    const reg = mk(1024, 200, (g, w, h) => {
      g.fillStyle = '#26292e';
      g.font = 'bold 170px "Segoe UI", Arial, sans-serif';
      const tw = g.measureText('UR-82060').width;
      g.save(); g.translate(w / 2, h / 2 + 4); g.scale(Math.min(1, (w * 0.96) / tw), 1); g.textAlign = 'center'; g.fillText('UR-82060', 0, 0); g.restore();
    });
    return { title, nose, reg };
  }

  // ---- placeholder flight deck (the real cockpit is a later pass): glareshield, panel, displays, pedestal ----
  _buildCockpit() {
    const g = (this.pit = new THREE.Group());
    g.visible = false;
    const e = this.eye;
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.8 });
    const scr = new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.15, emissive: 0x0b1a2a, emissiveIntensity: 0.6 });
    this.world?.setupMaterial?.(dark); this.world?.setupMaterial?.(scr);
    const box = (w, h, d, x, y, z, rx = 0) => { const b = new THREE.BoxGeometry(w, h, d); if (rx) b.rotateX(rx); b.translate(x, y, z); return b; };
    const z0 = e.z - 1.05;
    const panel = mergeGeometries([
      box(3.0, 0.07, 0.5, 0, e.y - 0.5, z0 - 0.05), // glareshield
      box(3.0, 0.6, 0.08, 0, e.y - 0.84, z0 + 0.1, -0.25), // main panel
      box(0.55, 0.5, 1.1, 0, e.y - 1.0, z0 + 0.7), // pedestal
      box(0.35, 0.25, 1.4, -1.45, e.y - 0.8, e.z), box(0.35, 0.25, 1.4, 1.45, e.y - 0.8, e.z), // side consoles
      box(3.6, 0.05, 3.2, 0, e.y - 1.25, e.z), // floor
    ]);
    g.add(new THREE.Mesh(panel, dark));
    const scrs = [];
    for (const x of [-1.05, -0.62, -0.2, 0.2, 0.62, 1.05]) scrs.push(box(0.36, 0.3, 0.01, x, e.y - 0.8, z0 + 0.05, -0.25));
    g.add(new THREE.Mesh(mergeGeometries(scrs), scr));
    this.root.add(g);
  }

  // ---- lights ----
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
      navL: sprite(B(88.2, -6.8, -17.5), 0xff2010, 1.4), navR: sprite(B(-88.2, -6.8, -17.5), 0x20ff40, 1.4),
      tail: sprite(B(0, -1.4, -82.5), 0xffffff, 1.0),
      strobeL: sprite(B(88.3, -6.8, -18.5), 0xffffff, 4.0), strobeR: sprite(B(-88.3, -6.8, -18.5), 0xffffff, 4.0),
      strobeFL: sprite(B(29.2, 17.8, -77), 0xffffff, 3.0), strobeFR: sprite(B(-29.2, 17.8, -77), 0xffffff, 3.0),
      beaconT: sprite(B(0, 1.1, 22), 0xff2010, 2.2), beaconB: sprite(B(0, -17.0, 30), 0xff2010, 2.2),
      landL: sprite(B(6.5, -14.8, 44), 0xfff1d8, 2.0), landR: sprite(B(-6.5, -14.8, 44), 0xfff1d8, 2.0),
    };
    const spot = (pos, angle, pitchDown, dist) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, dist, angle, 0.45, 1.5);
      s.position.copy(pos);
      const t = new THREE.Object3D();
      t.position.set(pos.x, pos.y - Math.tan(pitchDown) * 10, pos.z - 10);
      R.add(s, t); s.target = t;
      return s;
    };
    this.landingLight = spot(B(0, -14.8, 46), 10 * DEG, 3 * DEG, 1800);
    this.taxiLight = spot(B(0, -15.5, 65), 28 * DEG, 7 * DEG, 500);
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
    const strobe = strobeOn && (sp < 0.05 || (sp > 0.11 && sp < 0.16)) ? 1 : 0;
    for (const k of ['strobeL', 'strobeR']) this._spr(this.spr[k], strobe, this._night ? 2.5 : 0.9);
    for (const k of ['strobeFL', 'strobeFR']) this._spr(this.spr[k], strobeOn && sp > 0.6 && sp < 0.65 ? 1 : 0, this._night ? 2.5 : 0.9);
    const bp = t % 1;
    this._spr(this.spr.beaconT, beaconOn ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0, 2.2);
    this._spr(this.spr.beaconB, beaconOn ? Math.max(0, Math.sin((bp + 0.5) * Math.PI * 2)) ** 6 : 0, 2.2);
    for (const k of ['landL', 'landR']) this._spr(this.spr[k], land && gearDown && out ? 1 : 0, 1.3);
    this.landingLight.intensity = land && gearDown ? 9000 : 0;
    this.taxiLight.intensity = taxi && gearDown ? 3000 : 0;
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
    this._animate(dt, fm, r);
    this._updateSurfaces(dt, fm);
    this._updateLights(r);
    if (this.fx) this.fx.update(dt);
    if (readouts) this.cockpit?.update(dt, readouts, this.inside);
    if (this._U) this._U.uInside.value = this.inside ? 1 : 0;
    // the single-skinned airframe draws its back faces (cabin lining / hold) from inside or with the visor open
    const ds = this.inside || this.doorPos > 0;
    if (ds !== this._ds && this._paint) { this._ds = ds; this._paint.side = ds ? THREE.DoubleSide : THREE.FrontSide; this._paint.needsUpdate = true; }
  }

  // pose a clip at time t; w < 1 blends from the bones' current pose (written by an earlier clip this frame)
  _clip(name, t, w = 1) {
    const M = this.mix[name];
    if (!M || w <= 0) return;
    t = clamp(Number.isFinite(t) ? t : 0, 0, M.dur);
    for (const k of M.tracks) {
      const v = k.it.evaluate(t);
      if (w >= 1) k.prop.fromArray(v);
      else if (k.prop.isQuaternion) k.prop.slerp(this._q.fromArray(v), w);
      else k.prop.lerp((this._v3 ||= new THREE.Vector3()).fromArray(v), w);
    }
  }

  _animate(dt, fm, r) {
    const gs = fm?.gearState || [];
    const gear = clamp(fm?.gearPos ?? 1, 0, 1);
    for (const w of this.wheels) w.o.quaternion.copy(w.q0);
    for (const f of this.fans) f.o.quaternion.copy(f.q0);
    // landing gear: the clip is a full cycle UP (t 0, doors closed) -> extension -> DOWN held (0.72-1.52 s) ->
    // retraction -> UP (t 2.5). Down and locked = mid clip (the steering clips' neutral pose matches it). Extension
    // plays the first half, retraction the second (door sequence right both ways).
    if (this._gearPrev !== undefined && Math.abs(gear - this._gearPrev) > 1e-6) this._gearExt = gear > this._gearPrev;
    this._gearPrev = gear;
    // (leg travel spans ~0.38-1.0 s and 1.5-2.1 s: mapped so the legs reach the stops right as fm.gearPos locks)
    this._clip('Landing Gear', gear >= 0.999 ? 1.25 : this._gearExt ? gear * 1.05 : 1.45 + (1 - gear) * 1.05);
    // absorbers / steering only once the legs are down and locked (the clip holds DOWN at 1.0-1.52 s); faded in over
    // the last part of the extension so the oleo stroke does not pop
    const wA = this._gearExt === false && gear < 0.999 ? smooth(0.95, 0.99, gear) : smooth(0.82, 0.97, gear);
    if (wA > 0) {
      // absorbers: mains frame 0 = compressed (+0.33 u), mid = static (0.157 m), end = extended; nose the other way
      const cm = Math.max(gs[1]?.compression || 0, gs[2]?.compression || 0);
      const cn = gs[0]?.compression || 0;
      this._clip('LandingGear_Back_Absorbers', cm <= 0.157 ? POSE * (1 - 0.5 * cm / 0.157) : POSE * 0.5 * (1 - clamp((cm - 0.157) / 0.17, 0, 1)), wA);
      this._clip('LandingGear_Front_Absorbers', cn <= 0.33 ? POSE * 0.5 * cn / 0.33 : POSE * (0.5 + 0.5 * clamp((cn - 0.33) / 0.2, 0, 1)), wA);
      // nose steering +-30 deg at the clip ends; the aft bogies steer the other way (10 deg in the clip)
      const st = clamp((fm?._steer || 0) / (30 * DEG), -1, 1);
      this._clip('LandingGear_Front_Steering', POSE * (0.5 + 0.5 * st * this.dirSteer), wA);
      const v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
      this._clip('LandingGear Back Steering', POSE * (0.5 - 0.5 * st * this.dirSteer * (v < 15 ? 1 : 0)), wA);
    }
    // nose visor (cargo door): only on the ground, stopped, gear down
    const doorOk = this.cargoDoor && fm?.onGround !== false && gear > 0.99;
    this.doorPos = dt ? approach(this.doorPos, doorOk ? 1 : 0, dt / 30) : doorOk ? 1 : 0;
    if (this.doorPos > 0 || this._doorWas) this._clip('Nose Hatch', smooth(0, 1, this.doorPos) * 0.5);
    this._doorWas = this.doorPos > 0;
    // flaps 0..40 deg -> clip 0..0.5 s
    this._clip('Fowler Flaps', clamp(fm?.flap || 0, 0, 1) * 0.5);
    // elevators +-15 deg in the clip (+ elevator = nose up = TE up), rudders +-35 (+ = nose right)
    const s = fm?.surf || {};
    const el = clamp(s.elevator || 0, -1, 1), rud = clamp(s.rudder || 0, -1, 1);
    this._clip('Stabilisers', POSE * (0.5 - 0.5 * el * this.dirElev));
    this._clip('Trail Fins', POSE * (0.5 + 0.5 * rud * 0.8 * this.dirRud));
    // wheels roll (omega of the side's gear), fans with N1 (left fans engine group 0)
    if (dt) {
      for (const w of this.wheels) {
        const g = w.nose ? gs[0] : w.o.name.includes('L_') ? gs[1] : gs[2];
        w.ang = (w.ang + (g?.omega || 0) * dt) % (Math.PI * 2);
      }
      const n1 = r.n1;
      for (const f of this.fans) {
        const pct = (Array.isArray(n1) ? n1[f.left ? 0 : 1] : n1) || 0;
        f.ang = (f.ang + dt * (pct / 100) * 40) % (Math.PI * 2);
      }
    }
    for (const w of this.wheels) w.o.quaternion.multiply(this._q.setFromAxisAngle(w.axis, w.ang));
    for (const f of this.fans) f.o.quaternion.multiply(this._q.setFromAxisAngle(f.axis, f.ang));
  }

  _updateSurfaces(dt, fm) {
    const s = fm?.surf || {}, S = this.surf;
    const ail = clamp(s.aileron || 0, -1, 1);
    // + aileron = right wing down: left TE down. Outer sections only at low speed in reality; both here, 22 deg
    for (let i = 0; i < AILERONS.length; i++) {
      S[`ail${i}L`]?.set(ail * 22 * DEG * S[`ail${i}L`].sign);
      S[`ail${i}R`]?.set(-ail * 22 * DEG * S[`ail${i}R`].sign);
    }
    // spoilers: speedbrake (flight 25 deg, ground 60 deg) + roll spoilers on the up-aileron wing
    const sb = clamp(fm?.speedbrakePos ?? fm?.controls?.speedbrake ?? 0, 0, 1);
    const ground = fm?.onGround !== false && (fm?.gearState || []).some((g) => g?.contact);
    const k = dt ? Math.min(1, dt * 5) : 1;
    const want = [Math.max(sb * (ground ? 60 : 25), smooth(0.15, 1, -ail) * 35), Math.max(sb * (ground ? 60 : 25), smooth(0.15, 1, ail) * 35)];
    this.sbPos[0] += (want[0] - this.sbPos[0]) * k;
    this.sbPos[1] += (want[1] - this.sbPos[1]) * k;
    for (let i = 0; i < SPOILERS.length; i++) {
      S[`sp${i}L`]?.set(this.sbPos[0] * DEG * S[`sp${i}L`].sign);
      S[`sp${i}R`]?.set(this.sbPos[1] * DEG * S[`sp${i}R`].sign);
    }
  }

  // ---- views ----
  setInterior(inside) {
    this.inside = !!inside;
    if (this.pit) this.pit.visible = this.inside;
    this.cockpit?.setVisible(this.inside);
    if (this.spr) for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  toggleCargoDoor() {
    const fm = this.fm, v = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    if (!this.cargoDoor && (!fm?.onGround || v > 0.5)) return 'Burun kargo kapağı yalnız yerde, dururken açılır';
    this.cargoDoor = !this.cargoDoor;
    return `Burun kargo kapağı ${this.cargoDoor ? 'AÇILIYOR' : 'KAPANIYOR'}`;
  }

  resetDamage() { this.fx?.reset(); this.cargoDoor = false; this.doorPos = 0; }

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

  pointer(type, raycaster, event) { return this.cockpit?.pointer(type, raycaster, event) || { consumed: false, cursor: '', label: '' }; }
  guide(prefix) { return this.cockpit?.guide(prefix) ?? null; }
}

// Flight-deck glazing of the skin (non-indexed positions, model units) -> per-vertex class 0 skin, 1 frame bevel, 2 pane.
// The model has each window as a recessed loop: triangles in the window band are flood-filled across edges flatter than
// 12 deg, the largest piece is the skin, every other piece is a window; window triangles touching the outer loop
// (vertices shared with the skin) are the bevel / seal, the rest the pane.
function windowMask(P) {
  const nt = P.length / 9, out = new Float32Array(nt * 3), list = [], N = new Float32Array(nt * 3);
  const key = (i) => Math.round(P[i * 3] * 500) + ',' + Math.round(P[i * 3 + 1] * 500) + ',' + Math.round(P[i * 3 + 2] * 500);
  const vid = new Map(), tv = new Map(), edges = new Map();
  for (let t = 0; t < nt; t++) {
    const i = t * 9, cx = (P[i] + P[i + 3] + P[i + 6]) / 3, cy = (P[i + 1] + P[i + 4] + P[i + 7]) / 3, cz = (P[i + 2] + P[i + 5] + P[i + 8]) / 3;
    if (!(cz > 66.0 && cz < 72.6 && cy > -2.25 && cy < 0.0 && Math.abs(cx) < 3.3)) continue;
    list.push(t);
    const ux = P[i + 3] - P[i], uy = P[i + 4] - P[i + 1], uz = P[i + 5] - P[i + 2], wx = P[i + 6] - P[i], wy = P[i + 7] - P[i + 1], wz = P[i + 8] - P[i + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz) || 1;
    N[t * 3] = nx / l; N[t * 3 + 1] = ny / l; N[t * 3 + 2] = nz / l;
    const v = [0, 1, 2].map((j) => { const k = key(t * 3 + j); if (!vid.has(k)) vid.set(k, vid.size); return vid.get(k); });
    tv.set(t, v);
    for (let j = 0; j < 3; j++) { const a = v[j], c = v[(j + 1) % 3], k = a < c ? a * 1e7 + c : c * 1e7 + a; if (!edges.has(k)) edges.set(k, []); edges.get(k).push(t); }
  }
  const par = new Map(list.map((t) => [t, t]));
  const find = (a) => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
  const cos12 = Math.cos(12 * Math.PI / 180);
  for (const ts of edges.values()) {
    if (ts.length !== 2) continue;
    const [a, c] = ts;
    if (N[a * 3] * N[c * 3] + N[a * 3 + 1] * N[c * 3 + 1] + N[a * 3 + 2] * N[c * 3 + 2] > cos12) par.set(find(a), find(c));
  }
  const size = new Map();
  for (const t of list) { const r = find(t); size.set(r, (size.get(r) || 0) + 1); }
  let skin = null;
  for (const [r, n] of size) if (skin === null || n > size.get(skin)) skin = r;
  const onSkin = new Set();
  for (const t of list) if (find(t) === skin) for (const v of tv.get(t)) onSkin.add(v);
  for (const t of list) {
    if (find(t) === skin || size.get(find(t)) < 4) continue;
    const c = tv.get(t).some((v) => onSkin.has(v)) ? 1 : 2;
    out[t * 3] = out[t * 3 + 1] = out[t * 3 + 2] = c;
  }
  return out;
}

// menu showroom (sim/ui/acviewer.js): the same paint on the baked model, which carries the model-space positions (_lp) and normals (_ln)
export function paintShowroom(root, renderer) {
  const t = An225Aircraft.prototype._livTex.call({ renderer }), U = { uTitle: { value: t.title }, uNose: { value: t.nose }, uReg: { value: t.reg }, uInside: { value: 0 } };
  root.traverse((o) => {
    const k = o.isMesh && /^paintan225-(\d)/.exec(o.material.name)?.[1]; if (!k) return;
    o.material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPB; varying vec3 vNB; attribute vec4 _lp; attribute vec3 _ln; varying float vWin;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPB = _lp.xyz; vNB = _ln; vWin = _lp.w;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n#define KIND ${k}\n${LIVERY}`).replace('#include <color_fragment>', '#include <color_fragment>\nlivery(diffuseColor.rgb);')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gMetal;');
    };
    o.material.customProgramCacheKey = () => 'an225show-' + k;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Livery (model units: nose +Z, left +X, up +Y; ~2 units per metre). KIND 0 airframe, 1 nacelles, 2 gear, 3 wheels.
const LIVERY = /* glsl */ `
varying vec3 vPB; varying vec3 vNB; varying float vWin;
uniform sampler2D uTitle; uniform sampler2D uNose; uniform sampler2D uReg; uniform float uInside;
float gRough = 0.4; float gMetal = 0.0;
const vec3 WHITE = vec3(0.80, 0.81, 0.82);
const vec3 BELLY = vec3(0.36, 0.38, 0.40);
const vec3 UBLUE = vec3(0.0, 0.07, 0.38);
const vec3 UYEL = vec3(0.92, 0.62, 0.0);
const vec3 LEMET = vec3(0.42, 0.43, 0.45);
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
// anti-aliased thin line at d = 0 (width w, model units); fades out where it would alias
float aline(float d, float w) { float f = fwidth(d); return (1.0 - smoothstep(w, w + 1.5 * f, abs(d))) * (1.0 - smoothstep(0.02, 0.09, f)); }
float pl(float z, float z0, float y0, float z1, float y1) { return mix(y0, y1, clamp((z - z0) / (z1 - z0), 0.0, 1.0)); }
// fuselage bottom / top profile y(z)
float fBot(float z) {
  if (z > 48.0) return z < 66.0 ? pl(z, 48.0, -16.6, 66.0, -15.4) : z < 78.0 ? pl(z, 66.0, -15.4, 78.0, -13.8) : pl(z, 78.0, -13.8, 84.2, -10.0);
  if (z > -12.0) return -16.8;
  if (z > -42.0) return pl(z, -42.0, -11.9, -12.0, -16.8);
  return pl(z, -72.0, -2.8, -42.0, -11.9);
}
float fTop(float z) { return z < 66.0 ? 0.6 : z < 69.0 ? pl(z, 66.0, 0.3, 69.0, -0.18) : z < 72.0 ? pl(z, 69.0, -0.18, 72.0, -2.4) : z < 78.0 ? pl(z, 72.0, -2.4, 78.0, -5.06) : pl(z, 78.0, -5.06, 84.2, -9.8); }
vec4 decal(sampler2D t, vec2 uv) { return (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) ? texture2D(t, uv) : vec4(0.0); }
void livery(inout vec3 col) {
  vec3 p = vPB, n = normalize(vNB);
  float ax = abs(p.x);
  float lt = 0.0, grime = 0.0, win = 0.0, gl = -1.0;
  col = WHITE;
#if KIND == 0
  bool tail = p.z < -45.0;
  bool fin = tail && ax > 26.0;
  bool stab = tail && !fin && ax > 4.8 && p.y > -3.0;
  bool wing = !tail && ax > 8.7;
  if (fin) {
    float le = -60.6 - 0.83 * max(p.y, 0.0);
    col = WHITE;
    // Ukrainian flag on the upper fin (both faces), blue over yellow
    if (p.y > 6.2) col = p.y > 11.9 ? UBLUE : UYEL;
    if (p.z > le - 0.9) { col = LEMET; gMetal = 0.7; gRough = 0.32; }
    lt = aline(fract(p.y / 2.6 + 0.5) - 0.5, 0.004) * 0.6;
  } else if (stab || wing) {
    float le = stab ? -55.0 - 0.27 * ax : 34.2 - 0.604 * (ax - 8.0);
    col = n.y < -0.25 ? vec3(0.55, 0.56, 0.58) : vec3(0.74, 0.75, 0.76);
    gRough = 0.45;
    if (p.z > le - (stab ? 1.2 : 1.7)) { col = LEMET; gMetal = 0.7; gRough = 0.3; }
    // ribs (chordwise) + spar / panel lines (spanwise) + rivet rows along the ribs
    float rib = fract(ax / 3.1 + 0.5) - 0.5;
    lt = max(aline(rib * 3.1, 0.006), aline(fract((p.z - le) / 3.4 + 0.5) - 0.5, 0.0018));
    float rv = (1.0 - smoothstep(0.016, 0.026, length(vec2(abs(rib * 3.1) - 0.09, (fract(p.z / 0.22) - 0.5) * 0.22)))) * (1.0 - smoothstep(0.004, 0.02, fwidth(p.z)));
    lt = max(lt, rv * 0.5);
    // exhaust soot on the flaps behind the engines (lower surface + trailing edge)
    for (int i = 0; i < 3; i++) {
      float ex = i == 0 ? 19.68 : i == 1 ? 35.09 : 49.85, er = i == 0 ? 23.05 : i == 1 ? 13.81 : 4.93;
      float s = (1.0 - smoothstep(1.5, 4.0, abs(ax - ex))) * smoothstep(er, er - 4.0, p.z) * (n.y < 0.2 ? 1.0 : 0.35);
      grime = max(grime, s * 0.35 * (0.6 + 0.4 * vnoise(p.xz * 1.3)));
    }
  } else {
    // fuselage
    float bot = fBot(p.z), top = fTop(p.z), hh = (p.y - bot) / max(top - bot, 0.5);
    float side = step(0.3, abs(n.x));
    col = mix(BELLY, WHITE, smoothstep(0.1, 0.14, hh));
    gRough = mix(0.5, 0.38, smoothstep(0.1, 0.14, hh));
    // cheatline: blue over yellow, from the nose to the tail cone (ends in a forward-raked cut)
    float run = step(p.z, 82.5) * step(-66.0 + (hh - 0.3) * 6.0, p.z);
    float yb = smoothstep(0.276, 0.281, hh) * (1.0 - smoothstep(0.329, 0.334, hh));
    float bb = smoothstep(0.334, 0.339, hh) * (1.0 - smoothstep(0.398, 0.403, hh));
    col = mix(col, UYEL, yb * run * side);
    col = mix(col, UBLUE, bb * run * side);
    float zr = p.x > 0.0 ? -1.0 : 1.0; // text reads nose -> tail on both sides
    if (side > 0.5) {
      vec4 t = decal(uTitle, vec2(zr > 0.0 ? (p.z - 34.0) / 20.0 : (54.0 - p.z) / 20.0, (hh - 0.57) / 0.22));
      col = mix(col, vec3(0.0, 0.035, 0.26), t.a);
      vec4 m = decal(uNose, vec2(zr > 0.0 ? (p.z - 57.0) / 8.0 : (65.0 - p.z) / 8.0, (hh - 0.41) / 0.17));
      col = mix(col, m.rgb, m.a);
      vec4 r = decal(uReg, vec2(zr > 0.0 ? (p.z + 30.0) / 10.0 : (-20.0 - p.z) / 10.0, (hh - 0.5) / 0.12));
      col = mix(col, vec3(0.02, 0.022, 0.026), r.a);
    }
    // frames every 2 u, lap joints, rivet rows either side of each frame
    float fr = fract(p.z / 2.05 + 0.5) - 0.5;
    lt = max(aline(fr * 2.05, 0.006), max(aline(hh - 0.22, 0.0012), max(aline(hh - 0.55, 0.0012), aline(hh - 0.82, 0.0012))));
    float rv = (1.0 - smoothstep(0.015, 0.025, length(vec2(abs(fr * 2.05) - 0.1, (fract(p.y / 0.2) - 0.5) * 0.2)))) * (1.0 - smoothstep(0.004, 0.02, fwidth(p.y)));
    lt = max(lt, rv * 0.5);
    // doors: crew entry door forward left, cargo side doors aft of the wing, visor joint
    float d1 = (1.0 - step(1.0, max(abs(p.z - 53.6) / 1.6, abs(hh - 0.25) / 0.13)));
    float door = max(aline(max(abs(p.z - 53.6) - 1.6, abs(hh - 0.25) * 12.0 - 1.56), 0.012), aline(max(abs(p.z + 8.0) - 1.4, abs(hh - 0.26) * 12.0 - 1.56), 0.012));
    door = max(door, aline(p.z - 67.3, 0.01) * step(hh, 0.9));
    lt = max(lt, door * side * 1.4);
    // windows: upper-deck portholes (relief crew fwd, passenger cabin aft of the wing) + flight deck windscreen
    vec2 pw = vec2(fract((p.z - 0.6) / 2.2) - 0.5, (hh - 0.79) / 0.024);
    float row = (step(58.0, p.z) * step(p.z, 65.0) + step(-26.0, p.z) * step(p.z, -6.0)) * side;
    win = row * (1.0 - smoothstep(0.85, 1.0, length(vec2(pw.x * 2.2 / 0.34, pw.y))));
    // windscreen on the forehead slope (4 panes) + 2 side windows per side
    float ws = step(70.2, p.z) * step(p.z, 73.8) * step(-3.6, p.y) * step(p.y, top - 0.18) * step(ax, 4.3);
    // posts: narrow centre post, one outboard of each pilot (clear forward view, photos), one at the corner pane
    float post = aline(ax, 0.06) + aline(ax - 2.45, 0.07);
    float sw = step(67.4, p.z) * step(p.z, 70.0) * step(-2.7, p.y) * step(p.y, min(top - 0.6, -1.33)) * step(0.5, abs(n.x));
    post += aline(p.z - 68.7, 0.09) * sw;
    ws = max(ws, sw);
    // outside: the flight-deck panes + frames come from the model's own window loops (aWin: 1 frame bevel, 2 pane,
    // classified at load); the analytic window region above is only the inside-view cut-out (uInside)
    if (uInside > 0.5) win = max(win, ws * clamp(1.0 - post, 0.0, 1.0));
    else if (vWin > 0.5) {
      float pane = smoothstep(1.4, 1.6, vWin);
      gl = pane;
      lt = 0.0;
    }
    // belly grime behind the main gear + around the sponsons
    grime = max(grime, (1.0 - smoothstep(0.03, 0.2, hh)) * step(-14.0, p.z) * step(p.z, 22.0) * 0.4 * (0.5 + 0.5 * vnoise(p.xz * vec2(0.8, 0.25))));
    float wsF = step(69.8, p.z) * step(p.z, 74.2) * step(-3.95, p.y) * step(ax, 4.65);
    float swF = step(67.05, p.z) * step(p.z, 70.35) * step(-3.05, p.y) * step(p.y, min(top - 0.25, -1.05)) * step(0.45, abs(n.x));
    // from inside, the folded nose triangles of the window band face inward: treat both faces as the frame (no glass
    // shading = no translucent-looking grey reflections), glass area fully open
    if (!gl_FrontFacing || (uInside > 0.5 && wsF + swF > 0.5)) {
      // flight-deck / cabin lining: grey-white painted metal with panel seams (photos), window frames in the deck's
      // blue-grey (photo an225_03: posts and surrounds painted like the panels, a shade darker)
      float seam = max(aline(fract(p.z / 1.6 + 0.5) - 0.5, 0.004), aline(fract(p.y / 1.3) - 0.5, 0.003));
      col = vec3(0.27, 0.32, 0.33) * (1.0 - 0.3 * seam);
      if (wsF + swF > 0.5) col = vec3(0.25, 0.33, 0.34) * (1.0 - 0.25 * post);
      gRough = 0.88; gMetal = 0.0; win = 0.0;
      // open the whole forehead below the header line (body y 2.85) in front of the crew, except the two frame posts;
      // at the front corners (outboard of the posts) only above the sill (body y 2.05) - the cockpit adds solid posts
      // header line: follows the cockpit's windscreen header beam (body y 2.84 at the centre post, 2.63 at the corner
      // posts); above it the lining closes the roof around the overhead panel
      float hdr = mix(-1.42, -1.84, smoothstep(0.0, 2.4, ax));
      float open = wsF * step(p.y, hdr) * max(step(-2.92, p.y), step(ax, 2.5)) * clamp(1.0 - post, 0.0, 1.0);
      if (uInside > 0.5 && (open > 0.5 || sw * step(p.y, -1.82) * clamp(1.0 - post, 0.0, 1.0) > 0.5)) discard;
    }
  }
  col *= 1.0 - 0.09 * clamp(lt, 0.0, 1.0);
  gRough += 0.05 * clamp(lt, 0.0, 1.0);
  if (gl > -0.5) {
    // flight-deck glazing: black rubber seal / frame bevel, panes dark smoked glass (sky reflections from the env map)
    col = mix(vec3(0.035, 0.036, 0.038), vec3(0.006, 0.009, 0.012), gl);
    gRough = mix(0.55, 0.035, gl); gMetal = 0.0;
  }
  if (win > 0.02) { col = mix(col, vec3(0.012, 0.016, 0.022), win); gRough = mix(gRough, 0.06, win); gMetal = mix(gMetal, 0.3, win); }
#elif KIND == 1
  // nacelles: white cowl, polished intake lip, inner duct grey, metal exhaust nozzles with soot toward the rear
  float i = ax < 27.0 ? 0.0 : ax < 42.0 ? 1.0 : 2.0;
  float ex = i < 0.5 ? 19.68 : i < 1.5 ? 35.09 : 49.85, ey = i < 0.5 ? -8.12 : i < 1.5 ? -8.92 : -9.52;
  float ef = i < 0.5 ? 36.14 : i < 1.5 ? 26.91 : 18.02, er = i < 0.5 ? 23.05 : i < 1.5 ? 13.81 : 4.93;
  float u = (ef - p.z) / (ef - er);
  vec2 rad = vec2(ax - ex, p.y - ey);
  float inward = dot(normalize(vec2(abs(n.x), n.y) * vec2(1.0, 1.0)), normalize(rad + 1e-4));
  col = vec3(0.78, 0.79, 0.80); gRough = 0.36;
  float seam = max(aline(u - 0.18, 0.003), max(aline(u - 0.42, 0.003), aline(u - 0.62, 0.003)));
  col *= 1.0 - 0.1 * seam;
  if (u < 0.055) { col = vec3(0.62, 0.63, 0.65); gMetal = 0.95; gRough = 0.22; }
  else if (inward < -0.2 && u < 0.6) { col = vec3(0.12, 0.125, 0.13); gMetal = 0.5; gRough = 0.5; }
  if (u > 0.74) { col = vec3(0.24, 0.235, 0.23); gMetal = 0.85; gRough = 0.42; grime = smoothstep(0.78, 1.02, u) * 0.6; }
  // pylon fairing on top: grey stripe of heat-resistant paint at the rear
  if (p.y > ey + 2.6 && u > 0.6) { col = vec3(0.5, 0.5, 0.51); gMetal = 0.4; }
  grime = max(grime, smoothstep(0.65, 0.9, u) * step(rad.y, -1.0) * 0.2 * vnoise(p.zy * 2.0));
#elif KIND == 2
  // gear legs, bogie beams, doors' inner mechanism: light grey alloy, hydraulic grime toward the wheels
  col = vec3(0.48, 0.49, 0.5); gMetal = 0.55; gRough = 0.45;
  grime = smoothstep(-15.0, -17.5, p.y) * 0.45 * (0.6 + 0.4 * vnoise(p.xz * 3.0));
#else
  // wheels: rubber tyre, metal hub (radius from the axle: main axles every 3.44 u from z 15.68, nose axle z 64.10)
  float zc = p.z > 40.0 ? 64.10 : 15.68 - 3.44 * floor((15.68 - p.z) / 3.44 + 0.5);
  float rr = length(vec2(p.y + 17.33, p.z - zc));
  col = vec3(0.022, 0.022, 0.024); gRough = 0.88;
  if (rr < 0.66) { col = vec3(0.45, 0.46, 0.47); gMetal = 0.6; gRough = 0.4; grime = 0.35 * smoothstep(0.66, 0.3, rr); }
  else col *= 1.0 + 0.6 * aline(fract(rr * 6.0) - 0.5, 0.04) * step(1.2, rr);
#endif
  col *= 1.0 - clamp(grime, 0.0, 0.8);
  gRough = clamp(gRough + grime * 0.25, 0.04, 1.0);
}
`;
