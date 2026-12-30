// F-14B Tomcat: outside model and cockpit from the FlightGear F-14 (GPL-2.0-or-later) on the common fighter base (fighter.js).
// The swing wing lives in flight/f14.js (fm.sweep, 20..68 deg, 75 parked); here it moves the model, the wing tip lights and trails.
import * as THREE from 'three';
import { FighterAircraft } from './fighter.js';

const DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const G = 'sim/multiplay/generic/float', B = 'sim/multiplay/generic/bool', PIV = [2.615, 1.247];
export const F14CREDITS = 'F-14B Tomcat, dış model ve kokpit (GPL-2.0 veya sonrası, T-Flight için değiştirildi): FlightGear F-14 — Alexis Bory, Enrique Laso, Anders Gidenstam, Richard Harrison ve katılımcılar, https://github.com/Zaretto/f-14b';

// a point of the wing (model frame, wing at 20 deg) at another sweep
export function swept(p, deg) { const s = p[0] < 0 ? -1 : 1, r = (deg - 20) * DEG, dx = Math.abs(p[0]) - PIV[0], dz = p[2] - PIV[1]; return [s * (PIV[0] + dx * Math.cos(r) - dz * Math.sin(r)), p[1], PIV[1] + dx * Math.sin(r) + dz * Math.cos(r)]; }

const TIP = [9.45, -0.47, 3.35], NAV = [9.5, -0.45, 3.05], _w = new THREE.Vector3();

