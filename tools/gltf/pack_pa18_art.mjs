// Artwork of pack_pa18.mjs: the source's small gauge pictures (256 px) drawn again sharply on the same layout, with the markings of a
// PA-18-150 (Vne 153 mph, 2700 rpm, O-320 oil limits); placards without a function behind them taken off the panel.
// Clock angles: 0 = up, clockwise as the pilot sees them. The tables SCALE give value -> clock angle and are written into the gauge XML too.
import path from 'node:path';

export const SCALE = {
  asi: [[0, 0], [40, 28], [60, 72], [80, 118], [100, 163], [120, 207], [140, 250], [160, 291], [180, 330]], // mph
  tach: [[0, -114.5], [3000, 114.5]], // rpm
  oilT: [[60, 212], [260, 148]], // deg F, needle hangs from the top edge
  oilP: [[0, -32], [100, 32]], // psi, needle stands on the lower edge
  amp: [[-60, -36], [60, 36]],
};
export const at = (T, v) => { let i = 0; while (i < T.length - 2 && v > T[i + 1][0]) i++; const [a, b] = [T[i], T[i + 1]]; return a[1] + ((v - a[0]) / (b[0] - a[0])) * (b[1] - a[1]); };

const R = Math.PI / 180, W = '#ece8dd', RED = '#c8241c', GRN = '#3f9a44', YEL = '#d9b32c';
const pol = (c, a, r) => [c[0] + r * Math.sin(a * R), c[1] - r * Math.cos(a * R)], f = (x) => x.toFixed(2);
const tick = (c, a, r0, r1, w, col = W) => { const p = pol(c, a, r0), q = pol(c, a, r1); return `<line x1="${f(p[0])}" y1="${f(p[1])}" x2="${f(q[0])}" y2="${f(q[1])}" stroke="${col}" stroke-width="${w}"/>`; };
const arc = (c, a, b, r, w, col) => { const p = pol(c, a, r), q = pol(c, b, r); return `<path d="M${f(p[0])} ${f(p[1])}A${r} ${r} 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${b > a ? 1 : 0} ${f(q[0])} ${f(q[1])}" fill="none" stroke="${col}" stroke-width="${w}"/>`; };
const text = (x, y, s, size, o = {}) => `<text x="${f(x)}" y="${f(y + size * 0.36)}" font-family="${o.font || 'Arial'}" font-weight="${o.w || 700}" font-size="${size}" text-anchor="${o.a || 'middle'}" fill="${o.c || W}"${o.ls ? ` letter-spacing="${o.ls}"` : ''}>${s}</text>`;
const lab = (c, a, r, s, size, o) => { const p = pol(c, a, r); return text(p[0], p[1], s, size, o); };
const C = [512, 512];

