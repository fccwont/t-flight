// Boeing 747-400 flight deck systems + FlightGear pick bindings (b744Cockpit.js).
// feed(): the FlightGear 747-400 properties the deck's animations / legends / lamps / MCP windows read, fed from our
//   sim (JetSystems state + the 747 systems kept here). Writable entries let the FG <pick> / <knob> / <slider>
//   bindings (property-toggle / assign / adjust) drive our systems directly; the 744 Nasal calls (electrical.push_*,
//   hydraulic.hyd_sys[n].*, controls.flapsDown / gearDown, systems.toggleRevThrust, Boeing747.setSecondaryEICASPage,
//   cdu.unit[n].softKey, seats) are interpreted by nasal().
// Four engines on JetSystems' two simulated sides (engines 1+2 / 3+4), as the Concorde deck: each CF6 has its own
//   START switch (pull: starter valve, needs bleed air: APU, ground cart or a running engine), FUEL CONTROL switch
//   and spool fraction (f); the side's spool drives every running engine of that side, the outputs hook rewrites
//   fm.jetThrust / fm.n1 per engine after every systems step (a shut-down engine gives no thrust). Four thrust
//   levers (split levers trim the lower engine of a pair), four reversers.
// Electrical: battery, standby power, 4 IDG GEN CONT + DRIVE DISC, 4 bus ties, APU GEN 1/2 and EXT PWR 1/2 (ground
//   power available parked on the ground) -> JetSystems gen1 / gen2 (sides) + extPower. Displays: battery alone
//   keeps the captain's PFD / ND, upper EICAS and left CDU (main standby bus); everything else needs AC.
// bind(): one hit zone per FG pick group + own zones for the static switches FG left without picks (window heat,
//   yaw dampers, IRS, wing / storm lights, EEC, VNAV, EICAS HYD / ECS, standby altimeter BARO) and our parking brake.
// update(): APU (OFF / ON / START, ~50 s), engines, hydraulics (4 systems: EDP + demand pumps), probe heat, seats.
import { TFE731, n1ThrustFrac } from '../../systems/jet/turbofan.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const T = (v) => v === true || v === 'true' || +v > 0;
const wrap360 = (a) => ((Math.round(a) % 360) + 360) % 360;
const ON = (b) => (b ? 'ON' : 'OFF');
const side = (i) => (i < 2 ? 0 : 1);
const AB = ['RTO', 'OFF', 'DISARM', '1', '2', '3', '4', 'MAX AUTO']; // autobrake step -2..5
const RANGES = [10, 20, 40, 80, 160, 320, 640];
const NDMODES = ['APP', 'VOR', 'MAP', 'PLN'];
const DEM = ['AUX', 'OFF', 'AUTO', 'ON']; // demand pump selector -1..2 (AUX: systems 1 / 4)
const PACK = ['OFF', 'NORM', 'A', 'B'];
const IRS = ['OFF', 'ALIGN', 'NAV', 'ATT'];
const XPDR = { 0: 'OFF', 1: 'SBY', 4: 'ON', 5: 'ALT' }; // FG knob-mode -> ours
const XPDR_FG = { OFF: 0, SBY: 1, ON: 4, ALT: 5 };
const PAGES = { ENG: 'eng', STAT: 'stat', ELEC: 'elec', FUEL: 'fuel', DRS: 'doors', GEAR: 'gear', HYD: 'hyd', ECS: 'air' };
const PAGE_CYCLE = ['eng', 'stat', 'elec', 'fuel', 'air', 'hyd', 'doors', 'gear', 'chkl'];

export class B744Deck {
  constructor(cp) {
    this.cp = cp;
    this.sys = cp.sys;
    this.fm = cp.fm;
    this.sys.b744 = this;
    this.msg = '';
    this.reset(this.sys.mode || 'cold');
    this._hookOutputs();
  }

  // cold & dark, or (ready / air) everything set up and the four engines running
  reset(mode = 'cold') {
    const on = mode !== 'cold';
    this.mode = mode;
    this.eng = [0, 1, 2, 3].map(() => ({ f: on ? 1 : 0, run: on, starting: false, lead: false }));
    this.lev = null;
    const fresh = {
      bat: on, stby: 1, util: [true, true], ext: [false, false], apuGen: [false, false],
      apuSel: 0, apu: 0, apuStart: false, apuSpring: 0,
      busTie: [true, true, true, true], genCtl: [true, true, true, true], drive: [false, false, false, false],
      start: [false, false, false, false], fuelRun: [on, on, on, on], autoIgn: 1, conIgn: false, autostart: true, eec: [true, true, true, true],
      // fuel: main tanks 1-4 fwd / aft pumps, centre override 1 / 2, main 2 / 3 override fwd / aft, stab, crossfeed 1-4
      pump: [[on, on], [on, on], [on, on], [on, on]], ctrOvrd: [false, false], ovrd: [[on, on], [on, on]], stab: [false, false], xfeed: [true, true, true, true], xfer14: false,
      jett: [false, false], jettSel: 0, ftr: 0,
      edp: [true, true, true, true], dem: on ? [1, 1, 1, 1] : [0, 0, 0, 0],
      pack: on ? [1, 1, 1] : [0, 0, 0], hiFlow: false, bleed: [true, true, true, true], apuBleed: true, isln: [true, true], trimAir: true, recirc: [true, true],
      engAI: [false, false, false, false], wingAI: false, wh: [on, on], yd: [on, on], irs: on ? [2, 2, 2] : [0, 0, 0], irsT: [0, 0, 0],
      land: { il: false, ir: false, ol: false, or: false }, rwy: [false, false], logo: false, wing: false, storm: false,
      seatbelt: on ? 1 : 0, smoking: 1, abStep: -1, ldgAlt: 0, wipers: [0, 0],
      nd: [{ wxr: false, sta: false, wpt: false, arpt: true, data: false, pos: false }, { wxr: false, sta: false, wpt: false, arpt: true, data: false, pos: false }],
      vhfC: [131.55, 130.025], seat: [0, 0], seatT: [0, 0], cautionAck: 0, cmd: [false, false, false],
    };
    for (const k of ['panel', 'glare', 'ovhd']) fresh['li_' + k] = 0.6;
    // keep the object identity: the hit-zone closures hold this.s
    if (this.s) { for (const k of Object.keys(this.s)) delete this.s[k]; Object.assign(this.s, fresh); } else this.s = fresh;
  }

  _set(p, v) { try { this.sys.set(p, v); } catch (e) { void e; } }
  _press(p) { try { this.sys.press(p); } catch (e) { void e; } }

  // ------------------------------------------------------------------------------------------- derived state
  extAvail() { const v = this.fm.vel || [0, 0, 0]; return !!this.fm.onGround && Math.hypot(v[0], v[2]) < 1; }
  acPower() {
    const s = this.s;
    return (s.apu >= 1 && s.apuGen.some(Boolean)) || s.ext.some(Boolean) || [0, 1, 2, 3].some((i) => this.genOn(i));
  }
  genOn(i) { return this.s.genCtl[i] && !this.s.drive[i] && this.eng[i].run && (this.sys.eng?.[side(i)]?.n2 || 0) > 50; }
  running(i) { return !!this.eng[i].run; }
  n1(i) { const n = this.fm.n1; return Array.isArray(n) && n.length > 3 ? n[i] : (this.sys.eng?.[side(i)]?.n1 || 0) * this.eng[i].f; }
  n2(i) { return (this.sys.eng?.[side(i)]?.n2 || 0) * Math.min(1, this.eng[i].f); }
  egt(i) { const se = this.sys.eng?.[side(i)], oat = this.cp._r?.oat ?? 15; return se ? oat + ((se.itt || oat) - oat) * Math.min(1, this.eng[i].f) : oat; }
  ff(i) { const r = this.cp._r || {}; return ((r.fuelFlowPph?.[side(i)] || 0) / 2) * Math.min(1, this.eng[i].f); }
  oilP(i) { const r = this.cp._r || {}; return (r.engines?.[side(i)]?.oilPress || 0) * Math.min(1, this.eng[i].f); }
  lever(i) { return this.lev ? this.lev[i] : this.sys.state?.engine?.throttle ?? 0; }
  bleedAir() {
    const s = this.s;
    const apuAir = s.apu >= 1 && s.apuBleed;
    const engAir = [0, 1, 2, 3].some((i) => this.eng[i].run && s.bleed[i]);
    const ground = this.extAvail() && s.ext.some(Boolean); // the ground cart comes with ground power
    const wind = !this.fm.onGround && (this.cp._r?.ias || 0) > 220;
    return apuAir || engAir || ground || wind;
  }
  duOn(n) {
    if (!this.cp._r?.powered) return false;
    if (this.acPower()) return true;
    return n === 'pfdL' || n === 'ndL' || n === 'eicas' || n === 'cduL' || n === 'isfd';
  }

