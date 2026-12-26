// Canvas drawing for the steam-gauge faces, cards, overlays and 7-segment displays.
// Face coordinates: centre (0,0), radius 100, y down. Angles in degrees clockwise from 12 o'clock.
const DEG = Math.PI / 180;
export const FONT = 'Arial, Helvetica, sans-serif';
export const NARROW = '"Arial Narrow", Arial, Helvetica, sans-serif';

export function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
// Square face canvas in ±100 units
export function face(size, draw, { clear = false } = {}) {
  const c = canvas(size);
  const g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  g.scale(size / 200, size / 200);
  if (!clear) {
    const grd = g.createRadialGradient(0, 0, 20, 0, 0, 100);
    grd.addColorStop(0, '#141516');
    grd.addColorStop(1, '#0a0a0b');
    g.fillStyle = grd;
    g.fillRect(-100, -100, 200, 200);
  }
  draw(g);
  return c;
}
export const P = (r, a) => [r * Math.sin(a * DEG), -r * Math.cos(a * DEG)];
export function tick(g, a, r0, r1, w, col = '#f2f2f2') {
  const [x0, y0] = P(r0, a), [x1, y1] = P(r1, a);
  g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'butt';
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
}
export function num(g, text, a, r, size, col = '#f2f2f2', { font = FONT, weight = 'bold', rotate = false } = {}) {
  const [x, y] = P(r, a);
  g.save();
  g.translate(x, y);
  if (rotate) g.rotate(a * DEG);
  g.fillStyle = col;
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 0, 0);
  g.restore();
}
export function text(g, str, x, y, size, col = '#e8e8e8', weight = 'normal', font = FONT, align = 'center') {
  g.fillStyle = col;
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = align; g.textBaseline = 'middle';
  g.fillText(str, x, y);
}
export function band(g, a0, a1, r0, r1, col) {
  g.fillStyle = col;
  g.beginPath();
  g.arc(0, 0, r1, (a0 - 90) * DEG, (a1 - 90) * DEG);
  g.arc(0, 0, r0, (a1 - 90) * DEG, (a0 - 90) * DEG, true);
  g.closePath();
  g.fill();
}
function screwHeads(g) {
  for (const a of [45, 135, 225, 315]) {
    const [x, y] = P(112, a);
    void x; void y;
  }
}

// ---------------- Airspeed ----------------
export const asiAngle = (kt) => (kt < 40 ? (Math.max(0, kt) / 40) * 30 : 30 + (Math.min(kt, 210) - 40) * (305 / 160));
export function drawASI(g) {
  band(g, asiAngle(40), asiAngle(85), 74, 82, '#f4f4f4'); // flap range
  band(g, asiAngle(48), asiAngle(129), 83, 94, '#18a83a'); // normal
  band(g, asiAngle(129), asiAngle(163), 83, 94, '#f2c40c'); // caution
  tick(g, asiAngle(163), 72, 98, 3.4, '#e1261c'); // Vne
  for (let k = 40; k <= 200; k += 5) tick(g, asiAngle(k), k % 10 ? 86 : 76, 97, k % 10 ? 1.6 : 2.6);
  for (let k = 40; k <= 200; k += 20) num(g, String(k), asiAngle(k), 60, 15);
  text(g, 'AIRSPEED', 0, -22, 9.5, '#e8e8e8', 'bold');
  text(g, 'KNOTS', 0, 22, 9, '#e8e8e8', 'bold');
}

