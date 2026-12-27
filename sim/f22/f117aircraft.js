// Lockheed F-117A Nighthawk visuals: Sketchfab glTF (assets/models/f117.glb, "F-117A Nighthawk - Game-Ready Jet" by
// xFORTUNAx, CC-BY-4.0). The model comes with its moving parts as separate nodes placed on their pivots (no
// animation clip), so everything is driven here by rotating those nodes:
//   - 4 elevons (pitch + roll) about their swept hinge lines, the all-moving V-tail ruddervators (pitch + yaw mix)
//     about the canted root shafts
//   - landing gear: mains swing aft-up into the wheel wells, nose leg folds aft; doors open with the gear; shock
//     struts compress with the load, wheels roll, nose wheel steers
//   - two weapons bay doors (one bomb each side), canopy on its rear hinge
// Effects: nav / anti-collision lights, landing light, contrails above ~30 000 ft, fireball + smoke when destroyed.
// Model space = body frame (nose -Z, right +X, up +Y, metres) offset by the CG (0, 0.5, 0.2).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
export const F117MODEL = { url: 'assets/models/f117.glb', cg: [0, 0.5, 0.2] };
export const F117CREDITS = '3D model (CC-BY-4.0): "F-117A Nighthawk - Game-Ready Jet" — xFORTUNAx (sketchfab.com/xFORTUNAx), https://sketchfab.com/3d-models/f-117a-nighthawk-game-ready-jet-f14948348c2f4489aa91f72ce6756b54 · Cockpit: T-Flight, with the ejection seat, throttle and stick grip of the F-22A Raptor by Grinnelli Designs (github.com/grinnellidesigns/f-22a, GPL-3.0-or-later)';

// hinge axes (model space, measured on the geometry: elevon leading edges, V-tail root shafts)
const AX = {
  elevon_i_l_18: [-1.41, 0, 1.489], elevon_i_r_19: [1.41, 0, 1.489],
  elevon_o_l_20: [-1.371, 0, 1.448], elevon_o_r_21: [1.371, 0, 1.448],
  tail_l_32: [-1.29, 1.0, 0], tail_r_33: [1.29, 1.0, 0],
};

