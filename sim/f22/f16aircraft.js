// F-16C Block 50 Fighting Falcon: outside model and cockpit from the FlightGear F-16 (GPL-2.0) on the common fighter base (fighter.js).
import * as THREE from 'three';
import { FighterAircraft } from './fighter.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), G = 'sim/multiplay/generic/float', S = 'surface-positions/', B = 'rotors/main/blade', W = 'sim/systems/wingflexer/z-m-';
export const F16CREDITS = 'F-16C Block 50 Fighting Falcon, dış model, kokpit ve boyalar (GPL-2.0, T-Flight için değiştirildi): FlightGear F-16 — Erik Hofman, Nikolai V. Chr., J Maverick 16, Richard Harrison, Josh Davidson, Jonathan Redpath, Martien Van Der Plas, Gary Brown, Enrico Castaldi, Adam Barszczak ve katılımcılar, https://github.com/NikolaiVChr/f16';
const bombs = (n, side) => new RegExp(`^Station${n}_MK82_${side}\\|`);

export const F16 = {
  id: 'f16', name: 'F-16C Fighting Falcon', url: 'assets/models/f16.glb', cg: [0, -0.15, 0.1],
  surf: { stabL: [`${S}elevator-pos-norm`, /\|LeftUpperHorizonTail$/], stabR: [`${G}[4]`, /\|RightUpperHorizonTail$/], flapL: [`${G}[5]`, /\|LeftUpperFlap$/], flapR: [`${G}[6]`, /\|RightUpperFlap$/], rudder: [`${S}rudder-pos-norm`, /\|Rudder\.003$/] },
  // flaperons: 20 deg down as flaps, 20 deg up and down for the roll; the tail helps with up to 5 deg on each side
  law(set, sf, s) { const e = -sf.elevator * 25, d = sf.aileron * 5, f = (s.flap || 0) * 20; set('stabL', clamp(e + d, -25, 25)); set('stabR', clamp(e - d, -25, 25)); set('flapL', clamp(f + sf.aileron * 20, -23, 20)); set('flapR', clamp(f - sf.aileron * 20, -23, 20)); set('rudder', sf.rudder * 30); },
  // (the model counts the right main wheel as 1)
  gear: [{ wheel: /\|FrontTire$/, roll: `${B}/position-deg` }, { wheel: /\|LeftMainTire$/, comp: 'gear/gear[2]/compression-norm', roll: `${B}[2]/position-deg` }, { wheel: /\|RightMainTire$/, comp: 'gear/gear[1]/compression-norm', roll: `${B}[1]/position-deg` }],
  nozzleProp: [`${G}[0]`],
  fixed: { 'canopy/not-serviceable': 0, 'sim/rendering/rembrandt/enabled': 0, 'sim/rendering/shaders/model': 0, 'sim/rendering/shaders/quality-level': 0, 'sim/rendering/shaders/skydome': 0, 'sim/multiplay/generic/bool[41]': 0, 'sim/multiplay/generic/bool[42]': 0, 'sim/multiplay/generic/bool[43]': 0, nop: 1, false: 0 },
  props: [`${B}/position-deg`, `${B}[1]/position-deg`, `${B}[2]/position-deg`, 'engines/engine/n1', 'sim/multiplay/generic/short[5]', `${G}[7]`, 'f16/pilot/head/y-deg', 'f16/pilot/head/z-deg', 'aircraft/flir/swivel/pitch-deg', 'aircraft/flir/swivel/roll-deg', `${W}tip`, `${W}outer`, `${W}middle`, `${W}inner`],
  values(v, s, fm, dt, ac) {
    // leading edge flaps: 1.38 x angle of attack - 9.05 x q / p + 1.45 deg (flight manual), 2 deg up with weight on the wheels
    const sp = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]), p = 101325 * Math.pow(Math.max(0.15, 1 - 2.25577e-5 * fm.pos[1]), 5.2559), rho = 1.225 * Math.pow(Math.max(0.15, 1 - 2.25577e-5 * fm.pos[1]), 4.2559), a = s.fcs?.alpha ?? 0;
    v[`${S}flap-pos-norm`] = ac.ease('lef', s.onGround ? -2 : clamp(1.38 * a - (9.05 * 0.5 * rho * sp * sp) / p + 1.45, -2, 25), 35);
    v[`${G}[7]`] = s.onGround ? clamp((fm._steer || 0) / 0.5585, -1, 1) : 0; // nose wheel, 32 deg
    v['engines/engine/n1'] = v['sim/multiplay/generic/short[5]'] = (s.n2 || 0) * 0.5; void dt;
    // the wings bend up a little under load
    const w = clamp(((s.fcs?.nzF ?? 1) - 1) * 0.012, -0.03, 0.09) * (s.onGround ? 0 : 1); v[`${W}tip`] = w; v[`${W}outer`] = w * 0.66; v[`${W}middle`] = w * 0.4; v[`${W}inner`] = w * 0.12;
  },
  nozzles: [{ pos: [0, 0.015, 5.05], r: 0.46 }],
  nav: [[-4.55, 0.02, 1.62], [4.55, 0.02, 1.62], [0, 1.145, 5.52]], strobes: [[0, 3.19, 5.25]], strobeColor: 0xffffff, land: [0, -1.05, -3.2], noseZ: -7.66,
  vapor: { x: 0.75, y: 0.3, z: -3.2, dx: 0.14, dz: 0.5 }, tips: [4.75, 0.02, 2.4],
  glass: /_glass$/, tintOut: [0.72, 0.66, 0.5], tintIn: [0.965, 0.95, 0.9], pilot: /^Pilot_ext\|/, // (gold film in the canopy)
  // 2 heat seeking and 4 radar guided missiles, 6 bombs under the inner pylons (middle ones first; racks and pylons only together with them), 510 rounds for the gun in the left strake
  stores: { ir: [/^Station3_AIM-9X\|/, /^Station7_AIM-9X\|/], rdr: [/^Station1_AIM-120B\|/, /^Station9_AIM-120B\|/, /^Station2_AIM-120B\|/, /^Station8_AIM-120B\|/], bomb: [['4', 'center'], ['6', 'center'], ['4', 'left'], ['6', 'right'], ['4', 'right'], ['6', 'left']].map(([n, side]) => bombs(n, side)), rack: [/^Station[46]_MK82\||\|[LR]WStation1$/] },
  gun: [-0.62, 0.42, -2.9], gunRounds: 510,
  paint(m, name, rig, obj) {
    if (name === 'col' && m.transparent && m.color.r > 0.9 && m.color.b < 0.4) return null; // (second, yellow layer of the canopy: see tintOut)
    if (/^f16trans/.test(name)) { const k = (this.signs ||= new THREE.MeshStandardMaterial({ name: 'f16_logo', map: m.map, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); return k; }
    if (/^f16/.test(name)) { const bare = m.color.r > 0.99, k = `${m.side === THREE.DoubleSide ? 'd' : 's'}${m.color.getHexString()}`, M = (this.skinMats ||= {}); return (M[k] ||= new THREE.MeshStandardMaterial({ name: bare ? 'f16_paint' : 'f16_parts', map: m.map, color: m.color, side: m.side, alphaTest: 0.5, roughness: bare ? 0.55 : 0.6, metalness: 0.08 })); }
    if (/^nozzle/.test(name)) { if (/InNozzle/.test(obj)) return (this.pipe ||= new THREE.MeshStandardMaterial({ name: 'f16_pipe', map: m.map, color: 0x6a6460, side: m.side, roughness: 0.85, metalness: 0.1 })); m.roughness = 0.42; m.metalness = 0.75; return m; }
    m.roughness = 0.6; m.metalness = 0.08; return m;
  },
};

export class F16Aircraft extends FighterAircraft {
  constructor(o) { super(o, { ...F16, pit: o.nopit ? null : (ac, prog) => import('./f16cockpit.js').then((M) => new M.F16Cockpit({ fm: ac.fm, body: ac.body, eye: ac.eye, world: ac.world, cg: F16.cg }).load(ac.renderer, prog)) }); }
}
