// Grob G 115E Tutor T.1 for the civil page: exterior assets/models/g115.glb + cabin assets/models/g115_pit.glb, both from the
// FlightGear Grob-G115 (Emmanuel Baranger "helijah", panel and paint Jon Stockill, GPL-2.0-or-later) by tools/gltf/pack_g115.mjs.
// sr22/fgSingle.js builds it; own here: property feed (legs, steering, surfaces, sliding canopy), lamps. The RAF flies the Tutor
// from the right seat: flight instruments right, stick in the right hand, throttle in the left.
import * as THREE from 'three';
import { FGSingleAircraft, DEG, clamp, smooth } from '../sr22/fgSingle.js';

export const G115CREDITS = '3D model (GPL-2.0-or-later): Grob G 115E Tutor, modified from the FlightGear Grob-G115 by Emmanuel Baranger (helijah) and Jon Stockill';
const REST = [0.071, 0.096, 0.096]; // leg travel of the modelled (parked) pose, m
export const CANOPY = 0.8; // slide travel, m

// paintLook.js turns small grey texels inside white paint into cabin windows; the baked shading of this paint must stay paint.
// Its hooks are set after ours, so they are wrapped when read.
function noWindows(m) {
  let hook = m.onBeforeCompile, key = m.customProgramCacheKey;
  Object.defineProperty(m, 'onBeforeCompile', { configurable: true, enumerable: true, set: (f) => (hook = f), get: () => { const f = hook; return function (sh, r) { f?.call(this, sh, r); sh.fragmentShader = sh.fragmentShader.replace('step(2.5, nb)', '0.0'); }; } });
  Object.defineProperty(m, 'customProgramCacheKey', { configurable: true, enumerable: true, set: (f) => (key = f), get: () => { const f = key; return function () { return (f?.call(this) || '').replace(/\|nowin/g, '') + '|nowin'; }; } });
}

const CFG = {
  url: new URL('../../../assets/models/g115.glb', import.meta.url).href, name: 'Grob Tutor', glassRe: /\|(vitres|verriere)\b|^(vitres|verriere)\b/i, glassOut: 0.28,
  prop: { helice: 'blades', bol: 'hub', propblur: 'blur', propdisc: 'disc' }, wheels: { roueA: 0, roueG: 1, roueD: 2 },
  lamps: {
    navL: [[-1.45, -5.0, -0.27], 0xff2010, 0.3], navR: [[-1.45, 5.0, -0.27], 0x20ff40, 0.3], tail: [[3.95, 0, 0.3], 0xffffff, 0.24],
    strobeL: [[-1.2, -5.01, -0.27], 0xffffff, 0.9], strobeR: [[-1.2, 5.01, -0.27], 0xffffff, 0.9], beacon: [[3.5, 0, 1.44], 0xff2818, 0.7], land: [[-3.3, 0, -0.6], 0xfff1d8, 0.4],
  },
  spots: { land: [[-3.5, 0, -0.6], 13, 4, 500], taxi: [[-3.5, 0, -0.6], 26, 9, 140] },
  exhaust: [-2.7, 0.2, -0.85], doorName: 'Kanopi',
  look: (m, n) => { if (!/g115paint/.test(n) || /propblend|glass/.test(n)) return false; Object.assign(m, { roughness: 0.32, metalness: 0, envMapIntensity: 0.75 }); noWindows(m); return true; }, // gel coat; the sides stay as in the source: dark inner shells are one-sided
};

export class G115Aircraft extends FGSingleAircraft {
  constructor(o = {}) {
    super(o, CFG);
    this.viewPitch = -14 * DEG;
    const e = this.eye;
    this.seats = [{ name: 'Sağ koltuk (pilot)', eye: e.clone() }, { name: 'Sol koltuk', eye: new THREE.Vector3(-e.x, e.y, e.z) }];
  }

  async _makeCockpit() { const { G115Cockpit } = await import('./g115Cockpit.js'); return new G115Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world }); }

  _prepare(src) {
    // the source's painted blur sectors read as wedges: the plain even disc of fgSingle.js serves from idle on
    const drop = []; src.traverse((o) => { if (/^prop(blur|disc)$/.test(o.userData?.obj || '')) drop.push(o); }); for (const o of drop) o.removeFromParent();
    super._prepare(src);
    // the legs also hang below the parked pose in the air
    src.traverse((o) => { for (const a of o.userData?.fg || []) if (/oleo/.test(a.p || '') && a.interp) { const k = a.interp[1][1]; a.interp = [[-1.6, -1.6 * k], [1.6, 1.6 * k]]; } });
  }

  _animate(dt, fm, r) { super._animate(dt, fm, r); if (this.seatDisc) this.seatDisc.visible = this.propRpm > 650; }

  canopyPos() { return smooth(0, 1, this.door || 0) * CANOPY; }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {}), gs = fm?.gearState || [], s = fm?.surf || {};
    for (let i = 0; i < 3; i++) P[`g115/oleo${i}`] = clamp(((gs[i]?.contact ? gs[i].compression || 0 : 0) - REST[i]) / (i ? 0.05 : 0.15), -1.2, 1.6);
    P['g115/steer'] = clamp((fm?._steer || 0) / DEG, -45, 45) / -0.8;
    const ail = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1);
    P['surface-positions/left-aileron-pos-norm'] = ail * 1.2; P['surface-positions/right-aileron-pos-norm'] = -ail * 1.2;
    P['surface-positions/elevator-pos-norm'] = -el * (el > 0 ? 2.1 : 1.5); P['surface-positions/rudder-pos-norm'] = clamp(s.rudder || 0, -1, 1) * 1.4;
    P['surface-positions/flap-pos-norm'] = clamp(fm?.flap || 0, 0, 1) * 0.8; // 40 deg
    P['g115/canopy'] = this.canopyPos();  if (this.sys) this.sys.canopyOpen = !!this.doorCmd;
    return P;
  }

  // lamps behind a pulled breaker stay dark although their switch is on
  _updateLights(r) {
    const l = this.sys?.state?.lights, cb = (n) => this.sys.cb?.(n) !== false; if (!l) return super._updateLights(r);
    const { nav, landing } = l; l.nav = nav && cb('navLights'); l.landing = landing && cb('landLight'); super._updateLights(r); l.nav = nav; l.landing = landing; 
    const k = this.inside ? 0.7 : 0.1; this.landingLight.intensity *= k; this.taxiLight.intensity *= k; // the lamp sits low: the near spot on the ground would flood an outside picture
  }
}
