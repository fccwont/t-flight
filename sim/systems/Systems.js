// Cessna 172SP systems: engine (IO-360-L2A), fuel, electrical, vacuum & gyros, flight instruments with
// realistic errors/dynamics, NAV/COM/ADF/DME/markers/GPS/transponder, Bendix/King KAP 140 autopilot.
// Pure JS (no three.js). Uses window.FS (flight/fdm.js) for air density only.
// See sim/CONTRACT.md. Extra API beyond the contract:
//   sys.release('engine.magnetos')  key released from START -> springs back to BOTH (3).
//   sys.set('engine.magnetos', 4) holds the starter until release (safety auto-release after 30 s).
//   sys.set('fuel.left' | 'fuel.right', gal), press('dg.sync'), press('altimeter.std'), press('clock.reset'),
//   press('ap.DISC') (yoke AP disconnect), press('engine.start') = set magnetos 4 (release with release()).
import { DEG, FT, NM, KT, GAL_KG, clamp, lag, approach, smoothstep, wrap180, wrap360, isaPressureInHg, isaTempC, altimeterFt, noise } from './util.js';
import { Engine } from './engine.js';
import { FuelSystem, USABLE } from './fuel.js';
import { Electrical, LOADS } from './electrical.js';
import { navReceiver, markerPositions, markers, adfReceiver, gpsNearest } from './radios.js';
import { KAP140 } from './autopilot.js';

const FSG = () => (typeof window !== 'undefined' && window.FS) || globalThis.FS;
const airDensity = (h) => (FSG() && FSG().airDensity ? FSG().airDensity(h) : 1.225 * Math.pow(Math.max(0.1, 1 - 2.2558e-5 * h), 4.2559));

// --- radio frequency helpers ---
const BANDS = {
  com: { lo: 118, hi: 136.975, step: 0.025 },
  nav: { lo: 108, hi: 117.95, step: 0.05 },
  adf: { lo: 190, hi: 1799, step: 1 },
};
const roundTo = (x, s) => Math.round(x / s) * s;
const fix = (x, s) => +x.toFixed(s < 0.05 ? 3 : s < 1 ? 2 : 0);
function freqSet(band, v) {
  const b = BANDS[band];
  return fix(clamp(roundTo(+v || b.lo, b.step), b.lo, b.hi), b.step);
}
// |delta| >= 1 changes the MHz part (wrapping in the band, kHz kept); smaller deltas change the kHz part
// in channel steps, wrapping within the MHz (like the real dual concentric knobs). ADF: delta in kHz.
function freqAdjust(band, v, delta) {
  const b = BANDS[band];
  if (band === 'adf') {
    const span = b.hi - b.lo + 1;
    return b.lo + ((((Math.round(v + delta) - b.lo) % span) + span) % span);
  }
  let mhz = Math.floor(v + 1e-6), khz = v - mhz;
  if (Math.abs(delta) >= 1) {
    const lo = Math.floor(b.lo), hi = Math.floor(b.hi), span = hi - lo + 1;
    mhz = lo + ((((mhz + Math.round(delta) - lo) % span) + span) % span);
  } else {
    const steps = Math.round(1 / b.step);
    let k = Math.round(khz / b.step) + (Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / b.step)));
    k = ((k % steps) + steps) % steps;
    khz = k * b.step;
  }
  return fix(clamp(mhz + khz, b.lo, b.hi), b.step);
}
const bandOf = (path) => (path.startsWith('com') ? 'com' : path.startsWith('nav') ? 'nav' : path.startsWith('adf') ? 'adf' : null);

const XPDR_MODES = ['OFF', 'SBY', 'ON', 'ALT'];
const SELECTOR = ['LEFT', 'BOTH', 'RIGHT'];

function defaultState() {
  return {
    electrical: { battery: false, alternator: false, avionics: false },
    engine: { magnetos: 0, mixture: 0, throttle: 0, fuelPump: false, carbHeat: false }, // carbHeat: cockpit knob state (IO-360: no effect)
    fuel: { selector: 'BOTH', shutoff: true, left: 20, right: 20 },
    lights: { beacon: false, landing: false, taxi: false, nav: false, strobe: false, panel: 0 },
    pitotHeat: false,
    com1: { active: 121.9, standby: 118.7 },
    com2: { active: 122.8, standby: 121.5 },
    nav1: { active: 110.3, standby: 113.9, obs: 0 },
    nav2: { active: 113.9, standby: 110.3, obs: 0 },
    adf: { active: 350, standby: 400, card: 0 },
    xpdr: { code: '1200', mode: 'SBY' },
    ap: { hdgBug: 0, altTarget: 3000, vsTarget: 0 },
    altimeter: { baro: 29.92 },
    dg: { offset: 0 },
    clock: { running: false },
  };
}

