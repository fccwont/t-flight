// Airbus A320 flight deck systems + FlightGear pick bindings (a320Cockpit.js).
// feed(): the FlightGear A320-family properties the deck's animations / pushbutton legends / lamps read
//   (controls/indicators/*, switch positions, sidesticks, levers), fed from our sim (JetSystems state + the A320
//   systems kept here). Writable entries let the FG <pick> bindings (property-toggle / assign / adjust / cycle) drive
//   our systems directly; the A320 Nasal calls (fcu.FCUController.*, controls.flapsDown / gearDownSmart, ADIRS,
//   APU start, autobrake, ECAM control panel, MCDU keys, EFIS ND mode / range, speedbrake) are interpreted by nasal().
// Systems: 2 batteries, EXT PWR (parked), APU (MASTER SW + START, ~40 s, APU GEN / BLEED), IDG 1 / 2 -> JetSystems
//   battery / gen1 / gen2 / extPower; engine start the Airbus way: ENG MODE IGN/START + MASTER ON -> FADEC auto start
//   (starter needs bleed air: APU BLEED, the other engine (X BLEED) or ram air in flight); 6 fuel pumps + X FEED;
//   green / yellow / blue hydraulics (EDPs, electric pumps, PTU); 3 ADIRS (OFF / NAV / ATT, ~90 s alignment on the
//   ground); exterior lights (strobe OFF / AUTO / ON, NAV & LOGO, LAND L / R RETRACT / OFF / ON, NOSE OFF / TAXI / T.O,
//   RWY TURN OFF, WING); anti-ice; autobrake LO / MED / MAX.
// bind(): one hit zone per FG pick group (objects sharing the same actions) + own zones for the FCU, thrust levers,
//   engine masters / mode selector, flap / speedbrake / gear / parking brake levers, autobrake, ECAM / EFIS keys.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const T = (v) => v === true || v === 'true' || +v > 0;
const ON = (b) => (b ? 'ON' : 'OFF');
const AB = ['OFF', 'LO', 'MED', 'MAX'];
const PAGES = { enginePage: 'eng', bleedPage: 'bleed', cabPressPage: 'press', elecPage: 'elec', hydraulicPage: 'hyd', fuelPage: 'fuel', apuPage: 'apu', condPage: 'cond', doorPage: 'door', wheelPage: 'wheel', fctlPage: 'fctl' };
export const ND_MODES = ['LS', 'VOR', 'NAV', 'ARC', 'PLAN'];
export const ND_RANGES = [10, 20, 40, 80, 160, 320];
// thrust lever detents (fraction of the 45 deg travel): IDLE, CL (25 deg), FLX/MCT (35 deg), TOGA (45 deg)
export const DETENT = { IDLE: 0, CL: 25 / 45, MCT: 35 / 45, TOGA: 1 };
const DETENTS = [['IDLE', 0], ['CL', 25 / 45], ['FLX/MCT', 35 / 45], ['TOGA', 1]];

export class A320Deck {
  constructor(cp) {
    this.cp = cp;
    this.sys = cp.sys;
    this.fm = cp.fm;
    this.sys.a320 = this;
    this.msg = '';
    this.reset(this.sys.mode || 'cold');
  }

  // cold & dark, or (ready / air) everything set up and both engines running
  reset(mode = 'cold') {
    const on = mode !== 'cold';
    this.mode = mode;
    const fresh = {
      bat: [on, on], ext: false, gen: [true, true], apuGen: true, busTie: true, acEss: false,
      apuMaster: false, apuStart: false, apu: 0, apuBleed: false, apuFlap: 0,
      bleed: [true, true], pack: [on, on], xbleed: 1, packFlow: 1,
      pump: { l1: on, l2: on, c1: on, c2: on, r1: on, r2: on }, xfeed: false,
      greenEdp: true, yellowEdp: true, blueElec: true, yellowElec: false, ptu: true,
      adr: [true, true, true], ir: on ? [1, 1, 1] : [0, 0, 0], irT: on ? [0, 0, 0] : [90, 90, 90],
      master: [on, on], engMode: 1, manStart: [false, false],
      beacon: on, wing: false, strobe: on ? 1 : 0, land: [1, 1], nav: on ? 1 : 0, nose: 0, turnoff: false,
      seatbelt: on, nosmoke: 1, emerLt: 1,
      wingAI: false, engAI: [false, false], probe: on ? 1 : 0,
      ab: 0, abDecel: false, brakeFan: false,
      lever: [0, 0], rev: false,
      cautionAck: 0, warnAck: 0, page: '', ecamClr: 0,
      ls: [false, false], efisBtn: [{}, {}],
    };
    if (this.s) { for (const k of Object.keys(this.s)) delete this.s[k]; Object.assign(this.s, fresh); } else this.s = fresh;
    this._lastLever = -1;
  }

  _set(p, v) { try { this.sys.set(p, v); } catch (e) { void e; } }
  _press(p) { try { this.sys.press(p); } catch (e) { void e; } }

  // ------------------------------------------------------------------------------------------- derived state
  pw() { return !!this.cp._r?.powered; }
  extAvail() { const v = this.fm.vel || [0, 0, 0]; return !!this.fm.onGround && Math.hypot(v[0], v[2]) < 1; }
  genOn(i) { return this.s.gen[i] && !!this.sys.eng?.[i]?.running && (this.sys.eng?.[i]?.n2 || 0) > 50; }
  apuGenOn() { return this.s.apu >= 1 && this.s.apuGen; }
  extOn() { return this.s.ext && this.extAvail(); }
  acPower() { return this.genOn(0) || this.genOn(1) || this.apuGenOn() || this.extOn(); }
  running(i) { return !!this.sys.eng?.[i]?.running; }
  n2(i) { return this.sys.eng?.[i]?.n2 || 0; }
  n1(i) { return this.sys.eng?.[i]?.n1 || 0; }
  bleedFor(i) {
    const s = this.s;
    const apuAir = s.apu >= 1 && s.apuBleed;
    const cross = this.running(1 - i) && s.bleed[1 - i] && s.xbleed >= 1;
    const wind = !this.fm.onGround && (this.cp._r?.ias || 0) > 220;
    return apuAir || cross || wind;
  }
  irAligned(i) { return this.s.ir[i] > 0 && this.s.irT[i] <= 0; }
  adirsOk() { return [0, 1, 2].some((i) => this.irAligned(i) && this.s.adr[i]); }
  duOn(n) {
    if (!this.pw()) return false;
    if (this.acPower()) return true;
    return n === 'pfdL' || n === 'ewd' || n === 'mcduL' || n === 'isis'; // battery / ESS bus alone (emergency config)
  }
  hydPress() {
    const s = this.s, pw = this.acPower();
    const G = s.greenEdp && this.running(0);
    const Y = (s.yellowEdp && this.running(1)) || (pw && s.yellowElec);
    const B = pw && s.blueElec && (this.running(0) || this.running(1));
    const ptu = s.ptu && (this.running(0) || this.running(1));
    return [G || (ptu && Y) ? 3000 : 0, B ? 3000 : 0, Y || (ptu && G) ? 3000 : 0]; // green, blue, yellow
  }
  leverName(i = 0) {
    const v = this.s.lever[i];
    let best = null;
    for (const [n, x] of DETENTS) if (Math.abs(v - x) < 0.02) best = n;
    return best || `${Math.round(v * 45)}°`;
  }
  abName() { return AB[this.s.ab]; }

