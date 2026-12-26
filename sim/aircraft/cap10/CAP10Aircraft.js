// Mudry / Apex CAP 10 C for the civil page: exterior assets/models/cap10.glb + cabin assets/models/cap10_pit.glb, both from the
// FlightGear Cap10C (Flavien Blanc, Clement de l'Hamaide, Christian Thiriot "PATTEN" and the PAF team, GPL-2.0-or-later) by
// tools/gltf/pack_cap10.mjs. sr22/fgSingle.js builds it; own here: property feed (cantilever oleo legs, steerable tail wheel,
// surfaces, sliding canopy), lamps, aerobatic smoke. Paint: F-GYIT, CAP 10 C no. 312.
import * as THREE from 'three';
import { FGSingleAircraft, DEG, clamp, smooth } from '../sr22/fgSingle.js';
import { PT } from '../particles.js';

export const CAP10CREDITS = "3D model (GPL-2.0-or-later): CAP 10 C, modified from the FlightGear Cap10C by Flavien Blanc, Clément de l'Hamaide, Christian Thiriot (PATTEN) and the PAF team";
const CANOPY = 1; // share of the slide travel (0.78 m in the records)

// paintLook.js turns small grey texels inside white paint into cabin windows: nothing of the kind on this aircraft. Its hooks
// are set after ours, so they are wrapped when read.
function noWindows(m) {
  let hook = m.onBeforeCompile, key = m.customProgramCacheKey;
  Object.defineProperty(m, 'onBeforeCompile', { configurable: true, enumerable: true, set: (f) => (hook = f), get: () => { const f = hook; return function (sh, r) { f?.call(this, sh, r); sh.fragmentShader = sh.fragmentShader.replace('step(2.5, nb)', '0.0'); }; } });
  Object.defineProperty(m, 'customProgramCacheKey', { configurable: true, enumerable: true, set: (f) => (key = f), get: () => { const f = key; return function () { return (f?.call(this) || '').replace(/\|nowin/g, '') + '|nowin'; }; } });
}

const CFG = {
  url: new URL('../../../assets/models/cap10.glb', import.meta.url).href, name: 'CAP 10', glassRe: /(^|\|)(vitre|verriere)\b/i, glassOut: 0.2, glassColor: 0x1a2226,
  prop: { helice: 'blades', cone: 'hub' }, wheels: { roueA: 0, roueg: 1, roued: 2 },
  lamps: {
    navL: [[-0.064, -4.03, -0.105], 0xff2010, 0.3], navR: [[-0.064, 4.03, -0.105], 0x20ff40, 0.3], tail: [[4.79, 0, 0.32], 0xffffff, 0.22],
    strobeL: [[-0.02, -4.035, -0.105], 0xffffff, 0.9], strobeR: [[-0.02, 4.035, -0.105], 0xffffff, 0.9], strobeT: [[3.748, 0, 1.145], 0xffffff, 0.7], land: [[-1.7, 0, -0.305], 0xfff1d8, 0.4],
  },
  spots: { land: [[-1.8, 0, -0.32], 14, 15, 500], taxi: [[-1.8, 0, -0.32], 26, 18, 140] },
  exhaust: [-1.1, 0.16, -0.5], doorName: 'Kanopi',
  look: (m, n) => { if (!/^(texture|hoopstay)$/.test(n)) return false; m.side = THREE.FrontSide; Object.assign(m, { roughness: 0.24, metalness: 0, envMapIntensity: 0.9 }); noWindows(m); return true; }, // polished two-pack paint
};

export class CAP10Aircraft extends FGSingleAircraft {
  constructor(o = {}) {
    super(o, CFG);
    this.viewPitch = -13 * DEG;
    const e = this.eye;
    this.seats = [{ name: 'Sol koltuk (pilot)', eye: e.clone() }, { name: 'Sağ koltuk', eye: new THREE.Vector3(-e.x, e.y, e.z) }];
  }

