// Extra 300L cabin (assets/models/ea300_pit.glb, GPL-2.0, tools/gltf/pack_ea300pit.mjs): rear instrument panel after the
// handbook with live dials, engine monitor, radio, thirteen circuit breakers, key switch, levers, sticks, pedals, canopy frame.
// Daylight is baked per vertex (tools/gltf/cabinlight.mjs, read by ../cabinLight.js). All moving parts of one material are one
// BatchedMesh. Pointer / guide / highlight contract: C172FGCockpit.
// pit frame: X right, Y up, Z aft (FG y, z, x); body = pit + (0, -CGZ, -CGX). The cabin stays visible from outside.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SR22Cockpit } from '../sr22/sr22Cockpit.js';
import { CabinLight } from '../cabinLight.js';
import { EA300Screens } from './ea300Screens.js';

const URL_PIT = new URL('../../../assets/models/ea300_pit.glb', import.meta.url).href;
const DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1);
// interleaved file data -> a plain attribute (BatchedMesh needs that)
const flat = (a) => { const n = a.itemSize, src = a.data.array, out = new src.constructor(a.count * n); for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = src[i * a.data.stride + a.offset + k]; return new THREE.BufferAttribute(out, n, a.normalized); };
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const MAGS = ['OFF', 'R', 'L', 'BOTH', 'START'], KEY = [-78, -40, 0, 40, 84]; // degrees clockwise
const SEL = ['OFF', 'ACRO', 'WING'], SELNAME = { OFF: 'KAPALI', ACRO: 'ACRO + CENTER', WING: 'KANAT' }, SELPOS = { WING: 0, ACRO: 90, OFF: 180 };
// pointer angles, degrees clockwise from the top (same laws as the printed scales, tools/gltf/pack_ea300art.mjs)
const LAW = {
  asi: (kt) => (kt < 40 ? kt * 0.75 : 30 + (kt - 40) * 1.364), rpm: (n) => -130 + (n / 3500) * 260, g: (g) => -12 + 16.2 * g, map: (m) => -90 + (m - 10) * 7.2, ff: (g) => 255 - g * 3.75,
  oilP: (p) => 210 + (p / 120) * 120, oilT: (t) => 150 - ((t - 100) / 160) * 120, fuelA: (l) => -62 + (l / 51) * 124, fuelW: (l) => -62 + (l / 120) * 124,
};
const SWITCH = [ // object, guide, label, read, write
  ['MASTER', 'MASTER (akü)', (s) => s.electrical.battery, (y, v) => { y.set('electrical.battery', v); y.set('electrical.bat2', v); }],
  ['ALTERNATOR', 'ALTERNATOR', (s) => s.electrical.gen1, (y, v) => { y.set('electrical.gen1', v); y.set('electrical.gen2', v); }],
  ['BOOST PUMP', 'BOOST PUMP (yakıt pompası)', (s) => s.engine.pump, (y, v) => y.set('engine.pump', v)],
  ['AVIONICS', 'AVIONICS (telsiz)', (s) => s.electrical.avionics, (y, v) => y.set('electrical.avionics', v)],
  ['POS / STROBE', 'POS / STROBE ışıkları', (s) => s.lights.nav, (y, v) => { y.set('lights.nav', v); y.set('lights.strobe', v); }],
  ['SMOKE ARM', 'SMOKE ARM (gösteri dumanı)', (s) => s.smoke.arm, (y, v) => y.set('smoke.arm', v)],
];
const BREAKERS = { startCtrl: 'STARTER 10 A', fuelPump: 'BOOST PUMP 10 A', main: 'MAIN BUS 40 A', alternator: 'ALTERNATOR 40 A', altField: 'ALT FIELD 5 A', avionics: 'AVIONICS 5 A', com: 'COM 5 A', navStrobe: 'POS / STROBE 10 A', stallWarning: 'STALL WARN 3 A', egtCht: 'EGT / CHT 2 A', fuelQty: 'FUEL QTY 1 A', oilInd: 'OIL IND 5 A', smoke: 'SMOKE 10 A' };

