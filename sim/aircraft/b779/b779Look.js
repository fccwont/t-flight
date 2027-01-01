// Look pass for the FlightGear 777-9 flight deck (docs/PIT_MSFS_BRIEF.md). The FG art is flat diffuse paint, the depth
// comes from materials + light:
// - Boeing grey panels (satin, procedural micro-surface), black crinkle glareshield, dark-grey lining / floor
// - FG "lighting" emission removed by day (only the LCD digit windows keep a soft self-light)
// - integral lighting at night: the white legends of the panel art glow warm (luminance keyed), with power
// - glossy additive display glass (sky / sun reflection only) over the live DU canvases
// - night flood: glareshield strip lights + pedestal flood + dome light, off by day
import * as THREE from 'three';
import { microSurface } from '../pitLook.js';

// [roughness, metalness, micro roughness noise, micro bump, env intensity]
const KIND = {
  panel: [0.6, 0.0, 0.2, 0, 0.7],
  dark: [0.45, 0.0, 0.2, 0, 0.8],
  lcd: [0.35, 0.0, 0, 0, 0.5],
  fabric: [0.95, 0.0, 0.05, 0.25, 0.35],
};
const kindOf = (name) =>
  /numbers|tcas-digits|asi-face|stby-alt|clock|pview/.test(name) ? 'lcd'
    : /seat/.test(name) ? 'fabric'
    : /buttons_0|knob|appanel_btn|efisctl/.test(name) ? 'dark'
    : 'panel';

