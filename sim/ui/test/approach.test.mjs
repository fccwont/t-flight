// Approach assistant closed-loop tests with the real flight model + systems on the flat test world.
// node --test sim/ui/test/approach.test.mjs
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeSim, run, fakeWorld, root, FS, FT, NM, KT } from '../../systems/test/harness.mjs';
const { ApproachAssist } = await import('../autopilot.js');

// Learjet 35A (built in parallel): flight/lj35.js → FS.LJ35, sim/systems/jet/JetSystems.js. Skip if not there yet.
let JetSystems = null, jetSkip = false;
{
  const lj = path.join(root, 'flight/lj35.js'), js = path.join(root, 'sim/systems/jet/JetSystems.js');
  if (!FS.LJ35 && fs.existsSync(lj)) vm.runInThisContext(fs.readFileSync(lj, 'utf8'), { filename: 'flight/lj35.js' });
  if (!FS.LJ35) jetSkip = 'FS.LJ35 (flight/lj35.js) not available yet';
  else if (!fs.existsSync(js)) jetSkip = 'sim/systems/jet/JetSystems.js not available yet';
  else ({ JetSystems } = await import(pathToFileURL(js).href));
}

function fly(name, pos, heading, alt, wind = [0, 0, 0]) {
  const sim = makeSim({ wind });
  const { fm, sys, world, env } = sim;
  sys.reset('air');
  fm.reset([pos[0], alt / FT, pos[1]], heading, 95 / KT, false, 2, 0);
  Object.assign(fm.controls, { throttle: 0.7, flaps: 0, trim: 0.03 });
  const msgs = [];
  const A = new ApproachAssist({ fm, sys, world, env, message: (m) => msgs.push(m) });
  A.start(world.airports[0], 0, 0, true);
  let maxXtNearEnd = 0, phases = new Set(), touch = null;
  run(sim, 900, (t, r) => {
    A.update(1 / 60, r);
    phases.add(A.phase);
    const s = A.status || {};
    if (A.phase === 'GS' && s.along < 1 * NM) maxXtNearEnd = Math.max(maxXtNearEnd, Math.abs(s.xt));
    if (!touch && fm.touchdown) touch = { vs: fm.touchdown.vs * 196.85, x: fm.pos[0], z: fm.pos[2] };
    if (!A.active) return false;
  });
  console.log(`${name}: phases ${[...phases].join('>')} | last: ${msgs.at(-1)} | maxXt<1nm ${maxXtNearEnd.toFixed(1)} m | touchdown ${touch ? `${touch.vs.toFixed(0)} fpm at x=${touch.x.toFixed(1)} z=${touch.z.toFixed(0)}` : 'none'} | crash ${fm.crashed} | dmg ${Object.entries(fm.damage || {}).filter(([k, v]) => v !== 'ok' && k !== 'fuselage' && v !== false).map(([k, v]) => k + ':' + v).join(',')}`);
  return { A, fm, touch, maxXtNearEnd, msgs };
}

test('straight in from 8 NM', () => {
  const r = fly('straight-in', [0, 800 + 8 * NM], 0, 2500);
  assert.ok(r.touch, 'touched down');
  assert.ok(r.touch.vs > -400, 'gentle touchdown');
  assert.ok(Math.abs(r.touch.x) < 10, 'on centerline');
  assert.ok(!r.fm.crashed);
});
test('offset 3 NM east, flying west (perpendicular)', () => {
  const r = fly('offset', [3 * NM, 800 + 7 * NM], 270, 3000);
  assert.ok(r.touch && Math.abs(r.touch.x) < 10 && !r.fm.crashed);
});
test('from the far side, flying away', () => {
  const r = fly('far side', [1000, -4 * NM], 0, 3000);
  assert.ok(r.touch && Math.abs(r.touch.x) < 10 && !r.fm.crashed);
});
test('15 kt crosswind', () => {
  const r = fly('crosswind', [0, 800 + 7 * NM], 0, 2500, [-15 / KT, 0, 0]);
  assert.ok(r.touch && Math.abs(r.touch.x) < 10 && !r.fm.crashed);
});

