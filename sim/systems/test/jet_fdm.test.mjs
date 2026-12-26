// Learjet 35A flight model (flight/fdm.js + flight/lj35.js), closed loop without JetSystems: thrust is scripted
// through fm.jetThrust (N per engine) or the built-in spool model (fm.controls.throttle).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeJetSim, runJet, KT, FT, DEG, FS, TE } from './harness.mjs';

const S = FS.LJ35;
const MAXT = S.engines.reduce((a, e) => a + e.maxThrust, 0); // max SL static thrust, both engines
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap180 = (a) => ((a + 540) % 360) - 180;
const allFinite = (fm) => [...fm.pos, ...fm.vel, ...fm.w, ...fm.q].every(Number.isFinite);
const easKt = (fm) => Math.hypot(...fm.vel) * Math.sqrt(FS.airDensity(fm.pos[1]) / 1.225) * KT;
const tasFor = (keas, h) => keas / KT / Math.sqrt(FS.airDensity(h) / 1.225);
const both = (fm, n) => { fm.jetThrust = [n / 2, n / 2]; };
// fm.events is capped (newest 300 kept when nobody consumes them): collect them like main.js does every frame
const collector = (fm) => { const all = []; return { all, take: () => { if (fm.events.length) { all.push(...fm.events); fm.events.length = 0; } } }; };

// Scripted test pilot: pitch attitude with elevator, speed / altitude with pitch, wings level, ball centred.
class JetPilot {
  constructor(fm, env) { this.fm = fm; this.env = env; this.iE = 0; this.th = null; }
  pitchTo(theta, ins) {
    const e = theta - ins.pitch;
    this.iE = clamp(this.iE + (e * 0.03) / 60, -0.8, 0.8);
    this.fm.controls.pitch = clamp(0.09 * e - 0.1 * (this.fm.w[0] / DEG) + this.iE, -1, 1);
  }
  speedByPitch(kt, ins, lo = -5, hi = 20) {
    if (this.th === null) this.th = ins.pitch;
    const e = ins.ias - kt;
    this.th = clamp(this.th + (e * 0.06) / 60, lo, hi);
    this.pitchTo(clamp(this.th + 0.4 * e, lo, hi), ins);
  }
  // altitude hold (m) through a vertical-speed loop
  altHold(h, ins) {
    const fm = this.fm, vsT = clamp((h - fm.pos[1]) * 0.1, -5, 5), e = vsT - fm.vel[1];
    if (this.th === null) this.th = ins.pitch;
    this.th = clamp(this.th + (e * 0.3) / 60, -10, 20);
    this.pitchTo(this.th + e * 1.0, ins);
  }
  wings(hdg, ins, maxBank = 20) {
    const fm = this.fm;
    if (fm.wow) {
      fm.controls.yaw = clamp(0.08 * wrap180(hdg - ins.heading) + 0.05 * (fm.w[1] / DEG), -1, 1);
      fm.controls.roll = clamp(-0.03 * ins.bank, -1, 1);
    } else {
      const bankCmd = clamp(wrap180(hdg - ins.heading) * 1.5, -maxBank, maxBank);
      fm.controls.roll = clamp(0.04 * (bankCmd - ins.bank) - 0.02 * (-fm.w[2] / DEG), -1, 1);
      fm.controls.yaw = clamp(-fm.accelBody[0] * 0.08, -1, 1);
    }
  }
}

// Air start in level flight (velocity horizontal, body pitched up 2 deg).
function airStart({ altFt, keas, mach, massKg = S.mass, flaps = 0, gear = 0, trim = 0 }) {
  const sim = makeJetSim();
  const { fm } = sim;
  const h = altFt / FT;
  fm.massDelta = massKg - S.mass;
  Object.assign(fm.controls, { flaps, gear, trim });
  fm.reset([0, h, 0], 0, mach ? mach * FS.speedOfSound(h) : tasFor(keas, h), false, 2, 0);
  fm.flap = flaps;
  fm.gearPos = gear;
  return sim;
}

// Level flight at a fixed speed (thrust loop) and altitude (elevator loop); averages of the last 10 s.
function levelTrim(opts) {
  const sim = airStart(opts);
  const { fm, env } = sim;
  const P = new JetPilot(fm, env), h = fm.pos[1], V = Math.hypot(...fm.vel);
  let iT = 0;
  const acc = { elev: 0, thrust: 0, n: 0, mach: 0, alpha: 0 };
  runJet(sim, opts.secs || 60, (t, ins) => {
    P.altHold(h, ins);
    P.wings(0, ins);
    const e = V - Math.hypot(...fm.vel);
    iT = clamp(iT + (e * 0.01) / 60, -1, 1);
    const thr = clamp(0.3 + 0.05 * e + iT, -0.2, 1.2);
    both(fm, thr * MAXT);
    if (t > (opts.secs || 60) - 10) { acc.elev += fm.surf.elevator; acc.thrust += thr; acc.mach += ins.mach; acc.alpha += ins.alpha; acc.n++; }
  });
  return { elev: acc.elev / acc.n, thrust: acc.thrust / acc.n, mach: acc.mach / acc.n, alpha: acc.alpha / acc.n, fm, env };
}