  // ------------------------------------------------------------------------------------------- properties
  feed() {
    const cp = this.cp, P = cp.props, sys = this.sys, fm = this.fm, s = this.s;
    const S = () => sys.state, c = () => fm.controls, r = () => cp._r || {};
    const rw = (re, get, set) => P.addRW(re, get, set || null);
    const ix = (m) => +(m[1] ?? 0);
    const bool = (re, get, set) => rw(re, (m) => +!!get(m), (m, v) => set(m, T(v)));
    // ---- electrical
    bool('controls/electrical/switches/bat-([12])', (m) => s.bat[+m[1] - 1], (m, v) => { s.bat[+m[1] - 1] = v; });
    bool('controls/electrical/switches/ext-pwr', () => s.ext, (m, v) => { if (v && !this.extAvail()) { this.msg = 'EXT PWR: yer gücü yok (yalnız park halinde)'; return; } s.ext = v; });
    bool('controls/electrical/switches/gen-([12])', (m) => s.gen[+m[1] - 1], (m, v) => { s.gen[+m[1] - 1] = v; });
    bool('controls/electrical/switches/apu', () => s.apuGen, (m, v) => { s.apuGen = v; });
    bool('controls/electrical/switches/bus-tie', () => s.busTie, (m, v) => { s.busTie = v; });
    bool('controls/electrical/switches/ac-ess-feed', () => s.acEss, (m, v) => { s.acEss = v; });
    rw('systems/electrical/[a-zA-Z0-9/_\\[\\]-]+', () => (this.pw() ? (this.acPower() ? 115 : 28) : 0)); // bus voltages: lit / dark
    // ---- APU / air
    bool('controls/apu/master', () => s.apuMaster, (m, v) => { s.apuMaster = v; if (!v) s.apuStart = false; });
    bool('controls/pneumatics/switches/apu', () => s.apuBleed, (m, v) => { s.apuBleed = v; });
    bool('controls/pneumatics/switches/bleed-([12])', (m) => s.bleed[+m[1] - 1], (m, v) => { s.bleed[+m[1] - 1] = v; });
    bool('controls/pneumatics/switches/pack-([12])', (m) => s.pack[+m[1] - 1], (m, v) => { s.pack[+m[1] - 1] = v; });
    rw('controls/pneumatics/switches/x-bleed', () => s.xbleed, (m, v) => { s.xbleed = clamp(Math.round(+v), 0, 2); });
    rw('controls/pneumatics/switches/pack-flow', () => s.packFlow, (m, v) => { s.packFlow = clamp(Math.round(+v), 0, 2); });
    // ---- fuel
    bool('controls/fuel/switches/pump-(left|center|right)-([12])', (m) => s.pump[m[1][0] + m[2]], (m, v) => { s.pump[m[1][0] + m[2]] = v; });
    bool('controls/fuel/switches/crossfeed', () => s.xfeed, (m, v) => { s.xfeed = v; this._set('fuel.crossfeed', v); });
    // ---- hydraulics
    const hyd = { 'green-edp': 'greenEdp', 'yellow-edp': 'yellowEdp', 'blue-elec': 'blueElec', 'yellow-elec': 'yellowElec', ptu: 'ptu' };
    bool('controls/hydraulic/switches/(green-edp|yellow-edp|blue-elec|yellow-elec|ptu)', (m) => s[hyd[m[1]]], (m, v) => { s[hyd[m[1]]] = v; });
    // ---- anti-ice
    bool('controls/ice-protection/wing', () => s.wingAI, (m, v) => { s.wingAI = v; });
    bool('controls/ice-protection/([lr])eng', (m) => s.engAI[m[1] === 'l' ? 0 : 1], (m, v) => { s.engAI[m[1] === 'l' ? 0 : 1] = v; });
    rw('controls/ice-protection/windowprobeheat', () => s.probe, (m, v) => { s.probe = clamp(Math.round(+v), 0, 1); });
    // ---- exterior / cabin lights (FG A320 switch values)
    bool('controls/switches/beacon', () => s.beacon, (m, v) => { s.beacon = v; });
    bool('controls/switches/wing-lights', () => s.wing, (m, v) => { s.wing = v; });
    rw('controls/switches/strobe', () => s.strobe, (m, v) => { s.strobe = clamp(Math.round(+v), 0, 2); });
    rw('controls/switches/landing-lights-([lr])', (m) => s.land[m[1] === 'l' ? 0 : 1], (m, v) => { s.land[m[1] === 'l' ? 0 : 1] = clamp(Math.round(+v), 0, 2); });
    rw('controls/lighting/nav-lights-switch', () => s.nav, (m, v) => { s.nav = clamp(Math.round(+v), 0, 2); });
    rw('controls/lighting/taxi-light-switch', () => s.nose, (m, v) => { s.nose = clamp(Math.round(+v), 0, 2); });
    bool('controls/lighting/turnoff-light-switch', () => s.turnoff, (m, v) => { s.turnoff = v; });
    rw('controls/switches/seatbelt-sign', () => +s.seatbelt, (m, v) => { s.seatbelt = clamp(Math.round(+v), 0, 2); });
    rw('controls/switches/no-smoking-sign', () => s.nosmoke, (m, v) => { s.nosmoke = clamp(Math.round(+v), 0, 2); });
    rw('controls/switches/emer-lights', () => s.emerLt, (m, v) => { s.emerLt = clamp(Math.round(+v), 0, 2); });
    // ---- engines: masters, mode selector, manual start
    rw('controls/engines/engine[n]/cutoff-switch', (m) => +!s.master[ix(m)], (m, v) => this.setMaster(ix(m), !T(v)));
    rw('controls/cockpit/engine-cutoff-rotate[n]', (m) => +s.master[ix(m)]);
    rw('controls/cockpit/engine-cutoff-translate[n]', () => 0);
    rw('controls/ignition/start-sw', () => s.engMode, (m, v) => { s.engMode = clamp(Math.round(+v), 0, 2); });
    rw('controls/ignition/start-sw-knob', () => s.engMode);
    bool('controls/engines/engine[n]/start-switch', (m) => s.manStart[ix(m)], (m, v) => { s.manStart[ix(m)] = v; });
    // ---- levers / sticks / pedals
    rw('controls/cockpit/throttle-lever[n]', (m) => s.lever[ix(m)]);
    rw('controls/engines/engine[n]/throttle', (m) => s.lever[ix(m)], (m, v) => this.setLevers(clamp(+v, 0, 1)));
    rw('controls/cockpit/reverse-lever[n]', () => (s.rev ? clamp(0.1 + 0.9 * (S().engine?.reverse || 0), 0, 1) : 0));
    rw('controls/cockpit/aileron-sidestick-capt', () => clamp(c().roll || 0, -1, 1));
    rw('controls/cockpit/elevator-sidestick-capt', () => clamp(c().pitch || 0, -1, 1));
    rw('controls/cockpit/aileron-sidestick-fo', () => clamp(c().roll || 0, -1, 1));
    rw('controls/cockpit/elevator-sidestick-fo', () => clamp(c().pitch || 0, -1, 1));
    rw('controls/cockpit/flaps-lever-rotate', () => [0, 1, 1, 2, 3, 4][cp.flapIdx()] ?? 0);
    rw('controls/cockpit/flaps-lever-translate(-pos)?', () => 0);
    rw('controls/cockpit/spoilers-lever-rotate', () => clamp(c().speedbrake || 0, 0, 1));
    rw('controls/cockpit/spoilers-lever-translate', () => +!!cp.sbArmed);
    rw('controls/cockpit/park-brk-rotate', () => +!!c().parkingBrake);
    rw('controls/cockpit/park-brk-translate-pos', () => 0);
    rw('controls/gear/brake-parking', () => +!!c().parkingBrake, (m, v) => { c().parkingBrake = T(v); });
    rw('controls/cockpit/gear-lever', () => ((c().gear ?? 1) >= 0.5 ? 3 : 0));
    rw('controls/cockpit/brake-pedal-(left|right)', () => clamp(c().brake || 0, 0, 1));
    rw('controls/flight/rudder', () => clamp(c().yaw || 0, -1, 1));
    rw('controls/flight/elevator-trim', () => clamp(c().trim || 0, -1, 1));
    rw('controls/gear/steering(\\[1\\])?', () => clamp((fm._steer || 0) / 1.3, -1, 1));
    // ---- FCU / EFIS knobs (rotation only, the values live in the cockpit)
    rw('it-autoflight/custom/(spd|hdg|alt|vs)-knb', (m) => cp.fcu.knob[m[1]] || 0);
    rw('controls/cockpit/(spd|hdg|alt|vs)-knb-translate', (m) => cp.fcu.press[m[1]] || 0);
    rw('it-autoflight/config/altitude-dial-mode', () => (cp.fcu.altStep === 1000 ? 1 : 0), (m, v) => { cp.fcu.altStep = T(v) ? 1000 : 100; });
    rw('it-autoflight/config/altitude-dial-mode-pos', () => (cp.fcu.altStep === 1000 ? 1 : 0));
    rw('instrumentation/efis(?:\\[(\\d)\\])?/mfd/pnl_mode-num(-pos)?', (m) => cp.ndMode[ix(m)]);
    rw('instrumentation/efis(?:\\[(\\d)\\])?/inputs/range-nm(-pos)?', (m) => ND_RANGES.indexOf(cp.ndRange[ix(m)]));
    rw('instrumentation/altimeter/setting-inhg', () => S().altimeter?.baro ?? 29.92);
    // ---- annunciators (controls/indicators/*: pushbutton legends, FCU / EFIS lamps, gear, autobrake)
    rw('controls/indicators/(.+)', (m) => +!!(this.pw() && this.ind(m[1])));
    rw('ECAM/warnings/master-(caution|warning)-light', (m) => +!!(this.pw() && this.ind(m[1] === 'caution' ? 'master-caut' : 'master-warn')), (m, v) => { if (!T(v)) { if (m[1] === 'caution') s.cautionAck = this.cautions().length; else s.warnAck = this.warnings().length; } });
    rw('controls/switches/annun-test', () => +!!this.annTest, (m, v) => { this.annTest = T(v); });
    for (const p of ['controls/gear/brake-parking', 'controls/cockpit/throttle-lever[0]', 'controls/cockpit/throttle-lever[1]', 'controls/cockpit/reverse-lever[0]', 'controls/cockpit/reverse-lever[1]',
      'controls/cockpit/flaps-lever-rotate', 'controls/cockpit/spoilers-lever-rotate', 'controls/cockpit/spoilers-lever-translate', 'controls/cockpit/park-brk-rotate', 'controls/cockpit/gear-lever',
      'controls/cockpit/aileron-sidestick-capt', 'controls/cockpit/elevator-sidestick-capt', 'controls/cockpit/aileron-sidestick-fo', 'controls/cockpit/elevator-sidestick-fo',
      'controls/cockpit/engine-cutoff-rotate[0]', 'controls/cockpit/engine-cutoff-rotate[1]', 'controls/ignition/start-sw-knob', 'controls/flight/elevator-trim',
      'it-autoflight/custom/spd-knb', 'it-autoflight/custom/hdg-knb', 'it-autoflight/custom/alt-knb', 'it-autoflight/custom/vs-knb',
      'controls/cockpit/spd-knb-translate', 'controls/cockpit/hdg-knb-translate', 'controls/cockpit/alt-knb-translate', 'controls/cockpit/vs-knb-translate',
      'instrumentation/efis/mfd/pnl_mode-num-pos', 'instrumentation/efis[1]/mfd/pnl_mode-num-pos', 'instrumentation/efis/inputs/range-nm-pos', 'instrumentation/efis[1]/inputs/range-nm-pos',
      'controls/cockpit/brake-pedal-left', 'controls/cockpit/brake-pedal-right', 'controls/gear/steering']) P.markLive(p);
  }