  // ------------------------------------------------------------------------------------------- properties
  feed() {
    const cp = this.cp, P = cp.props, sys = this.sys, fm = this.fm;
    const S = () => sys.state, c = () => fm.controls, ap = () => sys.ap, r = () => cp._r || {};
    const s = () => this.s;
    const pw = () => !!r().powered;
    const rw = (re, get, set) => P.addRW(re, get, set || null);
    const ix = (m, k = 1) => +(m[k] ?? 0);
    const bool = (get, set) => [(m) => +!!get(m), (m, v) => set(m, T(v))];
    const arr = (key, sub) => bool((m) => s()[key][ix(m) - (sub || 0)], (m, v) => { s()[key][ix(m) - (sub || 0)] = v; });
    // ---- electrical (pushbutton legends: .u = the switch state, .l = the amber / white OFF legend)
    rw('controls/electric/battery', () => +s().bat, (m, v) => { s().bat = T(v); });
    rw('systems/electrical/battery-off', () => +(!s().bat && pw()));
    rw('controls/electric/standby-power', () => s().stby, (m, v) => { s().stby = clamp(Math.round(+v), 0, 2); });
    rw('controls/electric/utility[n]', ...arr('util'));
    rw('systems/electrical/utility-off[n]', (m) => +(!s().util[ix(m)] && this.acPower()));
    rw('systems/electrical/external-power[n]', (m) => (s().ext[ix(m)] ? 2 : this.extAvail() && pw() ? 1 : 0));
    rw('systems/electrical/apu-generator[n]', (m) => (s().apuGen[ix(m)] && s().apu >= 1 ? 2 : s().apu >= 1 && pw() ? 1 : 0));
    rw('controls/electric/bus-tie[n]', ...arr('busTie'));
    rw('systems/electrical/bus-isolation[n]', (m) => +(!s().busTie[ix(m)] && pw()));
    rw('controls/electric/generator-control[n]', ...arr('genCtl'));
    rw('systems/electrical/generator-off[n]', (m) => +(pw() && !this.genOn(ix(m))));
    rw('systems/electrical/generator-drive[n]', (m) => +(pw() && (s().drive[ix(m)] || !this.eng[ix(m)].run)));
    rw('controls/electric/apu', () => s().apuSel, (m, v) => this.apuSelect(clamp(Math.round(+v), 0, 2)));
    rw('systems/electrical/outputs/[a-zA-Z-]+', () => (pw() ? 28 : 0));
    // ---- engines
    rw('controls/engines/engine[n]/start-switch', (m) => +s().start[ix(m)], (m, v) => this.startSwitch(ix(m), T(v)));
    rw('systems/ignition/start-switch-([1-4])', (m) => +s().start[+m[1] - 1]);
    rw('systems/ignition/starter-([1-4])', (m) => +(s().start[+m[1] - 1] && this.eng[+m[1] - 1].starting));
    rw('controls/engines/engine[n]/cutoff-switch', (m) => +!s().fuelRun[ix(m)], (m, v) => this.fuelControl(ix(m), !T(v)));
    rw('controls/engines/engine[n]/cutoff', (m) => +!s().fuelRun[ix(m)], (m, v) => this.fuelControl(ix(m), !T(v)));
    rw('controls/engines/engine[n]/fire', () => 0, () => {});
    rw('controls/engines/auto-ignition', () => s().autoIgn, (m, v) => { s().autoIgn = clamp(Math.round(+v), 0, 2); });
    rw('controls/engines/con-ignition', () => +s().conIgn, (m, v) => { s().conIgn = T(v); });
    rw('controls/engines/autostart', () => +s().autostart, (m, v) => { s().autostart = T(v); });
    rw('controls/engines/engine[n]/throttle', (m) => this.lever(ix(m)), (m, v) => this.setLever(ix(m), +v));
    rw('systems/fadec/control-([1-4])/throttle-pos', (m) => this.lever(+m[1] - 1));
    rw('systems/fadec/reverse-([1-4])/throttle-lever', () => clamp(S().engine?.reverse || 0, 0, 1));
    rw('engines/engine[n]/n1', (m) => this.n1(ix(m)));
    rw('engines/engine[n]/n2', (m) => this.n2(ix(m)));
    // ---- fuel (FG tank 0 = centre, 1-4 = mains, 7 = stabilizer)
    rw('controls/fuel/tank[n]/pump[n]', (m) => { const t = ix(m), k = ix(m, 2); return t === 7 ? +s().stab[k] : t >= 1 && t <= 4 ? +s().pump[t - 1][k] : 0; },
      (m, v) => { const t = ix(m), k = ix(m, 2); if (t === 7) s().stab[k] = T(v); else if (t >= 1 && t <= 4) s().pump[t - 1][k] = T(v); });
    rw('controls/fuel/tank[n]/override-pump[n]', (m) => { const t = ix(m), k = ix(m, 2); return t === 0 ? +s().ctrOvrd[k] : t === 2 || t === 3 ? +s().ovrd[t - 2][k] : 0; },
      (m, v) => { const t = ix(m), k = ix(m, 2); if (t === 0) s().ctrOvrd[k] = T(v); else if (t === 2 || t === 3) s().ovrd[t - 2][k] = T(v); });
    rw('controls/fuel/tank[n]/x-feed', (m) => +s().xfeed[clamp(ix(m) - 1, 0, 3)], (m, v) => { s().xfeed[clamp(ix(m) - 1, 0, 3)] = T(v); this._set('fuel.crossfeed', s().xfeed.some(Boolean)); });
    // PRESS lights: dark without power; lit while a selected-off (or not running) pump has no pressure
    const low = (on) => +(pw() && !on);
    rw('fdm/jsbsim/propulsion/tank[n]/pump[n]/low-pressure', (m) => { const t = ix(m), k = ix(m, 2); return t === 7 ? 0 : t >= 1 && t <= 4 ? low(s().pump[t - 1][k] && this.acPower()) : 0; });
    rw('fdm/jsbsim/propulsion/tank[n]/override-pump[n]/low-pressure', (m) => { const t = ix(m), k = ix(m, 2); return t === 0 ? 0 : t === 2 || t === 3 ? low(s().ovrd[t - 2][k] && this.acPower()) : 0; });
    rw('fdm/jsbsim/propulsion/tank[n]/x-feed/transit', () => 0);
    rw('controls/fuel/transfer-main-1-4', () => +s().xfer14, (m, v) => { s().xfer14 = T(v); });
    rw('controls/fuel/jettison/valve[n]', ...arr('jett'));
    rw('controls/fuel/jettison/selector', () => s().jettSel, (m, v) => { s().jettSel = clamp(Math.round(+v), 0, 2); });
    rw('controls/fuel/jettison/fuel-to-remain-lbs', () => s().ftr, (m, v) => { s().ftr = clamp(+v, 0, 400000); });
    // ---- hydraulics
    rw('controls/hydraulic/engine-pump[n]', ...arr('edp'));
    rw('controls/hydraulic/demand-pump[n]', (m) => s().dem[ix(m)], (m, v) => this.demSel(ix(m), +v));
    rw('systems/hydraulic/engine-pump-pressure-low[n]', (m) => +(pw() && !(s().edp[ix(m)] && this.eng[ix(m)].run)));
    rw('systems/hydraulic/demand-pump-pressure-low[n]', (m) => +(pw() && !this._demRun(ix(m))));
    rw('systems/hydraulic/system-fault[n]', (m) => +(pw() && this.hydPress()[ix(m)] < 1500));
    rw('systems/hydraulic/pressure[n]', (m) => this.hydPress()[ix(m)]);
    // ---- air
    rw('controls/pneumatic/pack-control[n]', (m) => s().pack[ix(m)], (m, v) => { s().pack[ix(m)] = clamp(Math.round(+v), 0, 3); });
    rw('controls/air/pack-high-flow', () => +s().hiFlow, (m, v) => { s().hiFlow = T(v); });
    rw('controls/pneumatic/engine-bleed[n]', ...arr('bleed'));
    rw('controls/pneumatic/engine[n]/bleed', ...arr('bleed'));
    rw('controls/pneumatic/APU-bleed', () => +s().apuBleed, (m, v) => { s().apuBleed = T(v); });
    rw('controls/pneumatic/isolation-valve[n]', ...arr('isln'));
    rw('systems/pneumatic/engine-bleed-off[n]', (m) => +(pw() && (!s().bleed[ix(m)] || !this.eng[ix(m)].run)));
    rw('systems/pneumatic/system-fault[n]', () => 0);
    // ---- anti-ice (FG toggles carb-heat + inlet-heat of each engine together)
    rw('controls/anti-ice/engine[n]/inlet-heat', (m) => +s().engAI[ix(m)], (m, v) => { s().engAI[ix(m)] = T(v); });
    rw('controls/anti-ice/engine[n]/carb-heat', (m) => +s().engAI[ix(m)], () => {}); // (FG toggles both: one state)
    rw('controls/anti-ice/wing-heat', () => +s().wingAI, (m, v) => { s().wingAI = T(v); });
    // ---- lights
    const L = () => S().lights || {};
    const land = () => { const l = s().land; this._set('lights.landing', l.il || l.ir || l.ol || l.or); };
    for (const [k, key] of [['inbdl', 'il'], ['inbdr', 'ir'], ['outbdl', 'ol'], ['outbdr', 'or']]) rw(`controls/lighting/landing-light-${k}`, () => +s().land[key], (m, v) => { s().land[key] = T(v); land(); });
    const taxi = () => this._set('lights.taxi', s().rwy[0] || s().rwy[1]);
    rw('controls/lighting/turnoff-light-l', () => +s().rwy[0], (m, v) => { s().rwy[0] = T(v); taxi(); });
    rw('controls/lighting/turnoff-light-r', () => +s().rwy[1], (m, v) => { s().rwy[1] = T(v); taxi(); });
    rw('controls/lighting/beacon', () => +!!L().beacon, (m, v) => this._set('lights.beacon', T(v)));
    rw('controls/lighting/nav', () => +!!L().nav, (m, v) => this._set('lights.nav', T(v)));
    rw('controls/lighting/strobe', () => +!!L().strobe, (m, v) => this._set('lights.strobe', T(v)));
    rw('controls/lighting/logo', () => +s().logo, (m, v) => { s().logo = T(v); });
    rw('controls/lighting/panel-norm', () => s().li_panel, (m, v) => { s().li_panel = clamp(+v, 0, 1); });
    rw('controls/lighting/panel-glareshield-norm', () => s().li_glare, (m, v) => { s().li_glare = clamp(+v, 0, 1); });
    rw('controls/lighting/panel-overhead-norm', () => s().li_ovhd, (m, v) => { s().li_ovhd = clamp(+v, 0, 1); });
    rw('controls/switches/seatbelt-sign', () => s().seatbelt, (m, v) => { s().seatbelt = clamp(Math.round(+v), 0, 2); });
    rw('controls/switches/smoking-sign', () => s().smoking, (m, v) => { s().smoking = clamp(Math.round(+v), 0, 2); });
    rw('controls/electric/wiper([lr])/switch', (m) => s().wipers[m[1] === 'l' ? 0 : 1], (m, v) => { s().wipers[m[1] === 'l' ? 0 : 1] = clamp(Math.round(+v), 0, 3); });
    rw('systems/wipers/wiper-([lr])-pos-norm', (m) => { const w = s().wipers[m[1] === 'l' ? 0 : 1]; return w && pw() ? 0.5 - 0.5 * Math.cos(performance.now() / (900 / w)) : 0; });
    rw('ins/(left|center|right)/mode', (m) => s().irs[['left', 'center', 'right'].indexOf(m[1])]);
    // ---- flight controls / gear
    rw('controls/flight/elevator', () => clamp(fm.surf?.elevator ?? c().pitch ?? 0, -1, 1));
    rw('controls/flight/aileron', () => clamp(fm.surf?.aileron ?? c().roll ?? 0, -1, 1));
    rw('controls/flight/rudder', () => clamp(fm.surf?.rudder ?? c().yaw ?? 0, -1, 1));
    rw('controls/flight/aileron-trim', () => clamp(c().aileronTrim ?? 0, -1, 1), (m, v) => { c().aileronTrim = clamp(+v, -1, 1); });
    rw('controls/flight/rudder-trim', () => clamp(c().rudderTrim ?? 0, -1, 1), (m, v) => { c().rudderTrim = clamp(+v, -1, 1); });
    rw('fdm/jsbsim/fcs/stabilizer/trim-units', () => clamp(4 + (c().trim ?? 0) * 6, 0, 15));
    rw('controls/flight/flaps', () => clamp(c().flaps || 0, 0, 1));
    rw('fdm/jsbsim/fcs/flaps/cmd-detent-deg', () => Math.round((c().flaps || 0) * 30));
    rw('autopilot/autospoilers/step', () => this.sbLever(), (m, v) => this.setSb(+v));
    rw('controls/gear/gear-down', () => +((c().gear ?? 1) >= 0.5));
    rw('controls/gear/brake-(left|right)', () => clamp(c().brake || 0, 0, 1));
    rw('controls/gear/brake-parking', () => +!!c().parkingBrake, (m, v) => { c().parkingBrake = T(v); });
    rw('autopilot/autobrake/step', () => s().abStep, (m, v) => this.setAb(+v));
    rw('position/gear-agl-ft', () => r().agl ?? 0);
    rw('sim/model/hide-yoke', () => +!!cp.yokesHidden);
    rw('controls/seat/(captain|firstofficer)/position-norm', (m) => s().seat[m[1] === 'captain' ? 0 : 1]);
    // ---- AFDS / MCP (IT-AUTOFLIGHT)
    const mcp = cp.mcp;
    rw('it-autoflight/input/kts', () => mcp.spd, (m, v) => { mcp.spd = clamp(Math.round(+v), 100, 399); });
    rw('it-autoflight/input/mach', () => +(mcp.spd / 600).toFixed(3), (m, v) => { mcp.spd = clamp(Math.round(+v * 600), 100, 399); });
    rw('it-autoflight/input/kts-mach', () => +!!mcp.mach, (m, v) => { mcp.mach = T(v); });
    rw('it-autoflight/input/hdg', () => mcp.hdg, (m, v) => { mcp.hdg = wrap360(+v); this._set('ap.hdgBug', mcp.hdg); });
    rw('it-autoflight/input/alt', () => mcp.alt, (m, v) => { mcp.alt = clamp(Math.round(+v / 100) * 100, 0, 50000); this._set('ap.altTarget', mcp.alt); });
    rw('it-autoflight/input/vs', () => mcp.vs, (m, v) => { mcp.vs = clamp(Math.round(+v / 100) * 100, -8000, 6000); this._set('ap.vsTarget', clamp(mcp.vs, -3000, 3000)); });
    rw('it-autoflight/input/vs-abs', () => Math.abs(mcp.vs));
    rw('it-autoflight/input/bank-limit-sw', () => cp.bankSw ?? 0, (m, v) => { cp.bankSw = clamp(Math.round(+v), 0, 6); });
    rw('it-autoflight/input/fd([12])', (m) => +!!cp.fd[+m[1] - 1], (m, v) => { cp.fd[+m[1] - 1] = T(v); });
    rw('it-autoflight/input/athr-avail', () => +!!cp.at.arm, (m, v) => { cp.at.arm = T(v); if (!cp.at.arm) cp.at.on = false; });
    rw('it-autoflight/input/athr', () => +!!cp.at.on, (m, v) => { if (T(v)) { if (!cp.at.arm) { this.msg = 'A/T: önce A/T ARM'; return; } cp.at.on = true; cp.at.mode = 'SPD'; } else cp.at.on = false; });
    rw('it-autoflight/output/athr', () => +!!(cp.at.on && cp.at.arm));
    rw('it-autoflight/output/thr-mode', () => (cp.at.mode === 'N1' ? 2 : 0), (m, v) => { if (+v === 2) { if (!cp.at.arm) { this.msg = 'A/T: önce A/T ARM'; return; } cp.at.on = true; cp.at.mode = 'N1'; } else if (cp.at.arm) { cp.at.on = true; cp.at.mode = 'SPD'; } });
    rw('it-autoflight/input/ap([123])', (m) => +!!s().cmd[+m[1] - 1], (m, v) => this.cmd(+m[1] - 1, T(v)));
    rw('it-autoflight/output/ap([123])', (m) => +!!(s().cmd[+m[1] - 1] && ap().on));
    rw('it-autoflight/input/ap1-avail', () => +!cp._apDiscBar);
    rw('it-autoflight/output/apfd-on', () => +!!(ap().on || cp.fd[0] || cp.fd[1]));
    rw('it-autoflight/input/lat', () => this.latCode(), (m, v) => this.lat(+v));
    rw('it-autoflight/input/vert', () => this.vertCode(), (m, v) => this.vert(+v));
    rw('it-autoflight/output/lat', () => this.latCode());
    rw('it-autoflight/output/vert', () => this.vertCode());
    rw('it-autoflight/output/hdg-in-hld', () => +!!cp.hdgHold);
    rw('it-autoflight/output/lnav-arm', () => 0);
    rw('it-autoflight/output/loc-arm', () => +(ap().armLat === 'APR' || ap().armLat === 'NAV'));
    rw('it-autoflight/output/gs-arm', () => +!!ap().armGs);
    // ---- EFIS / instruments / radios
    rw('instrumentation/efis[n]/inputs/range-nm', (m) => cp.ndRange[ix(m)] ?? 40, (m, v) => { cp.ndRange[ix(m)] = clamp(+v, 10, 640); });
    rw('instrumentation/efis[n]/mfd/display-mode', (m) => NDMODES[(cp.ndMode ??= [2, 2])[ix(m)]]);
    rw('instrumentation/efis[n]/inputs/(wxr|sta|wpt|arpt|data|pos)', (m) => +!!s().nd[ix(m)][m[2]], (m, v) => { s().nd[ix(m)][m[2]] = T(v); });
    rw('instrumentation/altimeter[n]/setting-inhg', () => S().altimeter?.baro ?? 29.92, (m, v) => this._set('altimeter.baro', +v));
    rw('instrumentation/airspeed-indicator/indicated-speed-kt', () => (pw() ? r().ias || 0 : 0));
    rw('instrumentation/altimeter/indicated-altitude-ft', () => r().altitude || 0);
    rw('instrumentation/magnetic-compass/indicated-heading-deg', () => r().compass ?? r().heading ?? 0);
    rw('instrumentation/clock/indicated-hour', () => Math.floor((((cp.world?.time ?? 10.5) % 24) + 24) % 24));
    rw('instrumentation/clock/indicated-min', () => Math.floor(((((cp.world?.time ?? 10.5) % 1) + 1) % 1) * 60));
    rw('instrumentation/clock/et-knob', () => cp.etKnob ?? 0, (m, v) => { cp.etKnob = clamp(Math.round(+v), -1, 1); if (cp.etKnob === -1) cp.et = 0; });
    rw('instrumentation/clock/ET-display', () => Math.floor((cp.et || 0) / 60) * 100 + Math.floor((cp.et || 0) % 60));
    rw('instrumentation/clock/ET-sec', () => Math.floor((cp.et || 0) % 60));
    rw('instrumentation/comm[n]/frequencies/selected-mhz', (m) => (ix(m) === 2 ? s().vhfC[0] : S()[ix(m) ? 'com2' : 'com1']?.active ?? 118));
    rw('instrumentation/comm[n]/frequencies/standby-mhz', (m) => (ix(m) === 2 ? s().vhfC[1] : S()[ix(m) ? 'com2' : 'com1']?.standby ?? 118), () => {});
    rw('instrumentation/transponder/inputs/knob-mode', () => XPDR_FG[S().xpdr?.mode ?? 'SBY'] ?? 1, (m, v) => this._set('xpdr.mode', XPDR[Math.round(+v)] ?? 'SBY'));
    rw('instrumentation/transponder/id-code', () => +(S().xpdr?.code ?? 1200), (m, v) => this.xpdrCode(+v));
    // live: everything a pick writes animates (switch bats, knobs, covers, legends)
    for (const p of ['autopilot/autobrake/step', 'autopilot/autospoilers/step', 'controls/gear/brake-parking', 'controls/flight/flaps', 'controls/gear/gear-down',
      'controls/seat/captain/position-norm', 'controls/seat/firstofficer/position-norm', 'sim/model/hide-yoke']) P.markLive(p);
  }

