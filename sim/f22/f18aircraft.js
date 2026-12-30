// F/A-18C Hornet of the U.S. Navy's Blue Angels: outside model from the FlightGear F/A-18C of the FGUK group (GPL-2.0), legs and control
// surfaces with movements of their own (tools/gltf/jets/f18_gear.mjs), on the common fighter base (fighter.js).
import * as THREE from 'three';
import { FighterAircraft } from './fighter.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const F18CREDITS = 'F/A-18C Hornet, dış model (GPL-2.0, T-Flight için değiştirildi): FlightGear F/A-18C, FGUK — StuartC, Mathias Froehlich ve katılımcılar; Blue Angels boyası Gary Brown; pilot figürü FlightGear F-14 — Alexis Bory, Richard Harrison ve katılımcılar. Kokpit (CC BY-NC-SA 4.0, T-Flight için değiştirildi): OpenHornet © 2015-2023, https://www.OpenHornet.com';

export const F18 = {
  id: 'f18', name: 'F/A-18C Hornet', url: 'assets/models/f18.glb', cg: [0, 0.05, 1.55],
  surf: { stabL: ['f18/stab-l', /\|LeftStabilizer$/], stabR: ['f18/stab-r', /\|RightStabilizer$/], ailL: ['f18/ail-l', /\|LeftAileron$/], ailR: ['f18/ail-r', /\|RightAileron$/], rudL: ['f18/rud-l', /\|LeftRudder$/], rudR: ['f18/rud-r', /\|RightRudder$/] },
  // stabilators 24 up .. 10.5 deg down, against each other for roll; ailerons 25 deg, drooping with the flaps; both rudders turn inwards on the
  // runway with the flaps out (they press the tail down for the rotation)
  law(set, sf, s, fm, ac) {
    const flap = s.flap || 0, ds = sf.aileron * 8, droop = flap * 38, roll = sf.aileron * 25, toe = ac.ease('toe', s.onGround && flap > 0.5 && s.n2 > 25 ? 22 : 0, 30);
    set('stabL', clamp(-sf.elevator * 23, -24, 10.5) + ds); set('stabR', clamp(-sf.elevator * 23, -24, 10.5) - ds);
    set('ailL', clamp(droop + roll, -25, 45)); set('ailR', clamp(droop - roll, -25, 45)); set('rudL', clamp(sf.rudder * 30 + toe, -30, 30)); set('rudR', clamp(sf.rudder * 30 - toe, -30, 30));
  },
  gear: [{ wheel: /\|FrontWheels$/ }, { wheel: /\|LeftRearWheel$/ }, { wheel: /\|RightRearWheel$/ }], nwsDeg: 75, nwsSign: 1,
  fixed: { 'instrumentation/doors/wings/position-norm': 0 },
  props: ['surface-positions/slat-pos-norm', 'controls/gear/launchbar', 'sim/model/FuelHose-positions/FuelHose/position-norm'],
  values(v, s, fm, dt, ac) {
    // leading edge: 12 deg with the flaps, up to 34 deg with the angle of attack
    const al = s.onGround ? 0 : clamp((s.fcs?.alpha ?? 0) * 1.25, 0, 34); v['surface-positions/slat-pos-norm'] = ac.ease('lef', Math.max(al, (s.flap || 0) * 12) / 34, 0.6);
    v['controls/gear/launchbar'] = ac.ease('bar', s.cat && s.onGround ? 1 : 0, 0.8); v['sim/model/FuelHose-positions/FuelHose/position-norm'] = ac.ease('probe', s.probe ? 1 : 0, 0.3); void fm; void dt;
  },
  nozzles: [{ pos: [-0.52, 0.065, 7.36], r: 0.42 }, { pos: [0.52, 0.065, 7.36], r: 0.42 }],
  nav: [[-5.82, 0.03, 1.96], [5.82, 0.03, 1.96], [1.74, 2.36, 6.45]], strobes: [[-1.72, 2.26, 5.42], [1.72, 2.26, 5.42]], strobeColor: 0xff3020, land: [0, -0.75, -3.3], noseZ: -8.54,
  vapor: { x: 0.72, y: 0.72, z: -2.4, dx: 0.12, dz: 0.8 }, tips: [6.0, 0.06, 3.45],
  glass: /^canopy_glass/, tintOut: [0.74, 0.77, 0.76], pilot: /^pilot\|/, stores: {}, gun: [0, 0.42, -7.0],
  paint(m, name) {
    // the team polishes its aircraft: glossy paint
    if (/^(fuselage|wing-stab|rudder)/.test(name)) { m.roughness = 0.3; m.metalness = 0.04; return m; } m.roughness = 0.5; m.metalness = 0.12; return m;
  },
};

export class F18Aircraft extends FighterAircraft {
  constructor(o) { super(o, { ...F18, pit: o.nopit ? null : (ac, prog) => import('./f18cockpit.js').then((M) => new M.F18Cockpit({ fm: ac.fm, body: ac.body, eye: ac.eye, world: ac.world, cg: F18.cg }).load(ac.renderer, prog)) }); void THREE; }
}
