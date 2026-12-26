// Concorde systems layer under the FlightGear flight deck (stage 3): binds the FG property tree the imported deck
// reads and writes (3D <pick> actions, engineer 2D panel actions, instrument animations) to our simulation:
//   - JetSystems (sys): two simulated Olympus "sides" (engines 1+2 / 3+4). Here each of the four Olympus has its own
//     HP valve, starter, spool-up and reheat selector; the side's spool drives every running engine of that side and
//     fm.jetThrust / fm.n1 are rewritten per engine after each systems step (so a dead engine gives no thrust).
//   - electrical: 2 batteries, 4 CSD-driven generators (-> sys gen1 / gen2), ground power, bus probes / voltmeters
//   - fuel: 13 tanks (FG tank[0..12]): collectors 1-4 feed the engines, mains 5-8 refill them, trim tanks 9 + 10
//     (forward) and 11 (tail). Trim transfer 9/10 -> 11 moves the CG aft for supersonic flight (and back for the
//     approach); the CG drives the CG gauge and a pitching moment vs the Mach CG schedule (fm.extMoment)
//   - hydraulics green / blue / yellow (engine pumps, ground cart), RAT; intake ramps (auto Mach schedule / manual)
//   - AFCS: AP 1/2, FD 1/2, A/T 1/2 and the Concorde modes (HH, TH, VL, INS, GL, LA, AH, AA, VS, PH, IP, MP, CL, IA,
//     IH, MH, TU) on top of the shared KAP 140 (sys.ap); FG mode strings feed the mode-button lamps
//   - lights, anti-ice, radios, altimeters, gear, parking brake, nose / visor lever, master warning (MWS)
// Every FG property a control writes that has no sim behind it keeps its real name as local state (FGProps.vals), so
// switches still move and their panel lamps / legends follow.
import { TFE731, n1ThrustFrac } from '../../systems/jet/turbofan.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const LB = 2.20462;
const side = (i) => (i < 2 ? 0 : 1);
const truthy = (v) => v === true || v === 'true' || (typeof v === 'number' && v !== 0) || v === '1';

// tank capacities (kg) and CG arms (% of the reference chord): collectors 1-4, mains 5-8, forward trim 9 / 10,
// tail trim 11, 5A / 7A (FG tank[11], tank[12])
const CAP = [4700, 4600, 4600, 4700, 9000, 10300, 9000, 10300, 11300, 11300, 10300, 1900, 1900];
const ARM = [54, 54, 54, 54, 50, 57, 50, 57, 31, 31, 93, 55, 55];
const CAP_SUM = CAP.reduce((a, b) => a + b, 0);
const DRY_CG = 57.5; // aircraft without fuel (OEW + payload)
const TRANSFER = 2000 / 60; // kg/s trim transfer (~2 t/min, both galleries)
// CG envelope vs Mach (fwd / aft limits) and the schedule we trim to (middle)
const CG_FWD = [[0, 51.5], [0.9, 52.5], [1.5, 55], [2.0, 57]];
const CG_AFT = [[0, 54.5], [0.9, 55.5], [1.5, 58], [2.0, 59.5]];
const lerpT = (t, x) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (x - t[i - 1][0])) / (t[i][0] - t[i - 1][0]);
  return t[t.length - 1][1];
};

export class ConcordeDeck {
  constructor({ ac, sys, fm, props, cockpit }) {
    Object.assign(this, { ac, sys, fm, props, cockpit });
    this.reset(sys?.mode || 'cold');
    if (sys) sys.concorde = this; // checklist / tests
    this._bind();
    this._hookOutputs();
  }

  // cold & dark (or 'ready' / 'air': everything set up and running)
  reset(mode = 'cold') {
    const on = mode !== 'cold';
    this.simMode = mode;
    this.eng = [0, 1, 2, 3].map(() => ({ hp: on, starter: false, f: on ? 1 : 0, run: on, reheat: on && mode === 'ready', starting: false }));
    this.bat = [on, on];
    this.csd = [true, true, true, true];
    this.ground = false;
    this.lpValve = [true, true, true, true];
    this.lev = null;
    this.pumps = [on, on, on, on];
    this.tanks = new Array(13).fill(0);
    this._fuelTotal = -1;
    this.trim = { aft: false, fwd: false };
    this.hydGround = [false, false];
    this.hyd = { green: on ? 4000 : 0, blue: on ? 4000 : 0, yellow: on ? 4000 : 0 };
    this.intake = { auto: [true, true, true, true], ramp: [0, 0, 0, 0], spill: [0, 0, 0, 0], manual: [0, 0, 0, 0] };
    this.afcs = Object.assign(this.afcs || {}, { ap: [false, false], fd: [on, on], at: [false, false], horizontal: '', altitude: '', vertical: '', speed: '', speed2: '', spd: 300, mach: 2.0, land: false, turb: false, pitchSpd: 0, pitchMach: 0 });
    this.mws = { red: {}, amber: {}, ack: {} };
    this.light = { land: [false, false], landExt: [false, false], taxi: [mode === 'ready', mode === 'ready'], turn: [false, false], strobe: on, nav: on };
    this.antiIce = { mast: [on, on, on], wind: [on, on], visor: [false, false] };
    this.gearLever = 1;
    this.cg = 53.5;
  }

