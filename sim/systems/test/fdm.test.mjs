// flight/fdm.js: classic behaviour unchanged when fm.enginePower is undefined, plus the realism effects
// enabled when the systems module drives the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { root, makeSim, run, FS, KT, FT, DEG } from './harness.mjs';

function loadIsolated(file) {
  const ctx = { Math, console };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'engine/math.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  return ctx.FS;
}

function classicFlight(FSX) {
  const fm = new FSX.FlightModel(FSX.C172);
  const env = { groundAt: (x, z) => ({ height: x > 30 ? 0 : 0, grass: z < -600, water: false }), wind: [2, 0, 1] };
  Object.assign(fm.controls, { throttle: 1, trim: 0.1 });
  fm.reset([0, 1.28, 0], 0, 0, true);
  const trace = [];
  for (let i = 0; i < 240 * 90; i++) {
    const ins = fm.instruments(env);
    fm.controls.pitch = ins.ias > 55 ? (ins.pitch < 8 ? 0.3 : -0.1) : 0;
    fm.controls.roll = -ins.bank * 0.03 + (i > 240 * 40 && i < 240 * 45 ? 0.4 : 0);
    fm.controls.yaw = (ins.heading > 180 ? 360 - ins.heading : -ins.heading) * 0.05;
    if (i === 240 * 50) fm.controls.flaps = 2 / 3;
    if (i === 240 * 60) fm.controls.throttle = 0.3;
    fm.step(1 / 240, env);
    if (i % 240 === 0) trace.push([...fm.pos, fm.rpm, fm.power, fm.flap].map((v) => +v.toFixed(9)));
  }
  return trace;
}

test('classic mode (enginePower undefined) is bit-identical to the pre-systems flight model', () => {
  const a = classicFlight(loadIsolated(path.join(root, 'sim/systems/test/fixtures/fdm.classic.js')));
  const b = classicFlight(loadIsolated(path.join(root, 'flight/fdm.js')));
  assert.deepEqual(b, a);
});

function engineSim(kt, altFt, opts) {
  const sim = makeSim(opts);
  sim.fm.reset([0, altFt / FT, 0], 0, kt / KT, false, 4, 0);
  sim.sys.reset('air');
  return sim;
}

test('left-turning tendency at full power and low speed (needs right rudder)', () => {
  const sim = engineSim(65, 3000);
  const { fm } = sim;
  fm.controls.throttle = 1;
  let yawAvg = 0, n = 0;
  run(sim, 6, () => {
    fm.controls.roll = -fm.instruments(sim.env).bank * 0.03;
    fm.controls.pitch = 0.15;
    fm.controls.yaw = 0;
    yawAvg += fm.w[1];
    n++;
  });
  assert.ok(yawAvg / n > 0.001, `yaws left: ${yawAvg / n}`); // mild, like the real C172 (a little right rudder)
});

test('adverse yaw: a roll to the right first yaws the nose left', () => {
  const yawAfter = (ail) => {
    const sim = engineSim(70, 3000);
    const { fm } = sim;
    run(sim, 0.5, () => { fm.controls.roll = ail; fm.controls.yaw = 0; });
    return { yaw: fm.w[1], roll: -fm.w[2] };
  };
  const ref = yawAfter(0), right = yawAfter(0.8), left = yawAfter(-0.8);
  assert.ok(right.roll > 0.1 && left.roll < -0.1, 'rolling');
  assert.ok(right.yaw - ref.yaw > 0.003, `right roll yaws left: ${right.yaw - ref.yaw}`);
  assert.ok(left.yaw - ref.yaw < -0.003, `left roll yaws right: ${left.yaw - ref.yaw}`);
});

test('uncoordinated (skidding) stall drops a wing', () => {
  const sim = engineSim(60, 4000);
  const { fm, env } = sim;
  fm.controls.throttle = 0.25;
  let maxBank = 0;
  run(sim, 25, (t) => {
    fm.controls.pitch = Math.min(1, t * 0.08);
    fm.controls.roll = 0;
    fm.controls.yaw = t > 6 ? -0.8 : 0; // left rudder, skid
    maxBank = Math.max(maxBank, Math.abs(fm.instruments(env).bank));
  });
  assert.ok(maxBank > 35, `wing drop: max bank ${maxBank}`);
});

test('tires: grass slows a roll-out more than asphalt; differential braking turns the aircraft', () => {
  const roll = (surface) => {
    const sim = makeSim({ surface });
    const { fm } = sim;
    fm.reset([200, 1.28, 0], 0, 20, true);
    sim.sys.reset('ready');
    fm.controls.parkingBrake = false;
    fm.controls.throttle = 0;
    const z0 = fm.pos[2];
    run(sim, 12);
    return z0 - fm.pos[2];
  };
  const asphaltDist = roll('asphalt');
  const grassDist = roll('grass');
  assert.ok(grassDist < asphaltDist * 0.9, `grass ${grassDist} vs asphalt ${asphaltDist}`);
  const sim = makeSim();
  const { fm, env } = sim;
  fm.reset([200, 1.28, 0], 0, 8, true);
  sim.sys.reset('ready');
  fm.controls.parkingBrake = false;
  fm.controls.throttle = 0.15;
  run(sim, 6, () => { fm.controls.brakeRight = 0.6; fm.controls.brakeLeft = 0; });
  const h = fm.instruments(env).heading;
  assert.ok(h > 10 && h < 180, `right brake turns right: heading ${h}`);
});

test('engine-out glide: windmilling prop, no NaN, sane sink rate', () => {
  const sim = engineSim(68, 4000);
  const { fm, sys } = sim;
  sys.set('engine.mixture', 0);
  let ok = true;
  const r = run(sim, 60, () => {
    const i = fm.instruments(sim.env);
    fm.controls.pitch = Math.max(-1, Math.min(1, 0.04 * (i.ias - 68)));
    fm.controls.roll = -i.bank * 0.03;
    if (!Number.isFinite(fm.pos[1]) || !Number.isFinite(fm.rpm)) ok = false;
  });
  assert.ok(ok);
  assert.equal(r.engineRunning, false);
  assert.ok(r.rpm > 400, `windmilling ${r.rpm}`);
  assert.ok(r.vsiTrue < -400 && r.vsiTrue > -1100, `glide sink ${r.vsiTrue}`);
});
