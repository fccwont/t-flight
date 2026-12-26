// Ground services for the player's aircraft: fuel truck, catering, stairs + bus, baggage / cargo loader, called from the
// "Yer hizmetleri" window (Shift+G). The vehicles are the airport generator's own models (aptgse.js). Where the airport has a
// ground handling garage (depot.js: Esenboga) they stand in its bays, drive over the apron to a free holding place near the
// stand, from there round the nose to their door, work, and drive back; elsewhere they wait at the holding place.
//   new GroundServices({ scene, fm, sys, world, kind, message })   .update(dt)  .call(id)  .dismiss(id)  .list()
//   tugSpot(): a waiting place for the pushback tug (sim/aircraft/jet/pushback.js) at airports without a GSE garage
import * as THREE from 'three';
import { GSE_AC, gseGeo, gseMaterials, crewGeometry, footprint, obb, obbHit, acBoxes } from './aptgse.js';
import { fgReady, loadFGSE } from './fgse.js';
import { Road } from './depot.js';
import { PlayerBridge } from './jetway.js';

const LEN = { a320: 37.6, b737: 39.5, b77f: 64.45, b779: 78.05, b744: 70.9, a380: 72.7, concorde: 61.7, an225: 84 };
const SPAN = { sr22: 11.68, pa18: 10.73, g115: 10.0, cap10: 8.06, ea300: 8.0, a320: 34.1, b737: 35.9, b77f: 64.8, b779: 71.9, b744: 65.4, a380: 79.8, concorde: 25.6, an225: 88.4, lj35: 12, g120tp: 10.31, sf50: 11.8, c402: 13.45, b58: 11.53, b350: 17.65, c172: 11 };
// types the airport generator does not park (same fields as GSE_AC; doors as fractions of the length from the nose tip)
const EXTRA = {
  concorde: { hw: 1.45, L1: 0.13, cat: 0.13, sill: 4.9, fc: 0.27, cs: 2.6, fuel: [0.42, 13], ng: 0.29, eng: [], wide: false },
  an225: { hw: 3.6, L1: 0.12, cat: 0.12, sill: 4.4, fc: 0.2, cs: 2.4, fuel: [0.3, 18.5], ng: 0.17, eng: [[0.37, 12]], wide: true },
};
// the player's own models: forward doors as measured on the painted outlines, metres in the _frame() scale (which starts a
// little ahead of the real nose tip). L1 / R1 door centres, dw half width there, sill, fc / cs forward cargo door + its sill
const OWN = {
  a320: { L1: 5.0, dw: 1.9, sill: 3.55 }, b737: { L1: 5.68, dw: 1.72, sill: 2.9 },
  b779: { L1: 7.6, dw: 2.7, sill: 4.93, fc: 12.5, cs: 2.7 }, b77f: { L1: 7.13, dw: 2.7, sill: 4.98, fc: 12.1, cs: 2.75 },
  b744: { L1: 9.17, dw: 2.9, sill: 4.77, fc: 12.9, cs: 2.8 }, a380: { L1: 7.4, dw: 2.95, sill: 5.36, fc: 12.5, cs: 3.05 },
  concorde: { L1: 12.3, R1: 11.65, dw: 1.05, sill: 3.97 }, an225: { L1: 14.3, dw: 3.4 },
};
const SMALL = { cap10: { L: 7.16, hw: 0.53, fuel: [0.3, 3.2], ng: 0.94 }, ea300: { L: 6.96, hw: 0.4, fuel: [0.3, 3.2], ng: 0.94 }, g115: { L: 7.54, hw: 0.54, fuel: [0.33, 4.4], ng: 0.12 }, pa18: { L: 6.88, hw: 0.42, fuel: [0.32, 4.4], ng: 0.94 }, sr22: { L: 7.92, hw: 0.62, fuel: [0.33, 5.0], ng: 0.12 }, g120tp: { L: 8.42, hw: 0.6, fuel: [0.36, 5.6], ng: 0.17 }, sf50: { L: 9.4, hw: 0.85, fuel: [0.42, 7], ng: 0.14 }, c402: { L: 11.1, hw: 0.8, fuel: [0.36, 8.2], ng: 0.1 }, b58: { L: 9.09, hw: 0.55, fuel: [0.35, 6.4], ng: 0.08 }, b350: { L: 14.22, hw: 0.75, fuel: [0.36, 6.2], ng: 0.08 }, lj35: { L: 14.8, hw: 0.9, fuel: [0.35, 7.5], ng: 0.17 }, c172: { L: 8.3, hw: 0.7, fuel: [0.15, 6.5], ng: 0.12 } };
const WHITE = [0.95, 0.95, 0.94], YEL = [0.95, 0.72, 0.08], VEST = [0.72, 1, 0.02];
const ease = (t) => t * t * (3 - 2 * t), lerp = (a, b, t) => a + (b - a) * t;
const yawOf = (ux, uz) => Math.atan2(-ux, -uz); // vehicle front = local -z
const near = (a, b) => { const d = a.hx + a.hz + b.hx + b.hz; return Math.abs(a.x - b.x) < d && Math.abs(a.z - b.z) < d; };
const hit = (a, b) => near(a, b) && obbHit(a, b);
const V2 = (x, z) => new THREE.Vector3(x, 0, z);

function seg(points, reverse, vmax) {
  const c = points.bezier ? new THREE.CubicBezierCurve3(...points) : new THREE.CatmullRomCurve3(points, false, 'centripetal');
  // evenly spaced points every ~0.5 m (getSpacedPoints does the same ten times slower, and planning needs thousands)
  let chord = 0; for (let i = 1; i < points.length; i++) chord += points[i].distanceTo(points[i - 1]);
  const m = Math.max(12, Math.ceil(chord * 0.8)), raw = [], cum = [0];
  for (let i = 0; i <= m; i++) { raw.push(c.getPoint(i / m)); if (i) cum.push(cum[i - 1] + raw[i].distanceTo(raw[i - 1])); }
  const len = cum[m], n = Math.max(6, Math.ceil(len / 0.5)), pts = [];
  for (let i = 0, k = 0; i <= n; i++) { const d = (len * i) / n; while (k < m - 1 && cum[k + 1] < d) k++; pts.push(raw[k].clone().lerp(raw[k + 1], Math.min(1, (d - cum[k]) / Math.max(1e-6, cum[k + 1] - cum[k])))); }
  return { pts, len, reverse, vmax };
}
// reversing curve: leaves a (heading ha) moving -ha, stops at b with heading hb
function back(a, ha, b, hb, k1, k2) {
  const p = [a, a.clone().addScaledVector(ha, -k1), b.clone().addScaledVector(hb, k2), b];
  p.bezier = true;
  return seg(p, true, 1.6);
}

