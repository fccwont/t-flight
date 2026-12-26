// FlightGear property names used by the Super Cub cabin (assets/models/pa18_pit.glb) answered from our sim. What the shared C172
// feed knows (air data, gyros, radios, transponder) stays there; here: the PA-18's own names and the parts whose position only
// the cabin knows (switches, breakers, knobs, handles: pa18Cockpit.js keeps them in anim, sw / cb / k).
import { C172Props } from '../c172/c172Props.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// knobs and buttons: property -> name in anim.k
const KNOBS = {
  'instrumentation/comm/frq-swap-btn': 'comSwap', 'instrumentation/nav/frq-swap-btn': 'navSwap', 'instrumentation/comm/channel-button': 'comChan',
  'instrumentation/comm/frequencies/dial-khz': 'comK', 'instrumentation/comm/frequencies/dial-mhz': 'comM', 'instrumentation/nav/frequencies/dial-khz': 'navK', 'instrumentation/nav/frequencies/dial-mhz': 'navM',
  'instrumentation/comm/volume-selected': 'comVol', 'instrumentation/nav/volume': 'navVol', 'instrumentation/nav/ident-audible': 'navIdent',
  'instrumentation/adf/frequencies/dial-1-khz': 'adfK', 'instrumentation/adf/frequencies/dial-100-khz': 'adfH', 'instrumentation/adf/volume-norm': 'adfVol',
  'instrumentation/adf/frq-btn': 'adfFrq', 'instrumentation/adf/flt-btn': 'adfFlt', 'instrumentation/adf/set-btn': 'adfSet',
  'instrumentation/dme/power-btn': 'dmeOn', 'instrumentation/dme/switch-position': 'dmeSrc', 'instrumentation/dme/switch-min-kts': 'dmeKts',
  'instrumentation/attitude-indicator/horizon-offset-deg': 'horizon', 'controls/thermometer/temp-mode/?': 'tempMode', 'controls/switches/dome-light': 'domeSw',
};
// electrical switches and circuit breakers: property -> name in anim.sw / anim.cb
const SWITCHES = { 'controls/switches/master-bat': 'master', 'controls/switches/master-avionics': 'avionics', 'controls/switches/panel-lights': 'panel', 'controls/lighting/nav-lights': 'nav', 'controls/lighting/beacon-light': 'beacon', 'controls/lighting/strobe-lights': 'strobe', 'controls/lighting/landing-light': 'landing', 'controls/lighting/taxi-light': 'taxi', 'controls/anti-ice/pitot-heat': 'pitot' };
const HM = (s) => (s < 3600 ? Math.floor(s / 60) * 100 + Math.floor(s % 60) : (Math.floor(s / 3600) % 100) * 100 + Math.floor((s % 3600) / 60)); // timers: mm:ss, after an hour hh:mm

