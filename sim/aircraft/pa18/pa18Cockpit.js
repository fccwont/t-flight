// Piper PA-18-150 Super Cub cabin: the J3Cub team's PA-18 for FlightGear (assets/models/pa18_pit.glb, GPL, tools/gltf/pack_pa18.mjs):
// panel, gauges, radios, switches, breakers, sticks, pedals, handles and seats, all driven by our systems (pa18Props.js), under
// baked daylight with real surfaces (cabinLight.js). Every control sits on the object the source has for it; pointer / guide /
// highlight contract: C172FGCockpit. pit frame: X right, Y up, Z aft in the source's own frame, set on the aircraft by ac.place().
import * as THREE from 'three';
import { SR22Cockpit } from '../sr22/sr22Cockpit.js';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { CabinLight } from '../cabinLight.js';
import { microSurface } from '../pitLook.js';
import { navReceiver } from '../../systems/radios.js';
import { PA18Props } from './pa18Props.js';

const URL_PIT = new URL('../../../assets/models/pa18_pit.glb', import.meta.url).href;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), wrap360 = (a) => ((a % 360) + 360) % 360, wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1), deg3 = (v) => String(Math.round(wrap360(v)) || 360).padStart(3, '0');
const MAGS = ['OFF', 'R', 'L', 'BOTH', 'START'], SEL = ['OFF', 'LEFT', 'RIGHT'], SELNAME = { OFF: 'KAPALI', LEFT: 'SOL', RIGHT: 'SAĞ' }, QUARTER = { OFF: 0, LEFT: 1, RIGHT: 3 };
// electrical switches: name in anim.sw -> [guide name, label, state paths, circuit breaker]; the ALT breaker cuts the alternator only
const SW = {
  master: ['Master', 'MASTER (akü + alternatör)', ['electrical.battery', 'electrical.bat2', 'electrical.gen1', 'electrical.gen2']], avionics: ['Avionics', 'AVION (telsizler)', ['electrical.avionics'], 'avionics'],
  nav: ['NAV', 'NAV LT (seyir ışıkları)', ['lights.nav'], 'navlt'], beacon: ['BEACON', 'BEACON', ['lights.beacon'], 'bcnlt'], strobe: ['STROBE', 'STROBE', ['lights.strobe'], 'strobe'],
  landing: ['LAND', 'LAND LT (iniş ışığı)', ['lights.landing'], 'landing'], taxi: ['TAXI', 'TAXI LT (taksi ışığı)', ['lights.taxi'], 'landing'], pitot: ['Pitot heat', 'PITOT HEAT', ['pitotHeat'], 'pitot-heat'],
};
const GENS = ['electrical.gen1', 'electrical.gen2'], CB = [['master', 'ALT'], ['turn-coordinator', 'GYRO'], ['pitot-heat', 'PITOT'], ['instr', 'INSTR'], ['intlt', 'PANEL'], ['avionics', 'RADIO'], ['navlt', 'NAV'], ['landing', 'LAND'], ['bcnlt', 'BCN'], ['strobe', 'STRB']];
// surfaces that get real grain: [materials, kind, changes] of cabinLight.js. cab_misc = eight flat paints side by side
// (black, rubber, steel, chrome, red, cast metal, firewall, cloth of the wing roots)
const P8 = (i, kind, over) => [i / 8, 0, (i + 1) / 8, 1, kind, over];
export const PA18_SURFACES = [
  [/^cab_wall/, 'leather', { rough: 0.62, bump: 0.16, tile: 0.24 }], [/^cab_floor/, 'plastic', { rough: 0.6, bump: 0.08 }], [/^cab_seat/, 'leather', { rough: 0.5, bump: 0.5, tile: 0.2 }],
  [/^cab_misc/, { base: 'plastic', rects: [P8(1, 'crinkle', { rough: 0.82 }), P8(2, 'metal', { rough: 0.42 }), P8(3, 'metal', { rough: 0.26 }), P8(4, 'plastic', { rough: 0.35, bump: 0.04 }), P8(5, 'metal', { rough: 0.6 }), P8(6, 'metal', { rough: 0.6 }), P8(7, 'headliner')] }, { rough: 0.5, bump: 0.06 }],
  [/^cab_placard/, 'plastic', { rough: 0.45, bump: 0.03 }], [/^panel\b/, 'crinkle', { rough: 0.66, bump: 0.45 }],
];

const lit = (m) => m.emissive && m.emissive.r + m.emissive.g + m.emissive.b > 0.5; // digits and lamps of the radios

