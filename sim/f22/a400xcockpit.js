// A400M Atlas flight deck. The real one was derived from the A380's (same eight displays, glareshield, sidesticks, overhead),
// so the model is the FlyByWire A380X deck of the civil A380 (sim/aircraft/a380/a380xPit.js; 3D assets CC BY-NC 4.0, FlyByWire
// Simulations) with the A400M's own display pages (a400pages.js), four turboprop levers, the airdrop controls and two head-up
// displays. Same interface as A400Cockpit (a400cockpit.js), which stays the fallback (?pit=fg / ?pit=proc).
//   source frame: metres, x left, y up, z forward  ->  body frame: (-x, y + OFF.y, -z + OFF.z); click zones and canvases: xdeck.js
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { A400Cockpit } from './a400cockpit.js';
import { A380XPit, a380xSupported, coated, fill } from '../aircraft/a380/a380xPit.js';
import { A400Pages, SD_PAGES } from './a400pages.js';
import { alerts } from './c17pages.js';
import { lamps, xlamps } from './xlamps.js';
import { glassOutline } from './hud.js';
import { xdeck } from './xdeck.js';
import { pitPx, PIT } from '../world/gfx.js';

export const a400xSupported = a380xSupported;
export const A400XCREDITS = 'Flight deck: A380X cockpit by FlyByWire Simulations (flybywiresim.com), CC BY-NC 4.0, https://github.com/flybywiresim/aircraft-large-files — changed; not endorsed by FlyByWire';
const BASE = new URL('../../assets/models/', import.meta.url).href;
const OFF = [0, -1.9, 17.7], EYE = [0.524, 3.158, 32.07]; // (with this offset the deck's windscreen lies in the windscreen of our A400M)
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d), wrap = (a) => ((a % 360) + 360) % 360, frac = (v) => v - Math.floor(v), n4 = [1, 2, 3, 4];
const CASTER = /WINDOW_STRUCTURE|WINDSHIELD_FRAME|CEILING|GLARESHIELD|SIDEWALLS?_?(01|02|FRONT)|BACKWALL|MIP0[1-4]|OVHD01|SEATS0|PEDESTAL0[124]|SIDEBOARDS01|WINDOW_RIM|SEAT_TEXTILE|LEATHER/;
// how bright the emissive map of a material gets with the integral lighting (1 = lettering)
const INTEG = { A380X_COCKPIT_DECAL_EMIS: 1, A380_COCKPIT_MIP_KNOBS_02_4k: 0.9, A380_COCKPIT_MIP_KNOB01_4k: 0.9, A380_COCKPIT_PEDESTAL_KNOBS01_4k: 0.9, A380_COCKPIT_PEDESTAL_KNOBS02_4k: 0.9, A380_COCKPIT_PEDESTAL02_4k: 0.9, A380_COCKPIT_OVHD_KNOBS_EMMIS_4k: 0.9, A380_COCKPIT_MIP03_4k: 0.6 }, LAMP = /PUSHBUTTON_DECAL|LOVIS/;
const EVERY = { PFD: 0.06, ND: 0.12, EWD: 0.15, SD: 0.4, FMS: 0.8, TAC: 0.3 };
const PAGE = { pfdL: ['PFD', 0], ndL: ['ND', 0], ewd: ['EWD', 0], ndR: ['ND', 1], pfdR: ['PFD', 1], sd: ['SD', 0], mfdL: ['FMS', 0], mfdR: ['TAC', 1] };
const ECP = { ENG: 'ENG', APU: 'APU', BLEED: 'BLEED', COND: 'COND', PRESS: 'PRESS', DOOR: 'DOOR', ELAC: 'ELEC', ELDC: 'ELEC', FUEL: 'FUEL', WHEEL: 'WHEEL', HYD: 'HYD', FCTL: 'FCTL', CB: 'CARGO', STS: 'CRZ' };

// what a switch does, as shown at the mouse pointer (Turkish); the first match wins
const T = (re, s) => [re, s], side = (c) => (c === 'L' ? 'sol' : 'sağ'), NAMES = [
  T(/ELEC_GEN(\d)/, (m) => `Jeneratör ${m[1]}`), T(/ELEC_APUGEN/, 'APU jeneratörü'), T(/ELEC_EXTPWR(\d?)/, (m) => `Yer gücü ${m[1] || 1} (EXT PWR)`), T(/ELEC_IDG(\d)/, (m) => `Jeneratör ${m[1]} bağlantısı (DRIVE)`), T(/BUSTIE/, 'Bara bağlantısı (BUS TIE)'), T(/ACESSFEED/, 'AC ESS beslemesi'), T(/COMMERCIAL|GALYCAB|ELEC_PAX|ELMU/, 'Kargo bölümü elektriği'), T(/BATAPU/, 'APU aküsü'),
  T(/FEEDTK(\d)_(MAIN|STBY)/, (m) => `Yakıt pompası, motor ${m[1]} (${m[2] === 'MAIN' ? 'ana' : 'yedek'})`), T(/FUEL_XFEED(\d?)/, (m) => `Çapraz besleme ${m[1] || 1} (X FEED)`), T(/FUEL_([LR])(MID|INR|OUTR)/, (m) => `Yakıt pompası, ${side(m[1])} ${{ MID: 'orta', INR: 'iç', OUTR: 'dış' }[m[2]]} depo`), T(/(OUTR|MID|INR|TRIM)TK_XFR|OUTR_XFR/, 'Yakıt aktarma'), T(/TRIMTK/, 'Yedek depo pompası'),
  T(/HYD_ENG(\d)PUMP/, (m) => `Hidrolik pompa, motor ${m[1]}`), T(/HYD_ENG(\d)_AB/, (m) => `Hidrolik pompayı ayır, motor ${m[1]}`), T(/HYD_/, 'Elektrikli hidrolik pompa'), T(/ENG(\d)BLEED/, (m) => `Hava alma (BLEED), motor ${m[1]}`), T(/APUBLEED/, 'Hava alma (BLEED), APU'), T(/PACKFLOW/, 'PACK hava debisi'), T(/PACK(\d)/, (m) => `Klima ünitesi ${m[1]} (PACK)`), T(/HOTAIR|CARGOHOT/, 'Sıcak hava (HOT AIR)'), T(/RAMAIR/, 'Dış hava (RAM AIR)'), T(/XBLEED/, 'X BLEED vanası'), T(/AIRCOND_COCKPIT/, 'Sıcaklık: kokpit'), T(/AIRCOND/, 'Sıcaklık: kargo bölümü'),
  T(/CABINPRESS/, 'Kabin basıncı'), T(/ANTIICE_ENG(\d)/, (m) => `Buz önleme, motor ${m[1]}`), T(/ANTIICE_WING/, 'Buz önleme, kanat'), T(/PROBES/, 'Pitot / cam ısıtma'), T(/ENGMANSTART_(\d)/, (m) => `Elle çalıştırma, motor ${m[1]}`), T(/ENGMANSTART/, 'Elle çalıştırma'), T(/FADEC(\d)/, (m) => `FADEC, motor ${m[1]}`), T(/FLTCTL_(PRIM|SEC)(\d)/, (m) => `Uçuş kumanda bilgisayarı ${m[1]} ${m[2]}`), T(/ADIRS/, 'Ataletsel seyrüsefer (ADIRS)'), T(/FIRE_ENG(\d)_AGENT(\d)/, (m) => `Yangın tüpü ${m[2]}, motor ${m[1]}`), T(/FIRE_AGENT/, 'Yangın tüpü, APU'), T(/CARGOSMOKE/, 'Kargo duman / yangın'), T(/VENTILATION|COOLG|CABAIR|COND_FANS/, 'Havalandırma'),
  T(/CALLS/, 'Yükleme amirini çağır'), T(/EVAC/, 'Tahliye'), T(/OXYGEN/, 'Oksijen'), T(/RCDR/, 'Uçuş kayıt cihazı'), T(/EMERELEC/, 'Acil elektrik (RAT)'), T(/ELT/, 'Acil konum vericisi (ELT)'), T(/INTLT_EMEREXIT/, 'Acil çıkış ışıkları'), T(/STBYCOMPAS/, 'Pusula ışığı'), T(/SEATBELT/, 'Kemer ikaz ışığı'), T(/NOSMOKING/, 'Sigara içilmez ışığı'), T(/READ/, 'Okuma lambası'), T(/Wiper/, 'Silecek'), T(/LAPTOP/, 'Tablet gücü'), T(/RMP_(\d)/, (m) => `Telsiz paneli ${m[1]}: INT / RAD`),
  T(/ECAM_VIDEO/, 'ECAM: video'), T(/ECAM/, 'ECAM tuşu'), T(/SURV_XPDR/, 'Transponder / TCAS'), T(/SURV|WXR/, 'Trafik ve hava radarı'), T(/ISIS/, 'Yedek gösterge'), T(/CHRONO/, 'Panel saati'), T(/SWITCHING_1/, 'ATT / HDG kaynağı'), T(/SWITCHING_2/, 'Hava verisi kaynağı'), T(/SWITCHING_3/, 'FMS kaynağı'), T(/SWITCHING_BRK/, 'Otomatik fren (AUTO BRK)'), T(/ASKID/, 'Kayma önleyici (A/SKID)'), T(/GRVTY/, 'İniş takımını yerçekimiyle aç'), T(/RTO/, 'Kalkış iptali freni (RTO)'), T(/SPEAKER/, 'Hoparlör sesi'), T(/PTT/, 'Telsiz konuş (PTT)'), T(/ATCMSG/, 'ATC mesajı'), T(/SIDESTICK/, 'Sidestick önceliği'), T(/AUTOLAND/, 'AUTOLAND ikazı'), T(/_OIT|OIT_/, 'Yan ekran'), T(/FLOOR_LT/, 'Zemin ışığı'), T(/ENG_START/, 'Motor çalıştırma seçici: START'), T(/RECONF|EFIS_.._(PFD|BLANK)/, 'Ekran düzeni'), T(/FCU_METER/, 'İrtifa metre olarak'), T(/FCU_TRUEMAG/, 'Gerçek / manyetik baş'),
];
const nameOf = (n) => { for (const [re, s] of NAMES) { const m = re.exec(n); if (m) return typeof s === 'function' ? s(m) : s; } return 'Yardımcı sistem'; };
// pushbuttons that are in (no legend) in normal use and show OFF when released; the others show ON when pressed
const OFFT = /ELEC_(GEN|APUGEN|BUSTIE|ACESS|GALY|PAX|ELMU|COMM|BATAPU)|\dBLEED|PACK\d|HOTAIR|FEEDTK|FUEL_[LR](MID|INR|OUTR)|TRIMTK_[LR]|HYD_ENG\dPUMP|FLTCTL|VENTILATION_(COOLG|CABFANS|EXTRACT)|CARGOHOT|OXYGEN_CREW|CABAIR|NSSAVNCS|SVGEINT/;

