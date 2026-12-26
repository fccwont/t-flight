// KAP 140 closed-loop tests (autopilot flying the per-surface flight model).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, run, FT, KT, NM } from './harness.mjs';

const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

function airSim(pos, hdg, kt, opts = {}) {
  const sim = makeSim(opts);
  sim.fm.reset(pos, hdg, kt / KT, false, 1, 0);
  sim.sys.reset('air');
  sim.fm.controls.trim = 0.03;
  return sim;
}

// A pilot that only manages the throttle (the KAP 140 has no autothrottle).
function speedThrottle(sim, kt) {
  let ias = null, i = 0;
  return (t, r) => {
    ias = ias === null ? r.ias : ias + (r.ias - ias) * 0.05;
    const e = kt - ias;
    i = Math.max(-0.4, Math.min(0.4, i + e * 0.0004));
    sim.fm.controls.throttle = Math.max(0, Math.min(1, 0.45 + 0.03 * e + i));
  };
}

test('AP engages in ROL + VS (current VS), HDG turns to the bug with <= 20 deg bank, AP button disconnects', () => {
  const sim = airSim([0, 4000 / FT, 5000], 0, 105);
  const { sys, fm } = sim;
  run(sim, 3);
  sys.press('ap.AP');
  let r = run(sim, 1);
  assert.equal(r.ap.on, true);
  assert.equal(r.ap.lateral, 'ROL');
  assert.equal(r.ap.vertical, 'VS');
  assert.ok(/^ROL {2}VS/.test(r.ap.display), r.ap.display);
  sys.set('ap.vsTarget', 0);
  sys.set('ap.hdgBug', 120);
  sys.press('ap.HDG');
  let maxBank = 0, maxRollRate = 0;
  r = run(sim, 90, (t, rr) => {
    maxBank = Math.max(maxBank, Math.abs(rr.trueBank));
    maxRollRate = Math.max(maxRollRate, Math.abs(fm.w[2]) * 57.3);
  });
  assert.equal(r.ap.lateral, 'HDG');
  assert.ok(Math.abs(wrap180(r.heading - 120)) < 3, `heading ${r.heading}`);
  assert.ok(maxBank < 21.5, `bank limit ${maxBank}`);
  assert.ok(maxRollRate < 8, `smooth roll ${maxRollRate} deg/s`);
  assert.ok(Math.abs(r.altitude - 4000) < 120, `VS 0 held altitude ${r.altitude}`);
  sys.set('ap.hdgBug', 300); // a turn the other way
  r = run(sim, 90);
  assert.ok(Math.abs(wrap180(r.heading - 300)) < 3, `heading ${r.heading}`);
  sys.press('ap.AP');
  r = run(sim, 0.5);
  assert.equal(r.ap.on, false);
  assert.equal(r.ap.disconnectAlert, true);
});

test('ALT hold, VS + UP/DN, altitude preselect (ARM) capture', () => {
  const sim = airSim([0, 3000 / FT, 5000], 0, 105);
  const { sys } = sim;
  const thr = speedThrottle(sim, 95);
  run(sim, 2);
  sys.press('ap.AP');
  sys.press('ap.ALT');
  let r = run(sim, 2);
  assert.equal(r.ap.vertical, 'ALT');
  const held = r.ap.altHold;
  let dev = 0;
  r = run(sim, 60, (t, rr) => { thr(t, rr); dev = Math.max(dev, Math.abs(rr.altitude - held)); });
  assert.ok(dev < 40, `ALT hold deviation ${dev}`);
  // UP in ALT mode nudges the held altitude by 20 ft
  sys.press('ap.UP');
  r = run(sim, 20, thr);
  assert.ok(Math.abs(r.altitude - (held + 20)) < 15, `ALT +20: ${r.altitude} vs ${held + 20}`);
  // ALT -> VS, climb at +500 with preselect 4000
  sys.press('ap.ALT');
  for (let i = 0; i < 5; i++) sys.press('ap.UP');
  assert.equal(sys.state.ap.vsTarget, 500);
  sys.set('ap.altTarget', 4000);
  r = run(sim, 1, thr);
  assert.ok(r.ap.armed.includes('ALT'), 'ALT ARM');
  assert.ok(/VS ALT ARM/.test(r.ap.display), r.ap.display);
  const vss = [];
  r = run(sim, 60, (t, rr) => { thr(t, rr); if (t > 20) vss.push(rr.vsiTrue); });
  const avg = vss.reduce((a, b) => a + b, 0) / vss.length;
  assert.ok(Math.abs(avg - 500) < 60, `VS hold ${avg}`);
  let over = 0;
  r = run(sim, 180, (t, rr) => { thr(t, rr); over = Math.max(over, rr.altitude - 4000); });
  assert.equal(r.ap.vertical, 'ALT', 'captured');
  assert.ok(Math.abs(r.altitude - 4000) < 30, `level at ${r.altitude}`);
  assert.ok(over < 60, `overshoot ${over}`);
  // descent with DN
  sys.press('ap.ALT');
  for (let i = 0; i < 7; i++) sys.press('ap.DN');
  assert.equal(sys.state.ap.vsTarget, -700);
  r = run(sim, 40, thr);
  assert.ok(Math.abs(r.vsiTrue + 700) < 120, `descent ${r.vsiTrue}`);
});

