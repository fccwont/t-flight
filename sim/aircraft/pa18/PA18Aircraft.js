// Piper PA-18-150 Super Cub for the civil page: exterior assets/models/pa18.glb and cabin assets/models/pa18_pit.glb, both from the
// J3Cub team's PA-18 for FlightGear (GPL) by tools/gltf/pack_pa18.mjs. sr22/fgSingle.js builds the exterior; own here: where the
// source's frame sits on the flight model's wheels, the property feed (bungee legs, steerable tail wheel, surfaces, clamshell
// door), lamps, propeller and the paint choice (LIVERIES.pa18: real aircraft only).
import * as THREE from 'three';
import { FGSingleAircraft, DEG, clamp, smooth } from '../sr22/fgSingle.js';
import { applyLivery, resolveLivery } from '../liveries.js';

export const PA18CREDITS = '3D model (GPL-3.0): Piper PA-18 Super Cub, modified from the FlightGear J3Cub / PA-18 by David Megginson, Jim Wilson, Don Lavelle, Erik Hofman, Anders Gidenstam, Gilberto Agostinho, Wayne Bragg and the c172p team; paint schemes by Brett Harrison (FlightGear Piper-PA-18, GPL-2.0-or-later)';
const HUB = [-1.44, 0, -0.5076], X = new THREE.Vector3(1, 0, 0);

const CFG = {
  url: new URL('../../../assets/models/pa18.glb', import.meta.url).href, name: 'Piper Super Cub', glassOut: 0.22, darkSkin: true,
  glassRe: /(^|\|)(screen|window_([lr]|rear_[lr])_0|window_top|landinglightcover_p18)(\||$)/,
  prop: { propeller_1_p18: 'prop', propeller_0_p18: 'hub' }, wheels: { tail_wheel: 0, tyre_l: 1, tyre_r: 2 },
  lamps: {
    navL: [[0.421, -5.312, 0.138], 0xff2010, 0.3], navR: [[0.432, 5.315, 0.145], 0x20ff40, 0.3], tail: [[3.305, 0, -0.79], 0xffffff, 0.24],
    strobeL: [[0.468, -5.335, 0.138], 0xffffff, 0.9], strobeR: [[0.479, 5.338, 0.145], 0xffffff, 0.9], beacon: [[4.86, 0, 0.91], 0xff2010, 0.5], land: [[-0.03, -3.64, 0.068], 0xfff1d8, 0.45],
  },
  spots: { land: [[-0.05, -3.69, 0.07], 13, 15, 500], taxi: [[-0.05, -3.57, 0.064], 26, 18, 140] },
  exhaust: [-0.8, 0.21, -1.02], doorName: 'Kabin kapısı',
  look: (m, n) => { if (n !== 'pa18paint') return false; m.side = THREE.DoubleSide; m.userData.noPaint = true; Object.assign(m, { roughness: 0.62, metalness: 0, envMapIntensity: 0.7 }); return true; }, // doped fabric: no clear coat from paintLook.js, it washed the cowling out to pale pink at a flat angle
};

export class PA18Aircraft extends FGSingleAircraft {
  constructor(o = {}) {
    super(o, CFG);
    this.paint = resolveLivery('pa18', o.livery)?.id || 'default';
    this.viewPitch = -13 * DEG;
    this.seats = [{ name: 'Ön koltuk (pilot)', eye: this.F(0.32, 0, -0.15) }, { name: 'Arka koltuk', eye: this.F(1.05, 0, -0.12) }];
    this.eye.copy(this.seats[0].eye);
  }

  // the source's frame has its origin near the wing's leading edge; on the wheels of the flight model it sits here
  place(o) { o.position.set(0, 0.475 - this.CGZ, -1.94 - this.CGX); o.rotation.set(-0.6 * DEG, 0, 0); return o; }
  F(x, y, z) { return new THREE.Vector3(y, z, x).applyAxisAngle(X, -0.6 * DEG).add(new THREE.Vector3(0, 0.475 - this.CGZ, -1.94 - this.CGX)); }

  async load(progress) {
    const r = await super.load(progress);
    if (this.paint !== 'default') await this.setLivery(this.paint); else this._tone();
    return r;
  }

  _build(gltf) { super._build(gltf); this.place(this.model); this.model.updateMatrixWorld(true); }

  async setLivery(id) {
    const m = new Set(); this.model.traverse((o) => { for (const q of [].concat(o.material || [])) m.add(q); });
    const e = await applyLivery([...m], 'pa18', id, this.renderer); this.paint = e?.id || 'default'; this._tone(); return e;
  }

  // sunlit fabric: the bare yellow would tone-map to cream at full texture brightness
  _tone() { this.model.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.name === 'pa18paint') m.color.setScalar(this.paint === 'default' ? 0.7 : 0.85); }); }

  async _makeCockpit() { const { PA18Cockpit } = await import('./pa18Cockpit.js'); return new PA18Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world }); }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {}), gs = fm?.gearState || [], s = fm?.surf || {}, leg = (i, z) => clamp((gs[i]?.contact ? gs[i].compression || 0 : 0) - z, -0.12, 0.2);
    // leg travel in metres against the pose of the model (its legs stand 5 cm more open than under the parked weight)
    P['pa18/oleo0'] = leg(0, 0.001); P['pa18/oleo1'] = leg(1, 0.053); P['pa18/oleo2'] = leg(2, 0.053);
    P['pa18/steer'] = -clamp((fm?._steer || 0) / DEG, -60, 60);
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1);
    P['surface-positions/left-aileron-pos-norm'] = ail; P['surface-positions/right-aileron-pos-norm'] = -ail;
    P['surface-positions/elevator-pos-norm'] = el > 0 ? (-el * 25) / 29 : (-el * 15) / 34; P['surface-positions/rudder-pos-norm'] = (clamp(s.rudder || 0, -1, 1) * 25) / 30;
    P['surface-positions/flap-pos-norm'] = (clamp(fm?.flap || 0, 0, 1) * 50) / 30;
    P['pa18/door'] = smooth(0, 1, this.door);
    return P;
  }

  // the model has no blur sectors: the blades turn until the even disc takes over
  _animate(dt, fm, r) {
    super._animate(dt, fm, r);
    const on = this.propRpm > (this.inside ? 700 : 900), blades = this.byName.get('propeller_1_p18');
    if (this.seatDisc) this.seatDisc.visible = on; if (on && blades) blades.bone.matrix.makeScale(0, 0, 0);
  }
  _evenDisc(fm, n) {
    if (!fm?.spec) return; const first = !this.seatDisc;
    super._evenDisc({ spec: { propHub: this.F(...HUB).toArray(), propDiameter: fm.spec.propDiameter } }, n);
    if (first && this.seatDisc) this.seatDisc.rotation.x = -0.6 * DEG;
  }
}
