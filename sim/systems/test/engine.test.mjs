// Engine, fuel and electrical system tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, run, FT, KT } from './harness.mjs';
import { Pilot } from './pilot.mjs';

function groundSim(state = 'cold') {
  const sim = makeSim();
  sim.fm.reset([0, 1.28, 700], 0, 0, true);
  sim.sys.reset(state);
  return sim;
}

test('cold & dark: everything off, engine stopped, parking brake set', () => {
  const sim = groundSim('cold');
  const r = run(sim, 2);
  assert.equal(r.engineRunning, false);
  assert.equal(r.rpm, 0);
  assert.equal(r.volts, 0);
  assert.equal(sim.sys.state.engine.mixture, 0);
  assert.equal(sim.sys.state.engine.magnetos, 0);
  assert.equal(sim.fm.controls.parkingBrake, true);
  assert.equal(r.nav1.valid, false);
  assert.equal(r.ap.display, '');
});

test('cold start: battery -> fuel pump prime -> mixture rich -> mags START -> ~1000 rpm idle', () => {
  const sim = groundSim('cold');
  const { sys } = sim;
  sys.set('electrical.battery', true);
  sys.set('engine.mixture', 1);
  sys.set('engine.throttle', 0.08);
  sys.set('engine.fuelPump', true);
  let r = run(sim, 3);
  assert.ok(r.fuelFlow > 1, 'priming shows fuel flow');
  assert.ok(r.volts > 23.5 && r.volts < 26.5, `battery voltage ${r.volts}`);
  sys.set('engine.fuelPump', false);
  sys.set('engine.magnetos', 4);
  let crankRpm = 0, crankVolts = 99, t = 0;
  while (!r.engineRunning && t < 10) {
    r = run(sim, 0.1);
    t += 0.1;
    if (t > 0.8 && !r.engineRunning) {
      crankRpm = Math.max(crankRpm, r.rpm);
      crankVolts = Math.min(crankVolts, r.volts);
    }
    assert.ok(r.starterEngaged || r.engineRunning);
  }
  assert.ok(r.engineRunning, 'engine caught');
  assert.ok(crankRpm > 120 && crankRpm < 280, `cranking rpm ${crankRpm}`);
  assert.ok(crankVolts < 22.5, `starter load pulls the bus down (${crankVolts.toFixed(1)} V)`);
  sys.release('engine.magnetos');
  assert.equal(sys.state.engine.magnetos, 3, 'key springs back to BOTH');
  r = run(sim, 20);
  assert.ok(r.engineRunning);
  assert.ok(r.rpm > 850 && r.rpm < 1200, `idle rpm ${r.rpm}`);
  assert.ok(r.oilPress > 25, 'oil pressure rises');
  assert.equal(r.starterEngaged, false);
  // alternator on: charging, ~28 V
  sys.set('electrical.alternator', true);
  sys.set('engine.throttle', 0.2);
  r = run(sim, 10);
  assert.ok(r.volts > 27.3 && r.volts < 28.6, `bus volts with alternator ${r.volts}`);
  assert.ok(r.amps > 0, 'ammeter shows charge');
  assert.equal(r.annunciators.lowVolts, false);
});

test('no start without battery, without magnetos, or with mixture at idle cutoff', () => {
  for (const variant of ['battery', 'mags', 'mixture']) {
    const sim = groundSim('cold');
    const { sys } = sim;
    if (variant !== 'battery') sys.set('electrical.battery', true);
    if (variant !== 'mixture') sys.set('engine.mixture', 1);
    sys.set('engine.throttle', 0.08);
    sys.set('engine.magnetos', 4);
    // The 'mags' case: key in START then immediately OFF while cranking is impossible on the real
    // switch, so emulate "mags OFF" by cranking with magnetos 0 via the starter torque path.
    let r;
    if (variant === 'mags') {
      sys.set('engine.magnetos', 0);
      const u = sys.update.bind(sys);
      sys.update = (dt, e) => { u(dt, e); sim.fm.starterTorque = 100; };
      r = run(sim, 6);
    } else r = run(sim, 6);
    assert.equal(r.engineRunning, false, variant);
  }
});