// Static trimmed CLmax (elevator solved for zero pitch acceleration) -> 1-g stall speed (KEAS) at massKg.
function stallSpeed({ flaps = 0, gear = 0, massKg = 6500, trim = 0 }) {
  const sim = makeJetSim();
  const { fm, env } = sim;
  fm.massDelta = massKg - S.mass;
  const h = 1500, V = tasFor(100, h), q = 0.5 * FS.airDensity(h) * V * V;
  const probe = (a, elev) => {
    Object.assign(fm.controls, { flaps, gear, trim, pitch: elev });
    fm.reset([0, h, 0], 0, V, false, a, 0);
    fm.flap = flaps; fm.gearPos = gear; fm.surf.elevator = elev; fm.jetThrust = [0, 0];
    const v0 = fm.vel[1], w0 = fm.w[0], dt = 1e-5;
    fm.step(dt, env);
    return { CL: (((fm.vel[1] - v0) / dt + 9.81) * massKg) / (q * 23.5), qdot: (fm.w[0] - w0) / dt };
  };
  let best = 0, bestA = 0;
  for (let a = 4; a <= 24; a += 0.25) {
    if (probe(a, 1).qdot < 0 || probe(a, -1).qdot > 0) continue; // not trimmable at this alpha
    let lo = -1, hi = 1;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (probe(a, m).qdot > 0) hi = m; else lo = m; }
    const r = probe(a, (lo + hi) / 2);
    if (r.CL > best) { best = r.CL; bestA = a; }
  }
  return { vs: Math.sqrt((massKg * 9.81) / (0.5 * 1.225 * 23.5 * best)) * KT, CLmax: best, alpha: bestA };
}

test('spec + model->body transform: model tires sit on the gear contact points, eye in the cockpit, no prop', () => {
  // Tire bottoms of the glTF clip with the gear down and the struts extended (t = 7.1-9.9 s), model coords
  const nose = S.toBody([-10.847, 0.838, 0]), left = S.toBody([-4.528, 0.780, 1.175]), right = S.toBody([-4.528, 0.780, -1.175]);
  for (const [b, g] of [[nose, S.gear[0]], [left, S.gear[1]], [right, S.gear[2]]]) {
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(b[k] - g.pos[k]) < 0.01, `${g.name} ${k}: ${b[k]} vs ${g.pos[k]}`);
  }
  assert.equal(S.modelToBody.rotY, -Math.PI / 2);
  assert.equal(S.modelToBody.scale, 1);
  // body = offset + RotY(rotY) * model, done with a quaternion like Object3D would
  const q = TE.quat.fromAxisAngle([0, 1, 0], S.modelToBody.rotY);
  const r = TE.quat.rotate(q, [-10.847, 0.838, 0]).map((v, k) => v + S.modelToBody.offset[k]);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(r[k] - nose[k]) < 1e-6);
  // left seat eye: model x -9.78, y 2.72, z +0.29
  const eye = S.toBody([-9.78, 2.72, 0.29]);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(eye[k] - S.pilotEye[k]) < 0.02);
  assert.ok(S.jet && S.engines.length === 2 && Math.abs(MAXT - 31140) < 1);
  assert.ok(!S.propHub && !S.hull.some((h) => /spinner|cowl|prop/i.test(h[0])), 'no prop-strike hardpoint');
  assert.deepEqual(S.flapNotches, [0, 0.2, 0.5, 1]);
  assert.equal(S.flapMaxDeg, 40);
  for (const k of ['vs0', 'vs', 'vref', 'vr', 'v2', 'vmo', 'mmo']) assert.ok(S.vSpeeds[k] > 0, k);
  assert.equal(S.surfaces[0].name, 'wingLI');
  assert.equal(S.surfaces[2].name, 'wingRI');
  for (const k of ['leftWingOuter', 'leftWingInner', 'rightWingOuter', 'rightWingInner', 'hstab', 'vstab']) assert.ok(S.parts[k], k);
  const fm = new FS.FlightModel(S);
  assert.equal(fm.controls.gear, 1);
  assert.equal(fm.controls.speedbrake, 0);
  assert.equal(fm.gearPos, 1);
  assert.equal(fm.damage.prop, 'ok');
});