const FACE = '#0d0e11', IVORY = [238, 233, 220];
// window of the altimeter's pressure ring: part of a ring around 3 o'clock (the ring is 0.8816 of the face)
const WIN = (grow, col) => { const [r0, r1, a0, a1] = [312 - grow, 447 + grow, 79 - grow * 0.15, 101 + grow * 0.15], q = [pol(C, a0, r0), pol(C, a0, r1), pol(C, a1, r1), pol(C, a1, r0)].map((v) => v.map(f).join(' ')); return `<path d="M${q[0]}L${q[1]}A${r1} ${r1} 0 0 1 ${q[2]}L${q[3]}A${r0} ${r0} 0 0 0 ${q[0]}Z" fill="${col}"/>`; };
const dials = {
  alt() {
    let s = `<circle cx="512" cy="512" r="511" fill="${FACE}"/>`; for (let i = 0; i < 50; i++) s += i % 5 ? tick(C, i * 7.2, 505, 455, 7) : tick(C, i * 7.2, 505, 415, 13);
    for (let i = 0; i < 10; i++) s += lab(C, i === 2 ? 63.5 : i === 3 ? 116.5 : i * 36, i === 2 || i === 3 ? 372 : 345, i, i === 2 || i === 3 ? 100 : 112); s += WIN(8, '#3a3a3a'); s += `<circle cx="512" cy="512" r="232" fill="none" stroke="${W}" stroke-width="5"/>`;
    return s + text(512, 655, 'ALTITUDE', 46, { ls: 3 }) + text(512, 700, 'FEET', 34, { ls: 3 });
  },
  // ring behind the window: 0.1 inHg = 10 deg, 30.0 stands in the window at 3 o'clock
  altpress() { let s = '<rect width="1024" height="1024" fill="#0a0b0d"/>'; for (let i = -20; i < 16; i++) { const a = i * 10; s += `<g transform="rotate(${a} 512 512)"><text x="988" y="532" text-anchor="end" font-family="Arial" font-weight="700" font-size="56" fill="${W}">${(30 + i * 0.1).toFixed(1)}</text>` + [0, 2, 4, 6, 8].map((k) => `<line x1="${k ? 1002 : 994}" x2="1022" y1="512" y2="512" stroke="${W}" stroke-width="${k ? 5 : 8}" transform="rotate(${k} 512 512)"/>`).join('') + '</g>'; } return s; },
  asi() {
    const a = (v) => at(SCALE.asi, v), kt = (v) => a(v * 1.150779); let s = `<circle cx="512" cy="512" r="511" fill="${FACE}"/>`;
    s += arc(C, a(47), a(121), 484, 26, GRN) + arc(C, a(121), a(153), 484, 26, YEL) + arc(C, a(43), a(85), 456, 12, '#f2f0ea');
    for (let v = 40; v <= 180; v += 5) s += v % 20 === 0 ? tick(C, a(v), 505, 408, 12) : v % 10 === 0 ? tick(C, a(v), 505, 428, 8) : tick(C, a(v), 505, 446, 6);
    s += tick(C, a(153), 508, 400, 18, RED); for (let v = 40; v <= 180; v += 20) s += lab(C, a(v), v < 100 ? 345 : 332, v, v < 100 ? 90 : 74);
    s += `<circle cx="512" cy="512" r="252" fill="none" stroke="#8f8c84" stroke-width="3"/>`; for (let v = 40; v <= 140; v += 10) s += tick(C, kt(v), 252, v % 20 ? 238 : 228, 4, '#b9b5aa'); for (let v = 40; v <= 140; v += 20) s += lab(C, kt(v), 198, v, 42, { c: '#b9b5aa', w: 400 });
    return s + text(512, 420, 'AIR SPEED', 40, { ls: 2 }) + text(512, 610, 'MPH', 40, { ls: 3 }) + text(512, 650, 'KNOTS INNER', 23, { c: '#b9b5aa', w: 400, ls: 1 });
  },
  tach() {
    const a = (v) => at(SCALE.tach, v); let s = `<circle cx="512" cy="512" r="511" fill="${FACE}"/>` + arc(C, a(500), a(2700), 486, 24, GRN);
    for (let v = 0; v <= 3000; v += 100) s += v % 500 === 0 ? tick(C, a(v), 505, 396, 15) : tick(C, a(v), 505, 440, 8); s += tick(C, a(2700), 508, 392, 20, RED);
    for (let v = 0; v <= 3000; v += 500) s += lab(C, a(v), 308, v / 100, 112); return s + text(512, 712, 'RPM', 62, { ls: 6 }) + text(512, 776, 'HUNDREDS', 36, { ls: 4, w: 400 });
  },
  oil() {
    const K = '#1b1b1c', T = (v) => at(SCALE.oilT, v), P = (v) => at(SCALE.oilP, v), k = 1024 / 0.054, c1 = [512, (0.35091 - 0.3506) * k], c2 = [512, (0.40352 - 0.3506) * k], r = 0.0236 * k; let s = '<rect width="1024" height="1024" fill="#efeadb"/>';
    s += arc(c1, T(75), T(245), r - 12, 16, GRN); for (const v of [75, 100, 140, 180, 220, 245]) s += tick(c1, T(v), r - 44, r, 9, K); s += tick(c1, T(245), r - 52, r + 6, 16, RED);
    s += lab(c1, T(100) + 2, r - 84, '100', 50, { c: K }) + lab(c1, T(180), r - 84, '180', 50, { c: K }) + lab(c1, T(245) - 4, r - 88, '245', 50, { c: K }) + text(512, 168, 'OIL TEMP', 58, { c: K, ls: 2 }) + text(512, 226, '°F', 44, { c: K });
    s += arc(c2, P(60), P(90), r - 12, 16, GRN) + arc(c2, P(25), P(60), r - 12, 16, YEL); for (let v = 0; v <= 100; v += 20) s += tick(c2, P(v), r - 44, r, 9, K); s += tick(c2, P(25), r - 46, r + 4, 13, RED) + tick(c2, P(100), r - 52, r + 6, 16, RED);
    for (const v of [0, 40, 80]) s += lab(c2, P(v) + (v ? 0 : 3), r - 84, v, 50, { c: K }); return s + text(512, 812, 'OIL PRESS', 58, { c: K, ls: 2 }) + text(512, 870, 'PSI', 42, { c: K, ls: 2 });
  },
  amp() {
    const c = [512, 512 + ((0.3941 - 0.3764) / 0.0519) * 1024], a = (v) => at(SCALE.amp, v), r = 0.0265 * (1024 / 0.0519); let s = `<circle cx="512" cy="512" r="511" fill="${FACE}"/>`;
    for (let v = -60; v <= 60; v += 10) s += v % 30 ? tick(c, a(v), r + 8, r + 40, 9) : tick(c, a(v), r + 4, r + 66, 15); for (const v of [-60, -30, 0, 30, 60]) s += lab(c, a(v), r + 118, Math.abs(v), 72);
    return s + text(250, 560, '–', 120) + text(774, 560, '+', 110) + text(512, 610, 'AMPERES', 58, { ls: 4 });
  },
};

