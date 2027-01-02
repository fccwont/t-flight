// Paint schemes of the military aircraft: only colours and markings the type has really worn (operators for the A400M and
// C-17, documented test / ceremony paints for the F-22, F-117 and SR-71; the B-2 only ever flew in its dark grey).
// Colours are laid over the skin material in the aircraft's own space (metres: x right, y up, z aft), so panel lines and
// dirt of the original texture stay visible; insignia, flags and titles come from one small canvas drawn here.
//   SKINS[ac]                             [{ id, name }] (first = the paint of the model)
//   paintSkin(root, ac, id, cg)           first call prepares the materials (aircraft in its rest pose, before the first
//                                         render), later calls only change uniforms. cg: the origin of root is the centre
//                                         of gravity (game, multiplayer); without: wheels at y = 0, middle of the
//                                         length at z = 0 (menu models), the frame of the schemes below
import * as THREE from 'three';


// skin materials (glb names)
const PAINT = {
  f22: /^(Tail|Body(_1|_cabin|\.001)?|Gray(_nose)?|Material\.012)$/, b2: /^B-2-airframe$/, f117: /^F117_paint$/, sr71: /^DefaultWhite/,
  a400: /^a400_.*paint/, c17: /^(airframemap|airframeblue|edge|engine)$/,
};

// fighters with whole pictures as paint (assets/skins/<ac>/<id><part>.webp, tools/gltf/jets/liveries.py): material name -> part.
// 'default' = the picture in the model
const PIC = { f15: { f15_paint: '' }, f16: { f16_paint: '', f16_parts: '', f16_logo: '_l' }, f14: { f14_side1: '_side1', f14_side2: '_side2', f14_tb1: '_tb1', f14_tb2: '_tb2' }, f18: { fuselage: '_1', 'wing-stab': '_2', rudder: '_3' }, a10: { a10_paint: '', a10_detail: '_d' }, mig29: { mig29_1: '_1', mig29_2: '_2', mig29_noz: '_2', mig29_i: '_i', 'MiG-29_1': '_1', 'MiG-29_2': '_2', 'MiG-29_2_noz': '_2', 'MiG-29_2_strut': '_2', Insignia: '_i' }, su35: { su35_paint: '' } };
const P = (id, name) => ({ id, name, mode: 0, c: [] });

// A400M: lettering, roundels and flags of the model are thin geometry in the palette material: not drawn where a scheme erases them
const MARKS = { a400: /^PaletteMaterial/ };

// ---- markings: (g, w, h) draws into its cell
const rings = (...c) => (g, w, h) => c.forEach(([col, r]) => { g.fillStyle = col; g.beginPath(); g.arc(w / 2, h / 2, (r * Math.min(w, h)) / 2, 0, 7); g.fill(); });
const text = (s, col = '#23282c', font = '600 %px "Arial Narrow", Arial, sans-serif') => (g, w, h) => {
  g.font = font.replace('%', Math.round(h * 0.86)); g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, w / 2, h * 0.54, w); };
