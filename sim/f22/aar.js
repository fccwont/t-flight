// Air-to-air refuelling game (hose and drogue; a game, not a procedure trainer).
//  - mode 'receiver' (player flies the F-22): a computer-flown A400M tanker flies a racetrack at FL150 / 140 m/s TAS
//    with both wing hoses trailed. Fly the refuelling probe (made up for the game, right side of the nose) into a
//    basket: closing slower than 3 m/s connects, faster bounces the basket away. While connected fuel flows
//    (~1000 kg/min) as long as the probe stays inside the hose's travel; pull back to disconnect.
//  - mode 'tanker' (player flies the A400M): trail the hoses (Shift+M) and hold the aircraft steady; computer-flown
//    F-22s join from behind, stabilise behind a basket, plug in, take their fuel and leave. Rough flying (bank,
//    load factor, speed) makes them back out.
// The tanker / receivers are kinematic (they follow paths and offsets, no flight model). Overlay drawn on the combat
// canvas (guidance numbers, basket markers, fuel).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { restHidden } from '../world/gfx.js';
import { A400Aircraft } from './a400aircraft.js';
import { MODEL as F22M, PROBE, probeMesh } from './aircraft.js';

const KT = 1.94384, DEG = Math.PI / 180, G = 9.81;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const FLOW = 17; // kg/s through a hose
const CONTACT_R = 0.6; // m, probe tip to coupling
const MAX_CLOSE = 3.5; // m/s closure for a clean contact
const ENVELOPE = 5.0; // m the hose reel lets the drogue move from its trailing point
// tanker collision shapes (A400M body frame: x right, y up, z aft): fuselage, wing, propeller discs, fin, tailplane
const TANKER_BOXES = [
  [[-2.9, -2.6, -17.0], [2.9, 3.3, 22.5]], [[-21.3, 0.9, -4.6], [21.3, 3.4, 5.2]],
  [[-15.4, -1.7, -6.3], [-4.1, 3.8, -3.2]], [[4.1, -1.7, -6.3], [15.4, 3.8, -3.2]],
  [[-0.5, 3.0, 12.0], [0.5, 11.2, 27.0]], [[-9.5, 9.5, 19.0], [9.5, 10.5, 28.3]],
];
// receiver (F-22 body frame) points tested against them: nose, canopy, tail, wing tips, fin tips, probe tip
const F22_PTS = [[0, 0, -10.5], [0, 1.1, -6], [0, 0.4, 8.5], [-6.7, 0, 2], [6.7, 0, 2], [-2.5, 2.8, 5.5], [2.5, 2.8, 5.5], PROBE.tip];
const TRACK = { alt: 4572, V: 140, L: 26000, bank: 25 };
const NAMES = ['Raptor 1', 'Raptor 2', 'Raptor 3', 'Raptor 4', 'Raptor 5', 'Raptor 6'];