// from: the source's Interior folder, to: the one of the work copy
export async function drawDials(sharp, from, to) {
  const S = 1024, svg = (s) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${s}</svg>`);
  const hole = await sharp(svg(WIN(0, '#fff'))).ensureAlpha().extractChannel(3).raw().toBuffer();
  // patches: corners of the sheet outside the round face that colour the needles, [x0, y0, x1, y1, rgb]; the source has them dark red
  const put = async (file, name, size, { alpha = false, round = false, patches = [] } = {}) => {
    const org = await sharp(path.join(from, file), { limitInputPixels: false }).ensureAlpha().resize(S, S, { kernel: 'cubic' }).raw().toBuffer();
    const top = await sharp(svg(dials[name]())).ensureAlpha().raw().toBuffer(), out = Buffer.alloc(S * S * 4);
    for (let i = 0; i < S * S; i++) { const a = top[i * 4 + 3] / 255, x = (i % S) - 511.5, y = ((i / S) | 0) - 511.5, keep = round && Math.hypot(x, y) > 511 ? 0 : a; for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(top[i * 4 + k] * keep + org[i * 4 + k] * (1 - keep)); out[i * 4 + 3] = alpha ? 255 - hole[i] : 255; for (const q of patches) if (i % S >= q[0] && i % S < q[2] && y + 511.5 >= q[1] && y + 511.5 < q[3] && Math.hypot(x, y) > 511) for (let k = 0; k < 3; k++) out[i * 4 + k] = q[4][k]; }
    await sharp(out, { raw: { width: S, height: S, channels: 4 } }).resize(size, size).png().toFile(path.join(to, file)); return file;
  };
  const L = [[0, 912, 140, 1024, IVORY]]; return { alt: await put('alt/alt_pa18.png', 'alt', 1024, { alpha: true, round: true, patches: L }), altpress: await put('alt/altpress_pa18.png', 'altpress', 1024), asi: await put('asi/asi_pa18.png', 'asi', 1024, { round: true, patches: L }), tach: await put('tach/tach_pa18.png', 'tach', 768, { round: true, patches: L }), oil: await put('oil/oil_pa18.png', 'oil', 768, { round: true, patches: [[0, 912, 140, 1024, [26, 26, 28]]] }), amp: await put('bat/BatteryGauge.png', 'amp', 768, { round: true, patches: [[936, 830, 1024, 916, IVORY], [0, 880, 220, 1024, [34, 34, 36]], [850, 916, 1024, 1024, [34, 34, 36]]] }) }; // (last two: the pointer's bare pivot, which a plate covers on the source's face)
}

// ---- the panel sheet (2048 x 1024): navy to charcoal, the soft old lettering out, new lettering of the switches that are really there
const LABELS = [ // [text lines, x, y] on a picture 1600 px wide
  [['LOW', 'VOLTAGE'], 101, 331], [['ALT', 'STATIC'], 28, 403], [['CARB', 'HEAT'], 63, 621], [['PITOT', 'HEAT'], 124, 621], [['MIXTURE'], 266, 627], [['CABIN', 'HEAT'], 1571, 507], [['DEFROST'], 1562, 593], [['ON'], 1049, 551], [['OFF'], 1049, 580],
  [['MASTER'], 1088, 601], [['AVION'], 1134, 601], [['PANEL', 'LT'], 1180, 604], [['NAV', 'LT'], 1226, 604], [['BEACON'], 1273, 601], [['STROBE'], 1320, 601], [['LAND', 'LT'], 1367, 604], [['TAXI', 'LT'], 1412, 604],
  [['ALT'], 1053, 685], [['GYRO'], 1092, 685], [['PITOT'], 1131, 685], [['INSTR'], 1170, 685], [['PANEL'], 1209, 685], [['RADIO'], 1249, 685], [['NAV'], 1288, 685], [['LAND'], 1327, 685], [['BCN'], 1366, 685], [['STRB'], 1405, 685]];
const OLD = [[101, 331, 34, 17], [28, 403, 27, 17], [63, 621, 24, 17], [124, 621, 26, 17], [193, 621, 26, 17], [266, 627, 34, 11], [1571, 507, 24, 17], [1574, 591, 32, 17], [1049, 551, 16, 11], [1049, 580, 18, 11], [1250, 605, 186, 14], [1240, 689, 200, 14]];
export async function drawPanel(sharp, from, to) {
  const W = 2048, H = 1024, k = W / 1600, d = await sharp(path.join(from, 'panel/panel.png')).removeAlpha().raw().toBuffer(), n = W * H, L = new Float32Array(n); for (let j = 0; j < n; j++) L[j] = 0.3 * d[j * 3] + 0.59 * d[j * 3 + 1] + 0.11 * d[j * 3 + 2];
  const b = await sharp(Buffer.from(L.map((v) => Math.min(255, v))), { raw: { width: W, height: H, channels: 1 } }).median(31).raw().toBuffer({ resolveWithObject: true }), ch = b.info.channels, bg = (j) => b.data[j * ch]; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  for (const [x, y, w, h] of OLD) for (let q = Math.max(0, Math.floor((y - h) * k)); q < Math.min(H, (y + h) * k); q++) for (let p = Math.max(0, Math.floor((x - w) * k)); p < Math.min(W, (x + w) * k); p++) { const j = q * W + p; if (L[j] > bg(j) + 5 || Math.max(L[Math.max(0, j - 1)], L[Math.min(n - 1, j + 1)], L[Math.max(0, j - W)], L[Math.min(n - 1, j + W)]) > bg(j) + 12) L[j] = bg(j) + rnd() * 5; }
  const out = Buffer.alloc(n * 3); for (let j = 0; j < n; j++) { const v = Math.min(255, L[j] * 1.45 + 7); out[j * 3] = v; out[j * 3 + 1] = v; out[j * 3 + 2] = v * 1.02; }
  const t = LABELS.map(([l, x, y]) => l.map((s, i) => `<text x="${f(x * k)}" y="${f(y * k + (i - (l.length - 1) / 2) * 16 + 5.4)}" font-family="Arial" font-weight="700" font-size="${y > 595 && x > 1000 ? (y > 650 ? 11 : 12) : s === 'DEFROST' ? 12.5 : 15.5}" text-anchor="middle" fill="#dcd9d0" letter-spacing="${y > 595 && x > 1000 ? 0 : 0.4}">${s}</text>`).join('')).join('');
  await sharp(out, { raw: { width: W, height: H, channels: 3 } }).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${t}</svg>`) }]).png().toFile(path.join(to, 'panel/panel.png'));
}