const bands = (dir, ...c) => (g, w, h) => { let p = 0; const sum = c.reduce((q, k) => q + k[1], 0); for (const [col, k] of c) { g.fillStyle = col; const d = k / sum; dir === 'v' ? g.fillRect(p * w, 0, d * w + 1, h) : g.fillRect(0, p * h, w, d * h + 1); p += d; } };
const star = (g, x, y, R, r, n, a = -Math.PI / 2) => { g.beginPath(); for (let i = 0; i < n * 2; i++) { const q = a + (i * Math.PI) / n, l = i & 1 ? r : R; g.lineTo(x + l * Math.cos(q), y + l * Math.sin(q)); } g.closePath(); g.fill(); };
const trFlag = (g, w, h) => { g.fillStyle = '#c8102e'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.beginPath(); g.arc(w / 3, h / 2, h / 4, 0, 7); g.fill(); g.fillStyle = '#c8102e'; g.beginPath(); g.arc(w / 3 + h / 16, h / 2, h / 5, 0, 7); g.fill(); g.fillStyle = '#fff'; star(g, w / 3 + h * 0.33, h / 2, h / 8, h / 21, 5, Math.PI); };
const cross = (g, w, h) => { const s = Math.min(w, h), k = (c, b, l) => { g.fillStyle = c; g.fillRect(w / 2 - b / 2, h / 2 - l / 2, b, l); g.fillRect(w / 2 - l / 2, h / 2 - b / 2, l, b); }; k('#f2f2f0', s * 0.42, s * 0.98); k('#101214', s * 0.25, s * 0.985); };
const maple = (col) => (g, w, h) => { const s = Math.min(w, h), P = [[0, -.46], [.09, -.28], [.2, -.33], [.15, -.08], [.27, -.2], [.3, -.12], [.45, -.14], [.39, .01], [.46, .05], [.23, .22], [.26, .31], [.02, .27], [.02, .47]]; g.fillStyle = col; g.beginPath(); for (const [x, y] of P) g.lineTo(w / 2 + x * s, h / 2 + y * s); for (const [x, y] of [...P].reverse()) g.lineTo(w / 2 - x * s, h / 2 + y * s); g.closePath(); g.fill(); };
const roo = (g, w, h) => { rings(['#5d6a78', 1], ['#a9b0b4', 0.72])(g, w, h); g.save(); g.translate(w / 2, h / 2); g.scale(w / 200, h / 200); g.fillStyle = '#5d6a78'; g.beginPath(); // leaping kangaroo
  g.moveTo(-58, -20); g.quadraticCurveTo(-50, -34, -40, -32); g.lineTo(-34, -44); g.lineTo(-30, -30); g.quadraticCurveTo(-10, -30, 8, -22); g.quadraticCurveTo(34, -12, 40, 8); g.quadraticCurveTo(52, 22, 64, 14); g.quadraticCurveTo(52, 34, 32, 20); g.lineTo(18, 34); g.lineTo(-8, 44); g.lineTo(-10, 38); g.lineTo(10, 26); g.lineTo(2, 8); g.quadraticCurveTo(-16, 4, -26, -8); g.lineTo(-36, 6); g.lineTo(-42, 2); g.lineTo(-36, -14); g.closePath(); g.fill(); g.restore(); };
