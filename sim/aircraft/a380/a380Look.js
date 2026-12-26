// Look pass for the FlightGear A380-omega flight deck (docs/PIT_MSFS_BRIEF.md; the 747-400 recipe of b744Look.js):
// satin panels with a procedural micro-surface, FG emission removed by day, warm integral legend lighting at night,
// glossy additive glass over the live displays, night flood (glareshield strips, pedestal, overhead, dome).
// Airbus panel art is a light blue-grey: _grey() keeps a hint of the cool tint (gain per texture).
import * as THREE from 'three';
import { B744Look } from '../b744/b744Look.js';

export class A380Look extends B744Look {
  _grey(m, gain) {
    // the A380-omega panel art is already Airbus grey: only a light neutralisation, a touch darker than the FG art
    super._grey(m, gain * 0.94);
  }

  // night flood (pit-frame points -> body via at()): main panel from the glareshield, pedestal, overhead, dome
  floodLights(group, at) {
    for (const x of [-0.45, 0.45]) {
      const l = new THREE.SpotLight(0xffe4c0, 0, 1.4, 1.0, 0.9, 2);
      l.position.copy(at(x, -1.76, -20.18));
      l.target.position.copy(at(x * 0.9, -2.15, -20.4));
      group.add(l, l.target);
      this.lamps.push([l, 0.45]);
    }
    const ped = new THREE.SpotLight(0xffe4c0, 0, 1.5, 0.9, 0.9, 2);
    ped.position.copy(at(0, -1.2, -19.4));
    ped.target.position.copy(at(0, -2.4, -19.9));
    group.add(ped, ped.target);
    this.lamps.push([ped, 0.4]);
    const ovh = new THREE.SpotLight(0xffe4c0, 0, 1.2, 1.1, 0.9, 2);
    ovh.position.copy(at(0, -1.45, -19.0));
    ovh.target.position.copy(at(0, -1.0, -19.5));
    group.add(ovh, ovh.target);
    this.lamps.push([ovh, 0.3]);
    const dome = new THREE.PointLight(0xffe9cc, 0, 2.6, 2);
    dome.position.copy(at(0, -1.0, -19.0));
    group.add(dome);
    this.lamps.push([dome, 0.08]);
  }
}
