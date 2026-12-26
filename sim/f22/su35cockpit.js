// Su-35S office: new instrument panel after photographs of the real aircraft (two MFI-35, up-front panel PUI-35, head-up display
// IKSh-1M, standby display, MFPI-35 at the left knee; tools/gltf/jets/su35_front.mjs) in the tub, side consoles, seat, stick and
// throttles of the FlightGear Su-27SK (GPL-2.0), on the common base jetpit.js. Pages of the displays: su35pages.js.
import * as THREE from 'three';
import { JetCockpit } from './jetpit.js';
import { SU27 } from './su27props.js';
import { mfi, pui, isrp, mfpi, MP, TOP, LOW, sideName, ranges } from './su35pages.js';

const on = (v) => (v ? 1 : 0), AF = ['KAPALI', 'AÇIK'], clamp = (x, a, b) => Math.max(a, Math.min(b, x)), PCT = (v) => `%${Math.round(v * 100)}`;
const PAGE = { ТО: 'uçak sistemleri', ОВП: 'hava durumu resmi (hedefler)', ОЗП: 'harita', ТВВ: 'silahlar', ОПСВ: 'tehditler', РЛП: 'radar', ТВП: 'kızılötesi arama (OLS-35)', НВГ: 'seyrüsefer', ПИЛ: 'uçuş ve motorlar' }, KEYS = { ВБР: 'silah seç', ППМ: 'ara noktaya otopilot', ВОЗВ: 'üsse dönüş otopilotu', СЕВ: 'kuzey yukarı / burun yukarı', 'МСШ +': 'daha geniş ölçek', 'МСШ −': 'daha yakın ölçek', ГЛАВН: 'ana silah şalteri', ЛТЦ: 'ısı fişeği at' };
const MODE = ['НАВ', 'Р/С', 'ГО', 'В-В', 'В-П'], PUI = { gk: 'Küçük ekran aydınlatması', blk: 'Boş düğme', m1: 'НАВ: seyrüsefer verisi', m2: 'Р/С: telsiz', m3: 'ГО: grup uçuşu', m4: 'В-В: hava-hava', m5: 'В-П: hava-yer', sbr: 'СБР: girişi sil', vvd: 'ВВД: girişi onayla', f1: 'Ф: iz filtresi', f2: 'ТВ: sol ekranda OLS-35', f3: 'СВМ: sol ekranda silahlar', f4: 'СТК: sol ekranda seyrüsefer', f5: 'АРЯ: ekran parlaklığı gece / gündüz', f6: 'ОЧС: uyarıyı onayla', l1: 'Kanal 1 değiştir', l2: 'Silah seç', l3: 'Saat / ayar', r1: 'Kanal 2 değiştir', r2: 'Otopilot', r3: 'Isı fişeği' };

// start switches on the right console: up = auxiliary power unit off, down = on
const EN = 'su-27/instrumentation/Energy-Engines-panel/Crank-Start-APU-', vsu = (c) => (c.ctl.apu && c.ctl.apu !== 'off' ? -1 : 1);

// what brings up the signal lamp
const FAIL = { hyd: (c) => Math.min(...c.n2) < 45, gen: (c) => !c.gen, fire: (c) => c.warn.includes('FIRE'), fuel: (c) => c.fuel < 3300, canopy: (c) => c.canopy > 0.02 && !c.wow, fcs: (c) => !c.store['su-27/SDU-10/active'] };
const shoot = (c) => { const f = c.d?.f22, t = f?.lock, r = { ir: [600, 9000], rdr: [2200, 34000] }[f?.sel]; return !!(t && r && t.dist > r[0] && t.dist < r[1]); };
const LAMP = { sig: (c) => c.master && Math.floor(c.t * 3) % 2, arm: (c) => c.store['su35/sw/arm'], shoot: (c) => shoot(c) && c.store['su35/sw/arm'], ready: (c) => !!c.d?.f22?.active && c.store['su35/sw/arm'], call: (c) => (c.warn || []).length > 0, spare: () => 0, fail: (c) => !!c.sig, m1: (c) => c.ui?.pui.mode === MODE[0], m2: (c) => c.ui?.pui.mode === MODE[1], m3: (c) => c.ui?.pui.mode === MODE[2], m4: (c) => c.ui?.pui.mode === MODE[3], m5: (c) => c.ui?.pui.mode === MODE[4] };

