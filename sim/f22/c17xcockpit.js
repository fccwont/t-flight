// C-17A Globemaster III flight deck: the model of the Delta Simulations C-17 for MSFS (c17xpit.js) with live displays
// (c17pages.js), controls, lamps, needles and lighting. Same interface as C17Cockpit (c17cockpit.js), which stays the
// fallback for cards without block-compressed textures (and with ?pit=fg / ?pit=proc).
//   source frame: metres, x left, y up, z forward  ->  body frame: (-x, y + OFF.y, -z + OFF.z); click zones and canvases: xdeck.js
import * as THREE from 'three';
import { C17Cockpit } from './c17cockpit.js';
import { C17XPit, C17X, c17xSupported } from './c17xpit.js';
import { C17Pages, MFD_W, MFD_H, MCD_H, alerts } from './c17pages.js';
import { CabinLight } from '../aircraft/cabinLight.js';
import { glassOutline } from './hud.js';
import { xdeck } from './xdeck.js';
import { pitPx, PIT } from '../world/gfx.js';

export { c17xSupported };
const OFF = [0, -0.228, -0.02], [EX, EY, EZ] = C17X.eye;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d), wrap = (a) => ((a % 360) + 360) % 360, frac = (v) => v - Math.floor(v);
// big shells that throw shadows into the deck; small parts would only cost draw calls
const CASTER = /Cockpit_1|Cockpit_2|Cockpit_Front|COCKPIT PANELS BASE|CPit_seats|Int_Roof|Int_Walls/;
// readout windows: node of the model -> part of the sheet that C17Pages.info() draws, seconds between two drawings
const INFO = [['AP PANEL OFF.005', 'afcs', 0.15], ['STBY_ENG_DISP', 'eng', 0.35], ['WAP_Disp', 'wap', 0.5], ['OH_DISP_BACKLIGHT', 'ovhd', 1.2], ['Radio_Disp_1', 'radio', 6], ['Pedestal_Display', 'ped', 1.5], ['IRCM_Display', 'ped', 6]];
const EVERY = { PFD: 0.06, ND: 0.12, MAP: 0.2, ENG: 0.14, OIL: 0.4, CFG: 0.4, FPLN: 0.8 };

// what a switch does, as shown at the mouse pointer (Turkish); the first match wins
const T = (re, s) => [re, s], NAMES = [
  T(/^BUTTON_ENG(\d)_(FWD|AFT)_PUMP$/, (m) => `Yakıt pompası, motor ${m[1]} ${m[2] === 'FWD' ? 'ön' : 'arka'}`), T(/^BUTTON_ENG(\d)_XFD_VALVE$/, (m) => `Çapraz besleme vanası, motor ${m[1]}`), T(/^BUTTON_ENG(\d)_FILL_VALVE$/, (m) => `Depo ${m[1]} dolum vanası`),
  T(/^BUTTON_ENG(\d)_XFER_PUMP$/, (m) => `Depo ${m[1]} aktarma pompası`), T(/^BUTTON_ENG(\d)_GEN$/, (m) => `Jeneratör ${m[1]}`), T(/^BUTTON_ENG2_AFT_PUMP\./, 'E/R deposu pompası'), T(/^BUTTON_ENG1_XFER_PUMP\.|UARRSI/, 'Havada ikmal vanası'), T(/^BUTTON_ENG1_XFD_VALVE\./, 'Bara bağlantısı (BUS TIE)'),
  T(/^BUTTON_FUEL_SEPERATION\./, 'Aviyonik barası (DC TIE)'), T(/^BUTTON_FUEL_SEPERATION/, 'Yakıt hattı ayırma vanası'), T(/^BUTTON_Fuel_MGT/, 'Yakıt yönetimi: otomatik / elle'), T(/^BUTTON_ANTI_ICE_ENG(\d)/, (m) => `Buz önleme, motor ${m[1]}`), T(/^BUTTON_ANTI_ICE_WING/, 'Buz önleme, kanat'),
  T(/^BUTTON_(APU|ENG\d)_BLEED_AIR/, (m) => `Hava alma (bleed), ${m[1] === 'APU' ? 'APU' : 'motor ' + m[1].slice(3)}`), T(/^BUTTON_PITOT/, 'Pitot ısıtma'), T(/^BUTTON_WS_DEFOG/, 'Ön cam buğu çözme'), T(/^BUTTON_APU_GEN/, 'APU jeneratörü'), T(/^BUTTON_EXT_PWR/, 'Yer gücü (EXT PWR)'),
  T(/^DIAL_(CARGO|CREWREST|FLTCOMP)/, (m) => `Sıcaklık: ${{ CARGO: 'kargo bölümü', CREWREST: 'dinlenme bölümü', FLTCOMP: 'kokpit' }[m[1]]}`), T(/(Yaw|Flaps|Pitch_Trim|Pitch|Roll)_EFCS/, (m) => `Uçuş kumanda bilgisayarı: ${{ Yaw: 'istikamet', Flaps: 'flap', Pitch_Trim: 'yunuslama trimi', Pitch: 'yunuslama', Roll: 'yatış' }[m[1]]}`),
  T(/^Knob_AR_/, 'İkmal ışıkları'), T(/^Knob_eng_ignition/, 'Ateşleme (IGNITION)'), T(/^Knob_Fuel_Qty/, 'Yakıt göstergesi kanalı'), T(/^Knob_Fuse_Slime/, 'Kol uçuşu ışıkları'), T(/^Knob_IRU(\d)/, (m) => `Ataletsel seyrüsefer ${m[1]} (IRU)`), T(/^Knob_Wing_Scan/, 'Kanat tarama ışığı'), T(/^Knob_Wiper/, 'Silecek / cam ısıtma'),
  T(/^switch_no_smoking/, 'Sigara içilmez ışığı'), T(/^switch_fasten/, 'Kemer ikaz ışığı'), T(/^Switch_Emerg_LT/, 'Acil çıkış ışıkları'), T(/CMPAS_LGT/, 'Pusula ışığı'), T(/^Stall_horn/, 'Stall ikazı testi'), T(/^SWITCH_APU_START_MODE/, 'APU çalıştırma modu'), T(/^Switch_Emer_Batt/, 'Acil akü'), T(/^Switch_Smoke/, 'Duman uyarı sistemi'),
  T(/^BUTTON_WAP_ANNUN/, 'İkaz paneli testi'), T(/^BUTTON_WAP_BRT/, 'İkaz paneli parlaklığı'), T(/^BUTTON_WAP_SCRLL/, 'İkaz listesini kaydır'), T(/^BUTTON_FIRE_TEST/, 'Yangın ihbar testi'), T(/CMWS/, 'Füze ikaz sistemi: ARM'), T(/Dispense_Arm/, 'Koruyucu kapak'), T(/^Cover_/, 'Koruyucu kapak'), T(/^BUTTON_RED_LT/, 'Kırmızı ışık (atlayış)'),
  T(/^Button_Ready/, 'READY / fren paraşütü'), T(/^Knob_IRCM/, 'IRCM (füze karşı tedbir)'), T(/^knob_rudder_trim/, 'İstikamet trimi'), T(/^switch_ailerons/, 'Kanatçık trimi'), T(/^Switch_Airdrop/, 'Havadan atma modu (ADS)'), T(/^Knob_Alt_Ref/, 'Altimetre basıncı (BARO)'), T(/^Knob_Min_Set/, 'Minimum irtifa (MINS)'), T(/^Knob_Altimeter/, 'Yedek altimetre basıncı'),
  T(/^Knob_Stby_Att/, 'Yedek ufuk ayarı'), T(/^PushButton_Radio|^PushButton_E/, 'Telsiz paneli tuşu'), T(/^Knob_(CRS|Freq)/, 'Telsiz: frekans / kurs'), T(/^Switch_AntiSkid/, 'Kayma önleyici (ANTI-SKID)'), T(/^KNOB_SEL_EPR/, 'EPR seçimi'), T(/^Knob_API/, 'AOA / hız referansı'), T(/^Switch_Pilot_ID/, 'Uçuş yönlendirici: kaptan / yardımcı'),
  T(/^BUTTON_(FD|HUD_CAGE|APPR|RABA|DCLT|AD)/, (m) => ({ FD: 'F/D: uçuş yönlendirici', HUD_CAGE: 'HUD CAGE', APPR: 'APPR', RABA: 'RA / BA irtifa', DCLT: 'DCLT: HUD sadeleştir', AD: 'A/D' }[m[1]])), T(/^BUTTON_EPR/, 'EPR'), T(/^BUTTON_SPD_NAV/, 'SPD NAV'), T(/^BUTTON_SPLIT/, 'SPLIT AXIS'), T(/Escape|LocketX/, 'Tavan kaçış kapağı'), T(/FLOOD|FLOOR_LGT/, 'Aydınlatma'), T(/TStorm/, 'Fırtına ışığı / NVG'),
];
const nameOf = (n) => { for (const [re, s] of NAMES) { const m = re.exec(n); if (m) return typeof s === 'function' ? s(m) : s; } return n.replace(/^(BUTTON|SWITCH|KNOB|PUSH)_|_/gi, ' ').trim(); };
// switches that are on in normal use
const ON0 = /_(FWD|AFT)_PUMP$|_GEN$|BLEED|PITOT|DEFOG|IRU|AntiSkid|EFCS|Smoke|fasten/;

