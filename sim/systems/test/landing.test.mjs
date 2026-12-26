// Landing physics (flight/fdm.js, systems mode): slip tire model, wheel spin-up, oleo nose strut,
// spring-steel mains, gear overload damage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, run, KT, DEG, FS } from './harness.mjs';
import { Pilot } from './pilot.mjs';
import { fly, approach, mainWheelHeight, events, groundSpeedKt } from './scenario.mjs';

// Hold the flare attitude, lower the nose after touchdown, keep straight with the rudder, brake after a while.
function landingPilot(sim, pitch, { brakeAfter = 4, brake = 0.6 } = {}) {
  const { fm, env } = sim;
  const p = new Pilot(fm, env);
  const st = { td: null };
  const fn = (t) => {
    if (st.td === null && events(fm, 'touchdown').length) st.td = t;
    if (fm.atRest) return;
    p.pitchHold(st.td === null ? pitch : Math.max(0, pitch - (t - st.td) * 2), 1 / 60);
    if (fm.onGround) p.headingHold(0, 1 / 60);
    else { fm.controls.roll = -fm.instruments(env).bank * 0.03; fm.controls.yaw = 0; }
    if (st.td !== null && t - st.td > brakeAfter) fm.controls.brake = brake;
  };
  fn.state = st;
  return fn;
}

function land(fpm, opts = {}) {
  const sim = approach(fpm, opts);
  const pilot = landingPilot(sim, opts.pitch ?? 4, opts);
  let maxBounce = 0;
  const r = fly(sim, opts.seconds ?? 40, pilot, () => {
    if (pilot.state.td !== null) maxBounce = Math.max(maxBounce, mainWheelHeight(sim));
  });
  const td = events(sim.fm, 'touchdown').filter((e) => e.part !== 'nose');
  return { sim, fm: sim.fm, nan: r.nan, maxBounce, td, vs: td.length ? td[0].vs * 196.85 : 0 };
}

const gearOk = (D) => D.noseGear === 'ok' && D.leftGear === 'ok' && D.rightGear === 'ok';

test('smooth landing ~150 fpm: no damage, no bounce, rolls out and stops on its tires', () => {
  const { fm, nan, maxBounce, vs, td } = land(150);
  assert.ok(!nan);
  assert.ok(vs < -100 && vs > -200, `touchdown sink ${vs} fpm`);
  assert.ok(td[0].severity < 0.2, `touchdown severity ${td[0].severity}`);
  assert.ok(maxBounce < 0.3, `bounce ${maxBounce} m`);
  assert.equal(events(fm, 'bounce').length, 0, 'no bounce event');
  const D = fm.damage;
  assert.ok(gearOk(D) && D.prop === 'ok' && D.fuselage === 1 && !D.destroyed, JSON.stringify(D));
  assert.equal(fm.crashed, null);
  assert.ok(groundSpeedKt(fm) < 1, `stopped: ${groundSpeedKt(fm)} kt`);
  assert.deepEqual(fm.contacts.map((c) => c.kind), ['tire', 'tire', 'tire']);
  for (const c of fm.contacts) {
    assert.equal(c.pos.length, 3);
    assert.ok(c.load > 500 && typeof c.surface === 'string' && c.slip >= 0, JSON.stringify(c));
  }
  assert.ok(Math.abs(fm.pos[0]) < 15, `stayed on the runway: x ${fm.pos[0]}`);
});

test('wheel spin-up at touchdown: short skid (tire smoke), then rolling', () => {
  const sim = approach(300);
  const { fm } = sim;
  const pilot = landingPilot(sim, 4);
  let tdT = null, skid = 0, later = null;
  fly(sim, 3, pilot, (t) => {
    const c = fm.contacts.find((k) => k.kind === 'tire' && k.part !== 'nose');
    if (c && tdT === null) tdT = fm.time;
    if (tdT !== null && fm.time - tdT < 0.05 && c) skid = Math.max(skid, c.slip);
    if (tdT !== null && later === null && fm.time - tdT > 0.3) later = fm.gearState[1].slip;
  });
  assert.ok(skid > 10, `initial skid ${skid} m/s`);
  assert.ok(later !== null && later < 1, `spun up: slip ${later}`);
  const w = fm.gearState[1].omega * fm.spec.gear[1].radius;
  assert.ok(Math.abs(w - groundSpeedKt(fm) / KT) < 1.5, `wheel rolls with the ground: ${w}`);
});

