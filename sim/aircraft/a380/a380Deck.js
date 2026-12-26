// Airbus A380-800 flight deck systems + FlightGear A380-omega pick bindings (a380Cockpit.js).
// feed(): the FG A380-omega properties the deck's animations / pushbutton legends / FCU lamps read, fed from our sim
//   (JetSystems state + the A380 systems kept here). Writable entries let the FG <pick> bindings (property-toggle /
//   adjust / cycle) drive our systems directly; the A380 Nasal (ecam.sd.load, ecam.clear / recall, the guarded hyd
//   pump-disconnect and fuel-jettison pushbuttons, the FCU knob scripts) is interpreted by nasal() or replaced by own
//   behaviour per FCU object in _ctl().
// Four Trent 970s on JetSystems' two simulated sides (engines 1+2 / 3+4), as the 747 deck: each engine has its own
//   ENG MASTER (fuel + ignition) and spool fraction; the side's spool drives every running engine of that side, the
//   outputs hook rewrites fm.jetThrust / fm.n1 per engine after every systems step (an engine with its master OFF gives
//   no thrust). Airbus start: ENG START selector IGN / START, then ENG MASTER ON -> the FADEC opens the start valve
//   (needs bleed air: APU bleed, ground air or a running engine), fuel + ignition at ~22 % N2, starter cut-out ~50 %.
// Thrust levers (ganged): Airbus detents IDLE / CL / FLX-MCT / TOGA (+ reverse idle / max on the inboard engines).
//   A/THR (FCU pb) arms; it is ACTIVE with the levers in the CL detent or below (thrust up to the lever limit), the
//   levers in FLX-MCT / TOGA give manual thrust with A/THR armed (blue on the FMA), idle disconnects it in flight.
// Electrical: BAT 1 / 2 / ESS / APU, 4 EXT PWR (parked), 4 GEN (IDG), APU GEN A / B, bus tie, AC ESS FEED, galley /
//   commercial -> JetSystems battery, gen1 / gen2 (sides), extPower. Displays: on batteries alone only the
//   captain's PFD, the EWD and the ISIS stay lit (AC ESS); everything else needs AC.
// Hydraulics: green (engines 1 + 2, 2 EDPs each) and yellow (engines 3 + 4), 5000 psi; electric pumps keep the
//   ground functions (brakes, steering) with AC power.
// bind(): one hit zone per FG pick group + own zones for what FG left without picks (thrust levers, flap / speedbrake
//   / parking brake levers, ECAM SD screen, ISIS).
import { TFE731, n1ThrustFrac } from '../../systems/jet/turbofan.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const T = (v) => v === true || v === 'true' || v === 'eng' || +v > 0;
const wrap360 = (a) => ((Math.round(a) % 360) + 360) % 360;
const ON = (b) => (b ? 'ON' : 'OFF');
const side = (i) => (i < 2 ? 0 : 1);
// thrust lever detents (lever fraction): reverse max -0.25 .. reverse idle -0.05, IDLE 0, CL, FLX/MCT, TOGA
export const TLA = { REV: -0.25, REVIDLE: -0.06, IDLE: 0, CL: 0.7, FLX: 0.86, TOGA: 1 };
const DETENTS = [TLA.REV, TLA.REVIDLE, TLA.IDLE, TLA.CL, TLA.FLX, TLA.TOGA];
const AB = ['DISARM', 'BTV', 'LO', 'L2', 'L3', 'HI']; // autobrake setting 0..5 (+ RTO pushbutton)
const RANGES = [10, 20, 40, 80, 160, 320, 640];
const NDMODES = ['ILS', 'VOR', 'NAV', 'ARC', 'PLAN']; // FG airbus-display-mode
const SD = { engine: 'eng', apu: 'apu', bleed: 'bleed', cond: 'cond', cab_press: 'press', elec_ac: 'elec', elec_dc: 'elecdc', fuel: 'fuel', hyd: 'hyd', fctl: 'fctl', wheel: 'wheel', door: 'door' };
const SD_CYCLE = ['eng', 'apu', 'bleed', 'cond', 'press', 'elec', 'elecdc', 'fuel', 'hyd', 'fctl', 'wheel', 'door'];
const FUELP = ['l-outer-tk/pump', 'l-mid-tk/pump-fwd', 'l-mid-tk/pump-aft', 'l-inr-tk/pump-fwd', 'l-inr-tk/pump-aft', 'r-inr-tk/pump-fwd', 'r-inr-tk/pump-aft', 'r-mid-tk/pump-fwd', 'r-mid-tk/pump-aft', 'r-outer-tk/pump', 'trim-tk/pump-l', 'trim-tk/pump-r'];
const ELEC = ['batt_1', 'batt_2', 'ess_bat', 'apu_bat', 'external_1', 'external_2', 'external_3', 'external_4', 'engine_1', 'engine_2', 'engine_3', 'engine_4', 'apu_gen-a', 'apu_gen-b', 'bus_tie', 'ac_ess_feed', 'galley', 'commercial', 'pax_sys', 'elmu'];

export class A380Deck {
  constructor(cp) {
    this.cp = cp;
    this.sys = cp.sys;
    this.fm = cp.fm;
    this.sys.a380 = this;
    this.msg = '';
    this.reset(this.sys.mode || 'cold');
    this._hookOutputs();
  }

  // cold & dark, or (ready / air) everything set up and the four engines running
  reset(mode = 'cold') {
    const on = mode !== 'cold';
    this.mode = mode;
    this.eng = [0, 1, 2, 3].map(() => ({ f: on ? 1 : 0, run: on, starting: false, lead: false }));
    const el = {};
    for (const k of ELEC) el[k] = /^external|^apu_gen/.test(k) ? false : on || /bus_tie|ac_ess_feed|galley|commercial|pax_sys|elmu/.test(k);
    const fresh = {
      el, apuMaster: false, apuStartPb: false, apu: 0, apuStart: false,
      master: [on, on, on, on], start: [false, false, false, false], ign: 0, manStart: [false, false, false, false],
      fuelP: Object.fromEntries(FUELP.map((k) => [k, on])), feed: [on, on, on, on], xfeed: [false, false, false, false], xfr: { inr: false, mid: false, outer: false },
      jett: { arm: false, active: false, armProt: false, activeProt: false },
      hyd: [[on, on], [on, on], [on, on], [on, on]], hydDisc: [false, false, false, false], hydProt: [false, false, false, false],
      bleed: [true, true, true, true], apuBleed: on ? false : true, pack: [on, on], hotair: [true, true],
      engAI: [false, false, false, false], wingAI: false,
      lt: { strobe: on, beacon: on, nav: on, wing: false, land: false, logo: on, storm: false, rwy: false, nose: false, annlt: false, stbycompass: false },
      seatbelt: on, nosmoking: true, hudStow: true,
      fcu: { ap1: false, ap2: false, athr: false, fd: true, loc: false, appr: false, spdMach: false, trkFpa: false, altStep: 1000, spdMan: true, latMan: true, verMan: true },
      efis: [0, 1].map(() => ({ ls: false, vv: false, cstr: true, wpt: false, vord: false, ndb: false, arpt: true, taxi: false, wx: false, terr: false, traf: false, baroStd: false, hpa: false, lh: 0, rh: 0 })),
      abSet: 0, rto: false, tla: 0, irs: on ? [2, 2, 2] : [0, 0, 0], irsT: [0, 0, 0],
    };
    if (this.s) { for (const k of Object.keys(this.s)) delete this.s[k]; Object.assign(this.s, fresh); } else this.s = fresh;
    this.lev = null;
  }

  _set(p, v) { try { this.sys.set(p, v); } catch (e) { void e; } }
  _press(p) { try { this.sys.press(p); } catch (e) { void e; } }

  // ------------------------------------------------------------------------------------------- derived state
  extAvail() { const v = this.fm.vel || [0, 0, 0]; return !!this.fm.onGround && Math.hypot(v[0], v[2]) < 1; }
  bat() { const e = this.s.el; return e.batt_1 || e.batt_2 || e.ess_bat; }
  genOn(i) { return this.s.el[`engine_${i + 1}`] && this.eng[i].run && (this.sys.eng?.[side(i)]?.n2 || 0) > 50; }
  apuGen() { const s = this.s; return s.apu >= 1 && (s.el['apu_gen-a'] || s.el['apu_gen-b']); }
  extOn() { const e = this.s.el; return [1, 2, 3, 4].some((k) => e[`external_${k}`]); }
  acPower() { return this.apuGen() || this.extOn() || [0, 1, 2, 3].some((i) => this.genOn(i)); }
  running(i) { return !!this.eng[i].run; }
  n1(i) { const n = this.fm.n1; return Array.isArray(n) && n.length > 3 ? n[i] : (this.sys.eng?.[side(i)]?.n1 || 0) * this.eng[i].f; }
  n2(i) { return (this.sys.eng?.[side(i)]?.n2 || 0) * Math.min(1, this.eng[i].f); }
  egt(i) { const se = this.sys.eng?.[side(i)], oat = this.cp._r?.oat ?? 15; return se ? oat + ((se.itt || oat) - oat) * Math.min(1, this.eng[i].f) : oat; }
  ff(i) { const r = this.cp._r || {}; return ((r.fuelFlowPph?.[side(i)] || 0) / 2) * Math.min(1, this.eng[i].f); }
  oilP(i) { const r = this.cp._r || {}; return (r.engines?.[side(i)]?.oilPress || 0) * Math.min(1, this.eng[i].f); }
  lever() { return this.s.tla; }
  bleedAir() {
    const s = this.s;
    const apuAir = s.apu >= 1 && s.apuBleed;
    const engAir = [0, 1, 2, 3].some((i) => this.eng[i].run && s.bleed[i]);
    const ground = this.extAvail() && this.extOn(); // the ground cart comes with ground power
    const wind = !this.fm.onGround && (this.cp._r?.ias || 0) > 220;
    return apuAir || engAir || ground || wind;
  }
  duOn(n) {
    if (!this.cp._r?.powered) return false;
    if (this.acPower()) return true;
    return n === 'pfdL' || n === 'ewd' || n === 'isis';
  }
  // green (engines 1 + 2) / yellow (3 + 4) system pressure, psi
  hydPress() {
    const s = this.s, ac = this.acPower() && this.fm.onGround;
    const sys = (a, b) => ([a, b].some((i) => this.eng[i].run && !s.hydDisc[i] && (s.hyd[i][0] || s.hyd[i][1])) ? 5000 : ac ? 3000 : 0);
    return [sys(0, 1), sys(2, 3)];
  }
  // A/THR states for the FMA / FCU
  athrActive() { return this.cp.at.arm && this.cp.at.on; }
  thrLimit() { const t = this.s.tla; return t >= TLA.TOGA - 0.01 ? 'TOGA' : t >= TLA.FLX - 0.01 ? (this.fm.onGround ? 'FLX' : 'MCT') : t >= TLA.CL - 0.01 ? 'CL' : t > 0.02 ? 'MAN' : t < -0.01 ? 'REV' : 'IDLE'; }