export class Systems {
  constructor(fm, world) {
    this.fm = fm;
    this.world = world || null;
    this.engine = new Engine();
    this.fuel = new FuelSystem();
    this.elec = new Electrical();
    this.ap = new KAP140();
    this.state = defaultState();
    this.t = 0;
    this._markers = null;
    // Activate the systems-driven engine in the flight model.
    fm.enginePower = 0;
    fm.engineRunning = false;
    fm.starterTorque = 0;
    fm.flapMotor = false;
    this.reset('cold');
  }

  get navaids() {
    return (this.world && this.world.navaids) || [];
  }

  // ------------------------------------------------------------------ reset
  reset(mode = 'cold') {
    if (mode !== 'cold' && mode !== 'ready' && mode !== 'air') mode = 'cold';
    const fm = this.fm, st = (this.state = defaultState());
    this.mode = mode;
    this.engine.reset(mode, isaTempC(fm.pos[1] * FT));
    this.fuel.reset(20, 20);
    this.elec.reset(mode === 'cold' ? 0.92 : 0.97);
    this.ap.reset();
    this._userSet = new Set();
    this._pending = { mode, rpm: true, tune: mode !== 'cold', throttle: true, hdg: true };
    this.magStartTime = 0;
    this.vacuum = mode === 'cold' ? 0 : 5;
    this.gyro = mode === 'cold' ? 0 : 1; // vacuum gyro rotor speed (AI, DG) 0..1
    this.tcGyro = mode === 'cold' ? 0 : 1;
    this.aiErr = mode === 'cold' ? { p: -6, b: 14 } : { p: 0, b: 0 };
    this.aiRest = { p: -9, b: 18 }; // where a run-down attitude gyro comes to rest
    this.ai = null;
    this.prevTrueHdg = null;
    this.vsi = 0;
    this.altInd = null;
    this.slip = 0;
    this.turnRate = 0;
    this.compass = null;
    this.pitotIce = 0;
    this.iasInd = 0;
    this.clockElapsed = 0;
    this.identTimer = 0;
    this.cache = null;
    this.powered = this.avionicsPowered = mode !== 'cold';
    this.elec.busVolts = mode === 'cold' ? 0 : 28;
    if (mode === 'cold') {
      Object.assign(st.engine, { magnetos: 0, mixture: 0, throttle: 0, fuelPump: false });
      fm.controls.throttle = 0;
      fm.controls.parkingBrake = true;
      fm.enginePower = 0;
      fm.engineRunning = false;
      fm.rpm = 0;
    } else {
      Object.assign(st.electrical, { battery: true, alternator: true, avionics: true });
      Object.assign(st.lights, { beacon: true, nav: true, strobe: true, taxi: mode === 'ready', landing: false, panel: 0.5 });
      Object.assign(st.engine, { magnetos: 3, mixture: 1, fuelPump: false });
      st.xpdr.mode = 'ALT';
      if (mode === 'ready') {
        st.engine.throttle = fm.controls.throttle = 0.07;
      } else {
        st.engine.throttle = fm.controls.throttle = 0.7;
        st.engine.mixture = this._bestMixture(fm.pos[1]);
        fm.controls.parkingBrake = false;
      }
      fm.engineRunning = true;
    }
    fm.starterTorque = 0;
    fm.massDelta = (this.fuel.total - 40) * GAL_KG;
    st.ap.hdgBug = Math.round(this._trueHeading());
    st.ap.altTarget = Math.round((fm.pos[1] * FT + (mode === 'air' ? 0 : 3000)) / 100) * 100;
    this._applyPending(true);
  }

  // Mixture for best power / just rich of peak EGT at the altitude (m).
  _bestMixture(h) {
    const phiRich = (0.0845 * Math.sqrt(1.225 / airDensity(h))) / 0.0667;
    return clamp(1.1 / phiRich, 0.3, 1);
  }