// ---------------- Attitude ----------------
export function drawAIBall(c) {
  const w = c.width, h = c.height, g = c.getContext('2d');
  const ppd = h / 180; // px per degree; x spans 60°
  const cx = w / 2, cy = h / 2;
  const sky = g.createLinearGradient(0, 0, 0, cy);
  sky.addColorStop(0, '#0b3a78'); sky.addColorStop(1, '#3d8ad8');
  g.fillStyle = sky; g.fillRect(0, 0, w, cy);
  const gnd = g.createLinearGradient(0, cy, 0, h);
  gnd.addColorStop(0, '#7d4c22'); gnd.addColorStop(1, '#3a220c');
  g.fillStyle = gnd; g.fillRect(0, cy, w, h - cy);
  g.fillStyle = '#ffffff';
  g.fillRect(0, cy - 0.7 * ppd, w, 1.4 * ppd);
  g.strokeStyle = '#ffffff'; g.fillStyle = '#ffffff';
  g.lineWidth = Math.max(1, 0.6 * ppd);
  g.font = `bold ${3.6 * ppd}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const p of [5, 10, 15, 20, 25, 30]) {
    for (const s of [1, -1]) {
      const y = cy - s * p * ppd;
      const half = (p % 10 === 0 ? 7 : 3.5) * ppd;
      g.beginPath(); g.moveTo(cx - half, y); g.lineTo(cx + half, y); g.stroke();
      if (p % 10 === 0 && p <= 20) { g.fillText(String(p), cx - half - 3.2 * ppd, y); g.fillText(String(p), cx + half + 3.2 * ppd, y); }
    }
  }
  // ground perspective lines
  g.lineWidth = Math.max(1, 0.4 * ppd);
  for (const a of [-50, -25, 25, 50]) {
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.tan(a * DEG) * 30 * ppd, cy + 30 * ppd); g.stroke();
  }
}
export function drawAIRing(g) {
  // rotating annulus: blue upper / brown lower with bank scale
  band(g, -90, 90, 76, 99, '#2f78c8');
  band(g, 90, 270, 76, 99, '#6b3f18');
  for (const a of [10, 20, 30, 60, 90, -10, -20, -30, -60, -90]) {
    const big = Math.abs(a) === 30 || Math.abs(a) === 60 || Math.abs(a) === 90;
    tick(g, a, big ? 78 : 86, 99, big ? 4 : 2.5);
  }
  for (const a of [45, -45]) {
    const [x, y] = P(90, a);
    g.fillStyle = '#fff'; g.save(); g.translate(x, y); g.rotate(a * DEG);
    g.beginPath(); g.moveTo(0, 7); g.lineTo(-4, -2); g.lineTo(4, -2); g.closePath(); g.fill(); g.restore();
  }
  // sky pointer at 0
  g.fillStyle = '#ffffff';
  g.beginPath(); g.moveTo(0, -78); g.lineTo(-7, -96); g.lineTo(7, -96); g.closePath(); g.fill();
  // transparent centre
  g.save(); g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.arc(0, 0, 76, 0, Math.PI * 2); g.fill(); g.restore();
}
export function drawAIOverlay(g) {
  // fixed: orange index at top + miniature airplane
  g.fillStyle = '#ff8a1a';
  g.beginPath(); g.moveTo(0, -77); g.lineTo(-6, -66); g.lineTo(6, -66); g.closePath(); g.fill();
  g.lineWidth = 5; g.strokeStyle = '#ff8a1a'; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-52, 2); g.lineTo(-18, 2); g.lineTo(-10, 10); g.stroke();
  g.beginPath(); g.moveTo(52, 2); g.lineTo(18, 2); g.lineTo(10, 10); g.stroke();
  g.beginPath(); g.arc(0, 2, 3.5, 0, Math.PI * 2); g.fillStyle = '#ff8a1a'; g.fill();
  // lower fixed housing (the "pedestal" of the miniature airplane)
  g.fillStyle = '#121212';
  g.beginPath(); g.moveTo(-20, 100); g.lineTo(-8, 30); g.lineTo(8, 30); g.lineTo(20, 100); g.closePath(); g.fill();
  g.fillStyle = '#121212';
  text(g, 'PULL TO CAGE', 0, 88, 5.5, '#888');
}

// ---------------- Altimeter ----------------
export function drawALT(g) {
  for (let i = 0; i < 50; i++) tick(g, i * 7.2, i % 5 ? 88 : 78, 98, i % 5 ? 1.5 : 3);
  for (let i = 0; i < 10; i++) num(g, String(i), i * 36, 64, 20);
  text(g, 'ALT', 0, -36, 9, '#e8e8e8', 'bold');
  text(g, '100 FEET', 0, -26, 6.5, '#d8d8d8');
  text(g, 'CALIBRATED TO', -6, 30, 5, '#aaa'); text(g, '20,000 FEET', -6, 37, 5, '#aaa');
  // Kollsman window cut-out (transparent) at 3 o'clock
  g.save(); g.globalCompositeOperation = 'destination-out';
  g.fillRect(16, -9, 32, 18); g.restore();
  g.strokeStyle = '#666'; g.lineWidth = 1.5; g.strokeRect(16, -9, 32, 18);
  text(g, 'IN.HG', 32, 16, 5, '#bbb');
}
export function drawKollsman(c, baro) {
  const g = c.getContext('2d'), w = c.width, h = c.height;
  g.fillStyle = '#e9e5da'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#111';
  g.font = `bold ${h * 0.5}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const v = baro.toFixed(2);
  g.fillText(v, w / 2, h / 2);
  // drum shading
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)'); grd.addColorStop(0.3, 'rgba(0,0,0,0)'); grd.addColorStop(0.7, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
}