  // ------------------------------------------------------------------------------------------- properties
  feed() {
    const cp = this.cp, P = cp.props, sys = this.sys, fm = this.fm;
    const S = () => sys.state, c = () => fm.controls, r = () => cp._r || {};
    const s = () => this.s;
    const pw = () => !!r().powered;
    const rw = (re, get, set) => P.addRW(re, get, set || null);
    const ix = (m, k = 1) => +(m[k] ?? 0);
    const flag = (obj, key) => [() => +!!obj()[key], (m, v) => { obj()[key] = T(v); }];
    // ---- electrical pushbuttons (legend = the contact state)
    rw('controls/electric/contact/([\\w-]+)', (m) => +!!s().el[m[1]], (m, v) => this.elec(m[1], T(v)));
    rw('systems/electric/outputs/[\\w-]+', () => (pw() ? 28 : 0));
    // ---- APU
    rw('controls/APU/master-switch', () => +s().apuMaster, (m, v) => this.apuMasterSw(T(v)));
    rw('controls/APU/start', () => +s().apuStartPb, (m, v) => this.apuStartSw(T(v)));
    rw('controls/APU/start-indicator', () => (s().apu >= 1 ? 2 : s().apuStart ? 1 : 0));
    // ---- engines
    rw('controls/engines/engine[n]/cutoff', (m) => +!s().master[ix(m)], (m, v) => this.masterSw(ix(m), !T(v)));
    rw('controls/engines/engine[n]/starter', (m) => +!!s().manStart[ix(m)], (m, v) => { s().manStart[ix(m)] = T(v); });
    rw('controls/engines/ign-start', () => s().ign, (m, v) => { s().ign = clamp(Math.round(+v), -1, 1); });
    rw('controls/engines/engine[n]/throttle', () => s().tla);
    rw('engines/engine[n]/n1', (m) => this.n1(ix(m)));
    rw('engines/engine[n]/n2', (m) => this.n2(ix(m)));
    // ---- fuel
    for (const k of FUELP) rw(`controls/fuel/${k.replace(/[[\]]/g, '\\$&')}`, () => +!!s().fuelP[k], (m, v) => { s().fuelP[k] = T(v); });
    rw('consumables/fuel/tank[n]/selected', (m) => +!!s().feed[ix(m)], (m, v) => { s().feed[ix(m)] = T(v); });
    rw('consumables/fuel/tank[n]/stby-selected', (m) => +!!s().feed[ix(m)]);
    rw('controls/fuel/crossfeed/pump-([1-4])', (m) => +!!s().xfeed[+m[1] - 1], (m, v) => { s().xfeed[+m[1] - 1] = T(v); this._set('fuel.crossfeed', s().xfeed.some(Boolean)); });
    rw('controls/fuel/xfr/(inr|mid|outer)-tks', (m) => +!!s().xfr[m[1]], (m, v) => { s().xfr[m[1]] = T(v); });
    rw('controls/fuel/jettison/(arm|active)', (m) => +!!s().jett[m[1]], (m, v) => { s().jett[m[1]] = T(v); });
    rw('controls/fuel/jettison/(arm|active)-prot', (m) => +!!s().jett[m[1] + 'Prot'], (m, v) => { s().jett[m[1] + 'Prot'] = T(v); });
    // ---- hydraulics (FG engine[0] is written controls/hydraulics/engine/...)
    rw('controls/hydraulics/engine(?:\\[(\\d)\\])?/pump-([ab])', (m) => +!!s().hyd[+(m[1] ?? 0)][m[2] === 'a' ? 0 : 1], (m, v) => { s().hyd[+(m[1] ?? 0)][m[2] === 'a' ? 0 : 1] = T(v); });
    rw('controls/hydraulics/engine(?:\\[(\\d)\\])?/pump-ab', (m) => +!!s().hydDisc[+(m[1] ?? 0)]);
    rw('controls/hydraulics/engine(?:\\[(\\d)\\])?/prot-ab', (m) => +!!s().hydProt[+(m[1] ?? 0)], (m, v) => { s().hydProt[+(m[1] ?? 0)] = T(v); });
    // ---- air
    rw('controls/pressurization/engine[n]/bleed-on', (m) => +!!s().bleed[ix(m)], (m, v) => { s().bleed[ix(m)] = T(v); });
    rw('controls/pressurization/apu/bleed-on', () => +!!s().apuBleed, (m, v) => { s().apuBleed = T(v); });
    rw('controls/pressurization/pack[n]/pack-on', (m) => +!!s().pack[ix(m)], (m, v) => { s().pack[ix(m)] = T(v); });
    rw('controls/pressurization/pack[n]/hotair-on', (m) => +!!s().hotair[ix(m)], (m, v) => { s().hotair[ix(m)] = T(v); });
    // ---- anti-ice
    rw('controls/anti-ice/engine[n]/inlet-heat', (m) => +!!s().engAI[ix(m)], (m, v) => { s().engAI[ix(m)] = T(v); });
    rw('controls/anti-ice/wing-heat', () => +!!s().wingAI, (m, v) => { s().wingAI = T(v); });
    // ---- lights / signs (exterior ones drive the sim lights)
    const lt = (k, simKey) => rw(`controls/lighting/${k.replace('[0]', '(?:\\[0\\])?')}`, () => +!!s().lt[simKey || k], (m, v) => { s().lt[simKey || k] = T(v); this._lights(); });
    lt('strobe'); lt('beacon'); lt('nav'); lt('wing-lights', 'wing'); lt('landing-lights[0]', 'land'); lt('logo'); lt('rwy'); lt('nose');
    lt('internal/storm', 'storm'); lt('internal/annlt', 'annlt'); lt('internal/stbycompass', 'stbycompass');
    rw('controls/signs/seatbelt', ...flag(s, 'seatbelt'));
    rw('controls/signs/no-smoking', ...flag(s, 'nosmoking'));
    rw('instrumentation/switches/seatbelt-sign', () => +!!s().seatbelt, () => {});
    rw('controls/hud/stow', ...flag(s, 'hudStow'));
    // ---- flight controls / gear / brakes
    rw('controls/flight/elevator', () => clamp(c().pitch ?? fm.surf?.elevator ?? 0, -1, 1));
    rw('controls/flight/aileron', () => clamp(c().roll ?? fm.surf?.aileron ?? 0, -1, 1));
    rw('controls/flight/rudder', () => clamp(fm.surf?.rudder ?? c().yaw ?? 0, -1, 1));
    rw('controls/flight/elevator-trim', () => clamp(c().trim ?? 0, -1, 1));
    rw('controls/flight/flaps', () => { const N = fm.spec.flapNotches; return cp.flapIdx() / Math.max(1, N.length - 1); });
    rw('controls/flight/spoilers', () => (cp.sbArmed && !(c().speedbrake > 0.01) ? 0.12 : clamp(c().speedbrake || 0, 0, 1)));
    rw('controls/gear/gear-down', () => +((c().gear ?? 1) >= 0.5));
    rw('controls/gear/brake-(left|right)', () => clamp(c().brake || 0, 0, 1));
    rw('controls/gear/brake-parking', () => +!!c().parkingBrake, (m, v) => { c().parkingBrake = T(v); });
    rw('fdm/jsbsim/gear/unit(?:\\[(\\d)\\])?/pos-norm', () => (pw() ? clamp(fm.gearPos ?? 1, 0, 1) : 0));
    rw('hydraulics/brakes/autobrake-setting', () => s().abSet, (m, v) => this.setAb(+v));
    rw('hydraulics/brakes/autobrake-rto', () => +!!s().rto, (m, v) => { s().rto = T(v); this.setAb(s().abSet); });
    rw('hydraulics/brakes/accumulator-pressure-psi', () => (this.hydPress()[1] > 1000 || this.bat() ? 3000 : 0));
    rw('hydraulics/brakes/pressure-(left|right)-psi', () => (c().parkingBrake ? 2000 : clamp(c().brake || 0, 0, 1) * 3000));
    // ---- FCU (legends / knobs / managed dots)
    const mcp = cp.mcp, F = () => s().fcu;
    rw('flight-management/control/fcu/ap1', () => +!!(F().ap1 && sys.ap.on));
    rw('flight-management/control/fcu/ap2', () => +!!(F().ap2 && sys.ap.on));
    rw('flight-management/control/fcu/a-thrust', () => +!!cp.at.arm);
    rw('flight-management/control/fcu/fd', () => +!!cp.fd[0]);
    rw('flight-management/control/fcu/nav1', () => +!!(sys.ap.armLat || sys.ap.lateral === 'NAV' || sys.ap.lateral === 'APR'));
    rw('flight-management/control/fcu/ils', () => +!!(sys.ap.armGs || sys.ap.vertical === 'GS'));
    rw('flight-management/control/fcu/alt', () => +!!(sys.ap.on && sys.ap.vertical === 'ALT'));
    rw('flight-management/fcu-values/spd-knob', () => mcp.spd);
    rw('flight-management/fcu-values/hdg', () => mcp.hdg);
    rw('flight-management/fcu-values/alt', () => mcp.alt / 100);
    rw('flight-management/fcu-values/vs-knob', () => mcp.vs / 100);
    rw('flight-management/control/alt-sel-mode', () => F().altStep, (m, v) => { F().altStep = +v === 100 ? 100 : 1000; });
    rw('flight-management/control/spd-ctrl', () => (F().spdMan ? 'man-set' : 'fmgs'));
    rw('flight-management/control/lat-ctrl', () => (F().latMan ? 'man-set' : 'fmgs'));
    rw('flight-management/control/ver-ctrl', () => (F().verMan ? 'man-set' : 'fmgs'));
    rw('flight-management/control/spd-mode', () => (mcp.mach ? 'mach' : 'ias'));
    rw('flight-management/control/ver-sub', () => (F().trkFpa ? 'fpa' : 'vs'));
    rw('flight-management/fcu/level_ch', () => +!!cp.flch);
    // ---- EFIS control panels
    const E = (m) => s().efis[m[1] ? 1 : 0];
    rw('instrumentation/efis(?:\\[(1)\\])?/inputs/(ls|vv|cstr|wpt|vord|ndb|arpt|taxi|wx|terr|traf)', (m) => +!!E(m)[m[2]], (m, v) => { E(m)[m[2]] = T(v); });
    rw('instrumentation/efis(?:\\[(1)\\])?/inputs/(lh|rh)-vor-adf', (m) => E(m)[m[2]], (m, v) => { E(m)[m[2]] = clamp(Math.round(+v), -1, 1); });
    rw('instrumentation/efis(?:\\[(1)\\])?/inputs/range-nm', (m) => cp.ndRange[m[1] ? 1 : 0] ?? 40, (m, v) => { cp.ndRange[m[1] ? 1 : 0] = clamp(+v, 10, 640); });
    rw('instrumentation/efis(?:\\[(1)\\])?/mfd/airbus-display-mode', (m) => NDMODES[(cp.ndMode ??= [2, 2])[m[1] ? 1 : 0]] ?? 'NAV');
    rw('instrumentation/efis(?:\\[(1)\\])?/baro-mode', (m) => +!!E(m).hpa, (m, v) => { E(m).hpa = T(v); });
    rw('instrumentation/efis(?:\\[(1)\\])?/baro-std-mode', (m) => +!!E(m).baroStd, (m, v) => { E(m).baroStd = T(v); });
    rw('instrumentation/efis(?:\\[(1)\\])?/inhg-previous', () => S().altimeter?.baro ?? 29.92, () => {});
    rw('instrumentation/altimeter/setting-inhg', () => S().altimeter?.baro ?? 29.92, (m, v) => this._set('altimeter.baro', clamp(+v, 27.5, 31.5)));
    rw('instrumentation/altimeter/setting-hpa', () => (S().altimeter?.baro ?? 29.92) * 33.8639, (m, v) => this._set('altimeter.baro', clamp(+v / 33.8639, 27.5, 31.5)));
    rw('instrumentation/airspeed-indicator/indicated-speed-kt', () => (pw() ? r().ias || 0 : 0));
    rw('instrumentation/altimeter/indicated-altitude-ft', () => r().altitude || 0);
    rw('sim/model/lights/panel', () => cp.panelLight ?? 0);
    for (const p of ['controls/gear/brake-parking', 'controls/flight/flaps', 'controls/flight/spoilers', 'controls/gear/gear-down', 'controls/engines/engine[0]/throttle', 'controls/engines/engine[1]/throttle', 'controls/engines/engine[2]/throttle',
      'controls/engines/engine[3]/throttle', 'controls/flight/elevator', 'controls/flight/aileron', 'controls/flight/rudder', 'controls/gear/brake-left', 'controls/gear/brake-right', 'flight-management/fcu-values/spd-knob',
      'flight-management/fcu-values/hdg', 'flight-management/fcu-values/alt', 'flight-management/fcu-values/vs-knob', 'hydraulics/brakes/accumulator-pressure-psi', 'hydraulics/brakes/pressure-left-psi', 'hydraulics/brakes/pressure-right-psi',
      'controls/APU/start-indicator', 'hydraulics/brakes/autobrake-setting']) P.markLive(p);
  }

