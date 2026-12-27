// Exterior "paint look" shared by every civil aircraft on flight.html (applied by main.js after the aircraft loaded,
// before the warm-up). The FlightGear / glTF exteriors were plain MeshStandardMaterial with one roughness per
// material: matte, evenly lit, no sky in the paint. This upgrades them in place (same material objects, so liveries,
// look modules and world shader hooks keep working):
//  - clear-coated paint (MeshPhysicalMaterial clearcoat lobe: sharp sun glint + sky / ground reflection at grazing
//    angles), base roughness from the texel: glossy black windows, satin grey wing / fairing paint
//  - bare metal from the texel colour on engines (inlet lips, exhaust cones), chrome oleo struts, rubber tyres
//  - per-vertex ambient occlusion baked once on the GPU at load (≈ 50–200 ms): gear bays, engine inlets / fans,
//    wing root, flap tracks, under the fuselage. Free at runtime (one vertex attribute).
//  - scene.environment bound per material with its own envMapIntensity (three ignores the per-material value with
//    scene.environment: every material got the same 0.8)
// Cost (Iris Xe, 1080p): clearcoat = one more GGX lobe + one env fetch on aircraft pixels only; no new passes, no
// render targets at runtime, 4 shader variants. Same on every preset. ?paint=0 turns it off (A/B checks).
import * as THREE from 'three';

const GLASS = /glass|window|canopy|visor|transparent|windshield/i;
const GEAR = /gear|wheel|tyre|tire|strut|oleo|brake/i;
const ENGINE = /engine|nacelle|cowl|fan|pod|cfm|rr_|exhaust|nozzle|reverser/i;
const MISC = /^atlas|static|extra|misc|^col$|black|dark|metal|titan|plastic|rubber|wire|copper|axle|antenna|deic/i;
// interior / cockpit material names in glbs that keep the cabin inside the exterior model (Learjet)
const INSIDE = /dash|dial|clock|altimeter|airspeed|leather|fabric|carpet|wood|cabin|cockpit_metal|throttle|interior|seat|panel|radar|glow|light$|^light|^material/i;

const MODE = { paint: 0, engine: 1, gear: 2, misc: 3 };
const DBG = /[?&]paintdbg/.test(location.search);

// fragment: per-texel paint / metal / rubber split (linear colour). Runs after metalnessmap_fragment.
const FRAG_SURF = /* glsl */ `
  float pLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float pMx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), pMn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float pSat = (pMx - pMn) / max(pMx, 1e-3);
  float pGrey = 1.0 - smoothstep(0.06, 0.16, pSat);
  float pDark = 1.0 - smoothstep(0.012, 0.045, pLum);       // windows, black walkways, de-ice boots, tyres
  float pCoat = 1.0;
  // object-space micro breakup of the roughness (no bump: bumped paint reads as sand)
  float pN = fract(sin(dot(floor(vPaintPos * 1.7), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  #if PAINT_MODE == 0
    // paint: glossy coat everywhere; satin under the coat on the low-saturation mid greys (wing / belly / fairings)
    float pSatin = pGrey * smoothstep(0.05, 0.12, pLum) * (1.0 - smoothstep(0.32, 0.55, pLum));
    roughnessFactor = mix(roughnessFactor, 0.5, pSatin);
    roughnessFactor = mix(roughnessFactor, 0.16, pDark);
    pCoat = 1.0 - 0.55 * pSatin;
    #ifdef USE_MAP
    {
      // cabin windows: small grey features inside white paint (the FG skins paint them light grey -> silver beads).
      // 4 taps one window-width away: a different colour all around -> dark glass
      const float D = 0.007;
      vec3 c0 = diffuseColor.rgb;
      float nb = step(0.12, distance(texture2D(map, vMapUv + vec2(D, 0.0)).rgb, c0)) + step(0.12, distance(texture2D(map, vMapUv - vec2(D, 0.0)).rgb, c0))
               + step(0.12, distance(texture2D(map, vMapUv + vec2(0.0, D)).rgb, c0)) + step(0.12, distance(texture2D(map, vMapUv - vec2(0.0, D)).rgb, c0));
      float pWin = step(2.5, nb) * pGrey * (1.0 - smoothstep(0.3, 0.5, pLum));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.008, 0.011, 0.014), pWin);
      roughnessFactor = mix(roughnessFactor, 0.05, pWin);
    }
    #endif
  #elif PAINT_MODE == 1
    // engine: bare metal on the neutral greys (inlet lip, exhaust cone / sleeve), dark fan face, painted cowls coated
    float pMetal = pGrey * smoothstep(0.08, 0.2, pLum) * (1.0 - smoothstep(0.5, 0.72, pLum));
    metalnessFactor = mix(metalnessFactor, 0.9, pMetal);
    roughnessFactor = mix(roughnessFactor, 0.26 + 0.08 * pN, pMetal);
    roughnessFactor = mix(roughnessFactor, 0.42, pDark);
    metalnessFactor = mix(metalnessFactor, 0.45, pDark);
    pCoat = (1.0 - pMetal) * (1.0 - pDark);
  #elif PAINT_MODE == 2
    // gear: chrome on the bright neutral parts (oleo struts), rubber on the near-black, painted legs in between
    float pChrome = pGrey * smoothstep(0.32, 0.55, pLum);
    float pRubber = 1.0 - smoothstep(0.02, 0.06, pLum);
    metalnessFactor = mix(mix(0.1, 1.0, pChrome), 0.0, pRubber);
    roughnessFactor = mix(mix(0.42, 0.14, pChrome), 0.86, pRubber);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62), pChrome * 0.5);
    pCoat = 0.0;
  #else
    // misc parts (bays, actuators, antennas, fairing atlas): satin, light neutral greys become dull metal
    float pMetal = pGrey * smoothstep(0.14, 0.3, pLum) * (1.0 - smoothstep(0.6, 0.85, pLum));
    metalnessFactor = max(metalnessFactor, 0.55 * pMetal);
    roughnessFactor = mix(roughnessFactor, 0.4, pMetal);
    pCoat = 0.0;
  #endif
  roughnessFactor = clamp(roughnessFactor * (0.92 + 0.16 * pN), 0.05, 1.0);
  #ifdef PAINT_DBG
    diffuseColor.rgb = vec3(0.8) * (1.0 - vPaintAo * 0.0) ; metalnessFactor = 0.0; roughnessFactor = 1.0; pCoat = 0.0;
  #endif
`;

