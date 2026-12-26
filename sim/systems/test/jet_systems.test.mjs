// Learjet 35A systems (sim/systems/jet/JetSystems.js): engines, start sequence, electrics, hydraulics, fuel,
// reversers, gear handle / indications, resets, readout compatibility, KAP 140 with the jet (needs FS.LJ35 + jet fdm).
// node --test sim/systems/test/jet_systems.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FS, fakeWorld, makeSim, run, root, FT, KT, NM } from './harness.mjs';

const ljPath = path.join(root, 'flight/lj35.js');
if (!FS.LJ35 && fs.existsSync(ljPath)) {
  try { vm.runInThisContext(fs.readFileSync(ljPath, 'utf8'), { filename: 'flight/lj35.js' }); } catch (e) { console.log('lj35.js not loadable yet:', e.message); }
}
const fdmJet = /jetThrust/.test(fs.readFileSync(path.join(root, 'flight/fdm.js'), 'utf8'));
// Minimal stand-in while flight/lj35.js does not exist yet: the C172 airframe with the jet fields JetSystems reads.
const STUB = {
  ...FS.C172, name: 'LJ35 stub', jet: true, mass: 6800,
  engines: [{ pos: [-1.3, 0.6, 3.9], maxThrust: 15570 }, { pos: [1.3, 0.6, 3.9], maxThrust: 15570 }],
  vSpeeds: { vs0: 95, vs: 105, vref: 125, vr: 120, v2: 130, vmo: 350, mmo: 0.81 }, flapNotches: [0, 0.2, 0.5, 1], flapMaxDeg: 40,
};
const { JetSystems } = await import(pathToFileURL(path.join(root, 'sim/systems/jet/JetSystems.js')).href);
const { TFE731, leverForN1 } = await import(pathToFileURL(path.join(root, 'sim/systems/jet/turbofan.js')).href);
const LBF = 4.44822;

function newFm() {
  if (FS.LJ35) {
    try { return new FS.FlightModel(FS.LJ35); } catch (e) { console.log('FS.LJ35 FlightModel failed, using stub:', e.message); }
  }
  return new FS.FlightModel(STUB);
}

// Jet + systems without stepping the physics (systems-only checks). onGround / velocity are imposed.
function jet({ mode = 'cold', air = false, altFt = 0, kt = 0, hdg = 0 } = {}) {
  const world = fakeWorld();
  const fm = newFm();
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind: [0, 0, 0] };
  const gy = -Math.min(...fm.spec.gear.map((g) => g.pos[1]));
  if (air) fm.reset([0, altFt / FT, 5000], hdg, kt / KT, false);
  else fm.reset([0, gy, 700], hdg, 0, true);
  fm.onGround = !air;
  fm.wow = !air;
  const sys = new JetSystems(fm, world);
  sys.reset(mode);
  const hold = () => {
    if (air) {
      fm.pos[1] = altFt / FT;
      const h = hdg * Math.PI / 180;
      fm.vel = [Math.sin(h) * kt / KT, 0, -Math.cos(h) * kt / KT];
    }
    fm.onGround = !air;
    fm.wow = !air;
  };
  const step = (sec, each) => {
    let r;
    for (let i = 0, n = Math.round(sec * 60); i < n; i++) {
      hold();
      sys.update(1 / 60, env);
      r = sys.readouts(env);
      if (each && each(i / 60, r) === false) break;
    }
    return r || sys.readouts(env);
  };
  return { world, fm, sys, env, step };
}

