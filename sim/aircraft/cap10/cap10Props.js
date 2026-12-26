// FlightGear property names used by the CAP 10 C cabin (assets/models/cap10_pit.glb) answered from our sim. "cap10/*" names are
// put into the records by tools/gltf/pack_cap10.mjs and cap10Cockpit.js (own switches, needles, lamps, breakers, sliding canopy).
import { C172Props } from '../c172/c172Props.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class CAP10Props extends C172Props {
  _build() {
    const T = super._build(), own = [], st = () => this.sys.state, A = () => this.anim, R = () => this.r || {}, cb = (n) => this.sys.cb(n);
    const add = (re, fn) => own.push([new RegExp('^/?' + re + '$'), fn]);
    this.cb = cb;
    const avi = () => !!this.sys.avionicsPowered;
    this.on = { com1: () => avi() && cb('com1') && A().vol.com1 > 0.02, gps: () => avi() && cb('gps') && A().gps > 0, xpdr: () => avi() && cb('xpdr'), gma: () => avi() && cb('audio') && A().vol.pilot > 0.02 };
    add('cap10/canopy', () => (this.canopy ? this.canopy() : 0));
    add('cap10/cb/(\\d+)', (m) => A().cb[m[1]] || 0); // 1 = pulled
    add('cap10/sw/(\\w+)', (m) => A().sw[m[1]] || 0); // 1 = on
    // ---- gyros, air data, g: the inverted ball of the aerobatic slip indicator lies at one end of its tube while the aircraft is upright
    const run = () => R().horizonRun || 0;
    add('instrumentation/attitude-indicator/indicated-pitch-deg', () => (A().cage > 0.5 ? 0 : clamp((R().truePitch ?? R().pitch ?? 0) * run() - (1 - run()) * 12, -26, 26)));
    add('instrumentation/attitude-indicator/indicated-roll-deg', () => (A().cage > 0.5 ? 0 : (R().trueBank ?? R().bank ?? 0) * run() + (1 - run()) * 27));
    add('instrumentation/attitude-indicator/caged', () => A().cage || 0);
    add('cap10/ballInv', () => A().ballInv || 0);
    add('fdm/jsbsim/accelerations/Nz', () => A().g ?? 1); add('cap10/g', () => clamp(A().g ?? 1, -5, 10));
    // directional gyro (degrees, clockwise = positive) and turn-and-bank gauge
    const bug = () => st().ap.hdgBug || 0; add('cap10/dg/card', () => -(A().dg || 0)); add('cap10/dg/bug', () => bug() - (A().dg || 0)); add('cap10/dg/knobHdg', () => bug() * 6); add('cap10/dg/knobSet', () => A().knob.dgSet || 0);
    add('cap10/tb/needle', () => (A().turn || 0) * 20); add('cap10/tb/ball', () => A().ball || 0);
    add('cap10/gmax', () => clamp(st().gMax ?? 1, 1, 10)); add('cap10/gmin', () => clamp(st().gMin ?? 1, -5, 1));
    // ---- engine gauges: rpm and manifold pressure read directly, the two four-in-one gauges need the bus and their breaker
    const g4 = () => !!R().gaugesOn, fq = () => !!R().fuelGauges;
    add('engines/engine/mp-osi', () => R().map ?? 29.9); add('fdm/jsbsim/propulsion/engine/fuel-flow-rate-gph', () => R().fuelFlow || 0);
    add('consumables/fuel/tank/level-gal_us-pos', () => (fq() ? (17.3 * (R().fuelFrontL || 0)) / 72 : 0)); add('consumables/fuel/tank\\[1\\]/level-gal_us-pos', () => (fq() ? (17.3 * (R().fuelRearL || 0)) / 78 : 0));
    add('cap10/volts', () => (g4() ? R().volts || 0 : 0)); add('cap10/amps', () => (g4() ? clamp(R().amps || 0, -60, 60) : 0));
    add('cap10/oilpsi', () => R().oilPress || 0); add('cap10/oilt', () => R().oilTemp || 0); add('cap10/egt', () => R().egt || 0); add('cap10/cht', () => R().cht || 0);
    // hour meter: the tenths turn steadily, every other drum moves on while the one to its right goes from 9 to 0
    const drum = (k) => { const h = A().hours || 0; return k ? (Math.floor(h / 10 ** (k - 1)) % 10) + Math.max(0, drum(k - 1) - 9) : (h * 10) % 10; };
    add('cap10/hour/(\\d)', (m) => drum(+m[1]));
    // ---- radios and lamps
    add('instrumentation/comm/volume', () => A().vol.com1); add('instrumentation/comm/power-btn', () => +(A().vol.com1 > 0.02)); add('instrumentation/comm/frq-swap-btn', () => +(A().swap > 0));
    add('cap10/gma/(\\w+)', (m) => +!!(this.on.gma() && (A().gmaTest > 0 || this.gma?.(m[1])))); add('cap10/mk/(\\w)', (m) => +!!(this.on.gma() && (A().gmaTest > 0 || this.marker?.(m[1]))));
    add('cap10/knob/(\\w+)', (m) => A().knob[m[1]] || 0);
    // ---- controls
    add('controls/flight/elevator', () => -clamp(A().pitch || 0, -1, 1)); add('controls/flight/aileron', () => clamp(A().roll || 0, -1, 1));
    add('surface-positions/rudder-pos-norm', () => clamp(A().yaw || 0, -1, 1)); add('controls/gear/brake-(left|right)', () => clamp(A().brake || 0, 0, 1));
    add('controls/engines/engine/throttle', () => A().thr); add('controls/engines/engine/mixture', () => A().mix); add('controls/gear/brake-parking', () => A().park);
    add('controls/engines/engine/magnetos-pos', () => A().mag); add('controls/engines/engine/starter_cmd-pos', () => A().start); add('controls/fuel/selected-tank-pos', () => A().sel);
    add('controls/lighting/instruments-norm', () => (st().lights.panel || 0) * 0.2); add('controls/flight/flaps-cmd-pos', () => A().flapSw);
    for (const [p, k] of [['controls/switches/ai-switch-pos', 'horizon'], ['controls/lighting/nav-lights-pos', 'nav'], ['controls/lighting/landing-lights-pos', 'landing'], ['controls/lighting/strobe-lights-pos', 'strobe'], ['controls/anti-ice/pitot-heat', 'pitot'], ['controls/fuel/tank/boost-pump-pos', 'pump'], ['controls/switches/avionic-switch-pos', 'avionics'], ['controls/switches/hi-switch-pos', 'motors'], ['controls/switches/smoke-pos', 'smoke']]) add(p, () => A().sw[k] || 0);
    return [...own, ...T];
  }
}