  _lights() {
    const L = this.s.lt;
    this._set('lights.strobe', L.strobe); this._set('lights.beacon', L.beacon); this._set('lights.nav', L.nav);
    this._set('lights.landing', L.land); this._set('lights.taxi', L.nose || L.rwy);
  }

  // ------------------------------------------------------------------------------------------- systems
  elec(k, v) {
    const s = this.s;
    if (/^external_/.test(k) && v && !this.extAvail()) { this.msg = 'EXT PWR: yer gücü yok (yalnız park halinde)'; return; }
    if (/^apu_gen/.test(k) && v && s.apu < 1) { s.el[k] = true; this.msg = 'APU GEN: APU çalışınca bağlanır'; return; }
    s.el[k] = v;
  }
  apuMasterSw(v) {
    const s = this.s;
    if (v && !this.bat()) { this.msg = 'APU MASTER: önce BAT 1 / BAT 2'; }
    s.apuMaster = v;
    if (!v) { s.apuStart = false; s.apuStartPb = false; }
    this.cp.sdPage = 'apu';
  }
  apuStartSw(v) {
    const s = this.s;
    s.apuStartPb = v;
    if (!v) return;
    if (!s.apuMaster) { this.msg = 'APU START: önce APU MASTER SW'; s.apuStartPb = false; return; }
    if (!this.bat()) { this.msg = 'APU START: batarya yok'; s.apuStartPb = false; return; }
    if (s.apu < 1) s.apuStart = true;
  }
  masterSw(i, on) {
    const s = this.s, e = this.eng[i];
    s.master[i] = on;
    if (!on) { s.start[i] = false; e.starting = e.run ? false : false; return; }
    if (e.run) return;
    if (s.ign === 1 || s.manStart[i]) this.startEngine(i);
    else this.msg = `ENG ${i + 1} MASTER ON: önce ENG START seçici IGN / START`;
  }
  // FADEC auto start: start valve (bleed air), the first engine of a side spins the simulated spool
  startEngine(i) {
    const s = this.s, e = this.eng[i], k = side(i), se = this.sys.eng?.[k];
    if (e.run) return;
    if (!this.bleedAir()) { this.msg = `ENG ${i + 1} START: bleed havası yok (APU + APU BLEED, yer arabası ya da çalışan motor)`; s.master[i] = false; return; }
    s.start[i] = true;
    e.starting = true;
    e.lead = false;
    if (se && !se.running && !se.starter && (se.n2 || 0) < 20) {
      this._press(`engine${k + 1}.start`);
      if (!se.starter) { this.msg = `ENG ${i + 1} START: marş için güç yok`; s.start[i] = false; e.starting = false; return; }
      e.lead = true;
    }
    this.cp.sdPage = 'eng';
  }

  // thrust levers (ganged, Airbus detents): v lever fraction -0.25 .. 1; snaps into a detent within 0.03
  setTla(v, snap = true) {
    let t = clamp(v, TLA.REV, TLA.TOGA);
    if (snap) for (const d of DETENTS) if (Math.abs(t - d) < 0.03) t = d;
    const s = this.s, prevRev = s.tla < -0.01;
    s.tla = t;
    const rev = t < -0.01;
    if (rev !== prevRev) {
      if (rev && !this.fm.onGround) { s.tla = TLA.IDLE; this.msg = 'Reverse: yalnız yerde'; return; }
      this._set('engine.reverse', rev ? 1 : 0);
    }
  }
  stepTla(d) {
    const s = this.s, i = DETENTS.findIndex((x) => Math.abs(x - s.tla) < 1e-3);
    if (i >= 0) this.setTla(DETENTS[clamp(i + d, 0, DETENTS.length - 1)]);
    else this.setTla(d > 0 ? DETENTS.find((x) => x > s.tla) ?? TLA.TOGA : [...DETENTS].reverse().find((x) => x < s.tla) ?? TLA.REV);
  }
  // thrust command (0..1) from the levers + A/THR (called after the A/T law wrote fm.controls.throttle)
  thrust() {
    const cp = this.cp, s = this.s, c = this.fm.controls, at = cp.at;
    const tla = s.tla, fwd = Math.max(0, tla);
    let out;
    if (tla < -0.01) out = clamp((-tla - 0.06) / 0.19, 0, 1); // reverse: idle .. max reverse power
    else if (at.arm && at.on && tla > 0.02 && tla <= TLA.CL + 0.005) out = Math.min(c.throttle ?? 0, fwd); // A/THR active: up to the lever
    else out = fwd;
    return out;
  }

  // per-engine thrust / N1 after every systems step (engines with the master OFF give nothing)
  _hookOutputs() {
    const sys = this.sys, deck = this;
    if (!sys || sys._a380Hook) return;
    sys._a380Hook = true;
    const orig = sys._writeOutputs.bind(sys);
    sys._writeOutputs = function () {
      orig();
      const fm = this.fm, thr = fm.jetThrust;
      if (!Array.isArray(thr) || thr.length < 4) return;
      const n1 = [];
      for (let k = 0; k < 4; k++) {
        const e = deck.eng[k], se = this.eng[side(k)];
        let t = fm.crashed ? 0 : se.thrust * e.f;
        if (t < 0 && fm.spec?.engines?.[k]?.noReverse) t = 0; // outboard engines: no reversers
        thr[k] = t;
        n1.push(se.n1 * e.f);
      }
      const avg = n1.reduce((a, b) => a + b, 0) / 4;
      Object.defineProperty(n1, 'valueOf', { value: () => avg, enumerable: false });
      fm.n1 = n1;
      void TFE731; void n1ThrustFrac;
    };
  }

  setAb(v) {
    const s = this.s, cp = this.cp;
    s.abSet = clamp(Math.round(v), 0, 5);
    cp.autobrake = s.rto ? -1 : s.abSet <= 1 ? 0 : Math.min(4, s.abSet - 1);
  }
  abName() { return this.s.rto ? 'RTO' : AB[this.s.abSet]; }

  // FCU
  ap(k, on) {
    const F = this.s.fcu, ap = this.sys.ap;
    F[k] = on;
    if (on) { if (!ap.on) this._press('ap.AP'); }
    else if (!F.ap1 && !F.ap2 && ap.on) this._press('ap.DISC');
  }
  athrPb() {
    const cp = this.cp;
    if (cp.at.arm) { cp.at.arm = false; cp.at.on = false; this.s.fcu.athr = false; }
    else { cp.at.arm = true; this.s.fcu.athr = true; }
  }
  // HDG knob: pull = selected heading, push = managed (NAV: direct to the destination)
  hdgPull() { const cp = this.cp, ap = this.sys.ap; this.s.fcu.latMan = true; cp.lnav = false; if (!ap.on && !cp.fd[0]) return; if (!ap.on) this.ap('ap1', true); if (ap.lateral !== 'HDG') this._press('ap.HDG'); }
  hdgPush() { const cp = this.cp; this.s.fcu.latMan = false; this.ensureDest(); if (!this.sys.ap.on) this.ap('ap1', true); cp._lnav(); }
  // ALT knob: pull = OPEN CLB / DES (speed on pitch), push = managed (same law here: climb / descent to the FCU altitude)
  altPull() { const cp = this.cp; this.s.fcu.verMan = true; if (!this.sys.ap.on) this.ap('ap1', true); cp._flch(); }
  altPush() { this.s.fcu.verMan = false; this.altPull(); this.s.fcu.verMan = false; }
  vsPull() { const cp = this.cp; if (!this.sys.ap.on) this.ap('ap1', true); cp._vsMode(); }
  vsPush() { const cp = this.cp, ap = this.sys.ap; if (!ap.on) this.ap('ap1', true); cp.flch = false; cp.vsMode = true; cp.mcp.vs = 0; this._set('ap.vsTarget', 0); } // level off
  spdPull() { this.s.fcu.spdMan = true; if (this.cp.at.arm) { this.cp.at.mode = 'SPD'; } }
  spdPush() { this.s.fcu.spdMan = false; const v = this.fm.spec.vSpeeds || {}; const alt = this.cp._r?.altitude || 0; this.cp.mcp.spd = alt < 10000 ? 250 : clamp(this.cp.mcp.spd, 250, 320); void v; }
  locPb() { const cp = this.cp, ap = this.sys.ap; cp.lnav = false; if (!ap.on) this.ap('ap1', true); if (ap.armLat || ap.lateral === 'NAV' || ap.lateral === 'APR') this._press('ap.HDG'); else this._press('ap.NAV'); }
  apprPb() { const cp = this.cp, ap = this.sys.ap; cp.lnav = false; if (!ap.on) this.ap('ap1', true); this._press('ap.APR'); }

