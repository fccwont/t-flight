// F-22A office of the Grinnelli Designs F-22A Raptor, a mod for DCS World: GPL-3.0-or-later, (C) 2024 Joseph Grinnelli,
// https://github.com/grinnellidesigns/f-22a . Files: assets/models/f22x_pit.glb + f22x_tex.bin (tools/gltf/pack_f22x.mjs).
//  - fixed parts: one mesh per material; moving parts: one skinned mesh per material, every part is a "bone" whose matrix
//    comes from the keys of the source, driven by the source's animation arguments (this.arg): stick 71 / 74, throttles
//    766 / 768, pedals 500, gear handle 83, canopy 181, display keys 801-888, control panel keys 889-917 ...
//  - textures stay block compressed on the graphics card; lettering glows through the 4th channel of its sheets
//  - daylight per vertex (sim/aircraft/cabinLight.js); displays, HUD and switch functions are the simulator's own
// Same interface as cockpit.js. Frame of the files: metres, x right, y up, z aft, origin = origin of the source.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ZSTDDecoder } from 'three/addons/libs/zstddec.module.js';
import { Cockpit } from './cockpit.js';
import { glassOutline } from './hud.js';
import { CabinLight } from '../aircraft/cabinLight.js';
import { PIT, watchDisplay } from '../world/gfx.js';

export const EYE = new THREE.Vector3(0, -0.048, -0.19); // pilot's eye in the frame of the files
const URL_PIT = new URL('../../assets/models/f22x_pit.glb', import.meta.url).href, URL_TEX = new URL('../../assets/models/f22x_tex.bin', import.meta.url).href;
const PX = { pmfd: [1152, 1152], smfdL: [1024, 1024], smfdR: [1024, 1024], smfdC: [1024, 1024], ufdL: [1024, 768], ufdR: [1024, 768], icp: [1024, 768] };
const GLOW = /PANEL_|SCREEN|MFD|SWITCH/; // sheets whose 4th channel is the lit lettering
const SHARP = /_(mfd|ufc|switch|screen|stick|throttle)$/;
const LIT = new THREE.Color(0.74, 1.0, 0.72); // colour of the lit lettering at night
const OUT = /CANOPY_GLASS|FRAME_UPPER|m:F22_EXTRA|m:F22_ACC2/; // from outside the airframe model shows its own canopy
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// the pilot, for the outside views only (same source and frame as the office)
export async function loadPilot() {
  await MeshoptDecoder.ready; const g = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL('../../assets/models/f22x_pilot.glb', import.meta.url).href)).scene, p = new THREE.Group(); p.name = 'f22x-pilot'; p.add(g);
  g.position.copy(EYE).negate(); g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } }); return p; // (put it at the pilot's eye)
}
export function f22xSupported(renderer) {
  const g = renderer?.getContext?.(); return !!(g && g.getExtension('WEBGL_compressed_texture_s3tc') && g.getExtension('WEBGL_compressed_texture_s3tc_srgb'));
}

