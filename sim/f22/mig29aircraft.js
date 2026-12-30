// MiG-29 (9-12): outside model and cockpit from the FlightGear MiG-29_9-12 (GPL-3.0) on the common fighter base (fighter.js).
// Own parts: brake chute on the speed brake lever once the wheels are on the ground, intake doors, lamps on the gear.
import * as THREE from 'three';
import { FighterAircraft } from './fighter.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), CS = 'mig29/systems/CS';
export const MIG29CREDITS = 'MiG-29 (9-12), dış model ve kokpit (GPL-3.0, T-Flight için değiştirildi): FlightGear MiG-29 9-12 — Sergey "Mercenary_Mercury" Salov (kokpit, sistemler), Enrique Laso Leon (dış model), Oleg Ard (boyalar), FGUK ekibi, Frequent-F1yer ve katılımcılar, https://github.com/ShFsn/MiG-29_9-12 (AÇS-1 saat yeniden yapıldı)';

// ---- brake chute (17 m2) on the speed brake lever: opens only on the ground with the gear down; in the air with the gear down the lever does
// nothing (the plates stay shut), as in the real aircraft
const CHUTE = { at: [0, -0.2, 6.4], cda: 8.3, vMax: 95, vMin: 9 }; // (m2 on top of the 1.1 m2 that the flight model adds for the lever)
function chutePhysics(fm) {
  const K = (fm.chute = { x: 0, out: false }), step = fm.step.bind(fm), FS = window.FS;
  fm.step = (h, env) => {
    const c = fm.controls, down = (fm.gearPos ?? c.gear ?? 1) > 0.5; if (down && !fm.onGround && c.speedbrake > 0 && !K.out) c.speedbrake = 0;
    if (K.x < 0.02) return step(h, env); const v = fm.vel, V = Math.hypot(v[0], v[1], v[2]); if (V < 1) return step(h, env);
    const k = -0.5 * FS.airDensity(fm.pos[1]) * V * CHUTE.cda * K.x, old = fm.ext; fm.ext = [...(old || []), { f: [v[0] * k, v[1] * k, v[2] * k], p: [0, -0.05, CHUTE.at[2] - 1.45] }]; step(h, env); fm.ext = old;
  };
}

export const MIG29 = {
  id: 'mig29', name: 'MiG-29', url: 'assets/models/mig29.glb', cg: [0, -0.15, 1.45],
  surf: { stabL: [`${CS}/Stabilator/left-pos-norm`, /\|StabL$/], stabR: [`${CS}/Stabilator/right-pos-norm`, /\|StabR$/], ailL: ['surface-positions/left-aileron-pos-norm', /\|AileronL$/], ailR: ['surface-positions/right-aileron-pos-norm', /\|AileronR$/], rudder: ['surface-positions/rudder-pos-norm', /\|RudderL$/] },
  // stabilators -35 (nose up) .. +15 deg with up to 10 deg of difference, ailerons 20 deg either way of their 5 deg up, rudders 25 deg
  law(set, sf) { const e = sf.elevator, p = -(e > 0 ? e * 32 : e * 15), d = sf.aileron * 7; set('stabL', p + d); set('stabR', p - d); set('ailL', sf.aileron * 20); set('ailR', -sf.aileron * 20); set('rudder', sf.rudder * 25); },
  gear: [{ wheel: /\|Nose_wheel_L$/ }, { wheel: /\|Main_wheel_L$/ }, { wheel: /\|Main_wheel_R$/ }], nwsDeg: 31,
  nozzleProp: ['engines/engine/nozzle-pos-norm', 'engines/engine[1]/nozzle-pos-norm'],
  fixed: { 'position/altitude-agl-ft': 0, [`${CS}/Parachute/pos-norm`]: 1, 'mig29/o/sv1': 0 },
  props: ['controls/engines/engine/throttle', `${CS}/LERX/pos-norm`, `${CS}/Canopy/pos-norm`, `${CS}/Inlet/left-pos-norm`, `${CS}/Inlet/right-pos-norm`, 'orientation/alpha-deg', 'fdm/jsbsim/fcs/steer-pos-deg', 'fdm/jsbsim/fcs/parachute_reef_pos_norm'],
  values(v, s, fm, dt, ac) {
    const a = s.fcs?.alpha ?? 0, sp = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]), run = s.n2 > 55;
    v['fdm/jsbsim/fcs/steer-pos-deg'] = v['controls/flight/NWS'] * 31; v['orientation/alpha-deg'] = s.onGround ? 0 : clamp(a, -10, 30);
    v[`${CS}/Canopy/pos-norm`] = s.canopy || 0;
    // leading edge flaps: with the gear, and by themselves above 8.7 deg of angle of attack
    v[`${CS}/LERX/pos-norm`] = ac.ease('le', s.gearPos > 0.5 || (a > 8.7 && !s.onGround) ? 1 : 0, 1.4);
    // on the ground doors keep the main intakes shut and the engines breathe through the louvres above, up to 200 km/h
    v[`${CS}/Inlet/left-pos-norm`] = v[`${CS}/Inlet/right-pos-norm`] = ac.ease('inlet', s.onGround && run && sp < 55 ? 1.439 : 0, 0.9);
    if (s.gearPos > 0.5) v['surface-positions/speedbrake-pos-norm'] = 0; // (the plates stay in with the gear down)
    v['controls/engines/engine/throttle'] = s.throttle ?? 0; ac._chute(dt, s, sp); v['fdm/jsbsim/fcs/parachute_reef_pos_norm'] = ac.chuteCover || 0; ac._lamps(s);
  },
  nozzles: [{ pos: [-0.843, -0.405, 7.1], r: 0.42, deep: 1.0, disc: 0.95 }, { pos: [0.843, -0.405, 7.1], r: 0.42, deep: 1.0, disc: 0.95 }],
  nav: [[-5.76, -0.26, 4.3], [5.76, -0.26, 4.3], [-1.81, 2.16, 7.34]], strobes: [], land: [-0.1, -0.54, -1.95], noseZ: -8.92,
  vapor: { x: 1.0, y: 0.4, z: -2.6, dx: 0.33, dz: 0.62 }, tips: [5.7, -0.2, 4.9],
  glass: /_glass$/, tintOut: [0.62, 0.67, 0.66], pilot: /^Pilot\|/, pitDist: 18,
  stores: { ir: [/^R-73_5\|/, /^R-73_6\|/, /^R-73_3\|/, /^R-73_4\|/], rdr: [/^R-27R_L\|/, /^R-27R_R\|/], chute: [/^Drag_Parachute\|/] }, gun: [-0.68, 0.1, -4.2], gunRounds: 150,
  paint(m, name) {
    const S = (this.skinMats ||= {}), side = m.side, mk = (k, o) => (S[k + side] ||= new THREE.MeshStandardMaterial({ name: k, map: m.map, side, ...o }));
    if (name === 'MiG-29_1') return mk('mig29_1', { roughness: 0.5, metalness: 0.1 }); if (name === 'MiG-29_2') return mk('mig29_2', { roughness: 0.5, metalness: 0.1 });
    if (name === 'MiG-29_2_noz') return mk('mig29_noz', { roughness: 0.42, metalness: 0.7 });
    if (name === 'Insignia') return mk('mig29_i', { roughness: 0.5, metalness: 0.05, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    return m;
  },
};

// a lamp seen from outside: small bright middle in a wide faint halo
let halo; const haloTex = () => {
  if (halo) return halo; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), k = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [t, a] of [[0, 1], [0.09, 0.95], [0.15, 0.24], [0.27, 0.045], [0.5, 0.008], [1, 0]]) k.addColorStop(t, `rgba(255,255,255,${a})`); g.fillStyle = k; g.fillRect(0, 0, 64, 64); return (halo = new THREE.CanvasTexture(c));
};

