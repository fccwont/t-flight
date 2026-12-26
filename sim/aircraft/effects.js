// Crash & landing effects for the Aircraft: reads fm.damage / fm.events / fm.contacts (sim/CONTRACT.md,
// "Damage & crash physics") every frame and drives the damage visuals, debris, particles and skid marks.
// All buffers are preallocated ring buffers; nothing is allocated per frame in steady state.
import * as THREE from 'three';
import { Particles, PT } from './particles.js';
import { SkidMarks } from './skidmarks.js';
import { Debris } from './debris.js';
import { DamageVisuals } from './damage.js';

const WING_KEYS = ['leftWingInner', 'leftWingOuter', 'rightWingInner', 'rightWingOuter', 'hstab', 'vstab']; // inner before outer
const GEAR_KEYS = ['noseGear', 'leftGear', 'rightGear'];
// body-frame anchor of each part (for scuffs / dents when no event position is known) and debris mass (kg)
const PART = {
  leftWingOuter: { at: [-5.15, 1.08, 0.32], mass: 18, push: [0.12, 0.07, 0.1] },
  rightWingOuter: { at: [5.15, 1.08, 0.32], mass: 18, push: [-0.12, 0.07, 0.1] },
  leftWingInner: { at: [-2.3, 1.0, -0.38], mass: 32, push: [0, 0.02, 0.1] },
  rightWingInner: { at: [2.3, 1.0, -0.38], mass: 32, push: [0, 0.02, 0.1] },
  hstab: { at: [1.45, -0.085, 4.75], mass: 11, push: [-0.06, 0.06, 0.06] },
  vstab: { at: [0, 1.25, 5.0], mass: 9, push: [0.1, -0.05, 0.05] },
  noseGear: { at: [0, -0.62, -1.6], mass: 7 },
  leftGear: { at: [-0.5, -0.6, 0.42], mass: 14 },
  rightGear: { at: [0.5, -0.6, 0.42], mass: 14 },
};
const ALIAS = { left: 'leftGear', right: 'rightGear', nose: 'noseGear', noseWheel: 'noseGear', mainLeft: 'leftGear', mainRight: 'rightGear', leftMain: 'leftGear', rightMain: 'rightGear',
  leftWing: 'leftWingOuter', rightWing: 'rightWingOuter', stab: 'hstab', fin: 'vstab', rudder: 'vstab', elevator: 'hstab' };

const COL = {
  paint: [0.9, 0.9, 0.88], navy: [0.11, 0.16, 0.34], red: [0.55, 0.1, 0.12], alu: [0.62, 0.63, 0.66], glass: [0.6, 0.72, 0.76],
  black: [0.05, 0.05, 0.05], dirt: [0.24, 0.17, 0.1], turf: [0.16, 0.2, 0.08],
};

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _r = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion();
const _e = new THREE.Vector3(), _d = new THREE.Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);
const sev = (e) => Math.max(0, Math.min(1, +e.severity || 0));

export class CrashEffects {
  constructor(ac) {
    this.ac = ac;
    this.world = ac.world;
    this.fm = ac.fm;
    const Q = ac.Q, setup = (m) => ac.world?.setupMaterial?.(m);
    const k = Q.low ? 0.25 : Q.hi ? 1.6 : 1;
    this.k = k; // emission scale
    this.sparkGain = Q.low ? 0.4 : 1; // no bloom pass on 'low': keep sparks orange instead of clipped white
    this.particles = new Particles({ capacity: Q.low ? 900 : Q.hi ? 6000 : 3500 });
    this.marks = new SkidMarks({ capacity: Q.low ? 400 : Q.hi ? 3000 : 1600, setup });
    this.debris = new Debris({ scene: ac.scene, world: ac.world, maxBodies: Q.low ? 10 : Q.hi ? 30 : 20, maxFragments: Q.low ? 40 : Q.hi ? 260 : 140, setup,
      onHit: (p, speed, surface, g) => this._debrisHit(p, speed, surface, g) });
    this.dmg = new DamageVisuals(ac.ext, ac.M, Q, setup);
    ac.scene?.add(this.particles.mesh, this.marks.mesh);
    this.origin = new THREE.Vector3(NaN, 0, 0);
    this.wind = new THREE.Vector3();
    // sun direction in view space is set right before the particles draw
    this.particles.mesh.onBeforeRender = (r, s, cam) => {
      const P = this.particles.uniforms, sd = this.world?.sunDirection || _UP;
      P.uSunV.value.copy(sd).transformDirection(cam.matrixWorldInverse);
      const day = THREE.MathUtils.clamp(sd.y * 4 + 0.3, 0, 1) * (this.world?.isNight ? 0.04 : 1);
      P.uSunCol.value.setRGB(1.75 * day, 1.6 * day, 1.4 * day);
      P.uAmb.value.setRGB(0.03 + 0.55 * day, 0.035 + 0.6 * day, 0.05 + 0.68 * day);
    };
    // fire glow (not on low: one more light for every material)
    if (!Q.low) {
      this.fireLight = new THREE.PointLight(0xff7428, 0, 30, 1.6);
      this.fireLight.position.set(0, 0.5, -2.6); // ahead of the cowling (not inside the cabin)
      ac.root.add(this.fireLight);
    }
    this.tracks = [];
    for (let i = 0; i < 10; i++) this.tracks.push({ on: false, t: -1, x: 0, z: 0, cx: 0, cz: 0, fresh: false, lx: 0, lz: 0, rx: 0, rz: 0, ly: 0, ry: 0, v: 0, kind: '', a: 0 });
    this.acc = new Float32Array(32);
    this.time = 0;
    this._seen = new WeakSet();
    this._detVel = new Map();
    this._cool = { scrape: 0, impact: 0, splash: 0, deform: 0 };
    this._evPos = new Map();
    this.gear = { nose: { x: 0, z: 0 }, splay: [0, 0], toe: [0, 0] };
    this._resetState();
  }

