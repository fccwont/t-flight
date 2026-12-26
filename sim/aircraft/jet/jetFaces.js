// Learjet 35A faces for the C172 glTF panel (modelGauges.js `overrides`): airspeed 40–400 kt with the
// Vmo barber pole, ±6000 fpm VSI, 0/8/20/40° flap indicator, N1 in the tachometer slot and the engine
// cluster as N2 / ITT / fuel flow / oil pressure / fuel quantity duals. Face units: radius 100, angles in
// degrees clockwise from 12 o'clock (faces.js conventions).
import * as F from '../faces.js';

const G = '#18a83a', Y = '#f2c40c', R = '#e1261c', W = '#f4f4f4';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------- airspeed: 0–40 kt dead band, 40–250 kt open scale, 250–400 kt compressed ----------
export const VMO = 350;
export const jetAsiAngle = (kt) => {
  kt = clamp(kt || 0, 0, 410);
  if (kt < 40) return (kt / 40) * 14;
  if (kt < 250) return 14 + (kt - 40) * (226 / 210);
  return 240 + (kt - 250) * (106 / 150);
};
export function drawJetASI(g) {
  const a = jetAsiAngle;
  F.band(g, a(95), a(153), 74, 82, W); // flap operating range (Vs0 … VFE 40°)
  F.band(g, a(110), a(VMO), 83, 90, G);
  // Vmo barber pole (red / white stripes)
  F.band(g, a(VMO), a(400), 83, 97, W);
  for (let k = VMO; k < 400; k += 6) F.band(g, a(k), a(Math.min(400, k + 3)), 83, 97, R);
  F.tick(g, a(VMO), 70, 98, 3.4, R);
  for (let k = 40; k <= 400; k += 10) {
    const major = k % 50 === 0;
    if (k < 250 || major || k % 20 === 0) F.tick(g, a(k), major ? 76 : 86, 97, major ? 2.8 : 1.5);
  }
  for (const k of [60, 100, 150, 200, 250, 300, 350, 400]) F.num(g, String(k), a(k), 60, k >= 300 ? 13 : 15);
  F.text(g, 'AIRSPEED', 0, -24, 9.5, '#e8e8e8', 'bold');
  F.text(g, 'KNOTS', 0, 20, 9, '#e8e8e8', 'bold');
  F.text(g, `VMO ${VMO}`, 0, 34, 7, '#ff8a80', 'bold');
}

// ---------- vertical speed: ±6000 fpm, expanded near zero ----------
const vsiF = (v) => (v <= 1000 ? (v / 1000) * 60 : v <= 2000 ? 60 + ((v - 1000) / 1000) * 40 : 100 + ((Math.min(v, 6000) - 2000) / 4000) * 70);
export const jetVsiAngle = (fpm) => -90 + Math.sign(fpm || 0) * vsiF(Math.abs(fpm || 0));
export function drawJetVSI(g) {
  for (const s of [1, -1]) {
    for (let v = 0; v <= 6000; v += v < 2000 ? 100 : 500) {
      const major = v % 1000 === 0;
      F.tick(g, -90 + s * vsiF(v), major ? 76 : 86, 97, major ? 2.6 : 1.4);
    }
    for (const [v, t] of [[500, '.5'], [1000, '1'], [2000, '2'], [4000, '4'], [6000, '6']]) F.num(g, t, -90 + s * vsiF(v), 62, 15);
  }
  F.num(g, '0', -90, 62, 16);
  F.text(g, 'UP', -38, -40, 8.5, '#e8e8e8', 'bold');
  F.text(g, 'DN', -38, 40, 8.5, '#e8e8e8', 'bold');
  F.text(g, 'VERTICAL SPEED', 22, -12, 7, '#e8e8e8', 'bold');
  F.text(g, '1000 FT / MIN', 22, 14, 7, '#cfcfcf', 'bold');
}

