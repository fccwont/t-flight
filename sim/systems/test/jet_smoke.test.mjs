// Learjet 35A end-to-end smoke test: FS.FlightModel(FS.LJ35) + JetSystems closed loop, driven the way sim/main.js
// does it (runway start at spec.restHeight, sys.update before fm.step x4 at 240 Hz, fm.events consumed per frame):
// cold & dark start of both engines through presses / switches, full-thrust takeoff, gear up, flaps up, climb and
// a few minutes of flight. Checks: no NaN anywhere, both engines keep running, no damage.
// node --test sim/systems/test/jet_smoke.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FS, fakeWorld, root, FT, KT, DEG } from './harness.mjs';

const { JetSystems } = await import(pathToFileURL(path.join(root, 'sim/systems/jet/JetSystems.js')).href);
const S = FS.LJ35;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

function finiteReadouts(r) {
  const nums = [r.ias, r.tas, r.gs, r.mach, r.altitude, r.agl, r.vsi, r.pitch, r.bank, r.heading, r.rpm, r.volts, r.fuelTotalLbs, r.speedbrake, r.reverse, r.gear.pos,
    ...r.n1, ...r.n2, ...r.itt, ...r.fuelFlowPph, ...r.reverserPos, ...r.thrust];
  return nums.every(Number.isFinite);
}