  // LNAV (NAV) target: the nearest airport more than 20 km away; MFD F-PLN cycles it
  ensureDest(next = false) {
    const cp = this.cp, P = this.fm.pos, aps = cp.world?.airports || [];
    if (!aps.length) return null;
    const far = aps.filter((a) => Math.hypot(a.x - P[0], a.z - P[2]) > 20000).sort((a, b) => Math.hypot(a.x - P[0], a.z - P[2]) - Math.hypot(b.x - P[0], b.z - P[2]));
    if (!far.length) return null;
    if (!cp.dest || next) { const i = next && cp.dest ? (far.indexOf(cp.dest) + 1) % far.length : 0; cp.dest = far[i]; }
    return cp.dest;
  }

  // Airbus FMA: [A/THR, vertical, lateral, approach, status]
  fma() {
    const cp = this.cp, ap = this.sys.ap, at = cp.at, r = cp._r || {}, F = this.s.fcu;
    const lim = this.thrLimit(), gnd = this.fm.onGround;
    let thr = '', thrArm = false;
    if (at.arm && (lim === 'TOGA' || lim === 'FLX' || lim === 'MCT')) { thr = `MAN ${lim}`; thrArm = true; }
    else if (at.arm && at.on) thr = at.mode === 'N1' ? (cp.mcp.alt > (r.altitude || 0) ? 'THR CLB' : 'THR IDLE') : cp.mcp.mach ? 'MACH' : 'SPEED';
    else if (at.arm && lim === 'IDLE' && !gnd) thr = 'THR LK';
    let ver = '', lat = '', verArm = '', latArm = '';
    if (ap.on || cp.fd[0]) {
      if (gnd && lim !== 'IDLE' && lim !== 'MAN') { ver = 'SRS'; lat = 'RWY'; }
      else if (!ap.on) { ver = ''; lat = ''; }
      else {
        ver = ap.vertical === 'GS' ? 'G/S' : ap.vertical === 'ALT' ? (Math.abs((r.altitude || 0) - cp.mcp.alt) < 60 ? 'ALT' : 'ALT*') : cp.flch ? `${F.verMan ? 'OP ' : ''}${cp.mcp.alt > (r.altitude || 0) ? 'CLB' : 'DES'}` : `V/S ${cp.mcp.vs >= 0 ? '+' : ''}${cp.mcp.vs}`;
        lat = cp.lnav ? 'NAV' : ap.lateral === 'APR' || ap.lateral === 'NAV' ? 'LOC' : ap.lateral === 'HDG' ? 'HDG' : '';
      }
      if (ap.armGs) verArm = 'G/S';
      else if (ap.on && ap.armAlt && ap.vertical !== 'ALT') verArm = 'ALT';
      if (ap.armLat) latArm = 'LOC';
    }
    const appr = ap.vertical === 'GS' && (ap.lateral === 'APR' || ap.lateral === 'NAV') ? (F.ap1 && F.ap2 ? 'CAT 3 DUAL' : 'CAT 1') : '';
    const st = [ap.on ? (F.ap1 && F.ap2 ? 'AP1+2' : F.ap2 ? 'AP2' : 'AP1') : '', cp.fd[0] || cp.fd[1] ? '1 FD 2' : '', at.arm ? 'A/THR' : ''];
    return { thr, thrArm, ver, verArm, lat, latArm, appr, st, athrActive: at.arm && at.on && !thrArm };
  }

  // ECAM memo / alerts: [text, 'w' warning (red) | 'c' caution (amber) | 'a' memo (green) | 'b' blue]
  cas(r) {
    const s = this.s, st = this.sys.state, fm = this.fm, c = fm.controls, out = [];
    const gnd = fm.onGround, lim = this.thrLimit();
    const anyRun = this.eng.some((e) => e.run);
    if (gnd && (lim === 'FLX' || lim === 'TOGA')) {
      const fn = fm.spec.flapNotches, fi = c.flaps || 0;
      if (fi < fn[1] - 0.005 || fi > fn[3] + 0.01) out.push(['CONFIG FLAPS NOT IN T.O CONFIG', 'w']);
      if (c.parkingBrake) out.push(['CONFIG PARK BRK ON', 'w']);
      if ((c.speedbrake || 0) > 0.05) out.push(['CONFIG SPD BRK NOT RETRACTED', 'w']);
    }
    if (!gnd && (r.agl ?? 9999) < 750 && (fm.gearPos ?? 1) < 0.9 && s.tla < 0.1) out.push(['L/G GEAR NOT DOWN', 'w']);
    if (r.stall || r.stickShaker) out.push(['STALL', 'w']);
    for (let i = 0; i < 4; i++) if (!this.eng[i].run && !this.eng[i].starting && !gnd) out.push([`ENG ${i + 1} SHUT DOWN`, 'c']);
    if (this.bat() && anyRun) for (let i = 0; i < 4; i++) if (!this.genOn(i) && this.eng[i].run) out.push([`ELEC GEN ${i + 1} OFF`, 'c']);
    if (anyRun) for (let i = 0; i < 4; i++) if (this.eng[i].run && !s.feed[i]) out.push([`FUEL FEED TK ${i + 1} PUMPS OFF`, 'c']);
    const hp = this.hydPress();
    if (anyRun && hp[0] < 3000) out.push(['HYD G SYS LO PR', 'c']);
    if (anyRun && hp[1] < 3000) out.push(['HYD Y SYS LO PR', 'c']);
    if ((r.fuelTotalLbs || 0) * 0.4536 < 15000) out.push(['FUEL LO LEVEL', 'c']);
    if (this.cp.at.arm === false && this._atWas && !gnd) out.push(['AUTO FLT A/THR OFF', 'c']);
    // memos (green)
    if (gnd && anyRun && !fm.controls.parkingBrake && (r.ias || 0) < 40) {
      out.push([`T.O AUTO BRK ${s.rto ? 'RTO' : AB[s.abSet]}`, s.rto || s.abSet > 1 ? 'a' : 'b']);
      out.push([`SIGNS ${s.seatbelt ? 'ON' : 'OFF'}`, s.seatbelt ? 'a' : 'b']);
      out.push([`SPLRS ${this.cp.sbArmed ? 'ARM' : 'NOT ARMED'}`, this.cp.sbArmed ? 'a' : 'b']);
      out.push([`FLAPS ${fm.spec.flapNames[this.cp.flapIdx()]}`, this.cp.flapIdx() >= 2 && this.cp.flapIdx() <= 3 ? 'a' : 'b']);
    }
    if (c.parkingBrake) out.push(['PARK BRK', 'a']);
    if (s.apu >= 1) out.push(['APU AVAIL', 'a']);
    else if (s.apuStart) out.push(['APU START', 'a']);
    if (s.apu >= 1 && s.apuBleed) out.push(['APU BLEED', 'a']);
    if (this.extOn()) out.push(['EXT PWR', 'a']);
    if (s.seatbelt && !gnd) out.push(['SEAT BELTS', 'a']);
    if (s.ign === 1) out.push(['ENG START SEL IGN', 'a']);
    if (this.cp.sbArmed && !gnd) out.push(['GND SPLRS ARMED', 'a']);
    if (s.engAI.some(Boolean)) out.push(['ENG A.ICE', 'a']);
    if (s.wingAI) out.push(['WING A.ICE', 'a']);
    if (s.lt.strobe === false && !gnd) out.push(['STROBE LT OFF', 'a']);
    if (s.abSet > 1 && !gnd) out.push([`AUTO BRK ${AB[s.abSet]}`, 'a']);
    return out;
  }