  // annunciator logic (FG controls/indicators/<name>)
  ind(n) {
    const s = this.s, cp = this.cp, ap = this.sys.ap, fm = this.fm, c = fm.controls;
    if (this.annTest) return true;
    let m;
    if ((m = /^bat([12])-off$/.exec(n))) return !s.bat[+m[1] - 1];
    if ((m = /^gen([12])-off$/.exec(n))) return !s.gen[+m[1] - 1];
    if ((m = /^gen([12])-fault$/.exec(n))) return s.gen[+m[1] - 1] && !this.genOn(+m[1] - 1);
    if (n === 'ext-pwr-avail') return this.extAvail() && !s.ext;
    if (n === 'ext-pwr-on') return this.extOn();
    if (n === 'apu-gen-off') return !s.apuGen;
    if (n === 'apu-gen-fault') return s.apuGen && s.apuMaster && s.apu >= 1 && false;
    if (n === 'apu-master-on') return s.apuMaster;
    if (n === 'apu-start-on') return s.apuStart && s.apu < 1;
    if (n === 'apu-start-avail') return s.apu >= 1;
    if (n === 'apu-bleed-on') return s.apuBleed;
    if (n === 'bustie-off') return !s.busTie;
    if (n === 'ac-ess-feed-alt') return s.acEss;
    if ((m = /^engine-([12])-bleed-off$/.exec(n))) return !s.bleed[+m[1] - 1];
    if ((m = /^engine-([12])-bleed-fault$/.exec(n))) return s.bleed[+m[1] - 1] && !this.running(+m[1] - 1) && false;
    if ((m = /^pack([12])-off$/.exec(n))) return !s.pack[+m[1] - 1];
    if ((m = /^pack([12])-fault$/.exec(n))) return s.pack[+m[1] - 1] && !this.running(0) && !this.running(1) && !(s.apu >= 1 && s.apuBleed);
    if ((m = /^fuel-tank-([lcr])([12])-off$/.exec(n))) return !s.pump[m[1] + m[2]];
    if (n === 'fuel-x-feed-on') return s.xfeed;
    if (n === 'fuel-x-feed-open') return s.xfeed;
    if (n === 'hyd-green-eng-pump-off') return !s.greenEdp;
    if (n === 'hyd-yellow-eng-pump-off') return !s.yellowEdp;
    if (n === 'hyd-blue-elec-pump-off') return !s.blueElec;
    if (n === 'hyd-yellow-elec-pump-on') return s.yellowElec;
    if (n === 'hyd-ptu-off') return !s.ptu;
    if (n === 'hyd-green-eng-pump-fault') return s.greenEdp && !this.running(0);
    if (n === 'hyd-yellow-eng-pump-fault') return s.yellowEdp && !this.running(1);
    if ((m = /^adr([123])-off$/.exec(n))) return !s.adr[+m[1] - 1];
    if ((m = /^ir([123])-off$/.exec(n))) return s.ir[+m[1] - 1] === 0;
    if ((m = /^ir([123])-fault$/.exec(n))) return s.ir[+m[1] - 1] > 0 && s.irT[+m[1] - 1] > 0 && Math.floor(performance.now() / 600) % 2 === 0;
    if (n === 'irs-on-bat') return s.ir.some((x) => x > 0) && !this.acPower() && this.fm.onGround;
    if (n === 'wing-anti-ice-on') return s.wingAI;
    if ((m = /^engine-([12])-anti-ice-on$/.exec(n))) return s.engAI[+m[1] - 1];
    if (n === 'window-heat-on') return s.probe === 1;
    if ((m = /^autobrake-(low|med|max)-on$/.exec(n))) return s.ab === { low: 1, med: 2, max: 3 }[m[1]];
    if ((m = /^autobrake-(low|med|max)-decel$/.exec(n))) return s.ab === { low: 1, med: 2, max: 3 }[m[1]] && !!cp._abActive && (cp._r?.gs || 0) > 10;
    if (n === 'brake-fan-on') return s.brakeFan;
    if ((m = /^gear-(left|right|nose)-down$/.exec(n))) return (fm.gearPos ?? 1) > 0.99;
    if ((m = /^gear-(left|right|nose)-unlocked$/.exec(n))) { const g = fm.gearPos ?? 1; return g > 0.01 && g < 0.99 || ((c.gear ?? 1) >= 0.5) !== (g > 0.5); }
    if (n === 'master-caut') return this.cautions().length > s.cautionAck;
    if (n === 'master-warn') return this.warnings().length > s.warnAck;
    if ((m = /^ecam-(\w+)$/.exec(n))) { const pg = { eng: 'eng', bleed: 'bleed', press: 'press', elec: 'elec', hyd: 'hyd', fuel: 'fuel', apu: 'apu', cond: 'cond', door: 'door', wheel: 'wheel', fctl: 'fctl', sts: 'sts' }[m[1]]; return !!pg && s.page === pg; }
    if ((m = /^efis-(capt|fo)-(fd|ls|cstr|wpt|vord|ndb|arpt)$/.exec(n))) {
      const k = m[1] === 'fo' ? 1 : 0;
      if (m[2] === 'fd') return !!cp.fd[k];
      if (m[2] === 'ls') return !!s.ls[k];
      return !!s.efisBtn[k][m[2]];
    }
    // FCU: AP / A/THR / LOC / APPR / EXPED lamps, managed dots, dashes, labels
    const F = cp.fcu;
    if (n === 'fcu-ap1') return ap.on && cp.apN === 1;
    if (n === 'fcu-ap2') return ap.on && cp.apN === 2;
    if (n === 'fcu-athr') return !!cp.athr.arm;
    if (n === 'fcu-loc') return (ap.lateral === 'NAV' || ap.armLat === 'NAV') && !F.appr;
    if (n === 'fcu-appr') return !!F.appr && (ap.lateral === 'APR' || !!ap.armLat || ap.vertical === 'GS' || !!ap.armGs);
    if (n === 'fcu-exped') return !!F.exped;
    if (n === 'fcu-spd-dash') return F.spdManaged;
    if (n === 'fcu-spd-mgt') return F.spdManaged;
    if (n === 'fcu-lat-dash') return F.hdgManaged;
    if (n === 'fcu-lat') return F.hdgManaged;
    if (n === 'fcu-alt-mgt') return !!F.altManaged;
    if (n === 'fcu-vs-dash') return !cp.vsMode;
    if (n === 'fcu-spd') return !F.mach;
    if (n === 'fcu-mach') return !!F.mach;
    if (n === 'fcu-hdg-vs') return !F.trkFpa;
    if (n === 'fcu-trk-fpa') return !!F.trkFpa;
    if (n === 'fcu-lvlch') return true;
    if (n === 'fcu-alt') return true;
    if (/^sidestick-prio/.test(n)) return false;
    return false;
  }

