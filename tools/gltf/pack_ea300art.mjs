// Extra 300L cabin: instrument faces and placards as one 2048 px sheet (drawn here as vectors, no photo material).
// art(file) writes the PNG and returns { cell: { name: [x, y, w, h] in px }, S }. Used by tools/gltf/pack_ea300pit.mjs.
// Scales, ranges and colour marks: Extra 300L Pilot's Operating Handbook, sections 2 and 7.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sharp = createRequire(path.join(ROOT, 'tools/gltf/x.js'))('sharp');
const S = 2048, FONT = 'Bahnschrift, Arial', W = '#f1f1ec', D = Math.PI / 180;
const G = '#2fae55', Y = '#e8c020', R = '#e2321f';

// ---- dial helpers: circle of radius 250 round (0, 0); angles in degrees clockwise from the top
const pt = (a, r) => [r * Math.sin(a * D), -r * Math.cos(a * D)].map((v) => v.toFixed(1));
const tick = (a, r0, r1, w = 4, c = W) => { const p = pt(a, r0), q = pt(a, r1); return `<path d="M${p} L${q}" stroke="${c}" stroke-width="${w}"/>`; };
const arc = (a0, a1, r, w, c) => { const p = pt(a0, r), q = pt(a1, r); return `<path d="M${p} A${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${q}" fill="none" stroke="${c}" stroke-width="${w}"/>`; };
const text = (x, y, s, size, { c = W, w = 600, sp = 0, a = 'middle', st = '' } = {}) => `<text x="${x}" y="${(y + size * 0.355).toFixed(1)}" font-family="${FONT}" font-weight="${w}" font-size="${size}" letter-spacing="${sp}" text-anchor="${a}" fill="${c}" ${st}>${s}</text>`;
const num = (a, r, s, size, o) => { const [x, y] = pt(a, r); return text(+x, +y, s, size, o); };
const face = (inner) => `<rect x="-256" y="-256" width="512" height="512" fill="#0b0b0c"/><circle r="250" fill="#101011"/>${inner}`;
const scale = (n0, n1, step, f, r0, r1, w, c) => { let s = ''; for (let v = n0; v <= n1 + 1e-6; v += step) s += tick(f(v), r0, r1, w, c); return s; };

// angle laws, shared with sim/aircraft/ea300/ea300Cockpit.js
export const LAW = {
  asi: (kt) => (kt < 40 ? kt * 0.75 : 30 + (kt - 40) * 1.364), rpm: (n) => -130 + (n / 3500) * 260, g: (g) => -12 + 16.2 * g, map: (m) => -90 + (m - 10) * 7.2, ff: (g) => 255 - g * 3.75,
  oilP: (p) => 180 + 30 + (p / 120) * 120, oilT: (t) => 180 - 30 - ((t - 100) / 160) * 120, amp: (a) => (a / 60) * 60, fuelA: (l) => -62 + (l / 51) * 124, fuelW: (l) => -62 + (l / 120) * 124,
};

