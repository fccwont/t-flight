// Crash physics (flight/fdm.js): prop strike, gear collapse, wingtip strikes, part detachment,
// destroyed airframe tumbling to rest, ditching (buoyancy + flooding), reset, determinism.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, run, KT, DEG, FS } from './harness.mjs';
import { Pilot } from './pilot.mjs';
import { fly, approach, bodyUpY, events, groundSpeedKt } from './scenario.mjs';

const allFinite = (fm) => [...fm.pos, ...fm.vel, ...fm.w, ...fm.q, fm.rpm].every(Number.isFinite);
const PARTS = ['noseGear', 'leftGear', 'rightGear', 'prop', 'engine', 'leftWingOuter', 'leftWingInner', 'rightWingOuter', 'rightWingInner', 'hstab', 'vstab'];

function noseFirst(surface, x = 0) {
  const sim = approach(900, { kt: 80, pitch: -3, flaps: 0, h: 0.3, x, surface, throttle: 0.5 });
  let minUp = 1;
  const r = fly(sim, 20, () => { sim.fm.controls.pitch = -0.25; sim.fm.controls.roll = 0; }, () => { minUp = Math.min(minUp, bodyUpY(sim.fm)); });
  return { ...sim, nan: r.nan, minUp };
}

function dive(world = {}) {
  const sim = makeSim(world);
  const { fm, sys } = sim;
  if (world.water) sim.env.groundAt = () => ({ height: 0, surface: 'water', water: true, grass: false, paved: false });
  fm.reset([world.x || 0, 30, 600], 0, 100 / KT, false, -45, -45);
  sys.reset('air');
  sys.set('engine.throttle', 0.7);
  let maxSpeedAfter = 0, impactSpeed = 0;
  const r = fly(sim, 40, null, () => {
    const v = Math.hypot(...fm.vel);
    if (!impactSpeed && fm.contacts.length) impactSpeed = v;
    if (impactSpeed && fm.time > 0) maxSpeedAfter = Math.max(maxSpeedAfter, v);
  });
  return { ...sim, nan: r.nan, impactSpeed, maxSpeedAfter };
}

test('flat nose-first landing at 80 kt: nose gear collapses, prop strike, engine stops', () => {
  const { fm, sys, nan } = noseFirst('asphalt');
  assert.ok(!nan && allFinite(fm));
  const D = fm.damage;
  assert.equal(D.noseGear, 'collapsed', JSON.stringify(D));
  assert.equal(D.prop, 'bent');
  assert.equal(events(fm, 'gearCollapse', 'noseGear').length, 1);
  const ps = events(fm, 'propStrike');
  assert.equal(ps.length, 1);
  assert.ok(ps[0].pos.length === 3 && ps[0].vel.length === 3 && ps[0].severity > 0 && ps[0].time > 0);
  assert.equal(sys.engine.running, false);
  assert.ok(fm.rpm < 5, `prop stopped: ${fm.rpm}`);
  assert.ok(fm.atRest && fm.crashed, 'comes to rest, crash reported');
  assert.ok(fm.contacts.some((c) => c.kind === 'metal' && c.part === 'noseGear'), 'resting on the nose stub');
  assert.ok(!D.destroyed);
});

test('engine will not restart after a prop strike', () => {
  const sim = approach(900, { kt: 80, pitch: -3, flaps: 0, h: 0.3, throttle: 0.5 });
  const { fm, sys } = sim;
  fly(sim, 6, () => { fm.controls.pitch = -0.25; });
  assert.equal(fm.damage.prop, 'bent');
  fm.atRest = false; // keep simulating so the starter can turn the engine
  fm.crashed = null;
  sys.set('engine.mixture', 1);
  sys.set('engine.magnetos', 4);
  fly(sim, 4);
  assert.equal(sys.engine.running, false, `no restart (${sys.engine.dieReason})`);
});

test('nose-first on soft ground: nose digs in, the aircraft noses over', () => {
  const { fm, nan, minUp } = noseFirst('dirt', 200);
  assert.ok(!nan && allFinite(fm));
  assert.equal(fm.damage.noseGear, 'collapsed');
  assert.ok(minUp < 0, `flipped over (min body-up y ${minUp})`);
  assert.ok(fm.atRest, 'wreck comes to rest');
  assert.ok(600 - fm.pos[2] < 200, `stopped within ${600 - fm.pos[2]} m`);
});