function sideKey(C, s, name) {
  const U = C.ui[s]; if (name === 'ВБР') C.ctl.weaponSel?.(); else if (name === 'ППМ' || name === 'ВОЗВ') C.ctl.apToggle?.(); else if (name === 'СЕВ') { U.north = !U.north; U.up = !U.up; } else if (name === 'МСШ +') U.rng = Math.min(ranges.length - 1, U.rng + 1); else if (name === 'МСШ −') U.rng = Math.max(0, U.rng - 1); else if (name === 'ГЛАВН') C.set('su35/sw/arm', C.value('su35/sw/arm') ? 0 : 1); else if (name === 'ЛТЦ') C.ctl.flares?.();
}
const mfiKey = (C, m) => { const [, s, e, n] = m, i = +n - 1; return e === 't' ? ['page', TOP[i]] : e === 'b' ? ['page', LOW[i]] : ['side', sideName(C.ui[s].page, e === 'l' ? 0 : 1, i)]; };
const mpKey = (C, e, n) => { const P = MP[C.ui.mfpi] || MP.menu, k = e + n; return P.go?.[k] ? { go: P.go[k] } : e === 'l' && P.L[n - 1] === 'МЕНЮ' ? { go: 'menu' } : P.act?.[k] ? { act: P.act[k] } : e === 'r' && P.act?.['l' + n] ? { act: P.act['l' + n] } : null; };
function press(C, k) {
  const U = C.ui, P = U.pui; let m; if ((m = /^mfi([LR])_([tblr])(\d+)$/.exec(k))) { const [t, v] = mfiKey(C, m); if (v) t === 'page' ? (U[m[1]].page = v) : sideKey(C, m[1], v); C.redraw(); return; }
  if ((m = /^mfpi_([lrtb])(\d)$/.exec(k))) { const q = mpKey(C, m[1], +m[2]); if (q?.go) U.mfpi = q.go; else q?.act?.(C); C.redraw(); return; }
  if ((m = /^pui_(.+)$/.exec(k))) { const q = m[1]; if (/^m\d/.test(q)) { P.mode = MODE[q[1] - 1]; P.buf = ''; } else if (/^d\d/.test(q)) P.buf = (P.buf + q[1]).slice(-6); else if (q === 'sbr') P.buf = ''; else if (q === 'vvd') { const v = +P.buf; if (P.mode === 'Р/С' && v >= 1 && v <= 40) P.ch1 = v; else if (P.mode === 'НАВ' && v >= 700 && v <= 800) C.fg.s.qnh = v / 25.4 - 29.92; P.buf = ''; } else if (q === 'f2') U.L.page = 'ТВП'; else if (q === 'f3') U.L.page = 'ТВВ'; else if (q === 'f4') U.L.page = 'НВГ'; else if (q === 'f5') U.night = !U.night; else if (q === 'f6') C.c.ack = C.c.sig; else if (q === 'l1') P.ch1 = (P.ch1 % 40) + 1; else if (q === 'r1') P.ch2 = (P.ch2 % 40) + 1; else if (q === 'l2') C.ctl.weaponSel?.(); else if (q === 'r2') C.ctl.apToggle?.(); else if (q === 'r3') C.ctl.flares?.(); else if (q === 'gk') U.puiLow = !U.puiLow; C.redraw(); return; }
  if (k === 'sigL') C.c.ack = C.c.sig; else if (k === 'egear') { if (!C.c.gearHandle) C.ctl.gear?.(); } else if (k === 'isrp3') C.set('instrumentation/altimeter/setting-inhg', 0, 1); else if (k === 'isrp4') C.set('instrumentation/altimeter/setting-inhg', 0, -1); else if (k === 'sys_day') { U.night = !U.night; C.ctl.say?.(`Ekranlar: ${U.night ? 'gece' : 'otomatik'}`); } else if (k === 'sys_back') { const p = 'controls/lighting/instruments-norm', v = (C.fg.s[p] ?? 0.7) + 0.2; C.fg.s[p] = v > 1.01 ? 0.1 : v; C.ctl.panelLights?.(C.fg.s[p]); } else if (k === 'sys_lamps') C.c.lampTest = C.c.t; else if (k === 'sys_map') { U.L.rng = (U.L.rng + 1) % ranges.length; C.redraw(); } else if (k === 'sys_voice') { U.mute = !U.mute; C.ctl.say?.(`Sesli bilgilendirme ${U.mute ? 'kapalı' : 'açık'}`); } else if (k === 'sys_dump') C.ctl.say?.('Yakıt boşaltma: güvenlik kilidi kapalı');
}
const lamp = (c, k) => (c.power ? on(c.t - (c.lampTest ?? -9) < 2 || LAMP[k]?.(c)) : 0);