  // ECAM warnings (red) / cautions (amber) for the E/WD and the MASTER lights: [text, 'w' | 'c']
  warnings() {
    const fm = this.fm, c = fm.controls, r = this.cp._r || {}, out = [];
    const thrTo = this.s.lever.some((l) => l > DETENT.MCT - 0.03);
    if (fm.onGround && thrTo) {
      const fi = this.cp.flapIdx();
      if (fi < 1 || fi > 4) out.push('CONFIG FLAPS NOT IN T.O CONFIG');
      if (c.parkingBrake) out.push('CONFIG PARK BRK ON');
      if ((c.speedbrake || 0) > 0.05) out.push('CONFIG SPD BRK NOT RETRACTED');
    }
    if (!fm.onGround && (r.agl || 9999) < 750 && (fm.gearPos ?? 1) < 0.9 && this.s.lever.every((l) => l < 0.05)) out.push('L/G GEAR NOT DOWN');
    if (r.stall || r.stickShaker) out.push('STALL');
    if (r.overspeed) out.push('OVERSPEED');
    return out;
  }
  cautions() {
    const s = this.s, out = [];
    if (!this.pw()) return out;
    for (let i = 0; i < 2; i++) if (!this.running(i) && !this.fm.onGround) out.push(`ENG ${i + 1} SHUT DOWN`);
    for (let i = 0; i < 2; i++) if (s.gen[i] === false && this.running(i)) out.push(`ELEC GEN ${i + 1} OFF`);
    const hp = this.hydPress();
    if ((this.running(0) || this.running(1)) && hp.some((p) => p < 1500)) out.push(`HYD ${['G', 'B', 'Y'][hp.findIndex((p) => p < 1500)]} SYS LO PR`);
    if ((this.running(0) || this.running(1)) && !s.pump.l1 && !s.pump.l2 && !s.pump.c1) out.push('FUEL L TK PUMPS LO PR');
    if (this.running(0) && this.running(1) && s.ir.some((x) => x === 0)) out.push('NAV IR NOT ALIGNED');
    if (s.probe === 0 && (this.running(0) || this.running(1)) && !this.fm.onGround) out.push('ANTI ICE PROBES OFF');
    return out;
  }
  // E/WD memo (green / cyan): [text, colour]
  memo() {
    const s = this.s, cp = this.cp, fm = this.fm, c = fm.controls, r = cp._r || {}, out = [];
    const engOn = this.running(0) || this.running(1);
    if (fm.onGround && engOn && (r.gs || 0) < 40 && !cp._airborne) {
      // T.O memo
      out.push(['T.O AUTO BRK MAX', s.ab === 3 ? 'g' : 'c'], ['SIGNS ON', s.seatbelt && s.nosmoke ? 'g' : 'c'], ['CABIN CHECK', 'g'],
        ['SPLRS ARM', cp.sbArmed ? 'g' : 'c'], ['FLAPS T.O', cp.flapIdx() >= 1 && cp.flapIdx() <= 4 ? 'g' : 'c'], ['T.O CONFIG NORMAL', this.warnings().length ? 'c' : 'g']);
      return out;
    }
    if (!fm.onGround && (r.agl || 9999) < 2000 && (fm.gearPos ?? 1) > 0.5) {
      out.push(['LDG LDG GEAR DN', (fm.gearPos ?? 1) > 0.99 ? 'g' : 'c'], ['SIGNS ON', s.seatbelt ? 'g' : 'c'], ['CABIN CHECK', 'g'], ['SPLRS ARM', cp.sbArmed ? 'g' : 'c'], ['FLAPS FULL', cp.flapIdx() === 5 ? 'g' : 'c']);
      return out;
    }
    if (c.parkingBrake) out.push(['PARK BRK', 'g']);
    if (s.apu >= 1 && s.apuBleed) out.push(['APU BLEED', 'g']);
    else if (s.apu >= 1) out.push(['APU AVAIL', 'g']);
    if (s.seatbelt) out.push(['SEAT BELTS', 'g']);
    if (s.nosmoke) out.push(['NO SMOKING', 'g']);
    if (s.wingAI) out.push(['WING A.ICE', 'g']);
    if (s.engAI.some(Boolean)) out.push(['ENG A.ICE', 'g']);
    if (cp.sbArmed) out.push(['GND SPLRS ARMED', 'g']);
    if ((c.speedbrake || 0) > 0.05 && !fm.onGround) out.push(['SPEED BRK', 'g']);
    if (s.ab && fm.onGround) out.push([`AUTO BRK ${AB[s.ab]}`, 'g']);
    if (s.xfeed) out.push(['FUEL X FEED', 'g']);
    if (s.ir.some((x, i) => x > 0 && s.irT[i] > 0)) out.push([`IRS IN ALIGN ${Math.ceil(Math.max(...s.irT) / 60)} MN`, 'g']);
    if (s.strobe === 0 && !fm.onGround) out.push(['STROBE LT OFF', 'g']);
    return out;
  }

  // ------------------------------------------------------------------------------------------- actions
  setMaster(i, on) {
    const s = this.s;
    s.master[i] = on;
    if (!on) { this._set(`engine${i + 1}.fuel`, false); this._set(`engine${i + 1}.ign`, false); if (this.sys.eng?.[i]?.starter) this._press(`engine${i + 1}.abort`); return; }
    if (this.running(i)) { this._set(`engine${i + 1}.fuel`, true); return; }
    if (s.engMode !== 2 && !s.manStart[i]) this.msg = `ENG ${i + 1} MASTER: önce ENG MODE → IGN/START`;
  }

  // thrust levers: both together, snapping into the detents
  setLevers(v, i = -1) {
    const s = this.s;
    for (const [, x] of DETENTS) if (Math.abs(v - x) < 0.03) v = x;
    v = clamp(v, 0, 1);
    if (i >= 0) s.lever[i] = v; else s.lever[0] = s.lever[1] = v;
    if (v > 0.01 && s.rev) { s.rev = false; this._set('engine.reverse', 0); }
  }
  stepDetent(d) {
    const v = Math.max(...this.s.lever);
    const xs = DETENTS.map((x) => x[1]);
    let k = xs.findIndex((x) => Math.abs(x - v) < 0.02);
    if (k < 0) k = d > 0 ? xs.findIndex((x) => x > v) - 1 : xs.findIndex((x) => x > v);
    this.setLevers(xs[clamp(k + d, 0, xs.length - 1)]);
  }
  // lever position -> engine thrust command (JetSystems throttle 0..1): IDLE..CL linear to climb thrust, MCT, TOGA
  leverThrottle(v) { return v <= DETENT.CL ? (v / DETENT.CL) * 0.89 : v <= DETENT.MCT ? 0.89 + ((v - DETENT.CL) / (DETENT.MCT - DETENT.CL)) * 0.06 : 0.95 + ((v - DETENT.MCT) / (1 - DETENT.MCT)) * 0.05; }

  throttleLever(t) { return t <= 0.89 ? (t / 0.89) * DETENT.CL : t <= 0.95 ? DETENT.CL + ((t - 0.89) / 0.06) * (DETENT.MCT - DETENT.CL) : DETENT.MCT + ((t - 0.95) / 0.05) * (1 - DETENT.MCT); }

  toggleReverse() {
    const s = this.s;
    if (!s.rev && Math.max(...s.lever) > 0.02) { this.msg = 'Reverse: önce gaz kolları IDLE'; return; }
    if (!s.rev && !this.fm.onGround) { this.msg = 'Reverse: yalnız yerde'; return; }
    s.rev = !s.rev;
    this._set('engine.reverse', s.rev ? 1 : 0);
  }

  setAb(v) {
    const s = this.s, cp = this.cp;
    s.ab = clamp(v, 0, 3);
    cp.autobrake = [0, 1, 3, 4][s.ab];
  }