test('NAV: intercepts and tracks a VOR radial in a crosswind', () => {
  const sim = airSim([8000 - 6000, 3000 / FT, -2000 + 15 * NM], 45, 100, { wind: [4, 0, 1] });
  const { sys } = sim;
  sys.set('nav1.active', 113.9);
  sys.set('nav1.obs', 0);
  sys.set('ap.hdgBug', 45);
  sys.press('ap.HDG');
  sys.press('ap.NAV');
  let r = run(sim, 1);
  assert.ok(r.ap.armed.includes('NAV'));
  assert.equal(r.ap.lateral, 'HDG');
  let maxBank = 0;
  r = run(sim, 240, (t, rr) => { maxBank = Math.max(maxBank, Math.abs(rr.trueBank)); });
  assert.equal(r.ap.lateral, 'NAV');
  r = run(sim, 120, (t, rr) => { maxBank = Math.max(maxBank, Math.abs(rr.trueBank)); });
  assert.ok(Math.abs(r.nav1.cdi) < 0.05, `tracking cdi ${r.nav1.cdi}`);
  assert.ok(Math.abs(wrap180(r.track - 0)) < 2, `track ${r.track}`);
  assert.ok(Math.abs(wrap180(r.trueHeading - 0)) > 2, 'crabbing into the wind');
  assert.ok(maxBank < 21.5, `bank ${maxBank}`);
});

test('APR: captures LOC and GS from below, flies the ILS to 200 ft within 1 dot', () => {
  const sim = airSim([1500, 2000 / FT, 800 + 10 * NM], 330, 90, { wind: [3, 0, 2] });
  const { sys, fm } = sim;
  fm.controls.flaps = fm.flap = 1 / 3;
  fm.controls.trim = 0.05;
  const thr = speedThrottle(sim, 85);
  sys.set('nav1.active', 110.3);
  sys.set('ap.hdgBug', 330);
  sys.press('ap.HDG');
  sys.press('ap.ALT');
  sys.press('ap.APR');
  let r = run(sim, 1, thr);
  assert.ok(r.ap.armed.includes('APR') && r.ap.armed.includes('GS'), r.ap.display);
  let locCap = null, gsCap = null, worstCdi = 0, worstGs = 0, maxBank = 0;
  r = run(sim, 900, (t, rr) => {
    thr(t, rr);
    if (!locCap && rr.ap.lateral === 'APR') locCap = t;
    if (!gsCap && rr.ap.vertical === 'GS') gsCap = t;
    maxBank = Math.max(maxBank, Math.abs(rr.trueBank));
    if (gsCap && rr.agl < 1000) {
      worstCdi = Math.max(worstCdi, Math.abs(rr.nav1.cdi));
      worstGs = Math.max(worstGs, Math.abs(rr.nav1.gs));
    }
    if (rr.agl < 200) return false;
  });
  assert.ok(locCap !== null, 'LOC captured');
  assert.ok(gsCap !== null && gsCap > locCap, 'GS captured after LOC');
  assert.ok(r.agl < 210 && !fm.crashed, `reached 200 ft (agl ${r.agl})`);
  assert.ok(worstCdi < 0.2, `LOC within 1 dot: ${worstCdi}`);
  assert.ok(worstGs < 0.2, `GS within 1 dot: ${worstGs}`);
  assert.ok(maxBank < 21.5, `bank ${maxBank}`);
});

test('REV: localizer back course tracking', () => {
  const LOC_Z = -1100;
  const sim = airSim([900, 2500 / FT, LOC_Z - 9 * NM], 200, 95);
  const { sys } = sim;
  sys.set('nav1.active', 110.3);
  sys.set('ap.hdgBug', 200);
  sys.press('ap.HDG');
  sys.press('ap.REV');
  let r = run(sim, 240);
  assert.equal(r.ap.lateral, 'REV');
  assert.equal(r.nav1.backCourse, true);
  assert.ok(Math.abs(r.nav1.cdi) < 0.1, `cdi ${r.nav1.cdi}`);
  assert.ok(Math.abs(wrap180(r.track - 180)) < 3, `track ${r.track}`);
});

test('AP disconnects on avionics power loss and stays off', () => {
  const sim = airSim([0, 3000 / FT, 5000], 0, 100);
  const { sys } = sim;
  sys.press('ap.AP');
  let r = run(sim, 2);
  assert.equal(r.ap.on, true);
  sys.set('electrical.avionics', false);
  r = run(sim, 1);
  assert.equal(r.ap.on, false);
  assert.equal(r.ap.display, '');
  sys.press('ap.AP');
  r = run(sim, 1);
  assert.equal(r.ap.on, false, 'cannot engage unpowered');
});

test('optional pilot-override disconnect (sys.ap.overrideDisconnect)', () => {
  const sim = airSim([0, 3000 / FT, 5000], 0, 100);
  const { sys, fm } = sim;
  sys.press('ap.AP');
  let r = run(sim, 2, () => { fm.controls.pitch = 0; fm.controls.roll = 0; }); // caller re-centres each frame
  assert.equal(r.ap.on, true, 'centred yoke does not disconnect');
  r = run(sim, 2, () => { fm.controls.roll = 0.9; });
  assert.equal(r.ap.on, true, 'disabled by default');
  sys.ap.overrideDisconnect = true;
  r = run(sim, 2, () => { fm.controls.roll = 0.9; });
  assert.equal(r.ap.on, false, 'overpowered -> disconnect');
});