export class C17XCockpit extends xdeck(C17Cockpit) {
  constructor(o) {
    super(o); this.group.name = 'c17x-pit'; this.off = OFF; this.fgEye = [-EX + OFF[0], EY + OFF[1], -EZ + OFF[2]];
    this.fgCut = { z0: -21.2, z1: -14.9, y0: 0.1, x: 3.1 }; // the outer skin is not drawn there while the camera is inside
    this.sw = {}; this.used = [0, 0, 0, 0]; this.pit = null;
    this.kn = { PILOT: 0.7, CoPILOT: 0.7, AFCS: 0.7, PEDESTAL: 0.7, OH: 0.7, PILOT_Side: 0.7, CoPILOT_Side: 0.7 }; this.fl = { main: 0.35, ped: 0.35, oh: 0.35, dome: 0, map: 0 }; this.scr = { mfd1: 1, mfd2: 1, mfd3: 1, mfd4: 1, mcd0: 1, mcd1: 1, mcd2: 1, mcd3: 1, info: 1 };
    this.state.pages = { mfd1: 'PFD', mfd2: 'ND', mfd3: 'ENG', mfd4: 'PFD' }; this.fill = 2; this.dk = 0;
  }
  build() { this.body.add(this.group); }

  async load(renderer, progress) {
    const pit = (this.pit = new C17XPit({ world: this.world, renderer, hi: PIT.screenScale >= 1 })); await pit.load(C17X.base, progress);
    pit.group.position.set(...OFF); this.group.add(pit.group); this.pages = this.mfd = new C17Pages(this.world);
    for (const m of pit.meshes) m.castShadow = CASTER.test(m.name) && !m.material.transparent && !m.material.userData.mv;
    this.cab = CabinLight.of(pit.group, { gain: 3.4, soft: 0.5, sun: 0.4, floor: 0.03 });
    if (this.cab) for (const b of [...Object.values(pit.mats)]) for (const m of [b, ...Object.values(pit.vars.get(b) || {})]) if (m.userData.role !== 'glass') this.cab.light(m);
    const first = pit.meshes.reduce((a, b) => (b.renderOrder < a.renderOrder ? b : a)); first.frustumCulled = false; first.renderOrder = -1.05; first.onBeforeRender = (r, s, cam) => pit.lampsTo(cam); // (before every other mesh of the deck)
    if (!this.cab) this._shell(); this._screens(); this._lampsOf(); this.zones = new THREE.Group(); this.zones.visible = false; this.group.add(this.zones); this._controls();
    this.group.traverse((o) => { o.userData.noLOD = true; }); this.clickables = this.hits.map((h) => ({ obj: h, ...h.userData.ctl })); this.redrawAll = true;
    console.log(`C-17 flight deck: ${pit.stats.tris} triangles, ${pit.stats.meshes} meshes, ${pit.stats.parts} parts, textures ${pit.stats.texMB} MB, ${this.hits.length} click zones`);
    return this;
  }