  _trueHeading() {
    const f = this._fwd();
    return wrap360(Math.atan2(f[0], -f[2]) / DEG);
  }
  _fwd() {
    const q = this.fm.q;
    const [x, y, z, w] = q;
    // rotate [0,0,-1]
    return [-(2 * (x * z + w * y)), -(2 * (y * z - w * x)), -(1 - 2 * (x * x + y * y))];
  }

  // Steady-state rpm for throttle/mixture at the current airspeed & altitude (engine + prop torque balance).
  _steadyRpm(throttle, mixture, v, h) {
    const fm = this.fm, spec = fm.spec, pr = spec.prop;
    if (!pr || typeof fm.propTorque !== 'function') return 2300;
    const e = this._scratch || (this._scratch = new Engine());
    const rho = airDensity(h), altFt = h * FT, oatC = isaTempC(altFt);
    const net = (rpm) => {
      e.reset('air', oatC);
      const out = e.update(0, { rpm, throttle, mixture, mags: 3, altFt, oatC, ias: v * KT, rho, fuelSupply: 1 });
      const omega = (rpm / 60) * 2 * Math.PI;
      const Qe = Math.min(900, (out.power * spec.grossPower) / Math.max(omega, 15));
      return Qe - fm.propTorque(rpm, v, rho) - (pr.fric0 + (pr.fric1 * rpm) / 2700);
    };
    let lo = 300, hi = 3400;
    if (net(lo) < 0) return 0;
    for (let i = 0; i < 28; i++) {
      const mid = 0.5 * (lo + hi);
      if (net(mid) > 0) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  _throttleFor(rpmTarget, mixture, v, h) {
    let lo = 0, hi = 1;
    if (this._steadyRpm(1, mixture, v, h) < rpmTarget) return 1;
    for (let i = 0; i < 18; i++) {
      const mid = 0.5 * (lo + hi);
      if (this._steadyRpm(mid, mixture, v, h) < rpmTarget) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  // Deferred parts of reset that depend on where fm has been placed (works whether the caller calls
  // fm.reset before or after sys.reset); anything the caller sets explicitly afterwards is left alone.
  _applyPending(atReset = false) {
    const p = this._pending;
    if (!p) return;
    const fm = this.fm, st = this.state;
    const vAx = Math.max(0, this._airspeedAxial());
    if (p.mode === 'air') {
      if (!this._userSet.has('engine.mixture')) st.engine.mixture = this._bestMixture(fm.pos[1]);
      if (!this._userSet.has('engine.throttle') && !this._userSet.has('fm.throttle')) {
        st.engine.throttle = fm.controls.throttle = this._throttleFor(2400, st.engine.mixture, Math.max(vAx, 57), fm.pos[1]);
        this._throttleSetByReset = fm.controls.throttle;
      }
    }
    if (p.mode !== 'cold') fm.rpm = this._steadyRpm(fm.controls.throttle, st.engine.mixture, vAx, fm.pos[1]) || 900;
    else fm.rpm = 0;
    if (p.tune) this._autoTune();
    if (!this._userSet.has('ap.hdgBug')) st.ap.hdgBug = Math.round(this._trueHeading()) % 360;
    if (!this._userSet.has('ap.altTarget')) st.ap.altTarget = Math.round((fm.pos[1] * FT + (p.mode === 'air' ? 0 : 3000)) / 100) * 100;
    // attitude/heading instruments start aligned (except a cold, tumbled AI)
    this.prevTrueHdg = null;
    this.compass = null;
    this.altInd = null;
    this.vsi = p.mode === 'air' ? this.fm.vel[1] * 196.85 : 0;
    if (!atReset) this._pending = null;
  }

  _airspeedAxial() {
    const v = this.fm.vel, f = this._fwd();
    return v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
  }

  // Tune NAV1 to the nearest ILS (else VOR), NAV2 to the nearest VOR, ADF to the nearest NDB.
  _autoTune() {
    const st = this.state, pos = this.fm.pos, n = this.navaids;
    const nearest = (types) => {
      let best = null, d = Infinity;
      for (const a of n) {
        if (!types.includes(a.type)) continue;
        const dd = Math.hypot(a.x - pos[0], a.z - pos[2]);
        if (dd < d) { d = dd; best = a; }
      }
      return best;
    };
    const ils = nearest(['ILS', 'LOC']);
    const vor = nearest(['VORDME', 'VOR']);
    const ndb = nearest(['NDB']);
    const set = (path, v) => {
      if (this._userSet.has(path)) return;
      const [a, b] = path.split('.');
      st[a][b] = v;
    };
    if (ils) {
      set('nav1.active', freqSet('nav', ils.freq));
      set('nav1.obs', Math.round(ils.course || 0) % 360);
    } else if (vor) set('nav1.active', freqSet('nav', vor.freq));
    if (vor) {
      set('nav2.active', freqSet('nav', vor.freq));
      // OBS: course to the station
      const brg = wrap360(Math.atan2(vor.x - pos[0], -(vor.z - pos[2])) / DEG);
      set('nav2.obs', Math.round(brg) % 360);
      set('nav1.standby', freqSet('nav', vor.freq));
    }
    if (ils) set('nav2.standby', freqSet('nav', ils.freq));
    if (ndb) set('adf.active', freqSet('adf', ndb.freq));
  }

  // ------------------------------------------------------------------ switches
  _parse(path) {
    const i = path.indexOf('.');
    return i < 0 ? [path, null] : [path.slice(0, i), path.slice(i + 1)];
  }
  get(path) {
    const [a, b] = this._parse(path);
    return b === null ? this.state[a] : this.state[a] && this.state[a][b];
  }

  set(path, value) {
    const st = this.state, fm = this.fm;
    const [a, b] = this._parse(path);
    this._userSet.add(path);
    const cur = this.get(path);
    let v = value;
    const band = bandOf(path);
    if (band && (b === 'active' || b === 'standby')) v = freqSet(band, value);
    else if (path === 'engine.magnetos') {
      v = clamp(Math.round(+value || 0), 0, 4);
      if (v === 4 && cur !== 4) this.magStartTime = 0;
    } else if (path === 'engine.mixture' || path === 'engine.throttle' || path === 'lights.panel') v = clamp(+value || 0, 0, 1);
    else if (path === 'fuel.selector') v = SELECTOR.includes(String(value).toUpperCase()) ? String(value).toUpperCase() : cur;
    else if (path === 'fuel.left' || path === 'fuel.right') {
      v = clamp(+value || 0, 0, USABLE);
      this.fuel[b] = v;
    } else if (path === 'xpdr.code') {
      const s = String(value).trim();
      v = /^[0-7]{1,4}$/.test(s) ? s.padStart(4, '0') : cur;
    } else if (path === 'xpdr.mode') v = XPDR_MODES.includes(String(value).toUpperCase()) ? String(value).toUpperCase() : cur;
    else if (path === 'ap.hdgBug' || b === 'obs' || path === 'adf.card') v = wrap360(Math.round(+value || 0));
    else if (path === 'ap.altTarget') v = clamp(Math.round((+value || 0) / 100) * 100, 0, 25000);
    else if (path === 'ap.vsTarget') v = clamp(Math.round((+value || 0) / 100) * 100, -1500, 1500);
    else if (path === 'altimeter.baro') v = clamp(Math.round((+value || 29.92) * 100) / 100, 27.5, 31.5);
    else if (path === 'dg.offset') v = wrap180(+value || 0);
    else if (typeof cur === 'boolean') v = !!value;
    if (b === null) st[a] = v;
    else if (st[a]) st[a][b] = v;
    else return;
    if (path === 'engine.throttle') fm.controls.throttle = v;
    if (path === 'ap.altTarget') this.ap.altSelected(st, this._apCtx());
  }

  toggle(path) {
    const cur = this.get(path);
    if (typeof cur === 'boolean') return this.set(path, !cur);
    if (path === 'fuel.selector') return this.set(path, SELECTOR[(SELECTOR.indexOf(cur) + 1) % 3]);
    if (path === 'xpdr.mode') return this.set(path, XPDR_MODES[(XPDR_MODES.indexOf(cur) + 1) % 4]);
    if (path === 'engine.magnetos') return this.set(path, (cur + 1) % 4);
    if (path === 'lights.panel') return this.set(path, cur > 0 ? 0 : 1);
    if (path === 'pitotHeat') return this.set(path, !cur);
  }

  adjust(path, delta) {
    const cur = this.get(path);
    const band = bandOf(path);
    const [, b] = this._parse(path);
    if (band && (b === 'active' || b === 'standby')) {
      this._userSet.add(path);
      const [a] = this._parse(path);
      this.state[a][b] = freqAdjust(band, cur, delta);
      return;
    }
    if (path === 'xpdr.code') {
      const d = Math.abs(delta) >= 1000 ? 0 : Math.abs(delta) >= 100 ? 1 : Math.abs(delta) >= 10 ? 2 : 3;
      const digits = cur.split('').map(Number);
      digits[d] = (((digits[d] + Math.sign(delta)) % 8) + 8) % 8;
      return this.set(path, digits.join(''));
    }
    if (path === 'fuel.selector') return this.set(path, SELECTOR[clamp(SELECTOR.indexOf(cur) + Math.sign(delta), 0, 2)]);
    if (path === 'xpdr.mode') return this.set(path, XPDR_MODES[clamp(XPDR_MODES.indexOf(cur) + Math.sign(delta), 0, 3)]);
    if (path === 'ap.hdgBug' || b === 'obs' || path === 'adf.card') {
      this._userSet.add(path);
      const [a] = this._parse(path);
      this.state[a][b] = wrap360(Math.round(cur + delta));
      return;
    }
    if (path === 'altimeter.baro') return this.set(path, cur + delta);
    if (typeof cur === 'number') return this.set(path, cur + delta);
    if (typeof cur === 'boolean') return this.set(path, delta > 0);
  }

  // Momentary buttons
  press(button) {
    const st = this.state;
    const [a, b] = this._parse(button);
    if (a === 'ap') {
      if (b === 'DISC') return this.ap.disengage(this.fm);
      return this.ap.press(b, this._apCtx(), st);
    }
    if (b === 'swap' && st[a] && 'standby' in st[a]) {
      const t = st[a].active;
      st[a].active = st[a].standby;
      st[a].standby = t;
      this._userSet.add(a + '.active');
      return;
    }
    if (button === 'xpdr.ident') this.identTimer = 18;
    else if (button === 'xpdr.vfr') this.set('xpdr.code', '1200');
    else if (button === 'dg.sync') this.set('dg.offset', 0);
    else if (button === 'altimeter.std') this.set('altimeter.baro', 29.92);
    else if (button === 'clock.reset') this.clockElapsed = 0;
    else if (button === 'clock.startStop') st.clock.running = !st.clock.running;
    else if (button === 'engine.start') this.set('engine.magnetos', 4);
  }

  // Spring-loaded controls released (key out of START).
  release(path) {
    if ((path === 'engine.magnetos' || path === 'engine.start') && this.state.engine.magnetos === 4) this.state.engine.magnetos = 3;
  }

  // ------------------------------------------------------------------ simulation
  _loads() {
    const st = this.state, L = LOADS;
    let a = L.base;
    if (st.engine.fuelPump) a += L.fuelPump;
    for (const k of ['beacon', 'strobe', 'nav', 'taxi', 'landing']) if (st.lights[k]) a += L[k];
    a += L.panel * st.lights.panel;
    if (st.pitotHeat) a += L.pitotHeat;
    if (st.electrical.avionics) {
      a += L.avionics + L.nav1 + L.nav2 + L.adf + L.gps + L.ap;
      if (st.xpdr.mode !== 'OFF') a += L.xpdr;
    }
    if (Math.abs(this.fm.flap - this.fm.controls.flaps) > 1e-4) a += L.flapMotor;
    return a;
  }

  update(dt, env = {}) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    if (this._pending) this._applyPending(false);
    this.t += dt;
    const fm = this.fm, st = this.state;
    const pos = fm.pos;
    // throttle mirrors fm.controls (keyboard/gamepad move fm.controls.throttle directly)
    st.engine.throttle = clamp(fm.controls.throttle, 0, 1);
    if (st.engine.magnetos === 4) {
      this.magStartTime += dt;
      if (this.magStartTime > 30) st.engine.magnetos = 3; // safety: nobody released the key
    } else this.magStartTime = 0;

    const altFt = pos[1] * FT;
    const oatC = env.oatC != null ? env.oatC : isaTempC(altFt);
    const rho = airDensity(pos[1]);
    const ins = fm.instruments(env);
    this.oatC = oatC;
    const rpm = fm.rpm;
    this._tas = vecLenRel(fm.vel, env.wind);

    // --- Electrical ---
    const starterReq = st.engine.magnetos === 4;
    this.elec.update(dt, st.electrical, rpm, this._loads(), { on: starterReq && st.electrical.battery, rpm });
    const busV = this.elec.busVolts;
    const powered = busV > 18;
    const avionics = powered && st.electrical.avionics;
    this.powered = powered;
    this.avionicsPowered = avionics;
    const starterOn = starterReq && busV > 10;
    fm.starterTorque = starterOn ? Math.max(0, 160 * clamp(busV / 24, 0, 1.15) * (1 - rpm / 340)) : 0;
    this.starterOn = starterOn;
    fm.flapMotor = powered;

    // --- Fuel & engine ---
    const auxPump = st.engine.fuelPump && powered;
    const engPump = rpm > 80;
    const supply = this.fuel.supply(st, engPump, auxPump);
    const mags = st.engine.magnetos === 4 ? 3 : st.engine.magnetos;
    const out = this.engine.update(dt, {
      rpm, throttle: st.engine.throttle, mixture: st.engine.mixture, mags, altFt, oatC, ias: ins.ias, rho,
      fuelSupply: supply, pumpPrime: auxPump, cranking: starterOn && rpm > 60, crashed: !!fm.crashed,
      // prop strike / seized engine (flight/fdm.js fm.damage): it will not run or restart
      disabled: !!(fm.damage && (fm.damage.prop === 'bent' || (fm.damage.engine && fm.damage.engine !== 'ok'))),
    });
    this.fuel.update(dt, st, this.engine.running || rpm > 60 ? out.fuelFlowGph : 0);
    st.fuel.left = this.fuel.left;
    st.fuel.right = this.fuel.right;
    fm.enginePower = fm.crashed ? 0 : out.power;
    fm.engineRunning = this.engine.running;
    fm.massDelta = (this.fuel.total - 40) * GAL_KG;

    // --- Vacuum & gyros ---
    const suctionT = 5.0 * clamp((rpm - 200) / 950, 0, 1);
    this.vacuum = lag(this.vacuum, suctionT, 0.6, dt);
    const drive = clamp(this.vacuum / 4.2, 0, 1);
    this.gyro = lag(this.gyro, drive, drive > this.gyro ? 45 : 200, dt);
    const tcDrive = powered ? 1 : 0;
    this.tcGyro = lag(this.tcGyro, tcDrive, tcDrive > this.tcGyro ? 12 : 60, dt);

    // Attitude indicator
    const truePitch = ins.pitch, trueBank = ins.bank, trueHdg = ins.heading;
    const rig = smoothstep(0.25, 0.8, this.gyro);
    if (!this.ai) this.ai = { p: truePitch + this.aiErr.p, b: wrap180(trueBank + this.aiErr.b) };
    if (rig > 0.9 && (Math.abs(truePitch) > 65 || Math.abs(trueBank) > 105)) {
      // exceeded the gimbal limits: the gyro tumbles
      this.aiErr = { p: -20 * Math.sign(truePitch || 1), b: 60 * Math.sign(trueBank || 1) };
    }
    const tgtP = rig * (truePitch + this.aiErr.p) + (1 - rig) * this.aiRest.p;
    const tgtB = rig * wrap180(trueBank + this.aiErr.b) + (1 - rig) * this.aiRest.b;
    const tau = 0.03 + (1 - rig) * 12;
    this.ai.p = lag(this.ai.p, tgtP, tau, dt);
    this.ai.b = wrap180(this.ai.b + wrap180(tgtB - this.ai.b) * (1 - Math.exp(-dt / tau)));
    if (rig < 0.98) {
      const k = 1 - rig;
      this.aiErr.p += (this.ai.p - truePitch - this.aiErr.p) * k * Math.min(1, dt * 2);
      this.aiErr.b += wrap180(this.ai.b - trueBank - this.aiErr.b) * k * Math.min(1, dt * 2);
    }
    const erect = (6 / 60) * rig * dt; // ~6 deg/min erection
    this.aiErr.p = approach(this.aiErr.p, 0, erect);
    this.aiErr.b = approach(wrap180(this.aiErr.b), 0, erect);

    // Directional gyro: precession drift + run-down (card stops following the aircraft)
    if (this.prevTrueHdg === null) this.prevTrueHdg = trueHdg;
    const dHdg = wrap180(trueHdg - this.prevTrueHdg);
    this.prevTrueHdg = trueHdg;
    const dgRig = smoothstep(0.2, 0.75, this.gyro);
    const drift = (0.22 / 60) * (1 + 0.3 * noise(this.t * 0.01, 5)) + (1 - dgRig) * smoothstep(0.02, 0.15, this.gyro) * (4 / 60); // wanders while running down
    st.dg.offset = wrap180(st.dg.offset + drift * dt - dHdg * (1 - dgRig));
    const dgHeading = wrap360(trueHdg + st.dg.offset);

    // Turn coordinator (electric) and slip ball
    const tcRig = smoothstep(0.3, 0.9, this.tcGyro);
    this.turnRate = lag(this.turnRate, ins.turnRate * tcRig, 0.4, dt);
    this.slip = lag(this.slip, ins.slip, 0.35, dt);

    // Magnetic compass: lag, northerly turning error, acceleration error
    const accelFwd = -fm.accelBody[2];
    const compassT = trueHdg - 0.5 * trueBank * Math.cos(trueHdg * DEG) - (fm.onGround ? 0 : clamp(2 * accelFwd, -8, 8) * Math.sin(trueHdg * DEG));
    if (this.compass === null) this.compass = trueHdg;
    this.compass = wrap360(this.compass + wrap180(compassT - this.compass) * (1 - Math.exp(-dt / 1.2)));

    // Air data: altimeter (Kollsman), VSI lag, airspeed with pitot icing
    const qnh = env.qnh || 29.92;
    const pStatic = isaPressureInHg(altFt) * (qnh / 29.92);
    const altT = altimeterFt(pStatic, st.altimeter.baro);
    this.altInd = this.altInd === null ? altT : lag(this.altInd, altT, 0.25, dt);
    this.pressureAlt = altimeterFt(pStatic, 29.92);
    this.vsi = lag(this.vsi, fm.vel[1] * 196.85, 2.6, dt);
    const icing = env.icing || (oatC < 1 && (env.rain > 0 || env.inCloud));
    const heat = st.pitotHeat && powered;
    if (heat) this.pitotIce = Math.max(0, this.pitotIce - dt / 20);
    else if (icing) this.pitotIce = Math.min(1.2, this.pitotIce + dt / 90);
    if (this.pitotIce < 1) this.iasInd = lag(this.iasInd, ins.ias, 0.15, dt);
    else this.iasInd = lag(this.iasInd, 0, 25, dt); // blocked ram air, drain hole open -> reads toward zero

    // Clock, transponder
    if (st.clock.running) this.clockElapsed += dt;
    this.identTimer = Math.max(0, this.identTimer - dt);

    // --- Radios ---
    const navs = this.navaids;
    const nav1 = navReceiver(navs, st.nav1.active, st.nav1.obs, pos, avionics);
    const nav2 = navReceiver(navs, st.nav2.active, st.nav2.obs, pos, avionics);
    nav1.standby = st.nav1.standby;
    nav2.standby = st.nav2.standby;
    nav1.obs = st.nav1.obs;
    nav2.obs = st.nav2.obs;
    if (!this._markers || this._markersFrom !== navs) {
      this._markers = markerPositions(navs);
      this._markersFrom = navs;
    }
    const mk = markers(this._markers, pos, avionics);
    const adf = adfReceiver(navs, st.adf.active, pos, trueHdg, avionics);
    adf.standby = st.adf.standby;
    adf.card = st.adf.card;
    const gsKt = Math.hypot(fm.vel[0], fm.vel[2]) * KT;
    const gps = gpsNearest(this.world, pos, gsKt, avionics);
    this.cache = { ins, nav1, nav2, mk, adf, gps, dgHeading, truePitch, trueBank, trueHdg };

    // --- Autopilot ---
    this.ap.update(dt, this._apCtx(), st);
  }

  _apCtx() {
    const fm = this.fm;
    const c = this.cache;
    const ins = c ? c.ins : fm.instruments({ wind: [0, 0, 0], groundAt: () => ({ height: 0 }) });
    const tas = c ? this._tas : 0;
    const air = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]);
    return {
      fm,
      powered: !!this.avionicsPowered,
      tcOk: this.tcGyro > 0.7,
      alt: this.altInd != null ? this.altInd : fm.pos[1] * FT,
      vs: fm.vel[1] * 196.85,
      pitch: ins.pitch,
      bank: ins.bank,
      pitchRate: fm.w[0] / DEG,
      rollRate: -fm.w[2] / DEG,
      heading: c ? c.dgHeading : ins.heading,
      tas: tas || air,
      gs: Math.hypot(fm.vel[0], fm.vel[2]),
      nav1: c ? c.nav1 : navReceiver(this.navaids, this.state.nav1.active, this.state.nav1.obs, fm.pos, !!this.avionicsPowered),
    };
  }

  // ------------------------------------------------------------------ readouts
  readouts(env = {}) {
    if (!this.cache) this.update(1e-6, env);
    const fm = this.fm, st = this.state, c = this.cache;
    const ins = c.ins;
    const powered = this.powered, e = this.engine, el = this.elec;
    const air = vecLenRel(fm.vel, env.wind);
    const g = (env.groundAt || ((x, z) => (this.world && this.world.groundAt ? this.world.groundAt(x, z) : { height: 0 })))(fm.pos[0], fm.pos[2]);
    const track = wrap360(Math.atan2(fm.vel[0], -fm.vel[2]) / DEG);
    const pw = (v) => (powered ? v : 0); // electrically powered gauges drop to zero
    const ann = (v) => powered && !!v;
    const lowVolts = !!st.electrical.battery && el.busVolts > 5 && el.busVolts < 24.5;
    return {
      ias: this.iasInd, tas: air * KT, gs: Math.hypot(fm.vel[0], fm.vel[2]) * KT,
      altitude: this.altInd, pressureAltitude: this.pressureAlt, trueAltitude: fm.pos[1] * FT,
      agl: (fm.pos[1] - 1.32 - (g.height || 0)) * FT,
      vsi: this.vsi, vsiTrue: fm.vel[1] * 196.85,
      pitch: this.ai.p, bank: this.ai.b, truePitch: c.truePitch, trueBank: c.trueBank,
      heading: c.dgHeading, trueHeading: c.trueHdg, compass: this.compass, track,
      turnRate: this.turnRate, slip: this.slip, tcFlag: this.tcGyro < 0.6,
      alpha: ins.alpha, gload: ins.gload, stallWarning: ins.stallWarning, oat: this.oatC,
      rpm: fm.rpm, map: e.map, fuelFlow: pw(e.fuelFlow), egt: pw(e.egt), cht: pw(e.cht), oilTemp: pw(e.oilTemp), oilPress: pw(e.oilPress),
      fuelLeft: pw(this.fuel.left), fuelRight: pw(this.fuel.right), fuelPressure: pw(this.fuel.pressure),
      volts: el.busVolts, amps: el.batteryAmps, altAmps: el.altAmps, batterySOC: el.soc,
      suction: this.vacuum, gyroSpeed: this.gyro,
      engineRunning: e.running, starterEngaged: !!this.starterOn, engineRough: e.rough, mixturePhi: e.phi, engineDieReason: e.dieReason,
      powered, avionicsPowered: !!this.avionicsPowered,
      raw: { fuelFlow: e.fuelFlow, egt: e.egt, cht: e.cht, oilTemp: e.oilTemp, oilPress: e.oilPress, fuelLeft: this.fuel.left, fuelRight: this.fuel.right },
      nav1: c.nav1, nav2: c.nav2, adf: c.adf, gps: c.gps,
      com1: { active: st.com1.active, standby: st.com1.standby, powered: !!this.avionicsPowered },
      com2: { active: st.com2.active, standby: st.com2.standby, powered: !!this.avionicsPowered },
      xpdr: {
        code: st.xpdr.code, mode: this.avionicsPowered ? st.xpdr.mode : 'OFF', ident: this.identTimer > 0,
        reply: !!this.avionicsPowered && (st.xpdr.mode === 'ON' || st.xpdr.mode === 'ALT') && Math.sin(this.t * 9) > 0.6,
        altitude: st.xpdr.mode === 'ALT' ? Math.round(this.pressureAlt / 100) * 100 : null,
      },
      ap: this.ap.annunciation(st, !!this.avionicsPowered),
      annunciators: {
        lowVolts,
        oilPress: ann(e.oilPress < 20),
        lowFuelL: ann(this.fuel.left < 5),
        lowFuelR: ann(this.fuel.right < 5),
        vacuum: ann(this.vacuum < 3.0),
        pitotHeat: ann(st.pitotHeat),
      },
      markers: c.mk,
      clock: { running: st.clock.running, elapsed: this.clockElapsed },
      pitotIce: this.pitotIce,
    };
  }
}

function vecLenRel(v, w) {
  w = w || [0, 0, 0];
  return Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]);
}