class Vehicle {
  constructor(owner, key, col, lift = null) {
    Object.assign(this, { o: owner, key, col, lift, h: 0 });
    this.mesh = new THREE.InstancedMesh(gseGeo(this._key(0)), owner.mats.inst, 1);
    this.mesh.setMatrixAt(0, new THREE.Matrix4());
    this.mesh.setColorAt(0, new THREE.Color(...col));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    owner.group.add(this.mesh);
    this.pos = V2(0, 0); this.dir = V2(0, -1);
    this.route = null;
  }
  // platforms (catering box, stairs, loader) travel low and rise at the door: lift = [low, high] in metres
  _key(k) { return this.lift ? `${this.key}@${lerp(this.lift[0], this.lift[1], k).toFixed(1)}` : this.key; }
  raise(k) { const n = this._key(k); if (n !== this._cur) { this._cur = n; const g = (this.mesh.geometry = gseGeo(n)); this.mesh.material = g.userData.fg ? this.o.mats.fg : this.o.mats.inst; } this.h = k; }
  place(p, d) {
    this.pos.copy(p); this.dir.copy(d);
    this.mesh.position.set(p.x, this.o.world.groundAt(p.x, p.z).height, p.z);
    this.mesh.rotation.y = yawOf(d.x, d.z);
  }
  box(p = this.pos, d = this.dir, pad = 0.1) { return obb(this._cur || this._key(0), p.x, p.z, yawOf(d.x, d.z), pad); }
  go(segs, done) {
    // sweep: the ground the vehicle covers, a box every ~2 m: [segment, distance, box]
    const sweep = [];
    segs.forEach((g, i) => { const n = g.pts.length - 1, st = Math.max(1, Math.round((2 * n) / g.len)); for (let k = 0; k < n; k += st) { const q = g.pts[k + 1].clone().sub(g.pts[k]).setY(0).normalize(); if (g.reverse) q.negate(); sweep.push([i, (k / n) * g.len, this.box(g.pts[k], q, 0.35)]); } });
    this.route = { segs, i: 0, s: 0, v: 0, pause: 0.5 + Math.random(), done, sweep, off: false, look: 0, wait: 0 };
  }
  // between the garage and the holding place: no clearance beforehand, it looks ahead and stops behind / for others
  goRoad(segs, done) {
    const N = this.o.F.N, sweep = [];
    segs.forEach((g, i) => { const n = g.pts.length - 1, st = Math.max(1, Math.round((3 * n) / g.len)); for (let k = 0; k < n; k += st) if (g.pts[k].distanceToSquared(N) < 130 ** 2) { const q = g.pts[k + 1].clone().sub(g.pts[k]).setY(0).normalize(); if (g.reverse) q.negate(); sweep.push([i, (k / n) * g.len, this.box(g.pts[k], q, 0.35)]); } });
    this.route = { segs, i: 0, s: 0, v: 0, pause: 0.3 + Math.random() * 2, done, sweep, off: true, look: 0, wait: 0, road: true, held: 0, pass: 0, stop: false };
  }
  // boxes of the next `reach` metres of the way
  _next(reach, pad) {
    const r = this.route, out = [];
    for (let i = r.i, s0 = -r.s; i < r.segs.length && s0 < reach; s0 += r.segs[i].len, i++) {
      const g = r.segs[i], n = g.pts.length - 1;
      for (let d = Math.max(1.5, s0 + 0.5); d <= Math.min(reach, s0 + g.len); d += 2) { const k = Math.min(n - 1, Math.floor(((d - s0) / g.len) * n)), q = g.pts[k + 1].clone().sub(g.pts[k]).setY(0).normalize(); if (g.reverse) q.negate(); out.push(this.box(g.pts[k], q, pad)); }
    }
    return out;
  }
  _ahead(r, dt) { // must it stop? Somebody stands within the stopping distance, or one with the right of way is about to cross
    if (r.pass > 0) { r.pass -= dt; return false; }
    if ((r.look -= dt) <= 0) {
      r.look = 0.2;
      const mine = this._next(4 + r.v * 0.7 + (r.v * r.v) / 6, 0.4), me = this.box(this.pos, this.dir, 0), F = this.o.fleet, no = F.indexOf(this);
      r.stop = F.some((w, i) => {
        if (w === this || !w.mesh.visible || w.pos.distanceToSquared(this.pos) > 70 ** 2) return false;
        const B = w.box(w.pos, w.dir, 0);
        if (mine.some((q) => hit(B, q)) && !(hit(me, B) && no < i)) return true;
        if (!w.route?.off || (w.route.road && i > no)) return false; // (the one further down the list gives way on the road; working vehicles always go first)
        const its = w._next(w.route.road ? 16 : 40, 0.4);
        return !its.some((q) => hit(me, q)) && mine.some((q) => its.some((k) => hit(q, k)));
      });
    }
    if (!r.stop) { r.held = 0; return false; }
    if ((r.held += dt) > 25) { r.held = 0; r.pass = 4; r.stop = false; } // (two waiting for each other)
    return r.stop;
  }
  get left() { const r = this.route; return r.sweep.filter(([i, d]) => i > r.i || (i === r.i && d > r.s - 2)).map((q) => q[2]); }
  get eta() { const r = this.route; if (!r) return 0; let t = 0; for (let i = r.i; i < r.segs.length; i++) t += (r.segs[i].len - (i === r.i ? r.s : 0)) / (r.segs[i].vmax * 0.8) + 1; return t; }
  drive(dt) {
    const r = this.route;
    if (!r) return;
    if ((r.pause -= dt) > 0) return;
    if (r.road && r.gate) { // out of the garage one after the other
      if (this.o.fleet.some((w) => w !== this && w.bay && w.route?.road && !w.route.gate && w.route.i === 0 && w.route.gated && w.route.s < 42)) return;
      if ((r.held += dt) < 240 && this.after.some((w) => w.sv.act?.includes(w) && ((w.sv.state === 'coming' && w.pos.distanceTo(w.tgt.p) > 0.5) || (this.gone.includes(w) && w.busy)))) return;
      r.gate = false; r.gated = r.off = true; r.held = 0;
    }
    if (!r.off) { // sets off only when its way does not cross that of a vehicle already on the move
      if ((r.look -= dt) > 0) return;
      r.look = 0.5;
      if (!this.o._clearToGo(this)) return;
      r.off = true;
    }
    const g = r.segs[r.i], n = g.pts.length - 1, vT = r.road && this._ahead(r, dt) ? 0 : Math.min(g.vmax, Math.sqrt(1.8 * Math.max(0, g.len - r.s)) + 0.2);
    r.v += Math.max(-(r.road ? 4 : 2.5) * dt, Math.min(1.3 * dt, vT - r.v));
    r.s = Math.min(g.len, r.s + r.v * dt);
    const f = (r.s / g.len) * n, i = Math.min(n - 1, Math.floor(f)), a = g.pts[i], b = g.pts[i + 1], d = b.clone().sub(a).setY(0);
    if (d.lengthSq() > 1e-8) { d.normalize(); if (g.reverse) d.negate(); } else d.copy(this.dir);
    // (the body follows the path tangent, smoothed)
    const m = this.dir.clone().lerp(d, Math.min(1, dt * 6)); if (m.lengthSq() < 1e-4) m.copy(d);
    this.place(a.clone().lerp(b, f - i), m.normalize());
    if (r.s >= g.len - 1e-3) { r.i++; r.s = r.v = 0; r.pause = 0.6; r.look = 0; if (r.i >= r.segs.length) { this.route = null; r.done?.(); } }
  }
}