export class B779Look {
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
        // FG light cones / reflection overlays (the 'transparent' beam, CDU reflection drums, screen "effet" sheets)
        if (/^transparent|reflect|^vitre$/.test(name)) { m.visible = false; continue; }
        if (m.transparent && !m.map && m.opacity < 0.35) {
          // window panes / covers: clear glass with a faint reflection
          Object.assign(m, { roughness: 0.04, metalness: 0, opacity: Math.max(0.06, Math.min(0.14, m.opacity * 2)), depthWrite: false, envMapIntensity: 0.6 });
          m.color.setRGB(0.05, 0.06, 0.065);
          m.userData.role = 'glass';
          m.userData.noWorld = true;
          continue;
        }
        const kind = kindOf(name);
        const [rough, metal, rn, bump, env] = KIND[kind];
        m.roughness = rough;
        m.metalness = metal;
        m.envMapIntensity = env;
        m.userData.role = kind;
        if (m.emissive) {
          if (kind === 'lcd') { m.emissive.setRGB(0.32, 0.32, 0.32); m.emissiveMap = m.map; m.emissiveIntensity = 1; }
          else m.emissive.setRGB(0, 0, 0);
        }
        if (m.alphaTest) m.alphaTest = 0.5;
        if (kind === 'panel' || kind === 'dark' || kind === 'fabric') microSurface(m, rn, bump);
        else m.userData.noWorld = true;
        // the FG 777 panel art is a very dark blue-grey: pulled to the mid Boeing grey of the real deck (white legends: see _integral)
        if (kind === 'panel') { m.color.multiply(new THREE.Color(1.3, 1.28, 1.24)); this._integral(m); }
        this.world?.setupMaterial?.(m);
      }
    });
    return this;
  }

  // deck shell: lining / floor / glareshield / windows (FG node lists from the cockpit)
  shell({ lining = [], glare = [], floor = [], glass = [], calm = [] } = {}) {
    const mk = (name, col, rough, side = THREE.DoubleSide) => {
      const m = new THREE.MeshStandardMaterial({ name, color: new THREE.Color(col), roughness: rough, metalness: 0, side });
      return m;
    };
    const glareM = mk('b779:glare', '#141516', 0.93);
    microSurface(glareM, 0.08, 0.8);
    glareM.userData.role = 'glare';
    const floorM = mk('b779:floor', '#2b2c2e', 1.0);
    microSurface(floorM, 0.05, 1.1);
    floorM.userData.role = 'carpet';
    const glassM = new THREE.MeshStandardMaterial({ name: 'b779:glass', color: 0x0b0e10, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    glassM.userData.role = 'glass';
    glassM.userData.noWorld = true;
    const liningM = mk('b779:lining', '#9d9a94', 0.86);
    microSurface(liningM, 0.12, 0.5);
    liningM.userData.role = 'lining';
    for (const m of [glareM, floorM, liningM]) this.world?.setupMaterial?.(m);
    const lined = new Map();
    const apply = (nodes, mat, keepTex) => {
      for (const n of nodes) n.traverse((o) => {
        if (!o.isMesh) return;
        if (keepTex && o.material.map) {
          // textured lining: keep the FG art (vents, placards) on a matte cabin-lining finish, FG mint-grey pulled to a
          // neutral warm grey (own copy: the atlas material is shared with the panels)
          const src = o.material;
          let m = lined.get(src);
          if (!m) { m = src.clone(); m.roughness = 0.85; m.color.multiply(new THREE.Color(0.58, 0.55, 0.54)); lined.set(src, m); }
          o.material = m;
          return;
        }
        o.material = mat;
        if (mat === glassM) { o.renderOrder = 3; o.castShadow = false; }
      });
    };
    apply(lining, liningM, true);
    apply(glare, glareM);
    apply(floor, floorM);
    apply(glass, glassM);
    for (const n of calm) n.traverse((o) => { if (o.isMesh && o.material.map) o.material = this._calm(o.material); });
  }

  // window frames and lower walls: their art has white patches of painted light, glaring under the real light. Only the bright
  // part is pressed together, the shading stays (own copy: the atlas material is shared with the panels)
  _calm(src) {
    this.calmed ||= new Map();
    let m = this.calmed.get(src);
    if (m) return m;
    m = src.clone();
    const prev = src.onBeforeCompile, key = src.customProgramCacheKey?.() || '';
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  {
    float most = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
    if (most > 0.15) diffuseColor.rgb *= (0.15 + (most - 0.15) * 0.14) / most;
  }`);
    };
    m.customProgramCacheKey = () => key + '|calm';
    this.calmed.set(src, m);
    return m;
  }

  // crew seats: the FG seat art reads as fur; dark charcoal fabric / leather like the real (and MSFS) deck
  seats(nodes) {
    const m = new THREE.MeshStandardMaterial({ name: 'b779:seat', color: new THREE.Color('#2c2d30'), roughness: 0.78, metalness: 0 });
    microSurface(m, 0.15, 0.35);
    m.userData.role = 'fabric';
    for (const n of nodes) n.traverse((o) => { if (o.isMesh) o.material = m; });
  }

  // integral panel lighting: the letters of the panel art (white with dark around them) glow warm at night; white knobs and plates, whose
  // surroundings in the art are bright as well, are only lit by the lamps. By day white stays below 70 %, so that its drawing can be seen
  _integral(m) {
    if (!m.map) return;
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.() || '';
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.uniforms.uInt = this.u.uInt;
      sh.fragmentShader = 'uniform float uInt;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    vec3 c = diffuseColor.rgb; float most = max(c.r, max(c.g, c.b));
    vec4 by = textureLod(map, vMapUv, 4.0);
    if (uInt>.0) totalEmissiveRadiance += vec3(1.0, 0.88, 0.66) * smoothstep(0.7, 1.0, dot(c, vec3(0.2126, 0.7152, 0.0722))) * smoothstep(-0.55, -0.35, -by.g * by.a) * uInt;
    if (most > 0.3) diffuseColor.rgb *= (0.3 + (most - 0.3) * 0.4) / most;
  }`);
    };
    m.customProgramCacheKey = () => key + '|b779int4';
    m.needsUpdate = true;
  }

  // display glass: black, additive -> only the sun / sky reflection adds over the live screen
  glass(parent, screens) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.08, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.45 });
    mat.userData.noWorld = true;
    mat.userData.role = 'glass';
    for (const [n, s] of Object.entries(screens)) {
      if (n.startsWith('hud')) continue;
      const me = s.mesh;
      const g = new THREE.Mesh(me.geometry, mat);
      g.position.copy(me.position);
      g.rotation.copy(me.rotation);
      g.translateZ(0.0012);
      g.renderOrder = 2;
      parent.add(g);
    }
  }

  // night flood: glareshield strip lights wash the main panel, a pedestal flood, a dim dome light (body frame points)
  floodLights(group, at) {
    for (const x of [-0.56, 0.56]) { // (further in, their mirror image lies on the glass of the computer on the other side)
      const l = new THREE.SpotLight(0xffe4c0, 0, 1.8, 1.0, 0.9, 2);
      l.position.copy(at(x, 0.56, -30.5));
      l.target.position.copy(at(x * 0.85, 0.3, -30.66));
      group.add(l, l.target);
      this.lamps.push([l, 0.5]);
    }
    const ped = new THREE.SpotLight(0xffe4c0, 0, 1.6, 0.9, 0.9, 2);
    ped.position.copy(at(0, 1.0, -29.6));
    ped.target.position.copy(at(0, 0.1, -30.1));
    group.add(ped, ped.target);
    this.lamps.push([ped, 0.3]);
    const dome = new THREE.PointLight(0xffe9cc, 0, 2.6, 2);
    dome.position.copy(at(0, 1.45, -29.4));
    group.add(dome);
    this.lamps.push([dome, 0.08]);
  }

  // k: 0 day .. 1 dark; lit: panel lights powered
  night(k, lit = true) {
    const v = lit ? k : 0;
    if (Math.abs(v - this.k) < 0.01) return;
    this.k = v;
    this.u.uInt.value = 0.4 * v;
    for (const [l, i] of this.lamps) l.intensity = i * v;
  }
}
