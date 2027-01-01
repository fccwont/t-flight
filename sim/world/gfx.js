// Graphics presets shared by flight.html and f22.html: GPU detection ("Auto"), renderer + post chain setup,
// dynamic resolution. Presets: auto | low | medium | high | ultra. `tier` is the world/aircraft quality string the
// rest of the code understands ('low' | 'medium' | 'high').
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SSAOPass } from './post.js';

// The far shadow cascade is a zero-intensity directional light (World.sunFar, always directional shadow #1 when
// present); shaderlib samples its map itself. Stop three from also running PCF + the BRDF for it in every lit pixel.
{
  const C = THREE.ShaderChunk;
  const a = '#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )\n\t\tdirectionalLightShadow';
  const b = 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#endif\n\t\tRE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const skip = '( defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 1 )';
  if (C.lights_fragment_begin.includes(a) && C.lights_fragment_begin.includes(b)) {
    C.lights_fragment_begin = C.lights_fragment_begin
      .replace(a, `#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS ) && !${skip}\n\t\tdirectionalLightShadow`)
      .replace(b, b.replace('RE_Direct(', `#if !${skip}\n\t\tRE_Direct(`) + '\n\t\t#endif');
  } else console.warn('gfx: lights_fragment_begin layout changed; far-cascade light not skipped');
}

// Shadow edges: four fixed bilinear taps instead of five rotated by per-pixel noise (grain without temporal filtering).
{
  const C = THREE.ShaderChunk, s = C.shadowmap_pars_fragment, i = s.indexOf('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;'), j = s.indexOf(') * 0.2;', i);
  if (i > 0 && j > i && i < s.indexOf('SHADOWMAP_TYPE_VSM')) {
    const tap = (x, y) => `texture( shadowMap, vec3( shadowCoord.xy + radius * vec2( ${x}, ${y} ), shadowCoord.z ) )`;
    C.shadowmap_pars_fragment = s.slice(0, i) + `shadow = 0.25 * ( ${tap('-0.125', '-0.35')} + ${tap('0.35', '-0.125')} + ${tap('0.125', '0.35')} + ${tap('-0.35', '0.125')} );` + s.slice(j + 8);
  } else console.warn('gfx: shadow chunk layout changed; default PCF kept');
}

// Local lights (cockpit floods, landing / taxi lights, afterburner glow, fire…) stay in the scene at intensity 0 most of
// the time, and three still runs the full BRDF for each of them in every lit pixel of every material (terrain included;
// ~20 ms on an Iris Xe in the F-22 cockpit). Skip a light when it is off (uniform branch: coherent, no recompiles) or
// when the pixel is out of its range.
{
  const C = THREE.ShaderChunk;
  let s = C.lights_fragment_begin;
  const re = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n\t}\n\t#pragma unroll_loop_end';
  const wrap = (light) => {
    const head = `${light} = ${light}s[ i ];`;
    const a = s.indexOf(head), b = s.indexOf(re, a);
    if (a < 0 || b < 0) return false;
    s = s.slice(0, a) + head + `\n\t\tif ( ${light}.color.r + ${light}.color.g + ${light}.color.b > 0.0 ) {` + s.slice(a + head.length, b) +
      'if ( directLight.visible ) ' + re.replace('\n\t}', '\n\t\t}\n\t}') + s.slice(b + re.length);
    return true;
  };
  if (wrap('spotLight') && wrap('pointLight')) C.lights_fragment_begin = s;
  else console.warn('gfx: lights_fragment_begin layout changed; local-light skip not applied');
}

// Tone curve (THREE.CustomToneMapping, applied by the composer's OutputPass): a camera-like response (Uchimura 2017) with a
// straight middle, a short toe and a soft shoulder, so white paint in the sun reads white and shade keeps its depth. Light far
// over the range loses some colour, as it does on a sensor (lamps, the sun's disc).
{
  const C = THREE.ShaderChunk, stub = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (C.tonemapping_pars_fragment.includes(stub)) {
    C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace(stub, `vec3 CustomToneMapping( vec3 color ) {
	vec3 x = max( color * toneMappingExposure, 0.0 );
	float pk = max( x.r, max( x.g, x.b ) );
	x = mix( x, vec3( pk ), 0.4 * ( 1.0 - 1.0 / ( 1.0 + 0.3 * max( pk - 1.0, 0.0 ) ) ) );
	const float m = 0.22, S0 = 0.532;
	vec3 toe = m * pow( x / m, vec3( 1.33 ) ), sh = 1.0 - ( 1.0 - S0 ) * exp( ( S0 - x ) / ( 1.0 - S0 ) );
	return mix( mix( toe, x, smoothstep( 0.0, m, x ) ), sh, step( S0, x ) );
}`);
  } else console.warn('gfx: tonemapping chunk layout changed; tone curve not applied');
}

