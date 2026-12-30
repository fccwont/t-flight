// Flies the native physics (native/src/flight.rpp) and the original (flight/fdm.js) side by side with the same inputs and
// compares every number of both, exactly. No compiler and no window needed: rpp also writes JavaScript.
//   node native/test/parity.mjs [aircraft,aircraft…]        from the project folder; RPP=<path of rainpack.exe>
import fs from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { web } from './web.mjs';

globalThis.window = globalThis;
const own = fs.readdirSync('flight').filter((f) => /^[a-z]\w+\.js$/.test(f) && !['aircraft.js', 'audio.js', 'panel.js', 'sim.js', 'world.js', 'fdm.js'].includes(f));
for (const f of ['engine/math.js', 'flight/fdm.js', ...own.map((f) => 'flight/' + f)]) vm.runInThisContext(fs.readFileSync(f, 'utf8'), { filename: f });
const { FCS } = await import(pathToFileURL('sim/f22/fcs.js')), { Engines } = await import(pathToFileURL('sim/f22/engine.js'));
web('host', { jsground: ([x, z, k]) => `return globalThis.GROUND(${x}, ${z}, ${k});`, jsrough: ([x, z]) => `return globalThis.ROUGH(${x}, ${z});` });
const R = globalThis;

// --- the world both fly in ---
const KINDS = ['', 'asphalt', 'concrete', 'grass', 'dirt', 'sand', 'snow', 'ice', 'rock', 'forest'];
let world = 0; // 0 hills with every kind of ground, 1 flat runway, 2 water, 3 shore
const height = (x, z) => (world === 1 ? 12 : world ? 3 : 14 + 3 * Math.sin(x / 170) + 2 * Math.cos(z / 130));
const water = (x, z) => world === 2 || (world === 3 && Math.sin(x / 9 + z / 14) > 0);
const kind = (x, z) => (world === 1 ? 1 : (((Math.floor(x / 40) + 3 * Math.floor(z / 60)) % 10) + 10) % 10);
const grass = (x, z) => Math.floor(z / 25) % 2 === 0;
R.GROUND = (x, z, k) => (k === 0 ? height(x, z) : k === 1 ? +water(x, z) : k === 2 ? +grass(x, z) : kind(x, z));
R.ROUGH = (x, z) => 0.012 * Math.sin(x * 3) * Math.cos(z * 2);
const groundAt = (x, z) => ({ height: height(x, z), water: water(x, z), grass: grass(x, z), surface: KINDS[kind(x, z)] || undefined });

const PARTS = ['fuselage', 'leftWingInner', 'leftWingOuter', 'rightWingInner', 'rightWingOuter', 'hstab', 'vstab', 'noseGear', 'leftGear', 'rightGear'];
const STATE = { ok: 0, damaged: 1, bent: 1, detached: 2, collapsed: 2, seized: 3, fire: 4 };
const TYPE = { touchdown: 1, bounce: 2, impact: 3, scrape: 4, splash: 5, gearCollapse: 6, propStrike: 7, partDetached: 8 };
const LEGS = ['noseGear', 'leftGear', 'rightGear'];
let seed = 1;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const r = (a, b) => a + (b - a) * rnd();