  // the FG A320 Nasal calls of the deck's picks
  nasal(script, dir = 1) {
    const cp = this.cp, c = this.fm.controls, s = this.s, F = cp.fcu;
    let m;
    if ((m = /flapsDown\((-?\d)\)/.exec(script))) { const N = this.fm.spec.flapNotches, i = clamp(cp.flapIdx() + +m[1], 0, N.length - 1); c.flaps = N[i]; return; }
    if (/gearDownSmart/.test(script)) {
      const down = (c.gear ?? 1) >= 0.5;
      if (down && this.fm.onGround) { this.msg = 'İniş takımı: yerde kilitli'; return; }
      c.gear = down ? 0 : 1; this._set('gear.handle', down ? 'UP' : 'DOWN');
      return;
    }
    if (/doRevThrust|unRevThrust/.test(script)) { this.toggleReverse(); return; }
    if (/deploySpeedbrake/.test(script)) { cp.sbArmed = false; c.speedbrake = clamp((c.speedbrake || 0) + 0.5, 0, 1); return; }
    if (/retractSpeedbrake/.test(script)) { cp.sbArmed = false; c.speedbrake = clamp((c.speedbrake || 0) - 0.5, 0, 1); return; }
    if ((m = /sysPageBtn\("(\w+)"\)/.exec(script))) { const p = PAGES[m[1]] || ''; s.page = s.page === p ? '' : p; return; }
    if (/stsBtn/.test(script)) { s.page = s.page === 'sts' ? '' : 'sts'; return; }
    if (/rclBtn/.test(script)) { s.cautionAck = s.warnAck = 0; return; }
    if (/clrBtn/.test(script)) { s.ecamClr++; s.cautionAck = this.cautions().length; return; }
    if ((m = /adrSw\((\d)\)/.exec(script))) { s.adr[+m[1]] = !s.adr[+m[1]]; return; }
    if ((m = /irModeSw\[(\d)\]/.exec(script))) { const k = +m[1]; const was = s.ir[k]; s.ir[k] = clamp(s.ir[k] + (dir > 0 ? 1 : -1), 0, 2); if (was === 0 && s.ir[k] > 0) s.irT[k] = this.fm.onGround ? 90 : 0; return; }
    if (/APUController|APUNodes/.test(script)) {
      if (!s.apuMaster) { this.msg = 'APU START: önce APU MASTER SW'; return; }
      if (!this.sys.state.electrical?.battery) { this.msg = 'APU START: önce BAT 1 + 2'; return; }
      if (s.apu < 1) s.apuStart = true;
      return;
    }
    if ((m = /arm_autobrake\((\d)\)/.exec(script)) || (m = /Autobrake\.mode\.getValue\(\) != (\d)/.exec(script))) { const v = +m[1]; this.setAb(s.ab === v ? 0 : v); return; }
    if ((m = /setNDRange\((\d),\s*(-?\d)\)/.exec(script))) { const k = +m[1], i = clamp(ND_RANGES.indexOf(cp.ndRange[k]) + +m[2], 0, ND_RANGES.length - 1); cp.ndRange[k] = ND_RANGES[i]; return; }
    if ((m = /set(Cpt|Fo)ND\((-?\d)\)/.exec(script))) { const k = m[1] === 'Fo' ? 1 : 0; cp.ndMode[k] = clamp(cp.ndMode[k] + +m[2], 0, 4); return; }
    if ((m = /(cpt|fo)_efis_btn|getprop\("\/instrumentation\/efis(\[1\])?\/inputs\/(\w+)"\)/.exec(script))) {
      const mm = /efis(\[1\])?\/inputs\/(\w+)/.exec(script);
      if (mm) { const k = mm[1] ? 1 : 0, key = mm[2].toLowerCase(); const B = s.efisBtn[k]; const was = !!B[key]; for (const x of ['cstr', 'wpt', 'vord', 'ndb', 'arpt']) B[x] = false; B[key] = !was; }
      return;
    }
    if (/toggleSTD/.test(script)) { const b = this.sys.state.altimeter?.baro ?? 29.92; this._set('altimeter.baro', Math.abs(b - 29.92) < 0.005 ? (this._qnh ?? 29.92) : ((this._qnh = b), 29.92)); return; }
    if ((m = /FCUController\.(\w+)\(/.exec(script))) { cp.fcuPress(m[1]); return; }
    if (/ATDisc/.test(script)) { cp.fcuPress('ATDisc'); return; }
    if ((m = /mcdu\.(button|pagebutton|lskbutton|rskbutton|arrowbutton)\("([^"]+)",\s*(\d)\)/.exec(script))) { cp.mcduKey(+m[3], m[1], m[2]); return; }
    if ((m = /slewPitchWheel\((-?\d)\)/.exec(script))) { c.trim = clamp((c.trim || 0) + +m[1] * 0.02, -1, 1); return; }
    if (/triggerDoor/.test(script)) { this.cp.ac?.toggleCargoDoor?.(); return; }
  }

  // ------------------------------------------------------------------------------------------- per frame
  update(dt, r) {
    const s = this.s, st = this.sys.state, sys = this.sys, fm = this.fm;
    if (!st) return;
    if (st !== this._st) { // systems reset (new flight): re-seed the deck
      const first = !this._st;
      this._st = st;
      if (!first) { this.reset(sys.mode || (sys.eng?.[0]?.running ? 'ready' : 'cold')); this.cp.props.vals?.clear?.(); }
      this.setAb(0);
      this._seedLevers = true;
    }
    if (this._seedLevers && r) {
      // airborne start: levers in the CL detent, A/THR active; on the ground: IDLE
      this._seedLevers = false;
      if (!fm.onGround && this.mode !== 'cold') { this.setLevers(DETENT.CL); this.cp.athr.arm = true; this.cp.fcu.alt = Math.round((r.altitude || 5000) / 100) * 100; }
      else this.setLevers(0);
    }
    if (!(dt > 0)) return;
    // batteries -> the sim's battery (both on); avionics follow (no avionics master on the A320)
    const bat = s.bat[0] || s.bat[1];
    if (st.electrical) {
      if (!!st.electrical.battery !== bat) this._set('electrical.battery', bat);
      if (st.electrical.avionics !== bat) st.electrical.avionics = bat;
      for (let i = 0; i < 2; i++) if (!!st.electrical['gen' + (i + 1)] !== s.gen[i]) this._set('electrical.gen' + (i + 1), s.gen[i]);
    }
    // APU: MASTER SW opens the inlet flap, START -> ~40 s to AVAIL; off: ~10 s cool-down
    if (!s.apuMaster || !bat) { s.apuStart = false; s.apu = approach(s.apu, 0, dt / 12); }
    else if (s.apuStart || s.apu > 0) { s.apu = approach(s.apu, 1, dt / 40); if (s.apu >= 1) s.apuStart = false; }
    sys.extPower = this.apuGenOn() || this.extOn();
    if (s.ext && !this.extAvail()) s.ext = false;
    // ADIRS alignment (ground: 90 s with the IRs on, NAV once aligned)
    for (let i = 0; i < 3; i++) { if (s.ir[i] === 0) s.irT[i] = 90; else if (bat) s.irT[i] = Math.max(0, s.irT[i] - dt); }
    // engines: FADEC auto start (MODE IGN/START + MASTER ON), master = fuel
    for (let i = 0; i < 2; i++) {
      const e = sys.eng?.[i], key = `engine${i + 1}`;
      const wantFuel = s.master[i];
      if (!!st[key]?.fuel !== wantFuel && (wantFuel ? (e?.running || (e?.n2 || 0) > 16 || !e?.starter && (e?.n2 || 0) > 50) : true)) this._set(`${key}.fuel`, wantFuel);
      if (s.master[i] && !e?.running && (s.engMode === 2 || s.manStart[i])) {
        if (!e?.starter && (e?.n2 || 0) < 20 && !this._startTried?.[i]) {
          if (this.bleedFor(i)) { this._press(`${key}.start`); this._set(`${key}.ign`, true); (this._startTried ??= [false, false])[i] = true; }
          else if (!this._noBleedMsg) { this.msg = `ENG ${i + 1} START: bleed havası yok (APU + APU BLEED veya diğer motor)`; this._noBleedMsg = 3; }
        }
      } else if (this._startTried) this._startTried[i] = false;
      if (e?.running && st[key]?.ign && s.engMode !== 2) this._set(`${key}.ign`, false);
      if (s.engMode === 0 && e?.starter && !s.master[i] && !this._crankT) this._crankT = 1; // CRANK: dry motoring (cosmetic)
    }
    if (this._noBleedMsg > 0) this._noBleedMsg -= dt; else this._noBleedMsg = 0;
    if (s.engMode === 2 && this.running(0) && this.running(1) && !sys.eng?.[0]?.starter && !sys.eng?.[1]?.starter) this._idleMode = (this._idleMode || 0) + dt;
    // hydraulics -> the sim's auxiliary pump / hydraulic quantity (green / yellow drive gear, flaps, brakes)
    const hp = this.hydPress();
    const aux = this.acPower() && (s.yellowElec || s.blueElec);
    if (!!st.hydraulics?.auxPump !== aux) this._set('hydraulics.auxPump', aux);
    void hp;
    // lights -> the sim's light switches (exterior light sprites, power load)
    const L = st.lights || {};
    const want = { beacon: s.beacon, strobe: s.strobe === 2 || (s.strobe === 1 && !fm.onGround), nav: s.nav > 0, landing: s.land.some((x) => x === 2), taxi: s.nose > 0 };
    for (const k of Object.keys(want)) if (!!L[k] !== want[k]) this._set('lights.' + k, want[k]);
    if (!!st.pitotHeat !== (s.probe === 1 || (this.running(0) || this.running(1)))) this._set('pitotHeat', s.probe === 1 || this.running(0) || this.running(1));
    // thrust levers -> engine thrust command (A/THR in the cockpit may take over between IDLE and CL)
    // (keyboard / joystick throttle and reverse move the levers: the sim value wins when it changed outside the deck)
    const lv = Math.max(s.lever[0], s.lever[1]), thr = st.engine?.throttle ?? 0;
    if (!this.cp.athr.active) {
      if (this._lv != null && lv === this._lv && this._thr != null && Math.abs(thr - this._thr) > 0.004) this.setLevers(this.throttleLever(thr));
      else { const th = this.leverThrottle(lv); if (Math.abs(thr - th) > 0.001) this._set('engine.throttle', th); }
    }
    this._lv = Math.max(s.lever[0], s.lever[1]);
    this._thr = st.engine?.throttle ?? 0;
    const revSim = (st.engine?.reverse || 0) > 0.5;
    if (this._rev != null && s.rev === this._rev && revSim !== s.rev) s.rev = revSim;
    else if (revSim !== s.rev) this._set('engine.reverse', s.rev ? 1 : 0);
    this._rev = s.rev;
    // ECAM page auto-select (no manual page): ENG during start, WHEEL on the ground, CRUISE in flight
    if (!s.page) {
      const starting = sys.eng?.some((e) => e?.starter);
      this.autoPage = starting ? 'eng' : s.apuStart ? 'apu' : fm.onGround ? (this.running(0) || this.running(1) ? 'wheel' : 'door') : (fm.gearPos ?? 1) > 0.5 ? 'wheel' : 'cruise';
    }
  }

  // ------------------------------------------------------------------------------------------- hit zones
  bind() {
    const THREE = this.cp.THREE;
    const cp = this.cp, P = cp.props;
    // every property a pick writes animates live (switch bats, knobs, covers, pushbutton travel)
    for (const n of cp.fgNodes) for (const a of n.userData.fg || []) {
      if (/^(pick|knob|slider)$/.test(a.t)) for (const act of a.act || []) for (const b of act.b || []) if (b.p) P.markLive(b.p);
      if ((a.t === 'translate' || a.t === 'rotate') && a.p && /^controls\/cockpit\/.*translate|-pos$/.test(a.p)) P.markLive(a.p);
    }
    const groups = new Map();
    for (const n of cp.fgNodes) {
      const picks = (n.userData.fg || []).filter((a) => /^(pick|knob|slider)$/.test(a.t) && (a.act || []).length);
      if (!picks.length) continue;
      const acts = picks.flatMap((a) => a.act || []);
      const key = n.userData.inst + '|' + JSON.stringify(acts);
      let G = groups.get(key);
      if (!G) groups.set(key, (G = { inst: n.userData.inst, obj: n.userData.obj, nodes: [], acts }));
      G.nodes.push(n);
    }
    let nZones = 0;
    for (const G of groups.values()) {
      const b = new THREE.Box3();
      for (const n of G.nodes) { const bb = cp.fgBoxes.get(n); if (bb) b.union(bb); }
      if (b.isEmpty() || b.getSize(new THREE.Vector3()).length() > 0.5) continue;
      const ctl = this._ctl(G);
      if (!ctl) continue;
      cp._hitBox(b, ctl, { pad: 0.003, min: 0.01 });
      nZones++;
    }
    // own zones: FG objects without picks
    const box = (re) => {
      const b = new THREE.Box3();
      for (const n of cp.fgNodes) if (re.test(n.userData.obj)) { const bb = cp.fgBoxes.get(n); if (bb) b.union(bb); }
      return b.isEmpty() ? null : b;
    };
    const eb = box(/^exped$/);
    if (eb) cp._hitBox(eb, { label: () => `EXPED${cp.fcu.exped ? ': ON' : ''}`, guide: 'EXPED', click: () => { cp.fcuPress('EXPED'); cp._click(); } }, { pad: 0.003 });
    cp.fgZones = nZones;
  }

  // one FG pick group -> control
  _ctl(G) {
    const cp = this.cp, s = this.s, sys = this.sys, c = this.fm.controls;
    const objs = G.nodes.map((n) => n.userData.obj);
    const obj = objs.find((o) => NAMES[o] || GUIDES[o]) || objs.slice().sort((a, b) => a.length - b.length)[0];
    const acts = G.acts;
    if (/screen$|^dcduScreen/.test(obj)) return null; // FG popup displays
    const nm = NAMES[obj] || prettify(obj);
    const guide = GUIDES[obj];
    const val = () => VALUE(this, obj);
    const label = () => { const v = val(); return `${nm}${v !== '' && v != null ? ': ' + v : ''}`; };
    let m;
    // ---- FCU knobs: wheel = turn, click = push (managed / level off), Shift+click = pull (selected)
    if ((m = /^(spd|hdg|alt|vs)-sel$|^hdg_sel$/.exec(obj))) {
      const k = obj.startsWith('hdg') ? 'hdg' : m[1];
      const KN = { spd: 'SPD', hdg: 'HDG', alt: 'ALT', vs: 'V/S' };
      return { label: () => `FCU ${KN[k]}: ${cp.fcuText(k)} — tekerlek: çevir (Shift ×10) · tık: PUSH (managed) · Shift+tık: PULL (selected)`, guide: GUIDES[obj], cursor: 'ew-resize',
        click: (p, e = {}) => { cp.fcuPress(`${KN[k].replace('/', '')}${e.shiftKey ? 'Pull' : 'Push'}`); cp._click(); },
        wheel: (d, e = {}) => cp.fcuTurn(k, (d > 0 ? 1 : -1) * (e.shiftKey ? 10 : 1)) };
    }
    if (obj === 'alt-sel-mode') return { label: () => `ALT seçim adımı: ${cp.fcu.altStep}`, click: () => { cp.fcu.altStep = cp.fcu.altStep === 100 ? 1000 : 100; cp._click(); }, wheel: () => { cp.fcu.altStep = cp.fcu.altStep === 100 ? 1000 : 100; } };
    // ---- thrust levers (both together; Shift: this lever only)
    if ((m = /^thr_([lr])_body$/.exec(obj))) {
      const k = m[1] === 'r' ? 1 : 0;
      const move = (dv, e = {}) => { if (e.shiftKey) this.setLevers(s.lever[k] + dv, k); else this.setLevers(Math.max(...s.lever) + dv); };
      return { label: () => `Gaz kolları: ${this.leverName(0)}${s.lever[0] !== s.lever[1] ? ' / ' + this.leverName(1) : ''} (IDLE · CL · FLX/MCT · TOGA) — tık: bir kademe ileri · Shift+tık: geri · tekerlek / sürükle`,
        guide: k === 0 ? ['Thrust levers', 'TOGA', 'CL detent'] : undefined, cursor: 'ns-resize',
        click: (p, e = {}) => { this.stepDetent(e.shiftKey ? -1 : 1); cp._click(); },
        drag: (dy) => move(-dy * 0.004), wheel: (d, e) => move(d * 0.04, e) };
    }
    if (/^rev_[lr]$|^thr_[lr]_button$/.test(obj) && /Rev/.test(JSON.stringify(acts))) return { label: () => `Ters itki (reverser): ${s.rev ? 'ON' : 'OFF'}`, guide: 'Reverse', click: () => { this.toggleReverse(); cp._click(); } };
    if (/^thr_[lr]_button$/.test(obj)) return { label: () => 'A/THR instinctive disconnect', click: () => { cp.fcuPress('ATDisc'); cp._click(); } };
    if ((m = /^([LR])cutoff$/.exec(obj))) {
      const k = m[1] === 'R' ? 1 : 0;
      return { label: () => `ENG ${k + 1} MASTER: ${s.master[k] ? 'ON' : 'OFF'}`, guide: `Engine master ${k + 1}`, click: () => { this.setMaster(k, !s.master[k]); cp._click(); } };
    }
    if (obj === 'eng_mode' || obj === 'eng_mode.mark') {
      const M = ['CRANK', 'NORM', 'IGN/START'];
      return { label: () => `ENG MODE: ${M[s.engMode]}`, guide: 'Engine mode', cursor: 'ew-resize', click: (p, e = {}) => { s.engMode = clamp(s.engMode + (e.shiftKey ? -1 : 1), 0, 2); cp._click(); }, wheel: (d) => { s.engMode = clamp(s.engMode + (d > 0 ? 1 : -1), 0, 2); } };
    }
    if (/^FlapsLever/.test(obj)) return { label: () => `FLAPS: ${this.fm.spec.flapNames[cp.flapIdx()]} (0 · 1 · 1+F · 2 · 3 · FULL) — tık: bir kademe aşağı · Shift+tık: yukarı`, guide: 'Flaps', cursor: 'ns-resize',
      click: (p, e = {}) => { this.nasal(`controls.flapsDown(${e.shiftKey ? -1 : 1})`); cp._click(); }, wheel: (d) => this.nasal(`controls.flapsDown(${d > 0 ? -1 : 1})`) };
    if (obj === 'SpdBrk') {
      const name = () => (cp.sbArmed ? 'ARMED' : (c.speedbrake || 0) > 0.99 ? 'FULL' : (c.speedbrake || 0) > 0.01 ? '1/2' : 'RET');
      const step = (d) => {
        const lv = cp.sbArmed ? -1 : Math.round((c.speedbrake || 0) * 2);
        const nv = clamp(lv + d, -1, 2);
        cp.sbArmed = nv === -1; c.speedbrake = Math.max(0, nv) / 2;
      };
      return { label: () => `SPEED BRAKE: ${name()} — tık: dışarı · Shift+tık: geri (RET'den Shift+tık: ARM)`, guide: 'Speedbrake', cursor: 'ns-resize',
        click: (p, e = {}) => { step(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => step(d > 0 ? -1 : 1) };
    }
    if (obj === 'ParkBrk') return { label: () => `PARKING BRK: ${c.parkingBrake ? 'ON' : 'OFF'}`, guide: 'Parking brake', click: () => { c.parkingBrake = !c.parkingBrake; cp._click(); } };
    if (obj === 'gear_lever') return { label: () => `İniş takımı kolu: ${(c.gear ?? 1) >= 0.5 ? 'DOWN' : 'UP'}`, guide: 'Gear lever', click: () => { this.nasal('controls.gearDownSmart(1)'); cp._click(); } };
    if ((m = /^(abs|dec)_(low|med|max)/.exec(obj))) { const v = { low: 1, med: 2, max: 3 }[m[2]]; return { label: () => `AUTO BRK ${m[2].toUpperCase()}: ${s.ab === v ? 'ON' : 'OFF'}`, guide: v === 3 ? ['Autobrake', 'Autobrake MAX'] : v === 2 ? 'Autobrake MED' : 'Autobrake LO', click: () => { this.setAb(s.ab === v ? 0 : v); cp._click(); } }; }
    if (obj === 'master_caution' || obj === 'master_caution_on') return { label: () => 'MASTER CAUTION (sıfırla)', click: () => { s.cautionAck = this.cautions().length; cp._click(); } };
    if (obj === 'master_warning' || obj === 'master_warning_on') return { label: () => 'MASTER WARNING (sıfırla)', click: () => { s.warnAck = this.warnings().length; cp._click(); } };
    if (/^ls(_fo)?$|^ls\.001$/.test(obj)) { const k = /fo|001/.test(obj) ? 1 : 0; return { label: () => `LS (ILS ölçeği): ${ON(s.ls[k])}`, click: () => { s.ls[k] = !s.ls[k]; cp._click(); } }; }
    if (!acts.length) return null;
    const adjusts = acts.some((a) => (a.b || []).some((b) => b.cmd === 'property-adjust' || (b.cmd === 'property-cycle' && b.vs))) || acts.some((a) => a.btn === 'inc');
    return {
      label, guide, cursor: adjusts ? 'ew-resize' : undefined,
      click: (p, e = {}) => { this._exec(acts, e.shiftKey ? -1 : 1); cp._click(); },
      wheel: (d) => this._exec(acts, d > 0 ? 1 : -1, true),
    };
  }

  // FG bindings: dir +1 = button 0 / increase, -1 = button 1 / decrease
  _exec(acts, dir, wheel = false) {
    const P = this.cp.props;
    const incdec = acts.find((a) => a.btn === (dir > 0 ? 'inc' : 'dec'));
    const main = acts.filter((a) => a.btn !== 'inc' && a.btn !== 'dec' && a.btn !== '3' && a.btn !== '4');
    const wheelAct = wheel ? acts.find((a) => a.btn === (dir > 0 ? '3' : '4')) : null;
    let a = incdec || wheelAct;
    if (!a) a = main.find((x) => +x.btn === (dir > 0 ? 0 : 1) && x.btn !== '') || main.find((x) => x.btn === '' || x.btn == null) || main[0];
    if (!a) return false;
    const toggleOnly = (a.b || []).every((b) => b.cmd !== 'property-adjust' && b.cmd !== 'property-cycle');
    if (wheel && toggleOnly && !incdec && !wheelAct && (a.b || []).some((b) => b.cmd === 'property-toggle')) {
      for (const b of a.b) if (b.cmd === 'property-toggle' && b.p) { const want = dir > 0; if (T(P.get(b.p)) !== want) P.set(b.p, want); }
      return true;
    }
    for (const b of a.b || []) {
      const p = b.p;
      if (p && /generic\/click|sim\/sound/.test(p)) continue;
      switch (b.cmd) {
        case 'property-toggle': if (p) P.set(p, !T(P.get(p))); break;
        case 'property-assign': {
          if (!p || b.v == null) break;
          const v = isNaN(+b.v) ? b.v : +b.v;
          P.set(p, v);
          if (/translate/.test(p) && +v) setTimeout(() => P.set(p, 0), 220); // pushbutton travel springs back (FG mod-up)
          break;
        }
        case 'property-adjust': {
          if (!p) break;
          let v = (+P.get(p) || 0) + (b.step ?? b.f ?? 1) * dir;
          if (b.wrap === 'true' && b.min != null && b.max != null) { const span = b.max - b.min + (Number.isInteger(b.min) ? 1 : 0); v = b.min + ((((v - b.min) % span) + span) % span); }
          else { if (b.min != null) v = Math.max(b.min, v); if (b.max != null) v = Math.min(b.max, v); }
          P.set(p, Math.round(v * 1000) / 1000);
          break;
        }
        case 'property-cycle': {
          if (!p) break;
          if (b.vs) {
            const L = b.vs.map((x) => (isNaN(+x) ? x : +x)), cur = P.get(p);
            let i = L.findIndex((x) => String(x) === String(typeof cur === 'boolean' ? +cur : cur));
            i = i < 0 ? 0 : b.wrap === 'false' ? clamp(i + dir, 0, L.length - 1) : (i + dir + L.length) % L.length;
            P.set(p, L[i]);
          } else P.set(p, isNaN(+b.v) ? b.v : +b.v);
          break;
        }
        case 'nasal': if (b.script && !/^\s*setprop\("sim\/sound/.test(b.script) && !/core\.pushbutton/.test(b.script)) this.nasal(b.script, dir); break;
        default: break;
      }
    }
    return true;
  }
}

// ------------------------------------------------------------------------------------------- names / guides
const prettify = (o) => o.replace(/Btn$|Swtch$|Knb$|\.mark$|\.cpt$|\.fo$/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.]/g, ' ').toUpperCase();
const NAMES = {
  BatteryBtn1: 'BAT 1', BatteryBtn2: 'BAT 2', ExtPwrBtn: 'EXT PWR', Gen1Btn: 'GEN 1', Gen2Btn: 'GEN 2', APUGenBtn: 'APU GEN', BusTieBtn: 'BUS TIE', ACESSFeedBtn: 'AC ESS FEED',
  APUMasterBtn: 'APU MASTER SW', APUStartBtn: 'APU START', APUBleedBtn: 'APU BLEED', Eng1BleedBtn: 'ENG 1 BLEED', Eng2BleedBtn: 'ENG 2 BLEED', ACPack1Btn: 'PACK 1', ACPack2Btn: 'PACK 2',
  XbleedKnb: 'X BLEED (SHUT / AUTO / OPEN)', ACFlowKnb: 'PACK FLOW',
  LFuelTank1Btn: 'FUEL L TK PUMP 1', LFuelTank2Btn: 'FUEL L TK PUMP 2', CFuelTank1Btn: 'FUEL CTR TK PUMP 1', CFuelTank2Btn: 'FUEL CTR TK PUMP 2', RFuelTank1Btn: 'FUEL R TK PUMP 1', RFuelTank2Btn: 'FUEL R TK PUMP 2', FuelXFeedBtn: 'FUEL X FEED',
  GreenEngPump2: 'HYD GREEN ENG 1 PUMP', YellowEngPump: 'HYD YELLOW ENG 2 PUMP', BlueElecPump: 'HYD BLUE ELEC PUMP', YellowElecPump: 'HYD YELLOW ELEC PUMP', PTU2: 'HYD PTU',
  ADR1Btn: 'ADIRS ADR 1', ADR2Btn: 'ADIRS ADR 2', ADR3Btn: 'ADIRS ADR 3', IR1ModeKnb: 'ADIRS IR 1 (OFF / NAV / ATT)', IR2ModeKnb: 'ADIRS IR 2 (OFF / NAV / ATT)', IR3ModeKnb: 'ADIRS IR 3 (OFF / NAV / ATT)',
  WingAntiIceBtn: 'WING ANTI ICE', Eng1AntiIceBtn: 'ENG 1 ANTI ICE', Eng2AntiIceBtn: 'ENG 2 ANTI ICE', PrbWinHeatBtn: 'PROBE / WINDOW HEAT',
  BeaconLtSwtch: 'BEACON', WingLtSwtch: 'WING lights', StrobeLtSwtch: 'STROBE (OFF / AUTO / ON)', NavLogoLtSwtch: 'NAV & LOGO', LandingLtSwtch: 'LAND L (RETRACT / OFF / ON)', LandingLtRSwtch: 'LAND R (RETRACT / OFF / ON)',
  NoseLtSwtch: 'NOSE (OFF / TAXI / T.O)', TurnoffLtSwtch: 'RWY TURN OFF', SeatBeltSwtch: 'SEAT BELTS', NoSmokingSwtch: 'NO SMOKING', EmerExtLtSwtch: 'EMER EXIT LT', DomeLtSwtch: 'DOME light',
  Eng1ManStartBtn: 'ENG 1 MAN START', Eng2ManStartBtn: 'ENG 2 MAN START', brk_fan: 'BRK FAN', ap1: 'AP 1', ap2: 'AP 2', 'a-thr': 'A/THR', loc: 'LOC', appr: 'APPR', fd1: 'FD (kaptan)', fd2: 'FD (F/O)',
  'spd-mach': 'SPD / MACH', 'hdg-vs': 'HDG V/S - TRK FPA', metric_alt: 'METRIC ALT', nd_mode: 'ND MODE (kaptan)', nd_mode_fo: 'ND MODE (F/O)', nd_range: 'ND RANGE (kaptan)', nd_range_fo: 'ND RANGE (F/O)',
  qnh_cpt_knb: 'BARO (QNH / STD)', qnh_fo_knb: 'BARO (QNH / STD)', ecam_eng: 'ECAM ENG', ecam_bleed: 'ECAM BLEED', ecam_press: 'ECAM PRESS', ecam_elec: 'ECAM ELEC', ecam_hyd: 'ECAM HYD', ecam_fuel: 'ECAM FUEL',
  ecam_apu: 'ECAM APU', ecam_cond: 'ECAM COND', ecam_door: 'ECAM DOOR', ecam_wheel: 'ECAM WHEEL', ecam_fctl: 'ECAM F/CTL', ecam_sts: 'ECAM STS', ecam_clr: 'ECAM CLR', ecam_rcl: 'ECAM RCL',
  rudder_trim: 'RUDDER TRIM', RudderTrim: 'RUDDER TRIM', trim_1: 'Pitch trim tekerleği', atc_stby: 'Transponder modu',
};
const GUIDES = {
  BatteryBtn1: ['Battery', 'BAT 1'], BatteryBtn2: 'BAT 2', ExtPwrBtn: 'EXT PWR', APUMasterBtn: 'APU master', APUStartBtn: 'APU start', APUBleedBtn: 'APU bleed', APUGenBtn: 'APU gen',
  Gen1Btn: 'Gen 1', Gen2Btn: 'Gen 2', ACPack1Btn: 'Packs', ACPack2Btn: 'Pack 2', LFuelTank1Btn: 'Fuel pumps', FuelXFeedBtn: 'Crossfeed',
  IR1ModeKnb: 'IRS', IR2ModeKnb: 'IRS 2', IR3ModeKnb: 'IRS 3', BeaconLtSwtch: 'Beacon', StrobeLtSwtch: 'Strobe', NavLogoLtSwtch: 'Nav lights', LandingLtSwtch: 'Landing lights', NoseLtSwtch: 'Taxi light',
  TurnoffLtSwtch: 'Turnoff lights', SeatBeltSwtch: 'Seat belts', PrbWinHeatBtn: 'Probe heat', WingAntiIceBtn: 'Wing anti-ice', ap1: ['A/P', 'AP1'], 'a-thr': ['A/T arm', 'A/THR'], loc: 'LOC', appr: 'APP',
  'spd-sel': 'MCP speed', hdg_sel: ['MCP heading', 'HDG SEL'], 'alt-sel': ['MCP altitude', 'LVL CHG'], 'vs-sel': 'V/S', fd1: 'FD', nd_mode: 'ND mode', ecam_eng: 'ECAM ENG', GreenEngPump2: 'Hydraulics',
};
function VALUE(d, obj) {
  const s = d.s, P = d.cp.props;
  const k = {
    BatteryBtn1: () => ON(s.bat[0]), BatteryBtn2: () => ON(s.bat[1]), ExtPwrBtn: () => (s.ext ? 'ON' : d.extAvail() ? 'AVAIL' : '—'), Gen1Btn: () => ON(s.gen[0]), Gen2Btn: () => ON(s.gen[1]),
    APUGenBtn: () => ON(s.apuGen), BusTieBtn: () => (s.busTie ? 'AUTO' : 'OFF'), APUMasterBtn: () => ON(s.apuMaster), APUStartBtn: () => (s.apu >= 1 ? 'AVAIL' : s.apuStart ? `ON (%${Math.round(s.apu * 100)})` : 'OFF'),
    APUBleedBtn: () => ON(s.apuBleed), Eng1BleedBtn: () => ON(s.bleed[0]), Eng2BleedBtn: () => ON(s.bleed[1]), ACPack1Btn: () => ON(s.pack[0]), ACPack2Btn: () => ON(s.pack[1]),
    XbleedKnb: () => ['SHUT', 'AUTO', 'OPEN'][s.xbleed], LFuelTank1Btn: () => ON(s.pump.l1), LFuelTank2Btn: () => ON(s.pump.l2), CFuelTank1Btn: () => ON(s.pump.c1), CFuelTank2Btn: () => ON(s.pump.c2),
    RFuelTank1Btn: () => ON(s.pump.r1), RFuelTank2Btn: () => ON(s.pump.r2), FuelXFeedBtn: () => (s.xfeed ? 'OPEN' : 'SHUT'), GreenEngPump2: () => ON(s.greenEdp), YellowEngPump: () => ON(s.yellowEdp),
    BlueElecPump: () => (s.blueElec ? 'AUTO' : 'OFF'), YellowElecPump: () => ON(s.yellowElec), PTU2: () => (s.ptu ? 'AUTO' : 'OFF'),
    ADR1Btn: () => ON(s.adr[0]), ADR2Btn: () => ON(s.adr[1]), ADR3Btn: () => ON(s.adr[2]),
    IR1ModeKnb: () => irTxt(s, 0), IR2ModeKnb: () => irTxt(s, 1), IR3ModeKnb: () => irTxt(s, 2),
    WingAntiIceBtn: () => ON(s.wingAI), Eng1AntiIceBtn: () => ON(s.engAI[0]), Eng2AntiIceBtn: () => ON(s.engAI[1]), PrbWinHeatBtn: () => (s.probe ? 'ON' : 'AUTO'),
    BeaconLtSwtch: () => ON(s.beacon), WingLtSwtch: () => ON(s.wing), StrobeLtSwtch: () => ['OFF', 'AUTO', 'ON'][s.strobe], NavLogoLtSwtch: () => ['OFF', '1', '2'][s.nav],
    LandingLtSwtch: () => ['RETRACT', 'OFF', 'ON'][s.land[0]], LandingLtRSwtch: () => ['RETRACT', 'OFF', 'ON'][s.land[1]], NoseLtSwtch: () => ['OFF', 'TAXI', 'T.O'][s.nose], TurnoffLtSwtch: () => ON(s.turnoff),
    SeatBeltSwtch: () => ['OFF', 'ON', 'ON'][+s.seatbelt] || 'ON', NoSmokingSwtch: () => ['OFF', 'AUTO', 'ON'][s.nosmoke], Eng1ManStartBtn: () => ON(s.manStart[0]), Eng2ManStartBtn: () => ON(s.manStart[1]),
    brk_fan: () => ON(s.brakeFan), ap1: () => ON(d.sys.ap.on && d.cp.apN === 1), ap2: () => ON(d.sys.ap.on && d.cp.apN === 2), 'a-thr': () => (d.cp.athr.active ? 'ACTIVE' : d.cp.athr.arm ? 'ARMED' : 'OFF'),
    fd1: () => ON(d.cp.fd[0]), fd2: () => ON(d.cp.fd[1]), nd_mode: () => ND_MODES[d.cp.ndMode[0]], nd_mode_fo: () => ND_MODES[d.cp.ndMode[1]], nd_range: () => `${d.cp.ndRange[0]} NM`, nd_range_fo: () => `${d.cp.ndRange[1]} NM`,
    qnh_cpt_knb: () => baroTxt(d), qnh_fo_knb: () => baroTxt(d), trim_1: () => `${((d.fm.controls.trim || 0) * 4).toFixed(1)}° (tekerlek)`,
  }[obj];
  if (k) return k();
  void P;
  return '';
}
const irTxt = (s, i) => `${['OFF', 'NAV', 'ATT'][s.ir[i]]}${s.ir[i] && s.irT[i] > 0 ? ` (hizalanıyor ${Math.ceil(s.irT[i])} s)` : ''}`;
const baroTxt = (d) => { const b = d.sys.state.altimeter?.baro ?? 29.92; return Math.abs(b - 29.92) < 0.005 ? 'STD' : `${Math.round(b * 33.8639)} hPa`; };