test('parked: struts settle at the clip squat (mains 0.143 m, nose 0.103 m) at spec.restHeight, no creep', () => {
  const sim = makeJetSim();
  const { fm, env } = sim;
  fm.reset([0, S.restHeight + 0.03, 0], 0, 0, true);
  fm.controls.parkingBrake = true;
  fm.jetThrust = [0, 0];
  runJet(sim, 8);
  const c = fm.gearState.map((g) => g.compression);
  assert.ok(Math.abs(c[0] - 0.103) < 0.008, `nose ${c[0]}`);
  assert.ok(Math.abs(c[1] - 0.143) < 0.008 && Math.abs(c[2] - 0.143) < 0.008, `mains ${c[1]} ${c[2]}`);
  assert.ok(Math.abs(fm.pos[1] - S.restHeight) < 0.01, `rest height ${fm.pos[1]}`);
  assert.ok(Math.abs(fm.instruments(env).pitch) < 0.5);
  assert.ok(Math.hypot(fm.pos[0], fm.pos[2]) < 0.02, 'parking brake holds');
  assert.ok(fm.wow && fm.gearState.every((g) => g.contact));
});

test('takeoff near MTOW: rotate at 120 kt, liftoff ~800-1100 m, gear up, ~4000 fpm climb at 200 kt', () => {
  const sim = makeJetSim();
  const { fm, env } = sim;
  const P = new JetPilot(fm, env);
  fm.massDelta = 8200 - S.mass;
  Object.assign(fm.controls, { flaps: 0.2, trim: S.startTrim.takeoff, throttle: 1, parkingBrake: false });
  fm.reset([0, S.restHeight, 790], 0, 0, true);
  fm.flap = 0.2;
  fm._spool.fill(1); // takeoff thrust set against the brakes (built-in spool model, fm.jetThrust undefined)
  const z0 = fm.pos[2];
  let phase = 0, rot = null, lo = null, th = 0, gearUpAt = null, climb = [], maxHdg = 0;
  const r = runJet(sim, 150, (t, ins) => {
    const dist = z0 - fm.pos[2], agl = (fm.pos[1] - S.restHeight) * FT;
    maxHdg = Math.max(maxHdg, Math.abs(wrap180(ins.heading)));
    if (phase === 0) {
      fm.controls.pitch = 0;
      if (ins.ias >= 120) { phase = 1; rot = { ias: ins.ias, dist }; th = ins.pitch; }
    } else if (phase === 1) {
      th = Math.min(10, th + 3 / 60);
      P.pitchTo(th, ins);
      if (!fm.wow && !lo) lo = { ias: ins.ias, dist };
      if (agl > 50) { phase = 2; P.th = ins.pitch; }
    } else {
      P.speedByPitch(agl > 1500 ? Math.min(200, 140 + (agl - 1500) * 0.05) : 140, ins);
      if (fm.controls.gear) { fm.controls.gear = 0; gearUpAt = t; }
      if (ins.ias > 165) fm.controls.flaps = 0;
      if (agl > 3000 && agl < 7000 && Math.abs(ins.ias - 200) < 3) climb.push(ins.vsi);
    }
    P.wings(0, ins);
  });
  assert.ok(!r.nan && allFinite(fm));
  assert.ok(rot && Math.abs(rot.ias - 120) < 2, `rotation at ${rot && rot.ias} kt`);
  assert.ok(lo && lo.dist > 700 && lo.dist < 1150, `liftoff after ${lo && lo.dist} m at ${lo && lo.ias} kt`);
  assert.ok(lo.ias > 120 && lo.ias < 145, `liftoff speed ${lo.ias}`);
  assert.ok(maxHdg < 2, `stays on the centreline (${maxHdg} deg)`);
  assert.equal(fm.gearPos, 0, 'gear retracted');
  assert.ok(gearUpAt !== null && fm.flap < 0.01);
  assert.ok(climb.length > 600, 'measured a 200 kt climb');
  const vs = climb.reduce((a, b) => a + b) / climb.length;
  assert.ok(vs > 3500 && vs < 4700, `climb at 200 kt: ${vs.toFixed(0)} fpm`);
  assert.equal(fm.events.length, 0, fm.events.map((e) => e.type).join());
  assert.equal(fm.damage.fuselage, 1);
});

