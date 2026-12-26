// Bombardier Learjet 35A systems: 2x Garrett TFE731-2 turbofans (N1/N2 spool dynamics, automatic start sequence,
// ITT, fuel flow, oil, thrust reversers), DC electrical (battery + 2 starter-generators, avionics bus), wing + tip
// fuel tanks with crossfeed, engine-driven hydraulics (gear / flaps / spoilers / reversers), landing gear handle
// and indications (three greens, unsafe light, gear warning horn), stick shaker, overspeed clacker, slaved flight
// instruments, the same NAV/COM/ADF/DME/marker/GPS radios as the C172 and the KAP 140 autopilot (../autopilot.js).
// Same API as sim/systems/Systems.js (see sim/CONTRACT.md "Learjet 35A"). Pure JS, no three.js.
//
// Extra API beyond the contract:
//   press('engine1.abort' | 'engine2.abort')  disengage that starter (a second press of START does the same)
//   press('engine.start')   start the first engine that is not running (convenience)
//   press('gear.hornMute')  silence the throttle-idle gear horn (the flaps > 25 deg horn cannot be silenced)
//   press('gear.toggle')    gear handle UP <-> DOWN
//   set('hydraulics.auxPump', bool)   electric auxiliary hydraulic pump
//   set('fuel.left' | 'fuel.right', gal)  set('fuel.leftLbs' | 'fuel.rightLbs' | 'fuel.totalLbs', lbs)
//   sys.apGain = { pitch, roll, trim }   output scaling of the KAP 140 servos for the jet (default tuned values)
//   readouts: engines[], thrust[], gear.locked (handle refused UP with weight on wheels), stickShaker, overspeed,
//             gearHorn, hydPress, reverserPos[], flapDeg, fuelTanks, warnings ...
// The gear handle is locked DOWN while the aircraft sits on its wheels (squat switch), like the real airplane.
import { DEG, FT, KT, clamp, lag, approach, smoothstep, wrap180, wrap360, isaPressureInHg, altimeterFt, cToF } from '../util.js';
import { navReceiver, markerPositions, markers, adfReceiver, gpsNearest } from '../radios.js';
import { KAP140 } from '../autopilot.js';
import { Turbofan, TFE731, n1ThrustFrac, n1ForThrustFrac, thrustLapse, leverForN1 } from './turbofan.js';
import { JetFuel, LB_PER_GAL, LOW_FUEL_LBS, TOTAL_CAP } from './fuel.js';
import { JetElectrical, JET_LOADS } from './electrical.js';

const FSG = () => (typeof window !== 'undefined' && window.FS) || globalThis.FS;
const airDensity = (h) => (FSG() && FSG().airDensity ? FSG().airDensity(h) : 1.225 * Math.pow(Math.max(0.1, 1 - 2.2558e-5 * h), 4.2559));
const isaOat = (altFt) => Math.max(-56.5, 15 - 0.0019812 * altFt); // ISA incl. the tropopause
const LB_KG = 0.45359237;
const DEFAULT_FUEL_LBS = 4000;
const DEFAULT_V = { vs0: 95, vs: 105, vref: 125, vr: 120, v1: 115, v2: 130, vmo: 350, mmo: 0.81 };
const HYD_NOMINAL = 1500; // psi
const HYD_MIN = 900;

// --- radio frequency helpers (same behaviour as Systems.js) ---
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
    let k = Math.round(khz / b.step) + Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / b.step));
    k = ((k % steps) + steps) % steps;
    khz = k * b.step;
  }
  return fix(clamp(mhz + khz, b.lo, b.hi), b.step);
}
const bandOf = (path) => (path.startsWith('com') ? 'com' : path.startsWith('nav') ? 'nav' : path.startsWith('adf') ? 'adf' : null);
const XPDR_MODES = ['OFF', 'SBY', 'ON', 'ALT'];

// Array that also behaves as a number (its valueOf) so C172-style gauges / checks reading a scalar keep working.
function numArray(arr, scalar) {
  Object.defineProperty(arr, 'valueOf', { value: () => scalar, enumerable: false });
  return arr;
}

function defaultState() {
  return {
    electrical: { battery: false, gen1: false, gen2: false, avionics: false },
    engine1: { fuel: false, ign: false },
    engine2: { fuel: false, ign: false },
    engine: { throttle: 0, reverse: 0, mixture: 1 },
    fuel: { crossfeed: false, left: 0, right: 0, leftLbs: 0, rightLbs: 0, totalLbs: 0 },
    hydraulics: { auxPump: false },
    gear: { handle: 'DOWN' },
    lights: { beacon: false, landing: false, taxi: false, nav: false, strobe: false, panel: 0 },
    pitotHeat: false,
    com1: { active: 121.9, standby: 118.7 },
    com2: { active: 122.8, standby: 121.5 },
    nav1: { active: 110.3, standby: 113.9, obs: 0 },
    nav2: { active: 113.9, standby: 110.3, obs: 0 },
    adf: { active: 350, standby: 400, card: 0 },
    xpdr: { code: '1200', mode: 'SBY' },
    ap: { hdgBug: 0, altTarget: 5000, vsTarget: 0 },
    altimeter: { baro: 29.92 },
    dg: { offset: 0 },
    clock: { running: false },
  };
}