  // the source ends behind the crew bunks: a dark box closes the hole (only for a pack without baked light, which has its own walls)
  _shell() {
    const m = new THREE.MeshBasicMaterial({ color: 0x040405, side: THREE.BackSide }), g = new THREE.BoxGeometry(5.6, 5, 5), b = new THREE.Mesh(g, m); m.userData.noWorld = true; g.setIndex([...g.index.array].filter((_, i) => !(i >= 24 && i < 30))); // (front side open)
    b.position.set(0, 0.7, 14.3); this.pit.group.add(b); b.renderOrder = -0.5; this.back = b;
  }

  // ---------------------------------------------------------------------------------------------------- screens
  _screens() {
    const S = this.pit.J.screens, P = this.pages, mfd = (n, mat) => this._job(n, S[mat][0], () => EVERY[this.state.pages[n]] || 0.3, (j, d) => P.draw(j.ctx, j.w, j.h, this.state.pages[n], d), { px: () => [pitPx(1024), Math.round((pitPx(1024) * MFD_H) / MFD_W)] });
    mfd('mfd1', 'LPFD'); mfd('mfd2', 'LMFD'); mfd('mfd3', 'RMFD'); mfd('mfd4', 'RPFD');
    ['FMC_UPR_P', 'FMC_LWR_P', 'FMC_UPR_CP', 'FMC_LWR_CP'].forEach((m, i) => this._job('mcd' + i, S[m][0], () => 1.5, (j, d) => P.mcd(j.ctx, j.w, [0, 1, 3, 2][i], d), { px: () => { const w = Math.max(360, pitPx(560)); return [w, Math.round((w * MCD_H) / 1000)]; } }));
    // small readouts: every window group of the model has its own piece of the sheet
    const k = PIT.screenScale < 1 ? 0.8 : 1; for (const s of S.INFOGAUGES) { const r = INFO.find((x) => x[0] === s.node); if (!r) continue; this._job('i:' + s.node, s, () => r[2], (j, d) => P.info(j.ctx, 1024 * k * (j.k || 1), r[1], d, this.scr.info > 0, j.x0, j.y0), { px: (b) => [Math.ceil((b[2] - b[0]) * 1024 * k), Math.ceil((b[3] - b[1]) * 1024 * k)] }); const j = this.jobs.at(-1); j.x0 = j.b[0] * 1024; j.y0 = j.b[1] * 1024; j.info = r[1]; }
    // head-up displays: the pilot's symbols are drawn by main.js on the outline of the glass, the copilot's are a canvas
    const hud = S.HUD || [], P0 = hud.find((s) => s.pos[0] > 0), C0 = hud.find((s) => s.pos[0] < 0), pane = () => { const m = new THREE.MeshStandardMaterial({ color: 0x0a120c, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.3 }); m.userData.noWorld = true; return m; };
    for (const s of [P0, C0]) if (s) { const me = new THREE.Mesh(this._face(s).g, pane()); me.name = 'c17x-hud'; me.renderOrder = 8; this.pit.group.add(me); this._follow(me, s.part); if (s === P0) this.hudGlass = me; }
    if (C0) this._job('hud2', C0, () => 0.09, (j, d) => P.hud(j.ctx, j.w, j.h, d), { px: () => [pitPx(560), Math.round(pitPx(560) * 1.29)], order: 9, mat: { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } });
    this.group.updateMatrixWorld(true); this.hudOutline = this.hudGlass ? glassOutline(this.hudGlass, this.group, new THREE.Vector3(...this.fgEye)) : null; this._hud = this.hudOutline;
  }