const FRAG_COAT = /* glsl */ `
  #ifdef USE_CLEARCOAT
    material.clearcoat *= pCoat;
  #endif
`;

// baked AO: all indirect light (sky / env / hemisphere), most of the direct (the shadow map is too coarse for bays)
export const FRAG_AO = /* glsl */ `
  {
    float pAo = vPaintAo;
    reflectedLight.indirectDiffuse *= pAo;
    reflectedLight.indirectSpecular *= pAo * pAo;
    reflectedLight.directDiffuse *= mix(1.0, pAo, 0.55);
    reflectedLight.directSpecular *= mix(1.0, pAo, 0.8);
    #ifdef USE_CLEARCOAT
      clearcoatSpecularIndirect *= pAo * pAo;
      clearcoatSpecularDirect *= mix(1.0, pAo, 0.8);
    #endif
    #ifdef PAINT_DBG
      reflectedLight.indirectDiffuse = vec3(0.0); reflectedLight.directDiffuse = vec3(0.0); reflectedLight.directSpecular = vec3(0.0); reflectedLight.indirectSpecular = vec3(0.0);
      totalEmissiveRadiance = vec3(pAo * pAo * 0.12);
    #endif
  }
`;

// MeshStandardMaterial -> MeshPhysicalMaterial in place (keeps the object, its maps, userData, hooks)
function toPhysical(m) {
  if (m.isMeshPhysicalMaterial) return m;
  const t = new THREE.MeshPhysicalMaterial();
  for (const k of Object.keys(t)) {
    if (k === 'uuid' || k === 'name' || k === 'userData') continue;
    if (!(k in m) || k.startsWith('_') || k === 'type' || k === 'isMeshPhysicalMaterial') m[k] = t[k];
  }
  m.defines = { ...(m.defines || {}), STANDARD: '', PHYSICAL: '' };
  Object.setPrototypeOf(m, THREE.MeshPhysicalMaterial.prototype);
  t.dispose();
  return m;
}

function classify(m, mesh, only) {
  if (only && !only.test(m.name || '')) return null;
  const n = `${m.name || ''} ${m.map?.name || ''} ${mesh?.name || ''}`;
  if (m.transparent && (GLASS.test(n) || (!m.map && m.opacity < 0.6))) return 'glass';
  if (m.transparent || m.userData.role || m.userData.noPaint) return null;
  if (INSIDE.test(m.name || '')) return null;
  if (GEAR.test(n)) return 'gear';
  if (ENGINE.test(n)) return 'engine';
  if (MISC.test(m.name || '')) return 'misc';
  return 'paint';
}