export class JetSystems {
  constructor(fm, world) {
    this.fm = fm;
    this.world = world || null;
    const spec = fm.spec || {};
    let engs = Array.isArray(spec.engines) && spec.engines.length >= 2 ? spec.engines : null;
    if (!engs) engs = [{ pos: [-1.3, 0.55, 3.9], maxThrust: 15570 }, { pos: [1.3, 0.55, 3.9], maxThrust: 15570 }];
    // engine 1 = left engine (smallest body x); fm.jetThrust is indexed like spec.engines
    const order = engs.map((e, i) => i).sort((a, b) => ((engs[a].pos || [0])[0] || 0) - ((engs[b].pos || [0])[0] || 0));
    this._specIdx = [order[0], order[order.length - 1]];
    this._nSpec = engs.length;
    // more than two engines (An-225: 6): each simulated engine drives every engine on its side (left / right)
    this._side = engs.length > 2 ? engs.map((e) => (((e.pos || [0])[0] || 0) < 0 ? 0 : 1)) : null;
    this.eng = this._specIdx.map((i) => new Turbofan(engs[i].maxThrust || 15570, engs[i].ffScale));
    this.engines = this.eng;
    // tanks sized to spec.maxFuel (kg); reference load spec.fuelRef (kg) = the fuel already inside spec.mass
    const capLbs = spec.maxFuel > 0 ? spec.maxFuel / LB_KG : TOTAL_CAP;
    this.fuel = new JetFuel(capLbs);
    this.elec = new JetElectrical();
    this.ap = new KAP140();
    this.v = { ...DEFAULT_V, ...(spec.vSpeeds || {}) };
    this._gearY = Array.isArray(spec.gear) && spec.gear.length ? Math.min(...spec.gear.map((g) => g.pos[1])) : -1.32;
    const refLbs = spec.fuelRef != null ? spec.fuelRef / LB_KG : spec.fuelRefLbs ?? DEFAULT_FUEL_LBS;
    this._fuelRef = clamp(+refLbs || DEFAULT_FUEL_LBS, 0, this.fuel.totalCap);
    this._thr = new Array(this._nSpec).fill(0);
    this.ab = [0, 0]; // reheat (spec.reheat) per simulated engine
    // KAP 140 servo output scaling for the jet (the KAP 140 class itself is shared with the C172, unmodified)
    this.apGain = { pitch: 1, roll: 1, trim: 1 };
    this._apFm = this._makeApFm();
    this.t = 0;
    fm.enginePower = 0;
    fm.engineRunning = false;
    fm.starterTorque = 0;
    fm.flapMotor = false;
    fm.hydraulics = false;
    fm.jetThrust = this._thr;
    if (fm.controls.gear === undefined) fm.controls.gear = 1;
    if (fm.controls.speedbrake === undefined) fm.controls.speedbrake = 0;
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
    const oat = isaOat(fm.pos[1] * FT);
    for (const e of this.eng) e.reset(mode, oat);
    this.fuel.reset(this._fuelRef);
    this.elec.reset(mode === 'cold' ? 0.92 : 0.97, mode);
    this.ap.reset();
    this._userSet = new Set();
    this._pending = { mode, tune: mode !== 'cold' };
    this.gyro = mode === 'cold' ? 0 : 1;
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
    this.hyd = mode === 'cold' ? 0 : HYD_NOMINAL;
    this.hornMuted = false;
    this.gearLockT = 0;
    this.gearHorn = false;
    this.stickShaker = false;
    this.overspeed = false;
    this.startFail = ['', ''];
    this.powered = this.avionicsPowered = mode !== 'cold';
    fm.controls.speedbrake = 0;
    st.engine.reverse = 0;
    this.ab = [0, 0];
    st.engine.reheat = !!(fm.spec || {}).reheat && mode === 'ready'; // Concorde: reheat armed for take-off
    if (mode === 'cold') {
      st.engine.throttle = fm.controls.throttle = 0;
      fm.controls.parkingBrake = true;
      fm.enginePower = 0;
      fm.engineRunning = false;
      fm.rpm = 0;
    } else {
      Object.assign(st.electrical, { battery: true, gen1: true, gen2: true, avionics: true });
      Object.assign(st.lights, { beacon: true, nav: true, strobe: true, taxi: mode === 'ready', landing: false, panel: 0.5 });
      st.engine1.fuel = st.engine2.fuel = true;
      st.xpdr.mode = 'ALT';
      if (mode === 'ready') st.engine.throttle = fm.controls.throttle = 0;
      else {
        st.engine.throttle = fm.controls.throttle = 0.8; // refined for the actual flight condition in _applyPending
        fm.controls.parkingBrake = false;
      }
      fm.engineRunning = true;
    }
    fm.controls.gear = mode === 'air' ? 0 : 1;
    st.gear.handle = mode === 'air' ? 'UP' : 'DOWN';
    this._gearReset = fm.controls.gear;
    this._thrReset = fm.controls.throttle;
    fm.starterTorque = 0;
    this._syncFuelState();
    fm.massDelta = (this.fuel.total - this._fuelRef) * LB_KG;
    st.ap.hdgBug = Math.round(this._trueHeading()) % 360;
    st.ap.altTarget = this._defaultAltTarget(mode);
    this._applyPending(true);
  }

  _defaultAltTarget(mode) {
    return clamp(Math.round((this.fm.pos[1] * FT + (mode === 'air' ? 0 : 5000)) / 100) * 100, 0, 45000);
  }

  _trueHeading() {
    const [x, y, z, w] = this.fm.q;
    const f = [-(2 * (x * z + w * y)), -(2 * (y * z - w * x)), -(1 - 2 * (x * x + y * y))];
    return wrap360(Math.atan2(f[0], -f[2]) / DEG);
  }

  // Air data for the engines (ISA + optional env.oatC / env.qnh / env.wind).
  _cond(env = {}) {
    const fm = this.fm, h = fm.pos[1], altFt = h * FT, A = FSG() || {};
    const oatC = env.oatC != null ? env.oatC : A.airTemp ? A.airTemp(h) - 273.15 : isaOat(altFt);
    const rho = airDensity(h);
    const w = env.wind || [0, 0, 0];
    const tas = Math.hypot(fm.vel[0] - w[0], fm.vel[1] - w[1], fm.vel[2] - w[2]);
    const TK = oatC + 273.15;
    const mach = tas / (20.0468 * Math.sqrt(TK));
    const m2 = 1 + 0.2 * mach * mach;
    const delta = (A.airPressure ? A.airPressure(h) / 101325 : isaPressureInHg(altFt) / 29.92126) * ((env.qnh || 29.92) / 29.92);
    const theta = TK / 288.15;
    // thrust lapse: the flight model's own (FS.jetLapse, what its drag is tuned against), else ours
    const lapseFn = (fm.spec && fm.spec.thrustLapse) || A.jetLapse;
    const lapse = lapseFn ? lapseFn(rho, mach) : thrustLapse(rho / 1.225, mach);
    return {
      altFt, oatC, rho, sigma: rho / 1.225, tas, mach, delta, theta, lapse,
      deltaT: delta * Math.pow(m2, 3.5), thetaT: theta * m2, qbar: 0.5 * rho * tas * tas,
      ias: tas * Math.sqrt(rho / 1.225) * KT, onGround: this._wow(),
    };
  }