  async _makeCockpit() { const { CAP10Cockpit } = await import('./cap10Cockpit.js'); return new CAP10Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world }); }

  // the windscreen hoop has a finer lining in the cabin file: its angular outer piece only shows from outside
  _prepare(src) { super._prepare(src); src.traverse((o) => { if (o.isMesh && /hoopstay/.test(o.name)) { o.material = o.material.clone(); o.material.name = 'hoopstay'; } }); }
  setInterior(inside) { super.setInterior(inside); if (!this.stay) { this.stay = []; this.root.traverse((o) => { if (o.isMesh && o.material.name === 'hoopstay') this.stay.push(o); }); } for (const o of this.stay) o.visible = !inside; }

  canopyPos() { return smooth(0, 1, this.door || 0) * CANOPY; }

  _animate(dt, fm, r) { super._animate(dt, fm, r); if (this.seatDisc) this.seatDisc.visible = this.propRpm > 650; this._smoke(dt, fm, r); }

  _props(dt, fm, r) {
    const P = this._P || (this._P = {}), gs = fm?.gearState || [], s = fm?.surf || {}, leg = (i) => clamp(gs[i]?.contact ? gs[i].compression || 0 : 0, 0, 0.22);
    P['gear/gear/compression-norm'] = P['gear/gear[0]/compression-norm'] = leg(1) / 0.187; P['gear/gear[1]/compression-norm'] = leg(2) / 0.187; P['cap10/oleoT'] = Math.min(0.07, leg(0));
    P['cap10/steer'] = clamp((fm?._steer || 0) / DEG, -45, 45);
    // travel: elevator 25, rudder 18 (records) -> 25 / 25 deg, ailerons 25 up / 15 down, flaps 40
    const a = clamp(s.aileron || 0, -1, 1), el = clamp(s.elevator || 0, -1, 1), ail = (v) => (v > 0 ? v * 1.67 : v);
    P['surface-positions/left-aileron-pos-norm'] = -ail(-a); P['surface-positions/right-aileron-pos-norm'] = -ail(a);
    P['surface-positions/elevator-pos-norm'] = -el; P['surface-positions/rudder-pos-norm'] = clamp(s.rudder || 0, -1, 1) * 1.35;
    P['surface-positions/flap-pos-norm'] = clamp(fm?.flap || 0, 0, 1);
    P['cap10/canopy'] = this.canopyPos(); if (this.sys) this.sys.canopyOpen = !!this.doorCmd;
    return P;
  }

  _updateLights(r) {
    const l = this.sys?.state?.lights, cb = (n) => this.sys.cb?.(n) !== false; if (!l) return super._updateLights(r);
    const { nav, landing, strobe } = l; l.nav = nav && cb('nav'); l.landing = landing && cb('landing'); l.strobe = strobe && cb('strobe'); super._updateLights(r); Object.assign(l, { nav, landing, strobe });
    this.landingLight.intensity *= this.inside ? 0.7 : 0.1; this.taxiLight.intensity = 0; // the lamp sits low under the nose: its near spot would flood an outside picture
  }

  // smoke system: oil in the exhaust. Puffs of the shared particle system along the path flown since the last frame
  _smoke(dt, fm, r) {
    const P = this.fx?.particles; if (!P || !fm || !(dt > 0)) return;
    const p = (this._sp ||= new THREE.Vector3()).copy(this._sq ||= this.F(-1.05, 0.16, -0.56)).applyQuaternion(this.root.quaternion).add(this.root.position), last = this._sl;
    if (r?.smoke && last && last.distanceTo(p) < 40) {
      const v = fm.vel, L = last.distanceTo(p), step = this.Q?.low ? 3.2 : this.Q?.hi ? 1.3 : 1.9, j = () => (Math.random() - 0.5) * 1.2; this._sr = (this._sr || 0) + L;
      while (this._sr > step) {
        this._sr -= step; const t = 1 - this._sr / Math.max(L, 1e-3), c = 0.93 + Math.random() * 0.07, life = 9 + Math.random() * 4;
        P.emit(PT.SMOKE, last.x + (p.x - last.x) * t, last.y + (p.y - last.y) * t, last.z + (p.z - last.z) * t, v[0] * 0.04 + j(), v[1] * 0.04 + j(), v[2] * 0.04 + j(), life, -1.2, 3.2 + Math.random() * 1.4, c, c, c, 0.6, 1.4, 0, -1e6, 1);
        P.A.p0.array[((P.head + P.cap - 1) % P.cap) * 4 + 3] -= life * 0.065; // past its fade-in: the trail begins at the exhaust
      }
    } else this._sr = 0;
    (this._sl ||= new THREE.Vector3()).copy(p);
  }
}
