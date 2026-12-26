// Lighting of the FlyByWire A380X deck: the source materials keep their own albedo / occlusion / roughness / metal maps; here
// come the day / night levels: integral lettering, annunciator lamps, flood lights (LIGHTING knobs of the pedestal), dome.
import * as THREE from 'three';
import { A380Look } from './a380Look.js';

// how bright the emissive map of a material gets with the integral lighting (1 = lettering)
const INTEG = { A380X_COCKPIT_DECAL_EMIS: 1, A380_COCKPIT_MIP_KNOBS_02_4k: 0.9, A380_COCKPIT_MIP_KNOB01_4k: 0.9, A380_COCKPIT_PEDESTAL_KNOBS01_4k: 0.9, A380_COCKPIT_PEDESTAL_KNOBS02_4k: 0.9, A380_COCKPIT_PEDESTAL02_4k: 0.9, A380_COCKPIT_OVHD_KNOBS_EMMIS_4k: 0.9, A380_COCKPIT_MIP03_4k: 0.6 };
const LAMP = /PUSHBUTTON_DECAL|LOVIS/;

export class A380XLook extends A380Look {
  constructor({ world, pit, cp }) { super({ world }); this.pit = pit; this.cp = cp; this.flood = {}; this.fill = 2; }

  // night flood: glareshield strips on the main panel, pedestal, overhead, dim dome (positions in the source frame)
  floodLights(group, at) {
    const spot = (key, p, t, ang, dist) => { const l = new THREE.SpotLight(0xffe6c8, 0, dist, ang, 0.9, 2); l.position.copy(at(...p)); l.target.position.copy(at(...t)); group.add(l, l.target); this.flood[key] = l; };
    spot('mainL', [0.46, 2.85, 32.55], [0.42, 2.67, 32.93], 1.05, 1.4); // (clear of the glareshield lip: no burnt arc on it)
    spot('mainR', [-0.46, 2.85, 32.55], [-0.42, 2.67, 32.93], 1.05, 1.4);
    spot('ped', [0, 3.42, 32.1], [0, 2.4, 32.3], 0.62, 1.9);
    spot('ovhd', [0, 3.0, 31.5], [0, 3.55, 32.05], 1.0, 1.6);
    const d = new THREE.PointLight(0xffe9cc, 0, 3.2, 2); d.position.copy(at(0, 3.75, 31.3)); group.add(d); this.flood.dome = d;
  }

  night(k, lit = true) {
    const K = this.cp.knobLt, p = lit ? 1 : 0, dark = k, ex = Math.max(1, this.world?.exposureK || 1), key = [dark.toFixed(2), ex.toFixed(2), this.fill, p, K.integ, K.main, K.ped, K.amb, this.cp.deck?.s.lt.storm].join();
    if (key === this._key) return;
    this._key = key;
    const u = this.pit.u, integ = p * K.integ * (0.12 + 0.88 * dark) * 1.1, lamp = 1.6 - 0.9 * dark;
    for (const n in this.pit.mats) {
      const m = this.pit.mats[n], src = m.userData.src; if (!m.emissiveMap) continue;
      const lv = (INTEG[src] || 0) * integ, V = this.pit.vars.get(m) || {};
      m.emissiveIntensity = lv;
      for (const q in V) V[q].emissiveIntensity = V[q].userData.leg ? lamp : lv;
      if (LAMP.test(src)) m.emissiveIntensity = lamp;
    }
    const day = this.fill * (1 - dark) / ex; u.uFill.value.setRGB(day * 1.04, day, day * 0.93);
    const L = this.pit.ld; L[0] = integ / lamp; L[1] = 1; this.pit.lt.needsUpdate = true; void u;
    const dome = this.pit.mats.LIGHT_OVHD_CHECKED; if (dome) dome.emissiveIntensity = p * dark * (0.15 + K.amb * 1.5);
    const f = this.flood, st = this.cp.deck?.s.lt.storm ? 1 : 0, o = (l, v) => { if (l) l.intensity = v; };
    o(f.mainL, p * dark * K.main * 0.9); o(f.mainR, p * dark * K.main * 0.9); o(f.ped, p * dark * K.ped * 1.1); o(f.ovhd, p * dark * K.amb * 0.9); o(f.dome, p * (dark * K.amb * 0.35 + st * 1.5));
    for (const m of this.pit.meshes) { const q = m.material; if (q.userData.role !== 'glass') q.envMapIntensity = 0.62; }
  }
}