// ---------- flap position 0–40° ----------
export const jetFlapAngle = (deg) => -120 + (clamp(deg, 0, 40) / 40) * 240;
export function drawJetFlaps(g) {
  F.band(g, jetFlapAngle(0), jetFlapAngle(8), 84, 94, W);
  for (let v = 0; v <= 40; v += 4) F.tick(g, jetFlapAngle(v), v % 8 ? 88 : 78, 97, v % 8 ? 1.8 : 3);
  for (const [v, t] of [[0, 'UP'], [8, '8'], [20, '20'], [40, '40']]) F.num(g, t, jetFlapAngle(v), 60, v ? 17 : 14);
  F.text(g, 'FLAPS', 0, 36, 13, '#e8e8e8', 'bold');
  F.text(g, 'DEGREES', 0, 52, 7, '#cfcfcf');
}

// ---------- duals: [label, min, max, tick labels, arcs, value(readouts)] ----------
const at = (arr, i) => (Array.isArray(arr) ? arr[i] : arr);
export const JET_TACH = { // N1 % (tachometer slot)
  title: 'N1 %RPM', unit: 'FAN',
  a: ['1', 0, 110, { 0: '0', 50: '50', 100: '100' }, [[20, 100, G], [100, 103, Y], [103, 110, R]], (r) => at(r.n1, 0)],
  b: ['2', 0, 110, { 0: '0', 50: '50', 100: '100' }, [[20, 100, G], [100, 103, Y], [103, 110, R]], (r) => at(r.n1, 1)],
};
export const JET_DUALS = {
  fuel: {
    title: 'FUEL QTY', unit: 'LB × 1000',
    a: ['L', 0, 3, { 0: '0', 1: '1', 2: '2', 3: '3' }, [[0, 0.3, R]], (r) => (r.fuelLeft ?? 0) * 6.7 / 1000],
    b: ['R', 0, 3, { 0: '0', 1: '1', 2: '2', 3: '3' }, [[0, 0.3, R]], (r) => (r.fuelRight ?? 0) * 6.7 / 1000],
  },
  oil: {
    title: 'OIL PSI', unit: '',
    a: ['1', 0, 80, { 0: '0', 40: '40', 80: '80' }, [[0, 25, R], [25, 38, Y], [38, 46, G], [46, 50, Y]], (r) => at(r.oilPress, 0)],
    b: ['2', 0, 80, { 0: '0', 40: '40', 80: '80' }, [[0, 25, R], [25, 38, Y], [38, 46, G], [46, 50, Y]], (r) => at(r.oilPress, 1)],
  },
  egt: {
    title: 'ITT °C', unit: '× 100',
    a: ['1', 200, 1000, { 200: '2', 600: '6', 1000: '10' }, [[300, 832, G], [832, 860, Y], [860, 1000, R]], (r) => at(r.itt, 0)],
    b: ['2', 200, 1000, { 200: '2', 600: '6', 1000: '10' }, [[300, 832, G], [832, 860, Y], [860, 1000, R]], (r) => at(r.itt, 1)],
  },
  vacamp: {
    title: 'FUEL FLOW', unit: 'PPH × 100',
    a: ['1', 0, 1600, { 0: '0', 800: '8', 1600: '16' }, [], (r) => at(r.fuelFlowPph, 0)],
    b: ['2', 0, 1600, { 0: '0', 800: '8', 1600: '16' }, [], (r) => at(r.fuelFlowPph, 1)],
  },
  rect1: {
    title: '',
    a: ['N2 1', 0, 110, { 0: '0', 50: '50', 100: '100' }, [[50, 100, G], [100, 110, R]], (r) => at(r.n2, 0)],
    b: ['N2 2', 0, 110, { 0: '0', 50: '50', 100: '100' }, [[50, 100, G], [100, 110, R]], (r) => at(r.n2, 1)],
  },
  rect2: {
    title: '',
    a: ['VOLTS', 16, 32, { 16: '16', 24: '24', 32: '32' }, [[16, 24.2, R], [24.2, 30, G]], (r) => r.volts],
    b: ['FUEL T', 0, 7, { 0: '0', 7: '7' }, [[0, 0.6, R]], (r) => (r.fuelTotalLbs ?? ((r.fuelLeft ?? 0) + (r.fuelRight ?? 0)) * 6.7) / 1000],
  },
};