test('cruise FL410: M 0.77 needs 25-35 % of max SL thrust; that thrust holds M 0.75-0.80 (drag rise)', () => {
  const lv = levelTrim({ altFt: 41000, mach: 0.77, massKg: 7500, secs: 60 });
  assert.ok(lv.thrust > 0.25 && lv.thrust < 0.35, `thrust for M0.77: ${(lv.thrust * 100).toFixed(1)} % of SL static`);
  assert.ok(lv.thrust < FS.jetLapse(FS.airDensity(41000 / FT), 0.77), 'the engines can deliver it at FL410');
  assert.ok(Math.abs(lv.elev) < 0.15, `cruise is near neutral trim (${lv.elev})`);
  // fixed 27 % thrust (~ max cruise up there), altitude held: the speed settles at a high-speed cruise below Mmo
  const sim = airStart({ altFt: 41000, mach: 0.74, massKg: 7500 });
  const { fm, env } = sim;
  const P = new JetPilot(fm, env), h = fm.pos[1];
  both(fm, 0.27 * MAXT);
  let m = 0;
  runJet(sim, 240, (t, ins) => { P.altHold(h, ins); P.wings(0, ins); m = ins.mach; });
  assert.ok(m > 0.76 && m < 0.805, `M ${m.toFixed(3)} at 27 % thrust`);
  assert.ok(Math.abs(fm.pos[1] - h) < 20);
});

test('compressibility: drag rises steeply beyond M 0.75, mild Mach tuck (stick-fixed speed stability reverses)', () => {
  const at = (M) => levelTrim({ altFt: 35000, mach: M, secs: 45 });
  const a = at(0.7), b = at(0.77), c = at(0.84);
  assert.ok(c.thrust - b.thrust > 1.6 * (b.thrust - a.thrust), `drag rise ${a.thrust} ${b.thrust} ${c.thrust}`);
  assert.ok(b.elev < a.elev, 'normal speed stability below Mcrit (more nose-down elevator when faster)');
  assert.ok(c.elev > b.elev && c.elev - b.elev < 0.1, `Mach tuck: needs a little up elevator at M0.84 (${b.elev} -> ${c.elev})`);
});

test('stall speeds at 6500 kg (1 g, trimmed): clean ~105 kt, flaps 40 + gear ~95 kt; warning before the stall', () => {
  const clean = stallSpeed({});
  const land = stallSpeed({ flaps: 1, gear: 1 });
  assert.ok(Math.abs(clean.vs - 105) < 4, `clean Vs ${clean.vs.toFixed(1)} KEAS (CLmax ${clean.CLmax.toFixed(2)})`);
  assert.ok(Math.abs(land.vs - 95) < 4, `Vs0 ${land.vs.toFixed(1)} KEAS (CLmax ${land.CLmax.toFixed(2)})`);
  assert.ok(stallSpeed({ flaps: 0.5, gear: 1 }).vs < clean.vs - 3, 'flaps 20 lower the stall speed');
  assert.ok(stallSpeed({ massKg: 8300 }).vs > clean.vs + 8, 'heavier = faster stall');
  // Vref = 1.3 Vs0 ~ 125 kt
  assert.ok(Math.abs(1.3 * land.vs - S.vSpeeds.vref) < 6);
  // slow 1 kt/s deceleration at idle, altitude held: the stall warning comes before the speed is lost
  const sim = airStart({ altFt: 5000, keas: 140, massKg: 6500 });
  const { fm, env } = sim;
  const P = new JetPilot(fm, env), h = fm.pos[1];
  let warnAt = null, lostAt = null, last = null, dv = -1, thr = 0.1;
  runJet(sim, 90, (t, ins) => {
    P.altHold(h, ins);
    P.wings(0, ins);
    const v = easKt(fm);
    if (last !== null) dv += ((v - last) * 60 - dv) * 0.05;
    last = v;
    thr = clamp(thr + (-1 - dv) * 0.003, 0, 0.6);
    both(fm, thr * MAXT);
    if (t > 3 && ins.stallWarning && warnAt === null) warnAt = v;
    if (t > 3 && lostAt === null && fm.pos[1] < h - 30) lostAt = v;
    if (lostAt !== null && t > 80) return false;
  });
  assert.ok(warnAt !== null && lostAt !== null, `warning ${warnAt}, stall ${lostAt}`);
  assert.ok(warnAt > lostAt + 3 && warnAt < lostAt * 1.25, `stall warning at ${warnAt.toFixed(1)} KEAS, altitude lost at ${lostAt.toFixed(1)}`);
});