const DIAL = {
  asi() {
    const f = LAW.asi, k = (v) => f(v / 1.852); let s = arc(f(60), f(158), 238, 13, G) + arc(f(158), f(220), 238, 13, Y) + tick(f(220), 198, 250, 9, R);
    s += scale(40, 260, 20, f, 200, 232, 6) + scale(50, 250, 20, f, 210, 232, 4) + scale(45, 255, 5, f, 218, 232, 2.4);
    for (let v = 40; v <= 260; v += 20) s += num(f(v), 172, v, 33);
    s += arc(k(80), k(470), 128, 2.4, W) + scale(100, 450, 50, k, 116, 128, 3.4) + scale(100, 450, 25, k, 121, 128, 2);
    for (let v = 100; v <= 450; v += 50) s += num(k(v), 96, v, 21);
    return s + text(0, -206, 'KNOTS', 21) + text(0, -58, 'KM/H', 17) + text(0, 48, 'AIRSPEED', 19);
  },
  alt() {
    let s = ''; for (let i = 0; i < 50; i++) s += tick(i * 7.2, i % 5 ? 222 : 206, 246, i % 5 ? 3 : 6.5); for (let i = 0; i < 10; i++) s += num(i * 36, 172, i, 52);
    return s + text(0, -92, 'ALT', 30) + text(-62, 58, '100 FT', 17) + text(0, 96, 'CALIBRATED', 12) + text(0, 112, 'TO 20,000 FT', 12) + `<rect x="66" y="-24" width="92" height="48" rx="4" fill="#000" stroke="#8a8a86" stroke-width="3"/>`;
  },
  oil() {
    const p = LAW.oilP, t = LAW.oilT; let s = arc(p(25), p(55), 228, 14, Y) + arc(p(55), p(95), 228, 14, G) + arc(p(95), p(115), 228, 14, Y) + tick(p(25), 206, 246, 8, R) + tick(p(115), 206, 246, 8, R);
    s += arc(t(100), t(140), 228, 14, Y) + arc(t(140), t(210), 228, 14, G) + arc(t(210), t(245), 228, 14, Y) + tick(t(245), 206, 246, 8, R);
    s += scale(0, 120, 20, p, 196, 220, 5) + scale(0, 120, 10, p, 206, 220, 3) + scale(100, 260, 40, t, 196, 220, 5) + scale(100, 260, 20, t, 206, 220, 3);
    for (let v = 0; v <= 120; v += 20) s += num(p(v), 164, v, 29); for (let v = 100; v <= 260; v += 40) s += num(t(v), 162, v, 29);
    return s + text(0, -196, 'OIL', 34) + text(-62, -106, 'PRESS', 19) + text(-62, -86, 'PSI', 17) + text(62, -106, 'TEMP', 19) + text(62, -86, '°F', 19) + `<path d="M0 -150 V178" stroke="#6b6b68" stroke-width="2"/>`;
  },
  rpm() {
    const f = LAW.rpm; let s = arc(f(700), f(2400), 236, 13, G) + arc(f(2400), f(2700), 236, 13, Y) + tick(f(2700), 196, 248, 9, R) + scale(0, 3500, 500, f, 196, 230, 6.5) + scale(0, 3500, 100, f, 214, 230, 2.8);
    for (let v = 0; v <= 35; v += 5) s += num(f(v * 100), 160, v, 40);
    return s + text(0, -78, 'RPM', 34) + text(0, -48, 'x 100', 21) + `<rect x="-62" y="86" width="124" height="38" rx="4" fill="#050505" stroke="#77776f" stroke-width="3"/>` + text(0, 105, '0 4 1 2 6', 26, { w: 500 }) + text(0, 142, 'HOURS', 14);
  },
  mpff() {
    const m = LAW.map, q = LAW.ff; let s = scale(10, 35, 5, m, 198, 238, 6.5) + scale(10, 35, 1, m, 216, 238, 2.8); for (let v = 10; v <= 35; v += 5) s += num(m(v), 164, v, 38);
    s += arc(q(5), q(30), 238, 10, G) + scale(0, 40, 10, q, 202, 232, 5.5) + scale(0, 40, 2, q, 218, 232, 2.6); for (let v = 0; v <= 40; v += 10) s += num(q(v), 170, v, 32);
    return s + text(0, -106, 'MANIFOLD', 20) + text(0, -84, 'PRESSURE', 20) + text(0, -62, 'IN HG ABS', 15) + text(0, 74, 'FUEL FLOW', 19) + text(0, 96, 'GAL / HR', 16);
  },
  g() {
    const f = LAW.g; let s = scale(-8, 12, 1, f, 206, 244, 6) + scale(-8, 12, 0.5, f, 224, 244, 3) + tick(f(10), 190, 250, 9, R) + tick(f(-8) - 1.5, 190, 250, 9, R); for (let v = -8; v <= 12; v += 2) s += num(f(v), 168, v, v < 0 || v > 8 ? 33 : 40);
    return s + text(0, -74, 'ACCELERATION', 21) + text(0, -50, 'G UNITS', 17);
  },
  amp() { const f = LAW.amp; let s = scale(-60, 60, 20, f, 168, 214, 10) + scale(-60, 60, 10, f, 188, 214, 6); for (const v of [-60, -30, 0, 30, 60]) s += num(f(v), 128, Math.abs(v), 42); return s + text(-150, 84, '−', 60) + text(150, 84, '+', 60) + text(0, 116, 'AMPERES', 34); },
  fuelA() { const f = LAW.fuelA; let s = arc(f(0), f(6), 206, 20, R) + scale(0, 50, 10, f, 164, 216, 10) + scale(0, 50, 5, f, 190, 216, 6); for (const v of [0, 10, 20, 30, 40, 50]) s += num(f(v), 128, v, 42); return s + text(0, 96, 'ACRO + CTR', 33) + text(0, 136, 'LITER', 30); },
  fuelW() { const f = LAW.fuelW; let s = arc(f(0), f(8), 206, 20, R) + scale(0, 120, 30, f, 164, 216, 10) + scale(0, 120, 10, f, 190, 216, 5); for (const v of [0, 30, 60, 90, 120]) s += num(f(v), 128, v, 42); return s + text(0, 96, 'WING TANK', 33) + text(0, 136, 'LITER', 30); },
  compass() { return `<rect x="-190" y="-92" width="380" height="184" rx="26" fill="#000" stroke="#2c2c2e" stroke-width="10"/>` + text(0, 150, 'AIRPATH', 24, { c: '#8d8d88', w: 500 }) + text(0, -146, 'N        S', 20, { c: '#8d8d88', w: 500 }); },
  edm() { return text(0, -196, 'ENGINE MONITOR', 30) + `<rect x="-196" y="-138" width="392" height="222" rx="14" fill="#040505" stroke="#2f3032" stroke-width="8"/>` + text(-110, 200, 'STEP', 30) + text(110, 200, 'LF', 30); },
  com() { return text(0, -10, 'COM', 34) + `<rect x="-150" y="-128" width="300" height="104" rx="10" fill="#040505" stroke="#2f3032" stroke-width="7"/>` + text(-52, -152, 'MDE', 22) + text(52, -152, 'STO', 22) + text(-202, 78, 'OFF', 22) + text(-122, 186, 'VOL', 24) + text(122, 186, 'MHz', 24) + text(-196, -40, 'IC', 20) + text(194, -40, 'SCN', 20); },
  key() { let s = ''; for (const [a, t, z] of [[-78, 'OFF', 44], [-40, 'R', 50], [0, 'L', 50], [40, 'BOTH', 40], [84, 'START', 38]]) { const [x, y] = pt(a, 206); s += `<g transform="translate(${x} ${y}) rotate(${a})">${text(0, 0, t, z)}</g>` + tick(a, 160, 176, 7); } return s; },
  star() { return `<circle r="250" fill="#0b0b0c"/>` + [0, 45, 90, 135].map((a) => tick(a, -210, 210, 26)).join(''); },
};

