// Cirrus SR22 for the civil page: exterior assets/models/sr22.glb + cabin assets/models/sr22_pit.glb, both from the
// FlightGear Cirrus SR22 (Emmanuel Baranger "helijah", GPL-2.0-or-later) by tools/gltf/pack_sr22.mjs. fgSingle.js builds it;
// own here: property feed (legs, castering nose wheel, surfaces, doors), lamp positions, the CAPS canopy (shared with the SF50).
import * as THREE from 'three';
import { FGSingleAircraft, DEG, clamp, smooth } from './fgSingle.js';
import { SF50Aircraft } from '../sf50/SF50Aircraft.js';

export const SR22CREDITS = '3D model (GPL-2.0-or-later): Cirrus SR22, modified from the FlightGear Cirrus SR22 by Emmanuel Baranger (helijah)';
const REST = [0.082, 0.102, 0.102]; // leg travel of the modelled (parked) pose, m

const CFG = {
  url: new URL('../../../assets/models/sr22.glb', import.meta.url).href, name: 'Cirrus SR22', glassRe: /vitre/i, glassOut: 0.3, darkSkin: true,
  prop: { helice: 'blades', bol: 'hub', propblur: 'blur', propdisc: 'disc' }, wheels: { roueA: 0, roueG: 1, roueD: 2 },
  lamps: {
    navL: [[-1.05, -5.8, -0.17], 0xff2010, 0.35], navR: [[-1.05, 5.8, -0.17], 0x20ff40, 0.35], tailL: [[-0.6, -5.8, -0.15], 0xffffff, 0.28], tailR: [[-0.6, 5.8, -0.15], 0xffffff, 0.28],
    strobeL: [[-1.0, -5.86, -0.16], 0xffffff, 1.5], strobeR: [[-1.0, 5.86, -0.16], 0xffffff, 1.5], land: [[-3.5, 0, -0.42], 0xfff1d8, 0.55],
  },
  spots: { land: [[-3.6, 0, -0.45], 13, 4, 600], taxi: [[-3.6, 0, -0.45], 26, 8, 160] },
  exhaust: [-2.6, 0.2, -0.62], doorName: 'Kabin kapıları',
};

export class SR22Aircraft extends FGSingleAircraft {
  constructor(o = {}) {
    super(o, CFG);
    const e = this.eye; this.viewPitch = -12 * DEG;
    this.off = this.F(-0.2, 0, 0.45).sub(new THREE.Vector3(0, 2.2, 3.6)); // canopy bridle: SF50Aircraft adds its own attach point
    this.seats = [
      { name: 'Kaptan koltuğu', eye: e.clone() }, { name: 'Yardımcı pilot koltuğu', eye: new THREE.Vector3(-e.x, e.y, e.z) },
      { name: 'Arka sol koltuk', eye: this.F(-0.2, -0.33, 0.42) }, { name: 'Arka sağ koltuk', eye: this.F(-0.2, 0.33, 0.42) },
    ];
  }

  async _makeCockpit() { const { SR22Cockpit } = await import('./sr22Cockpit.js'); return new SR22Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world }); }

  _prepare(src) {
    super._prepare(src);
    // the legs also hang below the parked pose in the air
    src.traverse((o) => { for (const a of o.userData?.fg || []) if (/oleo/.test(a.p || '') && a.interp) { const k = a.interp[1][1]; a.interp = [[-1.6, -1.6 * k], [1.6, 1.6 * k]]; } });
  }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {}), gs = fm?.gearState || [], s = fm?.surf || {};
    for (let i = 0; i < 3; i++) P[`sr22/oleo${i}`] = clamp(((gs[i]?.contact ? gs[i].compression || 0 : 0) - REST[i]) / 0.082, -1.2, 1.5);
    P['sr22/steer'] = clamp((fm?._steer || 0) / DEG, -85, 85) / 0.4;
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1);
    P['surface-positions/left-aileron-pos-norm'] = ail; P['surface-positions/right-aileron-pos-norm'] = -ail;
    P['surface-positions/elevator-pos-norm'] = -el * (el > 0 ? 1.6 : 1); P['surface-positions/rudder-pos-norm'] = clamp(s.rudder || 0, -1, 1) * 1.33;
    P['surface-positions/flap-pos-norm'] = (clamp(fm?.flap || 0, 0, 1) * 32) / 40;
    P['sr22/doorL'] = P['sr22/doorR'] = smooth(0, 1, this.door); P['sr22/cargo'] = smooth(0.3, 1, this.door);
    return P;
  }

  update(dt, readouts) { super.update(dt, readouts); if (this.model) SF50Aircraft.prototype._updateCaps.call(this, dt); }
  resetDamage() { super.resetDamage(); if (this.caps) this.caps.visible = false; }
  dispose() {
    if (this.caps) { this.scene?.remove(this.caps); this.caps.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); }
    super.dispose();
  }
}