export class PA18Cockpit extends SR22Cockpit {
  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const root = (this.root = new THREE.Group()), pitG = (this.model = new THREE.Group());
    root.name = 'pa18-cockpit'; this.ac.place(root); root.add(pitG); this.ac.root.add(root); root.updateMatrixWorld(true);
    // k: knobs and buttons, sw: switch levers, cb: breakers (1 = pulled); everything at rest while the hit boxes are measured
    const A = Object.assign(this.anim, { k: { comVol: 0.6, navVol: 0.6, adfVol: 0.6, dmeOn: 1, dmeSrc: 1, dmeKts: 1, tempMode: 1 }, sw: {}, cb: {}, adf: { adf: 1, bfo: 0, mode: 0, flight: 0, elapsed: 0, needle: 90 }, thr: 0, mix: 0, carb: 0, prime: 0, heat: 0, defrost: 0, altStatic: 0, park: 0, thumb: 0, flap: 0, trim: 0, sel: 0, brake: 0, tc: 0, temp: 0, dome: 0, dme: null });
    this.set = { ...A.k, domeSw: 0, heat: 0, defrost: 0, altStatic: 0 }; this.out = {}; this.lever = {}; this.keys = {}; this.riders = [];
    this.props = new PA18Props({ sys: this.sys, fm: this.fm, world: this.world, anim: A });
    const sys = this.sys, reset = sys.reset; sys.reset = (...a) => { this.out = {}; return reset.apply(sys, a); }; // a new start: every breaker pushed in
    this.pit = new SR71FGPit({ parent: pitG, get: this.props.get, world: this.world, url: URL_PIT, offset: [0, 0, 0], name: 'pa18-cabin', knob: true, castShadow: true, envIntensity: 0.5, dialMat: (m) => /^(atlas|panel\b)/.test(m.name || '') && !lit(m), dialGlow: [0.55, 0.5, 0.4] });
    await this.pit.load();
    // parts the source paints black over a white picture (compass housing) must not glow with the dials at night
    for (const m of this.pit.dialMats) if (m.vertexColors) {
      const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m);
      m.onBeforeCompile = (sh, r) => { prev?.call(m, sh, r); sh.fragmentShader = sh.fragmentShader.replace('vec3( 0.299, 0.587, 0.114 ) ) );', 'vec3( 0.299, 0.587, 0.114 ) ) );\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\ntotalEmissiveRadiance *= smoothstep( 0.0, 0.2, max( vColor.r, max( vColor.g, vColor.b ) ) );\n#endif'); };
      m.customProgramCacheKey = () => (key ? key() : '') + '|paint'; m.needsUpdate = true;
    }
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this._look();
    this.mats = []; const seen = new Set(); root.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && !seen.has(m) && !this.cab?.mats.has(m)) { seen.add(m); this.mats.push(m); } });
    // fill lamp only without the baked light; at night the lamp over the panel and the two dome lamps in the wing roots
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 2.6, 1.2); this.cabinLight.position.set(0, -0.1, 0.45);
    this.panelLight = new THREE.SpotLight(0xffd9a8, 0, 1.5, 0.95, 0.85, 1); this.panelLight.position.set(0.03, -0.02, 0.14); this.panelLight.target.position.set(0, -0.47, -0.18);
    this.domeLight = new THREE.PointLight(0xffe0b4, 0, 2.6, 1.3); this.domeLight.position.set(0, 0.0, 0.42);
    pitG.add(this.cabinLight, this.panelLight, this.panelLight.target, this.domeLight); pitG.updateMatrixWorld(true);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), hl = (c) => { const l = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: c, transparent: true, depthTest: false })); l.renderOrder = 30; l.visible = false; pitG.add(l); return l; };
    this.highlight = hl(0x7fd8ff); this.guideBox = hl(0xffd23f);
    progress(1, 'Kokpit hazır');
    return this;
  }

  _look() {
    const seen = new Set(), cab = (this.cab = CabinLight.of(this.root, { gain: 1.9, soft: 0.55, sun: 0.5 })); this.displays = [];
    // digits and lamps of the radios glow through their own picture
    this.root.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && m.map && !m.emissiveMap && lit(m)) { m.emissiveMap = m.map; m.emissive.setScalar(1); m.userData.display = true; this.displays.push(m); m.needsUpdate = true; } });
    this.root.traverse((o) => { for (const m of [].concat(o.material || [])) if (/^panel_parts_scroll/.test(m.name) && this.lowVolt !== m) { this.lowVolt = m; m.emissiveMap = m.map; m.emissive.setRGB(1, 0.32, 0.22); m.emissiveIntensity = 0; m.userData.display = true; m.needsUpdate = true; } }); // LOW VOLTAGE lamp
    cab?.dress(this.root, PA18_SURFACES);
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return;
      if (o.isBatchedMesh && !o.material.transparent) o.castShadow = true;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue; seen.add(m);
        for (const t of [m.map, m.emissiveMap]) if (t && t.anisotropy !== this.aniso) { t.anisotropy = this.aniso; t.needsUpdate = true; }
        if (m.blending === THREE.AdditiveBlending) { m.roughness = 0.03; m.envMapIntensity = 0.3; m.userData.glass = true; continue; }
        if (!cab) { m.roughness = 0.65; m.envMapIntensity = 0.45; if (/^(cab_wall|cab_seat|panel)/.test(m.name)) microSurface(m, 0.3, 0.5); }
        if (/^cab_wall/.test(m.name)) m.color.setRGB(0.6, 0.575, 0.52); // the sheet is white: warm grey side panels
        m.needsUpdate = true;
      }
    });
  }

  // ---------------------------------------------------------------------------------------------------------------- controls
  // a zone on an object: pad = rim around it, min = smallest side
  _at(inst, obj, spec, pad = 0.003, min = 0.01) { const b = this._box(inst ? new RegExp(`^${inst}$`) : /(?:)/, new RegExp(`^${obj}$`), pad, min); if (!b) { console.warn('PA18 cockpit: no object', inst, obj); return null; } return this.addControl({ cursor: 'pointer', ...b, ...spec }); }
  // knobs seen from the side hide what stands behind them: a flat zone, w wide, at the front of the knob
  _face(inst, obj, w, spec, dx = 0) { const b = this._box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`), 0, 0.001); if (!b) { console.warn('PA18 cockpit: no object', inst, obj); return null; } return this.addControl({ cursor: 'pointer', pos: [b.pos[0], b.pos[1], b.pos[2] + b.size[2] / 2 - 0.001], size: [w + 2 * dx, w, 0.002], ...spec }); }
  // a zone in the rest pose of a moving part; it rides on the part
  _ride(obj, pos, size, spec) { const m = this.addControl({ cursor: 'pointer', pos, size, ...spec }), L = this.pit.find(/(?:)/, new RegExp(`^${obj}$`)); if (L) this.riders.push({ m, L, p: m.position.clone() }); else console.warn('PA18 cockpit: no moving part', obj); return m; }
  _press(k, t = 0.18) { this.anim.k[k] = 1; this.keys[k] = t; }

  // a switch shows the pilot's choice; while its breaker is pulled no current flows whatever the lever says
  _st(p) { return p.split('.').reduce((a, k) => a?.[k], this.sys.state); }
  _on(k) { return this.out[SW[k][3]] ? !!this.lever[k] : !!this._st(SW[k][2][0]); }
  _flip(k) { const v = !this._on(k); if (this.out[SW[k][3]]) this.lever[k] = v; else for (const p of SW[k][2]) this.sys.set(p, v && !(this.out.master && GENS.includes(p))); }
  _breaker(b) {
    const v = (this.out[b] = !this.out[b]); if (b === 'master') for (const p of GENS) this.sys.set(p, !v && !!this.sys.state.electrical.battery);
    for (const k in SW) if (SW[k][3] === b) { if (v) this.lever[k] = !!this._st(SW[k][2][0]); for (const p of SW[k][2]) this.sys.set(p, v ? false : this.lever[k]); }
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, A = this.anim, K = A.k, S = this.set, st = () => sys.state, on = (v) => (v ? 'ON' : 'OFF'), at = (...a) => this._at(...a), face = (...a) => this._face(...a);
    const turn = (step) => ({ cursor: 'ew-resize', click: (l, e) => step(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey) }), flat = (m) => { if (m) { m.position.z += m.scale.z / 2 - 0.004; m.scale.z = 0.008; m.updateMatrixWorld(); } return m; };
    // ---- panel, left side: primer, alternate static, carburettor heat, pitot heat, mixture
    flat(at(null, 'primer_p18', { guide: 'Primer', label: () => `El primeri: her tıklama bir strok (${Math.round((sys.main.prime || 0) * 4)} / 4)`, click: () => { sys.press('engine.prime'); this.primeT = 0.5; } }, 0.006, 0.02));
    at(null, 'AltStaticAir', { guide: 'Alternate static', label: () => `Yedek statik (ALT STATIC) ${S.altStatic ? 'AÇIK: kabin havası' : 'KAPALI'}`, click: () => { S.altStatic = S.altStatic ? 0 : 1; } }, 0.004, 0.02);
    flat(at(null, 'carb_heat_p18', { guide: 'Carb heat', label: () => `Karbüratör ısısı ${st().engine.carbHeat ? 'SICAK (çekili)' : 'SOĞUK'}`, click: () => sys.toggle('engine.carbHeat') }, 0.003, 0.02));
    const M = () => st().engine.mixture ?? 0, mix = (v) => sys.set('engine.mixture', clamp(v, 0, 1));
    this._ride('mixture_p18', [-0.1995, -0.5705, -0.095], [0.032, 0.032, 0.03], { guide: 'Mixture', cursor: 'ns-resize', label: () => `Karışım (MIXTURE) %${Math.round(M() * 100)}: içeri = zengin, dışarı = CUTOFF`, click: (l) => mix(M() + (l.y > 0 ? 0.1 : -0.1)), wheel: (s) => mix(M() + s * 0.05), drag: (dy) => mix(M() - dy / 220) });
    // ---- right side: ignition key, cabin heat, defroster
    face('ignition', 'magsw', 0.05, { guide: 'Ignition', cursor: 'ew-resize', key: true, label: () => `Kontak ${MAGS[st().engine.magnetos] ?? '?'} (sağ yarı = ileri; BOTH'ta basılı tut = START)` });
    flat(at(null, 'cabin_heat_p18', { guide: 'Cabin heat', label: () => `Kabin ısıtması (CABIN HEAT) ${S.heat ? 'AÇIK (çekili)' : 'KAPALI'}`, click: () => { S.heat = S.heat ? 0 : 1; } }, 0.003, 0.02));
    flat(at(null, 'cabin_def_p18', { guide: 'Defroster', label: () => `Ön cam buğu çözücü (DEFROST) ${S.defrost ? 'AÇIK (çekili)' : 'KAPALI'}`, click: () => { S.defrost = S.defrost ? 0 : 1; } }, 0.003, 0.02));
    // ---- switches and circuit breakers
    for (const k in SW) at('breakers', k === 'pitot' ? 'switch_pitot' : `switch_${k}_p18`, { guide: SW[k][0], label: () => `${SW[k][1]} ${on(this._on(k))}${this.out[SW[k][3]] ? ' · sigortası çekik' : ''}`, click: () => this._flip(k) }, 0.008, 0.014);
    const L = () => st().lights.panel || 0, dim = (v) => sys.set('lights.panel', clamp(Math.round(v * 20) / 20, 0, 1));
    at('breakers', 'switch_panel_p18', { guide: 'Panel lights', label: () => `PANEL LT (panel lambası) %${Math.round(L() * 100)}${this.out.intlt ? ' · sigortası çekik' : ''} (teker: kıs / aç)`, click: () => { if (L() > 0.02) { this.dim0 = L(); dim(0); } else dim(this.dim0 || 0.8); }, wheel: (s) => dim(L() + s * 0.1) }, 0.008, 0.014);
    for (const [b, t] of CB) at('breakers', b + '_breaker', { guide: 'CB ' + t, label: () => `Sigorta ${t}: ${this.out[b] ? 'ÇEKİK' : 'takılı'}`, click: () => this._breaker(b) }, 0.003, 0.0135);
    at('dome', 'dome_toggle', { guide: 'Dome light', label: () => `Kabin lambası ${on(S.domeSw)}`, click: () => { S.domeSw = S.domeSw ? 0 : 1; } }, 0.012, 0.03);
    // ---- instruments
    const baro = (s, f) => sys.set('altimeter.baro', st().altimeter.baro + s * (f ? 0.1 : 0.01)), P = 0.004;
    flat(at('alt', 'Knob', { guide: 'Altimeter setting', label: () => `Altimetre ayarı ${st().altimeter.baro.toFixed(2)} inHg · ${Math.round(st().altimeter.baro * 33.8639)} hPa`, ...turn(baro) }, P, 0.016));
    flat(at('ai', 'AdjustKnob', { guide: 'Horizon', label: () => `Suni ufuk çizgisi ${(S.horizon || 0) > 0 ? '+' : ''}${(S.horizon || 0).toFixed(1)}°`, ...turn((s) => { S.horizon = clamp((S.horizon || 0) + s * 0.5, -8, 8); }) }, P, 0.016));
    flat(at('vor', 'disk', { guide: 'NAV1 OBS', label: () => `NAV1 OBS ${deg3(st().nav1.obs)}° (Shift: 10°)`, ...turn((s, f) => sys.set('nav1.obs', wrap360(st().nav1.obs + s * (f ? 10 : 1)))) }, P, 0.016));
    flat(at('adfind', 'HDGSelector', { guide: 'ADF card', label: () => `ADF gülü ${deg3(st().adf.card)}° (Shift: 10°)`, ...turn((s, f) => sys.set('adf.card', wrap360(st().adf.card + s * (f ? 10 : 1)))) }, P, 0.016));
    flat(at('hi', 'Hdg-Knob', { guide: 'Heading bug', label: () => `Baş işareti (HDG) ${deg3(st().ap.hdgBug)}° (Shift: 10°)`, ...turn((s, f) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (f ? 10 : 1)))) }, P, 0.014));
    flat(at('hi', 'OBS-Knob', { guide: 'Heading indicator set', label: () => `Yön cayrosu ${deg3(this._r?.heading ?? 0)}° · pusula ${deg3(this._r?.compass ?? this._r?.heading ?? 0)}° (çevir: ayarla)`, ...turn((s, f) => sys.set('dg.offset', st().dg.offset + s * (f ? 10 : 1))) }, P, 0.014));
    at('iat', 'toggle', { guide: 'Thermometer', label: () => `Termometre: ${S.tempMode ? 'OAT (dış hava)' : 'IAT (kabin)'}`, click: () => { S.tempMode = S.tempMode ? 0 : 1; } }, 0.006, 0.014);
    // ---- DME KI 266
    at('dme', 'SourceSelectorKnob', { guide: 'DME source', label: () => `DME kaynağı ${['', 'N1 (NAV1)', 'HLD (tut)', 'N2 (NAV2)'][S.dmeSrc]}`, ...turn((s) => { S.dmeSrc = clamp(S.dmeSrc + s, 1, 3); }) }, 0.002, 0.016);
    at('dme', 'PowerSwitch\\.Lever', { guide: 'DME', label: () => `DME ${on(S.dmeOn)}`, click: () => { S.dmeOn = S.dmeOn ? 0 : 1; } }, 0.006, 0.014);
    at('dme', 'ModeSwitch', { guide: 'DME mode', label: () => `DME sağ gösterge: ${S.dmeKts ? 'KTS (yer hızı)' : 'MIN (istasyona dakika)'}`, click: () => { S.dmeKts = S.dmeKts ? 0 : 1; } }, 0.005, 0.012);
    // ---- NAV / COM KX 165: the outer knob of a pair tunes MHz, the inner one kHz
    for (const [U, id, dec, small] of [['COM', 'com1', 3, 0.025], ['NAV', 'nav1', 2, 0.05]]) {
      const u = U.toLowerCase(), sb = () => st()[id].standby.toFixed(dec), G = id.toUpperCase(), tune = (d, k) => (s) => { K[k] = (K[k] || 0) + s * 60; sys.adjust(id + '.standby', s * d); };
      at('nav1', `${U}xfer`, { guide: G, label: () => `${G} ${st()[id].active.toFixed(dec)} ⇄ ${sb()} (tıkla: değiştir)`, click: () => { this._press(u + 'Swap'); sys.press(id + '.swap'); } }, 0.004, 0.011);
      face('nav1', `${U}knobMHZ`, 0.022, { guide: `${G} MHz`, label: () => `${G} bekleyen ${sb()} (dış düğme: MHz)`, ...turn(tune(1, u + 'M')) }, 0.003); face('nav1', `${U}knobKHZ`, 0.0115, { guide: `${G} kHz`, label: () => `${G} bekleyen ${sb()} (iç düğme: kHz)`, ...turn(tune(small, u + 'K')) });
      at('nav1', `${U}vol`, { guide: `${G} volume`, label: () => `${G} ses %${Math.round(S[u + 'Vol'] * 100)}${S[u + 'Vol'] > 0.02 ? '' : ' (KAPALI)'}`, ...turn((s) => { S[u + 'Vol'] = clamp(Math.round((S[u + 'Vol'] + s * 0.1) * 10) / 10, 0, 1); }) }, 0.002, 0.012);
    }
    at('nav1', 'COMchan', { guide: 'COM1 CHAN', label: () => 'CHAN: bekleyene 121,500 (acil durum) yaz', click: () => { this._press('comChan'); sys.set('com1.standby', 121.5); } }, 0.003, 0.009);
    // ---- ADF KR 87
    const D = A.adf, F87 = () => `ADF ${st().adf.active} ⇄ ${st().adf.standby} kHz`, dial = (d, k) => (s, f) => { K[k] = (K[k] || 0) + s * 6; sys.adjust('adf.standby', s * d * (f ? (d > 1 ? 0.1 : 10) : 1)); }, B87 = (o, spec) => at('adfrx', o.replace('.', '\\.'), spec, 0.003, 0.0095);
    B87('knobs.ADF', { guide: 'ADF mode', label: () => `ADF ${D.adf ? 'yön bulma (ADF)' : 'yalnız dinleme (ANT)'}`, click: () => { D.adf = D.adf ? 0 : 1; } }); B87('knobs.BFO', { guide: 'ADF BFO', label: () => `ADF BFO ${on(D.bfo)}`, click: () => { D.bfo = D.bfo ? 0 : 1; } });
    B87('knobs.FRQ', { guide: 'ADF FRQ', label: () => `${F87()} (tıkla: ${D.mode ? 'bekleyen frekansı göster' : 'değiştir'})`, click: () => { this._press('adfFrq'); if (D.mode) D.mode = 0; else sys.press('adf.swap'); } });
    B87('knobs.FLT', { guide: 'ADF FLT', label: () => 'ADF saati: uçuş süresi / geçen süre (FLT / ET)', click: () => { this._press('adfFlt'); D.mode = D.mode === 1 ? 2 : 1; } }); B87('knobs.SET', { guide: 'ADF SET', label: () => 'ADF saati: geçen süreyi sıfırla (SET / RST)', click: () => { this._press('adfSet'); D.elapsed = 0; D.mode = 2; } });
    face('adfrx', 'FRQOuter', 0.016, { guide: 'ADF tune', label: () => `ADF bekleyen ${st().adf.standby} kHz (dış düğme: 100 · Shift: 10)`, ...turn(dial(100, 'adfH')) }, 0.003); face('adfrx', 'FRQInner', 0.0085, { guide: 'ADF tune 1', label: () => `ADF bekleyen ${st().adf.standby} kHz (iç düğme: 1 · Shift: 10)`, ...turn(dial(1, 'adfK')) });
    at('adfrx', 'Volume', { guide: 'ADF volume', label: () => `ADF ses %${Math.round(S.adfVol * 100)}${S.adfVol > 0.02 ? '' : ' (KAPALI)'}`, ...turn((s) => { S.adfVol = clamp(Math.round((S.adfVol + s * 0.1) * 10) / 10, 0, 1); }) }, 0.003, 0.011);
    // ---- transponder KT 76A
    const digit = (i, s) => { const d = String(st().xpdr.code).padStart(4, '0').split('').map(Number); d[i] = (d[i] + s + 8) % 8; sys.set('xpdr.code', d.join('')); };
    ['Knob1000', 'Knob100', 'Knob10', 'Knob1'].forEach((o, i) => flat(at('xpdr', o, { guide: 'XPDR ' + (i + 1), label: () => `Transponder ${st().xpdr.code} (${i + 1}. hane)`, ...turn((s) => digit(i, s)) }, 0.006, 0.016)));
    flat(at('xpdr', 'KnobMode', { guide: 'XPDR mode', label: () => `Transponder ${st().xpdr.mode}`, ...turn((s) => sys.adjust('xpdr.mode', s)) }, 0.006, 0.016)); at('xpdr', 'Ident', { guide: 'IDENT', label: () => 'Transponder IDENT', click: () => sys.press('xpdr.ident') }, 0.006, 0.012);
    // ---- under the panel and on the left wall
    this._ride('brakelever', [-0.085, -0.602, -0.168], [0.125, 0.026, 0.03], { guide: 'Parking brake', label: () => `Park freni ${fm.controls.parkingBrake ? 'ÇEKİLİ' : 'bırakıldı'}`, click: () => { fm.controls.parkingBrake = !fm.controls.parkingBrake; } });
    const T = () => fm.controls.throttle || 0, thr = (v) => { fm.controls.throttle = clamp(v, 0, 1); sys.set('engine.throttle', fm.controls.throttle); };
    for (const [o, z, g] of [['throttle_front', 0.1085, 'Throttle'], ['throttle_back', 0.7675, 'Throttle rear']]) this._ride(o, [-0.302, -0.4685, z], [0.044, 0.046, 0.046], { guide: g, cursor: 'ns-resize', label: () => `Gaz kolu %${Math.round(T() * 100)} (sürükle / teker)`, click: (l) => thr(T() + (l.y > 0 ? 0.05 : -0.05)), wheel: (s) => thr(T() + s * 0.05), drag: (dy) => thr(T() - dy / 220) });
    const sel = (d) => sys.set('fuel.selector', SEL[clamp(SEL.indexOf(st().fuel.selector) + d, 0, 2)]);
    at(null, 'fuel_selector_(p18|base_p18)', { guide: 'Fuel selector', label: () => `Yakıt seçici: ${SELNAME[st().fuel.selector]} (tıkla: sırayla KAPALI, SOL, SAĞ)`, click: () => sys.set('fuel.selector', SEL[(SEL.indexOf(st().fuel.selector) + 1) % 3]), wheel: sel }, 0.004, 0.03);
    const trim = (d) => (fm.controls.trim = clamp((fm.controls.trim || 0) + d, -1, 1));
    this.addControl({ pos: [-0.332, -0.8984, 0.418], size: [0.04, 0.12, 0.12], guide: 'Elevator trim', cursor: 'ns-resize', label: () => `Trim kolu %${Math.round((fm.controls.trim || 0) * 100)} (teker / üst yarı = burun yukarı)`, click: (l) => trim(l.y > 0 ? 0.04 : -0.04), wheel: (s) => trim(s * 0.02), drag: (dy) => trim(dy / 300) });
    const F = fm.spec.flapNotches, fi = () => F.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(F[b] - fm.controls.flaps) ? i : b), 0), flap = (d) => { fm.controls.flaps = F[clamp(fi() + d, 0, F.length - 1)]; };
    this._ride('flap_handle_p18', [-0.281, -0.9815, -0.41], [0.056, 0.085, 0.13], { guide: 'Flaps', cursor: 'ns-resize', label: () => `Flap kolu ${fm.spec.flapNames[fi()]} (üst yarı = çek, alt yarı = bırak)`, click: (l) => flap(l.y > 0 ? 1 : -1), wheel: flap });
    // ---- right side: the two halves of the door open together
    const door = { guide: 'Door', label: () => `${this.ac.doorCmd ? 'Kapı AÇIK' : 'Kapı KAPALI'} (U; yalnız yerde, dururken)`, click: () => { this.msg = this.ac.toggleCargoDoor(); } };
    this._ride('door_handle', [0.318, -0.535, 0.496], [0.062, 0.052, 0.176], door); this._ride('window_handle', [0.32, -0.482, 0.4985], [0.07, 0.03, 0.19], { ...door, guide: 'Window' });
  }

  // ---------------------------------------------------------------------------------------------------------------- per frame
  update(dt, r, inside) {
    this._r = r; this.inside = inside; if (!this.root) return;
    this._bindEnv();
    const cam = this.world?.camera; this.root.visible = inside || !cam || cam.position.distanceToSquared(this.ac.root.position) < 3600;
    // breakers: a pulled one keeps its current off (a key press meanwhile only moves the lever)
    if (this.out.master && this.sys.state.electrical.gen1) for (const p of GENS) this.sys.set(p, false);
    for (const k in SW) if (this.out[SW[k][3]] && this._st(SW[k][2][0])) { this.lever[k] = !this.lever[k]; for (const p of SW[k][2]) this.sys.set(p, false); }
    if (!this.root.visible) return;
    if (!inside) { this._acc = (this._acc || 0) + (dt || 0); if ((this._n = (this._n || 0) + 1) % 4 && dt) return; dt = this._acc; this._acc = 0; }
    const st = this.sys.state, c = this.fm.controls, A = this.anim, K = A.k, S = this.set, D = dt || 0, E = (k, v, q = 12) => (A[k] = ease(A[k] ?? v, v, D, q));
    const pow = !!(r?.powered ?? st.electrical.battery), av = !!(this.sys.avionicsPowered ?? (pow && st.electrical.avionics)), L = pow && !this.out.intlt;
    E('pitch', c.pitch || 0); E('roll', c.roll || 0); E('yaw', c.yaw || 0); E('brake', c.brake || 0, 10); A.door = this.ac.door || 0;
    E('thr', c.throttle || 0, 14); E('mix', st.engine.mixture ?? 0); E('carb', st.engine.carbHeat ? 1 : 0, 9); E('flap', c.flaps || 0, 8); E('trim', c.trim || 0, 8); E('heat', S.heat, 9); E('defrost', S.defrost, 9); E('altStatic', S.altStatic, 14);
    this.primeT = Math.max(0, (this.primeT || 0) - D); A.prime = Math.sin((this.primeT / 0.5) * Math.PI);
    E('park', c.parkingBrake ? 1 : 0, 8); A.thumb = Math.abs((c.parkingBrake ? 1 : 0) - A.park) > 0.05 ? 1 : ease(A.thumb, 0, D, 10);
    // fuel selector: quarter turns by the short way, left to right over the unmarked position between them
    const q = QUARTER[st.fuel.selector] ?? 0, d = Math.abs(q - A.sel) > 2.01 ? q - A.sel - 4 * Math.sign(q - A.sel) : q - A.sel; A.sel = ease(A.sel, A.sel + d, D, 9); if (Math.abs(d) < 0.01) A.sel = q;
    // knobs and switch levers glide, buttons spring back
    for (const k in this.keys) if (this.keys[k] > 0 && (this.keys[k] -= D) <= 0) K[k] = 0;
    for (const k of ['comVol', 'navVol', 'adfVol', 'dmeOn', 'dmeSrc', 'dmeKts', 'tempMode', 'domeSw', 'horizon']) K[k] = ease(K[k] ?? 0, S[k] || 0, D, 18);
    for (const k in SW) A.sw[k] = ease(A.sw[k] ?? 0, this._on(k) ? 1 : 0, D, 20); A.sw.panel = ease(A.sw.panel ?? 0, (st.lights.panel || 0) > 0.02 ? 1 : 0, D, 20);
    for (const [b] of CB) A.cb[b] = ease(A.cb[b] ?? 0, this.out[b] ? 1 : 0, D, 18);
    // turn coordinator gyro, ADF, thermometer (cabin air: warmed by the engine through the heater)
    E('tc', pow && !this.out['turn-coordinator'] && !r?.tcFlag ? 1 : 0, 2);
    const on87 = av && S.adfVol > 0.02, B = r?.adf?.valid && on87 && A.adf.adf ? r.adf.bearing : 90; A.adf.needle = D ? wrap360(A.adf.needle + wrap180(B - A.adf.needle) * Math.min(1, D * 3)) : B; if (on87) { A.adf.flight += D; A.adf.elapsed += D; } else A.adf.flight = A.adf.elapsed = 0;
    // DME: N1 / N2 follow the NAV receivers, HLD stays with the station that was in use
    if ((this.dmeT = (this.dmeT || 0) - D) <= 0) { const q = S.dmeSrc === 3 ? 'nav2' : 'nav1'; this.dmeT = 0.5; if (S.dmeSrc !== 2) this.dmeF = st[q].active; A.dme = !(av && S.dmeOn) ? null : (S.dmeSrc === 2 ? navReceiver(this.sys.navaids, this.dmeF, 0, this.fm.pos, true) : r?.[q])?.dme ?? null; }
    const oat = r?.oat ?? 15, cabin = oat + 3 + (S.heat && r?.engineRunning ? 16 : 0); this.cabT = this.cabT == null ? oat + 3 : ease(this.cabT, cabin, D, 0.03); E('temp', pow && !this.out.instr ? (S.tempMode ? oat : this.cabT) : 0, 3);
    this.props.update(r, D);
    this._levers();
    // light: by day the baked daylight, at night the panel lamp (PANEL LT) and the dome lamps
    const night = clamp(this.world?.sky?.night ?? (this.world?.isNight ? 1 : 0), 0, 1), pl = L ? st.lights.panel || 0 : 0; E('dome', L && S.domeSw ? 1 : 0, 20); if (A.dome < 0.01) A.dome = 0;
    this.cab?.update(this.ac.root, this.world);
    this.cabinLight.intensity = (this.cab ? 0 : 0.08 * (1 - night)) + 0.004 * night; this.panelLight.intensity = pl * (0.03 + 0.5 * night); this.domeLight.intensity = A.dome * (0.05 + 0.16 * night);
    for (const m of this.displays) m.emissiveIntensity = 1.1 - 0.65 * night;
    if (this.lowVolt) this.lowVolt.emissiveIntensity = pow && (r?.volts ?? 14) < 0.93 * (this.sys.volts || 14) ? 7 - 5 * night : 0; // (alternator not charging)
    this.pit.update(D, pl * (0.03 + 0.42 * night));
  }

  // hit zones follow the parts they belong to
  _levers() { const p = new THREE.Vector3(); for (const { m, L, p: p0 } of this.riders) { p.copy(p0); for (const { g } of L.chain) p.applyMatrix4(g.matrix); if (p.distanceToSquared(m.position) > 1e-9) { m.position.copy(p); m.updateMatrixWorld(); } } }
}
