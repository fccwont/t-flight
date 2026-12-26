// FlightGear property names used by the Vision Jet cabin (assets/models/sf50_pit.glb) answered from our sim. The switches of the
// piston Cirrus carry jet functions here (labels: tools/gltf/pack_sf50pit.mjs).
import { C172Props } from '../c172/c172Props.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class SF50Props extends C172Props {
  _build() {
    const T = super._build(), own = [], add = (re, fn) => own.push([new RegExp('^/?' + re + '$'), fn]), st = () => this.sys.state, A = () => this.anim;
    add('sim/multiplay/generic/bool', () => 1); // side yokes shown
    add('controls/electric/battery2-switch-pos', () => A().bat); add('controls/electric/battery1-switch-pos', () => A().gen1);
    add('controls/engines/engine(?:\\[0\\])?/alt1-pos', () => A().gen2); add('controls/engines/engine(?:\\[0\\])?/alt2-pos', () => A().fuel);
    add('controls/electric/avionics-switch-pos', () => A().avi); add('controls/anti-ice/pitot-heat-pos', () => A().ice);
    add('controls/lighting/nav-lights-pos', () => A().nav); add('controls/lighting/strobe-lights-pos', () => A().strobe); add('controls/lighting/landing-light-pos', () => A().land);
    add('sf50/taxi-pos', () => A().taxi); add('sf50/beacon-pos', () => A().beacon); add('sf50/horn-pos', () => A().horn); add('sf50/gear-pos', () => A().gear);
    add('controls/lighting/instruments-norm', () => st().lights.panel || 0);
    add('controls/fuel/boost-pump-pos', () => A().ign);
    add('controls/fuel/tank-selector-pos', () => A().eng); // 0 STOP, 1 RUN, 2 START
    add('controls/engines/engine/throttle', () => A().thr);
    add('controls/flight/flaps-cmd-pos', () => A().flap);
    add('instrumentation/fg1000/screen1/heading-bug-deg', () => st().ap.hdgBug || 0);
    add('surface-positions/aileron-pos-norm', () => clamp(A().roll || 0, -1, 1));
    add('surface-positions/elevator-pos-norm', () => -clamp(A().pitch || 0, -1, 1));
    return [...own, ...T];
  }
}