  // ------------------------------------------------------------------------------------------- systems
  apuSelect(v) {
    const s = this.s;
    if (v === 2) {
      if (!s.bat) { this.msg = 'APU: önce BATTERY'; s.apuSel = 0; return; }
      s.apuStart = true; s.apuSel = 2; s.apuSpring = 1.2; // spring-loaded START -> ON
      return;
    }
    s.apuSel = v;
    if (v === 0) s.apuStart = false;
  }

  demSel(i, v) { this.s.dem[i] = clamp(Math.round(v), i === 0 || i === 3 ? -1 : 0, 2); }
  _demRun(i) {
    const s = this.s, d = s.dem[i];
    if (d === 0) return false;
    // 1 / 4: air-driven demand pumps (bleed air), AUX = electric; 2 / 3: electric (AC)
    const src = (i === 0 || i === 3) && d !== -1 ? this.bleedAir() : this.acPower();
    const want = d === 2 || d === -1 || (d === 1 && (!(s.edp[i] && this.eng[i].run) || (!this.fm.onGround && (this.fm.controls.flaps || 0) > 0)));
    return src && want;
  }
  hydPress() {
    const s = this.s;
    return [0, 1, 2, 3].map((i) => ((s.edp[i] && this.eng[i].run) || this._demRun(i) ? 3000 : 0));
  }

  // START switch (pull): starter valve open while N2 < 50 %, needs bleed air; the first engine of a side starts the
  // simulated spool, the second spools up alongside it
  startSwitch(i, on) {
    const s = this.s, e = this.eng[i], k = side(i), se = this.sys.eng?.[k];
    if (!on) { s.start[i] = false; if (e.lead && se?.starter && (se.n2 || 0) < 40) this._press(`engine${k + 1}.abort`); e.starting = e.run ? false : e.starting && s.fuelRun[i]; return; }
    if (e.run) return;
    if (!this.bleedAir()) { this.msg = `ENG ${i + 1} START: bleed havası yok (APU + APU BLEED, yer arabası ya da çalışan motor)`; s.start[i] = false; return; }
    s.start[i] = true;
    e.starting = true;
    e.lead = false;
    if (se && !se.running && !se.starter && (se.n2 || 0) < 20) {
      this._press(`engine${k + 1}.start`);
      if (!se.starter) { this.msg = `ENG ${i + 1} START: marş için güç yok`; s.start[i] = false; e.starting = false; return; }
      e.lead = true;
    }
  }

  fuelControl(i, run) {
    const s = this.s;
    s.fuelRun[i] = run;
    if (!run && this.eng[i].starting && !s.start[i]) this.eng[i].starting = false;
  }

  // split thrust levers: the systems get one lever per side (the higher of the pair), the outputs hook trims the
  // lower engine of a pair; a ganged move (keys, wheel, A/T) brings all four together again
  setLever(k, v) {
    const st = this.sys.state;
    if (!st?.engine) return;
    this.cp.at.on = false;
    if (!this.lev) this.lev = [0, 1, 2, 3].map(() => st.engine.throttle || 0);
    this.lev[k] = clamp(v, 0, 1);
    const L = this.lev;
    if (L.every((x) => Math.abs(x - L[0]) < 0.004)) return this.setAllLevers(L[0]);
    st.engine.levers = [Math.max(L[0], L[1]), Math.max(L[2], L[3])];
    this._set('engine.throttle', Math.max(...L));
    this._levT = st.engine.throttle;
  }
  setAllLevers(v) {
    this.lev = null;
    const st = this.sys.state;
    if (st?.engine) delete st.engine.levers;
    this._set('engine.throttle', clamp(v, 0, 1));
  }

  // per-engine thrust / N1 after every systems step (dead engines give nothing; split levers)
  _hookOutputs() {
    const sys = this.sys, deck = this;
    if (!sys || sys._b744Hook) return;
    sys._b744Hook = true;
    const orig = sys._writeOutputs.bind(sys);
    sys._writeOutputs = function () {
      orig();
      const fm = this.fm, thr = fm.jetThrust;
      if (!Array.isArray(thr) || thr.length < 4) return;
      const n1 = [];
      const alt = (fm.pos?.[1] || 0) * 3.28084;
      for (let k = 0; k < 4; k++) {
        const e = deck.eng[k], se = this.eng[side(k)];
        const g = e.g ?? 1, n1k = se.n1 > TFE731.n1Idle ? TFE731.n1Idle + (se.n1 - TFE731.n1Idle) * g : se.n1;
        const tk = g < 0.999 && se.n1 > 1 ? n1ThrustFrac(n1k, alt) / Math.max(1e-4, n1ThrustFrac(se.n1, alt)) : 1;
        thr[k] = fm.crashed ? 0 : se.thrust * tk * e.f;
        n1.push(n1k * e.f);
      }
      const avg = n1.reduce((a, b) => a + b, 0) / 4;
      Object.defineProperty(n1, 'valueOf', { value: () => avg, enumerable: false });
      fm.n1 = n1;
    };
  }