test('wingtip strike with 25 deg bank at touchdown: wingtip scrapes, aircraft swerves', () => {
  const sim = approach(400, { kt: 55, pitch: 3, h: 0.6, bank: 25, rollRate: 0.15 });
  const { fm, env } = sim;
  const h0 = fm.instruments(env).heading;
  let maxDev = 0;
  const r = fly(sim, 20, () => { fm.controls.roll = -0.6; fm.controls.pitch = 0.2; }, () => {
    const d = Math.abs(((fm.instruments(env).heading - h0 + 540) % 360) - 180);
    maxDev = Math.max(maxDev, d);
  });
  assert.ok(!r.nan && allFinite(fm));
  const tip = fm.events.filter((e) => e.part === 'leftWingOuter' && (e.type === 'scrape' || e.type === 'impact' || e.type === 'partDetached'));
  assert.ok(tip.length >= 1, 'left wingtip touched the ground');
  assert.ok(fm.damage.leftWingOuter !== 'ok' || events(fm, 'scrape', 'leftWingOuter').length, JSON.stringify(fm.damage));
  assert.ok(maxDev > 25, `ground loop / swerve ${maxDev} deg`);
});

test('wingtip catching soft ground in a 45 deg bank: cartwheel, panels torn off, partDetached events with pose', () => {
  const sim = approach(600, { kt: 55, pitch: 3, h: 0.6, bank: 45, rollRate: 0.15, surface: 'grass', x: 200 });
  const { fm } = sim;
  const m0 = fm.spec.mass + fm.massDelta;
  const r = fly(sim, 25, () => { fm.controls.roll = -0.6; fm.controls.pitch = 0.2; });
  assert.ok(!r.nan && allFinite(fm));
  const det = events(fm, 'partDetached');
  assert.ok(det.length >= 1, JSON.stringify(fm.damage));
  for (const e of det) {
    assert.equal(fm.damage[e.part], 'detached');
    assert.ok(e.pos.every(Number.isFinite) && e.vel.every(Number.isFinite));
    assert.ok(e.q.length === 4 && e.pivot.length === 3 && e.bounds.length === 2 && e.mass > 0);
    const s = fm.surfaces.find((k) => k.part === e.part);
    if (s) assert.ok(s.detached, 'removed from the aero model');
  }
  assert.ok(fm._lostMass > 0 && fm.spec.mass + fm.massDelta - fm._lostMass < m0);
  assert.ok(fm.atRest);
});

test('45 deg dive into the ground at 100 kt: destroyed, tumbles and comes to rest, no explosion', () => {
  for (const world of [{ surface: 'asphalt' }, { surface: 'grass', x: 200 }]) {
    const { fm, nan, impactSpeed, maxSpeedAfter } = dive(world);
    assert.ok(!nan && allFinite(fm));
    const D = fm.damage;
    assert.ok(D.destroyed, JSON.stringify(D));
    assert.ok(D.fuselage <= 0.3);
    assert.ok(typeof fm.crashed === 'string' && fm.crashed.length > 0);
    assert.ok(fm.atRest, 'comes to rest');
    const dist = Math.hypot(fm.pos[0] - (world.x || 0), fm.pos[2] - 600);
    assert.ok(dist < 400, `rest ${dist} m from the start`);
    assert.ok(impactSpeed > 45, `impact ${impactSpeed}`);
    assert.ok(maxSpeedAfter <= impactSpeed + 3, `no energy gain: ${maxSpeedAfter} vs ${impactSpeed}`);
    assert.ok(fm.pos[1] > -0.5 && fm.pos[1] < 3, `on the ground, not tunneled: y ${fm.pos[1]}`);
    assert.ok(events(fm, 'impact').length >= 1);
    assert.ok(D.engine !== 'ok');
  }
});

test('belly-flop from 60 m/s vertical: no tunneling, no NaN', () => {
  const sim = makeSim();
  const { fm, sys } = sim;
  fm.reset([0, 3, 600], 0, 0, false, 0, 0);
  fm.vel = [0, -60, 0];
  sys.reset('air');
  let minY = 99;
  const r = fly(sim, 20, null, () => { minY = Math.min(minY, fm.pos[1]); });
  assert.ok(!r.nan && allFinite(fm));
  assert.ok(minY > -0.6, `min CG height ${minY}`);
  assert.ok(fm.damage.destroyed && fm.atRest);
});

function waterSim() {
  const sim = makeSim();
  sim.env.groundAt = () => ({ height: 0, surface: 'water', water: true, grass: false, paved: false });
  return sim;
}