// 3 deg glidepath to the test runway (threshold z = +800, landing north, aim point 300 m past the threshold)
function approach({ massKg = 6500, kt = 125, flaps = 1, gear = 1, trim = S.startTrim.approach, nm = 3, sb = true, hydraulicsOff = false } = {}) {
  const sim = makeJetSim();
  const { fm, env } = sim;
  const P = new JetPilot(fm, env);
  const aimZ = 500, gam = 3 * DEG, d0 = nm * 1852;
  fm.massDelta = massKg - S.mass;
  Object.assign(fm.controls, { flaps, gear, trim });
  fm.reset([0, S.restHeight + Math.tan(gam) * d0, aimZ + d0], 0, kt / KT, false, 1, -3);
  fm.flap = flaps;
  fm.gearPos = gear;
  if (hydraulicsOff) fm.hydraulics = false;
  let phase = 0, iT = 0, thr = 0.3, theta = null, td = null, stop = null;
  const elev = [], thrs = [], ev = collector(fm);
  const res = runJet(sim, 200, (t, ins) => {
    ev.take();
    const dist = fm.pos[2] - aimZ, agl = (fm.pos[1] - S.restHeight) * FT;
    const dev = fm.pos[1] - (S.restHeight + Math.max(0, dist) * Math.tan(gam));
    if (phase === 0) {
      const gamCmd = -3 - clamp(dev * 0.15, -2, 2), gamNow = Math.asin(clamp(fm.vel[1] / Math.hypot(...fm.vel), -1, 1)) / DEG;
      theta = (theta ?? ins.pitch) + (clamp(gamCmd - gamNow, -2, 2) * 0.6) / 60;
      P.pitchTo(theta + (gamCmd - gamNow) * 0.8, ins);
      const e = kt - ins.ias;
      iT = clamp(iT + (e * 0.004), -0.3, 0.6);
      thr = clamp(0.25 + 0.03 * e + iT, 0.02, 1);
      both(fm, thr * MAXT);
      if (t > 15 && dist > 600) { elev.push(fm.surf.elevator); thrs.push(thr); }
      if (agl < 35) { phase = 1; theta = ins.pitch; }
    } else if (phase === 1) {
      both(fm, 800); // idle
      theta = Math.min(theta + 1 / 60, ins.pitch + 3);
      P.pitchTo(Math.min(theta, 7), ins);
      if (fm.contacts.length && !td) { td = { vs: ins.vsi, ias: ins.ias, z: fm.pos[2], t }; phase = 2; }
    } else {
      both(fm, 600);
      if (sb) fm.controls.speedbrake = 1;
      P.pitchTo(t - td.t < 2 ? 2 : -2, ins);
      if (t - td.t > 2) fm.controls.brake = 0.8;
      if (!stop && Math.hypot(fm.vel[0], fm.vel[2]) < 0.5) stop = { dist: td.z - fm.pos[2], t };
      if ((stop && t > stop.t + 2) || fm.atRest) return false;
    }
    P.wings(0, ins);
  });
  const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  ev.take();
  return { sim, fm, env, nan: res.nan, td, stop, elevAvg: avg(elev), thrAvg: avg(thrs), events: ev.all };
}

test('approach at Vref 125 kt, flaps 40, gear down, 3 deg path is trimmable; flare, touchdown, rollout', () => {
  const { fm, td, stop, elevAvg, thrAvg, nan, events } = approach();
  assert.ok(!nan && allFinite(fm));
  assert.ok(Math.abs(elevAvg) < 0.12, `elevator on the glidepath with approach trim: ${elevAvg.toFixed(3)}`);
  assert.ok(thrAvg > 0.2 && thrAvg < 0.45, `approach thrust ${(thrAvg * 100).toFixed(0)} %`);
  assert.ok(td && td.vs > -600 && td.vs < -50, `touchdown ${td && td.vs.toFixed(0)} fpm`);
  assert.ok(td.ias > 105 && td.ias < 125, `touchdown at ${td.ias.toFixed(1)} kt`);
  assert.ok(events.some((e) => e.type === 'touchdown' && e.part === 'left'));
  assert.ok(!events.some((e) => e.type === 'impact' || e.type === 'scrape' || e.type === 'gearCollapse'));
  assert.ok(stop && stop.dist > 300 && stop.dist < 900, `ground roll ${stop && stop.dist.toFixed(0)} m`);
  assert.equal(fm.damage.noseGear, 'ok');
  assert.equal(fm.damage.leftGear, 'ok');
  assert.equal(fm.damage.fuselage, 1);
  assert.ok(!fm.crashed && !fm.contacts.some((c) => c.kind === 'metal'));
});

