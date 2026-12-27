// Bombardier Learjet 35A: exterior from assets/models/learjet35a_opt.glb (Sketchfab "Bombardier Learjet 35A"
// by mudkipz321, CC-BY-4.0, optimised by sim/aircraft/jet/build/build_lj35.mjs: no passenger cabin interior,
// ≤ 2K textures, static parts merged), animated gear / doors / flaps / control surfaces / spoilers / fans,
// exterior lights, crash & landing effects, and the cockpit: the Learjet's own shell + the C172 glTF panel
// console with jet controls (jetCockpit.js). Implements the Aircraft API (sim/CONTRACT.md, Learjet section).
//
// Model space (glb): Y up, nose −X, left wing +Z, metres. Body frame (fdm): nose −Z, right +X, origin = CG:
//   body = offset + RotY(rotY)·scale·model   (FS.LJ35.modelToBody when published, else the default below)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { glowTexture } from '../livery.js';
import { canvasTex } from '../materials.js';
import { createJetCockpit } from './jetCockpit.js';
import { Lj35Cockpit } from './lj35Cockpit.js';
import { Lj35Interior } from './lj35Interior.js';
import { Lj35Look } from './lj35Look.js';
import { lj35Cabin } from './lj35Cabin.js';
import { createJetEffects } from './jetEffects.js';

const MODEL_URL = new URL('../../../assets/models/learjet35a_opt.glb', import.meta.url).href;
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));

// Reference geometry in model space, measured from the source model and its showcase animation
// (python analysis of _shots/lj35src/scene.gltf; see the build notes in build_lj35.mjs).
export const LJ35_MODEL = {
  cg: [-4.85, 2.3, 0], // ≈ 30 % MAC (MAC leading edge −5.45, chord ≈ 2.0 m), fuselage centre line
  // tyre bottoms, gear down & unloaded (animation t = 10.0 s main / 11.0 s nose)
  gear: { nose: [-10.845, 0.84, 0], left: [-4.53, 0.781, 1.175], right: [-4.53, 0.781, -1.175] },
  stroke: { nose: 0.1, main: 0.142 }, // strut travel shown by the compressed keyframes
  eye: [-9.72, 2.72, 0.27], // left seat (seat cushion top y 2.03, headrest x −9.5, yoke centre z 0.29)
  exhaust: [[-1.75, 2.82, 1.134], [-1.75, 2.82, -1.134]], // engine 1 (left) / 2: nacelle aft lip x −1.843, radius 0.25
  // Animation windows (seconds). The source clip starts with the gear UP: doors open 0–2, gear extends 2.5–7,
  // main doors close 7–9.4 → DOWN at 10.0; main struts compress 10.0–10.42, nose 11.0–11.45.
  // Cabin door: upper half 13.75–15.6, airstair 15.8–17.5. Flaps 0→42.5° in 0–3 s (driven directly here).
  t: { down: 10.0, main: [10.0, 10.42], nose: [11.0, 11.45], collapsed: 3.6, door: [13.7, 17.55] },
};
const DEFAULT_XF = { rotY: -Math.PI / 2, scale: 1 };

function m2b(xf, p, out = new THREE.Vector3()) {
  const c = Math.cos(xf.rotY), s = Math.sin(xf.rotY), k = xf.scale;
  const x = p[0] * k, y = p[1] * k, z = p[2] * k;
  return out.set(x * c + z * s + xf.offset[0], y + xf.offset[1], -x * s + z * c + xf.offset[2]);
}
function b2m(xf, p) {
  const c = Math.cos(xf.rotY), s = Math.sin(xf.rotY), k = xf.scale;
  const x = p[0] - xf.offset[0], y = p[1] - xf.offset[1], z = p[2] - xf.offset[2];
  return [(x * c - z * s) / k, y / k, (x * s + z * c) / k];
}

// model→body placement: FS.LJ35.modelToBody if present, checked against the spec's gear contact points
// (the wheels must sit on the physics contact plane; a mismatch > 5 cm shifts the visual model).
export function computePlacement(spec) {
  const src = spec?.modelToBody;
  const xf = { rotY: src?.rotY ?? DEFAULT_XF.rotY, scale: src?.scale ?? DEFAULT_XF.scale, offset: [0, 0, 0] };
  if (Array.isArray(src?.offset)) xf.offset = [...src.offset];
  else { const cg = m2b(xf, LJ35_MODEL.cg); xf.offset = [-cg.x, -cg.y, -cg.z]; }
  const info = { source: src ? 'FS.LJ35.modelToBody' : 'default', adjusted: null, eye: 'model' };
  if (Array.isArray(spec?.gear) && spec.gear.length) {
    let dy = 0, dz = 0, n = 0;
    for (const g of spec.gear) {
      if (!Array.isArray(g?.pos)) continue;
      const nm = String(g.name || '');
      const key = /nose/i.test(nm) ? 'nose' : /left/i.test(nm) ? 'left' : /right/i.test(nm) ? 'right' : g.pos[0] < -0.3 ? 'left' : g.pos[0] > 0.3 ? 'right' : 'nose';
      const p = m2b(xf, LJ35_MODEL.gear[key]);
      dy += g.pos[1] - p.y; dz += g.pos[2] - p.z; n++;
    }
    if (n) {
      dy /= n; dz /= n;
      if (Math.abs(dy) > 0.05 || Math.abs(dz) > 0.15) {
        if (Math.abs(dy) > 0.05) xf.offset[1] += dy;
        if (Math.abs(dz) > 0.15) xf.offset[2] += dz;
        info.adjusted = { dy, dz };
      }
    }
  }
  let eye = m2b(xf, LJ35_MODEL.eye);
  if (Array.isArray(spec?.pilotEye)) {
    const m = b2m(xf, spec.pilotEye);
    if (m[0] > -10.15 && m[0] < -9.4 && m[1] > 2.45 && m[1] < 2.95 && m[2] > 0.05 && m[2] < 0.55) { eye = new THREE.Vector3(...spec.pilotEye); info.eye = 'spec'; }
  }
  return { xf, eye, info };
}