  // Thrust lever giving roughly level-flight thrust at the current condition (for reset('air')).
  _cruiseLever(c) {
    const spec = this.fm.spec || {};
    const wings = (spec.surfaces || []).filter((s) => s.side && !s.vertical);
    const S = wings.reduce((a, s) => a + s.area, 0) || 23.5;
    const AR = (wings[0] && wings[0].AR) || 6;
    const m = (spec.mass || 6800) + (this.fm.massDelta || 0);
    const q = Math.max(c.qbar, 800);
    const CL = (m * 9.81) / (q * S);
    const D = q * S * (0.024 + (CL * CL) / (Math.PI * 0.78 * AR));
    const maxT = this.eng[0].maxThrust * c.lapse;
    const n1 = n1ForThrustFrac(D / this._nSpec / Math.max(1, maxT), c.altFt);
    return clamp(leverForN1(n1, false, c.altFt), 0.25, 1);
  }

  // Weight on wheels (squat switch): the flight model's fm.wow (tire contact) when it has one.
  _wow() {
    const fm = this.fm;
    return fm.wow !== undefined ? !!fm.wow : !!fm.onGround;
  }

  _gearPosArr() {
    const gp = this.fm.gearPos;
    if (gp === undefined || gp === null) return [1, 1, 1];
    if (Array.isArray(gp)) return [gp[0] ?? 1, gp[1] ?? gp[0] ?? 1, gp[2] ?? gp[0] ?? 1];
    return [gp, gp, gp];
  }

  _snapGear(v) {
    const fm = this.fm;
    if (fm.gearPos === undefined || fm.gearPos === null) return;
    if (Array.isArray(fm.gearPos)) fm.gearPos.fill(v);
    else fm.gearPos = v;
  }

  _gearDownLocked() {
    return this._gearPosArr().every((p) => p >= 0.98);
  }

  // Squat switch: with weight on wheels (gear down) the handle cannot be raised.
  _gearLocked() {
    return this._wow() && this._gearDownLocked() && !this.fm.crashed;
  }

