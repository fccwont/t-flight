// Other aircraft in the sky (Türkiye): arrivals and departures at the airports around the player and airliners crossing at
// cruise height with contrails. Models = the parked airliners (aptgen.js loadModels, 3 LODs, liveries). Plus TCAS logic.
import * as THREE from 'three';
import { loadModels } from './earth/aptgen.js';

const NM = 1852, FT = 3.28084, G3 = Math.tan((3 * Math.PI) / 180), rnd = (a, b) => a + Math.random() * (b - a), pick = (l) => l[(Math.random() * l.length) | 0], clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// what flies: [model, livery, callsign prefix, share]
const FLEET = [['b737', 'thy', 'THY', 5], ['a320', 'thy', 'THY', 4], ['b737', 'pgt', 'PGT', 3], ['a320', 'pgt', 'PGT', 4], ['b737', 'ajet', 'TKJ', 3], ['b737', 'sxs', 'SXS', 2], ['b737', 'cai', 'CAI', 1], ['b779', 'thy', 'THY', 3], ['b77f', 'default', 'THY', 1]];
const HIGH = [...FLEET, ['b744', '', 'KLM', 1], ['a380', '', 'SIA', 1], ['b77f', 'dhl', 'BOX', 1], ['b77f', 'uae', 'UAE', 1]];
// around Greek airports: Aegean and the airlines from abroad that fly there
const GREEK = [['a320', 'aee', 'AEE', 14], ['b737', 'ryr', 'RYR', 5], ['a320', 'ezy', 'EZY', 4], ['b737', 'exs', 'EXS', 3], ['b737', 'tui', 'TUI', 3], ['a320', 'dlh', 'DLH', 3], ['a320', 'baw', 'BAW', 2], ['a320', 'wzz', 'WZZ', 3], ['b737', 'thy', 'THY', 1]];
const GREEKHIGH = [...GREEK, ['b744', '', 'KLM', 1], ['a380', '', 'SIA', 1], ['b77f', 'uae', 'UAE', 2], ['b779', 'thy', 'THY', 2]];
const draw = (list) => { let k = Math.random() * list.reduce((s, f) => s + f[3], 0); for (const f of list) if ((k -= f[3]) <= 0) return f; return list[0]; };
const RANGE = 45000, SPACING = 9500; // airports in use (m from the player), gap between two arrivals (m)