// ---------------- Turn coordinator ----------------
export function drawTC(g) {
  // wings-level and standard-rate marks
  for (const a of [-90, 90]) tick(g, a, 70, 92, 4);
  for (const a of [-90 - 20, 90 + 20]) tick(g, a, 70, 92, 4);
  text(g, 'L', -84, 36, 12, '#f2f2f2', 'bold');
  text(g, 'R', 84, 36, 12, '#f2f2f2', 'bold');
  text(g, 'TURN COORDINATOR', 0, -52, 7.5, '#e8e8e8', 'bold');
  text(g, '2 MIN', 0, 74, 7.5, '#e8e8e8', 'bold');
  text(g, 'NO PITCH', 0, 86, 5, '#aaa'); text(g, 'INFORMATION', 0, 92, 5, '#aaa');
  text(g, 'D.C. ELEC.', 0, -40, 5.5, '#aaa');
  // inclinometer tube
  g.save();
  g.strokeStyle = '#3c3c3c'; g.lineWidth = 15; g.lineCap = 'round';
  g.beginPath(); g.arc(0, -190, 245, (90 - 12) * DEG, (90 + 12) * DEG); g.stroke();
  g.strokeStyle = '#d9d4c6'; g.lineWidth = 12;
  g.beginPath(); g.arc(0, -190, 245, (90 - 12) * DEG, (90 + 12) * DEG); g.stroke();
  g.strokeStyle = '#111'; g.lineWidth = 1.6;
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 8, 47); g.lineTo(s * 8, 62); g.stroke(); }
  g.restore();
}
export function drawTCPlane(g) {
  g.fillStyle = '#f4f4f4';
  g.beginPath(); g.arc(0, 0, 9, 0, Math.PI * 2); g.fill();
  g.fillRect(-72, -3, 144, 6);
  g.fillRect(-2, -26, 4, 20);
  g.fillRect(-14, -12, 28, 3);
  g.fillStyle = '#111'; g.beginPath(); g.arc(0, 0, 3, 0, Math.PI * 2); g.fill();
}

