// Boeing 777-9 flight deck systems + FlightGear pick bindings (b779Cockpit.js).
// feed(): the FlightGear 777 properties the deck's animations / lamps / LCD windows read, fed from our sim
//   (JetSystems state + the 777 systems kept here: APU, bus ties, fuel / hydraulic pumps, bleeds, packs, anti-ice,
//   landing / runway lights, start selectors, autobrake, AFDS modes for the MCP lamps...). Writable entries let the
//   FG <pick> bindings (property-toggle / assign / adjust) drive our systems directly.
// bind(): one hit zone per FG pick (objects sharing the same actions merge): hover label, checklist guide id, click /
//   Shift+click / wheel = FG buttons 0 / 1 / 3 / 4; the FG Nasal calls of the 777 (b777.afds.input, mfdShow,
//   controls.flapsDown / gearDown, b777.doors, Efis.ctl_func, Weu.mute_warnings) are interpreted by nasal().
//   Thrust / reverse levers, TO/GA, yokes have their own zones (no FG picks).
// update(): APU spool (OFF / ON / START, ~45 s), avionics follow the battery (no avionics master on the 777), engine
//   start (START selector -> starter, needs APU / cross bleed or a running engine), electric hydraulic pumps ->
//   aux pump, autobrake selector, probe heat, flight-deck door / windows / seats.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const T = (v) => v === true || v === 'true' || +v > 0;
const wrap360 = (a) => ((Math.round(a) % 360) + 360) % 360;
const ON = (b) => (b ? 'ON' : 'OFF');
const AB = ['RTO', 'OFF', 'DISARM', '1', '2', '3', '4', 'MAX AUTO']; // autobrake step -2..5
const RANGES = [10, 20, 40, 80, 160, 320, 640];
const KNOB3 = ['OFF', 'AUTO', 'ON'];

export class B779Deck {
  constructor(cp) {
    this.cp = cp;
    this.sys = cp.sys;
    this.fm = cp.fm;
    this.sys.b779 = this;
    this.s = {
      apuSel: 0, apu: 0, apuStart: false, apuGenSw: true, apuGenOn: false,
      busTie: [true, true], genBu: [true, true], extPwr: [false, false],
      pump: [[false, false], [false, false], [false, false]], // L fwd/aft, C L/R, R fwd/aft
      xfeed: [false, false],
      ledp: true, redp: true, lacmp: 0, racmp: 0, c1adp: 0, c2adp: 0, c1elec: false, c2elec: false,
      engAI: [1, 1], wingAI: 1, wh: [false, false, false, false],
      lpack: true, rpack: true, bleedL: true, bleedR: true, bleedApu: true, isln: [true, true, true],
      land: [false, false, false], rwy: [false, false], logo: false, wing: false, storm: false, seatbelt: 1,
      startSel: [0, 0], autostart: true, eec: [true, true],
      abStep: -1, ldgAlt: 0, wipers: [0, 0],
      doors: { c14: 0, c20: 0, c21: 0, c36: 0, c37: 0, c62: 0, c63: 0, c64: 0, c65: 0, c66: 0 },
      doorT: { c14: 0, c20: 0, c21: 0, c36: 0, c37: 0, c62: 0, c63: 0, c64: 0, c65: 0, c66: 0 },
      cautionAck: 0,
    };
    this.msg = '';
  }

  _set(p, v) { try { this.sys.set(p, v); } catch (e) { void e; } }
  _press(p) { try { this.sys.press(p); } catch (e) { void e; } }

