// FlightGear property tree stand-in for the imported Concorde flight deck (assets/models/concorde_pit.glb, converted
// by tools/gltf/ac2glb.mjs). The FG animation records (node.extras.fg) name FG properties ("instrumentation/
// altimeter[0]/indicated-altitude-ft", "engines/engine[2]/n1", ...), SGExpression trees and SGCondition trees; this
// module evaluates them from our sim (JetSystems readouts r, flight model fm, systems state, aircraft).
//
// FGProps.get(path) -> number (unknown properties read 0 / false, like an unset FG property).
// FGProps.live(path) -> true when the property is fed from the sim (animations on other properties are baked once).
// evalExpr(tree, get), evalCond(tree, get): SGExpression / SGCondition subsets used by the Concorde instruments.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const DEG = Math.PI / 180;
const KT = 1.943844;

// (FlightGear sorts these tables itself; in some of its files they run downward)
const sorted = (t) => { if (t.some((e, i) => i && e[0] < t[i - 1][0])) t.sort((a, b) => a[0] - b[0]); t.up = true; };
export function interp(tab, v) {
  if (!tab?.length) return v;
  if (!tab.up) sorted(tab);
  if (v <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) {
    if (v <= tab[i][0]) { const [a, b] = tab[i - 1], [c, d] = tab[i]; return b + ((d - b) * (v - a)) / (c - a || 1); }
  }
  return tab[tab.length - 1][1];
}

export function evalExpr(e, get) {
  if (!e) return 0;
  const k = e.k || [];
  const ev = (x) => evalExpr(x, get);
  const args = () => k.filter((x) => x.t !== 'clipMin' && x.t !== 'clipMax' && x.t !== 'entry').map(ev);
  switch (e.t) {
    case 'expression': return k.length ? ev(k[0]) : +e.v || 0;
    case 'property': return get(e.v);
    case 'value': return +e.v || 0;
    case 'sum': return args().reduce((a, b) => a + b, 0);
    case 'difference': case 'dif': { const a = args(); return a.slice(1).reduce((x, y) => x - y, a[0] ?? 0); }
    case 'product': case 'prod': return args().reduce((a, b) => a * b, 1);
    case 'div': { const a = args(); return a.slice(1).reduce((x, y) => (y ? x / y : 0), a[0] ?? 0); }
    case 'mod': { const a = args(); return a[1] ? a[0] % a[1] : 0; }
    case 'abs': return Math.abs(ev(k[0]));
    case 'neg': return -ev(k[0]);
    case 'sqr': { const v = ev(k[0]); return v * v; }
    case 'sqrt': return Math.sqrt(Math.max(0, ev(k[0])));
    case 'floor': return Math.floor(ev(k[0]));
    case 'ceil': return Math.ceil(ev(k[0]));
    case 'rint': case 'round': return Math.round(ev(k[0]));
    case 'sin': return Math.sin(ev(k[0]));
    case 'cos': return Math.cos(ev(k[0]));
    case 'tan': return Math.tan(ev(k[0]));
    case 'atan': return Math.atan(ev(k[0]));
    case 'atan2': { const a = args(); return Math.atan2(a[0], a[1]); }
    case 'deg2rad': return ev(k[0]) * DEG;
    case 'rad2deg': return ev(k[0]) / DEG;
    case 'min': return Math.min(...args());
    case 'max': return Math.max(...args());
    case 'clip': {
      const lo = k.find((x) => x.t === 'clipMin'), hi = k.find((x) => x.t === 'clipMax');
      return clamp(args()[0] ?? 0, lo ? +lo.v : -Infinity, hi ? +hi.v : Infinity);
    }
    case 'table': {
      const tab = k.filter((x) => x.t === 'entry').map((en) => [+(en.k.find((q) => q.t === 'ind')?.v ?? 0), +(en.k.find((q) => q.t === 'dep')?.v ?? 0)]);
      return interp(tab, args()[0] ?? 0);
    }
    default: return k.length ? ev(k[0]) : +e.v || 0;
  }
}

