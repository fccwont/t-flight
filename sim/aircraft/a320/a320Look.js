// Look pass for the FlightGear A320 flight deck (docs/PIT_MSFS_BRIEF.md; same recipe as b744Look.js / b779Look.js).
// The FG art carries the Airbus grey-blue panels already; the depth comes from materials + light:
// - satin panel paint (procedural micro-surface), dark crinkle glareshield, leather / fabric seats
// - FG emission removed by day (lit legends / lamps keep theirs: the FG select-animated annunciator objects)
// - integral lighting at night: the white legends of the panel art glow warm (luminance keyed), with power
// - glossy additive display glass (sky / sun reflection only) over the live DU canvases
// - night flood: glareshield strip lights, pedestal flood, dome light
import * as THREE from 'three';
import { microSurface } from '../pitLook.js';

export class A320Look {
  constructor({ world } = {}) {
    this.world = world;
    this.k = -1;
    this.u = { uInt: { value: 0 } };
    this.lamps = [];
    this.bounce = [];
  }

  restyle(model) {
    const seen = new Set();
    model.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue;
        seen.add(m);
        const name = (m.name || m.map?.name || '').toLowerCase();
        // FG reflection / glare overlays and test-pattern sheets: our own glass + live canvases replace them
        if (/glare$|_glare|^ecam$|^hud$|dcdu-screen|mcdu_screen|^screen/.test(name) && m.transparent) { m.visible = false; continue; }
        if (/mcdu_screen|dcdu-screen/.test(name)) { m.color.setRGB(0.01, 0.012, 0.014); m.emissive?.setRGB(0, 0, 0); m.emissiveMap = null; m.userData.role = 'glass'; continue; }
        if (m.transparent && !m.map && m.opacity < 0.4) {
          Object.assign(m, { roughness: 0.04, metalness: 0, opacity: Math.max(0.06, Math.min(0.14, m.opacity * 2)), depthWrite: false, envMapIntensity: 0.6 });
          m.color.setRGB(0.05, 0.06, 0.065);
          m.userData.role = 'glass';
          m.userData.noWorld = true;
          continue;
        }
        const fabric = /fabric|leather|carpet|seat/.test(name);
        const lamp = /fd_buttons|inop|firebtn|firebutton|thr_lt|ohpanel2-illu/.test(name);
        m.roughness = fabric ? 0.92 : /fd_main|fd_other|main-panel|pedestal|ohpanel|vu11|fcu/.test(name) ? 0.62 : 0.5;
        m.metalness = 0;
        m.envMapIntensity = fabric ? 0.35 : 0.7;
        m.userData.role = lamp ? 'lamp' : fabric ? 'fabric' : 'panel';
        if (m.emissive && !lamp) { m.emissive.setRGB(0, 0, 0); m.emissiveMap = null; }
        if (m.emissive && lamp) { m.emissiveMap = m.map; m.emissiveIntensity = 0.55; m.userData.noWorld = true; }
        if (m.alphaTest) m.alphaTest = 0.5;
        if (!lamp) microSurface(m, fabric ? 0.1 : 0.18, fabric ? 0.3 : 0);
        if (!lamp && !fabric && m.map) this._integral(m);
        this.world?.setupMaterial?.(m);
      }
    });
    return this;
  }

  // window panes: clear glass with a faint reflection (the FG panes are tinted / dirty)
  glassNodes(nodes) {
    const glassM = new THREE.MeshStandardMaterial({ name: 'a320:glass', color: 0x0b0e10, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    glassM.userData.role = 'glass';
    glassM.userData.noWorld = true;
    for (const n of nodes) n.traverse((o) => { if (o.isMesh) { o.material = glassM; o.renderOrder = 3; o.castShadow = false; } });
  }

  _integral(m) {
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.() || '';
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.uniforms.uInt = this.u.uInt;
      sh.fragmentShader = 'uniform float uInt;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float li = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    totalEmissiveRadiance += vec3(1.0, 0.9, 0.72) * smoothstep(0.66, 0.9, li) * uInt;
  }`);
    };
    m.customProgramCacheKey = () => key + '|a320int';
    m.needsUpdate = true;
  }

  // display glass: black, additive -> only the sun / sky reflection adds over the live screen
  glass(parent, screens) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.08, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.45 });
    mat.userData.noWorld = true;
    mat.userData.role = 'glass';
    for (const [n, s] of Object.entries(screens)) {
      if (n === 'fcu') continue;
      const me = s.mesh;
      const g = new THREE.Mesh(me.geometry, mat);
      g.position.copy(me.position);
      g.rotation.copy(me.rotation);
      g.translateZ(0.0012);
      g.renderOrder = 2;
      parent.add(g);
    }
  }

  // night flood (pit-frame points -> body via at())
  floodLights(group, at) {
    for (const x of [-0.5, 0.5]) {
      const l = new THREE.SpotLight(0xffe4c0, 0, 1.6, 1.0, 0.9, 2);
      l.position.copy(at(x, 1.32, -16.8));
      l.target.position.copy(at(x * 0.9, 0.98, -17.05));
      group.add(l, l.target);
      this.lamps.push([l, 0.32]);
    }
    const ped = new THREE.SpotLight(0xffe4c0, 0, 1.6, 0.9, 0.9, 2);
    ped.position.copy(at(0, 1.75, -16.1));
    ped.target.position.copy(at(0, 0.62, -16.5));
    group.add(ped, ped.target);
    this.lamps.push([ped, 0.4]);
    const dome = new THREE.PointLight(0xffe9cc, 0, 2.6, 2);
    dome.position.copy(at(0, 1.95, -15.9));
    group.add(dome);
    this.lamps.push([dome, 0.08]);
  }

  // k: 0 day .. 1 dark; lit: panel lights powered
  night(k, lit = true) {
    const bk = 1 - 0.92 * k;
    if (Math.abs(bk - (this._bk ?? -1)) > 0.01) { this._bk = bk; for (const m of this.bounce) m.emissiveIntensity = bk; }
    const v = lit ? k : 0;
    if (Math.abs(v - this.k) < 0.01) return;
    this.k = v;
    this.u.uInt.value = 0.4 * v;
    for (const [l, i] of this.lamps) l.intensity = i * v;
  }
}