  // Deferred parts of reset that depend on where fm has been placed (works whether the caller calls fm.reset
  // before or after sys.reset); anything the caller sets explicitly afterwards is left alone.
  _applyPending(atReset = false) {
    const p = this._pending;
    if (!p) return;
    const fm = this.fm, st = this.state;
    const c = this._cond({});
    if (p.mode === 'air' && !this._userSet.has('engine.throttle') && fm.controls.throttle === this._thrReset) {
      st.engine.throttle = fm.controls.throttle = this._cruiseLever(c);
      this._thrReset = fm.controls.throttle;
    }
    if (p.mode !== 'cold') for (const e of this.eng) e.setSteady(clamp(fm.controls.throttle, 0, 1), c);
    if (p.mode === 'air') {
      if (!this._wow()) this._snapGear(fm.controls.gear >= 0.5 ? 1 : 0);
    } else {
      fm.controls.gear = 1;
      this._snapGear(1);
    }
    st.gear.handle = fm.controls.gear >= 0.5 ? 'DOWN' : 'UP';
    if (p.tune) this._autoTune();
    if (!this._userSet.has('ap.hdgBug')) st.ap.hdgBug = Math.round(this._trueHeading()) % 360;
    if (!this._userSet.has('ap.altTarget')) st.ap.altTarget = this._defaultAltTarget(p.mode);
    this.prevTrueHdg = null;
    this.compass = null;
    this.altInd = null;
    this.vsi = p.mode === 'air' ? fm.vel[1] * 196.85 : 0;
    this.iasInd = p.mode === 'air' ? c.ias : 0;
    this._writeOutputs();
    if (!atReset) this._pending = null;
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

  _syncFuelState() {
    const f = this.fuel, s = this.state.fuel;
    s.leftLbs = f.side(0);
    s.rightLbs = f.side(1);
    s.totalLbs = f.total;
    s.left = s.leftLbs / LB_PER_GAL;
    s.right = s.rightLbs / LB_PER_GAL;
  }

  set(path, value) {
    const st = this.state, fm = this.fm;
    const [a, b] = this._parse(path);
    this._userSet.add(path);
    const cur = this.get(path);
    let v = value;
    const band = bandOf(path);
    if (band && (b === 'active' || b === 'standby')) v = freqSet(band, value);
    else if (path === 'engine.throttle' || path === 'lights.panel') v = clamp(+value || 0, 0, 1);
    else if (path === 'engine.reverse') v = clamp(value === true ? 1 : +value || 0, 0, 1);
    else if (path === 'engine.mixture') v = 1; // no mixture lever on a jet
    else if (path === 'gear.handle') {
      const down = typeof value === 'string' ? value.toUpperCase() !== 'UP' : !!value;
      if (!down && this._gearLocked()) {
        this.gearLockT = 2.5;
        v = 'DOWN';
      } else v = down ? 'DOWN' : 'UP';
      fm.controls.gear = v === 'DOWN' ? 1 : 0;
    } else if (path === 'fuel.left' || path === 'fuel.right') {
      this.fuel.setSide(b === 'left' ? 0 : 1, (+value || 0) * LB_PER_GAL);
      this._syncFuelState();
      return;
    } else if (path === 'fuel.leftLbs' || path === 'fuel.rightLbs') {
      this.fuel.setSide(b === 'leftLbs' ? 0 : 1, +value || 0);
      this._syncFuelState();
      return;
    } else if (path === 'fuel.totalLbs') {
      this.fuel.reset(+value || 0);
      this._syncFuelState();
      return;
    } else if (path === 'xpdr.code') {
      const s = String(value).trim();
      v = /^[0-7]{1,4}$/.test(s) ? s.padStart(4, '0') : cur;
    } else if (path === 'xpdr.mode') v = XPDR_MODES.includes(String(value).toUpperCase()) ? String(value).toUpperCase() : cur;
    else if (path === 'ap.hdgBug' || b === 'obs' || path === 'adf.card') v = wrap360(Math.round(+value || 0));
    else if (path === 'ap.altTarget') v = clamp(Math.round((+value || 0) / 100) * 100, 0, 45000);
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
    if (path === 'gear.handle') return this.set(path, cur === 'UP' ? 'DOWN' : 'UP');
    if (path === 'engine.reverse') return this.set(path, cur > 0 ? 0 : 1);
    if (typeof cur === 'boolean') return this.set(path, !cur);
    if (path === 'xpdr.mode') return this.set(path, XPDR_MODES[(XPDR_MODES.indexOf(cur) + 1) % 4]);
    if (path === 'lights.panel') return this.set(path, cur > 0 ? 0 : 1);
  }

  adjust(path, delta) {
    const cur = this.get(path);
    const band = bandOf(path);
    const [a, b] = this._parse(path);
    if (band && (b === 'active' || b === 'standby')) {
      this._userSet.add(path);
      this.state[a][b] = freqAdjust(band, cur, delta);
      return;
    }
    if (path === 'xpdr.code') {
      const d = Math.abs(delta) >= 1000 ? 0 : Math.abs(delta) >= 100 ? 1 : Math.abs(delta) >= 10 ? 2 : 3;
      const digits = cur.split('').map(Number);
      digits[d] = (((digits[d] + Math.sign(delta)) % 8) + 8) % 8;
      return this.set(path, digits.join(''));
    }
    if (path === 'xpdr.mode') return this.set(path, XPDR_MODES[clamp(XPDR_MODES.indexOf(cur) + Math.sign(delta), 0, 3)]);
    if (path === 'gear.handle') return this.set(path, delta > 0 ? 'UP' : 'DOWN');
    if (path === 'ap.hdgBug' || b === 'obs' || path === 'adf.card') {
      this._userSet.add(path);
      this.state[a][b] = wrap360(Math.round(cur + delta));
      return;
    }
    if (typeof cur === 'number') return this.set(path, cur + delta);
    if (typeof cur === 'boolean') return this.set(path, delta > 0);
  }

  _engIndex(a) {
    return a === 'engine1' ? 0 : a === 'engine2' ? 1 : -1;
  }

  _start(i) {
    const ok = this.elec.canStart(this.state.electrical, i);
    this.startFail[i] = ok || this.eng[i].starter ? '' : 'power';
    return this.eng[i].startPress(ok);
  }

  // Momentary buttons
  press(button) {
    const st = this.state;
    const [a, b] = this._parse(button);
    if (a === 'ap') {
      if (b === 'DISC') return this.ap.disengage(this._apFm);
      return this.ap.press(b, this._apCtx(), st);
    }
    if (b === 'swap' && st[a] && 'standby' in st[a]) {
      const t = st[a].active;
      st[a].active = st[a].standby;
      st[a].standby = t;
      this._userSet.add(a + '.active');
      return;
    }
    const ei = this._engIndex(a);
    if (ei >= 0 && b === 'start') return this._start(ei);
    if (ei >= 0 && b === 'abort') {
      if (this.eng[ei].starter) this.eng[ei].startPress(false);
      return;
    }
    if (button === 'engine.start') {
      const i = this.eng.findIndex((e) => !e.running && !e.starter);
      if (i >= 0) this._start(i);
      return;
    }
    if (button === 'gear.hornMute') this.hornMuted = true;
    else if (button === 'gear.toggle') this.toggle('gear.handle');
    else if (button === 'xpdr.ident') this.identTimer = 18;
    else if (button === 'xpdr.vfr') this.set('xpdr.code', '1200');
    else if (button === 'dg.sync') this.set('dg.offset', 0);
    else if (button === 'altimeter.std') this.set('altimeter.baro', 29.92);
    else if (button === 'clock.reset') this.clockElapsed = 0;
    else if (button === 'clock.startStop') st.clock.running = !st.clock.running;
  }

  // Spring-loaded controls released: the jet start is automatic, nothing to release (API compatibility).
  release() {}

  // ------------------------------------------------------------------ simulation
  _loads() {
    const st = this.state, L = JET_LOADS;
    let a = L.base;
    for (const k of ['beacon', 'strobe', 'nav', 'taxi', 'landing']) if (st.lights[k]) a += L[k];
    a += L.panel * (st.lights.panel || 0);
    if (st.pitotHeat) a += L.pitotHeat;
    if (st.electrical.avionics) a += L.avionics;
    if (st.hydraulics.auxPump) a += L.auxHyd;
    for (const e of this.eng) if (e.ignOn) a += L.ign;
    return a;
  }

  _engDamaged(i) {
    const D = this.fm.damage;
    if (!D) return false;
    const keys = i === 0 ? ['engine1', 'leftEngine', 'engineL'] : ['engine2', 'rightEngine', 'engineR'];
    return keys.some((k) => D[k] !== undefined && D[k] !== 'ok');
  }

  _mirrorGear(dt) {
    const fm = this.fm, st = this.state;
    this.gearLockT = Math.max(0, this.gearLockT - dt);
    if (fm.controls.gear === undefined) fm.controls.gear = 1;
    if (fm.controls.gear < 0.5 && this._gearLocked()) {
      fm.controls.gear = 1; // handle locked down with weight on wheels
      this.gearLockT = 2.5;
    }
    st.gear.handle = fm.controls.gear >= 0.5 ? 'DOWN' : 'UP';
  }

  _writeOutputs() {
    const fm = this.fm;
    let pw = 0, n1s = 0;
    for (let i = 0; i < 2; i++) {
      const e = this.eng[i];
      const T = fm.crashed ? 0 : e.thrust * (1 + (this.ab[i] || 0) * (fm.spec?.reheat?.gain || 0));
      this._thr[this._specIdx[i]] = T;
      // spec.engines[k].noReverse (A380 outboard engines): no reverser, reverse idle = no thrust from that engine
      if (this._side) this._side.forEach((sd, k) => { if (sd === i) this._thr[k] = T < 0 && this.fm.spec?.engines?.[k]?.noReverse ? 0 : T; });
      if (e.lit) pw += n1ThrustFrac(e.n1) / 2;
      n1s += e.n1 / 2;
    }
    fm.jetThrust = this._thr;
    fm.enginePower = fm.crashed ? 0 : clamp(pw, 0, 1);
    fm.engineRunning = this.eng[0].running || this.eng[1].running;
    fm.starterTorque = 0;
    fm.rpm = n1s * 27;
    fm.jetN1 = [this.eng[0].n1, this.eng[1].n1]; // engine 1 (left), engine 2 (right)
    fm.jetN2 = [this.eng[0].n2, this.eng[1].n2];
    fm.reheat = this.ab; // reheat (afterburner) 0..1 per simulated engine (left, right)
    // fm.n1 (indexed like spec.engines, coerces to the average N1 %): tells the flight model the systems own fm.rpm
    const n1 = new Array(this._nSpec).fill(n1s);
    for (let i = 0; i < 2; i++) n1[this._specIdx[i]] = this.eng[i].n1;
    if (this._side) this._side.forEach((sd, k) => (n1[k] = this.eng[sd].n1));
    fm.n1 = numArray(n1, n1s);
    fm.massDelta = (this.fuel.total - this._fuelRef) * LB_KG;
  }

  update(dt, env = {}) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    if (this._pending) this._applyPending(false);
    this.t += dt;
    const fm = this.fm, st = this.state;
    st.engine.throttle = clamp(fm.controls.throttle, 0, 1);
    this._mirrorGear(dt);
    const c = this._cond(env);
    const ins = fm.instruments(env);
    c.ias = ins.ias;
    this._c = c;
    this._tas = c.tas;
    const wow = this._wow();
    const E = this.eng;

    // --- Electrical ---
    this.elec.update(dt, st.electrical, [E[0].n2, E[1].n2], [E[0].starter, E[1].starter], this._loads(), !!this.extPower); // extPower: APU gen / ground power (777-9 deck)
    const busV = this.elec.busVolts;
    const powered = busV > 18;
    this.powered = powered;
    this.avionicsPowered = powered && !!st.electrical.avionics;

    // --- Hydraulics (engine-driven pumps, electric aux pump, accumulator) ---
    const pumps = E[0].n2 > 30 || E[1].n2 > 30;
    const aux = !!st.hydraulics.auxPump && powered;
    const hydT = pumps ? HYD_NOMINAL : aux ? HYD_NOMINAL - 100 : 0;
    const gearMoving = this._gearPosArr().some((p, i) => Math.abs(p - (fm.controls.gear >= 0.5 ? 1 : 0)) > 0.01);
    const flapMoving = Math.abs((fm.flap || 0) - (fm.controls.flaps || 0)) > 1e-3;
    if (hydT >= this.hyd) this.hyd = lag(this.hyd, hydT, pumps ? 1.0 : 3.0, dt);
    else this.hyd = Math.max(hydT, lag(this.hyd, hydT, 120, dt) - (gearMoving || flapMoving ? 60 * dt : 0));
    const hydOk = this.hyd > HYD_MIN;
    fm.hydraulics = hydOk;
    fm.flapMotor = hydOk && powered;

    // --- Engines & reversers ---
    const crashOff = !!fm.crashed || !!(fm.damage && fm.damage.engine && fm.damage.engine !== 'ok');
    const revCmd = clamp(+st.engine.reverse || 0, 0, 1);
    // st.engine.levers (optional, [left side, right side]): split thrust levers (Concorde deck); else one lever
    const levOf = (i) => (Array.isArray(st.engine.levers) ? clamp(+st.engine.levers[i] || 0, 0, 1) : st.engine.throttle);
    for (let i = 0; i < 2; i++) {
      const e = E[i], es = st['engine' + (i + 1)], lever = levOf(i);
      const fuelLever = !!es.fuel;
      // deploy: weight on wheels, hydraulic pressure, thrust levers near idle when the deployment starts.
      // stow: the engine first spools back to reverse idle with the buckets still out (no forward-thrust surge
      // while N1 is high), then the reverser stows. Airborne it stows at once.
      const holdOut = revCmd <= 0 && e.rev > 0.5 && e.lit && e.n1 > TFE731.n1Idle + 8 && wow && hydOk;
      const revDeploy = (revCmd > 0 && wow && hydOk && (e.rev > 0.02 || lever <= 0.1)) || holdOut;
      e.update(dt, {
        lever: e.rev > 0.02 ? 0 : lever, // forward thrust only with the reversers stowed and locked
        revCmd: revCmd > 0 ? Math.max(revCmd, lever) : 0, // reverse power: reverse lever, or thrust levers advanced in reverse
        revDeploy,
        fuel: fuelLever && this.fuel.available(i, !!st.fuel.crossfeed),
        fuelLever,
        ign: !!es.ign && powered,
        ignPower: busV > 12,
        starterPower: e.starter ? this.elec.starterPower(busV) : 0,
        ias: c.ias, mach: c.mach, sigma: c.sigma, lapse: c.lapse, deltaT: c.deltaT, thetaT: c.thetaT, altFt: c.altFt, oatC: c.oatC,
        qbar: c.qbar, onGround: wow,
        disabled: crashOff || this._engDamaged(i),
      });
    }

    // --- Fuel ---
    // --- Reheat (spec.reheat, Concorde Olympus 593): armed by st.engine.reheat, lights with the lever in the top
    // of its travel and the engine near full N1; thrust x (1 + gain) and extra fuel ramp in over ~1.5 s ---
    const RH = (this.fm.spec || {}).reheat;
    if (RH) {
      for (let i = 0; i < 2; i++) {
        const e = E[i], lever = levOf(i);
        const lit = !!st.engine.reheat && e.lit && e.rev < 0.02 && lever >= (RH.lever ?? 0.92) && e.n1 > (RH.n1 ?? 88) && !crashOff && !this._engDamaged(i);
        this.ab[i] = approach(this.ab[i], lit ? 1 : 0, dt / (lit ? RH.spoolUp ?? 1.5 : 0.6));
      }
    }
    const abK = (i) => (RH ? 1 + (RH.ff ?? 1) * this.ab[i] : 1);
    this.fuel.update(dt, [E[0].ff * abK(0), E[1].ff * abK(1)], !!st.fuel.crossfeed);
    this._syncFuelState();
    this._writeOutputs();

    // --- Flight instruments (electric gyros, slaved HSI, standby compass) ---
    const truePitch = ins.pitch, trueBank = ins.bank, trueHdg = ins.heading;
    const drive = powered ? 1 : 0;
    this.gyro = lag(this.gyro, drive, drive > this.gyro ? 25 : 150, dt);
    const rig = smoothstep(0.3, 0.85, this.gyro);
    const rest = { p: -8, b: 12 };
    if (!this.ai) this.ai = rig > 0.5 ? { p: truePitch, b: trueBank } : { ...rest };
    const tgtP = rig * truePitch + (1 - rig) * rest.p;
    const tgtB = rig * trueBank + (1 - rig) * rest.b;
    const tau = 0.03 + (1 - rig) * 8;
    this.ai.p = lag(this.ai.p, tgtP, tau, dt);
    this.ai.b = wrap180(this.ai.b + wrap180(tgtB - this.ai.b) * (1 - Math.exp(-dt / tau)));
    if (this.prevTrueHdg === null) this.prevTrueHdg = trueHdg;
    const dHdg = wrap180(trueHdg - this.prevTrueHdg);
    this.prevTrueHdg = trueHdg;
    st.dg.offset = wrap180(st.dg.offset - dHdg * (1 - rig));
    if (rig > 0.95) st.dg.offset = approach(st.dg.offset, 0, (Math.abs(st.dg.offset) > 5 ? 1 : 0.05) * dt); // flux-valve slaving
    const dgHeading = wrap360(trueHdg + st.dg.offset);
    this.turnRate = lag(this.turnRate, ins.turnRate * rig, 0.4, dt);
    this.slip = lag(this.slip, ins.slip, 0.35, dt);
    const accelFwd = -(fm.accelBody ? fm.accelBody[2] : 0);
    const compassT = trueHdg - 0.5 * trueBank * Math.cos(trueHdg * DEG) - (wow ? 0 : clamp(2 * accelFwd, -8, 8) * Math.sin(trueHdg * DEG));
    if (this.compass === null) this.compass = trueHdg;
    this.compass = wrap360(this.compass + wrap180(compassT - this.compass) * (1 - Math.exp(-dt / 1.2)));

    // Air data
    const altFt = c.altFt;
    const qnh = env.qnh || 29.92;
    const pStatic = isaPressureInHg(altFt) * (qnh / 29.92);
    const altT = altimeterFt(pStatic, st.altimeter.baro);
    this.altInd = this.altInd === null ? altT : lag(this.altInd, altT, 0.25, dt);
    this.pressureAlt = altimeterFt(pStatic, 29.92);
    this.vsi = lag(this.vsi, fm.vel[1] * 196.85, 1.0, dt); // IVSI
    const icing = env.icing || (c.oatC < 1 && (env.rain > 0 || env.inCloud));
    if (st.pitotHeat && powered) this.pitotIce = Math.max(0, this.pitotIce - dt / 20);
    else if (icing) this.pitotIce = Math.min(1.2, this.pitotIce + dt / 90);
    if (this.pitotIce < 1) this.iasInd = lag(this.iasInd, ins.ias, 0.15, dt);
    else this.iasInd = lag(this.iasInd, 0, 25, dt);

    if (st.clock.running) this.clockElapsed += dt;
    this.identTimer = Math.max(0, this.identTimer - dt);

    // --- Radios ---
    const avionics = this.avionicsPowered;
    const navs = this.navaids, pos = fm.pos;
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

    // --- Warnings ---
    const agl = this._agl(env);
    this._aglFt = agl;
    const gearDown = this._gearDownLocked();
    const lowIdle = st.engine.throttle < 0.12 && agl < 1000;
    if (!lowIdle) this.hornMuted = false;
    const flapsLdg = (fm.flap || 0) > ((fm.spec || {}).flapHornAt ?? 0.6); // beyond ~25 deg (Concorde: nose 12.5 deg)
    this.gearHorn = powered && !wow && !gearDown && ((lowIdle && !this.hornMuted) || flapsLdg);
    this.stickShaker = powered && !wow && !!ins.stallWarning;
    this.overspeed = powered && (this.iasInd > this.v.vmo + 1 || c.mach > this.v.mmo + 0.005);
    // placard speeds (no clacker, readouts only): gear extended Vle, flaps Vfe per notch (spec.vSpeeds.vfe [8, 20, 40 deg])
    const vfe = this.v.vfe, fl = fm.flap || 0;
    const vfeNow = Array.isArray(vfe) ? (fl > 0.55 ? vfe[2] : fl > 0.25 ? vfe[1] : fl > 0.02 ? vfe[0] : Infinity) : fl > 0.02 && vfe ? vfe : Infinity;
    this.flapOverspeed = this.iasInd > (vfeNow ?? Infinity) + 2;
    this.gearOverspeed = !!this.v.vle && this._gearPosArr().some((p) => p > 0.02) && this.iasInd > this.v.vle + 2;

    // --- Autopilot ---
    this.ap.update(dt, this._apCtx(), st);
  }