let numbers = 0;
// everything that is not the same: [name, original, native]
function compare(fm, full, env) {
  const bad = [], c = (name, a, b) => { numbers++; if (a !== b && !(a !== a && b !== b)) bad.push([name, a, b]); };
  for (let i = 0; i < 3; i++) { c('pos' + i, fm.pos[i], look(0, i)); c('vel' + i, fm.vel[i], look(1, i)); c('w' + i, fm.w[i], look(2, i)); }
  for (let i = 0; i < 4; i++) c('q' + i, fm.q[i], look(3, i));
  if (!full && !bad.length) return bad;
  for (let i = 0; i < 3; i++) c('accel' + i, fm.accelBody[i], look(4, i));
  const D = fm.damage, S = fm.spec;
  ['flap:flap', 'elevator:surf.elevator', 'aileron:surf.aileron', 'rudder:surf.rudder', 'gearpos:gearPos', 'brakepos:speedbrakePos', 'power:power', 'rpm:rpm', 'propangle:propAngle', 'thrust:thrust', 'mach:mach', 'alpha:alpha', 'time:time', 'fuselage:damage.fuselage', 'onground:onGround', 'wow:wow', 'atrest:atRest', 'sunk:sunk', 'scraping:scraping', 'destroyed:damage.destroyed']
    .forEach((n, i) => { const [name, path] = n.split(':'), v = path.split('.').reduce((o, k) => o?.[k], fm); if (v !== undefined) c(name, +v, look(5, i)); });
  c('prop', STATE[D.prop], look(5, 20)); c('engine', STATE[D.engine], look(5, 21)); c('contacts', fm.contacts.length, look(5, 22));
  c('sink', fm.touchdown ? fm.touchdown.vs : -1000, look(5, 24)); c('landed at', fm.touchdown ? fm.touchdown.time : -1000, look(5, 25));
  for (let i = 1; i < 10; i++) c(PARTS[i], STATE[D[PARTS[i]]], look(6, i));
  fm.gearState.forEach((g, i) => ['compression', 'load', 'omega', 'spin', 'slip', 'air', 'loadF', 'contact'].forEach((k, j) => c(LEGS[i] + ' ' + k, +g[k], look(7, i * 8 + j))));
  fm.surfaces.forEach((s, i) => ['alpha', 'cl', 'stalled'].forEach((k, j) => c(s.name + ' ' + k, s[k], look(8, i * 4 + j))));
  fm._floatState.forEach((s, i) => c('float ' + i, s.flood, look(9, i)));
  const I = fm.instruments(env);
  ['ias', 'gs', 'altitude', 'vsi', 'pitch', 'bank', 'heading', 'turnRate', 'slip', 'alpha', 'stallWarning', 'rpm', 'gload'].forEach((k, i) => c('shows ' + k, +I[k], look(10, i)));
  c('events', fm.events.length, look(5, 23));
  if (fm.events.length === look(5, 23)) fm.events.slice(-3).forEach((e, j, l) => { const i = fm.events.length - l.length + j; c('event', TYPE[e.type], look(11, i * 4)); c('event severity', e.severity, look(11, i * 4 + 2)); c('event height', e.pos[1], look(11, i * 4 + 3)); });
  c('why', fm.crashed || '', why());
  return bad;
}

const RUNS = process.env.ONLY === "wire" ? [] : [
  // name, world, seconds, how it starts, how it is flown
  ['free flight', 0, 22, (S, v) => ({ y: 900, speed: v * r(1.1, 2), nose: r(-4, 8), path: r(-6, 6) }), {}],
  ['high and fast', 0, 14, (S, v) => ({ y: 9500, speed: v * r(1.8, 4), nose: r(0, 6), path: 0 }), { thrust: true, calm: 0.3 }],
  ['ground roll', 0, 24, (S) => ({ y: 14 + S.restHeight + 2.5, speed: 0, ground: true, drop: true }), { ground: true, rough: true }],
  ['runway', 1, 20, (S) => ({ y: 12 + S.restHeight, speed: r(0, 60), ground: true }), { ground: true, brakes: true, calm: 0.3 }],
  ['landing', 1, 14, (S, v) => ({ y: 12 + S.restHeight + r(0.4, 3), speed: v * r(0.9, 1.3), nose: r(0, 7), path: -r(0.5, 5) }), { ground: true, brakes: true, calm: 0.25 }],
  ['hard landing', 0, 16, (S, v) => ({ y: 19 + S.restHeight, speed: v * r(0.8, 1.2), nose: r(-6, 9), path: -r(5, 11) }), { ground: true, brakes: true }],
  ['crash', 0, 16, (S, v) => ({ y: 80, speed: v * r(0.8, 1.6), nose: -r(15, 60), path: -r(15, 60) }), {}],
  ['ditching', 2, 40, (S, v) => ({ y: 7 + S.restHeight, speed: v * r(0.7, 1), nose: r(0, 6), path: -r(1, 6) }), { calm: 0.2, idle: true }],
  ['shore', 3, 16, (S, v) => ({ y: 5 + S.restHeight, speed: v * r(0.5, 0.9), nose: r(0, 6), path: -r(1, 6) }), { calm: 0.2 }],
  ['belly landing', 1, 22, (S, v) => ({ y: 14 + S.restHeight, speed: v * r(0.9, 1.1), nose: r(1, 6), path: -r(1, 4), up: true }), { calm: 0.2, idle: true, up: true }],
  ['tug', 1, 10, (S) => ({ y: 12 + S.restHeight, speed: 0, ground: true }), { ground: true, tow: true, idle: true, calm: 0 }],
  ['torn wing', 0, 12, (S, v) => ({ y: 700, speed: v * 1.5, nose: 2, path: 0 }), { rip: 3 }],
];