  // ------------------------------------------------------------------------------------------- property bindings
  _bind() {
    const P = this.props, sys = this.sys, fm = this.fm;
    const S = () => sys.state;
    const set = (p, v) => { try { sys.set(p, v); } catch (e) { void e; } };
    const press = (p) => { try { sys.press(p); } catch (e) { void e; } };
    const idx = (m, d = 0) => +(m[1] ?? d);
    const R = () => this.r || {};
    const E = (m) => this.eng[clamp(idx(m), 0, 3)];
    const rw = (re, get, setter, opts) => P.addRW(re, get, setter, opts);
    // ---- engines (per Olympus)
    const simE = (i) => sys.eng?.[side(i)];
    rw('engines/engine[n]/n1', (m) => (Array.isArray(fm.n1) && fm.n1.length > 3 ? fm.n1[idx(m)] : (simE(idx(m))?.n1 || 0) * E(m).f));
    rw('engines/engine[n]/n2', (m) => (simE(idx(m))?.n2 || 0) * (E(m).f > 0 ? Math.max(E(m).f, 0) : 0));
    rw('engines/engine[n]/egt-degc', (m) => this._egt(idx(m)));
    rw('engines/engine[n]/egt-degf', (m) => this._egt(idx(m)) * 1.8 + 32);
    rw('engines/engine[n]/fuel-flow_pph', (m) => (simE(idx(m))?.ff || 0) * E(m).f * (1 + (sys.ab?.[side(idx(m))] || 0) * (E(m).reheat ? 1 : 0)));
    rw('engines/engine[n]/fuel-flow-gph', (m) => (simE(idx(m))?.ff || 0) * E(m).f / 6.7);
    rw('engines/engine[n]/oil-pressure-psi', (m) => (simE(idx(m))?.oilPress || 0) * Math.min(1, E(m).f * 1.2));
    rw('engines/engine[n]/running', (m) => +E(m).run);
    rw('engines/engine[n]/starter', (m) => +E(m).starter);
    rw('engines/engine[n]/cutoff', (m) => +!E(m).hp);
    rw('engines/engine[n]/reheat', (m) => (E(m).reheat ? sys.ab?.[side(idx(m))] || 0 : 0));
    rw('controls/engines/engine[n]/reheat', (m) => +E(m).reheat, (m, v) => { E(m).reheat = truthy(v); this._syncReheat(); });
    rw('controls/engines/engine[n]/hp-valve', (m) => +E(m).hp, (m, v) => { E(m).hp = truthy(v); });
    rw('controls/engines/engine[n]/starter', (m) => +E(m).starter, (m, v) => this.starter(idx(m), truthy(v)));
    rw('controls/engines/engine[n]/csd', (m) => +this.csd[idx(m)], (m, v) => { this.csd[idx(m)] = truthy(v); });
    // each thrust lever on its own (the 3D levers / FG picks), the ganged lever (keys, wheel, A/T) = engine.throttle
    rw('controls/engines/engine[n]/throttle(?:-manual)?', (m) => this.lever(clamp(idx(m), 0, 3)), (m, v) => { this.at(false); this.setLever(clamp(idx(m), 0, 3), +v || 0); });
    rw('controls/engines/engine[n]/reverser', (m) => +((R().reverserPos?.[side(idx(m))] || 0) > 0.5), (m, v) => set('engine.reverse', truthy(v) ? 1 : 0));
    rw('controls/engines/engine[n]/intake-auto', (m) => +this.intake.auto[idx(m)], (m, v) => { this.intake.auto[idx(m)] = truthy(v); });
    rw('controls/engines/engine[n]/intake-selector', (m) => this.intake.manual[idx(m)], (m, v) => { this.intake.manual[idx(m)] = clamp(+v || 0, -1, 1); });
    rw('systems/engines/engine[n]/ramp-percent', (m) => this.intake.ramp[idx(m)] * 100);
    rw('systems/engines/engine[n]/spill-percent', (m) => this.intake.spill[idx(m)] * 100);
    rw('systems/engines/engine[n]/bucket-deg', (m) => 21 * (1 - (R().reverserPos?.[side(idx(m))] || 0)));
    rw('systems/engines/engine[n]/engine-num', (m) => idx(m) + 1);
    rw('engines/engine[n]/nozzle-pos-norm', (m) => clamp(0.2 + 0.8 * ((E(m).reheat ? sys.ab?.[side(idx(m))] || 0 : 0) * 0.6 + (R().mach || 0) / 2.2 * 0.4), 0, 1));
    // ---- electrical
    rw('controls/electric/dc/master-bat[n]', (m) => +this.bat[idx(m)], (m, v) => { this.bat[idx(m)] = truthy(v); });
    rw('controls/electrical/dc/esma', () => 0, () => {}, { noop: true }); // ESS/MAIN split: not modelled (the switch toggles the battery)
    // battery A / B selectors: the FG ESS/MAIN split position is not modelled; it reads "split" while the battery is off
    // (so the click toggles the battery) and "normal" once on (so the switch shows ON)
    rw('controls/electric/dc/ems-(a|b)', (m) => +!this.bat[m[1] === 'a' ? 0 : 1], () => {}, { noop: true });
    rw('controls/electric/ac/ground', () => +this.ground, (m, v) => { this.ground = truthy(v); });
    const vAC = (i) => (this._genOn(i) ? 200 : 0);
    rw('systems/electrical/outputs/probe/ac-generator[n]', (m) => vAC(idx(m)));
    rw('systems/electrical/outputs/probe/ac-main[n]', () => (this._acPower() ? 200 : 0));
    rw('systems/electrical/outputs/probe/ac-essential[n]', () => (this._acPower() ? 200 : 0));
    rw('systems/electrical/outputs/probe/ac-emergency-a', () => (this._acPower() ? 200 : 0));
    rw('systems/electrical/outputs/probe/dc-(?:main|essential)-[ab]', () => R().volts || 0);
    rw('systems/electrical/outputs/(?:main-26a|main-26b|bulb)', () => (R().powered ? 26 : 0));
    rw('systems/electrical/power/specific', () => (R().powered ? 28 : 0));
    rw('systems/electrical/suppliers/battery-amps[n]', () => R().amps || 0);
    rw('instrumentation/voltmeter-ac/indicated-volt', () => (this._acPower() ? 200 : 0));
    rw('instrumentation/voltmeter-dc/indicated-volt', () => R().volts || 0);
    rw('instrumentation/frequencymeter/indicated-hz', () => (this._acPower() ? 400 : 0));
    rw('systems/electrical/ground-service/volts', () => (this.ground ? 200 : 0));
    // ---- fuel
    rw('consumables/fuel/tank[n]/level-lbs', (m) => (this.tanks[idx(m)] || 0) * LB);
    rw('consumables/fuel/tank[n]/level-kg', (m) => this.tanks[idx(m)] || 0);
    rw('consumables/fuel/tank[n]/capacity-gal_us', (m) => (CAP[idx(m)] || 0) / 3.04);
    rw('consumables/fuel/tank[n]/low-level-lbs', () => 1500 * LB);
    rw('consumables/fuel/tank[n]/(?:over|under)-full-lb', (m) => (CAP[idx(m)] || 0) * LB);
    rw('instrumentation/ac-weight/fuel-remaining-kg', () => this._fuelKg());
    rw('instrumentation/ac-weight/weight-lb', () => (fm.spec.mass + (fm.massDelta || 0)) * LB);
    rw('instrumentation/fuel/total-lbs', () => this._fuelKg() * LB);
    rw('controls/fuel/tank[n]/lp-valve', (m) => +(this.lpValve[idx(m)] ?? true), (m, v) => { if (idx(m) < 4) this.lpValve[idx(m)] = truthy(v); else P.vals.set(`controls/fuel/tank[${idx(m)}]/lp-valve`, v); });
    rw('controls/fuel/tank[n]/pump[n]', (m) => (idx(m) < 4 ? +this.pumps[idx(m)] : +!!P.vals.get(`pump${idx(m)}.${m[2] ?? 0}`)), (m, v) => { if (idx(m) < 4) this.pumps[idx(m)] = truthy(v); else P.vals.set(`pump${idx(m)}.${m[2] ?? 0}`, truthy(v)); });
    rw('instrumentation/cg[n]/percent', () => this.cg);
    rw('instrumentation/cg[n]/min-percent', () => lerpT(CG_FWD, R().mach || 0));
    rw('instrumentation/cg[n]/max-percent', () => lerpT(CG_AFT, R().mach || 0));
    rw('instrumentation/cg[n]/min-extreme-percent', () => lerpT(CG_FWD, R().mach || 0) - 1);
    rw('instrumentation/cg[n]/max-extreme-percent', () => lerpT(CG_AFT, R().mach || 0) + 1);
    rw('instrumentation/cg[n]/serviceable', () => 1);
    // ---- hydraulics
    rw('systems/hydraulic/sensors/(green|blue|yellow)', (m) => this.hyd[m[1]]);
    rw('systems/hydraulic/sensors/(green|blue|yellow)-(?:left|right)', (m) => this.hyd[m[1]]);
    rw('systems/hydraulic/sensors/(green|blue|yellow)-gal_us', () => 12);
    rw('systems/hydraulic/power/(green|blue|yellow)', (m) => +(this.hyd[m[1]] > 2500));
    rw('systems/hydraulic/sensors/intake[n]', () => Math.max(this.hyd.green, this.hyd.blue));
    rw('controls/hydraulic/ground/pump[n]/switch', (m) => +this.hydGround[idx(m)], (m, v) => { this.hydGround[idx(m)] = truthy(v); });
    // ---- flight controls / gear / nose
    rw('controls/gear/gear-down', () => +((S().gear?.handle ?? 'DOWN') === 'DOWN'), (m, v) => set('gear.handle', truthy(v) ? 'DOWN' : 'UP'));
    rw('controls/gear/time/main/gear-locked', () => 0.995);
    rw('controls/gear/time/main/lower-gear', () => 0.1);
    rw('gear/gear[n]/position-norm', (m) => R().gear?.posEach?.[Math.min(2, idx(m) === 5 ? 0 : idx(m))] ?? 1);
    rw('controls/gear/brake-parking', () => +!!fm.controls.parkingBrake, (m, v) => { fm.controls.parkingBrake = truthy(v); });
    rw('controls/flight/elevator-trim', () => clamp(fm.controls.trim || 0, -1, 1), (m, v) => { fm.controls.trim = clamp(+v || 0, -1, 1); }, { free: true });
    rw('controls/flight/aileron-trim', () => this.ailTrim || 0, (m, v) => { this.ailTrim = clamp(+v || 0, -1, 1); }, { free: true });
    rw('controls/flight/rudder-trim', () => this.rudTrim || 0, (m, v) => { this.rudTrim = clamp(+v || 0, -1, 1); }, { free: true });
    // ---- lights
    rw('controls/lighting/external/main-landing[n]/on', (m) => +this.light.land[idx(m)], (m, v) => { this.light.land[idx(m)] = truthy(v); });
    rw('controls/lighting/external/main-landing[n]/extend', (m) => +this.light.landExt[idx(m)], (m, v) => { this.light.landExt[idx(m)] = truthy(v); });
    rw('controls/lighting/external/landing-taxi[n]/on', (m) => +this.light.taxi[idx(m)], (m, v) => { this.light.taxi[idx(m)] = truthy(v); });
    rw('controls/lighting/external/taxi-turn[n]/on', (m) => +this.light.turn[idx(m)], (m, v) => { this.light.turn[idx(m)] = truthy(v); });
    rw('controls/lighting/strobe', () => +this.light.strobe, (m, v) => { this.light.strobe = truthy(v); });
    rw('controls/lighting/nav-lights', () => +this.light.nav, (m, v) => { this.light.nav = truthy(v); });
    // ---- anti-ice
    rw('controls/anti-ice/mast/heater[n]', (m) => +this.antiIce.mast[idx(m)], (m, v) => { this.antiIce.mast[idx(m)] = truthy(v); });
    rw('controls/anti-ice/windshield/de-ice[n]', (m) => +this.antiIce.wind[idx(m)], (m, v) => { this.antiIce.wind[idx(m)] = truthy(v); });
    rw('controls/anti-ice/visor/de-ice[n]', (m) => +this.antiIce.visor[idx(m)], (m, v) => { this.antiIce.visor[idx(m)] = truthy(v); });
    // ---- radios / instruments
    const fr = (unit, k) => [() => S()[unit]?.[k] ?? 0, (m, v) => set(`${unit}.${k}`, +v)];
    rw('instrumentation/comm[n]/frequencies/selected-mhz', (m) => S()[`com${idx(m) + 1}`]?.active ?? 0, (m, v) => set(`com${idx(m) + 1}.active`, +v));
    rw('instrumentation/comm[n]/frequencies/standby-mhz', (m) => S()[`com${idx(m) + 1}`]?.standby ?? 0, (m, v) => set(`com${idx(m) + 1}.standby`, +v));
    rw('instrumentation/nav[n]/frequencies/selected-mhz', (m) => S()[idx(m) === 2 ? 'nav2' : 'nav1']?.active ?? 0, (m, v) => set(`${idx(m) === 2 ? 'nav2' : 'nav1'}.active`, +v));
    rw('instrumentation/nav[n]/frequencies/standby-mhz', (m) => S()[idx(m) === 2 ? 'nav2' : 'nav1']?.standby ?? 0, (m, v) => set(`${idx(m) === 2 ? 'nav2' : 'nav1'}.standby`, +v));
    rw('instrumentation/nav[n]/radials/selected-deg', (m) => S()[idx(m) === 2 ? 'nav2' : 'nav1']?.obs ?? 0, (m, v) => set(`${idx(m) === 2 ? 'nav2' : 'nav1'}.obs`, wrap360(+v || 0)), { free: true });
    rw('instrumentation/adf[n]/frequencies/selected-khz', (m) => (idx(m) ? S().adf?.standby : S().adf?.active) ?? 0, (m, v) => set(idx(m) ? 'adf.standby' : 'adf.active', clamp(Math.round(+v || 0), 190, 1799)), { free: true });
    void fr;
    rw('instrumentation/transponder/id-code', () => +(S().xpdr?.code ?? 1200), (m, v) => {
      const s = String(Math.max(0, Math.round(+v || 0))).padStart(4, '0').slice(-4).replace(/[89]/g, '7');
      set('xpdr.code', s);
    }, { free: true });
    rw('instrumentation/altimeter-adc[n]/setting-inhg', () => S().altimeter?.baro ?? 29.92, (m, v) => set('altimeter.baro', +v));
    rw('instrumentation/altimeter-adc[n]/setting-hpa', () => (S().altimeter?.baro ?? 29.92) * 33.8639, (m, v) => set('altimeter.baro', (+v || 1013) / 33.8639));
    // ---- AFCS
    const A = this.afcs;
    rw('controls/autoflight/autopilot[n]/heading-select', () => S().ap?.hdgBug ?? 0, (m, v) => set('ap.hdgBug', wrap360(Math.round(+v || 0))), { free: true });
    rw('controls/autoflight/autopilot[n]/heading-true-select', () => S().ap?.hdgBug ?? 0, () => {}, { free: true }); // same bug (the FG knob adjusts both)
    rw('controls/autoflight/altitude-select', () => S().ap?.altTarget ?? 0, (m, v) => { if (S().ap) S().ap.altTarget = clamp(Math.round((+v || 0) / 100) * 100, 0, 60000); });
    rw('controls/autoflight/speed-select', () => A.spd, (m, v) => { A.spd = clamp(Math.round(+v || 0), 120, 530); });
    rw('autopilot/settings/vertical-speed-fpm', () => S().ap?.vsTarget ?? 0, (m, v) => { if (S().ap) S().ap.vsTarget = clamp(Math.round((+v || 0) / 100) * 100, -6000, 6000); });
    rw('controls/autoflight/autopilot[n]/engage', (m) => +(A.ap[idx(m)] && !!sys.ap?.on), (m, v) => this.apEngage(idx(m), truthy(v)));
    rw('controls/autoflight/flight-director[n]/engage', (m) => +A.fd[idx(m)], (m, v) => { A.fd[idx(m)] = truthy(v); });
    rw('controls/autoflight/autothrottle[n]/engage', (m) => +A.at[idx(m)], (m, v) => { A.at[idx(m)] = truthy(v); if (!A.at[0] && !A.at[1]) A.speed = ''; else if (!A.speed) this.mode('IH'); });
    for (const k of ['horizontal', 'altitude', 'vertical', 'speed', 'speed2']) rw(`controls/autoflight/${k}`, () => A[k], (m, v) => { A[k] = String(v); });
    rw('controls/autoflight/target-speed-adjust', () => 0, (m, v) => { A.spd = clamp(A.spd + (+v || 0), 120, 530); });
    rw('controls/autoflight/target-roll-adjust', () => 0, () => {});
    rw('controls/autoflight/speed', () => A.speed, (m, v) => { A.speed = String(v); });
    rw('position/altitude-agl-ft', () => R().agl ?? 0);
    rw('systems/gpws/serviceable', () => 1);
    // engine start permissives (engineer START switches): start power + cross-bleed / ground air
    rw('systems/electrical/power/relight[n]', () => +!!R().powered);
    rw('systems/air-bleed/power/cross[n]', () => +(fm.onGround || this.eng.some((e) => e.run)));
    rw('systems/gpws/terrain', () => +(!fm.onGround && (R().agl ?? 9999) < 1500 && (R().vsi || 0) < -2500 && (S().gear?.handle ?? 'DOWN') === 'UP'));
    rw('systems/brakes/temperature-degc', () => 40 + Math.min(300, (fm.controls.brake || 0) * (R().gs || 0) * 0.8));
    // ---- master warning (MWS): lights set by the systems, a click on a light cancels it until the fault clears
    rw('systems/mws/(red|amber)/([a-z]+)(?:\\[(\\d)\\])?', (m) => +!!this.mws[m[1]][this._mk(m)], (m, v) => { const k = this._mk(m); if (!truthy(v) && this.mws[m[1]][k]) { this.mws[m[1]][k] = false; this.mws.ack[m[1] + k] = true; } });
    rw('controls/mws/inhibit', () => +!!this.mwsInhibit, (m, v) => { this.mwsInhibit = truthy(v); });
    rw('controls/audio/cancel', () => 0, (m, v) => { if (truthy(v)) this.cancelWarnings(); });
  }

