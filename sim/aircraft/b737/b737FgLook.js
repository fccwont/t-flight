// Look pass for the FlightGear 737-800 deck (MSFS brief, docs/PIT_MSFS_BRIEF.md). The FG textures are flat diffuse
// art, so the depth comes from the material / light pass:
// - PBR per surface kind: satin Boeing-grey panel paint with a procedural micro-surface (roughness breakup, no grain),
//   crinkle anti-glare, fabric / carpet with fine grain, glossy black knobs and DU bezels, chrome-ish bats
// - integral lighting at night: the white legends of the panel textures glow warm (luminance keyed), with power
// - glossy additive display glass (sky / sun reflection only) over the live DU canvases
// - night flood: strip lights under the glareshield + dome light (no shadows), off by day
import * as THREE from 'three';
import { microSurface } from '../pitLook.js';

// [roughness, metalness, micro roughness noise, micro bump, env intensity]
const KIND = {
  panel: [0.62, 0.0, 0.2, 0, 0.75],
  fabric: [0.96, 0.0, 0.05, 0.25, 0.4],
  carpet: [1.0, 0.0, 0.0, 1.1, 0.3],
  dark: [0.45, 0.0, 0.22, 0, 0.8],
  face: [0.5, 0.0, 0.06, 0, 0.6],
  drum: [0.6, 0.0, 0, 0, 0.4],
};
const kindOf = (name) =>
  /carpete/.test(name) ? 'carpet'
    : /plastico-couro|seat|rotate/.test(name) ? 'fabric'
    : /digits|tape|clock|ati|standby|vor|screen-test/.test(name) ? 'face'
    : /du-panel|cl2|speedbrake|tiller/.test(name) ? 'dark'
    : 'panel';

export class B737FgLook {
  constructor({ world } = {}) {
    this.world = world;
    this.k = -1;
    this.u = { uInt: { value: 0 } };
    this.lamps = [];
  }