test('cold & dark: battery start of engine 1 (automatic sequence), generator, cross-start of engine 2', () => {
  const { sys, fm, step } = jet();
  let r = step(0.5);
  assert.equal(r.powered, false);
  assert.equal(r.engineRunning, false);
  assert.equal(fm.hydraulics, false, 'no hydraulics cold');
  assert.equal(fm.flapMotor, false);
  sys.press('engine1.start');
  r = step(1);
  assert.equal(r.starterEngaged, false, 'no start without electrical power');
  sys.set('electrical.battery', true);
  r = step(0.5);
  assert.ok(r.powered && r.volts > 23 && r.volts < 26.5, `battery bus ${r.volts}`);
  assert.equal(r.avionicsPowered, false, 'avionics master off');
  sys.set('engine1.fuel', true);
  sys.press('engine1.start');
  let peak = 0, litAt = null, idleAt = null, minV = 99, n2AtLight = null;
  r = step(60, (t, rr) => {
    peak = Math.max(peak, rr.itt[0]);
    minV = Math.min(minV, rr.volts);
    if (litAt === null && sys.eng[0].lit) { litAt = t; n2AtLight = rr.n2[0]; }
    if (idleAt === null && rr.n2[0] > TFE731.n2Idle - 0.5) idleAt = t;
  });
  assert.ok(litAt > 2 && litAt < 12, `light-off at ${litAt}`);
  assert.ok(n2AtLight >= 10 && n2AtLight < 22, `light-off N2 ${n2AtLight}`);
  assert.ok(idleAt > 28 && idleAt < 42, `stabilised at idle after ${idleAt} s`);
  assert.ok(peak > 600 && peak < 900, `ITT peak ${peak}`);
  assert.ok(minV > 16 && minV < 23, `battery sags while cranking ${minV}`);
  assert.ok(r.n1[0] > 30 && r.n1[0] < 40, `idle N1 ${r.n1[0]}`);
  assert.ok(r.itt[0] > 400 && r.itt[0] < 560, `idle ITT ${r.itt[0]}`);
  assert.ok(r.oilPress[0] > 25 && r.oilPress[0] < 50, `oil ${r.oilPress[0]}`);
  assert.equal(r.starterEngaged, false, 'starter cut out');
  assert.equal(r.engineRunning, true);
  assert.equal(fm.engineRunning, true);
  assert.equal(fm.hydraulics, true, 'engine-driven pump');
  assert.equal(fm.flapMotor, true);
  assert.equal(r.genOnline[0], false, 'GEN switch still off');
  assert.equal(r.annunciators.gen1, true);
  sys.set('electrical.gen1', true);
  r = step(1);
  assert.equal(r.genOnline[0], true);
  assert.ok(Math.abs(r.volts - 28.5) < 0.3, `gen bus ${r.volts}`);
  assert.ok(r.amps > 0, 'battery charging');
  assert.equal(r.annunciators.gen1, false);
  // engine 2: cross-start with generator 1 holding the bus up -> quicker
  sys.set('engine2.fuel', true);
  sys.press('engine2.start');
  let idle2 = null;
  r = step(60, (t, rr) => { if (idle2 === null && rr.n2[1] > TFE731.n2Idle - 0.5) idle2 = t; });
  assert.ok(idle2 < idleAt && idle2 > 20, `cross start ${idle2} s vs battery ${idleAt} s`);
  sys.set('electrical.gen2', true);
  sys.set('electrical.avionics', true);
  r = step(1);
  assert.ok(r.genOnline[0] && r.genOnline[1]);
  assert.equal(r.avionicsPowered, true);
  assert.equal(r.nav1.valid, true, 'NAV1 receives the ILS once avionics are on');
  assert.equal(r.annunciators.masterCaution, false, JSON.stringify(r.annunciators));
  assert.equal(Number(r.oilPress) > 25, true, 'array oilPress coerces to the lower engine');
});

test('fuel cutoff shuts the engine down; a start without fuel only motors the core', () => {
  const { sys, step } = jet({ mode: 'ready' });
  let r = step(1);
  assert.equal(r.engines[0].running, true);
  sys.set('engine1.fuel', false);
  r = step(2);
  assert.equal(sys.eng[0].lit, false, 'flame out on cutoff');
  assert.equal(r.engines[0].dieReason, 'cutoff');
  r = step(40);
  assert.ok(r.n2[0] < 6, `spun down ${r.n2[0]}`);
  assert.ok(r.annunciators.oilPress1, 'oil pressure light');
  assert.equal(r.genOnline[0], false);
  // dry motoring: fuel lever off -> no light-off, N2 stays around the starter's motoring speed
  sys.press('engine1.start');
  r = step(20);
  assert.equal(sys.eng[0].lit, false);
  assert.ok(r.n2[0] > 15 && r.n2[0] < 27, `motoring ${r.n2[0]}`);
  assert.ok(r.fuelFlowPph[0] < 1);
  // fuel lever ON during motoring -> light-off and normal start
  sys.set('engine1.fuel', true);
  r = step(40);
  assert.equal(r.engines[0].running, true);
  assert.ok(r.n2[0] > 55);
  // second press of START aborts a start
  sys.set('engine1.fuel', false);
  step(45);
  sys.press('engine1.start');
  step(3);
  assert.equal(sys.eng[0].starter, true);
  sys.press('engine1.start');
  r = step(0.2);
  assert.equal(sys.eng[0].starter, false, 'aborted');
});