// Cockpit display canvases (MFDs, glass gauges): redrawn + re-uploaded several times a second. Their 2D-canvas raster
// runs on the GPU too (Skia), and at 1536–2048 px per screen it cost ~50 ms per frame on an Iris Xe in the F-22.
// Resolution-independent renderers size their canvas with pitPx(); the cheaper presets halve it.
export const PIT = { screenScale: 1 };
// 2D canvases in software (CPU raster). Cockpit displays redraw a few canvases every frame; an accelerated canvas
// handed to WebGL forces a cross-context GPU sync on each upload (measured on an Iris Xe: 737 flight deck 32 -> 13 ms
// GPU per frame, F-22 ~55 ms), while the CPU raster of a display page costs well under a millisecond. Procedural
// textures (getImageData / putImageData heavy) also build faster. ?gpucanvas restores the default. A canvas that lies on the
// page itself and never goes into WebGL (head-up display, target names) asks for { willReadFrequently: false }: painted by the
// GPU process instead of the main thread (~10 ms per frame on an Iris Xe laptop).
if (!/[?&]gpucanvas/.test(location.search)) {
  const f = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opts) {
    return f.call(this, type, type === '2d' ? { willReadFrequently: true, ...(opts || {}) } : opts);
  };
}
export const pitPx = (n) => Math.max(64, Math.round(n * PIT.screenScale));

// Cockpit displays at the size they have on the screen. A page of 829 x 829 for a glass that covers 130 pixels took 9 ms of the
// F-22's frame (drawing 6, upload 3) sixteen times a second. Now a display gets about 1.8 texels per pixel, in steps, and its full
// size again as soon as the pilot looks closely.   j = { cv, ctx, tex, w, h }: w / h change, read them at every drawing.
//   watchDisplay(j, mesh)   once: notes when the mesh was last drawn (j.seen) and how big (j.px, diagonal in pixels)
//   fitDisplay(j)           right before drawing the page; true = the canvas has a new size (and is empty)
//   coarse(j)               the glass has grown on the screen (zoom, head forward): this page should be drawn next
const DSTEP = [1, 0.8, 0.62, 0.48, 0.38], _dc = new THREE.Vector3(), _dp = new THREE.Vector3(), _ds = new THREE.Vector2();
export function watchDisplay(j, mesh) {
  const prev = mesh.onBeforeRender; j.watch = true; j.seen ||= 0; // (prev: the first cockpit binds the sky light there)
  mesh.onBeforeRender = function (r, sc, cam, ...a) {
    prev.call(this, r, sc, cam, ...a); j.seen = performance.now(); if (!cam.isPerspectiveCamera) return;
    const g = mesh.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    const d = _dc.copy(g.boundingSphere.center).applyMatrix4(mesh.matrixWorld).distanceTo(_dp.setFromMatrixPosition(cam.matrixWorld)), H = r.getRenderTarget()?.height || r.getDrawingBufferSize(_ds).y;
    j.px = (g.boundingSphere.radius * mesh.matrixWorld.getMaxScaleOnAxis() / Math.max(0.05, d)) * cam.projectionMatrix.elements[5] * H;
  };
}
const _step = (j) => {
  j.W ||= j.w; j.H ||= j.h; const now = j.k || 1, need = (j.px * 1.8) / Math.hypot(j.W, j.H); let s = 1;
  for (const q of DSTEP) if (q >= need * (q < now ? 1.12 : 1)) s = q; // (smaller only with some margin: no going to and fro)
  return s;
};
export const coarse = (j) => !!j.px && (j.k || 1) < 1 && _step(j) > j.k;
export function fitDisplay(j) {
  if (!j.px) return false; const s = _step(j); if (s === (j.k || 1)) return false;
  j.k = s; j.w = j.cv.width = Math.round(j.W * s); j.h = j.cv.height = Math.round(j.H * s); j.tex.dispose(); return true;
}

export const PRESETS = ['auto', 'low', 'medium', 'high', 'ultra'];
export const PRESET_NAMES = { auto: 'Otomatik', low: 'Düşük', medium: 'Orta', high: 'Yüksek', ultra: 'Ultra' };