// the aircraft with fly-by-wire once more, flown through their control laws and engines
const MILITARY = [
  ['by wire', 0, 30, (S, v) => ({ y: 2500, speed: v * r(1.4, 3), nose: r(-4, 8), path: r(-6, 6), up: true }), {}],
  ['by wire, slow', 0, 20, (S, v) => ({ y: 900, speed: v * r(1, 1.3), nose: r(0, 8), path: 0 }), { gear: true, shot: true, calm: 0.5 }],
  ['by wire, landing', 1, 16, (S, v) => ({ y: 12 + S.restHeight + r(0.5, 4), speed: v * r(1, 1.2), nose: r(2, 8), path: -r(0.5, 4) }), { gear: true, calm: 0.2 }],
  ['cold start', 1, 75, (S) => ({ y: 12 + S.restHeight, speed: 0, ground: true }), { gear: true, cold: true, calm: 0 }],
];

const ids = process.argv[2] ? process.argv[2].split(',') : Object.keys(FS).filter((k) => FS[k]?.surfaces).map((k) => k.toLowerCase());
let failed = 0, steps = 0, flown = 0;
const t0 = Date.now();
for (const id of ids) {
  const S = { restHeight: 1.3, ...FS[id.toUpperCase()] }, v = (S.vSpeeds?.vs || S.vSpeeds?.vref * 0.8 || 60) / 1.94384, line = [];
  RUNS.forEach(([name, w, seconds, begin, how], run) => {
    seed = 7919 * (run + 1) + id.length * 31 + id.charCodeAt(0) * 977 + id.charCodeAt(1);
    world = w;
    const fm = new FS.FlightModel(S), c = fm.controls, env = { groundAt, wind: [0, 0, 0] }, h = 1 / 120;
    R.make(fs.readFileSync(`native/data/aircraft/${id}.json`, 'utf8'));
    const b = begin(S, v), heading = r(0, 360), x = r(-300, 300), z = r(-300, 300);
    c.gear = b.up ? 0 : 1; c.throttle = how.idle ? 0 : r(0.3, 1);
    handles(c.gear, 0, 0, 0, 0, false, 0, 0); stick(0, 0, 0, c.throttle, 0, 0);
    fm.reset([x, b.y, z], heading, b.speed, !!b.ground, b.nose || 0, b.path || 0);
    start(x, b.y, z, heading, b.speed, !!b.ground, b.nose || 0, b.path || 0);
    roughen(!!how.rough); if (how.rough) env.rough = R.ROUGH;
    R.push(0, 0, 0, 0, 0, 0); jet(false, 0, 0); tow(false, 0, 0);
    const E = S.engines?.length || 0, given = how.thrust || run % 3 === 2, calm = how.calm ?? 1;
    if (S.turboprop) fm.propShaft = { power: 0, rpm: 0 };
    let bad = [], n = 0;
    for (const N = Math.round(seconds / h); n < N && !bad.length; n++) {
      if (n % 50 === 0) { // new inputs, the same for both
        c.pitch = r(-1, 1) * calm; c.roll = r(-1, 1) * calm; c.yaw = r(-1, 1) * calm; c.trim = r(-0.4, 0.4) * calm;
        if (!how.idle) c.throttle = r(0, 1.05); c.flaps = r(0, 1);
        c.gear = how.up ? 0 : how.ground ? 1 : rnd() > 0.4 ? 1 : 0; c.speedbrake = rnd() > 0.6 ? r(0, 1) : 0;
        c.brake = how.brakes ? r(0, 1) : 0; c.brakeLeft = how.ground ? r(0, 1) : 0; c.brakeRight = how.ground ? r(0, 1) : 0; c.parkingBrake = how.ground && rnd() > 0.7;
        c.aileronTrim = r(-1, 1); c.rudderTrim = r(-1, 1);
        env.wind = [r(-9, 9), r(-1, 1), r(-9, 9)]; env.rain = rnd() > 0.5 ? r(0, 1) : 0;
        env.gust = rnd() > 0.5 ? [r(-0.05, 0.05), r(-0.05, 0.05), r(-0.05, 0.05)] : undefined;
        stick(c.pitch, c.roll, c.yaw, c.throttle, c.trim, c.flaps);
        handles(c.gear, c.speedbrake, c.brake, c.brakeLeft, c.brakeRight, c.parkingBrake, c.aileronTrim, c.rudderTrim);
        weather(...env.wind, env.rain, !!env.gust, ...(env.gust || [0, 0, 0]));
        fm.massDelta = r(-0.15, 0.1) * S.mass; fm.extraCdA = r(0, 0.2); fm.hydraulics = rnd() > 0.1; fm.flapMotor = rnd() > 0.1;
        const X = rnd() > 0.7 ? [r(-1, 1) * S.mass, r(-1, 1) * S.mass, r(-1, 1) * S.mass] : null;
        fm.extMoment = X; extras(fm.massDelta, fm.extraCdA, fm.hydraulics, fm.flapMotor, ...(X || [0, 0, 0]));
        const P = rnd() > 0.8 ? [r(-3, 3) * S.mass, r(-1, 2) * S.mass, r(-3, 3) * S.mass, r(-1, 1), r(-1, 0), r(-3, 3)] : null;
        fm.ext = P ? [{ f: P.slice(0, 3), p: P.slice(3) }] : null; R.push(...(P || [0, 0, 0, 0, 0, 0]));
        if (!S.jet) { fm.enginePower = how.idle ? 0 : r(0, 1.1); fm.engineRunning = rnd() > 0.15; fm.starterTorque = rnd() > 0.8 ? 120 : 0; piston(fm.enginePower, fm.engineRunning, fm.starterTorque); }
        if (given && E) { fm.jetThrust = S.engines.map((e, i) => { const T = r(-0.2, 1) * e.maxThrust; jet(true, i, T); return T; }); }
        if (S.turboprop) { fm.propShaft = { power: r(0, 1) * 3e5, rpm: r(0, 2700) }; shaft(fm.propShaft.power, fm.propShaft.rpm); }
        if (how.tow) { fm.tow = { steer: r(-1.2, 1.2), speed: r(-1, 2) }; tow(true, fm.tow.steer, fm.tow.speed); c.parkingBrake = false; handles(c.gear, 0, 0, 0, 0, false, 0, 0); c.speedbrake = c.brake = c.brakeLeft = c.brakeRight = c.aileronTrim = c.rudderTrim = 0; }
      }
      if (how.rip && n === 240) { fm._detach('rightWingInner', 1); rip(how.rip); }
      fm.step(h, env); go(h); steps++;
      bad = compare(fm, n % 9 === 0 || n === N - 1, env);
      if (fm.atRest && n > 60) { bad = compare(fm, true, env); break; }
    }
    if (bad.length) { failed++; console.log(`${id}, ${name}: different after ${(n * h).toFixed(3)} s:`, bad.slice(0, 6).map(([k, a, b]) => `${k} ${a} / ${b}`).join('; ')); }
    line.push(bad.length ? 'X' : fm.crashed ? 'c' : '.'); flown++;
  });
  if (S.fcs) MILITARY.forEach(([name, w, seconds, begin, how], run) => {
    seed = 104729 * (run + 1) + id.length * 31 + id.charCodeAt(0) * 977 + id.charCodeAt(1);
    world = w;
    const fm = new FS.FlightModel(S), c = fm.controls, env = { groundAt, wind: [0, 0, 0] }, h = 1 / 240, P = { pitch: 0, roll: 0, yaw: 0, trim: 0 };
    R.make(fs.readFileSync(`native/data/aircraft/${id}.json`, 'utf8'));
    const b = begin(S, v), heading = r(0, 360), x = r(-300, 300), z = r(-300, 300), fuel = r(0.2, 1) * S.fuelRef;
    let gear = b.up ? 0 : 1;
    c.gear = gear; c.throttle = 0; handles(gear, 0, 0, 0, 0, false, 0, 0); stick(0, 0, 0, 0, 0, 0);
    fm.reset([x, b.y, z], heading, b.speed, !!b.ground, b.nose || 0, b.path || 0); start(x, b.y, z, heading, b.speed, !!b.ground, b.nose || 0, b.path || 0);
    const fcs = new FCS(fm), eng = new Engines(fm);
    eng.reset(!how.cold, fuel); crew(!how.cold, fuel);
    if (how.cold) { eng.toggle(); autostart(); }
    if (how.shot) { fcs.launchT = 2.5; shot(); }
    let bad = [], n = 0, was = 0;
    for (const N = Math.round(seconds / h); n < N && !bad.length; n++) {
      if (n % 120 === 0) {
        const hands = rnd();
        P.pitch = hands < 0.4 ? 0 : r(-1, 1) * (how.calm ?? 1); P.roll = hands < 0.5 ? 0 : r(-1, 1) * (how.calm ?? 1); P.yaw = rnd() < 0.6 ? 0 : r(-1, 1) * (how.calm ?? 1); P.trim = rnd() < 0.7 ? 0 : r(-1, 1);
        c.throttle = how.cold ? (n < 40 * 240 ? 0 : 1) : r(0, 1.05); c.speedbrake = rnd() > 0.7 ? r(0, 1) : 0;
        if (!how.gear && rnd() > 0.7) gear = 1 - gear;
        c.gear = gear; c.brake = c.brakeLeft = c.brakeRight = 0; c.parkingBrake = !!how.cold && n < 45 * 240;
        env.wind = [r(-9, 9), r(-1, 1), r(-9, 9)];
        handles(gear, c.speedbrake, 0, 0, 0, c.parkingBrake, 0, 0); weather(...env.wind, 0, false, 0, 0, 0);
        const i = Math.floor(r(0, eng.n)), d = rnd() > 0.7 ? r(-0.3, 0.3) : 0; eng.split[i] = d; split(i, d);
        if (how.cold && n > 45 * 240) P.pitch = 0.6;
      }
      eng.update(h, c.throttle, fm.mach || 0, FS.airDensity(fm.pos[1]), FS.airTemp(fm.pos[1])); fcs.update(h, P, env, gear > 0.5); fm.step(h, env);
      duty(h, P.pitch, P.roll, P.yaw, P.trim, gear > 0.5, c.throttle); steps++;
      const full = n % 9 === 0 || n === N - 1;
      bad = compare(fm, full, env);
      const k = (name, a, i) => { numbers++; const b = lookcrew(i); if (a !== b && !(a !== a && b !== b)) bad.push([name, a, b]); };
      if (full) {
        [fcs.nzF, fcs.nzCmd, fcs.tvc, fcs.out.pitch, fcs.out.roll, fcs.out.yaw, +fcs.limiting, fcs.alpha, fcs.beta, fcs.qbar, eng.fuel, eng.fuelFlow, eng.nozzle, eng.ftit, eng.oil, eng.ab, ['off', 'start', 'on'].indexOf(eng.apu), +eng.auto, eng.thrust, +eng.abLit].forEach((a, i) => k('crew ' + i, a, i));
        eng.e.forEach((e, i) => { k('n2 ' + i, e.n2, 20 + i); k('thrust ' + i, e.thrust, 40 + i); k('state ' + i, ['off', 'crank', 'light', 'run'].indexOf(e.state), 60 + i); });
      }
      was = Math.max(was, fm.pos[1]);
      if (fm.atRest && n > 60) break;
    }
    if (bad.length) { failed++; console.log(`${id}, ${name}: different after ${(n * h).toFixed(3)} s:`, bad.slice(0, 6).map(([k, a, b]) => `${k} ${a} / ${b}`).join('; ')); }
    if (how.cold && was < 60) line.push('g'); // never left the ground
    line.push(bad.length ? 'X' : fm.crashed ? 'c' : '.'); flown++;
  });
  console.log(id.padEnd(9), line.join(''));
}
console.log(failed ? `${failed} runs differ` : 'every number is the same', `| ${ids.length} aircraft, ${flown} flights, ${steps} steps, ${numbers} numbers compared, ${((Date.now() - t0) / 1000).toFixed(0)} s   (c = ended as a wreck, g = stayed on the ground)`);
process.exit(failed ? 1 : 0);