  _resetState() {
    this.state = {};
    for (const k of WING_KEYS) this.state[k] = 'ok';
    for (const k of GEAR_KEYS) this.state[k] = 'ok';
    this.state.prop = 'ok';
    this.state.engine = 'ok';
    this.health = 1;
    this.destroyed = false;
    this.everDamaged = false;
    this.smokeT = 0;   // engine smoke timer (prop strike / seizure)
    this.fireT = 0;
    this.tdBoost = 0;  // lay touchdown rubber even below the slip threshold
    this.cowl = 0;
    this.gear.nose.x = this.gear.nose.z = 0;
    this.gear.splay[0] = this.gear.splay[1] = this.gear.toe[0] = this.gear.toe[1] = 0;
    for (const t of this.tracks) t.on = false;
    this.acc.fill(0);
  }

  get propBent() { return this.state.prop === 'bent'; }
  isDetached(key) { const n = this.ac.ext?.parts?.[key]; return !!n?.userData.detached; }

  // ---------- reset ----------
  reset() {
    this.debris.reset();
    for (const k in this.ac.ext.parts) {
      const n = this.ac.ext.parts[k];
      n.userData.detached = false;
      n.visible = true;
      if (k === 'noseGear') n.rotation.set(0, 0, 0);
    }
    this.dmg.reset();
    this.particles.clear();
    this.marks.clear();
    this._resetState();
    if (this.fireLight) this.fireLight.intensity = 0;
  }