function dotTex(soft = 0.5) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(soft, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// panes as the pilot sees them: they meet at the edges of the inner canopy frame (f117_tub.mjs), without the post that the outside
// model has in the middle of the windscreen. Points of the right half in the body frame, geometry in the frame of the canopy hinge.
function innerGlass() {
  const F0 = [0, 0.621, -6.85], A = [0.42, 0.701, -6.2], B = [0.881, 0.621, -5.1], C = [0.62, 0.801, -3.2], P = [0, 1.451, -5.2], v = [];
  for (const m of [1, -1]) for (const t of [[F0, A, P], [A, B, P], [B, C, P]]) for (const q of t) v.push(q[0] * m, q[1] - 1, q[2] + 3.14);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
}

export class F117Aircraft {
  constructor({ scene, renderer, world, fm, quality, nopit }) {
    Object.assign(this, { scene, renderer, world, fm, quality, nopit });
    this.root = new THREE.Group();
    this.root.name = 'f117';
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.eye = new THREE.Vector3(...fm.spec.pilotEye);
    this.inside = false;
    this.fx = [];
    this.dot = dotTex(0.35);
    this.smokeTex = dotTex(0.6);
    this.bayPos = 0;
    this.surf = {};
    // weapons bays: one 2 000 lb class bomb each (combat.js drops from here)
    this.bombBay = { x: 0.45, y: -0.85, z0: -0.9, dz: 0, rows: 1, max: 2 };
  }

  // drag chute, out of its box between the tails: open while the brake control is out on the runway with the power back (the same rule as the
  // drag in update()), left behind on the runway below walking pace or when the handle is pushed back in
  _chute(dt, s) {
    const C = this.chute, fm = this.fm; if (!C || s.paused) return;
    const sp = Math.hypot(fm.vel[0], fm.vel[2]), want = fm.onGround && fm.controls.throttle < 0.5 && (s.sb || 0) > 0.05 && !fm.damage.destroyed, g = C.g, S = 4.2;
    if (!want) C.gone = false;
    if (want && !C.out && !C.gone && sp > 8) { C.out = true; C.t = C.lay = 0; this.body.add(g); g.position.set(0, 0.05, 5.2); g.visible = true; }
    if (C.out && (!want || sp < 5)) { C.out = false; C.gone = want; C.lay = 1e-3; this.scene.attach(g); C.y = g.position.y; }
    if (!g.visible) return;
    if (C.out) { // a rope first, then the canopy fills in three quarters of a second and swings a little
      C.t += dt; const t = C.t, k = 0.14 + 0.86 * clamp((t - 0.35) / 0.75, 0, 1) ** 0.7; g.scale.set(S * k, S * k, S * clamp(0.2 + t * 1.6, 0, 1));
      g.rotation.set(-0.02 + 0.02 * Math.sin(t * 5.1), 0.03 * Math.sin(t * 3.3), 0.05 * Math.sin(t * 2.1));
    } else { C.lay += dt; const k = clamp(C.lay / 1.6, 0, 1); g.scale.set(S, S * (1 - 0.88 * k), S * (1 - 0.25 * k)); g.position.y = C.y - 1.7 * k; if (C.lay > 40) g.visible = false; }
  }

  async load(progress = () => {}) {
    const oldPit = new URLSearchParams(globalThis.location?.search || '').get('pit') === 'old', part = [0, 0], step = (i, k) => { part[i] = k; progress(part[0] * 0.5 + part[1] * 0.5, 'F-117 modeli yükleniyor…'); };
    // the office (f117office.js) comes along with the outside; ?pit=old: the former one, drawn in the page
    const office = this.nopit || oldPit ? null : import('./f117office.js').then(({ F117Office }) => new F117Office({ fm: this.fm, body: this.body, eye: this.eye, world: this.world, renderer: this.renderer, scene: this.scene }).load(this.renderer, (k) => step(1, k))).catch((e) => { console.error('F-117 cockpit', e); return null; });
    const gltf = await new GLTFLoader().loadAsync(F117MODEL.url, (e) => e.total && step(0, e.loaded / e.total));
    const model = gltf.scene;
    const [cx, cy, cz] = F117MODEL.cg;
    const wrap = new THREE.Group();
    wrap.position.set(-cx, -cy, -cz);
    wrap.add(model);
    this.model = wrap;
    this.body.add(wrap);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      const m = o.material;
      if (m.map) m.map.anisotropy = 8;
      if (/glass/i.test(m.name)) {
        // canopy: dark gold-tinted (radar-absorbing coating); from inside an unlit filter
        m.transparent = true; m.opacity = 0.32; m.depthWrite = false; m.roughness = 0.05; m.metalness = 0.4;
        m.color?.setRGB(0.42, 0.38, 0.26); m.side = THREE.DoubleSide;
        o.renderOrder = 6;
        o.castShadow = false; // tinted glass must not put the whole office in shade (the frames still cast)
        o.userData.outMat = m;
        o.userData.inMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.86, 0.72), transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide });
        (this.canopyGlass ||= []).push(o);
      }
      this.world.setupMaterial?.(m);
    });
    if (!this.nopit) new GLTFLoader().loadAsync('assets/models/brakechute.glb').then(({ scene: c }) => {
      const g = new THREE.Group(); g.add(c); g.visible = false; this.chute = { g, out: false, gone: false, t: 0, lay: 0, y: 0 };
      c.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.material.color.setRGB(0.1, 0.1, 0.105); this.world.setupMaterial?.(o.material); } });
    }).catch((e) => console.warn('drag chute', e));
    model.updateMatrixWorld(true);
    const N = (name) => model.getObjectByName(name);
    this.n = {};
    for (const k of ['antenna_0', 'bay_l_1', 'bay_r_2', 'canopy_3', 'canopy_glass_4', 'door_m_l_15', 'door_m_r_16', 'door_n_17', 'elevon_i_l_18', 'elevon_i_r_19', 'elevon_o_l_20', 'elevon_o_r_21',
      'gear_m_brace_l_23', 'gear_m_brace_r_24', 'gear_m_l_25', 'gear_m_r_26', 'gear_n_27', 'gear_n_brace_28', 'gear_w_l_29', 'gear_w_r_30', 'refuel_door_31', 'tail_l_32', 'tail_r_33', 'cockpit_int_5']) this.n[k] = N(k);
    // control surfaces: axis + sign so that + = trailing edge down (centre of the piece moves down)
    const cen = new THREE.Vector3();
    for (const [k, a] of Object.entries(AX)) {
      const o = this.n[k];
      if (!o) continue;
      const axis = new THREE.Vector3(...a).normalize();
      const box = new THREE.Box3();
      o.traverse((c) => { if (c.isMesh) { c.geometry.computeBoundingBox(); box.union(c.geometry.boundingBox.clone().applyMatrix4(c.matrix)); } });
      box.getCenter(cen); // node-local (the node origin is the pivot)
      const moved = cen.clone().applyAxisAngle(axis, 0.2).y - cen.y;
      this.surf[k] = { o, axis, sign: moved < 0 ? 1 : -1 };
    }
    // gear: wheels ride on their legs
    this.n.gear_m_l_25?.attach(this.n.gear_w_l_29);
    this.n.gear_m_r_26?.attach(this.n.gear_w_r_30);
    this.wheel0 = { l: this.n.gear_w_l_29.position.clone(), r: this.n.gear_w_r_30.position.clone() };
    // the nose wheel is part of the nose leg node: wrap its meshes in a steer group about the strut axis
    const nose = this.n.gear_n_27;
    this.noseSteer = new THREE.Group();
    nose.add(this.noseSteer);
    for (const c of [...nose.children]) if (c !== this.noseSteer) this.noseSteer.attach(c);
    this._buildFx();
    if (oldPit && !this.nopit) {
      const [{ loadF16Parts }, { F117Cockpit }] = await Promise.all([import('./f16parts.js'), import('./f117cockpit.js')]); await loadF16Parts();
      this.cockpit = new F117Cockpit({ fm: this.fm, body: this.body, eye: this.eye, world: this.world, renderer: this.renderer, scene: this.scene }); this.cockpit.build();
    } else if (office) { this.cockpit = await office; if (this.cockpit) { this.newPit = true; this.body.add(this.cockpit.group); } }
    if (this.cockpit) this.cockpit.group.visible = false;
    this.scene.add(this.root);
    progress(1, 'F-117 hazır');
  }

  _buildFx() {
    const L = (color, pos, size = 0.4) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.fromArray(pos); s.scale.setScalar(size); this.body.add(s); return s;
    };
    this.lightsNav = [L(0xff2a1a, [-6.45, -0.45, 6.0]), L(0x22ff55, [6.45, -0.45, 6.0]), L(0xffffff, [0, -0.2, 6.2], 0.3)];
    this.strobes = [L(0xff3020, [0, 1.15, -1.4], 0.7), L(0xff3020, [0, -0.7, 0.6], 0.7)];
    this.landSpot = new THREE.SpotLight(0xfff4e0, 0, 400, 0.3, 0.5, 1.5);
    this.landSpot.position.set(0, -1.6, -6.4);
    this.landSpot.target.position.set(0, -8, -70);
    this.body.add(this.landSpot, this.landSpot.target);
    this.trails = this.fm.spec.engines.map((e) => {
      const n = 160, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6 * 3), 3));
      const mat = new THREE.PointsMaterial({ map: this.smokeTex, color: 0xffffff, size: 4, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.scene.add(pts);
      return { pts, n, list: [], src: new THREE.Vector3(e.pos[0], -0.2, 5.8), t: 0 };
    });
  }

  reset() {
    for (const f of this.fx) this.scene.remove(f.s);
    this.fx = [];
    this.boom = false;
    for (const t of this.trails) t.list = [];
    this.model.visible = true;
    if (this.chute) { this.chute.g.visible = this.chute.out = this.chute.gone = false; }
  }

  setInterior(inside) {
    if (this.inside !== inside) for (const o of this.canopyGlass || []) {
      o.material = inside ? o.userData.inMat : o.userData.outMat;
      if (this.newPit && o.parent === this.n?.canopy_glass_4) { o.userData.outGeo ||= o.geometry; o.geometry = inside ? (o.userData.inGeo ||= innerGlass()) : o.userData.outGeo; }
    }
    if (this.newPit && this.n?.canopy_3) this.n.canopy_3.visible = !inside; // the office brings the inner canopy frame along
    // canopy frame seen from the seat: the inner faces are dark (black / dark grey in the cockpit photos), not the
    // exterior gull grey that the shared paint atlas gives them -> a darker copy of the paint while inside
    if (this.inside !== inside) this.n?.canopy_3?.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.outMat ??= o.material;
      if (!o.userData.inMat) { const im = o.userData.inMat = o.material.clone(); im.color.setScalar(0.1); im.metalness = 0; im.metalnessMap = null; im.roughness = 0.8; im.roughnessMap = null; this.world.setupMaterial?.(o.userData.inMat); }
      o.material = inside ? o.userData.inMat : o.userData.outMat;
    });
    this.inside = inside; this.cockpit?.setInside?.(inside);
  }

  _set(name, deg) { const h = this.surf[name]; if (h) h.o.quaternion.setFromAxisAngle(h.axis, deg * DEG * h.sign); }

  // s: { gearPos, sb, flap, lights, landLight, night, simTime, bay, canopy, paused, camDist, onGround, cockpit }
  update(dt, s) {
    const fm = this.fm, n = this.n;
    this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
    this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const sf = fm.surf;
    // elevons: pitch (+ elevator = nose up -> TE up) + roll (+ aileron = right wing down: left TE down) + droop
    const el = -sf.elevator * 22, ai = sf.aileron * 22, droop = (s.flap || 0) * 5;
    this._set('elevon_i_l_18', el + ai * 0.6 + droop); this._set('elevon_i_r_19', el - ai * 0.6 + droop);
    this._set('elevon_o_l_20', el + ai + droop); this._set('elevon_o_r_21', el - ai + droop);
    // ruddervators: both TE up for nose up; yaw right = right tail TE down, left tail TE up; speed brake splays them
    // the same control does two things: in the air the ruddervators split, on the runway with the power back the drag chute brakes (about
    // 5.5 m across; with the gear down the control travels to 43/60 only). From 145 kt with wheel brakes below 95 kt: 1340 m, without it 3770 m
    const SB = this.fm?.spec?.speedbrake; if (SB) SB.cd = this.fm.onGround && this.fm.controls.throttle < 0.5 ? 3.3 : 0.18;
    const tp = -sf.elevator * 18, ty = (sf.rudder || 0) * 18, sb = (s.sb || 0) * 20;
    this._set('tail_l_32', tp - ty - sb); this._set('tail_r_33', tp + ty - sb);
    // weapons bays (~2 s)
    this.bayPos = clamp(this.bayPos + (s.bay ? 1 : -1) * dt / 2, 0, 1);
    const bay = ease(this.bayPos) * 95 * DEG;
    n.bay_l_1?.quaternion.setFromAxisAngle(Z, -bay); n.bay_r_2?.quaternion.setFromAxisAngle(Z, bay);
    // canopy (rear hinge, nose up)
    const can = ease(s.canopy || 0) * 42 * DEG;
    n.canopy_3?.quaternion.setFromAxisAngle(X, can); n.canopy_glass_4?.quaternion.setFromAxisAngle(X, can);
    // landing gear (gp 0 up .. 1 down): doors open first, legs swing down; doors stay open with the gear down
    const gp = clamp(s.gearPos ?? 1, 0, 1), doorT = ease(gp / 0.3), legT = ease((gp - 0.2) / 0.8);
    n.door_m_l_15?.quaternion.setFromAxisAngle(Z, -doorT * 100 * DEG); n.door_m_r_16?.quaternion.setFromAxisAngle(Z, doorT * 100 * DEG);
    n.door_n_17?.quaternion.setFromAxisAngle(Z, doorT * 90 * DEG);
    const up = 1 - legT, gs = fm.gearState || [];
    n.gear_m_l_25?.quaternion.setFromAxisAngle(X, -up * 56 * DEG); n.gear_m_r_26?.quaternion.setFromAxisAngle(X, -up * 56 * DEG);
    n.gear_m_brace_l_23?.quaternion.setFromAxisAngle(X, -up * 70 * DEG); n.gear_m_brace_r_24?.quaternion.setFromAxisAngle(X, -up * 70 * DEG);
    n.gear_n_brace_28?.quaternion.setFromAxisAngle(X, -up * 75 * DEG);
    const steer = legT > 0.99 ? clamp(-(fm._steer || 0), -1, 1) : 0;
    n.gear_n_27?.quaternion.setFromAxisAngle(X, -up * 80 * DEG);
    this.noseSteer.quaternion.setFromAxisAngle(Y, steer);
    for (const k of ['gear_m_l_25', 'gear_m_r_26', 'gear_n_27', 'gear_m_brace_l_23', 'gear_m_brace_r_24', 'gear_n_brace_28']) if (n[k]) n[k].visible = gp > 0.02;
    // shock struts + wheel roll
    const comp = (i) => (gs[i] ? clamp(0.12 - (gs[i].compression || 0), -0.2, 0.12) : 0) * legT;
    n.gear_w_l_29.position.set(this.wheel0.l.x, this.wheel0.l.y - comp(1), this.wheel0.l.z);
    n.gear_w_r_30.position.set(this.wheel0.r.x, this.wheel0.r.y - comp(2), this.wheel0.r.z);
    this.noseSteer.position.y = -comp(0);
    if (!s.paused) {
      this.spin = this.spin || [0, 0, 0];
      for (let i = 0; i < 3; i++) this.spin[i] = (this.spin[i] + (gs[i]?.omega || 0) * dt) % (Math.PI * 2);
      n.gear_w_l_29.rotation.x = this.spin[1]; n.gear_w_r_30.rotation.x = this.spin[2];
    }
    // lights
    const t = s.simTime || 0;
    for (const l of this.lightsNav) { l.visible = s.lights; l.material.opacity = s.night ? 1 : 0.55; }
    for (const l of this.strobes) l.visible = s.lights && (t % 1.3) < 0.07;
    this.landSpot.intensity = s.landLight && gp > 0.98 ? (s.night ? 1200 : 300) : 0;
    // contrails above ~30 000 ft
    this.root.updateMatrixWorld(true);
    const alt = fm.pos[1] * 3.28084, con = fm.engineRunning === false ? 0 : clamp((alt - 30000) / 4000, 0, 1);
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
      tr.pts.material.opacity += ((con * 0.6) - tr.pts.material.opacity) * Math.min(1, dt * 2);
      tr.pts.visible = tr.list.length > 1;
    }
    this._chute(dt, s);
    if (this.cockpit) {
      this.cockpit.group.visible = this.inside || (s.camDist ?? 1e9) < 10; if (this.newPit && n.cockpit_int_5) n.cockpit_int_5.visible = !this.cockpit.group.visible; // (the simple office of the outside model, seen from far away)
      if (this.cockpit.group.visible) this.cockpit.update(dt, s);
    }
    if (fm.damage.destroyed && !this.boom && !this.noExplode && !s.paused) { this.boom = true; this._explode(); }
    if (this.fx.length) this._updateFx(dt);
  }

  _explode() {
    const p = new THREE.Vector3(...this.fm.pos), inWater = this.fm.pos[1] < 3;
    for (let i = 0; i < 34; i++) {
      const fire = i < 20;
      const m = new THREE.SpriteMaterial({ map: this.smokeTex, color: fire ? 0xffa040 : inWater ? 0xeef4ff : 0x2b2b2b, transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: fire ? 1 : 0.7 });
      const sp = new THREE.Sprite(m);
      sp.position.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * 14, Math.random() * 3, (Math.random() - 0.5) * 14));
      sp.scale.setScalar(4); this.scene.add(sp);
      this.fx.push({ s: sp, fire, age: -Math.random() * (fire ? 0.3 : 1.5), life: fire ? 2 + Math.random() : 12 + Math.random() * 8, vel: new THREE.Vector3((Math.random() - 0.5) * 8, fire ? 5 + Math.random() * 6 : 2 + Math.random() * 3, (Math.random() - 0.5) * 8), grow: fire ? 11 : 5 });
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
      f.s.scale.setScalar(4 + f.grow * Math.sqrt(f.age) * 2);
      f.s.material.opacity = (f.fire ? 1 - k : 0.7 * (1 - k)) * (f.fire ? 1 : Math.min(1, f.age * 2));
    }
  }
}
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