test('take-off thrust, spool-up time, fuel flow and ITT are sane (sea level static)', () => {
  const { sys, fm, step } = jet({ mode: 'ready' });
  let r = step(2);
  assert.ok(Math.abs(r.n1[0] - 33) < 1.5 && Math.abs(r.n2[0] - 56) < 1.5, `idle ${r.n1[0]} / ${r.n2[0]}`);
  assert.ok(r.fuelFlowPph[0] > 180 && r.fuelFlowPph[0] < 320, `idle FF ${r.fuelFlowPph[0]}`);
  const idleThr = r.thrustLbs[0];
  assert.ok(idleThr > 80 && idleThr < 300, `idle thrust ${idleThr} lbf`);
  fm.controls.throttle = 1; // keyboard / gamepad write fm.controls directly
  let t90 = null;
  r = step(15, (t, rr) => { if (t90 === null && rr.n1[0] >= 90) t90 = t; });
  assert.equal(sys.state.engine.throttle, 1, 'state mirrors fm.controls.throttle');
  assert.ok(t90 > 3 && t90 < 9, `idle -> 90 % N1 in ${t90} s`);
  for (let i = 0; i < 2; i++) {
    assert.ok(r.n1[i] > 95 && r.n1[i] <= 101.5, `TO N1 ${r.n1[i]}`);
    assert.ok(r.thrustLbs[i] > 3200 && r.thrustLbs[i] < 3600, `TO thrust ${r.thrustLbs[i]} lbf`);
    assert.ok(r.fuelFlowPph[i] > 1100 && r.fuelFlowPph[i] < 1500, `TO FF ${r.fuelFlowPph[i]} pph`);
    assert.ok(r.itt[i] > 750 && r.itt[i] < 907, `TO ITT ${r.itt[i]}`);
    assert.ok(r.oilPress[i] > 38 && r.oilPress[i] < 50, `oil ${r.oilPress[i]}`);
  }
  assert.ok(fm.jetThrust.length === fm.spec.engines.length && fm.jetThrust.every((t) => t > 3200 * LBF), `fm.jetThrust ${fm.jetThrust}`);
  assert.ok(r.rpm > 2500 && r.rpm < 2750, `rpm slot ${r.rpm}`);
  assert.ok(fm.enginePower > 0.9 && fm.enginePower <= 1);
  // fuel burn reduces the mass
  const m0 = fm.massDelta;
  step(60);
  assert.ok(fm.massDelta < m0 - 15, `burn ${m0} -> ${fm.massDelta} kg`);
  fm.controls.throttle = 0;
  let tIdle = null;
  r = step(12, (t, rr) => { if (tIdle === null && rr.n1[0] < 40) tIdle = t; });
  assert.ok(tIdle > 2 && tIdle < 9, `spool-down ${tIdle}`);
});

test('thrust & fuel flow at altitude: climb and FL410 cruise', () => {
  const climb = jet({ mode: 'air', air: true, altFt: 10000, kt: 290 });
  climb.sys.set('engine.throttle', 1);
  let r = climb.step(15);
  assert.ok(r.thrustLbs[0] > 1500 && r.thrustLbs[0] < 2700, `climb thrust 10000 ft ${r.thrustLbs[0]}`);
  assert.ok(r.fuelFlowPph[0] > 800 && r.fuelFlowPph[0] < 1300, `climb FF ${r.fuelFlowPph[0]}`);
  const cr = jet({ mode: 'air', air: true, altFt: 41000, kt: 450 });
  cr.sys.set('engine.throttle', leverForN1(95, false, 41000));
  r = cr.step(20);
  assert.ok(Math.abs(r.mach - 0.785) < 0.02, `mach ${r.mach}`);
  assert.ok(r.ias > 200 && r.ias < 245, `ias ${r.ias}`);
  assert.ok(Math.abs(r.n1[0] - 95) < 1.5, `N1 ${r.n1[0]}`);
  assert.ok(r.fuelFlowPph[0] > 450 && r.fuelFlowPph[0] < 550, `cruise FF ${r.fuelFlowPph[0]} pph`);
  assert.ok(r.thrustLbs[0] > 450 && r.thrustLbs[0] < 800, `cruise thrust ${r.thrustLbs[0]} lbf`);
  assert.ok(r.itt[0] > 700 && r.itt[0] < 880, `cruise ITT ${r.itt[0]}`);
  assert.equal(r.overspeed, false);
  // overspeed clacker above Mmo
  const os = jet({ mode: 'air', air: true, altFt: 41000, kt: 480 });
  r = os.step(1);
  assert.ok(r.mach > 0.82 && r.overspeed === true, `mach ${r.mach}`);
});