function hookShader(m, mode) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.() || '';
  m.onBeforeCompile = function (sh, r) {
    prev?.call(this, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aoOcc;\nvarying float vPaintAo;\nvarying vec3 vPaintPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaintAo = 1.0 - aoOcc;\nvPaintPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n#define PAINT_MODE ${MODE[mode]}${DBG ? '\n#define PAINT_DBG' : ''}\nvarying float vPaintAo;\nvarying vec3 vPaintPos;`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + FRAG_SURF)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + FRAG_COAT)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + FRAG_AO);
  };
  m.customProgramCacheKey = () => prevKey + '|paint' + mode;
  m.needsUpdate = true;
}

// -------------------------------------------------------------------------------------------------------------
// GPU vertex AO bake: K depth maps of the airframe (orthographic, Fibonacci sphere directions) packed into one R32F
// atlas, then one point per vertex tests its visibility against all of them (cosine weighted) and the result is
// read back into an `aoBake` attribute. Runs once at load; nothing stays on the GPU.
const K_SIDE = 7, TILE = 384;

function collect(root, skip) {
  // root-space positions / normals of every opaque mesh (skinned meshes in their current pose)
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const parts = [];
  const p = new THREE.Vector3(), nv = new THREE.Vector3(), M = new THREE.Matrix4(), N3 = new THREE.Matrix3();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh || !o.geometry?.attributes?.position || skip(o)) return;
    const g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal, n = pos.count;
    if (n < 3) return;
    const P = new Float32Array(n * 3), Nn = new Float32Array(n * 3);
    let bm = null, hid = null;
    if (o.isSkinnedMesh && o.skeleton && !o.skeleton.bones.length && o.skeleton.boneMatrices && g.attributes.skinIndex) {
      // FGRig (sim/f22/fgrig.js): the parts' matrices are its own; a part that is not shown has scale 0: stays without shade
      const B = o.skeleton.boneMatrices, nb = B.length / 16, W = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld); bm = []; hid = new Uint8Array(n);
      for (let b = 0; b < nb; b++) bm.push(new THREE.Matrix4().multiplyMatrices(W, new THREE.Matrix4().fromArray(B, b * 16)));
    } else if (o.isSkinnedMesh && o.skeleton && g.attributes.skinIndex) {
      o.skeleton.update();
      const bones = o.skeleton.bones, bi = o.skeleton.boneInverses;
      bm = bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld).multiply(o.bindMatrixInverse).multiply(b.matrixWorld).multiply(bi[i]).multiply(o.bindMatrix));
    } else M.multiplyMatrices(inv, o.matrixWorld);
    const sI = g.attributes.skinIndex, sW = g.attributes.skinWeight;
    let lastB = -1;
    for (let i = 0; i < n; i++) {
      if (bm) {
        // dominant bone (the airliner rigs are rigid: one bone per vertex)
        let b = sI.getX(i), w = sW.getX(i);
        for (let c = 1; c < 4; c++) { const wc = sW.getComponent(i, c); if (wc > w) { w = wc; b = sI.getComponent(i, c); } }
        if (b !== lastB) { M.copy(bm[b] || bm[0]); N3.getNormalMatrix(M); lastB = b; }
        if (hid && Math.abs(M.elements[0]) + Math.abs(M.elements[1]) + Math.abs(M.elements[2]) < 1e-6) hid[i] = 1;
      } else if (i === 0) N3.getNormalMatrix(M);
      p.fromBufferAttribute(pos, i).applyMatrix4(M);
      P[i * 3] = p.x; P[i * 3 + 1] = p.y; P[i * 3 + 2] = p.z;
      if (nor) { nv.fromBufferAttribute(nor, i).applyMatrix3(N3).normalize(); Nn[i * 3] = nv.x; Nn[i * 3 + 1] = nv.y; Nn[i * 3 + 2] = nv.z; }
    }
    const opaque = ![].concat(o.material).some((m) => m?.transparent && !m.alphaTest);
    parts.push({ mesh: o, P, N: Nn, n, hid, index: g.index, groups: g.groups, opaque, hasN: !!nor });
  });
  return parts;
}