// ---- small sheets: knobs and screws (panel_parts), ELT label without the joke text, vertical speed face without the navy cast
const disc = (cx, cy, r, c, hi) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/><circle cx="${cx}" cy="${cy}" r="${r * 0.86}" fill="none" stroke="${hi}" stroke-opacity="0.35" stroke-width="${r * 0.07}"/>`;
export async function drawSmall(sharp, from, to) {
  const svg = (w, h, s) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${s}</svg>`), up = await sharp(path.join(from, '../panel_parts.png')).ensureAlpha().resize(512, 512, { kernel: 'lanczos3' }).toBuffer();
  await sharp(up).composite([{ input: svg(512, 512, disc(81, 81, 78, '#4a0f0d', '#d9a8a0') + disc(260, 239, 82, '#1c3f8f', '#cdd8f2') + disc(94, 411, 82, '#9c1712', '#f0c0b8') + disc(263, 411, 82, '#141415', '#b9b9bb') + disc(421, 361, 76, '#c4321a', '#f3c8b8')) }]).png().toFile(path.join(to, '../panel_parts.png'));
  // ELT: text blocks of the grey-on-black and the cream area
  const e = await sharp(path.join(from, 'elt/fire-elt.png')).ensureAlpha().toBuffer(), T = (x, y, s, z, c, w = 400) => `<text x="${x}" y="${y}" font-family="Arial" font-weight="${w}" font-size="${z}" text-anchor="middle" fill="${c}">${s}</text>`;
  await sharp(e).composite([{ input: svg(512, 512, '<rect x="66" y="0" width="130" height="60" fill="#f4f0dc"/>' + T(131, 17, 'OFF - ARM - ON', 11, '#1b1b1b', 700) + T(131, 33, 'DIRECTION OF FLIGHT', 10, '#1b1b1b', 700) + '<path d="M86 44h74v-5l18 9l-18 9v-5h-74z" fill="#1b1b1b"/>' + '<rect x="68" y="62" width="126" height="50" fill="#26262a"/>' + T(131, 80, 'EMERGENCY LOCATOR', 10, '#e6e2d6', 700) + T(131, 94, 'TRANSMITTER 121.5 / 406 MHz', 8, '#e6e2d6') + T(131, 106, 'BATTERY: REPLACE BY DATE ON CASE', 6.5, '#e6e2d6') + '<rect x="64" y="115" width="132" height="140" fill="#efe6b4"/>' + T(130, 134, 'TO TURN BEACON OFF', 11, '#1b1b1b', 700) + T(130, 150, 'SET SWITCH TO OFF, THEN ARM', 8, '#1b1b1b') + T(130, 178, 'FOR AVIATION', 11, '#1b1b1b', 700) + T(130, 192, 'EMERGENCY USE ONLY', 10, '#1b1b1b', 700) + T(130, 208, 'UNLICENSED OPERATION UNLAWFUL', 7, '#1b1b1b') + T(130, 236, 'DO NOT BLOCK ANTENNA', 8, '#1b1b1b')) }]).png().toFile(path.join(to, 'elt/fire-elt.png'));
  const v = await sharp(path.join(from, 'vsi/vsi_pa18.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), d = v.data; for (let i = 0; i < d.length; i += 4) if (d[i + 2] > d[i] + 12 && d[i] < 60) { d[i] = 13; d[i + 1] = 14; d[i + 2] = 17; } for (let y = 0; y < 0.13 * v.info.height; y++) for (let x = Math.floor(0.84 * v.info.width); x < v.info.width; x++) if (Math.hypot(x / v.info.width - 0.5, y / v.info.height - 0.5) > 0.503) for (let k = 0; k < 3; k++) d[(y * v.info.width + x) * 4 + k] = IVORY[k]; await sharp(d, { raw: { width: v.info.width, height: v.info.height, channels: 4 } }).png().toFile(path.join(to, 'vsi/vsi_pa18.png'));
  // radio: no white frame on the edges of its case; switches: nuts of steel, not of copper
  await sharp(await sharp(path.join(from, 'kx165/kx165.png')).ensureAlpha().toBuffer()).composite([{ input: svg(29, 76, '<rect width="29" height="76" fill="#0e0e10"/>'), left: 483, top: 436 }]).png().toFile(path.join(to, 'kx165/kx165.png'));
  const b = await sharp(path.join(from, 'breakers-switches/breakers-switches.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), e3 = b.data; for (let i = 0; i < e3.length; i += 4) { const l = 0.3 * e3[i] + 0.59 * e3[i + 1] + 0.11 * e3[i + 2], k = (i >> 2) % b.info.width > 0.78 * b.info.width ? 0.12 : 0.6; for (let c = 0; c < 3; c++) e3[i + c] = Math.min(255, (l + (e3[i + c] - l) * k) * (k < 0.5 ? 0.9 : 1)); } await sharp(e3, { raw: { width: b.info.width, height: b.info.height, channels: 4 } }).png().toFile(path.join(to, 'breakers-switches/breakers-switches.png'));
  const t = await sharp(path.join(from, 'tc/tc.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), e4 = t.data, tw = t.info.width; for (let i = 0; i < e4.length; i += 4) if ((i >> 2) % tw < tw / 2 && e4[i + 3] < 250) { e4[i] = e4[i + 1] = 9; e4[i + 2] = 10; e4[i + 3] = 0; } await sharp(e4, { raw: { width: tw, height: t.info.height, channels: 4 } }).png().toFile(path.join(to, 'tc/tc.png'));
}

// ---- placards of the cabin (1024 x 512, 2000 px per metre): fuel selector plate, sight-gauge scales, speed limits. Returns their pixel boxes
export const PLACARDS = { fuel: [0, 0, 440, 360], gaugeL: [460, 0, 100, 240], gaugeR: [580, 0, 100, 240], speeds: [700, 0, 300, 190], blank: [700, 220, 60, 60], open: [460, 260, 186, 62], close: [460, 340, 186, 62] };
export async function drawPlacards(sharp, file, marks) { // marks: per side [[y in the box, text], ...] for E, 1/4, 1/2, 3/4, F
  const T = (x, y, s, z, o = {}) => `<text x="${x}" y="${y}" font-family="Arial" font-weight="${o.w || 700}" font-size="${z}" text-anchor="${o.a || 'middle'}" fill="${o.c || W}" letter-spacing="${o.ls || 0}">${s}</text>`, plate = ([x, y, w, h], c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`, screw = (x, y) => `<circle cx="${x}" cy="${y}" r="9" fill="#8b8c8e"/><line x1="${x - 6}" y1="${y - 4}" x2="${x + 6}" y2="${y + 4}" stroke="#3a3b3d" stroke-width="3"/>`, B = '#17181a'; let s = '';
  s += plate(PLACARDS.fuel, B) + T(220, 58, 'FUEL', 44, { ls: 8 }) + T(72, 176, 'LEFT', 32) + T(72, 206, '18 GAL', 19, { w: 400 }) + T(368, 176, 'RIGHT', 32) + T(368, 206, '18 GAL', 19, { w: 400 }) + T(220, 338, 'OFF', 36, { c: '#e0503f' }) + screw(26, 26) + screw(414, 26) + screw(26, 334) + screw(414, 334);
  for (const [n, a] of [['gaugeL', -1], ['gaugeR', 1]]) { const [x, y] = PLACARDS[n]; s += plate(PLACARDS[n], '#e9e6da'); for (const [m, t] of marks[n]) s += `<line x1="${a < 0 ? x + 100 : x}" x2="${a < 0 ? x + 70 : x + 30}" y1="${y + m}" y2="${y + m}" stroke="#141414" stroke-width="5"/>` + T(a < 0 ? x + 38 : x + 62, y + m + 9, t, 26, { c: '#141414' }); s += T(x + 50, y + 228, 'FUEL', 22, { c: '#141414' }); }
  const [x, y] = PLACARDS.speeds; s += plate(PLACARDS.speeds, B) + T(x + 150, y + 32, 'SPEED LIMITS  MPH CAS', 21); [['NEVER EXCEED', 153], ['MAX STRUCT CRUISE', 121], ['FLAPS EXTENDED', 85]].forEach(([t, v], i) => { s += T(x + 16, y + 70 + i * 30, t, 20, { a: 'start', w: 400 }) + T(x + 284, y + 70 + i * 30, v, 21, { a: 'end' }); }); s += T(x + 150, y + 172, 'NO ACROBATIC MANEUVERS APPROVED', 14, { w: 400 }) + plate(PLACARDS.blank, B);
  for (const [k, t] of [['open', 'OPEN'], ['close', 'CLOSE']]) { const [px, py, w, h] = PLACARDS[k]; s += plate(PLACARDS[k], '#e9e6da') + T(px + w / 2, py + h / 2 + 15, t, 42, { c: '#141414', ls: 3 }); }
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="512"><rect width="1024" height="512" fill="${B}"/>${s}</svg>`)).png().toFile(file);
}