test('retractable gear: 7 s transit, squat switch on the ground, frozen without hydraulics, gear drag', () => {
  // on the ground: the handle goes up, the gear stays down and locked
  const g = makeJetSim();
  g.fm.reset([0, S.restHeight, 0], 0, 0, true);
  g.fm.controls.parkingBrake = true;
  g.fm.jetThrust = [0, 0];
  runJet(g, 1);
  g.fm.controls.gear = 0;
  runJet(g, 3);
  assert.equal(g.fm.gearPos, 1, 'weight on wheels blocks retraction');
  assert.ok(g.fm.gearState.every((s) => s.contact));
  // in flight
  const sim = airStart({ altFt: 5000, keas: 180, gear: 1 });
  const { fm, env } = sim;
  const P = new JetPilot(fm, env), h = fm.pos[1];
  both(fm, 0.3 * MAXT);
  const fly = (s) => runJet(sim, s, (t, ins) => { P.altHold(h, ins); P.wings(0, ins); });
  fm.controls.gear = 0;
  fly(3.5);
  assert.ok(Math.abs(fm.gearPos - 0.5) < 0.03, `half way after 3.5 s: ${fm.gearPos}`);
  fly(3.6);
  assert.equal(fm.gearPos, 0);
  fm.controls.gear = 1;
  fly(2);
  fm.hydraulics = false;
  const p0 = fm.gearPos;
  fly(3);
  assert.ok(p0 > 0.2 && p0 < 0.35 && fm.gearPos === p0, 'no hydraulic pressure: gear stops where it is');
  fm.hydraulics = true;
  fly(6);
  assert.equal(fm.gearPos, 1);
  // drag: more thrust needed with the gear down at the same speed
  const up = levelTrim({ altFt: 5000, keas: 180, gear: 0, secs: 40 }), down = levelTrim({ altFt: 5000, keas: 180, gear: 1, secs: 40 });
  assert.ok(down.thrust - up.thrust > 0.03, `gear drag: ${up.thrust.toFixed(3)} -> ${down.thrust.toFixed(3)}`);
});

test('gear-up landing: belly slide on the hull points, no tire contact, airframe survives, comes to rest', () => {
  const { fm, td, nan, events } = approach({ gear: 0, kt: 130, flaps: 1, sb: false });
  assert.ok(!nan && allFinite(fm));
  assert.ok(td, 'touched down');
  assert.equal(fm.gearPos, 0);
  assert.ok(events.every((e) => e.type !== 'touchdown' && e.type !== 'gearCollapse'), 'no tire ever touched');
  assert.ok(events.some((e) => e.type === 'scrape' && e.part === 'fuselage'), 'belly scrapes');
  assert.ok(fm.atRest, 'slid to a stop');
  assert.ok(fm.contacts.some((c) => c.kind === 'metal' && c.part === 'fuselage'));
  assert.ok(fm.contacts.every((c) => c.kind !== 'tire'));
  assert.ok(!fm.damage.destroyed && fm.damage.fuselage > 0.5, `fuselage health ${fm.damage.fuselage}`);
  assert.match(fm.crashed, /Gövde üstü iniş/);
  assert.ok(Math.abs(fm.instruments({ wind: [0, 0, 0] }).bank) < 10, 'stays upright');
});

test('gear caught in transit collapses on touchdown', () => {
  // gear half way (no hydraulics to finish the extension), settling onto the runway at 115 kt
  const sim = makeJetSim();
  const { fm, env } = sim;
  const P = new JetPilot(fm, env), ev = collector(fm);
  fm.massDelta = 6500 - S.mass;
  Object.assign(fm.controls, { flaps: 1, gear: 1, trim: S.startTrim.approach });
  fm.reset([0, S.restHeight + 1.5, 400], 0, 118 / KT, false, 3, -1.5);
  fm.flap = 1;
  fm.gearPos = 0.5;
  fm.hydraulics = false;
  both(fm, 800);
  const r = runJet(sim, 25, (t, ins) => { ev.take(); P.pitchTo(3, ins); P.wings(0, ins); });
  ev.take();
  assert.ok(!r.nan && allFinite(fm));
  assert.equal(fm.gearPos, 0.5);
  const col = ev.all.filter((e) => e.type === 'gearCollapse').map((e) => e.part);
  assert.ok(col.includes('leftGear') && col.includes('rightGear'), `collapsed: ${col.join()}`);
  assert.ok(!ev.all.some((e) => e.type === 'touchdown'), 'the wheels never carried load');
  assert.ok(fm.contacts.some((c) => c.kind === 'metal'), 'resting on the airframe / gear stubs');
  assert.ok(!fm.damage.destroyed);
});

