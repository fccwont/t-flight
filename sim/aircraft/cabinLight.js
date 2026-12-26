// Cabin light and cabin surfaces, shared by the cockpits.
//
// tools/gltf/cabinlight.mjs stores in every vertex (attribute _lit) how much sky and ground light reaches it through the
// windows and over the walls. Here that replaces the open-air sky light three.js would give: footwells go dark, sills and
// the coaming stay bright, and the sun on a seat lights up the cabin around it. Nothing is guessed by fill lamps.
//
//   const cab = CabinLight.of(cabinRoot, { gain: 1.6 });   // null without baked light
//   cab.dress(cabinRoot, [[/seat/, 'leather'], [/panel/, 'crinkle']]);   // the whole cabin in one go, or one by one:
//   cab.surface(material, 'leather');        // light + real surface (leather, carpet, cloth, headliner, crinkle, plastic, metal)
//   cab.surface(material, { base: 'plastic', rects: [[u0, v0, u1, v1, 'leather'], ...] }); // one texture sheet, several
//                                            // surfaces: rectangles on the picture (0..1 from its top left corner)
//   cab.light(material);                     // light only (dials, labels, screens)
//   cab.update(aircraftRoot, world);         // every frame while the cabin is drawn
//
// Geometry without _lit reads 0 = black: only patch materials whose meshes were baked or adopted.
import * as THREE from 'three';

const DETAIL = new URL('../../assets/textures/cabin_detail.webp', import.meta.url).href, SIZE = 512;
// layer, tile (m), bump, roughness, roughness swing, brightness swing
export const KINDS = {
  leather: [0, 0.17, 0.6, 0.52, 0.3, 0.08],
  carpet: [1, 0.32, 1.1, 1.0, 0.0, 0.35],
  cloth: [2, 0.16, 0.8, 0.95, 0.1, 0.22],
  headliner: [2, 0.09, 0.35, 0.97, 0.05, 0.1],
  crinkle: [3, 0.11, 0.55, 0.66, 0.22, 0.05],
  plastic: [3, 0.2, 0.22, 0.5, 0.2, 0.03],
  metal: [4, 0.45, 0.25, 0.38, 0.35, 0.06],
};
let _tex = null;
// the detail strip (one 512 px square under the other: normal x, normal y, roughness) as a texture array
function detailTexture() {
  if (_tex) return _tex;
  const n = 5, data = new Uint8Array(SIZE * SIZE * 4 * n); for (let i = 0; i < data.length; i += 4) { data[i] = data[i + 1] = data[i + 2] = 128; data[i + 3] = 255; }
  const t = (_tex = new THREE.DataArrayTexture(data, SIZE, SIZE, n));
  t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = SIZE; c.height = SIZE * n; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); data.set(x.getImageData(0, 0, SIZE, SIZE * n).data); t.needsUpdate = true; }; im.src = DETAIL;
  return t;
}

