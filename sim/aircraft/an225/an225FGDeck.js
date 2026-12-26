// An-225 main instrument panel imported from FlightGear (github.com/HerbyW/AN-225-Mrija, Models/Interior/Panel:
// Herbert Wagner "HerbyW", firefly (Blender panel / interior), Lee Elliott (original model) — GPL-2.0-or-later;
// converted by tools/gltf/ac2glb.mjs -> assets/models/an225_pit.glb, see assets/models/an225_pit-LICENSE.txt).
// Only the pilots' main panel + lower centre panel and their 3D instruments are taken (captain / F/O ПКП ADIs, ПНП HSIs,
// УС/КУС airspeed, УВИД altimeters, ВАР, УАП, РВ-5, АЧС clock, six-engine N1 / N2 / EGT / fuel strip, gear mimic +
// lever, flap / trim / spoiler indicators, БАНО light switches, generator / starter / ignition rows); the FG seats,
// overhead, side walls, engineer deck and the toy throttle box are left out (the procedural ones in an225Cockpit.js
// are closer to the photos).
// Fit: FG pilot eye (-0.58, 4.37, -22.16 view offsets) sits 0.89 m behind / 0.38 m above the panel origin; our eye is
// lower in the nose (window sill body y ~2.05), so the panel goes where the procedural one stood: its face just behind
// the glareshield lip (body z -29.45), its arched top under the coaming (y 2.01) -> FG origin at body (0, 1.74, -29.45).
// FG animations are evaluated by SR71FGPit (shared FG loader) from the property getter below; every FG pick is mapped
// onto the cockpit's existing systems (stop-cocks, starts, generators, gear, AP / ABSU, lights, brakes, trims).
// Rebuild (sources in _dbg/fgan225: codeload tarball, Models/ only; SGI textures -> png first):
//   node tools/gltf/sgi2png.mjs _dbg/fgan225/Models/Interior
//   node tools/gltf/ac2glb.mjs --src _dbg/fgan225 --entry Models/Interior/Panel/panel.xml --acdir AN-225-Mrija
//     --out assets/models/an225_pit.glb --drop '\|(Engineer|overhead|seat|seatblock|sides)$|^throttlebox\|'
//     --noatlas '^panel\.png$' --keepbox -1.3,-1.2,-0.6,1.3,0.45,0.9 --license "GPL-2.0-or-later, HerbyW ..."
// Tests: _shots/an225pit/clicktest.js, coldstart.js, fgpicktest.js (FG picks -> systems, FG needles live).
import * as THREE from 'three';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { norm } from '../concorde/fgProps.js';

export const AN225_FG_OFFSET = [0, 1.74, -29.45];
export const AN225_FG_LICENSE = 'An-225 main panel: FlightGear "AN-225-Mrija" by Herbert Wagner (HerbyW), firefly, Lee Elliott — GPL-2.0-or-later — https://github.com/HerbyW/AN-225-Mrija';
const URL_PIT = new URL('../../../assets/models/an225_pit.glb', import.meta.url).href;
// FG exterior (An225FgAircraft): the whole FG flight deck (tools/gltf/pack_an225deck.mjs -> an225_deck.glb: main panel +
// instruments, side consoles, seats, overhead, engineer desk, bulkheads), FG aircraft origin = glb origin
const URL_DECK = new URL('../../../assets/models/an225_deck.glb', import.meta.url).href;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((Math.round(a) % 360) + 360) % 360;
const KMH = 1.852, M_FT = 0.3048, KG_LB = 0.4536;

export class An225FGDeck {
  constructor(pit) {
    this.pit = pit;
    this.anim = { lMode: 0, rMode: 0, dh: 60, dme: [[1, 1], [1, 1]], swRun: false, swT: 0, autobrake: 0, fuelSet: [0, 0], vol: [0.5, 0.5] };
    this.cache = new Map();
    this.table = this._table();
    this.get = (p) => {
      const k = norm(p);
      let f = this.cache.get(k);
      if (!f) {
        f = this._find(k);
        this.cache.set(k, f);
      }
      return f();
    };
  }

  async load() {
    const pit = this.pit;
    const ac = pit.ac, full = !!ac?.fgModel, po = ac?.pitOffset || [0, 0, 0];
    // full deck: glb origin = FG aircraft origin = body (0, -CGY, -CGZ), parent = the deck root shifted by po
    const off = full ? [0, -ac.fgCG[1] - po[1], -ac.fgCG[0] - po[2]] : AN225_FG_OFFSET;
    this.full = full;
    this.fg = new SR71FGPit({ parent: pit.root, get: this.get, world: pit.world, url: full ? URL_DECK : URL_PIT, offset: off, name: 'an225-fg-panel', knob: true, dialMat: (mt) => mt.name !== 'panel',
      drop: full ? pit.fgDrop || null : null,
      dialGlow: [0.62, 0.5, 0.36], envIntensity: 0.3, castShadow: false });
    await this.fg.load();
    this._look();
    this._crt();
    this._hits();
    return this;
  }