export class GroundServices {
  constructor({ scene, fm, sys, world, kind, message }) {
    Object.assign(this, { scene, fm, sys, world, kind, message });
    this.mats = gseMaterials(world.aptGen || null);
    this.fgWait = !fgReady(); if (this.fgWait) loadFGSE().then(() => { this.fgWait = false; }); // (plan with the real models' sizes)
    this.group = new THREE.Group(); this.group.name = 'groundServices';
    scene.add(this.group);
    this.T = GSE_AC[kind] || EXTRA[kind] || null;
    if (this.T) { const o = { ...OWN[kind] }; o.R1 ??= o.L1; for (const k of ['L1', 'R1', 'fc']) if (o[k]) o[k] /= LEN[kind]; this.T = { ...this.T, ...o }; }
    this.S = this.T || SMALL[kind] || SMALL.c172;
    this.L = LEN[kind] || this.S.L; this.span = SPAN[kind] || 12;
    this.still = 0; this.at0 = null; this.ready = false;
    this.fuelGoal = null;
    this.jet = new PlayerBridge(scene, world, message);
    const T = this.T;
    this.sv = { fuel: { name: 'Yakıt', v: [new Vehicle(this, T?.wide ? 'disp' : 'fuel', WHITE)] } };
    if (T) {
      Object.assign(this.sv, {
        stairs: { name: T.cargo ? 'Merdiven' : 'Merdiven ve otobüs', hold: true, v: [new Vehicle(this, 'stairs', WHITE, [Math.min(2.4, T.sill), T.sill])] },
        cater: { name: 'İkram', time: 45, v: [new Vehicle(this, 'cater', WHITE, [0, T.sill])] },
        bags: { name: T.cargo ? 'Kargo yükleme' : 'Bagaj', time: 60, crew: true, v: [new Vehicle(this, T.wide ? 'kLoader' : 'belt', YEL, [Math.min(1.1, T.cs), T.cs]), new Vehicle(this, T.wide ? 'uldTrain' : 'bagTrain', YEL)] },
      });
      if (!T.cargo) this.sv.stairs.v.push(new Vehicle(this, 'bus', [0.82, 0.88, 0.97]));
    }
    for (const s of Object.values(this.sv)) { s.state = 'idle'; s.t = 0; for (const v of s.v) v.sv = s; }
    const at = (id, i) => this.sv[id]?.v[i];
    this.fleet = [at('stairs', 0), at('cater', 0), at('bags', 0), at('fuel', 0), at('bags', 1), at('stairs', 1)].filter(Boolean); // right of way
  }
  get all() { return Object.values(this.sv); }
  _clearToGo(v) { const w = this._blocker(v); v.waitsFor = w; return !w; }
  _blocker(v) { // the vehicle it has to wait for, or null
    const mine = v.left, r = v.route;
    // something stands in the way: wait for it (until it has done its work; one that waits itself: 30 s at most)
    r.wait += 0.5;
    let w = this.fleet.find((w) => w !== v && w.mesh.visible && !w.route?.off && (r.wait < (w.busy && !w.route ? 240 : w.bay && w.sv.state === 'coming' ? 150 : 30) || w.route?.wait < 30) && mine.some((q) => hit(q, w.box(w.pos, w.dir, 0))));
    if (w) return w;
    // the first of a pair sets off only when its partner can follow: otherwise each could end up waiting for the other
    if (r.mate && r.wait < 240 && (w = this.fleet.find((w) => w !== v && w !== r.mate[0] && w.busy && w.mesh.visible && r.mate[1].some((q) => (!w.route?.off && hit(q, w.box(w.pos, w.dir, 0))) || (w.busy === 'in' && hit(q, w.tgt.B)))))) return w;
    return this.fleet.find((w) => w !== v && w.route?.off && ((w.route.road ? w._next(55, 0.35) : w.left).some((B) => mine.some((q) => obbHit(q, B))) || obbHit(mine[0], w.box()))) || null;
  }
  get busy() { return this.jet.busy || this.all.some((s) => s.state !== 'idle'); }
  reset() { this.jet.reset(); for (const s of this.all) { s.state = 'idle'; s.t = 0; if (s.men) s.men.visible = false; for (const v of s.v) { v.route = v.staged = null; v.busy = v.onRoad = false; v.mesh.visible = false; } } this.ready = this._replan = false; this._job = this.tug = this._queue = null; this.at0 = null; this.still = 0; }

