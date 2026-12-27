// Look pass for the FlightGear 747-400 flight deck (docs/PIT_MSFS_BRIEF.md; same recipe as the 777-9's b779Look.js).
// The FG art is flat diffuse paint, the depth comes from materials + light:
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
// the colour patches of the knob and button caps in the two atlases [u0, v0, u1, v1]: near-white in the FG art (made for its khaki
// panels), a mid grey on ours, otherwise the caps are the brightest thing on the whole panel
const CAPS = { atlas0: [3086 / 4096, -1, 3137 / 4096, 50 / 2048], atlas1a: [457 / 4096, 457 / 1024, 529 / 4096, 529 / 1024] };
const kindOf = (name) =>
  /digits|chronometer/.test(name) ? 'lcd'
    : /seat/.test(name) ? 'fabric'
    : /glareshield|stby-|pedals|screen/.test(name) ? 'dark'
    : 'panel';

const CARD = [
  ['PREFLIGHT', ['Oxygen', 'Tested, 100%'], ['Flight instruments', 'Heading, Altimeter ____'], ['Parking brake', 'Set'], ['Fuel control switches', 'CUTOFF']],
  ['BEFORE START', ['Flight deck door', 'Closed and locked'], ['Passenger signs', 'ON'], ['MCP', 'V2 ____  HDG ____  ALT ____'], ['Takeoff speeds', 'V1 ____  VR ____  V2 ____'], ['Trim', '____ Units, 0, 0'], ['Beacon', 'ON']],
  ['BEFORE TAXI', ['Anti-ice', '____'], ['Recall', 'Checked'], ['Autobrake', 'RTO'], ['Flight controls', 'Checked'], ['Ground equipment', 'Clear']],
  ['BEFORE TAKEOFF', ['Flaps', '____']],
  ['AFTER TAKEOFF', ['Landing gear', 'UP'], ['Flaps', 'UP']],
  ['DESCENT', ['Recall', 'Checked'], ['Autobrake', '____'], ['Landing data', 'VREF ____  Minimums ____'], ['Approach briefing', 'Completed']],
  ['APPROACH', ['Altimeters', '____']],
  ['LANDING', ['Speedbrake', 'ARMED'], ['Landing gear', 'DOWN'], ['Flaps', '____']],
];