export class MIG29Aircraft extends FighterAircraft {
  constructor(o) { super(o, { ...MIG29, pit: o.nopit ? null : (ac, prog) => import('./mig29cockpit.js').then((M) => new M.MIG29Cockpit({ fm: ac.fm, body: ac.body, eye: ac.eye, world: ac.world, cg: MIG29.cg }).load(ac.renderer, prog)) }); }

  // chute: out of its box in half a second, swings a little, stays behind on the runway when it is released
  _chute(dt, s, sp) {
    const fm = this.fm; if (!fm.chute) chutePhysics(fm); const K = fm.chute, want = s.onGround && s.gearPos > 0.9 && (fm.controls.speedbrake || 0) > 0.05 && sp < CHUTE.vMax;
    if (want && !K.out && !this.chuteGone && sp > CHUTE.vMin) { K.out = true; K.t = 0; if (!this.chute) { const g = this.rig.copy(/^Drag_Parachute\|/, false), at = CHUTE.at; g.position.set(-at[0], -at[1], -at[2]); this.chute = new THREE.Group(); this.chute.add(g); g.traverse((o) => { if (o.isMesh) o.material.side = THREE.DoubleSide; }); } this.body.add(this.chute); this.chute.position.copy(this.at(CHUTE.at)); this.chute.visible = true; }
    if (!want) this.chuteGone = false; if (K.out && (!want || sp < CHUTE.vMin)) { K.out = false; this.chuteGone = want; this.scene.attach(this.chute); this.lay = { t: 0, y: this.chute.position.y }; }
    K.t = (K.t || 0) + dt; K.x = K.out ? clamp((K.t - 0.35) / 0.7, 0, 1) : 0; this.chuteCover = K.out ? 1 : Math.max(0, (this.chuteCover || 0) - dt * 0.4); if (!this.chute) return; const t = s.simTime;
    if (K.out) { const o = clamp(K.t / 1.0, 0, 1), full = 0.18 + 0.82 * K.x ** 0.7; this.chute.scale.set(full, full, 0.25 + 0.75 * clamp(o * 1.6, 0, 1)); this.chute.rotation.set(-0.03 + 0.025 * Math.sin(t * 5.1), 0.035 * Math.sin(t * 3.3) - clamp((s.fcs?.beta || 0) / 57.3, -0.2, 0.2), 0.05 * Math.sin(t * 2.1)); }
    else if (this.lay) { this.lay.t += dt; const k = clamp(this.lay.t / 1.6, 0, 1); this.chute.scale.set(1, 1 - 0.86 * k, 1 - 0.3 * k); this.chute.position.y = this.lay.y - 1.55 * k; if (this.lay.t > 40) { this.chute.visible = false; this.lay = null; } }
  }
  // the lamps themselves: landing lights on the main gear doors, taxi light on the nose leg
  _lamps(s) {
    if (!this.lampDots) this.lampDots = [[-0.1, -0.54, -1.9, 0.9], [-1.19, -1.16, 0.4, 1.25], [1.19, -1.16, 0.4, 1.25]].map(([x, y, z, k]) => { const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: 0xfff2dc, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); q.position.copy(this.at([x, y, z])); q.scale.setScalar(k); this.body.add(q); return q; });
    const on = !!s.landLight && s.gearPos > 0.9 && !this.inside; for (const q of this.lampDots) { q.visible = on; q.material.opacity = s.night ? 1 : 0.7; }
  }
  reset() { super.reset(); if (this.fm.chute) Object.assign(this.fm.chute, { x: 0, out: false }); if (this.chute) this.chute.visible = false; this.lay = null; this.chuteGone = false; this.chuteCover = 0; }
}