export function evalCond(c, get) {
  if (!c) return true;
  const k = c.k || [];
  const val = (x) => (x.t === 'property' ? get(x.v) : x.t === 'value' ? (isNaN(+x.v) ? x.v : +x.v) : evalExpr(x, get));
  switch (c.t) {
    case 'condition': case 'and': return k.every((x) => evalCond(x, get));
    case 'or': return k.some((x) => evalCond(x, get));
    case 'not': return !evalCond(k[0], get);
    case 'property': return !!get(c.v);
    case 'equals': return Math.abs(val(k[0]) - val(k[1])) < 1e-6 || val(k[0]) === val(k[1]);
    case 'not-equals': return !(Math.abs(val(k[0]) - val(k[1])) < 1e-6);
    case 'less-than': return val(k[0]) < val(k[1]);
    case 'greater-than': return val(k[0]) > val(k[1]);
    case 'less-than-equals': return val(k[0]) <= val(k[1]);
    case 'greater-than-equals': return val(k[0]) >= val(k[1]);
    default: return true;
  }
}

// properties a tree reads
export function propsOf(tree, out = []) {
  if (!tree) return out;
  if (tree.t === 'property' && tree.v) out.push(norm(tree.v));
  for (const k of tree.k || []) propsOf(k, out);
  return out;
}
export const norm = (p) => String(p).trim().replace(/^\/+/, '').replace(/\[0\]/g, '');

// ------------------------------------------------------------------------------------------------- the sim mapping
// FG engine index 0..3 -> our JetSystems engine (left pair / right pair)
const side = (i) => (i < 2 ? 0 : 1);

const QUIET = /^systems\/electrical\/outputs\/specific$|^controls\/lighting\/|serviceable$/;

export class FGProps {
  constructor(ctx) {
    this.ctx = ctx; // { ac, fm, sys, cockpit }
    this.r = { powered: true };
    this.vals = new Map(); // property overrides (stage 3 switch positions, test buttons...)
    this._fixed = {
      'systems/electrical/outputs/specific': () => (this.r.powered ? 28 : 0),
      'controls/lighting/instruments-norm': () => this.ctx.cockpit?.panelLight ?? 0,
      'controls/lighting/instrument-lights': () => this.ctx.cockpit?.panelLight ?? 0,
    };
    this.table = this._build();
    this.rw = []; // read / write bindings to the sim (concordeDeck.js): [RegExp, get(m), set(m, v), opts]
    this.extraLive = new Set(); // properties a control writes (switch positions animate live)
  }

  // register a sim-backed property: get(m) / set(m, v), m = the RegExp match ([n] index groups)
  addRW(re, get, set, opts = {}) {
    const r = new RegExp('^' + re.replace(/\[n\]/g, '(?:\\[(\\d+)\\])?') + '$');
    this.rw.push([r, get, set, opts]);
    this._g?.clear();
  }

  rwOf(path) {
    const p = norm(path);
    for (const e of this.rw) { const m = p.match(e[0]); if (m) return { e, m }; }
    return null;
  }

  set(path, v) {
    const w = this.rwOf(path);
    if (w) { if (w.e[2]) w.e[2](w.m, v); return; }
    this.vals.set(norm(path), v);
  }

  markLive(path) { this.extraLive.add(norm(path)); }

  update(r) { this.r = r || {}; }

  // compile a property path into a getter (cached)
  getter(path) {
    const p = norm(path);
    this._g ??= new Map();
    let g = this._g.get(p);
    if (g) return g;
    g = this._compile(p);
    this._g.set(p, g);
    return g;
  }

  get = (path) => {
    const p = norm(path);
    if (this.vals.has(p)) return this.vals.get(p);
    return this.getter(p)();
  };