export class B744Look {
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
        // FG light cones / reflection overlays (the 'transparent' beam, CDU reflection drums, screen "effet" sheets)
        if (/^transparent|reflect|^vitre$|screen-test/.test(name)) { m.visible = false; continue; } // (FG display test pattern: live canvases on top)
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
        // the FG 744 panel art (light grey) pulled a touch darker / neutral: the Boeing grey of the real deck; white
        // legends (panel art, MCP lettering) get the night backlighting
        if (kind === 'panel') { this._grey(m, /overhead/.test(name) ? 1.6 : /cockpit/.test(name) ? 0.98 : 1.0, CAPS[name]); if (!/atlas/.test(name)) this._integral(m); } // (atlas: knob caps / fittings, no legends)
        else if (/lettering/.test(name)) this._integral(m);
        this.world?.setupMaterial?.(m);
      }
    });
    return this;
  }

  // deck shell: lining / floor / glareshield / windows (FG node lists from the cockpit)
  shell({ lining = [], glare = [], floor = [], glass = [] } = {}) {
    const mk = (name, col, rough, side = THREE.DoubleSide) => {
      const m = new THREE.MeshStandardMaterial({ name, color: new THREE.Color(col), roughness: rough, metalness: 0, side });
      return m;
    };
    const glareM = mk('b744:glare', '#141516', 0.93);
    microSurface(glareM, 0.08, 0.8);
    glareM.userData.role = 'glare';
    const floorM = mk('b744:floor', '#2b2c2e', 1.0);
    microSurface(floorM, 0.05, 1.1);
    floorM.userData.role = 'carpet';
    const glassM = new THREE.MeshStandardMaterial({ name: 'b744:glass', color: 0x0b0e10, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    glassM.userData.role = 'glass';
    glassM.userData.noWorld = true;
    const liningM = mk('b744:lining', '#9d9a94', 0.86);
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
          if (!m) { m = src.clone(); m.roughness = 0.85; m.vertexColors = false; m.onBeforeCompile = () => {}; m.customProgramCacheKey = () => 'b744lining'; this._grey(m, 1.05); m.color.setRGB(0.64, 0.64, 0.63); m.emissive.setRGB(0.075, 0.075, 0.074); m.emissiveMap = null; this.bounce.push(m); lined.set(src, m); } // FG shell art without the brown AC3D material colour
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
  }

  // the card on each yoke (blank in the FG model): the normal checklist, as on the real 747-400
  yokeCards(nodes) {
    const c = document.createElement('canvas'); c.width = 576; c.height = 891; const g = c.getContext('2d');
    g.fillStyle = '#ebe8de'; g.fillRect(0, 0, 576, 891); g.fillStyle = '#3a3c40'; g.fillRect(138, 0, 300, 64); // (the clip on top of the card)
    g.fillStyle = '#17181a'; g.fillRect(14, 76, 548, 40);
    g.fillStyle = '#f4f2ea'; g.font = '700 25px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('747-400  NORMAL CHECKLIST', 288, 105);
    let y = 142; const F = 'px "Arial Narrow", Arial, sans-serif';
    for (const [title, ...items] of CARD) {
      g.fillStyle = '#17181a'; g.textAlign = 'center'; g.font = `700 18${F}`; g.fillText(title, 288, y); y += 20; g.font = `17${F}`;
      for (const [a, b] of items) {
        g.textAlign = 'left'; g.fillText(a, 28, y); g.textAlign = 'right'; g.fillText(b, 548, y);
        const x0 = 34 + g.measureText(a).width, x1 = 542 - g.measureText(b).width; for (let x = x0; x < x1; x += 7) g.fillRect(x, y - 2, 1.6, 1.6);
        y += 18.5;
      }
      y += 10;
    }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ name: 'b744:card', map, color: 0x9e9e9e, roughness: 0.9, metalness: 0 }); m.userData.role = 'card'; this.world?.setupMaterial?.(m);
    for (const n of nodes) n.traverse((o) => {
      if (!o.isMesh) return;
      const q = (o.geometry = o.geometry.clone()), P = q.attributes.position; q.computeBoundingBox(); const { min, max } = q.boundingBox, uv = new Float32Array(P.count * 2);
      for (let i = 0; i < P.count; i++) { uv[i * 2] = (P.getX(i) - min.x) / (max.x - min.x); uv[i * 2 + 1] = (P.getY(i) - min.y) / (max.y - min.y); }
      q.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); if (q.attributes.color) q.deleteAttribute('color'); o.material = m;
    });
  }

  // crew seats: the FG seat art reads as fur; dark charcoal fabric / leather like the real (and MSFS) deck
  seats(nodes) {
    const m = new THREE.MeshStandardMaterial({ name: 'b744:seat', color: new THREE.Color('#2c2d30'), roughness: 0.78, metalness: 0 });
    microSurface(m, 0.15, 0.35);
    m.userData.role = 'fabric';
    for (const n of nodes) n.traverse((o) => { if (o.isMesh) o.material = m; });
  }

  // integral panel lighting: the bright (white legend) texels of the panel art glow warm at night
  // FG 747-400 panel art is brown / khaki (classic 747 colours): the brown-ish texels go to a neutral Boeing grey
  // (luminance x gain, a hint cool); strongly coloured legends (amber / red / green lamps, EVAC) keep their colour
  _grey(m, gain, caps) {
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.() || '';
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 cs = sqrt(max(diffuseColor.rgb, vec3(0.0)));
    float mx = max(cs.r, max(cs.g, cs.b)), mn = min(cs.r, min(cs.g, cs.b));
    float sat = (mx - mn) / max(mx, 1e-3);
    float keep = smoothstep(0.55, 0.75, sat) * smoothstep(0.3, 0.5, mx);
    float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 grey = min(vec3(l * ${gain.toFixed(2)}), vec3(0.92)) * vec3(0.96, 0.99, 1.03);
    diffuseColor.rgb = mix(grey, diffuseColor.rgb, keep);
    ${caps ? `if (all(greaterThan(vMapUv, vec2(${caps[0].toFixed(5)}, ${caps[1].toFixed(5)}))) && all(lessThan(vMapUv, vec2(${caps[2].toFixed(5)}, ${caps[3].toFixed(5)})))) diffuseColor.rgb *= 0.34;` : ''}
  }`);
    };
    m.customProgramCacheKey = () => key + '|b744grey' + gain + (caps ? 'c' + caps[0].toFixed(4) : '');
    m.needsUpdate = true;
  }

  _integral(m) {
    if (!m.map) return;
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.() || '';
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.uniforms.uInt = this.u.uInt;
      sh.fragmentShader = 'uniform float uInt;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float li = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    totalEmissiveRadiance += vec3(1.0, 0.88, 0.66) * smoothstep(0.62, 0.88, li) * uInt;
  }`);
    };
    m.customProgramCacheKey = () => key + '|b744int';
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

  // night flood: glareshield strip lights wash the main panel, a pedestal flood, overhead wash, a dim dome light
  // (pit-frame points -> body via at())
  floodLights(group, at) {
    for (const x of [-0.45, 0.45]) {
      const l = new THREE.SpotLight(0xffe4c0, 0, 1.6, 1.0, 0.9, 2);
      l.position.copy(at(x, 3.62, -24.62));
      l.target.position.copy(at(x * 0.9, 3.28, -24.92));
      group.add(l, l.target);
      this.lamps.push([l, 0.5]);
    }
    const ped = new THREE.SpotLight(0xffe4c0, 0, 1.6, 0.9, 0.9, 2);
    ped.position.copy(at(0, 3.95, -23.7));
    ped.target.position.copy(at(0, 3.07, -24.2));
    group.add(ped, ped.target);
    this.lamps.push([ped, 0.4]);
    const ovh = new THREE.SpotLight(0xffe4c0, 0, 1.2, 1.1, 0.9, 2);
    ovh.position.copy(at(0, 3.75, -23.75));
    ovh.target.position.copy(at(0, 4.05, -24.25));
    group.add(ovh, ovh.target);
    this.lamps.push([ovh, 0.3]);
    const dome = new THREE.PointLight(0xffe9cc, 0, 2.6, 2);
    dome.position.copy(at(0, 4.3, -23.6));
    group.add(dome);
    this.lamps.push([dome, 0.08]);
  }

  // k: 0 day .. 1 dark; lit: panel lights powered
  night(k, lit = true) {
    // daylight bounce on the lining (no GI: the walls sit in the fuselage's shadow), gone at night
    const bk = 1 - 0.92 * k;
    if (Math.abs(bk - (this._bk ?? -1)) > 0.01) { this._bk = bk; for (const m of this.bounce) m.emissiveIntensity = bk; }
    const v = lit ? k : 0;
    if (Math.abs(v - this.k) < 0.01) return;
    this.k = v;
    this.u.uInt.value = 0.42 * v;
    for (const [l, i] of this.lamps) l.intensity = i * v;
  }
}