  restyle(model) {
    const seen = new Set();
    model.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue;
        seen.add(m);
        const name = (m.name || m.map?.name || '').toLowerCase();
        const kind = kindOf(name);
        const [rough, metal, rn, bump, env] = KIND[kind];
        m.roughness = rough;
        m.metalness = metal;
        m.envMapIntensity = env;
        m.userData.role = kind;
        // FG emission (panel / text "lighting" baked into the materials) glows day and night: only the MCP digit
        // drums and legends keep it; the rest is lit by the integral lighting below and the flood lights
        if (m.emissive && !/digits|lettering/.test(name)) m.emissive.setRGB(0, 0, 0);
        if (m.emissive && /digits/.test(name) && m.map) { m.emissive.setRGB(1, 1, 1); m.emissiveMap = m.map; } // (only the figures glow, not the whole window)
        // FG MASK materials: alpha-test at 0.5 keeps the cut-out bezels crisp
        if (m.alphaTest) m.alphaTest = 0.5;
        if (kind === 'panel' || kind === 'dark' || kind === 'fabric' || kind === 'carpet') microSurface(m, rn, bump);
        else m.userData.noWorld = true;
        // the FG panel art is a light blue-grey: pulled to the real (MSFS reference) neutral Boeing grey
        if (kind === 'panel' && /737-panel|cent-panel|ovhd-texture|pedestal|autopilot-pnl$|efis$/.test(name)) m.color.multiply(new THREE.Color(0.7, 0.7, 0.69));
        else if (/^atlas/.test(name)) m.color.multiplyScalar(0.66); // (knobs and bats are pure white in the art: a little darker they keep their shape in the sun)
        if (/clock|ati|standby|vor/.test(name)) m.color.multiplyScalar(0.82);
        // (panel art only: the white switch bats / knobs of the atlases do not glow)
        if (kind === 'panel' && m.map && /737-panel|cent-panel|pedestal|autopilot-pnl$|efis$/.test(name)) this._integral(m);
        this.world?.setupMaterial?.(m);
      }
    });
    return this;
  }

  // the nose of the FG fuselage = the flight-deck walls / ceiling seen from inside (back faces): cabin lining;
  // the FG cockpit window panes: clear glass with a faint sky reflection; the window frames: dark trim
  shell(nodes) {
    const lining = new THREE.MeshStandardMaterial({ name: 'b737fg:lining', color: new THREE.Color('#a8a39a'), roughness: 0.86, metalness: 0, side: THREE.BackSide });
    microSurface(lining, 0.12, 0.6);
    lining.userData.role = 'lining';
    const trim = new THREE.MeshStandardMaterial({ name: 'b737fg:trim', color: new THREE.Color('#3a3d40'), roughness: 0.7, metalness: 0, side: THREE.DoubleSide });
    trim.userData.role = 'trim';
    const glass = new THREE.MeshStandardMaterial({ name: 'b737fg:glass', color: 0x0b0e10, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    glass.userData.role = 'glass';
    glass.userData.noWorld = true;
    // glareshield: anti-glare black crinkle (FG paints it panel grey)
    const glare = new THREE.MeshStandardMaterial({ name: 'b737fg:glare', color: new THREE.Color('#151617'), roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
    microSurface(glare, 0.08, 0.8);
    glare.userData.role = 'glare';
    for (const m of [lining, trim, glare]) this.world?.setupMaterial?.(m);
    for (const n of nodes) {
      const obj = n.userData.obj || '';
      const mat = n.userData.inst === 'flightdesk' ? glare : /^windows\.int/.test(obj) ? glass : /^windows\.frame/.test(obj) ? trim : lining;
      n.traverse((o) => { if (o.isMesh) { o.material = mat; if (mat === glass) { o.renderOrder = 3; o.castShadow = false; } } });
    }
  }

  // integral panel lighting: the bright (white legend) texels of the panel art glow warm at night
  _integral(m) {
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.() || '';
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.uniforms.uInt = this.u.uInt;
      sh.fragmentShader = 'uniform float uInt;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float li = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * smoothstep(0.6, 0.85, li) * uInt;
  }`);
    };
    m.customProgramCacheKey = () => key + '|b737int';
    m.needsUpdate = true;
  }

  // display glass: black, additive -> only the sun / sky reflection adds over the live screen
  glass(parent, screens) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.08, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.45 });
    mat.userData.noWorld = true;
    mat.userData.role = 'glass';
    for (const s of Object.values(screens)) {
      const me = s.mesh;
      const g = new THREE.Mesh(me.geometry, mat);
      g.position.copy(me.position);
      g.rotation.copy(me.rotation);
      g.translateZ(0.0012);
      g.renderOrder = 2;
      parent.add(g);
    }
  }

  // night flood like the real deck: glareshield strip lights wash the main panel / pedestal, a dim dome light
  floodLights(group) {
    for (const x of [-0.52, 0.52]) { // (further in, their mirror image lies on the glass of the computer on the other side)
      const l = new THREE.SpotLight(0xffe4c0, 0, 1.6, 1.0, 0.9, 2);
      l.position.set(x, 0.57, -16.5);
      l.target.position.set(x * 0.85, 0.2, -16.62);
      group.add(l, l.target);
      this.lamps.push([l, 0.4]);
    }
    const dome = new THREE.PointLight(0xffe9cc, 0, 2.2, 2);
    dome.position.set(0, 0.8, -15.75);
    group.add(dome);
    this.lamps.push([dome, 0.08]);
  }

  // k: 0 day .. 1 dark; lit: panel lights powered
  night(k, lit = true) {
    const v = lit ? k : 0;
    if (Math.abs(v - this.k) < 0.01) return;
    this.k = v;
    this.u.uInt.value = 0.55 * v;
    for (const [l, i] of this.lamps) l.intensity = i * v;
  }
}
