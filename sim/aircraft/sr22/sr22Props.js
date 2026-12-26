// FlightGear property names used by the Cirrus SR22 cabin (assets/models/sr22_pit.glb) answered from our sim.
import { C172Props } from '../c172/c172Props.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class SR22Props extends C172Props {
  _build() {
    const T = super._build(), own = [], add = (re, fn) => own.push([new RegExp('^/?' + re + '$'), fn]), st = () => this.sys.state, A = () => this.anim;
    add('sim/multiplay/generic/bool', () => 1); // side yokes shown
    add('controls/electric/battery[12]-switch-pos', () => A().bat);
    add('controls/engines/engine(?:\\[0\\])?/alt[12]-pos', () => A().alt);
    add('controls/electric/avionics-switch-pos', () => A().avi);
    add('controls/anti-ice/pitot-heat-pos', () => A().ice);
    add('controls/lighting/nav-lights-pos', () => A().nav);
    add('controls/lighting/strobe-lights-pos', () => A().strobe);
    add('controls/lighting/landing-light-pos', () => A().land);
    add('controls/lighting/instruments-norm', () => st().lights.panel || 0);
    add('controls/fuel/boost-pump-pos', () => A().pump);
    add('controls/fuel/tank-selector-pos', () => A().sel);
    add('controls/engines/engine/magnetos-pos', () => Math.min(3, st().engine.magnetos || 0));
    add('controls/engines/engine/starter-pos', () => ((st().engine.magnetos || 0) > 3 ? 1 : 0));
    add('controls/engines/engine/throttle', () => A().thr);
    add('controls/engines/engine/mixture', () => A().mix);
    add('controls/flight/flaps-cmd-pos', () => A().flap);
    add('instrumentation/fg1000/screen1/heading-bug-deg', () => st().ap.hdgBug || 0);
    add('instrumentation/fg1000/screen2/course-deg', () => st().nav1.obs || 0);
    add('surface-positions/aileron-pos-norm', () => clamp(A().roll || 0, -1, 1));
    add('surface-positions/elevator-pos-norm', () => -clamp(A().pitch || 0, -1, 1));
    add('sr22/door[LR]', () => { const t = clamp(A().door || 0, 0, 1); return t * t * (3 - 2 * t); });
    add('sr22/cargo', () => { const t = clamp(((A().door || 0) - 0.3) / 0.7, 0, 1); return t * t * (3 - 2 * t); });
    return [...own, ...T];
  }
}