  // ---------------------------------------------------------------------------------------------------- click zones
  _controls() {
    const pit = this.pit, c = () => this.ctl, S = this.sw, say = (t) => c().say?.(t), A = (k, d) => c().afcs?.(k, d), names = pit.parts.filter(Boolean).map((p) => p.n);
    const anim = (part) => { const p = pit.byName.get(part); return p.ch.has(part) ? part : p.ch.keys().next().value; }, slide = (part) => [...pit.byName.get(part).ch.values()].flat()[0].k === 't';
    const push = (part, label, act, o) => this._hit(part, { label, act: () => { this.press(anim(part)); act(); } }, o), knob = (part, label, turn, o) => this._hit(part, { label, turn }, o);
    // ---- displays: keys under the glass, brightness, a click on the glass
    const KEYS = [['PFD'], ['ND', 'MAP'], ['MAP', 'ND'], ['ENG', 'OIL'], ['CFG', 'FPLN']], KL = ['PFD: uçuş göstergesi', 'ND: seyrüsefer', 'Harita', 'ENG: motorlar (tekrar bas: yağ)', 'CFG: sistemler (tekrar bas: uçuş planı)'];
    for (let n = 1; n <= 4; n++) {
      const id = 'mfd' + n, P = this.state.pages; KEYS.forEach((L, k) => push(`PushButton_PFD_${n}_${k + 1}`, KL[k], () => { P[id] = L[(L.indexOf(P[id]) + 1) % L.length]; this.redraw = id; }));
      knob(`Knob_PFD_BRT_${n}`, () => `Ekran ${n}: gündüz / gece / kapalı`, (d) => { const L = [1, 0.5, 0], i = clamp(L.indexOf(this.scr[id]) - d, 0, 2); this.scr[id] = L[i]; this.to(`Knob_PFD_BRT_${n}`, i / 2, 4); });
      const me = this.screens[id].mesh; me.userData.ctl = { obj: me, screen: id, label: 'Ekran: tıkla = sonraki sayfa' }; this.hits.push(me);
    }
    for (let i = 0; i < 4; i++) { const n = ['UPR_P', 'LWR_P', 'UPR_CP', 'LWR_CP'][i]; knob('Knob_DU_PWR_' + n, 'Görev bilgisayarı ekranı: parlaklık', (d) => { this.scr['mcd' + i] = clamp(this.scr['mcd' + i] + d * 0.25, 0, 1); this.to('Knob_DU_PWR_' + n, this.scr['mcd' + i], 4); }); }
    // ---- flight control panel under the windscreen
    knob('Knob_SPD_SEL', () => 'Hız seç (SPD): sürükle ya da tekerlek', (d, big) => A('spd', d * (big ? 5 : 1))); knob('Knob_HDG_SEL', () => 'Baş seç (HDG): sürükle ya da tekerlek', (d, big) => A('hdg', d * (big ? 10 : 1))); knob('Knob_HDG_MAX_BANK', 'Yatış sınırı (BANK)', () => { S.bank = ((S.bank ?? 1) + 1) % 3; this.to('Knob_HDG_MAX_BANK', S.bank / 2, 4); A('bank', [15, 25, 30][S.bank]); });
    this._hit([[-0.080, 1.650, 18.425], [0.014, 0.036, 0.04]], { label: 'Dikey hız (VERT SPD): sürükle ya da tekerlek', turn: (d, big) => A('vs', d * (big ? 500 : 100)) });
    { const b = this._altKnob(names); if (b) knob(b, 'İrtifa seç (ALT): sürükle ya da tekerlek', (d, big) => A('alt', d * (big ? 1000 : 100))); else this._hit([[-0.112, 1.660, 18.409], [0.02, 0.03, 0.02]], { label: 'İrtifa seç (ALT): sürükle ya da tekerlek', turn: (d, big) => A('alt', d * (big ? 1000 : 100)) }); }
    this._hit('Switch_AP', { label: 'Otopilot (AP) AÇ / KAPA', act: () => A('ap') }); this._hit('Switch_AT', { label: 'Otomatik gaz (ATS) AÇ / KAPA', act: () => A('at') });
    push('BUTTON_SPD_HOLD', 'SPD HOLD: şimdiki hızı tut', () => A('spdHold')); push('BUTTON_HDG_HOLD', 'HDG HOLD: şimdiki başı tut', () => A('hdgHold')); push('BUTTON_LNAV', 'LNAV: hedefe uç', () => A('lnav')); push('BUTTON_ALT_HOLD', 'ALT HOLD: şimdiki irtifayı tut', () => A('altHold')); push('BUTTON_VNAV', 'VNAV: seçilen irtifaya en uygun hızla', () => A('vnav')); push('BUTTON_TURB', 'TURB: türbülansta yumuşak uçuş', () => A('turb'));
    this._hit('KNOB_SPOILER_ARM', { label: 'Yer spoyleri: ARM', act: () => { S.gspl = !S.gspl; this.to('KNOB_SPOILER_ARM', S.gspl ? 0.5 : 0, 4); } });
    // ---- master lights, warnings
    const ack = () => { this.ack = new Set(this.lastWarn || []); }; for (const n of ['PushButton_Master_Caution', 'PushButton_Master_Caution.001', 'PushButton_Master_Warning', 'PushButton_Master_Warning.001']) push(n, /Warn/.test(n) ? 'MASTER WARNING: gördüm' : 'MASTER CAUTION: gördüm', ack); for (const n of ['Button_Glaresheild_Aural_Silence', 'Cylinder.167', 'Button_Pedestal_Aural_Silence']) push(n, 'Sesli uyarıyı sustur', ack);
    push('BUTTON_WAP_ANNUN_TEST', 'İkaz ışıkları testi', () => { this.test = performance.now() + 3000; }); for (const n of ['BUTTON_FIRE_TEST_A', 'BUTTON_FIRE_TEST_B']) push(n, 'Yangın ihbar testi', () => { this.fireTest = performance.now() + 3000; });
    // ---- gear, levers of the pedestal
    this._hit('gearhelper', { label: 'İniş takımı kolu (G)', act: () => c().gear?.() }, { follow: true, pad: 0.012 });
    for (let i = 1; i <= 4; i++) this._hit('Throttle_' + i, { label: 'Gaz kolları: sürükle (R / F)', drag: (dx, dy) => c().throttle?.(-dy * 0.004) }, { follow: true, at: [[[0.052, 0.016, -0.014, -0.05][i - 1], 1.432, 18.26], [i % 3 === 1 ? 0.044 : 0.03, 0.046, 0.046]] }); for (const n of ['C-17_Globemaster_Lod1_obj.068', 'C-17_Globemaster_Lod1_obj.069']) this._hit(n, { label: 'Spoyler (hava freni)', act: () => c().spoiler?.() }, { follow: true, pad: 0.006, first: true });
    this._hit('C-17_Globemaster_Lod1_obj.065', { label: 'Flap kolu: tıkla = sonraki kademe, sürükle = aç / topla', act: () => c().flap?.(), step: (d) => c().flap?.(d), axis: 1 }, { follow: true, at: [[-0.055, 1.27, 18.105], [0.04, 0.066, 0.036]] }); this._hit('C-17_Globemaster_Lod1_obj.064', { label: 'Yunuslama trimi: sürükle', step: (d) => c().trim?.(d), axis: 1, px: 6 }, { follow: true, at: [[0.005, 1.265, 18.09], [0.022, 0.056, 0.062]] });
    this._hit('C-17_Globemaster_Lod1_obj.026', { label: 'Park freni (V)', act: () => c().parking?.() }, { follow: true, pad: 0.01 }); this._hit('ENGINE_Switch_TOGA_1', { label: 'TOGA: tam güç', act: () => { this.press('ENGINE_Switch_TOGA_1'); c().throttle?.(1); } }); this._hit('C-17_Globemaster_Lod1_obj.067', { label: 'Otomatik gazı ayır', act: () => { this.press('switch_auto_throttle'); A('atOff'); } }, { follow: true, first: true });
    this._hit('Switch_Cargo_Door_Pos', { label: 'Kargo kapısı ve rampa (B)', act: () => c().bay?.() }); push('Button_FlareDispense', 'Işıldak at (flare)', () => c().flares?.()); push('Button_Jump_Rel', 'RELEASE: yükü bırak (J)', () => { this.rel = performance.now(); c().release?.(); });
    // ---- engines, electrics
    for (let i = 0; i < 4; i++) { this._amp.set('switch_generator_starter' + i, 0.008); push('switch_generator_starter' + i, `ENG START ${i + 1}: çalıştır / kapat`, () => c().engineSw?.(i)); const f = 'SWITCH_ENG_FIRE_CUTOFF_' + (i + 1); this._hit(f, { label: `Yangın kolu ${i + 1}: motoru kes`, act: () => { S[f] = !S[f]; if (S[f] && (this.es || [])[i] !== 'off') c().engineSw?.(i); this.to(f, S[f] ? 1 : 0, 3); } }); }
    this._hit('BUTTON_BATTERY', { label: 'BATT (akü): aç / kapa', act: () => c().battery?.() }); this._hit('SWITCH_STARTER_APU', { label: 'APU: çalıştır / kapat', act: () => c().apu?.() });
    for (const n of ['Switch_Wing_L_LDG_LGT', 'Switch_Wing_R_LDG_LGT', 'Switch_Fuse_L_LDG_LGT', 'Switch_Fuse_R_LDG_LGT', 'Switch_LDG_L_EXTEND', 'Switch_LDG_C_EXTEND', 'Switch_LDG_R_EXTEND']) this._hit(n, { label: 'İniş farları (Shift+L)', act: () => c().landLight?.() }); for (const n of ['Knob_Nav_light', 'Knob_Nav_AntiColl', 'Knob_Fuse_SlimeLGT_Trail', 'Knob_Fuse_SlimeLGT_Side']) this._hit(n, { label: 'Dış ışıklar (L)', act: () => c().lights?.() });
    // ---- lighting knobs: lettering of a panel, floods, dome
    const lt = (part, what, o, k) => { if (!pit.byName.get(part)) return; const lab = () => `${what}: %${Math.round(o[k] * 100)}`; knob(part, lab, (d) => { o[k] = clamp(Math.round((o[k] + d * 0.1) * 10) / 10, 0, 1); this.to(part, o[k], 4); this._lk = null; }); this.to(part, o[k]); };
    const K = this.kn, F = this.fl; lt('Knob_Pilot_PNL_PWR', 'Panel yazı ışığı, kaptan', K, 'PILOT'); lt('Knob_CoPilot_PNL_PWR', 'Panel yazı ışığı, yardımcı', K, 'CoPILOT'); lt('Knob_Center_PNL_PWR', 'Panel yazı ışığı, orta', K, 'AFCS'); lt('Knob_PEDESTAL_PNL_PWR', 'Panel yazı ışığı, konsol', K, 'PEDESTAL'); lt('Knob_OH_PNL_PWR', 'Panel yazı ışığı, tavan', K, 'OH'); lt('Knob_Side_Pilot_PNL_PWR', 'Panel yazı ışığı, yan', K, 'PILOT_Side'); lt('Knob_Side_CoPilot_PNL_PWR', 'Panel yazı ışığı, yan', K, 'CoPILOT_Side');
    lt('Knob_Pilot_FloodLT', 'Ön panel aydınlatması', F, 'main'); lt('Knob_CoPilot_FloodLT', 'Ön panel aydınlatması', F, 'main'); lt('Knob_Center_PNL_FLOOD_LT', 'Ön panel aydınlatması', F, 'main'); lt('Knob_Pedestal_LGT_Flood', 'Konsol aydınlatması', F, 'ped'); lt('Knob_Pedestal_LGT_MAP', 'Harita ışığı', F, 'map'); lt('Knob_OH_FLOOD_LGT', 'Tavan paneli aydınlatması', F, 'oh'); lt('Knob_Cpit_Dome_Control', 'Tavan lambası', F, 'dome');
    for (const n of ['Knob_OH_DISP_PWR', 'Knob_Center_DISP_PWR']) lt(n, 'Küçük göstergeler', this.scr, 'info');
    // ---- head-up displays fold away
    for (const n of ['Cylinder.055', 'Cylinder.166', 'Knob_Hud_Master_Control']) this._hit(n, { label: 'HUD camı: indir / katla', act: () => { S.hud = !S.hud; } }, { follow: n[0] === 'C', pad: 0.01 });
    // ---- every other switch moves and keeps its place
    for (const n of names) {
      if (this._used.has(n) || !/^(BUTTON|Button|SWITCH|Switch|HANDLING_Switch|Knob_|KNOB_|knob_|DIAL|PushButton|Cover_|Stall|PUSH_AUTO|switch_)/.test(n) || /^Knob_Alt_1|starter|Annun|Knob_AR_Flood|_ANNUN_/.test(n)) continue;
      const a = anim(n), label = nameOf(/^PUSH_AUTO/.test(n) ? a : n), sl = slide(n), steps = /^(Knob_|KNOB_|DIAL|knob_)/.test(n) ? (/Wiper|IRU|Dome|IRCM/.test(n) ? 3 : 5) : 2; S[n] ??= ON0.test(n) ? 1 : /^(DIAL|Knob_(Alt_Ref|Min|Altimeter|Stby|CRS|Freq)|knob_)/.test(n) ? 0.5 : 0;
      if (sl) this._hit(n, { label: () => label + (steps === 2 && !/Radio|_E|WAP|FD|CAGE|APPR|RABA|DCLT|_AD|EPR|SPD/.test(n) ? (S[n] ? ' — AÇIK' : ' — KAPALI') : ''), act: () => { this.press(a); S[n] = S[n] ? 0 : 1; } });
      else { this.to(a, S[n]); this._hit(n, steps === 2 ? { label, act: () => { S[n] = S[n] ? 0 : 1; this.to(a, S[n], 5); } } : { label, turn: (d) => { S[n] = clamp(S[n] + d / (steps - 1), 0, 1); this.to(a, S[n], 5); } }, /^Cover_/.test(n) ? { follow: true, first: () => !S[n] } : {}); }
    }
  }
  // click on a display: a key drawn on the page, else the next page
  _screenHit(n, uv) { const p = this.state.pages, L = ['PFD', 'ND', 'MAP', 'ENG', 'OIL', 'CFG', 'FPLN']; if (!this.pages.osbHit(p[n], uv.x, uv.y)) p[n] = L[(L.indexOf(p[n]) + 1) % L.length]; this.redraw = n; }
  // the ALT SEL knob has no name of its own in the source: the part next to the HDG / SPD knobs on the right
  _altKnob(names) { return names.find((n) => { if (/Switch|BUTTON|Hud|Radio|Freq|CRS/.test(n)) return false; const b = this.pit.box(n); return b && b.c.x < -0.095 && b.c.x > -0.135 && b.c.y > 1.648 && b.c.y < 1.675 && b.c.z > 18.38 && b.c.z < 18.43; }) || null; }