  _mk(m) { return m[2] + (m[3] != null ? m[3] : ''); }

  // ------------------------------------------------------------------------------------------- nasal stand-ins
  // FG Nasal bindings of the deck, by the function they call
  nasal(script = '') {
    const s = String(script), sys = this.sys, fm = this.fm, c = fm.controls;
    const powered = !!(this.r?.powered);
    if (/controls\.gearToggle/.test(s)) { const down = (sys.state.gear?.handle ?? 'DOWN') === 'DOWN'; try { sys.set('gear.handle', down ? 'UP' : 'DOWN'); } catch (e) { void e; } return 'gear'; }
    if (/controls\.flapsDown\((-?1)\)/.test(s)) {
      if (!powered) return 'nopower';
      const d = +s.match(/flapsDown\((-?1)\)/)[1], N = fm.spec.flapNotches;
      const i = N.reduce((b, n, k) => (Math.abs(n - c.flaps) < Math.abs(N[b] - c.flaps) ? k : b), 0);
      c.flaps = N[clamp(i + d, 0, N.length - 1)];
      return 'nose';
    }
    if (/applyParkingBrake/.test(s)) { c.parkingBrake = !c.parkingBrake; return 'brake'; }
    if (/brakesemergencyexport/.test(s)) { c.parkingBrake = !c.parkingBrake; return 'brake'; }
    const ap = /autopilotsystem\.(\w+)export|autothrottlesystem\.(\w+)export/.exec(s);
    if (ap) {
      const f = ap[1] || ap[2];
      const map = { apaltitudehold: 'AH', apaltitude: 'AA', apvertical: 'VS', appitch: 'PH', apspeedpitch: 'IP', apmachpitch: 'MP', apglide: 'GL', apland: 'LA', apturbulence: 'TU', atspeed: 'IA', atspeedhold: 'IH', atmach: 'MH', apheadinghold: 'HH', apheading: 'HH', aptrack: 'TH', apvor: 'VL', apins: 'IN' };
      if (f === 'ap' || f === 'at') return 'ok'; // engage handled by the property toggle before it
      if (map[f]) return this.mode(map[f]);
    }
    // the mode buttons whose Nasal is inlined (HH / TH / VL / IN / CL / AA)
    const btn = /^\s*#?.*?\/controls\/autoflight\/(\w+)/.exec(s);
    void btn;
    if (/maxclimb|maxcruise/.test(s)) return this.mode('CL');
    if (/altitude-acquire/.test(s)) return this.mode('AA');
    if (/track-heading/.test(s)) return this.mode('TH');
    if (/"vor"|'vor'|horizontal.*vor/.test(s)) return this.mode('VL');
    if (/"ins"|'ins'|route-manager/.test(s)) return this.mode('IN');
    if (/magnetic/.test(s)) return this.mode('HH');
    if (/heading-select|hsi\/he/.test(s)) { try { sys.set('ap.hdgBug', Math.round(this.r?.heading || 0)); } catch (e) { void e; } return 'hdg'; }
    if (/MWSsystem\.(cancel|recall)export/.test(s)) { this.cancelWarnings(); return 'mws'; }
    if (/doorsystem/.test(s)) return 'local'; // flight-deck / engineer-deck doors (cabin doors: U key)
    if (/lightingsystem\.extendexport/.test(s)) return 'ok';
    if (/hydraulicsystem\.ratdeployexport/.test(s)) { this.rat = true; return 'rat'; }
    if (/emergencyrelightexport/.test(s)) return 'ok';
    if (/enginesystem\.laneexport/.test(s)) return 'ok';
    return 'local';
  }