test('spoilers: lift dump + drag, much higher idle descent rate at the same speed', () => {
  const descent = (sb) => {
    const sim = airStart({ altFt: 20000, keas: 250 });
    const { fm, env } = sim;
    const P = new JetPilot(fm, env);
    both(fm, 0.03 * MAXT);
    fm.controls.speedbrake = sb;
    let vs = 0, n = 0;
    runJet(sim, 60, (t, ins) => {
      P.speedByPitch(250, ins, -15, 10);
      P.wings(0, ins);
      if (t > 30) { vs += ins.vsi; n++; }
    });
    return { vs: vs / n, pos: fm.speedbrakePos };
  };
  const clean = descent(0), sb = descent(1);
  assert.equal(sb.pos, 1);
  assert.ok(clean.vs < -1500 && clean.vs > -5000, `idle descent ${clean.vs.toFixed(0)} fpm`);
  assert.ok(sb.vs < clean.vs * 1.4, `spoilers: ${clean.vs.toFixed(0)} -> ${sb.vs.toFixed(0)} fpm`);
  // rate-limited deployment
  const s = airStart({ altFt: 10000, keas: 200 });
  s.fm.controls.speedbrake = 1;
  both(s.fm, 0.2 * MAXT);
  runJet(s, 0.75);
  assert.ok(s.fm.speedbrakePos > 0.4 && s.fm.speedbrakePos < 0.6, `${s.fm.speedbrakePos}`);
});

test('one engine out in the climb (MTOW, flaps 8, 140 kt) is controllable with rudder and still climbs', () => {
  const sim = airStart({ altFt: 1500, keas: 140, massKg: 8300, flaps: 0.2, gear: 0, trim: S.startTrim.takeoff });
  const { fm, env } = sim;
  const P = new JetPilot(fm, env);
  let iR = 0, maxDev = 0, maxRud = 0, maxBank = 0, vs = 0, n = 0;
  runJet(sim, 60, (t, ins) => {
    // right engine at takeoff thrust, left engine failed (no thrust)
    fm.jetThrust = [0, 15570 * FS.jetLapse(FS.airDensity(fm.pos[1]), fm.mach)];
    P.speedByPitch(140, ins);
    // rudder against the yaw (sideslip -> 0), 3 deg bank into the live engine, heading with a little extra bank
    const beta = Math.asin(clamp(TE.quat.rotate(TE.quat.conjugate(fm.q), fm.vel)[0] / Math.hypot(...fm.vel), -1, 1)) / DEG;
    iR = clamp(iR + (beta * 0.03) / 60, -1, 1);
    fm.controls.yaw = clamp(0.05 * beta + 0.08 * (fm.w[1] / DEG) + iR, -1, 1);
    const bankCmd = 3 + clamp(wrap180(0 - ins.heading) * 1.0, -5, 5);
    fm.controls.roll = clamp(0.04 * (bankCmd - ins.bank) - 0.02 * (-fm.w[2] / DEG), -1, 1);
    if (t > 10) {
      maxDev = Math.max(maxDev, Math.abs(wrap180(ins.heading)));
      maxRud = Math.max(maxRud, Math.abs(fm.controls.yaw));
      maxBank = Math.max(maxBank, Math.abs(ins.bank));
      if (t > 30) { vs += ins.vsi; n++; }
    }
  });
  assert.ok(allFinite(fm));
  assert.ok(maxDev < 10, `heading held within ${maxDev.toFixed(1)} deg`);
  assert.ok(maxRud > 0.15 && maxRud < 0.9, `rudder needed ${maxRud.toFixed(2)}`);
  assert.ok(maxBank < 9, `bank ${maxBank.toFixed(1)}`);
  assert.ok(vs / n > 300, `single-engine climb ${(vs / n).toFixed(0)} fpm`);
});

test('thrust: asymmetric thrust yaws on the ground, reverse thrust shortens the rollout, no prop effects', () => {
  // left engine only, rudder neutral, no steering input: the nose swings right
  const a = makeJetSim();
  a.fm.reset([0, S.restHeight, 0], 0, 0, true);
  a.fm.controls.parkingBrake = false;
  a.fm.jetThrust = [12000, 0];
  runJet(a, 8);
  const h = a.fm.instruments(a.env).heading;
  assert.ok(h > 3 && h < 180, `yaws right with the left engine: heading ${h}`);
  // rollout from 100 kt: idle vs reverse
  const roll = (T) => {
    const sim = makeJetSim();
    sim.fm.reset([0, S.restHeight, 790], 0, 100 / KT, true);
    sim.fm.controls.parkingBrake = false;
    const z0 = sim.fm.pos[2];
    let d = null;
    runJet(sim, 90, (t) => {
      const v = Math.hypot(...sim.fm.vel);
      sim.fm.jetThrust = v > 20 ? [T, T] : [0, 0];
      sim.fm.controls.brake = 0.3;
      if (v < 1) { d = z0 - sim.fm.pos[2]; return false; }
    });
    return d;
  };
  const idle = roll(500), rev = roll(-5500);
  assert.ok(idle && rev && rev < idle * 0.8, `rollout idle ${idle && idle.toFixed(0)} m, reverse ${rev && rev.toFixed(0)} m`);
  // built-in spool model: idle -> full takes a few seconds, thrust from the throttle when fm.jetThrust is undefined
  const s = makeJetSim();
  s.fm.reset([0, S.restHeight, 0], 0, 0, true);
  s.fm.controls.parkingBrake = true;
  s.fm.controls.throttle = 1;
  runJet(s, 1);
  const t1 = s.fm.thrust;
  runJet(s, 9);
  assert.ok(t1 < 0.5 * MAXT && s.fm.thrust > 0.95 * MAXT, `spool ${t1} -> ${s.fm.thrust}`);
  assert.ok(s.fm.rpm > 95 * 27 && s.fm.rpm < 101 * 27, 'rpm = N1 x 27');
  assert.equal(s.fm.damage.prop, 'ok');
});

