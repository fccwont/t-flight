// F-15C Eagle: outside model and cockpit from the FlightGear F-15 (GPL-2.0-or-later) on the common fighter base (fighter.js).
import * as THREE from 'three';
import { FighterAircraft } from './fighter.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), G = 'sim/multiplay/generic/float';
export const F15CREDITS = 'F-15C Eagle, dış model ve kokpit (GPL-2.0 veya sonrası, T-Flight için değiştirildi): FlightGear F-15 — Richard Harrison, Enrique Laso ("Flying toaster"), Nikolai V. Chr., Joshua Davidson; boyalar Enrico Castaldi ve FlightGear katılımcıları, https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/F-15/; ACES II koltuk (GPL-3.0 veya sonrası): Grinnelli Designs F-22A, https://github.com/grinnellidesigns/f-22a; lövye (GPL-2.0): FlightGear F-16 — Nikolai V. Chr., https://github.com/NikolaiVChr/f16';

export const F15 = {
  id: 'f15', name: 'F-15C Eagle', url: 'assets/models/f15.glb', cg: [0, 0.15, 1.35],
  surf: { stabL: [`${G}[4]`, /\|StabilatorL$/], stabR: [`${G}[5]`, /\|StabilatorR$/], ailL: [`${G}[2]`, /\|AileronL$/], ailR: [`${G}[3]`, /\|AileronR$/], rudder: [`${G}[1]`, /\|rudder$/] },
  // CAS: differential tail with the ailerons, rudders follow roll at high angle of attack (fcs.js)
  law(set, sf, s) { const ds = sf.aileron * 6; set('stabL', -sf.elevator * 22 + ds); set('stabR', -sf.elevator * 22 - ds); set('ailL', sf.aileron * 20); set('ailR', -sf.aileron * 20); set('rudder', sf.rudder * 30); },
  gear: [{ wheel: /\|Nose wheel$/ }, { wheel: /\|Left Main wheel$/ }, { wheel: /\|Right Main wheel$/ }],
  nozzleProp: [`${G}[10]`, `${G}[11]`],
  fixed: { 'fdm/jsbsim/propulsion/cft': 0, 'sim/model/f15/refuel/position-norm': 0 },
  props: [`${G}[12]`, `${G}[13]`, 'surface-positions/wing-fold-pos-norm', 'engines/engine/n1', 'engines/engine[1]/n1', 'fdm/jsbsim/propulsion/inlet/l-ramp4-position-deg', 'fdm/jsbsim/propulsion/inlet/r-ramp4-position-deg'],
  values(v, s, fm) {
    // intakes droop with the angle of attack (4 deg up .. 11 deg down); wings bend a little under load
    const a = clamp(-4 + (s.fcs?.alpha ?? 0) * 0.9 + (s.onGround ? 4 : 0), -4, 11), r = this.ease; void r; v[`${G}[12]`] = v[`${G}[13]`] = a; v['surface-positions/wing-fold-pos-norm'] = clamp((s.fcs?.nzF ?? 1) * 0.022, -0.08, 0.2);
    v['engines/engine/n1'] = v['engines/engine[1]/n1'] = (s.n2 || 0) * 0.5; void fm;
  },
  nozzles: [{ pos: [-0.71, 0.07, 7.3], r: 0.5 }, { pos: [0.71, 0.07, 7.3], r: 0.5 }],
  nav: [[-6.16, 0.36, 3.8], [6.16, 0.36, 3.8], [-1.75, 3.4, 8.5]], strobes: [[-6.2, 0.4, 4.3], [6.2, 0.4, 4.3], [1.75, 3.45, 8.3]], strobeColor: 0xff3020, land: [0, -0.8, -3.75], noseZ: -9.79,
  vapor: { x: 1.3, y: 0.75, z: -1.9, dx: 0.42, dz: 0.62 }, tips: [6.28, 0.42, 5.3],
  glass: /_glass$/, tintOut: [0.62, 0.66, 0.66], pilot: /^LtCdrTricky\|/,
  stores: { ir: [/\|aim9-l1$/, /\|aim9-r2$/, /\|aim9-l2$/, /\|aim9-r1$/], rdr: [/\|aim-7-l4$/, /\|aim-7-r4$/, /\|aim-7-l3$/, /\|aim-7-r3$/] }, gun: [1.62, 0.55, -1.6],
  paint(m, name) {
    if (/^livery/.test(name)) { const S = (this.skinMats ||= {}), k = m.side === THREE.DoubleSide ? 'd' : 's'; if (!S[k]) { S[k] = new THREE.MeshStandardMaterial({ name: 'f15_paint', map: m.map, side: m.side, roughness: 0.52, metalness: 0.12 }); } return S[k]; }
    m.roughness = 0.6; m.metalness = 0.1; return m;
  },
};

export class F15Aircraft extends FighterAircraft {
  constructor(o) { super(o, { ...F15, pit: o.nopit ? null : (ac, prog) => import('./f15cockpit.js').then((M) => new M.F15Cockpit({ fm: ac.fm, body: ac.body, eye: ac.eye, world: ac.world, cg: F15.cg }).load(ac.renderer, prog)) }); }
}