  update(dt, r) {
    const s = this.s, st = this.sys.state, sys = this.sys, fm = this.fm, c = fm.controls;
    if (!st) return;
    if (st !== this._st) { // systems reset (new flight): re-seed the deck
      this.reset(sys.mode || (sys.eng?.[0]?.running ? 'ready' : 'cold'));
      this.cp.props.vals?.clear?.();
      this._st = st;
      this.setAb(0);
      this.s.tla = clamp(c.throttle ?? 0, 0, 1);
      this._lastOut = c.throttle ?? 0;
      if (this.mode !== 'cold') { this.cp.at.arm = true; this.s.fcu.athr = true; }
      this._lights();
    }
    // thrust levers moved outside the deck (keys, gamepad, menus): the levers follow (snapping to the detents)
    const thr = c.throttle ?? 0;
    if (this._lastOut != null && Math.abs(thr - this._lastOut) > 1e-3 && !this._atWrote) this.setTla(thr, false);
    if ((st.engine?.reverse || 0) > 0.5 && s.tla > -0.01) s.tla = TLA.REVIDLE - 0.06 * (st.engine.reverse - 0.5);
    else if ((st.engine?.reverse || 0) < 0.5 && s.tla < -0.01) s.tla = TLA.IDLE;
    this._atWrote = false;
    if (!(dt > 0)) return;
    // ---- electrical: batteries + AC sources -> the sim bus; IDGs -> the sides' generators
    if (!this.extAvail()) for (let k = 1; k <= 4; k++) s.el[`external_${k}`] = false;
    st.electrical.battery = this.bat();
    st.electrical.gen1 = this.genOn(0) || this.genOn(1);
    st.electrical.gen2 = this.genOn(2) || this.genOn(3);
    st.electrical.avionics = this.bat() || this.acPower();
    // APU: START -> ~60 s, runs while MASTER SW is on (batteries)
    if (!s.apuMaster || !this.bat()) { s.apuStart = false; s.apu = approach(s.apu, 0, dt / 20); }
    else if (s.apuStart || s.apu > 0) { s.apu = approach(s.apu, 1, dt / 60); if (s.apu >= 1) { s.apuStart = false; s.apuStartPb = false; } }
    sys.extPower = this.apuGen() || this.extOn();
    // ---- engines: MASTER -> the side's fuel, FADEC start sequence, per-engine spool fraction
    for (let k = 0; k < 2; k++) {
      const a = this.eng[2 * k], b = this.eng[2 * k + 1], se = sys.eng[k], es = st[`engine${k + 1}`];
      es.fuel = (s.master[2 * k] && (a.run || a.starting)) || (s.master[2 * k + 1] && (b.run || b.starting));
      es.ign = (s.ign === 1 && (a.starting || b.starting)) || s.engAI[2 * k] || s.engAI[2 * k + 1] ? true : !!(a.starting || b.starting);
      if (se.starter && !a.starting && !b.starting && !a.run && !b.run) { a.starting = b.starting = true; a.lead = b.lead = true; s.master[2 * k] = s.master[2 * k + 1] = true; } // started elsewhere (keys)
      for (const [j, e] of [[2 * k, a], [2 * k + 1, b]]) {
        if (e.lead && e.starting && se.starter) e.f = 1; // cranking on the side's starter
        else if (e.starting && s.master[j] && !e.run && se.n2 > 30 && !se.lit) e.f = approach(e.f, 0.42, dt / 14);
        else if (s.master[j] && se.lit && (e.starting || e.run)) e.f = e.lead && se.n2 < 50 ? 1 : approach(e.f, 1, dt / 25);
        else e.f = approach(e.f, 0, dt / (s.master[j] ? 30 : 12));
        if (e.f > 0.97 && se.running) { e.run = true; e.starting = false; }
        if (e.f < 0.5 || !se.running) e.run = e.f > 0.97 && se.running;
        if (s.start[j] && ((e.run && se.n2 > 50) || (e.lead && !se.starter && !se.lit))) { s.start[j] = false; if (!e.run) e.starting = false; }
        if (!s.master[j] && !e.run) { e.starting = false; s.start[j] = false; }
        if (!se.starter && se.n2 > 50) e.lead = false;
      }
    }
    // ---- hydraulics: electric pumps -> the sim's auxiliary pump (ground, AC)
    const aux = this.acPower() && fm.onGround && !this.eng.some((e) => e.run);
    if (!!st.hydraulics?.auxPump !== aux) this._set('hydraulics.auxPump', aux);
    const ph = !!r.powered && this.eng.some((e) => e.run);
    if (!!st.pitotHeat !== ph) this._set('pitotHeat', ph);
    // ADIRS align ~30 s after power
    for (let i = 0; i < 3; i++) if (s.irs[i] < 2 && this.bat()) { s.irsT[i] += dt; if (s.irsT[i] > 30) s.irs[i] = 2; else s.irs[i] = 1; }
    // A/THR: armed with the FCU pb; active with the levers at / below CL, armed (manual thrust) above; idle disconnects in flight
    const at = this.cp.at, lim = this.thrLimit();
    if (at.arm) {
      if (lim === 'TOGA' || lim === 'FLX' || lim === 'MCT') at.on = false;
      else if (lim === 'CL' || lim === 'MAN') { if (!at.on && !fm.onGround) { at.on = true; at.mode = this.cp.flch && this.cp.mcp.alt > (r.altitude || 0) ? 'N1' : 'SPD'; } }
      else if (lim === 'IDLE' && !fm.onGround && at.on && this._lastLim !== 'IDLE') { at.on = false; }
    }
    this._lastLim = lim;
    this._atWas = at.arm || (this._atWas && !fm.onGround);
    if (this.cp.ac) this.cp.ac.logoOn = s.lt.logo && !!r.powered;
  }

  // final thrust command after the A/T law (a380Cockpit.update)
  post() {
    const out = this.thrust();
    const c = this.fm.controls;
    if (Math.abs((c.throttle ?? 0) - out) > 1e-4) this._set('engine.throttle', out);
    this._lastOut = out;
    this._atWrote = false;
  }

  // ------------------------------------------------------------------------------------------- FG Nasal
  nasal(script, dir = 1) {
    const cp = this.cp, s = this.s;
    let m;
    if ((m = /ecam\.sd\.load\("(\w+)"\)/.exec(script))) { cp.sdPage = SD[m[1]] || 'eng'; return; }
    if (/ecam\.sd\.showDlg|ecam\.recall/.test(script)) { cp.sdPage = SD_CYCLE[(SD_CYCLE.indexOf(cp.sdPage) + 1) % SD_CYCLE.length]; return; }
    if (/ecam\.clear\(\)/.test(script)) { cp.ewdClear = (cp.ewdClear || 0) + 1; return; }
    if (/ecam\.rcl_last/.test(script)) { cp.ewdClear = 0; return; }
    if (/ecam\.alerts\.scroll_(up|down)/.test(script)) return;
    if (/ecam\.alerts\.check_item|CHECKLIST/.test(script)) { cp.mfdPage = cp.mfdPage === 'chkl' ? 'fpln' : 'chkl'; return; }
    if ((m = /var engine = (\d);[^]*prot-ab/.exec(script))) { const i = +m[1]; if (s.hydProt[i]) s.hydDisc[i] = !s.hydDisc[i]; else this.msg = `ENG ${i + 1} PUMP DISC: önce kapağı aç`; return; }
    if ((m = /jettison\/(arm|active)-prot/.exec(script)) && /var prot_open/.test(script)) { const k = m[1]; if (s.jett[k + 'Prot']) s.jett[k] = !s.jett[k]; else this.msg = `FUEL JETTISON ${k.toUpperCase()}: önce kapağı aç`; return; }
    if (/settimer/.test(script)) return; // guard covers closing themselves after 3 s (kept open here)
    if (/nd\.(showNd|fo_vsd|capt_vsd)|ecam\.ewd\.showDlg/.test(script)) return; // FG popup displays
    void dir;
  }

  efis(fn, v, sideIx = 0) {
    const cp = this.cp;
    if (fn === 'range') { const i = RANGES.indexOf(cp.ndRange[sideIx]); cp.ndRange[sideIx] = RANGES[clamp((i < 0 ? 2 : i) + (v > 0 ? 1 : -1), 0, RANGES.length - 1)]; }
    else if (fn === 'mode') { (cp.ndMode ??= [2, 2])[sideIx] = clamp(cp.ndMode[sideIx] + (v > 0 ? 1 : -1), 0, 4); }
  }