  // ------------------------------------------------------------------------------------------- properties
  feed() {
    const cp = this.cp, P = cp.props, s = this.s, sys = this.sys, fm = this.fm;
    const S = () => sys.state, c = () => fm.controls, ap = () => sys.ap, r = () => cp._r || {};
    const pw = () => !!r().powered;
    const rw = (re, get, set) => P.addRW(re, get, set || null);
    const loc = (re, obj, key, idx) => rw(re, (m) => { const v = idx != null ? obj()[key][idx(m)] : obj()[key]; return typeof v === 'boolean' ? +v : v; },
      (m, v) => { const cur = idx != null ? obj()[key][idx(m)] : obj()[key]; const nv = typeof cur === 'boolean' ? T(v) : +v; if (idx != null) obj()[key][idx(m)] = nv; else obj()[key] = nv; });
    const ix = (m) => +(m[1] ?? 0);
    const St = () => s;
    // ---- power (pushbutton legends, FG b-* textranslate: 1 = the switch is ON / pushed in, 0 = the OFF / white legend)
    rw('systems/electrical/CPT-FLT-INST', () => (pw() ? 28 : 0));
    rw('systems/electrical/outputs/[a-zA-Z-]+', () => (pw() ? 28 : 0));
    rw('systems/electrical/[A-Z0-9-]*EPC', () => 0, () => {});
    rw('controls/electric/battery-switch', () => +!!S().electrical?.battery, (m, v) => this._set('electrical.battery', T(v)));
    rw('controls/electric/b_batt', () => +!!S().electrical?.battery);
    rw('controls/electric/engine[n]/gen-switch', (m) => +!!S().electrical?.['gen' + (ix(m) + 1)], (m, v) => this._set('electrical.gen' + (ix(m) + 1), T(v)));
    rw('controls/electric/b-lidg', () => +!!S().electrical?.gen1);
    rw('controls/electric/b-ridg', () => +!!S().electrical?.gen2);
    loc('controls/electric/engine[n]/bus-tie', St, 'busTie', ix);
    rw('controls/electric/b-lbus-tie', () => +s.busTie[0]);
    rw('controls/electric/b-rbus-tie', () => +s.busTie[1]);
    loc('controls/electric/engine[n]/gen-bu-switch', St, 'genBu', ix);
    rw('controls/electric/b-lbugen', () => +s.genBu[0]);
    rw('controls/electric/b-rbugen', () => +s.genBu[1]);
    loc('controls/APU/apu-gen-switch', St, 'apuGenSw');
    rw('controls/electric/b-apugen', () => +s.apuGenSw);
    rw('controls/electric/b_ext_power_[ps]', () => 0);
    rw('controls/APU/off-start-run', () => s.apuSel, (m, v) => this.apuSelect(clamp(Math.round(+v), 0, 2)));
    // ---- fuel
    rw('controls/fuel/tank[n]/boost-pump-switch[n]', (m) => +s.pump[ix(m)][+(m[2] ?? 0)], (m, v) => { s.pump[ix(m)][+(m[2] ?? 0)] = T(v); });
    rw('controls/fuel/tank[n]/b-boost-pump[n]', (m) => +s.pump[ix(m)][+(m[2] ?? 0)]);
    rw('controls/fuel/xfeedfwd-switch', () => +s.xfeed[0], (m, v) => { s.xfeed[0] = T(v); this._set('fuel.crossfeed', s.xfeed[0] || s.xfeed[1]); });
    rw('controls/fuel/xfeedaft-switch', () => +s.xfeed[1], (m, v) => { s.xfeed[1] = T(v); this._set('fuel.crossfeed', s.xfeed[0] || s.xfeed[1]); });
    rw('controls/fuel/b-xfd(fwd|aft)-vlv', (m) => +s.xfeed[m[1] === 'fwd' ? 0 : 1]);
    // ---- hydraulics (engine / electric / air-driven demand pumps)
    rw('controls/hydraulics/system[n]/LENG_switch', () => +s.ledp, (m, v) => { s.ledp = T(v); });
    rw('controls/hydraulics/system[n]/RENG_switch', () => +s.redp, (m, v) => { s.redp = T(v); });
    rw('controls/hydraulics/system[n]/LACMP-switch', () => s.lacmp, (m, v) => { s.lacmp = clamp(Math.round(+v), 0, 2); });
    rw('controls/hydraulics/system[n]/RACMP-switch', () => s.racmp, (m, v) => { s.racmp = clamp(Math.round(+v), 0, 2); });
    rw('controls/hydraulics/system[n]/C1ADP-switch', () => s.c1adp, (m, v) => { s.c1adp = clamp(Math.round(+v), 0, 2); });
    rw('controls/hydraulics/system[n]/C2ADP-switch', () => s.c2adp, (m, v) => { s.c2adp = clamp(Math.round(+v), 0, 2); });
    // pump FAULT legends (FG *-NORMAL textranslate, 0 = FAULT): dark without power, else lit while the pump is off / not pressurising
    const run = (i) => !!sys.eng?.[i]?.running;
    rw('systems/hydraulics/LEDP-NORMAL', () => +(!pw() || (s.ledp && run(0))));
    rw('systems/hydraulics/REDP-NORMAL', () => +(!pw() || (s.redp && run(1))));
    rw('systems/hydraulics/LACMP-NORMAL', () => +(!pw() || s.lacmp > 0));
    rw('systems/hydraulics/RACMP-NORMAL', () => +(!pw() || s.racmp > 0));
    rw('systems/hydraulics/C([12])ACMP-NORMAL', (m) => +(!pw() || s['c' + m[1] + 'elec']));
    rw('systems/hydraulics/C([12])ADP-NORMAL', (m) => +(!pw() || s['c' + m[1] + 'adp'] > 0));
    rw('controls/hydraulics/system[n]/C1ELEC-switch', () => +s.c1elec, (m, v) => { s.c1elec = T(v); });
    rw('controls/hydraulics/system[n]/C2ELEC-switch', () => +s.c2elec, (m, v) => { s.c2elec = T(v); });
    // ---- lights
    const L = () => S().lights || {};
    rw('controls/lighting/landing-lights', () => +s.land.some(Boolean), () => {});
    rw('controls/lighting/landing-light[n]', (m) => +s.land[ix(m)], (m, v) => { s.land[ix(m)] = T(v); this._set('lights.landing', s.land.some(Boolean)); });
    rw('controls/lighting/taxi-lights', () => +!!L().taxi, (m, v) => this._set('lights.taxi', T(v)));
    rw('controls/lighting/strobe', () => +!!L().strobe, (m, v) => this._set('lights.strobe', T(v)));
    rw('controls/lighting/beacon', () => +!!L().beacon, (m, v) => this._set('lights.beacon', T(v)));
    rw('controls/lighting/nav-lights', () => +!!L().nav, (m, v) => this._set('lights.nav', T(v)));
    rw('controls/lighting/L-RwayLight', () => +s.rwy[0], (m, v) => { s.rwy[0] = T(v); });
    rw('controls/lighting/R-RwayLight', () => +s.rwy[1], (m, v) => { s.rwy[1] = T(v); });
    loc('controls/lighting/logo-lights', St, 'logo');
    loc('controls/lighting/wing-lights', St, 'wing');
    loc('controls/lighting/cockpit', St, 'storm');
    rw('controls/cabin/SeatBelt-knob', () => s.seatbelt, (m, v) => { s.seatbelt = clamp(Math.round(+v), 0, 2); });
    for (const k of ['CB', 'dome', 'overhead', 'GLRSFlood', 'panel-flood', 'master-bright']) {
      const key = 'li_' + k;
      s[key] = k === 'master-bright' ? 1 : 0.6;
      rw(`controls/lighting/${k}-intencity`, () => s[key], (m, v) => { s[key] = clamp(+v, 0, 1); });
    }
    rw('controls/wipers/speed', () => s.wipers[0], (m, v) => { s.wipers[0] = (s.wipers[0] + 1) % 4; void v; });
    // ---- anti-ice / heat / air
    rw('controls/anti-ice/engine[n]/antiice-knob', (m) => s.engAI[ix(m)], (m, v) => { s.engAI[ix(m)] = clamp(Math.round(+v), 0, 2); });
    rw('controls/anti-ice/wing-antiice-knob', () => s.wingAI, (m, v) => { s.wingAI = clamp(Math.round(+v), 0, 2); });
    const WH = ['lf', 'ls', 'rf', 'rs'];
    rw('controls/anti-ice/window-heat-(lf|ls|rf|rs)-switch', (m) => +s.wh[WH.indexOf(m[1])], (m, v) => { s.wh[WH.indexOf(m[1])] = T(v); });
    rw('controls/anti-ice/window-heat-(lf|ls|rf|rs)', (m) => +s.wh[WH.indexOf(m[1])]);
    const AIR = { 'lpack-switch': 'lpack', 'rpack-switch': 'rpack', 'bleedengl-switch': 'bleedL', 'bleedengr-switch': 'bleedR', 'bleedapu-switch': 'bleedApu' };
    for (const [p, k] of Object.entries(AIR)) {
      rw('controls/air/' + p, () => +s[k], (m, v) => { s[k] = T(v); });
      rw('controls/air/' + p.replace('-switch', ''), () => +s[k]);
    }
    rw('controls/air/islation([lcr])-switch', (m) => +s.isln['lcr'.indexOf(m[1])], (m, v) => { s.isln['lcr'.indexOf(m[1])] = T(v); });
    rw('controls/pressurization/landing-alt-ft', () => s.ldgAlt, (m, v) => { s.ldgAlt = clamp(+v, -1000, 14000); });
    // ---- engines
    rw('engines/engine[n]/rpm', () => 30); // (FG lever / knob animation conditions: "engine present")
    rw('sim/multiplay/generic/float[7]', () => 0);
    rw('controls/engines/StartIgnition-knob[n]', (m) => s.startSel[ix(m)], (m, v) => this.startSelect(ix(m), clamp(Math.round(+v), -1, 1)));
    loc('controls/engines/autostart', St, 'autostart');
    rw('controls/engines/b-autostart', () => +s.autostart);
    rw('controls/engines/engine[n]/eec-switch', (m) => +s.eec[ix(m)], (m, v) => { s.eec[ix(m)] = T(v); });
    rw('controls/engines/engine[n]/b-eec-switch', (m) => +s.eec[ix(m)]);
    rw('controls/engines/engine[n]/cutoff', (m) => +!S()['engine' + (ix(m) + 1)]?.fuel, (m, v) => this._set(`engine${ix(m) + 1}.fuel`, !T(v)));
    rw('controls/engines/engine[n]/throttle-lever', () => (S().engine?.throttle || 0), (m, v) => { cp.at.on = false; this._set('engine.throttle', clamp(+v, 0, 1)); });
    rw('sim/multiplay/generic/float\\[(6|76)\\]', () => clamp(S().engine?.reverse || 0, 0, 1));
    // ---- flight controls / gear
    rw('controls/flight/elevator-trim', () => clamp(c().trim ?? 0, -1, 1), (m, v) => { c().trim = clamp(+v, -1, 1); });
    rw('fcs/stabilizer/final-deg-ind', () => clamp(c().trim ?? 0, -1, 1) * 0.02);
    rw('controls/flight/rudder-trim', () => clamp(c().rudderTrim ?? 0, -1, 1), (m, v) => { c().rudderTrim = clamp(+v, -1, 1); });
    rw('controls/flight/speedbrake-lever', () => this.sbLever(), (m, v) => this.setSb(+v));
    rw('controls/flight/flaps', () => clamp(c().flaps || 0, 0, 1));
    rw('controls/gear/gear-down', () => +((c().gear ?? 1) >= 0.5));
    rw('controls/gear/brake-parking', () => +!!c().parkingBrake, (m, v) => { c().parkingBrake = T(v); });
    rw('autopilot/autobrake/step', () => s.abStep, (m, v) => this.setAb(+v));
    rw('controls/gear/nosegear-steering-cmd', () => clamp((fm._steer || 0) / 1.2, -1, 1), () => {});
    rw('fcs/fbw/yoke-elevator', () => -clamp(fm.surf?.elevator ?? c().pitch ?? 0, -1, 1));
    rw('fcs/fbw/yoke-aileron', () => clamp(fm.surf?.aileron ?? c().roll ?? 0, -1, 1));
    rw('fcs/fbw/pedals', () => clamp(fm.surf?.rudder ?? c().yaw ?? 0, -1, 1));
    rw('fcs/pfc-enable', () => 1, () => {});
    rw('sim/yokes-visible', () => +!cp.yokesHidden);
    rw('sim/multiplay/generic/float\\[70\\]', () => clamp(1 - (cp.ac.tip ?? 1), 0, 1));
    rw('sim/current-view/internal', () => 1);
    // ---- AFDS / MCP
    const mcp = cp.mcp;
    rw('autopilot/settings/target-speed-kt', () => mcp.spd, (m, v) => { mcp.spd = clamp(Math.round(+v), 100, 399); });
    rw('autopilot/settings/target-speed-mach', () => +(mcp.spd / 600).toFixed(3), (m, v) => { mcp.spd = clamp(Math.round(+v * 600), 100, 399); });
    rw('autopilot/settings/heading-bug-deg', () => mcp.hdg, (m, v) => { mcp.hdg = wrap360(+v); this._set('ap.hdgBug', mcp.hdg); });
    rw('autopilot/settings/counter-set-altitude-ft', () => mcp.alt, (m, v) => { mcp.alt = clamp(Math.round(+v / 100) * 100, 0, 43000); this._set('ap.altTarget', mcp.alt); });
    rw('autopilot/settings/vertical-speed-fpm', () => mcp.vs, (m, v) => { mcp.vs = clamp(Math.round(+v / 100) * 100, -6000, 6000); this._set('ap.vsTarget', clamp(mcp.vs, -1500, 1500)); });
    rw('instrumentation/afds/settings/vs-display', () => Math.abs(mcp.vs));
    rw('instrumentation/afds/inputs/AP', () => +!!ap().on, (m, v) => { if (T(v) && !ap().on) this._press('ap.AP'); });
    rw('instrumentation/afds/inputs/AP-disengage', () => +!!cp._apDiscBar, (m, v) => { cp._apDiscBar = T(v); if (cp._apDiscBar && ap().on) this._press('ap.DISC'); });
    rw('instrumentation/afds/inputs/FD', () => +!!cp.fd[0], (m, v) => { cp.fd[0] = cp.fd[1] = T(v); });
    rw('instrumentation/afds/inputs/at-armed[n]', (m) => +!!(cp.atArm ??= [false, false])[ix(m)], (m, v) => { cp.atArm[ix(m)] = T(v); cp.at.arm = cp.atArm[0] || cp.atArm[1]; if (!cp.at.arm) cp.at.on = false; });
    rw('instrumentation/afds/inputs/bank-limit-switch', () => cp.bankSw ?? 0, (m, v) => { cp.bankSw = clamp(Math.round(+v), 0, 5); });
    rw('instrumentation/afds/inputs/ias-mach-selected', () => +!!mcp.mach, (m, v) => { mcp.mach = T(v); });
    rw('instrumentation/afds/ap-modes/pitch-mode', () => this.pitchMode());
    rw('instrumentation/afds/ap-modes/roll-mode', () => this.rollMode());
    rw('instrumentation/afds/ap-modes/roll-mode-arm', () => '');
    rw('instrumentation/afds/ap-modes/speed-mode', () => (cp.at.on && cp.at.arm ? (cp.at.mode === 'N1' ? 'THR REF' : 'SPD') : ''));
    rw('instrumentation/afds/inputs/gs-armed', () => +!!ap().armGs);
    rw('instrumentation/afds/inputs/loc-armed', () => +(ap().armLat === 'APR' || ap().armLat === 'NAV'));
    // ---- EFIS / instruments
    rw('instrumentation/altimeter[n]/setting-inhg', () => S().altimeter?.baro ?? 29.92, (m, v) => this._set('altimeter.baro', +v));
    rw('instrumentation/efis[n]/inputs/range-nm', (m) => cp.ndRange[ix(m)] ?? 20);
    rw('instrumentation/efis[n]/mfd/mode-num', (m) => (cp.ndMode ??= [2, 2])[ix(m)]);
    rw('instrumentation/clock/indicated-hour', () => Math.floor(((cp.world?.time ?? 10.5) % 24 + 24) % 24));
    rw('instrumentation/clock/indicated-min', () => Math.floor((((cp.world?.time ?? 10.5) % 1) + 1) % 1 * 60));
    rw('instrumentation/airspeed-indicator/indicator-speed-kt', () => r().ias || 0);
    rw('instrumentation/altimeter/indicator-altitude-ft', () => r().altitude || 0);
    rw('instrumentation/magnetic-compass/indicated-heading-deg', () => r().heading || 0);
    rw('instrumentation/rmu/unit[n]/selected-mhz', (m) => S()[ix(m) ? 'com2' : 'com1']?.active ?? 118);
    rw('instrumentation/rmu/unit[n]/standby-mhz', (m) => S()[ix(m) ? 'com2' : 'com1']?.standby ?? 118, () => {});
    rw('instrumentation/rmu/unit[n]/vhf-l', (m) => +!ix(m));
    rw('instrumentation/rmu/unit[n]/vhf-r', (m) => +!!ix(m));
    rw('instrumentation/transponder/ident', () => 0, (m, v) => { if (T(v)) this._press('xpdr.ident'); });
    const DIG = [1, 0, 3, 2]; // FG id-code-digit n -> code position (thousands, hundreds, tens, units)
    rw('instrumentation/transponder/id-code-digit(\\d)', (m) => +(String(S().xpdr?.code ?? '1200')[DIG[+m[1]]] || 0), (m, v) => {
      const code = String(S().xpdr?.code ?? '1200').split(''), i = DIG[+m[1]];
      code[i] = String(((Math.round(+v) % 8) + 8) % 8);
      this._set('xpdr.code', code.join(''));
    });
    rw('instrumentation/transponder/mode-switch', () => ['OFF', 'SBY', 'ON', 'ALT'].indexOf(S().xpdr?.mode ?? 'SBY'), (m, v) => this._set('xpdr.mode', ['OFF', 'SBY', 'ON', 'ALT'][clamp(Math.round(+v), 0, 3)]));
    // ---- cabin: flight-deck door, sliding windows, seats (FG door ids)
    const DOOR = { 31: 'c14', 37: 'c20', 38: 'c21', 58: 'c36', 59: 'c37' };
    rw('sim/multiplay/generic/float\\[(31|37|38|58|59)\\]', (m) => s.doors[DOOR[m[1]]] || 0);
    for (const p of ['autopilot/autobrake/step', 'controls/flight/elevator-trim', 'controls/gear/brake-parking', 'controls/flight/speedbrake-lever',
      'controls/engines/engine[0]/throttle-lever', 'controls/engines/engine[1]/throttle-lever', 'instrumentation/afds/inputs/AP']) P.markLive(p);
  }