const VS = 'attribute vec4 _lit;\nvarying vec4 vLit;\nvarying vec3 vCabP, vCabN;\n';
const FS = `varying vec4 vLit; varying vec3 vCabP, vCabN;
uniform vec3 uCabUp, uCabSun, uCabGain;
`;
const FD = `#ifdef CAB_DETAIL
uniform sampler2DArray uCabTex; uniform sampler2D uCabMask; uniform vec4 uCabA[8]; uniform vec2 uCabB[8]; uniform mat3 normalMatrix;
vec3 cabD; vec3 cabU, cabV; vec4 cabA; vec2 cabB;
void cabDetail() {
  int k = 0;
  #ifdef USE_MAP
    k = int(texture2D(uCabMask, vMapUv).r * 255. + .5);
  #endif
  cabA = uCabA[k]; cabB = uCabB[k];
  vec3 n = abs(vCabN), p = vCabP / cabA.y; vec2 q;
  if (n.y > n.x && n.y > n.z) { q = p.xz; cabU = vec3(1., 0., 0.); cabV = vec3(0., 0., 1.); }
  else if (n.x > n.z) { q = p.zy; cabU = vec3(0., 0., 1.); cabV = vec3(0., 1., 0.); }
  else { q = p.xy; cabU = vec3(1., 0., 0.); cabV = vec3(0., 1., 0.); }
  cabD = textureGrad(uCabTex, vec3(q, cabA.x), dFdx(q), dFdy(q)).rgb;
}
#endif
`;
// lights_fragment_maps with the sky seen through the windows instead of the whole sky
// (cabSky: the eye takes most of the blue out of skylight indoors; max: with multisampling a varying is also read just outside its triangle and can fall below 0, pow() makes that NaN)
const LIGHT = `
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && defined( STANDARD )
  vec3 cabL = pow(max(vLit.rgb, vec3(0.)), vec3(uCabGain.z)); float cabOpen = min(1., cabL.r + cabL.g), cabNear = vLit.a * vLit.a;
  vec3 cabSky = textureLod(envMap, envMapRotation * uCabUp, ENVMAP_MAX_LOD).rgb, cabGnd = textureLod(envMap, envMapRotation * -uCabUp, ENVMAP_MAX_LOD).rgb;
  cabSky = mix(vec3(dot(cabSky, vec3(0.2126, 0.7152, 0.0722))), cabSky, 0.5);
  iblIrradiance += PI * envMapIntensity * uCabGain.x * (cabL.r * cabSky + cabL.g * cabGnd) + uCabSun * cabL.b * mix(0.6, 1., cabNear);
  irradiance *= min(1., cabOpen * uCabGain.x);
  float cabNV = saturate(dot(geometryNormal, geometryViewDir)), cabV0 = min(1., cabOpen * 1.6);
  radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * uCabGain.y * saturate(pow(cabNV + cabV0, exp2(-16. * material.roughness - 1.)) - 1. + cabV0);
#endif`;

export class CabinLight {
  // gain: how far the camera opens up for the cabin; soft: the eye's own adaptation, 1 = true contrast (footwells black
  // next to the sunlit apron), 0.6 = dark corners stay readable the way a pilot sees them
  constructor({ gain = 1.1, soft = 0.6, sun = 0.35, floor = 0.032 } = {}) {
    this.u = { up: { value: new THREE.Vector3(0, 1, 0) }, sun: { value: new THREE.Color(0, 0, 0) }, gain: { value: new THREE.Vector3(gain, 1, 2 * soft) } };
    this.sunShare = sun; this.floor = floor; this.mats = new Set(); this._c = new THREE.Color();
  }

  // a CabinLight if the cabin was baked, else null (then the cockpit keeps its old settings)
  static of(root, o) { let n = 0; root.traverse((q) => { if (q.geometry?.attributes?._lit) n++; }); return n ? new CabinLight(o) : null; }

  light(m, spec = 1) { return this._patch(m, null, spec); }

  // kind: a name of KINDS, or { base, rects: [[u0, v0, u1, v1, kind, overrides?], ...] }; over: { rough, tile, bump }
  surface(m, kind, over = {}) {
    const row = (name, o = {}) => { const k = [...KINDS[name]]; if (o.tile) k[1] = o.tile; if (o.bump != null) k[2] = o.bump; if (o.rough != null) k[3] = o.rough; return k; };
    const base = typeof kind === 'string' ? kind : kind.base, rows = [row(base, over)], N = 128, mask = typeof kind === 'string' ? null : new Uint8Array(N * N);
    if (mask) for (const [u0, v0, u1, v1, name, o] of kind.rects || []) {
      const r = row(name, o), j = JSON.stringify(r); let i = rows.findIndex((x) => JSON.stringify(x) === j); if (i < 0) { if (rows.length === 8) throw new Error('at most 8 surfaces per sheet'); i = rows.push(r) - 1; }
      for (let y = Math.max(0, Math.round(v0 * N)); y < Math.min(N, Math.round(v1 * N)); y++) mask.fill(i, y * N + Math.max(0, Math.round(u0 * N)), y * N + Math.min(N, Math.round(u1 * N)));
    }
    m.roughness = rows[0][3]; return this._patch(m, { rows, mask, N }, 1);
  }