  // ---------------------------------------------------------------------------------------------------- every frame
  update(dt, s) {
    if (!this.pit?.meshes.length) return; const now = performance.now(), fm = this.fm, cs = s.ctlState || {}, on = s.power !== false, d = s.cockpit, pit = this.pit; this._s = s; this.es = cs.engStates || [];
    if (d) { d.rev = num(s.rev); d.trim ??= num(fm.controls.trim); d.landLight ??= !!cs.landLight; d.ap ??= cs.ap || null; d.used = this.used; const e = d.eng?.e || []; if (!s.paused) e.forEach((q, i) => { if (i < 4) this.used[i] += num(q.thrust) * num(d.eng.sfc, 9.4e-6) * Math.min(dt, 0.1); }); }
    this._poses(dt, s, cs, d, on); if (now - (this._lt || 0) > 70) { this._lt = now; this._lamps(cs, d, on, now); this._light(s, on); }
    this._animate(dt); if (d) this._displays(d, on, now); if (this.cab) this.cab.update(this.body, this.world);
  }
  _poses(dt, s, cs, d, on) {
    const pit = this.pit, P = (a, k) => pit.pose(a, k), fm = this.fm, C = fm.controls, st = s.stick || C, S = this.sw, r = d?.r || {}, E = this._e ||= {}, ez = (k, v, rate = 14) => (E[k] = E[k] == null || !isFinite(E[k]) ? v : E[k] + (v - E[k]) * (1 - Math.exp(-dt * rate)));
    // hands and feet
    P('HANDLING_YOKE_Lever_StickForeAft', 0.5 + 0.5 * ez('p', clamp(num(st.pitch), -1, 1), 20)); P('HANDLING_YOKE_Lever_StickLR', 0.5 + 0.5 * ez('r', clamp(num(st.roll), -1, 1), 20)); P('LOWER_rudder_pedals', 0.5 + 0.5 * ez('y', clamp(num(C.yaw), -1, 1))); const br = 0.5 + 0.5 * ez('b', clamp(num(C.brake), 0, 1)); P('Toe_brake_L', br); P('Toe_brake_R', br);
    const ti = 0.5 + 0.5 * ez('t', clamp(num(fm._steer) * 1.6, -1, 1)); P('P_TILLER', ti); P('CP_TILLER', ti);
    // levers: forward stop = full thrust, 0.71 = idle, behind it reverse
    const th = clamp(num(s.throttle ?? C.throttle), 0, 1), rv = clamp(num(s.rev), 0, 1), sp = d?.eng?.split; for (let i = 0; i < 4; i++) P('lever_throttle' + i, ez('th' + i, rv > 0.02 ? 0.71 + 0.22 * rv : 0.71 * (1 - clamp(th + num(sp?.[i]), 0, 1)), 18));
    P('lever_flap', ez('fl', clamp(num(C.flaps ?? s.flap), 0, 1), 9)); P('lever_speed_brake', ez('sb', clamp(num(cs.sbHandle ?? s.sb), 0, 1), 10)); P('lever_parking_brake', ez('pb', cs.parking ? 1 : 0)); P('lever_trimtab_elevator_trimotor', 0.5 + 0.5 * ez('tr', clamp(num(C.trim) * 2, -1, 1))); P('landing_gear_lever', ez('g', (cs.gearHandle ?? 1) ? 1 : 0, 9)); P('Switch_Cargo_Door_Pos', ez('cd', cs.bay ? 1 : 0, 10));
    const ap = cs.ap || {}; P('Switch_AP', ez('ap', ap.on ? 1 : 0)); P('Switch_AT', ez('at', ap.at ? 1 : 0)); P('BUTTON_BATTERY', ez('ba', cs.battery ?? on ? 1 : 0)); P('SWITCH_STARTER_APU', ez('au', (cs.apu ?? 'off') === 'off' ? 0 : cs.apu === 'start' ? 1 : 0.5)); const ll = ez('ll', cs.landLight ? 1 : 0), nl = ez('nl', cs.lights ? 1 : 0); for (const n of ['Wing_L', 'Wing_R', 'Fuse_L', 'Fuse_R']) P(`Switch_${n}_LDG_LGT`, ll); for (const n of 'LCR') P(`Switch_LDG_${n}_EXTEND`, ll); P('Knob_Nav_light', nl); P('Knob_Nav_AntiColl', nl);
    const hud = ez('hud', S.hud ? 1 : 0, 5); P('HUD_TOGGLE', hud < 0.002 ? 0 : hud); this.hudOff = hud > 0.02; if (!r) return;
    // standby instruments
    const alt = Math.max(0, num(r.altitude)), hdg = wrap(num(r.heading)), roll = (v, k) => { const x = v / k, f = frac(x), low = k > 1 ? frac(x) * 10 : 0; return (Math.floor(x) % 10 + (k === 1 ? f : low > 9 ? low - 9 : 0)) / 10; };
    P('Gauge_Indc_Airspeed', clamp(num(d?.cas, num(r.ias)), 0, 1000) / 1000); P('ALTIMETER_1_100', (alt % 1000) / 1000); for (const k of [10000, 1000, 100, 10, 1]) P('Knob_Alt_' + k, frac(k === 1 ? 0 : roll(k === 10 ? Math.round(alt / 10) * 10 : alt, k)));
    if (!this._baro) { this._baro = 1; [0.2, 0.9, 0.9, 0.2].forEach((v, i) => P('INHG_BAR_1_' + (4 - i), v)); [0.1, 0, 0.1, 0.3].forEach((v, i) => P('INMG_BAR_1_' + (4 - i), v)); P('Stby_Att_Adjust_P', 0.44); P('Stby_Att_Adjust_cP', 0.44); }
    const up = ez('gy', on ? 1 : 0, 0.7); P('attitude_indicator_bank', frac(0.5 - (num(r.bank) * up + (1 - up) * 24) / 360 + 1)); P('attitude_indicator_pitch', frac(0.5 + (num(r.pitch) * up - (1 - up) * 14) / 360 + 1)); P('Attitide_Indicator_Flag', up);
    P('RMI_INTERIOR', frac(hdg / 360)); const w = d?.wpts?.find?.((q) => !q.passed), o = d?.own, brg = w && o ? wrap((Math.atan2(w.x - o.x, -(w.z - o.z)) * 180) / Math.PI - hdg) : 0; P('RMI_VOR_NEEDLE', frac(brg / 360)); P('RMI_ADF_NEEDLE', frac(brg / 360 + 0.0));
    const fp = clamp(num(s.flap), 0, 1); P('Flaps_Gauge_L', fp); P('Flaps_Gauge_R', fp); P('trimtab_rudder', 0.5); P('trimtab_aileron', 0.5); P('trimtab_Stab', clamp(0.4 + num(C.trim) * 0.6, 0, 1)); P('Needle_Speed_Brakes', clamp(num(s.sb), 0, 1)); P('Needle_Brake_Pressure', ez('bp', this.es.includes('run') ? 0.72 : on ? 0.35 : 0.1, 1));
  }