  // the inline mode buttons: the pick names in the FG model (Autopilot|HH ...) call this through the cockpit
  mode(k) {
    const A = this.afcs, sys = this.sys, st = sys.state, ap = sys.ap, r = this.r || {};
    const ensureAP = () => { if (!ap.on && (A.ap[0] || A.ap[1])) sys.press('ap.AP'); };
    const lat = (m) => { ensureAP(); if (ap.on && ap.lateral !== m && m === 'HDG') sys.press('ap.HDG'); else if (ap.on && m !== 'HDG' && ap.lateral !== m && ap.armLat !== m) sys.press('ap.' + m); };
    switch (k) {
      case 'HH': A.horizontal = 'magnetic'; st.ap.hdgBug = Math.round(r.heading || 0); lat('HDG'); break; // heading hold (current)
      case 'HA': A.horizontal = 'magnetic'; lat('HDG'); break; // heading acquire (selected)
      case 'TH': A.horizontal = 'track-heading'; st.ap.hdgBug = Math.round(r.track ?? r.heading ?? 0); lat('HDG'); break;
      case 'VL': A.horizontal = 'vor'; lat('NAV'); break;
      case 'IN': A.horizontal = 'ins'; lat('HDG'); this.insDest = true; break;
      case 'GL': A.altitude = 'gs1-hold'; A.horizontal = 'vor'; lat('APR'); break;
      case 'LA': A.vertical = A.vertical === 'autoland' || A.vertical === 'autoland-armed' ? '' : 'autoland-armed'; A.altitude = 'gs1-hold'; A.horizontal = 'vor'; lat('APR'); break;
      case 'AH': ensureAP(); A.altitude = 'altitude-hold'; A.vertical = ''; if (ap.on && ap.vertical !== 'ALT') sys.press('ap.ALT'); break;
      case 'AA': ensureAP(); A.vertical = 'altitude-acquire'; A.altitude = ''; this._acquire(); break;
      case 'VS': ensureAP(); A.altitude = 'vertical-speed-hold'; A.vertical = ''; if (ap.vertical === 'ALT') sys.press('ap.ALT'); st.ap.vsTarget = clamp(Math.round((r.vsi || 0) / 100) * 100, -6000, 6000); break;
      case 'PH': ensureAP(); A.altitude = 'pitch-hold'; A.vertical = ''; if (ap.vertical === 'ALT') sys.press('ap.ALT'); st.ap.vsTarget = clamp(Math.round((r.vsi || 0) / 100) * 100, -6000, 6000); break;
      case 'IP': ensureAP(); A.altitude = 'speed-with-pitch'; A.vertical = ''; if (ap.vertical === 'ALT') sys.press('ap.ALT'); A.pitchSpd = Math.round(r.ias || A.spd); break;
      case 'MP': ensureAP(); A.altitude = 'mach-with-pitch'; A.vertical = ''; if (ap.vertical === 'ALT') sys.press('ap.ALT'); A.pitchMach = +(r.mach || 0).toFixed(2); break;
      case 'CL': A.speed2 = A.speed2 === 'maxclimb' ? '' : 'maxclimb'; if (A.speed2) { ensureAP(); A.altitude = 'speed-with-pitch'; if (ap.vertical === 'ALT') sys.press('ap.ALT'); A.pitchSpd = 400; A.vertical = 'altitude-acquire'; } break;
      case 'TU': A.vertical = A.vertical === 'turbulence' ? '' : 'turbulence'; A.turb = A.vertical === 'turbulence'; break;
      case 'IA': A.speed = 'speed-with-throttle'; A.speed2 = 'speed-acquire'; this._atOn(); break;
      case 'IH': A.speed = 'speed-with-throttle'; A.speed2 = ''; A.spd = Math.round(r.ias || A.spd); this._atOn(); break;
      case 'MH': A.speed = 'mach-with-throttle'; A.speed2 = ''; A.mach = +(r.mach || 0).toFixed(2); this._atOn(); break;
      default: return 'local';
    }
    return k;
  }