// ---------------- Heading indicator ----------------
export function drawDGCard(g) {
  g.fillStyle = '#0d0d0e';
  g.beginPath(); g.arc(0, 0, 100, 0, Math.PI * 2); g.fill();
  for (let a = 0; a < 360; a += 5) tick(g, a, a % 10 ? 88 : 80, 99, a % 10 ? 1.6 : 2.6);
  const lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
  for (let a = 0; a < 360; a += 30) num(g, lab[a] || String(a / 10), a, 66, lab[a] ? 19 : 15, '#f2f2f2', { rotate: true });
}
export function drawDGOverlay(g) {
  // airplane symbol & 45° case marks, lubber line
  g.fillStyle = '#ff8a1a';
  g.beginPath(); g.moveTo(0, -101); g.lineTo(-5, -88); g.lineTo(5, -88); g.closePath(); g.fill();
  for (const a of [45, 135, 225, 315, 90, 180, 270]) { const [x, y] = P(96, a); g.fillStyle = '#f2f2f2'; g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#f2f2f2';
  // airplane silhouette (top view)
  g.beginPath();
  g.moveTo(0, -36); g.lineTo(3.5, -28); g.lineTo(3.5, -8); g.lineTo(34, 2); g.lineTo(34, 8); g.lineTo(3.5, 4); g.lineTo(3, 24); g.lineTo(13, 30); g.lineTo(13, 34);
  g.lineTo(-13, 34); g.lineTo(-13, 30); g.lineTo(-3, 24); g.lineTo(-3.5, 4); g.lineTo(-34, 8); g.lineTo(-34, 2); g.lineTo(-3.5, -8); g.lineTo(-3.5, -28); g.closePath();
  g.fill();
}

// ---------------- VSI ----------------
export const vsiAngle = (fpm) => -90 + Math.max(-2000, Math.min(2000, fpm)) * (172 / 2000);
export function drawVSI(g) {
  for (let v = -2000; v <= 2000; v += 100) {
    const major = v % 500 === 0;
    tick(g, vsiAngle(v), major ? 76 : 87, 98, major ? 3 : 1.5);
  }
  for (let v = 0; v <= 2000; v += 500) {
    num(g, String(v / 100), vsiAngle(v), 62, 17);
    if (v) num(g, String(v / 100), vsiAngle(-v), 62, 17);
  }
  text(g, 'UP', -34, -17, 7.5, '#e8e8e8', 'bold');
  text(g, 'DOWN', -32, 18, 7.5, '#e8e8e8', 'bold');
  text(g, 'VERTICAL SPEED', 10, -28, 6.2, '#e8e8e8', 'bold');
  text(g, '100 FEET PER MINUTE', 10, 28, 5, '#ccc');
}

// ---------------- VOR / ILS (KI-208/209) ----------------
export function drawVORFace(g, gs) {
  g.strokeStyle = '#f2f2f2'; g.lineWidth = 2;
  g.beginPath(); g.arc(0, 0, 9, 0, Math.PI * 2); g.stroke();
  for (let i = 1; i <= 5; i++) for (const s of [-1, 1]) { g.beginPath(); g.arc(s * i * 11, 0, 2.6, 0, Math.PI * 2); g.fillStyle = '#f2f2f2'; g.fill(); }
  if (gs) for (let i = 1; i <= 4; i++) for (const s of [-1, 1]) { g.beginPath(); g.arc(55, s * i * 11, 2.2, 0, Math.PI * 2); g.fill(); }
  text(g, gs ? 'VOR / LOC / GS' : 'VOR / LOC', 0, 38, 6, '#bbb');
  text(g, 'OBS', -62, 64, 7, '#ddd', 'bold');
  g.fillStyle = '#111'; g.fillRect(-20, 18, 40, 14); // TO/FR window
  g.strokeStyle = '#444'; g.lineWidth = 1; g.strokeRect(-20, 18, 40, 14);
}
export function drawOBSRing(g) {
  band(g, 0, 360, 70, 100, '#0d0d0e');
  for (let a = 0; a < 360; a += 5) tick(g, a, a % 10 ? 92 : 86, 100, a % 10 ? 1.5 : 2.5);
  for (let a = 0; a < 360; a += 30) num(g, String(a / 10 || 'N'), a, 78, 11, '#f2f2f2', { rotate: true });
  g.save(); g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.arc(0, 0, 70, 0, Math.PI * 2); g.fill(); g.restore();
}
export function drawFlag(c, kind, state) {
  const g = c.getContext('2d'), w = c.width, h = c.height;
  g.clearRect(0, 0, w, h);
  if (kind === 'tofr') {
    g.fillStyle = '#111'; g.fillRect(0, 0, w, h);
    if (state === 'TO' || state === 'FROM') {
      g.fillStyle = '#f2f2f2';
      g.font = `bold ${h * 0.7}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(state === 'TO' ? 'TO' : 'FR', w / 2, h / 2 + 1);
    } else {
      for (let i = -h; i < w; i += h / 2) { g.fillStyle = i / (h / 2) % 2 ? '#d82020' : '#f2f2f2'; g.beginPath(); g.moveTo(i, h); g.lineTo(i + h / 2, 0); g.lineTo(i + h, 0); g.lineTo(i + h / 2, h); g.fill(); }
      g.fillStyle = 'rgba(200,20,20,0.85)'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.font = `bold ${h * 0.6}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('OFF', w / 2, h / 2 + 1);
    }
  } else {
    g.fillStyle = '#d42020'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.font = `bold ${h * 0.62}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(kind, w / 2, h / 2 + 1);
  }
}

// ---------------- ADF (KI-227) ----------------
export function drawADFCard(g) {
  g.fillStyle = '#0d0d0e'; g.beginPath(); g.arc(0, 0, 100, 0, Math.PI * 2); g.fill();
  for (let a = 0; a < 360; a += 5) tick(g, a, a % 10 ? 89 : 82, 99, a % 10 ? 1.4 : 2.4);
  const lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
  for (let a = 0; a < 360; a += 30) num(g, lab[a] || String(a / 10), a, 70, lab[a] ? 15 : 12, '#f2f2f2', { rotate: true });
  text(g, 'ADF', 0, 30, 9, '#ccc', 'bold');
}
export function drawLubber(g) {
  g.fillStyle = '#ff8a1a';
  g.beginPath(); g.moveTo(0, -100); g.lineTo(-5, -86); g.lineTo(5, -86); g.closePath(); g.fill();
  for (const a of [45, 90, 135, 180, 225, 270, 315]) { const [x, y] = P(97, a); g.fillStyle = '#f2f2f2'; g.fillRect(x - 1.5, y - 1.5, 3, 3); }
}

// ---------------- Tachometer ----------------
export const tachAngle = (rpm) => -130 + (Math.max(0, Math.min(3500, rpm)) / 3500) * 260;
export function drawTach(g) {
  band(g, tachAngle(2100), tachAngle(2700), 84, 96, '#18a83a');
  tick(g, tachAngle(2700), 76, 99, 3.6, '#e1261c');
  for (let r = 0; r <= 3500; r += 100) tick(g, tachAngle(r), r % 500 ? 88 : 78, 98, r % 500 ? 1.4 : 3);
  for (let r = 0; r <= 3500; r += 500) num(g, String(r / 100), tachAngle(r), 62, 15);
  text(g, 'RPM', 0, -32, 10, '#e8e8e8', 'bold');
  text(g, 'x100', 0, -21, 6.5, '#ccc');
  // hour meter
  g.fillStyle = '#050505'; g.fillRect(-24, 36, 48, 13);
  const digits = '01234';
  for (let i = 0; i < 5; i++) text(g, digits[i], -19 + i * 9.5, 42.8, 9, i < 4 ? '#eee' : '#111', 'bold');
  g.fillStyle = '#eee'; g.fillRect(19 - 4.5, 37, 9, 11); text(g, '6', 19, 42.8, 9, '#111', 'bold');
  text(g, 'HOURS', 0, 57, 5.5, '#aaa');
}

// ---------------- Engine cluster (4 dual gauges) ----------------
// canvas w × h (aspect 0.07 : 0.23). Each row: left arc gauge (pivot left-bottom), right arc gauge (pivot right-bottom)
export const CLUSTER_ROWS = [
  { title: 'FUEL QTY', l: { label: 'L', ticks: ['0', '', '', '', 'F'], arcs: [[0, 0.06, '#e1261c']] }, r: { label: 'R', ticks: ['0', '', '', '', 'F'], arcs: [[0, 0.06, '#e1261c']] }, unit: 'GAL' },
  { title: '', l: { label: 'EGT', ticks: ['', '', '', '', ''], arcs: [] }, r: { label: 'FUEL FLOW', ticks: ['0', '', '10', '', '19'], arcs: [[0.2, 0.62, '#18a83a']] }, unit: 'GPH' },
  { title: '', l: { label: 'OIL TEMP', ticks: ['', '', '', '', ''], arcs: [[0.32, 0.88, '#18a83a'], [0.97, 1, '#e1261c']] }, r: { label: 'OIL PRESS', ticks: ['', '', '', '', ''], arcs: [[0, 0.2, '#e1261c'], [0.45, 0.82, '#18a83a'], [0.96, 1, '#e1261c']] }, unit: '' },
  { title: '', l: { label: 'VAC', ticks: ['3', '', '5', '', '7'], arcs: [[0.38, 0.62, '#18a83a']] }, r: { label: 'AMPS', ticks: ['-', '', '0', '', '+'], arcs: [] }, unit: '' },
];
export function drawCluster(c) {
  const g = c.getContext('2d'), W = c.width, H = c.height;
  g.fillStyle = '#0c0c0d'; g.fillRect(0, 0, W, H);
  const rows = CLUSTER_ROWS.length, rh = H / rows;
  const u = W / 100; // units
  CLUSTER_ROWS.forEach((row, i) => {
    const y0 = i * rh;
    g.strokeStyle = '#2a2a2a'; g.lineWidth = u * 0.8; g.strokeRect(u * 2, y0 + u * 2, W - u * 4, rh - u * 4);
    for (const [side, spec] of [[-1, row.l], [1, row.r]]) {
      const px = side < 0 ? u * 9 : W - u * 9, py = y0 + rh * 0.8, R = u * 36;
      // arc from horizontal-inward (f=0) to vertical (f=1)
      const ang = (f) => (side < 0 ? -f * 90 : 180 + f * 90) * DEG; // canvas angle (0 = +x, clockwise positive since y down)
      for (const [f0, f1, col] of spec.arcs) {
        g.strokeStyle = col; g.lineWidth = u * 3.2;
        g.beginPath();
        if (side < 0) g.arc(px, py, R - u * 2, ang(f1), ang(f0)); else g.arc(px, py, R - u * 2, ang(f0), ang(f1));
        g.stroke();
      }
      g.strokeStyle = '#eee';
      for (let k = 0; k <= 8; k++) {
        const f = k / 8, a = ang(f), big = k % 2 === 0;
        g.lineWidth = big ? u * 1.2 : u * 0.7;
        g.beginPath(); g.moveTo(px + Math.cos(a) * (R - (big ? u * 6 : u * 4)), py + Math.sin(a) * (R - (big ? u * 6 : u * 4))); g.lineTo(px + Math.cos(a) * R, py + Math.sin(a) * R); g.stroke();
        if (big && spec.ticks[k / 2]) {
          g.fillStyle = '#eee'; g.font = `bold ${u * 6.5}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(spec.ticks[k / 2], px + Math.cos(a) * (R - u * 11), py + Math.sin(a) * (R - u * 11));
        }
      }
      g.fillStyle = '#ddd'; g.font = `bold ${u * 5.2}px ${NARROW}`; g.textAlign = side < 0 ? 'left' : 'right'; g.textBaseline = 'middle';
      g.fillText(spec.label, side < 0 ? u * 6 : W - u * 6, y0 + rh * 0.92 - u * 3);
    }
    g.fillStyle = '#ddd'; g.font = `bold ${u * 5.5}px ${NARROW}`; g.textAlign = 'center';
    if (row.title) g.fillText(row.title, W / 2, y0 + u * 7);
    if (row.unit) g.fillText(row.unit, W / 2, y0 + rh * 0.62);
  });
}

