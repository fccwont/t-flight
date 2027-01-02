// The jets seen from outside (military page, called once after the paint scheme). The FlightGear fighters bring colour pictures only: a
// panel joint was a painted line, bare steel shone like paint, and all jets stood in one even light. Worked out here while loading:
//  - relief: a normal map made from the colour picture on the graphics card. Thin dark lines and dots become joints and rivets; streaks
//    darker than the paint around them are rougher (alpha). Again for every paint scheme (skins.js calls root.userData.onSkin)
//  - bare metal around the engines, by place on the airframe (JETS[id].bare, metres in the frame of the model: x right, y up, z aft)
//  - open shade baked per corner (paintLook.js bakeVertexAO): wheel wells, intakes, under the wings; all jets, also those with own maps
//  - the light of the sky bound per material with its own strength
// ?paint=0 turns it off (comparisons), ?reliefdbg=1 shows the normal map as colour.
import * as THREE from 'three';
import { bakeVertexAO, bindSky, FRAG_AO } from '../aircraft/paintLook.js';

const DBG = /[?&]reliefdbg/.test(location.search);
// skin: materials with the paint pictures; rough: the paint (matt grey 0.6, half-gloss 0.45); deep: strength of the relief; calm: the picture is a hard
// compressed jpg, coloured specks close up: colour from a softer level, light and dark from the sharp one; bare: GLSL, share of bare metal at p;
// steel: colour of the bare metal is darkened / tinted by this
const JETS = {
  f15: { skin: /^f15_paint/, rough: 0.54, deep: 0.5, calm: true, bare: 'step(4.35, p.z) * step(abs(p.x), 1.62) * step(p.y, 0.62)' },
  f16: { skin: /^f16_paint/, rough: 0.55, deep: 0.45 },
  f14: { skin: /^f14_(side|tb)/, rough: 0.5, deep: 0.5, bare: 'step(6.55, p.z) * step(abs(p.x), 2.35) * step(p.y, -0.42)' },
  f18: { skin: /^(fuselage|wing-stab|rudder)$/, rough: 0.32, deep: 0.35, calm: true, bare: 'step(6.75, p.z) * step(abs(p.x), 1.12) * step(p.y, 0.7)' },
  a10: { skin: /^a10_(paint|detail)/, rough: 0.6, deep: 0.45 },
  su35: { skin: /^su35_paint/, rough: 0.47, deep: 0.5, bare: 'step(16.95, p.z) * step(abs(p.x), 2.15) * step(p.y, 0.5) * step(0.62, abs(p.x))' },
  mig29: { skin: /^mig29_[12]$/, rough: 0.5, deep: 0.28, bare: 'step(4.75, p.z) * step(abs(p.x), 1.5) * step(p.y, 0.1) * step(0.2, abs(p.x))' },
};