// Integrated / mobile GPUs: Intel (UHD, Iris Xe, Arc *mobile* still discrete-ish → only "Arc" is excluded), AMD APUs
// ("Radeon(TM) Graphics", "Vega N Graphics"), Apple, Qualcomm, ARM, software renderers.
export function detectGPU() {
  let name = '';
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    name = (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER)) || '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (e) { /* ignore */ }
  const soft = /SwiftShader|llvmpipe|Software|Basic Render/i.test(name);
  const integrated = soft || (/Intel/i.test(name) && !/Arc\(TM\) A\d{3}/i.test(name)) || /Radeon\(TM\) (Vega|Graphics)|Vega \d+ Graphics|Apple|Adreno|Mali|PowerVR|Qualcomm/i.test(name);
  return { name, integrated, soft };
}

// Every knob that differs between presets. World / aircraft code reads `tier`; the rest is applied here or by World.
const BASE = {
  low: { tier: 'low', scaleMax: 1, scaleMin: 0.6, msaa: 0, fxaa: true, bloom: 'night', shafts: false, heat: false,
    shadowMap: 1024, farShadow: 0, farMap: 0, cloudScale: 0.18, cloudSteps: 16, smallShadowR: 0.35, airportDetail: 6000, maxAniso: 2 },
  medium: { tier: 'medium', scaleMax: 1, scaleMin: 0.67, msaa: 2, fxaa: false, bloom: 'night', shafts: false, heat: false,
    shadowMap: 2048, farShadow: 1700, midShadow: 420, farMap: 2048, cloudScale: 0.28, cloudSteps: 28, smallShadowR: 0.12, airportDetail: 9000 },
  high: { tier: 'high', scaleMax: 1, scaleMin: 0.75, msaa: 4, fxaa: false, bloom: 'always', shafts: false, heat: true, ssao: true,
    shadowMap: 4096, farShadow: 2600, midShadow: 520, farMap: 3072, cloudScale: 0.42, cloudSteps: 40, smallShadowR: 0, airportDetail: 16000 },
  ultra: { tier: 'high', scaleMax: 1.5, scaleMin: 0.85, msaa: 4, fxaa: false, bloom: 'always', shafts: true, heat: true, ssao: true,
    shadowMap: 4096, farShadow: 2600, midShadow: 520, farMap: 3072, cloudScale: 0.42, cloudSteps: 40, smallShadowR: 0, airportDetail: 30000 },
};
// Auto on an integrated GPU (tuned on an Iris Xe laptop at 1080p): the medium world, FXAA instead of MSAA, a smaller
// far shadow box, cheaper clouds, dynamic resolution 60–100 %.
const AUTO_IGPU = { ...BASE.medium, terrainN: 128, terrainK: 0.85, msaa: 0, fxaa: true, scaleMin: 0.6, shadowMap: 2048, farShadow: 1400, midShadow: 400, farMap: 2048,
  cloudScale: 0.22, cloudSteps: 20, smallShadowR: 0.2, airportDetail: 7000, maxAniso: 4 };

// settings: { quality, renderScale ('auto' | 0.5..1) }. Old saves ('low' / 'medium' / 'high') keep working.
export function resolveGfx(settings, gpu = detectGPU()) {
  let preset = PRESETS.includes(settings.quality) ? settings.quality : 'auto';
  let P;
  if (preset === 'auto') P = { ...(gpu.integrated ? AUTO_IGPU : BASE.high), auto: gpu.integrated ? 'igpu' : 'dgpu' };
  else P = { ...BASE[preset] };
  P.preset = preset;
  P.gpu = gpu;
  // fixed render scale chosen by the user: no dynamic resolution
  const rs = settings.renderScale;
  if (rs != null && rs !== 'auto' && isFinite(+rs)) { P.scaleMax = P.scaleMin = Math.min(Math.max(+rs, 0.5), 1.5); P.dynRes = false; }
  else P.dynRes = P.scaleMin < P.scaleMax;
  P.dpr = Math.min(window.devicePixelRatio || 1, 2);
  PIT.screenScale = P.tier === 'high' ? 1 : 0.5;
  return P;
}

