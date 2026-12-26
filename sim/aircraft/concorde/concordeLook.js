// Concorde flight deck look (MSFS brief, docs/PIT_MSFS_BRIEF.md) on top of the FlightGear textures:
// - the baked flight-deck shell (c_baked.png) keeps its baked AO / panel art; its 3-channel FG lightmap
//   (c_baked_lm_final.png, carried as emissive map) becomes the night lighting: R / G = captain / F/O panel spots,
//   B = integral + flood (mixed white, like the real white-lit Concorde panels), only with power
// - PBR roughness per surface kind (satin panel paint, glossy black instrument faces, rubber / fabric)
// - glossy additive gauge glass (sky reflection only) over every round instrument face
// - instrument faces / legends glow faintly at night (integral lighting)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export class ConcordeLook {
  constructor({ world } = {}) {
    this.world = world;
    this.lm = [];
    this.integral = [];
    this.k = -1;
    this.u = { uLM: { value: new THREE.Vector3(0, 0, 0) }, uTint: { value: new THREE.Vector3(1.04, 1.12, 1.24) }, uInt: { value: 0 } };
  }

  restyle(model) {
    const seen = new Set();
    model.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      if (seen.has(m)) return;
      seen.add(m);
      const name = (m.map?.name || m.name || '').toLowerCase();
      m.userData.role = this._role(name, m);
      if (m.transparent && m.opacity < 0.5) { m.userData.role = 'glass'; this._glassMat(m); }
      else this._patch(m, !!(m.userData.fgLightmap || /c_baked/.test(name)));
      if (m.userData.role === 'face') this.integral.push(m);
      this.world?.setupMaterial?.(m);
    });
    return this;
  }

  _role(name, m) {
    if (/c_baked/.test(name)) return 'shell';
    if (/seat/.test(name)) return 'seat';
    if (/yoke|pedal/.test(name)) return 'yoke';
    if (m.transparent && m.opacity < 0.5) return 'glass';
    if (m.map) return 'face';
    return 'plain';
  }

  // window glass: clear, faint sky reflection
  _glassMat(m) {
    m.color.setRGB(0.02, 0.025, 0.03);
    m.opacity = 0.14;
    m.roughness = 0.04;
    m.metalness = 0;
    m.depthWrite = false;
    m.envMapIntensity = 0.8;
  }

  // every opaque deck material: the FG greys pulled to the real Concorde slate blue-grey (G-BOAD / G-BOAG photos,
  // _dbg/concorderef), and for the baked shell the 3-channel FG lightmap as night lighting
  _patch(m, lm) {
    m.userData.noWorld = true;
    if (lm) { m.roughness = 0.7; m.metalness = 0; m.emissive = new THREE.Color(1, 1, 1); this.lm.push(m); }
    else { m.roughness = Math.max(0.42, Math.min(0.8, m.roughness)); }
    // FG "always lit" plastic (AC3D emis on red guards / lenses) glowed salmon in daylight: lit only by the lamps now
    if (!lm && m.emissive && !m.emissiveMap && /red|plastic|pastic/i.test(m.name || '')) m.emissive.setRGB(0, 0, 0);
    const u = this.u;
    m.customProgramCacheKey = () => (lm ? 'concLM' : 'concTint');
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uLM = u.uLM;
      sh.uniforms.uTint = u.uTint;
      sh.uniforms.uInt = u.uInt;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uLM;\nuniform vec3 uTint;\nuniform float uInt;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 c = diffuseColor.rgb;
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float w = (1.0 - smoothstep(0.03, 0.09, mx - mn)) * smoothstep(0.0015, 0.006, l) * (1.0 - smoothstep(0.25, 0.6, l));
    diffuseColor.rgb = mix(c, c * uTint, w);
    // the FG overhead / engineer art is deep navy with saturated reds; the real deck (G-BOAD / G-BOAG photos) is a
    // light blue-grey with muted red guards: navy -> panel grey-blue (texture detail kept), reds desaturated
    {
      vec3 d = diffuseColor.rgb;
      float ld = dot(d, vec3(0.2126, 0.7152, 0.0722));
      float navy = smoothstep(0.015, 0.06, d.b - max(d.r, d.g)) * (1.0 - smoothstep(0.12, 0.3, ld));
      vec3 grey = vec3(0.155, 0.172, 0.195) * clamp(ld / 0.03, 0.55, 1.5);
      d = mix(d, grey, navy * 0.85);
      float red = smoothstep(0.04, 0.16, d.r - max(d.g, d.b));
      d = mix(d, mix(vec3(ld), d, 0.7) * 0.85, red * 0.6);
      diffuseColor.rgb = d;
    }
${lm ? `    // FG beige quilted lining / walls -> the real light blue-grey trim (G-BOAD photos)
    float warm = smoothstep(0.02, 0.08, c.r - c.b) * smoothstep(0.02, 0.06, l);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l) * vec3(0.86, 0.95, 1.06) * 1.35, warm);` : ''}
  }`)
        // integral lighting: the light markings / legends glow warm white at night
        .replace('#include <emissivemap_fragment>', `${lm ? `
#ifdef USE_EMISSIVEMAP
  vec3 lmT = texture2D( emissiveMap, vEmissiveMapUv ).rgb;
  totalEmissiveRadiance = diffuseColor.rgb * dot( lmT, uLM ) * vec3( 1.0, 0.93, 0.82 );
#endif` : '#include <emissivemap_fragment>'}
  {
    float li = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    totalEmissiveRadiance += diffuseColor.rgb * (smoothstep(0.18, 0.55, li) + 0.3) * uInt * vec3(1.0, 0.9, 0.75);
  }`);
    };
    m.needsUpdate = true;
  }

  // additive gauge glass: black, only the sky / sun reflection adds on top of the dial (one merged mesh)
  glass(parent, discs = []) {
    if (!discs.length) return;
    const geos = discs.map(({ c, r, n }) => {
      const g = new THREE.CircleGeometry(r, 28);
      g.lookAt(n);
      g.translate(c.x, c.y, c.z);
      return g;
    });
    // satin enough that the sun gives a soft sheen, not a hot spot (daylight shots: roughness 0.07 burnt the captain panel)
    const mat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.24, metalness: 0, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.2 });
    mat.userData.noWorld = true;
    mat.userData.role = 'glass';
    const me = new THREE.Mesh(mergeGeometries(geos, false), mat);
    me.name = 'gauge-glass';
    me.renderOrder = 2;
    parent.add(me);
  }

  // k: 0 day .. 1 night; lit: panel lighting powered
  night(k, lit = true) {
    const v = lit ? k : 0;
    if (Math.abs(v - this.k) < 0.01) return;
    this.k = v;
    // flood (lightmap) + integral (markings); not neon: the deck reads like the real warm-white lit panels
    this.u.uLM.value.set(4 * v, 4 * v, 7 * v);
    this.u.uInt.value = 1.4 * v;
  }
}