export const F14 = {
  id: 'f14', name: 'F-14B Tomcat', url: 'assets/models/f14.glb', cg: [0, -1.0, 1.4],
  surf: { stabL: [`${G}[4]`, /\|StabilatorL$/], stabR: [`${G}[5]`, /\|StabilatorR$/], rudder: ['surface-positions/rudder-pos-norm', /\|RudderR$/] },
  // tailerons: pitch 33 up .. 10 down, up to 7 deg against each other for roll; twin rudders
  law(set, sf) { const ds = sf.aileron * 7; set('stabL', clamp(-sf.elevator * 24, -31, 11) + ds); set('stabR', clamp(-sf.elevator * 24, -31, 11) - ds); set('rudder', sf.rudder * 30); },
  gear: [{ wheel: /\|NsWheel$/, comp: 'gear/gear/compression-adjusted-ft' }, { wheel: /\|MainWheelL$/ }, { wheel: /\|MainWheelR$/ }], nwsDeg: 70, nwsSign: 1,
  nozzleProp: ['engines/engine[0]/nozzle-pos-norm', 'engines/engine[1]/nozzle-pos-norm'],
  fixed: { [`${G}[6]`]: 0, 'sim/multiplay/generic/int[5]': 0, 'sim/multiplay/generic/int[6]': 0, ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => 33 + i).map((i) => [`${B}[${i}]`, [33, 34, 35, 36, 37, 42, 44, 45, 46, 47, 49, 52].includes(i) ? 1 : 0])) },
  props: [G, `${G}[2]`, `${G}[3]`, 'sim/multiplay/generic/int[7]', 'surface-positions/wing-fold-pos-norm', 'gear/launchbar/position-norm', 'gear/gear/compression-adjusted-ft', 'engines/engine/n1', 'engines/engine[1]/n1', ...['left', 'right', 'inner-left', 'inner-right'].map((k) => `surface-positions/${k}-spoilers`), ...['1l', '2l', '3l', '1r', '2r', '3r'].map((k) => `engines/AICS/ramp${k}`)],
  values(v, s, fm, dt, ac) {
    const sw = (ac.sweep = s.sweep ?? fm.sweep ?? 20), sf = fm.surf, M = fm.mach || 0, E = ac.ease, air = !s.onGround;
    v[G] = sw / 68; v['surface-positions/wing-fold-pos-norm'] = clamp((s.fcs?.nzF ?? 1) * 0.045, -0.12, 0.42) * (1 - 0.65 * smooth(20, 68, sw)); // wings bend under load
    // flaps 35, slats 17 deg with the wheels; manoeuvre flaps 10 / slats 7 with the angle of attack; auxiliary flaps only full
    const man = s.man ?? fm.manFlap ?? 0; v['surface-positions/flap-pos-norm'] = Math.max(s.flap || 0, man * 0.286); v[`${G}[2]`] = s.flap || 0; v[`${G}[3]`] = Math.max(s.flap || 0, man * 0.45);
    // spoilers: roll up to 57 deg of sweep, all up after touch-down (idle), inner pair half out on approach (direct lift control)
    const k = 1 - smooth(52, 57.5, sw), r = sf.aileron * 0.95, dump = E('gs', s.onGround && (s.throttle ?? 1) < 0.06 && Math.hypot(fm.vel[0], fm.vel[2]) > 8 && (s.flap || 0) > 0.5 ? 1 : 0, 2.5), dlc = E('dlc', air && (s.gearPos || 0) > 0.95 && (s.flap || 0) > 0.95 && s.hookPos > 0.5 ? 0.3 : 0, 0.6);
    const up = (x) => clamp(Math.max(x * k, dump), 0, 1); v['surface-positions/left-spoilers'] = up(-r); v['surface-positions/right-spoilers'] = up(r); v['surface-positions/inner-left-spoilers'] = up(dlc - r); v['surface-positions/inner-right-spoilers'] = up(dlc + r);
    // variable inlets: ramps come down from Mach 0.5 on
    const a = M < 0.5 ? 0 : M < 1.2 ? (M - 0.5) * 0.4285 : Math.min(1, (M - 1.2) * 0.875 + 0.3), b = M < 1.2 ? 0 : Math.min(1, (M - 1.2) / 0.8), c = M < 0.5 ? 0 : M < 1.2 ? (M - 0.5) * 0.2857 : Math.min(1, M - 1); for (const q of 'lr') { v[`engines/AICS/ramp1${q}`] = a; v[`engines/AICS/ramp2${q}`] = b; v[`engines/AICS/ramp3${q}`] = c; }
    v['engines/engine/n1'] = v['engines/engine[1]/n1'] = (s.n2 || 0) * 0.5; v['sim/multiplay/generic/int[7]'] = s.landLight ? 1 : 0; v[`${G}[6]`] = E('probe', s.probe ? 1 : 0, 0.3);
    v['gear/launchbar/position-norm'] = E('bar', s.cat && s.onGround ? 1 : 0, 0.8);
    // struts may give way further than the common 0..1 at a hard touch-down
    if (s.onGround) for (const [i, p] of [[1, 'gear/gear[1]/compression-norm'], [2, 'gear/gear[2]/compression-norm']]) { const q = ac.gearInfo[i], st = fm.gearState?.[i]; if (q && st?.compression > q.stroke) v[p] = Math.min(1.35, st.compression / q.stroke); }
    // lights on the wing tips; swept back the ones on the gloves take over
    const L = ac.lightsNav; if (L && ac._sw !== sw) { ac._sw = sw; for (const i of [0, 1]) { const q = sw > 26 ? [(i ? 1 : -1) * 2.55, -0.42, -1.6] : swept([(i ? 1 : -1) * NAV[0], NAV[1], NAV[2]], sw); L[i].position.copy(ac.at(q)); } }
  },
  tipPos: (T, v, ac) => { const p = swept([T.sx * TIP[0], TIP[1], TIP[2]], ac.sweep ?? 20); return _w.set(p[0], p[1] - F14.cg[1], p[2] - F14.cg[2]); },
  nozzles: [{ pos: [-1.485, -1.255, 8.4], r: 0.53 }, { pos: [1.485, -1.255, 8.4], r: 0.53 }], plumeLen: 8.5,
  nav: [[-NAV[0], NAV[1], NAV[2]], [NAV[0], NAV[1], NAV[2]], [-1.6, 1.75, 9.05]], strobes: [[0, 0.62, -1.0], [0, -1.55, -3.9]], strobeColor: 0xff3020, land: [0, -2.35, -4.95], noseZ: -9.96,
  vapor: { x: 1.9, y: -0.3, z: -2.6, dx: 0.3, dz: 0.75 }, tips: TIP,
  glass: /glass|^tranbg$/, tintOut: [0.66, 0.68, 0.66], pilot: /^crew\|pilot$/,
  stores: { ir: [/\|aim-9-0$/, /\|aim-9-9$/], rdr: [/\|aim-54-3$/, /\|aim-54-5$/, /\|aim-54-4$/, /\|aim-54-6$/, /\|aim-7-1$/, /\|aim-7-8$/] }, gun: [-0.62, -1.18, -7.6],
  paint(m, name) {
    const q = /^(side|topbottom)(\d)/.exec(name); if (q) { const S = (this.skinMats ||= {}), n = `f14_${q[1] === 'side' ? 'side' : 'tb'}${q[2]}`, d = m.side === THREE.DoubleSide ? 'd' : ''; return (S[n + d] ||= new THREE.MeshStandardMaterial({ name: n, map: m.map, side: m.side, alphaTest: m.alphaTest, roughness: 0.56, metalness: 0.08 })); }
    if (name === 'col' && m.transparent) return null; m.roughness = 0.62; m.metalness = /atlas-0/.test(name) ? 0.05 : 0.15; return m;
  },
};

export class F14Aircraft extends FighterAircraft {
  constructor(o) { window.FS.F14.attach(o.fm); super(o, { ...F14, pit: o.nopit ? null : (ac, prog) => import('./f14cockpit.js').then((M) => new M.F14Cockpit({ fm: ac.fm, body: ac.body, eye: ac.eye, world: ac.world, cg: F14.cg }).load(ac.renderer, prog)) }); }
  update(dt, s) { super.update(dt, s); this.abLight.intensity *= 0.4; } // the fins stand close on both sides of the burner light
}