// woven carbon laminate under clear resin, by position (no UVs): 2 x 2 twill, fades out where a tow is smaller than a pixel
function twill(m, tow = 0.0034) {
  const base = m.onBeforeCompile; m.userData.noWorld = true;
  m.onBeforeCompile = function (sh, r) {
    base?.call(this, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTwP, vTwN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTwP = position; vTwN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vTwP, vTwN; vec3 twT; float twF;`).replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 a = abs(vTwN); vec2 p = (a.x > a.y && a.x > a.z ? vTwP.zy : a.y > a.z ? vTwP.xz : vTwP.xy) / ${tow.toFixed(4)}; p = mat2(0.7071, 0.7071, -0.7071, 0.7071) * p;
        vec2 w = fwidth(p); twF = 1.0 - smoothstep(0.3, 0.75, max(w.x, w.y)); vec2 c = floor(p), f = fract(p) - 0.5; float warp = step(1.5, mod(c.x + c.y, 4.0));
        float across = warp > 0.5 ? f.x : f.y; twT = vec3(warp > 0.5 ? vec2(across, 0.0) : vec2(0.0, across), warp); diffuseColor.rgb *= mix(1.0, (warp > 0.5 ? 1.45 : 0.72) * (1.0 - 1.4 * across * across), twF); }`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + vec3(twT.xy, 0.0) * 0.35 * twF);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, twT.z > 0.5 ? 0.24 : 0.42, twF);');
  };
  m.customProgramCacheKey = () => 'twill' + tow; m.needsUpdate = true;
}

// the compass card turns behind its window: every side of it gets the light of the side that faced the pilot in the bake
function oneLight(g) {
  const L = g.attributes._lit, N = g.attributes.normal; if (!L) return; const s = [0, 0, 0, 0]; let n = 0;
  for (let i = 0; i < L.count; i++) if (N.getZ(i) > 0.8) { n++; for (let k = 0; k < 4; k++) s[k] += L.getComponent(i, k); }
  for (let i = 0; n && i < L.count; i++) for (let k = 0; k < 4; k++) L.setComponent(i, k, s[k] / n);
}