  _atOn() { const A = this.afcs; if (!A.at[0] && !A.at[1]) A.at[0] = true; }

  _acquire() {
    const st = this.sys.state, r = this.r || {}, ap = this.sys.ap;
    if (ap.vertical === 'ALT') this.sys.press('ap.ALT');
    const d = (st.ap.altTarget || 0) - (r.altitude || 0);
    st.ap.vsTarget = Math.abs(d) < 200 ? 0 : d > 0 ? ((r.mach || 0) > 1 ? 3000 : 2000) : -2000;
    ap.armAlt = true;
  }

  apEngage(i, on) {
    const A = this.afcs, sys = this.sys;
    A.ap[i] = on;
    const any = A.ap[0] || A.ap[1];
    if (any && !sys.ap.on) { if (this.r?.avionicsPowered || this.r?.powered) { sys.press('ap.AP'); A.horizontal ||= 'magnetic'; A.altitude ||= 'pitch-hold'; this.sys.state.ap.hdgBug = Math.round(this.r?.heading || 0); } else A.ap[i] = false; }
    if (!any && sys.ap.on) { sys.press('ap.DISC'); A.horizontal = A.altitude = A.vertical = ''; }
  }

  // ---- split thrust levers: this.lev = null (all four together on engine.throttle) or the four lever positions;
  // the systems get one lever per side (the higher of the pair), _hookOutputs trims the lower engine of a pair
  lever(k) { return this.lev ? this.lev[k] : this.sys.state?.engine?.throttle ?? 0; }
  setLever(k, v) {
    const st = this.sys.state;
    if (!st?.engine) return;
    if (!this.lev) this.lev = [0, 1, 2, 3].map(() => st.engine.throttle || 0);
    this.lev[k] = clamp(v, 0, 1);
    const L = this.lev;
    if (L.every((x) => Math.abs(x - L[0]) < 0.004)) return this.setAllLevers(L[0]);
    st.engine.levers = [Math.max(L[0], L[1]), Math.max(L[2], L[3])];
    try { this.sys.set('engine.throttle', Math.max(...L)); } catch (e) { void e; }
    this._levT = st.engine.throttle;
  }
  setAllLevers(v) {
    this.lev = null;
    const st = this.sys.state;
    if (st?.engine) delete st.engine.levers;
    try { this.sys.set('engine.throttle', clamp(v, 0, 1)); } catch (e) { void e; }
  }

  at(on) { if (!on) { this.afcs.at = [false, false]; this.afcs.speed = ''; this.afcs.speed2 = this.afcs.speed2 === 'maxclimb' ? 'maxclimb' : ''; } }

  starter(i, on) {
    const e = this.eng[i];
    e.starter = on;
    if (!on) return;
    const s = side(i), se = this.sys.eng?.[s];
    // the first engine of a side starts the simulated spool; the second one spools up alongside it
    if (se && !se.running && !se.starter && se.n2 < 20) { try { this.sys.press(`engine${s + 1}.start`); } catch (err) { void err; } e.lead = true; }
    e.starting = true;
  }

  cancelWarnings() { for (const c of ['red', 'amber']) for (const k in this.mws[c]) if (this.mws[c][k]) { this.mws[c][k] = false; this.mws.ack[c + k] = true; } }

  // fuel transfer (trim): 'aft' = 9 + 10 -> 11 (CG aft, supersonic), 'fwd' = 11 -> 9 + 10, null = stop
  trimTransfer(dir) {
    const P = this.props;
    this.trim.aft = dir === 'aft';
    this.trim.fwd = dir === 'fwd';
    for (const t of [8, 9]) for (const k of [0, 1]) P.vals.set(`controls/fuel/tank[${t}]/pump-on${k ? '[1]' : ''}`, this.trim.aft);
    for (const k of [0, 1]) P.vals.set(`controls/fuel/tank[10]/inlet-main${k ? '[1]' : ''}`, this.trim.aft);
    for (const k of [0, 1]) P.vals.set(`controls/fuel/tank[10]/pump-on${k ? '[1]' : ''}`, this.trim.fwd);
    for (const k of [0, 1]) P.vals.set(`controls/fuel/tank[8]/inlet-main${k ? '[1]' : ''}`, this.trim.fwd);
  }