test('reverse thrust only on the ground, near idle, with hydraulics', () => {
  const g = jet({ mode: 'ready' });
  let r = g.step(1);
  g.sys.set('engine.throttle', 0.5);
  g.sys.set('engine.reverse', 1);
  r = g.step(3);
  assert.ok(r.reverse < 0.02, 'no deploy with the thrust levers advanced');
  g.sys.set('engine.throttle', 0);
  r = g.step(0.6);
  assert.ok(r.reverse > 0.1 && r.reverse < 0.98, 'in transit');
  assert.ok(r.annunciators.rev1, 'REV UNLOCK light');
  r = g.step(10);
  assert.ok(r.reverserDeployed && r.annunciators.rev1Deployed);
  const maxFwd = g.sys.eng[0].maxThrust;
  for (let i = 0; i < 2; i++) {
    assert.ok(r.n1[i] > 80 && r.n1[i] < 92, `reverse N1 ${r.n1[i]}`);
    assert.ok(r.thrust[i] < -0.3 * maxFwd && r.thrust[i] > -0.45 * maxFwd, `reverse thrust ${r.thrust[i]} N`);
  }
  assert.ok(g.fm.jetThrust.every((t) => t < 0));
  // forward thrust lever ignored while the reversers are out
  g.sys.set('engine.throttle', 1);
  r = g.step(2);
  assert.ok(r.thrust[0] < 0, 'still reversing');
  g.sys.set('engine.throttle', 0);
  g.sys.set('engine.reverse', 0);
  r = g.step(8);
  assert.ok(r.reverse < 0.01 && r.thrust[0] > 0, 'stowed, forward idle');
  // partial reverse lever: deployed, reverse power ~ lever travel
  g.sys.set('engine.reverse', 0.3);
  r = g.step(10);
  assert.ok(r.reverserDeployed && r.n1[0] > 45 && r.n1[0] < 55, `partial reverse N1 ${r.n1[0]}`);
  g.sys.set('engine.reverse', 0);
  r = g.step(8);
  // main.js Shift+F flow: levers to idle + reverse 1, then the thrust levers ramp up as reverse power; release stows
  g.fm.controls.throttle = 0;
  g.sys.set('engine.throttle', 0);
  g.sys.set('engine.reverse', 1);
  r = g.step(10, () => { g.fm.controls.throttle = Math.min(0.85, g.fm.controls.throttle + 0.5 / 60); });
  assert.ok(r.reverserDeployed && r.thrust[0] < -0.25 * maxFwd, `Shift+F reverse ${r.thrust[0]}`);
  g.fm.controls.throttle = 0;
  g.sys.set('engine.reverse', 0);
  r = g.step(8);
  assert.ok(r.reverse < 0.01 && r.n1[0] < 36, 'stowed at idle');
  // in flight: the squat switch inhibits deployment
  const a = jet({ mode: 'air', air: true, altFt: 3000, kt: 160 });
  a.sys.set('engine.throttle', 0);
  a.sys.set('engine.reverse', 1);
  r = a.step(5);
  assert.ok(r.reverse < 0.01 && r.thrust[0] > -100, `no reverser in flight (${r.reverse}, ${r.thrust[0]})`);
  // no hydraulics (cold, battery only) -> no deployment
  const c = jet();
  c.sys.set('electrical.battery', true);
  c.sys.set('engine.reverse', 1);
  r = c.step(3);
  assert.ok(r.reverse < 0.01);
});

test('gear handle (squat switch lock), three greens, unsafe light, gear warning horn', () => {
  const g = jet({ mode: 'ready' });
  let r = g.step(0.5);
  assert.equal(r.gear.handle, 'DOWN');
  assert.deepEqual(r.gear.green, [true, true, true]);
  assert.equal(r.gear.unsafe, false);
  g.sys.set('gear.handle', 'UP');
  r = g.step(0.2);
  assert.equal(g.fm.controls.gear, 1, 'locked down with weight on wheels');
  assert.equal(r.gear.handle, 'DOWN');
  assert.equal(r.gear.locked, true);
  g.fm.controls.gear = 0; // G key writes fm.controls directly
  r = g.step(0.2);
  assert.equal(g.fm.controls.gear, 1);
  // airborne: handle works both ways (state <-> fm.controls.gear)
  const a = jet({ mode: 'ready', air: true, altFt: 1500, kt: 180 });
  const fm = a.fm;
  a.sys.set('gear.handle', 'DOWN');
  fm.gearPos = 1;
  r = a.step(0.2);
  assert.deepEqual(r.gear.green, [true, true, true]);
  a.sys.toggle('gear.handle');
  r = a.step(0.1);
  assert.equal(fm.controls.gear, 0);
  assert.equal(r.gear.handle, 'UP');
  fm.gearPos = 0.5; // in transit
  r = a.step(0.1);
  assert.equal(r.gear.unsafe, true);
  assert.deepEqual(r.gear.green, [false, false, false]);
  fm.gearPos = 0;
  r = a.step(0.1);
  assert.equal(r.gear.unsafe, false, 'up and locked');
  fm.controls.gear = 1;
  r = a.step(0.1);
  assert.equal(r.gear.handle, 'DOWN', 'state mirrors fm.controls.gear');
  assert.equal(r.gear.unsafe, true, 'handle down, gear still up');
  // horn: gear up, thrust levers idle below 1000 ft AGL
  fm.controls.gear = 0;
  a.sys.set('engine.throttle', 0.6);
  r = a.step(0.2);
  assert.equal(r.gearHorn, false, 'power on, 1500 ft');
  const low = jet({ mode: 'air', air: true, altFt: 800, kt: 150 });
  low.fm.gearPos = 0;
  low.sys.set('engine.throttle', 0.05);
  r = low.step(0.5);
  assert.equal(r.gearHorn, true, 'idle below 1000 ft, gear up');
  low.sys.press('gear.hornMute');
  r = low.step(0.2);
  assert.equal(r.gearHorn, false, 'muted');
  low.fm.flap = low.fm.controls.flaps = 1; // landing flaps: cannot be silenced
  r = low.step(0.2);
  assert.equal(r.gearHorn, true);
  low.fm.gearPos = 1;
  low.sys.set('gear.handle', 'DOWN');
  r = low.step(0.2);
  assert.equal(r.gearHorn, false, 'gear down and locked');
});