test('firm landing ~700 fpm: bounces, but the gear takes it', () => {
  const { fm, nan, maxBounce, vs } = land(700);
  assert.ok(!nan);
  assert.ok(vs < -600 && vs > -800, `touchdown sink ${vs} fpm`);
  assert.ok(events(fm, 'bounce').length >= 1 || maxBounce > 0.05, `bounce ${maxBounce}`);
  assert.ok(maxBounce < 1.5, `bounce height ${maxBounce}`);
  assert.ok(gearOk(fm.damage), JSON.stringify(fm.damage));
  assert.equal(fm.crashed, null);
  const sev = events(fm, 'touchdown')[0].severity;
  assert.ok(sev > 0.5, `touchdown severity ${sev}`);
});

test('hard landing ~1200 fpm: gear damaged / collapsed, slides on the belly and stops, no NaN', () => {
  const { fm, nan, vs } = land(1200);
  assert.ok(!nan);
  assert.ok(vs < -1050, `touchdown sink ${vs} fpm`);
  const D = fm.damage;
  const bad = ['noseGear', 'leftGear', 'rightGear'].filter((k) => D[k] !== 'ok');
  assert.ok(bad.length >= 2, JSON.stringify(D));
  assert.ok(['leftGear', 'rightGear'].some((k) => D[k] === 'collapsed'), 'a main leg collapsed');
  assert.ok(events(fm, 'gearCollapse').length >= 1);
  assert.ok(fm.atRest, 'comes to rest');
  assert.ok(fm.crashed, 'crash reported once at rest');
  assert.ok(fm.contacts.some((c) => c.kind === 'metal'), 'resting on metal');
  assert.ok(fm.pos[2] > 600 - 450, `slide distance ${600 - fm.pos[2]}`);
  assert.ok(D.fuselage > 0.5 && !D.destroyed, `survivable: ${D.fuselage}`);
});

// Integration report: firm 550 fpm landing, mains first, then only back-pressure 0.3 -> must be harmless.
// (flaps up: at 60 kt with full flaps the trimmed elevator is ~ -0.3, so +0.3 would be a big pull = balloon)
for (const pitch of [8, 3]) {
  test(`firm landing 550 fpm at ${pitch} deg nose-up, 60 kt, back-pressure 0.3 after touchdown: no damage`, () => {
    const sim = approach(550, { kt: 60, pitch, flaps: 0 });
    const { fm, env } = sim;
    const p = new Pilot(fm, env);
    let td = null;
    const r = fly(sim, 20, (t) => {
      if (td === null && events(fm, 'touchdown').length) td = t;
      if (td === null) p.pitchHold(pitch, 1 / 60);
      else { fm.controls.pitch = 0.3; fm.controls.roll = 0; fm.controls.yaw = 0; }
    });
    assert.ok(!r.nan);
    const first = events(fm, 'touchdown')[0];
    assert.notEqual(first.part, 'nose', 'mains first');
    assert.ok(first.vs * 196.85 < -480, `sink ${first.vs * 196.85}`);
    const D = fm.damage;
    assert.ok(gearOk(D) && D.prop === 'ok' && D.fuselage === 1, JSON.stringify(D));
    assert.equal(events(fm, 'propStrike').length + events(fm, 'gearCollapse').length, 0);
  });
}