const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class Refuel {
  constructor({ scene, world, renderer, fm, ac, eng, sound, quality, mode }) {
    Object.assign(this, { scene, world, renderer, fm, ac, eng, sound, quality, mode });
    this.active = false;
    this.ready = false;
    this.msg = [];
    this.t = 0;
    this.given = 0; this.served = 0; this.received = 0;
    this.v = new THREE.Vector3(); this.v2 = new THREE.Vector3(); this.v3 = new THREE.Vector3();
    // the tanker's kinematic state exists before its model has loaded
    if (mode === 'receiver') this.tfm = { pos: [0, TRACK.alt, 0], q: [0, 0, 0, 1], vel: [0, 0, 0], surf: { elevator: 0, aileron: 0, rudder: 0 }, damage: {}, spec: window.FS.A400, engineRunning: true };
  }

  // load the other aircraft in the background (the page works without it until it is there)
  async load() {
    if (this.mode === 'receiver') {
      const tk = new A400Aircraft({ scene: this.scene, renderer: this.renderer, world: this.world, fm: this.tfm, quality: this.quality, ai: true });
      await tk.load();
      tk.root.visible = true; restHidden(tk.root);
      tk.setCargo(0);
      this.tanker = tk; // only once it is complete (update() uses it)
    } else {
      this.tpl = await loadF22Static(this.world);
    }
    this.ready = true;
  }

  // ---------- receiver mode: the tanker's racetrack ----------
  // racetrack (right turns) with leg heading h; centre C (world, y = altitude), leg length L
  _trackSetup(h, C = new THREE.Vector3(-4000, TRACK.alt, 2000), L = TRACK.L, bank = TRACK.bank) {
    const R = (TRACK.V * TRACK.V) / (G * Math.tan(bank * DEG));
    const hr = h * DEG, dir = new THREE.Vector3(Math.sin(hr), 0, -Math.cos(hr)), right = new THREE.Vector3(Math.cos(hr), 0, Math.sin(hr));
    this.trk = { h, R, dir, right, C, L, bank, A: C.clone().addScaledVector(dir, -L / 2).addScaledVector(right, -R), P: 2 * L + 2 * Math.PI * R };
  }
  _trackAt(u) {
    const { h, R, dir, right, C, A, P, L, bank: tb } = this.trk;
    u = ((u % P) + P) % P;
    const p = new THREE.Vector3();
    let hdg, bank = 0;
    if (u < L) { p.copy(A).addScaledVector(dir, u); hdg = h; }
    else if (u < L + Math.PI * R) {
      const f = (u - L) / R, O = C.clone().addScaledVector(dir, L / 2);
      p.copy(O).addScaledVector(right, -R * Math.cos(f)).addScaledVector(dir, R * Math.sin(f)); hdg = h + f / DEG; bank = tb;
    } else if (u < 2 * L + Math.PI * R) { p.copy(A).addScaledVector(right, 2 * R).addScaledVector(dir, L - (u - L - Math.PI * R)); hdg = h + 180; }
    else {
      const f = (u - 2 * L - Math.PI * R) / R, O = C.clone().addScaledVector(dir, -L / 2);
      p.copy(O).addScaledVector(right, R * Math.cos(f)).addScaledVector(dir, -R * Math.sin(f)); hdg = h + 180 + f / DEG; bank = tb;
    }
    return { p, hdg: ((hdg % 360) + 360) % 360, bank };
  }

  // called by startFlight: activates the game for this start, returns the player's start for 'receiver'
  start(start) {
    this.active = (this.mode === 'receiver' && start === 'aar') || (this.mode === 'tanker' && start === 'tanker');
    this.conn = -1; this.cool = 0; this.given = 0; this.served = 0; this.received = 0; this.msg = [];
    this.recv?.forEach((r) => this.scene.remove(r.obj));
    this.recv = []; this.spawnT = 6; this.nextName = 0;
    this.hose = this.mode === 'tanker' ? false : true;
    this.ap = null;
    if (this.mode !== 'receiver') return null;
    if (!this.active) { this._park(); return null; }
    if (this.place) this._trackSetup(70, new THREE.Vector3(this.place.x, TRACK.alt, this.place.z)); // Türkiye: over the chosen base
    else this._trackSetup(70);
    this.u = 3000; this.drift = new THREE.Vector3(); this.bank = 0;
    this.tk = { phase: 'track', pos: new THREE.Vector3(), hdg: 70, V: TRACK.V, gamma: 0, bank: 0, gear: 0, flap: 0, n2: 92 };
    const s = this._trackAt(this.u), hr = s.hdg * DEG;
    const fwd = new THREE.Vector3(Math.sin(hr), 0, -Math.cos(hr));
    return { pos: s.p.clone().addScaledVector(fwd, -650).add(new THREE.Vector3(0, -35, 0)).toArray(), hdg: s.hdg, tas: TRACK.V };
  }

  // ---------- the tanker's own flight (receiver mode): parked at Gannet Island AB, called -> engines, taxi, take-off,
  // climb and fly to the meeting point, racetrack with the hoses out; sent home -> approach, landing, taxi back ----------
  _home() {
    const w = this.world, a = (w.airports || []).find((x) => x.id === 'XMIL') || w.airports[0];
    const rw = a.runways[0], h = rw.heading * DEG;
    const dir = new THREE.Vector3(Math.sin(h), 0, -Math.cos(h)), right = new THREE.Vector3(Math.cos(h), 0, Math.sin(h));
    const toW = (u, v) => { const [x, z] = a._toW(u, v); return new THREE.Vector3(x, 0, z); };
    const thr = new THREE.Vector3(rw.cx, 0, rw.cz).addScaledVector(dir, -rw.length / 2);
    return { a, rw, H: rw.heading, dir, right, toW, thr, conn: [-700, 0, 700, 1450] };
  }
  _gy(x, z) { return Math.max(0, this.world.groundAt?.(x, z)?.height ?? 0) + window.FS.A400.restHeight; }
  // Türkiye world: no tanker base with a surveyed taxi route; the tanker waits on a holding pattern out of sight and
  // joins from there (this.place = the chosen air base)
  get remote() { return !!this.world.isEarth; }
  _park() {
    if (this.remote) {
      this.tk = { phase: 'parked', pos: new THREE.Vector3(this.place?.x || 0, -500, this.place?.z || 0), hdg: 0, V: 0, gamma: 0, bank: 0, gear: 0, flap: 0, n2: 0, path: null };
      this.active = false; this.conn = -1; this.ap = null;
      return;
    }
    const hm = this._home(), p = hm.toW(0, 330);
    this.tk = { phase: 'parked', pos: p.setY(this._gy(p.x, p.z)), hdg: ((hm.H - 90) + 360) % 360, V: 0, gamma: 0, bank: 0, gear: 1, flap: 0, n2: 0, path: null };
    this.active = false; this.conn = -1; this.ap = null;
  }
  get shown() { return this.mode === 'receiver' ? !!this.tk && this.tk.phase !== 'parked' : this.active; }
  get airborne() { return this.tk && ['climb', 'join', 'track', 'rtb', 'approach', 'final'].includes(this.tk.phase); }

  // Shift+T (F-22): call the tanker / send it home
  call() {
    if (this.mode !== 'receiver') return '';
    const fm = this.fm, tk = this.tk || (this._park(), this.tk);
    if (['track', 'join', 'climb'].includes(tk.phase)) {
      tk.phase = 'rtb'; this.active = false; this.conn = -1; this.ap = null; tk.pending = null;
      if (this.remote) return '<b>Tanker ayrılıyor</b><small>Hortumlar toplanıyor · bekleme hattına dönüyor</small>';
      return '<b>Tanker üsse dönüyor</b><small>Hortumlar toplanıyor · Gannet Island Air Base\'e iniş yapacak</small>';
    }
    if (fm.onGround || fm.crashed) return 'Tankeri havadayken çağır';
    // meeting point: 4 km ahead on your heading, at your altitude
    const v = fm.vel, hdg = ((Math.atan2(v[0], -v[2]) / DEG) + 360) % 360, hr = hdg * DEG;
    const alt = clamp(fm.pos[1], 1500, 9000);
    const anchor = new THREE.Vector3(fm.pos[0] + Math.sin(hr) * 4000, alt, fm.pos[2] - Math.cos(hr) * 4000);
    const dist = Math.hypot(anchor.x - tk.pos.x, anchor.z - tk.pos.z) / 1000;
    tk.anchor = anchor;
    if (this.remote) {
      if (tk.phase === 'parked') { // appears 12 km further out, to the right of the meeting point
        const a = hr + 60 * DEG;
        tk.pos.set(anchor.x + Math.sin(a) * 12000, alt + 300, anchor.z - Math.cos(a) * 12000);
        tk.hdg = (hdg + 240) % 360; tk.V = 160; tk.gear = tk.flap = tk.bank = tk.gamma = 0; tk.n2 = 92;
      }
      tk.phase = 'join';
      return '<b>Tanker çağrıldı</b><small>A400M bekleme hattından geliyor: 16 km uzakta, buluşma noktası 4 km önünde</small>';
    }
    if (tk.phase === 'parked') { tk.phase = 'start'; return `<b>Tanker çağrıldı</b><small>A400M Gannet Island Air Base'de motorlarını çalıştırıyor: taksi, kalkış, sonra ${Math.round(dist)} km uçup buluşma noktasına gelecek (HUD/ekranda TANKER)</small>`; }
    if (['rtb', 'approach', 'final'].includes(tk.phase)) { tk.phase = 'join'; tk.flap = 0; return `<b>Tanker geri döndü</b><small>Buluşma noktasına ${Math.round(dist)} km</small>`; }
    tk.pending = true;
    return 'Tanker yerde manevra yapıyor — park edince kendiliğinden tekrar kalkacak';
  }

  // fly toward a point / altitude / speed (bank-limited turns, climb / descent limits)
  _fly(dt, tx, tz, altT, Vt, maxBank = 25, hdgOverride = null) {
    const tk = this.tk;
    const want = hdgOverride ?? ((Math.atan2(tx - tk.pos.x, -(tz - tk.pos.z)) / DEG) + 360) % 360;
    const err = ((want - tk.hdg + 540) % 360) - 180;
    const bankDes = clamp(err * 1.2, -maxBank, maxBank);
    tk.bank += clamp(bankDes - tk.bank, -8 * dt, 8 * dt);
    tk.hdg = (tk.hdg + (G * Math.tan(tk.bank * DEG)) / Math.max(tk.V, 30) / DEG * dt + 360) % 360;
    const vs = clamp((altT - tk.pos.y) * 0.08, -12, 15); // A400M: ~3 000 ft/min climb
    tk.gamma = Math.asin(clamp(vs / Math.max(tk.V, 30), -0.2, 0.2));
    tk.V += clamp(Vt - tk.V, -1.5 * dt, 1.5 * dt);
    this._move(dt);
  }
  _move(dt) {
    const tk = this.tk, h = tk.hdg * DEG, c = Math.cos(tk.gamma);
    tk.pos.x += Math.sin(h) * c * tk.V * dt; tk.pos.y += Math.sin(tk.gamma) * tk.V * dt; tk.pos.z -= Math.cos(h) * c * tk.V * dt;
  }
  _taxi(dt) {
    const tk = this.tk, P = tk.path[tk.pi];
    const dx = P.x - tk.pos.x, dz = P.z - tk.pos.z, d = Math.hypot(dx, dz);
    if (d < 1.5) { tk.pi++; return tk.pi >= tk.path.length; }
    const want = ((Math.atan2(dx, -dz) / DEG) + 360) % 360, err = ((want - tk.hdg + 540) % 360) - 180;
    tk.hdg = (tk.hdg + clamp(err, -35 * dt, 35 * dt) + 360) % 360;
    const Vt = Math.abs(err) > 25 || d < 30 ? 5 : 16;
    tk.V += clamp(Vt - tk.V, -3 * dt, 2 * dt);
    const step = Math.min(d, tk.V * dt);
    tk.pos.x += (dx / d) * step; tk.pos.z += (dz / d) * step; tk.pos.y = this._gy(tk.pos.x, tk.pos.z);
    tk.bank = 0; tk.gamma = 0;
    return false;
  }

  _tankerFly(dt, ctx) {
    const tk = this.tk, hm = this.remote ? null : this._home();
    if (!tk) return;
    const agl = () => tk.pos.y - this._gy(tk.pos.x, tk.pos.z);
    tk.onGround = !['climb', 'join', 'track', 'rtb', 'approach', 'final'].includes(tk.phase);
    switch (tk.phase) {
      case 'parked':
        tk.n2 = Math.max(0, tk.n2 - 4 * dt); tk.V = 0;
        if (tk.pending && tk.anchor) { tk.pending = null; tk.phase = 'start'; }
        break;
      case 'start': // engines 1-4 (props spin up)
        tk.n2 = Math.min(72, tk.n2 + 4 * dt);
        if (tk.n2 >= 72) { tk.phase = 'taxiOut'; tk.path = [hm.toW(0, 180), hm.toW(-1450, 180), hm.toW(-1450, 22), hm.toW(-1470, 0), hm.toW(-1440, 0)]; tk.pi = 0; this._say('Tanker taksi yapıyor', 2); }
        break;
      case 'taxiOut':
        if (this._taxi(dt)) { tk.phase = 'roll'; tk.hdg = hm.H; this._say('Tanker kalkışa başladı', 2); }
        break;
      case 'roll': // take-off run, rotate at ~120 kt
        tk.n2 = Math.min(98, tk.n2 + 10 * dt);
        tk.hdg = hm.H; tk.V += 2.1 * dt; this._move(dt); tk.pos.y = this._gy(tk.pos.x, tk.pos.z);
        tk.flap = 0.5;
        if (tk.V >= 62) { tk.phase = 'climb'; tk.gamma = 0; }
        break;
      case 'climb': {
        const a = agl(), A = tk.anchor;
        if (a > 60) tk.gear = Math.max(0, tk.gear - dt / 8);
        if (a > 250) tk.flap = Math.max(0, tk.flap - dt / 10);
        this._fly(dt, A.x, A.z, A.y, 130, 20, a < 300 ? hm.H : null);
        if (a > 600) tk.phase = 'join';
        break;
      }
      case 'join': {
        const A = tk.anchor;
        tk.gear = Math.max(0, tk.gear - dt / 8); tk.flap = Math.max(0, tk.flap - dt / 10);
        this._fly(dt, A.x, A.z, A.y, 160, 25);
        if (Math.hypot(A.x - tk.pos.x, A.z - tk.pos.z) < 1800 && Math.abs(A.y - tk.pos.y) < 250) {
          // on station: racetrack from here (long legs, gentle 12 deg turns), hoses out
          const L = 40000, bank = 12, R = (TRACK.V * TRACK.V) / (G * Math.tan(bank * DEG)), hr = tk.hdg * DEG;
          const dir = new THREE.Vector3(Math.sin(hr), 0, -Math.cos(hr)), right = new THREE.Vector3(Math.cos(hr), 0, Math.sin(hr));
          this._trackSetup(tk.hdg, tk.pos.clone().addScaledVector(dir, L / 2).addScaledVector(right, R), L, bank);
          this.u = 0; this.drift = new THREE.Vector3(); this.bank = tk.bank;
          tk.phase = 'track'; this.active = true; this.conn = -1; this.received = 0; this.fullSaid = false;
          this._say('<b>Tanker ikmal rotasında</b><small>Hortumlar açılıyor · Shift+A otomatik ikmal</small>', 5);
        }
        break;
      }
      case 'track':
        this._tankerPose(dt, ctx.wind);
        tk.pos.fromArray(this.tfm.pos); tk.V = TRACK.V; tk.gamma = 0; tk.bank = this.bank;
        tk.hdg = ((Math.atan2(this.tfm.vel[0], -this.tfm.vel[2]) / DEG) + 360) % 360;
        return; // pose already written
      case 'rtb': if (this.remote) { // flies away from the player, gone after 30 km
        const P = this.fm.pos, dx = tk.pos.x - P[0], dz = tk.pos.z - P[2], l = Math.hypot(dx, dz) || 1;
        this._fly(dt, tk.pos.x + (dx / l) * 20000, tk.pos.z + (dz / l) * 20000, tk.pos.y, 170, 25);
        if (l > 30000) this._park();
        break;
      } else { // to an initial point 22 km out on the extended centreline (descending, holds there until low enough)
        const ip = hm.thr.clone().addScaledVector(hm.dir, -22000), gy = this._gy(hm.thr.x, hm.thr.z), alt = gy + 22300 * Math.tan(3 * DEG) + 150;
        this._fly(dt, ip.x, ip.z, alt, 150, 25);
        if (Math.hypot(ip.x - tk.pos.x, ip.z - tk.pos.z) < 1500 && tk.pos.y - alt < 200) { tk.phase = 'approach'; this._say('Tanker yaklaşmada', 2); }
        break;
      }
      case 'approach': { // inbound along the centreline to the final gate 11 km out, slowing down, flaps
        const gate = hm.thr.clone().addScaledVector(hm.dir, -11000), gy = this._gy(hm.thr.x, hm.thr.z);
        tk.flap = Math.min(0.5, tk.flap + dt / 10);
        this._fly(dt, gate.x, gate.z, gy + 11300 * Math.tan(3 * DEG), 95, 20);
        if (tk.pos.clone().sub(hm.thr).dot(hm.dir) > -11200) { tk.phase = 'final'; this._say('Tanker son yaklaşmada — takım aşağı', 2.5); }
        break;
      }
      case 'final': { // ILS-like: localizer on the centreline, 3 deg glide to a point 300 m past the threshold, flare
        const rel = tk.pos.clone().sub(hm.thr), along = rel.dot(hm.dir), cross = rel.dot(hm.right);
        const aim = 300 - along; // m to the aim point
        const gy = this._gy(tk.pos.x, tk.pos.z), yT = this._gy(hm.thr.x, hm.thr.z) + Math.max(0, aim) * Math.tan(3 * DEG);
        tk.gear = Math.min(1, tk.gear + dt / 8); tk.flap = Math.min(1, tk.flap + dt / 8);
        const want = (hm.H - clamp(cross * 0.25, -35, 35) + 360) % 360;
        const err = ((want - tk.hdg + 540) % 360) - 180;
        tk.bank += clamp(clamp(err * 1.5, -25, 25) - tk.bank, -8 * dt, 8 * dt);
        tk.hdg = (tk.hdg + (G * Math.tan(tk.bank * DEG)) / Math.max(tk.V, 30) / DEG * dt + 360) % 360;
        let vs = clamp((yT - tk.pos.y) * 0.25 - tk.V * Math.sin(3 * DEG), -7, 1.5);
        if (tk.pos.y - gy < 12) vs = Math.max(vs, -1.0); // flare
        tk.gamma = Math.asin(clamp(vs / tk.V, -0.2, 0.2));
        tk.V += clamp(66 - tk.V, -1.5 * dt, 1.5 * dt);
        tk.n2 = 85;
        this._move(dt);
        if (tk.pos.y <= gy) {
          tk.pos.y = gy; tk.phase = 'rollout'; tk.gamma = 0; tk.bank = 0; this._say('Tanker indi', 2);
          tk.td = { along: Math.round(along), cross: +cross.toFixed(1) }; // touchdown point (m past the threshold, off the centreline)
        }
        break;
      }
      case 'rollout': { // reverse + brakes, then off at the next taxiway
        tk.V = Math.max(14, tk.V - 2.4 * dt); tk.n2 = 80; tk.hdg = hm.H;
        this._move(dt); tk.pos.y = this._gy(tk.pos.x, tk.pos.z);
        if (tk.V <= 14.01) {
          const u = tk.pos.clone().sub(hm.toW(0, 0)).dot(hm.dir);
          const uc = hm.conn.find((c) => c > u + 60) ?? 1450;
          tk.path = [hm.toW(uc, 0), hm.toW(uc, 22), hm.toW(uc, 180)];
          if (uc !== 0) tk.path.push(hm.toW(0, 180));
          tk.path.push(hm.toW(0, 330));
          tk.pi = 0; tk.phase = 'taxiIn'; tk.flap = 0;
        }
        break;
      }
      case 'taxiIn':
        tk.n2 = 72;
        if (this._taxi(dt)) { tk.phase = 'parked'; tk.V = 0; tk.hdg = ((hm.H - 90) + 360) % 360; this._say('Tanker park etti, motorlar kapanıyor', 2); }
        break;
    }
    // pose for the model
    const h = tk.hdg * DEG, c = Math.cos(tk.gamma), tf = this.tfm;
    tf.pos = tk.pos.toArray();
    tf.vel = [Math.sin(h) * c * tk.V, Math.sin(tk.gamma) * tk.V, -Math.cos(h) * c * tk.V];
    const pitch = tk.onGround ? (tk.phase === 'roll' && tk.V > 58 ? 4 * DEG : 0) : tk.gamma + (tk.phase === 'final' ? 4 : 2.5) * DEG;
    _e.set(pitch, -h, -tk.bank * DEG, 'YXZ');
    _q.setFromEuler(_e);
    tf.q = [_q.x, _q.y, _q.z, _q.w];
  }

  // ---------- automatic join + contact (Shift+A with a tanker up): flies the probe into the nearest basket ----------
  // phases: join (to pre-contact, 12 m behind the basket) -> stable 3 s -> contact (1.5 m/s) -> refuel -> back out
  engageAp() {
    if (this.mode !== 'receiver' || !this.active) return this.tk && this.tk.phase !== 'parked' ? 'Tanker henüz ikmal rotasında değil' : '';
    if (this.fm.onGround) return 'Yerde otomatik ikmal yok';
    this.ap = { phase: 'join', t: 0, thr: this.fm.controls.throttle, pod: null };
    return 'OTOMATİK İKMAL — tankere yaklaşılıyor (lövyeye dokun: ayrıl)';
  }
  disengageAp(why = 'Otomatik ikmal ayrıldı') { this.ap = null; return why; }
  get apOn() { return !!this.ap; }
  // 60 Hz: writes this.ap.out { pitch, roll, yaw } and the throttle
  flyAp(dt, r) {
    const ap = this.ap, fm = this.fm, tk = this.tanker;
    if (!ap || !tk || !this.active) return;
    ap.t += dt;
    const tq = _q.set(...this.tfm.q).clone(), inv = tq.clone().invert();
    const pq = new THREE.Quaternion(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    if (ap.pod === null) { const a = tk.drogueFree(0), b = tk.drogueFree(1), P = new THREE.Vector3(...fm.pos); ap.pod = a.distanceTo(P) <= b.distanceTo(P) ? 0 : 1; }
    const free = tk.drogueFree(ap.pod);
    const tipW = new THREE.Vector3(...PROBE.tip).applyQuaternion(pq);
    const behind = ap.phase === 'join' ? 12 : ap.phase === 'out' ? 18 : ap.phase === 'refuel' ? -1 : 0;
    // the tanker pose is from the last frame: move the target on by the tanker's travel since then
    this._tkT = (this._tkT || 0) + dt;
    const target = free.clone().sub(tipW).add(new THREE.Vector3(0, 0, behind).applyQuaternion(tq)) // where our CG must go
      .add(new THREE.Vector3(...this.tfm.vel).multiplyScalar(this._tkT));
    const err = target.sub(new THREE.Vector3(...fm.pos)).applyQuaternion(inv); // tanker axes: x right, y up, z aft
    const relV = new THREE.Vector3(fm.vel[0] - this.tfm.vel[0], fm.vel[1] - this.tfm.vel[1], fm.vel[2] - this.tfm.vel[2]).applyQuaternion(inv);
    // along track: closing speed scheduled on the distance (fast far out, 1.5 m/s for the contact)
    const along = -err.z; // + = target ahead
    const vMax = ap.phase === 'contact' ? 1.6 : ap.phase === 'refuel' ? 0.6 : 22;
    // stopping-distance profile (~0.8 m/s^2 with idle + speed brake), linear close in
    const vDes = clamp(Math.sign(along) * Math.min(Math.sqrt(1.6 * Math.abs(along)), 0.15 * Math.abs(along)), -15, vMax);
    const vNow = -relV.z;
    ap.sb = clamp((vNow - vDes - 2) * 0.15, 0, 1);
    // station keeping in the basket (game assist, autopilot only): blend the closure toward the commanded one so the
    // engine lag cannot pump the probe out of the hose's travel
    if (ap.phase === 'contact' || ap.phase === 'refuel') {
      const fwdW = new THREE.Vector3(0, 0, -1).applyQuaternion(tq), dv = (vDes - vNow) * Math.min(1, dt * 0.9);
      fm.vel[0] += fwdW.x * dv; fm.vel[1] += fwdW.y * dv; fm.vel[2] += fwdW.z * dv;
    }
    // speed: integral trims the throttle, proportional on the speed error, damped by the rate of closure change
    const acc = ap.vPrev === undefined ? 0 : (vNow - ap.vPrev) / Math.max(dt, 1e-3);
    ap.vPrev = vNow;
    ap.thr = clamp(ap.thr + (vDes - vNow) * 0.012 * dt, 0, 0.78);
    fm.controls.throttle = clamp(ap.thr + (vDes - vNow) * 0.03 - acc * 0.05, 0, 0.78);
    // vertical: vertical speed from the height error, stick from the vertical speed error
    const vzDes = clamp(err.y * 0.35, -7, 7);
    const pitch = clamp((vzDes - relV.y) * 0.05 + err.y * 0.004, -0.45, 0.45);
    // lateral: bank toward the line, plus the tanker's own bank in its turns
    const far = Math.abs(err.x) > 60 || Math.abs(along) > 400;
    const vxDes = clamp(err.x * 0.3, far ? -60 : -9, far ? 60 : 9);
    const bankDes = clamp((vxDes - relV.x) * (far ? 1.2 : 2.2) + this.bank, far ? -45 : -30, far ? 45 : 30);
    const roll = clamp((bankDes - r.bank) * 0.035, -0.5, 0.5);
    ap.out = { pitch, roll, yaw: 0 };
    ap.dbg = { along: +along.toFixed(2), vDes: +vDes.toFixed(2), vNow: +vNow.toFixed(2), ex: +err.x.toFixed(2), ey: +err.y.toFixed(2) };
    const lat = Math.hypot(err.x, err.y);
    if (this.conn >= 0 && ap.phase !== 'out' && ap.phase !== 'refuel') ap.phase = 'refuel';
    if (ap.phase === 'join') {
      ap.steady = lat < 2 && Math.abs(along) < 5 && Math.abs(vNow) < 2 ? (ap.steady || 0) + dt : 0;
      if (ap.steady > 2) { ap.phase = 'contact'; this._say('Pre-contact sabit — sepete giriliyor', 2); }
    } else if (ap.phase === 'contact') {
      if (this.conn >= 0) { ap.phase = 'refuel'; }
      else if (along < -1.5) { ap.phase = 'join'; ap.steady = 0; } // overshot: back to pre-contact
    } else if (ap.phase === 'refuel') {
      if (this.conn < 0 || this.eng.fuel >= fm.spec.maxFuel - 1) { ap.phase = 'out'; this._say('İkmal tamam — geri çekiliyor', 2.5); }
    } else if (ap.phase === 'out' && along > -1 && Math.abs(along) < 3 && this.conn < 0 && ap.t > 1) {
      this.ap = null; this._say('Otomatik ikmal bitti — kontrol sende', 3);
    }
  }

  update(dt, ctx) {
    if (ctx.paused) return;
    if (this.mode === 'receiver') { this.t += dt; this._receiver(dt, ctx); return; }
    if (!this.active) return;
    this.t += dt;
    if (this.mode === 'receiver') this._receiver(dt, ctx);
    else this._tankerMode(dt, ctx);
  }

  // ---------- player = receiver ----------
  _tankerPose(dt, wind) {
    this.u += TRACK.V * dt;
    this.drift.x += (wind?.[0] || 0) * dt; this.drift.z += (wind?.[2] || 0) * dt;
    const s = this._trackAt(this.u);
    this.bank += clamp(s.bank - this.bank, -8 * dt, 8 * dt);
    const p = s.p.add(this.drift);
    const hr = s.hdg * DEG;
    const fwd = this.v3.set(Math.sin(hr), 0, -Math.cos(hr));
    const tf = this.tfm;
    tf.vel = [fwd.x * TRACK.V + (wind?.[0] || 0), 0, fwd.z * TRACK.V + (wind?.[2] || 0)];
    tf.pos = p.toArray();
    _e.set(2.2 * DEG, -hr, -this.bank * DEG, 'YXZ');
    _q.setFromEuler(_e);
    tf.q = [_q.x, _q.y, _q.z, _q.w];
  }

  _receiver(dt, ctx) {
    if (!this.tk) this._park();
    this._tankerFly(dt, ctx);
    const tk = this.tanker, fm = this.fm, st = this.tk;
    if (!tk) return;
    // not called yet in the Türkiye world: it waits under the ground (185 000 triangles per frame for nothing). The first frames are
    // drawn all the same, so that its materials are ready when it comes.
    const T = this.tfm.pos, away = this.remote && st.phase === 'parked' && (this._warm = (this._warm || 0) + 1) > 4;
    tk.root.visible = !away && Math.hypot(T[0] - fm.pos[0], T[1] - fm.pos[1], T[2] - fm.pos[2]) < 40000;
    if (away) { this.conn = -1; this.guide = null; this._tkT = 0; return; }
    const onStation = st.phase === 'track';
    if (!onStation) {
      this.conn = -1; this.guide = null; this._tkT = 0;
      tk.update(dt, { gearPos: st.gear, flap: st.flap, n2: st.n2, lights: st.n2 > 1, landLight: ['roll', 'final', 'rollout'].includes(st.phase) || (st.phase === 'climb' && st.gear > 0.5), night: this.world.isNight, simTime: this.t, hose: false, attach: [null, null], bay: false, onGround: st.onGround, camDist: 1e9, paused: false });
      if (this.airborne && !fm.crashed && this._hitsTanker()) fm._destroy?.('Tankere çarptın');
      return;
    }
    const attach = [null, null];
    const tip = this.tip = new THREE.Vector3(...PROBE.tip).applyQuaternion(_q.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3])).add(this.v.set(fm.pos[0], fm.pos[1], fm.pos[2]));
    // update the tanker first (drogue positions from its body matrix)
    if (this.conn >= 0) attach[this.conn] = tip;
    this._tkT = 0;
    tk.update(dt, { gearPos: st.gear, flap: 0, n2: 92, lights: true, night: this.world.isNight, simTime: this.t, hose: true, attach, bay: false, onGround: false, camDist: 1e9, paused: false });
    const tv = new THREE.Vector3(...this.tfm.vel), pv = new THREE.Vector3(...fm.vel), rel = pv.clone().sub(tv);
    const tq = _q.set(...this.tfm.q), tfwd = new THREE.Vector3(0, 0, -1).applyQuaternion(tq);
    const closure = rel.dot(tfwd);
    this.cool = Math.max(0, this.cool - dt);
    this.guide = null;
    // collision with the tanker
    if (!fm.crashed && this._hitsTanker()) { fm._destroy?.('Tankere çarptın'); return; }
    if (this.conn >= 0) {
      const free = tk.drogueFree(this.conn);
      const off = tip.distanceTo(free);
      if (off > ENVELOPE || fm.crashed) {
        this._say(off > ENVELOPE ? 'Bağlantı koptu — hortumun hareket payı aşıldı' : 'Bağlantı koptu');
        tk.hoses[this.conn].kick.set((Math.random() - 0.5) * 1.5, -0.6, 0.8);
        this.conn = -1; this.cool = 2;
      } else {
        const max = fm.spec.maxFuel, add = Math.min(FLOW * dt, max - this.eng.fuel);
        if (add > 0) { this.eng.fuel += add; this.received += add; }
        else if (!this.fullSaid) { this._say('Depo DOLU — geri çekilerek ayrıl', 4); this.fullSaid = true; }
      }
    }
    // nearest basket: guidance + contact
    let best = -1, bd = 1e9;
    for (let i = 0; i < 2; i++) { const d = tk.drogueWorld(i, this.v2).distanceTo(tip); if (d < bd) { bd = d; best = i; } }
    if (best >= 0) {
      const dw = tk.drogueWorld(best, new THREE.Vector3());
      const inv = tq.clone().invert(), o = dw.clone().sub(tip).applyQuaternion(inv); // basket relative to the probe, tanker axes
      this.guide = { i: best, d: bd, closure, dx: o.x, dy: o.y, dz: -o.z, conn: this.conn >= 0 };
      // the basket funnels the probe in: contact when the tip reaches the coupling inside the basket's mouth
      if (this.conn < 0 && Math.hypot(o.x, o.y) < (this.ap ? 0.9 : CONTACT_R) && -o.z < 0.35 && -o.z > -1.2 && this.cool <= 0) {
        if (closure < MAX_CLOSE && closure > -0.3) {
          this.conn = best; this.fullSaid = false;
          this._say('TEMAS — yakıt akıyor', 2.5);
          this.sound?.click?.();
        } else {
          this._say(closure >= MAX_CLOSE ? `Sepet sekti — çok hızlı (${closure.toFixed(1)} m/s), 1-2 m/s ile gir` : 'Sepet kaçtı', 2.5);
          tk.hoses[best].kick.set((Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 1.6, 1.2);
          this.cool = 1.5;
        }
      }
    }
  }

  // does any point of the receiver lie inside the tanker's shapes?
  _hitsTanker() {
    const fm = this.fm, tp = new THREE.Vector3(...this.tfm.pos);
    if (tp.distanceTo(this.v.set(fm.pos[0], fm.pos[1], fm.pos[2])) > 60) return false;
    const pq = new THREE.Quaternion(fm.q[0], fm.q[1], fm.q[2], fm.q[3]), inv = new THREE.Quaternion(...this.tfm.q).invert(), p = new THREE.Vector3();
    for (const pt of F22_PTS) {
      p.set(...pt).applyQuaternion(pq).add(this.v.set(fm.pos[0], fm.pos[1], fm.pos[2])).sub(tp).applyQuaternion(inv);
      for (const [a, b] of TANKER_BOXES) if (p.x > a[0] && p.x < b[0] && p.y > a[1] && p.y < b[1] && p.z > a[2] && p.z < b[2]) return true;
    }
    return false;
  }

  // ---------- player = tanker ----------
  _tankerMode(dt, ctx) {
    const ac = this.ac, fm = this.fm;
    const q = _q.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]).clone(), qi = q.clone().invert();
    const P = new THREE.Vector3(fm.pos[0], fm.pos[1], fm.pos[2]), V = new THREE.Vector3(fm.vel[0], fm.vel[1], fm.vel[2]);
    const toW = (b) => b.clone().applyQuaternion(q).add(P);
    const steady = Math.abs(ctx.bank) < 30 && ctx.nz > 0.7 && ctx.nz < 1.3 && ctx.ias > 170 && ctx.ias < 285 && !fm.onGround;
    this.steady = steady;
    const out = ac.hoseOut > 0.98;
    // spawn: one receiver per pod, staggered
    if (this.tpl && !fm.onGround && (this.spawnT -= dt) <= 0) {
      const busy = new Set(this.recv.filter((r) => r.state !== 'leave').map((r) => r.pod));
      const pod = [0, 1].find((i) => !busy.has(i));
      if (pod !== undefined && this.recv.length < 3) {
        const obj = this.tpl.clone(true);
        this.scene.add(obj);
        const side = pod === 0 ? -1 : 1;
        const pos = toW(new THREE.Vector3(side * 70, -40, 900));
        const r = { obj, pod, state: 'join', pos, vel: V.clone(), t: 0, got: 0, want: 1200 + Math.round(Math.random() * 1000), name: NAMES[this.nextName++ % NAMES.length] };
        this.recv.push(r);
        this._say(`${r.name} ikmal için yaklaşıyor (${pod === 0 ? 'sol' : 'sağ'} hortum)`, 3);
      }
      this.spawnT = 18;
    }
    const attach = [null, null];
    const tipB = new THREE.Vector3(...PROBE.tip);
    for (const r of this.recv) {
      r.t += dt;
      const h = ac.hoses[r.pod];
      const free = ac._freePos(h, 1, this.t); // body frame
      const plug = free.clone().sub(tipB); // receiver origin with its probe in the coupling
      let tgt, vmax;
      const side = r.pod === 0 ? -1 : 1;
      if (r.state === 'join') { tgt = plug.clone().add(new THREE.Vector3(0, 0, 9)); vmax = 22; }
      else if (r.state === 'pre') { tgt = plug.clone().add(new THREE.Vector3(0, 0, 9)); vmax = 3; }
      else if (r.state === 'contact') { tgt = plug.clone(); vmax = 1.3; }
      else if (r.state === 'refuel') { tgt = plug.clone().add(new THREE.Vector3(0, 0, -1.2)); vmax = 1; }
      else if (r.state === 'back') { tgt = plug.clone().add(new THREE.Vector3(0, 0, 12)); vmax = 3; }
      else { tgt = plug.clone().add(new THREE.Vector3(side * 60, -35, 80)); vmax = 9; }
      const T = toW(tgt), err = T.clone().sub(r.pos);
      const dv = err.clone().multiplyScalar(0.6);
      if (dv.length() > vmax) dv.setLength(vmax);
      r.vel.lerp(V.clone().add(dv), Math.min(1, dt * 2.5));
      r.pos.addScaledVector(r.vel, dt);
      const e = err.length();
      // state machine
      if (r.state === 'join' && e < 3) { r.state = 'pre'; r.t = 0; }
      else if (r.state === 'pre') {
        if (!out) { if (!r.askT || this.t - r.askT > 12) { r.askT = this.t; this._say(`${r.name}: hortumu aç (Shift+M)`, 3); } }
        else if (steady && r.t > 2.5) { r.state = 'contact'; r.t = 0; }
      } else if (r.state === 'contact') {
        if (!steady || !out) { r.state = 'back'; r.t = 0; this._say(`${r.name} geri çekildi — sabit uç (yatış < 30°, 170-285 kt)`, 3); }
        else if (e < 0.3) { r.state = 'refuel'; r.t = 0; this._say(`${r.name} TEMAS — yakıt veriliyor`, 2.5); }
      } else if (r.state === 'refuel') {
        attach[r.pod] = toW(free.clone().add(new THREE.Vector3(0, 0, -1.2)));
        if (!steady || !out) { r.state = 'back'; r.t = 0; h.kick.set(side * 0.8, -0.5, 0.6); this._say(`${r.name} bağlantıyı kesti — sabit uç!`, 3); }
        else {
          const add = Math.min(FLOW * dt, r.want - r.got, Math.max(0, this.eng.fuel - 1500));
          r.got += add; this.given += add; this.eng.fuel -= add;
          if (r.got >= r.want - 0.5 || this.eng.fuel <= 1500) { r.state = 'leave'; r.t = 0; this.served++; this._say(`${r.name} ${Math.round(r.got)} kg aldı — teşekkürler, ayrılıyor`, 3.5); }
        }
      } else if (r.state === 'back' && r.t > 4) r.state = 'pre';
      // attitude: the tanker's, banked a little into lateral motion
      const latV = r.vel.clone().sub(V).applyQuaternion(qi).x;
      r.obj.position.copy(r.pos);
      r.obj.quaternion.copy(q).multiply(_q.setFromAxisAngle(this.v.set(0, 0, 1), clamp(-latV * 0.04, -0.5, 0.5)));
      if (r.state === 'leave' && r.t > 25) r.gone = true;
    }
    this.recv = this.recv.filter((r) => { if (r.gone) this.scene.remove(r.obj); return !r.gone; });
    this.attach = attach;
  }

  // visual state for the player's A400M (tanker mode)
  acState() { return this.mode === 'tanker' ? { hose: this.active && this.hose, attach: this.attach || [null, null] } : {}; }

  _say(t, sec = 2.5) { this.msg.push([t, sec]); }

  // ---------- overlay ----------
  draw(g, camera, W, H) {
    if (!this.shown) return;
    const u = Math.min(devicePixelRatio || 1, 2);
    const font = (px, w = 600) => (g.font = `${w} ${Math.round(px * u)}px "Segoe UI", system-ui, sans-serif`);
    const proj = (p) => { const v = p.clone().project(camera); const behind = p.clone().applyMatrix4(camera.matrixWorldInverse).z > 0; return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, behind }; };
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = 3 * u;
    const CY = '#7fe7ff', OK = '#5dff7a', AMB = '#ffb020';
    g.textAlign = 'center';
    if (this.mode === 'receiver' && this.tk && this.tk.phase !== 'track') {
      const st = this.tk, names = { start: 'motorları çalıştırıyor', taxiOut: 'piste taksi yapıyor', roll: 'kalkış koşusunda', climb: 'tırmanıyor', join: 'buluşma noktasına uçuyor', rtb: 'üsse dönüyor', approach: 'yaklaşmada', final: 'son yaklaşmada', rollout: 'iniş koşusunda', taxiIn: 'aprona taksi yapıyor' };
      const tp = proj(new THREE.Vector3(...this.tfm.pos)), fp = this.fm.pos, td = Math.hypot(this.tfm.pos[0] - fp[0], this.tfm.pos[1] - fp[1], this.tfm.pos[2] - fp[2]);
      if (!tp.behind && td > 60) { font(11); g.fillStyle = CY; g.fillText(`TANKER ${td > 1000 ? (td / 1000).toFixed(1) + ' km' : Math.round(td) + ' m'}`, tp.x, tp.y - 30 * u); }
      let txt = `TANKER: ${names[st.phase] || st.phase}`;
      if (st.phase === 'join' && st.anchor) txt += ` · buluşmaya ${(Math.hypot(st.anchor.x - st.pos.x, st.anchor.z - st.pos.z) / 1000).toFixed(1)} km`;
      font(13, 700); g.fillStyle = CY; g.fillText(txt, W / 2, H - 118 * u);
    } else if (this.mode === 'receiver' && this.tanker) {
      for (let i = 0; i < 2; i++) {
        const p = proj(this.tanker.drogueWorld(i));
        if (p.behind) continue;
        const near = this.guide?.i === i;
        g.strokeStyle = this.conn === i ? OK : near ? CY : 'rgba(127,231,255,0.5)'; g.lineWidth = 1.6 * u;
        g.beginPath(); g.arc(p.x, p.y, (near ? 12 : 8) * u, 0, Math.PI * 2); g.stroke();
      }
      const tp = proj(new THREE.Vector3(...this.tfm.pos));
      const fp = this.fm.pos, td = Math.hypot(this.tfm.pos[0] - fp[0], this.tfm.pos[1] - fp[1], this.tfm.pos[2] - fp[2]);
      if (!tp.behind && td > 60) { font(11); g.fillStyle = CY; g.fillText(`TANKER ${td > 1000 ? (td / 1000).toFixed(1) + ' km' : Math.round(td) + ' m'}`, tp.x, tp.y - 30 * u); }
      const gd = this.guide;
      let y = H - 118 * u;
      if (gd) {
        font(15, 700);
        g.fillStyle = gd.conn ? OK : CY;
        if (gd.conn) g.fillText(`TEMAS · yakıt akıyor ${Math.round(FLOW * 60)} kg/dk`, W / 2, y);
        else if (gd.d > 400) g.fillText(`Sepete ${Math.round(gd.d)} m · tankerin arkasına gir`, W / 2, y);
        else {
          const arrow = (v, pos, neg) => (Math.abs(v) < 0.25 ? '•' : `${v > 0 ? pos : neg} ${Math.abs(v).toFixed(1)}`);
          g.fillText(`Sepet ${gd.d.toFixed(1)} m · yaklaşma ${gd.closure.toFixed(1)} m/s`, W / 2, y);
          font(13, 600);
          g.fillStyle = Math.abs(gd.closure) > MAX_CLOSE ? AMB : '#e8ecef';
          g.fillText(`yukarı/aşağı ${arrow(gd.dy, '↑', '↓')}   sağ/sol ${arrow(gd.dx, '→', '←')}   ileri ${gd.dz.toFixed(1)} m`, W / 2, y + 18 * u);
        }
      }
      if (this.ap) { font(13, 700); g.fillStyle = OK; const ph = { join: 'yaklaşma / pre-contact', contact: 'sepete giriliyor', refuel: 'yakıt alınıyor', out: 'geri çekiliyor' }[this.ap.phase]; g.fillText(`OTOMATİK İKMAL · ${ph}`, W / 2, y - 22 * u); }
      const max = this.fm.spec.maxFuel, f = this.eng.fuel / max;
      font(11, 500); g.fillStyle = 'rgba(240,240,240,0.8)';
      g.fillText(`YAKIT ${Math.round(this.eng.fuel)} / ${max} kg · alınan ${Math.round(this.received)} kg`, W / 2, y + 38 * u);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(W / 2 - 90 * u, y + 44 * u, 180 * u, 5 * u);
      g.fillStyle = f > 0.95 ? OK : f < 0.25 ? '#ff7060' : '#e8e8e8'; g.fillRect(W / 2 - 90 * u, y + 44 * u, 180 * u * clamp(f, 0, 1), 5 * u);
    } else if (this.mode === 'tanker') {
      const names = { join: 'yaklaşıyor', pre: 'bekliyor (pre-contact)', contact: 'sepete giriyor', refuel: 'yakıt alıyor', back: 'geri çekildi', leave: 'ayrılıyor' };
      for (const r of this.recv) {
        const p = proj(r.pos);
        if (p.behind) continue;
        font(11); g.fillStyle = r.state === 'refuel' ? OK : CY;
        g.fillText(`${r.name} · ${names[r.state]}${r.state === 'refuel' ? ` ${Math.round(r.got)}/${r.want}` : ''}`, p.x, p.y - 16 * u);
      }
      let y = H - 118 * u;
      font(14, 700); g.fillStyle = this.ac.hoseOut > 0.98 ? OK : AMB;
      g.fillText(this.ac.hoseOut > 0.98 ? 'Hortumlar AÇIK' : this.hose ? 'Hortumlar uzatılıyor…' : 'Hortumlar KAPALI — Shift+M ile aç', W / 2, y);
      font(12, 600); g.fillStyle = this.steady ? '#e8ecef' : AMB;
      g.fillText(this.steady ? 'Sabit uçuş: alıcılar bağlanabilir' : 'SABİT UÇ — yatış < 30°, 170-285 kt, sert manevra yok', W / 2, y + 18 * u);
      font(11, 500); g.fillStyle = 'rgba(240,240,240,0.8)';
      g.fillText(`Verilen ${Math.round(this.given)} kg · ${this.served} uçak · kalan yakıt ${Math.round(this.eng.fuel)} kg`, W / 2, y + 36 * u);
    }
    g.restore();
  }
}

// F-22 model, gear and bays up, with the refuelling probe out: template for the computer-flown receivers
async function loadF22Static(world) {
  const gltf = await new GLTFLoader().loadAsync(F22M.url);
  const model = gltf.scene, s = F22M.scale, cg = F22M.cg;
  const clip = gltf.animations[0];
  if (clip) {
    const mixer = new THREE.AnimationMixer(model);
    const a = mixer.clipAction(clip); a.play(); a.paused = true; a.time = 0;
    mixer.update(0);
  }
  model.traverse((o) => {
    if (/^Circle_47/.test(o.name)) o.visible = false; // boarding ladder
    if (!o.isMesh) return;
    o.castShadow = true;
    const m = o.material;
    if (m && /glass/i.test(m.name)) { m.transparent = true; m.opacity = 0.35; m.color?.setRGB(0.6, 0.56, 0.42); m.depthWrite = false; }
    if (m) world.setupMaterial?.(m);
  });
  const wrap = new THREE.Group();
  wrap.add(model);
  wrap.rotation.y = Math.PI;
  wrap.scale.setScalar(s);
  wrap.position.set(0, -cg[1] * s, cg[2] * s);
  const body = new THREE.Group();
  body.add(wrap);
  body.add(probeMesh(world));
  return body;
}