  // ---------------------------------------------------------------------------------------------------- lamps
  _lampsOf() { this.legs = new Set(this.pit.J.legends.map((l) => l.n)); this.knobMarks = [...this.legs].filter((n) => n && !/^(KORRY|Korry|Z_)/.test(n)); }
  _lamps(cs, d, on, now) {
    const S = this.sw, es = this.es, test = on && now < (this.test || 0), L = (n, v) => this.pit.lamp(n, on && (v || test) ? 1 : 0), run = [0, 1, 2, 3].map((i) => es[i] === 'run'), any = run.some(Boolean), apu = cs.apu === 'on', fm = this.fm, gp = num(fm.gearPos, 1), gnd = fm.onGround, blink = (now % 800) < 480;
    if (d) { const [W, C] = alerts(d); this._W = W; this._C = C; } const W = this._W || [], C = this._C || [], all = [...W, ...C]; this.lastWarn = all; if (this.ack) for (const w of this.ack) if (!all.includes(w)) this.ack.delete(w); const news = (A) => A.some((w) => !this.ack?.has(w)); L('KORRY_MASTER_WARNING', news(W) && blink); L('KORRY_MASTER_CAUTION', news(C) && blink);
    L('KORRY_WARNING_GROUND_PROX', W.includes('PULL UP')); L('KORRY_WARNING_THRUST_LOSS', !gnd && es.some((e) => e === 'off')); L('KORRY_WARNING_WACS_FAIL', 0); L('KORRY_LOW_FUEL', C.includes('FUEL LOW')); L('KORRY_Glaresheild_FireBottleLvl', 0); L('KORRY_Front_Panel_Inop', 0); L('KORRY_Auto_Drop', now - (this.rel || -1e9) < 4000);
    const ap = cs.ap || {}; if (this._ap && !ap.on) this._apOff = now; if (this._at && !ap.at) this._atOff = now; this._ap = ap.on; this._at = ap.at; L('KORRY_AP', now - (this._apOff ?? -1e9) < 5000 && blink); L('KORRY_ATS', now - (this._atOff ?? -1e9) < 5000 && blink);
    for (const k of 'LCR') { L(`KORRY_GEAR_${k}_LOCKED`, gp >= 0.99); L(`KORRY_GEAR_${k}_UNSAFE`, gp > 0.01 && gp < 0.99); }
    const fc = num(fm.controls.flaps ?? this._s.flap), fl = num(this._s.flap); L('KORRY_SLAT_EXTEND', fl > 0.02 && Math.abs(fc - fl) < 0.03); L('KORRY_SLAT_DISAG', Math.abs(fc - fl) >= 0.03); L('KORRY_Slat_Disabled', 0);
    let gens = 0; for (let i = 1; i <= 4; i++) {
      const g = run[i - 1] && S[`BUTTON_ENG${i}_GEN`]; if (g) gens++; L(`KORRY_GEN${i}_ON`, g); L(`KORRY_GEN${i}_OFF`, !g); const pw = any || apu, b = (n) => S[`BUTTON_ENG${i}_${n}`]; for (const k of ['FWD', 'AFT']) { L(`KORRY_${k}_PUMP_ENG${i}`, b(k + '_PUMP') && pw); L(`KORRY_${k}_PUMP_LOW_ENG${i}`, !(b(k + '_PUMP') && pw)); }
      L(`KORRY_XFEED_VALVE_ENG${i}`, b('XFD_VALVE')); L(`KORRY_XFEED_VALVE_DISAG_ENG${i}`, 0); L(`KORRY_FILL_VALVE_ENG${i}`, b('FILL_VALVE')); L(`KORRY_FILL_VALVE_OPEN_ENG${i}`, b('FILL_VALVE')); L(`KORRY_XFER_PUMP_ENG${i}`, b('XFER_PUMP') && pw); L(`KORRY_XFEED_PUMP_LOW_ENG${i}`, b('XFER_PUMP') && !pw);
      L(`KORRY_ENG${i}_ANTI_ICE_ON`, S['BUTTON_ANTI_ICE_ENG' + i]); L(`KORRY_ENG${i}_ANTI_ICE_DISAG`, S['BUTTON_ANTI_ICE_ENG' + i] && !run[i - 1]); L(`KORRY_ENVIR_ENG${i}_DISAG`, !run[i - 1] && b('BLEED_AIR')); L(`KORRY_FIRE_LOOP_ENG${i}`, now < (this.fireTest || 0) || (i === 1 && (d?.warn || []).includes('FIRE')));
    }
    const ext = S.BUTTON_EXT_PWR; L('KORRY_EXTPWR_AVAIL', gnd && cs.parking); L('KORRY_EXTPWR_IN_USE', gnd && cs.parking && ext && !gens); L('KORRY_APU_AVAIL', apu); L('KORRY_APU_IN_USE', apu && S.BUTTON_APU_GEN && !gens); L('KORRY_APU_FIRE', now < (this.fireTest || 0)); L('KORRY_FIRE_LOOP_APU', now < (this.fireTest || 0)); L('KORRY_ENVIR_APU_DISAG', 0);
    L('KORRY_WING_ANTI_ICE_ON', S.BUTTON_ANTI_ICE_WING); L('KORRY_P_PITOT_OFF', !S.BUTTON_PITOT_HT_PT); L('KORRY_CP_PITOT_OFF', !S.BUTTON_PITOT_HT_COPT); L('KORRY_WS_DEFOG_OFF', !S.BUTTON_WS_DEFOG); L('KORRY_SEPERATION_VALVE_ENGX', S.BUTTON_FUEL_SEPERATION); L('KORRY_SEPERATION_VALVE_DISAG_ENGX', 0); L('KORRY_FuelMGT_MAN_MODE', S.BUTTON_Fuel_MGT_MODE); L('KORRY_FuelMGT_SCHD', !S.BUTTON_Fuel_MGT_MODE); for (const n of ['KORRY_FuelMGT_SCHED_L', 'KORRY_FuelMGT_SCHED_R', 'KORRY_erpump_inoP', 'KORRY_ELEC_INOP', 'KORRY_SMOKE_SYS', 'KORRY_BAILOUT_SYS_OFF', 'Korry_UARRSI_POS', 'KORRY_AR_DISC', 'KORRY_AR_INOP', 'KORRY_AR_LATCHED', 'KORRY_AR_READY', 'KORRY_Pedestal_Inop', 'KORRY_Pedestal_ParaDoor_L', 'KORRY_Pedestal_ParaDoor_R', 'KORRY_UARRSIL_VALVE_DISAG_ENGX', 'KORRY_UARRSIR_VALVE_DISAG_ENGX', 'KORRY_DU_LWR_CP_MSG', 'KORRY_DU_LWR_P_MSG', 'KORRY_DU_UPR_CP_MSG', 'KORRY_DU_UPR_P_MSG']) L(n, 0);
    L('KORRY_AFT_PUMP_ENG2.001', S['BUTTON_ENG2_AFT_PUMP.001']); L('KORRY_UARRSIL_VALVE_ENGX', S.BUTTON_UARRSI_L_VALVE); L('KORRY_UARRSIR_VALVE_ENGX', S.BUTTON_UARRSI_R_VALVE); L('KORRY_ELEC_BATT_BUS_OFF', cs.battery === false); L('KORRY_ELEC_Normal', gens > 0 || apu); L('KORRY_HYD_DEFAULT', any);
    const bp = num(d?.bayPos); L('KORRY_Pedestal_Ramp_AD', bp > 0.97); L('KORRY_Pedestal_Dispense_Arm', S.Button_ARM_CMWS); L('KORRY_Pedestal_ADS_ARM', S.Switch_Airdrop_MODE); L('KORRY_Pedestal_Inop_On', any); L('KORRY_Pedestal_GreenLt', now - (this.rel || -1e9) < 4000); L('KORRY_Pedestal_AmberLt', S.Button_Ready_Drogue); L('KORRY_Pedestal_RedLt', S.BUTTON_RED_LT || S['BUTTON_RED_LT.001']);
  }