  // ------------------------------------------------------------------------------------------- helpers
  _egt(i) {
    const se = this.sys.eng?.[side(i)], e = this.eng[i];
    if (!se) return 15;
    const oat = this.r?.oat ?? 15;
    return oat + ((se.itt || oat) - oat) * Math.min(1, e.f) + (e.reheat ? (this.sys.ab?.[side(i)] || 0) * 60 : 0);
  }
  _genOn(i) { return this.csd[i] && this.eng[i].run && (this.sys.eng?.[side(i)]?.n2 || 0) > 50; }
  _acPower() { return this.ground || [0, 1, 2, 3].some((i) => this._genOn(i)); }
  _fuelKg() { return this.tanks.reduce((a, b) => a + b, 0); }
  _syncReheat() { try { this.sys.state.engine.reheat = this.eng.some((e) => e.reheat); } catch (e) { void e; } }

  // distribute the systems' fuel load over the 13 tanks (take-off load: collectors, mains, 5A/7A, forward trim)
  // (supersonic start: the trim fuel already in the tail tank 11, CG aft)
  _fillTanks(totalKg) {
    let left = Math.max(0, totalKg);
    const t = this.tanks.fill(0);
    const aft = (this.r?.mach || this.fm?.mach || 0) > 1.2 || (this.fm?.vel && Math.hypot(...this.fm.vel) > 400);
    for (const group of aft ? [[0, 1, 2, 3], [10], [4, 5, 6, 7], [11, 12], [8, 9]] : [[0, 1, 2, 3], [8, 9], [4, 5, 6, 7], [11, 12], [10]]) {
      const cap = group.reduce((a, i) => a + CAP[i] * (CAP_SUM > 0 ? 1 : 0), 0);
      const put = Math.min(left, cap);
      for (const i of group) t[i] = (put * CAP[i]) / cap;
      left -= put;
    }
  }

  // per-engine thrust / N1 after every systems step (the systems drive the two sides; dead engines give nothing)
  _hookOutputs() {
    const sys = this.sys, deck = this;
    if (!sys || sys._concHook) return;
    sys._concHook = true;
    const orig = sys._writeOutputs.bind(sys);
    sys._writeOutputs = function () {
      orig();
      const fm = this.fm, thr = fm.jetThrust, gain = fm.spec?.reheat?.gain || 0;
      if (!Array.isArray(thr) || thr.length < 4) return;
      const n1 = [];
      const alt = (fm.pos?.[1] || 0) * 3.28084;
      for (let k = 0; k < 4; k++) {
        const e = deck.eng[k], s = side(k), se = this.eng[s];
        // split levers: the engine whose lever is behind its pair partner runs that much lower on the side's spool
        const g = e.g ?? 1, n1k = se.n1 > TFE731.n1Idle ? TFE731.n1Idle + (se.n1 - TFE731.n1Idle) * g : se.n1;
        const tk = g < 0.999 && se.n1 > 1 ? n1ThrustFrac(n1k, alt) / Math.max(1e-4, n1ThrustFrac(se.n1, alt)) : 1;
        const rh = e.reheat && g > 0.97 ? this.ab[s] || 0 : 0;
        const T = fm.crashed ? 0 : se.thrust * tk * (1 + rh * gain) * e.f;
        thr[k] = T;
        n1.push(n1k * e.f);
      }
      const avg = n1.reduce((a, b) => a + b, 0) / 4;
      Object.defineProperty(n1, 'valueOf', { value: () => avg, enumerable: false });
      fm.n1 = n1;
    };
  }

  // ------------------------------------------------------------------------------------------- frame
  update(dt, r) {
    this.r = r || {};
    if (!(dt > 0)) return;
    const sys = this.sys, st = sys.state, fm = this.fm, c = fm.controls;
    if (!st) return;
    if (st !== this._st) { // systems reset (new flight): re-seed the deck
      this.reset(sys.mode);
      this.props.vals.clear(); // local switch positions back to their FG defaults
      this._st = st;
      this._sent = {};
      this._fuelTotal = -1;
    }
    this._adopt();
    // split thrust levers: a ganged move (keys, wheel, A/T) brings all four together again
    if (this.lev && Math.abs((st.engine.throttle || 0) - (this._levT ?? -1)) > 1e-3) { this.lev = null; delete st.engine.levers; }
    for (let k = 0; k < 4; k++) {
      const e = this.eng[k], L = this.lev, sl = L ? Math.max(L[k & 2], L[(k & 2) + 1]) : 0;
      const tgt = L && sl > 0.01 ? clamp(L[k] / sl, 0, 1) : 1;
      e.g = approach(e.g ?? 1, tgt, dt * 0.3);
    }
    // ---- engines: HP valves -> the side's fuel lever, starters -> ignition, per-engine spool fraction
    for (let s = 0; s < 2; s++) {
      const a = this.eng[2 * s], b = this.eng[2 * s + 1], se = sys.eng[s];
      const lp = this.lpValve[2 * s] || this.lpValve[2 * s + 1];
      st[`engine${s + 1}`].fuel = (a.hp || b.hp) && lp;
      st[`engine${s + 1}`].ign = a.starter || b.starter || (st[`engine${s + 1}`].ign && !se.running && se.starter);
      if (se.starter && !a.starting && !b.starting && !a.run && !b.run) { a.starting = b.starting = true; a.lead = b.lead = true; } // started from elsewhere (keys)
      if (!se.starter && se.n2 > 50) a.lead = b.lead = false;
      for (const e of [a, b]) {
        if (e.lead && e.starting && se.starter) e.f = 1; // cranking with the side's starter (the engine that started the spool)
        else if (e.hp && lp && se.lit && (e.starting || e.run)) e.f = e.lead && se.n2 < 50 ? 1 : approach(e.f, 1, dt / 25); // a second engine spools up ~25 s
        else e.f = approach(e.f, 0, dt / (e.hp ? 30 : 12));
        if (e.f > 0.97 && se.running) { e.run = true; e.starting = false; if (e.starter && se.n2 > 50) e.starter = false; }
        if (e.f < 0.5 || !se.running) e.run = e.f > 0.97 && se.running;
        if (!e.starter && !e.hp && !se.lit && !se.starter) e.starting = false;
      }
    }
    this._syncReheat();
    // ---- electrical: batteries / ground power -> the bus, CSDs -> generators
    st.electrical.battery = this.bat[0] || this.bat[1] || this.ground;
    st.electrical.gen1 = this.csd[0] || this.csd[1];
    st.electrical.gen2 = this.csd[2] || this.csd[3];
    st.electrical.avionics = st.electrical.battery || this._acPower();
    // ---- lights / anti-ice -> systems
    const L = this.light;
    st.lights.landing = L.land[0] || L.land[1];
    st.lights.taxi = L.taxi[0] || L.taxi[1] || L.turn[0] || L.turn[1];
    st.lights.strobe = L.strobe;
    st.lights.beacon = L.strobe || L.nav;
    st.lights.nav = L.nav;
    if (this.ac) this.ac.landingExtend = [L.landExt[0] || L.land[0], L.landExt[1] || L.land[1]];
    st.pitotHeat = this.antiIce.mast.some(Boolean);
    // ---- hydraulics: green (engines 1, 2), blue (2, 4), yellow (1, 3 / ground cart)
    const n2 = (i) => (sys.eng[side(i)]?.n2 || 0) * this.eng[i].f;
    const pump = (...ii) => ii.some((i) => n2(i) > 40);
    const H = this.hyd;
    H.green = approach(H.green, pump(0, 1) ? 4000 : 0, dt * (pump(0, 1) ? 2000 : 150));
    H.blue = approach(H.blue, pump(1, 3) ? 4000 : 0, dt * (pump(1, 3) ? 2000 : 150));
    H.yellow = approach(H.yellow, pump(0, 2) || this.hydGround.some(Boolean) ? 4000 : 0, dt * 1500);
    // ---- fuel: follow the systems' burn, collectors fed from the mains, trim transfer
    this._fuel(dt);
    // ---- intake ramps: auto schedule with Mach (closing above M1.3), manual selector otherwise
    const M = this.r.mach || 0;
    for (let i = 0; i < 4; i++) {
      const tgt = this.intake.auto[i] ? clamp((M - 1.3) / 0.7, 0, 1) : clamp(this.intake.ramp[i] + this.intake.manual[i] * 0.1, 0, 1);
      this.intake.ramp[i] = approach(this.intake.ramp[i], tgt, dt * 0.25);
      this.intake.spill[i] = approach(this.intake.spill[i], this.intake.auto[i] ? clamp((M - 1.6) / 0.5, 0, 0.6) : 0, dt * 0.25);
    }
    st.intake = { mode: this.intake.auto.every(Boolean) ? 'auto' : 'manual', pos: [...this.intake.ramp], spill: [...this.intake.spill] };
    this._record();
    // ---- AFCS laws on top of the KAP 140 + autothrottle
    this._afcs(dt);
    // ---- master warning
    this._mws();
    void c;
  }

