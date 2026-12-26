// Navigation receivers, instruments and switch/radio state management.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, run, FT, KT, NM } from './harness.mjs';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);

function placed(pos, heading = 0, state = 'air') {
  const sim = makeSim();
  sim.fm.reset(pos, heading, 50, false, 0, 0);
  sim.sys.reset(state);
  sim.sys.set('nav1.active', 110.3);
  sim.sys.set('nav2.active', 113.9);
  sim.sys.set('adf.active', 350);
  sim.sys.update(1 / 60, sim.env);
  return sim;
}
const TH_Z = 800, GS_Z = 500, LOC_Z = -1100;

test('ILS: localizer/glideslope deviation, TO flag, DME, ident', () => {
  const along = TH_Z + 5 * NM - GS_Z;
  const hGs = along * Math.tan(3 * Math.PI / 180);
  let sim = placed([0, hGs, TH_Z + 5 * NM]);
  let n = sim.sys.readouts(sim.env).nav1;
  assert.equal(n.valid, true);
  assert.equal(n.isLoc, true);
  assert.equal(n.ident, 'ITST');
  assert.equal(n.morse, '.. - ... -');
  assert.equal(n.toFrom, 'TO');
  near(n.cdi, 0, 0.01, 'cdi on centerline');
  assert.equal(n.gsValid, true);
  near(n.gs, 0, 0.02, 'gs on path');
  near(n.dme, Math.hypot(TH_Z + 5 * NM - LOC_Z, hGs) / NM, 0.01, 'slant DME');
  // 200 m right of course (east, flying north) -> needle left
  sim = placed([200, hGs, TH_Z + 5 * NM]);
  n = sim.sys.readouts(sim.env).nav1;
  const ang = Math.atan2(200, TH_Z + 5 * NM - LOC_Z) * 180 / Math.PI;
  near(n.cdi, -ang / 2.5, 0.01, 'loc deflection');
  // localizer ignores OBS
  sim.sys.set('nav1.obs', 123);
  sim.sys.update(1 / 60, sim.env);
  near(sim.sys.readouts(sim.env).nav1.cdi, -ang / 2.5, 0.01, 'LOC ignores OBS');
  // 100 m above the glidepath -> needle down
  sim = placed([0, hGs + 100, TH_Z + 5 * NM]);
  n = sim.sys.readouts(sim.env).nav1;
  const theta = Math.atan2(hGs + 100, along) * 180 / Math.PI;
  near(n.gs, (3 - theta) / 0.7, 0.01, 'gs deflection');
  assert.ok(n.gs < 0);
  // well below -> full fly-up
  sim = placed([0, hGs - 200, TH_Z + 5 * NM]);
  assert.equal(sim.sys.readouts(sim.env).nav1.gs, 1);
  // back course (beyond the localizer): reverse sensing
  sim = placed([200, 500, LOC_Z - 5000], 180);
  n = sim.sys.readouts(sim.env).nav1;
  assert.equal(n.valid, true);
  assert.equal(n.backCourse, true);
  assert.equal(n.gsValid, false);
  assert.ok(n.cdi < -0.5, `back course needle ${n.cdi}`);
  // out of radio range near the ground far away
  sim = placed([0, 15, TH_Z + 30 * NM]);
  n = sim.sys.readouts(sim.env).nav1;
  assert.equal(n.valid, false);
  // no avionics power -> nothing
  sim = placed([0, hGs, TH_Z + 5 * NM]);
  sim.sys.set('electrical.avionics', false);
  sim.sys.update(1 / 60, sim.env);
  assert.equal(sim.sys.readouts(sim.env).nav1.valid, false);
});

test('VOR: radial, OBS CDI, TO/FROM, DME', () => {
  const st = [8000, 0, -2000];
  let sim = placed([st[0] + 500, 1000, st[2] + 5 * NM]);
  sim.sys.set('nav2.obs', 180);
  sim.sys.update(1 / 60, sim.env);
  let n = sim.sys.readouts(sim.env).nav2;
  const radial = (Math.atan2(500, -5 * NM) * 180) / Math.PI;
  near(n.radial, (radial + 360) % 360, 0.01, 'radial');
  assert.equal(n.toFrom, 'FROM');
  near(n.cdi, (180 - n.radial) / 10, 0.01, 'FROM deflection');
  assert.ok(n.cdi > 0, 'outbound 180, aircraft east of course -> needle right');
  sim.sys.set('nav2.obs', 0);
  sim.sys.update(1 / 60, sim.env);
  n = sim.sys.readouts(sim.env).nav2;
  assert.equal(n.toFrom, 'TO');
  assert.ok(n.cdi < 0, 'inbound 360, aircraft east -> needle left');
  near(n.dme, Math.hypot(500, 1000 - 5, 5 * NM) / NM, 0.01, 'DME');
  sim.sys.set('nav2.obs', Math.round(n.radial) - 90);
  sim.sys.update(1 / 60, sim.env);
  assert.equal(sim.sys.readouts(sim.env).nav2.toFrom, 'OFF', 'abeam = flag');
  near(Math.abs(sim.sys.readouts(sim.env).nav2.cdi), 1, 1e-9, 'pegged');
});

