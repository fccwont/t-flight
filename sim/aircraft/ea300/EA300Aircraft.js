// Extra 300L for the civil page: exterior assets/models/ea300.glb and cabin assets/models/ea300_pit.glb, from EXTRA-EA300 for
// FlightGear by Patrizio Melis (GPL-2.0) by tools/gltf/pack_ea300.mjs and pack_ea300pit.mjs. sr22/fgSingle.js builds it; own
// here: property feed (surfaces, steerable tail wheel, sprung main legs, canopy), lamps, display smoke. The pilot flies from
// the rear seat; his figure is drawn from outside only.
import * as THREE from 'three';
import { FGSingleAircraft, DEG, clamp, smooth } from '../sr22/fgSingle.js';
import { PT } from '../particles.js';

export const EA300CREDITS = '3D model (GPL-2.0): Extra 300L, modified from EXTRA-EA300 for FlightGear by Patrizio Melis (github.com/cobe571/EXTRA-EA300)';
const LEG = 0.72, PARKED = 0.047; // wheel to leg root (m); leg travel of the modelled, parked pose

// paintLook.js turns small grey texels inside light paint into cabin windows: nothing of the kind on this aircraft. Its hooks
// are set after ours, so they are wrapped when read. The silver is a metallic paint, red and navy are plain.
function silverPaint(m) {
  let hook = m.onBeforeCompile, key = m.customProgramCacheKey;
  Object.defineProperty(m, 'onBeforeCompile', { configurable: true, enumerable: true, set: (f) => (hook = f), get: () => { const f = hook; return function (sh, r) {
    f?.call(this, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('step(2.5, nb)', '0.0').replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      { float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        metalnessFactor = mix(metalnessFactor, 0.55, (1.0 - smoothstep(0.05, 0.16, mx - mn)) * smoothstep(0.24, 0.42, mx)); }`);
  }; } });
  Object.defineProperty(m, 'customProgramCacheKey', { configurable: true, enumerable: true, set: (f) => (key = f), get: () => { const f = key; return function () { return (f?.call(this) || '').replace(/\|silver/g, '') + '|silver'; }; } });
}

const CFG = {
  url: new URL('../../../assets/models/ea300.glb', import.meta.url).href, name: 'Extra 300L', glassRe: /Canopy-Glass\.OUT\.00[0-2]|Fuselage-Glass|Visor/, glassOut: 0.2, glassColor: 0x10161a,
  prop: { 'Prop0.000': 'blades', 'Prop0.001': 'blades', 'Prop0.002': 'blades', 'Spinner.000': 'hub', 'Spinner.001': 'hub', 'Spinner.002': 'hub', 'Spinner.003': 'hub', 'Spinner.004': 'hub' },
  wheels: { 'Wheel-B.000': 0, 'Wheel-B.001': 0, 'Wheel-B.002': 0, 'Wheel-B.003': 0, 'Wheel-B.004': 0, 'Wheel-L.000': 1, 'Wheel-L.001': 1, 'Wheel-R.000': 2, 'Wheel-R.001': 2 },
  lamps: {
    navL: [[0.02, -4.02, -0.18], 0xff2010, 0.28], navR: [[0.02, 4.02, -0.18], 0x20ff40, 0.28], tail: [[2.08, 0, -0.5], 0xffffff, 0.22],
    strobeL: [[0.06, -4.03, -0.18], 0xffffff, 0.9], strobeR: [[0.06, 4.03, -0.18], 0xffffff, 0.9], strobeT: [[4.6, 0, 1.28], 0xff2818, 0.6],
  },
  spots: { land: [[-1.6, 0, -0.5], 13, 4, 400], taxi: [[-1.6, 0, -0.5], 26, 9, 140] }, // not fitted: never lit
  exhaust: [-0.55, 0, -0.72], doorName: 'Kanopi',
  look: (m, n) => {
    if (n === 'ea300paint') { Object.assign(m, { side: THREE.FrontSide, shadowSide: THREE.DoubleSide, roughness: 0.3, metalness: 0, envMapIntensity: 0.9 }); silverPaint(m); return true; }
    if (/pilot/i.test(n)) { Object.assign(m, { side: THREE.DoubleSide, roughness: 0.8, metalness: 0, envMapIntensity: 0.6 }); return true; }
    return false;
  },
};

export class EA300Aircraft extends FGSingleAircraft {
  constructor(o = {}) {
    super(o, CFG);
    this.viewPitch = -16 * DEG;
    this.seats = [{ name: 'Arka koltuk (pilot)', eye: this.eye.clone() }, { name: 'Ön koltuk', eye: this.F(0.9, 0, 0.47) }];
  }

  async _makeCockpit() { const { EA300Cockpit } = await import('./ea300Cockpit.js'); return new EA300Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world }); }

  _buildLights() { super._buildLights(); this.landingLight.visible = this.taxiLight.visible = false; }

  _animate(dt, fm, r) {
    super._animate(dt, fm, r);
    for (const o of this._crew ||= this.objs.filter((q) => /^Pilot/.test(q.name))) if (this.inside) o.bone.matrix.makeScale(0, 0, 0);
  }

  // the blades are white in front and black behind: from ahead the turning propeller is a pale veil, from the seat a dark one
  _evenDisc(fm, n) {
    super._evenDisc(fm, n); const d = this.seatDisc; if (!d) return;
    if (!this.paleDisc) {
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), q = g.createRadialGradient(128, 128, 0, 128, 128, 127);
      for (const [t, a] of [[0, 0.34], [0.22, 0.24], [0.6, 0.14], [0.9, 0.1], [0.97, 0.08], [1, 0]]) q.addColorStop(t, `rgba(226,227,228,${a})`); g.fillStyle = q; g.fillRect(0, 0, 256, 256);
      const t = new THREE.CanvasTexture(c), m = d.material.clone(); t.colorSpace = THREE.SRGBColorSpace; Object.assign(m, { map: t, side: THREE.BackSide }); d.material.side = THREE.FrontSide;
      this.paleDisc = new THREE.Mesh(d.geometry, m); d.add(this.paleDisc);
    }
    this.paleDisc.material.opacity = d.material.opacity;
  }

  canopyPos() { return smooth(0, 1, this.door || 0); }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {}), g = fm?.gearState || [], s = fm?.surf || {}, ail = clamp(s.aileron || 0, -1, 1);
    P['surface-positions/left-aileron-pos-norm'] = ail; P['surface-positions/right-aileron-pos-norm'] = -ail;
    P['surface-positions/elevator-pos-norm'] = -clamp(s.elevator || 0, -1, 1); P['surface-positions/rudder-pos-norm'] = clamp(s.rudder || 0, -1, 1);
    for (const [k, i, d] of [['ea300/legL', 1, 1], ['ea300/legR', 2, -1]]) { const t = Math.atan(((g[i]?.contact ? g[i].compression || 0 : 0) - PARKED) / LEG) / DEG; this[k] = dt ? (this[k] ?? t) + (t - (this[k] ?? t)) * Math.min(1, dt * 30) : t; P[k] = this[k] * d; }
    P['ea300/steer'] = clamp((fm?._steer || 0) / DEG, -60, 60);
    P['ea300/canopy'] = this.canopyPos();
    if (this.sys) this.sys.canopyOpen = !!this.doorCmd;
    return P;
  }

  _updateLights(r) {
    const l = this.sys?.state?.lights, on = this.sys?.cb?.('navStrobe') !== false; if (!l) return super._updateLights(r);
    const { nav, strobe } = l; l.nav = nav && on; l.strobe = strobe && on; super._updateLights(r); l.nav = nav; l.strobe = strobe;
  }

  update(dt, r) {
    super.update(dt, r);
    if (dt > 0) this._smoke(dt);
  }

  // display smoke: paraffin oil in the exhaust. A dense thin stream at the exhaust that hands over to puffs which widen and hang
  // in the air; both are laid along the path flown since the last frame, so the trail has no gaps at low frame rates
  _smoke(dt) {
    const fm = this.fm, P = this.fx?.particles; if (!P || !fm) return;
    const e = CFG.exhaust, q = this._sq || (this._sq = this.F(...e)), p = (this._sp ||= new THREE.Vector3()).copy(q).applyQuaternion(this.root.quaternion).add(this.root.position), last = this._sl;
    if (this.sys?.state?.smoke?.on && last && last.distanceTo(p) < 40) {
      const v = fm.vel, L = last.distanceTo(p), Q = this.Q, r = (this._sr ||= [0, 0]), j = (k) => (Math.random() - 0.5) * k, c = () => 0.93 + Math.random() * 0.07;
      const lay = (n, step, put) => { r[n] += L; while (r[n] > step) { r[n] -= step; const t = 1 - r[n] / Math.max(L, 1e-3); put(last.x + (p.x - last.x) * t, last.y + (p.y - last.y) * t, last.z + (p.z - last.z) * t, c()); } };
      lay(0, Q.low ? 1.2 : 0.55, (x, y, z, w) => P.emit(PT.SMOKE, x, y, z, v[0] * 0.05 + j(0.6), v[1] * 0.05 + j(0.6), v[2] * 0.05 + j(0.6), 0.75, 0.22, 1.3, w, w, w, 0.85, 1.6, 0));
      lay(1, Q.low ? 2.6 : Q.hi ? 1 : 1.35, (x, y, z, w) => P.emit(PT.SMOKE, x, y, z, v[0] * 0.05 + j(1.1), v[1] * 0.05 + j(1.1), v[2] * 0.05 + j(1.1), 8 + Math.random() * 4, 0.35, 3.4 + Math.random() * 1.4, w, w, w, 0.62, 1.4, 0));
    } else this._sr = null;
    (this._sl ||= new THREE.Vector3()).copy(p);
  }
}