  // keys / other UI changed a systems switch the deck owns: adopt it (L = landing lights, Shift+R = reheat ...)
  _adopt() {
    const st = this.sys.state, S = this._sent || (this._sent = {});
    const ext = (k, cur, fn) => { if (S[k] !== undefined && cur !== S[k]) fn(cur); };
    ext('landing', !!st.lights.landing, (v) => { this.light.land = [v, v]; });
    ext('taxi', !!st.lights.taxi, (v) => { this.light.taxi = [v, v]; });
    ext('strobe', !!st.lights.strobe, (v) => { this.light.strobe = v; });
    ext('nav', !!st.lights.nav, (v) => { this.light.nav = v; });
    ext('beacon', !!st.lights.beacon, (v) => { this.light.strobe = v; });
    ext('battery', !!st.electrical.battery, (v) => { this.bat = [v, v]; });
    ext('gen1', !!st.electrical.gen1, (v) => { this.csd[0] = this.csd[1] = v; });
    ext('gen2', !!st.electrical.gen2, (v) => { this.csd[2] = this.csd[3] = v; });
    ext('pitot', !!st.pitotHeat, (v) => { this.antiIce.mast = [v, v, v]; });
    ext('reheat', !!st.engine.reheat, (v) => { for (const e of this.eng) e.reheat = v; });
    ext('fuel1', !!st.engine1.fuel, (v) => { this.eng[0].hp = this.eng[1].hp = v; });
    ext('fuel2', !!st.engine2.fuel, (v) => { this.eng[2].hp = this.eng[3].hp = v; });
  }

  _record() {
    const st = this.sys.state, S = this._sent || (this._sent = {});
    Object.assign(S, { landing: !!st.lights.landing, taxi: !!st.lights.taxi, strobe: !!st.lights.strobe, nav: !!st.lights.nav, beacon: !!st.lights.beacon,
      battery: !!st.electrical.battery, gen1: !!st.electrical.gen1, gen2: !!st.electrical.gen2, pitot: !!st.pitotHeat, reheat: !!st.engine.reheat,
      fuel1: !!st.engine1.fuel, fuel2: !!st.engine2.fuel });
  }