class A400XPit extends xlamps(A380XPit) {
  _materials(J) {
    super._materials(J);
    for (const m of Object.values(this.mats)) if (m.userData.role !== 'glass') { const f = m.onBeforeCompile; m.onBeforeCompile = (sh) => { f(sh); lamps(sh, this.u); }; m.customProgramCacheKey = () => 'a400xS'; }
  }
  _moving(def, mv, leg) {
    const m = super._moving(def, mv, leg); if (m.userData.wrapped) return m; const f = m.onBeforeCompile, k = m.customProgramCacheKey; m.userData.wrapped = true; m.onBeforeCompile = (sh) => { f(sh); lamps(sh, this.u); }; m.customProgramCacheKey = () => k() + 'L4'; return m;
  }
  // material for our own parts in the light of the deck
  own(name, o) { const m = new THREE.MeshStandardMaterial({ envMapIntensity: 0.6, ...o }); m.name = 'a400x:' + name; m.userData.noWorld = true; m.onBeforeCompile = (sh) => { fill(sh, this.u); lamps(sh, this.u); }; m.customProgramCacheKey = () => 'a400xO'; return m; }
}

export class A400XCockpit extends xdeck(A400Cockpit) {
  constructor(o) {
    super(o); this.group.name = 'a400x-pit'; this.off = OFF; this.fgEye = [-EYE[0] + OFF[0], EYE[1] + OFF[1], -EYE[2] + OFF[2]]; this.fgDeck = true; this.reach = 2.4;
    this.sw = {}; this.used = [0, 0, 0, 0]; this.pit = null; this.knobLt = { integ: 0.8, main: 0.5, ped: 0.5, amb: 0.2 }; this.scr = { pfdL: 1, ndL: 1, mfdL: 1, pfdR: 1, ndR: 1, mfdR: 1, ewd: 1, sd: 1, oitL: 1, oitR: 1 }; this.dk = 0; this.fill = 2; this.altStep = 100;
    this.state.pages = Object.fromEntries(Object.entries(PAGE).map(([k, v]) => [k, v[0]]));
  }
  build() { this.body.add(this.group); }

  async load(renderer, progress) {
    const pit = (this.pit = new A400XPit({ world: this.world, renderer, hi: PIT.screenScale >= 1 })); await pit.load(BASE, progress);
    pit.group.position.set(...OFF); this.group.add(pit.group); this.pages = this.mfd = new A400Pages(this.world);
    for (const m of pit.meshes) m.castShadow = CASTER.test(m.name) && !m.material.transparent && !m.material.userData.mv;
    const first = pit.meshes.reduce((a, b) => (b.renderOrder < a.renderOrder ? b : a)); first.frustumCulled = false; first.renderOrder = -1.05; first.onBeforeRender = (r, s, cam) => pit.lampsTo(cam); // (before every other mesh of the deck)
    this._screens(); this._huds(); this.zones = new THREE.Group(); this.zones.visible = false; this.group.add(this.zones); this._controls();
    this.group.traverse((o) => { o.userData.noLOD = true; }); this.clickables = this.hits.map((h) => ({ obj: h, ...h.userData.ctl })); this.redrawAll = true;
    console.log(`A400M flight deck: ${pit.stats.tris} triangles, ${pit.stats.meshes} meshes, ${pit.stats.parts} parts, textures ${pit.stats.texMB} MB, ${this.hits.length} click zones`);
    return this;
  }