  // ---------------------------------------------------------------------------------------------------- light
  // day / night levels: lettering lit from behind, lamps, floods, screens
  _light(s, on) {
    const pit = this.pit, y = this.world?.sunDirection?.y ?? (s.night ? -0.3 : 0.6), x = clamp((0.14 - y) / 0.2, 0, 1), dk = (this.dk = x * x * (3 - 2 * x)), ex = Math.max(1, num(this.world?.exposureK, 1)), K = this.kn, F = this.fl, key = [dk.toFixed(2), ex.toFixed(2), on, ...Object.values(K), ...Object.values(F), ...Object.values(this.scr), this.fill].join();
    if (key === this._lk) return; this._lk = key; const lamp = 2.1 - 1.35 * dk, p = on ? 1 : 0, lv = (k) => p * k * (0.05 + 0.95 * dk) * 0.95, mean = lv(K.OH);
    for (const b of Object.values(pit.mats)) { const n = b.userData.src, V = pit.vars.get(b) || {}, base = n === 'LETTER' || n === 'GAUGE' ? mean * (n === 'GAUGE' ? 0.45 : 1) : n === 'LIGHTS' ? p * F.dome * (0.3 + 1.2 * dk) : 0; if (!b.emissiveMap && n !== 'LETTER') continue; b.emissiveIntensity = base; for (const q in V) V[q].emissiveIntensity = V[q].userData.leg ? lamp : base; }
    pit.ld[0] = mean / lamp; pit.lt.needsUpdate = true; for (const z in K) pit.lamp('Z_' + z, lv(K[z]) / lamp); for (const n of this.knobMarks) pit.lamp(n, mean / lamp);
    const day = this.cab ? 0 : (this.fill * (1 - dk)) / ex; pit.u.uFill.value.setRGB(day * 1.04, day, day * 0.93);
    if (!pit.lampList.length) { // floods under the glareshield, over the pedestal, for the overhead panel; dome; map light
      const A = (k, p0, r, hex, dir, cone) => { const l = pit.addLamp(p0, r, hex, dir, cone); l.k = k; }; for (const x0 of [0.53, 0, -0.53]) A('main', [x0, 1.575, 18.36], 0.75, 0xffeedd, [0, -0.75, 0.66], 0.1);
      A('ped', [0, 2.03, 17.86], 1.7, 0xffeedd, [0, -1, 0.12], 0.72); A('oh', [0, 1.55, 17.35], 1.6, 0xffeedd, [0, 0.82, 0.56], 0.62); A('dome', [0, 2.42, 17.0], 3.2, 0xfff4e6, null, 0); A('map', [0.75, 2.05, 17.75], 1.5, 0xfff4e6, [-0.12, -1, 0.1], 0.86);
    }
    const g = { main: 0.075, ped: 0.5, oh: 0.42, dome: 1.1, map: 0.8 }; for (const l of pit.lampList) l.v = p * F[l.k] * g[l.k] * (l.k === 'dome' || l.k === 'map' ? 0.25 + 0.75 * dk : dk);
    for (const j of this.jobs) { const k0 = j.info ? this.scr.info : this.scr[j.name] ?? 1, k = j.name === 'hud2' ? 1 - 0.55 * dk : k0 * (1 - 0.42 * dk); j.mat.color.setScalar(j.info ? Math.max(0.25, k) * (k0 > 0 ? 1 : 0) : k); }
  }

  dispose() { this.pit?.dispose(); }
}