// Black/grey cockpit: per-material recolour of the cockpit meshes (brown leather, wood, beige cloth, white walls).
// gray: desaturate the texture (keeps leather grain / carpet weave); color: albedo multiplier; map:null drops the texture.
const PIT_TINT = {
  // physical: clearcoat / sheen (MeshPhysicalMaterial) for a "pro" cabin finish
  Leather_Brown: { gray: true, color: 0.16, roughness: 0.55, physical: { sheen: 0.35, sheenRoughness: 0.5, sheenColor: 0x3a3a3c } }, // seats: soft leather sheen; values are linear: 0.05 ≈ 25 % grey
  Leather_Black: { wood: true, color: [0.55, 0.47, 0.42], roughness: 0.38, metalness: 0, env: 0.8, physical: { clearcoat: 1, clearcoatRoughness: 0.05 } }, // side pieces (sun visors): lacquered wood (user request)
  WoodFineDark: { wood: true, color: 0.85, roughness: 0.4, metalness: 0, env: 0.6, physical: { clearcoat: 0.5, clearcoatRoughness: 0.12 } }, // cabin door frame: walnut veneer like the glareshield / cabin tables (was gloss black: mirrored the sky as a grey oval)
  // cockpit shell (side walls, headliner, rear bulkhead, floor sides): the source model left it untextured (flat white
  // → flat plastic look). It gets the model's own cabin fleece maps (FabricFleece001_3K_Beige) through box-projected
  // UVs (boxProjectUV: the shell's own UVs stretch badly around the door), desaturated to a warm charcoal weave.
  FabricFleece001_3K: { fleece: true, color: [0.2, 0.195, 0.185], roughness: 1, metalness: 0, env: 0.3, physical: { sheen: 0.22, sheenRoughness: 1, sheenColor: 0x2a2a2c } },
  CarpetTwistNatural001_4K: { gray: true, color: 0.08, env: 0.4 },
  Fuselage2: { color: 0.06, roughness: 0.75, grain: 'leather' }, // cabin side walls / headliner: leatherette
  Cockpit_Metal: { color: 0.06, roughness: 0.55, metalness: 0.5, grain: 'brushed' }, // satin metal side consoles (mirror-like discs read as white)
  Dark_Metal: { roughness: 0.42, metalness: 0.6, grain: 'brushed' },
  Landing_Gear_Metal: { color: 0.3, roughness: 0.5, metalness: 0.6, grain: 'brushed' }, // rudder pedal pads / rails (were near-white)
  Rubber: { roughness: 0.9, grain: 'leather' },
  Black_Plastic: { roughness: 0.62, metalness: 0, grain: 'plastic' }, // matte black trim, textured
};
// Passenger cabin (Merged_ext_* meshes with these cabin-only materials): charcoal leather club seats, mid-grey
// lining fabric, light headliner panels, dark carpet, lacquered walnut tables / trim (luxury business-jet look that
// matches the black / grey cockpit). The plain cabin walls are the hull's inner face: coloured in darkBackfaces().
const CABIN_TINT = {
  Leather2: { gray: true, color: 0.16, roughness: 0.5, physical: { sheen: 0.35, sheenRoughness: 0.5, sheenColor: 0x3a3a3c } },
  FabricFleece001_3K_Beige: { gray: true, color: 0.3, roughness: 0.95, physical: { sheen: 0.5, sheenRoughness: 0.8, sheenColor: 0x6a6a6e } },
  material_0: { color: 0.55, roughness: 0.8, grain: 'leather' },
  CarpetTwistNatural001_4K: { gray: true, color: 0.045 },
  WoodFineDark: { color: 0.9, roughness: 0.4, physical: { clearcoat: 0.9, clearcoatRoughness: 0.08 } },
  Interior_Metal: { roughness: 0.35, metalness: 0.75, grain: 'brushed' },
};
const grayCache = new Map();
let woodMap = null; // the model's WoodFineDark texture, found before tinting
let fleeceMaps = null; // the cabin fleece maps (FabricFleece001_3K_Beige: base / normal / roughness), reused on the cockpit shell
// Box-projected UVs (metres / `scale` per tile): each triangle takes the planar projection of its dominant face-normal
// axis (de-indexed, so the hard seams between the three projections need no shared vertices). For fine, non-directional
// textures (fabric weave) the seams are invisible; stretching is impossible.
function boxProjectUV(geo, scale) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, n = p.count, uv = new Float32Array(n * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    nn.copy(b).sub(a).cross(c.clone().sub(a));
    const ax = Math.abs(nn.x), ay = Math.abs(nn.y), az = Math.abs(nn.z);
    for (let k = 0; k < 3; k++) {
      const v = k === 0 ? a : k === 1 ? b : c;
      const [u, w] = ax >= ay && ax >= az ? [v.z, v.y] : ay >= az ? [v.x, v.z] : [v.x, v.y];
      uv[(i + k) * 2] = u / scale; uv[(i + k) * 2 + 1] = w / scale;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
function grayTexture(tex) {
  if (grayCache.has(tex)) return grayCache.get(tex);
  const img = tex.image;
  if (!img || !img.width) return tex;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const l = p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114;
    p[i] = p[i + 1] = p[i + 2] = l;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  for (const k of ['colorSpace', 'flipY', 'wrapS', 'wrapT', 'anisotropy', 'channel']) t[k] = tex[k];
  t.repeat.copy(tex.repeat);
  t.offset.copy(tex.offset);
  grayCache.set(tex, t);
  return t;
}
// The exterior skin is double-sided: seen from the cockpit its back faces showed the white paint. Draw back faces as a
// dark grey lining instead (chains onto world.setupMaterial's onBeforeCompile; distinct program cache key).
// From the inside (PIT_DARK on) the exterior parts reaching into the cockpit (windshield centre post, frame edges in
// the gaps beside the panel) are drawn in the same dark lining too; model-space box, the nose ahead of the glareshield
// keeps its paint.
const PIT_DARK = { value: 0 };
function darkBackfaces(m) {
  if (!m.isMeshStandardMaterial || m.userData.darkBack) return;
  m.userData.darkBack = true;
  const prev = m.onBeforeCompile, prevKey = prev ? prev.toString() : '';
  m.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    shader.uniforms.uPitDark = PIT_DARK;
    shader.vertexShader = 'varying vec3 vPitPos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPitPos = position;');
    shader.fragmentShader = 'uniform float uPitDark;\nvarying vec3 vPitPos;\n' + shader.fragmentShader.replace('#include <map_fragment>',
      `#include <map_fragment>
\tbool pit = uPitDark > 0.5 && vPitPos.x > -11.05 && vPitPos.x < -8.8 && abs(vPitPos.z) < 0.85 && vPitPos.y > 1.5 && vPitPos.y < 3.4
\t\t&& !(vPitPos.x < -10.75 && vPitPos.y > 2.4);
\tbool cab = uPitDark > 0.5 && vPitPos.x >= -8.8 && vPitPos.x < -2.0 && abs(vPitPos.z) < 0.85 && vPitPos.y > 1.5 && vPitPos.y < 3.4;
\tif (!gl_FrontFacing || pit) diffuseColor.rgb = vec3(0.075, 0.076, 0.08);
\telse if (cab) {
\t\t// two-tone upholstered side walls: darker leather below the dado line, light panels above, stitched seams
\t\tvec3 base = vec3(0.36, 0.35, 0.335);
\t\tfloat sx = abs(fract((vPitPos.x + 0.31) / 0.62) - 0.5) * 0.62, sy = abs(vPitPos.y - 2.28);
\t\tfloat seam = 1.0 - smoothstep(0.0015, 0.005, min(sx, sy));
\t\tfloat stitch = (1.0 - smoothstep(0.0, 0.0012, abs(sy - 0.012))) * step(0.5, fract(vPitPos.x * 90.0));
\t\tbase = mix(base * vec3(0.42, 0.4, 0.38), base, smoothstep(2.265, 2.295, vPitPos.y));
\t\tbase *= 1.0 - 0.45 * seam;
\t\tbase = mix(base, vec3(0.55, 0.52, 0.47), stitch * 0.6);
\t\tdiffuseColor.rgb = base;
\t}`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n\tif (pit || cab || !gl_FrontFacing) { roughnessFactor = max(roughnessFactor, 0.8); metalnessFactor = 0.0; }')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n\tif (pit || cab || !gl_FrontFacing) material.clearcoat = 0.0;\n#endif');
  };
  m.customProgramCacheKey = () => 'darkBack5|' + prevKey;
  m.needsUpdate = true;
}
// Fine surface relief for the untextured cockpit materials (normal map from canvas noise): leatherette pebble grain,
// brushed metal streaks, plastic stipple. Tiled through the meshes' own UVs.
const grainCache = {};
function grainNormal(kind) {
  if (grainCache[kind]) return grainCache[kind];
  const N = 256, hgt = new Float32Array(N * N);
  const rnd = () => Math.random();
  if (kind === 'brushed') {
    for (let y = 0; y < N; y++) { let v = rnd(); for (let x = 0; x < N; x++) { v = v * 0.96 + rnd() * 0.04; hgt[y * N + x] = v + rnd() * 0.05; } }
  } else {
    // pebbles: sum of random soft bumps (bigger for leather, fine for plastic)
    const r = kind === 'leather' ? 5 : 2.2, count = kind === 'leather' ? 900 : 3500;
    for (let i = 0; i < count; i++) {
      const cx = rnd() * N, cy = rnd() * N, rr = r * (0.6 + rnd() * 0.8);
      for (let y = -Math.ceil(rr); y <= rr; y++) for (let x = -Math.ceil(rr); x <= rr; x++) {
        const d = (x * x + y * y) / (rr * rr);
        if (d < 1) { const X = (Math.floor(cx) + x + N) % N, Y = (Math.floor(cy) + y + N) % N; hgt[Y * N + X] += (1 - d) * (1 - d); }
      }
    }
  }
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), k = kind === 'brushed' ? 6 : 2.5;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const h = (X, Y) => hgt[((Y + N) % N) * N + ((X + N) % N)];
    const dx = (h(x + 1, y) - h(x - 1, y)) * k, dy = (h(x, y + 1) - h(x, y - 1)) * k;
    const l = Math.hypot(dx, dy, 1), o = (y * N + x) * 4;
    img.data[o] = (-dx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  return (grainCache[kind] = t);
}
function tintPit(m, table = PIT_TINT) {
  const tint = table[m.name];
  if (!tint) return m;
  let n;
  if (tint.physical) {
    n = new THREE.MeshPhysicalMaterial();
    THREE.MeshStandardMaterial.prototype.copy.call(n, m); // keep maps/normals/uv settings of the original
    n.name = m.name;
    Object.assign(n, tint.physical);
    if (tint.physical.sheenColor !== undefined) n.sheenColor = new THREE.Color(tint.physical.sheenColor);
  } else n = m.clone();
  if (tint.map === null) n.map = null;
  else if (tint.wood && woodMap) n.map = woodMap;
  else if (tint.fleece && fleeceMaps) {
    n.map = grayTexture(fleeceMaps.map);
    n.normalMap = fleeceMaps.normalMap || null;
    n.normalScale = new THREE.Vector2(0.9, 0.9);
    n.roughnessMap = fleeceMaps.roughnessMap || null;
  } else if (tint.gray && n.map) n.map = grayTexture(n.map);
  if (Array.isArray(tint.color)) n.color.setRGB(...tint.color);
  else if (tint.color !== undefined) n.color.setScalar(tint.color);
  if (tint.roughness !== undefined) n.roughness = tint.roughness;
  if (tint.metalness !== undefined) n.metalness = tint.metalness;
  if (tint.env !== undefined && n.envMapIntensity !== undefined) n.envMapIntensity = tint.env;
  if (tint.grain) { n.normalMap = grainNormal(tint.grain); n.normalScale = new THREE.Vector2(0.2, 0.2); }
  n.needsUpdate = true;
  return n;
}