// ---- placards [w mm, h mm, px per mm, draw]; drawing units are 0.1 mm
const L = (w, h, s, { bg = '#0c0c0d', k = 0.62, c = W, line = '#8f8f8a' } = {}) => { const t = s.split('|'), z = Math.min((h * 10 * k) / t.length, 999); return `<rect width="${w * 10}" height="${h * 10}" rx="6" fill="${bg}"/>${line ? `<rect x="3" y="3" width="${w * 10 - 6}" height="${h * 10 - 6}" rx="5" fill="none" stroke="${line}" stroke-width="2"/>` : ''}` + t.map((q, i) => text(w * 5, (h * 10 * (i + 0.5)) / t.length + (t.length > 1 ? (t.length - 1 - 2 * i) * 2 : 0), q, z, { c })).join(''); };
const arrow = (x0, y0, x1, y1) => { const a = Math.atan2(y1 - y0, x1 - x0), h = 22, q = (d) => `${(x1 - h * Math.cos(a + d)).toFixed(0)} ${(y1 - h * Math.sin(a + d)).toFixed(0)}`; return `<path d="M${x0} ${y0} L${x1} ${y1} M${q(0.5)} L${x1} ${y1} L${q(-0.5)}" fill="none" stroke="${W}" stroke-width="7"/>`; };
export const SWITCH = ['MASTER', 'ALTERNATOR', 'BOOST PUMP', 'AVIONICS', 'POS / STROBE', 'SMOKE ARM'];
export const BREAK = [['startCtrl', 'STARTER', 10], ['fuelPump', 'BOOST PUMP', 10], ['main', 'MAIN BUS', 40], ['alternator', 'ALTERNATOR', 40], ['altField', 'ALT FIELD', 5], ['avionics', 'AVIONICS', 5], ['com', 'COM', 5], ['navStrobe', 'POS / STROBE', 10], ['stallWarning', 'STALL WARN', 3], ['egtCht', 'EGT / CHT', 2], ['fuelQty', 'FUEL QTY', 1], ['oilInd', 'OIL IND', 5], ['smoke', 'SMOKE', 10]];
const PLAC = {
  va: [38, 9, 8, L(38, 9, 'VA = 158 KTS (ACRO)|VA = 140 KTS (NORMAL)', { k: 0.68 })], nosmoke: [25, 5, 8, L(25, 5, 'NO SMOKING')], solo: [42, 9, 8, L(42, 9, 'SOLO FLYING FROM|REAR SEAT ONLY', { k: 0.8 })], wing: [58, 9, 8, L(58, 9, 'WING TANK MUST BE EMPTY|FOR ACROBATICS', { k: 0.8 })],
  reg: [25, 7, 8, L(25, 7, 'D-EXXT', { k: 0.78 })], lowv: [21, 5, 8, L(21, 5, 'LOW VOLTAGE', { k: 0.52 })], gset: [18, 4.4, 8, L(18, 4.4, 'PUSH TO SET', { line: null })],
  thr: [11, 82, 6, `<rect width="110" height="820" rx="8" fill="#0c0c0d"/><g transform="translate(55 410) rotate(-90)">${text(0, 0, 'THROTTLE', 56)}${text(-330, 0, 'CLOSE', 50)}${text(332, 0, 'OPEN', 50)}</g>${arrow(55, 252, 55, 172)}${arrow(55, 570, 55, 645)}`],
  prop: [32, 11, 8, `<rect width="320" height="110" rx="8" fill="#0c0c0d"/>${text(160, 32, 'PROP', 40)}${text(70, 80, 'HIGH RPM', 27)}${text(258, 80, 'LOW RPM', 27)}${arrow(100, 32, 48, 32)}${arrow(220, 32, 272, 32)}`],
  mix: [32, 11, 8, `<rect width="320" height="110" rx="8" fill="#0c0c0d"/>${text(160, 32, 'MIXTURE', 36)}${text(50, 78, 'RICH', 30)}${text(256, 78, 'LEAN', 30)}${arrow(84, 34, 40, 34)}${arrow(236, 34, 280, 34)}`],
  trim: [84, 11, 6, `<rect width="840" height="110" rx="8" fill="#0c0c0d"/>${text(120, 70, 'NOSE DOWN', 40)}${text(420, 70, 'NEUTRAL', 40)}${text(732, 70, 'NOSE UP', 40)}${text(420, 26, 'TRIM', 30)}${arrow(330, 28, 90, 28)}${arrow(510, 28, 750, 28)}<path d="M420 92 V110 M120 92 V110 M732 92 V110" stroke="${W}" stroke-width="7"/>`],
  sel: [66, 66, 6, `<rect width="660" height="660" rx="60" fill="#0c0c0d"/><rect x="8" y="8" width="644" height="644" rx="54" fill="none" stroke="#8f8f8a" stroke-width="4"/>${text(330, 58, 'WING TANK', 50)}${text(330, 106, '120 L', 40)}<g transform="translate(62 330) rotate(-90)">${text(0, 0, 'ACRO &amp; CENTER', 46)}${text(0, 46, '45.5 L', 38)}</g>${text(330, 606, 'OFF', 62, { c: '#f2604a' })}<circle cx="330" cy="330" r="150" fill="none" stroke="${W}" stroke-width="5"/>${tick(0, 0, 0)}<path d="M330 158 V200 M158 330 H200 M330 502 V460" stroke="${W}" stroke-width="12"/>`],
  canopy: [44, 9, 8, `<rect width="440" height="90" rx="8" fill="#0c0c0d"/>${text(64, 46, 'LOCK', 40)}${text(220, 46, 'CANOPY', 34)}${text(366, 46, 'UNLOCK', 38)}`], vent: [18, 9, 8, L(18, 9, 'VENT|OPEN', { k: 0.8, line: null })],
  extra: [74, 26, 6, `<rect width="740" height="260" fill="#101011"/>${text(370, 82, 'EXTRA', 128, { c: '#5d5e60', sp: 12 })}${text(370, 200, '300 L', 92, { c: '#5d5e60', sp: 8 })}`],
  slip: [62, 14, 8, `<rect width="620" height="140" fill="#d9dcc6"/><rect width="620" height="34" fill="#f3f4e8"/><rect y="112" width="620" height="28" fill="#a9ad95"/><path d="M262 0 V140 M358 0 V140" stroke="#101010" stroke-width="12"/>`],
  card: [128, 9, 8, `<rect width="1280" height="90" fill="#080808"/>${Array.from({ length: 72 }, (_, i) => `<path d="M${(i * 1280) / 72} 90 V${i % 2 ? 72 : 58}" stroke="${W}" stroke-width="${i % 6 ? 3 : 5}"/>`).join('')}${['N', 3, 6, 'E', 12, 15, 'S', 21, 24, 'W', 30, 33].map((t, i) => text((((i * 1280) / 12 + 1280) % 1280) + (i ? 0 : 0), 30, t, 50)).join('')}${text(1280, 30, 'N', 50)}`],
  poh: [30, 30, 8, L(30, 30, 'INTENTIONAL|SPINS PERMITTED|IN ACROBATIC|CATEGORY ONLY', { k: 0.42 })],
  max: [40, 14, 8, L(40, 14, 'MAX. SPEED 220 KTS|SOLO +10 / -10 G · 820 KG|2 SEATS +8 / -8 G · 870 KG', { k: 0.62 })],
};
SWITCH.forEach((t, i) => (PLAC['sw' + i] = [23.4, 6, 8, L(23.4, 6, t, { k: t.length > 10 ? 0.54 : 0.6, line: null })])); BREAK.forEach(([, t, a], i) => { PLAC['cb' + i] = [23.4, 5.4, 8, L(23.4, 5.4, t, { k: 0.56, line: null })]; PLAC['amp' + a] = [7, 7, 9, `<rect width="70" height="70" fill="#0c0c0d"/>${text(35, 35, a, a > 9 ? 42 : 52)}`]; });