// ---------------------------------------------------------------- colour picture -> normal map + wear
const VS = 'varying vec2 v; void main() { v = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FS = /* glsl */ `
  varying vec2 v; uniform sampler2D uT; uniform vec2 uPx; uniform float uK;
  float lum(vec2 q, float lod) { return dot(textureLod(uT, q, lod).rgb, vec3(0.2126, 0.7152, 0.0722)); }
  // depth of a joint: how much darker the point is than the paint on both sides of it (an edge between two colours has one side only)
  float groove(vec2 q) {
    float c = sqrt(lum(q, 0.0)), h = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 d = (i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(0.0, 1.0) : i == 2 ? vec2(0.7, 0.7) : vec2(0.7, -0.7)) * uPx * 3.0;
      h = max(h, min(sqrt(lum(q + d, 0.0)), sqrt(lum(q - d, 0.0))) - c);
    }
    return smoothstep(0.03, 0.10, h) * (1.0 - smoothstep(0.17, 0.30, h)); // (what is much darker is lettering, not a joint)
  }
  void main() {
    float l = groove(v - vec2(uPx.x, 0.0)), r = groove(v + vec2(uPx.x, 0.0)), a = groove(v - vec2(0.0, uPx.y)), b = groove(v + vec2(0.0, uPx.y));
    vec3 n = normalize(vec3((r - l) * uK, (b - a) * uK, 1.0));
    float w = sqrt(lum(v, 1.0)) - sqrt(lum(v, 5.0));
    gl_FragColor = vec4(n * 0.5 + 0.5, clamp(0.5 - w * 2.2 + 0.3 * groove(v), 0.0, 1.0));
  }`;
let quad = null;
function relief(renderer, map, max, deep) {
  const im = map.image, w0 = im?.width || 1024, h0 = im?.height || 1024, k = Math.min(1, max / Math.max(w0, h0)), W = Math.round(w0 * k), H = Math.round(h0 * k);
  if (!quad) {
    const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { uT: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: 0.75 } }, depthTest: false, depthWrite: false });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    quad = { m, s: new THREE.Scene(), c: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) }; const o = new THREE.Mesh(g, m); o.frustumCulled = false; quad.s.add(o);
  }
  const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: map.wrapS, wrapT: map.wrapT, anisotropy: 4 });
  quad.m.uniforms.uT.value = map; quad.m.uniforms.uPx.value.set(1 / W, 1 / H); quad.m.uniforms.uK.value = deep;
  const old = renderer.getRenderTarget(), auto = renderer.autoClear, xr = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(rt); renderer.render(quad.s, quad.c); renderer.setRenderTarget(old); renderer.autoClear = auto; renderer.shadowMap.enabled = xr;
  quad.m.uniforms.uT.value = null; rt.texture.channel = map.channel; rt.texture.userData.rt = rt; return rt.texture;
}

// ---------------------------------------------------------------- surfaces
const PARS = 'varying float vPaintAo; varying vec3 vJetP;\n';
// noise on the airframe, 2 octaves: cleaned and weathered patches
const NOISE = /* glsl */ `
float jh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float jn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(jh(i), jh(i + vec3(1, 0, 0)), f.x), mix(jh(i + vec3(0, 1, 0)), jh(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(jh(i + vec3(0, 0, 1)), jh(i + vec3(1, 0, 1)), f.x), mix(jh(i + vec3(0, 1, 1)), jh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
`;
const CALM = /* glsl */ `
  #ifdef USE_MAP
  { vec3 a = max(texture2D(map, vMapUv).rgb, vec3(1e-3)), b = texture2D(map, vMapUv, 2.0).rgb; const vec3 w = vec3(0.2126, 0.7152, 0.0722);
    diffuseColor.rgb *= b * (dot(a, w) / max(dot(b, w), 1e-3)) / a; }
  #endif
`;
const skinGL = (bare) => /* glsl */ `
  {
    vec3 p = vJetP;
    float jN = jn(p * 1.3) * 0.6 + jn(p * 4.7 + 7.0) * 0.4;
    #ifdef USE_NORMALMAP
      float jW = texture2D(normalMap, vNormalMapUv).a - 0.5;
    #else
      float jW = 0.0;
    #endif
    float jB = ${bare || '0.0'};
    // paint: worn smoother in places, rougher where dirt streaks run
    roughnessFactor = clamp(roughness + (jN - 0.5) * 0.16 + jW * 0.45, 0.28, 0.9);
    metalnessFactor = 0.0;
    if (jB > 0.0) { // bare titanium and steel round the engines: a little brown and blue from the heat, dull and shiny panels
      float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 st = mix(diffuseColor.rgb, vec3(l) * mix(vec3(1.10, 1.0, 0.88), vec3(0.92, 0.98, 1.08), jn(p * 2.1 + 3.0)), 0.6) * 1.5;
      diffuseColor.rgb = mix(diffuseColor.rgb, clamp(st, 0.05, 0.62), jB);
      metalnessFactor = 0.82 * jB;
      roughnessFactor = mix(roughnessFactor, clamp(0.36 + (jN - 0.5) * 0.22 + jW * 0.35, 0.2, 0.7), jB);
    }
  }
`;
// undercarriage, bays, stores, small parts (a mixture of parts in shared pictures): gloss paint on the light ones, dull metal between, rubber
const PARTS = /* glsl */ `
  {
    float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
    float grey = 1.0 - smoothstep(0.08, 0.2, (mx - mn) / max(mx, 1e-3)), mid = grey * smoothstep(0.06, 0.13, l) * (1.0 - smoothstep(0.26, 0.42, l));
    roughnessFactor = mix(roughnessFactor, 0.38, smoothstep(0.36, 0.55, l));
    roughnessFactor = mix(roughnessFactor, 0.4, mid); metalnessFactor = max(metalnessFactor, 0.6 * mid);
    roughnessFactor = mix(0.88, roughnessFactor, smoothstep(0.012, 0.04, l));
  }
`;

function hook(m, body, key) {
  const prev = m.onBeforeCompile, k0 = m.customProgramCacheKey?.() || '';
  m.onBeforeCompile = function (sh, r) {
    prev?.call(this, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aoOcc; attribute vec3 aJetP;\n' + PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaintAo = 1.0 - aoOcc; vJetP = aJetP;');
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS + (body ? NOISE : ''));
    if (body) f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + body);
    f = f.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + FRAG_AO + (DBG ? '\n#ifdef USE_NORMALMAP\ntotalEmissiveRadiance = texture2D(normalMap, vNormalMapUv).rgb * 0.5; reflectedLight.directDiffuse *= 0.0; reflectedLight.indirectDiffuse *= 0.0;\n#endif' : ''));
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => k0 + '|jet' + key; m.needsUpdate = true;
}

// ac: the loaded aircraft (root, cockpit), id: aircraft, gfx: quality settings
export function applyJetLook(ac, id, { renderer, quality = 'high', skip = () => false } = {}) {
  if (/[?&]paint=0/.test(location.search)) return null; // (jets without a line in JETS bring own maps: shade and sky light only)
  const t0 = performance.now(), J = JETS[id], root = ac.root, inside = ac.cockpit?.group, meshes = [], mats = new Map(), env = [];
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), M = new THREE.Matrix4(), v = new THREE.Vector3(), cg = J && ac.cfg?.cg ? new THREE.Vector3(0, ac.cfg.cg[1], ac.cfg.cg[2]) : new THREE.Vector3();
  const walk = (o) => {
    if (o === inside) return;
    if (o.isMesh && o.geometry?.attributes?.position && !skip(o)) {
      const L = [].concat(o.material); let any = false;
      for (const m of L) if (m?.isMeshStandardMaterial && !m.transparent && !m.userData.noLook) { any = true; mats.set(m, J?.skin.test(m.name || '') ? 'skin' : J ? 'part' : 'own'); }
      if (any) {
        meshes.push(o);
        if (J && !o.geometry.attributes.aJetP) { // place on the airframe in the rest pose
          const P = o.geometry.attributes.position, a = new Float32Array(P.count * 3); M.multiplyMatrices(inv, o.matrixWorld);
          for (let i = 0; i < P.count; i++) v.fromBufferAttribute(P, i).applyMatrix4(M).add(cg).toArray(a, i * 3);
          o.geometry.setAttribute('aJetP', new THREE.BufferAttribute(a, 3));
        }
      }
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  if (!meshes.length) return null;
  let ao = 0; const set = new Set(meshes);
  if (quality !== 'low') try { ao = bakeVertexAO(renderer, root, { skip: (o) => !set.has(o), strength: J ? 1 : 0.8 }); } catch (e) { console.warn('jetLook: shade', e); }
  for (const [m, kind] of mats) {
    if (kind === 'skin') { m.roughness = J.rough; m.metalness = 0; env.push([m, 1.15]); hook(m, (J.calm ? CALM : '') + skinGL(J.bare), 'skin' + id); }
    else if (kind === 'part') { env.push([m, 0.95]); hook(m, m.map ? PARTS : '', m.map ? 'part' : 'ao'); }
    else { env.push([m, m.envMapIntensity ?? 1]); hook(m, '', 'ao'); }
  }
  bindSky(env, meshes, root, renderer);
  // relief of the paint pictures; schemes come in later or change in the menu
  const maps = new Map(), max = quality === 'medium' ? 2048 : 4096;
  const dress = () => {
    if (quality === 'low') return;
    const used = new Set();
    for (const [m, kind] of mats) if (kind === 'skin' && m.map?.image) {
      let n = maps.get(m.map); if (!n) maps.set(m.map, (n = relief(renderer, m.map, max, J.deep)));
      used.add(m.map); const first = !m.normalMap; m.normalMap = n; m.normalScale.setScalar(1); if (first) m.needsUpdate = true;
    }
    for (const [k, n] of maps) if (!used.has(k)) { n.userData.rt.dispose(); maps.delete(k); }
  };
  if (J) { dress(); root.userData.onSkin = dress; }
  console.log(`jetLook ${id}: ${mats.size} materials, ${meshes.length} meshes, shade ${ao.toFixed(0)} ms, ${maps.size} reliefs, total ${(performance.now() - t0).toFixed(0)} ms`);
  return { dress };
}