test('ADF relative bearing, markers, GPS nearest', () => {
  let sim = placed([-3000, 1000, 9000 + 5000], 0);
  let r = sim.sys.readouts(sim.env);
  assert.equal(r.adf.valid, true);
  near(r.adf.bearing, 0, 0.5, 'NDB dead ahead');
  sim = placed([-3000, 1000, 9000 + 5000], 90);
  near(sim.sys.readouts(sim.env).adf.bearing, 270, 0.5, 'NDB off the left wing');
  // outer marker at 4 nm, middle at 0.5 nm
  sim = placed([0, 400, TH_Z + 4 * NM]);
  r = sim.sys.readouts(sim.env);
  assert.deepEqual(r.markers, { outer: true, middle: false, inner: false });
  sim = placed([0, 60, TH_Z + 0.5 * NM]);
  assert.deepEqual(sim.sys.readouts(sim.env).markers, { outer: false, middle: true, inner: false });
  sim = placed([0, 400, TH_Z + 2 * NM]);
  assert.deepEqual(sim.sys.readouts(sim.env).markers, { outer: false, middle: false, inner: false });
  // GPS
  sim = placed([3000, 500, 4000], 0);
  r = sim.sys.readouts(sim.env);
  assert.equal(r.gps.id, 'TEST');
  near(r.gps.dist, 5000 / NM, 0.001, 'gps dist');
  near(r.gps.brg, (Math.atan2(-3000, 4000) * 180) / Math.PI + 360, 0.01, 'gps brg');
  near(r.gps.ete, (r.gps.dist / r.gs) * 60, 0.01, 'ete');
});

test('instruments: altimeter Kollsman setting, VSI lag, DG drift + offset, turn coordinator, stall horn', () => {
  const sim = makeSim();
  const { fm, sys, env } = sim;
  fm.reset([0, 3000 / FT, 0], 0, 100 / KT, false, 2, 0);
  sys.reset('air');
  let r = run(sim, 1);
  near(r.altitude, 3000, 3, 'altimeter at 29.92 in ISA');
  sys.set('altimeter.baro', 30.92);
  r = run(sim, 2);
  near(r.altitude, 3000 + 1000 * 0.93, 60, 'one inch ~ 1000 ft (less at altitude)');
  sys.press('altimeter.std');
  // VSI lag: sudden vertical speed
  fm.vel[1] = 5;
  run(sim, 1 / 60, () => { fm.vel[1] = 5; });
  r = sys.readouts(env);
  assert.ok(r.vsi < 0.3 * 984, 'VSI lags');
  r = run(sim, 6, () => { fm.vel[1] = 5; });
  assert.ok(r.vsi > 0.85 * 984 && r.vsi < 1.02 * 984, `VSI after 6 s: ${r.vsi}`);
  // DG = true + offset; set via dg.offset; precesses slowly
  sys.set('dg.offset', 10);
  r = run(sim, 0.1);
  near(r.heading, (r.trueHeading + 10) % 360, 0.05, 'DG offset');
  const g = makeSim();
  g.fm.reset([0, 1.28, 700], 0, 0, true);
  g.sys.reset('ready');
  g.fm.controls.parkingBrake = true;
  g.sys.press('dg.sync');
  run(g, 600, null, 0.1);
  const drift = Math.abs(g.sys.state.dg.offset);
  assert.ok(drift > 1 && drift < 5, `DG drift in 10 min: ${drift}`);
  // turn coordinator + slip
  assert.equal(typeof r.turnRate, 'number');
  assert.equal(typeof r.slip, 'number');
  assert.equal(r.tcFlag, false);
  // pneumatic stall horn works with the master off
  const s2 = makeSim();
  s2.fm.reset([0, 3000 / FT, 0], 0, 42 / KT, false, 14, 0);
  s2.sys.reset('cold');
  s2.fm.controls.pitch = 1;
  const r2 = run(s2, 1, () => { s2.fm.controls.pitch = 1; });
  assert.equal(r2.powered, false);
  assert.equal(r2.stallWarning, true);
});

