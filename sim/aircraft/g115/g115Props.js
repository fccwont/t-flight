// FlightGear property names used by the Grob G 115E cabin (assets/models/g115_pit.glb) answered from our sim. "g115/*" names are
// put into the records by g115Cockpit.js (supply of each radio, second attitude gyro, VOR flags of the KI 204).
import { C172Props } from '../c172/c172Props.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const MODE = { OFF: 0, SBY: 1, ON: 3, ALT: 4 };
export const camel = (s) => s.replace(/-(\w)/g, (m, c) => c.toUpperCase());

export class G115Props extends C172Props {
  _build() {
    const T = super._build(), own = [], st = () => this.sys.state, A = () => this.anim, R = () => this.r || {}, cb = (n) => this.sys.cb(n);
    const add = (re, fn) => own.push([new RegExp('^/?' + re + '$'), fn]), pow = () => !!R().powered || !!(this.sys.powered), avi = () => !!this.sys.avionicsPowered;
    this.cb = cb;
    // ---- supplies
    this.on = { com1: () => avi() && cb('com1') && cb('avionicBus1'), nav2: () => avi() && cb('com2Nav2') && cb('avionicBus2'), dme: () => avi() && cb('dme') && cb('avionicBus2') && A().dme > 0, xpdr: () => avi() && cb('transponder') && cb('avionicBus1'), gps: () => avi() && cb('gps') && A().gps > 0, kma: () => avi() && cb('audioMarker') };
    add('g115/on/(\\w+)', (m) => +!!this.on[m[1]]?.());
    add('controls/electric/battery-switch', () => +!!st().electrical.battery);
    // ---- gyros and air data
    for (const [n, k] of [['attitude-indicator', 'g1'], ['attitude-indicator-2', 'g2']]) {
      add(`instrumentation/${n}/indicated-pitch-deg`, () => (A()['cage' + k] ? 0 : clamp((R().truePitch ?? R().pitch ?? 0) * A()[k] - (1 - A()[k]) * 14, -26, 26)));
      add(`instrumentation/${n}/indicated-roll-deg`, () => (A()['cage' + k] ? 0 : (R().trueBank ?? R().bank ?? 0) * A()[k] + (1 - A()[k]) * 24));
      add(`instrumentation/${n}/caged`, () => +!!A()['cage' + k]);
    }
    add('instrumentation/turn-indicator/indicated-turn-rate', () => clamp((R().turnRate || 0) / 3, -1.6, 1.6) * (A().tc ?? 0));
    add('instrumentation/slip-skid-ball/indicated-slip-skid', () => clamp(-(R().slip || 0) * 4.5, -1, 1));
    add('accelerations/pilot-g', () => clamp(R().gload ?? 1, -5, 9.5)); add('accelerations/g-max', () => clamp(st().gMax ?? 1, 1, 9.5)); add('accelerations/g-min', () => clamp(st().gMin ?? 1, -5, 1));
    // ---- KCS 55 compass system on NAV 1
    const hdg = () => A().hsi ?? 0;
    add('instrumentation/kcs55/kg102/indicated-heading-deg', hdg); add('instrumentation/kcs55/kg102/flag-norm', () => 1 - (A().hsiOn ?? 0));
    add('instrumentation/kcs55/kg102/slaving-meter-norm', () => (A().hsiOn > 0.5 ? clamp((st().dg.offset || 0) / 8, -1, 1) : 0));
    add('instrumentation/kcs55/ki525/selected-course-deg', () => st().nav1.obs || 0); add('instrumentation/kcs55/ki525/selected-heading-deg', () => st().ap.hdgBug || 0);
    const n1 = () => R().nav1 || {}, n2 = () => R().nav2 || {}, one = () => !!(cb('nav1') && n1().valid);
    add('instrumentation/kcs55/ki525/cdi-deflection', () => (one() ? clamp(n1().cdi || 0, -1, 1) * 10 * (A().hsiCdi ?? 1) : 0));
    add('instrumentation/kcs55/ki525/nav-flag', () => +!!one()); // 1 = flag pulled out of view
    add('instrumentation/kcs55/ki525/to-flag', () => +(one() && n1().toFrom === 'TO')); add('instrumentation/kcs55/ki525/from-flag', () => +(one() && n1().toFrom === 'FROM'));
    add('instrumentation/kcs55/ki525/gs-deflection', () => (n1().gsValid ? clamp(n1().gs || 0, -1, 1) * 3.5 : 0));
    add('instrumentation/kcs55/ka51/slaved', () => +(A().slaved ?? 1)); add('instrumentation/kcs55/ka51/manual-slave', () => A().slew || 0);
    add('instrumentation/nav/has-gs', () => +!!n1().gsValid);
    // ---- KI 204 on NAV 2
    const two = () => !!(cb('com2Nav2') && n2().valid);
    add('instrumentation/nav\\[1\\]/heading-needle-deflection', () => (two() ? clamp(n2().cdi || 0, -1, 1) * 10 : 0)); add('instrumentation/nav\\[1\\]/gs-needle-deflection', () => (two() && n2().gsValid ? clamp(n2().gs || 0, -1, 1) * 10 : 0));
    add('g115/nav2/to', () => +(two() && n2().toFrom === 'TO')); add('g115/nav2/from', () => +(two() && n2().toFrom === 'FROM'));
    for (const k of ['comm', 'nav']) add(`instrumentation/${k}(?:\\[(\\d)\\])?/volume`, (m) => A().vol[k + (m[1] || 0)] ?? 0.6);
    // ---- transponder, DME, audio panel, GPS
    add('instrumentation/kt76a/digit(\\d)', (m) => +String(st().xpdr.code).padStart(4, '0')[+m[1] - 1] || 0);
    add('instrumentation/kt76a/mode', () => MODE[st().xpdr.mode] ?? 0);
    const dme = () => R().nav1?.dme;
    add('instrumentation/dme/indicated-distance-nm', () => (dme() != null ? Math.min(99.9, dme()) : 0)); add('instrumentation/dme/indicated-ground-speed-kt', () => (dme() != null ? Math.round(R().gs || 0) : 0));
    add('instrumentation/dme/indicated-time-min', () => (dme() != null && R().gs > 20 ? Math.min(99, Math.round((dme() / R().gs) * 60)) : 0)); add('instrumentation/dme/switch-position', () => A().dme);
    add('instrumentation/kma26/primaryradio', () => A().prim || 0); add('instrumentation/kma26/sens', () => A().sens || 0); add('instrumentation/kma26/crewsel', () => A().crew || 0);
    add('instrumentation/zkv500/power', () => A().gps); add('instrumentation/warning-panel/night', () => A().dimWarn || 0);
    add('sim/model/gps/greenled/state', () => +this.on.gps()); add('sim/model/gps/redled/state', () => 0);
    // ---- engine gauges (direct sensors: manifold pressure; the others need their breaker)
    const ei = (n, v, z = 0) => () => (pow() && cb(n) ? v() : z);
    add('engines/engine/rpm', () => (cb('rpmInd') ? R().rpm || 0 : 0)); add('engines/engine/mp-inhg', () => R().map ?? 29.9); add('engines/engine/fuel-flow-gph', () => R().fuelFlow || 0);
    add('engines/engine/egt-degf', ei('engInstr1', () => R().egt || 0)); add('environment/temperature-degc', ei('engInstr1', () => R().oat ?? 15, -20));
    add('engines/engine/oil-temperature-degf', ei('engInstr1', () => R().oilTemp || 0)); add('engines/engine/oil-pressure-psi', ei('engInstr1', () => R().oilPress || 0));
    add('engines/engine/fuel-pressure', ei('engInstr2', () => R().fuelPressure || 0)); add('engines/engine/cht', ei('engInstr2', () => ((R().cht ?? 32) - 32) / 1.8));
    add('consumables/fuel/tank(?:\\[(\\d)\\])?/level-lbs', (m) => (pow() && cb('engInstr2') ? (m[1] === '1' ? R().fuelRight : R().fuelLeft) * 6 || 0 : 0));
    add('systems/electrical/volts', () => R().volts || 0); add('systems/electrical/amps', () => clamp(R().amps || 0, -40, 40));
    add('sim/time/utc/day-seconds', () => { const t = this.world?.env?.time; return (t != null ? ((t % 24) + 24) % 24 : (Date.now() / 3600000) % 24) * 3600; });
    // ---- controls
    add('controls/flight/elevator', () => -clamp(A().pitch || 0, -1, 1) * 0.62); add('controls/flight/aileron', () => clamp(A().roll || 0, -1, 1) * 0.8);
    add('controls/flight/flaps', () => A().flap || 0); add('controls/flight/elevator-trim', () => clamp(this.fm.controls.trim || 0, -1, 1));
    add('controls/engines/engine/throttle', () => A().thr); add('controls/engines/engine/propeller-pitch', () => A().prop); add('controls/engines/engine/mixture', () => A().mix); add('controls/engines/engine/mixturegate', () => A().gate);
    add('controls/fuel/switch-position', () => A().sel); add('controls/fuel/fuelcock', () => A().cock);
    add('controls/gear/brake-parking', () => A().park); add('controls/heater/(blower|temp)', (m) => A()[m[1]] || 0); add('controls/anti-ice/carb-heat', () => A().alt || 0);
    add('controls/engines/engine/magnetos', () => Math.min(3, st().engine.magnetos || 0)); add('controls/engines/engine/fuel-pump', () => +!!st().engine.pump);
    add('controls/switches/generator', () => (A().genReset > 0 ? -1 : +!!st().electrical.gen1)); add('controls/switches/strobes', () => st().strobeSel || 0); add('controls/switches/starter', () => +(A().starter > 0));
    add('controls/switches/avionic-master', () => +!!st().electrical.avionics); add('controls/switches/pitot-heat', () => +!!st().pitotHeat); add('controls/switches/mute', () => +!!st().mute);
    add('controls/lighting/panel-norm', () => A().dimPanel); add('controls/lighting/instruments-norm', () => st().lights.panel || 0); add('controls/lighting/map-dim', () => A().dimMap); add('controls/lighting/instrument-lights', () => +!!A().instLt);
    add('controls/circuit-breakers/([\\w-]+)', (m) => +!!cb(camel(m[1])));
    add('g115/canopy', () => (this.canopy ? this.canopy() : 0));
    return [...own, ...T];
  }
}
