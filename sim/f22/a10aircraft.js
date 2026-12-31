// A-10A Thunderbolt II "Warthog": outside model and cockpit from the FlightGear A-10 (GPL-2.0) on the common fighter base (fighter.js).
import * as THREE from 'three';
import { FighterAircraft } from './fighter.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), S = 'surface-positions/', bombs = (n, side) => new RegExp(`^Station${n}_MK82_${side}\\|`);
export const A10CREDITS = 'A-10A Thunderbolt II, dış model, kokpit ve boyalar (GPL-2.0, T-Flight için değiştirildi): FlightGear A-10 — Lee Elliott, Alexis Bory, David Bastien, Pinto (l0k1), Rudolf, JMaverick16, Zorka, SammySkycrafts ve katılımcılar, https://github.com/l0k1/A-10';

export const A10 = {
  id: 'a10', name: 'A-10A Warthog', url: 'assets/models/a10.glb', cg: [0, 0.1, 7.55],
  surf: { elevL: [`${S}left-elevator-pos-norm`, /\|LElevator$/], elevR: [`${S}right-elevator-pos-norm`, /\|RElevator$/], ailL: [`${S}left-aileron-pos-norm`, /\|LUAileron$/], ailR: [`${S}right-aileron-pos-norm`, /\|RUAileron$/], rudder: [`${S}rudder-pos-norm`, /\|LRudder-L$/] },
  // elevators 30 up .. 10 deg down, ailerons 25 up .. 15 deg down, both rudders 25 deg
  law(set, sf) { const e = -sf.elevator * (sf.elevator > 0 ? 30 : 10), a = (x) => x * (x > 0 ? 15 : 25); set('elevL', e); set('elevR', e); set('ailL', a(sf.aileron)); set('ailR', a(-sf.aileron)); set('rudder', sf.rudder * 25); },
  gear: [{ wheel: /\|UC-NoseTyre$/ }, { wheel: /\|UC-LeftTyre$/ }, { wheel: /\|UC-RightTyre$/ }],
  props: [`${S}left-flap-pos-norm`, `${S}left-spoiler-pos-norm`, `${S}right-spoiler-pos-norm`, 'orientation/alpha-deg', 'sim/model/A-10/engines/engine/n1', 'sim/model/A-10/engines/engine[1]/n1'],
  values(v, s, fm, dt, ac) {
    // flaps 20 of 30 degrees; the ailerons split into air brakes; the inner slats come out by themselves at a high angle of attack
    v[`${S}left-flap-pos-norm`] = (s.flap || 0) * 0.67; v[`${S}left-spoiler-pos-norm`] = v[`${S}right-spoiler-pos-norm`] = s.sb || 0;
    v['orientation/alpha-deg'] = ac.ease('slat', !s.onGround && (s.fcs?.alpha ?? 0) > 9 ? 7 : 6, 4);
    v['sim/model/A-10/engines/engine/n1'] = v['sim/model/A-10/engines/engine[1]/n1'] = (s.n2 || 0) * 0.03; void fm; void dt;
  },
  // big fans without afterburner: nothing glows
  nozzles: [{ pos: [-1.465, 1.12, 12.7], r: 0.36 }, { pos: [1.465, 1.12, 12.7], r: 0.36 }], cold: true,
  nav: [[-8.92, 0.457, 8.64], [8.92, 0.457, 8.64], [0, 0.53, 16.1]], strobes: [[-8.93, 0.457, 8.7], [8.93, 0.457, 8.7], [0, 0.53, 16.12]], land: [0.31, -0.62, 2.9], noseZ: -0.2,
  vapor: { x: 2.4, y: 0.5, z: 7.2, dx: 0.7, dz: 0.12 }, tips: [8.9, 0.5, 9.4],
  glass: /col_glass|glass/i, tintOut: [0.7, 0.75, 0.75], pilot: /^pilot\|/,
  // 2 heat seeking missiles, 12 bombs (the middle ones of the racks first), 1174 rounds for the gun in the nose
  stores: { ir: [/^AIM-9-10-1\|/, /^AIM-9-10-0\|/], rdr: [], bomb: [['8', 'center'], ['2', 'center'], ['7', 'center'], ['3', 'center'], ['8', 'right'], ['2', 'left'], ['7', 'right'], ['3', 'left'], ['8', 'left'], ['2', 'right'], ['7', 'left'], ['3', 'right']].map(([n, side]) => bombs(n, side)) },
  gun: [-0.05, -0.29, -0.4], gunRounds: 1174,
  paint(m, name) {
    const K = /^A-10-000B/.test(name) ? 'detail' : /^A-10-000/.test(name) ? 'paint' : null; if (!K) { m.roughness = 0.62; m.metalness = 0.1; return m; }
    const M = (this.skinMats ||= {}), k = K + (m.side === THREE.DoubleSide ? 'd' : 's'); return (M[k] ||= new THREE.MeshStandardMaterial({ name: `a10_${K}`, map: m.map, side: m.side, roughness: 0.6, metalness: 0.08 }));
  },
};

export class A10Aircraft extends FighterAircraft {
  constructor(o) { super(o, { ...A10, pit: o.nopit ? null : (ac, prog) => import('./a10cockpit.js').then((M) => new M.A10Cockpit({ fm: ac.fm, body: ac.body, eye: ac.eye, world: ac.world, cg: A10.cg }).load(ac.renderer, prog)) }); void clamp; }
}