test('ditching: splash, floats nose-down for a while, then floods and sinks', () => {
  const sim = waterSim();
  const { fm, sys, env } = sim;
  fm.controls.flaps = 1;
  fm.reset([0, 2.1, 600], 0, 52 / KT, false, 6, -Math.asin(1.0 / (52 / KT)) / DEG);
  sys.reset('air');
  fm.flap = 1;
  sys.set('engine.throttle', 0);
  const p = new Pilot(fm, env);
  let tWater = null, at20 = null, tSunk = null;
  const r = fly(sim, 400, (t) => {
    if (!fm.crashed) p.pitchHold(6, 1 / 60);
    fm.controls.roll = 0;
    if (tWater === null && fm.contacts.some((c) => c.kind === 'water')) tWater = t;
    if (tWater !== null && at20 === null && t > tWater + 20) at20 = { y: fm.pos[1], contacts: fm.contacts.length };
    if (fm.sunk && tSunk === null) tSunk = t;
    if (fm.atRest) return false;
  });
  assert.ok(!r.nan && allFinite(fm));
  assert.ok(tWater !== null, 'touched the water');
  assert.ok(/Su/.test(fm.crashed), `crash reason ${fm.crashed}`);
  assert.ok(events(fm, 'splash').length >= 1);
  assert.ok(events(fm, 'splash').every((e) => e.severity > 0 && e.severity <= 1));
  assert.ok(!fm.damage.destroyed, 'a ditching is survivable');
  assert.ok(at20 && at20.y > -1.2 && at20.contacts > 0, `still afloat 20 s after touching down: ${JSON.stringify(at20)}`);
  assert.ok(tSunk !== null && tSunk - tWater > 20, `sinks (after ${tSunk - tWater} s)`);
  assert.ok(fm.atRest);
});

test('high-speed water impact: airframe destroyed', () => {
  const sim = dive({ water: true });
  assert.ok(!sim.nan);
  assert.ok(sim.fm.damage.destroyed, JSON.stringify(sim.fm.damage));
  assert.ok(events(sim.fm, 'splash').some((e) => e.severity > 0.8));
});

test('in-flight overload: pulling far beyond the ultimate load tears a wing off', () => {
  const sim = makeSim();
  const { fm, sys } = sim;
  fm.reset([0, 2000, 0], 0, 160 / KT, false, 0, 0);
  sys.reset('air');
  fly(sim, 3, () => { fm.controls.pitch = 1; fm.controls.trim = 1; });
  const D = fm.damage;
  assert.ok(D.leftWingInner !== 'ok' || D.rightWingInner !== 'ok', JSON.stringify(D));
  // normal manoeuvring (2 g turn) does nothing
  const s2 = makeSim();
  s2.fm.reset([0, 2000, 0], 0, 100 / KT, false, 2, 0);
  s2.sys.reset('air');
  const p = new Pilot(s2.fm, s2.env);
  fly(s2, 20, () => { p.bankHold(60, 1 / 60); p.altHold(2000, 1 / 60); });
  assert.ok(PARTS.every((k) => s2.fm.damage[k] === 'ok'), JSON.stringify(s2.fm.damage));
});

test('fm.reset() restores everything after a crash; deterministic', () => {
  const a = dive({ surface: 'asphalt' });
  const b = dive({ surface: 'asphalt' });
  assert.deepEqual(a.fm.pos, b.fm.pos, 'deterministic');
  assert.deepEqual(a.fm.damage, b.fm.damage);
  const { fm, sys } = a;
  fm.reset([0, 1000, 0], 0, 50, false, 2, 0);
  sys.reset('air');
  assert.ok(PARTS.every((k) => fm.damage[k] === 'ok') && fm.damage.fuselage === 1 && !fm.damage.destroyed);
  assert.equal(fm.events.length, 0);
  assert.equal(fm.contacts.length, 0);
  assert.equal(fm.crashed, null);
  assert.equal(fm.atRest, false);
  assert.ok(fm.surfaces.every((s) => !s.detached && !s.damaged));
  assert.deepEqual(fm._inertia, fm.spec.inertia);
  assert.equal(fm._lostMass, 0);
  fm.reset(); // no-argument form works too
  assert.equal(fm.damage.noseGear, 'ok');
  // flies normally again
  fm.reset([0, 1000, 0], 0, 50, false, 2, 0);
  sys.reset('air');
  const p = new Pilot(fm, a.env);
  fly(a, 10, () => { p.altHold(1000, 1 / 60); p.bankHold(0, 1 / 60); });
  assert.ok(Math.abs(fm.pos[1] - 1000) < 30 && Math.hypot(...fm.vel) > 40);
});

test('classic mode (no systems) does not throw on a crash and reports fm.crashed', () => {
  const fm = new FS.FlightModel(FS.C172);
  const env = { groundAt: () => ({ height: 0, grass: false, water: false }), wind: [0, 0, 0] };
  fm.reset([0, 30, 0], 0, 50, false, -40, -40);
  for (let i = 0; i < 240 * 30 && !fm.atRest; i++) fm.step(1 / 240, env);
  assert.ok(allFinite(fm));
  assert.ok(fm.crashed && fm.damage.destroyed);
  assert.ok(fm.atRest);
});