  _agl(env = {}) {
    const fm = this.fm;
    const ga = env.groundAt || (this.world && this.world.groundAt ? (x, z) => this.world.groundAt(x, z) : () => ({ height: 0 }));
    const g = ga(fm.pos[0], fm.pos[2]) || { height: 0 };
    return (fm.pos[1] + this._gearY - (g.height || 0)) * FT;
  }

  // fm stand-in handed to the KAP 140: scales its servo outputs for the jet without touching autopilot.js.
  _makeApFm() {
    const sys = this, fm = this.fm;
    const k = () => sys.apGain || { pitch: 1, roll: 1, trim: 1 };
    const controls = {
      get pitch() { return fm.controls.pitch / (k().pitch || 1); },
      set pitch(v) { fm.controls.pitch = v * (k().pitch || 1); },
      get roll() { return fm.controls.roll / (k().roll || 1); },
      set roll(v) { fm.controls.roll = v * (k().roll || 1); },
      get trim() { return fm.controls.trim; },
      set trim(v) { fm.controls.trim = clamp(fm.controls.trim + (v - fm.controls.trim) * (k().trim ?? 1), -1, 1); },
      get yaw() { return fm.controls.yaw; },
      set yaw(v) { fm.controls.yaw = v; },
      get throttle() { return fm.controls.throttle; },
      set throttle(v) { fm.controls.throttle = v; },
    };
    return {
      controls,
      get crashed() { return fm.crashed; },
      get pos() { return fm.pos; },
      get vel() { return fm.vel; },
      get w() { return fm.w; },
      get q() { return fm.q; },
    };
  }