  // ---------------------------------------------------------------------------------------------------- screens
  _screens() {
    const S = this.pit.J.screens, P = this.pages, wide = (w0, k = 1) => (b) => { void b; return [pitPx(w0), Math.round(pitPx(w0) * k)]; }, pick = (m, n) => (S[m] || []).find((q) => !n || q.node === n);
    // width : height of a face in metres
    const shape = (s) => { const p = s.pos, v = (i) => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]), b = new THREE.Box3(); for (let i = 0; i < p.length / 3; i++) b.expandByPoint(v(i)); const z = b.getSize(new THREE.Vector3()); return Math.hypot(z.y, z.z) / z.x; };
    for (const [n, m, node] of [['pfdL', 'SCREEN_DU_PFDL'], ['ndL', 'SCREEN_DU_NDL'], ['ewd', 'SCREEN_DU_EWD'], ['ndR', 'SCREEN_DU_NDR'], ['pfdR', 'SCREEN_DU_PFDR'], ['sd', 'SCREEN_DU_SD'], ['mfdL', 'SCREEN_DU_MFD', 'SCREEN_DU_MFDL'], ['mfdR', 'SCREEN_DU_MFD', 'SCREEN_DU_MFDR']]) {
      const s = pick(m, node); if (s) this._job(n, s, () => EVERY[this.state.pages[n]] || 0.3, (j, d) => P.draw(j.ctx, j.w, j.h, this.state.pages[n], d, PAGE[n][1]), { px: wide(960, shape(s)) }); else console.warn('A400X: no screen', m, node);
    }
    const small = (n, m, node, w, every) => { const s = pick(m, node); if (s) this._job(n, s, () => every, (j, d) => P.small(j.ctx, j.w, j.h, n, d), { px: wide(w, shape(s)) }); };
    small('isis', 'SCREEN_ISIS_1', '', 512, 0.12); small('isis2', 'SCREEN_ISIS_2', '', 512, 0.25); small('clock', 'CLOCK', '', 256, 1); small('bat', 'BAT', '', 256, 4); small('rtpi', 'RTPI', '', 256, 4); for (const i of [1, 2, 3]) small('rmp' + i, 'SCREEN_DU_RMP_' + i, '', 512, 6); small('efb', 'SCREEN_EFB', 'SCREEN_EFB', 768, 0.5); small('efbR', 'SCREEN_EFB', 'SCREEN_EFB_FO', 768, 0.7); small('oitL', 'SCREEN_OIT_LEFT', '', 640, 3); small('oitR', 'SCREEN_OIT_RIGHT', '', 640, 3);
    // glareshield windows: strips of one mesh
    const F = pick('FCU'); if (F) for (const [n, x0, x1, w] of [['baroL', 0.2456, 0.2842, 256], ['fcuSpd', 0.0668, 0.1152, 320], ['fcuHdg', 0.0143, 0.0627, 320], ['fcuAlt', -0.0668, -0.0166, 320], ['fcuVs', -0.115, -0.068, 320], ['baroR', -0.2842, -0.2456, 256]]) { const s = this._strip(F, x0, x1); if (s) this._job(n, s, () => 0.12, (j, d) => P.small(j.ctx, j.w, j.h, n, d), { px: wide(w, shape(s)) }); }
    // switched-off black: the tablets, the whole glareshield window behind our strips; black plates behind the joints
    const pos = [], idx = [], add = (p, ix) => { const o = pos.length / 3; for (const x of p) pos.push(x); for (const i of ix) idx.push(o + i); }, plate = (...c) => add(c.flat(), [0, 1, 2, 0, 2, 3]); for (const s of S.FCU || []) add(s.pos, s.idx);
    plate([-0.2, 2.335, 31.95], [-0.2, 2.335, 32.32], [0.2, 2.335, 32.32], [0.2, 2.335, 31.95]); plate([-1, 2.72, 33.02], [-1, 2.88, 33.02], [1, 2.88, 33.02], [1, 2.72, 33.02]); // under the lever slots; between main panel and glareshield
    plate([-0.37, 3.9, 31.38], [-0.37, 3.39, 32.62], [0.37, 3.39, 32.62], [0.37, 3.9, 31.38]); plate([-1.2, 1.97, 32.5], [-1.2, 1.97, 33.4], [1.2, 1.97, 33.4], [1.2, 1.97, 32.5]); plate([0.6, 2, 30.68], [1, 2, 30.68], [1, 4.1, 30.68], [0.6, 4.1, 30.68]); // above the overhead panel; under the footwells; behind the door edge
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); const off = new THREE.Mesh(g, coated(new THREE.MeshStandardMaterial({ name: 'a400x:off', color: 0x030304, roughness: 0.2, metalness: 0, envMapIntensity: 0.4, side: THREE.DoubleSide }))); off.name = 'a400x:screens-off'; off.material.userData.noWorld = true; off.castShadow = true; this.pit.group.add(off);
  }
  // piece x0..x1 (source x, metres) of the flat window mesh, a hair in front of it
  _strip(s, x0, x1) {
    const p = s.pos, up = [], n = p.length / 3, xm = (x0 + x1) / 2; for (let i = 0; i < n; i++) up.push(i); const root = (i) => { while (up[i] !== i) i = up[i]; return i; }; for (let i = 0; i < s.idx.length; i += 3) { const a = root(s.idx[i]); up[root(s.idx[i + 1])] = a; up[root(s.idx[i + 2])] = a; }
    const G = new Map(); for (let i = 0; i < n; i++) { const r = root(i); if (!G.has(r)) G.set(r, []); G.get(r).push(i); } let best = null, bd = 9; for (const L of G.values()) { const c = L.reduce((a, i) => a + p[i * 3], 0) / L.length; if (L.length > 2 && Math.abs(c - xm) < bd) { bd = Math.abs(c - xm); best = L; } } if (!best) return null;
    const lo = new THREE.Vector3(0, 9, 0), hi = new THREE.Vector3(0, -9, 0); for (const i of best) { const y = p[i * 3 + 1], z = p[i * 3 + 2]; if (y < lo.y) lo.set(0, y, z); if (y > hi.y) hi.set(0, y, z); }
    const e = new THREE.Vector3(0, EYE[1] - (lo.y + hi.y) / 2, EYE[2] - (lo.z + hi.z) / 2), N = new THREE.Vector3(0, hi.z - lo.z, -(hi.y - lo.y)).normalize(); if (N.dot(e) < 0) N.negate(); N.multiplyScalar(0.0005); const q = (x, v) => [x, v.y + N.y, v.z + N.z];
    return { pos: [...q(x1, hi), ...q(x0, hi), ...q(x0, lo), ...q(x1, lo)], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3], part: 0 };
  }

  // two head-up displays: curved combiner in a slim frame, folding arms, hinge block under the ceiling, projector over the head
  _huds() {
    const pit = this.pit, dark = pit.own('hud-dark', { color: 0x15171a, roughness: 0.62, metalness: 0.35 }), grey = pit.own('hud-grey', { color: 0x565d63, roughness: 0.55, metalness: 0.2 }), dark2 = pit.own('hud-frame', { color: 0x17191c, roughness: 0.55, metalness: 0.4, side: THREE.DoubleSide }), steel = pit.own('hud-steel', { color: 0x9aa0a4, roughness: 0.35, metalness: 0.75 }), lens = coated(new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.05, metalness: 0, envMapIntensity: 0.8 })); lens.userData.noWorld = true;
    const pane = new THREE.MeshStandardMaterial({ color: 0x0a120c, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.3 }); pane.userData.noWorld = true;
    const W = 0.256, H = 0.178, RC = 0.62, rc = 0.026, NX = 28, NY = 18, box = (w, h, d, r, m) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m);
    const bend = (x, y) => RC - Math.sqrt(RC * RC - x * x - y * y * 0.35); // depth of the curved glass
    for (const sx of [1, -1]) {
      const u = new THREE.Group(), arm = new THREE.Group(); u.position.set(sx * EYE[0], 3.392, 32.3); u.add(arm); pit.group.add(u); // hinge line under the ceiling; the glass hangs on the arm group
      const gl = new THREE.Group(); gl.position.set(0, EYE[1] - 3.392 + 0.004, 0.075); gl.rotation.x = 0.2; arm.add(gl); // (top edge towards the pilot)
      // glass: a rounded rectangle bent around the eye
      const g = new THREE.PlaneGeometry(W, H, NX, NY), p = g.attributes.position; for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i); const ax = Math.abs(x) - (W / 2 - rc), ay = Math.abs(y) - (H / 2 - rc); if (ax > 0 && ay > 0) { const l = Math.hypot(ax, ay), k = l > rc ? rc / l : 1; x = Math.sign(x) * (W / 2 - rc + ax * k); y = Math.sign(y) * (H / 2 - rc + ay * k); } p.setXYZ(i, x, y, -bend(x, y)); } g.computeVertexNormals();
      const me = new THREE.Mesh(g, pane); me.name = 'a400x-hud'; me.renderOrder = 8; gl.add(me);
      // slim frame around the glass, stronger along the top where it hangs
      const O = [], hx = W / 2 - rc, hy = H / 2 - rc, seg = (x0, y0, x1, y1, nx, ny, k) => { for (let i = 0; i < k; i++) O.push([x0 + ((x1 - x0) * i) / k, y0 + ((y1 - y0) * i) / k, nx, ny]); }, cor = (cx, cy, a0) => { for (let i = 0; i < 8; i++) { const a = (a0 + (i / 8) * 90) * Math.PI / 180; O.push([cx + rc * Math.cos(a), cy + rc * Math.sin(a), Math.cos(a), Math.sin(a)]); } };
      cor(hx, hy, 0); seg(hx, H / 2, -hx, H / 2, 0, 1, 18); cor(-hx, hy, 90); seg(-W / 2, hy, -W / 2, -hy, -1, 0, 10); cor(-hx, -hy, 180); seg(-hx, -H / 2, hx, -H / 2, 0, -1, 18); cor(hx, -hy, 270); seg(W / 2, -hy, W / 2, hy, 1, 0, 10);
      const ep = [], ei = [], N = O.length; O.forEach(([x, y, nx, ny], i) => { const k = 0.0026 + 0.0062 * clamp((ny - 0.55) / 0.35, 0, 1), z = -bend(x, y), d = 0.0035 + 0.003 * clamp((ny - 0.55) / 0.35, 0, 1); for (const [o, t] of [[-0.0012, d], [k, d], [k, -d], [-0.0012, -d]]) ep.push(x + nx * o, y + ny * o, z + t); const q = i * 4, r = ((i + 1) % N) * 4; for (let j = 0; j < 4; j++) { const j1 = (j + 1) % 4; ei.push(q + j, r + j, q + j1, r + j, r + j1, q + j1); } });
      { let eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3)); eg.setIndex(ei); eg = eg.toNonIndexed(); eg.computeVertexNormals(); const em = new THREE.Mesh(eg, dark2); gl.add(em); }
      for (const q of [-1, 1]) { const c = box(0.02, 0.02, 0.013, 0.003, dark); c.position.set(q * 0.066, H / 2 + 0.008, -bend(0.066, H / 2)); gl.add(c); const s = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.0142, 12).rotateX(Math.PI / 2), steel); s.position.copy(c.position); gl.add(s); }
      // arms: from the holder up to the hinge
      const yT = EYE[1] - 3.392 + 0.004 + H / 2 * Math.cos(0.2), zT = 0.075 - (H / 2) * Math.sin(0.2) - 0.012; for (const q of [-1, 1]) { const c = new THREE.CatmullRomCurve3([new THREE.Vector3(q * 0.066, yT + 0.004, zT), new THREE.Vector3(q * 0.064, yT + 0.03, zT - 0.004), new THREE.Vector3(q * 0.058, -0.02, 0.012), new THREE.Vector3(q * 0.056, 0, 0)]), t = new THREE.Mesh(new THREE.TubeGeometry(c, 14, 0.005, 10), dark); arm.add(t); }
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.15, 18).rotateZ(Math.PI / 2), steel); arm.add(rod);
      // hinge block, release button, name plate; projector over the head
      const b = box(0.176, 0.05, 0.1, 0.012, grey); b.position.set(0, 0.03, -0.034); u.add(b); for (const q of [-1, 1]) { const e = box(0.02, 0.036, 0.042, 0.007, dark); e.position.set(q * 0.079, 0.006, 0); u.add(e); for (const z of [-0.07, 0.0]) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0036, 0.004, 12), steel); s.position.set(q * 0.06, 0.0045, z - 0.012); u.add(s); } }
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 20), pit.own('hud-key', { color: 0x8f7424, roughness: 0.55 })); k.position.set(0.03, 0.003, -0.05); u.add(k);
      const pr = new THREE.Group(); pr.position.set(sx * EYE[0], 3.575, 31.93); pr.rotation.x = 0.42; pit.group.add(pr); const c1 = box(0.2, 0.105, 0.34, 0.022, grey); pr.add(c1); const c2 = box(0.168, 0.075, 0.05, 0.014, dark); c2.position.set(0, -0.012, 0.175); pr.add(c2); const ln = new THREE.Mesh(new THREE.PlaneGeometry(0.132, 0.044), lens); ln.position.set(0, -0.014, 0.2008); pr.add(ln); for (let i = 0; i < 6; i++) { const v = box(0.14, 0.003, 0.006, 0.001, dark); v.position.set(0, -0.0535, -0.12 + i * 0.022); pr.add(v); }
      for (const o of [u, pr]) o.traverse((q) => { if (q.isMesh && !q.material.transparent) { q.castShadow = q.receiveShadow = true; } });
      if (sx > 0) { this.hudGlass = me; this.hudArm = arm; } else this.hudArm2 = arm;
      this['hudBlock' + (sx > 0 ? 'L' : 'R')] = u;
    }
    // the source has an open joint in the ceiling trim over the side window, light from outside shone through: a dark strip behind it
    { const Q = [[0.6474, 3.3945, 32.2682], [0.6492, 3.389, 32.2715], [0.6567, 3.3665, 32.2865], [0.6655, 3.343, 32.304], [0.6765, 3.3205, 32.332], [0.689, 3.309, 32.3705]], p = [], ix = []; for (const sx of [1, -1]) { const b = p.length / 3; Q.forEach(([x, y, z], i) => { const w = [0.0005, 0.004, 0.012, 0.014, 0.014, 0.012][i], u = 0.0015; p.push(sx * (x - w), y - 0.001 + u, z + w, sx * (x + w + 0.001), y + 0.001 + u, z - w); }); /* pointed at the top end: a wide end showed on the ceiling */ for (let i = 0; i < Q.length - 1; i++) { const a = b + i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
      const jg = new THREE.BufferGeometry(); jg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); jg.setIndex(ix); jg.computeVertexNormals(); pit.group.add(new THREE.Mesh(jg, pit.own('joint', { color: 0x0b0c0f, roughness: 0.95, side: THREE.DoubleSide }))); }
    // copilot's symbols: a canvas in front of the glass; the pilot's are drawn by main.js on the outline of the glass
    const g2 = new THREE.PlaneGeometry(W * 0.94, H * 0.94, 12, 8), p2 = g2.attributes.position; for (let i = 0; i < p2.count; i++) p2.setZ(i, -bend(p2.getX(i), p2.getY(i)) - 0.0006); const c = this._canvas(pitPx(560), Math.round((pitPx(560) * H) / W), { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); c.tex.flipY = true; const m2 = new THREE.Mesh(g2, c.mat); m2.renderOrder = 9; m2.name = 'xdeck-scr:hud2'; // seen from behind the plane (the pilot looks along +z): mirror the picture
    { const uv = g2.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); } const j = { name: 'hud2', ...c, mesh: m2, every: () => 0.1, draw: (q, d) => this.pages.hud(q.ctx, q.w, q.h, d), last: -1e9, seen: 0, b: null }; m2.onBeforeRender = () => { j.seen = performance.now(); }; this.hudArm2.children[0].add(m2); this.jobs.push(j); this.screens.hud2 = j;
    this.group.updateMatrixWorld(true); this.hudOutline = glassOutline(this.hudGlass, this.group, new THREE.Vector3(...this.fgEye));
  }

  // ---------------------------------------------------------------------------------------------------- click zones
  _controls() {
    const pit = this.pit, c = () => this.ctl, S = this.sw, P = this.pages, A = (k, d) => c().afcs?.(k, d), names = pit.parts.filter(Boolean).map((p) => p.n), has = (n) => pit.byName.has(n);
    const anim = (part) => { const p = pit.byName.get(part); return p.ch.has(part) ? part : p.ch.keys().next().value; };
    const push = (part, label, act, o) => has(part) && this._hit(part, { label, act: () => { this.press(anim(part)); act(); } }, { pad: 0.002, min: 0.011, ...o }), knob = (part, label, turn, o) => has(part) && this._hit(part, { label, turn }, { pad: 0.003, min: 0.012, ...o });
    // ---- screens
    const screen = (n, label) => { const j = this.screens[n]; if (!j) return; j.mesh.userData.ctl = { obj: j.mesh, screen: n, label }; this.hits.push(j.mesh); };
    for (const n of ['pfdL', 'pfdR']) screen(n, 'PFD: uçuş göstergesi'); for (const n of ['ndL', 'ndR']) screen(n, 'ND: sağ yarı = yakınlaştır, sol yarı = uzaklaştır'); screen('ewd', 'EWD: motorlar ve uyarılar'); screen('sd', () => `SD: ${P.sd} — tıkla = sonraki sistem sayfası`); for (const n of ['mfdL', 'mfdR']) screen(n, 'MFD: uçuş planı / taktik sayfa'); screen('isis', 'Yedek gösterge: hPa / inHg'); screen('efb', () => `Harita: ${P.efbNM} NM (sağ yarı = yakınlaştır)`); screen('efbR', () => `Harita: ${P.efbNM} NM (sağ yarı = yakınlaştır)`);
    // ---- glareshield: flight control unit
    knob('KNOB_FCU_SPEED', 'Hız seç (SPD): sürükle ya da tekerlek', (d, big) => A('spd', d * (big ? 5 : 1))); knob('KNOB_FCU_HDG', 'Baş seç (HDG): sürükle ya da tekerlek', (d, big) => A('hdg', d * (big ? 10 : 1))); knob('KNOB_FCU_ALT', () => `İrtifa seç (ALT), adım ${this.altStep} ft: sürükle ya da tekerlek`, (d) => A('alt', d * this.altStep), { pad: 0, first: 0.25 }); knob('KNOB_FCU_SELECTOR_ALT', () => `İrtifa adımı: ${this.altStep} ft`, () => { this.altStep = this.altStep === 100 ? 1000 : 100; }, { pad: 0.008 }); knob('KNOB_FCU_UPDN', 'Dikey hız (V/S): sürükle ya da tekerlek', (d, big) => A('vs', d * (big ? 500 : 100)));
    push('PUSH_FCU_AP1', 'AP1: otopilot AÇ / KAPA', () => A('ap')); push('PUSH_FCU_AP2', 'AP2: otopilot AÇ / KAPA', () => A('ap')); push('PUSH_FCU_ATHR', 'A/THR: otomatik gaz AÇ / KAPA', () => A('at')); push('PUSH_FCU_ALT', 'ALT: şimdiki irtifayı tut', () => A('altHold')); push('PUSH_FCU_LOC', 'NAV: hedefe uç', () => A('lnav')); push('PUSH_FCU_APPR', 'Seçilen irtifaya en uygun hızla (OP CLB / DES)', () => A('vnav')); push('PUSH_FCU_FD', 'FD: uçuş yönlendirici', () => { P.fd = !P.fd; }); push('PUSH_FCU_SPDMACH', 'Şimdiki hızı tut', () => A('spdHold')); push('PUSH_FCU_HDGTRK', 'Şimdiki başı tut', () => A('hdgHold'));
    // ---- EFIS panels, one for each pilot
    const R = [10, 20, 40, 80, 160, 320, 640], M = ['LS', 'VOR', 'NAV', 'ARC', 'PLAN'], flags = [['TERR', 'terr', 'TERR: arazi'], ['ARPT', 'arpt', 'ARPT: havaalanları'], ['LS', 'ls', 'LS: ILS göstergesi'], ['VV', 'vv', 'VV: uçuş yolu işareti']]; this.efl = [];
    for (const [k, i] of [['CS', 0], ['FO', 1]]) {
      const nd = i ? 'ndR' : 'ndL', re = () => { this.redraw = nd; }; knob(`KNOB_EFIS_${k}_RANGE`, () => `ND menzili: ${R[P.ri[i]]} NM`, (d) => { P.ri[i] = clamp(P.ri[i] + d, 0, R.length - 1); re(); }); knob(`KNOB_EFIS_${k}_ROSE`, () => `ND modu: ${M[P.nm[i]]}`, (d) => { P.nm[i] = clamp(P.nm[i] + d, 0, 4); re(); });
      knob(`KNOB_EFIS_${k}_BARO1`, 'Altimetre basıncı: standart', () => {}, { pad: 0, first: 0.25 }); knob(`KNOB_EFIS_${k}_BARO2`, 'Basınç birimi: hPa / inHg', () => { P.hpa[i] = !P.hpa[i]; }, { pad: 0.008 });
      for (const [b, key, label] of flags) { push(`PUSH_EFIS_${k}_${b}`, () => `${label} ${P[key][i] ? 'AÇIK' : 'KAPALI'}`, () => { P[key][i] = !P[key][i]; this.redraw = key === 'ls' || key === 'vv' ? (i ? 'pfdR' : 'pfdL') : nd; }); this.efl.push([`PUSH_EFIS_${k}_${b}`, () => P[key][i]]); }
      const ack = () => { this.ack = new Set(this.lastWarn || []); }; push(`PUSH_GLARESHIELD_${k}_MASTERWARN`, 'MASTER WARN: gördüm', ack); push(`PUSH_GLARESHIELD_${k}_MASTERCAUT`, 'MASTER CAUT: gördüm', ack);
    }
    // ---- brightness of the displays, deck lighting
    const dim = (part, what, o, key) => { if (!has(part)) return; const set = () => { this.to(part, o[key], 4); this._lk = null; }; knob(part, () => `${what}: %${Math.round(o[key] * 100)}`, (d) => { o[key] = clamp(Math.round((o[key] + d * 0.1) * 10) / 10, 0, 1); set(); }); this.to(part, o[key]); }; const B = this.scr, K = this.knobLt;
    dim('KNOB_EFIS_CS_PFD', 'PFD parlaklığı, kaptan', B, 'pfdL'); dim('KNOB_EFIS_CS_ND', 'ND parlaklığı, kaptan', B, 'ndL'); dim('KNOB_EFIS_CS_MFD', 'MFD parlaklığı, kaptan', B, 'mfdL'); dim('KNOB_EFIS_CS_OIT', 'Yan ekran parlaklığı, kaptan', B, 'oitL'); dim('KNOB_EFIS_FO_PFD', 'PFD parlaklığı, yardımcı', B, 'pfdR'); dim('KNOB_EFIS_FO_ND', 'ND parlaklığı, yardımcı', B, 'ndR'); dim('KNOB_EFIS_FO_MFD', 'MFD parlaklığı, yardımcı', B, 'mfdR'); dim('KNOB_EFIS_FO_OIT', 'Yan ekran parlaklığı, yardımcı', B, 'oitR'); dim('KNOB_EFIS_EWD', 'EWD parlaklığı', B, 'ewd'); dim('KNOB_EFIS_SD', 'SD parlaklığı', B, 'sd');
    dim('LIGHTING_Knob_Panel', 'Panel yazı ışığı (INTEG LT)', K, 'integ'); dim('LIGHTING_Knob_Glareshield', 'Ana panel aydınlatması', K, 'main'); dim('LIGHTING_Knob_Pedestal', 'Konsol aydınlatması', K, 'ped'); dim('LIGHTING_Knob_Ambient', 'Tavan ve ortam ışığı', K, 'amb');
    // ---- ECAM control panel
    for (const k in ECP) push('PUSH_ECAM_' + k, () => `ECAM: ${ECP[k]} sayfası`, () => { P.sd = ECP[k]; P.sdAuto = false; this.redraw = 'sd'; }, { pad: 0.0005, min: 0.009 }); push('PUSH_ECAM_ALL', 'ECAM: sonraki sayfa', () => { P.sdNext(); this.redraw = 'sd'; }, { pad: 0.0005, min: 0.009 }); for (const n of ['CLR_LH', 'CLR_RH', 'RCL', 'RCLLAST']) push('PUSH_ECAM_' + n, 'ECAM: sayfayı otomatik seç', () => { P.sdAuto = true; this.ack = new Set(this.lastWarn || []); this.redraw = 'sd'; }, { pad: 0.0005, min: 0.009 });
    // ---- levers of the pedestal, gear, controls
    for (const i of [2, 1, 3, 4]) { this._hit('LEVER_THROTTLE_' + i, { label: () => `Gaz kolları: %${Math.round(num(this.fm.controls.throttle) * 100)} — sürükle (R / F)`, drag: (dx, dy) => c().throttle?.(-dy * 0.004) }, { follow: true }); }
    for (const i of [1, 2]) this._hit('ATHR_DISCONNECT_ENG' + i, { label: 'Otomatik gazı ayır', act: () => { this.press('ATHR_DISCONNECT_ENG' + i); A('atOff'); } }, { follow: true, pad: 0.008, first: true }); for (const i of [2, 3]) this._hit(`LEVER_THROTTLE_${i}_REVERSE`, { label: 'Ters itki kolu: inişte gaz kapalıyken fren (B / Space)', act: () => c().say?.('Ters itki: yerde, gaz kolları geride') }, { follow: true });
    this._hit('LEVER_FLAPS', { label: 'Flap kolu: tıkla = sonraki kademe, sürükle = aç / topla', act: () => c().flap?.(), step: (d) => c().flap?.(d), axis: 1 }, { follow: true }); this._hit('LEVER_SPEEDBRAKE', { label: 'Hız freni (N)', act: () => c().spoiler?.() }, { follow: true }); this._hit('LEVER_PARKINGBRAKE', { label: 'Park freni (V)', act: () => c().parking?.() }, { follow: true, pad: 0.008 }); this._used.add('LEVER_PARKINGBRAKE_WHITE_MIKE').add('LOCK_FLAPS');
    this._hit('SWITCH_TRIM_PITCH', { label: 'Yunuslama trimi: sürükle ya da tekerlek', turn: (d) => { this.trimT = performance.now(); this.trimD = d; c().trim?.(d); } }, { pad: 0.006 }); this._hit('Plane.131', { label: 'İniş takımı kolu (G)', act: () => c().gear?.() }, { follow: true, pad: 0.02 });
    // ---- engines, electrics, fire
    for (const i of n4) {
      this._hit('SWITCH_ENGINES_ENG' + i, { label: `ENG MASTER ${i}: motoru çalıştır / kapat`, act: () => c().engineSw?.(i - 1) }, { follow: true }); const g = `A380X_OVHD_ENG${i}_FIRE_GUARD`, f = 'PUSH_OVHD_FIRE_ENG' + i, lk = 'LOCK_OVHD_ENG' + i;
      this._hit(lk, { label: () => `Yangın düğmesi ${i} kapağı: ${S[lk] ? 'kapat' : 'aç'}`, act: () => { S[lk] = S[lk] ? 0 : 1; this.to(g, S[lk], 4); } }, { follow: true, first: () => !S[lk] }); this._hit(f, { label: `ENG ${i} FIRE: motoru kes`, act: () => { S[f] = S[f] ? 0 : 1; this.to(f, S[f], 6); if (S[f] && (this.es || [])[i - 1] !== 'off') c().engineSw?.(i - 1); } });
    }
    this._hit('LOCK_OVHD_APU', { label: 'APU yangın düğmesi kapağı', act: () => { S.LOCK_OVHD_APU = S.LOCK_OVHD_APU ? 0 : 1; this.to('A380X_OVHD_APU_FIRE_GUARD', S.LOCK_OVHD_APU, 4); } }, { follow: true, first: () => !S.LOCK_OVHD_APU }); push('PUSH_OVHD_FIRE_APU', 'APU FIRE: APU\'yu kes', () => { if ((this._s?.ctlState?.apu ?? 'off') !== 'off') c().apu?.(); }); for (const n of names) if (/^(PUSH_OVHD_FIRE_(APU|ENG\d)\.|LOCK_OVHD_APU\.)/.test(n)) this._used.add(n);
    for (const n of ['BAT1', 'BAT2', 'BATESS']) push('PUSH_OVHD_ELEC_' + n, () => `${{ BAT1: 'BAT 1', BAT2: 'BAT 2', BATESS: 'BAT ESS' }[n]} (akü): ${this._s?.ctlState?.battery ? 'AÇIK' : 'KAPALI'}`, () => c().battery?.()); push('PUSH_OVHD_APU_MASTERSW', 'APU MASTER: çalıştır / kapat', () => c().apu?.()); push('PUSH_OVHD_APU_START', 'APU START: çalıştır / kapat', () => c().apu?.());
    // ---- lights, ramp, airdrop
    this.ltSw = [['STROBE', 0, 1, 0], ['BEACON', 0, 1, 0], ['NAVLOGO', 0, 1, 0], ['WING', 0, 1, 0], ['LOGO', 0, 1, 0], ['LANDL', 1, 0, 1], ['NOSE', 1, 0.5, 1], ['RWY', 0, 1, 1]].map(([n, a, b, l]) => { const p = 'SWITCH_OVHD_EXTLT_' + n; this._hit(p, l ? { label: 'İniş farları (Shift+L)', act: () => c().landLight?.() } : { label: 'Dış ışıklar (L)', act: () => c().lights?.() }, { follow: true, pad: n === 'LANDL' ? -0.004 : 0.003, min: 0.012 }); return [p, a, b, l]; });
    push('PUSH_CKPT_DOOR', 'Kargo rampası (M): aç / kapa', () => c().bay?.()); this._hit('SWITCH_DOOR_LOCK', { label: 'Kargo rampası (M): aç / kapa', act: () => c().bay?.() }); for (const [n, l, f] of [['ARM', 'JETTISON ARM: atışı hazırla', () => { S.jArm = S.jArm ? 0 : 1; }], ['ACTIVE', 'JETTISON: yükü bırak (J), önce ARM', () => { if (S.jArm) { this.rel = performance.now(); c().release?.(); } else c().say?.('Önce JETTISON ARM'); }]]) this._guarded('LOCK_OVHD_JETTISON_' + n, 'PUSH_OVHD_JETTISON_' + n, l, f, push);
    // ---- head-up displays fold away under the ceiling
    for (const [b, k] of [['hudBlockL', 'hud'], ['hudBlockR', 'hudR']]) { const w = this[b].position; this._hit([[w.x, w.y + 0.015, w.z - 0.02], [0.19, 0.09, 0.12]], { label: 'HUD camı: indir / katla', act: () => { S[k] = !S[k]; } }); }
    push('PUSH_OVHD_CARGOSMOKE_TEST', 'İkaz ışıkları testi', () => { this.test = performance.now() + 3000; });
    // ---- every other control moves and keeps its place
    for (const n of names) {
      if (this._used.has(n) || !/^(PUSH_|KNOB_|SWITCH_|HANDLING_Switch|ENG_START)/.test(n) || /^PUSH_KNOB_|SMALL_AXIS|PUSH_OVHD_AP\.|PUSH_OVHD_PA\.|PUSH_OVHD_APU_START\./.test(n)) continue; const p = pit.byName.get(n); if (!p.box) continue; const a = anim(n), label = nameOf(n), lk = n.replace(/^PUSH_/, 'LOCK_');
      if (/^PUSH_/.test(n)) { const offT = OFFT.test(n); S[n] ??= offT ? 1 : 0; const lit = this.pit.legIx.has(n + '_SEQ2') || this.pit.legIx.has(n + '_SEQ1'), lb = () => label + (lit ? (S[n] ? ' — AÇIK' : ' — KAPALI') : ''), f = () => { S[n] = S[n] ? 0 : 1; }; if (has(lk) && !this._used.has(lk)) this._guarded(lk, n, lb, f, push); else push(n, lb, f, /ECAM|SURV/.test(n) ? { pad: 0.0005, min: 0.009 } : {}); }
      else { const steps = /^(KNOB_|ENG_START)/.test(n) ? (/ADIRS|ENG_START|SWITCHING_[123]|BAT$/.test(n) ? 3 : /BRK/.test(n) ? 6 : 7) : /Wiper|ELT|EMEREXIT|SEATBELT|NOSMOK|ANNLT/.test(n) ? 3 : 2; S[n] ??= /ADIRS|ENG_START|AIRCOND|SWITCHING_[123]|SPEAKER|XBLEED/.test(n) ? 0.5 : /ASKID|SEATBELT|NOSMOK|EMEREXIT/.test(n) ? 1 : 0; this.to(a, S[n]); const set = (v) => { S[n] = clamp(v, 0, 1); this.to(a, S[n], 5); if (/ANNLT/.test(n)) this.annlt = S[n] < 0.3; }; if (/ANNLT/.test(n)) { set(0.5); }
        const st = steps, act = () => set(S[n] > 0.99 ? 0 : S[n] + 1 / (st - 1)); if (/^(KNOB_|ENG_START)/.test(n)) knob(n, label, (d) => set(S[n] + d / (st - 1))); else this._hit(n, { label: /ANNLT/.test(n) ? 'İkaz ışıkları: TEST / BRT / DIM' : label, act }, { pad: 0.003, min: 0.011 }); }
    }
    for (const n of names) if (/^LOCK_/.test(n) && !this._used.has(n) && pit.byName.get(n).box) { const a = anim(n); this._hit(n, { label: 'Koruyucu kapak', act: () => { S[n] = S[n] ? 0 : 1; this.to(a, S[n], 4); } }, { follow: true, first: () => !S[n], pad: 0.001 }); }
  }
  // pushbutton under a guard: a click on the closed guard opens it, a click on its raised flap closes it
  _guarded(lk, n, label, act, push) {
    const S = this.sw; if (this.pit.byName.has(lk)) { const p = this.pit.byName.get(lk), a = p.ch.has(lk) ? lk : p.ch.keys().next().value; this._hit(lk, { label: () => (S[lk] ? 'Kapağı kapat' : (typeof label === 'function' ? label() : label) + ' (önce kapağı aç)'), act: () => { S[lk] = S[lk] ? 0 : 1; this.to(a, S[lk], 4); } }, { follow: true, first: () => !S[lk], pad: 0.001 }); } push(n, label, act);
  }
  // click on a display: range of the ND, next system page, flight plan <-> tactical page
  _screenHit(n, uv) {
    const p = this.state.pages, P = this.pages; if (n === 'isis') P.hpa[2] = !P.hpa[2]; else if (n.startsWith('efb')) P.efbNM = clamp(P.efbNM * (uv.x > 0.5 ? 0.5 : 2), 10, 320); else if (n[0] === 'm') p[n] = p[n] === 'FMS' ? 'TAC' : 'FMS'; else P.hit(p[n], uv.x, uv.y, PAGE[n]?.[1] || 0); this.redraw = n;
  }

  // ---------------------------------------------------------------------------------------------------- every frame
  update(dt, s) {
    if (!this.pit?.meshes.length) return; const now = performance.now(), fm = this.fm, cs = s.ctlState || {}, on = s.power !== false, d = s.cockpit; this._s = s; this.es = cs.engStates || [];
    if (d) { d.rev = num(s.rev); d.trim ??= num(fm.controls.trim); d.landLight ??= !!cs.landLight; d.ap ??= cs.ap || null; d.used = this.used; const e = d.eng?.e || []; if (!s.paused) e.forEach((q, i) => { if (i < 4) this.used[i] += num(q.thrust) * num(d.eng.sfc, 1.2e-5) * Math.min(dt, 0.1); }); }
    this._poses(dt, s, cs, d, on); if (now - (this._lt || 0) > 70) { this._lt = now; this._lamps(cs, d, on, now); this._light(s, on); } this._animate(dt); if (d) this._displays(d, on, now);
  }
  _poses(dt, s, cs, d, on) {
    const pit = this.pit, Q = (a, k) => pit.pose(a, k), fm = this.fm, C = fm.controls, st = s.stick || C, S = this.sw, P = this.pages, E = this._e ||= {}, ez = (k, v, rate = 14) => (E[k] = E[k] == null || !isFinite(E[k]) ? v : E[k] + (v - E[k]) * (1 - Math.exp(-dt * rate)));
    const p = 0.5 + 0.5 * ez('p', clamp(num(st.pitch), -1, 1), 20), r = 0.5 + 0.5 * ez('r', clamp(num(st.roll), -1, 1), 20); for (const i of [1, 2]) { Q(`yoke_lever_stick${i}_l_r`, r); Q(`yoke_lever_stick_fore${i}_aft`, p); } const y = 0.5 + 0.42 * ez('y', clamp(num(C.yaw), -1, 1)); Q('pedals_lever_l_r', y); Q('pedals_lever2_l_r', y); const b = ez('b', clamp(num(C.brake), 0, 1)); Q('HANDLING_RudderPedals_brake_l', b); Q('HANDLING_RudderPedals_brake_r', b); const t = 0.5 + 0.5 * ez('t', clamp(num(fm._steer) * 1.4, -1, 1)); Q('HANDLE_LEFT_YOKE', t); Q('HANDLE_RIGHT_YOKE', t);
    const th = clamp(num(s.throttle ?? C.throttle), 0, 1), sp = d?.eng?.split; for (const i of n4) Q('throttle_lever_' + i, ez('th' + i, clamp(th + num(sp?.[i - 1]), 0, 1), 18)); const rv = ez('rv', clamp(num(s.rev), 0, 1)); Q('LEVER_THROTTLE_2_REVERSE', rv); Q('LEVER_THROTTLE_3_REVERSE', rv);
    Q('flaps_lever', ez('fl', clamp(num(C.flaps ?? s.flap), 0, 1), 9)); const sb = ez('sb', clamp(num(cs.sbHandle ?? s.sb), 0, 1), 10); Q('lever_speed_brake', sb > 0.01 ? 0.42 + 0.58 * sb : 0.25); Q('lever_parking_brake', ez('pb', cs.parking ? 1 : 0, 8)); Q('lever_landing_gear', ez('g', (cs.gearHandle ?? 1) ? 1 : 0, 9)); for (const i of n4) Q('SWITCH_ENGINES_ENG' + i, ez('m' + i, (this.es[i - 1] ?? 'off') === 'off' ? 0 : 1)); Q('SWITCH_TRIM_PITCH', performance.now() - (this.trimT || 0) < 160 ? (this.trimD > 0 ? 1 : 0) : 0.5);
    const ap = cs.ap || {}, r0 = d?.r || {}; Q('KNOB_FCU_SPEED', frac(num(ap.spd) / 24)); Q('KNOB_FCU_HDG', frac(num(ap.hdg) / 24)); Q('KNOB_FCU_ALT', frac(-num(ap.alt) / 2400)); Q('KNOB_FCU_UPDN', frac(num(ap.vs) / 2400)); Q('KNOB_FCU_SELECTOR_ALT', this.altStep === 100 ? 0 : 1); for (const [q, i] of [['CS', 0], ['FO', 1]]) { Q(`KNOB_EFIS_${q}_RANGE`, (P.ri[i] + 1) / 9); Q(`KNOB_EFIS_${q}_ROSE`, P.nm[i] / 4); Q(`KNOB_EFIS_${q}_BARO2`, P.hpa[i] ? 1 : 0); }
    for (const [n, a, z, l] of this.ltSw) Q(n, ez(n, (l ? cs.landLight : cs.lights) ? z : a)); Q('SWITCH_DOOR_LOCK', ez('dl', cs.bay ? 1 : 0.5)); void r0; void on;
    const h = ez('hud', S.hud ? 1 : 0, 5), h2 = ez('hudR', S.hudR ? 1 : 0, 5); this.hudArm.rotation.x = -1.5 * h; this.hudArm2.rotation.x = -1.5 * h2; this.hudOff = h > 0.02;
  }

  // ---------------------------------------------------------------------------------------------------- lamps
  _lamps(cs, d, on, now) {
    const S = this.sw, P = this.pages, es = this.es, test = on && (now < (this.test || 0) || this.annlt), L = (n, v) => this.pit.lamp(n, on && (v || test) ? 1 : 0), run = n4.map((i) => es[i - 1] === 'run'), any = run.some(Boolean), apu = cs.apu || 'off', fm = this.fm, gp = num(fm.gearPos, 1), gnd = fm.onGround, blink = now % 700 < 420, ap = cs.ap || {};
    if (d) { const [W, C] = alerts(d); this._W = W; this._C = C; } const W = this._W || [], C = this._C || [], all = [...W, ...C]; this.lastWarn = all; if (this.ack) for (const w of this.ack) if (!all.includes(w)) this.ack.delete(w); const news = (A) => A.some((w) => !this.ack?.has(w)); for (const k of ['CS', 'FO']) { L(`PUSH_GLARESHIELD_${k}_MASTERWARN_SEQ1`, news(W) && blink); L(`PUSH_GLARESHIELD_${k}_MASTERCAUT_SEQ1`, news(C)); }
    for (const n in S) { if (!n.startsWith('PUSH_')) continue; const offT = OFFT.test(n); L(n + '_SEQ2', offT ? !S[n] : S[n]); if (/FUEL_XFEED/.test(n)) L(n + '_SEQ1', S[n]); }
    for (const i of n4) { const r = run[i - 1]; L(`PUSH_OVHD_ELEC_GEN${i}_SEQ1`, S['PUSH_OVHD_ELEC_GEN' + i] && !r); for (const q of ['', 'B']) L(`PUSH_OVHD_HYD_ENG${i}PUMP${q}_SEQ1`, S[`PUSH_OVHD_HYD_ENG${i}PUMP${q}`] && !r); L(`PUSH_OVHD_FUEL_FEEDTK${i}_MAIN_SEQ1`, S[`PUSH_OVHD_FUEL_FEEDTK${i}_MAIN`] && !any && apu !== 'on'); L(`PUSH_ENGINES_${i}_SEQ2`, es[i - 1] && es[i - 1] !== 'off' && !r && blink); L(`PUSH_ENGINES_${i}_SEQ1`, i === 1 && W.includes('ENGINE FIRE')); L(`PUSH_OVHD_ELEC_EXTPWR${i > 1 ? i : ''}_SEQ1`, gnd && cs.parking && i < 3 && !S[`PUSH_OVHD_ELEC_EXTPWR${i > 1 ? i : ''}`]); }
    for (const n of ['BAT1', 'BAT2', 'BATESS']) L(`PUSH_OVHD_ELEC_${n}_SEQ2`, cs.battery === false); L('PUSH_OVHD_APU_MASTERSW_SEQ2', apu !== 'off'); L('PUSH_OVHD_APU_START_SEQ2', apu === 'start'); L('PUSH_OVHD_APU_START_SEQ1', apu === 'on'); for (const i of [1, 2, 3]) { L(`PUSH_AUTOBKR_LDGGEAR_${i}_SEQ2`, gp > 0.99); L(`PUSH_AUTOBKR_LDGGEAR_${i}_SEQ1`, gp > 0.01 && gp < 0.99); }
    const bp = num(d?.bayPos); L('PUSH_CKPT_DOOR_SEQ1', bp > 0.02 && bp < 0.97 && blink); L('PUSH_CKPT_DOOR_SEQ2', bp >= 0.97); L('PUSH_OVHD_JETTISON_ARM_SEQ2', S.jArm); L('PUSH_OVHD_JETTISON_ACTIVE_SEQ1', now - (this.rel || -1e9) < 4000);
    // glareshield keys, EFIS panels, ECAM keys
    L('PUSH_FCU_AP1', ap.on); L('PUSH_FCU_AP2', false); L('PUSH_FCU_ATHR', ap.at); L('PUSH_FCU_FD', P.fd); L('PUSH_FCU_LOC', ap.nav); L('PUSH_FCU_APPR', false); L('PUSH_FCU_ALT', ap.on && ap.vs == null && Math.abs(num(ap.alt) - num(d?.r?.altitude)) < 120); for (const [n, f] of this.efl) L(n, f()); for (const k of ['CS', 'FO']) for (const b of ['CSTR', 'WPT', 'VORD', 'NDB', 'WX', 'TRAF', 'TAXI', 'VOR', 'ADF']) L(`PUSH_EFIS_${k}_${b}`, S[`PUSH_EFIS_${k}_${b}`]);
    for (const [k, i] of [['CS', 0], ['FO', 1]]) { [10, 20, 40, 80, 160, 320, 640].forEach((v, j) => L(`EFIS_${k}_RANGE_${v}_SEQ1`, j === P.ri[i])); ['LS', 'VOR', 'NAV', 'ARC', 'PLAN'].forEach((v, j) => L(`EFIS_${k}_ROSE_${v}_SEQ1`, j === P.nm[i])); } for (const k in ECP) L(`PUSH_ECAM_${k}_SEQ2`, !P.sdAuto && P.sd === ECP[k] && k !== 'ELDC'); L('PUSH_SURV_XPDR_TCAS_SYS1_SEQ1', any); L('PUSH_SURV_WXR_TAWS_SYS1_SEQ1', any);
  }

  // ---------------------------------------------------------------------------------------------------- light
  _light(s, on) {
    const pit = this.pit, y = this.world?.sunDirection?.y ?? (s.night ? -0.3 : 0.6), x = clamp((0.14 - y) / 0.2, 0, 1), dk = (this.dk = x * x * (3 - 2 * x)), ex = Math.max(1, num(this.world?.exposureK, 1)), K = this.knobLt, storm = this.sw.SWITCH_OVHD_INTLT_STORM ? 1 : 0, key = [dk.toFixed(2), ex.toFixed(2), on, this.fill, storm, ...Object.values(K), ...Object.values(this.scr)].join(); if (key === this._lk) return; this._lk = key;
    const p = on ? 1 : 0, integ = p * K.integ * (0.12 + 0.88 * dk) * 1.1, lamp = 1.6 - 0.9 * dk; for (const n in pit.mats) { const m = pit.mats[n], src = m.userData.src; if (!m.emissiveMap) continue; const lv = (INTEG[src] || 0) * integ, V = pit.vars.get(m) || {}; m.emissiveIntensity = LAMP.test(src) ? lamp : lv; for (const q in V) V[q].emissiveIntensity = V[q].userData.leg ? lamp : lv; }
    const day = (this.fill * (1 - dk)) / ex; pit.u.uFill.value.setRGB(day * 1.04, day, day * 0.93); pit.ld[0] = integ / lamp; pit.ld[1] = 1; pit.lt.needsUpdate = true; const dome = pit.mats.LIGHT_OVHD_CHECKED; if (dome) dome.emissiveIntensity = p * (dk * (0.15 + K.amb * 1.5) + storm);
    if (!pit.lampList.length) { const A = (k, p0, r, dir, cone, hex = 0xffe6c8) => { const l = pit.addLamp(p0, r, hex, dir, cone); l.k = k; }; for (const q of [1, -1]) A('main', [q * 0.46, 2.88, 32.5], 1.1, [q * -0.04, -0.56, 0.5], 0.56); A('ped', [0, 3.42, 32.1], 1.7, [0, -1, 0.18], 0.8); A('ovhd', [0, 2.95, 31.55], 1.3, [0, 0.72, 0.6], 0.5); A('dome', [0, 3.75, 31.3], 3, null, 0, 0xffe9cc); }
    const g = { main: K.main * 0.16, ped: K.ped * 0.55, ovhd: K.amb * 0.55, dome: K.amb * 0.25 }; for (const l of pit.lampList) l.v = p * (g[l.k] * dk + (l.k === 'dome' ? storm * 1.1 : 0));
    for (const j of this.jobs) { const v = this.scr[j.name] ?? 1, k = j.name === 'hud2' ? 1 - 0.55 * dk : (1 - 0.35 * dk) * (0.06 + 0.94 * v * v) * (v > 0 ? 1 : 0); j.mat.color.setScalar(k); }
  }

  dispose() { this.pit?.dispose(); }
}