  // ---------------------------------------------------------------------------------------- MSFS-like look
  _look() {
    this.fg.model.traverse((o) => {
      if (!o.isMesh && !o.isBatchedMesh) return;
      const mt = o.material;
      if (!mt || mt.userData.an225) return;
      mt.userData.an225 = true;
      if (mt.name === 'panel') {
        // the FG panel shell is crinkle black: the An-124/225 deck is the Antonov blue-grey enamel (photo an225_03),
        // same paint as the procedural consoles around it (an225PitParts COL.panel), satin
        mt.map = null;
        mt.color.set(0x6f9ba2);
        mt.roughness = 0.62; mt.metalness = 0;
        mt.envMapIntensity = 0.5;
      } else if (mt.metalness > 0.5) { mt.metalness = 0.2; }
      if (mt.roughness < 0.3 && !mt.transparent) mt.roughness = 0.45;
      mt.needsUpdate = true;
    });
  }

  // the FG map case on the F/O side of the centre panel is where the real ship has its colour CRT (photo an225_03):
  // the cockpit's CRT (weather radar / nav / engine pages) goes there, click cycles the page
  _crt() {
    const pit = this.pit, b = this._boxes(/^MapCase$/, /mapcase$/);
    if (b.isEmpty()) return;
    const c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
    const a = new THREE.Object3D(); a.position.set(c.x, c.y, b.max.z + 0.001); pit.root.add(a); a.updateMatrixWorld(true);
    const w = sz.x * 0.86, h = sz.y * 0.8;
    const fr = new THREE.Mesh(new THREE.PlaneGeometry(sz.x, sz.y), new THREE.MeshStandardMaterial({ color: 0x131415, roughness: 0.55 })); a.add(fr);
    pit.crt = pit._screen(a, w, h, 320, 240, (gx, W, H) => pit._drawCrt(gx, W, H));
    pit.crt.mesh.position.y = sz.y * 0.06;
    this.crtBox = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(c.x, c.y, b.max.z + 0.005), new THREE.Vector3(sz.x, sz.y, 0.02));
  }

  // ----------------------------------------------------------------------------------------------- hit zones
  _boxes(inst, obj, side = 0) {
    const b = new THREE.Box3();
    for (const x of this.fg.boxes) {
      if (!inst.test(x.inst) || !obj.test(x.obj)) continue;
      if (side) { const cx = (x.b.min.x + x.b.max.x) / 2; if (Math.sign(cx) !== side) continue; }
      b.union(x.b);
    }
    return b;
  }

  _hit(box, ctl, min = 0.018) {
    if (box.isEmpty()) return null;
    const pit = this.pit, c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const me = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
    me.position.copy(c);
    me.scale.set(Math.max(min, s.x * 1.1), Math.max(min, s.y * 1.1), Math.max(min, s.z + 0.02));
    me.updateMatrix();
    me.userData.ctl = ctl;
    me.userData.fg = true;
    pit.root.add(me);
    pit.hits.push(me);
    return me;
  }

  // an existing control of the procedural cockpit (by checklist guide id or label prefix); `keepGuide` moves the
  // checklist pointer here (the procedural one is gone)
  _ctl(guide, keepGuide = false) {
    const pit = this.pit, lbl = (c) => (typeof c.label === 'function' ? c.label() : c.label || '');
    const c = [...pit.hits.map((h) => h.userData.ctl), ...(pit.mainCtls || [])].find((x) => x && (x.guide === guide || lbl(x).startsWith(guide)));
    if (!c) return null;
    return keepGuide ? c : { ...c, guide: undefined };
  }

  _hits() {
    const pit = this.pit, sys = pit.sys, fm = pit.fm, A = this.anim;
    const I = (s) => new RegExp(`^${s}$`), ANY = /./;
    const on = (k) => (k ? 'AÇIK' : 'KAPALI');
    const R = () => pit._r || {};
    const info = (inst, label, side = 0) => this._hit(this._boxes(I(inst), ANY, side), { label });
    // ---- engine rows (FG: ignition / cut-off switches, starter buttons, generator switches on the pilots' panel)
    for (let k = 0; k < 6; k++) {
      const cock = this._ctl(`Fuel cock ${k + 1}`), start = this._ctl(`Engine ${k + 1} start`), gen = this._ctl(`Gen ${k + 1}`);
      if (cock) this._hit(this._boxes(I(`engine${k}`), /switch|fond/), cock, 0.022);
      if (start) this._hit(this._boxes(I(`starter${k + 1}`), ANY), start, 0.022);
      if (gen) this._hit(this._boxes(I(`generator${k + 1}`), /hotspot|handle/), gen, 0.02);
    }
    // ---- gear lever (checklist pointer moves here), autobrake selector, gear mimic
    const gear = this._ctl('Gear lever', true);
    if (gear) this._hit(this._boxes(I('Gear-ctl'), /GearLever/), gear, 0.04);
    const abN = ['KAPALI', 'DÜŞÜK', 'ORTA', 'MAKS', 'RTO'];
    for (const [o, v] of [['low', 1], ['med', 2], ['max', 3], ['rto', -2]]) {
      this._hit(this._boxes(I('Gear-ctl'), new RegExp(`^abs_${o}`)), { label: () => `АВТОТОРМОЗ — Otomatik fren seçici: ${abN[A.autobrake === -2 ? 4 : A.autobrake]} (bilgi; frenleri pedallar / B tuşu yönetir)`, click: () => { A.autobrake = A.autobrake === v ? 0 : v; pit._click(); } });
    }
    info('ind_14', () => `ШАССИ — Takım göstergesi: ${(R().gear?.pos ?? 1) > 0.98 ? '3 YEŞİL (aşağı kilitli)' : (R().gear?.pos ?? 1) < 0.02 ? 'YUKARI' : 'HAREKETTE'}`);
    // ---- pilots' instruments (labels with live values)
    for (const s of [-1, 1]) {
      const who = s < 0 ? 'kaptan' : 'yardımcı pilot';
      info('ai', () => `ПКП-77 — Ana ufuk (${who}): yunus ${(R().pitch || 0).toFixed(1)}°, yatış ${(R().bank || 0).toFixed(0)}°`, s);
      info('asi', () => `КУС — Hız göstergesi (${who}): ${Math.round((R().ias || 0) * KMH)} km/h (${Math.round(R().ias || 0)} kt)`, s);
      info('uvid-15-m', () => `УВИД-15 — Altimetre (${who}): ${Math.round((R().altitude || 0) * M_FT)} m`, s);
      info('uvid-15-ft', () => `УВИД-15ФК — Altimetre (${who}): ${Math.round(R().altitude || 0)} ft`, s);
      info('var-30', () => `ВАР-30 — Dikey hız (${who}): ${((R().vsi || 0) * 0.00508).toFixed(1)} m/s`, s);
      info('var-75', () => `ВАР-75 — Dikey hız (${who}): ${((R().vsi || 0) * 0.00508).toFixed(1)} m/s`, s);
      info('turn', () => `ЭУП — Dönüş / kayma göstergesi (${who})`, s);
      info('achs-2', () => `АЧС-1 — Saat / kronometre (${who}): ${new Date().toTimeString().slice(0, 5)}`, s);
      info('uap-12', () => `УАП-12 — Hücum açısı ${(R().alpha || 0).toFixed(1)}°, yük ${(R().gload ?? 1).toFixed(2)} g (${who})`, s);
      info('asi-ru', () => `УС-И — Gösterge hızı km/h (${who}): ${Math.round((R().ias || 0) * KMH)}`, s);
      info('m_ind-1', () => `М — Mach göstergesi (${who}): M ${(R().mach || 0).toFixed(2)}`, s);
      info('speed_ind', () => `ДИСС — Yer hızı ${Math.round((R().gs || 0) * KMH)} km/h`, s);
      info('fuel-lamp-green', () => 'Yakıt deposu seçim lambaları', s);
      // HSI knobs: heading bug + course, baro knobs, Mach bug, speed bug
      const hdg = this._ctl('ЗК — Rota seçici'), crs = this._ctl(s < 0 ? 'Course 1' : 'Course 2');
      if (hdg) this._hit(this._boxes(I('pnp'), /^heading/, s), hdg, 0.026);
      if (crs) this._hit(this._boxes(I('pnp'), /^plane/, s), crs, 0.026);
      info('pnp', () => `ПНП-72 — Yatay durum göstergesi (${who}): pruva ${wrap360(R().heading || 0)}°, rota ${wrap360(sys.state[s < 0 ? 'nav1' : 'nav2']?.obs || 0)}°`, s);
      const baro = this._ctl(s < 0 ? 'Altimeter setting' : 'Р0 — Altimetre basınç ayarı (yardımcı');
      if (baro) { this._hit(this._boxes(I('uvid-15-m'), /^hs$/, s), baro, 0.022); this._hit(this._boxes(I('uvid-15-ft'), /^hs$/, s), baro, 0.022); }
      const spd = this._ctl('Speed knob');
      if (spd) this._hit(this._boxes(I('asi'), /knob/, s), spd, 0.022);
      this._hit(this._boxes(I('m_ind-1'), /machset/, s), { label: () => `М ЗАДАН — Hedef Mach (A/T МАХ modu): ${(pit.at.mach || 0.7).toFixed(2)} (tekerlek ±0,01)`, cursor: 'ew-resize',
        wheel: (d) => { pit.at.mach = clamp((pit.at.mach || 0.7) + d * 0.01, 0.3, 0.85); }, click: (p) => { pit.at.mach = clamp((pit.at.mach || 0.7) + (p?.x > 0 ? 0.01 : -0.01), 0.3, 0.85); pit._click(); } }, 0.02);
      this._hit(this._boxes(I('timeset'), /stop/, s), { label: () => `АЧС — Kronometre başlat / durdur (${A.swRun ? 'çalışıyor' : 'durdu'}) ${Math.floor(A.swT / 60)}:${String(Math.floor(A.swT % 60)).padStart(2, '0')}`, click: () => { A.swRun = !A.swRun; pit._click(); } }, 0.015);
      this._hit(this._boxes(I('timeset'), /set/, s), { label: 'АЧС — Kronometre sıfırla', click: () => { A.swT = 0; A.swRun = false; pit._click(); } }, 0.015);
    }
    // ---- radio altimeter DH, DH warning reset, parking brake lamp, reverser
    const dh = { label: () => `РВ-5 — Karar yüksekliği (ОПАСНАЯ ВЫСОТА): ${Math.round(A.dh)} m (tekerlek ±5 m) — РВ ${Math.round((R().agl ?? 0) * M_FT)} m`, cursor: 'ew-resize',
      wheel: (d) => { A.dh = clamp(A.dh + d * 5, 0, 750); }, click: (p) => { A.dh = clamp(A.dh + (p?.x > 0 ? 5 : -5), 0, 750); pit._click(); } };
    this._hit(this._boxes(I('rv-5m'), ANY), dh, 0.03);
    this._hit(this._boxes(I('warning34'), ANY), { label: () => `ОПАСНАЯ ВЫСОТА — Karar yüksekliği ikazı (${(R().agl ?? 9999) * M_FT < A.dh ? 'YANIK' : 'sönük'}); tıkla: DH sıfır`, click: () => { A.dh = 0; pit._click(); } });
    const pb = this._ctl('Parking brake');
    if (pb) this._hit(this._boxes(I('warning86'), ANY), pb);
    const revOn = () => (sys.state.engine?.reverse || 0) > 0.02;
    const revTog = { label: () => `РЕВЕРС — Ters itki şalteri (motor 2-5): ${revOn() ? 'AÇIK' : 'KAPALI'} (yalnız yerde, gaz rölantide)`, click: () => {
      if (revOn()) sys.set('engine.reverse', 0); else if (fm.onGround && (sys.state.engine?.throttle || 0) < 0.08) sys.set('engine.reverse', 1); else pit.msg = 'Ters itki: yerde ve gaz rölantide olmalı';
      pit._click(); } };
    this._hit(this._boxes(I('reverser'), ANY), revTog, 0.022);
    this._hit(this._boxes(I('warning88'), ANY), { label: () => `РЕВЕРС ВКЛ — Ters itki ikazı (${revOn() ? 'YANIK' : 'sönük'}); tıkla: ters itkiyi kapat`, click: () => { sys.set('engine.reverse', 0); pit._click(); } });
    info('red-lamp-reverser', () => `Ters itki lambası: ${revOn() ? 'YANIK' : 'sönük'}`);
    // ---- trim position indicators + reset buttons (ИП-33 / ИН-8)
    this._hit(this._boxes(I('ind_8'), /hs_3|text_4|cover_5/), { label: () => `ТРИМ РВ — Yunus trimi ${(fm.controls.trim || 0).toFixed(2)}; tıkla: nötr`, click: () => { fm.controls.trim = 0; pit._click(); } });
    this._hit(this._boxes(I('ind_8'), /hs_2|text_3|cover_4/), { label: () => `ТРИМ ЭЛ — Kanatçık trimi ${(fm.controls.aileronTrim || 0).toFixed(2)}; tıkla: nötr`, click: () => { fm.controls.aileronTrim = 0; pit._click(); } });
    this._hit(this._boxes(I('ind_8'), /hs_1|text_2|cover_3/), { label: () => `ТРИМ РН — Dümen trimi ${(fm.controls.rudderTrim || 0).toFixed(2)}; tıkla: nötr`, click: () => { fm.controls.rudderTrim = 0; pit._click(); } });
    info('flaps_ind', () => `ЗАКРЫЛКИ / ПРЕДКРЫЛКИ — Flap ${Math.round(R().flapDeg || 0)}°`);
    info('warning40', () => `ИНТЕРЦЕПТОРЫ — Spoiler ${Math.round((R().speedbrake || 0) * 100)}%`);
    // ---- engine instruments (6 x N1 / N2 rpm, EGT, fuel)
    for (let k = 0; k < 6; k++) {
      info(`rpm${k + 1}`, () => `ИТЭ-2 — Motor ${k + 1} devir: N1 %${this._n(k, 'n1').toFixed(0)} / N2 %${this._n(k, 'n2').toFixed(0)}`);
      info(`ut7a-${k + 1}`, () => `УТ-7А — Motor ${k + 1} gaz sıcaklığı (EGT) ${Math.round(this._egt(k))} °C`);
      info(`pres42_${k + 1}`, () => `Motor ${k + 1} yağ basıncı`);
      info(`lamp-engine${k}`, () => `Motor ${k + 1} yakıt yok ikazı`);
      info(`lamp-engine-green${k + 1}`, () => `Motor ${k + 1} çalışıyor (yeşil): ${pit.eng6[k].spool > 0.9 ? 'YANIK' : 'sönük'}`);
    }
    for (const n of ['uiz-1', 'uiz-2', 'uiz-3', 'uiz-4', 'uiz-5', 'uiz-6']) info(n, () => 'УИЗ — Motor yağ / yakıt basınç göstergesi');
    info('fuel_sum', () => `СУМ — Toplam yakıt ${Math.round((R().fuelTotalLbs || 0) * KG_LB / 1000)} t`);
    info('fuel1', () => `ТОПЛИВО — Toplam yakıt ${Math.round((R().fuelTotalLbs || 0) * KG_LB / 1000)} t`);
    for (const n of ['fuel1_R', 'fuel1_R1', 'fuel2_R', 'fuel2_R1', 'fuel3_R', 'fuel3_R1', 'fuel4_R']) info(n, () => `Yakıt akışı / depo — sol ${Math.round((R().fuelLeftLbs || 0) * KG_LB / 1000)} t, sağ ${Math.round((R().fuelRightLbs || 0) * KG_LB / 1000)} t`);
    info('tnv-15', () => `ТНВ-15 — Dış hava sıcaklığı ${Math.round(R().oat ?? 15)} °C`);
    info('uvpd', () => `УВПД — Kabin irtifası / basınç farkı`);
    info('uvo', () => `УВО — Altimetre (yedek): ${Math.round((R().altitude || 0) * M_FT)} m`);
    info('windcompass', () => `Rüzgâr göstergesi (ДИСС)`);
    info('iku-1', () => `ИКУ-1 — RMI: ADF / VOR iğneleri (sol ${A.lMode ? 'VOR' : 'ADF'}, sağ ${A.rMode ? 'VOR' : 'ADF'})`);
    this._hit(this._boxes(I('iku-1'), /l_handle/), { label: () => `ИКУ-1 sol iğne: ${A.lMode ? 'VOR' : 'ADF'} (tıkla)`, click: () => { A.lMode = A.lMode ? 0 : 1; pit._click(); } }, 0.015);
    this._hit(this._boxes(I('iku-1'), /r_handle/), { label: () => `ИКУ-1 sağ iğne: ${A.rMode ? 'VOR' : 'ADF'} (tıkla)`, click: () => { A.rMode = A.rMode ? 0 : 1; pit._click(); } }, 0.015);
    for (const [n, i] of [['dme40', 0], ['dme40-2', 1]]) {
      info(n, () => { const v = R()[i ? 'nav2' : 'nav1']; return `DME ${i + 1}: ${v?.dme != null ? (v.dme * 1.852).toFixed(1) + ' km' : '---'}`; });
      for (const [o, j] of [['knob1', 0], ['knob2', 1]]) this._hit(this._boxes(I(n), new RegExp(o)), { label: () => `DME ${i + 1} ${j ? 'kaynak' : 'mod'} düğmesi: ${A.dme[i][j]}`, cursor: 'ew-resize', wheel: (d) => { A.dme[i][j] = clamp(A.dme[i][j] + d, 0, 2); }, click: (p) => { A.dme[i][j] = clamp(A.dme[i][j] + (p?.x > 0 ? 1 : -1), 0, 2); pit._click(); } }, 0.014);
    }
    // ---- autopilot helper strip + ABSU setters (same functions as the glareshield ABSU panel)
    const apMap = [['apO', 'AP'], ['hdgO', 'HDG'], ['altO', 'ALT'], ['iasO', 'A/T'], ['navO', 'APP'], ['apprO', 'APP'], ['pitchO', 'V/S'], ['gpsO', 'HDG'], ['machO', 'МАХ']];
    for (const [o, g] of apMap) { const c = this._ctl(g); if (c) this._hit(this._boxes(I('Autopilot Helper'), new RegExp(`^${o}`)), c, 0.014); }
    const altK = this._ctl('ALT knob') || this._ctl('ПВМ — Н ЭШЕЛОНА');
    if (altK) { this._hit(this._boxes(I('Set Hight'), /AltSet\.(knob|plane|bezel)|APalt/), altK, 0.02); }
    const vsW = this._ctl('V/S wheel') || this._ctl('ПВМ — Dikey');
    if (vsW) this._hit(this._boxes(I('Set Pitch'), ANY), vsW, 0.03);
    // ---- light switch rows (БАНО / beacon / strobe / panel / landing)
    const lt = [['bano1', /hotspot_(7|8)$|handle_4/, 'Beacon'], ['bano1', /hotspot_(9|10)$|handle_5/, 'Strobe'], ['bano1', /hotspot_(3|4)$|handle_2/, 'Nav lights'], ['bano1', /hotspot_(5|6)$|handle_3/, 'Panel lights'],
      ['bano1', /hotspot_(1|2)$|handle_1/, 'Taxi light'], ['azs4-5', ANY, 'Landing lights'], ['azs_3', ANY, 'Window heat']];
    for (const [n, re, g] of lt) { const c = this._ctl(g); if (c) this._hit(this._boxes(I(n), re), c, 0.018); }
    info('bano2', 'Kargo kapısı sinyali / ALS (simüle edilmez)');
    const pl = this._ctl('Panel lights');
    if (pl) this._hit(this._boxes(I('volume'), /c3/), pl, 0.018);
    info('volume', 'Ses seviyeleri: marker / kabin (simüle edilmez)');
    const pages = ['РЛС — hava radarı', 'НАВ — navigasyon', 'ДВ — motor parametreleri'];
    if (this.crtBox) this._hit(this.crtBox, { label: () => `Renkli ekran (МФИ): ${pages[pit.crtPage] || ''} — tıkla: sonraki sayfa`, click: () => { pit.crtPage = ((pit.crtPage || 0) + 1) % 3; pit._click(); } });
    this.nHits = pit.hits.filter((h) => h.userData.fg).length;
  }

  // per-engine values (six engines on two simulated sides)
  _n(k, key) { const r = this.pit._r || {}, e = this.pit.eng6[k]; return (+(r[key]?.[k < 3 ? 0 : 1]) || 0) * Math.min(1, e.spool / 0.9); }
  _egt(k) { const r = this.pit._r || {}, e = this.pit.eng6[k]; return 15 + ((+(r.itt?.[k < 3 ? 0 : 1]) || 15) - 15) * Math.min(1, e.spool / 0.9); }

  update(dt, r) {
    if (!this.fg) return;
    if (this.anim.swRun) this.anim.swT += dt;
    const pit = this.pit, pw = !!r?.powered, lit = pw && pit.panelLt;
    this.fg.update(dt, lit ? Math.max(pit._nightK || 0, 0.12) : 0);
  }

  // ---------------------------------------------------------------------------------- FG property stand-in
  _find(p) {
    for (const [re, fn] of this.table) { const m = p.match(re); if (m) return () => fn(m); }
    const d = /serviceable$|fdm-initialized$/.test(p) ? 1 : 0;
    return () => d;
  }

  _table() {
    const T = [], pit = this.pit, A = this.anim;
    const add = (re, fn) => T.push([new RegExp('^' + re.replace(/\[n\]/g, '(?:\\[(\\d+)\\])?') + '$'), fn]);
    const R = () => pit._r || {};
    const st = () => pit.sys.state;
    const c = () => pit.fm.controls || {};
    const pw = () => (R().powered ? 1 : 0);
    const nav = (m) => (+(m?.[1] ?? 0) === 1 ? R().nav2 : R().nav1) || {};
    const ek = (m) => +(m[1] ?? 0);
    // air data / attitude
    add('instrumentation/airspeed-indicator/indicated-speed-kt', () => R().ias || 0);
    add('velocities/airspeed-kt', () => R().ias || 0);
    add('instrumentation/airspeed-indicator/true-speed-kt', () => R().tas || 0);
    add('velocities/groundspeed-kt', () => R().gs || 0);
    add('velocities/mach', () => R().mach || 0);
    add('orientation/pitch-deg', () => R().pitch || 0);
    add('orientation/roll-deg', () => R().bank || 0);
    add('orientation/heading-deg', () => R().heading || 0);
    add('orientation/alpha-deg', () => R().alpha || 0);
    add('accelerations/n-z-cg-fps_sec', () => -(R().gload ?? 1) * 32.174);
    add('instrumentation/altimeter/indicated-altitude-ft', () => R().altitude || 0);
    add('instrumentation/gps/indicated-altitude-ft', () => R().altitude || 0);
    add('position/altitude-ft', () => R().trueAltitude || R().altitude || 0);
    add('position/altitude-agl-ft', () => R().agl ?? 0);
    add('instrumentation/altimeter/setting-inhgN?', () => st().altimeter?.baro ?? 29.92);
    add('instrumentation/altimeter/mmhg', () => (st().altimeter?.baro ?? 29.92) * 25.4);
    add('instrumentation/altimeter/decision-height', () => A.dh / M_FT);
    add('instrumentation/vertical-speed-indicator/indicated-speed-fpm', () => R().vsi || 0);
    add('instrumentation/turn-indicator/indicated-turn-rate', () => clamp((R().turnRate || 0) / 3, -1.6, 1.6));
    add('instrumentation/slip-skid-ball/indicated-slip-skid', () => clamp(-(R().slip || 0) * 4.5, -1, 1) * 1.6);
    add('environment/temperature-degc', () => R().oat ?? 15);
    add('environment/wind-from-heading-deg', () => pit.world?.wind?.dir ?? 0);
    add('environment/wind-speed-kt', () => pit.world?.wind?.speed ?? 0);
    add('instrumentation/alerts/(stall|aoaStall)', () => (R().stickShaker ? 1 : 0));
    // nav
    add('instrumentation/nav[n]/heading-needle-deflection', (m) => clamp((nav(m).cdi || 0) * 10, -10, 10));
    add('instrumentation/nav[n]/gs-needle-deflection', (m) => clamp((nav(m).gs || 0) * 3.5, -3.5, 3.5));
    add('instrumentation/nav[n]/(in-range|has-gs)', (m) => (nav(m).valid ? 1 : 0));
    add('instrumentation/nav[n]/radials/selected-deg', (m) => st()[+(m[1] ?? 0) === 1 ? 'nav2' : 'nav1']?.obs || 0);
    add('instrumentation/nav[n]/nav-distance', (m) => (nav(m).dme ?? 0) * 1852);
    add('autopilot/settings/heading-bug-deg', () => st().ap?.hdgBug ?? pit.absu.hdg);
    add('autopilot/settings/target-speed-kt', () => pit.absu.spd / KMH);
    add('autopilot/settings/target-speed-mach', () => pit.at.mach || 0.7);
    add('autopilot/settings/target-altitude-ft', () => pit.absu.altM / M_FT);
    add('autopilot/settings/vertical-speed-fpm', () => pit.absu.vs / 0.00508);
    add('autopilot/locks/heading', () => (pit.sys.ap?.on && pit.sys.ap.lateral === 'HDG' ? 'dg-heading-hold' : pit.sys.ap?.on ? 'wing-leveler' : ''));
    add('autopilot/locks/altitude', () => (pit.sys.ap?.on && pit.sys.ap.vertical === 'ALT' ? 'altitude-hold' : pit.sys.ap?.on && pit.vsMode ? 'vertical-speed-hold' : ''));
    add('autopilot/locks/speed', () => (pit.at.on ? 'speed-with-throttle' : ''));
    add('instrumentation/iku/l-mode', () => A.lMode);
    add('instrumentation/iku/r-mode', () => A.rMode);
    add('instrumentation/iku/heading-deg-1', () => ((A.lMode ? (R().nav1?.radial ?? 0) + 180 - (R().heading || 0) : (R().adf?.relBearing ?? 90)) + 360) % 360);
    add('instrumentation/iku/heading-deg-2', () => ((A.rMode ? (R().nav2?.radial ?? 0) + 180 - (R().heading || 0) : (R().adf?.relBearing ?? 135)) + 360) % 360);
    add('instrumentation/dme[n]/in-range', (m) => (nav(m).dme != null && pw() ? 1 : 0));
    add('instrumentation/dme[n]/indicated-distance-nm', (m) => nav(m).dme ?? 0);
    add('instrumentation/dme[n]/indicated-ground-speed-kt', () => R().gs || 0);
    add('instrumentation/dme[n]/indicated-time-min', (m) => ((nav(m).dme ?? 0) / Math.max(60, R().gs || 0)) * 60);
    add('instrumentation/dme[n]/switch-position[n]', () => 1);
    add('instrumentation/marker-beacon/(inner|middle|outer)', (m) => (R().markers?.[m[1]] ? 1 : 0));
    add('systems/electrical/outputs/(nav|dme)', () => (R().avionicsPowered || R().powered ? 28 : 0));
    add('instrumentation/clock/local-hour', () => new Date().getHours() + new Date().getMinutes() / 60);
    add('instrumentation/clock/indicated-min', () => new Date().getMinutes() + new Date().getSeconds() / 60);
    add('instrumentation/clock/indicated-sec', () => new Date().getSeconds());
    add('instrumentation/stopwatch/flight-time/hours', () => A.swT / 3600);
    add('instrumentation/stopwatch/flight-time/minutes', () => (A.swT / 60) % 60);
    add('instrumentation/stopwatch/flight-time/seconds', () => A.swT % 60);
    add('instrumentation/stopwatch/running', () => (A.swRun ? 1 : 0));
    add('instrumentation/pnp[n]/mode', () => 0);
    add('instrumentation/drift', () => 0);
    add('instrumentation/magnetic-compass/pitch-offset-deg', () => 0);
    // engines (six): fan = N1 %, turbine / n2 = N2 %
    add('engines/engine[n]/fan', (m) => this._n(ek(m), 'n1'));
    add('engines/engine[n]/(turbine|n2)', (m) => this._n(ek(m), 'n2'));
    add('engines/engine[n]/fuel-flow-gph', (m) => ((+(R().fuelFlowPph?.[ek(m) < 3 ? 0 : 1]) || 0) / 3 / 6.7) * Math.min(1, pit.eng6[ek(m)].spool / 0.9));
    add('engines/engine[n]/out-of-fuel', (m) => (pw() && !pit.eng6[ek(m)].cock ? 1 : 0));
    add('controls/engines/engine[n]/throttle-lever', () => st().engine?.throttle ?? 0);
    add('controls/engines/engine[n]/ignition', (m) => (pit.eng6[ek(m)].cock ? 1 : 0));
    add('controls/engines/engine[n]/starter', (m) => (pit._startLit(ek(m)) ? 1 : 0));
    add('controls/electric/engine[n]/generator', (m) => (pit.gens[ek(m)] ? 1 : 0));
    add('controls/reverser', () => ((st().engine?.reverse || 0) > 0.02 ? 1 : 0));
    // fuel
    add('consumables/fuel/total-fuel-kg', () => (R().fuelTotalLbs || 0) * KG_LB);
    add('consumables/fuel/total-fuel-gals', () => (R().fuelTotalLbs || 0) / 6.7);
    add('consumables/fuel/total-fuel-norm', () => (R().fuelTotalLbs || 0) / Math.max(1, (R().fuelTanks?.capacity || 1)));
    add('consumables/fuel/tank[n]/level-kg', (m) => (+(m[1] ?? 0) === 0 ? R().fuelLeftLbs : R().fuelRightLbs || 0) * KG_LB);
    add('consumables/fuel/tank[n]/selected', () => (pw() && (pit.pumps || []).some(Boolean) ? 1 : 0));
    // gear / flaps / trims / brakes
    add('controls/gear/gear-down', () => ((c().gear ?? 1) > 0.5 ? 1 : 0));
    add('gear/gear[n]/position-norm', () => R().gear?.pos ?? 1);
    add('gear/state', () => { const p = R().gear?.pos ?? 1; return p > 0.98 ? 1 : p < 0.02 ? 0 : 0.5; });
    add('gear/warning', () => (R().gear?.unsafe ? 1 : 0));
    add('controls/gear/brake-parking', () => (c().parkingBrake ? 1 : 0));
    add('/?autopilot/autobrake/step', () => A.autobrake);
    add('/?autopilot/autobrake/engaged', () => (A.autobrake ? 1 : 0));
    add('controls/flight/flaps', () => pit.fm.flap ?? c().flaps ?? 0);
    add('controls/flight/slats', () => ((pit.fm.flap ?? 0) > 0.01 ? 1 : 0));
    add('controls/flight/spoilers', () => R().speedbrake || 0);
    add('controls/flight/elevator-trim', () => c().trim || 0);
    add('controls/flight/aileron-trim', () => c().aileronTrim || 0);
    add('controls/flight/rudder-trim', () => c().rudderTrim || 0);
    // lights / switches
    add('controls/switches/gauge-light', () => (pit.panelLt && pw() ? 1 : 0));
    add('controls/lighting/beacon', () => (st().lights?.beacon ? 1 : 0));
    add('controls/lighting/strobe', () => (st().lights?.strobe ? 1 : 0));
    add('sim/multiplay/generic/int[8]', () => (st().lights?.nav ? 1 : 0));
    add('controls/switches/headlight-mode', () => (st().lights?.landing ? 2 : st().lights?.taxi ? 1 : 0));
    add('sim/model/lights/beacon/state', () => (st().lights?.beacon && Math.sin(performance.now() / 160) > 0 ? 1 : 0));
    add('yasim/gross-weight-lbs', () => (pit.fm.spec?.mass || 400000) * 2.2046);
    add('controls/pressurization/diffdruck', () => 0.5);
    return T;
  }
}