// three looks up the shader of a material again (0.1 ms: some 250 values and a long text key) whenever something about it has changed
// since the last draw. In an airliner that happened about 25 times in every frame without any need:
// 1. see-through two-sided panes are drawn twice, back and front. One pass is enough for glass, propeller discs and trails; a
//    material that does need two asks for it with userData.twoPass
Object.defineProperty(THREE.Material.prototype, 'forceSinglePass', { configurable: true, get() { return !this.userData?.twoPass; }, set() {} });
// 2. one material on objects of different kinds (fixed, moving, batched, instanced): every further kind gets a twin. That is an object
//    which inherits all values of the material, so there is nothing to keep in step, but has its own place in three's cache
function twinMaterials(renderer) {
  const draw = renderer.renderBufferDirect; let id = -1;
  const twin = (mat, K) => {
    const t = Object.create(mat, { id: { value: id-- } }); t._listeners = undefined;
    if (K.filter(Boolean).length === 1) mat.addEventListener('dispose', () => { for (const m of K) if (m && m !== mat) m.dispose(); });
    return t;
  };
  renderer.renderBufferDirect = function (cam, scene, geo, mat, o, group) {
    if (!mat.isShaderMaterial && !mat.isMeshDistanceMaterial) {
      const A = geo.attributes, k = (o.isBatchedMesh ? 1 : o.isSkinnedMesh ? 2 : o.isInstancedMesh ? (o.instanceColor ? 4 : 3) : 0) + (A.color?.itemSize === 4 ? 8 : 0) + (A.tangent ? 16 : 0) + (geo.morphAttributes.position ? 32 : 0);
      let K = mat.__kinds; if (K === undefined) { K = mat.__kinds = []; K[k] = mat; }
      mat = K[k] || (K[k] = twin(mat, K));
    }
    return draw.call(this, cam, scene, geo, mat, o, group);
  };
}

// A part of the world that is hidden (airfields far away, the carrier, a waiting tanker) rests: three goes through all objects in every
// frame to bring their matrices up to date, 3 ms for 3800 of them, and more than half of them belonged to such parts
export function restHidden(g) {
  if (!g || g.userData.rests) return g; g.userData.rests = true; const f = g.updateMatrixWorld;
  g.updateMatrixWorld = function (force) { if (this.visible || force) f.call(this, force); }; return g;
}

// Renderer: reversed float depth (keeps early-Z: the heavy terrain shader is not run for hidden pixels — the
// logarithmic depth buffer wrote gl_FragDepth and cost ~2-3x GPU time on integrated GPUs). Falls back to log depth.
export function createRenderer(canvas, P) {
  const probe = document.createElement('canvas').getContext('webgl2');
  const clip = !!probe?.getExtension('EXT_clip_control');
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  const reversed = clip;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: !reversed, reversedDepthBuffer: reversed, powerPreference: 'high-performance' });
  P.reversedDepth = reversed;
  // graphics process gone (out of memory, driver reset): reload by itself once, otherwise say so instead of a black screen
  canvas.addEventListener('webglcontextlost', () => {
    const last = +sessionStorage.getItem('tflight.gpulost') || 0;
    if (Date.now() - last > 180000) { sessionStorage.setItem('tflight.gpulost', Date.now()); location.reload(); return; }
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;z-index:999;display:flex;flex-direction:column;gap:16px;align-items:center;justify-content:center;background:#16181b;color:#fff;font:15px/1.5 system-ui;text-align:center;padding:24px';
    d.textContent = 'Ekran kartının belleği yetmedi. Tarayıcıdaki diğer sekmeleri kapatıp yeniden yükle; olmazsa Ayarlar → Grafik kalitesini Düşük yap.';
    const b = document.createElement('button'); b.textContent = 'Yeniden yükle'; b.style.cssText = 'padding:9px 18px;font:inherit;cursor:pointer'; b.onclick = () => location.reload();
    d.append(b); document.body.append(d);
  });
  // anisotropic filtering is costly on integrated GPUs: cap it (textures ask for 8–16)
  if (P.maxAniso) { const f = renderer.capabilities.getMaxAnisotropy.bind(renderer.capabilities); renderer.capabilities.getMaxAnisotropy = () => Math.min(P.maxAniso, f()); }
  P.scale = P.scaleMax;
  renderer.setPixelRatio(P.dpr * P.scale);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.CustomToneMapping; // the camera curve above
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  // opaque objects front-to-back (three's default sorts by material first): the cockpit is drawn before the terrain
  // behind it, so early-Z rejects the heavy terrain / world shading under the panel and canopy frame
  renderer.setOpaqueSort((a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id);
  if (!/[?&]twins=0/.test(location.search)) twinMaterials(renderer);
  return renderer;
}