  // ------------------------------------------------------------------------------------------- hit zones
  bind() {
    const THREE = this.cp.THREE; // (no three.js import: the systems part runs headless in _shots/a380pit/coldstart.mjs)
    const cp = this.cp, P = cp.props, sys = this.sys, s = this.s, c = this.fm.controls;
    const box = (inst, obj) => {
      const b = new THREE.Box3();
      for (const n of cp.fgNodes) {
        const u = n.userData;
        if ((inst && u.inst !== inst) || (obj instanceof RegExp ? !obj.test(u.obj) : u.obj !== obj)) continue;
        const bb = cp.fgBoxes.get(n);
        if (bb) b.union(bb);
      }
      return b.isEmpty() ? null : b;
    };
    for (const n of cp.fgNodes) for (const a of n.userData.fg || []) {
      if (/^(pick|knob|slider)$/.test(a.t)) for (const act of a.act || []) for (const b of act.b || []) if (b.p) P.markLive(b.p);
    }
    // ---- FG picks grouped by (instance, actions)
    const groups = new Map();
    for (const n of cp.fgNodes) {
      const picks = (n.userData.fg || []).filter((a) => /^(pick|knob|slider)$/.test(a.t));
      if (!picks.length) continue;
      const acts = picks.flatMap((a) => a.act || []);
      const key = n.userData.inst + '|' + n.userData.obj.replace(/\.\d+$/, '') + '|' + JSON.stringify(acts);
      let G = groups.get(key);
      if (!G) groups.set(key, (G = { inst: n.userData.inst, obj: n.userData.obj, nodes: [], acts }));
      G.nodes.push(n);
    }
    let nZones = 0;
    for (const G of groups.values()) {
      // same pick on two separate places (both ECAM CLR keys, both baro knobs): one zone each
      const parts = [];
      for (const n of G.nodes) {
        const bb = cp.fgBoxes.get(n);
        if (!bb) continue;
        const near = parts.find((p) => p.distanceToPoint(bb.getCenter(new THREE.Vector3())) < 0.05);
        if (near) near.union(bb); else parts.push(bb.clone());
      }
      for (const [k, b] of parts.entries()) {
        if (b.getSize(new THREE.Vector3()).length() > 0.6) continue;
        const ctl = this._ctl(G, k, b);
        if (!ctl) continue;
        cp._hitBox(b, ctl, { pad: 0.003 });
        nZones++;
      }
    }
    // ---- own zones: levers without FG picks
    const own = (inst, obj, ctl, opts) => { const b = box(inst, obj); if (b) { cp._hitBox(b, ctl, opts); nZones++; } };
    own('pedestal', /^throttle_[1-4]$/, {
      label: () => `Thrust levers: ${this.thrLimit()}${this.thrLimit() === 'MAN' ? ` %${Math.round(s.tla * 100)}` : ''} (A/THR ${this.athrActive() ? 'ACTIVE' : this.cp.at.arm ? 'ARMED' : 'OFF'}) — tık: sonraki kademe · Shift+tık: geri · tekerlek / sürükle`,
      guide: ['Thrust levers', 'TOGA', 'Thrust CL'], cursor: 'ns-resize',
      click: (p, e = {}) => { this.stepTla(e.shiftKey ? -1 : 1); cp._click(); },
      wheel: (d) => { this.setTla(s.tla + d * 0.04); },
      drag: (dy) => this.setTla(s.tla - dy * 0.004),
    });
    own('pedestal', 'flapselector', {
      label: () => `Flap kolu: ${this.fm.spec.flapNames[cp.flapIdx()]} — tık: aşağı · Shift+tık: yukarı`, guide: 'Flaps', cursor: 'ns-resize',
      click: (p, e = {}) => { this.flaps(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => this.flaps(d > 0 ? -1 : 1),
    });
    own('pedestal', 'speed_brake', {
      label: () => `Speedbrake kolu: ${cp.sbArmed && !(c.speedbrake > 0.01) ? 'ARMED' : (c.speedbrake || 0) > 0.01 ? `%${Math.round(c.speedbrake * 100)}` : 'RET'} — tık: ARM / ½ / FULL · Shift+tık: geri`, guide: 'Speedbrake', cursor: 'ns-resize',
      click: (p, e = {}) => { this.speedbrake(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => this.speedbrake(d > 0 ? -1 : 1),
    });
    own('pedestal', 'brake_selector', { label: () => `Park freni: ${c.parkingBrake ? 'ON' : 'OFF'}`, guide: 'Parking brake', click: () => { c.parkingBrake = !c.parkingBrake; cp._click(); } });
    // transponder on the F/O's RMP (the FG radio panels carry no picks): mode OFF / STBY / ON / ALT (TA/RA)
    const XM = ['OFF', 'SBY', 'ON', 'ALT'];
    const xm = (d) => this._set('xpdr.mode', XM[clamp(XM.indexOf(sys.state.xpdr?.mode ?? 'SBY') + d, 0, 3)]);
    cp._hitBox(new THREE.Box3(cp.at3(0.11, -2.435, -19.9), cp.at3(0.22, -2.40, -19.74)), {
      label: () => `XPDR / TCAS: ${({ OFF: 'OFF', SBY: 'STBY', ON: 'XPDR', ALT: 'TA/RA' })[sys.state.xpdr?.mode] ?? '?'} · ${sys.state.xpdr?.code ?? ''} (tık: sonraki · Shift: geri)`, guide: 'Transponder mode', cursor: 'ew-resize',
      click: (p, e = {}) => { xm(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => xm(d > 0 ? 1 : -1),
    });
    own('panel', 'Plane.013', { label: () => 'ISIS (yedek gösterge) — tık: BARO STD / QNH', click: () => { this._press('altimeter.std'); cp._click(); } });
    cp.fgZones = nZones;
  }

  flaps(d) { const N = this.fm.spec.flapNotches, c = this.fm.controls; const i = clamp(this.cp.flapIdx() + d, 0, N.length - 1); c.flaps = N[i]; }
  speedbrake(d) {
    const cp = this.cp, c = this.fm.controls;
    const steps = [0, -1, 0.5, 1]; // RET, ARMED, half, full
    const cur = cp.sbArmed && !(c.speedbrake > 0.01) ? 1 : (c.speedbrake || 0) > 0.75 ? 3 : (c.speedbrake || 0) > 0.01 ? 2 : 0;
    const k = clamp(cur + d, 0, 3);
    if (steps[k] === -1) { cp.sbArmed = true; c.speedbrake = 0; } else { cp.sbArmed = false; c.speedbrake = steps[k]; }
  }

  // one FG pick group -> control
  _ctl(G, part = 0) {
    const cp = this.cp, inst = G.inst, s = this.s, sys = this.sys, mcp = cp.mcp;
    const obj = G.nodes.map((n) => n.userData.obj).sort()[0];
    const nm = NAME(obj);
    if (nm === null) return null;
    const guide = GUIDE[obj];
    const acts = G.acts;
    const val = () => VALUE(this, obj);
    const label = () => { const v = val(); return `${nm}${v !== '' ? ': ' + v : ''}`; };
    const knob = (adj, pull, push, g) => ({
      label, guide: g ?? guide, cursor: 'ew-resize',
      click: (p, e = {}) => { (e.shiftKey ? push : pull)?.(); cp._click(); },
      wheel: (d, e = {}) => adj(d > 0 ? 1 : -1, e),
    });
    let m;
    // ---- FCU
    if (obj === 'spd-sel') return knob((d, e) => { if (mcp.mach) mcp.spd = clamp(mcp.spd + d * (e.shiftKey ? 6 : 0.6), 100, 399); else mcp.spd = clamp(mcp.spd + d * (e.shiftKey ? 10 : 1), 100, 399); }, () => this.spdPull(), () => this.spdPush());
    if (obj === 'hdg-sel') return knob((d, e) => { mcp.hdg = wrap360(mcp.hdg + d * (e.shiftKey ? 10 : 1)); this._set('ap.hdgBug', mcp.hdg); }, () => this.hdgPull(), () => this.hdgPush());
    if (obj === 'alt-sel') return knob((d) => { mcp.alt = clamp(Math.round((mcp.alt + d * s.fcu.altStep) / 100) * 100, 0, 43000); this._set('ap.altTarget', mcp.alt); }, () => this.altPull(), () => this.altPush());
    if (obj === 'vs-sel') return knob((d, e) => { if (!cp.vsMode) this.vsPull(); mcp.vs = clamp(mcp.vs + d * (e.shiftKey ? 500 : 100), -6000, 6000); this._set('ap.vsTarget', clamp(mcp.vs, -4000, 4000)); }, () => this.vsPull(), () => this.vsPush());
    if (obj === 'alt-sel-mode') return { label, guide, click: () => { s.fcu.altStep = s.fcu.altStep === 100 ? 1000 : 100; cp._click(); } };
    if (obj === 'ap1' || obj === 'ap2') return { label, guide, click: () => { this.ap(obj, !(s.fcu[obj] && sys.ap.on)); cp._click(); } };
    if (obj === 'a-thr') return { label, guide, click: () => { this.athrPb(); cp._click(); } };
    if (obj === 'fd') return { label, guide, click: () => { cp.fd[0] = cp.fd[1] = !cp.fd[0]; s.fcu.fd = cp.fd[0]; cp._click(); } };
    if (obj === 'loc') return { label, guide, click: () => { this.locPb(); cp._click(); } };
    if (obj === 'gs') return { label, guide, click: () => { this.apprPb(); cp._click(); } };
    if (obj === 'alt') return { label, guide, click: () => { if (!sys.ap.on) this.ap('ap1', true); cp.flch = false; cp.vsMode = false; if (sys.ap.vertical !== 'ALT') this._press('ap.ALT'); cp._click(); } };
    if (obj === 'spd-mach') return { label, guide, click: () => { mcp.mach = !mcp.mach; cp._click(); } };
    if (obj === 'vs-fpa') return { label, guide, click: () => { s.fcu.trkFpa = !s.fcu.trkFpa; cp._click(); } };
    if ((m = /^efis\.([lr])\.(modeknob|rangeknob)$/.exec(obj))) {
      const k = m[1] === 'r' ? 1 : 0, fn = m[2] === 'modeknob' ? 'mode' : 'range';
      return { label, guide: k === 0 ? (fn === 'mode' ? 'ND mode' : 'ND range') : undefined, cursor: 'ew-resize', click: (p, e = {}) => { this.efis(fn, e.shiftKey ? -1 : 1, k); cp._click(); }, wheel: (d) => this.efis(fn, d, k) };
    }
    if (/^efis\.[lr]\.baro\.knob$/.test(obj)) {
      return { label: () => `BARO: ${s.efis[0].baroStd ? 'STD' : (sys.state.altimeter?.baro ?? 29.92).toFixed(2) + ' inHg'} (tekerlek · tık: STD)`, guide: 'Altimeter setting', cursor: 'ew-resize',
        click: () => { s.efis[0].baroStd = s.efis[1].baroStd = !s.efis[0].baroStd; if (s.efis[0].baroStd) this._press('altimeter.std'); cp._click(); },
        wheel: (d) => this._set('altimeter.baro', clamp((sys.state.altimeter?.baro ?? 29.92) + (d > 0 ? 0.01 : -0.01), 27.5, 31.5)) };
    }
    if (obj === 'knob.autobrk') return { label, guide, cursor: 'ew-resize', click: (p, e = {}) => { this.setAb(s.abSet + (e.shiftKey ? -1 : 1)); cp._click(); }, wheel: (d) => this.setAb(s.abSet + (d > 0 ? 1 : -1)) };
    if (obj === 'knob.engstart') return { label, guide, cursor: 'ew-resize', click: (p, e = {}) => { s.ign = clamp(s.ign + (e.shiftKey ? -1 : 1), -1, 1); if (s.ign === 1) cp.sdPage = 'eng'; cp._click(); }, wheel: (d) => { s.ign = clamp(s.ign + (d > 0 ? 1 : -1), -1, 1); } };
    if (obj === 'lever.gear') return { label, guide, click: () => { const down = (this.fm.controls.gear ?? 1) >= 0.5; if (down && this.fm.onGround) { this.msg = 'İniş takımı: yerde kilitli'; return; } this.fm.controls.gear = down ? 0 : 1; this._set('gear.handle', down ? 'UP' : 'DOWN'); cp._click(); } };
    if (obj === 'sd') return { label, guide: 'ECAM SD', click: () => { this.nasal('ecam.recall()'); cp._click(); } };
    if (/^(ewd|nd\.[lr]|vsd\.[lr])$/.test(obj)) return null;
    if (/^(hud\.|Cube\.10|Cylinder\.10)/.test(obj) && inst === 'hud') return part === 0 ? { label: () => `HUD: ${s.hudStow ? 'STOWED' : 'DEPLOYED'}`, click: () => { s.hudStow = !s.hudStow; cp._click(); } } : { label: () => `HUD (F/O): ${s.hudStow ? 'STOWED' : 'DEPLOYED'}`, click: () => { s.hudStow = !s.hudStow; cp._click(); } };
    if (!acts.length) return null;
    const adjusts = acts.some((a) => (a.b || []).some((b) => b.cmd === 'property-adjust'));
    return {
      label, guide, cursor: adjusts ? 'ew-resize' : undefined,
      click: (p, e = {}) => { this._exec(acts, e.shiftKey ? -1 : 1); cp._click(); },
      wheel: (d) => this._exec(acts, d > 0 ? 1 : -1, true),
    };
  }

  // FG bindings: dir +1 = button 0 / increase / +factor, -1 = button 1 / decrease / -factor
  _exec(acts, dir, wheel = false) {
    const P = this.cp.props;
    // <increase> / <decrease> sets that only flag a "pressed" property (aileron trim) leave the adjust to the action
    const incdec = acts.find((a) => a.btn === (dir > 0 ? 'inc' : 'dec') && (a.b || []).some((b) => b.cmd === 'nasal'));
    const main = acts.filter((a) => a.btn !== 'inc' && a.btn !== 'dec');
    let a = incdec;
    if (!a) a = main.find((x) => +x.btn === (dir > 0 ? 0 : 1)) || main.find((x) => x.btn === '' || x.btn == null) || main[0];
    if (!a) return false;
    const toggleOnly = (a.b || []).every((b) => b.cmd !== 'property-adjust');
    if (wheel && toggleOnly && !incdec && main.length === 1 && (a.b || []).some((b) => b.cmd === 'property-toggle')) {
      // wheel on a toggle: up = on, down = off
      for (const b of a.b) if (b.cmd === 'property-toggle' && b.p) { const want = dir > 0; if (T(P.get(b.p)) !== want) P.set(b.p, want); }
      return true;
    }
    for (const b of a.b || []) {
      const p = b.p;
      if (p && /generic\/click/.test(p)) continue;
      switch (b.cmd) {
        case 'property-toggle': if (p) P.set(p, !T(P.get(p))); break;
        case 'property-assign': if (p && b.v != null) P.set(p, isNaN(+b.v) ? b.v : +b.v); break;
        case 'property-interpolate': if (p) P.set(p, T(P.get(p)) ? 0 : 1); return true; // guard covers: open / close
        case 'property-adjust': {
          if (!p) break;
          let v = (+P.get(p) || 0) + (b.step ?? b.f ?? 1) * dir;
          if (b.wrap === 'true' && b.min != null && b.max != null) { const span = b.max - b.min + (Number.isInteger(b.min) ? 1 : 0); v = b.min + ((((v - b.min) % span) + span) % span); }
          else { if (b.min != null) v = Math.max(b.min, v); if (b.max != null) v = Math.min(b.max, v); }
          P.set(p, Math.round(v * 1000) / 1000);
          break;
        }
        case 'property-cycle': if (p) P.set(p, b.v); break;
        case 'nasal': if (b.script && !/^\s*controls\.click\(\);?\s*$/.test(b.script)) this.nasal(b.script, dir); break;
        default: break;
      }
    }
    return true;
  }
}

// ------------------------------------------------------------------------------------------- names / guides
const N = {
  // overhead: electrical
  'btn.elec.bat.1': 'BAT 1', 'btn.elec.bat.2': 'BAT 2', 'btn.elec.bat.ess': 'ESS BAT', 'btn.elec.bat.apu': 'APU BAT',
  'btn.elec.ext.1': 'EXT PWR 1', 'btn.elec.ext.2': 'EXT PWR 2', 'btn.elec.ext.3': 'EXT PWR 3', 'btn.elec.ext.4': 'EXT PWR 4',
  'btn.elec.gen.1': 'ENG 1 GEN', 'btn.elec.gen.2': 'ENG 2 GEN', 'btn.elec.gen.3': 'ENG 3 GEN', 'btn.elec.gen.4': 'ENG 4 GEN',
  'btn.elec.gen.apu.a': 'APU GEN A', 'btn.elec.gen.apu.b': 'APU GEN B', 'btn.elec.bustie': 'BUS TIE', 'btn.elec.acessfeed': 'AC ESS FEED',
  'btn.elec.galley': 'GALLEY', 'btn.elec.paxsystem': 'PAX SYS', 'btn.elec.elmu': 'ELMU', 'Cube.774': 'COMMERCIAL',
  // APU / engines
  'btn.apu.master': 'APU MASTER SW', 'btn.apu.start': 'APU START', 'knob.engstart': 'ENG START (CRANK / NORM / IGN START)',
  'eng.manstart.1': 'ENG 1 MAN START', 'eng.manstart.2': 'ENG 2 MAN START', 'eng.manstart.3': 'ENG 3 MAN START', 'eng.manstart.4': 'ENG 4 MAN START',
  'sw.eng.1.master': 'ENG 1 MASTER', 'sw.eng.2.master': 'ENG 2 MASTER', 'sw.eng.3.master': 'ENG 3 MASTER', 'sw.eng.4.master': 'ENG 4 MASTER',
  // air / anti-ice
  'btn.engbleed.1': 'ENG 1 BLEED', 'btn.engbleed.2': 'ENG 2 BLEED', 'btn.engbleed.3': 'ENG 3 BLEED', 'btn.engbleed.4': 'ENG 4 BLEED', 'btn.apubleed': 'APU BLEED',
  'btn.pack.1': 'PACK 1', 'btn.pack.2': 'PACK 2', 'btn.hotair.1': 'HOT AIR 1', 'btn.hotair.2': 'HOT AIR 2',
  'btn.antiice.wing': 'WING ANTI ICE', 'btn.antiice.eng.1': 'ENG 1 ANTI ICE', 'btn.antiice.eng.2': 'ENG 2 ANTI ICE', 'btn.antiice.eng.3': 'ENG 3 ANTI ICE', 'btn.antiice.eng.4': 'ENG 4 ANTI ICE',
  // fuel
  'btn.fuel.feedtk.1.main': 'FEED TK 1 MAIN PUMP', 'btn.fuel.feedtk.2.main': 'FEED TK 2 MAIN PUMP', 'btn.fuel.feedtk.3.main': 'FEED TK 3 MAIN PUMP', 'btn.fuel.feedtk.4.main': 'FEED TK 4 MAIN PUMP',
  'btn.fuel.crossfeed.1': 'X FEED 1', 'btn.fuel.crossfeed.2': 'X FEED 2', 'btn.fuel.crossfeed.3': 'X FEED 3', 'btn.fuel.crossfeed.4': 'X FEED 4',
  'btn.fuel.inr.xfr': 'INR TK XFR', 'btn.fuel.mid.xfr': 'MID TK XFR', 'btn.fuel.outer.xfr': 'OUTR TK XFR', 'btn.fuel.trim.l': 'TRIM TK L PUMP', 'btn.fuel.trim.r': 'TRIM TK R PUMP',
  'btn.fuel.outer.l.pump': 'L OUTR TK PUMP', 'btn.fuel.outer.r.pump': 'R OUTR TK PUMP', 'btn.fuel.mid.l.fwd.pump': 'L MID TK FWD', 'btn.fuel.mid.l.aft.pump': 'L MID TK AFT',
  'btn.fuel.mid.r.fwd.pump': 'R MID TK FWD', 'btn.fuel.mid.r.aft.pump': 'R MID TK AFT', 'btn.fuel.inr.l.fwd.pump': 'L INR TK FWD', 'btn.fuel.inr.l.aft.pump': 'L INR TK AFT',
  'btn.fuel.inr.r.fwd.pump': 'R INR TK FWD', 'btn.fuel.inr.r.aft.pump': 'R INR TK AFT',
  'btn.fueljettison.arm': 'FUEL JETTISON ARM', 'btn.fueljettison.active': 'FUEL JETTISON ACTIVE', 'prot.fueljettison.arm': 'JETTISON ARM kapağı', 'prot.fueljettison.active': 'JETTISON ACTIVE kapağı',
  // hydraulics
  'btn.hyd.eng.1.a': 'ENG 1 PUMP A', 'btn.hyd.eng.1.b': 'ENG 1 PUMP B', 'btn.hyd.eng.2.a': 'ENG 2 PUMP A', 'btn.hyd.eng.2.b': 'ENG 2 PUMP B',
  'btn.hyd.eng.3.a': 'ENG 3 PUMP A', 'btn.hyd.eng.3.b': 'ENG 3 PUMP B', 'btn.hyd.eng.4.a': 'ENG 4 PUMP A', 'btn.hyd.eng.4.b': 'ENG 4 PUMP B',
  'btn.hyd.eng.1.ab': 'ENG 1 PUMP DISC', 'btn.hyd.eng.2.ab': 'ENG 2 PUMP DISC', 'btn.hyd.eng.3.ab': 'ENG 3 PUMP DISC', 'btn.hyd.eng.4.ab': 'ENG 4 PUMP DISC',
  'prot.hyd.eng.1.ab': 'ENG 1 PUMP DISC kapağı', 'prot.hyd.eng.2.ab': 'ENG 2 PUMP DISC kapağı', 'prot.hyd.eng.3.ab': 'ENG 3 PUMP DISC kapağı', 'prot.hyd.eng.4.ab': 'ENG 4 PUMP DISC kapağı',
  // lights / signs
  'sw.strobe': 'STROBE', 'sw.beacon': 'BEACON', 'sw.nav': 'NAV & LOGO', 'sw.wing': 'WING lights', 'sw.land': 'LAND lights', 'sw.logo': 'LOGO', 'sw.storm': 'STORM light',
  'sw.rwy': 'RWY TURN OFF', 'sw.nose': 'NOSE (TAXI / T.O)', 'sw.annlt': 'ANN LT TEST', 'sw.stbycompass': 'STBY COMPASS light', 'sw.seatbelt': 'SEAT BELTS', 'sw.nosmoking': 'NO SMOKING',
  // FCU / EFIS
  ap1: 'AP 1', ap2: 'AP 2', 'a-thr': 'A/THR', fd: 'FD', loc: 'LOC', gs: 'APPR', alt: 'ALT (seviye tut)', 'spd-mach': 'SPD / MACH', 'vs-fpa': 'V/S - FPA',
  'spd-sel': 'SPD knob (tekerlek · tık: çek SELECTED · Shift+tık: it MANAGED)', 'hdg-sel': 'HDG knob (tekerlek · tık: çek HDG · Shift+tık: it NAV)',
  'alt-sel': 'ALT knob (tekerlek · tık: çek OP CLB/DES · Shift+tık: it)', 'vs-sel': 'V/S knob (tekerlek · tık: çek V/S · Shift+tık: it LEVEL OFF)', 'alt-sel-mode': 'ALT adımı 100 / 1000',
  'efis.l.modeknob': 'ND MODE (kaptan)', 'efis.r.modeknob': 'ND MODE (yardımcı)', 'efis.l.rangeknob': 'ND RANGE (kaptan)', 'efis.r.rangeknob': 'ND RANGE (yardımcı)',
  'efis.l.ls': 'LS (kaptan)', 'efis.r.ls': 'LS (yardımcı)', 'efis.l.w': 'VV (kaptan)', 'efis.r.w': 'VV (yardımcı)', 'efis.l.cstr': 'CSTR', 'efis.r.cstr': 'CSTR (yardımcı)',
  'efis.l.wpt': 'WPT', 'efis.r.wpt': 'WPT (yardımcı)', 'efis.l.vord': 'VOR.D', 'efis.r.vord': 'VOR.D (yardımcı)', 'efis.l.ndb': 'NDB', 'efis.r.ndb': 'NDB (yardımcı)',
  'efis.l.arpt': 'ARPT', 'efis.r.arpt': 'ARPT (yardımcı)', 'efis.l.taxi': 'TAXI', 'efis.r.taxi': 'TAXI (yardımcı)', 'efis.l.wx': 'WX', 'efis.r.wx': 'WX (yardımcı)',
  'efis.l.terr': 'TERR', 'efis.r.terr': 'TERR (yardımcı)', 'efis.l.traf': 'TRAF', 'efis.r.traf': 'TRAF (yardımcı)', 'efis.l.baro.mode': 'BARO inHg / hPa',
  'efis.l.lmode': 'VOR / ADF 1 seçici', 'efis.l.rmode': 'VOR / ADF 2 seçici', 'efis.r.lmode': 'VOR / ADF 1 (yardımcı)', 'efis.r.rmode': 'VOR / ADF 2 (yardımcı)',
  // pedestal / panel
  'lever.gear': 'İniş takımı kolu', 'knob.autobrk': 'AUTO BRK (DISARM / BTV / LO / L2 / L3 / HI)', 'btn.autobrk': 'RTO', sd: 'ECAM SD (tık: sonraki sayfa)',
  'sd.eng': 'ECP: ENG', 'sd.apu': 'ECP: APU', 'sd.bleed': 'ECP: BLEED', 'sd.cond': 'ECP: COND', 'ed.press': 'ECP: PRESS', 'sd.elac': 'ECP: EL/AC', 'sd.eldc': 'ECP: EL/DC',
  'sd.fuel': 'ECP: FUEL', 'sd.hyd': 'ECP: HYD', 'sd.fctl': 'ECP: F/CTL', 'sd.wheel': 'ECP: WHEEL', 'sd.rcl': 'ECP: RCL', 'sd.up': 'ECP: yukarı', 'sd.dn': 'ECP: aşağı',
  'ecam.clear': 'ECP: CLR', 'ecam.rcl_last': 'ECP: RCL LAST', 'check.l': 'ECP: CHECK', 'check.r': 'ECP: CHECK', cl: 'ECP: C/L (elektronik checklist)',
};
function NAME(obj) {
  if (N[obj]) return N[obj];
  return obj.replace(/[._]/g, ' ').toUpperCase();
}

// checklist guide ids (sim/ui/checklist.js a380Lists)
const GUIDE = {
  'btn.elec.bat.1': 'Battery', 'btn.elec.bat.2': 'Battery 2', 'btn.elec.bat.ess': 'ESS BAT', 'btn.elec.ext.1': 'Ext power', 'btn.apu.master': 'APU master', 'btn.apu.start': 'APU start',
  'btn.apubleed': 'APU bleed', 'btn.elec.gen.apu.a': 'APU gen', 'btn.elec.gen.1': 'Gen 1', 'btn.elec.gen.2': 'Gen 2', 'btn.elec.gen.3': 'Gen 3', 'btn.elec.gen.4': 'Gen 4',
  'btn.fuel.feedtk.1.main': 'Fuel pumps', 'btn.fuel.feedtk.4.main': 'Fuel pumps 4', 'btn.fuel.crossfeed.1': 'Crossfeed', 'btn.hyd.eng.1.a': 'Hyd pumps',
  'knob.engstart': 'Engine start selector', 'sw.eng.1.master': 'Engine 1 master', 'sw.eng.2.master': 'Engine 2 master', 'sw.eng.3.master': 'Engine 3 master', 'sw.eng.4.master': 'Engine 4 master',
  'sw.beacon': 'Beacon', 'sw.nav': 'Nav lights', 'sw.strobe': 'Strobe', 'sw.land': 'Landing lights', 'sw.nose': 'Taxi light', 'sw.logo': 'Logo light', 'sw.seatbelt': 'Seat belts',
  'btn.pack.1': 'Packs', 'btn.antiice.wing': 'Wing anti-ice', 'btn.antiice.eng.1': 'Engine anti-ice', 'btn.engbleed.1': 'Bleed',
  ap1: 'A/P', 'a-thr': 'A/THR', fd: 'FD', 'spd-sel': 'FCU speed', 'hdg-sel': 'FCU heading', 'alt-sel': 'FCU altitude', 'vs-sel': 'FCU V/S', loc: 'LOC', gs: 'APPR', alt: 'ALT HOLD',
  'lever.gear': 'Gear lever', 'knob.autobrk': 'Autobrake', 'btn.autobrk': 'RTO', 'efis.l.rangeknob': 'ND range', 'efis.l.modeknob': 'ND mode', 'sd.eng': 'SD ENG', 'sd.fuel': 'SD FUEL', 'sd.elac': 'SD ELEC', 'sd.wheel': 'SD WHEEL',
  'efis.l.ls': 'LS',
};

function VALUE(d, obj) {
  const cp = d.cp, s = d.s, st = d.sys.state, c = d.fm.controls, mcp = cp.mcp;
  let m;
  if ((m = /^btn\.elec\.(bat\.(1|2|ess|apu)|ext\.(\d)|gen\.(\d)|gen\.apu\.([ab])|bustie|acessfeed|galley|paxsystem|elmu)$/.exec(obj))) {
    const k = m[2] ? ({ 1: 'batt_1', 2: 'batt_2', ess: 'ess_bat', apu: 'apu_bat' })[m[2]] : m[3] ? `external_${m[3]}` : m[4] ? `engine_${m[4]}` : m[5] ? `apu_gen-${m[5]}` : ({ bustie: 'bus_tie', acessfeed: 'ac_ess_feed', galley: 'galley', paxsystem: 'pax_sys', elmu: 'elmu' })[m[1]];
    const v = s.el[k];
    if (m[3]) return v ? 'ON' : d.extAvail() ? 'AVAIL' : '—';
    if (m[4]) { const i = +m[4] - 1; return `${v ? 'ON' : 'OFF'}${d.genOn(i) ? ' · online' : ''}`; }
    if (m[5]) return s.apu < 1 ? `${ON(v)} (APU yok)` : ON(v);
    return ON(v);
  }
  if (obj === 'btn.apu.master') return ON(s.apuMaster);
  if (obj === 'btn.apu.start') return s.apu >= 1 ? 'AVAIL' : s.apuStart ? `ON · %${Math.round(s.apu * 100)}` : 'OFF';
  if (obj === 'knob.engstart') return ['CRANK', 'NORM', 'IGN START'][s.ign + 1];
  if ((m = /^sw\.eng\.(\d)\.master$/.exec(obj))) { const i = +m[1] - 1; return `${ON(s.master[i])}${d.eng[i].run ? ' · çalışıyor' : d.eng[i].starting ? ` · N2 %${Math.round(d.n2(i))}` : ''}`; }
  if ((m = /^eng\.manstart\.(\d)$/.exec(obj))) return ON(s.manStart[+m[1] - 1]);
  if ((m = /^btn\.engbleed\.(\d)$/.exec(obj))) return ON(s.bleed[+m[1] - 1]);
  if (obj === 'btn.apubleed') return ON(s.apuBleed);
  if ((m = /^btn\.pack\.(\d)$/.exec(obj))) return ON(s.pack[+m[1] - 1]);
  if ((m = /^btn\.hotair\.(\d)$/.exec(obj))) return ON(s.hotair[+m[1] - 1]);
  if (obj === 'btn.antiice.wing') return ON(s.wingAI);
  if ((m = /^btn\.antiice\.eng\.(\d)$/.exec(obj))) return ON(s.engAI[+m[1] - 1]);
  if ((m = /^btn\.fuel\.feedtk\.(\d)\.main$/.exec(obj))) return ON(s.feed[+m[1] - 1]);
  if ((m = /^btn\.fuel\.crossfeed\.(\d)$/.exec(obj))) return s.xfeed[+m[1] - 1] ? 'OPEN' : 'SHUT';
  if ((m = /^btn\.hyd\.eng\.(\d)\.([ab])$/.exec(obj))) { const i = +m[1] - 1; return `${ON(s.hyd[i][m[2] === 'a' ? 0 : 1])} · ${i < 2 ? 'GREEN' : 'YELLOW'} ${Math.round(d.hydPress()[i < 2 ? 0 : 1])} psi`; }
  if ((m = /^btn\.hyd\.eng\.(\d)\.ab$/.exec(obj))) return s.hydDisc[+m[1] - 1] ? 'DISC' : 'NORM';
  if ((m = /^sw\.(strobe|beacon|nav|wing|land|logo|storm|rwy|nose|annlt|stbycompass)$/.exec(obj))) return ON(s.lt[m[1]]);
  if (obj === 'sw.seatbelt') return ON(s.seatbelt);
  if (obj === 'sw.nosmoking') return ON(s.nosmoking);
  if (obj === 'spd-sel') return `${mcp.mach ? 'M.' + String(Math.round(mcp.spd / 0.6)).padStart(3, '0').slice(0, 2) : mcp.spd + ' kt'} · ${s.fcu.spdMan ? 'SELECTED' : 'MANAGED'}`;
  if (obj === 'hdg-sel') return `${String(mcp.hdg).padStart(3, '0')} · ${cp.lnav ? 'NAV' : 'HDG'}`;
  if (obj === 'alt-sel') return `${mcp.alt} ft (adım ${s.fcu.altStep})`;
  if (obj === 'vs-sel') return `${mcp.vs} fpm`;
  if (obj === 'alt-sel-mode') return String(s.fcu.altStep);
  if (obj === 'ap1' || obj === 'ap2') return ON(s.fcu[obj] && d.sys.ap.on);
  if (obj === 'a-thr') return d.athrActive() ? 'ACTIVE' : cp.at.arm ? 'ARMED' : 'OFF';
  if (obj === 'fd') return ON(cp.fd[0]);
  if (obj === 'loc') return ON(!!(d.sys.ap.armLat || d.sys.ap.lateral === 'NAV' || d.sys.ap.lateral === 'APR'));
  if (obj === 'gs') return ON(!!(d.sys.ap.armGs || d.sys.ap.vertical === 'GS'));
  if (obj === 'spd-mach') return mcp.mach ? 'MACH' : 'SPD';
  if (obj === 'vs-fpa') return s.fcu.trkFpa ? 'TRK / FPA' : 'HDG / V/S';
  if ((m = /^efis\.([lr])\.rangeknob$/.exec(obj))) return `${cp.ndRange[m[1] === 'r' ? 1 : 0]} NM`;
  if ((m = /^efis\.([lr])\.modeknob$/.exec(obj))) return ['ROSE LS', 'ROSE VOR', 'ROSE NAV', 'ARC', 'PLAN'][(cp.ndMode ?? [2, 2])[m[1] === 'r' ? 1 : 0]];
  if ((m = /^efis\.([lr])\.(ls|cstr|wpt|vord|ndb|arpt|taxi|wx|terr|traf)$/.exec(obj))) return ON(s.efis[m[1] === 'r' ? 1 : 0][m[2]]);
  if ((m = /^efis\.([lr])\.w$/.exec(obj))) return ON(s.efis[m[1] === 'r' ? 1 : 0].vv);
  if (obj === 'lever.gear') return (c.gear ?? 1) >= 0.5 ? 'DOWN' : 'UP';
  if (obj === 'knob.autobrk') return AB[s.abSet];
  if (obj === 'btn.autobrk') return ON(s.rto);
  if (/^sd(\.|$)|^ed\.press/.test(obj)) return (cp.sdPage || 'eng').toUpperCase();
  if (/^prot\./.test(obj)) { const n = /hyd\.eng\.(\d)/.exec(obj); if (n) return s.hydProt[+n[1] - 1] ? 'AÇIK' : 'KAPALI'; const j = /fueljettison\.(arm|active)/.exec(obj); if (j) return s.jett[j[1] + 'Prot'] ? 'AÇIK' : 'KAPALI'; }
  if (/^btn\.fueljettison\.(arm|active)$/.test(obj)) return ON(s.jett[obj.split('.').pop()]);
  if ((m = /^btn\.fuel\.(inr|mid|outer)\.xfr$/.exec(obj))) return ON(s.xfr[m[1]]);
  const P = cp.props;
  const n = cp.fgNodes?.find((k) => k.userData.obj === obj);
  const b = n?.userData.fg?.flatMap((a) => a.act || []).flatMap((a) => a.b || []).find((x) => x.p && /toggle|adjust|assign/.test(x.cmd || '') && !/sound|click/.test(x.p));
  if (!b) return '';
  const v = P.get(b.p);
  if (b.cmd === 'property-adjust') return typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : '';
  void st;
  return typeof v === 'string' ? v : ON(T(v));
}
export { clamp };