export class EA300Cockpit extends SR22Cockpit {
  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const root = (this.root = new THREE.Group()), G = (this.model = new THREE.Group());
    root.name = 'ea300-cockpit'; root.position.copy(this.off); root.add(G); this.ac.root.add(root); root.updateMatrixWorld(true);
    const src = (await new GLTFLoader().loadAsync(URL_PIT, (e) => e.total && progress(0.1 + (0.7 * e.loaded) / e.total, 'Kokpit yükleniyor…'))).scene;
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this.scr = this.disp = new EA300Screens({ sys: this.sys, aniso: this.aniso }); // disp: the name fgSingle.dispose() looks for
    this._assemble(src, G);
    this._look();
    this.panelLight = new THREE.SpotLight(0xffe0b8, 0, 1.2, 1.25, 0.9, 1); this.panelLight.position.set(0, 0.56, 1.62); this.panelLight.target.position.set(0, 0.27, 1.25);
    this.cabinLight = new THREE.PointLight(0xffe8cc, 0, 1.6, 1.4); this.cabinLight.position.set(0, 0.1, 1.42);
    G.add(this.panelLight, this.panelLight.target, this.cabinLight); G.updateMatrixWorld(true);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), hl = (c) => { const l = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: c, transparent: true, depthTest: false })); l.renderOrder = 30; l.visible = false; G.add(l); return l; };
    this.highlight = hl(0x7fd8ff); this.guideBox = hl(0xffd23f);
    progress(1, 'Kokpit hazır');
    return this;
  }

  // static cabin: one mesh per material as packed; moving parts: pivots (this.N) that drive instances of one batch per material
  _assemble(src, G) {
    src.updateMatrixWorld(true);
    const N = (this.N = {}), by = new Map(), plain = (g) => { const o = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) o.setAttribute(k, a.isInterleavedBufferAttribute ? flat(a) : a); o.setIndex(g.index); return o; };
    this.box = {}; this.parts = []; const screens = [];
    for (const n of [...src.children]) {
      const list = n.isMesh ? [n] : n.children.filter((o) => o.isMesh);
      if (n.name === 'cabin') { for (const o of list) { const m = new THREE.Mesh(plain(o.geometry), o.material); m.name = 'cabin:' + o.material.name; G.add(m); } continue; }
      const b = new THREE.Box3(); for (const o of list) { o.geometry.computeBoundingBox(); b.union(o.geometry.boundingBox); } b.translate(n.position); this.box[n.name] = b;
      if (/^(scr|baroW)/.test(n.name)) { for (const o of list) { const g = plain(o.geometry).translate(n.position.x, n.position.y, n.position.z); this.scr.map(n.name, g); screens.push(new THREE.Mesh(g, this.scr.mat)); } continue; }
      const p = (N[n.name] = { name: n.name, x: n.userData.axis ? new THREE.Vector3(...n.userData.axis) : null, slip: n.userData.slip, up: n.userData.parent || null, home: n.position.clone(), o: new THREE.Object3D(), M: new THREE.Matrix4(), L: null, use: [] });
      p.o.position.copy(n.position); this.parts.push(p); for (const o of list) { const k = o.material.name, g = plain(o.geometry); if (n.name === 'card') oneLight(g); (by.get(k) || by.set(k, { m: o.material, list: [] }).get(k)).list.push([p, g]); }
    }
    for (const p of this.parts) if (p.up) p.home.sub(N[p.up].home) && p.o.position.copy(p.home); // children in the frame of their parent
    this.parts.sort((a, b) => !!a.up - !!b.up);
    for (const [k, { m, list }] of by) {
      const V = list.reduce((s, [, g]) => s + g.attributes.position.count, 0), I = list.reduce((s, [, g]) => s + g.index.count, 0), B = new THREE.BatchedMesh(list.length, V, I, m); B.name = 'moving:' + k; B.frustumCulled = false; B.perObjectFrustumCulled = false; B.sortObjects = false;
      for (const [p, g] of list) p.use.push([B, B.addInstance(B.addGeometry(g))]);
      G.add(B);
    }
    for (const s of screens) { s.name = 'screen'; G.add(s); }
    this._pose(true);
  }

  _pose(all) {
    for (const p of this.parts) {
      p.o.updateMatrix(); if (p.up) p.M.multiplyMatrices(this.N[p.up].M, p.o.matrix); else p.M.copy(p.o.matrix);
      if (!all && p.L && p.L.equals(p.M)) continue; (p.L ||= new THREE.Matrix4()).copy(p.M); for (const [B, i] of p.use) B.setMatrixAt(i, p.M);
    }
  }

  _look() {
    const cab = (this.cab = CabinLight.of(this.root, { gain: 1.5, soft: 0.62 })), seen = new Set(); this.dials = [];
    const KIND = { tube: ['plastic', { rough: 0.4, bump: 0.06 }], trim: ['plastic', { rough: 0.6, bump: 0.35, tile: 0.12 }], panel: ['plastic', { rough: 0.5, bump: 0.16, tile: 0.1 }], hood: ['crinkle', {}], frame: ['plastic', { rough: 0.45, bump: 0.12 }], floor: ['crinkle', { rough: 0.75 }], bracket: ['metal', { rough: 0.45, bump: 0.12 }],
      seat: ['plastic', { rough: 0.42, bump: 0.12, tile: 0.25 }], cloth: ['cloth', { tile: 0.07, bump: 1.1 }], piping: ['leather', { tile: 0.12 }], web: ['cloth', { tile: 0.05, bump: 0.9, rough: 0.8 }], leather: ['leather', { tile: 0.12, bump: 1 }], grip: ['crinkle', { rough: 0.6, tile: 0.07 }], blackM: ['plastic', { rough: 0.4, bump: 0.12, tile: 0.1 }], steel: ['metal', { rough: 0.32, bump: 0.12 }] };
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return; const m = o.material, n = m.name || '';
      o.receiveShadow = !/glass|screen|placard/.test(n); o.castShadow = o.receiveShadow && !/^(trim|frame)$/.test(n); // sill and canopy frame lie against each other: their own shadow would be a saw-tooth line
      if (seen.has(m)) return; seen.add(m); m.userData.noWorld = true; if (m.map) { m.map.anisotropy = this.aniso; m.map.needsUpdate = true; }
      if (n === 'glass') { Object.assign(m, { transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, roughness: 0.05, metalness: 0, envMapIntensity: 0.32 }); m.color.set(0); return; }
      if (n === 'screen') return;
      if (n === 'carbon') { m.roughness = 0.34; twill(m); }
      if (n === 'dial' || n === 'placard') { m.roughness = n === 'dial' ? 0.75 : 0.6; m.emissiveMap = m.map; m.emissive.set(0xffe2b4); m.emissiveIntensity = 0; this.dials.push([m, n === 'dial' ? 1 : 0.5]); }
      if (n === 'needle' || n === 'needleO') { m.emissive.copy(m.color); m.emissiveIntensity = 0; this.dials.push([m, 0.6]); }
      if (n === 'lamp') { this.lamp = m; m.emissive.set(0xff1808); m.emissiveIntensity = 0; }
      if (cab) { if (KIND[n]) cab.surface(m, ...KIND[n]); else cab.light(m); } else m.envMapIntensity = 0.45;
      m.needsUpdate = true;
    });
    for (const o of this.root.getObjectsByProperty('type', 'Mesh')) if (o.material.name === 'glass') { o.renderOrder = 4; o.castShadow = o.receiveShadow = false; }
  }

  // clickable box of one or more parts
  at(names, spec, pad = 0.004, min = 0.012) {
    const b = new THREE.Box3(); for (const n of [].concat(names)) b.union(this.box[n]); const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    return this.addControl({ cursor: 'pointer', pos: c.toArray(), size: [s.x, s.y, s.z].map((v) => Math.max(min, v + pad)), ...spec });
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, st = () => sys.state, A = this.anim, on = (v) => (v ? 'ON' : 'OFF'), N = this.N;
    const knob = (n, guide, label, step, pad, min) => this.at(n, { guide, cursor: 'ew-resize', label, click: (l, e) => step(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey) }, pad, min);
    // ---- switches, breakers, key
    SWITCH.forEach(([g, t, get, put], i) => this.at('sw' + i, { guide: g, label: () => `${t} ${on(get(st()))}`, click: () => put(sys, !get(st())) }, 0.007, 0.017));
    for (const [id, t] of Object.entries(BREAKERS)) this.at('cb_' + id, { guide: 'CB ' + t, label: () => `Sigorta ${t}: ${sys.cb(id) ? 'takılı' : 'ÇEKİK'}`, click: () => sys.toggle('cb.' + id) }, 0.005, 0.015);
    this.at('key', { guide: 'Ignition', cursor: 'ew-resize', key: true, label: () => `Kontak ${MAGS[st().engine.magnetos] ?? '?'} (sağ yarı = ileri; BOTH'ta basılı tut = START)` }, 0.01, 0.034);
    // ---- instruments
    knob('baroK', 'Altimeter setting', () => `Altimetre ayarı ${Math.round(st().altimeter.baro * 33.8639)} hPa · ${st().altimeter.baro.toFixed(2)} inHg`, (s, f) => sys.set('altimeter.baro', st().altimeter.baro + s * (f ? 0.1 : 0.01)), 0.006, 0.016);
    this.at('gReset', { guide: 'G meter reset', label: () => `İvmeölçer: en çok ${(st().gMax ?? 1).toFixed(1)} g, en az ${(st().gMin ?? 1).toFixed(1)} g (tıkla: sıfırla)`, click: () => { sys.press('gmeter.reset'); A.gPush = 0.18; } }, 0.006, 0.016);
    this.at('edmStep', { guide: 'EDM STEP', label: () => 'Motor monitörü STEP: sonraki değer', click: () => { this.scr.step(); A.edmStep = 0.15; } }, 0.004, 0.011);
    this.at('edmLF', { guide: 'EDM LF', label: () => `Motor monitörü LF: fakirleştirme (LEAN) ${on(this.scr.lean)}`, click: () => { this.scr.leanFind(); A.edmLF = 0.15; } }, 0.004, 0.011);
    // ---- radio: right knob 25 kHz (Shift: 1 MHz), display = swap, MDE = step, STO = previous frequency
    const khz = () => (this.scr.step1 ? 1 : 0.025), tune = (s, f) => { const d = f ? 1 : khz(), v = st().com1.standby + s * d; sys.set('com1.standby', v > 136.976 ? v - 19 : v < 117.999 ? v + 19 : v); A.frq = (A.frq || 0) + s * 24; };
    const f3 = () => `${st().com1.active.toFixed(3)} ⇄ ${st().com1.standby.toFixed(3)}`, swap = () => { this.scr.prev = st().com1.active; sys.press('com1.swap'); };
    knob('comFrq', 'COM MHz', () => `COM bekleyen ${st().com1.standby.toFixed(3)} (adım ${khz() === 1 ? '1 MHz' : '25 kHz'}; Shift: 1 MHz)`, tune, 0.003, 0.012);
    knob('comVol', 'COM volume', () => `COM ses %${Math.round((A.vol ?? 0.6) * 100)}`, (s) => { A.vol = clamp((A.vol ?? 0.6) + s * 0.1, 0, 1); }, 0.003, 0.012);
    this.at('scrCOM', { guide: 'COM', label: () => `COM ${f3()} (tıkla: değiştir)`, click: swap }, 0.002, 0.008);
    this.at('comMde', { guide: 'COM MDE', label: () => `MDE: ayar adımı ${khz() === 1 ? '1 MHz' : '25 kHz'}`, click: () => { this.scr.step1 = !this.scr.step1; A.comMde = 0.15; } }, 0.003, 0.009);
    this.at('comSto', { guide: 'COM STO', label: () => `STO: önceki frekans ${(this.scr.prev ?? st().com1.active).toFixed(3)}`, click: () => { if (this.scr.prev) sys.set('com1.standby', this.scr.prev); A.comSto = 0.15; } }, 0.003, 0.009);
    // ---- left hand: throttle, smoke button, propeller and mixture
    const lever = (n, guide, name, get, set, k, pad, min) => this.at(n, { guide, cursor: 'ns-resize', label: () => `${name} %${Math.round(get() * 100)}`, drag: (dy) => set(clamp(get() - (dy / 160) * k, 0, 1)), wheel: (s) => set(clamp(get() + s * 0.05 * k, 0, 1)), click: () => {} }, pad, min);
    const thr = (v) => { fm.controls.throttle = v; sys.set('engine.throttle', v); };
    const tb = this.box.throttle; this.hThr = this.addControl({ guide: 'Throttle', cursor: 'ns-resize', pos: [tb.min.x + 0.036, tb.max.y - 0.075, tb.getCenter(new THREE.Vector3()).z], size: [0.075, 0.135, 0.08], label: () => `Gaz kolu %${Math.round((fm.controls.throttle || 0) * 100)}`, drag: (dy) => thr(clamp((fm.controls.throttle || 0) - dy / 160, 0, 1)), wheel: (s) => thr(clamp((fm.controls.throttle || 0) + s * 0.05, 0, 1)) });
    this.hSmk = this.at('smokeBtn', { guide: 'Smoke', label: () => (st().smoke.arm ? `Duman düğmesi ${on(st().smoke.on)} · yağ %${Math.round((st().smoke.oil ?? 1) * 100)}` : 'Duman düğmesi: önce SMOKE ARM'), click: () => sys.toggle('smoke.on') }, 0.004, 0.022);
    this.hProp = lever('propK', 'Propeller', 'Pervane (mavi; içeri = yüksek devir)', () => st().engine.prop ?? 1, (v) => sys.set('engine.prop', v), 1, 0.006, 0.034); this.hMix = lever('mixK', 'Mixture', 'Karışım (kırmızı; çekili = CUTOFF)', () => st().engine.mixture ?? 0, (v) => sys.set('engine.mixture', v), 1, 0.006, 0.034);
    // ---- right hand: trim, fuel selector
    const trim = (d) => { fm.controls.trim = clamp((fm.controls.trim || 0) + d, -1, 1); }, bb = this.box.trim; this.hTrim = this.addControl({ guide: 'Elevator trim', cursor: 'ns-resize', pos: [0.262, bb.max.y - 0.014, 1.40], size: [0.04, 0.05, 0.045], label: () => { const t = Math.round((fm.controls.trim || 0) * 100); return `Yükseliş trimi %${Math.abs(t)} ${t > 0 ? 'burun yukarı' : t < 0 ? 'burun aşağı' : '(nötr)'}`; }, drag: (dy) => trim(dy / 160), wheel: (s) => trim(-s * 0.05), click: () => {} });
    const sel = (d) => sys.set('fuel.selector', SEL[clamp(SEL.indexOf(st().fuel.selector) + d, 0, 2)]);
    this.at('fuelSel', { guide: 'Fuel selector', cursor: 'ew-resize', label: () => `Yakıt seçici ${SELNAME[st().fuel.selector] || '?'} (tıkla: sıradaki)`, click: () => { const i = SEL.indexOf(st().fuel.selector); sys.set('fuel.selector', SEL[(i + 1) % 3]); }, wheel: sel }, 0.01, 0.06);
    // ---- canopy handle, vents, pedals (brakes), lamp strip under the hood lip
    this.at('latchR', { guide: 'Canopy', label: () => `Kanopi ${this.ac.doorCmd ? 'AÇIK' : 'kapalı, kilitli'} (U; yalnız yerde)`, click: () => { this.msg = this.ac.toggleCargoDoor(); } }, 0.01, 0.03);
    for (const [n, t] of [['ventL', 'Sol'], ['ventR', 'Sağ']]) this.at(n, { guide: 'Vent ' + t, label: () => `${t} havalandırma ${A[n] ? 'açık' : 'kapalı'}`, click: () => { A[n] = A[n] ? 0 : 1; } }, 0.008, 0.04);
    this.at(['pedRl', 'pedRr'], { guide: 'Parking brake', label: () => `Frenler ${fm.controls.parkingBrake ? 'TUTULUYOR' : 'bırakıldı'} (V)`, click: () => { fm.controls.parkingBrake = !fm.controls.parkingBrake; } }, 0.01, 0.05);
    const dim = (s) => sys.set('lights.panel', clamp((st().lights.panel || 0) + s, 0, 1)); this.addControl({ guide: 'Panel lights', cursor: 'ew-resize', pos: [0, 0.468, 1.262], size: [0.2, 0.02, 0.03], label: () => `Panel ışığı %${Math.round((st().lights.panel || 0) * 100)}`, click: (l) => dim(l.x > 0 ? 0.2 : -0.2), wheel: (s) => dim(s * 0.1) });
    void N;
  }

  update(dt, r, inside) {
    this._r = r; this.inside = inside; if (!this.root) return;
    const cam = this.world?.camera; this.root.visible = inside || !cam || cam.position.distanceToSquared(this.ac.root.position) < 3600;
    if (!this.root.visible) return;
    this.cab?.update(this.ac.root, this.world);
    if (!inside) { this._acc = (this._acc || 0) + (dt || 0); if ((this._n = (this._n || 0) + 1) % 4 && dt) return; dt = this._acc; this._acc = 0; }
    const st = this.sys.state, c = this.fm.controls, A = this.anim, D = dt || 0, N = this.N, R = r || {}, cb = (n) => this.sys.cb(n);
    const E = (k, v, q = 12) => (A[k] = ease(A[k] ?? v, v, D, q)), turn = (n, deg) => { const p = N[n]; if (p) p.o.quaternion.setFromAxisAngle(p.x, deg * DEG); }, push = (n, m) => { const p = N[n]; p.o.position.copy(p.home).addScaledVector(p.x || _Z, m); };
    const pow = !!(r?.powered ?? st.electrical.battery), night = clamp(this.world?.sky?.night ?? (this.world?.isNight ? 1 : 0), 0, 1), el = (n) => pow && cb(n);
    // ---- instruments: air data and engine gauges read directly, the oil, fuel and ampere gauges need the bus and their breaker
    const ias = E('ias', Math.max(0, R.ias || 0), 14); turn('asiN', -LAW.asi(ias)); turn('fAsi', -LAW.asi(ias));
    const alt = E('alt', R.altitude || 0, 10); turn('altA', -alt * 0.36); turn('altB', -alt * 0.036); turn('altC', -alt * 0.0036); turn('fAltA', -alt * 0.36); turn('fAltB', -alt * 0.036);
    turn('rpmN', -LAW.rpm(E('rpm', clamp(R.rpm || 0, 0, 3400), 9))); turn('mapN', -LAW.map(E('map', clamp(R.map ?? 29.9, 10, 35), 6))); turn('ffN', -LAW.ff(E('ff', clamp(st.engine.mixture > 0.02 || R.rpm > 300 ? R.fuelFlow || 0 : 0, 0, 40), 4)));
    turn('oilP', -LAW.oilP(E('oilP', el('oilInd') ? clamp(R.oilPress || 0, 0, 122) : -4, 4))); turn('oilT', -LAW.oilT(E('oilT', el('oilInd') ? clamp(R.oilTemp || 0, 96, 262) : 96, 1.5)));
    turn('gN', -LAW.g(clamp(E('g', R.gload ?? 1, 11), -8.4, 12.4))); turn('gMax', -LAW.g(clamp(R.gMax ?? 1, 1, 12.4))); turn('gMin', -LAW.g(clamp(R.gMin ?? 1, -8.4, 1)));
    turn('ampN', -clamp(E('amps', pow ? R.amps || 0 : 0, 5), -62, 62)); turn('fuelAN', -LAW.fuelA(E('fa', el('fuelQty') ? R.fuelAcroL || 0 : -1.5, 1.2))); turn('fuelWN', -LAW.fuelW(E('fw', el('fuelQty') ? R.fuelWingL || 0 : -4, 1.2)));
    { // magnetic compass: damped card, turns and accelerations swing it
      const b = (R.trueBank ?? R.bank ?? 0) * DEG, t = R.compass ?? R.heading ?? 0, k = Math.abs(b) > 1.2 ? 0.35 : 1; A.card = D ? A.card + wrap180(t - A.card) * Math.min(1, D * 2.4 * k) : t; if (!Number.isFinite(A.card)) A.card = t; turn('card', A.card); }
    { const a = clamp(-(R.slip || 0) * 4.5, -1, 1) * 11.5 * DEG, p = N.ball, q = E('slip', a, 7); p.o.position.set(p.home.x + p.slip * Math.sin(q), p.home.y + p.slip * (1 - Math.cos(q)), p.home.z); }
    // ---- controls
    SWITCH.forEach(([, , get], i) => turn('sw' + i, E('sw' + i, get(st) ? -24 : 24, 22)));
    for (const id in BREAKERS) push('cb_' + id, E('cb_' + id, cb(id) ? 0 : 0.006, 18));
    turn('key', -E('key', KEY[st.engine.magnetos] ?? 0, 14)); turn('baroK', st.altimeter.baro * 900); turn('comVol', -(A.vol ?? 0.6) * 270 + 135); turn('comFrq', -E('frqA', A.frq || 0, 16));
    for (const [n, k, m] of [['gReset', 'gPush', 0.0016], ['edmStep', 'edmStep', 0.0012], ['edmLF', 'edmLF', 0.0012], ['comMde', 'comMde', 0.0012], ['comSto', 'comSto', 0.0012]]) { A[k] = Math.max(0, (A[k] || 0) - D); push(n, A[k] > 0 ? -m : 0); }
    const pt = E('pitch', c.pitch || 0, 14) * 15, rl = E('roll', c.roll || 0, 14) * 15; for (const n of ['stickR', 'stickF']) N[n].o.rotation.set(pt * DEG, 0, -rl * DEG);
    const yw = E('yaw', c.yaw || 0, 12) * 15, tb = E('toe', Math.max(c.brake || 0, c.parkingBrake ? 1 : 0), 9) * 7; for (const f of 'RF') { turn(`ped${f}r`, -yw - tb); turn(`ped${f}l`, yw - tb); }
    turn('throttle', (0.36 - 0.72 * E('thr', c.throttle || 0, 16)) / DEG); push('smokeBtn', 0); N.smokeBtn.o.position.y -= E('smk', st.smoke?.on ? 0.0016 : 0, 20);
    push('propK', (1 - E('prop', st.engine.prop ?? 1, 14)) * 0.045); push('mixK', (1 - E('mix', st.engine.mixture ?? 0, 14)) * 0.045); turn('trim', E('trim', c.trim || 0, 10) * 20);
    turn('fuelSel', E('sel', SELPOS[st.fuel.selector] ?? 180, 9)); turn('ventL', E('vL', A.ventL ? 38 : 0, 8)); turn('ventR', E('vR', A.ventR ? -38 : 0, 8));
    turn('canopyIn', -85 * this.ac.canopyPos()); const la = E('latch', this.ac.doorCmd || this.ac.door > 0.01 ? 78 : 0, 8); turn('latchR', -la); turn('latchF', -la);
    this._pose();
    // ---- lamps
    const lv = pow && (R.volts ?? 14) < 13; if (this.lamp) this.lamp.emissiveIntensity = lv ? 2.2 - night : 0;
    const dim = pow ? st.lights.panel || 0 : 0, gl = dim * (0.02 + 0.3 * night); for (const [m, k] of this.dials) m.emissiveIntensity = gl * k;
    this.panelLight.intensity = dim * night * 0.16; this.cabinLight.intensity = dim * night * 0.012 + 0.0025 * night;
    // hit boxes follow the levers
    if (inside) {
      const f = (h, n, v) => { if (!h) return; const p = (h.userData.p ||= h.position.clone().sub(N[n].home)); h.position.copy(p).applyQuaternion(N[n].o.quaternion).add(N[n].home); h.quaternion.copy(N[n].o.quaternion); void v; };
      f(this.hThr, 'throttle'); f(this.hSmk, 'throttle'); f(this.hTrim, 'trim'); for (const [h, n] of [[this.hProp, 'propK'], [this.hMix, 'mixK']]) h.position.copy(h.userData.p ||= h.position.clone()).add(N[n].o.position).sub(N[n].home);
    }
    this.scr.update(D, R, { pow, cb, night, dim, st, inside });
  }
}
const _Z = new THREE.Vector3(0, 0, 1);