test('hydraulics: engine pumps or the electric aux pump drive gear / flaps (fm.hydraulics, fm.flapMotor)', () => {
  const c = jet();
  c.sys.set('electrical.battery', true);
  let r = c.step(1);
  assert.equal(c.fm.hydraulics, false);
  assert.ok(r.annunciators.hydPress);
  c.sys.set('hydraulics.auxPump', true);
  r = c.step(5);
  assert.equal(c.fm.hydraulics, true, `aux pump ${r.hydPress}`);
  assert.equal(c.fm.flapMotor, true);
  c.sys.set('electrical.battery', false);
  r = c.step(1);
  assert.equal(c.fm.flapMotor, false, 'no DC power for the flap control valve');
});

test('fuel: wing + tip tanks, tip-to-wing transfer, crossfeed, low fuel light, massDelta', () => {
  const g = jet({ mode: 'ready' });
  let r = g.step(0.5);
  const T = r.fuelTanks, LB = 0.45359237;
  const ref = g.fm.spec.fuelRef != null ? g.fm.spec.fuelRef / LB : 4000; // spec.fuelRef is kg (fuel inside spec.mass)
  const cap = g.fm.spec.maxFuel > 0 ? g.fm.spec.maxFuel / LB : 6000;
  assert.ok(Math.abs(T.capacity - cap) < 1 && cap > 5800 && cap < 6400, `usable ${T.capacity} lbs`);
  assert.ok(Math.abs(T.wingCapacity / T.sideCapacity - 1700 / 3000) < 1e-6);
  assert.ok(Math.abs(r.fuelTotalLbs - ref) < 1, `default load ${r.fuelTotalLbs}`);
  assert.ok(Math.abs(g.fm.massDelta) < 0.5, 'reference fuel -> massDelta 0');
  assert.ok(Math.abs(r.fuelLeft - ref / 2 / 6.7) < 0.5, 'fuelLeft in gal');
  g.sys.set('fuel.totalLbs', cap);
  r = g.step(0.1);
  assert.ok(Math.abs(r.fuelTanks.tipL - T.tipCapacity) < 0.1, `tip ${r.fuelTanks.tipL}`);
  assert.ok(Math.abs(g.fm.massDelta - (cap - ref) * LB) < 2, `massDelta ${g.fm.massDelta}`);
  // low fuel: 300 lbs per side (tips empty)
  g.sys.set('fuel.leftLbs', 300);
  g.sys.set('fuel.rightLbs', 900);
  r = g.step(0.1);
  assert.equal(r.annunciators.lowFuelL, true);
  assert.equal(r.annunciators.lowFuelR, false);
  assert.equal(r.annunciators.fuelImbalance, true);
  // crossfeed: both engines feed from the heavier (right) side
  g.sys.set('fuel.crossfeed', true);
  const l0 = r.fuelLeftLbs, rr0 = r.fuelRightLbs;
  r = g.step(60);
  assert.ok(Math.abs(r.fuelLeftLbs - l0) < 0.01, 'left untouched');
  assert.ok(rr0 - r.fuelRightLbs > 6, 'right feeds both');
  // tip -> wing gravity transfer keeps the wing full while the tip has fuel
  g.sys.set('fuel.crossfeed', false);
  g.sys.set('fuel.leftLbs', T.wingCapacity + 800);
  g.fm.controls.throttle = 1;
  r = g.step(30);
  assert.ok(Math.abs(r.fuelTanks.wingL - T.wingCapacity) < 2 && r.fuelTanks.tipL < 800, `wing ${r.fuelTanks.wingL} tip ${r.fuelTanks.tipL}`);
  // starvation: empty side, no crossfeed -> flameout
  g.sys.set('fuel.leftLbs', 0.5);
  r = g.step(10);
  assert.equal(g.sys.eng[0].lit, false, 'engine 1 starved');
  assert.equal(r.engines[0].dieReason, 'starved');
  assert.equal(g.sys.eng[1].lit, true);
});