test('mag check: single magneto drops ~75 rpm at runup; OFF kills the engine', () => {
  const sim = groundSim('ready');
  const { sys, fm } = sim;
  fm.controls.parkingBrake = true;
  // find throttle for ~1800 rpm
  let r = run(sim, 2);
  run(sim, 20, () => { fm.controls.throttle = Math.min(1, Math.max(0, fm.controls.throttle + (1800 - fm.rpm) * 0.00003)); });
  r = run(sim, 4);
  const both = r.rpm;
  assert.ok(Math.abs(both - 1800) < 60, `runup rpm ${both}`);
  sys.set('engine.magnetos', 2);
  r = run(sim, 4);
  const left = r.rpm;
  sys.set('engine.magnetos', 1);
  r = run(sim, 4);
  const right = r.rpm;
  sys.set('engine.magnetos', 3);
  const dropL = both - left, dropR = both - right;
  assert.ok(dropL > 40 && dropL < 125, `L drop ${dropL}`);
  assert.ok(dropR > 40 && dropR < 125, `R drop ${dropR}`);
  // static full-throttle rpm (brakes held)
  fm.controls.throttle = 1;
  r = run(sim, 10);
  assert.ok(r.rpm > 2280 && r.rpm < 2450, `static full-throttle rpm ${r.rpm}`);
  fm.controls.throttle = 0.3;
  sys.set('engine.magnetos', 0);
  r = run(sim, 8);
  assert.equal(r.engineRunning, false);
  assert.ok(r.rpm < 50, `stopped: ${r.rpm}`);
});

test('takeoff with systems: liftoff ~55-62 kt in ~200-350 m, full-rich ~13+ gph, climb ~700 fpm at 74 kt', () => {
  const sim = groundSim('ready');
  const { sys, fm, env } = sim;
  Object.assign(fm.controls, { trim: 0.1, parkingBrake: false });
  const p = new Pilot(fm, env);
  let r = run(sim, 2);
  sys.set('engine.throttle', 1);
  let lift = null, staticRpm = 0, ff = 0;
  const vs = [];
  run(sim, 100, (t) => {
    const i = fm.instruments(env);
    if (t > 6 && t < 6.1) { staticRpm = fm.rpm; ff = sys.readouts(env).fuelFlow; }
    p.headingHold(0, 1 / 60);
    if (!lift) {
      if (i.ias > 52) p.pitchHold(9, 1 / 60);
      else fm.controls.pitch = 0;
      if (!fm.onGround && fm.pos[1] > 1.5) lift = { ias: i.ias, dist: 700 - 20 - fm.pos[2] };
    } else {
      p.speedHold(74, 1 / 60);
      if (t > 50) vs.push(fm.vel[1] * 196.85);
    }
  });
  assert.ok(staticRpm > 2250 && staticRpm < 2500, `takeoff roll rpm ${staticRpm}`);
  assert.ok(ff > 12.5 && ff < 17, `takeoff fuel flow ${ff}`);
  assert.ok(lift, 'lifted off');
  assert.ok(lift.ias > 54 && lift.ias < 63, `liftoff ias ${lift.ias}`);
  assert.ok(lift.dist > 180 && lift.dist < 350, `ground roll ${lift.dist}`);
  const climb = vs.reduce((a, b) => a + b, 0) / vs.length;
  assert.ok(climb > 620 && climb < 850, `climb ${climb} fpm`);
});