test('radio & switch state: clamping, band wrap, 25/50 kHz steps, swap, transponder, magneto spring', () => {
  const sim = makeSim();
  const { sys } = sim;
  sys.reset('ready');
  sys.set('com1.standby', 118.0);
  sys.adjust('com1.standby', -0.025);
  assert.equal(sys.state.com1.standby, 118.975, 'kHz wraps within the MHz');
  sys.adjust('com1.standby', 0.025);
  assert.equal(sys.state.com1.standby, 118.0);
  sys.adjust('com1.standby', -1);
  assert.equal(sys.state.com1.standby, 136.0, 'MHz wraps within the band');
  sys.set('com1.standby', 150);
  assert.equal(sys.state.com1.standby, 136.975, 'set clamps to the band');
  sys.set('com1.standby', 121.512);
  assert.equal(sys.state.com1.standby, 121.5, '25 kHz spacing');
  sys.set('nav1.standby', 109.37);
  assert.equal(sys.state.nav1.standby, 109.35, '50 kHz spacing');
  sys.adjust('nav1.standby', 0.05);
  assert.equal(sys.state.nav1.standby, 109.4);
  sys.adjust('nav1.standby', -0.5);
  assert.equal(sys.state.nav1.standby, 109.9, 'larger kHz steps, wrapping within the MHz');
  sys.set('nav1.standby', 117.95);
  sys.adjust('nav1.standby', 1);
  assert.equal(sys.state.nav1.standby, 108.95);
  const a = sys.state.nav1.active, s = sys.state.nav1.standby;
  sys.press('nav1.swap');
  assert.equal(sys.state.nav1.active, s);
  assert.equal(sys.state.nav1.standby, a);
  sys.set('adf.active', 1799);
  sys.adjust('adf.active', 1);
  assert.equal(sys.state.adf.active, 190);
  sys.set('xpdr.code', '7777');
  sys.adjust('xpdr.code', 1);
  assert.equal(sys.state.xpdr.code, '7770');
  sys.adjust('xpdr.code', 1000);
  assert.equal(sys.state.xpdr.code, '0770');
  sys.set('xpdr.code', '1289');
  assert.equal(sys.state.xpdr.code, '0770', 'invalid octal rejected');
  sys.toggle('xpdr.mode');
  sys.set('ap.hdgBug', 365);
  assert.equal(sys.state.ap.hdgBug, 5);
  sys.adjust('ap.hdgBug', -10);
  assert.equal(sys.state.ap.hdgBug, 355);
  sys.set('ap.altTarget', 4550);
  assert.equal(sys.state.ap.altTarget, 4600);
  sys.set('ap.vsTarget', 3000);
  assert.equal(sys.state.ap.vsTarget, 1500);
  sys.set('engine.mixture', 2);
  assert.equal(sys.state.engine.mixture, 1);
  sys.set('fuel.selector', 'left');
  assert.equal(sys.state.fuel.selector, 'LEFT');
  sys.set('fuel.selector', 'OFF');
  assert.equal(sys.state.fuel.selector, 'LEFT');
  sys.toggle('electrical.battery');
  assert.equal(sys.state.electrical.battery, false);
  sys.set('engine.throttle', 0.4);
  assert.equal(sim.fm.controls.throttle, 0.4, 'throttle mirrors fm.controls');
  sys.set('engine.magnetos', 4);
  assert.equal(sys.state.engine.magnetos, 4);
  sys.release('engine.magnetos');
  assert.equal(sys.state.engine.magnetos, 3);
  sys.set('altimeter.baro', 40);
  assert.equal(sys.state.altimeter.baro, 31.5);
});

test('ready state: engine idling, avionics on, NAV1 tuned to the nearest ILS', () => {
  const sim = makeSim();
  const { fm, sys, env } = sim;
  sys.reset('ready'); // before fm.reset (like the integrator does for some starts)
  fm.reset([0, 1.28, 700], 0, 0, true);
  const r = run(sim, 3);
  assert.equal(r.engineRunning, true);
  assert.ok(r.rpm > 850 && r.rpm < 1200, `idle ${r.rpm}`);
  assert.equal(sys.state.nav1.active, 110.3);
  assert.equal(sys.state.nav1.obs, 0);
  assert.equal(sys.state.nav2.active, 113.9);
  assert.equal(sys.state.adf.active, 350);
  assert.equal(r.avionicsPowered, true);
  assert.equal(r.nav1.valid, true);
  assert.ok(Math.abs(r.pitch - r.truePitch) < 0.5, 'gyros erect');
  assert.equal(r.annunciators.lowVolts, false);
  assert.equal(r.annunciators.oilPress, false);
  assert.equal(r.annunciators.vacuum, false);
});