test("resets: 'ready' and 'air' (also when sys.reset comes before fm.reset), readout compatibility with the C172", () => {
  const g = jet({ mode: 'ready' });
  let r = g.step(0.5);
  assert.ok(r.engines.every((e) => e.running) && r.genOnline.every(Boolean) && r.avionicsPowered);
  assert.equal(g.sys.state.nav1.active, 110.3, 'NAV1 tuned to the nearest ILS');
  assert.equal(r.nav1.isLoc, true);
  assert.equal(g.fm.controls.gear, 1);
  assert.ok(r.n1.every((n) => n > 30 && n < 36));
  // main.js order for in-air starts: sys.reset('air') then fm.reset(...)
  const world = fakeWorld();
  const fm = newFm();
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind: [0, 0, 0] };
  const sys = new JetSystems(fm, world);
  sys.reset('air');
  fm.reset([0, 25000 / FT, 9000], 90, 420 / KT, false, 1, 0);
  if (fm.gearPos !== undefined) fm.gearPos = 1;
  sys.update(1 / 60, env);
  r = sys.readouts(env);
  assert.equal(r.gear.handle, 'UP');
  assert.equal(fm.controls.gear, 0);
  if (fm.gearPos !== undefined) assert.ok(r.gear.pos < 0.01, 'gear snapped up for the in-flight start');
  assert.ok(r.n1.every((n) => n > 70 && n < 101.5), `cruise-ish N1 ${r.n1}`);
  assert.ok(r.engineRunning && r.avionicsPowered && fm.hydraulics);
  assert.equal(sys.state.ap.altTarget, 25000);
  assert.equal(sys.state.ap.hdgBug, 90);
  assert.ok(Math.abs(r.ias - 420 * Math.sqrt(FS.airDensity(25000 / FT) / 1.225)) < 15, `ias starts at the true value ${r.ias}`);
  // explicitly set gear DOWN after reset (ILS final start) is honoured
  sys.reset('air');
  fm.reset([0, 2000 / FT, 9000], 0, 150 / KT, false, 2, -3);
  fm.controls.gear = 1;
  fm.controls.throttle = 0.4;
  sys.update(1 / 60, env);
  r = sys.readouts(env);
  assert.equal(r.gear.handle, 'DOWN');
  if (fm.gearPos !== undefined) assert.deepEqual(r.gear.green, [true, true, true]);
  assert.equal(sys.state.engine.throttle, 0.4, 'caller throttle kept');
  // every C172 readout field is present
  const c172 = makeSim();
  c172.sys.reset('ready');
  const r172 = c172.sys.readouts(c172.env);
  const missing = Object.keys(r172).filter((k) => !(k in r));
  assert.deepEqual(missing, [], 'missing C172 readout fields');
  for (const k of ['nav1', 'nav2', 'ap', 'annunciators', 'markers', 'raw', 'xpdr']) {
    const miss = Object.keys(r172[k]).filter((kk) => !(kk in r[k]));
    assert.deepEqual(miss, [], `${k} fields`);
  }
  for (const k of ['mach', 'n1', 'n2', 'itt', 'fuelFlowPph', 'oilPress', 'fuelTotalLbs', 'gear', 'speedbrake', 'reverse']) assert.ok(k in r, k);
  assert.equal(r.suction, 5);
  // C172-only state paths used by shared UI code keep working
  assert.equal(sys.state.engine.mixture, 1);
  for (const p of ['com1.swap', 'nav1.swap', 'xpdr.ident', 'ap.BARO', 'dg.sync', 'clock.startStop']) sys.press(p);
  sys.adjust('com1.standby', 0.025);
  sys.adjust('xpdr.code', 1);
  sys.toggle('lights.landing');
  assert.equal(sys.state.lights.landing, true);
});

// Speed hold for the closed-loop autopilot tests (the KAP 140 has no autothrottle): PI on IAS with a lead term on
// the IAS trend, so the throttle does not pump the phugoid through the engine spool lag.
function speedHold(fm, kt, base = 0.4) {
  let iasP = null, acc = 0, I = 0;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  return (t, r) => {
    if (iasP === null) iasP = r.ias;
    acc += ((r.ias - iasP) * 60 - acc) * 0.05;
    iasP = r.ias;
    const e = kt - r.ias;
    I = clamp(I + e * 0.0003, -0.5, 0.6);
    fm.controls.throttle = clamp(base + 0.02 * e - 0.3 * acc + I, 0, 1);
  };
}
const canFly = !!(FS.LJ35 && fdmJet);
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