  sbLever() {
    const c = this.fm.controls;
    if (this.cp.sbArmed && !(c.speedbrake > 0.01)) return 1;
    return (c.speedbrake || 0) > 0.01 ? 1 + (c.speedbrake || 0) * 2 : 0;
  }

  // FG autospoilers step: 0 DOWN, 1 ARMED, 2 FLIGHT DETENT (half), 3 UP
  setSb(v) {
    const cp = this.cp, c = this.fm.controls;
    v = clamp(v, 0, 3);
    if (v < 0.5) { cp.sbArmed = false; c.speedbrake = 0; }
    else if (v < 1.5) { cp.sbArmed = true; c.speedbrake = 0; }
    else { cp.sbArmed = false; c.speedbrake = clamp((v - 1) / 2, 0, 1); }
  }

  setAb(v) {
    const s = this.s, cp = this.cp;
    s.abStep = clamp(Math.round(v), -2, 5);
    cp.autobrake = s.abStep === -2 ? -1 : s.abStep <= 0 ? 0 : Math.min(4, s.abStep === 5 ? 4 : s.abStep);
  }
  abName() { return AB[this.s.abStep + 2]; }

  xpdrCode(v) {
    // octal digits: carry on 8
    let n = Math.max(0, Math.round(v)), d = String(n).padStart(4, '0').split('').map(Number);
    for (let i = 3; i > 0; i--) if (d[i] > 7) { d[i] = 0; d[i - 1]++; }
    if (d[0] > 7) d = [0, 0, 0, 0];
    this._set('xpdr.code', d.join(''));
  }

  // A/P CMD L / C / R
  cmd(i, on) {
    const s = this.s, ap = this.sys.ap, cp = this.cp;
    if (on) {
      if (cp._apDiscBar) { this.msg = 'A/P: DISENGAGE çubuğu aşağıda'; return; }
      s.cmd[i] = true;
      if (!ap.on) this._press('ap.AP');
    } else {
      s.cmd[i] = false;
      if (!s.cmd.some(Boolean) && ap.on) this._press('ap.DISC');
    }
  }

  latCode() {
    const cp = this.cp, ap = this.sys.ap;
    if (cp.lnav) return 1;
    if (ap.lateral === 'NAV' || ap.lateral === 'APR') return 2;
    if (ap.lateral === 'HDG') return cp.hdgHold ? 3 : 0;
    return 9;
  }
  vertCode() {
    const cp = this.cp, ap = this.sys.ap;
    if (!ap.on && !cp.fd[0]) return 9;
    if (ap.vertical === 'GS') return 2;
    if (ap.vertical === 'ALT') return 0;
    if (cp.flch) return cp.vnav ? 3 : 4;
    if (cp.vsMode || ap.on) return 1;
    return 9;
  }

  // IT-AUTOFLIGHT lateral modes: 0 HDG SEL, 1 LNAV, 2 LOC, 3 HDG HOLD
  lat(v) {
    const cp = this.cp, ap = this.sys.ap;
    const apOn = () => { if (!ap.on) { this.s.cmd[0] = true; this._press('ap.AP'); } };
    if (v === 0 || v === 3) {
      apOn(); cp.lnav = false; cp.hdgHold = v === 3;
      if (v === 3) { cp.mcp.hdg = wrap360(cp._r?.heading ?? cp.mcp.hdg); this._set('ap.hdgBug', cp.mcp.hdg); }
      if (ap.lateral !== 'HDG') this._press('ap.HDG');
    } else if (v === 1) { this.ensureDest(); apOn(); cp._lnav(); }
    else if (v === 2) { cp.lnav = false; apOn(); this._press('ap.NAV'); }
  }
  // vertical: 0 ALT HOLD, 1 V/S, 2 G/S (APP), 3 VNAV (= FLCH to the MCP altitude), 4 FLCH SPD
  vert(v) {
    const cp = this.cp, ap = this.sys.ap;
    cp.vnav = v === 3;
    if (v === 0) { if (!ap.on) { this.s.cmd[0] = true; this._press('ap.AP'); } cp.flch = false; cp.vsMode = false; if (ap.vertical !== 'ALT') this._press('ap.ALT'); }
    else if (v === 1) cp._vsMode();
    else if (v === 2) { cp.lnav = false; if (!ap.on) { this.s.cmd[0] = true; this._press('ap.AP'); } this._press('ap.APR'); }
    else if (v === 3 || v === 4) cp._flch();
  }

  // LNAV target: the nearest airport more than 20 km away (the departure airport excluded); CDU RTE / LEGS cycles it
  ensureDest(next = false) {
    const cp = this.cp, P = this.fm.pos, aps = cp.world?.airports || [];
    if (!aps.length) return null;
    const far = aps.filter((a) => Math.hypot(a.x - P[0], a.z - P[2]) > 20000).sort((a, b) => Math.hypot(a.x - P[0], a.z - P[2]) - Math.hypot(b.x - P[0], b.z - P[2]));
    if (!far.length) return null;
    if (!cp.dest || next) { const i = next && cp.dest ? (far.indexOf(cp.dest) + 1) % far.length : 0; cp.dest = far[i]; }
    return cp.dest;
  }

  toga() {
    const cp = this.cp;
    if (!cp.at.arm) { this.msg = 'TO/GA: A/T ARM kapalı'; return; }
    cp.at.on = true; cp.at.mode = 'N1';
    if (!this.fm.onGround && this.sys.ap.on) cp._flch();
    cp._click();
  }

  pitchMode() {
    const cp = this.cp, ap = this.sys.ap;
    if (!ap.on && !cp.fd[0]) return '';
    if (ap.vertical === 'GS') return 'G/S';
    if (ap.vertical === 'ALT') return 'ALT';
    if (cp.flch) return cp.vnav ? 'VNAV SPD' : 'FLCH SPD';
    if (ap.on) return 'V/S';
    return '';
  }
  rollMode() {
    const cp = this.cp, ap = this.sys.ap;
    if (!ap.on) return '';
    if (cp.lnav) return 'LNAV';
    if (ap.lateral === 'NAV' || ap.lateral === 'APR') return 'LOC';
    if (ap.lateral === 'HDG') return cp.hdgHold ? 'HDG HOLD' : 'HDG SEL';
    return 'ATT';
  }

  doorState() { return { flightDeck: false, winL: false, winR: false, cargo: (this.cp.ac?.doorCmd ?? 0) > 0 }; }

  // EICAS messages: [text, 'w' warning | 'c' caution | 'a' advisory / memo]
  cas(r) {
    const s = this.s, st = this.sys.state, fm = this.fm, c = fm.controls, out = [];
    const gnd = fm.onGround, thr = st.engine?.throttle || 0;
    const anyRun = this.eng.some((e) => e.run);
    if (gnd && thr > 0.55) {
      const fn = fm.spec.flapNotches, fi = c.flaps || 0;
      if (fi < fn[3] - 0.01 || fi > fn[4] + 0.01) out.push(['CONFIG FLAPS', 'w']);
      if (c.parkingBrake) out.push(['CONFIG PARK BRK', 'w']);
      if ((c.speedbrake || 0) > 0.05) out.push(['CONFIG SPOILERS', 'w']);
    }
    if (r.gearHorn || (!gnd && (r.agl || 999) < 800 && (fm.gearPos ?? 1) < 0.9 && thr < 0.2)) out.push(['CONFIG GEAR', 'w']);
    if (r.stall || r.stickShaker) out.push(['STALL', 'w']);
    for (let i = 0; i < 4; i++) if (!this.eng[i].run && !this.eng[i].starting && !gnd) out.push([`ENG ${i + 1} SHUTDOWN`, 'c']);
    if (!s.bat) out.push(['BATTERY OFF', 'c']);
    if (s.bat && anyRun) for (let i = 0; i < 4; i++) if (!this.genOn(i) && this.eng[i].run) out.push([`ELEC GEN OFF ${i + 1}`, 'c']);
    if (anyRun) for (let i = 0; i < 4; i++) if (this.eng[i].run && !s.pump[i].some(Boolean)) out.push([`FUEL PRESS ENG ${i + 1}`, 'c']);
    const hp = this.hydPress();
    if (anyRun) for (let i = 0; i < 4; i++) if (hp[i] < 1500 && this.eng[i].run) out.push([`HYD PRESS SYS ${i + 1}`, 'c']);
    if (!gnd && !s.yd.every(Boolean)) out.push(['YAW DAMPER', 'c']);
    if ((c.speedbrake || 0) > 0.05 && !gnd && thr > 0.3) out.push(['SPEEDBRAKE EXT', 'c']);
    if ((r.fuelTotalLbs || 0) * 0.4536 < 12000) out.push(['FUEL QTY LOW', 'c']);
    if (this.cp.at.arm && !this.cp.at.on && !gnd && thr > 0.1 && this._atWas) out.push(['AUTOTHROT DISC', 'c']);
    if (s.irs.some((m) => m === 1)) out.push(['IRS ALIGN MODE', 'a']);
    if (s.wh.some((w) => !w) && s.bat) out.push(['WINDOW HEAT', 'a']);
    if (s.pack.every((p) => !p) && anyRun) out.push(['PACKS OFF', 'a']);
    if (c.parkingBrake) out.push(['PARK BRAKE SET', 'a']);
    if (s.apu >= 1) out.push(['APU RUNNING', 'a']);
    else if (s.apuStart) out.push(['APU STARTING', 'a']);
    if (s.ext.some(Boolean)) out.push(['EXT POWER ON', 'a']);
    if (this.cp.sbArmed) out.push(['SPEEDBRAKE ARMED', 'a']);
    if (s.seatbelt) out.push(['SEATBELTS ON', 'a']);
    if (s.abStep === -2) out.push(['AUTOBRAKES RTO', 'a']);
    else if (s.abStep > 0) out.push([`AUTOBRAKES ${this.abName()}`, 'a']);
    if (this.cp.ac?.doorCmd) out.push(['FWD CARGO DOOR', 'a']);
    return out;
  }