export async function art(file) {
  const cell = {}, out = []; ['asi', 'alt', 'oil', 'rpm', 'mpff', 'g'].forEach((n, i) => (cell[n] = [(i % 4) * 512, i > 3 ? 512 : 0, 512, 512]));
  ['amp', 'fuelA', 'fuelW', 'compass', 'edm', 'com', 'key', 'star'].forEach((n, i) => (cell[n] = [1024 + (i % 4) * 256, 512 + (i > 3 ? 256 : 0), 256, 256]));
  for (const [n, f] of Object.entries(DIAL)) { const [x, y, w] = cell[n]; out.push(`<svg x="${x}" y="${y}" width="${w}" height="${w}" viewBox="-256 -256 512 512">${face(f())}</svg>`); }
  let x = 4, y = 1030, h = 0; for (const [n, [w, hh, k, d]] of Object.entries(PLAC).sort((a, b) => b[1][1] * b[1][2] - a[1][1] * a[1][2])) { const pw = Math.round(w * k), ph = Math.round(hh * k); if (x + pw + 4 > S) { x = 4; y += h + 6; h = 0; } cell[n] = [x, y, pw, ph]; out.push(`<svg x="${x}" y="${y}" width="${pw}" height="${ph}" viewBox="0 0 ${w * 10} ${hh * 10}" preserveAspectRatio="none">${d}</svg>`); x += pw + 6; h = Math.max(h, ph); }
  if (y + h > S) throw new Error('sheet full ' + (y + h));
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}"><rect width="${S}" height="${S}" fill="#0c0c0d"/>${out.join('')}</svg>`)).removeAlpha().png().toFile(file);
  return { cell, S, size: Object.fromEntries(Object.entries(PLAC).map(([k, v]) => [k, [v[0], v[1]]])) };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(await art(process.argv[2]));
