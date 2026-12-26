// FlightGear property names used by the Cessna 402C cabin (assets/models/c402_pit.glb: Cessna 310 cockpit, 421 radios
// and gyros) answered from our sim. Radios, altimeter, compass... are the C172 table (c172Props.js); own names: c402/...
import { C172Props } from '../c172/c172Props.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class C402Props extends C172Props {
  _build() {
    this.step = 1;
    const T = super._build(), own = [];
    const add = (re, fn) => own.push([new RegExp('^' + re.replace(/\[n\]/g, '(?:\\[(\\d+)\\])?') + '$'), fn]);
    const R = () => this.r || {}, st = () => this.sys.state, c = () => this.fm.controls || {}, A = () => this.anim;
    const av = () => +!!(this.sys.avionicsPowered ?? 0), ix = (m) => +(m[1] ?? 0), eng = (m) => st()['engine' + (ix(m) + 1)] || {};
    const nav = (m) => (ix(m) === 1 ? R().nav2 : R().nav1) || {}, each = (k) => (m) => R()[k]?.[ix(m)] ?? 0, live = (k) => (m) => (R().powered ? R()[k]?.[ix(m)] ?? 0 : 0);
    const n2 = () => R().nav2 || {}, hour = () => { const t = this.world?.env?.time; return t != null ? ((t % 24) + 24) % 24 : (Date.now() / 3600000) % 24; };
    // ---- engine, fuel, electrical gauges
    add('instrumentation/manifold-pressure/indicated-manifold-pressure-inhg[n]', each('mapEach'));
    add('instrumentation/rpm/indicated-rpm[n]', each('rpmEach'));
    add('c402/fuel-flow-gph[n]', each('fuelFlowEach'));
    add('c402/egt-degf[n]', each('egtEach'));
    add('c402/cht-degf[n]', live('chtEach'));
    add('instrumentation/engine-combo[n]/indicated-oil-temperature-degf', (m) => (R().powered ? ((R().oilTempC?.[ix(m)] ?? 0) * 9) / 5 + 32 : 0));
    add('instrumentation/engine-combo[n]/indicated-oil-pressure-psi', each('oilPressEach'));
    add('instrumentation/engine-combo[n]/indicated-fuel-pressure-psi', (m) => { const f = R().fuelPressure; return (Array.isArray(f) ? f[ix(m)] : f) ?? 0; });
    add('instrumentation/fuel-quantity/indicated-fuel-level-gal_us[n]', (m) => (R().powered ? (ix(m) ? R().fuelRight : R().fuelLeft) || 0 : 0));
    add('c402/bus-volts', () => R().volts || 0);
    add('c402/alternator-amps[n]', each('genAmps'));
    add('instrumentation/vacuum/indicated-suction-inhg', () => R().suction || 0);
    add('instrumentation/oat/indicated-outside-air-temperature-degf', () => ((R().oat ?? 15) * 9) / 5 + 32);
    add('instrumentation/flap-position/indicated-flap-position-deg', () => (this.fm.flap || 0) * 45);
    add('instrumentation/clock/indicated-hours', () => hour() % 12);
    add('instrumentation/clock/indicated-minutes', () => (hour() * 60) % 60);
    add('instrumentation/clock/indicated-seconds', () => Math.floor(hour() * 3600) % 60);
    // ---- gyros, radar altimeter
    add('orientation/heading-magnetic-deg', () => R().heading || 0);
    add('orientation/roll-deg', () => R().bank || 0);
    add('orientation/pitch-deg', () => clamp(R().pitch || 0, -30, 30));
    add('instrumentation/slip-skid-ball/indicated-slip-skid', () => clamp(-(R().slip || 0) * 4.5, -1, 1) * 1.6);
    add('position/altitude-agl-ft', () => (av() ? clamp(R().agl || 0, 0, 2600) : 0));
    add('instrumentation/radar-altimeter/decision-height', () => 200);
    add('autopilot/internal/fdm-heading-bug-error-deg', () => (((st().ap.hdgBug || 0) - (R().heading || 0) + 540) % 360) - 180);
    add('controls/electric/battery-switch', () => +!!R().powered);
    // ---- switches, levers, yokes, pedals, trims
    const L = (k) => +!!st().lights[k], SW = {
      battery: () => st().electrical.battery, gen1: () => st().electrical.gen1, gen2: () => st().electrical.gen2, avionics: () => st().electrical.avionics, pitot: () => st().pitotHeat,
      pump1: () => st().engine1.pump, pump2: () => st().engine2.pump, mag1L: () => st().engine1.magL, mag1R: () => st().engine1.magR, mag2L: () => st().engine2.magL, mag2R: () => st().engine2.magR,
      start1: () => R().engines?.[0]?.starter, start2: () => R().engines?.[1]?.starter, nav: () => L('nav'), beacon: () => L('beacon'), strobe: () => L('strobe'), taxi: () => L('taxi'), landing: () => L('landing'),
    };
    add('c402/sw/dim', () => st().lights.panel || 0);
    add('c402/sw/(\\w+)', (m) => { const k = (A().sw ||= {}), v = SW[m[1]] ? +!!SW[m[1]]() : 0; return (k[m[1]] = (k[m[1]] ?? v) + (v - (k[m[1]] ?? v)) * this.step); });
    add('controls/engines/engine[n]/throttle', (m) => (this.sys.throttleOf ? this.sys.throttleOf(ix(m)) : c().throttle || 0));
    add('controls/engines/engine[n]/propeller-pitch', (m) => eng(m).prop ?? 1);
    add('controls/engines/engine[n]/mixture', (m) => eng(m).mixture ?? 0);
    add('controls/engines/friction-norm', () => 0.35);
    add('controls/fuel/selector[n]', (m) => A().sel[ix(m)]); // 0 OFF, 1 own main tank, 3 crossfeed
    add('controls/gear/brake-parking', () => A().pb);
    add('controls/flight/elevator', () => -clamp(A().pitch || 0, -1, 1)); // FG: + = push
    add('controls/flight/aileron', () => clamp(A().roll || 0, -1, 1));
    add('controls/flight/rudder', () => clamp(A().yaw || 0, -1, 1));
    add('controls/flight/elevator-trim', () => A().trim || 0);
    add('controls/flight/(aileron|rudder)-trim', (m) => clamp(c()[m[1] + 'Trim'] || 0, -1, 1));
    add('sim/model/controls/show-yokes', () => +A().yokes);
    add('sim/model/sun-visors/pos-norm[n]', (m) => A().visor[ix(m)]);
    add('controls/lighting/front-dome', () => +A().dome);
    add('controls/lighting/(red|uv)-instrument-norm', () => st().lights.panel || 0);
    add('surface-positions/aileron-pos-norm', () => clamp(A().roll || 0, -1, 1));
    add('surface-positions/elevator-pos-norm', () => -clamp(A().pitch || 0, -1, 1));
    add('c402/door-norm', () => A().door || 0);
    // ---- radios
    add('systems/electrical/outputs/(comm|nav)[n]', () => av() * 28);
    add('instrumentation/(comm|nav)[n]/(serviceable|power-btn)', () => av());
    add('instrumentation/(comm|nav)[n]/volume', () => 0.6);
    add('instrumentation/(comm|nav)[n]/frq-swap-btn', () => 0);
    // HSI (KI252A) = NAV1, the round indicators = NAV2
    add('instrumentation/nav[n]/(data-is-valid|in-range)', (m) => +!!nav(m).valid);
    add('instrumentation/nav[n]/cdi/serviceable', (m) => +!!nav(m).valid);
    add('instrumentation/nav[n]/(has-gs|gs/serviceable)', (m) => +!!nav(m).gsValid);
    add('c402/nav2-flag', () => (n2().valid ? { TO: 1, FROM: -1 }[n2().toFrom] ?? 0 : 0));
    add('instrumentation/nav[n]/gs-distance', () => 0);
    add('instrumentation/nav[n]/heading-needle-deflection', (m) => (nav(m).valid ? clamp(nav(m).cdi || 0, -1, 1) * 10 : 0));
    add('instrumentation/nav[n]/heading-needle-deflection-norm', (m) => (nav(m).valid ? clamp(nav(m).cdi || 0, -1, 1) : 0));
    add('instrumentation/nav[n]/gs-needle-deflection', (m) => (nav(m).gsValid ? clamp(nav(m).gs || 0, -1, 1) * 10 : 0));
    add('instrumentation/nav[n]/gs-needle-deflection-norm', (m) => { const g = nav(m).gsValid ? clamp(nav(m).gs || 0, -1, 1) : 0; return ix(m) ? g : g < 0 ? g * 0.5 : g; });
    // KT76A
    add('instrumentation/kt76a/digit(\\d)', (m) => +(String(st().xpdr.code).padStart(4, '0')[+m[1] - 1] || 0));
    add('instrumentation/kt76a/mode', () => ({ OFF: 0, SBY: 1, ON: 3, ALT: 4 })[st().xpdr.mode] ?? 0);
    // KNS80 = NAV2 with its DME
    add('instrumentation/kns80/powered', () => av());
    add('instrumentation/kns80/(use|display)', () => 1);
    add('instrumentation/kns80/(data-mode|nav-mode|dme-hold|select-pulled|display-timer)', () => 0);
    add('instrumentation/kns80/displayed-frequency', () => st().nav2.active || 0);
    add('instrumentation/kns80/displayed-(distance|radial)', () => 0);
    add('instrumentation/kns80/dme/indicated-distance-nm', () => clamp(n2().dme ?? 0, 0, 199.9));
    add('instrumentation/kns80/dme/indicated-ground-speed-kt', () => Math.round(R().gs || 0));
    add('instrumentation/kns80/dme/indicated-time-min', () => { const g = R().gs || 0; return n2().dme != null && g > 20 ? Math.min(99, (n2().dme / g) * 60) : 0; });
    add('.*params/dme-in-range', () => +(n2().dme != null));
    add('.*params/nav-in-range', () => +!!n2().valid);
    add('.*params/nav-loc', () => +!!n2().isLoc);
    add('.*params/(nav|dme)-frequency', () => 1);
    add('.*params/nav-volume', () => 0.6);
    return [...own, ...T];
  }

  update(r, dt) { super.update(r, dt); this.step = dt ? Math.min(1, dt * 18) : 1; } // step: travel of a switch lever per frame
}