test('crash: nose-first impact destroys the jet without a prop strike, wreck comes to rest, reset restores it', () => {
  const sim = makeJetSim();
  const { fm } = sim;
  fm.reset([0, 40, 300], 0, 180 / KT, false, -20, -20);
  fm.controls.gear = 1;
  both(fm, 0.3 * MAXT);
  const ev = collector(fm);
  const r = runJet(sim, 40, () => ev.take());
  ev.take();
  assert.ok(!r.nan && allFinite(fm));
  assert.ok(fm.damage.destroyed && fm.crashed, `${fm.crashed}`);
  assert.equal(fm.damage.prop, 'ok');
  assert.ok(!ev.all.some((e) => e.type === 'propStrike'));
  assert.ok(ev.all.some((e) => e.type === 'impact'));
  assert.ok(fm.atRest, 'wreck at rest');
  assert.ok(fm.thrust === 0, 'dead engines give no thrust');
  fm.reset([0, S.restHeight, 0], 0, 0, true);
  assert.equal(fm.damage.destroyed, false);
  assert.equal(fm.damage.engine, 'ok');
  assert.ok(Object.values(S.parts).length && ['leftWingInner', 'hstab', 'vstab'].every((k) => fm.damage[k] === 'ok'));
  assert.ok(!fm.surfaces.some((s) => s.detached));
});

test('gear strength: 600 fpm at landing weight is fine, ~1000 fpm bends the mains, 1800 fpm collapses everything', () => {
  const land = (fpm, massKg = 6500) => {
    const sim = makeJetSim();
    const { fm, env } = sim;
    const P = new JetPilot(fm, env), ev = collector(fm);
    fm.massDelta = massKg - S.mass;
    Object.assign(fm.controls, { flaps: 1, gear: 1, trim: S.startTrim.approach });
    const V = 120 / KT;
    fm.reset([0, S.restHeight + 1.0, 400], 0, V, false, 3, -Math.asin(fpm / 196.85 / V) / DEG);
    fm.flap = 1;
    both(fm, 800);
    let td = null, maxLoad = 0;
    const r = runJet(sim, 12, (t, ins) => {
      ev.take();
      P.pitchTo(td === null ? 3 : Math.max(-0.5, 3 - (t - td) * 2), ins);
      fm.controls.roll = -0.03 * ins.bank;
      if (td === null && fm.wow) td = t;
    }, () => { maxLoad = Math.max(maxLoad, fm.gearState[1].load); });
    ev.take();
    assert.ok(!r.nan && allFinite(fm));
    return { D: fm.damage, maxLoad, ev: ev.all };
  };
  const firm = land(600);
  assert.equal(firm.D.leftGear, 'ok');
  assert.equal(firm.D.noseGear, 'ok');
  assert.ok(firm.maxLoad > 2 * 31770 && firm.maxLoad < 190000, `600 fpm: main strut peak ${(firm.maxLoad / 1000).toFixed(0)} kN`);
  const hard = land(1000);
  assert.equal(hard.D.leftGear, 'damaged');
  assert.ok(hard.ev.some((e) => e.type === 'impact' && e.part === 'leftGear'));
  const crash = land(1800);
  assert.ok(['noseGear', 'leftGear', 'rightGear'].every((k) => crash.D[k] === 'collapsed'), JSON.stringify(crash.D));
  assert.ok(crash.ev.some((e) => e.type === 'gearCollapse'));
  assert.ok(!crash.D.destroyed && crash.D.fuselage < 1);
  // overweight (MTOW) landing: still fine at 400 fpm
  assert.equal(land(400, 8300).D.leftGear, 'ok');
});