  // ------------------------------------------------------------------------------------------- systems
  apuSelect(v) {
    const s = this.s;
    if (v === 2) {
      if (!this.sys.state.electrical?.battery) { this.msg = 'APU: önce BATTERY'; s.apuSel = 1; return; }
      s.apuStart = true; s.apuSel = 2;
      s.apuSpring = 1.2; // spring-loaded START -> ON (update)
      return;
    }
    s.apuSel = v;
    if (v === 0) s.apuStart = false;
  }

  // START selector: 1 = START (starter engaged until ~50 % N2, then back to NORM), -1 = CON ignition, 0 = NORM
  startSelect(i, v) {
    const s = this.s, st = this.sys.state, e = this.sys.eng?.[i];
    if (v === 1) {
      if (e?.running) { s.startSel[i] = 0; return; }
      if (!this.bleedFor(i)) { this.msg = `ENG ${i ? 'R' : 'L'} START: bleed havası yok (APU + APU BLEED veya diğer motor)`; s.startSel[i] = 0; return; }
      if (!e?.starter) this._press(`engine${i + 1}.start`);
      this._set(`engine${i + 1}.ign`, true);
      s.startSel[i] = 1;
      return;
    }
    s.startSel[i] = v;
    if (v === 0 && e?.starter && (e.n2 || 0) < 40) this._press(`engine${i + 1}.abort`);
    this._set(`engine${i + 1}.ign`, v === -1 || (st[`engine${i + 1}`]?.ign && v !== 0));
  }

  bleedFor(i) {
    const s = this.s, eng = this.sys.eng || [];
    const apuAir = s.apu >= 1 && s.bleedApu;
    const cross = !!eng[1 - i]?.running && (i ? s.bleedL : s.bleedR);
    const wind = !this.fm.onGround && (this.cp._r?.ias || 0) > 200;
    return apuAir || cross || wind;
  }

  sbLever() {
    const c = this.fm.controls;
    if (this.cp.sbArmed && !(c.speedbrake > 0.01)) return 1;
    return (c.speedbrake || 0) > 0.01 ? 1 + c.speedbrake : 0;
  }

  setSb(v) {
    const cp = this.cp, c = this.fm.controls;
    v = clamp(v, 0, 2);
    if (v < 0.5) { cp.sbArmed = false; c.speedbrake = 0; }
    else if (v < 1.25) { cp.sbArmed = true; c.speedbrake = 0; }
    else { cp.sbArmed = false; c.speedbrake = clamp(v - 1, 0, 1); }
  }

  setAb(v) {
    const s = this.s, cp = this.cp;
    s.abStep = clamp(Math.round(v), -2, 5);
    cp.autobrake = s.abStep === -2 ? -1 : s.abStep <= 0 ? 0 : Math.min(4, s.abStep === 5 ? 4 : s.abStep);
  }

  abName() { return AB[this.s.abStep + 2]; }