// ---------------- Annunciator ----------------
export const ANN = [['lowFuelL', 'L LOW FUEL', 'amber'], ['oilPress', 'OIL PRESS', 'red'], ['lowFuelR', 'LOW FUEL R', 'amber'], ['vacuum', 'L VAC R', 'amber'], ['lowVolts', 'VOLTS', 'red']];
export function drawAnnunciator(c, st, powered) {
  const g = c.getContext('2d'), W = c.width, H = c.height;
  g.fillStyle = '#080808'; g.fillRect(0, 0, W, H);
  const n = ANN.length, cw = W / n;
  ANN.forEach(([k, label, col], i) => {
    const on = powered && st[k];
    g.fillStyle = on ? (col === 'red' ? '#ff2a1a' : '#ffb21a') : '#1b1b1b';
    g.fillRect(i * cw + 2, 2, cw - 4, H - 4);
    g.fillStyle = on ? '#2a0800' : '#3a3a3a';
    g.font = `bold ${H * 0.42}px ${NARROW}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(label, i * cw + cw / 2, H / 2 + 1);
  });
}

// ---------------- 7-segment ----------------
const SEG = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
  '-': 'g', ' ': '', A: 'abcefg', b: 'cdefg', C: 'adef', c: 'deg', d: 'bcdeg', E: 'adefg', F: 'aefg', G: 'acdef', H: 'bcefg', h: 'cefg',
  I: 'bc', i: 'c', J: 'bcde', L: 'def', n: 'ceg', N: 'abcef', o: 'cdeg', O: 'abcdef', P: 'abefg', r: 'eg', R: 'eg', S: 'afgcd', t: 'defg', T: 'defg', U: 'bcdef', u: 'cde', V: 'bcdef', y: 'bcdfg', Y: 'bcdfg',
};
// Draw a 7-seg string at (x,y) top-left, digit height h. '.' joins the previous digit. Returns width.
export function seg7(g, str, x, y, h, col, ghost = null) {
  const w = h * 0.55, t = h * 0.12, sk = h * 0.1, gap = h * 0.22;
  let cx = x;
  const seg = (s, ox, on) => {
    g.fillStyle = on ? col : ghost;
    if (!on && !ghost) return;
    const hh = h / 2;
    // segment rectangles with slanted (italic) offset
    const sx = (yy) => ox + sk * (1 - yy / h);
    const quad = (x0, y0, x1, y1, horiz) => {
      g.beginPath();
      if (horiz) {
        g.moveTo(sx(y0) + x0 + t * 0.5, y + y0); g.lineTo(sx(y0) + x1 - t * 0.5, y + y0);
        g.lineTo(sx(y0) + x1, y + y0 + t / 2); g.lineTo(sx(y0) + x1 - t * 0.5, y + y0 + t); g.lineTo(sx(y0) + x0 + t * 0.5, y + y0 + t); g.lineTo(sx(y0) + x0, y + y0 + t / 2);
      } else {
        g.moveTo(sx(y0) + x0, y + y0 + t * 0.5); g.lineTo(sx(y0) + x0 + t / 2, y + y0); g.lineTo(sx(y0) + x0 + t, y + y0 + t * 0.5);
        g.lineTo(sx(y1) + x0 + t, y + y1 - t * 0.5); g.lineTo(sx(y1) + x0 + t / 2, y + y1); g.lineTo(sx(y1) + x0, y + y1 - t * 0.5);
      }
      g.closePath(); g.fill();
    };
    if (s === 'a') quad(t * 0.6, 0, w - t * 0.6, 0, true);
    if (s === 'g') quad(t * 0.6, hh - t / 2, w - t * 0.6, 0, true);
    if (s === 'd') quad(t * 0.6, h - t, w - t * 0.6, 0, true);
    if (s === 'f') quad(0, t * 0.6, 0, hh - t * 0.1, false);
    if (s === 'b') quad(w - t, t * 0.6, 0, hh - t * 0.1, false);
    if (s === 'e') quad(0, hh + t * 0.1, 0, h - t * 0.6, false);
    if (s === 'c') quad(w - t, hh + t * 0.1, 0, h - t * 0.6, false);
  };
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '.') {
      g.fillStyle = col; g.fillRect(cx - gap * 0.75, y + h - t, t, t);
      continue;
    }
    const on = SEG[ch] ?? '';
    for (const s of 'abcdefg') seg(s, cx, on.includes(s));
    cx += w + gap;
  }
  return cx - x;
}
void screwHeads;