  _apCtx() {
    const fm = this.fm, c = this.cache;
    const ins = c ? c.ins : fm.instruments({ wind: [0, 0, 0], groundAt: () => ({ height: 0 }) });
    const air = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]);
    return {
      fm: this._apFm,
      powered: !!this.avionicsPowered,
      tcOk: this.gyro > 0.7,
      alt: this.altInd != null ? this.altInd : fm.pos[1] * FT,
      vs: fm.vel[1] * 196.85,
      pitch: ins.pitch,
      bank: ins.bank,
      pitchRate: fm.w[0] / DEG,
      rollRate: -fm.w[2] / DEG,
      heading: c ? c.dgHeading : ins.heading,
      tas: (c && this._tas) || air,
      gs: Math.hypot(fm.vel[0], fm.vel[2]),
      nav1: c ? c.nav1 : navReceiver(this.navaids, this.state.nav1.active, this.state.nav1.obs, fm.pos, !!this.avionicsPowered),
    };
  }

  // ------------------------------------------------------------------ readouts
  readouts(env = {}) {
    if (!this.cache) this.update(1e-6, env);
    const fm = this.fm, st = this.state, c = this.cache, ins = c.ins, cond = this._c || this._cond(env);
    const powered = this.powered, el = this.elec, E = this.eng, F = this.fuel;
    const pw = (v) => (powered ? v : 0);
    const ann = (v) => powered && !!v;
    const w = env.wind || [0, 0, 0];
    const air = Math.hypot(fm.vel[0] - w[0], fm.vel[1] - w[1], fm.vel[2] - w[2]);
    const track = wrap360(Math.atan2(fm.vel[0], -fm.vel[2]) / DEG);
    const agl = this._agl(env);
    const n1 = [E[0].n1, E[1].n1], n2 = [E[0].n2, E[1].n2];
    const itt = [E[0].itt, E[1].itt];
    const ffPph = [E[0].ff, E[1].ff];
    const oilP = [E[0].oilPress, E[1].oilPress];
    const oilC = [E[0].oilTempC, E[1].oilTempC];
    const ffGph = (ffPph[0] + ffPph[1]) / LB_PER_GAL;
    const ittAvg = (itt[0] + itt[1]) / 2;
    const oilTempF = cToF((oilC[0] + oilC[1]) / 2);
    const lbsL = F.side(0), lbsR = F.side(1);
    const gp = this._gearPosArr();
    const D = fm.damage || {};
    const gkeys = ['noseGear', 'leftGear', 'rightGear'];
    const green = gp.map((p, i) => powered && p >= 0.98 && D[gkeys[i]] !== 'collapsed');
    const handleDown = st.gear.handle === 'DOWN';
    const transit = gp.some((p) => p > 0.02 && p < 0.98);
    const disagree = handleDown ? gp.some((p) => p < 0.98) : gp.some((p) => p > 0.02);
    const unsafe = powered && (transit || disagree);
    const revPos = [E[0].rev, E[1].rev];
    const thrust = [E[0].thrust, E[1].thrust];
    const hydOk = this.hyd > HYD_MIN;
    const lowVolts = !!st.electrical.battery && el.busVolts > 5 && el.busVolts < 24.5;
    const flapMax = (fm.spec && fm.spec.flapMaxDeg) || 40;
    const sbPos = fm.speedbrakePos != null ? fm.speedbrakePos : fm.controls.speedbrake || 0;
    const engines = E.map((e, i) => ({
      n1: e.n1, n2: e.n2, itt: e.itt, ff: e.ff, oilPress: e.oilPress, oilTemp: e.oilTempC, running: e.running, lit: e.lit,
      starting: e.starting, starter: e.starter, ign: e.ignOn, rev: e.rev, thrust: e.thrust, gross: e.gross,
      fuel: !!st['engine' + (i + 1)].fuel, dieReason: e.dieReason, startFail: this.startFail[i],
    }));
    const annunciators = {
      lowVolts,
      oilPress: ann(oilP[0] < TFE731.oilLow || oilP[1] < TFE731.oilLow),
      oilPress1: ann(oilP[0] < TFE731.oilLow), oilPress2: ann(oilP[1] < TFE731.oilLow),
      lowFuelL: ann(F.wing[0] < LOW_FUEL_LBS), lowFuelR: ann(F.wing[1] < LOW_FUEL_LBS),
      vacuum: false,
      pitotHeat: ann(st.pitotHeat),
      gen1: ann(!el.genOnline[0]), gen2: ann(!el.genOnline[1]),
      hydPress: ann(!hydOk),
      ign1: ann(E[0].ignOn), ign2: ann(E[1].ignOn),
      start1: ann(E[0].starter), start2: ann(E[1].starter),
      rev1: ann(revPos[0] > 0.02), rev2: ann(revPos[1] > 0.02),
      rev1Deployed: ann(revPos[0] > 0.98), rev2Deployed: ann(revPos[1] > 0.98),
      crossfeed: ann(st.fuel.crossfeed),
      gearUnsafe: unsafe,
      stall: this.stickShaker, overspeed: this.overspeed, gearHorn: this.gearHorn,
      fuelImbalance: ann(Math.abs(lbsL - lbsR) > 200),
      spoilers: ann(sbPos > 0.05),
    };
    annunciators.masterWarning = !!(this.overspeed || this.stickShaker || this.gearHorn || (powered && !el.genOnline[0] && !el.genOnline[1] && (E[0].running || E[1].running)));
    annunciators.masterCaution = !!(annunciators.gen1 || annunciators.gen2 || annunciators.hydPress || annunciators.oilPress ||
      annunciators.lowFuelL || annunciators.lowFuelR || annunciators.fuelImbalance || lowVolts);
    return {
      ias: this.iasInd, tas: air * KT, gs: Math.hypot(fm.vel[0], fm.vel[2]) * KT, mach: cond.mach,
      altitude: this.altInd, pressureAltitude: this.pressureAlt, trueAltitude: fm.pos[1] * FT,
      agl, vsi: this.vsi, vsiTrue: fm.vel[1] * 196.85,
      pitch: this.ai.p, bank: this.ai.b, truePitch: c.truePitch, trueBank: c.trueBank,
      heading: c.dgHeading, trueHeading: c.trueHdg, compass: this.compass, track,
      turnRate: this.turnRate, slip: this.slip, tcFlag: this.gyro < 0.6,
      alpha: ins.alpha, gload: ins.gload, stallWarning: powered && !!ins.stallWarning, oat: cond.oatC,
      stickShaker: this.stickShaker, overspeed: this.overspeed, gearHorn: this.gearHorn,
      flapOverspeed: !!this.flapOverspeed, gearOverspeed: !!this.gearOverspeed,
      // C172 engine-gauge slots, filled with sane jet equivalents
      rpm: ((n1[0] + n1[1]) / 2) * 27, map: isaPressureInHg(cond.altFt),
      fuelFlow: pw(ffGph), egt: pw(cToF(ittAvg)), cht: pw(oilTempF), oilTemp: pw(oilTempF),
      oilPress: numArray([pw(oilP[0]), pw(oilP[1])], pw(Math.min(oilP[0], oilP[1]))),
      fuelLeft: pw(lbsL / LB_PER_GAL), fuelRight: pw(lbsR / LB_PER_GAL), fuelPressure: pw(E[0].lit || E[1].lit ? 25 : 0),
      volts: el.busVolts, amps: el.batteryAmps, altAmps: el.genAmps[0] + el.genAmps[1], genAmps: [el.genAmps[0], el.genAmps[1]],
      genOnline: [el.genOnline[0], el.genOnline[1]], batterySOC: el.soc,
      suction: powered ? 5 : 0, gyroSpeed: this.gyro,
      engineRunning: E[0].running || E[1].running, starterEngaged: E[0].starter || E[1].starter,
      engineRough: false, mixturePhi: 1, engineDieReason: E[0].dieReason || E[1].dieReason,
      powered, avionicsPowered: !!this.avionicsPowered,
      raw: {
        fuelFlow: ffGph, egt: cToF(ittAvg), cht: oilTempF, oilTemp: oilTempF, oilPress: Math.min(oilP[0], oilP[1]),
        fuelLeft: lbsL / LB_PER_GAL, fuelRight: lbsR / LB_PER_GAL, fuelLeftLbs: lbsL, fuelRightLbs: lbsR,
      },
      // jet
      n1, n2, itt, fuelFlowPph: ffPph, oilTempC: oilC, fuelTotalLbs: lbsL + lbsR, fuelLeftLbs: lbsL, fuelRightLbs: lbsR,
      fuelTanks: { wingL: F.wing[0], wingR: F.wing[1], tipL: F.tip[0], tipR: F.tip[1], capacity: F.totalCap, sideCapacity: F.sideCap, wingCapacity: F.wingCap, tipCapacity: F.tipCap },
      fuelUsedLbs: F.used,
      thrust, thrustLbs: thrust.map((t) => t / 4.44822),
      engines,
      gear: { pos: (gp[0] + gp[1] + gp[2]) / 3, posEach: gp, handle: st.gear.handle, green, unsafe, horn: this.gearHorn, locked: this.gearLockT > 0 },
      speedbrake: sbPos, flapDeg: (fm.flap || 0) * flapMax,
      reheat: this.ab, reheatArmed: !!st.engine.reheat,
      reverse: (revPos[0] + revPos[1]) / 2, reverserPos: revPos, reverserDeployed: revPos[0] > 0.98 && revPos[1] > 0.98,
      hydPress: this.hyd, hydraulics: hydOk,
      vSpeeds: this.v,
      nav1: c.nav1, nav2: c.nav2, adf: c.adf, gps: c.gps,
      com1: { active: st.com1.active, standby: st.com1.standby, powered: !!this.avionicsPowered },
      com2: { active: st.com2.active, standby: st.com2.standby, powered: !!this.avionicsPowered },
      xpdr: {
        code: st.xpdr.code, mode: this.avionicsPowered ? st.xpdr.mode : 'OFF', ident: this.identTimer > 0,
        reply: !!this.avionicsPowered && (st.xpdr.mode === 'ON' || st.xpdr.mode === 'ALT') && Math.sin(this.t * 9) > 0.6,
        altitude: st.xpdr.mode === 'ALT' ? Math.round(this.pressureAlt / 100) * 100 : null,
      },
      ap: this.ap.annunciation(st, !!this.avionicsPowered),
      annunciators,
      markers: c.mk,
      clock: { running: st.clock.running, elapsed: this.clockElapsed },
      pitotIce: this.pitotIce,
    };
  }
}