test('KAP 140 flies the Learjet: HDG + ALT hold, VS climb with altitude capture (needs FS.LJ35 + jet fdm)', { skip: !canFly && 'FS.LJ35 / jet fdm not available yet' }, () => {
  const world = fakeWorld();
  const fm = new FS.FlightModel(FS.LJ35);
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind: [3, 0, -2] };
  const sys = new JetSystems(fm, world);
  sys.reset('air');
  const tas = 250 / KT / Math.sqrt(FS.airDensity(12000 / FT) / 1.225);
  fm.reset([0, 12000 / FT, 5000], 0, tas, false, 1.5, 0);
  fm.controls.trim = (FS.LJ35.startTrim || {}).cruise || 0;
  const sim = { fm, sys, env };
  const thr = speedHold(fm, 250, 0.6);
  run(sim, 2, thr);
  sys.press('ap.AP');
  sys.press('ap.ALT');
  let r = run(sim, 1, thr);
  assert.equal(r.ap.on, true);
  assert.equal(r.ap.vertical, 'ALT');
  const held = r.ap.altHold;
  sys.set('ap.hdgBug', 90);
  sys.press('ap.HDG');
  let dev = 0, maxBank = 0;
  r = run(sim, 120, (t, rr) => { thr(t, rr); if (t > 5) dev = Math.max(dev, Math.abs(rr.altitude - held)); maxBank = Math.max(maxBank, Math.abs(rr.trueBank)); });
  assert.ok(!fm.crashed);
  assert.equal(r.ap.lateral, 'HDG');
  assert.ok(Math.abs(wrap180(r.heading - 90)) < 3, `heading ${r.heading}`);
  assert.ok(maxBank < 22, `bank ${maxBank}`);
  assert.ok(dev < 100, `ALT hold deviation ${dev} ft`);
  // VS climb +1000 fpm with preselect capture
  sys.set('ap.altTarget', 14000);
  sys.press('ap.ALT');
  for (let i = 0; i < 10; i++) sys.press('ap.UP');
  assert.equal(sys.state.ap.vsTarget, 1000);
  const vss = [];
  let over = 0;
  r = run(sim, 200, (t, rr) => { thr(t, rr); if (t > 20 && rr.ap.vertical === 'VS') vss.push(rr.vsiTrue); over = Math.max(over, rr.altitude - 14000); });
  const avg = vss.reduce((a, b) => a + b, 0) / Math.max(1, vss.length);
  assert.ok(Math.abs(avg - 1000) < 120, `VS hold ${avg}`);
  assert.equal(r.ap.vertical, 'ALT', 'captured 14000');
  assert.ok(Math.abs(r.altitude - 14000) < 60, `level at ${r.altitude}`);
  assert.ok(over < 120, `overshoot ${over}`);
});

test('KAP 140 APR: the Learjet flies the ILS (gear down, flaps 20, 150 KIAS) to 200 ft within 1 dot', { skip: !canFly && 'FS.LJ35 / jet fdm not available yet' }, () => {
  const world = fakeWorld();
  const fm = new FS.FlightModel(FS.LJ35);
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind: [3, 0, 2] };
  const sys = new JetSystems(fm, world);
  sys.reset('air');
  const tas = 150 / KT / Math.sqrt(FS.airDensity(2500 / FT) / 1.225);
  fm.reset([1500, 2500 / FT, 800 + 11 * NM], 340, tas, false, 2, 0);
  fm.controls.gear = 1;
  fm.controls.flaps = fm.flap = 0.5;
  fm.controls.trim = (FS.LJ35.startTrim || {}).approach || 0;
  const sim = { fm, sys, env };
  const thr = speedHold(fm, 150);
  run(sim, 3, thr);
  sys.set('nav1.active', 110.3);
  sys.set('ap.hdgBug', 340);
  sys.press('ap.AP');
  sys.press('ap.HDG');
  sys.press('ap.ALT');
  sys.press('ap.APR');
  let r = run(sim, 1, thr);
  assert.deepEqual(r.gear.green, [true, true, true], 'gear snapped down by the in-flight reset');
  assert.ok(r.ap.armed.includes('APR') && r.ap.armed.includes('GS'), r.ap.display);
  let locCap = null, gsCap = null, worstCdi = 0, worstGs = 0, maxBank = 0;
  r = run(sim, 900, (t, rr) => {
    thr(t, rr);
    if (!locCap && rr.ap.lateral === 'APR') locCap = t;
    if (!gsCap && rr.ap.vertical === 'GS') gsCap = t;
    maxBank = Math.max(maxBank, Math.abs(rr.trueBank));
    if (gsCap && rr.agl < 1500) { worstCdi = Math.max(worstCdi, Math.abs(rr.nav1.cdi)); worstGs = Math.max(worstGs, Math.abs(rr.nav1.gs)); }
    if (rr.agl < 200) return false;
  });
  assert.ok(locCap !== null && gsCap !== null && gsCap > locCap, `LOC ${locCap} GS ${gsCap}`);
  assert.ok(r.agl < 210 && !fm.crashed, `reached 200 ft (agl ${r.agl})`);
  assert.ok(worstCdi < 0.2, `LOC within 1 dot: ${worstCdi}`);
  assert.ok(worstGs < 0.25, `GS within 1 dot: ${worstGs}`);
  assert.ok(maxBank < 21.5, `bank ${maxBank}`);
  assert.equal(r.gearHorn, false, 'gear down: no horn');
});