  update(dt, r) {
    const s = this.s, st = this.sys.state, sys = this.sys, fm = this.fm;
    if (!st) return;
    if (st !== this._st) { // systems reset (new flight): re-seed the deck
      this.reset(sys.mode || (sys.eng?.[0]?.running ? 'ready' : 'cold'));
      this.cp.props.vals?.clear?.();
      this._st = st;
      this.setAb(-1);
    }
    if (!(dt > 0)) return;
    // ---- electrical: battery + AC sources -> the sim bus; IDGs -> the sides' generators
    if (!this.extAvail()) s.ext = [false, false];
    st.electrical.battery = s.bat;
    st.electrical.gen1 = (s.genCtl[0] && !s.drive[0] && this.eng[0].run) || (s.genCtl[1] && !s.drive[1] && this.eng[1].run);
    st.electrical.gen2 = (s.genCtl[2] && !s.drive[2] && this.eng[2].run) || (s.genCtl[3] && !s.drive[3] && this.eng[3].run);
    st.electrical.avionics = s.bat || this.acPower();
    // APU: START -> ~50 s spool, runs while the selector is ON
    if (s.apuSel === 0 || !s.bat) { s.apuStart = false; s.apu = approach(s.apu, 0, dt / 20); }
    else if (s.apuStart || s.apu > 0) { s.apu = approach(s.apu, 1, dt / 50); if (s.apu >= 1) s.apuStart = false; }
    if (s.apuSpring > 0 && (s.apuSpring -= dt) <= 0 && s.apuSel === 2) s.apuSel = 1;
    sys.extPower = (s.apu >= 1 && s.apuGen.some(Boolean)) || s.ext.some(Boolean);
    // ---- split levers: a ganged move (keys, wheel, A/T) brings all four together again
    if (this.lev && Math.abs((st.engine.throttle || 0) - (this._levT ?? -1)) > 1e-3) { this.lev = null; delete st.engine.levers; }
    for (let k = 0; k < 4; k++) {
      const e = this.eng[k], L = this.lev, sl = L ? Math.max(L[k & 2], L[(k & 2) + 1]) : 0;
      e.g = approach(e.g ?? 1, L && sl > 0.01 ? clamp(L[k] / sl, 0, 1) : 1, dt * 0.3);
    }
    // ---- engines: FUEL CONTROL -> the side's fuel, START switches -> starter, per-engine spool fraction
    for (let k = 0; k < 2; k++) {
      const a = this.eng[2 * k], b = this.eng[2 * k + 1], se = sys.eng[k], es = st[`engine${k + 1}`];
      es.fuel = s.fuelRun[2 * k] || s.fuelRun[2 * k + 1];
      es.ign = s.conIgn && (a.run || b.run);
      if (se.starter && !a.starting && !b.starting && !a.run && !b.run) { a.starting = b.starting = true; a.lead = b.lead = true; s.start[2 * k] = s.start[2 * k + 1] = true; } // started elsewhere (keys)
      for (const [j, e] of [[2 * k, a], [2 * k + 1, b]]) {
        if (e.lead && e.starting && se.starter) e.f = 1; // cranking on the side's starter
        else if (e.starting && s.start[j] && !s.fuelRun[j] && !e.run && se.n2 > 30) e.f = approach(e.f, 0.42, dt / 14); // second engine of a side: motoring on its starter (N2 ~25 %)
        else if (s.fuelRun[j] && se.lit && (e.starting || e.run)) e.f = e.lead && se.n2 < 50 ? 1 : approach(e.f, 1, dt / 25);
        else e.f = approach(e.f, 0, dt / (s.fuelRun[j] ? 30 : 12));
        if (e.f > 0.97 && se.running) { e.run = true; e.starting = false; }
        if (e.f < 0.5 || !se.running) e.run = e.f > 0.97 && se.running;
        // START switch released by the starter cut-out (~50 % N2) or a failed start
        if (s.start[j] && ((e.run && se.n2 > 50) || (e.lead && !se.starter && !se.lit))) { s.start[j] = false; if (!e.run) e.starting = false; }
        if (!s.start[j] && !s.fuelRun[j] && !e.run) e.starting = false;
        if (!se.starter && se.n2 > 50) e.lead = false;
      }
    }
    // ---- hydraulics: demand / aux pumps -> the sim's auxiliary pump
    const aux = [0, 1, 2, 3].some((i) => this._demRun(i));
    if (!!st.hydraulics?.auxPump !== aux) this._set('hydraulics.auxPump', aux);
    // probe heat: automatic with an engine running
    const ph = !!r.powered && this.eng.some((e) => e.run);
    if (!!st.pitotHeat !== ph) this._set('pitotHeat', ph);
    // IRS: ALIGN (~30 s here) -> NAV
    for (let i = 0; i < 3; i++) {
      if (s.irs[i] === 1 && s.bat) { s.irsT[i] += dt; if (s.irsT[i] > 30) { s.irs[i] = 2; s.irsT[i] = 0; } }
    }
    for (let i = 0; i < 2; i++) s.seat[i] = approach(s.seat[i], s.seatT[i], dt / 3);
    this._atWas = this.cp.at.on || (this._atWas && !this.fm.onGround);
    if (this.cp.ac) this.cp.ac.logoOn = s.logo && !!r.powered;
    if (this.cp.etKnob === 1) this.cp.et = (this.cp.et || 0) + dt;
  }

  // ------------------------------------------------------------------------------------------- FG Nasal
  nasal(script, dir = 1) {
    const cp = this.cp, c = this.fm.controls, s = this.s;
    let m;
    if ((m = /flapsDown\((-?\d)\)/.exec(script))) { const N = this.fm.spec.flapNotches, i = clamp(cp.flapIdx() + +m[1], 0, N.length - 1); c.flaps = N[i]; return; }
    if ((m = /gearDown\((-?\d)\)/.exec(script))) {
      const down = +m[1] > 0;
      if (!down && this.fm.onGround) { this.msg = 'İniş takımı: yerde kilitli'; return; }
      c.gear = down ? 1 : 0; this._set('gear.handle', down ? 'DOWN' : 'UP');
      return;
    }
    if (/toggleRevThrust/.test(script)) {
      const st = this.sys.state, rev = (st.engine?.reverse || 0) > 0.5;
      if (!rev && (st.engine?.throttle || 0) > 0.05) { this.msg = 'Reverse: önce gaz kolları IDLE'; return; }
      if (!rev && !this.fm.onGround) { this.msg = 'Reverse: yalnız yerde'; return; }
      this._set('engine.reverse', rev ? 0 : 1);
      return;
    }
    if ((m = /setSecondaryEICASPage\("(\w+)"\)/.exec(script))) { cp.mfdPage = PAGES[m[1]] || 'eng'; return; }
    if (/showSecondaryEICAS/.test(script)) { cp.mfdPage = PAGE_CYCLE[(PAGE_CYCLE.indexOf(cp.mfdPage) + 1) % PAGE_CYCLE.length]; return; }
    if (/push_batt_sw/.test(script)) { s.bat = !s.bat; return; }
    if ((m = /push_utility\((\d)\)/.exec(script))) { s.util[+m[1]] = !s.util[+m[1]]; return; }
    if ((m = /push_ext_apu\('(ext|apu)',\s*(\d)\)/.exec(script))) {
      const k = +m[2];
      if (m[1] === 'ext') { if (!s.ext[k] && !this.extAvail()) { this.msg = 'EXT PWR: yer gücü yok (yalnız park halinde)'; return; } s.ext[k] = !s.ext[k]; }
      else { if (!s.apuGen[k] && s.apu < 1) { this.msg = 'APU GEN: APU çalışmıyor'; return; } s.apuGen[k] = !s.apuGen[k]; }
      return;
    }
    if ((m = /push_bus_tie\((\d)\)/.exec(script))) { s.busTie[+m[1]] = !s.busTie[+m[1]]; return; }
    if ((m = /push_drive_disc\((\d)\)/.exec(script))) { s.drive[+m[1]] = true; this.msg = `DRIVE DISC ${+m[1] + 1}: IDG ayrıldı (yerde bakım ile geri bağlanır)`; return; }
    if ((m = /push_gen_cont\((\d)\)/.exec(script))) { s.genCtl[+m[1]] = !s.genCtl[+m[1]]; return; }
    if ((m = /turn_apu_sw\((-?\d)\)/.exec(script))) { this.apuSelect(clamp(s.apuSel + +m[1], 0, 2)); return; }
    if ((m = /hyd_sys\[(\d)\]\.dem_sw\((-?\d)\)/.exec(script))) { this.demSel(+m[1], s.dem[+m[1]] + +m[2]); return; }
    if ((m = /hyd_sys\[(\d)\]\.edp_sw\(\)/.exec(script))) { s.edp[+m[1]] = !s.edp[+m[1]]; return; }
    if ((m = /(captain|firstofficer)_seat\.toggle/.exec(script))) { const i = m[1] === 'captain' ? 0 : 1; s.seatT[i] = s.seatT[i] > 0.5 ? 0 : 1; return; }
    void dir;
  }

  efis(fn, v, sideIx = 0) {
    const cp = this.cp;
    if (fn === 'range') { const i = RANGES.indexOf(cp.ndRange[sideIx]); cp.ndRange[sideIx] = RANGES[clamp((i < 0 ? 2 : i) + (v > 0 ? 1 : -1), 0, RANGES.length - 1)]; }
    else if (fn === 'mode') { (cp.ndMode ??= [2, 2])[sideIx] = (cp.ndMode[sideIx] + (v > 0 ? 1 : 3)) % 4; }
  }