  // FlightGear sheets are painted for a renderer without real light: the grey factor of the material goes (a clear hue
  // stays), and painted black gets the 3-4 % that real black paint, rubber and plastic reflect (FLOOR, not on screens)
  _patch(m, k, spec) {
    if (this.mats.has(m) || !m.isMeshStandardMaterial) return m;
    this.mats.add(m); m.userData.noWorld = true; m.envMapIntensity = spec;
    if (m.map && !m.userData.keepColor) { const c = m.color, hi = Math.max(c.r, c.g, c.b), lo = Math.min(c.r, c.g, c.b); if (hi > 0.02) { if (hi - lo < 0.35 * hi) c.setScalar(1); else c.multiplyScalar(1 / hi); } }
    const floor = m.userData.floor ?? (m.emissiveMap || m.userData.display ? 0 : this.floor);
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m), u = this.u, base = prev === THREE.Material.prototype.onBeforeCompile ? null : prev;
    if (k) m.defines = { ...(m.defines || {}), CAB_DETAIL: 1 };
    let own = null;
    if (k) {
      const A = [], B = []; for (let i = 0; i < 8; i++) { const r = k.rows[i] || k.rows[0]; A.push(new THREE.Vector4(r[0], r[1], r[2], r[4])); B.push(new THREE.Vector2(r[5], r[3])); }
      const t = new THREE.DataTexture(k.mask || new Uint8Array(1), k.mask ? k.N : 1, k.mask ? k.N : 1, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
      own = { uCabTex: { value: detailTexture() }, uCabMask: { value: t }, uCabA: { value: A }, uCabB: { value: B } };
    }
    m.onBeforeCompile = (sh, r) => {
      base?.call(m, sh, r);
      Object.assign(sh.uniforms, { uCabUp: u.up, uCabSun: u.sun, uCabGain: u.gain }); if (own) Object.assign(sh.uniforms, own);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VS).replace('void main() {', 'void main() {\nvLit = _lit; vCabP = position; vCabN = normal;'); // (begin_vertex is not always there: moving parts bring their own)
      let f = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FS).replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + FD).replace('#include <lights_fragment_maps>', LIGHT);
      if (floor) f = f.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb += (1. - diffuseColor.rgb) * ' + floor.toFixed(4) + ';');
      if (k) f = f.replace('#include <map_fragment>', '#include <map_fragment>\ncabDetail(); diffuseColor.rgb *= 1. + cabB.x * (cabD.b - 0.5) * 2.;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(cabB.y + cabA.w * (cabD.b - 0.5), 0.05, 1.);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + normalMatrix * (cabU * (cabD.r - 0.5) + cabV * (cabD.g - 0.5)) * cabA.z * 2. * (1. - smoothstep(1.5, 4., length(vViewPosition))));');
      sh.fragmentShader = f;
    };
    m.customProgramCacheKey = () => (base && key ? key() : '') + '|cabin' + (k ? 'D' : '') + floor;
    m.needsUpdate = true; return m;
  }

  // material pass of a whole baked cabin. rules: [[regex on "material name | texture name", surface kind, overrides], ...],
  // the first match wins, null = leave alone; every other baked material gets light(). Glass is left to the caller.
  dress(root, rules = []) {
    const done = new Set();
    root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh) || !o.geometry?.attributes?._lit) return;
      for (const m of [].concat(o.material)) {
        if (done.has(m) || this.mats.has(m) || !m.isMeshStandardMaterial || m.blending === THREE.AdditiveBlending || (m.transparent && !m.map && m.opacity < 0.6)) continue;
        done.add(m); const n = `${m.name || ''}|${m.map?.name || ''}`, r = rules.find(([re]) => re.test(n));
        if (r && r[1] === null) continue; if (r) this.surface(m, r[1], r[2]); else { m.roughness = Math.min(m.roughness, 0.55); this.light(m); }
      }
    });
    return done;
  }

  // meshes made in code (labels, levers, screen frames) were not in the file that was baked: they take the light of the
  // nearest baked surfaces, and their materials are switched over. root = the baked cabin, list = meshes or groups; call
  // once, after everything is in place
  adopt(root, list) {
    const C = 0.08, grid = new Map(), key = (x, y, z) => ((x + 512) << 20) ^ ((y + 512) << 10) ^ (z + 512), inv = new THREE.Matrix4(), M = new THREE.Matrix4(), N = new THREE.Matrix3(), p = new THREE.Vector3(), n = new THREE.Vector3(); let S = [];
    root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
    root.traverse((o) => {
      const g = o.geometry, L = g?.attributes?._lit; if (!o.isMesh || o.isBatchedMesh || !L || o.userData.adopted || o.material?.transparent) return;
      const P = g.attributes.position, Q = g.attributes.normal; M.multiplyMatrices(inv, o.matrixWorld); N.getNormalMatrix(M); const step = Math.max(1, Math.floor(P.count / 40000));
      for (let i = 0; i < P.count; i += step) { p.fromBufferAttribute(P, i).applyMatrix4(M); n.fromBufferAttribute(Q, i).applyMatrix3(N).normalize(); const k = key(Math.floor(p.x / C), Math.floor(p.y / C), Math.floor(p.z / C)), j = S.length; S.push(p.x, p.y, p.z, n.x, n.y, n.z, L.getX(i), L.getY(i), L.getZ(i), L.getW(i)); (grid.get(k) || grid.set(k, []).get(k)).push(j); }
    });
    if (!S.length) return 0; let done = 0;
    for (const top of [].concat(list)) top?.traverse?.((o) => {
      const g = o.geometry; if (!o.isMesh || !g?.attributes?.position || g.attributes._lit) return;
      const P = g.attributes.position, Q = g.attributes.normal, out = new Uint8Array(P.count * 4); M.multiplyMatrices(inv, o.matrixWorld); N.getNormalMatrix(M);
      for (let i = 0; i < P.count; i++) {
        p.fromBufferAttribute(P, i).applyMatrix4(M); if (Q) n.fromBufferAttribute(Q, i).applyMatrix3(N).normalize(); else n.set(0, 0, 0);
        const cx = Math.floor(p.x / C), cy = Math.floor(p.y / C), cz = Math.floor(p.z / C); let w = 0, a = 0, b = 0, c = 0, d = 0;
        for (let r = 1; r < 6 && w < 1e-6; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) for (const j of grid.get(key(cx + x, cy + y, cz + z)) || []) {
          const dd = (S[j] - p.x) ** 2 + (S[j + 1] - p.y) ** 2 + (S[j + 2] - p.z) ** 2, q = Math.max(0.03, S[j + 3] * n.x + S[j + 4] * n.y + S[j + 5] * n.z) / (dd * dd + 1e-6); w += q; a += q * S[j + 6]; b += q * S[j + 7]; c += q * S[j + 8]; d += q * S[j + 9];
        }
        w = 255 / (w || 1); out[i * 4] = a * w; out[i * 4 + 1] = b * w; out[i * 4 + 2] = c * w; out[i * 4 + 3] = d * w;
      }
      if (o.geometry.userData.shared) o.geometry = g.clone(); o.geometry.setAttribute('_lit', new THREE.BufferAttribute(out, 4, true)); o.userData.adopted = true; done++;
      for (const m of [].concat(o.material)) if (m.isMeshStandardMaterial && m.blending !== THREE.AdditiveBlending && !(m.transparent && !m.map && m.opacity < 0.6)) this.light(m);
    });
    return done;
  }

  // root: the aircraft (its up axis decides which part of the sky the windows show); sunlight reaches the cabin only
  // while the sun stands above the horizon of the wings
  update(root, world, gain) {
    if (gain != null) this.u.gain.value.x = gain;
    if (root) this.u.up.value.set(0, 1, 0).transformDirection(root.matrixWorld);
    const s = world?.sun, c = this._c.setRGB(0, 0, 0);
    if (s) { const d = s.position && s.target ? this._d || (this._d = new THREE.Vector3()) : null; if (d) d.copy(s.position).sub(s.target.position).normalize(); const h = d ? Math.max(0, d.dot(this.u.up.value)) : 0.5; c.copy(s.color).multiplyScalar(s.intensity * this.sunShare * (0.35 + 0.65 * h) * (s.shadow ? Math.max(0.05, s.shadow.intensity ?? 1) : 1)); }
    this.u.sun.value.copy(c);
  }
}