export class PA18Props extends C172Props {
  _build() {
    const T = super._build(), own = [], add = (re, fn) => own.push([new RegExp('^/?' + re + '$'), fn]), A = this.anim, R = () => this.r || {}, st = () => this.sys.state;
    const pow = () => !!(R().powered ?? st().electrical.battery), av = () => +!!(this.sys.avionicsPowered ?? (pow() && st().electrical.avionics));
    for (const [p, k] of Object.entries(KNOBS)) add(p, () => A.k[k] || 0);
    for (const [p, k] of Object.entries(SWITCHES)) add(p, () => A.sw[k] || 0);
    add('controls/circuit-breakers/([\\w-]+)', (m) => 1 - (A.cb[m[1]] || 0));
    // ---- which variant (the converted file still carries the source's conditions)
    add('sim/model/j3cub/pa-18', () => 1); add('sim/model/(preload|variant|j3cub/fg1000)', () => 0);
    // ---- handles and levers
    add('pa18/door', () => { const t = clamp(A.door || 0, 0, 1); return t * t * (3 - 2 * t); });
    add('pa18/primer', () => A.prime || 0); add('pa18/cabin-heat', () => A.heat || 0); add('pa18/defrost', () => A.defrost || 0); add('pa18/alt-static', () => A.altStatic || 0);
    add('controls/engines/current-engine/throttle', () => A.thr || 0); add('controls/engines/current-engine/mixture', () => A.mix || 0); add('controls/engines/current-engine/carb-heat', () => A.carb || 0);
    add('controls/flight/flaps', () => A.flap || 0); add('controls/flight/elevator-trim', () => A.trim || 0);
    add('controls/flight/elevator', () => -clamp(A.pitch || 0, -1, 1)); add('controls/flight/aileron', () => clamp(A.roll || 0, -1, 1));
    add('controls/gear/brake-(left|right)', () => A.brake || 0);
    add('sim/model/j3cub/brake-parking-step2', () => A.park || 0); add('sim/model/j3cub/brake-parking-step1', () => A.thumb || 0);
    // ---- fuel: float gauges in the wing roots (18 US gal a side), selector in quarter turns
    add('consumables/fuel/tank\\[1\\]/level-gal_us', () => clamp(R().fuelLeft || 0, 0, 18)); add('consumables/fuel/tank\\[2\\]/level-gal_us', () => clamp(R().fuelRight || 0, 0, 18));
    add('consumables/fuel/tanks/selected', () => A.sel || 0);
    // ---- instruments; with the alternate static source (cabin air, slightly lower pressure) they read a little more
    add('instrumentation/altimeter/indicated-altitude-ft', () => (R().altitude || 0) + 40 * (A.altStatic || 0)); add('instrumentation/airspeed-indicator/indicated-speed-kt', () => (R().ias || 0) + ((R().ias || 0) > 25 ? 3 * (A.altStatic || 0) : 0));
    add('controls/flight/speedbrake', () => R().rpm || 0); // (the source's tachometer reads the engine speed from this odd place)
    add('systems/electrical/amps', () => (A.cb.instr > 0.5 ? 0 : clamp(R().amps || 0, -60, 60)));
    add('instrumentation/turn-indicator/spin', () => A.tc ?? 0); add('instrumentation/turn-indicator/indicated-turn-rate', () => clamp((R().turnRate || 0) / 3, -1.6, 1.6) * (A.tc ?? 1));
    add('instrumentation/iat/power', () => +(pow() && !(A.cb.instr > 0.5))); add('fdm/jsbsim/heat/air-temperature-powered', () => A.temp ?? 0);
    add('it-stec55x/input/hdg', () => st().ap.hdgBug || 0); add('instrumentation/heading-indicator/offset-deg', () => st().dg.offset || 0);
    add('sim/model/pa-18/lightmap/dome/factor', () => A.dome || 0);
    // ---- radios. The converter drops the source's rounding bias of the digit drums: added here
    const f = (k, w) => () => (st()[k][w] || 0) + 1e-4;
    add('sim/model/pa-18/lighting/(comm0-power|dme-power)', (m) => (m[1] === 'dme-power' ? +(av() && A.k.dmeOn > 0.5) : +(av() && A.k.comVol > 0.02)));
    for (const [n, k] of [['comm', 'com1'], ['nav', 'nav1']]) { add(`instrumentation/${n}/frequencies/selected-mhz`, f(k, 'active')); add(`instrumentation/${n}/frequencies/standby-mhz`, f(k, 'standby')); }
    add('instrumentation/adf/operable', () => +(av() && A.k.adfVol > 0.02)); add('instrumentation/adf/adf-btn', () => A.adf.adf); add('instrumentation/adf/bfo-btn', () => A.adf.bfo); add('instrumentation/adf/display-mode', () => A.adf.mode);
    add('instrumentation/adf/frequencies/selected-khz', () => (st().adf.active || 0) + 1e-3);
    add('instrumentation/adf/right-display', () => (A.adf.mode === 1 ? HM(A.adf.flight) : A.adf.mode === 2 ? HM(A.adf.elapsed) : st().adf.standby || 0) + 1e-3);
    add('instrumentation/adf/indicated-bearing-deg', () => A.adf.needle);
    // KI 266: distance in tenths below 100 NM, speed or time to the station
    const d = () => A.dme;
    add('instrumentation/dme/in-range', () => +(d() != null)); add('instrumentation/dme/left-dot', () => +(d() != null && d() < 100));
    add('instrumentation/dme/miles-display', () => (d() == null ? 0 : d() < 100 ? Math.floor(d() * 10 + 0.5) : Math.min(389, d())) + 1e-3);
    add('instrumentation/dme/min-kts-display', () => (d() == null ? 0 : A.k.dmeKts > 0.5 ? Math.round(R().gs || 0) : Math.min(99, Math.round((d() / Math.max(R().gs || 0, 1)) * 60))) + 1e-3);
    return [...own, ...T];
  }
}