  // ------------------------------------------------------------------------------------------- hit zones
  bind() {
    const THREE = this.cp.THREE; // (no three.js import: the systems part runs headless in _shots/b744pit/coldstart.mjs)
    const cp = this.cp, P = cp.props, sys = this.sys, s = this.s;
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
    // every property a pick writes animates live (switch bats, knobs, covers)
    for (const n of cp.fgNodes) for (const a of n.userData.fg || []) {
      if (/^(pick|knob|slider)$/.test(a.t)) for (const act of a.act || []) for (const b of act.b || []) if (b.p) P.markLive(b.p);
    }
    // ---- FG picks / knobs / sliders grouped by (instance, actions)
    const groups = new Map();
    for (const n of cp.fgNodes) {
      const picks = (n.userData.fg || []).filter((a) => /^(pick|knob|slider)$/.test(a.t));
      if (!picks.length) continue;
      const acts = picks.flatMap((a) => a.act || []);
      const key = n.userData.inst + '|' + JSON.stringify(acts);
      let G = groups.get(key);
      if (!G) groups.set(key, (G = { inst: n.userData.inst, obj: n.userData.obj, nodes: [], acts, knob: picks.some((a) => a.t !== 'pick') }));
      G.nodes.push(n);
    }
    let nZones = 0;
    for (const G of groups.values()) {
      const b = new THREE.Box3();
      for (const n of G.nodes) { const bb = cp.fgBoxes.get(n); if (bb) b.union(bb); }
      if (b.isEmpty()) continue;
      if (/seat$/.test(G.obj)) { const cc = b.getCenter(new THREE.Vector3()); b.setFromCenterAndSize(cc.setY(b.max.y - 0.12), new THREE.Vector3(0.16, 0.14, 0.1)); } // seat: the headrest
      if (b.getSize(new THREE.Vector3()).length() > 0.6) continue;
      const ctl = this._ctl(G);
      if (!ctl) continue;
      cp._hitBox(b, ctl, { pad: 0.004 });
      nZones++;
    }
    // ---- static switches without FG picks: own zones
    const own = (obj, ctl, opts) => { const b = box(null, obj); if (b) cp._hitBox(b, ctl, opts); };
    const tog = (label, get, set, guide) => ({ label: () => `${label}: ${typeof get() === 'string' ? get() : ON(get())}`, guide, click: () => { set(!get()); cp._click(); } });
    own(/^windowheat\.l\.[lu]$/, tog('WINDOW HEAT L', () => s.wh[0], (v) => { s.wh[0] = v; }, 'Window heat'));
    own(/^windowheat\.r\.[lu]$/, tog('WINDOW HEAT R', () => s.wh[1], (v) => { s.wh[1] = v; }, 'Window heat R'));
    own(/^yawdamper\.u\.[lu]$/, tog('YAW DAMPER UPR', () => s.yd[0], (v) => { s.yd[0] = v; }, 'Yaw dampers'));
    own(/^yawdamper\.l\.[lu]$/, tog('YAW DAMPER LWR', () => s.yd[1], (v) => { s.yd[1] = v; }, 'Yaw dampers L'));
    ['l', 'c', 'r'].forEach((k, i) => own(`irs.${k}`, {
      label: () => `IRS ${k.toUpperCase()}: ${IRS[s.irs[i]]}${s.irs[i] === 1 ? ` (${Math.round(30 - s.irsT[i])} s)` : ''}`, guide: i === 0 ? 'IRS' : undefined, cursor: 'ew-resize',
      click: (p, e = {}) => { s.irs[i] = clamp(s.irs[i] + (e.shiftKey ? -1 : 1), 0, 3); s.irsT[i] = 0; cp._click(); },
      wheel: (d) => { s.irs[i] = clamp(s.irs[i] + (d > 0 ? 1 : -1), 0, 3); s.irsT[i] = 0; },
    }));
    own('light.wing', tog('WING lights', () => s.wing, (v) => { s.wing = v; }));
    own('light.storm', tog('STORM lights', () => s.storm, (v) => { s.storm = v; }));
    own('light.dome', tog('DOME light', () => !!cp.dome, (v) => { cp.dome = v; }));
    for (let i = 0; i < 4; i++) own(new RegExp(`^eec\\.${i + 1}\\.[lu]$`), tog(`EEC MODE ${i + 1}`, () => (s.eec[i] ? 'NORM' : 'ALTN'), () => { s.eec[i] = !s.eec[i]; }));
    own('btn.vnav', { label: () => `VNAV (FLCH ile MCP irtifasına)${cp.vnav && cp.flch ? ': ON' : ''}`, guide: 'VNAV', click: () => { this.vert(3); cp._click(); } });
    own('btn.eicas.hyd', { label: () => 'EICAS sayfası: HYD', guide: 'EICAS HYD', click: () => { cp.mfdPage = 'hyd'; cp._click(); } });
    own('btn.eicas.ecs', { label: () => 'EICAS sayfası: ECS', click: () => { cp.mfdPage = 'air'; cp._click(); } });
    own('stby.alt.knob', { label: () => `Yedek altimetre BARO: ${(sys.state.altimeter?.baro ?? 29.92).toFixed(2)} inHg (tekerlek · tık: STD)`, guide: 'Altimeter setting', cursor: 'ew-resize',
      click: () => { this._press('altimeter.std'); cp._click(); }, wheel: (d) => this._set('altimeter.baro', clamp((sys.state.altimeter?.baro ?? 29.92) + (d > 0 ? 0.01 : -0.01), 27.5, 31.5)) });
    // ---- yokes: the hub hides / shows both (MSFS-like)
    for (const obj of ['left_yoke', 'right_yoke']) {
      const yb = box('interior', obj);
      if (!yb) continue;
      const cc = yb.getCenter(new THREE.Vector3());
      cp._hitBox(new THREE.Box3().setFromCenterAndSize(cc, new THREE.Vector3(0.06, 0.05, 0.05)), { label: () => (cp.yokesHidden ? 'Yoke: göster' : 'Yoke: gizle'), click: () => { cp.yokesHidden = !cp.yokesHidden; cp._click(); } });
    }
    cp.fgZones = nZones;
  }