  pitchMode() {
    const cp = this.cp, ap = this.sys.ap;
    if (!ap.on && !cp.fd[0]) return '';
    if (ap.vertical === 'GS') return 'G/S';
    if (ap.vertical === 'ALT') return 'ALT';
    if (cp.flch) return 'FLCH SPD';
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

  hydPress(r) {
    const s = this.s, eng = this.sys.eng || [], pw = !!r?.powered;
    const run = (i) => !!eng[i]?.running;
    const L = (s.ledp && run(0)) || (pw && (s.lacmp === 2 || (s.lacmp === 1 && !run(0))));
    const R = (s.redp && run(1)) || (pw && (s.racmp === 2 || (s.racmp === 1 && !run(1))));
    const Cc = (pw && (s.c1elec || s.c2elec)) || ((s.c1adp || s.c2adp) && (run(0) || run(1) || s.apu >= 1));
    return [L ? 3000 : 0, Cc ? 3000 : 0, R ? 3000 : 0];
  }

  doorState() { const d = this.s.doors; return { flightDeck: d.c14 > 0.5, winL: d.c20 > 0.5, winR: d.c21 > 0.5 }; }

  // CAS messages: [text, 'w' warning | 'c' caution | 'a' advisory / memo]
  cas(r) {
    const s = this.s, st = this.sys.state, fm = this.fm, c = fm.controls, out = [];
    const eng = this.sys.eng || [];
    const gnd = fm.onGround;
    const thr = st.engine?.throttle || 0;
    if (gnd && thr > 0.55) {
      const fn = this.fm.spec.flapNotches, fi = c.flaps || 0;
      if (fi < fn[2] - 0.01 || fi > fn[4] + 0.01) out.push(['CONFIG FLAPS', 'w']);
      if (c.parkingBrake) out.push(['CONFIG PARKING BRAKE', 'w']);
      if ((c.speedbrake || 0) > 0.05) out.push(['CONFIG SPOILERS', 'w']);
      if ((this.cp.ac.tip ?? 1) < 0.99) out.push(['CONFIG WINGTIPS', 'w']);
    }
    if (r.gearHorn || (!gnd && (r.agl || 999) < 800 && (fm.gearPos ?? 1) < 0.9 && thr < 0.2)) out.push(['CONFIG GEAR', 'w']);
    if (r.stall || r.stickShaker) out.push(['STALL', 'w']);
    for (let i = 0; i < 2; i++) if (!eng[i]?.running && !eng[i]?.starter && !gnd) out.push([`ENG ${i ? 'R' : 'L'} SHUTDOWN`, 'c']);
    if (!st.electrical?.battery) out.push(['BATTERY OFF', 'c']);
    if (st.electrical?.battery && !r.genOnline?.[0] && !(s.apu >= 1 && s.apuGenSw)) out.push(['ELEC GEN OFF L', 'c']);
    const pumpsOff = s.pump.flat().filter((p) => !p).length;
    if (pumpsOff >= 4 && (eng[0]?.running || eng[1]?.running)) out.push(['FUEL PRESS ENG', 'c']);
    const hp = this.hydPress(r);
    if (hp.some((p) => p < 1500) && (eng[0]?.running || eng[1]?.running)) out.push(['HYD PRESS SYS ' + ['L', 'C', 'R'][hp.findIndex((p) => p < 1500)], 'c']);
    if ((c.speedbrake || 0) > 0.05 && !gnd && thr > 0.3) out.push(['SPEEDBRAKE EXTENDED', 'c']);
    if ((r.fuelTotalLbs || 0) * 0.4536 < 6000) out.push(['FUEL QTY LOW', 'c']);
    if (this.cp.at.arm && !this.cp.at.on && !gnd) out.push(['AUTOTHROTTLE DISC', 'a']);
    if (s.wh.some((w) => !w) && st.electrical?.battery) out.push(['WINDOW HEAT', 'a']);
    if (c.parkingBrake) out.push(['PARKING BRAKE SET', 'a']);
    if (s.apu >= 1) out.push(['APU RUNNING', 'a']);
    else if (s.apuStart) out.push(['APU STARTING', 'a']);
    if ((this.cp.ac.tip ?? 1) < 0.01) out.push(['WINGTIPS FOLDED', 'a']);
    if (this.cp.sbArmed) out.push(['SPEEDBRAKE ARMED', 'a']);
    if (s.seatbelt) out.push(['SEATBELTS ON', 'a']);
    if (s.abStep === -2) out.push(['AUTOBRAKE RTO', 'a']);
    else if (s.abStep > 0) out.push([`AUTOBRAKE ${this.abName()}`, 'a']);
    return out;
  }

  update(dt, r) {
    const s = this.s, st = this.sys.state, sys = this.sys;
    // 777: no avionics master; the flight instruments / displays come on with the battery
    if (st.electrical && st.electrical.avionics !== !!st.electrical.battery) st.electrical.avionics = !!st.electrical.battery;
    // APU: START -> ~45 s spool, runs while the selector is ON; APU generator holds the battery charged
    const bat = !!st.electrical?.battery;
    if (s.apuSel === 0 || !bat) { s.apuStart = false; s.apu = approach(s.apu, 0, dt / 20); }
    else if (s.apuStart || s.apu > 0) { s.apu = approach(s.apu, 1, dt / 45); if (s.apu >= 1) s.apuStart = false; }
    s.apuGenOn = s.apu >= 1 && s.apuGenSw && bat;
    sys.extPower = s.apuGenOn; // APU generator on the bus (JetSystems electrical: an extra regulated source)
    if (s.apuSpring > 0 && (s.apuSpring -= dt) <= 0 && s.apuSel === 2) s.apuSel = 1;
    // starter cut-out: selector back to NORM once the engine is up (~50 % N2) or the start is aborted
    for (let i = 0; i < 2; i++) {
      const e = sys.eng?.[i];
      if (s.startSel[i] === 1 && e && !e.starter && (e.running || (e.n2 || 0) > 45 || !this._startGrace?.[i])) {
        (this._startGrace ??= [0, 0])[i] = 0;
        if (e.running || (e.n2 || 0) > 45) s.startSel[i] = 0;
      }
      if (s.startSel[i] === 1) { (this._startGrace ??= [0, 0])[i] = 1; if (e && !e.starter && !e.running && (e.n2 || 0) < 5) s.startSel[i] = 0; }
    }
    // electric hydraulic demand pumps -> the sim's auxiliary pump
    const pw = !!r.powered, run0 = !!sys.eng?.[0]?.running, run1 = !!sys.eng?.[1]?.running;
    const aux = pw && (s.lacmp === 2 || s.racmp === 2 || s.c1elec || s.c2elec || (s.lacmp === 1 && !run0) || (s.racmp === 1 && !run1));
    if (!!st.hydraulics?.auxPump !== aux) this._set('hydraulics.auxPump', aux);
    // probe heat: automatic with an engine running (777)
    const ph = pw && (run0 || run1);
    if (!!st.pitotHeat !== ph) this._set('pitotHeat', ph);
    // doors / windows / seats ease to their targets
    for (const k in s.doors) s.doors[k] = approach(s.doors[k], s.doorT[k], dt / 2.5);
    // logo lights on the fin (exterior)
    if (this.cp.ac._logoLit) this.cp.ac._logoLit.value = s.logo && pw ? 0.6 : 0;
  }

  // ------------------------------------------------------------------------------------------- FG Nasal
  nasal(script) {
    const cp = this.cp, c = this.fm.controls;
    let m;
    if ((m = /afds\.input\((\d)\s*,\s*(\d)\)/.exec(script))) return this.afds(+m[1], +m[2]);
    if ((m = /mfdShow\("(\w+)"\)/.exec(script))) { cp.mfdPage = m[1].replace(/^chkl\d$/, 'chkl'); return; }
    if (/mfdTogglePopup/.test(script)) { const P = ['eng', 'elec', 'hyd', 'fuel', 'air', 'doors', 'gear', 'fctl', 'chkl', 'stat']; cp.mfdPage = P[(P.indexOf(cp.mfdPage) + 1) % P.length]; return; }
    if ((m = /flapsDown\((-?\d)\)/.exec(script))) { const N = this.fm.spec.flapNotches, i = clamp(cp.flapIdx() + +m[1], 0, N.length - 1); c.flaps = N[i]; return; }
    if ((m = /gearDown\((-?\d)\)/.exec(script))) {
      const down = +m[1] > 0;
      if (!down && this.fm.onGround) return;
      c.gear = down ? 1 : 0; this._set('gear.handle', down ? 'DOWN' : 'UP');
      return;
    }
    if ((m = /doors\.(toggle|open|close)\("(\w+)"\)/.exec(script))) {
      const id = m[2], s = this.s;
      if (id === 'c51') { const t = cp.ac.toggleCargoDoor?.(); if (t) this.msg = t; return; }
      if (id in s.doorT) s.doorT[id] = m[1] === 'open' ? 1 : m[1] === 'close' ? 0 : s.doorT[id] ? 0 : 1;
      return;
    }
    if ((m = /Efis\.ctl_func\("(\w+)"\s*,\s*(-?\d+)\)/.exec(script))) return this.efis(m[1], +m[2]);
    if (/mute_warnings/.test(script)) { this.s.cautionAck = performance.now(); return; }
  }

  efis(fn, v, side = this._side ?? 0) {
    const cp = this.cp;
    if (fn === 'range') { const i = RANGES.indexOf(cp.ndRange[side]); cp.ndRange[side] = RANGES[clamp((i < 0 ? 1 : i) + (v > 0 ? 1 : -1), 0, RANGES.length - 1)]; }
    else if (fn === 'display') { (cp.ndMode ??= [2, 2])[side] = clamp(cp.ndMode[side] + (v > 0 ? 1 : -1), 0, 3); }
    else if (fn === 'mins' || fn === 'dh') { (cp.mins ??= [200, 200])[side] = clamp(cp.mins[side] + (fn === 'dh' ? v : v ? 10 : -10), 0, 2500); }
  }

  // FG 777 AFDS inputs (b777.afds.input(group, n))
  afds(a, b) {
    const cp = this.cp, ap = this.sys.ap;
    const apOn = () => { if (!ap.on) this._press('ap.AP'); };
    if (a === 0) {
      if (b === 1 || b === 2) { apOn(); cp.lnav = false; cp.hdgHold = b === 2; if (b === 2) { cp.mcp.hdg = wrap360(cp._r?.heading || cp.mcp.hdg); this._set('ap.hdgBug', cp.mcp.hdg); } if (ap.lateral !== 'HDG') this._press('ap.HDG'); }
      else if (b === 3) { this.ensureDest(); cp._lnav(); }
    } else if (a === 1) {
      if (b === 1) { if (!ap.on) return; cp.flch = false; cp.vsMode = false; if (ap.vertical !== 'ALT') this._press('ap.ALT'); }
      else if (b === 2) cp._vsMode();
      else if (b === 4) { if (ap.on && ap.vertical === 'ALT' && Math.abs((cp._r?.altitude || 0) - cp.mcp.alt) > 150) cp._flch(); }
      else if (b === 5 || b === 8) cp._flch();
    } else if (a === 2) {
      if (b === 5) { if (!cp.at.arm) { this.msg = 'A/T: önce A/T ARM şalterleri'; return; } cp._atMode('SPD'); }
      else if (b === 3) { if (!cp.at.arm) return; cp.at.on = true; cp.at.mode = 'N1'; }
    } else if (a === 3) {
      cp.lnav = false;
      if (b === 0) this._press('ap.NAV');
      else if (b === 1) this._press('ap.APR');
    }
  }

  // LNAV target: the nearest airport more than 20 km away (the departure airport excluded); the CDU cycles it
  ensureDest(next = false) {
    const cp = this.cp, P = this.fm.pos, aps = cp.world?.airports || [];
    if (!aps.length) return null;
    const far = aps.filter((a) => Math.hypot(a.x - P[0], a.z - P[2]) > 20000).sort((a, b) => Math.hypot(a.x - P[0], a.z - P[2]) - Math.hypot(b.x - P[0], b.z - P[2]));
    if (!far.length) return null;
    if (!cp.dest || next) { const i = next && cp.dest ? (far.indexOf(cp.dest) + 1) % far.length : 0; cp.dest = far[i]; }
    return cp.dest;
  }

  // ------------------------------------------------------------------------------------------- hit zones
  bind() {
    const THREE = this.cp.THREE; // (no three.js import: the systems part runs headless in _shots/b779pit/coldstart.mjs)
    const cp = this.cp, P = cp.props, sys = this.sys, fm = this.fm, c = fm.controls, s = this.s;
    const used = new Set();
    const box = (inst, obj) => {
      const b = new THREE.Box3();
      for (const n of cp.fgNodes) {
        const u = n.userData;
        if (u.inst !== inst || (obj instanceof RegExp ? !obj.test(u.obj) : u.obj !== obj)) continue;
        const bb = cp.fgBoxes.get(n);
        if (bb) b.union(bb);
      }
      return b.isEmpty() ? null : b;
    };
    // every property a pick writes animates live (switch bats, knobs, covers)
    for (const n of cp.fgNodes) for (const a of n.userData.fg || []) {
      if (a.t === 'pick') for (const act of a.act || []) for (const b of act.b || []) if (b.p) P.markLive(b.p);
      if (a.p && /SwitchTimer\/position-norm$/.test(a.p)) P.markLive(a.p);
    }
    // ---- FG picks grouped by (instance, actions)
    const groups = new Map();
    for (const n of cp.fgNodes) {
      const fg = n.userData.fg || [];
      const picks = fg.filter((a) => a.t === 'pick' || a.t === 'knob'); // (FG <knob>: the RMU tuning knobs)
      if (!picks.length) continue;
      const acts = picks.flatMap((a) => a.act || []);
      const key = n.userData.inst + '|' + JSON.stringify(acts);
      let G = groups.get(key);
      if (!G) groups.set(key, (G = { inst: n.userData.inst, obj: n.userData.obj, nodes: [], acts }));
      G.nodes.push(n);
    }
    for (const G of groups.values()) {
      const b = new THREE.Box3();
      for (const n of G.nodes) { const bb = cp.fgBoxes.get(n); if (bb) b.union(bb); }
      if (b.isEmpty() || b.getSize(new THREE.Vector3()).length() > 0.6) continue;
      const ctl = this._ctl(G);
      if (!ctl) continue;
      // display faces: small zone (the canvas stays visible, a click there selects ND / MFD pages)
      cp._hitBox(b, ctl, { pad: 0.004 });
      for (const n of G.nodes) used.add(n);
    }
    // ---- thrust levers (no FG pick): drag / wheel both (the 777 levers move together under the A/T); Shift+click = TO/GA
    const thr = () => sys.state.engine?.throttle || 0;
    const setThr = (v) => { cp.at.on = false; this._set('engine.throttle', clamp(v, 0, 1)); };
    const tb = box('Pedestal', /^(LH|RH)Throttle$/);
    if (tb) {
      tb.min.y = tb.max.y - (tb.max.y - tb.min.y) * 0.45;
      cp._hitBox(tb, { label: () => `Thrust levers: %${Math.round(thr() * 100)} (sürükle / tekerlek · Shift+tık: TO/GA)`, guide: ['Thrust levers', 'TO/GA'], cursor: 'ns-resize',
        drag: (dy) => setThr(thr() - dy * 0.005), wheel: (d) => setThr(thr() + d * 0.05),
        click: (p, e) => { if (e?.shiftKey) this.toga(); } });
    }
    const rb = box('Pedestal', /^(LH|RH)RevThrust\.lever$/);
    if (rb) cp._hitBox(rb, { label: () => `Reverse thrust levers: ${(sys.state.engine?.reverse || 0) > 0.5 ? 'REVERSE' : 'STOWED'}`, guide: 'Reversers',
      click: () => { if (thr() > 0.05 && !(sys.state.engine?.reverse > 0)) { this.msg = 'Reverse: önce gaz kolları IDLE'; return; } this._set('engine.reverse', (sys.state.engine?.reverse || 0) > 0.5 ? 0 : 1); cp._click(); } }, { pad: 0.01 });
    // ---- yokes: the hub hides / shows both (MSFS-like); the A/P disconnect buttons on the wheel
    for (const side of ['Yoke', 'Yoke.001']) {
      const yb = box('interior', side);
      if (!yb) continue;
      const cc = yb.getCenter(new THREE.Vector3());
      cp._hitBox(new THREE.Box3().setFromCenterAndSize(cc, new THREE.Vector3(0.06, 0.05, 0.05)), { label: () => (cp.yokesHidden ? 'Yoke: göster' : 'Yoke: gizle'), click: () => { cp.yokesHidden = !cp.yokesHidden; cp._click(); } });
    }
    // ---- HUD combiners: the FG holder picks toggle power / stow; a guide id
    cp.fgUsed = used;
  }

  toga() {
    const cp = this.cp;
    if (!cp.at.arm) { this.msg = 'TO/GA: A/T ARM kapalı'; return; }
    cp.at.on = true; cp.at.mode = 'N1';
    if (!this.fm.onGround && this.sys.ap.on) { cp._flch(); }
    cp._click();
  }

  // one FG pick group -> control
  _ctl(G) {
    const cp = this.cp, inst = G.inst, P = cp.props;
    const objs = G.nodes.map((n) => n.userData.obj), bn = (o) => o.replace(/\.00\d$/, '');
    const obj = objs.find((o) => N[o] || N[bn(o)] || GUIDE(inst, o)) || G.obj;
    const acts = G.acts.map((a) => ({ ...a, btn: +a.btn || 0 }));
    const nice = NAME(inst, obj, acts);
    if (nice === null) return null;
    const guide = objs.map((o) => GUIDE(inst, o)).find(Boolean);
    const ob = bn(obj);
    const first = acts.find((a) => a.btn === 0) || acts[0];
    const prop = first?.b?.find((b) => b.p && !/SwitchTimer|generic\/click/.test(b.p));
    const timers = [...new Set(G.nodes.flatMap((n) => (n.userData.fg || []).filter((a) => a.p && /SwitchTimer\/position-norm$/.test(a.p)).map((a) => a.p)))];
    const side = /2$|R$|1$/.test(inst) && inst !== 'CTL1' && inst !== 'CDU1' ? 1 : 0;
    const efisSide = inst === 'CTL2' ? 1 : 0;
    const push = () => { for (const t of timers) { P.set(t, 1); setTimeout(() => P.set(t, 0), 180); } };
    const has = (b) => acts.some((a) => a.btn === b);
    const run = (btn, wheel = false) => { this._side = efisSide; const ok = cp._run(acts, btn, wheel); push(); return ok; };
    void side;
    // ---- own behaviour where the FG binding is Nasal-only / RMU-specific
    const sys = this.sys, c = this.fm.controls;
    // MCP knobs / steppers: one step per wheel notch (Shift = x10; the FG bindings carry both step sizes behind
    // keyboard-modifier conditions), push actions on click
    const MCPK = {
      SPEED: [(d) => { cp.mcp.spd = clamp(cp.mcp.spd + d, 100, 399); }, 1], IAS: [(d) => { cp.mcp.spd = clamp(cp.mcp.spd + d, 100, 399); }, 1], SPD: [(d) => { cp.mcp.spd = clamp(cp.mcp.spd + d, 100, 399); }, 1],
      HDG: [(d) => { cp.mcp.hdg = wrap360(cp.mcp.hdg + d); this._set('ap.hdgBug', cp.mcp.hdg); }, 1],
      ALT: [(d) => { cp.mcp.alt = clamp(cp.mcp.alt + d * 100, 0, 43000); this._set('ap.altTarget', cp.mcp.alt); }, 1],
      VS: [(d) => { if (!cp.vsMode && this.sys.ap.on) cp._vsMode(); cp.mcp.vs = clamp(cp.mcp.vs + d * 100, -6000, 6000); this._set('ap.vsTarget', clamp(cp.mcp.vs, -1500, 1500)); }, 1],
    };
    const mk = inst === 'APpanel' && (/^(SPEED|HDG|ALT)\.knob$/.test(ob) ? ob.split('.')[0] : /^(IAS|SPD|HDG)\.(up|dwn|inc|dec)$/.test(ob) ? ob.split('.')[0] : /^Pitch_?[Ww]heel/.test(ob) ? 'VS' : ob === 'HDG.sel' ? 'HDG' : null);
    if (mk) {
      const [step] = MCPK[mk];
      const dir = /\.(dwn|dec)$/.test(ob) ? -1 : 1;
      const push = ob === 'HDG.sel' ? () => this.afds(0, 1) : ob === 'ALT.knob' ? () => this.afds(1, 4) : ob === 'SPEED.knob' ? () => {} : null;
      return {
        label: () => `${nice}: ${VALUE(this, inst, obj, prop)}`, guide, cursor: 'ew-resize',
        wheel: (d, e) => step((d > 0 ? 1 : -1) * (e?.shiftKey ? 10 : 1)),
        click: (p, e = {}) => { if (push && !/\.(up|dwn|inc|dec)$/.test(ob)) push(); else step(dir * (e.shiftKey ? 10 : 1)); cp._click(); },
        drag: (dy) => { if (dy) step(dy < 0 ? 1 : -1); },
      };
    }
    const LND = { 'L-Lnd.toggle': 1, 'C-Lnd.toggle': 0, 'R-Lnd.toggle': 2 };
    if (ob in LND) {
      const i = LND[ob];
      return { label: () => `${nice}: ${ON(this.s.land[i])}`, guide, click: () => { this.s.land[i] = !this.s.land[i]; this._set('lights.landing', this.s.land.some(Boolean)); cp._click(); } };
    }
    if (obj === 'GearLever' || obj === 'GearLever.001') {
      return { label: () => `${nice}: ${(c.gear ?? 1) >= 0.5 ? 'DOWN' : 'UP'}`, guide: 'Gear lever', click: () => { this.nasal(`controls.gearDown(${(c.gear ?? 1) >= 0.5 ? -1 : 1})`); cp._click(); } };
    }
    if (/^Radio[LRC]$/.test(inst) && /^(Tun[12]\.knob|swp\.btn|stby\.(up|dn))$/.test(ob)) {
      const k = inst === 'RadioR' ? 'com2' : 'com1';
      const step = ob === 'Tun1.knob' ? 1 : 0.025;
      const adj = (d) => { try { sys.adjust(`${k}.standby`, d * step); } catch (e) { void e; } };
      if (ob === 'swp.btn') return { label: () => `${nice}: ${VALUE(this, inst, obj, prop)}`, guide: inst === 'RadioL' ? 'VHF swap' : undefined, click: () => { this._press(`${k}.swap`); cp._click(); } };
      return { label: () => `${nice}: ${VALUE(this, inst, obj, prop)}`, guide: inst === 'RadioL' && ob === 'Tun1.knob' ? 'VHF' : undefined, cursor: 'ew-resize',
        click: (p) => { adj(ob === 'stby.dn' || (p && p.x < 0) ? -1 : 1); cp._click(); }, wheel: (d) => adj(d > 0 ? 1 : -1) };
    }
    if (/^CDU[123]$/.test(inst) && /^Btn\.(rte|legs|dep-arr|prog)$/.test(obj)) {
      return { label: () => `${nice} (LNAV hedefi: ${cp.dest?.id ?? '—'} · tık: sonraki)`, click: () => { this.ensureDest(true); cp._click(); } };
    }
    const ctl = {
      label: () => { const v = VALUE(this, inst, obj, prop); return `${nice}${v ? ': ' + v : ''}`; },
      guide,
      click: (p, e = {}) => { run(e.shiftKey || (p && p.x < -0.15 && has(1) && !has(3)) ? 1 : 0); },
      wheel: (d) => { if (has(3) || has(4)) run(d > 0 ? 3 : 4, true); else run(d > 0 ? 0 : has(1) ? 1 : 0, true); },
    };
    if (!acts.length) return null;
    if (acts.some((a) => (a.b || []).some((b) => b.cmd === 'property-adjust'))) ctl.cursor = 'ew-resize';
    return ctl;
  }
}

// ------------------------------------------------------------------------------------------- names / guides
const N = {
  // overhead: electrical / APU
  BATT_Switch: 'BATTERY', APU_Switch: 'APU GEN', 'APU.knob': 'APU selector (OFF / ON / START)', LGEN_Switch: 'L GEN CTRL', RGEN_Switch: 'R GEN CTRL',
  LBUS_Switch: 'L BUS TIE', RBUS_Switch: 'R BUS TIE', LGEN_BCKUP_Switch: 'L BACKUP GEN', RGEN_BCKUP_Switch: 'R BACKUP GEN', EXT_PWR_P_Switch: 'PRIMARY EXT PWR', EXT_PWR_S_Switch: 'SECONDARY EXT PWR',
  LENGDRV_TranspCover: 'L DRIVE DISC kapağı', RENGDRV_TranspCover: 'R DRIVE DISC kapağı', ADIRU_Switch: 'ADIRU', 'IND1.toggle': 'IFE / PASS SEATS', BlockPB2_Cover: 'BATTERY kapağı', BlockPA2_Cover: 'PFC DISC kapağı', 'PFC-Disc_Switch': 'PRIMARY FLIGHT COMPUTERS DISC',
  // fuel
  LHboost1_Switch: 'L FWD FUEL PUMP', LHboost2_Switch: 'L AFT FUEL PUMP', RHboost1_Switch: 'R FWD FUEL PUMP', RHboost2_Switch: 'R AFT FUEL PUMP', CTRboost1_Switch: 'CTR L FUEL PUMP', CTRboost2_Switch: 'CTR R FUEL PUMP',
  XFeedFWD_Switch: 'FWD CROSSFEED', XFeedAFT_Switch: 'AFT CROSSFEED', FJ_ARM_Switch: 'FUEL JETTISON ARM', NOZZLE_L_Switch: 'JETTISON NOZZLE L', NOZZLE_R_Switch: 'JETTISON NOZZLE R', 'FTR.knob': 'FUEL TO REMAIN',
  NOZZLE_L_TranspCover: 'JETTISON NOZZLE L kapağı', NOZZLE_R_TranspCover: 'JETTISON NOZZLE R kapağı',
  // hydraulics
  Hydr_LENG_Switch: 'L ENG HYD PUMP', Hydr_RENG_Switch: 'R ENG HYD PUMP', 'LELEC.knob': 'L ELEC HYD PUMP', 'RELEC.knob': 'R ELEC HYD PUMP', ELEC_C1_Switch: 'C1 ELEC HYD PUMP', ELEC_C2_Switch: 'C2 ELEC HYD PUMP',
  'C1AIR.knob': 'C1 AIR DEMAND PUMP', 'C2AIR.knob': 'C2 AIR DEMAND PUMP', RAM_Switch: 'RAM AIR TURBINE', RAM_TranspCover: 'RAT kapağı',
  // lights
  BCN_Switch: 'BEACON', NAV_Switch: 'NAV lights', LOGO_Switch: 'LOGO lights', WING_Switch: 'WING lights', 'STRB.toggle': 'STROBE lights', 'TAXI.toggle': 'TAXI lights',
  'L-RWY.toggle': 'RUNWAY TURNOFF L', 'R-RWY.toggle': 'RUNWAY TURNOFF R', 'L-Lnd.toggle': 'LANDING L', 'C-Lnd.toggle': 'LANDING NOSE', 'R-Lnd.toggle': 'LANDING R', STRM_Switch: 'STORM lights',
  'Dome.knob': 'DOME light', 'OVHD.knob': 'OVHD panel light', 'CB.knob': 'CB light', 'GLRSFlood.knob': 'GLARESHIELD flood', 'GLRSPanel.knob': 'GLARESHIELD panel light', 'MSTRBright.knob': 'MASTER BRIGHT',
  'SeatBelt.knob': 'SEAT BELTS', 'LWiper.knob': 'WIPER L', 'RWiper.knob': 'WIPER R',
  // engines
  'EngineL.START': 'ENGINE START L', 'EngineR.START': 'ENGINE START R', AUTOSTART_Switch: 'AUTOSTART', LENG_EEC_Switch: 'L EEC MODE', RENG_EEC_Switch: 'R EEC MODE',
  LENG_EEC_TranspCover: 'L EEC kapağı', RENG_EEC_TranspCover: 'R EEC kapağı', ASYM_ThComp_Switch: 'THRUST ASYM COMP',
  // anti-ice / air
  'LENG_Ice.knob': 'ENG ANTI-ICE L', 'RENG_Ice.knob': 'ENG ANTI-ICE R', 'WING_Ice.knob': 'WING ANTI-ICE', WH_LF_Switch: 'WINDOW HEAT L FWD', WH_LS_Switch: 'WINDOW HEAT L SIDE', WH_RF_Switch: 'WINDOW HEAT R FWD', WH_RS_Switch: 'WINDOW HEAT R SIDE',
  LPCK_Switch: 'PACK L', RPCK_Switch: 'PACK R', BLD_ENG_L_Switch: 'ENGINE BLEED L', BLD_ENG_R_Switch: 'ENGINE BLEED R', BLD_APU_Switch: 'APU BLEED',
  BLD_ISLN_L_Switch: 'ISLN VALVE L', BLD_ISLN_C_Switch: 'ISLN VALVE C', BLD_ISLN_R_Switch: 'ISLN VALVE R', LTRAIR_Switch: 'TRIM AIR L', RTRAIR_Switch: 'TRIM AIR R',
  'AIR-RCRC_UP_Switch': 'UPPER RECIRC', 'AIR-RCRC_LW_Switch': 'LOWER RECIRC', 'AIR-GASPER_Switch': 'GASPER', 'AIR-EQCOOL_Switch': 'EQUIP COOLING', 'CABIN_Temp.knob': 'CABIN TEMP', 'FLTDECK_Temp.knob': 'FLIGHT DECK TEMP',
  'LDG_ALT.knob': 'LANDING ALTITUDE', 'LDG_ALT.knob.002': 'LANDING ALTITUDE', 'OutFlow_FWD.toggle': 'OUTFLOW VALVE FWD', 'OutFlow_AFT.toggle': 'OUTFLOW VALVE AFT', P_OFV_L_Switch: 'OUTFLOW MAN FWD', P_OFV_R_Switch: 'OUTFLOW MAN AFT',
  PASS_OXY_Switch: 'PASS OXYGEN', PASS_OXY_TranspCover: 'PASS OXYGEN kapağı', 'FireOVHTTest.btn': 'FIRE / OVHT TEST', 'FIRE-ARM_FWD_Switch': 'CARGO FIRE ARM FWD', 'FIRE-ARM_AFT_Switch': 'CARGO FIRE ARM AFT', CARGO_DISCH_TranspCover: 'CARGO FIRE DISCH kapağı',
  'WingTips.knob': 'WINGTIP FOLD (yerde)',
  // glareshield MCP
  'AP_Switch': 'A/P (otopilot)', 'AP.disengage': 'A/P DISENGAGE bar', 'FD-on': 'F/D', 'THARM.switch': 'A/T ARM L', 'THARM1.switch': 'A/T ARM R', 'AT_Switch': 'A/T (hız)', 'CLB_Switch': 'CLB/CON (THR REF)',
  'SPEED.knob': 'IAS/MACH (tekerlek: ±1 kt, Shift ±10)', 'IAS.up': 'IAS/MACH', 'IAS.dwn': 'IAS/MACH', 'SPD.inc': 'IAS/MACH', 'SPD.dec': 'IAS/MACH', 'MACH.toggle': 'IAS/MACH seçici',
  'LNAV_Switch': 'LNAV (rota: varış havalimanı)', 'VNAV_Switch': 'VNAV (FLCH gibi)', 'FLCH_Switch': 'FLCH SPD', 'HDG.knob': 'HEADING (tekerlek: ±1°)', 'HDG.inc': 'HEADING', 'HDG.dec': 'HEADING', 'HDG.sel': 'HDG SEL (düğmeye bas)', 'HDG_Switch': 'HDG HOLD', 'TRK.toggle': 'HDG / TRK',
  'BLimit.knob': 'BANK LIMIT', 'BLimit.knob.001': 'BANK LIMIT', 'Pitch_Wheel.knob': 'V/S tekerleği (±100 fpm)', 'Pitchwheel.inc': 'V/S tekerleği', 'Pitchwheel.dec': 'V/S tekerleği', 'VS_Switch': 'V/S', 'FPA.toggle': 'V/S / FPA',
  'ALT.knob': 'ALTITUDE (tekerlek: ±100 ft, Shift ±1000 · bas: değiştir)', 'ALTmode.knob': 'ALT AUTO / 1000', 'ALTmode.knob.001': 'ALT AUTO / 1000', 'ALT_Switch': 'ALT HOLD', 'LOC_Switch': 'LOC', 'APP_Switch': 'APP (ILS: LOC + G/S)',
  'MST_WRNCTN_L_Switch': 'MASTER WARNING / CAUTION (sıfırla)', 'MST_WRNCTN_R_Switch': 'MASTER WARNING / CAUTION (sıfırla)',
  // pedestal / gear panel
  'BrkLever': 'Park freni', 'FlapLever': 'Flap kolu (tık: aşağı · Shift+tık: yukarı · tekerlek)', 'SpdBrkLever': 'Speedbrake kolu (tık: ARM / UP · Shift+tık: geri)', 'PitchTrim': 'Stab trim (alternate)',
  'Lcutoff.Knob': 'FUEL CONTROL L', 'Rcutoff.Knob': 'FUEL CONTROL R', 'Rudder.trim': 'RUDDER TRIM', 'AFA_Switch': 'AFA', 'DOOR_Switch': 'FLIGHT DECK DOOR LOCK',
  'GearLever': 'İniş takımı kolu', 'AutoBrake.knob': 'AUTOBRAKE', 'GEAR_OVRD_Switch': 'GPWS GEAR OVRD', 'FLAP_OVRD_Switch': 'GPWS FLAP OVRD', 'TERRAIN_OVRD_Switch': 'GPWS TERR OVRD', 'GS_INH_Switch': 'G/S INHIBIT',
  // EFIS control panels
  'BARO.knob': 'BARO STD / hPa-inHg', 'inhg.inc': 'BARO (tekerlek)', 'inhg.dec': 'BARO (tekerlek)', 'inhg.reset': 'BARO STD', 'Range.knob': 'ND RANGE', 'rng.inc': 'ND RANGE', 'rng.dec': 'ND RANGE', 'rng2.inc': 'ND RANGE', 'rng2.dec': 'ND RANGE',
  'Mode.inc': 'ND MODE', 'Mode.dec': 'ND MODE', 'Mode2.inc': 'ND MODE', 'Mode2.dec': 'ND MODE', 'ND.center': 'ND CTR', 'Mins.inc': 'MINS', 'Mins.dec': 'MINS', 'minset.inc': 'MINS', 'minset.dec': 'MINS', 'DH.reset': 'MINS RST',
  'FPV.btn': 'FPV', 'Mtrs.btn': 'MTRS', TFC: 'TFC', 'Lvor.toggle': 'VOR L', 'Ladf.toggle': 'ADF L', 'Rvor.toggle': 'VOR R', 'Radf.toggle': 'ADF R',
  'ND.screenL': 'ND (kaptan)', 'ND.screenR': 'ND (yardımcı)', 'MFD.screen': 'MFD (tık: sonraki sayfa)',
  hudholderL: 'HUD (kaptan) güç', hudholderR: 'HUD (yardımcı) güç', rondL: 'HUD (kaptan) aç / katla', rondR: 'HUD (yardımcı) aç / katla',
  'cockpit.door': 'Kokpit kapısı', 'Panel.Lwall.WHandleG': 'Sol yan pencere', 'Panel.Lwall.WHandleD': 'Sağ yan pencere', PseatG: 'Kaptan koltuğu', PseatD: 'Yardımcı pilot koltuğu',
  'Tray_Left': 'Masa (sol)', 'Tray_Right': 'Masa (sağ)', 'TillerL_Pivot1': 'Tiller (burun tekeri)', 'TillerR_Pivot1': 'Tiller (burun tekeri)', 'StbyAlt.knob': 'Yedek altimetre BARO', 'ET.switch': 'Kronometre ET',
  'HDGREF_Switch': 'HDG REF', 'HDGREF_TranspCover': 'HDG REF kapağı', 'L_AIRDATA_Switch': 'AIR DATA / ATT L', 'R_AIRDATA_Switch': 'AIR DATA / ATT R', 'L_DISPL_Switch': 'DSPL CTRL L', 'R_DISPL_Switch': 'DSPL CTRL R', 'L_NAV_Switch': 'NAV SOURCE L', 'R_NAV_Switch': 'NAV SOURCE R',
  'XPNDR_Mode.knob': 'TRANSPONDER MODE', 'IDENT.btn': 'XPDR IDENT', 'ATC_alt_src.knob': 'ALT SOURCE', 'XPNDR_LR.knob': 'XPDR L / R',
  'Tun1.knob': 'VHF frekans (MHz)', 'Tun2.knob': 'VHF frekans (kHz)', 'swp.btn': 'VHF ↔ (aktif / yedek)', 'stby.up': 'VHF yedek', 'stby.dn': 'VHF yedek',
};
const MFD_PAGES = { 'DSP.eng': 'ENG', 'DSP.elec': 'ELEC', 'DSP.hyd': 'HYD', 'DSP.fuel': 'FUEL', 'DSP.air': 'AIR', 'DSP.door': 'DOOR', 'DSP.gear': 'GEAR', 'DSP.fctl': 'FCTL', 'DSP.cam': 'CAM', 'DSP.chkl': 'CHKL', 'DSP.comm': 'COMM', 'DSP.nav': 'NAV', 'DSP.stat': 'STAT' };

function NAME(inst, obj, acts) {
  const base = obj.replace(/\.00\d$/, '');
  if (N[obj]) return N[obj] + SIDE(inst);
  if (N[base]) return N[base] + SIDE(inst);
  if (MFD_PAGES[obj]) return `MFD sayfası: ${MFD_PAGES[obj]}`;
  if (/^DSP\.chkl\d$/.test(obj)) return null; // ECL sub-page buttons drawn by the FG ECL (merged into CHKL)
  if (/^CDU[123]$/.test(inst)) {
    if (/^CDuscreen/.test(obj)) return null;
    const k = obj.replace(/^Btn\./, '').replace(/^Btn/, '').replace(/^num/, '').replace(/^side\.([lr])\.(\d)$/, (m, a, b) => `LSK ${b}${a.toUpperCase()}`);
    return `CDU (${{ CDU1: 'kaptan', CDU2: 'yardımcı', CDU3: 'orta' }[inst]}): ${k.toUpperCase()}`;
  }
  if (/^Radio[LRC]$/.test(inst)) return `Radyo (${inst.slice(-1)}): ${obj.replace(/[._]/g, ' ')}`;
  if (/^AudioPnl|ACP/.test(obj)) return `Ses paneli: ${obj.replace(/^AudioPnl_|\.knob$/g, '').replace(/_/g, ' ')}`;
  if (/^(EVAC|AFA)/.test(obj)) return obj.replace(/[._]/g, ' ');
  if (/^(interior|Pedestal|OHpanel|APpanel|GearCTL|tcas-ctl|MFD|Panel3)$/.test(inst) || /^(CTL[12]|P_Mid|CP_Mid|STBY|Pclock|CPclock)/.test(inst)) return obj.replace(/[._]/g, ' ').replace(/ (toggle|Switch|btn|knob)$/i, '') + SIDE(inst);
  void acts;
  return obj.replace(/[._]/g, ' ');
}
function SIDE(inst) { return inst === 'CTL2' ? ' (yardımcı)' : inst === 'CTL1' ? ' (kaptan)' : ''; }

function GUIDE(inst, obj) {
  const G = {
    BATT_Switch: 'Battery', 'APU.knob': 'APU', APU_Switch: 'APU gen', LGEN_Switch: 'Gen 1', RGEN_Switch: 'Gen 2', LBUS_Switch: 'Bus tie',
    LHboost1_Switch: 'Fuel pumps', LHboost2_Switch: 'Fuel pumps', RHboost1_Switch: 'Fuel pumps R', RHboost2_Switch: 'Fuel pumps R', CTRboost1_Switch: 'Fuel pumps C', XFeedFWD_Switch: 'Crossfeed',
    Hydr_LENG_Switch: 'Hyd pumps', 'LELEC.knob': 'Hyd pumps', 'C1AIR.knob': 'Hyd pumps C', ELEC_C1_Switch: 'Hyd pumps C',
    BCN_Switch: 'Beacon', NAV_Switch: 'Nav lights', 'STRB.toggle': 'Strobe', 'L-Lnd.toggle': 'Landing lights', 'TAXI.toggle': 'Taxi light', LOGO_Switch: 'Logo light',
    'EngineL.START': 'Engine 1 start', 'EngineR.START': 'Engine 2 start', 'Lcutoff.Knob': 'Fuel cutoff 1', 'Rcutoff.Knob': 'Fuel cutoff 2', 'Lcutoff.Lever': 'Fuel cutoff 1', 'Rcutoff.Lever': 'Fuel cutoff 2',
    'WING_Ice.knob': 'Wing anti-ice', 'LENG_Ice.knob': 'Engine anti-ice', WH_LF_Switch: 'Window heat', LPCK_Switch: 'Packs', BLD_APU_Switch: 'APU bleed', BLD_ENG_L_Switch: 'Bleed',
    'WingTips.knob': 'Wingtips', 'SeatBelt.knob': 'Seat belts',
    AP_Switch: 'A/P', 'AP.disengage': 'A/P DISENGAGE', 'FD-on': 'FD', 'THARM.switch': 'A/T arm', 'THARM1.switch': 'A/T arm', AT_Switch: 'A/T speed', CLB_Switch: 'CLB/CON',
    'SPEED.knob': 'MCP speed', LNAV_Switch: 'LNAV', VNAV_Switch: 'VNAV', FLCH_Switch: 'FLCH', 'HDG.knob': 'MCP heading', 'HDG.sel': 'HDG SEL', HDG_Switch: 'HDG HOLD',
    VS_Switch: 'VS', 'Pitch_Wheel.knob': 'VS wheel', 'ALT.knob': 'MCP altitude', ALT_Switch: 'ALT HOLD', LOC_Switch: 'LOC', APP_Switch: 'APP',
    BrkLever: 'Parking brake', FlapLever: 'Flaps', SpdBrkLever: 'Speedbrake', PitchTrim: 'Elevator trim', GearLever: 'Gear lever', 'AutoBrake.knob': 'Autobrake',
    'XPNDR_Mode.knob': 'Transponder mode', 'Range.knob': 'ND range', 'Mode.inc': 'ND mode', 'inhg.inc': 'Altimeter setting', 'BARO.knob': 'Baro',
    hudholderL: 'HUD', rondL: 'HUD stow', 'DSP.eng': 'MFD ENG', 'DSP.chkl': 'MFD CHKL', 'DSP.fuel': 'MFD FUEL', 'DSP.elec': 'MFD ELEC', 'DSP.hyd': 'MFD HYD',
    MST_WRNCTN_L_Switch: 'Master caution', 'Tun1.knob': 'VHF', 'swp.btn': 'VHF swap',
  };
  if (inst === 'CTL2' || inst === 'hud1' || inst === 'RadioR' || inst === 'RadioC') return undefined;
  return G[obj];
}

function VALUE(d, inst, obj, prop) {
  const cp = d.cp, s = d.s, st = d.sys.state, P = cp.props, c = d.fm.controls;
  const k3 = (v) => KNOB3[v] ?? v;
  switch (obj) {
    case 'APU.knob': return `${['OFF', 'ON', 'START'][s.apuSel]}${s.apu >= 1 ? ' · RUN' : s.apuStart ? ` · %${Math.round(s.apu * 100)}` : ''}`;
    case 'EngineL.START': case 'EngineR.START': { const i = obj[6] === 'L' ? 0 : 1; return ['CON', 'NORM', 'START'][s.startSel[i] + 1] + (d.sys.eng?.[i]?.running ? ' · çalışıyor' : ''); }
    case 'Lcutoff.Knob': case 'Lcutoff.Lever': return st.engine1?.fuel ? 'RUN' : 'CUTOFF';
    case 'Rcutoff.Knob': case 'Rcutoff.Lever': return st.engine2?.fuel ? 'RUN' : 'CUTOFF';
    case 'FlapLever': return d.fm.spec.flapNames?.[cp.flapIdx()] ?? '';
    case 'SpdBrkLever': { const v = d.sbLever(); return v < 0.5 ? 'DOWN' : v < 1.05 ? 'ARMED' : v >= 1.99 ? 'UP' : `%${Math.round((v - 1) * 100)}`; }
    case 'GearLever': return (c.gear ?? 1) >= 0.5 ? 'DOWN' : 'UP';
    case 'AutoBrake.knob': return d.abName();
    case 'BrkLever': return c.parkingBrake ? 'SET' : 'OFF';
    case 'PitchTrim': return `${((c.trim || 0) * 100).toFixed(0)}`;
    case 'WingTips.knob': return (cp.ac.tipCmd ?? 1) >= 1 ? 'EXTEND' : 'FOLD';
    case 'SeatBelt.knob': return KNOB3[s.seatbelt];
    case 'LELEC.knob': return k3(s.lacmp);
    case 'RELEC.knob': return k3(s.racmp);
    case 'C1AIR.knob': return k3(s.c1adp);
    case 'C2AIR.knob': return k3(s.c2adp);
    case 'LENG_Ice.knob': return k3(s.engAI[0]);
    case 'RENG_Ice.knob': return k3(s.engAI[1]);
    case 'WING_Ice.knob': return k3(s.wingAI);
    case 'SPEED.knob': case 'IAS.up': case 'IAS.dwn': case 'SPD.inc': case 'SPD.dec': return cp.mcp.mach ? `M.${String(Math.round(cp.mcp.spd / 0.6)).padStart(3, '0').slice(0, 3)}` : `${cp.mcp.spd} kt`;
    case 'HDG.knob': case 'HDG.inc': case 'HDG.dec': case 'HDG.sel': return String(cp.mcp.hdg).padStart(3, '0');
    case 'ALT.knob': return `${cp.mcp.alt} ft`;
    case 'Pitch_Wheel.knob': case 'Pitchwheel.inc': case 'Pitchwheel.dec': return `${cp.mcp.vs} fpm`;
    case 'Range.knob': case 'rng.inc': case 'rng.dec': case 'rng2.inc': case 'rng2.dec': return `${cp.ndRange[inst === 'CTL2' ? 1 : 0]} NM`;
    case 'Mode.inc': case 'Mode.dec': case 'Mode2.inc': case 'Mode2.dec': return ['APP', 'VOR', 'MAP', 'PLN'][(cp.ndMode ?? [2, 2])[inst === 'CTL2' ? 1 : 0]];
    case 'inhg.inc': case 'inhg.dec': case 'inhg.reset': case 'BARO.knob': case 'StbyAlt.knob': return `${(st.altimeter?.baro ?? 29.92).toFixed(2)} inHg`;
    case 'XPNDR_Mode.knob': return `${st.xpdr?.mode} · ${st.xpdr?.code}`;
    case 'MFD.screen': return (cp.mfdPage || 'eng').toUpperCase();
    case 'LNAV_Switch': return cp.dest ? cp.dest.id : '';
    case 'hudholderL': return T(P.get('controls/switches/hudL')) ? 'ON' : 'OFF';
    case 'hudholderR': return T(P.get('controls/switches/hudR')) ? 'ON' : 'OFF';
    case 'rondL': return T(P.get('controls/switches/hud-flipL')) ? 'KATLI' : 'AÇIK';
    case 'rondR': return T(P.get('controls/switches/hud-flipR')) ? 'KATLI' : 'AÇIK';
    case 'Tun1.knob': case 'Tun2.knob': case 'stby.up': case 'stby.dn': case 'swp.btn': { const k = inst === 'RadioR' ? 'com2' : 'com1'; return `${st[k].active.toFixed(3)} / ${st[k].standby.toFixed(3)}`; }
    default: break;
  }
  if (!prop?.p) return '';
  if (prop.cmd === 'property-toggle' || prop.cmd === 'property-assign') { const v = P.get(prop.p); return typeof v === 'string' ? v : ON(T(v)); }
  if (prop.cmd === 'property-adjust') { const v = P.get(prop.p); return typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : ''; }
  void inst;
  return '';
}