test('with the jet flight model: take-off, gear retraction on hydraulics, reverser rollout (no surge when stowing), FL410 cruise fuel flow', { skip: !canFly && 'FS.LJ35 / jet fdm not available yet' }, () => {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const world = fakeWorld();
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind: [0, 0, 0] };
  // --- take-off ---
  let fm = new FS.FlightModel(FS.LJ35);
  fm.reset([0, FS.LJ35.restHeight || 1.3, 780], 0, 0, true);
  let sys = new JetSystems(fm, world);
  sys.reset('ready');
  Object.assign(fm.controls, { trim: (FS.LJ35.startTrim || {}).takeoff || 0, flaps: 0.2, parkingBrake: false });
  fm.flap = 0.2;
  let sim = { fm, sys, env };
  run(sim, 2);
  let lift = null, gearCmd = null, gearUpAt = null, maxVs = 0;
  let r = run(sim, 75, (t, rr) => {
    fm.controls.throttle = 1;
    const pitchT = rr.ias > 120 ? clamp((rr.ias - 120) * 1.5, 0, 10) : 0;
    fm.controls.pitch = clamp((pitchT - rr.truePitch) * 0.08 - fm.w[0] * 0.6, -0.6, 0.6);
    fm.controls.roll = clamp(-rr.trueBank * 0.05, -0.5, 0.5);
    if (!lift && !fm.wow && rr.agl > 5) lift = { t, ias: rr.ias };
    if (lift && gearCmd === null && t > lift.t + 3) { sys.set('gear.handle', 'UP'); gearCmd = t; }
    if (gearCmd !== null && gearUpAt === null && rr.gear.pos < 0.01) gearUpAt = t;
    if (gearCmd !== null && t > gearCmd + 3) fm.controls.flaps = 0;
    if (t > 40) maxVs = Math.max(maxVs, rr.vsiTrue);
  });
  assert.ok(!fm.crashed && lift, 'airborne');
  assert.ok(lift.ias > 110 && lift.ias < 150, `liftoff at ${lift.ias} kt`);
  assert.ok(gearUpAt - gearCmd > 4 && gearUpAt - gearCmd < 10, `gear transit ${gearUpAt - gearCmd} s`);
  assert.equal(r.gear.unsafe, false);
  assert.deepEqual(r.gear.green, [false, false, false]);
  assert.ok(maxVs > 2500, `climb ${maxVs} fpm`);
  assert.ok(r.fuelFlowPph.every((f) => f > 1000 && f < 1600), `climb FF ${r.fuelFlowPph}`);
  // --- rollout with reversers, stowed at 60 kt ---
  fm = new FS.FlightModel(FS.LJ35);
  fm.reset([0, FS.LJ35.restHeight || 1.3, 600], 0, 120 / KT, true);
  sys = new JetSystems(fm, world);
  sys.reset('ready');
  Object.assign(fm.controls, { flaps: 1, throttle: 0, speedbrake: 1 });
  fm.flap = 1;
  sim = { fm, sys, env };
  let maxRev = 0, surge = -Infinity, stowing = false;
  r = run(sim, 40, (t, rr) => {
    fm.controls.throttle = 0;
    const want = rr.ias > 60 ? 1 : 0;
    if (!want && sys.state.engine.reverse) stowing = true;
    sys.set('engine.reverse', want);
    fm.controls.brake = rr.ias < 100 ? 0.6 : 0;
    maxRev = Math.min(maxRev, rr.thrust[0]);
    if (stowing) surge = Math.max(surge, rr.thrust[0]);
    if (rr.gs < 1) return false;
  });
  assert.ok(!fm.crashed && r.gs < 1, 'stopped');
  assert.ok(maxRev < -1500, `reverse thrust ${maxRev} N`);
  assert.ok(surge < 1500, `no forward-thrust surge while stowing (${surge} N)`);
  assert.ok(r.reverse < 0.2);
  // --- FL410 cruise at 450 KTAS (ALT hold, thrust for the speed) ---
  fm = new FS.FlightModel(FS.LJ35);
  sys = new JetSystems(fm, world);
  sys.reset('air');
  fm.reset([0, 41000 / FT, 5000], 0, 450 / KT, false, 2, 0);
  sim = { fm, sys, env };
  let tasP = null, acc = 0, I = 0;
  const thr = (t, rr) => {
    if (tasP === null) tasP = rr.tas;
    acc += ((rr.tas - tasP) * 60 - acc) * 0.05;
    tasP = rr.tas;
    const e = 450 - rr.tas;
    I = clamp(I + e * 0.0003, -0.6, 0.6);
    fm.controls.throttle = clamp(0.8 + 0.02 * e - 0.3 * acc + I, 0, 1);
  };
  run(sim, 2, thr);
  sys.press('ap.AP');
  sys.press('ap.ALT');
  r = run(sim, 150, thr);
  assert.ok(Math.abs(r.tas - 450) < 8 && Math.abs(r.altitude - 41000) < 100, `cruise ${r.tas} kt ${r.altitude} ft`);
  assert.ok(r.n1.every((n) => n > 85 && n <= 101.5), `cruise N1 ${r.n1}`);
  assert.ok(r.fuelFlowPph.every((f) => f > 430 && f < 580), `cruise FF ${r.fuelFlowPph} pph per engine`);
  assert.ok(r.itt.every((x) => x < 885), `ITT ${r.itt}`);
});