test('Learjet 35A smoke: cold start of both engines, full-thrust takeoff, gear up, climb, cruise without NaN', () => {
  const world = fakeWorld();
  const fm = new FS.FlightModel(S);
  const sys = new JetSystems(fm, world);
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind: [0, 0, 0] };
  const c = fm.controls;
  // main.js startFlight(), runway start, cold & dark
  const rw = world.runwayStart(world.airports[0], 0, 0, 25);
  Object.assign(c, { pitch: 0, roll: 0, yaw: 0, brake: 0, flaps: 0, gear: 1, speedbrake: 0 });
  fm.reset([rw.pos[0], rw.pos[1] + S.restHeight, rw.pos[2]], rw.heading, 0, true);
  sys.reset('cold');
  c.trim = S.startTrim.takeoff;
  c.parkingBrake = true;
  sys.set('gear.handle', 'DOWN');
  fm.gearPos = 1;
  fm.speedbrakePos = 0;
  sys.set('engine.throttle', 0);

  let t = 0, r = sys.readouts(env), nanAt = null, events = 0;
  const frame = (pilot) => {
    if (pilot) pilot(r);
    sys.update(1 / 60, env);
    for (let k = 0; k < 4; k++) fm.step(1 / 240, env);
    events += fm.events.length;
    fm.events.length = 0;
    r = sys.readouts(env);
    t += 1 / 60;
    if (nanAt === null && !([...fm.pos, ...fm.vel, ...fm.w, ...fm.q].every(Number.isFinite) && finiteReadouts(r))) nanAt = t;
  };
  const until = (cond, maxSec, pilot) => {
    for (let i = 0, n = Math.round(maxSec * 60); i < n; i++) {
      if (cond()) return true;
      frame(pilot);
    }
    return cond();
  };
  const start0 = [...fm.pos];

  // ---- cold & dark: battery, engine 1 (battery start), GEN 1, engine 2 (cross start), GEN 2, avionics, lights
  until(() => false, 1);
  assert.equal(r.engineRunning, false);
  sys.set('electrical.battery', true);
  until(() => false, 1);
  assert.ok(r.powered, 'battery bus');
  for (const n of [1, 2]) {
    const i = n - 1;
    sys.press(`engine${n}.start`);
    assert.ok(until(() => r.n2[i] >= 10.5, 20), `engine ${n} N2 reaches 10 % on the starter (${r.n2[i]})`);
    assert.equal(r.engines[i].lit, false, 'no light-off before fuel');
    sys.set(`engine${n}.fuel`, true);
    assert.ok(until(() => r.engines[i].running && !r.engines[i].starter, 60), `engine ${n} runs (N2 ${r.n2[i]})`);
    sys.set(`electrical.gen${n}`, true);
    until(() => false, 2);
  }
  sys.set('electrical.avionics', true);
  for (const l of ['beacon', 'nav', 'strobe', 'landing']) sys.set(`lights.${l}`, true);
  until(() => false, 3);
  assert.ok(r.engines[0].running && r.engines[1].running, 'both engines running');
  assert.ok(r.n1[0] > 28 && r.n1[0] < 40 && r.n1[1] > 28 && r.n1[1] < 40, `idle N1 ${r.n1}`);
  assert.ok(r.genOnline[0] && r.genOnline[1] && r.volts > 27, `generators ${r.genOnline} ${r.volts} V`);
  assert.equal(fm.hydraulics, true);
  assert.ok(r.gear.green.every(Boolean) && !r.gear.unsafe, 'three greens on the ground');
  const moved = Math.hypot(fm.pos[0] - start0[0], fm.pos[2] - start0[2]);
  assert.ok(moved < 0.5, `parking brake holds the jet at idle (${moved.toFixed(2)} m)`);
  const g0 = world.groundAt(fm.pos[0], fm.pos[2]).height;
  assert.ok(Math.abs(fm.pos[1] - g0 - S.restHeight) < 0.06, `parked CG height ${(fm.pos[1] - g0).toFixed(3)} vs restHeight ${S.restHeight}`);
  // squat switch: the gear handle cannot be raised on the ground
  sys.set('gear.handle', 'UP');
  until(() => false, 0.5);
  assert.equal(c.gear, 1, 'gear handle locked down on the ground');
  assert.equal(r.gear.handle, 'DOWN');

  // ---- takeoff: flaps 8, brakes off, full thrust; rotate at Vr, positive rate -> gear up, 400 ft -> flaps up
  const fuel0 = r.fuelTotalLbs;
  c.flaps = 0.2;
  c.parkingBrake = false;
  c.throttle = 1;
  sys.set('engine.throttle', 1);
  const hdg0 = fm.instruments(env).heading, rollStart = [...fm.pos];
  let iE = 0, th = null, liftoff = null, gearUpAt = null, maxVs = 0, maxN1 = 0;
  const pitchTo = (theta, ins) => {
    const e = theta - ins.pitch;
    iE = clamp(iE + (e * 0.03) / 60, -0.8, 0.8);
    c.pitch = clamp(0.09 * e - 0.1 * (fm.w[0] / DEG) + iE, -1, 1);
  };
  const speedByPitch = (kt, ins, lo = -3, hi = 18) => {
    if (th === null) th = ins.pitch;
    const e = ins.ias - kt;
    th = clamp(th + (e * 0.06) / 60, lo, hi);
    pitchTo(clamp(th + 0.4 * e, lo, hi), ins);
  };
  const altHold = (hM, ins) => {
    const vsT = clamp((hM - fm.pos[1]) * 0.1, -5, 5), e = vsT - fm.vel[1];
    if (th === null) th = ins.pitch;
    th = clamp(th + (e * 0.3) / 60, -10, 20);
    pitchTo(th + e * 1.0, ins);
  };
  const wings = (ins) => {
    if (fm.wow) {
      c.yaw = clamp(0.08 * wrap180(hdg0 - ins.heading) + 0.05 * (fm.w[1] / DEG), -1, 1);
      c.roll = clamp(-0.03 * ins.bank, -1, 1);
    } else {
      const bankCmd = clamp(wrap180(hdg0 - ins.heading) * 1.5, -20, 20);
      c.roll = clamp(0.04 * (bankCmd - ins.bank) - 0.02 * (-fm.w[2] / DEG), -1, 1);
      c.yaw = clamp(-fm.accelBody[0] * 0.08, -1, 1);
    }
  };
  const LEVEL_FT = 15000;
  const pilot = () => {
    const ins = fm.instruments(env);
    wings(ins);
    maxVs = Math.max(maxVs, r.vsi);
    maxN1 = Math.max(maxN1, r.n1[0], r.n1[1]);
    if (fm.wow && liftoff === null) {
      if (ins.ias < S.vSpeeds.vr) { c.pitch = 0; return; }
      pitchTo(9, ins);
      return;
    }
    if (liftoff === null) liftoff = { t, dist: Math.hypot(fm.pos[0] - rollStart[0], fm.pos[2] - rollStart[2]), ias: ins.ias };
    if (gearUpAt === null && r.vsi > 300 && r.agl > 35) { sys.set('gear.handle', 'UP'); gearUpAt = t; }
    if (r.agl > 400 && c.flaps > 0) c.flaps = 0;
    const altFt = fm.pos[1] * FT;
    if (altFt < LEVEL_FT - 800) {
      if (t - liftoff.t < 12) pitchTo(clamp(9 + (ins.ias - 150) * 0.2, 6, 14), ins);
      else speedByPitch(r.agl < 2500 ? 200 : 250, ins);
    } else {
      altHold(LEVEL_FT / FT, ins);
      if (c.throttle > 0.82) { c.throttle = 0.82; sys.set('engine.throttle', 0.82); }
    }
    // slowly trim the elevator out (as a pilot would) so the integrator never saturates
    c.trim = clamp(c.trim + clamp(c.pitch, -1, 1) * 0.02 / 60, -1, 1);
  };
  until(() => false, 300, pilot);

  assert.equal(nanAt, null, `NaN at t = ${nanAt}`);
  assert.ok(!fm.crashed, `crashed: ${fm.crashed}`);
  assert.ok(liftoff && liftoff.dist < 1500 && liftoff.ias > 115 && liftoff.ias < 160, `liftoff ${JSON.stringify(liftoff)}`);
  assert.ok(gearUpAt !== null && fm.gearPos < 0.01, `gear retracted (gearPos ${fm.gearPos})`);
  assert.ok(!r.gear.green.some(Boolean) && !r.gear.unsafe && r.gear.handle === 'UP', `gear indications ${JSON.stringify(r.gear)}`);
  assert.ok(fm.flap < 0.01, 'flaps up');
  assert.ok(maxVs > 3000, `initial climb ${maxVs.toFixed(0)} fpm`);
  assert.ok(maxN1 > 90, `take-off N1 ${maxN1.toFixed(1)}`);
  const altFt = fm.pos[1] * FT;
  assert.ok(Math.abs(altFt - LEVEL_FT) < 600, `levelled at ${altFt.toFixed(0)} ft`);
  assert.ok(r.ias > 200 && r.ias < S.vSpeeds.vmo, `cruise IAS ${r.ias.toFixed(0)}`);
  assert.ok(r.engines[0].running && r.engines[1].running, 'both engines still running');
  assert.ok(r.fuelTotalLbs < fuel0 - 100 && r.fuelTotalLbs > fuel0 - 1500, `fuel burn ${fuel0.toFixed(0)} -> ${r.fuelTotalLbs.toFixed(0)} lb`);
  assert.ok(Number.isFinite(fm.massDelta));
  const D = fm.damage;
  for (const k of ['noseGear', 'leftGear', 'rightGear', 'engine', 'leftWingInner', 'leftWingOuter', 'rightWingInner', 'rightWingOuter', 'hstab', 'vstab']) assert.equal(D[k], 'ok', k);
  assert.ok(D.fuselage > 0.99, `fuselage ${D.fuselage}`);
  assert.ok(!r.overspeed && !r.stickShaker && !r.gearHorn, 'no warnings in cruise');
  console.log(`smoke: liftoff ${liftoff.dist.toFixed(0)} m @ ${liftoff.ias.toFixed(0)} kt, gear up t=${gearUpAt.toFixed(1)} s, max VS ${maxVs.toFixed(0)} fpm, max N1 ${maxN1.toFixed(1)}, end ${altFt.toFixed(0)} ft ${r.ias.toFixed(0)} KIAS M${r.mach.toFixed(2)}, fuel ${fuel0.toFixed(0)}->${r.fuelTotalLbs.toFixed(0)} lb, events ${events}`);
});