// small knobs and switches of the stick: act on what is really there
const STICK = [[/stick\.Trigger1/, 'Ateş düğmesi', (C) => C.ctl.release?.()], [/stick\.Trim/, 'Yunuslama trimi', (C, d) => C.ctl.trim?.(d)], [/stick\.OtklSAU/, 'Otopilotu kapat', (C) => { if (C.c.d?.f22?.ap?.on) C.ctl.apToggle?.(); }], [/stick\.PrivGor(On)?\./, 'Ufka getir (otopilot)', (C) => C.ctl.apToggle?.()], [/stick\.SAUt/, 'Otopilot', (C) => C.ctl.apToggle?.()], [/stick\.RTKs?\./, 'Silah seç', (C) => C.ctl.weaponSel?.()], [/stick\.Zapros/, 'Isı fişeği', (C) => C.ctl.flares?.()], [/stick\.StrobMarker/, 'Hedef seç', (C) => C.ctl.weaponSel?.()]];

// power switches on the right slope (ПИТАНИЕ): name of the part, text
const POWER = [['pw_gl', 'Sol jeneratör (ГЕН Л)'], ['pw_gp', 'Sağ jeneratör (ГЕН П)'], ['pw_pts', 'Çevirici (ПТС)'], ['pw_bcvm', 'Görev bilgisayarı (БЦВМ)'], ['pw_rls', 'Radar (РЛС)'], ['pw_ols', 'Optik arayıcı (ОЛС)'], ['pw_rep', 'Elektronik karşı tedbir (РЭП)'], ['pw_ils', 'HUD (ИЛС)'], ['pw_sau', 'Otomatik pilot beslemesi (САУ)'], ['pw_isrp', 'Yedek ekran (ИСРП)'], ['pw_ml', 'Sol ekran (МФИ Л)'], ['pw_mp', 'Sağ ekran (МФИ П)'], ['pw_mfpi', 'Diz ekranı (МФПИ)'], ['pw_pui', 'Üst panel ekranı (ПУИ)'], ['pw_rad', 'Telsiz (СВЯЗЬ)'], ['pw_rsbn', 'Seyrüsefer alıcısı (РСБН)'], ['pw_otv', 'Transponder (ОТВЕТ)'], ['pw_ri', 'Sesli uyarı (РИ)'], ['pw_kis', 'Arıza izleme (КИС)']];
const fed = (n) => (c) => c.store[`su35/sw/${n}`] !== 0;
// new front: white and green lettering is lit from behind; blue paint, screws, warm colours and the plain patches at the foot of the picture are not
const LIT = `#include <emissivemap_fragment>
  { vec3 q = diffuseColor.rgb; float mx = max(q.r, max(q.g, q.b)), bl = (q.b - q.r) / max(mx, 0.001), l = dot(q, vec3(0.2126, 0.7152, 0.0722)), g = step(q.b * 1.05, q.g) * step(q.r * 1.3, q.g);
    float w = mix(smoothstep(0.045, 0.26, l) * (1.0 - smoothstep(0.12, 0.26, abs(bl))), smoothstep(0.03, 0.2, l), g) * step(vMapUv.y, 0.92) * (1.0 - step(0.847, vMapUv.y) * step(vMapUv.x, 0.077)); totalEmissiveRadiance += uFgGlow * q * w * 1.5; }`;