// ------------------------------------------------------------------------------------------------------ moving parts
const C = new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1), Ci = C.clone().invert(); // source axes -> ours
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _a = new THREE.Quaternion(), _b = new THREE.Quaternion(), _s = new THREE.Vector3();
class Rig {
  constructor(parts) {
    this.parts = parts.map((p) => ({ p: p.p, m: new THREE.Matrix4().fromArray(p.m), t: p.t, q: new THREE.Quaternion().fromArray(p.q), s: new THREE.Vector3().fromArray(p.s), P: p.P, R: p.R, W: new THREE.Matrix4(), I: null }));
    this.A = new Map(); this.n = parts.length + 1; this.dirty = true;
    this.skeleton = new THREE.Skeleton(Array.from({ length: this.n }, () => new THREE.Bone())); this.skeleton.update = () => {}; // the matrices are written here, not taken from bones
    this.skeleton.computeBoneTexture(); this.solve(); for (const p of this.parts) p.I = p.W.clone().invert(); this.flush();
  }
  set(arg, v) { if (Math.abs((this.A.get(arg) ?? 0) - v) > 1e-4) { this.A.set(arg, v); this.dirty = true; } }
  get(arg) { return this.A.get(arg) ?? 0; }
  solve() {
    for (const p of this.parts) {
      _p.fromArray(p.t); for (const [arg, T, V] of p.P) { const v = this.get(arg); let i = 1; while (i < T.length - 1 && v > T[i]) i++; const u = clamp((v - T[i - 1]) / (T[i] - T[i - 1] || 1), 0, 1), a = i * 3 - 3; _p.x += V[a] + (V[a + 3] - V[a]) * u; _p.y += V[a + 1] + (V[a + 4] - V[a + 1]) * u; _p.z += V[a + 2] + (V[a + 5] - V[a + 2]) * u; }
      _q.copy(p.q); for (const [arg, T, V] of p.R) { const v = this.get(arg); let i = 1; while (i < T.length - 1 && v > T[i]) i++; const u = clamp((v - T[i - 1]) / (T[i] - T[i - 1] || 1), 0, 1); _q.multiply(_a.fromArray(V, i * 4 - 4).slerp(_b.fromArray(V, i * 4), u)); }
      p.W.multiplyMatrices(p.m, _m.compose(_p, _q, p.s)); if (p.p) p.W.premultiply(this.parts[p.p - 1].W);
    }
  }
  flush() {
    if (!this.dirty) return; this.dirty = false; this.solve(); const B = this.skeleton.boneMatrices; new THREE.Matrix4().toArray(B, 0);
    this.parts.forEach((p, i) => _m.multiplyMatrices(p.W, p.I || new THREE.Matrix4()).premultiply(C).multiply(Ci).toArray(B, (i + 1) * 16)); this.skeleton.boneTexture.needsUpdate = true;
  }
  // a point given at rest, carried along by its part
  carry(part, v) { return part ? v.applyMatrix4(_m.fromArray(this.skeleton.boneMatrices, part * 16)) : v; }
}