export class JetAircraft {
  constructor({ renderer, scene, world, systems, fm, quality = 'medium', modelUrl = MODEL_URL } = {}) {
    Object.assign(this, { renderer, scene, world, fm, quality, modelUrl });
    this.sys = systems;
    this.Q = { level: quality, hi: quality === 'high', low: quality === 'low' };
    this.root = new THREE.Group();
    this.root.name = 'aircraft';
    this.spec = fm?.spec?.jet ? fm.spec : globalThis.FS?.LJ35 || null;
    const pl = computePlacement(this.spec);
    this.xf = pl.xf;
    this.placementInfo = pl.info;
    this.eye = pl.eye;
    // cockpit-view seats (J): captain, first officer, passenger cabin (club seat facing aft, rear couch facing forward)
    const e = LJ35_MODEL.eye;
    this.seats = [
      { name: 'Kaptan koltuğu', eye: pl.eye.clone() },
      { name: 'Yardımcı pilot koltuğu', eye: m2b(this.xf, [e[0], e[1], -e[2]]) },
      { name: 'Kabin (ön koltuk, arkaya bakış)', eye: m2b(this.xf, [-7.55, 2.62, 0.32]), yaw: Math.PI },
      { name: 'Kabin (arka kanepe)', eye: m2b(this.xf, [-5.75, 2.6, 0.0]) },
    ];
    this.seatIndex = 0;
    // suggested initial look-down in the cockpit view (the instrument panel sits 15–38° below the horizon)
    this.viewPitch = -12 * DEG;
    this.inside = false;
    this.time = 0;
    this.ext = { parts: {} }; // CrashEffects compatibility (no detachable procedural parts)
    this.doorPos = 0;
    this.doorWanted = null;
    this.surfaces = {};
    this.fans = [];
    this.spoilers = [];
    this.pit = [];
    this.lamps = { nav: [], tail: [], beacon: [], taxi: [], landing: [] };
    this._camPos = new THREE.Vector3(0, 1e6, 0);
    this._q = new THREE.Quaternion();
    scene?.add(this.root);
  }