// ---------- Learjet 35A ----------
function flyJet(name, pos, heading, alt, wind = [0, 0, 0]) {
  const world = fakeWorld();
  const fm = new FS.FlightModel(FS.LJ35);
  const sys = new JetSystems(fm, world);
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind };
  const sim = { world, fm, sys, env };
  sys.reset('air');
  Object.assign(fm.controls, { throttle: 0.6, flaps: 0, trim: 0, gear: 0, speedbrake: 0 });
  fm.reset([pos[0], alt / FT, pos[1]], heading, 200 / KT, false, 2, 0);
  fm.gearPos = 0;
  sys.set('gear.handle', 'UP');
  sys.set('engine.throttle', 0.6);
  const msgs = [];
  const A = new ApproachAssist({ fm, sys, world, env, message: (m) => msgs.push(m) });
  A.start(world.airports[0], 0, 0, true);
  let phases = new Set(), touch = null, gearAtGs = null, maxIasErrFinal = 0;
  run(sim, 900, (t, r) => {
    A.update(1 / 60, r);
    phases.add(A.phase);
    const s = A.status || {};
    if (A.phase === 'GS' && gearAtGs === null) gearAtGs = fm.controls.gear;
    if (A.phase === 'GS' && s.along < 2 * NM && s.along > 0.5 * NM) maxIasErrFinal = Math.max(maxIasErrFinal, Math.abs(r.ias - s.iasT));
    if (!touch && fm.touchdown) touch = { vs: fm.touchdown.vs * 196.85, x: fm.pos[0], z: fm.pos[2], ias: r.ias };
    if (!A.active) return false;
  });
  console.log(`LJ35 ${name}: phases ${[...phases].join('>')} | last: ${msgs.at(-1)} | gear@GS ${gearAtGs} | |ias-target| 2..0.5 NM ${maxIasErrFinal.toFixed(1)} kt | touchdown ${touch ? `${touch.vs.toFixed(0)} fpm ${touch.ias.toFixed(0)} kt at x=${touch.x.toFixed(1)} z=${touch.z.toFixed(0)}` : 'none'} | crash ${fm.crashed}`);
  return { A, fm, touch, gearAtGs, msgs };
}

test('Learjet 35A: straight in from 10 NM, gear down at glidepath, autoland', { skip: jetSkip }, () => {
  const r = flyJet('straight-in', [0, 800 + 10 * NM], 0, 3000);
  assert.ok(r.touch, 'touched down');
  assert.strictEqual(r.gearAtGs, 1, 'gear lowered at glidepath capture');
  assert.ok(r.touch.vs > -600, 'acceptable touchdown');
  assert.ok(Math.abs(r.touch.x) < 10, 'on centerline');
  assert.ok(!r.fm.crashed);
});
test('Learjet 35A: offset 4 NM east, flying west', { skip: jetSkip }, () => {
  const r = flyJet('offset', [4 * NM, 800 + 9 * NM], 270, 3500);
  assert.ok(r.touch && Math.abs(r.touch.x) < 10 && !r.fm.crashed);
});
test('Learjet 35A: 15 kt crosswind', { skip: jetSkip }, () => {
  const r = flyJet('crosswind', [0, 800 + 9 * NM], 0, 3000, [-15 / KT, 0, 0]);
  assert.ok(r.touch && Math.abs(r.touch.x) < 10 && !r.fm.crashed);
});

// Air starts as main.js does them (trim solver): the jet must fly hands-off, stabilised.
test('Learjet 35A: trimmed air starts (ILS flaps 20, final flaps 40, FL250 cruise) fly hands-off', { skip: jetSkip }, async () => {
  const { trimAirStart } = await import('../autopilot.js');
  const DEG = Math.PI / 180;
  const cases = [
    { name: 'ILS 5 NM', flaps: 0.5, gear: 1, kias: 135, alt: 1700 / FT, gamma: -3, vs: -720 },
    { name: 'final 3 NM', flaps: 1, gear: 1, kias: 135, alt: 1050 / FT, gamma: -3, vs: -720 },
    { name: 'FL250', flaps: 0, gear: 0, kias: 280, alt: 25000 / FT, gamma: 0, vs: 0 },
  ];
  for (const k of cases) {
    const world = fakeWorld();
    const fm = new FS.FlightModel(FS.LJ35);
    const sys = new JetSystems(fm, world);
    const env = { groundAt: (x, z) => world.groundAt(x, z), wind: [0, 0, 0] };
    const c = fm.controls;
    sys.reset('air');
    Object.assign(c, { flaps: k.flaps, gear: k.gear, speedbrake: 0 });
    const cas = k.kias / KT, qc = 101325 * (Math.pow(1 + 0.2 * (cas / 340.294) ** 2, 3.5) - 1);
    const tas = Math.sqrt(5 * (Math.pow(qc / FS.airPressure(k.alt) + 1, 2 / 7) - 1)) * FS.speedOfSound(k.alt);
    const place = (p) => { fm.reset([0, k.alt, 30000], 0, tas, false, p, k.gamma); fm.flap = k.flaps; fm.gearPos = k.gear; };
    place(2);
    sys.set('gear.handle', k.gear ? 'DOWN' : 'UP');
    const sol = trimAirStart({ fm, sys, env, place });
    let maxDv = 0, maxDvs = 0, r0 = null;
    run({ world, fm, sys, env }, 45, (t, r) => {
      if (t < 3) return;
      r0 = r0 || r;
      maxDv = Math.max(maxDv, Math.abs(r.ias - k.kias));
      maxDvs = Math.max(maxDvs, Math.abs(r.vsi - k.vs));
    });
    console.log(`LJ35 ${k.name}: pitch ${sol.pitch.toFixed(2)}° trim ${sol.trim.toFixed(3)} lever ${sol.lever.toFixed(3)} | max |ΔIAS| ${maxDv.toFixed(1)} kt, max |ΔVS| ${maxDvs.toFixed(0)} fpm`);
    assert.ok(maxDv < 8, `${k.name}: holds speed`);
    assert.ok(maxDvs < 300, `${k.name}: holds the flight path`);
    assert.ok(!fm.crashed);
    void DEG;
  }
});