test('crash_test.html real-hard: released yoke, nose drops, hits nose-wheel first at ~700 fpm: bent at most', () => {
  const fm = new FS.FlightModel(FS.C172);
  const env = { groundAt: () => ({ height: 0, surface: 'asphalt', water: false, grass: false, paved: true }), wind: [0, 0, 0] };
  fm.reset([-2, 3, 300], 0, 29, false, 8, -5.5);
  fm.controls.throttle = 0;
  fm.enginePower = 0;
  fm.engineRunning = false;
  for (let i = 0; i < 240 * 8; i++) fm.step(1 / 240, env);
  assert.equal(fm.events.find((e) => e.type === 'touchdown').part, 'nose', 'neutral elevator: the nose drops before contact');
  assert.notEqual(fm.damage.noseGear, 'collapsed', JSON.stringify(fm.damage));
  assert.equal(fm.damage.prop, 'ok');
  // with the flare held (yoke back ~ trim) it lands on the mains, no damage at all
  const fm2 = new FS.FlightModel(FS.C172);
  fm2.reset([-2, 3, 300], 0, 29, false, 8, -5.5);
  Object.assign(fm2.controls, { throttle: 0, pitch: 0.5 });
  fm2.enginePower = 0;
  fm2.engineRunning = false;
  for (let i = 0; i < 240 * 8; i++) fm2.step(1 / 240, env);
  assert.notEqual(fm2.events.find((e) => e.type === 'touchdown').part, 'nose');
  assert.ok(gearOk(fm2.damage) && fm2.damage.prop === 'ok', JSON.stringify(fm2.damage));
});

test('flat landing on the nose wheel: nose strut overloaded before the mains', () => {
  const { fm, nan } = land(700, { pitch: -1, kt: 65, flaps: 0 });
  assert.ok(!nan);
  assert.notEqual(fm.damage.noseGear, 'ok', JSON.stringify(fm.damage));
});

test('wet runway: longer braking distance than dry', () => {
  const stop = (rain) => {
    const sim = makeSim();
    const { fm, sys, env } = sim;
    env.rain = rain;
    fm.reset([0, 1.25, 700], 0, 25, true);
    sys.reset('ready');
    fm.controls.parkingBrake = false;
    const p = new Pilot(fm, env);
    const z0 = fm.pos[2];
    fly(sim, 25, () => { fm.controls.brake = 1; p.headingHold(0, 1 / 60); });
    assert.ok(groundSpeedKt(fm) < 0.5);
    return z0 - fm.pos[2];
  };
  const dry = stop(0), wet = stop(1);
  assert.ok(dry > 25 && dry < 90, `dry ${dry} m`);
  assert.ok(wet > dry * 1.15, `wet ${wet} vs dry ${dry}`);
});

test('parked: no creep with the parking brake (even at full power), no jitter', () => {
  const sim = makeSim();
  const { fm, sys, env } = sim;
  fm.reset([0, 1.28, 700], 0, 0, true);
  sys.reset('ready');
  fm.controls.parkingBrake = true;
  run(sim, 3);
  const p0 = [...fm.pos];
  let maxV = 0;
  run(sim, 20, () => { maxV = Math.max(maxV, Math.hypot(...fm.vel)); });
  assert.ok(Math.hypot(fm.pos[0] - p0[0], fm.pos[2] - p0[2]) < 0.01, 'no creep at idle');
  assert.ok(maxV < 0.01, `jitter ${maxV}`);
  sys.set('engine.throttle', 1);
  run(sim, 8);
  assert.ok(fm.rpm > 2200, `run-up ${fm.rpm}`);
  assert.ok(Math.hypot(fm.pos[0] - p0[0], fm.pos[2] - p0[2]) < 0.1, 'brakes hold the static thrust');
  assert.equal(events(fm, 'impact').length + events(fm, 'scrape').length, 0);
});

test('normal takeoff and climb: no damage, no structural events', () => {
  const sim = makeSim();
  const { fm, sys, env } = sim;
  fm.reset([0, 1.28, 700], 0, 0, true);
  sys.reset('ready');
  Object.assign(fm.controls, { trim: 0.1, parkingBrake: false });
  const p = new Pilot(fm, env);
  sys.set('engine.throttle', 1);
  let lifted = false;
  run(sim, 40, () => {
    p.headingHold(0, 1 / 60);
    if (fm.instruments(env).ias > 52 || lifted) { p.pitchHold(8, 1 / 60); lifted = true; } else fm.controls.pitch = 0;
  });
  assert.ok(fm.pos[1] > 40, `climbing: ${fm.pos[1]}`);
  const D = fm.damage;
  assert.ok(gearOk(D) && D.prop === 'ok' && D.fuselage === 1, JSON.stringify(D));
  assert.equal(fm.events.filter((e) => !['touchdown', 'bounce'].includes(e.type)).length, 0);
  assert.equal(fm.contacts.length, 0);
});