test('cruise: 2400 rpm at 6000 ft leaned to peak EGT ~ 110 KTAS and ~9 gph', () => {
  const sim = makeSim();
  const { fm, sys, env } = sim;
  fm.reset([0, 6000 / FT, 0], 0, 105 / KT, false, 2, 0);
  sys.reset('air');
  const p = new Pilot(fm, env);
  const h0 = fm.pos[1];
  const fly = (secs) => run(sim, secs, () => {
    p.altHold(h0, 1 / 60);
    p.headingHold(0, 1 / 60);
    fm.controls.throttle = Math.max(0, Math.min(1, fm.controls.throttle + (2400 - fm.rpm) * 0.00002));
  });
  let r = fly(120);
  // lean: find peak EGT by stepping the mixture down, then set it there
  let best = { egt: 0, mix: 1 };
  for (let m = 1; m >= 0.5; m -= 0.025) {
    sys.set('engine.mixture', m);
    r = fly(12);
    if (r.egt > best.egt) best = { egt: r.egt, mix: m };
  }
  sys.set('engine.mixture', best.mix);
  r = fly(150);
  assert.ok(Math.abs(r.rpm - 2400) < 25, `rpm ${r.rpm}`);
  assert.ok(r.tas > 104 && r.tas < 118, `TAS ${r.tas}`);
  assert.ok(r.fuelFlow > 7.8 && r.fuelFlow < 10.2, `fuel flow ${r.fuelFlow}`);
  assert.ok(r.egt > 1300 && r.egt < 1550, `EGT ${r.egt}`);
  assert.ok(r.cht > 280 && r.cht < 450, `CHT ${r.cht}`);
  assert.ok(r.oilPress > 55 && r.oilPress < 95, `oil pressure ${r.oilPress}`);
  // full rich at altitude loses power
  sys.set('engine.mixture', 1);
  fm.controls.throttle = 1;
  const rich = run(sim, 10, () => { p.altHold(h0, 1 / 60); p.headingHold(0, 1 / 60); });
  sys.set('engine.mixture', best.mix);
  const lean = run(sim, 10, () => { p.altHold(h0, 1 / 60); p.headingHold(0, 1 / 60); });
  assert.ok(lean.rpm > rich.rpm + 20, `leaning gains rpm (${rich.rpm.toFixed(0)} -> ${lean.rpm.toFixed(0)})`);
  // over-leaning makes it rough, then idle cutoff stops it
  sys.set('engine.mixture', 0.45);
  r = run(sim, 5, () => { p.speedHold(70, 1 / 60); });
  assert.ok(r.engineRough > 0.2 || !r.engineRunning, 'too lean -> rough');
  sys.set('engine.mixture', 0);
  r = run(sim, 5, () => { p.speedHold(70, 1 / 60); });
  assert.equal(r.engineRunning, false);
});

test('fuel starvation: shutoff valve closed stops the engine; windmills in flight; restarts', () => {
  const sim = makeSim();
  const { fm, sys, env } = sim;
  fm.reset([0, 5000 / FT, 0], 0, 100 / KT, false, 2, 0);
  sys.reset('air');
  const p = new Pilot(fm, env);
  let r = run(sim, 5);
  assert.ok(r.engineRunning);
  sys.set('fuel.shutoff', false);
  let stopT = null;
  r = run(sim, 90, (t, rr) => {
    p.speedHold(68, 1 / 60);
    p.headingHold(0, 1 / 60);
    if (stopT === null && !rr.engineRunning) stopT = t;
  });
  assert.ok(stopT !== null && stopT > 5 && stopT < 60, `engine stopped after ${stopT}s`);
  assert.equal(r.engineDieReason, 'fuel starvation');
  assert.ok(r.rpm > 500 && r.rpm < 1400, `windmilling ${r.rpm} rpm`);
  // valve open again -> engine restarts by itself while windmilling
  sys.set('fuel.shutoff', true);
  r = run(sim, 20, () => { p.speedHold(68, 1 / 60); p.headingHold(0, 1 / 60); });
  assert.ok(r.engineRunning, 'restarts');
});