export function bakeVertexAO(renderer, root, { skip = () => false, strength = 1 } = {}) {
  const t0 = performance.now();
  const parts = collect(root, skip);
  if (!parts.length) return 0;
  // occluder geometry (opaque parts, root space)
  let triV = 0;
  for (const q of parts) if (q.opaque) triV += q.index ? q.index.count : q.n;
  const occ = new Float32Array(triV * 3);
  let w = 0;
  const box = new THREE.Box3();
  for (const q of parts) {
    if (!q.opaque) continue;
    const ix = q.index;
    const cnt = ix ? ix.count : q.n;
    for (let k = 0; k < cnt; k++) {
      const v = ix ? ix.getX(k) : k;
      occ[w++] = q.P[v * 3]; occ[w++] = q.P[v * 3 + 1]; occ[w++] = q.P[v * 3 + 2];
    }
  }
  for (const q of parts) for (let i = 0; i < q.n; i++) box.expandByPoint(new THREE.Vector3(q.P[i * 3], q.P[i * 3 + 1], q.P[i * 3 + 2]));
  const C = box.getCenter(new THREE.Vector3()), R = Math.max(1, box.getSize(new THREE.Vector3()).length() / 2);
  const occG = new THREE.BufferGeometry();
  occG.setAttribute('position', new THREE.BufferAttribute(occ, 3));
  const depthMat = new THREE.ShaderMaterial({
    uniforms: { uC: { value: C }, uD: { value: new THREE.Vector3() }, uR: { value: R } },
    vertexShader: 'uniform vec3 uC; uniform vec3 uD; uniform float uR; varying float vT; void main() { vT = (2.0 * uR - dot(position - uC, uD)) / (4.0 * uR); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float vT; void main() { gl_FragColor = vec4(vT, 0.0, 0.0, 1.0); }',
    side: THREE.DoubleSide,
  });
  const occMesh = new THREE.Mesh(occG, depthMat);
  occMesh.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(occMesh);
  const K = K_SIDE * K_SIDE, AW = K_SIDE * TILE;
  const atlas = new THREE.WebGLRenderTarget(AW, AW, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  const cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.01, 4 * R);
  const dirs = [], mats = [];
  const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  const prevAuto = renderer.autoClear, prevSM = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.autoClear = false;
  renderer.setClearColor(0xffffff, 1);
  renderer.setRenderTarget(atlas);
  atlas.scissorTest = true;
  for (let k = 0; k < K; k++) {
    // Fibonacci sphere, slightly favouring the upper hemisphere (sky light dominates)
    const y = 1 - (2 * (k + 0.5)) / K, r = Math.sqrt(1 - y * y), ph = k * 2.399963;
    const d = new THREE.Vector3(Math.cos(ph) * r, y, Math.sin(ph) * r).normalize();
    dirs.push(d);
    cam.position.copy(C).addScaledVector(d, 2 * R);
    cam.up.set(Math.abs(d.y) > 0.95 ? 1 : 0, Math.abs(d.y) > 0.95 ? 0 : 1, 0);
    cam.lookAt(C);
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    mats.push(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    depthMat.uniforms.uD.value.copy(d);
    const tx = (k % K_SIDE) * TILE, ty = Math.floor(k / K_SIDE) * TILE;
    atlas.viewport.set(tx, ty, TILE, TILE); atlas.scissor.set(tx, ty, TILE, TILE);
    renderer.setRenderTarget(atlas);
    renderer.clear(true, true, false);
    renderer.render(sc, cam);
  }
  atlas.scissorTest = false;
  const tA = performance.now();
  atlas.viewport.set(0, 0, AW, AW);
  // gather: one point per vertex
  let NV = 0;
  for (const q of parts) NV += q.n;
  const GW = 1024, GH = Math.ceil(NV / GW);
  const gp = new Float32Array(NV * 3), gn = new Float32Array(NV * 3), gc = new Float32Array(NV * 2);
  let o = 0;
  for (const q of parts) {
    gp.set(q.P, o * 3); gn.set(q.N, o * 3);
    for (let i = 0; i < q.n; i++) { const c = o + i; gc[c * 2] = ((c % GW) + 0.5) / GW * 2 - 1; gc[c * 2 + 1] = (Math.floor(c / GW) + 0.5) / GH * 2 - 1; }
    q.off = o; o += q.n;
  }
  const ptsG = new THREE.BufferGeometry();
  ptsG.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  ptsG.setAttribute('nrm', new THREE.BufferAttribute(gn, 3));
  ptsG.setAttribute('cell', new THREE.BufferAttribute(gc, 2));
  const gatherMat = new THREE.ShaderMaterial({
    uniforms: { uAtlas: { value: atlas.texture }, uM: { value: mats }, uD: { value: dirs }, uC: { value: C }, uR: { value: R } },
    vertexShader: `attribute vec3 nrm; attribute vec2 cell; varying vec3 vP; varying vec3 vN;
      void main() { vP = position; vN = nrm; gl_PointSize = 1.0; gl_Position = vec4(cell, 0.0, 1.0); }`,
    fragmentShader: `uniform sampler2D uAtlas; uniform mat4 uM[${K}]; uniform vec3 uD[${K}]; uniform vec3 uC; uniform float uR; varying vec3 vP; varying vec3 vN;
      void main() {
        bool hasN = length(vN) > 0.5;
        vec3 n = hasN ? normalize(vN) : vec3(0.0);
        float bias = uR * 0.004;
        // both sides of the normal (FG skins have flipped / double-sided faces): the more open side wins
        float a1 = 0.0, w1 = 0.0, a2 = 0.0, w2 = 0.0;
        for (int k = 0; k < ${K}; k++) {
          vec3 d = uD[k];
          float c = hasN ? dot(n, d) : 1.0;
          vec3 p = vP + (c >= 0.0 ? n : -n) * bias * 2.0;
          vec4 cl = uM[k] * vec4(p, 1.0);
          vec2 uv = cl.xy * 0.5 + 0.5;
          vec2 tile = vec2(float(k - (k / ${K_SIDE}) * ${K_SIDE}), float(k / ${K_SIDE}));
          float s = texture2D(uAtlas, (tile + clamp(uv, 0.0, 1.0)) / ${K_SIDE}.0).r * 4.0 * uR;
          float t = 2.0 * uR - dot(p - uC, d);
          float vis = step(t, s + bias);
          float w = abs(c);
          if (c >= 0.0) { a1 += w * vis; w1 += w; } else { a2 += w * vis; w2 += w; }
        }
        float v1 = w1 > 0.0 ? a1 / w1 : 1.0, v2 = w2 > 0.0 ? a2 / w2 : 1.0;
        // trust the normal unless its side is shut (a flipped exterior skin looks into the fuselage: ~0)
        gl_FragColor = vec4(hasN ? (v1 < 0.1 && v2 > v1 ? v2 : v1) : 0.5 * (v1 + v2), 0.0, 0.0, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const pts = new THREE.Points(ptsG, gatherMat);
  pts.frustumCulled = false;
  const sc2 = new THREE.Scene();
  sc2.add(pts);
  const gRT = new THREE.WebGLRenderTarget(GW, GH, { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  renderer.setRenderTarget(gRT);
  renderer.setClearColor(0xffffff, 1);
  renderer.clear(true, false, false);
  renderer.render(sc2, cam);
  const tB = performance.now();
  const px = new Uint8Array(GW * GH * 4);
  renderer.readRenderTargetPixels(gRT, 0, 0, GW, GH, px);
  const tC = performance.now();
  renderer.setRenderTarget(prevRT);
  renderer.setClearColor(prevClear, prevAlpha);
  renderer.autoClear = prevAuto;
  renderer.shadowMap.enabled = prevSM;
  // attributes: visibility -> AO (open surfaces ~0.85-1 -> 1; bays / inlets ~0.2 -> dark), lightly smoothed by
  // averaging duplicated vertices of the same position (FG meshes are split at every UV seam)
  for (const q of parts) {
    const a = new Float32Array(q.n);
    for (let i = 0; i < q.n; i++) {
      const v = px[(q.off + i) * 4] / 255;
      const ao = Math.min(1, v * 1.18);
      a[i] = q.hid?.[i] ? 0 : strength * (1 - ao * ao * (3 - 2 * ao)); // stored as occlusion: a missing attribute (0) = open
    }
    q.mesh.geometry.setAttribute('aoOcc', new THREE.BufferAttribute(a, 1));
  }
  { let mn = 1, sm = 0; for (let i = 0; i < NV; i++) { const v = px[i * 4] / 255; mn = Math.min(mn, v); sm += v; } console.log(`AO bake: collect+depth ${(tA - t0).toFixed(0)} gather ${(tB - tA).toFixed(0)} read ${(tC - tB).toFixed(0)} ms; ${NV} verts, ${triV / 3} tris, R ${R.toFixed(1)}, vis min ${mn.toFixed(2)} mean ${(sm / NV).toFixed(3)}`); }
  atlas.dispose(); gRT.dispose(); occG.dispose(); ptsG.dispose(); depthMat.dispose(); gatherMat.dispose();
  return performance.now() - t0;
}

// -------------------------------------------------------------------------------------------------------------
// root: the exterior Object3D. opts: { renderer, kind, skip(mesh) -> true to leave a mesh alone, ao: bool }
export function applyPaintLook(root, { renderer, kind = '', skip = () => false, ao = true, only = null } = {}) {
  if (!root || /[?&]paint=0/.test(location.search)) return null;
  const t0 = performance.now();
  const env = []; // [material, envMapIntensity at full strength]
  const seen = new Map();
  const meshes = [];
  root.traverse((o) => {
    if (!o.isMesh || skip(o)) return;
    let any = false;
    for (const m of [].concat(o.material)) {
      if (!m || !m.isMeshStandardMaterial) continue;
      if (!seen.has(m)) seen.set(m, classify(m, o, only));
      const mode = seen.get(m);
      if (mode && mode !== 'glass') any = true;
    }
    if (any) meshes.push(o);
  });
  // baked occlusion attribute (meshes without it read 0 = fully open)
  let bakeMs = 0;
  if (ao && renderer) {
    try { bakeMs = bakeVertexAO(renderer, root, { skip }); }
    catch (e) { console.warn('paintLook: AO bake failed', e); }
  }
  let n = 0;
  for (const [m, mode] of seen) {
    if (!mode) continue;
    n++;
    if (mode === 'glass') {
      // windshield / cabin glass: dark, smooth, strong sky reflection
      Object.assign(m, { roughness: 0.03, metalness: 0 });
      env.push([m, 1.4]);
      continue;
    }
    toPhysical(m);
    if (mode === 'paint') {
      Object.assign(m, { clearcoat: 0.8, clearcoatRoughness: 0.06, metalness: Math.min(m.metalness, 0.05) });
      m.roughness = THREE.MathUtils.clamp(m.roughness, 0.3, 0.55);
      // real white paint is ~0.8 albedo: the FG skins at 1.0 clipped in the tone curve and flattened the shading
      m.color.multiplyScalar(0.86);
      env.push([m, 1.2]);
    } else if (mode === 'engine') {
      Object.assign(m, { clearcoat: 0.7, clearcoatRoughness: 0.07, metalness: Math.min(m.metalness, 0.1) });
      m.roughness = THREE.MathUtils.clamp(m.roughness, 0.3, 0.5);
      m.color.multiplyScalar(0.88);
      env.push([m, 1.1]);
    } else if (mode === 'gear') {
      env.push([m, 0.9]);
    } else env.push([m, 0.7]);
    hookShader(m, mode);
  }
  bindSky(env, meshes, root, renderer);
  const ms = performance.now() - t0;
  console.log(`paintLook ${kind}: ${n} materials, ${meshes.length} meshes, AO bake ${bakeMs.toFixed(0)} ms, total ${ms.toFixed(0)} ms`);
  return { materials: n, meshes: meshes.length, bakeMs };
}

// scene.environment for every material of env ([material, strength], honours envMapIntensity). Whichever of the meshes is drawn first in
// a frame looks after it: a single one can be hidden or out of sight, and then the paint kept a sky that no longer exists and went black
export function bindSky(env, meshes, root, renderer) {
  let tex = null, kk = -1;
  const bind = (scene) => {
    const e = scene.environment, k = scene.environmentIntensity ?? 1;
    if (e === tex && k === kk) return;
    const first = !tex;
    tex = e; kk = k;
    for (const [m, base] of env) {
      m.envMap = e; m.envMapIntensity = base * k;
      if (first) m.needsUpdate = true;
    }
  };
  for (const o of meshes) {
    const prev = o.onBeforeRender;
    o.onBeforeRender = function (r, scene, ...rest) { prev?.call(this, r, scene, ...rest); bind(scene); };
  }
  // bind right away too (warm-up compiles with the env)
  if (renderer && root.parent) {
    let sc = root; while (sc.parent) sc = sc.parent;
    if (sc.isScene && sc.environment) bind(sc);
  }
}