  // m: model-space point → body-frame Vector3
  modelToBody(p, out) { return m2b(this.xf, p, out); }

  async load(progress = () => {}) {
    progress(0.02, 'Learjet modeli yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl, (e) => e.total && progress(0.02 + (0.6 * e.loaded) / e.total, 'Learjet modeli yükleniyor…'));
    const model = (this.model = gltf.scene);
    model.updateMatrixWorld(true); // not parented yet: world = model space
    this._setupMeshes(model);
    this._setupAnimation(model, gltf.animations?.[0]);
    try { this._buildSpoilers(model); } catch (e) { this.spoilers = []; }
    this._buildReversers(model);
    const holder = (this.holder = new THREE.Group());
    holder.name = 'lj35-model';
    holder.rotation.y = this.xf.rotY;
    holder.scale.setScalar(this.xf.scale);
    holder.position.set(...this.xf.offset);
    holder.add(model);
    this.root.add(holder);
    this._buildLights();
    progress(0.66, 'Kokpit hazırlanıyor…');
    try {
      // the model's own Learjet dash (glb built with it) → lj35Cockpit.js; else the C172-console cockpit
      this.cockpit = model.getObjectByName('LJ35_Dash')
        ? new Lj35Cockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, model })
        : createJetCockpit({ ac: this, sys: this.sys, fm: this.fm, world: this.world, parent: holder });
      await this.cockpit.load((f, t) => progress(0.66 + f * 0.3, t));
    } catch (e) {
      console.warn('JetAircraft: cockpit panel unavailable', e);
      this.cockpit = null;
    }
    try { // hand-built cockpit detail pack (window surrounds, breaker panels, headsets, overhead, …)
      if (model.getObjectByName('LJ35_Dash')) {
        this.interior = new Lj35Interior({ model, cockpit: this.cockpit, renderer: this.renderer, world: this.world }).build();
        // flight-deck restyle (before the AO bake chains onto the materials), instrument glass, per-material env
        if (!/[?&]look=0/.test(location.search)) {
          try {
            this.look = new Lj35Look({ model, roots: [this.cockpit?.root, this.interior.root] }).restyle();
            this.look.glass(this.cockpit?.instruments);
          } catch (e) { console.warn('JetAircraft: lj35 look unavailable', e); this.look = null; }
        }
        if (!/[?&]ao=0/.test(location.search)) { this.cab = await lj35Cabin(model, { flood: this.look?.flood }); if (!this.cab) await this.interior.applyAO(); } // baked daylight, else contact shading
        const anchor = model.getObjectByName('Merged_ext_Fuselage');
        if (this.look && anchor) this.look.bindEnv(anchor, this.cab?.mats);
      }
    } catch (e) {
      console.warn('JetAircraft: interior details unavailable', e);
      this.interior = null;
    }
    try {
      const ex = LJ35_MODEL.exhaust.map((p) => m2b(this.xf, p).toArray());
      this.fx = this.effects = createJetEffects(this, ex);
    } catch (e) {
      console.warn('JetAircraft: effects disabled', e);
      this.fx = this.effects = null;
    }
    this.update(0, null);
    this.setInterior(false);
    progress(1, 'Learjet hazır');
    return this;
  }

  // ---------- meshes & materials ----------
  _setupMeshes(model) {
    model.traverse((o) => {
      for (const m of [].concat(o.material || [])) {
        if (m.name === 'WoodFineDark' && m.map) woodMap = m.map;
        if (m.name === 'FabricFleece001_3K_Beige' && m.map && !fleeceMaps) fleeceMaps = { map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap };
      }
    });
    const seen = new Set(), setup = (m) => this.world?.setupMaterial?.(m);
    const glassRe = /^(Glass|Clear_Glass|Green_Glass|Red_Glass)$/;
    const c = new THREE.Vector3(), box = new THREE.Box3();
    model.traverse((o) => {
      if (!o.isMesh) return;
      const mats = [].concat(o.material);
      const glass = mats.some((m) => glassRe.test(m.name));
      o.geometry.computeBoundingSphere();
      o.receiveShadow = !glass;
      o.castShadow = !glass && !/^Merged_pit_/.test(o.name) && o.geometry.boundingSphere.radius > 0.12;
      const cabin = /^Merged_ext_/.test(o.name) && mats.length === 1 && CABIN_TINT[mats[0].name];
      if (/^Merged_pit_/.test(o.name) || cabin) {
        if (!cabin) this.pit.push(o);
        if (!cabin && mats.some((m) => PIT_TINT[m.name]?.fleece) && fleeceMaps) o.geometry = boxProjectUV(o.geometry, 0.9);
        // black/grey cockpit (user request): own copies so exterior materials sharing a name keep their paint
        const tinted = mats.map((m) => tintPit(m, cabin ? CABIN_TINT : PIT_TINT));
        o.material = Array.isArray(o.material) ? tinted : tinted[0];
        mats.length = 0;
        mats.push(...tinted);
      }
      if (o.name === 'Merged_ext_Fuselage') o.onBeforeRender = (r, s, cam) => this._camPos.setFromMatrixPosition(cam.matrixWorld);
      for (const m of mats) {
        if (seen.has(m)) continue;
        seen.add(m);
        this._tuneMaterial(m);
        setup(m);
      }
      // after setup (chains its onBeforeCompile); also for materials first met on a non-merged node (gear doors)
      if (/^Merged_ext_/.test(o.name) && !glass && !cabin) mats.forEach(darkBackfaces); // cabin furnishings keep their own colours
      // switchable lamps ('Light' material): classify by position, give each group its own material
      if (mats.length === 1 && mats[0].name === 'Light') {
        box.setFromObject(o).getCenter(c);
        if (c.x > -9.2 && c.x < -2 && Math.abs(c.z) < 0.6 && c.y > 2.6 && c.y < 3.3) {
          // passenger-cabin ceiling lights: always on (soft), not one of the switchable exterior lamp groups
          const m = mats[0].clone();
          m.emissiveIntensity = 0.9;
          setup(m);
          o.material = m;
          o.castShadow = false;
          this.cabinLamps = m;
          return;
        }
        const zx = Math.max(Math.abs(box.min.z), Math.abs(box.max.z)); // the wing-tip lamps are one mesh for both tips
        const key = zx > 5.75 && c.x > -4.6 ? 'nav' : zx > 5.3 && c.x < -6.4 ? 'taxi' : c.x > 2.0 ? 'tail'
          : c.y > 4.55 || (c.x > -6.4 && c.x < -5.9 && c.y < 1.7) ? 'beacon' : 'landing';
        const m = mats[0].clone();
        m.emissiveIntensity = 0;
        setup(m);
        o.material = m;
        o.castShadow = false;
        this.lamps[key].push({ mesh: o, mat: m, centre: o.worldToLocal(c.clone()) });
      }
    });
  }

  _tuneMaterial(m) {
    const aniso = Math.min(8, this.renderer?.capabilities?.getMaxAnisotropy?.() || 4);
    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
      const t = m[k];
      if (t && t.anisotropy !== aniso) { t.anisotropy = aniso; t.needsUpdate = true; }
    }
    if (m.name === 'Glass') {
      // cockpit windows: dark tinted from outside, almost invisible from inside (setInterior)
      this.glassMat = m;
      Object.assign(m, { transparent: true, depthWrite: false, opacity: 0.6, roughness: 0.04, metalness: 0 });
      m.color?.setRGB(0.03, 0.045, 0.06);
      if (m.envMapIntensity !== undefined) m.envMapIntensity = 1.4;
    } else if (/_Glass$|^Clear_Glass$/.test(m.name)) {
      Object.assign(m, { depthWrite: false });
    }
    if (m.name === 'Cabin_Dark' && m.envMapIntensity !== undefined) m.envMapIntensity = 0.2;
    m.needsUpdate = true;
  }

  // ---------- animation: gear (nose / left / right) and cabin door via AnimationMixer, surfaces direct ----------
  _setupAnimation(model, clip) {
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    this.gearParts = { nose: [], left: [], right: [] };
    if (!clip) return;
    const direct = /^(Flap_[LR]_Pivot|Flaps_Rotate_[LR]|Tail_Aileron_[LR]|Rudder_Pivot|Fan_Blades|Engine_Shaft|Internal_Blades)/;
    const groups = { nose: [], left: [], right: [], door: [] };
    const rot = new Map();
    const box = new THREE.Box3(), c = new THREE.Vector3();
    const isStatic = (tr) => {
      const v = tr.values, n = tr.getValueSize();
      for (let i = n; i < v.length; i++) if (Math.abs(v[i] - v[i % n]) > 1e-6) return false;
      return true;
    };
    for (const tr of clip.tracks) {
      const dot = tr.name.lastIndexOf('.'), node = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
      if (direct.test(node)) { if (prop === 'quaternion') rot.set(node, tr); continue; }
      if (isStatic(tr)) continue;
      const obj = model.getObjectByName(node);
      if (!obj) continue;
      box.setFromObject(obj);
      if (box.isEmpty()) obj.getWorldPosition(c); else box.getCenter(c);
      const key = c.x < -10.3 ? 'nose' : c.x > -9.4 && c.x < -8.2 ? 'door' : c.x > -5.6 && c.x < -3.6 ? (c.z > 0 ? 'left' : 'right') : null;
      if (!key) continue;
      groups[key].push(tr);
      if (key !== 'door' && !/Door/i.test(node) && !this.gearParts[key].includes(obj)) this.gearParts[key].push(obj);
    }
    for (const k in groups) {
      if (!groups[k].length) continue;
      const a = this.mixer.clipAction(new THREE.AnimationClip(`lj35-${k}`, -1, groups[k]));
      a.play();
      a.paused = true;
      this.actions[k] = a;
    }
    // directly driven hinges: axis from the clip's own rotation keys, sign from the trailing-edge motion
    const surface = (name, kind) => {
      const obj = model.getObjectByName(name), tr = rot.get(name);
      if (!obj || !tr) return null;
      const axis = this._trackAxis(tr);
      if (!axis) return null;
      const q0 = obj.quaternion.clone();
      box.setFromObject(obj);
      const te = new THREE.Vector3(box.max.x, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2);
      const local = obj.worldToLocal(te.clone());
      obj.quaternion.copy(q0).multiply(this._q.setFromAxisAngle(axis, 10 * DEG));
      obj.updateMatrixWorld(true);
      const moved = obj.localToWorld(local.clone()).sub(te);
      obj.quaternion.copy(q0);
      obj.updateMatrixWorld(true);
      // positive command: aileron L / flaps = TE down, aileron R / elevator = TE up, rudder = TE right (−Z)
      const d = kind === 'down' ? -moved.y : kind === 'up' ? moved.y : -moved.z;
      return { obj, q0, axis, sign: d >= 0 ? 1 : -1 };
    };
    const S = this.surfaces;
    S.flapL = surface('Flap_L_Pivot_326', 'down');
    S.flapR = surface('Flap_R_Pivot_328', 'down');
    S.aileronL = surface('Flaps_Rotate_L_342', 'down');
    S.aileronR = surface('Flaps_Rotate_R_344', 'up');
    S.elevatorL = surface('Tail_Aileron_L_333', 'up');
    S.elevatorR = surface('Tail_Aileron_R_338', 'up');
    S.rudder = surface('Rudder_Pivot_340', 'right');
    for (const [name, tr] of rot) {
      if (!/^(Fan_Blades|Engine_Shaft|Internal_Blades)/.test(name)) continue;
      const obj = model.getObjectByName(name), axis = this._trackAxis(tr);
      if (!obj || !axis) continue;
      this.fans.push({ obj, q0: obj.quaternion.clone(), axis, engine: /_R_\d+$/.test(name) ? 1 : 0, hp: !/^Fan_Blades/.test(name), angle: 0 });
    }
  }

  // rotation axis (node local) of a quaternion track: q0⁻¹·q at the key farthest from q0
  _trackAxis(tr) {
    const v = tr.values, q0 = new THREE.Quaternion(v[0], v[1], v[2], v[3]), q = new THREE.Quaternion();
    let best = 0, bq = null;
    for (let i = 4; i < v.length; i += 4) {
      q.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
      const a = q0.angleTo(q);
      if (a > best && a < Math.PI * 0.9) { best = a; bq = q.clone(); }
    }
    if (!bq || best < 1 * DEG) return null;
    const d = q0.clone().invert().multiply(bq);
    if (d.w < 0) { d.x = -d.x; d.y = -d.y; d.z = -d.z; d.w = -d.w; }
    const ax = new THREE.Vector3(d.x, d.y, d.z);
    return ax.lengthSq() > 1e-12 ? ax.normalize() : null;
  }

  // ---------- spoilers (not in the source model): one panel per wing ahead of the flaps ----------
  _buildSpoilers(model) {
    const skin = [];
    model.traverse((o) => { if (o.isMesh && o.name === 'Merged_ext_Fuselage2') skin.push(o); });
    if (!skin.length) return;
    const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
    ray.far = 0.5;
    const top = (x, z) => {
      ray.set(o.set(x, 2.17, z), down);
      const h = ray.intersectObjects(skin, false)[0];
      return h ? h.point.y : null;
    };
    const XL = -4.02, XT = -3.76;
    for (const s of [1, -1]) {
      const zi = s * 1.0, zo = s * 2.8;
      const p = [[XL, zi], [XL, zo], [XT, zi], [XT, zo]].map(([x, z]) => { const y = top(x, z); return y == null ? null : new THREE.Vector3(x, y + 0.004, z); });
      if (p.some((v) => !v)) continue;
      const [li, lo, ti, to] = p;
      const le = li.clone().add(lo).multiplyScalar(0.5), te = ti.clone().add(to).multiplyScalar(0.5);
      const X = (s > 0 ? li.clone().sub(lo) : lo.clone().sub(li)).normalize(); // hinge, always toward −Z
      const chord = te.clone().sub(le);
      const Y = chord.clone().cross(X).normalize();
      const Z = X.clone().cross(Y).normalize();
      const span = li.distanceTo(lo), len = chord.length();
      const pivot = new THREE.Group();
      pivot.position.copy(le);
      pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
      const flap = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(span, 0.008, len).translate(0, 0.004, len / 2), skin[0].material);
      mesh.castShadow = mesh.receiveShadow = true;
      flap.add(mesh);
      pivot.add(flap);
      pivot.visible = false;
      model.add(pivot);
      this.spoilers.push({ pivot, flap });
    }
  }

  // ---------- thrust reversers (target type, not in the source model): two buckets per engine, hinged at the
  // top / bottom of the nacelle lip, shown only while deployed (readouts.reverserPos) ----------
  _buildReversers(model) {
    const R = 0.255, L = 0.3, NU = 4, NV = 12;
    const shell = (sgn) => { // half pipe extending aft (+x) from a hinge on the lip, concave toward the engine axis
      const pos = [], idx = [];
      for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
        const phi = -Math.PI / 2 + (j / NV) * Math.PI;
        pos.push((i / NU) * L, sgn * (-R + R * Math.cos(phi)), R * Math.sin(phi));
      }
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
        const a = i * (NV + 1) + j, b = a + NV + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const mat = new THREE.MeshStandardMaterial({ color: 0xb4b7bb, metalness: 0.65, roughness: 0.35, side: THREE.DoubleSide });
    this.world?.setupMaterial?.(mat);
    const geo = { up: shell(1), down: shell(-1) };
    this.reversers = LJ35_MODEL.exhaust.map((e, i) => {
      const parts = [1, -1].map((sgn) => {
        const piv = new THREE.Group();
        piv.position.set(-1.85, e[1] + sgn * R, e[2]);
        const m = new THREE.Mesh(sgn > 0 ? geo.up : geo.down, mat);
        m.castShadow = true;
        piv.add(m);
        piv.visible = false;
        model.add(piv);
        return { piv, sgn };
      });
      return { engine: i, parts, pos: 0 };
    });
  }

  _updateReversers(dt, r) {
    if (!this.reversers) return;
    const rp = r.reverserPos, all = r.reverse ?? this.sys?.state?.engine?.reverse ?? 0;
    for (const rv of this.reversers) {
      const tgt = clamp(Array.isArray(rp) ? rp[rv.engine] ?? 0 : all, 0, 1);
      rv.pos = Array.isArray(rp) ? tgt : approach(rv.pos, tgt, dt * 1.5);
      for (const p of rv.parts) {
        p.piv.visible = rv.pos > 0.02;
        p.piv.rotation.z = -p.sgn * rv.pos * 62 * DEG; // buckets swing aft and meet behind the nozzle
      }
    }
  }

  // ---------- lights ----------
  _buildLights() {
    const glow = canvasTex(glowTexture(128), this.renderer);
    const sprite = (parent, pos, color, size) => {
      const m = new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
      const s = new THREE.Sprite(m);
      s.position.copy(pos);
      s.scale.setScalar(size);
      s.userData.size = size;
      s.userData.color = new THREE.Color(color);
      s.renderOrder = 10;
      s.visible = false;
      parent.add(s);
      return s;
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const h = this.holder; // model space
    this.spr = {
      navL: sprite(h, V(-4.21, 2.04, 5.95), 0xff2010, 0.45), navR: sprite(h, V(-4.21, 2.04, -5.95), 0x20ff40, 0.45),
      tail: sprite(h, V(2.42, 4.48, 0), 0xffffff, 0.38),
      strobeL: sprite(h, V(-4.08, 2.05, 5.97), 0xffffff, 1.5), strobeR: sprite(h, V(-4.08, 2.05, -5.97), 0xffffff, 1.5),
      beaconT: sprite(h, V(0.99, 4.8, 0), 0xff2010, 0.8), beaconB: sprite(h, V(-6.16, 1.46, 0), 0xff2010, 0.8),
      taxiL: sprite(h, V(-6.82, 2.04, 5.59), 0xfff1d8, 0.55), taxiR: sprite(h, V(-6.82, 2.04, -5.59), 0xfff1d8, 0.55),
    };
    // landing lamps ride on the main gear legs
    this.landSpr = this.lamps.landing.map((l) => sprite(l.mesh, l.centre, 0xfff1d8, 0.6 / (l.mesh.matrixWorld.getMaxScaleOnAxis() || 1)));
    const spot = (pos, angle, pitchDown, yaw) => {
      const s = new THREE.SpotLight(0xfff0d8, 0, 900, angle, 0.45, 1.6);
      const p = m2b(this.xf, pos);
      s.position.copy(p);
      const t = new THREE.Object3D();
      t.position.set(p.x + Math.sin(yaw) * 10, p.y - Math.tan(pitchDown) * 10, p.z - 10);
      this.root.add(s, t);
      s.target = t;
      s.castShadow = false;
      return s;
    };
    // emitted from just ahead of the nose so the unshadowed cone never lights the cockpit from behind
    this.landingLight = spot([-12.9, 1.3, 0], 10 * DEG, 3 * DEG, 0);
    this.taxiLight = spot([-12.9, 1.35, 0], 24 * DEG, 7 * DEG, 0);
  }

  _spr(s, on, k) {
    s.visible = on > 0.001;
    if (s.visible) s.material.color.copy(s.userData.color).multiplyScalar(on * k * (this._night ? 3 : 1.6));
    // in daylight a light is a small bright point, not a glowing ball
    if (s.visible && s.userData.size) s.scale.setScalar(s.userData.size * (this.inside ? 0.25 : 1) * (this._night ? 1 : 0.5));
  }

  _updateLights(r) {
    const st = this.sys?.state, lt = st?.lights || {};
    const powered = (r?.volts ?? (st?.electrical?.battery ? 24 : 0)) > 10;
    const nav = powered && !!lt.nav, strobeOn = powered && !!lt.strobe, beaconOn = powered && !!lt.beacon;
    const gearDown = (this.fm?.gearPos ?? 1) > 0.9;
    const land = powered && !!lt.landing, taxi = powered && !!lt.taxi;
    const night = this.world?.isNight ? 1 : 0;
    this._night = night;
    const t = this.time, day = night ? 1 : 0.35;
    this._spr(this.spr.navL, nav ? 1 : 0, day);
    this._spr(this.spr.navR, nav ? 1 : 0, day);
    this._spr(this.spr.tail, nav ? 1 : 0, day);
    const sp = t % 1.2;
    const strobe = strobeOn && (sp < 0.05 || (sp > 0.12 && sp < 0.17)) ? 1 : 0;
    this._spr(this.spr.strobeL, strobe, this._night ? 2.5 : 0.6);
    this._spr(this.spr.strobeR, strobe, this._night ? 2.5 : 0.6);
    const bp = (t * 1.1) % 1;
    const beacon = beaconOn ? Math.max(0, Math.sin(bp * Math.PI * 2)) ** 6 : 0;
    this._spr(this.spr.beaconT, beacon, 2.2);
    this._spr(this.spr.beaconB, beaconOn ? Math.max(0, Math.sin((bp + 0.5) * Math.PI * 2)) ** 6 : 0, 2.2);
    const outside = !this.inside;
    this._spr(this.spr.taxiL, taxi && outside ? 1 : 0, 1.1);
    this._spr(this.spr.taxiR, taxi && outside ? 1 : 0, 1.1);
    for (const s of this.landSpr) this._spr(s, land && gearDown && outside ? 1 : 0, 1.3);
    const lamp = (key, v) => { for (const l of this.lamps[key]) l.mat.emissiveIntensity = v; };
    lamp('nav', nav ? 3 : 0);
    lamp('tail', nav ? 3 : 0);
    lamp('beacon', beacon * 4);
    lamp('taxi', taxi ? 4 : 0);
    lamp('landing', land ? 4 : 0);
    this.landingLight.intensity = land && gearDown ? 2800 : 0;
    this.taxiLight.intensity = taxi ? 1200 : 0;
  }

  // ---------- per frame ----------
  update(dt, readouts) {
    if (!this.model) return;
    const fm = this.fm, r = readouts || {};
    this.time += dt;
    if (fm?.pos) {
      this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
      this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    }
    this._updateGear(fm);
    this._updateDoor(dt, fm);
    if (this.mixer) this.mixer.update(0);
    this._updateSurfaces(fm);
    this._updateFans(dt, r);
    this._updateReversers(dt, r);
    this._updateLights(r);
    if (this.fx) this.fx.update(dt);
    // cockpit shell: only when inside or close by (dark tinted glass from outside)
    const near = this.inside || this._camPos.distanceToSquared(this.root.position) < 14 * 14;
    if (near !== this._pitShown) { this._pitShown = near; for (const m of this.pit) m.visible = near; }
    this.cockpit?.update(dt, r, this.inside);
    if (this.interior) {
      const st = this.sys?.state, dusk = Math.min(1, Math.max(0, this.world?.sky?.night ?? 0));
      const panel = (this.sys?.powered ?? st?.electrical?.battery) ? st?.lights?.panel || 0 : 0;
      this.interior.update(dt, { inside: this.inside, near, panelLight: panel, dusk });
      this.look?.night(this.inside ? panel * dusk : 0);
      this.cab?.update(this.root, this.world);
    }
  }

  // animation windows: FS.LJ35.modelAnim (physics owner, same clip analysis) when published, else LJ35_MODEL
  _gearTiming() {
    if (this._gt) return this._gt;
    const a = this.spec?.modelAnim, T = LJ35_MODEL.t, S = LJ35_MODEL.stroke;
    const ok = (v) => Number.isFinite(v);
    this._gt = {
      down: ok(a?.gearDoorsClosedT) ? a.gearDoorsClosedT : T.down,
      main: ok(a?.mainSquat?.t0) && ok(a?.mainSquat?.t1) ? [a.mainSquat.t0, a.mainSquat.t1] : T.main,
      nose: ok(a?.noseSquat?.t0) && ok(a?.noseSquat?.t1) ? [a.noseSquat.t0, a.noseSquat.t1] : T.nose,
      mainStroke: ok(a?.mainSquat?.stroke) ? a.mainSquat.stroke : S.main,
      noseStroke: ok(a?.noseSquat?.stroke) ? a.noseSquat.stroke : S.nose,
      collapsed: T.collapsed,
    };
    return this._gt;
  }

  _updateGear(fm) {
    const A = this.actions, T = this._gearTiming();
    const pos = clamp(fm?.gearPos ?? (fm?.controls?.gear === 0 ? 0 : 1), 0, 1);
    const dmg = fm?.damage || {};
    const gs = fm?.gearState || [];
    if (!this._gearIdx) {
      const spec = fm?.spec?.gear || [];
      const find = (re, i) => { const k = spec.findIndex((g) => re.test(g?.name || '')); return k >= 0 ? k : i; };
      this._gearIdx = { nose: find(/nose/i, 0), left: find(/left/i, 1), right: find(/right/i, 2) };
    }
    const comp = (key) => gs[this._gearIdx[key]]?.compression || 0;
    const set = (key, dkey, range, stroke, c) => {
      const a = A[key];
      let t;
      if (dmg[dkey] === 'collapsed') t = T.collapsed;
      else if (pos < 0.999) t = pos * T.down;
      else t = range[0] + (range[1] - range[0]) * clamp(c / stroke, 0, 1);
      if (a) a.time = t;
      const show = pos > 0.001 || dmg[dkey] === 'collapsed';
      for (const o of this.gearParts[key]) o.visible = show;
    };
    set('nose', 'noseGear', T.nose, T.noseStroke, comp('nose'));
    set('left', 'leftGear', T.main, T.mainStroke, comp('left'));
    set('right', 'rightGear', T.main, T.mainStroke, comp('right'));
  }

  _updateDoor(dt, fm) {
    const v = fm?.vel || [0, 0, 0], spd = Math.hypot(v[0], v[1], v[2]);
    const onGround = fm?.onGround !== false;
    if (spd > 1.5 || !onGround) this.doorWanted = null;
    const parked = onGround && spd < 0.5 && !fm?.engineRunning && !!fm?.controls?.parkingBrake;
    const want = this.doorWanted ?? parked;
    this.doorPos = approach(this.doorPos, want ? 1 : 0, dt / 4);
    if (this.actions.door) this.actions.door.time = LJ35_MODEL.t.door[0] + (LJ35_MODEL.t.door[1] - LJ35_MODEL.t.door[0]) * this.doorPos;
  }

  // cabin door: open / close on request (closes by itself once the aircraft moves)
  toggleDoor() {
    this.doorWanted = this.doorPos < 0.5;
    return this.doorWanted;
  }

  _hinge(h, ang) {
    if (!h) return;
    h.obj.quaternion.copy(h.q0).multiply(this._q.setFromAxisAngle(h.axis, h.sign * ang));
  }

  _updateSurfaces(fm) {
    const s = fm?.surf || { aileron: 0, elevator: 0, rudder: 0 }, S = this.surfaces;
    const flapMax = this.spec?.flapMaxDeg || 40;
    const flap = (fm?.flap || 0) * flapMax * DEG;
    this._hinge(S.flapL, flap);
    this._hinge(S.flapR, flap);
    // Learjet 35A travel (approx.): aileron ±16°, elevator 15° up / 12° down, rudder ±22°
    const ail = (s.aileron || 0) * 16 * DEG;
    this._hinge(S.aileronL, ail);
    this._hinge(S.aileronR, ail);
    const el = (s.elevator || 0) * (s.elevator > 0 ? 15 : 12) * DEG;
    this._hinge(S.elevatorL, el);
    this._hinge(S.elevatorR, el);
    this._hinge(S.rudder, (s.rudder || 0) * 22 * DEG);
    const sb = clamp(fm?.speedbrakePos ?? fm?.controls?.speedbrake ?? 0, 0, 1);
    for (const sp of this.spoilers) {
      sp.pivot.visible = sb > 0.01;
      sp.flap.rotation.x = -sb * 45 * DEG;
    }
  }

  _updateFans(dt, r) {
    if (!dt) return;
    const n1 = r.n1, n2 = r.n2;
    for (const f of this.fans) {
      const pct = (f.hp ? (Array.isArray(n2) ? n2[f.engine] : n2) : (Array.isArray(n1) ? n1[f.engine] : n1)) || 0;
      f.angle = (f.angle + dt * (pct / 100) * (f.hp ? 55 : 38)) % (Math.PI * 2);
      f.obj.quaternion.copy(f.q0).multiply(this._q.setFromAxisAngle(f.axis, f.angle));
    }
  }

  // ---------- views ----------
  setInterior(inside) {
    this.inside = !!inside;
    PIT_DARK.value = this.inside ? 1 : 0;
    if (this.glassMat) {
      this.glassMat.opacity = inside ? 0.05 : 0.6;
      if (this.glassMat.envMapIntensity !== undefined) this.glassMat.envMapIntensity = inside ? 0.25 : 1.4;
    }
    if (this.spr) for (const k in this.spr) { const s = this.spr[k]; s.scale.setScalar(s.userData.size * (inside ? 0.25 : 1)); }
  }

  // ---------- damage ----------
  resetDamage() {
    this.fx?.reset();
  }

  // free GPU resources (main.js falls back to the Cessna if the jet fails to load)
  dispose() {
    this.scene?.remove(this.root);
    if (this.fx) for (const m of [this.fx.particles?.mesh, this.fx.marks?.mesh]) if (m) this.scene?.remove(m);
    const seen = new Set();
    this.root.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
      for (const m of [].concat(o.material || [])) {
        if (seen.has(m)) continue;
        seen.add(m);
        for (const k in m) if (m[k]?.isTexture && !seen.has(m[k])) { seen.add(m[k]); m[k].dispose(); }
        m.dispose();
      }
    });
    this.mixer?.stopAllAction();
  }

  // ---------- seats (cockpit view) ----------
  nextSeat() {
    this.seatIndex = (this.seatIndex + 1) % this.seats.length;
    const st = this.seats[this.seatIndex];
    this.eye.copy(st.eye);
    return st;
  }

  // ---------- cockpit interaction ----------
  pointer(type, raycaster, event) {
    return this.cockpit?.pointer(type, raycaster, event) || { consumed: false, cursor: '', label: '' };
  }

  guide(prefix) {
    return this.cockpit?.guide(prefix) ?? null;
  }
}
