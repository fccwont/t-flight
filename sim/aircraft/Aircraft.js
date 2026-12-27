// Cessna 172SP: exterior (procedural, or assets/models/c172.glb if present), animated parts, lights,
// and the clickable 3D virtual cockpit. Interface: see sim/CONTRACT.md (Aircraft section).
import * as THREE from 'three';
import { DEG, clamp, smoothstep } from './geom.js';
import { makeAtlas, paintFuselage, makeWingTexture, glowTexture, propDiscTexture } from './livery.js';
import { makeMaterials, canvasTex } from './materials.js';
import { buildExterior, fusSec, FUS_Z0, FUS_Z1 } from './exterior.js';
import { Cockpit } from './cockpit.js';
import { CrashEffects } from './effects.js';

const MODEL_URL = new URL('../../assets/models/c172.glb', import.meta.url).href;
const EYE = new THREE.Vector3(-0.27, 0.6, -0.28);

export class Aircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.world = world;
    this.sys = systems;
    this.fm = fm;
    this.quality = quality;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.modelUrl = modelUrl;
    this.root = new THREE.Group();
    this.root.name = 'aircraft';
    this.eye = EYE.clone();
    this.inside = false;
    this.time = 0;
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._lastPointer = { label: '', cursor: '' };
    scene?.add(this.root);
  }

  async load(progress = () => {}) {
    const Q = this.Q, setup = (m) => this.world?.setupMaterial?.(m);
    progress(0.02, 'Painting livery');
    await tick();
    const AW = Q.low ? 1024 : 2048;
    const atlasCv = makeAtlas(AW, AW / 2);
    const fusW = Q.low ? 1024 : Q.hi ? 2048 : 1536;
    const painted = paintFuselage(fusW, fusW / 2, FUS_Z0, FUS_Z1, (z) => fusSec(z), atlasCv);
    progress(0.25, 'Building airframe');
    await tick();
    const r = this.renderer;
    this.tex = {
      atlas: canvasTex(atlasCv, r),
      fusExt: canvasTex(painted.ext, r),
      fusInt: canvasTex(painted.int, r),
      glassMask: canvasTex(painted.glass, r, { srgb: false }),
      wing: canvasTex(makeWingTexture(AW, AW / 4), r),
      propDisc: canvasTex(propDiscTexture(256), r),
      glow: canvasTex(glowTexture(128), r),
    };
    this.M = makeMaterials(Q, setup, this.tex);
    const ext = buildExterior(Q, this.M);
    this.ext = ext;
    this.root.add(ext.root);
    // remember where the camera is (for cockpit LOD when viewed from outside)
    this._camPos = new THREE.Vector3(0, 1e6, 0);
    ext.fuselage.onBeforeRender = (r, s, cam) => this._camPos.setFromMatrixPosition(cam.matrixWorld);
    this.interior = new THREE.Group();
    this.interior.name = 'interior';
    this.interior.add(ext.shell, ext.bulk);
    this.root.add(this.interior);
    this._buildLights();
    progress(0.5, 'Building cockpit');
    await tick();
    if (Cockpit) {
      this.cockpit = new Cockpit({ Q, setup, renderer: r, sys: this.sys, fm: this.fm, ac: this });
      await this.cockpit.build((f, t) => progress(0.5 + f * 0.4, t));
      this.interior.add(this.cockpit.group);
    }
    progress(0.92, 'Looking for assets/models/c172.glb');
    await this._tryGLB();
    // crash / landing effects (damage visuals, debris, particles, skid marks); see effects.js
    try { this.fx = this.effects = new CrashEffects(this); } catch (e) { console.warn('Aircraft: effects disabled', e); this.fx = this.effects = null; }
    progress(1, 'Aircraft ready');
    this.setInterior(false);
    return this;
  }

  // ---------- Optional glTF exterior ----------
  async _tryGLB() {
    if (!this.modelUrl) return;
    try {
      const res = await fetch(this.modelUrl);
      if (!res.ok) return; // no model dropped in: keep the procedural exterior
      const buf = await res.arrayBuffer();
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const basePath = this.modelUrl.startsWith('blob:') ? '' : this.modelUrl.slice(0, this.modelUrl.lastIndexOf('/') + 1);
      const gltf = await new GLTFLoader().parseAsync(buf, basePath);
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      // axis heuristics: span = largest extent, length = middle, height = smallest
      const ax = [['x', size.x], ['y', size.y], ['z', size.z]].sort((a, b) => b[1] - a[1]);
      const span = ax[0][0], len = ax[1][0], up = ax[2][0];
      const holder = new THREE.Group();
      const inner = new THREE.Group();
      inner.add(model);
      // rotate so span → X, up → Y, length → Z
      const basis = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
      const m = new THREE.Matrix4().makeBasis(basis[span], basis[up], basis[len]).invert();
      inner.quaternion.setFromRotationMatrix(m);
      holder.add(inner);
      const nameOf = (o) => (o.name || '').toLowerCase();
      // nose direction: prop/spinner node, if any, decides; otherwise assume glTF +Z forward
      let noseSign = 1;
      let propNode = null;
      model.traverse((o) => { if (!propNode && /prop|spinner|airscrew/.test(nameOf(o))) propNode = o; });
      holder.updateMatrixWorld(true);
      const hb = new THREE.Box3().setFromObject(holder);
      const hc = hb.getCenter(new THREE.Vector3());
      if (propNode) {
        const pc = new THREE.Box3().setFromObject(propNode).getCenter(new THREE.Vector3());
        noseSign = pc.z > hc.z ? 1 : -1;
      }
      if (noseSign > 0) holder.rotation.y = Math.PI; // nose to −Z
      holder.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(holder), s2 = b2.getSize(new THREE.Vector3());
      const k = 11.0 / s2.x;
      holder.scale.setScalar(k);
      holder.updateMatrixWorld(true);
      const b3 = new THREE.Box3().setFromObject(holder);
      holder.position.set(-(b3.min.x + b3.max.x) / 2, -1.32 - b3.min.y, -2.46 - b3.min.z);
      model.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = o.receiveShadow = true;
          for (const mm of [].concat(o.material)) this.world?.setupMaterial?.(mm);
        }
      });
      this.glb = { root: holder, parts: [] };
      // control surfaces by name
      const find = (re) => { let f = null; model.traverse((o) => { if (!f && re.test(nameOf(o))) f = o; }); return f; };
      const want = [
        ['aileronL', /aileron.*(l\b|left|_l|\.l)/], ['aileronR', /aileron.*(r\b|right|_r|\.r)/],
        ['flapL', /flap.*(l\b|left|_l|\.l)/], ['flapR', /flap.*(r\b|right|_r|\.r)/],
        ['elevator', /elevator/], ['rudder', /rudder/], ['prop', /^(prop|propeller)/],
      ];
      for (const [key, re] of want) {
        const node = find(re);
        if (node) this.glb.parts.push({ key, node, base: node.quaternion.clone() });
      }
      this.root.add(holder);
      this.ext.root.visible = false;
    } catch (e) {
      console.warn('Aircraft: c172.glb not usable, using procedural model', e?.message || e);
      this.glb = null;
    }
  }

  // ---------- Lights ----------
  _buildLights() {
    const L = this.ext.lights;
    const sprite = (pos, color, size) => {
      const m = new THREE.SpriteMaterial({ map: this.tex.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
      const s = new THREE.Sprite(m);
      s.position.copy(pos);
      s.scale.setScalar(size);
      s.userData.size = size;
      s.renderOrder = 10;
      s.userData.color = new THREE.Color(color);
      this.root.add(s);
      return s;
    };
    this.spr = {
      navL: sprite(L.navL, 0xff2010, 0.35), navR: sprite(L.navR, 0x20ff40, 0.35), tail: sprite(L.tail, 0xffffff, 0.3),
      strobeL: sprite(L.strobeL, 0xffffff, 1.2), strobeR: sprite(L.strobeR, 0xffffff, 1.2), beacon: sprite(L.beacon, 0xff2010, 0.7),
      landing: sprite(L.landing, 0xfff1d8, 0.5), taxi: sprite(L.taxi, 0xfff1d8, 0.45),
    };
    const spot = (pos, angle, pitchDown, yawOut) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, 600, angle, 0.45, 1.6);
      // Emit from just ahead of the spinner (the visible lamp sprite stays in the wing): an unshadowed light
      // at the wing would otherwise shine through the cabin wall onto the instrument panel.
      s.position.set(pos.x, pos.y, -3.4);
      const t = new THREE.Object3D();
      t.position.set(pos.x + Math.sin(yawOut) * 10, pos.y - Math.tan(pitchDown) * 10, -13.4);
      this.root.add(s, t);
      s.target = t;
      s.castShadow = false;
      return s;
    };
    this.landingLight = spot(L.landing, 11 * DEG, 3.5 * DEG, 0);
    this.taxiLight = spot(L.taxi, 24 * DEG, 7 * DEG, -3 * DEG);
    // faint beam cones (night only)
    const cone = (len, ang) => {
      const g = new THREE.ConeGeometry(Math.tan(ang) * len, len, 24, 1, true);
      g.translate(0, -len / 2, 0);
      g.rotateX(Math.PI / 2); // apex at origin, opening toward -Z
      const m = new THREE.MeshBasicMaterial({ color: 0xfff0d8, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true });
      return new THREE.Mesh(g, m);
    };
    this.beamL = cone(26, 9 * DEG);
    this.beamL.position.copy(L.landing);
    this.beamL.rotation.x = -3.5 * DEG;
    this.beamT = cone(14, 20 * DEG);
    this.beamT.position.copy(L.taxi);
    this.beamT.rotation.x = -7 * DEG;
    this.root.add(this.beamL, this.beamT);
  }

  _get(path, dflt) {
    const st = this.sys?.state;
    if (!st) return dflt;
    let o = st;
    let ks = PATHS.get(path);
    if (!ks) PATHS.set(path, (ks = path.split('.')));
    for (let i = 0; i < ks.length; i++) { if (o == null) return dflt; o = o[ks[i]]; }
    return o ?? dflt;
  }

  // ---------- Per-frame ----------
  update(dt, readouts) {
    if (!this.ext) return;
    const fm = this.fm, r = readouts || {};
    this.time += dt;
    if (fm) {
      this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
      this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    }
    const a = this.ext.anim, s = fm?.surf || ZERO_SURF;
    const flap = fm?.flap || 0;
    // aileron travel 20° up / 15° down, elevator 28° up / 23° down, rudder ±20° (C172 limits)
    hinge(a.aileronL, s.aileron * (s.aileron > 0 ? 15 : 20) * DEG);
    hinge(a.aileronR, -s.aileron * (s.aileron < 0 ? 15 : 20) * DEG);
    hinge(a.elevator, -s.elevator * (s.elevator > 0 ? 28 : 23) * DEG);
    hinge(a.rudder, s.rudder * 20 * DEG);
    hinge(a.trimTab, (fm?.controls?.trim || 0) * 25 * DEG);
    // Fowler flaps: slide aft + down, then rotate
    const slide = smoothstep(0, 0.6, flap);
    for (let i = 0; i < 2; i++) {
      const f = i ? a.flapR : a.flapL;
      hinge(f, flap * 30 * DEG);
      f.group.position.copy(f.group.userData.base);
      f.group.position.y -= 0.05 * slide;
      f.group.position.z += 0.2 * slide;
    }
    // prop (a bent prop has no blur disc: the curled blades are seen as they turn / stop)
    const rpm = fm?.rpm || 0;
    const fx = this.fx;
    const blur = fx?.propBent ? 0 : smoothstep(350, 1300, rpm);
    a.prop.group.rotation.z = -(fm?.propAngle || 0) * (blur > 0.5 ? 0.0 : 1) - (blur > 0.5 ? this.time * 2.1 : 0);
    this.M.prop.opacity = 1 - 0.82 * blur;
    this.M.prop.depthWrite = blur < 0.5;
    this.M.propDisc.opacity = blur * (this.inside ? 0.28 : 0.42);
    a.prop.disc.visible = blur > 0.01;
    // gear
    const gs = fm?.gearState || [];
    const nc = clamp(gs[0]?.compression || 0, 0, 0.16);
    const G = fx?.gear;
    if (!a.nose.move.userData.detached) {
      a.nose.move.position.y = nc;
      a.nose.steer.rotation.y = -(s.rudder || 0) * 12 * DEG * (fm?.onGround ? 1 : 0.3);
    }
    // bent / folded nose strut (damage)
    if (G && !a.nose.part.userData.detached) a.nose.part.rotation.set(G.nose.x, 0, G.nose.z);
    for (let i = 0; i < a.mains.length; i++) {
      const m = a.mains[i];
      if (m.group.userData.detached) continue;
      const c = clamp(gs[i + 1]?.compression || 0, 0, 0.2);
      // damaged spring leg: splayed out + toed (wheel canted)
      m.group.rotation.z = m.side * (Math.atan2(c, 0.8) + (G ? G.splay[i] : 0));
      m.group.rotation.y = G ? G.toe[i] : 0;
    }
    // GLB parts
    if (this.glb) this._updateGLB(s, flap, fm);
    this._updateLights(dt, r);
    if (fx) fx.update(dt);
    if (this.cockpit) {
      // outside and far away: the cabin detail is invisible anyway
      const far = !this.inside && (!!this.glb || this._camPos.distanceToSquared(this.root.position) > 14 * 14);
      this.cockpit.group.visible = !far;
      if (!far) this.cockpit.update(dt, r);
    }
  }

  _updateGLB(s, flap, fm) {
    const tmp = this._q;
    for (const p of this.glb.parts) {
      let axis = 'x', ang = 0;
      if (p.key === 'aileronL') ang = s.aileron * 18 * DEG;
      else if (p.key === 'aileronR') ang = -s.aileron * 18 * DEG;
      else if (p.key.startsWith('flap')) ang = flap * 30 * DEG;
      else if (p.key === 'elevator') ang = -s.elevator * 25 * DEG;
      else if (p.key === 'rudder') { axis = 'y'; ang = s.rudder * 20 * DEG; }
      else if (p.key === 'prop') { axis = 'z'; ang = -(fm?.propAngle || 0); }
      this._v.set(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
      tmp.setFromAxisAngle(this._v, ang);
      p.node.quaternion.copy(p.base).multiply(tmp);
    }
  }

  _updateLights(dt, r) {
    const powered = (r.volts ?? (this._get('electrical.battery', false) ? 24 : 0)) > 10;
    const lt = this.sys?.state?.lights || NO_LIGHTS;
    const nav = powered && !!lt.nav, strobeOn = powered && !!lt.strobe, beaconOn = powered && !!lt.beacon;
    const fx = this.fx;
    const goneL = !!fx && (fx.isDetached('leftWingOuter') || fx.isDetached('leftWingInner'));
    const goneR = !!fx && (fx.isDetached('rightWingOuter') || fx.isDetached('rightWingInner'));
    const goneLI = !!fx && fx.isDetached('leftWingInner'), goneV = !!fx && fx.isDetached('vstab');
    const land = powered && !!lt.landing && !goneLI, taxi = powered && !!lt.taxi && !goneLI;
    const night = this.world?.isNight ? 1 : 0;
    this._night = night;
    const t = this.time;
    const day = night ? 1 : 0.35; // sprites dimmer in daylight (they are additive)
    this._spr(this.spr.navL, nav && !goneL ? 1 : 0, day);
    this._spr(this.spr.navR, nav && !goneR ? 1 : 0, day);
    this._spr(this.spr.tail, nav ? 1 : 0, day);
    this.M.lensRed.emissiveIntensity = nav ? 3 : 0.15;
    this.M.lensGreen.emissiveIntensity = nav ? 3 : 0.15;
    // strobes: double flash every 1.25 s
    const sp = t % 1.25;
    const strobe = strobeOn && (sp < 0.05 || (sp > 0.13 && sp < 0.18)) ? 1 : 0;
    this._spr(this.spr.strobeL, goneL ? 0 : strobe, night ? 2.5 : 0.4);
    this._spr(this.spr.strobeR, goneR ? 0 : strobe, night ? 2.5 : 0.4);
    // beacon: rotating-ish pulse ~1 Hz
    const bp = (t * 1.1) % 1;
    const beacon = beaconOn && !goneV ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0;
    this._spr(this.spr.beacon, beacon, 2.2);
    this.landingLight.intensity = land ? 2600 : 0;
    this.taxiLight.intensity = taxi ? 1100 : 0;
    // from inside, the wing-root lamps are < 3 m from the eye: no glare sprites / beam cones (ground illumination stays)
    this._spr(this.spr.landing, land && !this.inside ? 1 : 0, 1.3);
    this._spr(this.spr.taxi, taxi && !this.inside ? 1 : 0, 1.1);
    this.M.lensClear.emissiveIntensity = land || taxi ? 4 : 0;
    this.beamL.material.opacity = land && night && !this.inside ? 0.035 : 0;
    this.beamT.material.opacity = taxi && night && !this.inside ? 0.03 : 0;
    this.beamL.visible = this.beamL.material.opacity > 0;
    this.beamT.visible = this.beamT.material.opacity > 0;
  }

  _spr(s, on, k) {
    s.visible = on > 0.001;
    if (s.visible) s.material.color.copy(s.userData.color).multiplyScalar(on * k * (this._night ? 3 : 1.6));
    // in daylight a light is a small bright point, not a glowing ball
    if (s.visible && s.userData.size) s.scale.setScalar(s.userData.size * (this.inside ? 0.25 : 1) * (this._night ? 1 : 0.5));
  }

  // ---------- Views ----------
  setInterior(inside) {
    this.inside = !!inside;
    if (!this.ext) return;
    if (this.glb) {
      this.glb.root.visible = !inside;
      this.ext.root.visible = !!inside;
      this.interior.visible = !!inside;
    }
    // from inside the glass is nearly invisible (very faint reflection only)
    for (const g of [this.M.glass, this.fx?.dmg.glassBroken]) {
      if (!g) continue;
      g.opacity = inside ? 0.035 : 0.2;
      g.envMapIntensity = inside ? 0.25 : 1.6;
    }
    // exterior light sprites as small points when seen from the cockpit (strobes/nav are only ~5 m away)
    for (const k in this.spr) { const sp = this.spr[k]; sp.scale.setScalar(sp.userData.size * (inside ? 0.25 : 1)); }
    this.cockpit?.setInside(inside);
  }

  // ---------- Damage ----------
  // Restore the pristine airframe and clear debris, particles and skid marks (call on restart; also done
  // automatically when fm.damage goes back to all 'ok' after having been damaged, i.e. after fm.reset()).
  resetDamage() {
    this.fx?.reset();
  }

  // ---------- Cockpit interaction ----------
  pointer(type, raycaster, event) {
    if (!this.cockpit) return { consumed: false, cursor: '', label: '' };
    return this.cockpit.pointer(type, raycaster, event);
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const ZERO_SURF = { aileron: 0, elevator: 0, rudder: 0 };
const PATHS = new Map();
const NO_LIGHTS = {};
const hinge = (h, ang) => h.group.quaternion.setFromAxisAngle(h.axis, ang);