  _fuel(dt) {
    const sys = this.sys, fm = this.fm;
    const total = (sys.fuel?.total || 0) / LB; // kg
    if (this._fuelTotal < 0 || Math.abs(total - this._fuelTotal) > 500) this._fillTanks(total);
    else {
      const burn = Math.max(0, this._fuelKg() - total); // what the systems burnt since the last frame
      // burn from the collectors (by engine), refill them from the mains 5-8, then 5A/7A, then the trim tanks
      const t = this.tanks;
      for (let i = 0; i < 4 && burn > 0; i++) { const d = Math.min(t[i], burn / 4 + 1e-9); t[i] -= d; }
      let rest = Math.max(0, this._fuelKg() - total);
      for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 11, 12, 8, 9, 10]) { if (rest <= 0) break; const d = Math.min(t[i], rest); t[i] -= d; rest -= d; }
      const feed = [[4, 0], [5, 1], [6, 2], [7, 3]];
      for (const [from, to] of feed) {
        const need = Math.max(0, CAP[to] * 0.95 - t[to]), d = Math.min(need, t[from], 60 * dt);
        t[from] -= d; t[to] += d;
      }
      for (const [from, to] of [[11, 4], [12, 6]]) { const need = Math.max(0, CAP[to] * 0.9 - t[to]), d = Math.min(need, t[from], 20 * dt); t[from] -= d; t[to] += d; }
      // trim transfer: the engineer's pumps + inlet valves (or trimTransfer())
      const P = this.props, pv = (p) => truthy(P.vals.get(p));
      const aftPumps = pv('controls/fuel/tank[8]/pump-on') || pv('controls/fuel/tank[8]/pump-on[1]') || pv('controls/fuel/tank[9]/pump-on') || pv('controls/fuel/tank[9]/pump-on[1]');
      const aftInlet = pv('controls/fuel/tank[10]/inlet-main') || pv('controls/fuel/tank[10]/inlet-main[1]') || pv('controls/fuel/tank[10]/inlet-override') || pv('controls/fuel/tank[10]/inlet-override[1]');
      const fwdPumps = pv('controls/fuel/tank[10]/pump-on') || pv('controls/fuel/tank[10]/pump-on[1]');
      const fwdInlet = pv('controls/fuel/tank[8]/inlet-main') || pv('controls/fuel/tank[8]/inlet-main[1]') || pv('controls/fuel/tank[8]/inlet-override') || pv('controls/fuel/tank[8]/inlet-override[1]');
      const powered = !!this.r.powered;
      this.transferring = '';
      if (powered && aftPumps && aftInlet) {
        let d = Math.min(TRANSFER * dt, CAP[10] - t[10]);
        for (const i of [8, 9]) { const x = Math.min(d / 2, t[i]); t[i] -= x; t[10] += x; }
        if (d > 0.01) this.transferring = 'aft';
      } else if (powered && fwdPumps && fwdInlet) {
        const d = Math.min(TRANSFER * dt, t[10], CAP[8] + CAP[9] - t[8] - t[9]);
        t[10] -= d; t[8] += d / 2; t[9] += d / 2;
        if (d > 0.01) this.transferring = 'fwd';
      }
    }
    this._fuelTotal = total;
    // CG: dry aircraft + tanks
    const mass = fm.spec.mass + (fm.massDelta || 0), fuel = this._fuelKg();
    let mom = (mass - fuel) * DRY_CG;
    for (let i = 0; i < 13; i++) mom += this.tanks[i] * ARM[i];
    this.cg = clamp(mom / Math.max(1, mass), 45, 65);
    // pitching moment vs the Mach CG schedule (the centre of pressure moves aft with Mach): CG forward of the
    // schedule = nose-down (more up-elevon, trim drag), aft of it = nose-up. Airborne only (the gear takes it on the ground).
    const M = this.r.mach || 0, ideal = (lerpT(CG_FWD, M) + lerpT(CG_AFT, M)) / 2;
    const W = mass * 9.81;
    this.cgIdeal = ideal;
    fm.extMoment = fm.wow || fm.onGround ? null : [W * 0.2766 * (this.cg - ideal) * 0.6, 0, 0];
  }

  _afcs(dt) {
    const A = this.afcs, sys = this.sys, st = sys.state, ap = sys.ap, r = this.r;
    if (!ap.on && (A.ap[0] || A.ap[1])) { A.ap = [false, false]; A.horizontal = A.altitude = A.vertical = ''; }
    if (ap.on) {
      // lateral annunciation follows the KAP mode
      if (ap.lateral === 'APR' || ap.armLat === 'APR') { A.horizontal = 'vor'; if (ap.vertical === 'GS') A.altitude = 'gs1-hold'; }
      else if (ap.lateral === 'NAV' || ap.armLat === 'NAV') A.horizontal = 'vor';
      if (ap.vertical === 'ALT' && A.altitude !== 'gs1-hold') { if (A.vertical === 'altitude-acquire') A.vertical = ''; A.altitude = 'altitude-hold'; if (A.speed2 === 'maxclimb') A.speed2 = 'maxcruise'; }
      // INS: steer to the destination airport (the cockpit's flight plan target) like the 737's LNAV
      if (A.horizontal === 'ins' && this.cockpit?.dest) {
        const P = this.fm.pos, d = this.cockpit.dest, brg = wrap360(Math.atan2(d.x - P[0], -(d.z - P[2])) * 180 / Math.PI);
        st.ap.hdgBug = Math.round(brg);
      }
      // speed / Mach by pitch: the KAP V/S target is set from the speed error (climb when fast)
      if (A.altitude === 'speed-with-pitch' || A.altitude === 'mach-with-pitch') {
        const err = A.altitude === 'mach-with-pitch' ? ((r.mach || 0) - (A.pitchMach || 2)) * 600 : (r.ias || 0) - (A.pitchSpd || A.spd);
        const tgt = clamp(err * 60, -4000, 5000);
        st.ap.vsTarget = Math.round(approach(st.ap.vsTarget || 0, tgt, dt * 400) / 50) * 50;
        if (A.vertical === 'altitude-acquire' && Math.abs((st.ap.altTarget || 0) - (r.altitude || 0)) < 300) { sys.press('ap.ALT'); A.altitude = 'altitude-hold'; A.vertical = ''; }
      }
      // altitude acquire: recompute the climb / descent toward the selected altitude
      if (A.vertical === 'altitude-acquire' && A.altitude !== 'speed-with-pitch' && ap.vertical !== 'ALT') {
        const d = (st.ap.altTarget || 0) - (r.altitude || 0);
        if (Math.abs(d) < 250) { if (ap.vertical !== 'ALT') sys.press('ap.ALT'); A.vertical = ''; A.altitude = 'altitude-hold'; }
        else st.ap.vsTarget = clamp(Math.sign(d) * Math.min(Math.abs(d) * 2, (r.mach || 0) > 1 ? 3000 : 2500), -4000, 4000);
      }
      if (A.vertical === 'autoland-armed' && ap.vertical === 'GS') A.vertical = 'autoland';
      // turbulence mode: softer servos
      sys.apGain = A.turb ? { pitch: 0.6, roll: 0.6, trim: 0.6 } : { pitch: 1, roll: 1, trim: 1 };
    }
    // autothrottle: IAS acquire / hold, Mach hold (single thrust lever position for all four)
    const atOn = (A.at[0] || A.at[1]) && A.speed && r.powered;
    if (atOn && !this.fm.onGround) {
      const mach = A.speed === 'mach-with-throttle';
      const err = mach ? ((A.mach || 2) - (r.mach || 0)) * 400 : (A.spd - (r.ias || 0));
      this._atI = clamp((this._atI || 0) + err * dt * 0.003, -0.4, 0.4);
      const ias = r.ias || 0, acc = this._lastIas != null ? (ias - this._lastIas) / dt : 0;
      const tgt = clamp(0.6 + err * 0.025 - acc * 0.1 + this._atI, 0.05, 1);
      st.engine.throttle = this.fm.controls.throttle = approach(st.engine.throttle || 0, tgt, dt * 0.2);
    } else this._atI = 0;
    this._lastIas = r.ias || 0;
    // flight director command (pitch / roll bars)
    this.fdCmd = { pitch: ap.on ? clamp(((st.ap?.vsTarget || 0) - (r.vsi || 0)) / 600, -6, 6) : 0, roll: ap.on && ap.lateral === 'HDG' ? clamp((((st.ap.hdgBug - (r.heading || 0) + 540) % 360) - 180) * 0.5 - (r.bank || 0), -15, 15) : 0 };
  }

  _mws() {
    const r = this.r, sys = this.sys, W = this.mws, air = !this.fm.onGround;
    const set = (c, k, on) => {
      if (!on) { W[c][k] = false; delete W.ack[c + k]; return; }
      if (!W.ack[c + k]) W[c][k] = true;
    };
    const pw = !!r.powered;
    for (let i = 0; i < 4; i++) set('red', `engine${i}`, pw && air && !this.eng[i].run);
    set('red', 'electrical', pw && this.eng.some((e) => e.run) && ![0, 1, 2, 3].some((i) => this._genOn(i)));
    set('amber', 'electrical', pw && this.eng.some((e) => e.run) && [0, 1, 2, 3].some((i) => this.eng[i].run && !this._genOn(i)));
    set('amber', 'hydraulics', pw && this.eng.some((e) => e.run) && (this.hyd.green < 2500 || this.hyd.blue < 2500));
    set('amber', 'fuel', pw && this.tanks.slice(0, 4).some((t) => t < 1500) && this._fuelKg() > 0);
    set('red', 'cg', pw && air && (this.cg < lerpT(CG_FWD, r.mach || 0) - 0.5 || this.cg > lerpT(CG_AFT, r.mach || 0) + 0.5));
    set('red', 'doors', pw && !!this.ac?.doorsOpen && (r.gs || 0) > 5);
    set('red', 'throttle', false);
    set('red', 'feel', false);
    for (let i = 0; i < 4; i++) set('amber', `intake${i}`, pw && !this.intake.auto[i] && (r.mach || 0) > 1.3);
    const red = Object.keys(W.red).some((k) => W.red[k]), amb = Object.keys(W.amber).some((k) => W.amber[k]);
    this.masterWarning = red || !!r.overspeed || !!r.stickShaker || !!r.gearHorn;
    this.masterCaution = amb;
    void sys;
  }
}