// Post chain: scene (HDR, MSAA per preset, float depth) → [heat] → bloom → output (tone map) → [FXAA] → [shafts]
// → extra passes added by the page (grade / CAS sharpening, always last).
export function createComposer(renderer, scene, camera, P, { heat = null, shafts = null } = {}) {
  const pr = renderer.getPixelRatio();
  const rt = new THREE.WebGLRenderTarget(Math.round(innerWidth * pr), Math.round(innerHeight * pr), { type: THREE.HalfFloatType, samples: P.msaa });
  if (P.reversedDepth) {
    rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height, THREE.FloatType);
    rt.resolveDepthBuffer = !!(P.ssao && P.msaa); // SSAO reads the resolved depth
  }
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  // screen-space AO (High / Ultra, needs the float depth texture): half resolution, before bloom / tone mapping
  let ssao = null;
  if (P.ssao && P.reversedDepth && !/[?&]ssao=0/.test(location.search)) composer.addPass((ssao = new SSAOPass(camera)));
  if (heat && P.heat) composer.addPass(heat);
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.15, 0.4, 3.0);
  { // one broken pixel (0 / 0, infinite) in the scene would be spread over the whole picture by the blur and turn it black for a frame
    const hp = bloom.materialHighPassFilter, a = 'vec4 texel = texture2D( tDiffuse, vUv );', b = `${a}\n\t\t\tif ( broken( texel.r ) || broken( texel.g ) || broken( texel.b ) ) texel = vec4( 0.0 ); texel = min( texel, 2e4 );`;
    if (hp.fragmentShader.includes(a)) hp.fragmentShader = hp.fragmentShader.replace('void main() {', 'bool broken( float x ) { return ( floatBitsToUint( x ) & 0x7f800000u ) == 0x7f800000u; }\n\t\tvoid main() {').replace(a, b); else console.warn('gfx: bloom shader changed; broken pixels are not caught');
  }
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  let fxaa = null;
  if (P.fxaa) composer.addPass((fxaa = new FXAAPass()));
  if (shafts && P.shafts) composer.addPass(shafts);
  return { composer, bloom, fxaa, ssao };
}

// Bloom: day bloom (high threshold, low strength) is nearly invisible — on the cheaper presets it only runs at night
// (or while `force`, e.g. an afterburner glow). v = [night strength, night threshold, day strength, day threshold].
export function updateBloom(bloom, P, night, force = false, v = [0.1, 1.2, 0.05, 3.0]) {
  if (!bloom) return;
  bloom.strength = night ? Math.min(v[0], force ? 0.25 : 0.12) : v[2]; // (lamps glow a little; no veil over the picture)
  bloom.threshold = night ? v[1] : v[3];
  bloom.enabled = P.bloom === 'always' || night || force;
}