test('fuel: tank selector, burn per tank, empty tank starves the engine', () => {
  const sim = makeSim();
  const { fm, sys, env } = sim;
  fm.reset([0, 4000 / FT, 0], 0, 100 / KT, false, 2, 0);
  sys.reset('air');
  const p = new Pilot(fm, env);
  const fly = (s, cb) => run(sim, s, (t, r) => { p.speedHold(90, 1 / 60); p.headingHold(0, 1 / 60); if (cb) return cb(t, r); });
  const l0 = sys.fuel.left, r0 = sys.fuel.right;
  let r = fly(120);
  assert.ok(l0 - sys.fuel.left > 0.05 && r0 - sys.fuel.right > 0.05, 'BOTH draws from both');
  assert.ok(Math.abs((l0 - sys.fuel.left) - (r0 - sys.fuel.right)) < 0.02);
  sys.set('fuel.selector', 'LEFT');
  const r1 = sys.fuel.right;
  r = fly(60);
  assert.ok(Math.abs(sys.fuel.right - r1) < 1e-6, 'LEFT does not use the right tank');
  sys.set('fuel.left', 0.05);
  let stop = null;
  r = fly(120, (t, rr) => { if (stop === null && !rr.engineRunning) stop = t; });
  assert.ok(stop !== null, 'engine quits when the selected tank runs dry');
  assert.equal(r.annunciators.lowFuelL, true);
  sys.set('fuel.selector', 'RIGHT');
  r = fly(25);
  assert.ok(r.engineRunning, 'switching to the full tank restarts the windmilling engine');
});

test('electrical: battery drains without the alternator, low-volts annunciator, avionics/flaps need power', () => {
  const sim = groundSim('ready');
  const { fm, sys, env } = sim;
  fm.controls.parkingBrake = true;
  let r = run(sim, 2);
  assert.ok(r.volts > 27.5, `alternator bus ${r.volts}`);
  sys.set('electrical.alternator', false);
  sys.set('pitotHeat', true);
  r = run(sim, 1);
  assert.ok(r.volts < 25.8 && r.volts > 23, `battery bus ${r.volts}`);
  assert.ok(r.amps < -15, `discharging ${r.amps} A`);
  const soc0 = r.batterySOC, v0 = r.volts;
  r = run(sim, 600, null, 0.25);
  assert.ok(r.batterySOC < soc0 - 0.25, `SOC ${soc0} -> ${r.batterySOC}`);
  assert.ok(r.volts < v0 - 0.4, `voltage sags ${v0} -> ${r.volts}`);
  assert.equal(r.annunciators.lowVolts, true, `low volts at ${r.volts}`);
  r = run(sim, 1500, null, 0.25);
  assert.ok(r.volts < 18, `battery flat: ${r.volts}`);
  assert.equal(r.avionicsPowered, false);
  assert.equal(r.nav1.valid, false);
  assert.equal(r.fuelLeft, 0, 'fuel gauges dead');
  // flaps don't move without power
  fm.controls.flaps = 1;
  const f0 = fm.flap;
  run(sim, 3);
  assert.equal(fm.flap, f0);
  // engine keeps running on magnetos
  assert.equal(r.engineRunning, true);
});

test('vacuum gyros spin down when the engine stops: AI tumbles, DG drifts/freezes', () => {
  const sim = groundSim('ready');
  const { sys, fm } = sim;
  fm.controls.parkingBrake = true;
  let r = run(sim, 5);
  assert.ok(r.suction > 3.8, `suction ${r.suction}`);
  assert.ok(Math.abs(r.bank - r.trueBank) < 0.5 && Math.abs(r.pitch - r.truePitch) < 0.5, 'AI erect');
  assert.equal(r.annunciators.vacuum, false);
  sys.set('engine.mixture', 0);
  r = run(sim, 10);
  assert.equal(r.engineRunning, false);
  assert.equal(r.annunciators.vacuum, true);
  r = run(sim, 900, null, 0.1);
  assert.ok(r.gyroSpeed < 0.2, `rotor ${r.gyroSpeed}`);
  assert.ok(Math.abs(r.bank - r.trueBank) > 8, `AI tumbled: ${r.bank} vs ${r.trueBank}`);
});