export const PIT = {
  id: 'su35', url: 'assets/models/su35_pit.glb', reach: 1.75,
  live: { ...SU27.live, 'controls/electric/Battery-breakers': (c) => on(c.ctl.battery), 'controls/electric/Battery-breakers[1]': (c) => on(c.ctl.battery), [`${EN}Left-pos`]: (c) => vsu(c), [`${EN}Right-pos`]: (c) => vsu(c), 'su35/sw/nav': (c) => on(c.ctl.lights), 'su35/sw/land': (c) => (c.ctl.landLight ? 2 : c.store['su35/taxi'] ? 0 : 1) }, liveRe: [[/^su35\/lamp\/(.+)$/, (c, m) => lamp(c, m[1])], ...SU27.liveRe],
  defaults: { ...SU27.defaults, 'su35/sw/arm': 1, 'su35/sw/rtrim': 0, 'su35/sw/lamp': 1, 'controls/anti-ice/pitot-heat': 1, ...Object.fromEntries(POWER.map(([n]) => [`su35/sw/${n}`, 1])), 'su35/sw/pyro1': 1, 'su35/sw/pyro2': 1, 'su35/n/mfiL_br': 1, 'su35/n/mfiR_br': 1, 'su35/n/mfiL_ct': 0.6, 'su35/n/mfiR_ct': 0.6, 'su35/n/pui_tl': 0.6, 'su35/n/pui_tr': 0.6, 'su35/n/pui_bl': 0.8, 'su35/n/pui_br': 0.7 },
  light: { gain: 2.6, soft: 0.5, floor: 0.035 }, surfaces: [[/su35_front/, 'plastic', { bump: 0.08, rough: 0.62 }], [/atlas|panel|Generic/, 'plastic', { bump: 0.1, rough: 0.64 }], [/Fabric/, 'cloth']],
  glow: { hex: 0xf4fff0, day: 0, night: 0.85 }, dimmer: (C) => 0.05 + 0.95 * (C.fg.s['controls/lighting/instruments-norm'] ?? 0.7),
  // white lamps under the lip of the hood, a flood light on each side
  lamps: [{ p: [-0.36, 1.21, 4.66], range: 0.9, hex: 0xeef4ff, dir: [0.1, -0.85, 0.5], cone: 0.1, day: 0, night: 0.075, level: (C) => C.fg.s['controls/lighting/instruments-norm'] ?? 0.7 }, { p: [0.36, 1.21, 4.66], range: 0.9, hex: 0xeef4ff, dir: [-0.1, -0.85, 0.5], cone: 0.1, day: 0, night: 0.075, level: (C) => C.fg.s['controls/lighting/instruments-norm'] ?? 0.7 }, { p: [-0.46, 1.16, 5.35], range: 1.2, hex: 0xe6efff, dir: [0.25, -0.95, 0], cone: 0.2, night: 0.07, level: (C) => C.fg.s['controls/lighting/instruments-norm'] ?? 0.7 }, { p: [0.46, 1.16, 5.35], range: 1.2, hex: 0xe6efff, dir: [-0.25, -0.95, 0], cone: 0.2, night: 0.07, level: (C) => C.fg.s['controls/lighting/instruments-norm'] ?? 0.7 }],
  hud: { obj: /\|hudglass2?$/, style: 'ru', scale: 1.15, fpm: true, env: 0.22, trim: 7.5, low: 6 }, // (field inside the posts and above the up-front panel)
  screens: {
    mfdL: { obj: /\|scr_mfiL$/, on: fed('pw_ml'), px: [1024, 768], hz: 8, rough: 0.16, env: 0.4, day: 1.3, night: 0.5, draw: (x, w, h, c, C) => mfi(x, w, h, c, C, 'L') }, mfdR: { obj: /\|scr_mfiR$/, on: fed('pw_mp'), px: [1024, 768], hz: 12, rough: 0.16, env: 0.4, day: 1.3, night: 0.5, draw: (x, w, h, c, C) => mfi(x, w, h, c, C, 'R') },
    pui: { obj: /\|scr_pui$/, on: fed('pw_pui'), px: [572, 224], hz: 4, rough: 0.2, env: 0.35, day: 1.2, night: 0.55, draw: pui }, isrp: { obj: /\|scr_isrp$/, on: fed('pw_isrp'), px: [485, 384], hz: 10, rough: 0.18, env: 0.4, day: 1.2, night: 0.45, draw: isrp }, mfpi: { obj: /\|scr_mfpi$/, on: fed('pw_mfpi'), px: [404, 504], hz: 3, rough: 0.2, env: 0.35, day: 1.2, night: 0.55, draw: mfpi },
  },
  // (parts seen from both sides throw their shadow with the back only, otherwise the consoles show a weave of their own shadow)
  paint(m, name, rig, obj) {
    if (m.side === THREE.DoubleSide) m.shadowSide = THREE.BackSide; m.userData.glowFrom = 0.42; m.userData.glowTo = 0.72;
    if (/su35_front/.test(m.name)) { if (!m.userData.led) { m.userData.led = 1; m.userData.glowFrom = 0.41; m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', LIT); }; } return m; }
    if (/gear-handle/.test(obj || '')) { m = m.clone(); m.userData = { glowFrom: 2, glowTo: 3 }; } return m; // (the white knob of the gear lever is not a lamp)
  },
  hooks: {
    ...SU27.hooks, 'controls/electric/Battery-breakers': (C) => { C.ctl.battery?.(); return false; }, 'controls/electric/Battery-breakers[1]': (C) => { C.ctl.battery?.(); return false; }, [`${EN}Left-pos`]: (C) => { C.ctl.apu?.(); return false; }, [`${EN}Right-pos`]: (C) => { C.ctl.apu?.(); return false; }, 'su35/sw/nav': (C) => { C.ctl.lights?.(); return false; }, 'su35/sw/land': (C, v) => { C.fg.s['su35/taxi'] = v === 0; if ((v === 2) !== !!C.c.ctl.landLight) C.ctl.landLight?.(); return false; }, 'su35/sw/arm': (C, v) => { C.state.masterArm = !!v; C.ctl.masterArm?.(!!v); return v; }, 'su35/sw/rtrim': (C, v) => { if (v) setTimeout(() => (C.fg.s['su35/sw/rtrim'] = 0), 500); return v; },
    'su35/n/isrp': (C, v, d) => { C.fg.s.qnh = clamp((C.fg.s.qnh || 0) + d * 0.02, -2.5, 1.5); return ((v + 1) % 2) - 1; }, 'controls/lighting/instruments-norm': (C, v) => { C.ctl.panelLights?.(v); return v; },
  },
  changed(C, p, v) { const m = /^su35\/k\/(.+)$/.exec(p); if (!m || !v) return; setTimeout(() => (C.fg.s[p] = 0), 170); press(C, m[1]); },
  nasal: SU27.nasal,
  tick(C, dt, s) {
    SU27.tick(C, dt, s); const c = C.c; c.ui = C.ui; C.hudOff = !fed('pw_ils')(c); const l = c.power ? Object.keys(FAIL).filter((k) => FAIL[k](c)) : []; c.sig = l.join(); if (c.sig !== c.old) { if (l.some((k) => !(c.old || '').includes(k))) c.ack = null; c.old = c.sig; } c.master = l.length > 0 && c.ack !== c.sig;
    for (const j of C.jobs) { if (j.day0 === undefined) { j.day0 = j.s.day; j.night0 = j.s.night; } j.s.day = C.ui.night ? j.night0 : j.day0 * (j.name === 'pui' && C.ui.puiLow ? 0.6 : 1); }
  },
  setup(C) {
    // throttles: drag forward / back; stick: its buttons
    const by = new Map(), zone = (o, k) => { const box = o.box.clone(); return { key: o.key, obj: o.obj, part: o.part, box, size: box.getSize(new THREE.Vector3()), mid: box.getCenter(new THREE.Vector3()), cmds: [], ...k }; };
    for (const o of C.rig.find(/Throttle-blocks\|(ENG\d\.THRTL|RUD1)/)) { if (!o.part || o.acts.length) continue; if (!by.has(o.part)) by.set(o.part, { ...o, box: new THREE.Box3() }); by.get(o.part).box.union(o.box); } for (const o of by.values()) C.zones.push(zone(o, { kind: 'drag', drag: (dx, dy) => C.ctl.throttle?.((-dy + dx * 0.3) / 260), label: (Q) => `Gaz kolları: ${Q.c.throttle > 0.905 ? 'art yakıcı' : `%${Math.round((Q.c.throttle / 0.9) * 100)}`}` }));
    for (const o of C.rig.find(/^Stick\|/)) { const q = STICK.find(([re]) => re.test(o.obj + '.')); if (!q || o.acts.length) continue; const z = zone(o, { kind: 'press', act: (K, d) => q[2](K, d), label: q[1] }); z.box.expandByScalar(0.003); C.zones.push(z); }
  },
  labels: {
    ...SU27.labels, [`${EN}Left-pos`]: ['VSU (yardımcı güç ünitesi)', ['AÇIK', 'ORTA', 'KAPALI'], -1], [`${EN}Right-pos`]: ['VSU (yardımcı güç ünitesi)', ['AÇIK', 'ORTA', 'KAPALI'], -1], 'su35/sw/arm': ['Ana silah şalteri (ГЛАВН)', AF], 'su35/sw/nav': ['Seyir ışıkları (АНО)', AF], 'su35/sw/land': ['Farlar', ['TAKSİ', 'KAPALI', 'İNİŞ']], 'su35/sw/rtrim': ['İstikamet trimi', ['SOL', 'ORTA', 'SAĞ'], -1], 'su35/sw/range': ['Trim hızı', ['UZAK', 'YAKIN']], 'su35/sw/probe': ['Havada ikmal borusu', ['İÇERİDE', 'DIŞARIDA']], 'su35/sw/plight': ['İkmal borusu ışığı', AF], 'su35/sw/fuelm': ['Yakıt depoları', ['İÇ', 'DIŞ']], 'su35/sw/lamp': ['Lamba parlaklığı', ['PARLAK', 'ORTA', 'LOŞ']], 'controls/anti-ice/pitot-heat': ['Pitot ısıtma (ПВД)', AF],
    ...Object.fromEntries(POWER.map(([n, t]) => [`su35/sw/${n}`, [t, AF]])), 'su35/g/pw1': ['Acil jeneratör kapağı (ГЕН АВАР)', AF], 'su35/g/pw2': ['Acil şebeke kapağı (СЕТЬ АВАР)', AF], 'su35/sw/pyro1': ['Koltuk fişekleri, kanal I', AF], 'su35/sw/pyro2': ['Koltuk fişekleri, kanal II', AF], 'su35/sw/blow': ['Havalandırma (ОБДУВ)', AF], 'su35/sw/kou': ['Kontrol sınırlayıcı denemesi', AF], 'su35/k/kou': ['Kontrol sınırlayıcı denemesi (düğme)'], ...Object.fromEntries(['ox16_96', 'ox92_96', 'ox16_34', 'ox92_34'].map((n) => [`su35/n/${n}`, ['Oksijen vanası', PCT]])),
    'su35/g/fireL': ['Sol motor yangın söndürme kapağı', AF], 'su35/g/fireR': ['Sağ motor yangın söndürme kapağı', AF], 'su35/g/fireA': ['VSU yangın söndürme kapağı', AF], 'su35/n/mfiL_br': ['Sol ekran parlaklığı', PCT], 'su35/n/mfiR_br': ['Sağ ekran parlaklığı', PCT], 'su35/n/mfiL_ct': ['Sol ekran kontrastı', PCT], 'su35/n/mfiR_ct': ['Sağ ekran kontrastı', PCT], 'su35/n/pui_tl': ['Telsiz 1 sesi', PCT], 'su35/n/pui_tr': ['Telsiz 2 sesi', PCT], 'su35/n/pui_bl': ['Küçük ekran parlaklığı', PCT], 'su35/n/pui_br': ['HUD parlaklığı', PCT], 'su35/n/isrp': ['Yedek ekran: basınç ayarı', (v, C) => `${Math.round(760 + (C.fg.s.qnh || 0) * 25.4)} mmHg`],
    'su35/k/sigL': ['Ana uyarı lambası (onayla)'], 'su35/k/egear': ['Acil iniş takımı açma'], 'su35/k/call1': ['ПУСК: atış izni lambası'], 'su35/k/call2': ['ГОТОВ: silah hazır lambası'], 'su35/k/call3': ['ВЫЗОВ: uyarı lambası'], 'su35/k/call4': ['РЕЗЕРВ: yedek'], 'su35/k/call5': ['ОТКАЗ: arıza lambası'], 'su35/k/isrp1': ['Yedek ekran: parlaklık'], 'su35/k/isrp2': ['Yedek ekran: sayfa'], 'su35/k/isrp3': ['Yedek ekran: basınç +'], 'su35/k/isrp4': ['Yedek ekran: basınç −'],
    'su35/k/sys_lamps': ['Lamba testi'], 'su35/k/sys_voice': ['Sesli bilgilendirme'], 'su35/k/sys_dump': ['Yakıt boşaltma'], 'su35/k/sys_back': ['Panel ışığı', (v, C) => PCT(C.fg.s['controls/lighting/instruments-norm'] ?? 0.7)], 'su35/k/sys_day': ['Ekranlar gece / gündüz'], 'su35/k/sys_map': ['Harita ölçeği', (v, C) => `${ranges[C.ui.L.rng]} km`],
  },
  names: [
    [/k_mfi([LR])_([tblr])(\d+)$/, (C, z) => { const m = /k_mfi([LR])_([tblr])(\d+)$/.exec(z.key), [t, v] = mfiKey(C, m), s = m[1] === 'L' ? 'Sol' : 'Sağ'; return !v ? `${s} ekran: boş tuş` : t === 'page' ? `${s} ekran ${v}: ${PAGE[v]}` : `${s} ekran ${v}: ${KEYS[v] || ''}`; }], [/k_pui_(.+)$/, (C, z) => { const k = /k_pui_(.+)$/.exec(z.key)[1]; return /^d\d/.test(k) ? `Rakam ${k[1]}` : PUI[k] || 'Panel tuşu'; }], [/k_mfpi_([lrtb])(\d)$/, (C, z) => { const m = /k_mfpi_([lrtb])(\d)$/.exec(z.key), q = mpKey(C, m[1], +m[2]), P = MP[C.ui.mfpi] || MP.menu; return q ? `Diz ekranı: ${q.go ? MP[q.go].t : P.L[m[2] - 1]}` : 'Diz ekranı: boş tuş'; }], ...SU27.names,
  ],
};

export class Su35Cockpit extends JetCockpit {
  constructor(o) { super(o, { ...PIT, cg: o.cg }); this.ui = { L: { page: 'НВГ', rng: 2 }, R: { page: 'ПИЛ', rng: 2 }, pui: { mode: 'НАВ', buf: '', ch1: 7, ch2: 12 }, mfpi: 'menu', night: false }; }
  redraw() { for (const j of this.jobs) j.last = -1e9; }
}