  // one FG pick group -> control
  _ctl(G) {
    const cp = this.cp, inst = G.inst, P = cp.props, sys = this.sys, s = this.s;
    const objs = G.nodes.map((n) => n.userData.obj);
    const obj = objs.slice().sort()[0];
    const nm = NAME(inst, obj);
    if (nm === null) return null;
    const guide = objs.map((o) => GUIDE[inst === 'interior' || inst === 'overhead' ? o : inst + '|' + o]).find(Boolean);
    const acts = G.acts;
    const val = () => VALUE(this, inst, obj);
    const label = () => { const v = val(); return `${nm}${v !== '' ? ': ' + v : ''}`; };
    const efisSide = /\.R$/.test(obj) ? 1 : 0;
    // ---- own behaviour
    let m;
    if ((m = /^btn\.(nd\.mode|nd\.range)\.([LR])$/.exec(obj))) {
      const k = m[2] === 'R' ? 1 : 0, fn = m[1] === 'nd.mode' ? 'mode' : 'range';
      return { label, guide, cursor: 'ew-resize', click: (p, e = {}) => { this.efis(fn, e.shiftKey ? -1 : 1, k); cp._click(); }, wheel: (d) => this.efis(fn, d, k) };
    }
    if ((m = /^radio_swap_freq(\d)$/.exec(obj))) {
      const k = +m[1];
      return { label, guide: k === 0 ? 'VHF swap' : undefined, click: () => { if (k === 2) s.vhfC.reverse(); else this._press(`com${k + 1}.swap`); cp._click(); } };
    }
    if ((m = /^sw\.radio_freq(\d)\.(inn|out)$/.exec(obj))) {
      const k = +m[1], step = m[2] === 'out' ? 1 : 0.025;
      const adj = (d) => { if (k === 2) s.vhfC[1] = clamp(+(s.vhfC[1] + d * step).toFixed(3), 118, 136.975); else try { sys.adjust(`com${k + 1}.standby`, d * step); } catch (e) { void e; } };
      return { label, guide: k === 0 && m[2] === 'out' ? 'VHF' : undefined, cursor: 'ew-resize', click: (p, e = {}) => { adj(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => adj(d > 0 ? 1 : -1) };
    }
    if (obj === 'sw.trsp.code') {
      const adj = (d, e = {}) => { const code = String(sys.state.xpdr?.code ?? '1200').split('').map(Number), i = e.shiftKey ? 2 : 3; code[i] = (code[i] + (d > 0 ? 1 : 7)) % 8; this._set('xpdr.code', code.join('')); };
      return { label, guide: 'Transponder code', cursor: 'ew-resize', click: (p, e = {}) => { adj(1, e); cp._click(); }, wheel: (d, e) => adj(d, e) };
    }
    if (obj === 'btn.speed') {
      const adj = (d) => { cp.mcp.spd = clamp(cp.mcp.spd + d, 100, 399); };
      return { label, guide, cursor: 'ew-resize', click: (p, e = {}) => { adj(e.shiftKey ? -10 : 1); cp._click(); }, wheel: (d, e = {}) => adj((d > 0 ? 1 : -1) * (e.shiftKey ? 10 : 1)) };
    }
    if (obj === 'sw.trsp.mode') {
      const M = ['OFF', 'SBY', 'ON', 'ALT'];
      const adj = (d) => this._set('xpdr.mode', M[clamp(M.indexOf(sys.state.xpdr?.mode ?? 'SBY') + d, 0, 3)]);
      return { label, guide, cursor: 'ew-resize', click: (p, e = {}) => { adj(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => adj(d > 0 ? 1 : -1) };
    }
    if (obj === 'speedbrake') {
      const adj = (d) => this.setSb(Math.round(this.sbLever()) + d);
      return { label, guide, cursor: 'ns-resize', click: (p, e = {}) => { adj(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => adj(d > 0 ? -1 : 1) };
    }
    if (obj === 'flap_handle') {
      const adj = (d) => this.nasal(`controls.flapsDown(${d})`);
      return { label, guide, cursor: 'ns-resize', click: (p, e = {}) => { adj(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => adj(d > 0 ? -1 : 1) };
    }
    if (obj === 'gear.lever') {
      const c = this.fm.controls;
      return { label, guide, click: () => { this.nasal(`controls.gearDown(${(c.gear ?? 1) >= 0.5 ? 0 : 1})`); cp._click(); } };
    }
    if ((m = /^throttle_eng\.(\d)$/.exec(obj))) {
      // wheel / drag: all four levers together (Shift: this lever only) · Shift+click: TO/GA
      const k = +m[1] - 1, thr = () => sys.state.engine?.throttle || 0;
      const move = (dv, e = {}) => { cp.at.on = false; if (e.shiftKey) this.setLever(k, this.lever(k) + dv); else this.setAllLevers(thr() + dv); };
      return { label: () => `Thrust levers: %${Math.round(thr() * 100)}${this.lev ? ` (${this.lev.map((x) => Math.round(x * 100)).join(' / ')})` : ''} — tekerlek / sürükle: dördü · Shift: yalnız ${k + 1} · Shift+tık: TO/GA`,
        guide: k === 0 ? ['Thrust levers', 'TO/GA'] : undefined, cursor: 'ns-resize',
        drag: (dy) => move(-dy * 0.005, this._shift ? { shiftKey: true } : {}), wheel: (d, e) => move(d * 0.05, e), click: (p, e = {}) => { this._shift = !!e.shiftKey; if (e.shiftKey && !e.altKey) this.toga(); } };
    }
    if (obj === 'btn.ap.disengage') return { label, guide: 'A/P DISENGAGE', click: () => { cp._apDiscBar = !cp._apDiscBar; if (cp._apDiscBar) { s.cmd = [false, false, false]; if (sys.ap.on) this._press('ap.DISC'); } cp._click(); } };
    if (obj === 'btn.app') return { label, guide: 'APP', click: () => { this.vert(2); cp._click(); } };
    if (/^Btn\.|^btn\./.test(obj) && /^CDU\d?$/.test(inst)) {
      const k = obj.replace(/^Btn\./i, '');
      if (/^(rte|legs|dep-?arr|prog|RTE|LEGS|DEP|PROG)/i.test(k)) return { label: () => `${nm} (LNAV hedefi: ${cp.dest?.id ?? '—'} · tık: sonraki)`, click: () => { this.ensureDest(true); cp._click(); } };
    }
    if (/^(pfdScreen|ndScreen[LR]|Upper-EICAS-Screen)$/.test(obj)) return null; // FG popup displays
    if (obj === 'captainseat' || obj === 'firstofficerseat') return { label, click: () => { this._exec(acts, 1); cp._click(); } };
    if (!acts.length) return null;
    const adjusts = acts.some((a) => (a.b || []).some((b) => b.cmd === 'property-adjust')) || acts.some((a) => a.btn === 'inc');
    return {
      label, guide, cursor: adjusts ? 'ew-resize' : undefined,
      click: (p, e = {}) => { this._exec(acts, e.shiftKey || (adjusts && p && p.x < -0.004) ? -1 : 1); cp._click(); },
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
  // overhead: electrical / APU
  stbypwr: 'STANDBY POWER', apu: 'APU selector (OFF / ON / START)', 'utility.l': 'UTILITY L', 'utility.r': 'UTILITY R', 'ext.pwr.1': 'EXT PWR 1', 'ext.pwr.2': 'EXT PWR 2',
  'elec.apugen.1': 'APU GEN 1', 'elec.apugen.2': 'APU GEN 2', battery: 'BATTERY', 'battery.cover': 'BATTERY kapağı',
  'elec.bus.1': 'BUS TIE 1', 'elec.bus.2': 'BUS TIE 2', 'elec.bus.3': 'BUS TIE 3', 'elec.bus.4': 'BUS TIE 4',
  'elec.drive.1': 'DRIVE DISC 1', 'elec.drive.2': 'DRIVE DISC 2', 'elec.drive.3': 'DRIVE DISC 3', 'elec.drive.4': 'DRIVE DISC 4',
  'elec.drive.1.cover': 'DRIVE DISC 1 kapağı', 'elec.drive.2.cover': 'DRIVE DISC 2 kapağı', 'elec.drive.3.cover': 'DRIVE DISC 3 kapağı', 'elec.drive.4.cover': 'DRIVE DISC 4 kapağı',
  'elec.gen.1': 'GEN CONT 1', 'elec.gen.2': 'GEN CONT 2', 'elec.gen.3': 'GEN CONT 3', 'elec.gen.4': 'GEN CONT 4',
  // engines
  'auto-ignition': 'AUTO IGNITION (1 / BOTH / 2)', 'con.ign': 'CON IGNITION', 'starter.1': 'ENGINE START 1', 'starter.2': 'ENGINE START 2', 'starter.3': 'ENGINE START 3', 'starter.4': 'ENGINE START 4',
  autostart: 'AUTOSTART', 'fire.1': 'ENG 1 FIRE handle', 'fire.2': 'ENG 2 FIRE handle', 'fire.3': 'ENG 3 FIRE handle', 'fire.4': 'ENG 4 FIRE handle',
  // fuel
  'fuel-to-remain': 'FUEL TO REMAIN', jettisonSelector: 'FUEL JETTISON (OFF / A / B)', 'jettison.l': 'JETTISON NOZZLE L', 'jettison.r': 'JETTISON NOZZLE R',
  xfer: 'TRANSFER MAIN 1 & 4', 'xfeed.1': 'CROSSFEED 1', 'xfeed.2': 'CROSSFEED 2', 'xfeed.3': 'CROSSFEED 3', 'xfeed.4': 'CROSSFEED 4', 'xfeed.2.cover': 'CROSSFEED 2 kapağı', 'xfeed.3.cover': 'CROSSFEED 3 kapağı',
  'fuel_stab.l': 'STAB PUMP L', 'fuel_stab.r': 'STAB PUMP R', 'pump.0.l': 'CTR L OVRD/JETT PUMP', 'pump.0.r': 'CTR R OVRD/JETT PUMP',
  'pump.1.fwd': 'MAIN 1 FWD PUMP', 'pump.1.aft': 'MAIN 1 AFT PUMP', 'pump.2.fwd': 'MAIN 2 FWD PUMP', 'pump.2.aft': 'MAIN 2 AFT PUMP', 'pump.3.fwd': 'MAIN 3 FWD PUMP', 'pump.3.aft': 'MAIN 3 AFT PUMP', 'pump.4.fwd': 'MAIN 4 FWD PUMP', 'pump.4.aft': 'MAIN 4 AFT PUMP',
  'ovrd.2.fwd': 'MAIN 2 FWD OVRD/JETT', 'ovrd.2.aft': 'MAIN 2 AFT OVRD/JETT', 'ovrd.3.fwd': 'MAIN 3 FWD OVRD/JETT', 'ovrd.3.aft': 'MAIN 3 AFT OVRD/JETT',
  // anti-ice / wipers
  'anti.ice.1': 'NACELLE ANTI-ICE 1', 'anti.ice.2': 'NACELLE ANTI-ICE 2', 'anti.ice.3': 'NACELLE ANTI-ICE 3', 'anti.ice.4': 'NACELLE ANTI-ICE 4', 'anti.ice.wing': 'WING ANTI-ICE',
  'wiper.l': 'WIPER L', 'wiper.r': 'WIPER R',
  // air
  'pack.1': 'PACK 1', 'pack.2': 'PACK 2', 'pack.3': 'PACK 3', 'pass.temp': 'PASSENGER TEMP', 'flt.deck.temp': 'FLIGHT DECK TEMP', 'cargo.temp': 'CARGO TEMP', 'equip.cooling': 'EQUIP COOLING',
  'pack.hi.flow': 'HI FLOW', 'bleed.1': 'ENGINE BLEED 1', 'bleed.2': 'ENGINE BLEED 2', 'bleed.3': 'ENGINE BLEED 3', 'bleed.4': 'ENGINE BLEED 4', 'bleed.apu': 'APU BLEED',
  'isln.l': 'ISOLATION VALVE L', 'isln.r': 'ISOLATION VALVE R',
  // hydraulics
  'dem_pump_sw.1': 'DEMAND PUMP 1 (AUX / OFF / AUTO / ON)', 'dem_pump_sw.2': 'DEMAND PUMP 2', 'dem_pump_sw.3': 'DEMAND PUMP 3', 'dem_pump_sw.4': 'DEMAND PUMP 4 (AUX / OFF / AUTO / ON)',
  'hyd.eng.1': 'ENGINE HYD PUMP 1', 'hyd.eng.2': 'ENGINE HYD PUMP 2', 'hyd.eng.3': 'ENGINE HYD PUMP 3', 'hyd.eng.4': 'ENGINE HYD PUMP 4',
  // lights
  'light.inbd.l': 'LANDING INBD L', 'light.inbd.r': 'LANDING INBD R', 'light.outbd.l': 'LANDING OUTBD L', 'light.outbd.r': 'LANDING OUTBD R',
  'light.rwy.l': 'RUNWAY TURNOFF L (+ TAXI)', 'light.rwy.r': 'RUNWAY TURNOFF R (+ TAXI)', 'light.beacon': 'BEACON', 'light.nav': 'NAV lights', 'light.strobe': 'STROBE lights', 'light.logo': 'LOGO lights',
  'light.glare.flood': 'GLARESHIELD flood', 'light.ovhd': 'OVERHEAD panel light', 'cpt.panel.light': 'PANEL light',
  // clock
  'ET.run': 'Kronometre ET RUN', 'ET.hld': 'Kronometre ET HOLD', 'ET.reset': 'Kronometre ET RESET', 'ET.switch': 'Kronometre ET',
  // MCP / glareshield
  'btn.cmd.l': 'A/P CMD L', 'btn.cmd.c': 'A/P CMD C', 'btn.cmd.r': 'A/P CMD R', 'btn.ap.disengage': 'A/P DISENGAGE bar', 'btn.athr.arm': 'A/T ARM',
  'btn.fd.left': 'F/D (kaptan)', 'btn.fd.right': 'F/D (yardımcı)', 'btn.thr': 'THR (A/T THR REF)', 'btn.spd': 'SPD (A/T hız)', 'btn.spd.sel': 'IAS / MACH seçici',
  'btn.speed': 'IAS/MACH (tekerlek: ±1 kt)', 'btn.flch': 'FLCH SPD', 'btn.lnav': 'LNAV (rota: varış havalimanı)', 'btn.hdgselector': 'HEADING (tekerlek: ±1°)', 'btn.hdgsel': 'HDG SEL',
  'btn.hdghold': 'HDG HOLD', 'btn.banklimit': 'BANK LIMIT', 'btn.vs': 'V/S', 'btn.vs.dn': 'V/S tekerleği (±100 fpm)', 'btn.vs.up': 'V/S tekerleği (±100 fpm)', 'btn.alt': 'ALTITUDE (tekerlek: ±100 ft)',
  'btn.althold': 'ALT HOLD', 'btn.loc': 'LOC', 'btn.app': 'APP (ILS: LOC + G/S)',
  // EFIS
  'btn.nd.mode.L': 'ND MODE (kaptan)', 'btn.nd.mode.R': 'ND MODE (yardımcı)', 'btn.nd.range.L': 'ND RANGE (kaptan)', 'btn.nd.range.R': 'ND RANGE (yardımcı)',
  'btn.wxr.L': 'EFIS WXR (kaptan)', 'btn.wxr.R': 'EFIS WXR (yardımcı)', 'btn.sta.L': 'EFIS STA (kaptan)', 'btn.sta.R': 'EFIS STA (yardımcı)', 'btn.wpt.L': 'EFIS WPT (kaptan)', 'btn.wpt.R': 'EFIS WPT (yardımcı)',
  'btn.arpt.L': 'EFIS ARPT (kaptan)', 'btn.arpt.R': 'EFIS ARPT (yardımcı)', 'btn.data.L': 'EFIS DATA (kaptan)', 'btn.data.R': 'EFIS DATA (yardımcı)', 'btn.pos.L': 'EFIS POS (kaptan)', 'btn.pos.R': 'EFIS POS (yardımcı)',
  // EICAS display select
  'btn.eicas.eng': 'EICAS sayfası: ENG', 'btn.eicas.stat': 'EICAS sayfası: STAT', 'btn.eicas.elec': 'EICAS sayfası: ELEC', 'btn.eicas.fuel': 'EICAS sayfası: FUEL', 'btn.eicas.drs': 'EICAS sayfası: DRS', 'btn.eicas.gear': 'EICAS sayfası: GEAR',
  'Lower-EICAS-Screen': 'Alt EICAS (tık: sonraki sayfa)',
  // control stand / panels
  'gear.lever': 'İniş takımı kolu', flap_handle: 'Flap kolu (tık: aşağı · Shift+tık: yukarı · tekerlek)', speedbrake: 'Speedbrake kolu (tık: ARM / UP · Shift+tık: geri)',
  'fuel_ctrl.1': 'FUEL CONTROL 1', 'fuel_ctrl.2': 'FUEL CONTROL 2', 'fuel_ctrl.3': 'FUEL CONTROL 3', 'fuel_ctrl.4': 'FUEL CONTROL 4',
  'reverser_eng.1': 'Reverse thrust levers', 'throttle_eng.1': 'Thrust lever 1', 'throttle_eng.2': 'Thrust lever 2', 'throttle_eng.3': 'Thrust lever 3', 'throttle_eng.4': 'Thrust lever 4',
  'sw.autobrake': 'AUTOBRAKE', 'sw.seatbelt': 'SEAT BELTS', 'sw.smoking': 'NO SMOKING', aileron_trim_ctrl: 'AILERON TRIM', rudder_trim_ctrl: 'RUDDER TRIM',
  'sw.trsp.mode': 'TRANSPONDER MODE', 'sw.trsp.code': 'XPDR kodu (tekerlek: son hane · Shift: onlar)',
  'radio_swap_freq0': 'VHF L ↔ (aktif / yedek)', 'radio_swap_freq1': 'VHF R ↔', 'radio_swap_freq2': 'VHF C ↔',
  'sw.radio_freq0.out': 'VHF L frekans (MHz)', 'sw.radio_freq0.inn': 'VHF L frekans (kHz)', 'sw.radio_freq1.out': 'VHF R frekans (MHz)', 'sw.radio_freq1.inn': 'VHF R frekans (kHz)',
  'sw.radio_freq2.out': 'VHF C frekans (MHz)', 'sw.radio_freq2.inn': 'VHF C frekans (kHz)',
  captainseat: 'Kaptan koltuğu', firstofficerseat: 'Yardımcı pilot koltuğu',
};

function NAME(inst, obj) {
  const b1 = obj.replace(/\.(l|u|r)$/, ''), b2 = b1.replace(/\.(l|u)$/, '');
  if (N[obj]) return N[obj];
  if (N[b1]) return N[b1];
  if (N[b2]) return N[b2];
  if (/^CDU\d?$/.test(inst)) {
    if (/screen/i.test(obj)) return null;
    const k = obj.replace(/^Btn\./i, '').replace(/^side\.([lr])\.(\d)$/, (m, a, b) => `LSK ${b}${a.toUpperCase()}`).replace(/[._]/g, ' ');
    return `CDU (${{ CDU: 'kaptan', CDU2: 'yardımcı', CDU3: 'orta' }[inst]}): ${k.toUpperCase()}`;
  }
  if (/^ET\./.test(obj)) return `Kronometre ${obj.slice(3).toUpperCase()}`;
  return obj.replace(/[._]/g, ' ');
}

// checklist guide ids (sim/ui/checklist.js b744Lists)
const GUIDE = {
  'battery.u': 'Battery', 'battery.l': 'Battery', apu: 'APU', 'elec.apugen.1.l': 'APU gen', 'elec.apugen.1.r': 'APU gen', 'ext.pwr.1.l': 'Ext power', 'ext.pwr.1.r': 'Ext power', stbypwr: 'Standby power',
  'elec.gen.1.u': 'Gen 1', 'elec.gen.1.l': 'Gen 1', 'elec.gen.2.u': 'Gen 2', 'elec.gen.3.u': 'Gen 3', 'elec.gen.4.u': 'Gen 4', 'elec.bus.1.u': 'Bus tie',
  'pump.1.fwd.u': 'Fuel pumps', 'pump.1.fwd.l': 'Fuel pumps', 'pump.4.aft.u': 'Fuel pumps 4', 'xfeed.1.u': 'Crossfeed', 'xfeed.1.l': 'Crossfeed', 'pump.0.l.u': 'Center pumps',
  'hyd.eng.1.u': 'Hyd pumps', 'hyd.eng.1.l': 'Hyd pumps', 'dem_pump_sw.1': 'Demand pumps', 'dem_pump_sw.4': 'Demand pump 4',
  'light.beacon': 'Beacon', 'light.nav': 'Nav lights', 'light.strobe': 'Strobe', 'light.inbd.l': 'Landing lights', 'light.rwy.l': 'Taxi light', 'light.logo': 'Logo light',
  'starter.1': 'Engine 1 start', 'starter.2': 'Engine 2 start', 'starter.3': 'Engine 3 start', 'starter.4': 'Engine 4 start',
  'fuel_ctrl.1': 'Fuel cutoff 1', 'fuel_ctrl.2': 'Fuel cutoff 2', 'fuel_ctrl.3': 'Fuel cutoff 3', 'fuel_ctrl.4': 'Fuel cutoff 4',
  'anti.ice.wing': 'Wing anti-ice', 'anti.ice.1': 'Engine anti-ice', 'pack.1': 'Packs', 'pack.2': 'Packs 2', 'pack.3': 'Packs 3', 'bleed.apu.u': 'APU bleed', 'bleed.apu.l': 'APU bleed', 'bleed.1.u': 'Bleed',
  'sw.seatbelt': 'Seat belts', 'auto-ignition': 'Ignition',
  'btn.cmd.l': 'A/P', 'btn.ap.disengage': 'A/P DISENGAGE', 'btn.fd.left': 'FD', 'btn.athr.arm': 'A/T arm', 'btn.spd': 'A/T speed', 'btn.thr': 'THR',
  'btn.speed': 'MCP speed', 'btn.lnav': 'LNAV', 'btn.flch': 'FLCH', 'btn.hdgselector': 'MCP heading', 'btn.hdgsel': 'HDG SEL', 'btn.hdghold': 'HDG HOLD',
  'btn.vs': 'VS', 'btn.vs.up': 'VS wheel', 'btn.alt': 'MCP altitude', 'btn.althold': 'ALT HOLD', 'btn.loc': 'LOC', 'btn.app': 'APP',
  speedbrake: 'Speedbrake', flap_handle: 'Flaps', 'gear.lever': 'Gear lever', 'sw.autobrake': 'Autobrake', 'reverser_eng.1': 'Reversers',
  'sw.trsp.mode': 'Transponder mode', 'btn.nd.range.L': 'ND range', 'btn.nd.mode.L': 'ND mode', 'btn.eicas.eng': 'EICAS ENG', 'btn.eicas.fuel': 'EICAS FUEL', 'btn.eicas.elec': 'EICAS ELEC', 'btn.eicas.stat': 'EICAS STAT',
  'sw.radio_freq0.out': 'VHF', radio_swap_freq0: 'VHF swap', rudder_trim_ctrl: 'Rudder trim',
};

function VALUE(d, inst, obj) {
  const cp = d.cp, s = d.s, st = d.sys.state, c = d.fm.controls;
  let m;
  if (/^battery\.[lu]$/.test(obj)) return ON(s.bat);
  if (/^utility\.([lr])\./.test(obj)) return ON(s.util[obj[8] === 'l' ? 0 : 1]);
  if (obj === 'apu') return `${['OFF', 'ON', 'START'][s.apuSel]}${s.apu >= 1 ? ' · RUN' : s.apuStart ? ` · %${Math.round(s.apu * 100)}` : ''}`;
  if ((m = /^starter\.(\d)$/.exec(obj))) { const i = +m[1] - 1; return (s.start[i] ? 'PULL (START)' : 'IN') + (d.eng[i].run ? ' · çalışıyor' : d.eng[i].starting ? ` · N2 %${Math.round(d.n2(i))}` : ''); }
  if ((m = /^fuel_ctrl\.(\d)$/.exec(obj))) return s.fuelRun[+m[1] - 1] ? 'RUN' : 'CUTOFF';
  if ((m = /^throttle_eng\.(\d)$/.exec(obj))) return `%${Math.round(d.lever(+m[1] - 1) * 100)}`;
  if (/^reverser_eng/.test(obj)) return (st.engine?.reverse || 0) > 0.5 ? 'REVERSE' : 'STOWED';
  if (obj === 'flap_handle') return d.fm.spec.flapNames?.[cp.flapIdx()] ?? '';
  if (obj === 'speedbrake') { const v = d.sbLever(); return v < 0.5 ? 'DOWN' : v < 1.05 ? 'ARMED' : v >= 2.95 ? 'UP' : v >= 1.95 ? 'FLT DETENT' : `%${Math.round(((v - 1) / 2) * 100)}`; }
  if (obj === 'gear.lever') return (c.gear ?? 1) >= 0.5 ? 'DOWN' : 'UP';
  if (obj === 'sw.autobrake') return d.abName();
  if (obj === 'sw.seatbelt' || obj === 'sw.smoking') return ['OFF', 'AUTO', 'ON'][obj === 'sw.seatbelt' ? s.seatbelt : s.smoking];
  if ((m = /^dem_pump_sw\.(\d)$/.exec(obj))) return DEM[s.dem[+m[1] - 1] + 1];
  if ((m = /^hyd\.eng\.(\d)/.exec(obj))) return `${ON(s.edp[+m[1] - 1])} · ${Math.round(d.hydPress()[+m[1] - 1])} psi`;
  if ((m = /^pack\.(\d)$/.exec(obj))) return PACK[s.pack[+m[1] - 1]];
  if (obj === 'auto-ignition') return ['1', 'BOTH', '2'][s.autoIgn] ?? '';
  if (obj === 'stbypwr') return ['OFF', 'AUTO', 'BAT'][s.stby];
  if ((m = /^elec\.apugen\.(\d)/.exec(obj))) return s.apu < 1 ? 'APU yok' : ON(s.apuGen[+m[1] - 1]);
  if ((m = /^ext\.pwr\.(\d)/.exec(obj))) return s.ext[+m[1] - 1] ? 'ON' : d.extAvail() ? 'AVAIL' : '—';
  if ((m = /^elec\.gen\.(\d)/.exec(obj))) { const i = +m[1] - 1; return `${ON(s.genCtl[i])}${d.genOn(i) ? ' · online' : ''}`; }
  if ((m = /^elec\.drive\.(\d)\.[lu]$/.exec(obj))) return s.drive[+m[1] - 1] ? 'DISC' : 'NORM';
  if (/^btn\.(speed|spd\.sel)$/.test(obj)) return cp.mcp.mach ? `M.${String(Math.round(cp.mcp.spd / 0.6)).padStart(3, '0').slice(0, 3)}` : `${cp.mcp.spd} kt`;
  if (obj === 'btn.hdgselector' || obj === 'btn.hdgsel') return String(cp.mcp.hdg).padStart(3, '0');
  if (obj === 'btn.alt') return `${cp.mcp.alt} ft`;
  if (/^btn\.vs\.(up|dn)$/.test(obj)) return `${cp.mcp.vs} fpm`;
  if (obj === 'btn.banklimit') return ['AUTO', '10', '15', '20', '25', '30'][cp.bankSw ?? 0] ?? '';
  if ((m = /^btn\.cmd\.([lcr])$/.exec(obj))) return ON(s.cmd['lcr'.indexOf(m[1])] && d.sys.ap.on);
  if (obj === 'btn.athr.arm') return cp.at.arm ? 'ARM' : 'OFF';
  if (obj === 'btn.ap.disengage') return cp._apDiscBar ? 'DOWN' : 'UP';
  if (obj === 'btn.fd.left' || obj === 'btn.fd.right') return ON(cp.fd[obj === 'btn.fd.left' ? 0 : 1]);
  if (obj === 'btn.lnav') return cp.dest ? cp.dest.id : '';
  if ((m = /^btn\.nd\.range\.([LR])$/.exec(obj))) return `${cp.ndRange[m[1] === 'R' ? 1 : 0]} NM`;
  if ((m = /^btn\.nd\.mode\.([LR])$/.exec(obj))) return NDMODES[(cp.ndMode ?? [2, 2])[m[1] === 'R' ? 1 : 0]];
  if ((m = /^btn\.(wxr|sta|wpt|arpt|data|pos)\.([LR])$/.exec(obj))) return ON(s.nd[m[2] === 'R' ? 1 : 0][m[1]]);
  if (obj === 'sw.trsp.mode' || obj === 'sw.trsp.code') return `${st.xpdr?.mode} · ${st.xpdr?.code}`;
  if ((m = /^(?:sw\.radio_freq|radio_swap_freq)(\d)/.exec(obj))) { const k = +m[1]; if (k === 2) return `${s.vhfC[0].toFixed(3)} / ${s.vhfC[1].toFixed(3)}`; const q = st[k ? 'com2' : 'com1']; return `${q.active.toFixed(3)} / ${q.standby.toFixed(3)}`; }
  if (obj === 'Lower-EICAS-Screen' || /^btn\.eicas/.test(obj)) return (cp.mfdPage || 'eng').toUpperCase();
  if (obj === 'aileron_trim_ctrl') return `${((c.aileronTrim || 0) * 100).toFixed(0)}`;
  if (obj === 'rudder_trim_ctrl') return `${((c.rudderTrim || 0) * 100).toFixed(0)}`;
  if (obj === 'jettisonSelector') return ['OFF', 'A', 'B'][s.jettSel];
  if (obj === 'fuel-to-remain') return `${Math.round(s.ftr / 1000)}k lb`;
  if (/^(captain|firstofficer)seat$/.test(obj)) return s.seatT[obj[0] === 'c' ? 0 : 1] ? 'GERİDE' : 'UÇUŞ KONUMU';
  // generic: the first property the action writes
  const P = cp.props;
  const n = cp.fgNodes?.find((k) => k.userData.inst === inst && k.userData.obj === obj);
  const b = n?.userData.fg?.flatMap((a) => a.act || []).flatMap((a) => a.b || []).find((x) => x.p && /toggle|adjust|assign/.test(x.cmd || ''));
  if (!b) return '';
  const v = P.get(b.p);
  if (b.cmd === 'property-adjust') return typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : '';
  return typeof v === 'string' ? v : ON(T(v));
}
export { clamp };
