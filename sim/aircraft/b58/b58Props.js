// FlightGear property names used by the Baron 58 cabin (assets/models/b58_pit.glb) answered from our sim. Radios,
// altimeter, compass... are the C172 table (c172Props.js: same King avionics); this adds the B58-Baron's own names.
import { C172Props } from '../c172/c172Props.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class B58Props extends C172Props {
  _build() {
    const T = super._build(), own = [];
    const add = (re, fn) => own.push([new RegExp('^' + re.replace(/\[n\]/g, '(?:\\[(\\d+)\\])?') + '$'), fn]);
    const R = () => this.r || {}, st = () => this.sys.state, c = () => this.fm.controls || {}, A = () => this.anim;
    const av = () => +!!(this.sys.avionicsPowered ?? 0), pw = () => +!!this.sys.powered, i = (m) => +(m[1] ?? 0);
    const E = (m) => st()['engine' + (i(m) + 1)] || {};
    const nav = (m) => (i(m) === 1 ? R().nav2 : R().nav1) || {};
    // ---- engine gauges (dial scales of the FG model; the EGT dial is 1000 - 1700 F over its 68 - 572 travel)
    add('engines/engine[n]/rpm', (m) => R().rpmEach?.[i(m)] ?? 0);
    add('engines/engine[n]/mp-osi', (m) => R().mapEach?.[i(m)] ?? 29.9);
    add('engines/engine[n]/fuel-flow-gph', (m) => R().fuelFlowEach?.[i(m)] ?? 0);
    add('engines/engine[n]/cht-degf', (m) => pw() * (R().chtEach?.[i(m)] ?? 0));
    add('engines/engine[n]/egt-degf', (m) => 68 + clamp(((R().egtEach?.[i(m)] ?? 0) - 1000) / 700, 0, 1) * 504);
    add('engines/engine[n]/oil-pressure-psi', (m) => R().oilPressEach?.[i(m)] ?? 0);
    add('engines/engine[n]/oil-temperature-degf', (m) => pw() * (((R().oilTempC?.[i(m)] ?? 0) * 9) / 5 + 32));
    // (the dial is E to F: full = 97 US gal usable per side; its interpolation table ends at 88.2)
    add('consumables/fuel/tank[n]/level-gal_us', (m) => ((i(m) ? R().fuelRight : R().fuelLeft) || 0) * (88.2 / 97));
    add('instrumentation/anti-ice/prop-heat-amps', () => R().propAmps || 0);
    // ---- quadrant, pedals, yoke (FG: elevator > 0 = push)
    add('controls/engines/engine[n]/throttle', (m) => (this.sys.throttleOf ? this.sys.throttleOf(i(m)) : c().throttle || 0));
    add('controls/engines/engine[n]/propeller-pitch', (m) => E(m).prop ?? 1);
    add('controls/engines/engine[n]/mixture', (m) => E(m).mixture ?? 0);
    add('controls/flight/elevator', () => -clamp(A().pitch || 0, -1, 1));
    add('controls/flight/aileron', () => clamp(A().roll || 0, -1, 1));
    add('controls/flight/rudder', () => -clamp(A().yaw || 0, -1, 1));
    add('b58/trim-pitch', () => A().trimP || 0);
    add('b58/trim-roll', () => A().trimR || 0);
    add('b58/trim-yaw', () => A().trimY || 0);
    add('b58/cowl-lever[n]', (m) => A().cowl?.[i(m)] ?? 1);
    // ---- magneto rotaries (0 OFF, 1 R, 2 L, 3 BOTH; START is its own pose of the knob)
    add('controls/engines/engine[n]/magnetos', (m) => { const e = E(m); return e.magL && e.magR ? 3 : e.magL ? 2 : e.magR ? 1 : 0; });
    add('controls/engines/engine[n]/starter', (m) => +!!this.sys.eng[i(m)].starter);
    // ---- switches
    const L = (k) => () => +!!st().lights[k];
    add('controls/switches/master-alt_l', () => +!!st().electrical.gen1);
    add('controls/switches/master-alt_r', () => +!!st().electrical.gen2);
    add('controls/fuel/tank[n]/boost-pump', (m) => +!!E(m).pump);
    add('controls/lighting/beacon-switch', L('beacon'));
    add('controls/lighting/nav-lights-switch', L('nav'));
    add('controls/lighting/strobe-switch', L('strobe'));
    add('controls/lighting/taxi-light-switch', L('taxi'));
    add('controls/lighting/left-landing-lights-switch', L('landingL'));
    add('controls/lighting/right-landing-lights-switch', L('landingR'));
    add('controls/anti-ice/pitot-heat-switch', () => +!!st().pitotHeat);
    add('controls/anti-ice/pitot-heat', () => +!!st().pitotHeat * pw());
    add('controls/anti-ice/prop-heat-switch', () => +!!st().ice?.prop);
    add('controls/anti-ice/window-heat-switch', () => +!!st().ice?.window);
    add('controls/anti-ice/wing-heat-switch', () => +!!st().ice?.surface);
    // ---- gear, flaps, lamps
    add('controls/gear/gear-down', () => A().gear ?? 1);
    add('controls/gear/brake-parking', () => +!!c().parkingBrake);
    add('gear/gear[n]/position-norm', () => clamp(this.fm.gearPos ?? 1, 0, 1));
    add('sim/model/B58-Baron/cockpit/flaps-lever', () => A().flap ?? 0);
    add('systems/electrical/volts', () => R().volts || 0);
    add('systems/electrical/suppliers/alternator_l', () => (R().genOnline?.[0] ? 28 : 0));
    add('systems/electrical/suppliers/alternator_r', () => (R().genOnline?.[1] ? 28 : 0));
    add('sim/model/b58baron/lighting/.*', () => av());
    // ---- instruments
    add('instrumentation/attitude-indicator/horizon-offset-deg', () => 0);
    add('instrumentation/turn-indicator/spin', () => +!R().tcFlag);
    add('orientation/heading-magnetic-deg', () => R().heading || 0);
    add('instrumentation/altimeter/setting-hpa', () => (st().altimeter.baro || 29.92) * 33.8639);
    add('instrumentation/nav[n]/in-range', (m) => +!!nav(m).valid);
    add('instrumentation/nav[n]/gs-in-range', (m) => +!!nav(m).gsValid);
    add('instrumentation/nav[n]/heading-needle-deflection', () => +((this.sys.gyro ?? 1) > 0.6)); // (only drives the HSI's HDG flag)
    add('instrumentation/nav[n]/heading-needle-deflection-norm', (m) => (nav(m).valid ? clamp(nav(m).cdi || 0, -1, 1) : 0));
    add('instrumentation/nav[n]/gs-needle-deflection-norm', (m) => (nav(m).gsValid ? clamp(nav(m).gs || 0, -1, 1) : 0));
    add('instrumentation/(comm|nav)[n]/(serviceable|power-btn|operable)', () => av());
    add('systems/electrical/outputs/(?:comm|nav|adf|dme|transponder)[n]', () => 28 * av());
    add('instrumentation/adf[n]/power-btn', () => av());
    add('instrumentation/(comm|nav)[n]/volume', () => 0.6);
    // KI266 DME (NAV1): with the dot the left field is in tenths
    const d = () => R().nav1?.dme;
    add('instrumentation/dme[n]/power-btn', () => 1);
    add('instrumentation/dme[n]/in-range', () => +(d() != null));
    add('instrumentation/dme[n]/left-dot', () => +(d() != null && d() < 100));
    add('instrumentation/dme[n]/miles-display', () => (d() == null ? 0 : d() < 100 ? d() * 10 : Math.min(389, d())));
    add('instrumentation/dme[n]/(switch-)?min-kts', () => +(A().dmeKts ?? 1));
    add('instrumentation/dme[n]/min-kts-display', () => { const g = R().gs || 0; return d() == null ? 0 : (A().dmeKts ?? 1) ? Math.round(g) : g > 20 ? Math.min(99, (d() / g) * 60) : 0; });
    return [...own, ...T];
  }
}