export class AirTraffic {
  constructor({ world, scene, density = 1 }) {
    this.world = world; this.scene = scene; this.density = density; this.list = []; this.M = null; this.t = 0; this.next = 0; this.busy = new Map(); this.tcas = { state: null, t: null };
    this.root = new THREE.Group(); scene.add(this.root);
    const n = 160; this.lp = new Float32Array(n * 3); this.lc = new Float32Array(n * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.lp, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.lc, 3));
    this.lights = new THREE.Points(g, new THREE.PointsMaterial({ size: 3.2, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, map: dot() }));
    this.lights.frustumCulled = false; this.lights.renderOrder = 5; this.root.add(this.lights);
  }

  async load() { this.M = await loadModels(); }

  // runway end into the wind: threshold, direction, length
  _runway(a) {
    const w = this.world.env, c = [];
    for (const r of a.runways) if (r.surface !== 'grass' && r.length > 1700) for (const e of [0, 1]) {
      const h = (r.heading + e * 180) * (Math.PI / 180), dx = Math.sin(h), dz = -Math.cos(h), hw = Math.cos(h - (w.windDir * Math.PI) / 180) * (w.windKt || 0);
      c.push({ a, r, key: `${a.id}/${r.ends[0]}`, dx, dz, yaw: h, tx: r.cx - (dx * r.length) / 2, tz: r.cz - (dz * r.length) / 2, L: r.length, hw });
    }
    if (!c.length) return null;
    const best = Math.max(...c.map((x) => x.hw)); return pick(c.filter((x) => x.hw > best - 2));
  }

  _ground(x, z) { return this.world.groundAt(x, z)?.height ?? this.world.terrainHeight(x, z); }

  _make(kind, fleet) {
    const [m, liv, call] = draw(fleet), S = this.M[m];
    const mat = this.world.aptGen.acMaterial(m, liv), mesh = new THREE.Mesh(S.lods[2], mat);
    mesh.castShadow = false; mesh.rotation.order = 'YXZ'; this.root.add(mesh);
    const t = { kind, m, S, mesh, call: `${call}${(Math.random() * 8900 + 100) | 0}`, pos: mesh.position, vel: new THREE.Vector3(), yaw: 0, pitch: 0, bank: 0, v: 0, ph: Math.random() * 1.2, age: 0, lod: 2 };
    this.list.push(t); return t;
  }

  _arrival(w, dist) { const t = this._make('arr', /^LG/.test(w.a.id) ? GREEK : FLEET); t.w = w; t.d = dist; t.v = dist > 15000 ? 100 : 74; t.yaw = w.yaw; t.gy = this._ground(w.tx + w.dx * 320, w.tz + w.dz * 320); this._arr(t, 0); return t; }

  _departure(w) { const t = this._make('dep', /^LG/.test(w.a.id) ? GREEK : FLEET); t.w = w; t.s = 60; t.yaw = w.yaw; t.hold = rnd(2, 12); t.vr = t.m === 'b737' || t.m === 'a320' ? 74 : 80; t.out = rnd(-1, 1) * 1.6; t.h = 0; this._dep(t, 0); return t; }

  _cruise(own, any) {
    let near = null, nd = Infinity; for (const a of this.world.airports || []) { const d = (a.x - own.x) ** 2 + (a.z - own.z) ** 2; if (d < nd) { nd = d; near = a; } }
    const t = this._make('crz', near && /^LG/.test(near.id) ? GREEKHIGH : HIGH), low = !any && Math.random() < 0.3, h = rnd(0, 6.283), off = rnd(-1, 1) * (low ? 6000 : 22000), back = any ? rnd(-30000, 50000) : 58000;
    t.yaw = h; t.v = low ? 160 : rnd(225, 250); const dx = Math.sin(h), dz = -Math.cos(h);
    t.pos.set(own.x - dx * back - dz * off, (low ? pick([150, 170, 190, 210]) : pick([310, 330, 340, 350, 360, 370, 380, 390])) * 100 / FT, own.z - dz * back + dx * off);
    t.vel.set(dx * t.v, 0, dz * t.v); if (!low) this._trail(t); return t;
  }

  // straight contrail behind a cruising aircraft: camera-facing ribbon, fades in 60 m behind the engines
  _trail(t) {
    const n = 14, g = new THREE.BufferGeometry(), c = new Float32Array(n * 8), idx = [];
    t.trailL = rnd(2500, 9000);
    for (let i = 0; i < n; i++) { const q = i / (n - 1), a = (i ? 0.62 : 0) * Math.pow(1 - q, 0.8); for (const k of [0, 1]) c.set([1, 1, 1, a], (i * 2 + k) * 4); if (i) { const j = i * 2; idx.push(j - 2, j - 1, j, j - 1, j + 1, j); } }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 4)); g.setIndex(idx);
    t.trail = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false })); t.trail.frustumCulled = false; t.trail.renderOrder = 3; this.root.add(t.trail);
  }

  _drop(t) { this.root.remove(t.mesh); if (t.trail) { this.root.remove(t.trail); t.trail.geometry.dispose(); t.trail.material.dispose(); } this.list.splice(this.list.indexOf(t), 1); }

  // arrival: level, 3° glide path to the aiming point 320 m in, flare, roll out to the far end
  _arr(t, dt) {
    const w = t.w, minY = -t.S.minY;
    if (t.ga) { t.v = Math.min(95, t.v + 1.5 * dt); t.climb = Math.min(12, (t.climb || 0) + 3 * dt); t.pos.x += w.dx * t.v * dt; t.pos.z += w.dz * t.v * dt; t.pos.y += t.climb * dt; t.pitch = 0.17; t.vel.set(w.dx * t.v, t.climb, w.dz * t.v); return; }
    if (!t.roll) {
      const want = t.d > 14000 ? 100 : 72; t.v += clamp(want - t.v, -0.9 * dt, 0.9 * dt); t.d -= t.v * dt;
      const x = w.tx - w.dx * t.d, z = w.tz - w.dz * t.d, gp = Math.min(900, (t.d + 320) * G3), y0 = t.pos.y;
      if (gp > 14) { t.pos.set(x, t.gy + gp + minY, z); t.pitch = 0.045; t.vs = gp >= 900 ? 0 : -t.v * G3; } else {
        t.fl = (t.fl || 0) + dt; t.pitch = Math.min(0.085, t.pitch + 0.02 * dt); const g = this._ground(x, z) + minY + 0.06; t.vs = Math.min(-0.7, t.vs + 0.75 * dt); t.pos.set(x, Math.max(g, (y0 || g) + t.vs * dt), z);
        if (t.pos.y <= g) { t.roll = true; t.s = -t.d; }
      }
      t.vel.set(w.dx * t.v, t.vs, w.dz * t.v); return;
    }
    t.v = Math.max(t.s > w.L - 160 ? 0 : 11, t.v - (t.v > 30 ? 1.9 : 1) * dt); t.s += t.v * dt; t.pitch = Math.max(0, t.pitch - 0.03 * dt); if (!t.v) t.stop = (t.stop || 0) + dt;
    const x = w.tx + w.dx * t.s, z = w.tz + w.dz * t.s; t.pos.set(x, this._ground(x, z) + minY + 0.06, z); t.vel.set(w.dx * t.v, 0, w.dz * t.v);
  }

  _dep(t, dt) {
    const w = t.w, minY = -t.S.minY;
    if (!t.air) {
      if ((t.hold -= dt) < 0) t.v += 2.1 * dt; t.s += t.v * dt; if (t.v > t.vr) { t.pitch = Math.min(0.24, t.pitch + 0.05 * dt); if (t.pitch > 0.13) { t.air = true; t.vs = 0; } }
      const x = w.tx + w.dx * t.s, z = w.tz + w.dz * t.s; t.pos.set(x, this._ground(x, z) + minY + 0.06, z); t.vel.set(w.dx * t.v, 0, w.dz * t.v); t.gy = t.pos.y; return;
    }
    const h = t.pos.y - t.gy; t.v = Math.min(h > 450 ? 128 : 84, t.v + 0.9 * dt); t.vs = Math.min(h > 3000 ? 9 : 13, t.vs + 2.5 * dt); if (t.pos.y > 6000) t.vs = 0;
    const left = t.w.yaw + t.out - t.yaw, turn = h > 400 && Math.abs(left) > 0.01 ? Math.sign(left) * Math.min(0.035, Math.abs(left)) : 0; t.yaw += turn * dt; t.bank += (Math.atan((turn * t.v) / 9.81) - t.bank) * Math.min(1, dt * 0.7);
    t.pitch += (Math.atan(t.vs / t.v) + 0.05 - t.pitch) * Math.min(1, dt * 0.6);
    t.vel.set(Math.sin(t.yaw) * t.v, t.vs, -Math.cos(t.yaw) * t.v); t.pos.addScaledVector(t.vel, dt);
  }

  // own: { x, y, z, vx, vy, vz, onGround }, inView(pos) → drawn on screen right now
  update(dt, own, camera) {
    if (!this.M || dt <= 0) return;
    dt = Math.min(dt, 0.5); this.t += dt;
    const P = own, D = (t) => Math.hypot(t.pos.x - P.x, t.pos.z - P.z);
    if (!this.started || Math.hypot(P.x - this.last.x, P.z - this.last.z) > 5000) { for (const t of [...this.list]) this._drop(t); this.started = true; this.next = 0; this.first = true; this.busy.clear(); } // new place
    this.last = { x: P.x, z: P.z };
    if ((this.next -= dt) <= 0 && this.density > 0) { this.next = 4; this._spawn(P, D); this.first = false; }
    const cam = camera.position, now = this.t; let n = 0;
    const night = this.world.sky?.night ?? 0, vis = this.world.env.visibility || 30000;
    const lamp = (t, x, y, z, r, g, b, d) => {
      if (n >= 160) return; const v = V.set(x, y, z).applyQuaternion(t.mesh.quaternion).add(t.pos), k = Math.min(1, 1500 / d + 0.35) * Math.exp((-d / vis) * 1.2); this.lp.set([v.x, v.y, v.z], n * 3); this.lc.set([r * k, g * k, b * k], n * 3); n++;
    };
    camera.getWorldDirection(FW);
    for (const t of [...this.list]) {
      t.age += dt;
      if (t.kind === 'arr') {
        this._arr(t, dt);
        // go around when the player is on the runway
        if (!t.ga && !t.roll && t.d < 1600 && t.d > 150 && this._onRunway(P, t.w)) t.ga = true;
      } else if (t.kind === 'dep') this._dep(t, dt); else t.pos.addScaledVector(t.vel, dt);
      const d = D(t), dc = t.pos.distanceTo(cam), seen = V.copy(t.pos).sub(cam).dot(FW) > dc * 0.5;
      if (d > (t.kind === 'crz' ? 62000 : 50000) || (t.stop > 4 && (!seen || dc > 4000)) || t.stop > 60) { this._drop(t); continue; }
      t.mesh.rotation.set(t.pitch, -t.yaw, -t.bank);
      const lod = dc < 220 ? 0 : dc < 1100 ? 1 : 2; if (lod !== t.lod) { t.lod = lod; t.mesh.geometry = t.S.lods[lod]; t.mesh.castShadow = lod < 2; }
      t.mesh.visible = dc < 45000;
      if (t.trail) this._ribbon(t, cam, dc, vis, night);
      // lights: steady red / green / white, two strobe flashes, landing lights below 10,000 ft
      const w = t.S.span / 2, len = t.S.len / 2, ph = (now + t.ph) % 1.25, st = ph < 0.05 || (ph > 0.14 && ph < 0.19) ? 1 : 0, nav = 0.25 + 0.75 * night;
      if (dc < 30000) {
        const fwd = V.copy(cam).sub(t.pos).dot(t.vel) > 0;
        if (fwd) { lamp(t, -w, 0.5, 1, nav, 0, 0, dc); lamp(t, w, 0.5, 1, 0, nav, 0.1, dc); } else lamp(t, 0, 1, len, nav, nav, nav, dc);
        if (st) { lamp(t, -w, 0.6, 1.5, 1, 1, 1, dc); lamp(t, w, 0.6, 1.5, 1, 1, 1, dc); }
        if (((now + t.ph) % 1) < 0.08) lamp(t, 0, -1.8, 0, 1, 0.1, 0.05, dc);
        if (t.kind !== 'crz' && t.pos.y < 3000 && fwd) for (const s of [-1, 1]) for (let i = 0; i < 2; i++) lamp(t, s * w * 0.16, -0.6, -len * 0.25, 1, 0.97, 0.88, dc * 0.4);
      }
    }
    const g = this.lights.geometry; g.setDrawRange(0, n); g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
    this._tcas(dt, P);
  }

  _onRunway(P, w) { const x = P.x - w.tx, z = P.z - w.tz, s = x * w.dx + z * w.dz, o = Math.abs(-x * w.dz + z * w.dx); return s > -80 && s < w.L && o < 45 && P.y - this._ground(P.x, P.z) < 40; }

  _spawn(P, D) {
    const want = (n) => Math.round(n * this.density), count = (k) => this.list.filter((t) => t.kind === k).length;
    while (count('crz') < want(4)) this._cruise(P, this.first);
    const near = this.world.airports.filter((a) => a.type !== 'small_airport' && !/hava üssü|air base/i.test(a.name) && Math.hypot(a.x - P.x, a.z - P.z) < RANGE).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)).slice(0, 3);
    for (const a of near) {
      const big = a.type === 'large_airport', st = this.busy.get(a.id) || { arr: this.first ? 0 : rnd(0, 60), dep: rnd(10, 50), w: this._runway(a) }; this.busy.set(a.id, st);
      if (!st.w || this.list.length > want(12)) continue;
      const w = st.w, mine = this.list.filter((t) => t.w?.key === w.key), px = P.x - w.tx, pz = P.z - w.tz, ahead = -(px * w.dx + pz * w.dz), side = Math.abs(-px * w.dz + pz * w.dx), playerFinal = !P.onGround && ahead > -w.L && ahead < 26000 && side < 1500;
      if ((st.arr -= 4) <= 0) {
        if (this.first) { for (const d of big ? [rnd(3500, 6500), rnd(14000, 17000)] : [rnd(5000, 12000)]) if (!playerFinal || Math.abs(ahead - d) > 6000) this._arrival(w, d); st.arr = big ? 100 : 260; continue; }
        const last = Math.max(0, ...mine.filter((t) => t.kind === 'arr' && !t.roll).map((t) => t.d));
        if (last < 24000 - SPACING && !(playerFinal && ahead > 24000 - SPACING)) { this._arrival(w, 24000); st.arr = big ? rnd(90, 150) : rnd(240, 480); }
      }
      if ((st.dep -= 4) <= 0) {
        // the runway is free, no one on short final, and the aircraft does not pop up in front of the player
        const free = !this._onRunway(P, w) && !mine.some((t) => (t.kind === 'arr' && !t.ga && (t.roll || t.d < 6500)) || (t.kind === 'dep' && !t.air)) && !(playerFinal && ahead < 8000);
        if (free && Math.hypot(P.x - w.tx, P.z - w.tz) > 1500) { this._departure(w); st.dep = big ? rnd(80, 160) : rnd(260, 520); }
      }
    }
  }

  _ribbon(t, cam, dc, vis, night) {
    const p = t.trail.geometry.attributes.position, n = p.count / 2, sp = t.v;
    A.copy(t.vel).divideScalar(-sp); B.copy(t.pos).sub(cam).cross(A).normalize();
    for (let i = 0; i < n; i++) { const q = i / (n - 1), s = 70 + t.trailL * q * q, w = 5 + 26 * Math.sqrt(q); V.copy(t.pos).addScaledVector(A, s); p.setXYZ(i * 2, V.x + B.x * w, V.y + B.y * w, V.z + B.z * w); p.setXYZ(i * 2 + 1, V.x - B.x * w, V.y - B.y * w, V.z - B.z * w); }
    p.needsUpdate = true; const m = t.trail.material; m.opacity = 0.9 * Math.exp(-dc / Math.max(25000, vis * 1.3)); m.color.setScalar(1 - 0.94 * night);
  }

  // TCAS II: closest approach in time and height; TA = "traffic", RA = climb / descend. this.tcas = { state: null | 'TA' | 'climb' | 'descend', t, range (NM), dh (ft) }
  _tcas(dt, P) {
    const T = this.tcas, alt = P.y * FT, agl = (P.y - this._ground(P.x, P.z)) * FT; let best = null;
    const lv = alt < 2350 ? 0 : alt < 5000 ? 1 : alt < 10000 ? 2 : alt < 20000 ? 3 : 4, TA = [[20, 0.3], [25, 0.33], [30, 0.48], [40, 0.75], [45, 1]][lv], RA = [[0, 0], [15, 0.2], [20, 0.35], [25, 0.55], [30, 0.8]][lv];
    if (!P.onGround && agl > 400) for (const t of this.list) {
      if (t.roll || (t.kind === 'dep' && !t.air)) continue;
      const x = (t.pos.x - P.x) / NM, z = (t.pos.z - P.z) / NM, h = (t.pos.y - P.y) * FT, r = Math.hypot(x, z), vx = (t.vel.x - P.vx) / NM, vz = (t.vel.z - P.vz) / NM, vh = (t.vel.y - P.vy) * FT, close = -(x * vx + z * vz) / Math.max(r, 0.01);
      const test = ([tau, dm], zt) => { const tm = close > 0 ? (r - (dm * dm) / Math.max(r, dm)) / close : 1e9, tv = h * vh < 0 ? -h / vh : 1e9; if (!(r < dm || tm < tau) || !(Math.abs(h) < zt || tv < tau)) return false; const cp = clamp(-(x * vx + z * vz) / Math.max(1e-9, vx * vx + vz * vz), 0, 60); return Math.hypot(x + vx * cp, z + vz * cp) < Math.max(dm * 1.6, 0.6); };
      const lvl = agl > 1000 && RA[0] && test(RA, 600) ? 2 : test(TA, 850) ? 1 : 0; if (lvl && (!best || lvl > best.lvl || r < best.r)) best = { lvl, t, r, h, hc: h + vh * 20 };
    }
    if (!best) { if (T.state) { T.off = (T.off || 0) + dt; if (T.off > 3) { T.clear = T.state !== 'TA'; T.state = T.t = null; T.off = 0; } } return; }
    T.off = 0; Object.assign(T, { t: best.t, range: best.r, dh: best.h });
    if (best.lvl === 2) { if (T.state !== 'climb' && T.state !== 'descend') T.state = best.hc > 0 && agl > 1800 ? 'descend' : 'climb'; } else if (!T.state) T.state = 'TA';
  }
}
const V = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), FW = new THREE.Vector3();
function dot() { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(0.35, '#ffffffc0'); r.addColorStop(1, '#fff0'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); }