  // ---------- per frame ----------
  update(dt) {
    const fm = this.fm;
    if (!fm || !fm.pos) return;
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    this.time += dt;
    this._rebase(fm.pos);
    const env = this.world?.env;
    if (env && env.windKt) {
      const a = ((env.windDir || 0) + 180) * Math.PI / 180, s = env.windKt * 0.5144;
      this.wind.set(Math.sin(a) * s, 0, -Math.cos(a) * s);
    } else this.wind.set(0, 0, 0);
    // events first (they carry positions / velocities for the damage transitions)
    this._detVel.clear();
    this._evPos.clear();
    const ev = fm.events;
    if (ev && ev.length) for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (!e || typeof e !== 'object' || this._seen.has(e)) continue;
      this._seen.add(e);
      try { this._event(e); } catch (err) { console.warn('fx event', err); }
    }
    if (fm.damage) this._syncDamage(fm.damage);
    if (fm.contacts && fm.contacts.length) this._contacts(fm.contacts, dt);
    this._engine(dt);
    if (this.tdBoost > 0) this.tdBoost -= dt;
    this.particles.update(dt, null, null, false, this.wind);
    this.debris.update(dt);
    this.marks.update();
    // vertex dents are re-solved at most ~3x per second (each pass touches the skin meshes)
    if (this.dmg._deformDirty && this.time >= this._cool.deform) { this._cool.deform = this.time + 0.3; this.dmg.applyDeform(); }
  }

  _rebase(p) {
    const o = this.origin;
    if (o.x === o.x && Math.abs(p[0] - o.x) + Math.abs(p[2] - o.z) < 3000 && Math.abs(p[1] - o.y) < 2000) return;
    const dx = o.x === o.x ? p[0] - o.x : 0, dy = o.x === o.x ? p[1] - o.y : 0, dz = o.x === o.x ? p[2] - o.z : 0;
    o.set(p[0], p[1], p[2]);
    for (const m of [this.particles.mesh, this.marks.mesh, this.debris.frags]) m.position.copy(o);
    if (dx || dy || dz) { this.particles.rebase(dx, dy, dz); this.marks.rebase(dx, dy, dz); this.debris.rebase(dx, dy, dz); }
  }

  // world point -> body frame (into out)
  _toBody(x, y, z, out) {
    const r = this.ac.root;
    _q.copy(r.quaternion).invert();
    return out.set(x - r.position.x, y - r.position.y, z - r.position.z).applyQuaternion(_q);
  }
  // body point -> world
  _toWorld(bx, by, bz, out) {
    const r = this.ac.root;
    return out.set(bx, by, bz).applyQuaternion(r.quaternion).add(r.position);
  }
  // world velocity of a world point on the airframe
  _pointVel(p, out) {
    const fm = this.fm, r = this.ac.root;
    out.set(fm.vel?.[0] || 0, fm.vel?.[1] || 0, fm.vel?.[2] || 0);
    if (fm.w) {
      _w.set(fm.w[0], fm.w[1], fm.w[2]).applyQuaternion(r.quaternion);
      _r.copy(p).sub(r.position);
      out.add(_d.crossVectors(_w, _r));
    }
    return out;
  }
  _ground(x, z) { return this.world?.groundAt ? this.world.groundAt(x, z) : null; }

  // ---------- damage state ----------
  _syncDamage(d) {
    const st = this.state;
    let any = false;
    for (const k of WING_KEYS) {
      const s = d[k] || 'ok';
      if (s !== 'ok') any = true;
      if (s !== st[k]) { const prev = st[k]; st[k] = s; if (s !== 'ok') this._wingChange(k, prev, s); }
    }
    for (const k of GEAR_KEYS) {
      const s = d[k] || 'ok';
      if (s !== 'ok') any = true;
      if (s !== st[k]) { const prev = st[k]; st[k] = s; if (s !== 'ok') this._gearChange(k, prev, s); }
    }
    const prop = d.prop || 'ok';
    if (prop !== 'ok') any = true;
    if (prop !== st.prop) {
      st.prop = prop;
      if (prop === 'bent') {
        this.dmg.bendProp(true, Math.random() * 10);
        this.dmg.addSphere(_b.set(0, -0.3, -2.2), { r: 0.35, scr: 0.8, soot: 0.03, dent: 0.03, below: 1 });
        this.smokeT = Math.max(this.smokeT, 6);
      }
    }
    const eng = d.engine || 'ok';
    if (eng !== 'ok') any = true;
    if (eng !== st.engine) {
      if (eng === 'seized') this.smokeT = Math.max(this.smokeT, 25);
      if (eng === 'fire') { this.dmg.addSphere(_b.set(0, -0.1, -1.6), { r: 1.2, scr: 0, soot: 1 }); this.dmg.addSphere(_b.set(0, 0.6, -0.6), { r: 1.0, scr: 0, soot: 0.8 }); }
      st.engine = eng;
    }
    const h = Number.isFinite(d.fuselage) ? d.fuselage : 1;
    if (h < 0.999) any = true;
    if (Math.abs(h - this.health) > 0.04 || (h >= 0.999 && this.health < 0.999)) {
      this.health = h;
      const dmg = 1 - h;
      this.dmg.setGlobal(dmg * 0.9, dmg * dmg * 0.3);
      if (h < 0.55 && this.cowl < 1) {
        this.cowl = 1; // crumpled cowling + lower nose
        this.dmg.addSphere(_b.set(0, -0.45, -1.95), { r: 0.75, scr: 1, soot: 0.25, dent: 0.09, push: _e.set(0, 0.06, 0.22) });
        this.dmg.addSphere(_b.set(0, -0.6, -0.6), { r: 0.9, scr: 1, soot: 0.15, dent: 0.03 });
      }
      if (h < 0.3 && this.cowl < 2) {
        this.cowl = 2; // belly / tailcone buckled
        this.dmg.addSphere(_b.set(0.15, 0.1, 2.6), { r: 0.8, scr: 0.4, soot: 0.1, dent: 0.05, push: _e.set(0.04, -0.06, 0) });
        this.dmg.addSphere(_b.set(-0.55, 0.0, -0.4), { r: 0.6, scr: 0.6, soot: 0.15, dent: 0.05 });
      }
    }
    const destroyed = !!d.destroyed;
    if (destroyed) any = true;
    this.destroyed = destroyed;
    const crack = destroyed ? 1 : h < 0.45 ? 0.8 : 0;
    this.dmg.setGlass(crack, destroyed ? 0.42 : 0);
    if (any) this.everDamaged = true;
    else if (this.everDamaged) this.reset(); // fm.reset() restored the airframe
  }

  _anchor(key, out) {
    const p = this._evPos.get(key);
    if (p) return this._toBody(p[0], p[1], p[2], out);
    const a = PART[key].at;
    return out.set(a[0], a[1], a[2]);
  }

  _wingChange(key, prev, s) {
    const P = PART[key];
    const c = this._anchor(key, _b);
    if (s === 'damaged' || (s === 'detached' && prev === 'ok')) {
      const side = key.startsWith('left') ? 1 : key.startsWith('right') ? -1 : 1;
      this.dmg.addSphere(c, { r: key === 'vstab' || key === 'hstab' ? 0.55 : 0.85, scr: 1, soot: 0.12, dent: 0.06,
        push: P.push ? _e.set(P.push[0] * (key === 'hstab' && c.x < 0 ? -1 : 1), P.push[1], P.push[2]) : null });
      void side;
    }
    if (s === 'detached') {
      const parts = this.ac.ext?.parts;
      if (/Outer$/.test(key)) {
        // outer panel still riding on an inner panel that already broke off: it goes with that body
        const inner = parts?.[key.replace('Outer', 'Inner')];
        if (inner?.userData.detached && parts[key]?.parent?.parent === inner) { parts[key].userData.detached = true; return; }
      }
      let mass = P.mass;
      if (/Inner$/.test(key) && !parts?.[key.replace('Inner', 'Outer')]?.userData.detached) mass += PART[key.replace('Inner', 'Outer')].mass;
      this._detach(key, mass);
      if (/Inner$/.test(key)) { const o = parts?.[key.replace('Inner', 'Outer')]; if (o) o.userData.detached = true; }
    }
  }

  _gearChange(key, prev, s) {
    const i = key === 'leftGear' ? 0 : 1;
    if (s === 'damaged') {
      if (key === 'noseGear') { this.gear.nose.x = -0.26; this.gear.nose.z = 0.09; }
      else { this.gear.splay[i] = 0.2; this.gear.toe[i] = (i ? 1 : -1) * 0.12; }
    } else if (s === 'collapsed') {
      const parts = this.ac.ext.parts;
      if (key === 'noseGear') {
        this.gear.nose.x = -1.15; this.gear.nose.z = 0.15;
        this._detach('noseWheel', PART.noseGear.mass, parts.noseWheel);
        this.dmg.addSphere(_b.set(0, -0.58, -1.75), { r: 0.7, scr: 1.2, soot: 0.08, dent: 0.04, below: 1 });
      } else {
        this._detach(key, PART[key].mass);
        this.dmg.addSphere(_b.set(i ? 0.45 : -0.45, -0.58, 0.45), { r: 0.6, scr: 1, soot: 0.06, dent: 0.03, below: 1 });
      }
    }
    void prev;
  }

  _detach(key, mass, node = this.ac.ext?.parts?.[key]) {
    if (!node || node.userData.detached || this.ac.glb) return;
    node.updateWorldMatrix(true, true);
    const ev = this._detVel.get(key === 'noseWheel' ? 'noseGear' : key);
    node.getWorldPosition(_e);
    const vel = new THREE.Vector3();
    if (ev?.vel) vel.set(ev.vel[0], ev.vel[1], ev.vel[2]);
    else this._pointVel(_e, vel);
    // separation kick: outward + up a little, plus tumbling
    const side = /left/.test(key) ? -1 : /right/.test(key) ? 1 : 0;
    _r.set(side * rnd(0.5, 2), rnd(0.5, 2), rnd(-0.5, 1)).applyQuaternion(this.ac.root.quaternion);
    vel.add(_r);
    const fm = this.fm;
    const ang = ev?.w ? new THREE.Vector3(ev.w[0], ev.w[1], ev.w[2]) // event: world angular velocity
      : new THREE.Vector3(fm.w?.[0] || 0, fm.w?.[1] || 0, fm.w?.[2] || 0).applyQuaternion(this.ac.root.quaternion);
    ang.x += rnd(-3, 3); ang.y += rnd(-2, 2); ang.z += rnd(-3, 3);
    const flat = /Wing|stab/.test(key);
    this.debris.spawnPart(node, vel, ang, { mass, cd: flat ? 0.05 : 0.012, float: flat ? 0.7 : 0.25 });
    node.userData.detached = true;
    // burst of bits at the break
    const n = Math.round((flat ? 10 : 5) * Math.max(0.5, this.k));
    for (let j = 0; j < n; j++) {
      const c = j % 3 === 0 ? COL.alu : j % 4 === 1 ? COL.navy : COL.paint;
      this.debris.fragment(_e.x, _e.y, _e.z, vel.x * 0.7 + rnd(-3, 3), vel.y * 0.5 + rnd(0, 4), vel.z * 0.7 + rnd(-3, 3), rnd(0.04, 0.16), c[0], c[1], c[2]);
    }
    const g = this._ground(_e.x, _e.z);
    if (g && _e.y - g.height < 2) this._dustBurst(_e.x, g.height, _e.z, 0.5, g, vel);
  }

  // ---------- events ----------
  _event(e) {
    const t = e.type, s = sev(e), p = e.pos;
    let key = e.part ? ALIAS[e.part] || e.part : null;
    if (key && p) this._evPos.set(key, p);
    if (t === 'partDetached' && key) this._detVel.set(key, e);
    // bursts are rate limited per type (a crash can produce dozens of contact events in one frame)
    const C = this._cool;
    if ((t === 'scrape' || t === 'impact') && s < 0.6 || t === 'splash') {
      if (this.time < C[t]) { if (t !== 'splash' && p) this._bodyScuff(p, t === 'scrape' ? 0.3 * s : s); return; }
      C[t] = this.time + (t === 'impact' ? 0.08 : t === 'splash' ? 0.2 : 0.12);
    }
    if (!p) return;
    const g = this._ground(p[0], p[2]);
    const gy = g ? g.height : p[1];
    const surf = g?.surface || e.surface || 'asphalt';
    const water = g ? g.water : surf === 'water';
    const paved = g ? g.paved : surf === 'asphalt' || surf === 'concrete';
    const vx = e.vel?.[0] || 0, vy = e.vel?.[1] || 0, vz = e.vel?.[2] || 0;
    _v.set(vx, vy, vz);
    switch (t) {
      case 'bounce': break; // leaving the ground again: nothing to show
      case 'touchdown': {
        const k = 1;
        this.tdBoost = Math.max(this.tdBoost, (0.08 + 0.2 * s) * k);
        if (water) { this._splash(p[0], gy, p[2], s * 0.5, _v); break; }
        if (paved) this._tireSmoke(p[0], gy, p[2], (0.35 + s) * k, _v);
        else this._dustBurst(p[0], gy, p[2], (0.2 + 0.5 * s) * k, g, _v);
        break;
      }
      case 'impact': {
        if (water) { this._splash(p[0], gy, p[2], s, _v); break; }
        this._dustBurst(p[0], gy, p[2], s, g, _v);
        if (paved && s > 0.15) this._sparkBurst(p[0], gy, p[2], 0.4 + s, _v);
        if (s > 0.25) this._fragBurst(p[0], p[1], p[2], s, _v, !paved);
        this._bodyScuff(p, s);
        break;
      }
      case 'gearCollapse':
        if (!water) { this._dustBurst(p[0], gy, p[2], 0.4 + 0.4 * s, g, _v); if (paved) this._sparkBurst(p[0], gy, p[2], 0.6, _v); }
        this._fragBurst(p[0], p[1], p[2], 0.25 + 0.3 * s, _v, false);
        break;
      case 'propStrike':
        this.smokeT = Math.max(this.smokeT, 5);
        if (water) { this._splash(p[0], gy, p[2], 0.4 + 0.4 * s, _v); break; }
        if (paved) this._sparkBurst(p[0], gy, p[2], 1 + s, _v);
        this._dustBurst(p[0], gy, p[2], 0.35 + 0.4 * s, g, _v);
        for (let i = 0; i < 4 + 6 * s; i++) {
          const c = i % 2 ? COL.alu : COL.black;
          this.debris.fragment(p[0], p[1] + 0.1, p[2], vx * 0.8 + rnd(-5, 5), rnd(1, 6), vz * 0.8 + rnd(-5, 5), rnd(0.03, 0.08), c[0], c[1], c[2]);
        }
        break;
      case 'partDetached':
        if (!water && p[1] - gy < 1.5) this._dustBurst(p[0], gy, p[2], 0.3 + 0.4 * s, g, _v);
        break;
      case 'scrape':
        if (water) break;
        if (paved) this._sparkBurst(p[0], gy, p[2], 0.25 + 0.5 * s, _v);
        else this._dustBurst(p[0], gy, p[2], 0.15 + 0.3 * s, g, _v);
        this._bodyScuff(p, 0.3 * s);
        break;
      case 'splash':
        this._splash(p[0], gy, p[2], Math.max(0.2, s), _v);
        break;
    }
  }

  _bodyScuff(p, s) {
    const b = this._toBody(p[0], p[1], p[2], _b);
    if (b.lengthSq() > 64) return; // contact far from the airframe (e.g. a detached part)
    // move the sphere centre onto the skin: clamp inside the airframe envelope
    // ground contact points lie below the skin: scratch the downward-facing skin around them
    const below = b.y < 0 ? 1 : 0;
    this.dmg.addSphere(b, { r: 0.35 + 0.6 * s, scr: 0.7 + 0.5 * s, soot: 0.04 + 0.1 * s, dent: s > 0.35 ? 0.02 + 0.07 * s : 0, below });
  }

  // ---------- emitters ----------
  _tireSmoke(x, y, z, amount, v) {
    const P = this.particles, n = Math.round((5 + 14 * amount) * this.k + 2);
    for (let i = 0; i < n; i++) {
      const c = 0.8 + Math.random() * 0.12, a = rnd(0.1, 0.26) * Math.min(1, 0.45 + amount);
      const back = rnd(0, 0.05);
      P.emit(PT.SMOKE, x - v.x * back + rnd(-0.25, 0.25), y + rnd(0.05, 0.25), z - v.z * back + rnd(-0.25, 0.25),
        v.x * rnd(0.03, 0.15) + rnd(-0.9, 0.9), rnd(0.2, 1.0), v.z * rnd(0.03, 0.15) + rnd(-0.9, 0.9),
        rnd(1.8, 4) * (0.7 + amount * 0.5), rnd(0.15, 0.3), rnd(0.7, 1.9) * (0.6 + amount * 0.5), c, c, c * 1.02, a, 1.3, -0.012, y, 1);
    }
  }

  _dustBurst(x, y, z, amount, g, v) {
    const P = this.particles;
    const dirt = !g || g.surface === 'dirt' || g.surface === 'sand';
    const paved = g?.paved;
    const n = Math.round((8 + 50 * amount) * this.k + 2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(0.5, 1) * (2 + 7 * amount);
      let r, gg, b;
      if (paved) { const c = rnd(0.5, 0.62); r = c; gg = c * 0.98; b = c * 0.95; }
      else if (dirt) { r = rnd(0.42, 0.52); gg = r * 0.82; b = r * 0.62; }
      else { r = rnd(0.36, 0.44); gg = r * 0.88; b = r * 0.62; }
      P.emit(PT.DUST, x + rnd(-0.5, 0.5), y + rnd(0.05, 0.4), z + rnd(-0.5, 0.5),
        Math.cos(a) * sp + v.x * 0.3, rnd(0.5, 2.5) * (0.5 + amount), Math.sin(a) * sp + v.z * 0.3,
        rnd(3, 7) * (0.7 + amount), rnd(0.3, 0.6), rnd(1.6, 4) * (0.6 + amount), r, gg, b, rnd(0.18, 0.4) * (0.75 + 0.6 * Math.min(1, amount)) * (paved ? 0.6 : 1), 1.4, 0.05, y, 1);
    }
    // clods / grass bits on soft ground
    if (!paved && !g?.water && amount > 0.3) {
      const c = dirt ? COL.dirt : COL.turf, m = Math.round(amount * 10 * Math.max(0.5, this.k));
      for (let i = 0; i < m; i++) this.debris.fragment(x, y + 0.2, z, v.x * 0.4 + rnd(-4, 4), rnd(2, 6), v.z * 0.4 + rnd(-4, 4), rnd(0.05, 0.14), c[0], c[1], c[2]);
    }
  }

  _sparkBurst(x, y, z, amount, v) {
    const P = this.particles, n = Math.round((15 + 40 * amount) * Math.max(0.4, this.k));
    for (let i = 0; i < n; i++) this._spark(x, y, z, v, 1);
  }

  _spark(x, y, z, v, k) {
    const h = Math.random();
    // white-yellow hot -> orange; HDR so the bloom pass picks them up
    k *= this.sparkGain;
    const r = 9 * k, g = (3.2 + 3.5 * h) * k, b = (0.6 + 1.6 * h * h) * k;
    const sp = rnd(0.5, 1.1);
    this.particles.emit(PT.SPARK, x + rnd(-0.15, 0.15), y + 0.03, z + rnd(-0.15, 0.15),
      v.x * sp + rnd(-3, 3), rnd(0.5, 4.5), v.z * sp + rnd(-3, 3),
      rnd(0.25, 0.8), rnd(0.014, 0.028), 0.006, r, g, b, 1, 0.9, 1, y + 0.01, 0);
  }

  _fragBurst(x, y, z, s, v, soft) {
    const n = Math.round((4 + 26 * s) * Math.max(0.4, this.k));
    for (let i = 0; i < n; i++) {
      const pick = Math.random();
      const c = pick < 0.5 ? COL.paint : pick < 0.65 ? COL.navy : pick < 0.75 ? COL.red : pick < 0.88 ? COL.alu : COL.glass;
      this.debris.fragment(x + rnd(-0.4, 0.4), y + rnd(0, 0.5), z + rnd(-0.4, 0.4), v.x * rnd(0.3, 0.9) + rnd(-5, 5) * s, rnd(1, 7) * s + 1, v.z * rnd(0.3, 0.9) + rnd(-5, 5) * s,
        rnd(0.04, 0.22), c[0], c[1], c[2]);
    }
    void soft;
  }

  _splash(x, y, z, s, v) {
    const P = this.particles, n = Math.round((60 + 260 * s) * this.k + 4);
    const spd = Math.hypot(v.x, v.z), fx = spd > 0.5 ? v.x / spd : 0, fz = spd > 0.5 ? v.z / spd : 0;
    for (let i = 0; i < n; i++) {
      // crown of spray thrown up and outward (biased forward with the impact velocity), falls back fast
      const a = Math.random() * Math.PI * 2, out = rnd(1, 5) * (0.5 + s);
      const fwd = rnd(0.15, 0.6) * spd;
      const c = rnd(0.82, 0.95);
      const drop = i % 3 !== 0;
      P.emit(drop ? PT.DROPS : PT.WATER, x + rnd(-0.8, 0.8), y + 0.05, z + rnd(-0.8, 0.8),
        Math.cos(a) * out + fx * fwd, rnd(2, 7) * (0.5 + 0.6 * s), Math.sin(a) * out + fz * fwd,
        drop ? rnd(0.8, 1.7) : rnd(0.9, 2.0), drop ? rnd(0.012, 0.025) : rnd(0.08, 0.2), drop ? rnd(0.02, 0.04) : rnd(0.4, 1.1) * (0.6 + s),
        c, c * 1.02, c * 1.05, drop ? rnd(0.35, 0.7) : rnd(0.12, 0.3), 0.4, 1, y - 0.1, 0.2);
    }
    // lingering mist
    const m = Math.round((2 + 6 * s) * this.k + 1);
    for (let i = 0; i < m; i++) {
      P.emit(PT.WATER, x + rnd(-2, 2), y + rnd(0.5, 2), z + rnd(-2, 2), fx * spd * 0.3 + rnd(-1, 1), rnd(0, 1.2), fz * spd * 0.3 + rnd(-1, 1),
        rnd(2.5, 5), rnd(1, 2), rnd(3, 5.5) * (0.6 + s), 0.92, 0.95, 1, rnd(0.04, 0.09), 1.2, -0.005, y, 1);
    }
  }

  _debrisHit(p, speed, surface, g) {
    if (g?.water) return;
    _v.set(0, 0, 0);
    const s = Math.min(1, speed / 10);
    this._dustBurst(p.x, g ? g.height : p.y, p.z, 0.15 + 0.3 * s, g, _v);
    if (g?.paved && speed > 4) this._sparkBurst(p.x, g.height, p.z, 0.2 * s, _v);
  }

  // ---------- continuous contacts ----------
  _contacts(list, dt) {
    const fm = this.fm, P = this.particles;
    const n = Math.min(list.length, 14);
    const vx = fm.vel?.[0] || 0, vz = fm.vel?.[2] || 0, spd = Math.hypot(vx, vz);
    _v.set(vx, fm.vel?.[1] || 0, vz);
    for (let i = 0; i < n; i++) {
      const c = list[i];
      if (!c || !c.pos) continue;
      const x = c.pos[0], y = c.pos[1], z = c.pos[2], slip = Math.abs(c.slip || 0);
      const surf = c.surface || 'asphalt';
      const water = c.kind === 'water' || surf === 'water';
      const paved = surf === 'asphalt' || surf === 'concrete' || surf === 'paved';
      let rate = 0;
      if (water) {
        // spray from hull / gear in the water
        rate = Math.min(90, spd * 4) * this.k;
        this.acc[i] += rate * dt;
        while (this.acc[i] >= 1) {
          this.acc[i] -= 1;
          const side = Math.random() < 0.5 ? -1 : 1;
          _r.set(side * rnd(1, 3), 0, 0).applyQuaternion(this.ac.root.quaternion);
          const cc = rnd(0.85, 0.95);
          const drop = Math.random() < 0.85;
          P.emit(drop ? PT.DROPS : PT.WATER, x, y + 0.05, z, vx * rnd(0.3, 0.7) + _r.x, rnd(1, 4) * Math.min(1.5, spd / 12), vz * rnd(0.3, 0.7) + _r.z,
            rnd(0.6, 1.4), drop ? 0.015 : rnd(0.08, 0.18), drop ? 0.03 : rnd(0.4, 1.0), cc, cc, cc * 1.04, drop ? rnd(0.35, 0.65) : rnd(0.12, 0.25), 0.6, 1, y - 0.1, 0.2);
        }
        continue;
      }
      if (c.kind === 'tire') {
        const boost = this.tdBoost > 0;
        const sk = Math.max(0, (slip - 2.5) / 14);
        if (paved) {
          rate = (sk > 0 ? 4 + 28 * Math.min(1, sk) : 0) * this.k;
          if (boost) rate = Math.max(rate, 24 * this.k);
          this.acc[i] += rate * dt;
          while (this.acc[i] >= 1) {
            this.acc[i] -= 1;
            const cc = rnd(0.78, 0.9);
            P.emit(PT.SMOKE, x + rnd(-0.1, 0.1), y + 0.1, z + rnd(-0.1, 0.1), vx * rnd(0.05, 0.2) + rnd(-0.6, 0.6), rnd(0.2, 0.9), vz * rnd(0.05, 0.2) + rnd(-0.6, 0.6),
              rnd(1.5, 3.2), rnd(0.15, 0.3), rnd(0.7, 1.7), cc, cc, cc, rnd(0.1, 0.24), 1.3, -0.01, y, 1);
          }
          if (sk > 0 || boost) this._mark(x, y, z, 'tire', 0.17, Math.min(0.95, 0.4 + sk * 1.5 + (boost ? 0.5 : 0)), 0.025, 0.025, 0.025);
        } else {
          // soft ground: rolling throws a little dust, skidding a lot
          rate = (spd > 6 ? Math.min(12, spd * 0.4) : 0) + (sk > 0 ? 25 * Math.min(1, sk) : 0);
          rate *= this.k * (surf === 'dirt' || surf === 'sand' ? 1.6 : 0.6);
          this.acc[i] += rate * dt;
          while (this.acc[i] >= 1) { this.acc[i] -= 1; this._dustPuff(x, y, z, surf, 0.6); }
          if (sk > 0.15) this._mark(x, y, z, 'tire', 0.18, Math.min(0.45, 0.15 + sk * 0.5), 0.1, 0.11, 0.05);
        }
      } else if (c.kind === 'metal') {
        if (slip < 0.4) continue;
        if (paved) {
          rate = Math.min(260, 10 + slip * 14) * Math.max(0.4, this.k);
          this.acc[i] += rate * dt;
          _e.copy(_v);
          if (spd > 0.1) _e.multiplyScalar(Math.min(1, slip / spd));
          while (this.acc[i] >= 1) { this.acc[i] -= 1; this._spark(x, y, z, _e, 1); }
          // a little grey grinding dust
          this.acc[i + 16] += Math.min(20, slip * 1.2) * this.k * dt;
          while (this.acc[i + 16] >= 1) { this.acc[i + 16] -= 1; this._dustPuff(x, y, z, surf, 0.4); }
          this._mark(x, y, z, 'metal', 0.14, 0.45, 0.5, 0.5, 0.48);
        } else {
          rate = Math.min(60, 4 + slip * 3) * this.k * 1.5;
          this.acc[i] += rate * dt;
          while (this.acc[i] >= 1) { this.acc[i] -= 1; this._dustPuff(x, y, z, surf, 1); }
          if (Math.random() < dt * slip * 0.6) {
            const cc = surf === 'grass' ? COL.turf : COL.dirt;
            this.debris.fragment(x, y + 0.1, z, vx * 0.5 + rnd(-2, 2), rnd(1, 4), vz * 0.5 + rnd(-2, 2), rnd(0.05, 0.12), cc[0], cc[1], cc[2]);
          }
          this._mark(x, y, z, 'gouge', 0.4, 0.85, 0.17, 0.12, 0.07);
        }
      }
    }
  }

  _dustPuff(x, y, z, surf, k) {
    const paved = surf === 'asphalt' || surf === 'concrete';
    let r, g, b;
    if (paved) { r = g = b = rnd(0.52, 0.62); }
    else if (surf === 'dirt' || surf === 'sand') { r = rnd(0.44, 0.54); g = r * 0.82; b = r * 0.62; }
    else { r = rnd(0.36, 0.44); g = r * 0.88; b = r * 0.62; }
    const v = this.fm.vel || ZERO3;
    this.particles.emit(PT.DUST, x + rnd(-0.2, 0.2), y + 0.1, z + rnd(-0.2, 0.2), v[0] * rnd(0.1, 0.4) + rnd(-1, 1), rnd(0.3, 1.6), v[2] * rnd(0.1, 0.4) + rnd(-1, 1),
      rnd(2.5, 5) * k, rnd(0.25, 0.5), rnd(1.3, 2.8) * k, r, g, b, rnd(0.15, 0.32) * (paved ? 0.5 : 1), 1.3, 0.04, y, 1);
  }

  // ---------- skid marks ----------
  _mark(x, y, z, kind, width, alpha, r, g, b) {
    const now = this.time;
    // match the contact to the track whose last *seen* point is within one frame of travel
    const v = this.fm.vel || ZERO3, reach = 0.3 + Math.hypot(v[0], v[2]) * 0.05;
    let tr = null, best = reach * reach;
    for (const t of this.tracks) {
      if (!t.on || t.kind !== kind || now - t.t > 0.25) continue;
      const d = (t.cx - x) ** 2 + (t.cz - z) ** 2;
      if (d < best) { best = d; tr = t; }
    }
    const gnd = this._ground(x, z);
    const gy = (gnd ? gnd.height : y) + 0.025;
    if (!tr) {
      tr = this.tracks.find((t) => !t.on || now - t.t > 0.25) || this.tracks[0];
      tr.on = true; tr.kind = kind; tr.x = x; tr.z = z; tr.t = now; tr.v = Math.random() * 4; tr.a = 0; tr.ly = tr.ry = gy;
      tr.lx = tr.rx = x; tr.lz = tr.rz = z; tr.fresh = true; tr.cx = x; tr.cz = z;
      return;
    }
    tr.t = now; tr.cx = x; tr.cz = z;
    const dx = x - tr.x, dz = z - tr.z, L = Math.hypot(dx, dz);
    if (L < 0.4) return;
    const px = -dz / L * width * 0.5, pz = dx / L * width * 0.5;
    if (tr.fresh) { tr.lx = tr.x - px; tr.lz = tr.z - pz; tr.rx = tr.x + px; tr.rz = tr.z + pz; tr.fresh = false; }
    const v1 = tr.v + L / (width * 6);
    const a1 = alpha * (0.85 + 0.3 * Math.random());
    this.marks.quad(tr.lx, tr.ly, tr.lz, tr.rx, tr.ry, tr.rz, x - px, gy, z - pz, x + px, gy, z + pz, r, g, b, tr.a || a1 * 0.3, a1, tr.v, v1);
    tr.lx = x - px; tr.lz = z - pz; tr.rx = x + px; tr.rz = z + pz; tr.ly = tr.ry = gy;
    tr.x = x; tr.z = z; tr.v = v1 % 64; tr.a = a1;
  }

  // ---------- engine smoke / fire ----------
  _engine(dt) {
    const st = this.state, P = this.particles, root = this.ac.root;
    const fire = st.engine === 'fire';
    const seized = st.engine === 'seized';
    if (this.smokeT > 0) this.smokeT -= dt;
    let smokeRate = 0, dark = 0.35;
    if (this.smokeT > 0) smokeRate = 4 + 18 * Math.min(1, this.smokeT / 10);
    if (seized) smokeRate = Math.max(smokeRate, 3);
    if (fire) { smokeRate = 30; dark = 0.05; }
    const v = this.fm.vel || ZERO3;
    if (smokeRate > 0 || fire) {
      // drowned engine: no smoke / fire
      this._toWorld(0, -0.3, -1.6, _e);
      const g = this._ground(_e.x, _e.z);
      if (g?.water && _e.y < g.height + 0.1) { smokeRate = 0; if (this.fireLight) this.fireLight.intensity = 0; return; }
    }
    if (smokeRate > 0) {
      this.acc[31] += smokeRate * this.k * dt;
      while (this.acc[31] >= 1) {
        this.acc[31] -= 1;
        const fromFire = fire && Math.random() < 0.7;
        this._toWorld(fromFire ? rnd(-0.3, 0.3) : rnd(-0.1, 0.25), fromFire ? rnd(0.2, 0.5) : -0.6, fromFire ? rnd(-1.9, -1.3) : rnd(-1.4, -1.2), _e);
        const c = fire ? rnd(0.03, 0.08) : dark * rnd(0.7, 1.15);
        const life = fire ? rnd(6, 10) : rnd(4, 7);
        P.emit(PT.SMOKE, _e.x, _e.y, _e.z, v[0] * 0.4 + rnd(-0.4, 0.4), v[1] * 0.4 + rnd(0.2, 1.2), v[2] * 0.4 + rnd(-0.4, 0.4),
          life, rnd(0.25, 0.5), fire ? rnd(4, 9) : rnd(1.6, 3.4), c, c, c, fire ? rnd(0.3, 0.55) : rnd(0.2, 0.38), 0.9, fire ? -rnd(0.2, 0.4) : -0.03, -1e6, 1);
      }
    }
    if (fire) {
      // the airframe chars progressively while it burns
      this.fireT += dt;
      if (this.fireT > 1.5) {
        this.fireT = 0;
        this.dmg.addSphere(_b.set(rnd(-0.4, 0.4), rnd(-0.2, 0.8), rnd(-1.6, 0.6)), { r: 0.9, scr: 0, soot: 0.35 });
      }
      this.acc[30] += 190 * Math.max(0.5, this.k) * dt;
      while (this.acc[30] >= 1) {
        this.acc[30] -= 1;
        // flames lick out of the cowling and wing roots, rise and stream with the wind / motion
        const root = Math.random() < 0.2;
        if (root) this._toWorld(rnd(-0.9, 0.9), rnd(0.7, 1.0), rnd(-0.4, 0.4), _e);
        else this._toWorld(rnd(-0.5, 0.5), rnd(-0.55, 0.4), rnd(-2.0, -1.0), _e);
        P.emit(PT.FIRE, _e.x, _e.y, _e.z, v[0] * 0.5 + rnd(-0.6, 0.6), v[1] * 0.5 + rnd(1.0, 3.0), v[2] * 0.5 + rnd(-0.6, 0.6),
          rnd(0.35, 0.85), rnd(0.2, 0.4), rnd(0.6, 1.4), 1, 1, 1, rnd(0.3, 0.65), 1.5, -0.45, -1e6, 1);
      }
    }
    if (this.fireLight) {
      this.fireLight.intensity = fire ? (this.world?.isNight ? 1 : 0.5) * (14 + 7 * Math.sin(this.time * 23) * Math.sin(this.time * 7.3) + 4 * Math.random()) : 0;
    }
    void root;
  }
}

const _UP = new THREE.Vector3(0, 1, 0);
const ZERO3 = [0, 0, 0];
