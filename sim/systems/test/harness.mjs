// Test harness: loads engine/math.js + flight/fdm.js like browser classic scripts, provides a fake world
// and helpers to run Systems + FlightModel closed loop.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, '../../..');

if (!globalThis.window) globalThis.window = globalThis;
if (!globalThis.TE || !globalThis.FS) {
  vm.runInThisContext(fs.readFileSync(path.join(root, 'engine/math.js'), 'utf8'), { filename: 'engine/math.js' });
  vm.runInThisContext(fs.readFileSync(path.join(root, 'flight/fdm.js'), 'utf8'), { filename: 'flight/fdm.js' });
}
// Learjet 35A spec (flight/lj35.js, classic script after fdm.js) for the jet tests; harmless for the C172 tests.
if (!globalThis.FS.LJ35 && fs.existsSync(path.join(root, 'flight/lj35.js'))) {
  vm.runInThisContext(fs.readFileSync(path.join(root, 'flight/lj35.js'), 'utf8'), { filename: 'flight/lj35.js' });
}
export const FS = globalThis.FS;
export const TE = globalThis.TE;
export const { Systems } = await import(pathToFileURL(path.join(root, 'sim/systems/Systems.js')).href);

export const DEG = Math.PI / 180, KT = 1.94384, FT = 3.28084, NM = 1852;

// Flat world at elevation `elev` (m) with one airport, runway 36/18 (heading 0 from the south threshold),
// an ILS 36 (localizer at the north end), a VOR-DME, an NDB.
export function fakeWorld({ elev = 0, surface = 'asphalt' } = {}) {
  const rwyLen = 1600;
  const th = [0, elev, rwyLen / 2]; // south threshold (z +), landing north (-z)
  const navaids = [
    { type: 'ILS', id: 'ITST', name: 'Test ILS 36', freq: 110.3, x: 0, z: -rwyLen / 2 - 300, elev, range: 18 * NM, course: 0, gsAngle: 3, threshold: th, airport: 'TEST' },
    { type: 'VORDME', id: 'TVO', name: 'Test VOR', freq: 113.9, x: 8000, z: -2000, elev, range: 60 * NM, airport: null },
    { type: 'NDB', id: 'TN', name: 'Test NDB', freq: 350, x: -3000, z: 9000, elev, range: 25 * NM, airport: null },
  ];
  const airports = [
    { id: 'TEST', name: 'Test Field', x: 0, z: 0, elev, towerPos: [100, elev + 20, 0],
      runways: [{ heading: 0, length: rwyLen, width: 30, ends: ['36', '18'], surface: 'asphalt', cx: 0, cz: 0 }] },
    { id: 'FAR', name: 'Far Field', x: 30000, z: -40000, elev, towerPos: [30100, elev + 20, -40000],
      runways: [{ heading: 90, length: 1200, width: 25, ends: ['09', '27'], surface: 'asphalt', cx: 30000, cz: -40000 }] },
  ];
  const onRunway = (x, z) => Math.abs(x) < 15 && Math.abs(z) < rwyLen / 2;
  return {
    navaids,
    airports,
    groundAt: (x, z) => {
      const s = onRunway(x, z) ? 'asphalt' : surface;
      return { height: elev, surface: s, water: false, grass: s === 'grass', paved: s === 'asphalt' || s === 'concrete' };
    },
    terrainHeight: () => elev,
    nearestAirport(x, z) {
      let best = null, d = Infinity;
      for (const a of airports) {
        const dd = Math.hypot(a.x - x, a.z - z);
        if (dd < d) { d = dd; best = a; }
      }
      return { airport: best, distance: d };
    },
    runwayStart(a, ri, end, back = 20) {
      return { pos: [0, elev, rwyLen / 2 - back], heading: 0 };
    },
  };
}

export function makeSim(opts = {}) {
  const world = fakeWorld(opts);
  const fm = new FS.FlightModel(FS.C172);
  const sys = new Systems(fm, world);
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind: opts.wind || [0, 0, 0] };
  return { world, fm, sys, env };
}

// Advance the sim by `seconds`, calling `pilot(t, r)` once per frame (60 Hz) before sys.update.
export function run(sim, seconds, pilot, frameDt = 1 / 60) {
  const { fm, sys, env } = sim;
  const h = 1 / 240;
  const steps = Math.round(frameDt / h);
  const n = Math.round(seconds / frameDt);
  let r = sys.readouts(env);
  for (let i = 0; i < n; i++) {
    if (pilot && pilot(i * frameDt, r) === false) break;
    sys.update(frameDt, env);
    for (let k = 0; k < steps; k++) fm.step(h, env);
    r = sys.readouts(env);
    if (fm.crashed) break;
  }
  return r;
}

// Learjet 35A flight model without systems (thrust from fm.jetThrust or the built-in spool model).
export function makeJetSim(opts = {}) {
  const world = fakeWorld(opts);
  const fm = new FS.FlightModel(FS.LJ35);
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind: opts.wind || [0, 0, 0] };
  return { world, fm, env };
}

// Advance a jet sim `seconds` at 60 Hz frames x 4 substeps (240 Hz); pilot(t, ins) per frame (return false to
// stop), onStep(t) per substep. Keeps running after fm.crashed (the wreck is still simulated). Returns { nan, t }.
export function runJet(sim, seconds, pilot, onStep) {
  const { fm, env } = sim;
  const out = { nan: false, t: 0 };
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) {
    const t = i / 60;
    out.t = t;
    if (pilot && pilot(t, fm.instruments(env)) === false) break;
    for (let k = 0; k < 4; k++) {
      fm.step(1 / 240, env);
      if (onStep) onStep(t);
    }
    if (![...fm.pos, ...fm.vel, ...fm.w, ...fm.q].every(Number.isFinite)) { out.nan = true; break; }
  }
  return out;
}

// True attitude/air data straight from the flight model (independent of instrument errors).
export function truth(fm, env) {
  return fm.instruments(env);
}