  // aircraft frame: nose tip N, forward f, starboard r; at(fraction of the length, metres to starboard)
  _frame() {
    const fm = this.fm, g = fm.spec.gear.find((q) => q.steer) || fm.spec.gear[0], q = new THREE.Quaternion(...fm.q);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q).setY(0).normalize(), r = V2(-f.z, f.x);
    const N = new THREE.Vector3(...g.pos).applyQuaternion(q).add(new THREE.Vector3(...fm.pos)).setY(0).addScaledVector(f, this.S.ng * this.L);
    return { N, f, r, at: (k, s) => N.clone().addScaledVector(f, -k * this.L).addScaledVector(r, s) };
  }
  // solid things around: parked aircraft, their equipment, bridges, masts, buildings, own fuselage + engines
  _obstacles(F) {
    const gen = this.world.aptGen, out = [];
    let R = null, rings = [];
    if (gen) for (const b of gen.built.values()) {
      if (Math.hypot(b.a.x - F.N.x, b.a.z - F.N.z) > (b.a._radius || 4000) + 1500) continue;
      const near = (x, z) => Math.hypot(x - F.N.x, z - F.N.z) < 230;
      if (!R && b.R.at(F.N.x, F.N.z)) R = b.R;
      for (const p of b.place || []) if (near(p.x, p.z)) out.push(...acBoxes(p, gen.models[p.m], GSE_AC[p.m] || GSE_AC.a320).filter((o) => o.kind !== 'tail'));
      for (const v of b.gse?.V || []) if (!v.small && v.B && near(v.x, v.z)) out.push(v.B);
      for (const q of b.bridgeFeet || []) if (near(q.x, q.z) && !(this.jet.j && q.j === this.jet.j)) out.push({ h: 99, ...q });
      for (const [x, z, m] of b.mastFeet || []) if (near(x, z)) out.push({ x, z, ax: [1, 0], az: [0, 1], hx: m + 0.4, hz: m + 0.4, h: 99 });
      rings = rings.concat((b.bldRings || []).filter((g) => g.some(([x, z]) => near(x, z))));
    }
    const own = this.T ? acBoxes({ x: F.N.x, z: F.N.z, dx: F.f.x, dz: F.f.z }, { len: this.L, span: this.span }, this.T).filter((o) => o.kind !== 'tail') : [];
    for (const q of this.jet.feet || []) out.push({ h: 99, ...q });
    const pip = (g, x, z) => { let c = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) { const [xi, zi] = g[i], [xj, zj] = g[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    return { out, own, bad: (x, z) => (R && (R.at(x, z) === 0 || R.at(x, z) === 3)) || rings.some((g) => pip(g, x, z)) };
  }
  // where every vehicle works (all services together, so nothing overlaps when they are called at once)
  _targets(F) {
    const { f, r, at } = F, S = this.S, T = this.T, aft = f.clone().negate(), port = r.clone().negate();
    const nose = (key, p, u) => p.clone().addScaledVector(u, footprint(key).z0); // front end at p, heading u
    // a passenger bridge within reach takes the place of the stairs and the bus
    if (T && !T.cargo) { this.jet.reset(); const q0 = this._obstacles(F), solid = [...q0.own.filter((k) => k.kind !== 'fus'), ...q0.out.filter((k) => !k.j)]; this.jet.find(F, T, (B) => solid.some((k) => hit(B, k))); }
    const o = this._obstacles(F), used = [];
    const boxOf = (key, p, d) => obb(key, p.x, p.z, yawOf(d.x, d.z), 0.2);
    const free = (key, p, d, touch) => { const B = boxOf(key, p, d); return !used.some((q) => obbHit(B, q)) && !o.out.some((q) => !(q.clr && B.h < q.clr) && obbHit(B, q)) && !o.own.some((q) => !(touch && q.kind === 'fus') && !(q.clr && B.h < q.clr) && obbHit(B, q)) && !o.bad(p.x, p.z); };
    const put = (v, cand, touch) => { const key = v._key(1), c = cand.find((q) => free(key, q.p, q.d, touch)) || null; v.tgt = c; if (c) used.push((c.B = boxOf(key, c.p, c.d))); return !!c; };
    if (T) {
      const [st, bus] = this.sv.stairs.v, [ct] = this.sv.cater.v, [ld, tr] = this.sv.bags.v;
      if (this.jet.j) { st.tgt = null; if (bus) bus.tgt = null; }
      else put(st, [{ p: nose(st._key(1), at(T.L1, -(T.dw + 0.25)), r), d: r.clone(), kind: 'nose' }], true);
      const ck = ct._key(1), R1 = T.R1;
      if (fgReady()) put(ct, [R1, R1 + 0.02].map((k) => ({ p: nose(ck, at(k, T.dw + 0.25), port), d: port.clone(), kind: 'nose' })), true); // (docks with the bridge over its cab)
      else put(ct, [R1, R1 + 0.02].map((k) => ({ p: at(k, T.dw + 0.25).addScaledVector(r, footprint(ck).z1), d: r.clone(), kind: 'tail' })), true);
      const lk = ld._key(1), fp = footprint(lk);
      put(ld, [T.fc, T.fc + 0.02, T.fc + 0.045].map((k) => ({ p: nose(lk, at(k, T.hw + 0.2), port), d: port.clone(), kind: 'nose', k })), true);
      this._putFuel(put, at, aft, S);
      const lat = T.hw + fp.z1 - fp.z0 + (T.wide ? 5.5 : 3.6), lk0 = ld.tgt?.k ?? T.fc;
      put(tr, [0, 3, 6, 10].flatMap((e) => (T.wide && fgReady() ? [10.5, 13, 8] : [3.8, 6, 9]).map((m) => ({ p: at(lk0 + m / this.L, lat + e), d: aft.clone(), kind: 'par' }))));
      if (bus && !this.jet.j) put(bus, (T.wide ? [19, 22, 25, 29] : fgReady() ? [17.5, 20, 23, 26] : [13, 16, 19, 22]).flatMap((s) => [0.12, 0.2, 0.05].map((k) => ({ p: at(k, -(T.hw + s)), d: aft.clone(), kind: 'par' }))));
    }
    if (!T) this._putFuel(put, at, aft, S);
    for (const v of this.sv.stairs?.v || []) if (v.tgt) v.tgt.B.stay = true;
    this._used = used; this._obs = o;
    return o;
  }
  _putFuel(put, at, aft, S) { // clear of the lane to the forward doors (belt loader, catering truck reach ~10 m out)
    // narrow bodies: outboard, just ahead of the starboard wing
    const nb = this.T && !this.T.wide && this.kind !== 'concorde', fk = nb ? 0.395 : S.fuel[0], fs = nb ? 16 : this.T?.wide && fgReady() ? Math.sign(S.fuel[1]) * Math.max(Math.abs(S.fuel[1]), S.hw + 15.6) : S.fuel[1], sg = Math.sign(fs), e0 = 0;
    put(this.sv.fuel.v[0], [0, 2, 4, 7, 10].flatMap((e) => [[fk, fs + sg * (e + e0)], [fk, -fs - sg * (e + e0)]]).map(([k, s]) => ({ p: at(k, s), d: aft.clone(), kind: 'par' })));
  }
  _toDoor(F, from, dir, t) { // staging place -> door
    const { f, r, N } = F, lat = (p) => p.clone().sub(N).dot(r), al = (p) => p.clone().sub(N).dot(f);
    const side = Math.sign(lat(t.p)) || 1, P = [], out = r.clone().multiplyScalar(side), end = [];
    let pre = null;
    if (t.kind === 'nose') { pre = t.p.clone().addScaledVector(t.d, -9); P.push(pre.clone().addScaledVector(f, 4).addScaledVector(t.d, -4), pre, t.p.clone().addScaledVector(t.d, -4.5), t.p.clone()); }
    else if (t.kind === 'par') P.push(t.p.clone().addScaledVector(f, Math.max(10, 6 - al(t.p))), t.p.clone().addScaledVector(f, 5), t.p.clone());
    else { // across the front of the nose, then back in with a slight S (the lane further out belongs to the bag train)
      const a = t.p.clone().addScaledVector(out, 12).addScaledVector(f, Math.max(8, 3.6 - al(t.p)));
      P.push(a.clone().addScaledVector(out, -15).addScaledVector(f, 7), a.clone().addScaledVector(out, -7).addScaledVector(f, 2), a);
      end.push(back(a, out, t.p.clone(), t.d, 5, 7));
    }
    // round the nose when the vehicle waits on the other side or behind it
    const way = [];
    if (Math.sign(lat(from)) !== side && al(from) < 22) way.push(N.clone().addScaledVector(f, 13).addScaledVector(out, -9), N.clone().addScaledVector(f, 14).addScaledVector(out, 7));
    else if (al(from) < 0) way.push(N.clone().addScaledVector(f, 6).addScaledVector(out, Math.max(12, Math.abs(lat(P[0])) + 3)));
    const pts = [from.clone(), ...way, ...P], segs = [], d1 = pts[1].clone().sub(from).normalize();
    if (dir.dot(d1) < 0.5) { // turn round first: back up, swinging the front towards the way out
      const b = from.clone().addScaledVector(d1, -5).addScaledVector(dir, -3);
      segs.push(back(from.clone(), dir, b, d1, 4, 4)); pts[0] = b;
    }
    segs.push(seg(pts, false, 6));
    return segs.concat(end);
  }
  _toHome(F, t, home, hd0) {
    const { f, r, N } = F, lat = (p) => p.clone().sub(N).dot(r), al = (p) => p.clone().sub(N).dot(f);
    const side = Math.sign(lat(t.p)) || 1, hs = Math.sign(lat(home)) || 1, out = r.clone().multiplyScalar(side);
    const segs = [], over = hs !== side && al(home) < 22 ? [N.clone().addScaledVector(f, 14).addScaledVector(out, 4), N.clone().addScaledVector(f, 13).addScaledVector(out, -10)] : [];
    let a;
    if (t.kind === 'nose') { a = t.p.clone().addScaledVector(t.d, -10).addScaledVector(f, -2.5); segs.push(back(t.p.clone(), t.d, a, f, 6, 3)); a = [a, a.clone().addScaledVector(f, 7)]; }
    else if (t.kind === 'par') { const hd = r.clone().multiplyScalar(hs), b = t.p.clone().addScaledVector(f, Math.max(14, 12 - al(t.p))).addScaledVector(hd, -3); segs.push(back(t.p.clone(), t.d, b, hd, 8, 4)); a = [b, b.clone().addScaledVector(hd, 5)]; }
    else a = [t.p.clone(), t.p.clone().addScaledVector(out, 2.5), t.p.clone().addScaledVector(out, 7).addScaledVector(f, 6), t.p.clone().addScaledVector(out, 7.5).addScaledVector(f, Math.max(13, 5 - al(t.p)))];
    // parks as it stood before: straight in when that fits, otherwise past the place and back into it
    const pts = [...a, ...over], inn = home.clone().sub(pts[pts.length - 1]).normalize();
    if (inn.dot(hd0) > 0.6) segs.push(seg([...pts, home.clone().addScaledVector(hd0, -5), home.clone()], false, 6));
    else {
      const w = V2(-hd0.z, hd0.x); if (w.dot(inn) < 0) w.negate();
      const e = home.clone().addScaledVector(hd0, 8).addScaledVector(w, 7);
      segs.push(seg([...pts, e.clone().addScaledVector(w, -6), e], false, 6), back(e, w, home.clone(), hd0, 5, 5));
    }
    return segs;
  }
  // free place in view near the stand, on the apron, whose way to the aircraft crosses the fewest obstacles
  *_spot(F, key, o, taken, side = 0, rMin = 26, tgt = null) {
    const { N, f, r } = F, fp = footprint(key);
    let best = null;
    const all = [];
    for (let d = rMin; d <= 125; d += 9) for (let an = -115; an <= 115; an += 10) {
      if (an % 3 === 0) yield;
      const A = an * Math.PI / 180, u = f.clone().multiplyScalar(Math.cos(A)).addScaledVector(r, Math.sin(A)), p = N.clone().addScaledVector(u, d);
      if (Math.abs(an) > 80 && Math.abs(p.clone().sub(N).dot(r)) < this.span / 2 + 9) continue;
      const cost0 = d + (side && Math.sign(an) !== side ? 14 : 0);
      if (!tgt && best && cost0 >= best.cost) continue;
      for (const dir of [u.clone().negate(), V2(-u.z, u.x), V2(u.z, -u.x)]) {
        const B = obb(key, p.x, p.z, yawOf(dir.x, dir.z), 0.7);
        let bad = false;
        for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) if (o.bad(B.x + B.ax[0] * B.hx * sx + B.az[0] * B.hz * sz, B.z + B.ax[1] * B.hx * sx + B.az[1] * B.hz * sz)) bad = true;
        if (bad || taken.some((q) => hit(B, q)) || (this._lanes || []).some((q) => hit(B, q)) || o.out.some((q) => hit(B, q))) continue;
        let hits = 0;
        const goal = N.clone().addScaledVector(f, 13), L = p.distanceTo(goal);
        for (let s = fp.z1 - fp.z0; s < L; s += 4) { const q = p.clone().lerp(goal, s / L), C = { x: q.x, z: q.z, ax: [1, 0], az: [0, 1], hx: 1.6, hz: 1.6, h: 3.4 }; if (o.bad(q.x, q.z)) hits += 2; if (o.out.some((k) => !(k.clr && k.clr > 3.6) && hit(C, k))) hits++; }
        const cost = cost0 + hits * 25;
        const c = { cost, p, d: dir, B };
        if (tgt) all.push(c);
        if (!best || cost < best.cost) best = c;
      }
    }
    if (!tgt || !all.length) return best;
    // the best few: drive the real way there and back and count what it touches
    all.sort((a, b) => a.cost - b.cost);
    let pick = null;
    for (const c of all.slice(0, 90)) {
      if (pick && c.cost >= pick.c2) break;
      yield;
      // (blocked by a waiting vehicle: 60 a step, by one at its door: 8, the others then wait for it)
      let sum = c.cost, home = 0;
      const top = pick ? pick.c2 : 1e9;
      way: for (const g of this._toDoor(F, c.p, c.d, tgt).concat(this._toHome(F, tgt, c.p, c.d))) {
        const st = Math.max(1, Math.round((/Train/.test(key) ? 0.8 : 1.6) / (g.len / (g.pts.length - 1))));
        for (let i = 0; i + 1 < g.pts.length; i += st) {
          const a = g.pts[i], q = g.pts[i + 1].clone().sub(a).setY(0).normalize(); if (g.reverse) q.negate();
          if (o.bad(a.x, a.z)) sum += 60;
          const B = obb(key, a.x, a.z, yawOf(q.x, q.z), 0.45);
          if (taken.some((k) => k !== tgt.B && !this._used.includes(k) && hit(B, k))) { sum += 60; home++; }
          if (a.distanceTo(tgt.p) >= 4) {
            if (o.out.some((k) => !(k.clr && B.h < k.clr) && hit(B, k)) || o.own.some((k) => !(k.clr && B.h < k.clr) && hit(B, k))) sum += 60;
            const u = this._used.find((k) => k !== tgt.B && hit(B, k)); if (u) sum += u.stay && !tgt.B.stay ? 40 : 8; // (stairs and bus stay for good)
          }
          if (sum >= top) break way;
        }
      }
      if (sum < top) { c.c2 = sum; c.hits = home; pick = c; }
    }
    return pick;
  }
  *_layout() {
    const F = (this.F = this._frame()), o = this._targets(F), n = this.fleet.length;
    // waiting places are handed out one after the other; when somebody's way ends up blocked, try another order
    let best = null;
    for (const ord of [this.fleet, this.fleet.slice().reverse(), ...[n >> 1, 1, n - 1].map((k) => [...this.fleet.slice(k), ...this.fleet.slice(0, k)])]) {
      const P = yield* this._places(F, o, ord);
      if (!best || P.hits < best.hits) best = P;
      if (!best.hits) break;
    }
    this.tug = best.tug; this._hits = best.hits;
    for (const v of this.fleet) {
      const h = (v.home = best.home.get(v) || null);
      v.mesh.visible = !!h;
      v._cur = null; v.raise(0);
      if (h) v.place(h.p, h.d);
    }
    yield* this._garage(F, o);
    this.at0 = F.N.clone(); this.ready = true;
  }
  *_places(F, o, order) {
    const taken = this._used.slice(), home = new Map();
    let tug = null, hits = 0;
    this._lanes = [];
    // the ground every vehicle needs to back away from the aircraft stays free, whoever is placed first
    for (const v of this.fleet) if (v.tgt) { const g = this._toHome(F, v.tgt, v.tgt.p.clone().addScaledVector(F.f, 60), F.f)[0], key = v._key(0); if (g.reverse) for (let i = 0; i + 1 < g.pts.length; i += 3) { const q = g.pts[i].clone().sub(g.pts[i + 1]).setY(0).normalize(); this._lanes.push(obb(key, g.pts[i].x, g.pts[i].z, yawOf(q.x, q.z), 0.5)); } }
    if (this.T) { const s = yield* this._spot(F, 'tugTBL', o, taken, 0, 34); if (s) { taken.push(s.B); tug = { pos: s.p, dir: s.d }; } }
    for (const v of order) {
      if (!v.tgt) continue;
      const key = v._key(0), h = yield* this._spot(F, key, o, taken, Math.sign(v.tgt.p.clone().sub(F.N).dot(F.r)), 26, v.tgt);
      if (!h) { hits += 50; continue; }
      home.set(v, h); taken.push(h.B); hits += h.hits || 0;
      // the ways of the vehicles placed so far stay free of the next waiting places
      for (const g of this._toDoor(F, h.p, h.d, v.tgt).concat(this._toHome(F, v.tgt, h.p, h.d))) for (let i = 0; i + 1 < g.pts.length; i += /Train/.test(key) ? 1 : 3) { const q = g.pts[i + 1].clone().sub(g.pts[i]).setY(0).normalize(); if (g.reverse) q.negate(); this._lanes.push(obb(key, g.pts[i].x, g.pts[i].z, yawOf(q.x, q.z), 0.5)); }
    }
    return { tug, home, hits };
  }
  tugSpot() { return this.tug || null; }
  // garage bays + the ways there and back for every vehicle and the tug (nothing found: they stay at the holding places)
  *_garage(F, o) {
    const t0 = performance.now();
    for (const v of this.fleet) v.bay = null;
    this.garage = null;
    const far = (D) => Math.hypot(D.c.x - F.N.x, D.c.z - F.N.z), tries = [];
    for (const b of this.world.aptGen?.built.values() || []) for (const D of b.depots || []) if (far(D) < 1500) tries.push([b, D]);
    tries.sort((p, q) => far(p[1]) - far(q[1]));
    // the nearest one with a way (the aprons of an airport can be cut off from each other), then with a wider search
    for (const m of [160, 450]) for (const [b, D] of tries) if (yield* this._garageAt(F, o, b, D, m, t0)) return;
  }
  *_garageAt(F, o, b, D, m, t0) {
    const gen = this.world.aptGen, x = [F.N.x, D.front.x], z = [F.N.z, D.front.z], box = [Math.min(...x) - m, Math.min(...z) - m, Math.max(...x) + m, Math.max(...z) + m], within = (q) => q.x > box[0] && q.x < box[2] && q.z > box[1] && q.z < box[3];
    const obs = [...(this.T ? acBoxes({ x: F.N.x, z: F.N.z, dx: F.f.x, dz: F.f.z }, { len: this.L, span: this.span }, this.T) : o.own), ...this._used];
    for (const p of b.place || []) if (within(p)) obs.push(...acBoxes(p, gen.models[p.m], GSE_AC[p.m] || GSE_AC.a320));
    for (const v of b.gse?.V || []) if (!v.small && v.B && within(v)) obs.push(v.B);
    for (const q of b.bridgeFeet || []) if (within(q) && !(this.jet.j && q.j === this.jet.j)) obs.push(q);
    obs.push(...(this.jet.feet || []));
    for (const [px, pz, r] of b.mastFeet || []) obs.push({ x: px, z: pz, ax: [1, 0], az: [0, 1], hx: r + 0.4, hz: r + 0.4 });
    const items = this.fleet.filter((v) => v.home).map((v) => ({ v, key: v._key(0), p: v.home.p, d: v.home.d }));
    if (this.tug) items.push({ v: this.tug, key: 'tugTBL', p: this.tug.pos, d: this.tug.dir });
    for (const it of items) { it.B = obb(it.key, it.p.x, it.p.z, yawOf(it.d.x, it.d.z), 0.5); obs.push(it.B); }
    const R = new Road((px, pz) => b.R.at(px, pz), obs, b.bldRings || [], box);
    yield* R.build();
    if (!items.length || !(yield* R.route(D.front.clone().addScaledVector(D.out, 17), items[0].p))) return false;
    let bad = 0;
    // the tug has the first bay, the others in the order of the fleet
    for (const [i, it] of items.entries()) {
      const bay = it.v === this.tug ? 0 : i + (this.tug ? 1 : 0), fp = footprint(it.key), door = D.door(bay), out = D.out, tug = it.v === this.tug;
      if (bay >= D.n) { bad++; continue; }
      const home = door.clone().addScaledVector(out, tug ? -9 : -1.3 + fp.z0), c0 = door.clone().addScaledVector(out, 17), sg = Math.sign(D.front.clone().sub(door).dot(D.along)) || 1;
      // arrives from behind; with its back to the edge it drives past and backs in
      let end = it.p.clone().addScaledVector(it.d, -(fp.z1 + 5)), last = null;
      const low = (...ps) => Math.min(...ps.map((q) => R.clear(q.x, q.z))), f0 = low(end, it.p.clone().addScaledVector(it.d, -fp.z1));
      if (f0 < 6) {
        const q = it.p.clone().addScaledVector(it.d, fp.z1 - fp.z0 + 4), sd = V2(-it.d.z, it.d.x), o1 = (u) => Math.min(...[2, 5, 9, 13].map((m) => R.clear(q.x - u.x * m, q.z - u.z * m)));
        if (o1(sd.clone().negate()) > o1(sd)) sd.negate();
        q.addScaledVector(sd, 4); const e2 = q.clone().addScaledVector(sd, -10); if (low(q, e2) > f0) { end = e2; last = [q, back(q, sd, it.p.clone(), it.d, 5, 6)]; }
      }
      const from = yield* R.route(c0, end);
      const e = door.clone().addScaledVector(out, 13).addScaledVector(D.along, sg * 9), hd = D.along.clone().multiplyScalar(sg);
      let out0 = it.p.clone().addScaledVector(it.d, -fp.z0 + 7), rev = null, st = it.p.clone();
      const f1 = low(out0, it.p.clone().addScaledVector(it.d, 5));
      if (f1 < 4) { // nose against the edge: back out first, turning to the open side
        const q = it.p.clone().addScaledVector(it.d, -(fp.z1 - fp.z0) - 5), sd = V2(-it.d.z, it.d.x), o1 = (u) => R.clear(q.x + u.x * 12, q.z + u.z * 12);
        if (o1(sd.clone().negate()) > o1(sd)) sd.negate();
        q.addScaledVector(sd, -4); const e2 = q.clone().addScaledVector(sd, 8); if (low(q, e2) > f1) { rev = back(it.p.clone(), it.d, q, sd, 6, 5); st = q; out0 = e2; }
      }
      const back0 = yield* R.route(out0, e.clone().addScaledVector(hd, -20).addScaledVector(out, 6));
      if (!from || !back0) { bad++; continue; }
      const to = [seg([home, door.clone().addScaledVector(out, 6), ...R.smooth([c0, ...from.slice(1)]), last ? last[0] : it.p.clone()], false, 10), ...(last ? [last[1]] : [])];
      const ret = [...(rev ? [rev] : []), seg([st, ...R.smooth(back0), e], false, 10), back(e, hd, home, out, 6, 9)];
      it.v.bay = { p: home, d: out.clone(), to, ret, i: bay };
    }
    // a vehicle whose holding place lies on another one's way leaves the garage only when that one is at its door
    for (const v of this.fleet) { v.after = []; v.gone = []; } // gone: … only when that one has left again (it stands on its way back)
    const L = items.filter((q) => q.v.bay && q.v !== this.tug);
    for (const q of L) {
      q.way = []; q.out = []; const D1 = this._toDoor(F, q.p, q.d, q.v.tgt); for (const g of D1.concat(this._toHome(F, q.v.tgt, q.p, q.d))) for (let i = 0; i + 1 < g.pts.length; i += 3) { const u = g.pts[i + 1].clone().sub(g.pts[i]).setY(0).normalize(); if (g.reverse) u.negate(); (D1.includes(g) ? q.way : q.out).push(obb(q.key, g.pts[i].x, g.pts[i].z, yawOf(u.x, u.z), 0.4)); }
      // … and the last metres to its holding place / the first ones back to the garage
      for (const [segs, list, end] of [[q.v.bay.to, q.way, q.p], [q.v.bay.ret, q.out, q.p]]) for (const g of segs) { const st = Math.max(1, Math.round((1.5 * (g.pts.length - 1)) / g.len)); for (let i = 0; i + 1 < g.pts.length; i += st) if (g.pts[i].distanceToSquared(end) < 45 ** 2) { const u = g.pts[i + 1].clone().sub(g.pts[i]).setY(0).normalize(); if (g.reverse) u.negate(); list.push(obb(q.key, g.pts[i].x, g.pts[i].z, yawOf(u.x, u.z), 0.1)); } }
      yield;
    }
    // (the second vehicle of a service comes after the first in any case: never the other way round)
    const ahead = (v) => (v.sv.v.indexOf(v) > 0 && v.sv.v[0].bay ? [...v.after, v.sv.v[0]] : v.after), waits = (a, b2) => ahead(a).some((c) => c === b2 || waits(c, b2));
    for (const q of L) for (const k of L) if (q !== k) { const on = q.out.some((B) => hit(B, k.B)); if ((on || q.way.some((B) => hit(B, k.B))) && !waits(q.v, k.v)) { k.v.after.push(q.v); if (on && !q.v.sv.hold && q.v.sv !== k.v.sv) k.v.gone.push(q.v); } }
    this.garage = { b, D, R, bad, ms: performance.now() - t0 };
    for (const v of this.fleet) if (v.bay) v.place(v.bay.p, v.bay.d);
    return true;
  }
  // pushback tug: { home, dir, to, ret } (points of its way from the bay to its holding place and back), or null
  tugRoad() { const y = this.tug?.bay; return y ? { home: y.p, dir: y.d, to: y.to, ret: y.ret[y.ret.length - 2].pts } : null; }

  call(id) {
    const s = this.sv[id], fm = this.fm;
    if (!s || s.state !== 'idle') return;
    if (!fm.onGround || Math.hypot(fm.vel[0], fm.vel[2]) > 0.5) return this.message('Yer hizmetleri için uçak yerde ve durmuş olmalı', 2.5, 'bad');
    if (!this.ready) { (this._queue ??= new Set()).add(id); return this.message(`${s.name}: yer ekibi hazırlanıyor, hazır olunca gelecek`, 2.5); }
    if (this.at0.distanceTo(this._frame().N) > 3) {
      if (this.busy) return this.message('Uçak yer değiştirdi, önce diğer araçlar ayrılsın', 3, 'bad');
      this._replan = true; this.ready = false; (this._queue ??= new Set()).add(id); return this.message(`${s.name}: uçak yer değiştirdi, yer ekibi hazırlanınca gelecek`, 3);
    }
    const vs = s.v.filter((v) => v.home && v.tgt);
    if (!vs.length && id === 'stairs' && this.jet.j) return this.message('Bu kapıda körük var, merdivene gerek yok', 3);
    if (!vs.length) return this.message(`${s.name}: burada araç için yer yok, başka bir park yerini dene`, 3, 'bad');
    if (id === 'fuel') { const cap = this.fuelInfo().cap; this.fuelGoal ??= cap; }
    s.state = 'coming'; s.act = vs;
    // one after the other (stairs, then the bus; loader, then the carts), leaving in the opposite order; each from its holding
    // place, where the ones from the garage have to arrive first
    const next = (i) => { const v = vs[i]; if (v.onRoad) { v.staged = () => next(i); return; } v.busy = 'in'; v.go(this._toDoor(this.F, v.pos, v.dir, v.tgt), () => { v.place(v.tgt.p, v.tgt.d); if (i + 1 < vs.length) next(i + 1); else { s.state = 'work'; s.t = 0; this._men(s, true); this.message(`${s.name}: yanaştı`, 1.6); } }); if (!i) mate(); };
    const mate = () => { const m = vs[1]; if (!m || m.after?.includes(vs[0])) return; const r0 = m.route; m.go(this._toDoor(this.F, m.home.p, m.home.d, m.tgt)); vs[0].route.mate = [m, m.route.sweep.map((q) => q[2])]; m.route = r0; };
    const far = vs.filter((v) => v.bay);
    for (const v of far) { v.onRoad = true; v.goRoad(v.bay.to, () => { v.place(v.home.p, v.home.d); v.onRoad = false; const f = v.staged; v.staged = null; f?.(); }); v.route.gate = true; v.route.off = false; }
    next(0);
    this.message(`${s.name} ${far.length ? 'garajdan çıkıyor' : 'geliyor'}, ~${Math.round(Math.max(...vs.map((v) => v.eta)))} sn`, 2.5);
  }
  dismiss(id) {
    const s = this.sv[id];
    if (!s || s.state !== 'work') return;
    s.state = 'lower'; s.t = 0;
  }
  dismissAll() { this.jet.dismiss(); for (const id in this.sv) this.dismiss(id); }
  _leave(s) {
    this._men(s, false);
    s.state = 'leaving';
    const next = (i) => { const v = s.act[i]; v.busy = 'out'; v.go(this._toHome(this.F, v.tgt, v.home.p, v.home.d), () => {
      v.busy = false; v.place(v.home.p, v.home.d);
      if (v.bay) v.goRoad(v.bay.ret, () => { v.place(v.bay.p, v.bay.d); left(); }); else left();
      if (i > 0) next(i - 1);
    }); };
    let n = s.act.length; const left = () => { if (!--n) s.state = 'idle'; };
    next(s.act.length - 1);
  }
  // two loaders at the belt / container loader
  _men(s, on) {
    if (!s.crew) return;
    if (!s.men) {
      const g = crewGeometry().clone(), an = new Float32Array([4, 0.2, 0, 0, 4, 0.65, 0, 0]);
      g.setAttribute('aAnim', new THREE.InstancedBufferAttribute(an, 4));
      s.men = new THREE.InstancedMesh(g, this.mats.crew, 2); s.men.frustumCulled = false; s.men.receiveShadow = true;
      this.group.add(s.men);
    }
    s.men.visible = on;
    const v = s.act?.[0];
    if (!on || !v) return;
    const fp = footprint(v._key(1)), q = new THREE.Quaternion(), M = new THREE.Matrix4(), side = V2(-v.tgt.d.z, v.tgt.d.x);
    [[-1.0, fp.z1 + 0.8], [1.3, fp.z1 * 0.4]].forEach(([l, b], i) => {
      const p = v.tgt.p.clone().addScaledVector(v.tgt.d, -b).addScaledVector(side, i ? fp.hx + 0.6 : l);
      p.y = this.world.groundAt(p.x, p.z).height;
      M.compose(p, q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawOf(v.tgt.d.x, v.tgt.d.z) + (i ? 1.2 : 0)), new THREE.Vector3(1, 1, 1));
      s.men.setMatrixAt(i, M); s.men.setColorAt(i, new THREE.Color(...VEST));
    });
    s.men.instanceMatrix.needsUpdate = true;
  }
  // fuel in lb (jets) or gal (Cessna)
  fuelInfo() {
    const F = this.sys.fuel, jet = F && F.totalCap != null;
    if (jet) return { now: F.total, cap: F.totalCap, txt: (x) => `${Math.round(x * 0.45359 / 10) * 10} kg`, set: (x) => this.sys.set('fuel.totalLbs', x) };
    return { now: F.total, cap: 53, txt: (x) => `${Math.round(x * 3.785)} L`, set: (x) => { const l = Math.max(F.left, x / 2), r = Math.max(F.right, x - l); F.reset(l, r); } }; // Cessna, US gal
  }
  setGoal(k) { this.fuelGoal = this.fuelInfo().cap * k; }
  list() {
    return (this.ready && this.jet.j ? [this.jet.row()] : []).concat(Object.entries(this.sv).map(([id, s]) => {
      const work = s.state === 'work' || s.state === 'raise';
      let info = this._queue?.has(id) ? 'Sırada, ekip hazırlanıyor' : s.v[0].bay ? 'Garajda' : 'Bekliyor';
      if (s.state === 'coming') info = s.act.some((v) => v.route && !v.route.off && v.route.wait > 2) ? 'Yolun açılmasını bekliyor' : `Geliyor, ~${Math.ceil(Math.max(0, ...s.act.map((v) => v.eta)))} sn`;
      else if (work && id === 'fuel') { const f = this.fuelInfo(); info = `Dolduruyor: ${f.txt(f.now)} / ${f.txt(this.fuelGoal)}`; }
      else if (work) info = s.hold ? 'Kapıda' : `Çalışıyor, ~${Math.max(0, Math.ceil(s.time - s.t))} sn`;
      else if (s.state === 'leaving' || s.state === 'lower') info = 'Ayrılıyor';
      else if (this.ready && !s.v.some((v) => v.home && v.tgt)) info = id === 'stairs' && this.jet.j ? 'Körük var, gerek yok' : 'Bu park yerinde yer yok';
      return { id, name: s.name, info, state: s.state, can: s.state === 'idle' ? 'call' : work ? 'dismiss' : null };
    }));
  }
  // lined up / stopped on a runway: no ground vehicles there, they would block the take-off
  onRunway() {
    const [x, , z] = this.fm.pos;
    return (this.world.airports || []).some((a) => a.runways.some((r) => { const h = r.heading * Math.PI / 180, dx = x - r.cx, dz = z - r.cz; return Math.abs(dx * Math.sin(h) - dz * Math.cos(h)) < r.length / 2 + 60 && Math.abs(dx * Math.cos(h) + dz * Math.sin(h)) < r.width / 2 + 15; }));
  }
  update(dt) {
    const fm = this.fm, gs = Math.hypot(fm.vel[0], fm.vel[2]);
    this.still = fm.onGround && !fm.crashed && gs < 0.3 && !fm.tow ? this.still + dt : 0;
    const gen = this.world.aptGen, built = !gen || !gen.built.size || [...gen.built.values()].every((b) => b.acDone) && !this.fgWait;
    // a new plan only at a new stand (or on request): the vehicles must not jump about after a pushback
    // the plan is worked out a little per frame (5 ms), so nothing stutters
    if (this.still > 1.2 && built && !this.onRunway() && !this.busy && !this._job && (!this.at0 || this._replan || this.at0.distanceTo(this._frame().N) > 150)) { this._replan = false; this.ready = false; this._job = this._layout(); }
    if (this._job) {
      if (!this.still) this._job = null;
      else try { const t0 = performance.now(); let q; do q = this._job.next(); while (!q.done && performance.now() - t0 < (this._queue?.size ? 8 : 5)); if (q.done) { this._job = null; const Q = this._queue; this._queue = null; for (const id of Q || []) this.call(id); } } catch (e) { console.warn('ground services', e); this._job = null; this.at0 = this._frame().N; }
    }
    // the aircraft leaves: everyone clears off, and the waiting vehicles vanish once it is far away
    this.jet.update(dt);
    if (gs > 0.3) this.jet.dismiss();
    if (gs > 0.8 && this.busy) for (const s of this.all) if (s.state === 'work') { for (const v of s.act) v.raise(0); this._leave(s); }
    if (this.ready && this.at0.distanceToSquared(new THREE.Vector3(fm.pos[0], 0, fm.pos[2])) > 1500 ** 2) return this.reset();
    for (const v of this.fleet) v.drive(dt); // (in the order of the right of way)
    for (const s of this.all) {
      if (s.state === 'idle') continue;
      s.t += dt;
      if (s.state === 'work') {
        const k = ease(Math.min(1, s.t / 7)); for (const v of s.act) if (v.lift) v.raise(k);
        if (s === this.sv.fuel) {
          if (s.t < 4) continue; // (hose out)
          const f = this.fuelInfo();
          if (f.now >= this.fuelGoal - f.cap * 1e-3) { this.message(`Yakıt tamam: ${f.txt(f.now)}`, 2.5); s.state = 'lower'; s.t = 0; } else f.set(Math.min(this.fuelGoal, f.now + (f.cap / 70) * dt));
        } else if (!s.hold && s.t > s.time) { this.message(`${s.name} tamam`, 2); s.state = 'lower'; s.t = 0; }
      } else if (s.state === 'lower') {
        const k = 1 - ease(Math.min(1, s.t / 5)); let up = false;
        for (const v of s.act) if (v.lift) { v.raise(k); up = true; }
        if (!up || s.t > 5) this._leave(s);
      }
    }
  }
}