// half an 8-bit step of noise: no bands in the sky gradient, haze or night glow
export const DITHER = 'c.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;';
// Contrast-adaptive sharpening pass (no colour grade), stronger when the dynamic resolution upscales.
export function createSharpen() {
  const pass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) }, uSharp: { value: 0.3 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uSharp; uniform vec2 uTexel; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb, so = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb, w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;
        vec3 mn = min(c.rgb, min(min(n, so), min(e, w))), mx = max(c.rgb, max(max(n, so), max(e, w)));
        vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));
        c.rgb = clamp(c.rgb + uSharp * amp * (4.0 * c.rgb - n - so - e - w) * 0.25, 0.0, 1.0);
        ${DITHER}
        gl_FragColor = c;
      }`,
  });
  pass.sync = (renderer, P) => {
    const pr = renderer.getPixelRatio();
    pass.uniforms.uTexel.value.set(1 / (innerWidth * pr), 1 / (innerHeight * pr));
    pass.uniforms.uSharp.value = 0.25 + 0.9 * Math.max(0, 1 - P.scale);
  };
  return pass;
}

// Dynamic resolution: render scale between scaleMin and scaleMax driven by the GPU time of the frame (timer queries
// around composer.render when EXT_disjoint_timer_query_webgl2 exists, else the frame time). When the frame is CPU /
// driver bound (GPU time well under the frame time) lowering the resolution would not help, so it is not lowered.
// Steps of ~0.08 keep reallocations rare; probing upward backs off after a failed attempt.
export class DynRes {
  constructor(renderer, composer, P, onChange) {
    Object.assign(this, { renderer, composer, P, onChange, t: 0, n: 0, acc: 0, gAcc: 0, gN: 0, cool: 4, backoff: 4, lastUp: -1e9, clock: 0 });
    const gl = renderer.getContext();
    this.gl = gl;
    this.ext = P.dynRes ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    this.pending = [];
    if (composer) {
      const f = composer.render.bind(composer);
      composer.render = (dt) => {
        // resizing clears the canvas: only right before drawing, or the screen is black until the next frame
        if (this._next != null) { const s = this._next; this._next = null; this._resize(s); }
        let q = null;
        if (this.ext && !this.active && this.pending.length < 4) { q = gl.createQuery(); gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.active = true; }
        try { f(dt); } finally { if (q) { gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.active = false; this.pending.push(q); } }
      };
    }
  }
  disableTimer() { this.ext = null; }
  _poll() {
    const gl = this.gl, ext = this.ext;
    if (!ext && !this.pending.length) return;
    const disjoint = ext ? gl.getParameter(ext.GPU_DISJOINT_EXT) : true;
    while (this.pending.length && gl.getQueryParameter(this.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.pending.shift();
      if (!disjoint) { this.gAcc += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; this.gN++; }
      gl.deleteQuery(q);
    }
  }
  update(dt, paused) {
    const P = this.P;
    this.clock += dt;
    this._poll();
    if (!P.dynRes || paused || dt <= 0 || dt > 0.5) return;
    this.acc += dt; this.n++;
    if ((this.t += dt) < 1.5) return;
    const ms = (this.acc / this.n) * 1000, gms = this.gN >= 5 ? this.gAcc / this.gN : null;
    this.t = this.acc = this.n = this.gAcc = this.gN = 0;
    if ((this.cool -= 1.5) > 0) return;
    // the GPU is the limit when its time is close to the frame time (or unknown)
    // (with vsync a 21 ms GPU frame shows as 33 ms: anything over the 60 Hz budget counts as GPU bound)
    const gpuBound = gms == null || gms > ms * 0.7 || gms > 15;
    const load = gms ?? ms;
    let s = P.scale;
    if ((ms > 1000 / 50 || (gms ?? 0) > 15.5) && gpuBound && s > P.scaleMin + 1e-3) {
      s = Math.max(P.scaleMin, s - (load > 1000 / 30 ? 0.15 : 0.08));
      if (this.clock - this.lastUp < 6) this.backoff = Math.min(60, this.backoff * 2); // the last step up did not hold
    } else if (s < P.scaleMax - 1e-3 && this.clock - this.lastUp > this.backoff && (gms != null ? gms < 11 && gms < ms * 0.8 : ms < 1000 / 58)) {
      s = Math.min(P.scaleMax, s + 0.08);
      this.lastUp = this.clock;
    } else return;
    this.apply(s);
    this.cool = 3;
  }
  apply(s) {
    this.P.scale = s;
    if (this.composer) this._next = s; else this._resize(s);
  }
  _resize(s) {
    const P = this.P;
    const pr = P.dpr * s;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(innerWidth, innerHeight, false);
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(innerWidth, innerHeight); }
    this.onChange?.(s);
  }
}

// Stable light counts. three compiles NUM_POINT_LIGHTS / NUM_SPOT_LIGHTS into every lit program, and a light inside a
// hidden group (the cockpit while in chase view, a lamp switched off with .visible) drops out of the count: switching
// view recompiled every world material (5–10 s freeze on an iGPU). Each local light is mirrored by an always-present
// proxy at the scene root (intensity 0 while its original is hidden); the originals are taken out of rendering via
// their layers. New lights are picked up by a periodic scan (one recompile when one appears).
export class LightPin {
  // fixed: lights that appear later (landing lights of traffic, tanker... loaded in flight) stay off instead of changing the count
  constructor(scene, { fixed = false } = {}) {
    this.scene = scene;
    this.map = new Map();
    this.rig = new THREE.Group();
    this.rig.name = 'lightPin';
    scene.userData.lightPin = this;
    scene.add(this.rig);
    this.t = 0;
    const prev = scene.onBeforeRender;
    scene.onBeforeRender = (...a) => { this.sync(); prev?.apply(scene, a); };
    this.scan();
    this.fixed = fixed;
  }
  scan() {
    this.scene.traverse((o) => {
      // BatchedMesh (cockpit controls / gauges): per-instance culling + sorting rebuilt and re-uploaded the indirect
      // texture for every camera and shadow pass (~60 uploads per frame in the C172); a cockpit is never worth it
      if (o.isBatchedMesh && !o.userData.pinTuned) {
        o.userData.pinTuned = true;
        o.perObjectFrustumCulled = false;
        if (!o.material.transparent) o.sortObjects = false;
        return;
      }
      // canvas displays on opaque materials: upload premultiplied (what the canvas holds) so the browser does not
      // un-premultiply every pixel on the CPU at each redraw (alpha is unused by an opaque material)
      if (o.isMesh && o.material && !Array.isArray(o.material) && !o.material.transparent) {
        const t = o.material.map;
        if (t && t.isCanvasTexture && !t.premultiplyAlpha && !t.userData.pinPma) { t.userData.pinPma = true; t.premultiplyAlpha = true; t.needsUpdate = true; }
      }
      if (!(o.isPointLight || o.isSpotLight) || o.castShadow || o.userData.pinProxy || this.map.has(o)) return;
      if (this.fixed) { o.layers.disableAll(); return; }
      const p = o.isSpotLight ? new THREE.SpotLight() : new THREE.PointLight();
      p.userData.pinProxy = true;
      p.intensity = 0;
      this.rig.add(p);
      if (p.isSpotLight) this.rig.add(p.target);
      o.layers.disableAll(); // the proxy lights the scene instead
      this.map.set(o, p);
    });
  }
  sync() {
    const now = performance.now();
    if (now - this.t > 2000) { this.t = now; this.scan(); }
    for (const [L, P] of this.map) {
      let on = L.intensity > 0, n = L;
      while (on && n) { if (!n.visible) on = false; if (n === this.scene) break; n = n.parent; }
      if (on && n !== this.scene) on = false; // detached
      if (!on) { P.intensity = 0; continue; }
      P.intensity = L.intensity; P.color.copy(L.color); P.distance = L.distance; P.decay = L.decay;
      P.position.setFromMatrixPosition(L.matrixWorld);
      P.updateMatrixWorld();
      if (P.isSpotLight) {
        P.angle = L.angle; P.penumbra = L.penumbra;
        L.target.updateMatrixWorld();
        P.target.position.setFromMatrixPosition(L.target.matrixWorld);
        P.target.updateMatrixWorld();
      }
    }
  }
}

// Warm-up behind the loading screen: upload every texture and compile every program in the scene (hidden objects
// too: the exterior model, other views) in parallel (KHR_parallel_shader_compile), so the first view switch does not
// freeze. Pass the composer: three picks the program variant from the bound render target (tone mapping and sRGB output
// only when drawing to the canvas), so compiling without the composer's target builds programs that are never used and
// every real one is then linked one by one at its first draw (82 s of a 122 s cold start on an Iris Xe).
export async function warmUp(renderer, scene, camera, composer = null) {
  const t0 = performance.now();
  const seen = new Set();
  // Everything handed to the driver at once (1-2 GB of textures) keeps its upload copies alive until the graphics process
  // gets round to it: that process grew to 5 GB and died ("context lost") on a 16 GB laptop. So wait for it regularly.
  const gl = renderer.getContext();
  const settle = async () => {
    const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    for (let i = 0; i < 600 && f && !gl.isContextLost(); i++) { const r = gl.clientWaitSync(f, 0, 0); if (r === gl.ALREADY_SIGNALED || r === gl.CONDITION_SATISFIED) break; await new Promise((q) => setTimeout(q, 4)); }
    if (f) gl.deleteSync(f);
  };
  // Integrated graphics share the RAM: above ~900 MB of material textures halve the largest ones, first the surface maps
  // (normal, roughness, ...: hardly visible), then colour.
  const DATA = new Set(['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'emissiveMap']);
  const fit = (use) => {
    const size = (im) => ((im.width * im.height * 5.33) / 1e6);
    // copies of a texture share one picture, which is in the memory only once (the 112 lamps on the overhead panel of the 747 were
    // counted as 2.5 GB, and every sheet of its cockpit was halved for nothing)
    const pics = new Map();
    for (const [t, k] of use) {
      const im = t.image;
      if (!t.isTexture || t.isDataTexture || t.isCompressedTexture || t.isDataArrayTexture || t.isCanvasTexture || t.isVideoTexture || !im?.width || im.data) continue;
      const p = pics.get(im) || pics.set(im, { list: [], use: new Set() }).get(im);
      p.list.push(t);
      for (const q of k) p.use.add(q);
    }
    let sum = 0, cut = 0;
    for (const im of pics.keys()) sum += size(im);
    const budget = /intel|uhd|iris/i.test(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL || gl.RENDERER)) ? 900 : 2500, sum0 = sum;
    for (const data of [true, false]) {
      for (const [im, p] of [...pics].filter(([, p]) => [...p.use].every((q) => DATA.has(q)) === data).sort((a, b) => size(b[0]) - size(a[0]))) {
        if (sum <= budget) break;
        const w = im.width >> 1, h = im.height >> 1;
        if (Math.max(w, h) < 1024) continue;
        const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h);
        for (const t of p.list) { t.image = c; t.needsUpdate = true; }
        sum -= size(im) - size(c); cut++;
        im.close?.();
      }
    }
    console.log(`warm-up: textures ${Math.round(sum0)}${cut ? ` -> ${Math.round(sum)} MB (${cut} halved)` : ' MB'}`);
  };
  const uploadTextures = async () => {
    const list = [], use = new Map();
    scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) for (const k in m) if (m[k]?.isTexture) (use.get(m[k]) || use.set(m[k], new Set()).get(m[k])).add(k); });
    try { fit(use); } catch (e) { console.warn('warmUp fit', e); }
    scene.traverse((o) => {
      if (!o.material) return;
      for (const m of [].concat(o.material)) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        for (const k in m) { const t = m[k]; if (t && t.isTexture && !t.isRenderTargetTexture && !seen.has(t)) { seen.add(t); list.push(t); } }
      }
    });
    let mb = 0;
    for (const t of list) {
      try { renderer.initTexture(t); } catch (e) { /* ignore */ }
      const im = t.image || {}; mb += ((im.width || 1) * (im.height || 1) * (im.depth || 1) * 4) / 1e6;
      if (mb > 48) { mb = 0; await settle(); }
    }
    await settle();
  };
  // alternative materials kept in userData (inside / outside canopy variants and the like) get compiled too
  const alt = new THREE.Group();
  scene.traverse((o) => {
    if (!o.isMesh || o === alt) return;
    for (const v of Object.values(o.userData)) {
      if (v && v.isMaterial && v !== o.material) {
        const m = new THREE.Mesh(o.geometry, v);
        m.matrixAutoUpdate = false; m.matrix.copy(o.matrixWorld); m.frustumCulled = false;
        m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow;
        alt.add(m);
      }
    }
  });
  scene.add(alt);
  const rt = renderer.getRenderTarget();
  try {
    if (composer) renderer.setRenderTarget(composer.renderTarget1);
    // one object per material + geometry / object features that select a program variant (thousands of meshes share these)
    const reps = [], keys = new Set();
    scene.traverse((o) => {
      if (!o.material || !o.geometry) return;
      const g = o.geometry, mo = g.morphAttributes || {};
      const k = [[].concat(o.material).map((m) => m.uuid), o.type, o.receiveShadow, o.isInstancedMesh && !!o.instanceColor, o.isInstancedMesh && !!o.morphTexture, o.isBatchedMesh && !!o._colorsTexture, o.isSkinnedMesh,
        Object.keys(g.attributes).sort(), g.attributes.color?.itemSize, Object.keys(mo), (mo.position || mo.normal || mo.color)?.length].join('|');
      if (!keys.has(k)) { keys.add(k); reps.push(o); }
    });
    // (in groups: a hundred big shaders compiling at once also take gigabytes)
    for (let i = 0; i < reps.length; i += 24) {
      const part = reps.slice(i, i + 24);
      if (composer) renderer.setRenderTarget(composer.renderTarget1);
      renderer.compile({ traverse: (f) => part.forEach(f), traverseVisible() {} }, camera, scene);
      while (renderer.info.programs.filter((p) => !p.isReady()).length > 10) await new Promise((r) => setTimeout(r, 10));
    }
  } catch (e) { console.warn('warmUp compile', e); }
  renderer.setRenderTarget(rt);
  scene.remove(alt);
  const t1 = performance.now(), progs = renderer.info.programs;
  await uploadTextures(); // while the driver links in the background
  const t2 = performance.now();
  // all programs, not just each material's current one (two-pass transparent materials have several)
  while (progs.some((p) => !p.isReady())) await new Promise((r) => setTimeout(r, 15));
  const t3 = performance.now();
  console.log(`warm-up: submit ${(t1 - t0).toFixed(0)}, textures ${(t2 - t1).toFixed(0)}, link ${(t3 - t2).toFixed(0)} ms, ${progs.length} programs`);
  return t3 - t0;
}

// Real frames of the outside views behind the loading screen: ANGLE (D3D11) finishes some shader executables only at
// the first draw with a given render target / vertex layout, and exterior-only textures are first used there.
export function warmViews(camera, ac, render) {
  const p = ac?.root?.position;
  if (!p || !render) return;
  const pos = camera.position.clone(), q = camera.quaternion.clone();
  try {
    ac.setInterior?.(false);
    for (const [dx, dy, dz] of [[0, 5, 32], [28, 7, -22]]) {
      camera.position.set(p.x + dx, p.y + dy, p.z + dz);
      camera.lookAt(p);
      camera.updateMatrixWorld();
      render();
    }
  } catch (e) { console.warn('warmViews', e); }
  ac.setInterior?.(true);
  camera.position.copy(pos); camera.quaternion.copy(q); camera.updateMatrixWorld();
  try { render(); } catch (e) { /* ignore */ }
}

// Shadow casters: tiny parts (switches, needles, bolts…) cost a draw call each in every shadow map but their
// shadows are a few texels. Turn casting off for meshes whose bounding sphere is below P.smallShadowR (metres).
export function trimShadowCasters(root, P) {
  if (!P.smallShadowR) return 0;
  let n = 0;
  root.updateMatrixWorld(true);
  const s = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !o.castShadow || !o.geometry) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    o.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
    const r = o.geometry.boundingSphere.radius * Math.max(s.x, s.y, s.z);
    if (r < P.smallShadowR) { o.castShadow = false; n++; }
  });
  return n;
}