export class F22XCockpit extends Cockpit {
  async load(renderer, onProgress = () => {}) {
    const get = async (url, k0, k1) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); const n = +r.headers.get('content-length') || 0, rd = r.body.getReader(), L = []; let o = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; L.push(value); o += value.length; if (n) onProgress(k0 + (k1 - k0) * Math.min(1, o / n)); } const b = new Uint8Array(o); o = 0; for (const x of L) { b.set(x, o); o += x.length; } return b; };
    const z = new ZSTDDecoder(), [glb, tex] = await Promise.all([get(URL_PIT, 0, 0.1), get(URL_TEX, 0.1, 0.8), z.init(), MeshoptDecoder.ready]);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(glb.buffer, ''), info = gltf.scene.userData.rig ? gltf.scene.userData : gltf.userData;
    this.state.x = { model: gltf.scene, info, tex: await this._textures(renderer, tex, z, (k) => onProgress(0.8 + 0.2 * k)) }; return this;
  }
  async _textures(renderer, buf, z, progress) {
    const D = new DataView(buf.buffer, buf.byteOffset), jl = D.getUint32(4, true), T = JSON.parse(new TextDecoder().decode(buf.subarray(16, 16 + jl))).tex, off = 16 + jl + ((4 - (jl & 3)) & 3), out = new Map(), skip = PIT.screenScale < 1 ? 1 : 0; let bytes = 0, t0 = performance.now();
    for (const [i, t] of T.entries()) {
      const raw = z.decode(buf.subarray(off + t.o, off + t.o + t.z), t.r), mips = [], bb = t.f === 1 ? 8 : 16; let w = t.w, h = t.h, o = 0;
      const drop = skip && t.w >= 1024 && !(t.w < 4096 && t.k === 'map' && SHARP.test(t.n)) ? 1 : 0; // cheap presets: one size smaller, but the sheets of the keys and grips stay sharp
      for (let l = 0; l < t.l; l++) { const n = Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * bb; if (l >= drop) mips.push({ data: raw.subarray(o, o + n), width: w, height: h }); o += n; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); }
      const x = new THREE.CompressedTexture(mips, mips[0].width, mips[0].height, t.f === 1 ? THREE.RGB_S3TC_DXT1_Format : THREE.RGBA_S3TC_DXT5_Format);
      x.name = t.n; x.colorSpace = t.k === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.wrapS = x.wrapT = THREE.RepeatWrapping; x.minFilter = THREE.LinearMipmapLinearFilter; x.magFilter = THREE.LinearFilter; x.anisotropy = t.k === 'map' ? (skip ? 4 : 8) : 2; x.needsUpdate = true;
      for (const q of mips) bytes += q.data.length; renderer?.initTexture?.(x); for (const q of x.mipmaps) q.data = q.data.length > 65536 && renderer?.initTexture ? null : q.data; // the pixels live on the graphics card only
      out.set(t.n, x); if (performance.now() - t0 > 40 && !document.hidden) { progress(i / T.length); await new Promise((r) => setTimeout(r)); t0 = performance.now(); }
    }
    this.texMB = Math.round(bytes / 1e6); return out;
  }

  // ---------------------------------------------------------------------------------------------------- materials
  _mat(name) {
    const { tex } = this.state.x, k = name.toLowerCase().replace('lable_off', 'lables'), m = new THREE.MeshStandardMaterial({ name, map: tex.get(k) || null, normalMap: tex.get(k + '_nrm') || null, roughnessMap: tex.get(k + '_roughmet') || null });
    if (m.roughnessMap) { m.metalnessMap = m.roughnessMap; m.metalness = 1; m.roughness = 1; } else { m.metalness = 0; m.roughness = 0.6; } m.normalScale.set(0.4, -0.4); // the source's normal maps point the other way in y
    if (GLOW.test(name)) {
      const u = this.glowU; m.onBeforeCompile = (sh) => { sh.uniforms.uGlow = u; sh.fragmentShader = 'uniform vec3 uGlow;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_MAP\n totalEmissiveRadiance += uGlow * sampledDiffuseColor.rgb * sampledDiffuseColor.a;\n#endif'); };
      m.customProgramCacheKey = () => 'f22x-glow';
    }
    return m;
  }

  _panel() {
    const X = this.state.x, root = (this.root = new THREE.Group()); root.name = 'f22x'; root.position.copy(EYE).negate(); this.group.add(root); root.add(X.model); X.model.updateMatrixWorld(true);
    this.picked = new Set(); this.drawOrder = ['pmfd', 'ufdR', 'smfdL', 'smfdR', 'pmfd', 'ufdR', 'smfdC', 'ufdL', 'pmfd', 'ufdR', 'smfdL', 'smfdR', 'icp'];
    this.noDress = true; this.noBatch = true; this.ownCanopy = true; this.uvDown = true; this.skyLevel = 0; this.floodLevel = 0.5; this.drawDt = 1 / 24; this.glowU = { value: new THREE.Color(0, 0, 0) };
    const rig = (this.rigX = new Rig(X.info.rig)), mats = new Map(), nodes = new Map(), list = []; X.model.traverse((o) => { if (o.isMesh) list.push(o); });
    this.outMeshes = []; this.inMeshes = [];
    for (const o of list) {
      const name = o.userData.name || o.name, src = o.geometry.attributes; // GLTFLoader cleans node names ("s:F22_TUB" -> "sF22_TUB"), the original stays in userData.name
      const mv = name.startsWith('m:'), key = name.replace(/^[ms]:/, ''); let me = o;
      if (mv) { // moving parts: the number of the part becomes the bone of the vertex
        const n = src.position.count, id = new Uint16Array(n * 4), w = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { id[i * 4] = src._part.getX(i); w[i * 4] = 255; }
        const g = o.geometry; g.setAttribute('skinIndex', new THREE.BufferAttribute(id, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4, true)); g.deleteAttribute('_part');
        me = new THREE.SkinnedMesh(g, o.material); me.name = name; me.position.copy(o.position); me.quaternion.copy(o.quaternion); me.scale.copy(o.scale); me.updateMatrix(); me.bindMode = THREE.DetachedBindMode; me.bind(rig.skeleton, me.matrix.clone());
        g.computeBoundingSphere(); me.boundingSphere = g.boundingSphere.clone(); me.boundingSphere.radius *= 1.6; me.boundingBox = new THREE.Box3().setFromCenterAndSize(me.boundingSphere.center, new THREE.Vector3().setScalar(me.boundingSphere.radius * 2)); me.raycast = () => {}; o.parent.add(me); o.parent.remove(o);
      }
      me.userData.noLOD = true; nodes.set(name, me);
      if (/^(scr_|on_|lamp_)/.test(name)) continue;
      const mk = (mv ? 'm' : 's') + key; if (!mats.has(mk)) mats.set(mk, this._mat(key)); me.material = mats.get(mk); me.receiveShadow = true;
      (OUT.test(name) ? this.outMeshes : this.inMeshes).push(me);
    }
    this.nodes = nodes; this.pitMats = mats;
    { // text windows of the control panel: plain rectangles behind the openings (the source's left one has a gap), rows of the picture as in F22Pages.pICP
      const P = [], U = [], I = []; for (const [i, x0, x1, y1] of [[0, 0.0036, 0.0633, -0.2062], [1, -0.0775, -0.0179, -0.2062], [2, 0.0036, 0.0633, -0.2238], [3, 0.0036, 0.0633, -0.2414], [4, 0.0036, 0.0633, -0.259], [5, 0.0036, 0.0633, -0.2767]]) { const n = P.length / 3, y0 = y1 - 0.0121; P.push(x0, y1, -0.6718, x1, y1, -0.6718, x1, y0, -0.6718, x0, y0, -0.6718); U.push(0, i / 6, 1, i / 6, 1, (i + 1) / 6, 0, (i + 1) / 6); I.push(n, n + 2, n + 1, n, n + 3, n + 2); }
      const g = new THREE.BufferGeometry(), o = nodes.get('scr_icp'); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); o.geometry = g; o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1);
    }

    // ---- light
    const cab = (this.cab = CabinLight.of(root, { gain: 3.4, soft: 0.5, sun: 0.35, floor: 0.026 }));
    if (cab) for (const [k, m] of mats) if (!/GLASS/.test(k)) cab.light(m);

    // ---- glass: combiner of the HUD (a thin coated plate) and the canopy (gold tint, multiplies what is behind it)
    const hudM = new THREE.MeshPhysicalMaterial({ color: 0x0b120c, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }); hudM.envMapIntensity = 0.3; hudM.userData.noWorld = true;
    const hud = nodes.get('s:F22_HUD_GLASS'); hud.material = hudM; hud.renderOrder = 8; hud.receiveShadow = false; this.hudGlass = hud; this.hudOutline = glassOutline(hud, this.group, new THREE.Vector3()); this.hudLow = 14.9; // (below that the control panel is in the way)
    const can = nodes.get('m:F22_CANOPY_GLASS'); can.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.915, 0.82), transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, side: THREE.FrontSide }); can.renderOrder = 6; can.receiveShadow = false;

    // ---- displays: our pages on the faces of the model, a coated pane in front
    const glass = (this._dispGlass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.09, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); glass.userData.floor = 0.004; glass.userData.noWorld = true; glass.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );', 'getPointLightInfo( pointLight, geometryPosition, directLight ); directLight.color *= 0.04;')); }; if (cab) cab.light(glass, 0.8); else glass.envMapIntensity = 0.2; // (the flood lamps hang right in front of it)
    for (const [name, [w0, h0]] of Object.entries(PX)) {
      const face = nodes.get('scr_' + name), px = Math.max(PIT.screenScale, 0.72), w = Math.round(w0 * px), h = Math.round(h0 * px), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const ctx = cv.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.flipY = false; tx.anisotropy = 8; tx.minFilter = THREE.LinearMipmapLinearFilter;
      face.material = new THREE.MeshBasicMaterial({ map: tx, toneMapped: false }); face.receiveShadow = false;
      const cover = new THREE.Mesh(face.geometry, glass); cover.position.copy(face.position); cover.quaternion.copy(face.quaternion); cover.scale.copy(face.scale); cover.position.z += 0.0012; cover.renderOrder = 3; cover.userData.noLOD = true; cover.raycast = () => {}; face.parent.add(cover);
      watchDisplay((this.screens[name] = { cv, ctx, tex: tx, w, h, mesh: face }), face);
      if (name !== 'icp') this.clickables.push({ obj: face, label: 'Ekran: tıkla = sonraki sayfa', screen: name });
    }

    // ---- lamps: gear down (three green words), battery, master warning / caution under the hood
    const green = new THREE.MeshBasicMaterial({ map: X.tex.get('f22_lables_green'), toneMapped: false }); green.color.setScalar(0.9); this.onLamps = {}; for (const n of ['nose', 'left', 'right', 'battery']) { const o = nodes.get('on_' + n); o.material = green; o.visible = false; this.onLamps[n] = o; }
    const lamp = (name, base, glow) => { const m = new THREE.MeshStandardMaterial({ name, color: base, emissive: glow, emissiveIntensity: 0, roughness: 0.35 }), o = nodes.get('lamp_' + name); o.material = m; if (cab) cab.light(m); return { mat: m, mesh: o }; };
    const warn = lamp('warn', 0x3a0d0a, 0xff2412), caut = lamp('caut', 0x3a260a, 0xffa012); this.masters = [{ b: warn, kind: 'warn' }, { b: caut, kind: 'caution' }]; this.gearLamps = []; this.gearLight = { emissiveIntensity: 0 };
    this._controls();
    // what the shared update() moves on the procedural office
    const none = () => new THREE.Object3D(); this.throttles = []; this.pedals = null; this.stick = none(); this.gearLever = none(); this.hookHandle = none(); this.parkHandle = none(); this.baySwitch = { set: (v) => { this._bay = v; }, update() {} };
  }
  // ---------------------------------------------------------------------------------------------------- controls
  _zone(at, size, label, o) {
    const m = new THREE.Mesh((this._boxG ||= new THREE.BoxGeometry(1, 1, 1)), (this._hitMat ||= new THREE.MeshBasicMaterial())); m.position.set(...at); m.scale.set(...(Array.isArray(size) ? size : [size, size, size])); m.visible = false; m.userData.noLOD = true; this.root.add(m);
    const c = { obj: m, label, ...o }; this.clickables.push(c); return c;
  }
  _controls() {
    const P = this.state.x.info.pts, c = () => this.ctl, S = (this.sw = { gen: [true, true], day: true, map: [0, 0], jett: 0 }), Z = (n, size, label, act, o = {}) => P[n] && this._zone(P[n], size, label, { act, ...o }); this.press = new Map();
    const push = (arg, dir = 1) => { this.press.set(arg, [1, dir]); };
    Z('GEAR', [0.03, 0.05, 0.06], 'İniş takımı kolu (G)', () => c().gear?.()); Z('PARK', 0.024, 'Park freni (V)', () => c().parking?.());
    Z('MASTER', 0.024, 'MASTER ARM', () => { this.state.masterArm = !this.state.masterArm; c().masterArm?.(this.state.masterArm); }); Z('TAXI', 0.026, 'İniş farı (Shift+L)', () => c().landLight?.());
    Z('BATTERY', 0.028, 'BATT (akü): aç / kapa', () => c().battery?.()); Z('APU', 0.024, 'APU: çalıştır / kapat', () => c().apu?.());
    Z('LGEN', 0.022, 'Sol motor: çalıştır / kapat', () => c().engineSw?.(0)); Z('RGEN', 0.022, 'Sağ motor: çalıştır / kapat', () => c().engineSw?.(1));
    for (const [n, i] of [['LTHROT', 0], ['RTHRT', 1]]) this._zone([P[n][0], P[n][1], P[n][2]], [0.05, 0.13, 0.12], 'Gaz kolları: sürükle (R / F)', { drag: 'throttle', eng: i });
    Z('EXTLIGHT', 0.026, 'Dış ışıklar (L)', () => c().lights?.()); Z('FORMLIGHT', 0.026, 'Kol uçuşu ışıkları', () => c().lights?.());
    Z('AAR', 0.022, 'Yakıt ikmal ağzı', () => { S.aar = !S.aar; }); Z('AARLIGHT', 0.024, 'İkmal ışığı', () => { S.aarL = ((S.aarL || 0) + 0.5) % 1.5; });
    for (const n of ['CONSOLE', 'FLOOD']) Z(n, 0.026, 'Panel ışıkları (tıkla: parlaklık)', () => this._cyclePanelLights()); for (const n of ['MFD', 'PFD']) Z(n, 0.026, 'Ekran parlaklığı', () => { this.state.scr = { 1: 0.75, 0.75: 0.5, 0.5: 1 }[this.state.scr ?? 1]; });
    Z('DAY_NIGHT', 0.022, 'Ekran: gündüz / gece', () => { S.day = !S.day; }); for (const [n, i] of [['LMAP', 0], ['RMAP', 1]]) Z(n, 0.036, 'Harita ışığı', () => { S.map[i] = S.map[i] ? 0 : 1; });
    Z('JETT', 0.026, 'EMER JETT', () => push(711)); Z('EJECT', [0.09, 0.1, 0.06], 'Fırlatma koltuğu kolu', () => c().eject?.());
    // display keys: 20 round every big display, numbered clockwise from the top left
    for (const [pre, arg, scr] of [['L_MFD_', 801, 'smfdL'], ['PMFD_', 821, 'pmfd'], ['R_MFD_', 841, 'smfdR'], ['B_MFD_', 861, 'smfdC']]) for (let i = 1; i <= 20; i++) {
      const q = P[pre + i]; if (!q) continue; const side = 'TRBL'[(i - 1) / 5 | 0], k = (i - 1) % 5, slot = side === 'T' || side === 'R' ? k : 4 - k; this._zone(q, 0.0165, 'Ekran tuşu', { act: () => { push(arg + i - 1); this.osb(scr, side, slot); }, key: [scr, side, slot] });
    }
    for (const [pre, arg] of [['L_SMFD_', 881], ['R_SMFD_', 885]]) for (let i = 1; i <= 4; i++) if (P[pre + i]) this._zone(P[pre + i], 0.0165, 'Üst ekran tuşu', { act: () => { push(arg + i - 1); const n = arg === 881 ? 'ufdL' : 'ufdR', L = this.PAGES?.[n] || [], p = this.state.pages; if (L.length > 1) p[n] = L[(L.indexOf(p[n]) + 1) % L.length]; this.redraw = n; } });
    const ICP = { COM1: 889, COM2: 890, NAV: 891, STPT: 892, IFF: 893, ALT: 894, HUD: 895, OTHR: 896, DVR: 897, OP1: 898, OP2: 899, OP3: 900, OP4: 901, OP5: 902, UP: 903, DWN: -903, AP: 904, MRK: 905, 1: 906, 2: 907, 3: 908, 6: 911, 5: 910, 4: 909, 7: 912, 8: 913, 9: 914, UNDO: 917, 0: 916, CLR: 915 };
    for (const [n, x] of [['IFF', 0.009], ['DVR', 0.089]]) P['ICP_' + n] ||= [x, ...P.ICP_STPT.slice(1)]; // (the model has no click point for these two)
    this.state.icp = { mode: 'STPT', pad: '' };
    for (const [n, q] of Object.entries(P)) { const m = /^ICP_(.+)$/.exec(n); if (!m) continue; const k = m[1], arg = ICP[k]; if (/^K(NEXT|PREV)$/.test(k)) continue; this._zone(q, /UP|DWN/.test(k) ? 0.012 : 0.0175, 'ICP ' + ({ AP: 'A/P: otopilot (Shift+O)', UP: '▲', DWN: '▼', WHEELUP: 'BRT ▲', WHEELDWN: 'BRT ▼' }[k] || k.replace('OP', '► ')), { act: () => { if (arg) push(Math.abs(arg), Math.sign(arg)); this.icpKey(k); }, icp: k }); }
  }
  // a key at the edge of a display: does what is written next to it
  osb(scr, side, slot) {
    const p = this.state.pages, act = this.mfd?.osbKey?.(p[scr], side, slot); if (!act) return;
    if (act === 'next') { const L = this.PAGES?.[scr] || []; this.picked.add(scr); if (L.length > 1) p[scr] = L[(L.indexOf(p[scr]) + 1) % L.length]; } else this.state.osbAct = { screen: scr, act }; this.redraw = scr;
  }
  icpKey(k) {
    const I = this.state.icp; this.redraw = 'icp';
    if (/^\d$/.test(k)) { I.pad = (I.pad + k).slice(-6); return; } if (k === 'CLR') { I.pad = ''; return; } if (k === 'UNDO') { I.pad = I.pad.slice(0, -1); return; }
    if (k === 'AP') { this.ctl.apToggle?.(); return; } if (/^WHEEL/.test(k)) { this.state.scr = clamp((this.state.scr ?? 1) + (k === 'WHEELUP' ? 0.15 : -0.15), 0.25, 1); return; } if (/^(COM1|COM2|NAV|STPT|IFF|ALT|HUD|OTHR|DVR|MRK)$/.test(k)) { I.mode = k; I.pad = ''; }
  }

  loadPages() { return import('./f22pages.js').then(({ F22Pages, F22_PAGES }) => [new F22Pages(this.world), F22_PAGES]); }
  _draw(name, d) { super._draw(name, { ...d, icp: this.state.icp }); }
  // side displays: engines and flight controls on the ground, attack and defence in the air, until the pilot picks a page
  _autoPages(air) { const p = this.state.pages; if (!this.PAGES || this._air === air) return; this._air = air; for (const [n, g, a] of [['smfdL', 'ENG', 'ATK'], ['smfdR', 'FCS', 'DEF']]) if (!this.picked?.has(n)) { p[n] = air ? a : g; this.redraw = n; } }
  _glareshield() {}
  _consoles() {}
  _seatAndFloor() {}
  _stickThrottle() {}
  attachCanopy() {} // the canopy frame is one of the moving parts here

  build() {
    super.build(); const L = this.state.x.info.lights, at = (n) => new THREE.Vector3(...L[n]).sub(EYE);
    this.floods.forEach((l, i) => { l.position.copy(at(i ? 'FLOOD_RIGHT_WHITE' : 'FLOOD_LEFT_WHITE')).add(new THREE.Vector3(i ? -0.02 : 0.02, 0.12, -0.1)); l.color.setRGB(0.8, 1, 0.82); l.distance = 1.6; });
    this.mapL = ['OMNI_MAP_LEFT', 'OMNI_MAP_RIGHT'].map((n) => { const l = new THREE.PointLight(0xe9ffe6, 0, 0.9, 2); l.position.copy(at(n)).add(new THREE.Vector3(0, -0.02, 0.04)); this.group.add(l); return l; });
    this.group.remove(this.sky); this.group.traverse((o) => { if (o.isMesh && /GLASS|scr_|on_|lamp_/.test(o.name + (o.material?.name || ''))) o.castShadow = false; }); this.hudGlass.castShadow = false;
    this.setInside(false); console.log(`F-22 office: ${this.rigX.parts.length} moving parts, textures ${this.texMB} MB, ${this.clickables.length} click points`);
  }
  setInside(inside) { if (this._inside === inside) return; this._inside = inside; for (const o of this.outMeshes) o.visible = inside; }

  update(dt, s) {
    super.update(dt, s); const R = this.rigX, fm = this.fm, cs = s.ctlState || {}, S = this.sw, st = s.stick || fm.controls, on = s.power !== false, es = cs.engStates || [], go = (arg, v, rate = 16) => { const a = R.get(arg); R.set(arg, Math.abs(v - a) < 2e-4 ? v : a + (v - a) * (1 - Math.exp(-dt * rate))); };
    // ---- hands and feet
    go(71, clamp(st.roll || 0, -1, 1) * 0.8, 24); go(74, clamp(st.pitch || 0, -1, 1) * 0.8, 24); go(500, clamp(fm.controls.yaw || 0, -1, 1), 18); const br = clamp(fm.controls.brake || 0, 0, 1) * 2 - 1; go(761, br); go(762, br);
    const thr = clamp(s.throttle ?? fm.controls.throttle, 0, 1); go(766, 1 - 2 * thr, 20); go(768, 1 - 2 * thr, 20); const run = (i) => (es[i] ? es[i] !== 'off' : cs.engRunning); go(767, run(0) ? 1 : 0); go(765, run(1) ? 1 : 0);
    // ---- handles and switches
    go(83, (cs.gearHandle ?? 1) ? 0 : 1, 9); R.set(181, clamp(s.canopy || 0, 0, 1) * 0.99); go(710, cs.parking ? 1 : 0); go(708, this.state.masterArm ? 1 : 0); go(709, cs.landLight ? 1 : 0); go(700, cs.battery ?? on ? 1 : 0);
    const apu = cs.apu ?? (cs.jfs ? 'on' : 'off'); go(701, apu === 'off' ? -1 : apu === 'on' ? 0 : 1); go(702, run(0) ? 1 : 0); go(703, run(1) ? 1 : 0); go(715, cs.lights ? 0.3 : 0); go(714, cs.lights ? 0.7 : 0); go(712, S.aar ? 1 : 0); go(713, S.aarL || 0); go(718, S.day ? 0 : 1);
    const pl = this.state.panelLights; go(706, pl * 0.8 + 0.1); go(707, pl * 0.8 + 0.1); go(704, (this.state.scr ?? 1) * 0.8); go(705, (this.state.scr ?? 1) * 0.8); go(716, S.map[0] ? 0.8 : 0, 8); go(717, S.map[1] ? 0.8 : 0, 8);
    this._autoPages(!fm.onGround && fm.gearPos < 0.5);
    // ---- keys: down at once, up again
    for (const [arg, k] of this.press) { k[0] -= dt * 5; R.set(arg, clamp(k[0] * 1.6, 0, 1) * k[1]); if (k[0] <= 0) this.press.delete(arg); }
    R.flush();
    // ---- lamps
    const down = fm.gearPos >= 0.99; for (const n of ['nose', 'left', 'right']) this.onLamps[n].visible = on && down; this.onLamps.battery.visible = !!(cs.battery ?? on);
    // ---- light: lettering lit from behind at night, flood and map lamps, daylight
    const g = on ? (s.night ? 0.25 + 1.5 * pl : 0.1 * pl) : 0; this.glowU.value.copy(LIT).multiplyScalar(g);
    this.mapL.forEach((l, i) => { l.intensity = on && S.map[i] ? 0.35 : 0; });
    const dim = (s.night ? 0.34 + 0.5 * pl : 1) * (this.state.scr ?? 1) * (S.day ? 1 : 0.55); if (this._dimX !== dim) { this._dimX = dim; for (const q of Object.values(this.screens)) q.mesh.material.color.setScalar(dim); this.onLamps.nose.material.color.setScalar(Math.min(0.9, dim)); }
    this.cab?.update(this.body, this.world);
  }
}