  // properties that only change with power / lighting knobs are posed once (powered, lights at their default)
  live(path) {
    const p = norm(path);
    if (this.extraLive.has(p)) return true;
    if (QUIET.test(p)) return false;
    return !!this._find(p) || this.vals.has(p);
  }

  _find(p) {
    for (const e of this.rw || []) { const m = p.match(e[0]); if (m) return () => e[1](m); }
    if (this._fixed[p]) return this._fixed[p];
    for (const [re, fn] of this.table) { const m = p.match(re); if (m) return () => fn(m); }
    return null;
  }

  _compile(p) { const d = /serviceable$/.test(p) ? 1 : 0; return this._find(p) || (() => (this.vals.has(p) ? this.vals.get(p) : d)); }

  _build() {
    const R = () => this.r;
    const fm = () => this.ctx.fm || {};
    const st = () => this.ctx.sys?.state || {};
    const ap = () => st().ap || {};
    const eng = (m, k) => { const i = +(m[1] ?? 0), a = R()[k]; return Array.isArray(a) ? a[side(i)] || 0 : 0; };
    const ctl = () => fm().controls || {};
    const surf = () => fm().surf || {};
    const now = () => { const t = this.ctx.world?.env?.time; return t != null ? ((t % 24) + 24) % 24 : (Date.now() / 3600000) % 24; };
    const nose = () => this.ctx.ac?.noseState?.() || { visor: 0, nose: 0 };
    const I = '(?:\\[(\\d)\\])?';
    const T = [];
    const add = (re, fn) => T.push([new RegExp('^' + re.replace(/\[n\]/g, I) + '$'), fn]);
    // ---- air data
    add('instrumentation/airspeed-indicator[n]/indicated-speed-kt', () => R().ias || 0);
    add('instrumentation/airspeed-standby/indicated-speed-kt', () => R().ias || 0);
    add('instrumentation/airspeed-indicator[n]/vmo-kt', () => this._vmo());
    add('instrumentation/airspeed-standby/vmo-kt', () => this._vmo());
    add('instrumentation/airspeed-standby/indicated-mach', () => R().mach || 0);
    add('instrumentation/mach-indicator[n]/indicated-mach', () => R().mach || 0);
    add('instrumentation/mach-indicator[n]/mmo-mach', () => 2.04);
    add('instrumentation/mach-indicator[n]/min', () => 0);
    add('instrumentation/mach-indicator[n]/max', () => 2.04);
    add('instrumentation/altimeter[n]/indicated-altitude-ft', () => R().altitude || 0);
    add('instrumentation/altimeter-standby/indicated-altitude-ft', () => R().altitude || 0);
    add('instrumentation/altimeter-adc[n]/setting-inhg', () => st().altimeter?.baro ?? 29.92);
    add('instrumentation/altimeter-adc[n]/setting-hpa', () => (st().altimeter?.baro ?? 29.92) * 33.8639);
    add('instrumentation/vertical-speed-indicator[n]/indicated-speed-fps', () => (R().vsi || 0) / 60);
    add('instrumentation/vertical-speed-indicator[n]/indicated-speed-fpm', () => R().vsi || 0);
    add('instrumentation/adc[n]/output/vertical-speed-fps', () => (R().vsi || 0) / 60);
    add('instrumentation/attitude-indicator[n]/indicated-pitch-deg', () => R().pitch || 0);
    add('instrumentation/attitude-indicator[n]/indicated-roll-deg', () => R().bank || 0);
    add('instrumentation/attitude-indicator[n]/serviceable', () => 1);
    add('instrumentation/slip-skid-ball[n]/indicated-slip-skid', () => clamp(-(R().slip || 0), -1, 1));
    add('instrumentation/side-slip[n]/angle-deg', () => clamp((R().slip || 0) * 4, -10, 10));
    add('instrumentation/accelerometer-aoa[n]/alpha-deg', () => R().alpha || 0);
    add('fdm/jsbsim/accelerations/Nz', () => R().gload ?? 1);
    add('instrumentation/radio-altimeter[n]/indicated-altitude-ft', () => clamp(R().agl ?? 5000, 0, 5000));
    add('instrumentation/radio-altimeter[n]/dial-decision-ft', () => 100);
    add('instrumentation/hsi[n]/heading-deg', () => R().heading || 0);
    add('instrumentation/compass[n]/heading-deg', () => R().heading || 0);
    add('instrumentation/magnetic-compass/indicated-heading-deg', () => R().compass ?? R().heading ?? 0);
    add('orientation/heading-deg', () => R().trueHeading ?? R().heading ?? 0);
    add('orientation/heading-magnetic-deg', () => R().heading || 0);
    add('orientation/pitch-deg', () => R().truePitch ?? R().pitch ?? 0);
    add('orientation/roll-deg', () => R().trueBank ?? R().bank ?? 0);
    add('velocities/airspeed-kt', () => R().ias || 0);
    add('velocities/mach', () => R().mach || 0);
    add('instrumentation/ins[n]/computed/ground-speed-fps', () => (R().gs || 0) * 1.68781);
    add('instrumentation/cabin-altitude[n]/indicated-altitude-ft', () => clamp((R().altitude || 0) * 0.12, 0, 6000));
    add('instrumentation/fuel/total-lbs', () => R().fuelTotalLbs || 0);
    add('instrumentation/cg[n]/percent', () => this._cg());
    add('instrumentation/cg[n]/min-percent', () => clamp(this._cg() - 2.5, 50, 60));
    add('instrumentation/cg[n]/max-percent', () => clamp(this._cg() + 2.5, 52, 60));
    // FG nose / visor position: 0 visor up, 1/3 visor down, 2/3 nose 5 deg, 1 nose 12.5 deg (= the lever detents)
    add('instrumentation/nose-visor/pos-norm', () => {
      const n = nose();
      const v = n.visor < 0.999 ? n.visor / 3 : n.nose <= 5 ? 1 / 3 + n.nose / 15 : 2 / 3 + (n.nose - 5) / 22.5;
      const k = Math.round(v * 3);
      return Math.abs(v - k / 3) < 0.004 ? k / 3 : v;
    });
    add('sim/flaps/setting[n]', (m) => +(m[1] ?? 0) / 3);
    add('instrumentation/clock[n]/indicated-hour', () => Math.floor(now()));
    add('instrumentation/clock[n]/indicated-min', () => Math.floor((now() % 1) * 60));
    add('sim/time/utc/second', () => Math.floor((now() * 3600) % 60));
    // ---- navigation
    add('instrumentation/nav[n]/radials/selected-deg', (m) => (m[1] === '2' ? st().nav2?.obs : st().nav1?.obs) || 0);
    add('instrumentation/nav[n]/heading-needle-deflection-norm', (m) => clamp(((m[1] === '2' ? R().nav2 : R().nav1)?.cdi || 0), -1, 1));
    add('instrumentation/nav[n]/gs-needle-deflection-norm', (m) => clamp(((m[1] === '2' ? R().nav2 : R().nav1)?.gs || 0), -1, 1));
    add('instrumentation/nav[n]/in-range', (m) => +!!(m[1] === '2' ? R().nav2 : R().nav1)?.valid);
    add('instrumentation/nav[n]/gs-in-range', (m) => +!!((m[1] === '2' ? R().nav2 : R().nav1)?.gsValid));
    add('instrumentation/adf[n]/indicated-bearing-deg', () => R().adf?.bearing ?? 0);
    add('instrumentation/adf[n]/in-range', () => +!!R().adf?.valid);
    // ---- autopilot selectors
    add('controls/autoflight/autopilot[n]/heading-select', () => ap().hdgBug || 0);
    add('controls/autoflight/altitude-select', () => ap().altTarget || 0);
    add('controls/autoflight/speed-select', () => this.ctx.cockpit?.atSpeed ?? 300);
    add('autopilot[n]/settings/true-heading-deg', () => ap().hdgBug || 0);
    add('autopilot/settings/vertical-speed-fpm', () => ap().vsTarget || 0);
    add('autopilot[n]/internal/true-heading-error-deg', () => 0);
    // ---- engines (4 Olympus <- the 2 simulated engines, one per side)
    add('engines/engine[n]/n1', (m) => eng(m, 'n1'));
    add('engines/engine[n]/n2', (m) => eng(m, 'n2'));
    add('engines/engine[n]/egt-degf', (m) => eng(m, 'itt') * 1.8 + 32);
    add('engines/engine[n]/egt-degc', (m) => eng(m, 'itt'));
    add('engines/engine[n]/fuel-flow_pph', (m) => eng(m, 'fuelFlowPph'));
    add('engines/engine[n]/fuel-flow-gph', (m) => eng(m, 'fuelFlowPph') / 6.7);
    add('engines/engine[n]/nozzle-pos-norm', (m) => { const i = side(+(m[1] ?? 0)); return clamp(0.2 + 0.8 * ((R().reheat?.[i] || 0) * 0.6 + (R().mach || 0) / 2.2 * 0.4), 0, 1); });
    add('engines/engine[n]/running', (m) => +!!R().engines?.[side(+(m[1] ?? 0))]?.running);
    add('engines/engine[n]/reheat', (m) => R().reheat?.[side(+(m[1] ?? 0))] || 0);
    // ---- controls
    add('controls/flight/aileron', () => clamp(surf().aileron ?? ctl().aileron ?? 0, -1, 1));
    add('controls/flight/elevator', () => clamp(surf().elevator ?? ctl().elevator ?? 0, -1, 1));
    add('controls/flight/rudder', () => clamp(surf().rudder ?? ctl().rudder ?? 0, -1, 1));
    add('controls/flight/elevator-trim', () => clamp(ctl().elevatorTrim ?? fm().trim ?? 0, -1, 1));
    add('controls/flight/aileron-trim', () => 0);
    add('controls/flight/rudder-trim', () => 0);
    add('controls/flight/flaps', () => ctl().flaps ?? fm().flap ?? 0);
    add('controls/engines/engine[n]/throttle-manual', () => st().engine?.throttle ?? 0);
    add('controls/engines/engine[n]/throttle', () => st().engine?.throttle ?? 0);
    add('controls/engines/engine[n]/reverser', (m) => +((R().reverserPos?.[side(+(m[1] ?? 0))] || 0) > 0.5));
    add('controls/engines/engine[n]/reheat', () => +!!st().engine?.reheat);
    add('controls/gear/gear-down', () => +((st().gear?.handle ?? 'DOWN') === 'DOWN'));
    add('controls/gear/brake-left', () => ctl().brake || 0);
    add('controls/gear/brake-right', () => ctl().brake || 0);
    add('controls/gear/brake-parking', () => +!!(st().parkingBrake ?? ctl().parkingBrake));
    add('controls/gear/brake-pos-norm', () => +!!(st().parkingBrake ?? ctl().parkingBrake));
    add('gear/gear[n]/position-norm', (m) => R().gear?.posEach?.[Math.min(2, +(m[1] ?? 0))] ?? 1);
    add('systems/brakes/emerg-left-psi', () => 3000);
    add('systems/brakes/emerg-right-psi', () => 3000);
    return T;
  }

  _vmo() { const alt = this.r.altitude || 0; return alt < 32000 ? 400 : clamp(400 + (alt - 32000) * 0.0025, 400, 530); }
  _cg() { const M = this.r.mach || 0; return clamp(53.5 + 5.5 * clamp((M - 0.9) / 1.1, 0, 1), 52, 59.5); }
}