const usBar = (g, w, h) => { const c = '#4d565d', R = h * 0.5, x = w / 2, y = h / 2; g.fillStyle = c; g.beginPath(); g.arc(x, y, R * 0.98, 0, 7); g.fill(); g.strokeStyle = c; g.lineWidth = h * 0.06; g.strokeRect(w * 0.03, y - h * 0.2, w * 0.94, h * 0.4); g.fillRect(w * 0.03, y - h * 0.035, w * 0.94, h * 0.07); g.globalCompositeOperation = 'destination-out'; star(g, x, y, R * 0.92, R * 0.35, 5); g.globalCompositeOperation = 'source-over'; };
const nasa = (g, w, h) => { g.fillStyle = '#e9e9e6'; g.fillRect(0, 0, w, h); g.font = `700 ${Math.round(h * 0.8)}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#b5331f'; g.fillText('NASA', w / 2, h * 0.55, w * 0.8); };
const usFlag = (g, w, h) => { const n = 13; for (let i = 0; i < n; i++) { g.fillStyle = i & 1 ? '#e6e6e2' : '#a01828'; g.fillRect((i * w) / n, 0, w / n + 1, h); } // stripes run fore and aft, stars at the nose
  g.fillStyle = '#1c2f5c'; g.fillRect(0, 0, w, h * 0.42); g.fillStyle = '#eeeeea'; for (let r = 0; r < 7; r++) for (let c = 0; c < (r & 1 ? 8 : 9); c++) star(g, ((c + (r & 1 ? 1 : 0.5)) * w) / 9, h * 0.03 + ((r + 0.5) * h * 0.39) / 7, w * 0.026, w * 0.0105, 5); };
const RAF = rings(['#3f4f7c', 1], ['#a5444f', 0.45]), RAFF = bands('v', ['#a5444f', 1], ['#3f4f7c', 1]), TRR = rings(['#c8102e', 1], ['#f4f4f2', 0.72], ['#c8102e', 0.36]), FRR = rings(['#c4202f', 1], ['#f2f2f0', 0.68], ['#1f3f8f', 0.36]);
const ESR = rings(['#b8152a', 1], ['#f3c21b', 0.68], ['#b8152a', 0.36]), BER = rings(['#c8102e', 1], ['#f5d130', 0.68], ['#131313', 0.36]), INR = rings(['#e8862c', 1], ['#f2f2f0', 0.68], ['#1c7a3c', 0.36]);
const AER = rings(['#15803d', 1], ['#f2f2f0', 0.7], ['#1a1a1a', 0.42]), KWR = rings(['#1a7a3e', 1], ['#f2f2f0', 0.68], ['#c4162a', 0.4]);
const MYR = (g, w, h) => { rings(['#1f3f8f', 1])(g, w, h); g.fillStyle = '#f5c91c'; star(g, w / 2, h / 2, w * 0.42, w * 0.19, 14); };

// ---- schemes. d: markings [draw, 'side' | 'top' | 'belly', [centre along z (side) or x, centre y (side) or z], [width, height] in m, options]
//      options: only: -1 left / 1 right, both: also mirrored across the centre line, x: [min, max] |x|, px: canvas cell size
const S = (id, name, c, o = {}) => ({ id, name, mode: o.mode || 6, c, ...o });
const DEF = (name) => ({ id: 'default', name, mode: 0, c: [] });
const A4 = '#7f888e', C7 = '#878f94';
// (the glbs carry RAF / generic markings of their own: ER = areas where only the plain paint tone is kept, same places)
const ER = (view, c, s, o) => [null, view, c, s, o];
const ER4 = [ER('side', [-15.8, 4.95], [5, 1.1]), ER('side', [-19.5, 3.7], [1.3, 0.9]), ER('side', [-15.7, 2.98], [1.2, 0.9]), ER('side', [4.75, 4.35], [4, 1.5]), ER('side', [14.05, 10.3], [1.6, 1.4]), ER('top', [18.2, -2.7], [2.6, 2.6], { both: 1 })];
const ER7 = [ER('side', [-19.3, 5.2], [4.6, 1.2]), ER('side', [10.85, 5.4], [2.1, 2.1]), ER('top', [22.1, 0.5], [2.4, 2.4], { both: 1 })];
const title = (s, z, y, w, h) => [text(s), 'side', [z + (s.length * w) / 2, y], [s.length * w, h], { px: [Math.min(1000, s.length * 32), 64] }];
const a400 = (id, name, tt, rnd, tail) => S(id, name, [A4], { keep: 0.8, d: [...ER4, title(tt, -17.8, 4.95, 0.27, 0.56),
  [rnd, 'side', [3.95, 4.35], [1, 1], { px: [128, 128] }], [rnd, 'top', [18.2, -2.7], [1.4, 1.4], { px: [128, 128], both: 1 }], ...(tail ? [tail] : [])] });
const c17 = (id, name, tt, rnd, tail, o = {}) => S(id, name, [o.c || C7], { keep: 0.8, d: [...ER7, ...(o.d || [title(tt, -21.6, 5.15, 0.31, 0.6)]),
  [rnd, 'side', [10.85, 5.4], [1.3, 1.3], { px: [128, 128] }], [rnd, 'top', [22.2, 0.45], [1.5, 1.5], { px: [128, 128], both: 1 }], ...(tail ? [tail] : [])] });
const uaeF = (g, w, h) => { bands('h', ['#5b6660', 1], ['#a9b0b4', 1], ['#23282c', 1])(g, w, h); g.fillStyle = '#6b5a5c'; g.fillRect(0, 0, w * 0.27, h); }; // (toned down, as on the aircraft)
const kwF = (g, w, h) => { bands('h', ['#1a7a3e', 1], ['#f2f2f0', 1], ['#c4162a', 1])(g, w, h); g.fillStyle = '#111'; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.25, h / 3); g.lineTo(w * 0.25, (h * 2) / 3); g.lineTo(0, h); g.fill(); };
const FIN4 = [14.3, 10.4], FIN7 = [17.6, 11.6];
export const SKINS = {
  f22: [DEF('ABD Hava Kuvvetleri'), S('ayna', 'Ayna kaplama denemesi (04-4065, 2021)', ['#9ea2a1'], { metal: 1, rough: 0.2, keep: 0.6 })],
  b2: [DEF('ABD Hava Kuvvetleri')],
  f15: [DEF('36. Av Üssü, Bitburg (80-0007)'), P('is', '57. Filo, Keflavik, iki tonlu (80-0050)'), P('agr', '65. Saldırgan Filosu, çöl deseni (78-0538)'), P('ff', '1. Av Üssü, Langley (83-0026)'), P('cr', '32. Filo, Soesterberg (77-0157)'), P('ln', '48. Av Üssü, Lakenheath (84-0044)'),
    P('sp', '52. Av Üssü, Spangdahlem (84-0044)'), P('ak', '3. Üs, Elmendorf (83-0023)'), P('zz', '18. Üs, Kadena (85-0095)'), P('mo', '366. Üs, Mountain Home (86-0157)'), P('hh', '154. Üs, Hawaii Ulusal Muhafızları (83-0140)'), P('ma', '102. Üs, Massachusetts (83-0018)'), P('ca', '144. Üs, Kaliforniya (84-0014)'),
    P('sl', '131. Üs, St. Louis (80-0033)'), P('ty', '325. Üs, Tyndall (81-0048)'), P('ot', '53. Üs, Eglin deneme (84-0012)'), P('wa', '57. Üs, Nellis (83-0014)'), P('nasa', 'NASA 835, HIDEC araştırma uçağı')],
  f16: [DEF('191. Filo, 9. Ana Jet Üssü, Balıkesir (94-0083)'), P('solo', 'SoloTürk gösteri uçağı, 132. Filo, Konya (88-0032)'), P('ozgur', '132. Filo, Konya: "Özgür" dijital desen (87-0019)'), P('kaplan', '192. Filo "Kaplan", Balıkesir: Tiger Meet 2014 (94-0090)'), P('f181', '181. Filo "Pars", Diyarbakır (07-1005)'), P('f161', '161. Filo "Yarasa", Bandırma (07-1014)'),
    P('zeus', 'Yunanistan, 340. Mira: "Zeus" gösteri uçağı (523)'), P('m335', 'Yunanistan, 335. Mira: Tiger Meet 2021 (019)'), P('m347', 'Yunanistan, 347. Mira (075)'),
    P('tb', 'Thunderbirds, 1 numara (93-0553)'), P('venom', 'Viper gösteri takımı "Venom", Shaw (94-0047)'), P('yf', 'Viper gösteri takımı 2024: F-16 50 yaşında, YF-16 boyası (91-0395)'),
    P('ghost', '64. Saldırgan Filosu, Nellis: "Ghost" (84-1220)'), P('flanker', '64. Saldırgan Filosu, Nellis: "Flanker" (86-0271)'), P('arctic', '18. Saldırgan Filosu, Eielson: "Arctic Splinter" (86-0314)'), P('wraith', '64. Saldırgan Filosu, Nellis: "Wraith" (89-2048)'),
    P('pl', 'Polonya, 6. Filo, Poznań: Tiger Meet 2020 (4058)'), P('lion', 'Hollanda: "Orange Lion" gösteri boyası (J-015)'), P('dream', 'Belçika: "Dream Viper" gösteri boyası (FA-87)'), P('dark', 'Belçika: "Dark Falcon" gösteri boyası (FA-101)')],
  f14: [DEF('VF-103 Jolly Rogers (AA 103)'), P('santa', 'VF-103 Jolly Rogers, Noel boyası (161435)'), P('vf102', 'VF-102 Diamondbacks (161442)'), P('vf101', 'VF-101 Grim Reapers (163414)'), P('vf2', 'VF-2 Bounty Hunters (163894)'), P('vf11', 'VF-11 Red Rippers, USS John F. Kennedy (162912)'), P('vf32', 'VF-32 Swordsmen, USS Harry S. Truman (162691)'), P('vf211', 'VF-211 Fighting Checkmates (161599)'), P('nsawc', 'NSAWC, saldırgan boyası (161869)'), P('nasa', 'NASA 834, deneme uçağı')],
  f18: [DEF('Blue Angels, 5 numara (161959)'), P('n1', 'Blue Angels, 1 numara (lider)'), P('n2', 'Blue Angels, 2 numara (sağ kanat)'), P('n3', 'Blue Angels, 3 numara (sol kanat)'), P('n4', 'Blue Angels, 4 numara (arka)'), P('n6', 'Blue Angels, 6 numara (solo)')], // (tools/gltf/jets/f18_numbers.mjs)
  a10: [DEF('74. Filo "Flying Tigers", Moody (FT)'), P('mi', '107. Filo "Red Devils", Selfridge: 100. yıl (MI)'), P('el', '76. Filo, England AFB: Lizard deseni (EL 76)'), P('wr', '510. Filo, RAF Bentwaters: Lizard deseni (WR 962)')],
  mig29: [DEF('Sovyet Hava Kuvvetleri, Farnborough 1988 (mavi 10)'), P('de10', 'JG 73 "Steinhoff", Laage: ABD veda turu 2003 (29+10)'), P('de20', 'JG 73 "Steinhoff", Laage: siyah kırmızı altın, 2001 (29+20)'), P('pl', '1. Taktik Filo, Mińsk Mazowiecki: Ferić anısına (111)'), P('sk', 'Slovak Hava Kuvvetleri, Sliač: dijital desen (0921)')],
  su35: [DEF('Rus Hava-Uzay Kuvvetleri, kırmızı 02 (RF-90720)'), P('r08', 'Rus Hava-Uzay Kuvvetleri, kırmızı 08 (RF-93648)'), P('r29', 'Rus Hava-Uzay Kuvvetleri, açık mavi, kırmızı 29 (RF-95475)'), P('p901', 'Suhoy prototipi 901, sarı-kahverengi-yeşil'), P('p902', 'Suhoy prototipi 902, gri tonlar'), P('plaaf', 'Çin Hava Kuvvetleri (61272)')],
  f117: [DEF('Siyah (hizmet boyası)'),
    S('pastel', 'Pastel kamuflaj (780, ilk uçuş 1981)', ['#b9a37e', '#8f9a7c', '#94805f'], { mode: 1, scale: 0.42, soft: 1, rough: 0.6 }),
    S('gri', 'Açık gri (780, 1981 sonrası)', ['#a3a9ac'], { soft: 1, rough: 0.55 }),
    S('bayrak', 'Bayraklı alt yüzey (782)', ['#17191b'], { rough: 0.5, d: [[usFlag, 'belly', [0, 1.2], [13.2, 17.6], { px: [512, 640], x: [1.2, 2.35] }]] }),
    S('ejder', 'Gray Dragon (835, 2003)', ['#6c7478'], { under: '#7f878b', soft: 1, rough: 0.55 }),
    S('beyaz', 'Mat beyaz deneme (2000)', ['#d4d5d2'], { soft: 1, rough: 0.7 })],
  sr71: [DEF('ABD Hava Kuvvetleri'),
    S('nasa', 'NASA Dryden (844)', ['#1a1c1e'], { keep: 0.75, rough: 0.5, d: [[nasa, 'side', [11.9, 4.75], [3.6, 0.62], { px: [512, 96], x: [2.4, 6] }], [text('844', '#e4e4e0'), 'side', [11.6, 4.1], [0.9, 0.42], { px: [128, 64], x: [2.4, 6] }]] })],
  a400: [DEF('Kraliyet Hava Kuvvetleri (İngiltere, ZM403)'),
    a400('thk', 'Türk Hava Kuvvetleri', 'TÜRK HAVA KUVVETLERİ', TRR, [trFlag, 'side', FIN4, [2.1, 1.4], { px: [192, 128] }]),
    a400('lw', 'Luftwaffe (Almanya)', 'LUFTWAFFE', cross, [bands('h', ['#121212', 1], ['#c01522', 1], ['#e9b718', 1]), 'side', FIN4, [1.3, 0.8], { px: [96, 64] }]),
    a400('faf', 'Fransa Hava Kuvvetleri', "ARMÉE DE L'AIR", FRR, [bands('v', ['#1f3f8f', 1], ['#f2f2f0', 1], ['#c4202f', 1]), 'side', FIN4, [1.2, 0.8], { px: [96, 64] }]),
    a400('esp', 'İspanya Hava Kuvvetleri', 'EJÉRCITO DEL AIRE', ESR, null),
    a400('bel', 'Belçika Hava Kuvvetleri', 'BELGIAN AIR FORCE', BER, [bands('v', ['#131313', 1], ['#f5d130', 1], ['#c8102e', 1]), 'side', FIN4, [1.2, 0.8], { px: [96, 64] }]),
    a400('mas', 'Malezya Hava Kuvvetleri', 'TUDM', MYR, null)],
  c17: [ // (the model's own blue is no air force's: the default is the USAF grey)
    c17('default', 'ABD Hava Kuvvetleri', 'U.S. AIR FORCE', (g, w, h) => usBar(g, w, h)),
    c17('raf', 'Kraliyet Hava Kuvvetleri (İngiltere)', 'ROYAL AIR FORCE', RAF, [RAFF, 'side', FIN7, [1.2, 0.9], { px: [96, 64] }]),
    c17('raaf', 'Avustralya Hava Kuvvetleri', 'ROYAL AUSTRALIAN AIR FORCE', roo),
    c17('rcaf', 'Kanada Hava Kuvvetleri', 'ROYAL CANADIAN AIR FORCE', (g, w, h) => { rings(['#59646e', 1], ['#a4abaf', 0.76])(g, w, h); maple('#59646e')(g, w, h); }, [(g, w, h) => { g.fillStyle = '#4b555e'; g.fillRect(0, 0, w * 0.25, h); g.fillRect(w * 0.75, 0, w * 0.25, h); maple('#4b555e')(g, w, h); }, 'side', FIN7, [1.6, 0.9], { px: [128, 72] }],
      { d: [[text('Canada', '#2b3238', '500 %px "Times New Roman", serif'), 'side', [-19.2, 5.2], [4.4, 1.15], { px: [384, 100] }]] }),
    c17('iaf', 'Hindistan Hava Kuvvetleri', 'INDIAN AIR FORCE', INR, [bands('v', ['#e8862c', 1], ['#f2f2f0', 1], ['#1c7a3c', 1]), 'side', FIN7, [1.4, 0.9], { px: [96, 64] }]),
    c17('uae', 'Birleşik Arap Emirlikleri', 'UAE AIR FORCE', AER, [uaeF, 'side', FIN7, [1.5, 0.8], { px: [128, 68] }]),
    c17('kaf', 'Kuveyt Hava Kuvvetleri', 'KUWAIT AIR FORCE', KWR, [kwF, 'side', [18.2, 12.6], [2, 1], { px: [160, 80] }], { c: '#dfe0de', d: [title('KUWAIT AIR FORCE', -21.6, 5.15, 0.31, 0.6), [bands('h', ['#a8232c', 1]), 'side', [-4, 4.25], [34, 0.1], { px: [256, 8] }]] })],
};

const VARY = 'varying vec3 vSkP; varying vec3 vSkN;\n';
const PARS = VARY + /* glsl */ `
uniform int uSkM; uniform vec3 uSkC[4]; uniform vec4 uSkQ; uniform float uSkL, uSkY, uSkS; // Q: scale, keep, metal, rough
uniform sampler2D uSkT; uniform int uSkK; uniform vec4 uSkA[12], uSkB[12], uSkD[12]; // markings: A centre + size, B atlas cell, D view, side, |x| range
float skH(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float skN(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(skH(i), skH(i + vec3(1,0,0)), f.x), mix(skH(i + vec3(0,1,0)), skH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(skH(i + vec3(0,0,1)), skH(i + vec3(1,0,1)), f.x), mix(skH(i + vec3(0,1,1)), skH(i + vec3(1,1,1)), f.x), f.y), f.z); }
float skF(vec3 p) { return skN(p) * 0.62 + skN(p * 2.1 + 7.3) * 0.26 + skN(p * 4.7 + 3.1) * 0.12; }
vec3 skTri(float a, float b, float w) { vec3 c = mix(uSkC[0], uSkC[1], smoothstep(0.52 - w, 0.52 + w, a)); return mix(c, uSkC[2], smoothstep(0.6 - w, 0.6 + w, b)); }
`;
const PAINTGL = /* glsl */ `
float skOn = 0.0;
if (uSkM > 0 && gl_FrontFacing && vSkP.y > uSkY) {
  skOn = 1.0;
  vec3 p = vSkP, n = normalize(vSkN), q = p * uSkQ.x, c = uSkC[0];
  float fw = clamp(length(fwidth(q)) * 0.7, 0.004, 0.2);
  if (uSkM == 1) c = skTri(skF(q + 11.0), skF(q * 0.9 + 41.0), 0.008 + fw * 0.4);
  else c = mix(c, uSkC[3], smoothstep(-0.25, -0.42, n.y));
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float flat_ = lum;
  #ifdef USE_MAP
  flat_ = dot(textureLod(map, vMapUv, 6.0).rgb * diffuse, vec3(0.2126, 0.7152, 0.0722)); // paint tone without the lines and markings
  #endif
  float tone = mix(1.0, clamp(mix(lum, flat_, uSkS) / uSkL, 0.25, 1.5), uSkQ.y), tone0 = mix(1.0, clamp(flat_ / uSkL, 0.25, 1.5), uSkQ.y);
  for (int i = 0; i < 12; i++) {
    if (i >= uSkK) break;
    vec4 A = uSkA[i], B = uSkB[i], D = uSkD[i]; float ax = abs(p.x), sd = p.x < 0.0 ? -1.0 : 1.0; vec2 e;
    if (D.x < 0.5) { if (abs(n.y) > 0.75 || ax < D.z || ax > D.w || n.x * sd < 0.2) continue; e = vec2((p.z - A.x) * (n.x < 0.0 ? 1.0 : -1.0), A.y - p.y); }
    else { if (D.x < 1.5 ? n.y < 0.5 : (n.y > -0.3 || p.y < D.z || p.y > D.w)) continue; e = vec2((D.y > 0.5 ? ax - A.x : p.x - A.x), p.z - A.y); if (D.x > 1.5) e.x = -e.x; }
    e = e / A.zw + 0.5;
    if (e.x < 0.0 || e.y < 0.0 || e.x > 1.0 || e.y > 1.0) continue;
    if (B.z == 0.0) { tone = tone0; continue; }
    vec4 k = textureLod(uSkT, B.xy + e * B.zw, clamp(log2(max(length(fwidth(p)) / A.w * B.w * 1024.0, 1.0)), 0.0, 3.0)); c = mix(c, k.rgb, k.a);
  }
  diffuseColor.rgb = c * tone;
}
`;

const HIDEGL = /* glsl */ `
if (uSkM > 0) for (int i = 0; i < 12; i++) {
  if (i >= uSkK) break;
  if (uSkB[i].z != 0.0) continue;
  vec4 A = uSkA[i]; vec3 p = vSkP; float s = uSkD[i].x;
  if (s < 0.5 ? (all(lessThan(abs(vec2(p.z, p.y) - A.xy), A.zw * 0.5)) && abs(p.x) < 3.4) : (p.y > 4.0 && all(lessThan(abs(vec2(abs(p.x), p.z) - A.xy), A.zw * 0.5)))) discard;
}
`;

// mean linear luminance of a material's base colour (texture x colour)
function meanLum(m) {
  let l = 1;
  const im = m.map?.image;
  if (im) try {
    const g = new OffscreenCanvas(24, 24).getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data, v = [];
    for (let i = 0; i < d.length; i += 4) v.push(0.2126 * (d[i] / 255) ** 2.2 + 0.7152 * (d[i + 1] / 255) ** 2.2 + 0.0722 * (d[i + 2] / 255) ** 2.2);
    v.sort((a, b) => a - b); l = v[Math.floor(v.length * 0.6)]; // (the median side: the atlas background is often black)
  } catch (e) { /* unreadable image */ }
  return Math.max(0.004, l * (0.2126 * m.color.r + 0.7152 * m.color.g + 0.0722 * m.color.b));
}

// the markings of a scheme on one 1024 px canvas (rows of cells)
function atlas(u, list = []) {
  const N = 1024, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'); let x = 0, y = 0, row = 0;
  u.uSkK.value = list.length;
  list.forEach(([draw, view, [a, b], [w, h], o = {}], i) => {
    const [pw, ph] = draw ? o.px || [128, 128] : [0, 0]; if (x + pw > N) { x = 0; y += row + 8; row = 0; }
    if (draw) { g.save(); g.beginPath(); g.rect(x, y, pw, ph); g.clip(); g.translate(x, y); draw(g, pw, ph); g.restore(); }
    u.uSkA.value[i].set(a, b, w, h); u.uSkB.value[i].set(x / N, y / N, pw / N, ph / N); u.uSkD.value[i].set(view === 'side' ? 0 : view === 'top' ? 1 : 2, o.both ? 1 : 0, o.x?.[0] ?? 0, o.x?.[1] ?? 99);
    if (draw) x += pw + 8; row = Math.max(row, ph);
  });
  u.uSkT.value?.dispose();
  const t = (u.uSkT.value = new THREE.CanvasTexture(cv)); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter;
}

// centre of gravity -> frame of the schemes (difference of assets/ui/show and assets/ui/fly)
const CG = { a400: [3.749, -5.4], c17: [4.195, -6.184], sr71: [2.129, 4.967], f117: [2.024, 0.488] };

function prepare(root, ac, cg) {
  const [cy, cz] = (cg && CG[ac]) || [0, 0];
  const V4 = () => ({ value: Array.from({ length: 12 }, () => new THREE.Vector4()) });
  const uni = { uSkM: { value: 0 }, uSkS: { value: 0 }, uSkY: { value: ac === 'f117' ? 1.15 : -99 }, // (F-117: the wheels share the skin material)
    uSkC: { value: [0, 1, 2, 3].map(() => new THREE.Color()) }, uSkQ: { value: new THREE.Vector4(1, 0.7, 0, 0.5) }, uSkT: { value: null }, uSkK: { value: 0 }, uSkA: V4(), uSkB: V4(), uSkD: V4() };
  const seen = new Set(), done = new Set(), inv = new THREE.Matrix4(), M = new THREE.Matrix4(), N = new THREE.Matrix3(), v = new THREE.Vector3();
  root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material) || o.material.transparent || !(PAINT[ac]?.test(o.material.name || '') || MARKS[ac]?.test(o.material.name || ''))) return;
    let g = o.geometry;
    if (!g.attributes.normal) return;
    if (seen.has(g)) g = o.geometry = g.clone(); // the same part on both sides: its own positions
    seen.add(g);
    M.multiplyMatrices(inv, o.matrixWorld); N.getNormalMatrix(M);
    const P = g.attributes.position, Q = g.attributes.normal, a = new Float32Array(P.count * 3), b = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(M); v.y += cy; v.z += cz; v.toArray(a, i * 3); v.fromBufferAttribute(Q, i).applyMatrix3(N).normalize().toArray(b, i * 3); }
    g.setAttribute('aSkP', new THREE.BufferAttribute(a, 3)); g.setAttribute('aSkN', new THREE.BufferAttribute(b, 3));
    const m = o.material;
    if (done.has(m)) return;
    done.add(m);
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey, lum = { value: meanLum(m) };
    const marks = MARKS[ac]?.test(m.name);
    m.onBeforeCompile = function (sh, r) {
      prev?.call(this, sh, r);
      Object.assign(sh.uniforms, uni, { uSkL: lum });
      sh.vertexShader = 'attribute vec3 aSkP; attribute vec3 aSkN;\n' + VARY + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkP = aSkP; vSkN = aSkN;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS).replace('#include <color_fragment>', '#include <color_fragment>\n' + (marks ? HIDEGL : PAINTGL))
        .replace(marks ? '#include <none>' : '#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (skOn > 0.5) { metalnessFactor = uSkQ.z; roughnessFactor = uSkQ.w; }');
    };
    const k0 = key.call(m) + (marks ? '|skinmarks' : '|skin'); m.customProgramCacheKey = () => k0;
    m.needsUpdate = true;
  });
  return uni;
}

const pics = new Map(), pic = (url) => pics.get(url) || pics.set(url, new THREE.TextureLoader().loadAsync(url).then((t) => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; })).get(url);
// root.userData.skinReady: promise of the pictures (menu preview)
function pictures(root, ac, s) {
  if ((root.userData.skinId || 'default') === s.id) return; root.userData.skinId = s.id; const L = [], seen = new Set();
  root.traverse((o) => { for (const m of [].concat(o.material || [])) {
    const f = PIC[ac][m.name]; if (f === undefined || !m.map || seen.has(m)) continue; seen.add(m); m.userData.mapDefault ||= m.map; if (s.id === 'default') { m.map = m.userData.mapDefault; continue; }
    L.push(pic(new URL(`../../assets/skins/${ac}/${s.id}${f}.webp`, import.meta.url).href).then((t) => { if (root.userData.skinId === s.id) m.map = t; }, (e) => console.warn('paint scheme', ac, s.id, e)));
  } });
  root.userData.skinReady = Promise.all(L).then(() => { if (root.userData.skinId === s.id) root.userData.onSkin?.(); }); // (jetLook.js: relief of the new pictures)
}

export function paintSkin(root, ac, id = 'default', cg = false) {
  const list = SKINS[ac] || [], s = list.find((q) => q.id === id) || list[0];
  if (!s) return { id: 'default', name: '' }; if (PIC[ac]) { pictures(root, ac, s); return s; }
  if (list.length < 2) return s;
  const u = (root.userData.skin ||= prepare(root, ac, cg));
  if (root.userData.skinId !== s.id) atlas(u, s.d);
  root.userData.skinId = s.id; u.uSkM.value = s.mode;
  if (s.mode) {
    s.c.forEach((c, i) => u.uSkC.value[i].set(c)); u.uSkC.value[3].set(s.under || s.c[0]);
    u.uSkS.value = s.soft || 0; u.uSkQ.value.set(s.scale || 1, s.keep ?? 0.7, s.metal || 0, s.rough ?? 0.5);
  }
  return s;
}