// ---------- attitude (ADI): jet-style ball / bank ring / fixed yellow symbol (replaces the Cessna AI with its
// ground perspective lines and "pull to cage" stalk). Ball canvas: x spans 60°, y 180° (faces.drawAIBall layout).
export function drawJetAIBall(c) {
  const w = c.width, h = c.height, g = c.getContext('2d');
  const ppd = h / 180, cx = w / 2, cy = h / 2;
  const sky = g.createLinearGradient(0, 0, 0, cy);
  sky.addColorStop(0, '#1f5fa8'); sky.addColorStop(1, '#4a9ae0');
  g.fillStyle = sky; g.fillRect(0, 0, w, cy);
  const gnd = g.createLinearGradient(0, cy, 0, h);
  gnd.addColorStop(0, '#8a5a2b'); gnd.addColorStop(1, '#4a2e12');
  g.fillStyle = gnd; g.fillRect(0, cy, w, h - cy);
  g.fillStyle = W;
  g.fillRect(0, cy - 0.35 * ppd, w, 0.7 * ppd);
  g.strokeStyle = W; g.fillStyle = W; g.lineCap = 'butt';
  g.font = `bold ${3.0 * ppd}px ${F.FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let p = 2.5; p <= 60; p += 2.5) {
    for (const s of [1, -1]) {
      const y = cy - s * p * ppd, ten = p % 10 === 0, five = p % 5 === 0;
      const half = (ten ? 6 : five ? 3.5 : 1.5) * ppd;
      g.lineWidth = Math.max(1, (ten ? 0.45 : 0.32) * ppd);
      g.beginPath(); g.moveTo(cx - half, y); g.lineTo(cx + half, y); g.stroke();
      if (ten && p <= 40) { g.fillText(String(p), cx - half - 3 * ppd, y); g.fillText(String(p), cx + half + 3 * ppd, y); }
    }
  }
}
export function drawJetAIRing(g) {
  // rotating bank ring: dark annulus, white marks at 10/20/30/45/60, sky pointer at 0
  F.band(g, 0, 360, 77, 99, '#16171a');
  for (const a of [10, 20, -10, -20]) F.tick(g, a, 88, 99, 2);
  for (const a of [30, 60, -30, -60]) F.tick(g, a, 80, 99, 3.6);
  for (const a of [45, -45]) {
    const [x, y] = F.P(90, a);
    g.fillStyle = W; g.save(); g.translate(x, y); g.rotate(a * Math.PI / 180);
    g.beginPath(); g.moveTo(0, 6); g.lineTo(-3.5, -3); g.lineTo(3.5, -3); g.closePath(); g.fill(); g.restore();
  }
  g.fillStyle = W;
  g.beginPath(); g.moveTo(0, -78); g.lineTo(-7, -95); g.lineTo(7, -95); g.closePath(); g.fill();
  g.save(); g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.arc(0, 0, 77, 0, Math.PI * 2); g.fill(); g.restore();
}
export function drawJetAIOverlay(g) {
  // fixed roll index (yellow) and the aircraft symbol: two L-shaped wing bars + centre square, black outline
  const Yl = '#ffd21a';
  g.fillStyle = Yl; g.strokeStyle = '#000'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(0, -77); g.lineTo(-6, -66); g.lineTo(6, -66); g.closePath(); g.fill(); g.stroke();
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * 58, -2.5); g.lineTo(s * 22, -2.5); g.lineTo(s * 22, 9); g.lineTo(s * 16, 9); g.lineTo(s * 16, 2.5); g.lineTo(s * 58, 2.5);
    g.closePath(); g.fill(); g.stroke();
  }
  g.fillRect(-3, -3, 6, 6); g.strokeRect(-3, -3, 6, 6);
  F.text(g, 'ADI', 0, 86, 6, '#9a9a9a', 'bold');
}

export const JET_GAUGES = {
  ai: { ball: drawJetAIBall, ring: drawJetAIRing, overlay: drawJetAIOverlay },
  asi: { draw: drawJetASI, angle: jetAsiAngle },
  vsi: { draw: drawJetVSI, angle: jetVsiAngle },
  flaps: { draw: drawJetFlaps, angle: jetFlapAngle, maxDeg: 40 },
  tach: JET_TACH,
  duals: JET_DUALS,
};
