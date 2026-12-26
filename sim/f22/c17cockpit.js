// C-17A Globemaster III flight deck, built procedurally in the body frame under the model's own windscreen (six
// panes). Layout after the real aircraft (McDonnell Douglas / Boeing glass cockpit, 1990s):
//   - main instrument panel: four portrait multifunction displays (PFD / ND per pilot, the inner ones also carry the
//     engine (EICAS) and systems pages), a centre cluster with the standby ADI / airspeed / altitude screen, the
//     landing gear lever with three green lights, the autobrake selector, a 4 x 4 caution / advisory annunciator
//     panel and a clock
//   - glareshield: AFCS (autopilot / flight director) control panel with IAS / HDG / ALT / V-S windows and knobs,
//     MASTER WARNING / CAUTION per side
//   - two head-up display combiners (the captain's shows the game HUD drawn by main.js; the first officer's carries
//     its own live green symbology)
//   - centre sticks in front of each pilot (the C-17 is the only airlifter with a fighter-style stick), rudder pedals
//   - centre console: two MCD keyboards, the throttle quadrant (four tall levers with reverse latches), spoiler and
//     flap levers with detent plates, parking brake T-handle, ramp / door panel, radio / intercom panels
//   - side consoles with nose-wheel steering tillers, armrests, oxygen masks
//   - overhead: grey toggle-switch panels (ENGINE START 1-4, IGNITION, ELECTRICAL with BAT / GEN 1-4 / APU GEN, APU
//     MASTER + START, FUEL pumps + crossfeed, EXTERIOR LIGHTS, ANTI-ICE, PRESSURISATION, HYDRAULICS) with lit legends
//   - two pilot seats, jump seat, floor, aft bulkhead with the flight deck door and circuit breaker panels
// Clickable (ctl callbacks from main.js): displays (page / ND range / SD page), BAT, APU MASTER / START, ENGINE START
// 1-4, exterior / landing lights, gear lever, parking brake, ramp switch, throttles (drag), flap / spoiler levers,
// autobrake, MASTER WARN / CAUT (silence), AFCS buttons (game-side annunciation only), panel light knob.
import * as THREE from 'three';
import { pitPx } from '../world/gfx.js';
import { panelTextures, panelMaterial, panelMesh, mats, toggleSwitch, knob, pushButton, rbox, guard, crinkleNormal, FONT } from './cockpitParts.js';
import { A400Mfd } from './a400mfd.js';
import { Cockpit } from './cockpit.js';
import { microSurface } from '../aircraft/pitLook.js';

const D2R = Math.PI / 180;
const C = { w: '#eef2f2', g: '#3cf05a', c: '#3fd8f0', a: '#ffa21e', r: '#ff3a30', gray: '#5d6a70' };
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// the deck is laid out in the A400M deck's local frame (eye at -0.62, 1.22, -14.1) and moved onto the C-17
export const C17PIT = { dy: 0.21, dz: -3.49 };
// displays: [name, panel x, panel y, w, h, px w, px h]
// (after the reference photos: PFD outboard / ND inboard per pilot, a narrow standby column in the middle, the two
// green monochrome engine displays low in the centre)
const SW = 0.165, SH = 0.215;
const SCREENS = [
  ['mfd1', -0.8, 0.075, SW, SH, 768, 1024], ['mfd2', -0.53, 0.075, SW, SH, 768, 1024],
  ['mfd3', 0.53, 0.075, SW, SH, 768, 1024], ['mfd4', 0.8, 0.075, SW, SH, 768, 1024],
  ['sasi', -0.235, 0.165, 0.07, 0.07, 384, 384], ['sadi', -0.145, 0.165, 0.078, 0.078, 384, 384], ['salt', -0.055, 0.165, 0.07, 0.07, 384, 384],
  ['eng1', -0.14, -0.06, 0.185, 0.13, 768, 540], ['eng2', 0.085, -0.06, 0.185, 0.13, 768, 540],
];
export const C17PAGES = { mfd1: ['PFD', 'ND'], mfd2: ['ND', 'EWD', 'FMS', 'SD'], mfd3: ['ND', 'EWD', 'SD', 'FMS'], mfd4: ['PFD', 'ND'], sadi: ['SADI'], sasi: ['SASI'], salt: ['SALT'], eng1: ['ENG1'], eng2: ['ENG2'] };
const PANEL = { y: 0.545, z: -14.86, H: 0.52, tilt: -0.22 };
// overhead panel placement (deck frame), set to sit just under the model's cabin ceiling
export const OVH = { y: 1.9, z: -13.95, tilt: 0.45 };
// after the reference photos (_dbg/c17ref): light-medium grey instrument panel, black AFCS / radio heads on the
// glareshield, dark pedestal, light grey crinkle glareshield top, dark window posts
const GREY = '#7a8085', GREY2 = '#4a4f54', BLK = '#25282b', PED = '#2f3235';
// caution / advisory annunciator panel cells (4 rows x 4): [legend, colour, test(d, s)]
const ANN = [
  ['ENG 1\nOUT', 'a', (d, es) => es[0] === 'off'], ['ENG 2\nOUT', 'a', (d, es) => es[1] === 'off'], ['ENG 3\nOUT', 'a', (d, es) => es[2] === 'off'], ['ENG 4\nOUT', 'a', (d, es) => es[3] === 'off'],
  ['GEAR\nUNSAFE', 'r', (d) => d.gear > 0.02 && d.gear < 0.98], ['SPOILERS\nEXT', 'a', (d) => d.sb > 0.05 && !d.onGround], ['RAMP\nOPEN', 'a', (d) => num(d.bayPos) > 0.02], ['PARK\nBRAKE', 'a', (d) => !!d.parking],
  ['APU\nON', 'g', (d, es, cs) => cs.apu === 'on'], ['APU\nSTART', 'g', (d, es, cs) => cs.apu === 'start'], ['LOW\nFUEL', 'a', (d) => num(d.eng?.fuel, 1e9) < 6000], ['STALL', 'r', (d) => (d.warn || []).some((w) => /AOA|STALL/.test(w))],
  ['OVER\nSPEED', 'r', (d) => (d.warn || []).includes('OVERSPEED')], ['PULL\nUP', 'r', (d) => (d.warn || []).includes('PULL UP')], ['FLAPS\nT/O', 'g', (d) => d.flap > 0.3 && d.onGround], ['BATT\nONLY', 'a', (d, es, cs) => cs.battery && !es.some((e) => e === 'run') && cs.apu !== 'on'],
];

// MFD pages: the A400M renderer (PFD / ND / FMS / SD / ISIS) with a turbofan EICAS page for the 4 x F117-PW-100
export class C17Mfd extends A400Mfd {
  _EWD(g, W, H, d) {
    const e = d.eng || {}, es = e.e || [];
    const xs = [96, 288, 480, 672];
    this._t(g, 'ENGINES', 384, 36, 24, C.w);
    es.slice(0, 4).forEach((en, i) => {
      const x = xs[i], y = 190, R = 74, n2 = num(en.n2), lit = en.state === 'run' || en.state === 'light';
      const n1 = lit ? clamp(25 + (n2 - 62) * 2.05, 0, 104) : n2 * 0.35;
      g.strokeStyle = C.w; g.lineWidth = 4;
      g.beginPath(); g.arc(x, y, R, 140 * D2R, 400 * D2R); g.stroke();
      g.strokeStyle = C.r; g.lineWidth = 6; g.beginPath(); g.arc(x, y, R, 388 * D2R, 400 * D2R); g.stroke();
      const a = (140 + clamp(n1 / 105, 0, 1) * 260) * D2R;
      g.fillStyle = 'rgba(90,100,106,0.55)'; g.beginPath(); g.moveTo(x, y); g.arc(x, y, R - 3, 140 * D2R, a); g.closePath(); g.fill();
      g.strokeStyle = lit ? C.w : C.a; g.lineWidth = 6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * (R - 6), y + Math.sin(a) * (R - 6)); g.stroke();
      const tl = 25 + num(d.throttle) * 77, at = (140 + clamp(tl / 105, 0, 1) * 260) * D2R;
      g.fillStyle = C.c; g.beginPath(); g.arc(x + Math.cos(at) * (R + 9), y + Math.sin(at) * (R + 9), 6, 0, 7); g.fill();
      g.fillStyle = '#000'; g.strokeStyle = C.gray; g.lineWidth = 2; g.fillRect(x - 6, y + 22, 76, 38); g.strokeRect(x - 6, y + 22, 76, 38);
      this._t(g, n1.toFixed(1), x + 66, y + 42, 30, lit ? C.w : C.a, 'right', 700);
      this._t(g, `${i + 1}`, x - 40, y + 44, 24, C.w);
      if (en.state === 'crank') this._t(g, 'START', x, y - 104, 22, C.g);
      else if (en.state === 'light') this._t(g, 'IGN', x, y - 104, 22, C.g);
      else if (en.state === 'off') this._t(g, 'OFF', x, y - 104, 22, C.a);
      if (d.rev > 0.05) this._t(g, 'REV', x, y - 78, 22, d.rev > 0.95 ? C.g : C.a, 'center', 700);
      const egt = lit ? 420 + Math.max(0, n2 - 62) * 11 : 20 + n2 * 3, ff = lit ? 900 + Math.max(0, n1 - 25) ** 1.6 * 9 : 0;
      this._t(g, String(Math.round(egt)), x, 330, 30, egt > 870 ? C.a : C.g);
      this._t(g, n2.toFixed(1), x, 380, 30, C.g);
      this._t(g, String(Math.round(ff / 10) * 10), x, 430, 30, C.g);
      // oil pressure / vibration bars (nominal)
      g.fillStyle = C.gray; g.fillRect(x - 40, 462, 80, 6); g.fillStyle = lit ? C.g : C.a; g.fillRect(x - 40, 462, lit ? 56 : 4, 6);
    });
    this._t(g, 'N1 %', 384, 70, 20, C.c); this._t(g, 'EGT °C', 384, 304, 20, C.c); this._t(g, 'N2 %', 384, 356, 20, C.c); this._t(g, 'FF KG/H', 384, 406, 20, C.c); this._t(g, 'OIL', 384, 482, 18, C.c);
    this._t(g, 'FUEL', 40, 530, 26, C.w, 'left'); this._t(g, `${Math.round(num(e.fuel) / 100) * 100} KG`, 130, 530, 30, C.g, 'left', 700);
    this._t(g, 'GW', 420, 530, 26, C.w, 'left'); this._t(g, `${Math.round(num(d.gw) / 1000)} T`, 480, 530, 30, C.g, 'left', 700);
    const fl = num(d.flap);
    this._t(g, 'FLAPS', 600, 576, 22, C.w);
    g.strokeStyle = C.w; g.lineWidth = 3; g.beginPath(); g.moveTo(520, 600); g.lineTo(690, 620); g.stroke();
    g.fillStyle = C.g; g.beginPath(); g.arc(520 + fl * 170, 600 + fl * 20, 9, 0, 7); g.fill();
    this._t(g, fl < 0.05 ? 'UP' : fl > 0.95 ? 'LAND' : 'T/O', 600, 648, 26, C.g);
    this._t(g, 'SPOILERS', 160, 576, 22, C.w);
    g.strokeStyle = C.gray; g.lineWidth = 10; g.beginPath(); g.moveTo(60, 612); g.lineTo(260, 612); g.stroke();
    g.strokeStyle = C.g; g.beginPath(); g.moveTo(60, 612); g.lineTo(60 + num(d.sb) * 200, 612); g.stroke();
    this._t(g, num(d.sb) < 0.03 ? 'RET' : num(d.sb) > 0.97 ? 'FULL' : `${Math.round(num(d.sb) * 100)} %`, 160, 648, 26, C.g);
    g.strokeStyle = C.gray; g.lineWidth = 2; g.beginPath(); g.moveTo(20, 690); g.lineTo(748, 690); g.moveTo(400, 700); g.lineTo(400, H - 20); g.stroke();
    let y = 730;
    for (const w of d.warn || []) { const red = /PULL UP|FIRE|ENGINE|OVERSPEED/.test(w); this._t(g, w, 30, y, 28, red ? C.r : C.a, 'left', 700); y += 40; }
    const memo = [];
    if (d.parking) memo.push(['PARK BRAKE', C.g]);
    if (num(d.bayPos) > 0.02) memo.push([num(d.bayPos) > 0.97 ? 'RAMP OPEN' : 'RAMP IN TRANSIT', C.a]);
    if (d.gear > 0.99 && !d.onGround) memo.push(['GEAR DOWN', C.g]);
    if (e.apu === 'on') memo.push(['APU ON', C.g]); else if (e.apu === 'start') memo.push(['APU START', C.g]);
    if (d.rev > 0.5) memo.push(['REVERSERS', C.g]);
    if (!memo.length && !(d.warn || []).length) memo.push(['NORMAL', C.g]);
    memo.forEach(([t, c], i) => this._t(g, t, 420, 730 + i * 40, 28, c, 'left'));
  }

  // engine data of the four F117s for the monochrome displays
  _engines(d) {
    const e = d.eng || {}, es = e.e || [];
    return [0, 1, 2, 3].map((i) => {
      const en = es[i] || {}, n2 = num(en.n2), lit = en.state === 'run' || en.state === 'light';
      const n1 = lit ? clamp(25 + (n2 - 62) * 2.05, 0, 104) : n2 * 0.35;
      return { n1, n2, egt: lit ? 420 + Math.max(0, n2 - 62) * 11 : 20 + n2 * 3, ff: lit ? 900 + Math.max(0, n1 - 25) ** 1.6 * 9 : 0, lit, state: en.state || 'off', epr: lit ? 1 + n1 / 180 : 1 };
    });
  }
  // small green arc gauge (the C-17 engine displays draw rows of these, one column per engine)
  _arc(g, x, y, R, f, txt, red = 0.93) {
    g.strokeStyle = C.g; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, R, 150 * D2R, 390 * D2R); g.stroke();
    g.lineWidth = 5; g.beginPath(); g.arc(x, y, R + 4, (150 + red * 240) * D2R, 390 * D2R); g.stroke();
    const a = (150 + clamp(f, 0, 1.05) * 240) * D2R;
    g.lineWidth = 4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * (R - 2), y + Math.sin(a) * (R - 2)); g.stroke();
    this._t(g, txt, x, y + R * 0.55, R * 0.62, C.g, 'center', 600);
  }
  // left engine display: LIMIT RATING, EPR, N1, N2, EGT, FF (768 x 538)
  _ENG1(g, W, H, d) {
    const E = this._engines(d), xs = [120, 300, 480, 660];
    this._t(g, 'LIMIT RATING', 60, 26, 20, C.g, 'left'); this._t(g, d.throttle > 0.95 ? 'MAX' : d.onGround ? 'T/O' : 'CLB', 240, 26, 22, C.g, 'left', 700);
    this._t(g, 'EPR', 24, 92, 18, C.g, 'left'); this._t(g, 'N1 %', 24, 200, 18, C.g, 'left'); this._t(g, 'N2 %', 24, 310, 18, C.g, 'left'); this._t(g, 'EGT C', 24, 420, 18, C.g, 'left'); this._t(g, 'FF PPH', 24, 510, 18, C.g, 'left');
    E.forEach((e, i) => {
      const x = xs[i];
      this._arc(g, x, 92, 36, (e.epr - 0.9) / 0.8, e.epr.toFixed(2));
      this._arc(g, x, 200, 42, e.n1 / 105, e.n1.toFixed(1));
      this._arc(g, x, 310, 36, e.n2 / 105, e.n2.toFixed(1));
      this._arc(g, x, 420, 36, e.egt / 1000, String(Math.round(e.egt)), 0.9);
      this._t(g, String(Math.round(e.ff * 2.2 / 10) * 10), x, 510, 24, C.g, 'center', 600);
      if (e.state === 'crank' || e.state === 'light') this._t(g, e.state === 'crank' ? 'START' : 'IGN', x, 54, 18, C.g);
      if (d.rev > 0.05) this._t(g, 'REV', x + 48, 200, 18, C.g, 'center', 700);
    });
  }
  // right engine display: ENGINE OIL (press / temp / qty) + fuel used
  _ENG2(g, W, H, d) {
    const E = this._engines(d), xs = [120, 300, 480, 660], e = d.eng || {};
    this._t(g, 'ENGINE OIL', 384, 26, 22, C.g);
    this._t(g, 'PRESS PSI', 24, 110, 18, C.g, 'left'); this._t(g, 'TEMP C', 24, 240, 18, C.g, 'left'); this._t(g, 'QTY QTS', 24, 370, 18, C.g, 'left');
    E.forEach((en, i) => {
      const x = xs[i], k = en.lit ? 1 : en.n2 / 70;
      this._arc(g, x, 110, 40, 0.1 + 0.55 * k, String(Math.round(12 + 38 * k)), 0.98);
      this._arc(g, x, 240, 40, 0.15 + 0.45 * k, String(Math.round(30 + 60 * k)), 0.92);
      this._arc(g, x, 370, 40, 0.72, '18', 1.05);
    });
    this._t(g, 'FUEL USED LB', 120, 500, 18, C.g, 'left');
    this._t(g, String(Math.round(num(e.fuelUsed, Math.max(0, 60000 - num(e.fuel, 60000))) * 2.2 / 10) * 10), 300, 500, 24, C.g, 'left', 700);
    this._t(g, 'TOTAL FUEL LB', 460, 500, 18, C.g, 'left');
    this._t(g, String(Math.round(num(e.fuel) * 2.2 / 100) * 100), 740, 500, 24, C.g, 'right', 700);
  }
  // round standby instruments (384 px canvases on round faces): ADI, airspeed, altimeter
  _SADI(g, W, H, d) {
    const r = d.r || {}, pitch = num(r.pitch), bank = num(r.bank), cx = W / 2, cy = H / 2;
    g.save(); g.beginPath(); g.arc(cx, cy, W * 0.47, 0, 7); g.clip();
    g.translate(cx, cy); g.rotate(-bank * D2R); g.translate(0, pitch * 6);
    g.fillStyle = '#4e8ad0'; g.fillRect(-900, -1200, 1800, 1200); g.fillStyle = '#8a5a2b'; g.fillRect(-900, 0, 1800, 1200);
    g.strokeStyle = C.w; g.lineWidth = 4; g.beginPath(); g.moveTo(-900, 0); g.lineTo(900, 0); g.stroke();
    for (const p of [-20, -10, 10, 20]) { g.beginPath(); g.moveTo(-60, -p * 6); g.lineTo(60, -p * 6); g.stroke(); this._t(g, String(Math.abs(p)), 90, -p * 6, 22, C.w); }
    g.restore();
    g.strokeStyle = '#ffb000'; g.lineWidth = 9; g.beginPath(); g.moveTo(cx - 150, cy); g.lineTo(cx - 50, cy); g.moveTo(cx + 50, cy); g.lineTo(cx + 150, cy); g.stroke();
    g.fillStyle = '#ffb000'; g.fillRect(cx - 6, cy - 6, 12, 12);
    g.strokeStyle = C.w; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, W * 0.42, 200 * D2R, 340 * D2R); g.stroke();
    for (const a of [-60, -30, -20, -10, 0, 10, 20, 30, 60]) { const t = (-90 + a) * D2R, R = W * 0.42; g.beginPath(); g.moveTo(cx + Math.cos(t) * R, cy + Math.sin(t) * R); g.lineTo(cx + Math.cos(t) * (R - (a % 30 ? 12 : 22)), cy + Math.sin(t) * (R - (a % 30 ? 12 : 22))); g.stroke(); }
    g.save(); g.translate(cx, cy); g.rotate(-bank * D2R); g.fillStyle = C.w; g.beginPath(); g.moveTo(0, -W * 0.4); g.lineTo(-10, -W * 0.34); g.lineTo(10, -W * 0.34); g.closePath(); g.fill(); g.restore();
  }
  _dial(g, W, H, ticks, labelAt, needleF, txt, sub) {
    const cx = W / 2, cy = H / 2, R = W * 0.44;
    g.fillStyle = '#0d0e10'; g.beginPath(); g.arc(cx, cy, W * 0.49, 0, 7); g.fill();
    g.strokeStyle = C.w; g.fillStyle = C.w; g.lineWidth = 3;
    for (let i = 0; i <= ticks; i++) {
      const a = (-90 + 30 + (300 * i) / ticks) * D2R, maj = i % labelAt === 0;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.lineTo(cx + Math.cos(a) * (R - (maj ? 24 : 12)), cy + Math.sin(a) * (R - (maj ? 24 : 12))); g.stroke();
      if (maj) this._t(g, String(txt(i)), cx + Math.cos(a) * (R - 48), cy + Math.sin(a) * (R - 48), 26, C.w, 'center', 600);
    }
    this._t(g, sub, cx, cy + 50, 20, C.w);
    const a = (-90 + 30 + 300 * clamp(needleF, 0, 1)) * D2R;
    g.strokeStyle = C.w; g.lineWidth = 6; g.beginPath(); g.moveTo(cx - Math.cos(a) * 20, cy - Math.sin(a) * 20); g.lineTo(cx + Math.cos(a) * (R - 30), cy + Math.sin(a) * (R - 30)); g.stroke();
    g.fillStyle = C.w; g.beginPath(); g.arc(cx, cy, 10, 0, 7); g.fill();
  }
  _SASI(g, W, H, d) {
    const r = d.r || {}, cas = num(d.cas, num(r.ias));
    this._dial(g, W, H, 20, 4, cas / 400, (i) => i * 20, 'KNOTS');
    this._t(g, String(Math.round(cas)), W / 2, H * 0.72, 30, C.w, 'center', 700);
  }
  _SALT(g, W, H, d) {
    const r = d.r || {}, alt = num(r.altitude);
    this._dial(g, W, H, 50, 5, (alt % 1000) / 1000, (i) => i / 5, 'ALT x100 FT');
    g.fillStyle = '#000'; g.fillRect(W / 2 - 70, H * 0.66, 140, 34); g.strokeStyle = C.w; g.lineWidth = 2; g.strokeRect(W / 2 - 70, H * 0.66, 140, 34);
    this._t(g, String(Math.round(alt / 20) * 20).padStart(5, '0'), W / 2, H * 0.66 + 17, 28, C.w, 'center', 700);
    const a = (-90 + 30 + 300 * clamp((alt % 10000) / 10000, 0, 1)) * D2R, R = W * 0.44;
    g.strokeStyle = C.w; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2 + Math.cos(a) * (R - 6), H / 2 + Math.sin(a) * (R - 6)); g.stroke();
  }
}

// Self-contained (does not inherit the F-22 / A400M deck classes): same interface main.js / c17aircraft.js use —
// group, build(), update(dt, s), pointer(type, ray), dragMove(dx, dy), dragEnd(), ctl callbacks, state.pages.
export class C17Cockpit {
  constructor({ fm, body, eye, world }) {
    Object.assign(this, { fm, body, eye, world });
    this.group = new THREE.Group();
    this.group.name = 'c17-pit';
    this.screens = {};
    this.clickables = [];
    this.switches = [];
    this.litMats = [];
    this.buttons = [];
    this.t = 0;
    this.k = 0;
    this.ctl = {};
    this.state = { masterArm: false, panelLights: 0.6, pages: {} };
    this.reach = 2.3;
    this.skyLevel = 0.7; // soft skylight only: 2.2 washed the deck out to flat grey (the env + sun do the rest)
    this.floodLevel = 0.13;
    this.dressOpts = { skin: /^c17-liner$/, plate: 0.52, wear: 0.7 };
  }

  _cyclePanelLights() {
    const v = [0, 0.35, 0.7, 1];
    this.state.panelLights = v[(v.findIndex((x) => x >= this.state.panelLights - 0.01) + 1) % v.length];
    this.ctl.panelLights?.(this.state.panelLights);
  }

  // hover highlight: a soft glow around the control under the mouse
  _hover(c) {
    if (!this.glow) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 6, 32, 32, 32);
      gr.addColorStop(0, 'rgba(160,210,255,0.0)'); gr.addColorStop(0.55, 'rgba(160,210,255,0.55)'); gr.addColorStop(1, 'rgba(160,210,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.glow.renderOrder = 20;
      this.group.add(this.glow);
    }
    if (!c || c.screen) { this.glow.visible = false; return; }
    const box = new THREE.Box3().setFromObject(c.obj), ctr = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    this.glow.position.copy(this.group.worldToLocal(ctr));
    this.glow.scale.setScalar(Math.min(0.12, Math.max(0.03, Math.max(size.x, size.y, size.z) * 1.6)));
    this.glow.visible = true;
  }

  // pointer from the sim: type 'move' | 'down', raycaster from the camera; returns { consumed, cursor, label }
  pointer(type, raycaster) {
    if (!this.group.visible) return { consumed: false };
    const hit = raycaster.intersectObjects(this.clickables.map((c) => c.obj), true)[0];
    if (!hit || hit.distance > this.reach) { this._hover(null); return { consumed: false }; }
    const c = this.clickables.find((k) => { let o = hit.object; while (o) { if (o === k.obj) return true; o = o.parent; } return false; });
    this._hover(c);
    if (!c) return { consumed: false };
    if (type === 'down') {
      if (c.screen) {
        const page = this.state.pages[c.screen];
        const act = this.mfd?.osbHit?.(page, hit.uv.x, 1 - hit.uv.y);
        if (act === 'next' || !act) {
          const list = this.PAGES?.[c.screen] || [];
          if (list.length > 1) this.state.pages[c.screen] = list[(list.indexOf(page) + 1) % list.length];
        } else this.state.osbAct = { screen: c.screen, act };
        this.redraw = c.screen;
      } else if (c.btn) { c.btn.press = 0.12; }
      else if (c.drag) this.dragging = c.drag;
      else c.act?.();
    }
    return { consumed: true, cursor: 'pointer', label: c.label || '' };
  }

  dragMove(dx, dy) {
    if (this.dragging === 'throttle') { this.ctl.throttle?.(-dy * 0.004); return true; }
    return false;
  }
  dragEnd() { this.dragging = null; }

  _draw(name, d) {
    const sc = this.screens[name], page = this.state.pages[name];
    if (!page) return;
    if (this.state.osbAct?.screen === name) { d = { ...d, osb: this.state.osbAct.act }; this.state.osbAct = null; }
    try { this.mfd.draw(sc.ctx, sc.w, sc.h, page, d); } catch (e) { if (!this._mfdErr) console.error('C-17 MFD', name, page, (this._mfdErr = e)); }
    sc.tex.needsUpdate = true;
  }

  build() {
    const g = this.group;
    this.body.add(g);
    g.position.set(0, C17PIT.dy, C17PIT.dz);
    this.masters = [];
    this.levers = {};
    this.ann = null;
    // sections (the FlightGear deck, c17fgdeck.js, replaces some of them)
    // (non-enumerable: lod.js dynamicObjects() would keep every listed part out of the static batching)
    Object.defineProperty(this, 'sec', { value: {}, enumerable: false, writable: true });
    const mark = (k, f) => { const n = g.children.length; f(); this.sec[k] = g.children.slice(n); };
    mark('floor', () => this._floor());
    mark('main', () => this._mainPanel());
    mark('glare', () => this._glareshield());
    mark('hud', () => this._huds());
    mark('ped', () => this._pedestal());
    mark('sides', () => this._sides());
    mark('ovh', () => this._overhead());
    mark('seats', () => this._seats());
    this.sec.cb = this.sec.seats.slice(-1);
    const bb = new THREE.Box3(), sz = new THREE.Vector3();
    g.updateMatrixWorld(true);
    // glass / transparent parts (HUD combiners, visors, display covers) never cast: they put the office in shade
    g.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = !o.material.transparent && bb.setFromObject(o).getSize(sz).length() > 0.12; } });
    const seen = new Set();
    g.traverse((o) => { if (o.isMesh) for (const mt of [].concat(o.material)) if (mt && !seen.has(mt) && mt.envMapIntensity !== undefined && !mt.transparent) { seen.add(mt); mt.envMapIntensity *= 0.5; } });
    // the scene env ignores envMapIntensity unless bound per material (Cockpit._bindSceneEnv): without it the grey
    // panels and black heads all read the same washed mid grey. Deep deck under a roof -> envScale < 1
    this.envScale = 0.8;
    const anchor = this.screens.mfd1.mesh; anchor.frustumCulled = false;
    Cockpit.prototype._bindSceneEnv.call(this, anchor);
    // night: dim warm floods under the glareshield lip (panel) and above the pedestal (ceiling-high lamps lit the
    // lining over the pilots' heads and left hot spots); day: soft skylight through the windows
    this.floods = [[-0.62, 0.84, -14.6], [0.62, 0.84, -14.6], [0, 0.95, -13.95]].map((p) => { const l = new THREE.PointLight(0xffe6c8, 0, 1.4, 2); l.position.set(...p); g.add(l); return l; });
    this.sky = new THREE.PointLight(0xe8f0ff, 0, 3.4, 1.5);
    this.sky.position.set(0, 1.35, -14.7);
    g.add(this.sky);
    this.mfd = new C17Mfd(this.world);
    this.PAGES = C17PAGES;
    for (const s of SCREENS) this.state.pages[s[0]] = C17PAGES[s[0]][0];
    this.redrawAll = true;
  }

  // ---------------- floor, aft bulkhead with the flight deck door, circuit breaker panels ----------------
  _floor() {
    const m = mats(), g = this.group;
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x2b2d2f, roughness: 0.95 });
    microSurface(floorMat, 0.15, 0.6); // rubber floor mat
    const floor = rbox(3.6, 0.04, 3.4, 0.01, floorMat); floor.position.set(0, 0.0, -13.65); g.add(floor);
    const bt = panelTextures({ w: 3.4, h: 2.3, color: '#7d8285', screws: true, px: 900, legends: [{ t: 'FLIGHT DECK DOOR', x: 0, y: 0.75, s: 0.026 }, { t: 'ESCAPE ROPE', x: -1.1, y: 0.62, s: 0.024 }, { t: 'ESCAPE ROPE', x: 1.1, y: 0.62, s: 0.024 }] });
    const bulk = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.3), panelMaterial(bt)); bulk.position.set(0, 1.15, -12.25); bulk.rotation.y = Math.PI; g.add(bulk);
    const door = rbox(0.72, 1.85, 0.05, 0.01, new THREE.MeshStandardMaterial({ color: 0x6d7275, roughness: 0.7, metalness: 0.2 })); door.position.set(0, 0.95, -12.28); g.add(door);
    const handle = rbox(0.03, 0.14, 0.04, 0.008, m.chrome); handle.position.set(0.27, 1.0, -12.32); g.add(handle);
  }

  // ---------------- main instrument panel: 4 MFDs, standby, gear, annunciators ----------------
  _mainPanel() {
    const m = mats(), g = this.group;
    const segs = [
      { name: 'L', w: 0.84, cx: -0.72, rotY: 0.14, screens: ['mfd1', 'mfd2'] },
      { name: 'C', w: 0.6, cx: 0, rotY: 0, screens: ['sadi', 'sasi', 'salt', 'eng1', 'eng2'] },
      { name: 'R', w: 0.84, cx: 0.72, rotY: -0.14, screens: ['mfd3', 'mfd4'] },
    ];
    // display cover glass: black + additive, adds only the sky / sun reflection (the grey semi-opaque pane fogged the
    // displays); update() spreads its specular at night so the floods never show as hot spots
    const glass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.06, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    glass.envMapIntensity = 0.9;
    this._dispGlass = glass;
    const H = PANEL.H;
    this.segs = {};
    for (const sg of segs) {
      const P = new THREE.Group();
      const side = Math.sign(sg.cx), edge = side * 0.3;
      P.position.set(edge, PANEL.y, PANEL.z);
      P.rotation.order = 'YXZ';
      P.rotation.set(PANEL.tilt, sg.rotY, 0);
      g.add(P);
      const off = side * sg.w / 2, lx = (x) => x - sg.cx + off;
      const list = SCREENS.filter((s) => sg.screens.includes(s[0]));
      const holes = list.map(([, x, y, w, h]) => ({ x: lx(x) - off, y, w: w + 0.03, h: h + 0.03, r: 0.006 }));
      const ao = list.map(([, x, y, w, h]) => ({ x: lx(x) - off, y: y - 0.004, w: w + 0.036, h: h + 0.036, r: 0.01, k: 0.9 }));
      const legends = [];
      if (side) {
        const n = side < 0 ? ['PFD', 'ND'] : ['ND', 'PFD'];
        list.forEach(([, x], i) => legends.push({ t: n[i], x: lx(x) - off, y: 0.215, s: 0.0055 }));
        legends.push({ t: side < 0 ? 'PILOT' : 'COPILOT', x: side * 0.3, y: 0.2, s: 0.0055 }, { t: 'CLOCK', x: side * 0.3, y: 0.08, s: 0.004 }, { t: 'CABIN ALT', x: side * 0.3, y: -0.07, s: 0.0038 }, { t: 'FLAP', x: side * 0.3, y: -0.18, s: 0.0038 });
      } else {
        legends.push({ t: 'STANDBY', x: -0.145, y: 0.232, s: 0.0042 }, { t: 'LANDING GEAR', x: 0.25, y: 0.235, s: 0.0038 }, { t: 'UP', x: 0.275, y: 0.15, s: 0.0035 }, { t: 'DN', x: 0.275, y: 0.02, s: 0.0035 });
        legends.push({ t: 'AUTO BRAKE', x: 0.245, y: -0.085, s: 0.0035 }, { t: 'OFF', x: 0.215, y: -0.115, s: 0.0028 }, { t: 'MIN', x: 0.222, y: -0.152, s: 0.0028 }, { t: 'MED', x: 0.245, y: -0.162, s: 0.0028 }, { t: 'MAX', x: 0.268, y: -0.152, s: 0.0028 }, { t: 'RTO', x: 0.278, y: -0.115, s: 0.0028 });
        legends.push({ t: 'CAUTION / ADVISORY', x: 0.09, y: 0.235, s: 0.0038 }, { t: 'ENGINES', x: -0.14, y: -0.145, s: 0.0042 }, { t: 'ENGINE OIL', x: 0.085, y: -0.145, s: 0.0042 }, { t: 'PANEL', x: 0.245, y: -0.24, s: 0.003 });
      }
      const tex = panelTextures({ w: sg.w, h: H, legends, ao, color: GREY, screws: true, px: 1500, shade: { top: 0.25, amount: 0.55 } });
      const face = panelMesh(sg.w, H, 0.04, panelMaterial(tex), { r: 0.015, bevel: 0.003, holes, sideMat: m.dark });
      face.position.set(off, 0, 0);
      P.add(face);
      this.segs[sg.name] = P;
      for (let [name, x, y, w, h, pw, ph] of list) {
        const bz = new THREE.Group(); bz.position.set(lx(x), y, 0.004); P.add(bz);
        const round = name.startsWith('s');
        const bw = w + 0.034, bh = h + 0.034;
        if (!round) bz.add(panelMesh(bw, bh, 0.016, panelMaterial(panelTextures({ w: bw, h: bh, color: '#26292c', screws: false, border: true, px: 900, wear: 0.12 }), { roughness: 0.62 }), { r: 0.007, bevel: 0.002, holes: [{ x: 0, y: 0, w: w + 0.002, h: h + 0.002, r: 0.002 }], sideMat: m.black }));
        const back = new THREE.Mesh(round ? new THREE.CircleGeometry(w / 2 + 0.004, 40) : new THREE.PlaneGeometry(w + 0.006, h + 0.006), m.black); back.position.z = round ? -0.004 : -0.016; bz.add(back);
        pw = pitPx(pw); ph = pitPx(ph);
        const cv = document.createElement('canvas'); cv.width = pw; cv.height = ph;
        const ctx = cv.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, pw, ph);
        const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
        const scr = new THREE.Mesh(round ? new THREE.CircleGeometry(w / 2, 40) : new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, color: new THREE.Color(0.92, 0.92, 0.92) }));
        scr.position.z = round ? -0.001 : -0.009; bz.add(scr);
        if (round) { const rg = new THREE.Mesh(new THREE.TorusGeometry(w / 2 + 0.004, 0.0045, 10, 48), m.black); bz.add(rg); const gl = new THREE.Mesh(new THREE.CircleGeometry(w / 2 + 0.002, 40), glass); gl.position.z = 0.003; gl.renderOrder = 3; bz.add(gl); }
        else { const cover = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.004, h + 0.004), glass); cover.position.z = -0.005; cover.renderOrder = 3; bz.add(cover); }
        this.screens[name] = { cv, ctx, tex: tx, w: pw, h: ph, mesh: scr };
        const lbl = { sadi: 'Yedek ADI', sasi: 'Yedek hız göstergesi', salt: 'Yedek altimetre', eng1: 'Motor göstergeleri: EPR / N1 / N2 / EGT / FF', eng2: 'Motor yağ basıncı / sıcaklığı / miktarı, yakıt' }[name];
        this.clickables.push({ obj: scr, label: lbl || `${name.toUpperCase()} — tıkla: sayfa (PFD / ND / EICAS / FMS / SD); ND üst yarı: menzil`, screen: name });
        if (name.startsWith('mfd')) {
          // bezel keys along the bottom + brightness knob
          for (let i = 0; i < 6; i++) { const k = rbox(0.014, 0.008, 0.004, 0.0015, m.black); k.position.set(-0.06 + i * 0.024, -h / 2 - 0.011, 0.002); bz.add(k); }
          const k = knob(0.006, 0.006); k.group.position.set(w / 2 + 0.01, -h / 2 - 0.011, 0); bz.add(k.group);
        }
      }
    }
    // centre segment hardware
    const Cg = this.segs.C;
    // landing gear lever: wheel-shaped knob on a rod in a slot
    const gearG = new THREE.Group(); gearG.position.set(0.25, 0.085, 0); Cg.add(gearG);
    const slot = rbox(0.016, 0.15, 0.006, 0.003, m.black); slot.position.z = -0.001; gearG.add(slot);
    const gl = new THREE.Group(); gearG.add(gl);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 10), m.chrome); rod.rotation.x = Math.PI / 2; rod.position.z = 0.03; gl.add(rod);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0075, 12, 28), m.white); wheel.position.z = 0.062; gl.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 20), new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff2010, emissiveIntensity: 0, roughness: 0.3 }));
    hub.rotation.x = Math.PI / 2; hub.position.z = 0.062; gl.add(hub);
    this.myGear = gl; this.gearLight = hub.material;
    this.clickables.push({ obj: wheel, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() }, { obj: hub, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() });
    this.gearLamps = [[0.205, 0.2], [0.19, 0.175], [0.22, 0.175]].map(([x, y]) => {
      const lm = new THREE.MeshStandardMaterial({ color: 0x0a1a0c, emissive: 0x30ff50, emissiveIntensity: 0, roughness: 0.25 });
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 3), lm); lamp.rotation.x = Math.PI / 2; lamp.rotation.y = Math.PI; lamp.position.set(x, y, 0.003); Cg.add(lamp);
      return lm;
    });
    // autobrake rotary selector
    const ab = knob(0.012, 0.012); ab.group.position.set(0.245, -0.13, 0); Cg.add(ab.group); this.autobrake = ab; this.autobrakeI = 0; ab.set(-0.9);
    this.clickables.push({ obj: ab.group, label: 'AUTOBRAKE seçici (OFF / MIN / MED / MAX / RTO)', act: () => { this.autobrakeI = (this.autobrakeI + 1) % 5; ab.set(-0.9 + this.autobrakeI * 0.45); } });
    // caution / advisory annunciator panel (canvas, lit cells)
    const ac = document.createElement('canvas'); ac.width = 512; ac.height = 384;
    const at = new THREE.CanvasTexture(ac); at.colorSpace = THREE.SRGBColorSpace; at.anisotropy = 4;
    const aw = 0.15, ah = 0.11;
    // bezel: four bars around the lamp field
    for (const [bw, bh, bx, by] of [[aw + 0.016, 0.008, 0, (ah + 0.008) / 2], [aw + 0.016, 0.008, 0, -(ah + 0.008) / 2], [0.008, ah, (aw + 0.008) / 2, 0], [0.008, ah, -(aw + 0.008) / 2, 0]]) {
      const b = rbox(bw, bh, 0.01, 0.002, m.black); b.position.set(0.09 + bx, 0.165 + by, 0.004); Cg.add(b);
    }
    const annM = new THREE.Mesh(new THREE.PlaneGeometry(aw, ah), new THREE.MeshBasicMaterial({ map: at, toneMapped: false })); annM.position.set(0.09, 0.165, 0.002); Cg.add(annM);
    this.ann = { cv: ac, ctx: ac.getContext('2d'), tex: at, t: 0, mesh: annM };
    this.clickables.push({ obj: annM, label: 'Caution / advisory paneli (tıkla: lamba testi)', act: () => { this.annTest = 2; } });
    // chronometer
    const cc = document.createElement('canvas'); cc.width = cc.height = 256;
    const ct = new THREE.CanvasTexture(cc); ct.colorSpace = THREE.SRGBColorSpace;
    const clock = new THREE.Mesh(new THREE.CircleGeometry(0.03, 32), new THREE.MeshBasicMaterial({ map: ct, toneMapped: false })); clock.position.set(0.245, -0.035, 0.004); Cg.add(clock);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.004, 8, 32), m.black); ring.position.set(0.245, -0.035, 0.006); Cg.add(ring);
    this.clock = { cv: cc, ctx: cc.getContext('2d'), tex: ct, t: 0 };
    // outboard columns of the side segments: clock, cabin altitude and flap position gauges (needles live)
    this.gauges = [];
    for (const sg of ['L', 'R']) {
      const P = this.segs[sg], sx = sg === 'L' ? -1 : 1, X = sx * 0.7;
      for (const [y, kind] of [[0.03, 'clock'], [-0.11, 'cab'], [-0.22, 'flap']]) {
        const gc = document.createElement('canvas'); gc.width = gc.height = 256; const gx = gc.getContext('2d');
        gx.fillStyle = '#0d0e10'; gx.fillRect(0, 0, 256, 256); gx.strokeStyle = '#e8ecec'; gx.fillStyle = '#e8ecec'; gx.lineWidth = 3; gx.textAlign = 'center'; gx.textBaseline = 'middle'; gx.font = `600 20px ${FONT}`;
        for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; gx.beginPath(); gx.moveTo(128 + Math.cos(a) * 110, 128 + Math.sin(a) * 110); gx.lineTo(128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96); gx.stroke(); }
        gx.fillText(kind === 'clock' ? '' : kind === 'cab' ? 'CABIN ALT' : 'FLAPS', 128, 172);
        gx.font = `600 18px ${FONT}`; if (kind === 'flap') { gx.fillText('UP', 60, 60); gx.fillText('1/2', 128, 40); gx.fillText('FULL', 196, 60); }
        const gt = new THREE.CanvasTexture(gc); gt.colorSpace = THREE.SRGBColorSpace;
        const face = new THREE.Mesh(new THREE.CircleGeometry(0.036, 32), new THREE.MeshBasicMaterial({ map: gt, toneMapped: false })); face.position.set(X, y, 0.004); P.add(face);
        const rg = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.0045, 8, 32), m.black); rg.position.set(X, y, 0.006); P.add(rg);
        const nd = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.03, 0.001), m.white); nd.position.set(0, 0.014, 0.0055); const np = new THREE.Group(); np.position.set(X, y, 0); np.add(nd); P.add(np);
        this.gauges.push({ np, kind });
      }
    }
    // panel light knob
    const pk = knob(0.009, 0.009); pk.group.position.set(0.245, -0.215, 0); Cg.add(pk.group); this.panelKnob = pk;
    this.clickables.push({ obj: pk.group, label: 'Panel ışıkları (tıkla: kademe)', act: () => { this._cyclePanelLights(); pk.set(this.state.panelLights * 2.4); } });
  }

  // ---------------- glareshield: AFCS panel, master lights ----------------
  _glareshield() {
    const m = mats(), g = this.group;
    const s = new THREE.Shape();
    s.moveTo(-1.1, 0); s.lineTo(1.1, 0); s.bezierCurveTo(1.1, -0.17, 1.0, -0.36, 0.82, -0.42); s.lineTo(-0.82, -0.42); s.bezierCurveTo(-1.0, -0.36, -1.1, -0.17, -1.1, 0);
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 4, curveSegments: 16 });
    geo.rotateX(Math.PI / 2);
    const hm = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.93, metalness: 0, normalMap: crinkleNormal(40) });
    hm.normalScale.setScalar(0.6); hm.envMapIntensity = 0.3; microSurface(hm, 0.2, 0);
    const hood = new THREE.Mesh(geo, hm); hood.position.set(0, 0.905, -14.8); g.add(hood);
    // light grey padded cover along the top of the glareshield (the real deck's most visible surface)
    const cs = new THREE.Shape();
    cs.moveTo(-1.1, 0); cs.lineTo(1.1, 0); cs.bezierCurveTo(1.1, -0.15, 1.0, -0.33, 0.82, -0.39); cs.lineTo(-0.82, -0.39); cs.bezierCurveTo(-1.0, -0.33, -1.1, -0.15, -1.1, 0);
    const cg = new THREE.ExtrudeGeometry(cs, { depth: 0.012, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.012, bevelSegments: 5, curveSegments: 16 });
    cg.rotateX(Math.PI / 2);
    const cm = new THREE.MeshStandardMaterial({ color: 0x8d9091, roughness: 0.95, metalness: 0, normalMap: crinkleNormal(30) });
    cm.normalScale.setScalar(0.5); cm.envMapIntensity = 0.3; microSurface(cm, 0.15, 0);
    const cover = new THREE.Mesh(cg, cm); cover.position.set(0, 0.925, -14.79); g.add(cover);
    // AFCS control panel on the glareshield's front face
    const F = new THREE.Group(); F.position.set(0, 0.872, -14.772); F.rotation.x = -0.55; g.add(F);
    const fl = [
      { t: 'IAS / MACH', x: -0.34, y: 0.028, s: 0.0042 }, { t: 'HEADING', x: -0.14, y: 0.028, s: 0.0042 }, { t: 'ALTITUDE', x: 0.1, y: 0.028, s: 0.0042 }, { t: 'VERT SPEED', x: 0.31, y: 0.028, s: 0.0042 },
      { t: 'AFCS', x: 0, y: 0.028, s: 0.005 },
    ];
    F.add(panelMesh(0.9, 0.085, 0.04, panelMaterial(panelTextures({ w: 0.9, h: 0.085, legends: fl, color: BLK, screws: true, px: 1800 })), { r: 0.006, bevel: 0.002, sideMat: m.dark }));
    const fc = document.createElement('canvas'); fc.width = 1024; fc.height = 64;
    this.fcu = { cv: fc, ctx: fc.getContext('2d'), tex: new THREE.CanvasTexture(fc), t: 0 };
    this.fcu.tex.colorSpace = THREE.SRGBColorSpace;
    const fw = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.05), new THREE.MeshBasicMaterial({ map: this.fcu.tex, toneMapped: false, transparent: true }));
    fw.position.set(0, 0.006, 0.007); F.add(fw);
    this.afcsBtn = {};
    for (const x of [-0.34, -0.14, 0.1, 0.31]) { const k = knob(0.013, 0.013); k.group.position.set(x + 0.065, -0.02, 0); F.add(k.group); this.clickables.push({ obj: k.group, label: 'AFCS seçici (otopilot yok: gösterge)', act: () => {} }); }
    for (const [t, x] of [['AP', -0.045], ['FD', -0.01], ['A/T', 0.025], ['NAV', -0.44], ['APPR', -0.4], ['ALT HLD', 0.2], ['V/S', 0.4], ['HDG SEL', -0.22]]) {
      const b = pushButton(t, 0.03, 0.016, { lit: '#7dff9a', font: 0.42 }); b.group.position.set(x, -0.012, 0); F.add(b.group); this.buttons.push(b); this.litMats.push(b.mat);
      this.afcsBtn[t] = b;
      this.clickables.push({ obj: b.mesh, label: `AFCS ${t}`, btn: b });
    }
    for (const sx of [-1, 1]) {
      [['MASTER\nWARN', '#ff3a2e', 'warn', 0.6], ['MASTER\nCAUT', '#ffb21e', 'caut', 0.65]].forEach(([t, col, kind, dx]) => {
        const b = pushButton(t, 0.044, 0.03, { color: '#3a3a3a', lit: col, font: 0.32 });
        b.group.position.set(sx * (dx + 0.05), 0.872, -14.768); b.group.rotation.x = -0.55; g.add(b.group);
        this.clickables.push({ obj: b.mesh, label: kind === 'warn' ? 'MASTER WARNING (tıkla: sustur)' : 'MASTER CAUTION (tıkla: sustur)', act: () => { this.ack = new Set(this.lastWarn || []); } });
        this.masters.push({ b, kind });
      });
      // COM radio control head per side (CNC: small amber / green display with frequency + line keys)
      const E = new THREE.Group(); E.position.set(sx * 0.88, 0.872, -14.772); E.rotation.x = -0.55; g.add(E);
      E.add(panelMesh(0.24, 0.085, 0.04, panelMaterial(panelTextures({ w: 0.24, h: 0.085, color: BLK, screws: true, px: 1000, legends: [{ t: sx < 0 ? 'CNC 1' : 'CNC 2', x: 0, y: 0.036, s: 0.004 }, { t: 'COM', x: -0.1, y: 0.02, s: 0.003 }, { t: 'NAV', x: 0.1, y: 0.02, s: 0.003 }, { t: 'UHF', x: -0.1, y: 0.0, s: 0.003 }, { t: 'TAC', x: 0.1, y: 0.0, s: 0.003 }, { t: 'VHF', x: -0.1, y: -0.02, s: 0.003 }, { t: 'ADF', x: 0.1, y: -0.02, s: 0.003 }, { t: 'OFF  BRT', x: -0.085, y: -0.036, s: 0.003 }] })), { r: 0.006, bevel: 0.002, sideMat: m.dark }));
      const rc = document.createElement('canvas'); rc.width = 512; rc.height = 192; const rx = rc.getContext('2d');
      rx.fillStyle = '#060705'; rx.fillRect(0, 0, 512, 192); rx.font = `600 34px ${FONT}`; rx.textBaseline = 'middle';
      rx.fillStyle = '#ffb64a'; rx.textAlign = 'left'; rx.fillText(sx < 0 ? 'COM1' : 'COM2', 20, 40); rx.fillText('STBY', 60, 100); rx.fillText('ACT', 330, 100);
      rx.fillStyle = '#7dff9a'; rx.font = `700 44px ${FONT}`; rx.fillText(sx < 0 ? '120.75' : '275.80', 60, 150); rx.fillText(sx < 0 ? '121.80' : '246.80', 300, 150);
      rx.strokeStyle = '#ffb64a'; rx.lineWidth = 3; rx.strokeRect(290, 118, 190, 60);
      const rt = new THREE.CanvasTexture(rc); rt.colorSpace = THREE.SRGBColorSpace;
      const rs = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.048), new THREE.MeshBasicMaterial({ map: rt, toneMapped: false })); rs.position.set(0, -0.004, 0.003); E.add(rs);
      (this.radioMats ||= []).push(rs.material);
      for (let i = 0; i < 4; i++) for (const kx of [-0.09, 0.09]) { const b = rbox(0.012, 0.006, 0.004, 0.0015, m.black); b.position.set(kx, 0.02 - i * 0.013, 0.002); E.add(b); }
      const k = knob(0.009, 0.009); k.group.position.set(-0.1, -0.036, 0); E.add(k.group);
      const k2 = knob(0.009, 0.009); k2.group.position.set(0.1, -0.036, 0); E.add(k2.group);
    }
  }

  // ---------------- HUD combiners; the first officer's carries live symbology ----------------
  _huds() {
    const m = mats(), g = this.group;
    const gm = new THREE.MeshPhysicalMaterial({ color: 0x9fe8b0, transparent: true, opacity: 0.09, roughness: 0.05, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
    for (const sx of [-1, 1]) {
      const x = sx * 0.62;
      const H = new THREE.Group(); H.position.set(x, 1.23, -14.4); H.rotation.x = -0.1; g.add(H);
      (this.sec.huds ||= []).push(H);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.145), gm); pane.renderOrder = 7; H.add(pane);
      for (const [w, h, px, py] of [[0.2, 0.006, 0, 0.0755], [0.0045, 0.145, -0.098, 0], [0.0045, 0.145, 0.098, 0]]) { const b = rbox(w, h, 0.006, 0.0015, m.dark); b.position.set(px, py, 0); H.add(b); }
      const arm = rbox(0.028, 0.62, 0.028, 0.008, m.dark); arm.position.set(0, 0.38, 0.1); arm.rotation.x = 0.28; arm.userData.hudArm = true; H.add(arm);
      const proj = rbox(0.26, 0.11, 0.22, 0.02, m.dark); proj.position.set(x, 2.0, -14.05); g.add(proj);
      (this.sec.hudProj ||= []).push(proj);
      if (sx > 0) {
        const cv = document.createElement('canvas'); cv.width = 512; cv.height = 392;
        const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
        const sym = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.145), new THREE.MeshBasicMaterial({ map: tx, transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide }));
        sym.position.z = 0.001; sym.renderOrder = 8; H.add(sym);
        this.hud2 = { cv, ctx: cv.getContext('2d'), tex: tx, t: 0 };
      }
    }
  }

  // ---------------- centre console ----------------
  _pedestal() {
    const m = mats(), g = this.group;
    const P = new THREE.Group(); P.position.set(0, 0.32, -13.84); g.add(P);
    const sideTex = panelTextures({ w: 0.5, h: 0.5, color: '#303336', screws: false, border: false, wear: 0.05, px: 600 });
    const body = rbox(0.52, 0.5, 1.7, 0.015, panelMaterial(sideTex, { roughness: 0.8 })); body.position.set(0, -0.25, 0); P.add(body);
    const lay = (z, len, legends, build, w = 0.5) => {
      const pg = new THREE.Group(); pg.rotation.x = -Math.PI / 2; pg.position.set(0, 0.002, z);
      build?.(pg);
      const ao = pg.children.map((c) => ({ x: c.position.x, y: c.position.y, d: 0.014, r: 0.007, k: 0.85 }));
      pg.add(panelMesh(w, len, 0.006, panelMaterial(panelTextures({ w, h: len, legends, ao, color: PED, screws: true, px: 1800 })), { r: 0.004, bevel: 0.0015, sideMat: m.dark }));
      P.add(pg); return pg;
    };
    // MCD keyboards (front)
    lay(-0.72, 0.3, [{ t: 'MCD 1', x: -0.12, y: 0.135, s: 0.005 }, { t: 'MCD 2', x: 0.12, y: 0.135, s: 0.005 }], (pg) => {
      for (const sx of [-1, 1]) {
        const mc = document.createElement('canvas'); mc.width = 512; mc.height = 180; const mx = mc.getContext('2d');
        mx.fillStyle = '#030503'; mx.fillRect(0, 0, 512, 180); mx.fillStyle = '#62f07c'; mx.font = '600 22px "Consolas", monospace'; mx.textBaseline = 'top';
        (sx < 0 ? ['NAV SENSORS     1/2', 'EGI 1   FOM 1   NAV', 'EGI 2   FOM 1   NAV', 'GPS     ALIGNED', '<RETURN      INDEX>'] : ['MISSION INIT    1/3', 'CARGO  8 PLT  41.2T', 'DZ A   AIRDROP  CDS', 'CARP   1500FT 180KT', '<RETURN       EXEC>']).forEach((l, i) => mx.fillText(l, 14, 10 + i * 33));
        const mt = new THREE.CanvasTexture(mc); mt.colorSpace = THREE.SRGBColorSpace;
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.06), new THREE.MeshBasicMaterial({ map: mt, toneMapped: false })); scr.position.set(sx * 0.12, 0.085, 0.0035); pg.add(scr);
        (this.radioMats ||= []).push(scr.material);
        for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) { const k = rbox(0.02, 0.016, 0.006, 0.002, m.black); k.position.set(sx * 0.12 - 0.075 + c * 0.025, 0.02 - r * 0.021, 0.003); pg.add(k); }
        for (let i = 0; i < 6; i++) { const k = rbox(0.016, 0.01, 0.005, 0.002, m.dark); k.position.set(sx * 0.12 - 0.075 + i * 0.03, -0.085, 0.003); pg.add(k); }
      }
    });
    // throttle quadrant: four tall levers, MAX / MCT / CLB / IDLE / REV marks, reverse latches on top
    const tq = lay(-0.37, 0.36, [{ t: 'MAX', x: 0.2, y: 0.13, s: 0.0045 }, { t: 'MCT', x: 0.2, y: 0.075, s: 0.0045 }, { t: 'CLB', x: 0.2, y: 0.02, s: 0.0045 }, { t: 'IDLE', x: 0.2, y: -0.09, s: 0.0045 }, { t: 'REV', x: 0.2, y: -0.15, s: 0.0045 },
      { t: '1', x: -0.105, y: 0.165, s: 0.005 }, { t: '2', x: -0.035, y: 0.165, s: 0.005 }, { t: '3', x: 0.035, y: 0.165, s: 0.005 }, { t: '4', x: 0.105, y: 0.165, s: 0.005 }], (pg) => {
      for (const x of [-0.105, -0.035, 0.035, 0.105]) { const sl = rbox(0.014, 0.28, 0.004, 0.003, m.black); sl.position.set(x, 0, 0); pg.add(sl); }
      const fr = rbox(0.3, 0.3, 0.008, 0.004, m.dark); fr.position.set(0, 0, -0.003); pg.add(fr);
    });
    const lever = new THREE.MeshStandardMaterial({ color: 0x8e9398, roughness: 0.38, metalness: 0.85 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x1f2124, roughness: 0.85, metalness: 0.05 });
    microSurface(lever, 0.35, 0); microSurface(grip, 0.25, 0.4); // handling marks / worn grips
    this.levers.thr = [-0.105, -0.035, 0.035, 0.105].map((x, i) => {
      const piv = new THREE.Group(); piv.position.set(x, -0.03, -0.02); tq.add(piv);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.21), lever); arm.position.z = 0.105; piv.add(arm);
      const hd = new THREE.Group(); hd.position.z = 0.215; piv.add(hd);
      const head = rbox(0.034, 0.07, 0.03, 0.01, grip); hd.add(head);
      const latch = rbox(0.028, 0.012, 0.022, 0.004, m.chrome); latch.position.set(0, 0.03, 0.01); hd.add(latch); // reverse-thrust latch lever
      const num = pushButton(String(i + 1), 0.016, 0.012, { lit: '#ffffff', font: 0.6 }); num.group.position.set(0, -0.015, 0.016); hd.add(num.group);
      this.clickables.push({ obj: head, label: `Gaz kolu ${i + 1} (sürükle · R / F)`, drag: 'throttle' }, { obj: latch, label: 'Ters itki mandalı (yerde: gaz rölanti + spoiler)', drag: 'throttle' });
      return piv;
    });
    // spoiler lever (left) and flap lever (right) with detent plates
    const det = (sx, legends) => lay(-0.03, 0.26, legends, (pg) => { const sl = rbox(0.012, 0.2, 0.004, 0.003, m.black); sl.position.set(sx * 0.2, -0.01, 0); pg.add(sl); }, 0.5);
    det(-1, [{ t: 'SPOILERS', x: -0.2, y: 0.115, s: 0.0045 }, { t: 'RET', x: -0.155, y: 0.07, s: 0.0035 }, { t: 'ARM', x: -0.155, y: 0.03, s: 0.0035 }, { t: '1/2', x: -0.155, y: -0.03, s: 0.0035 }, { t: 'FULL', x: -0.155, y: -0.09, s: 0.0035 },
      { t: 'FLAPS', x: 0.2, y: 0.115, s: 0.0045 }, { t: 'UP', x: 0.245, y: 0.07, s: 0.0035 }, { t: '1/2', x: 0.245, y: 0.02, s: 0.0035 }, { t: '3/4', x: 0.245, y: -0.03, s: 0.0035 }, { t: 'FULL', x: 0.245, y: -0.09, s: 0.0035 },
      { t: 'STAB TRIM', x: 0, y: 0.1, s: 0.0045 }, { t: 'NOSE UP', x: 0, y: 0.05, s: 0.0035 }, { t: 'NOSE DN', x: 0, y: -0.09, s: 0.0035 }]);
    const mkLever = (x, z, col, label, ctl) => {
      const piv = new THREE.Group(); piv.position.set(x, 0.0, z); P.add(piv);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.12, 0.01), lever); arm.position.y = 0.06; piv.add(arm);
      const h = rbox(0.036, 0.022, 0.05, 0.007, col); h.position.y = 0.125; piv.add(h);
      this.clickables.push({ obj: h, label, act: ctl });
      return piv;
    };
    this.levers.flap = mkLever(0.2, 0.0, m.white, 'Flap kolu: UP / 1/2 / 3/4 / FULL (FBW: takımla birlikte otomatik)', () => {});
    this.levers.sb = mkLever(-0.2, 0.0, grip, 'Spoiler kolu (N): RET / ARM / 1/2 / FULL', () => {});
    // stab trim wheel between them
    const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 32), m.black); tw.rotation.z = Math.PI / 2; tw.position.set(0, 0.02, -0.03); P.add(tw); this.trimWheel = tw;
    // parking brake T-handle, ramp / door, radios (rear)
    this.sec.rampPlate = lay(0.27, 0.34, [{ t: 'PARKING BRAKE', x: -0.14, y: 0.14, s: 0.0045 }, { t: 'PULL', x: -0.14, y: 0.11, s: 0.0035 }, { t: 'CARGO DOOR / RAMP', x: 0.11, y: 0.14, s: 0.0045 }, { t: 'OPEN', x: 0.16, y: 0.1, s: 0.0035 }, { t: 'CLOSE', x: 0.16, y: 0.04, s: 0.0035 },
      { t: 'VHF 1', x: -0.13, y: -0.04, s: 0.0045 }, { t: 'VHF 2', x: 0.13, y: -0.04, s: 0.0045 }, { t: 'INTERPHONE', x: 0, y: -0.13, s: 0.004 }], (pg) => {
      const pb = new THREE.Group(); pb.position.set(-0.14, 0.07, 0); pg.add(pb);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.03, 10), m.chrome); stem.rotation.x = Math.PI / 2; stem.position.z = 0.015; pb.add(stem);
      const pbh = rbox(0.07, 0.022, 0.025, 0.008, m.black); pbh.position.z = 0.035; pb.add(pbh);
      this.parkHandle = pb;
      this.clickables.push({ obj: pbh, label: 'Park freni (V)', act: () => this.ctl.parking?.() });
      const ramp = toggleSwitch([-0.5, 0.5], 0); ramp.group.position.set(0.11, 0.07, 0); ramp.group.scale.setScalar(1.7); pg.add(ramp.group); this.switches.push(ramp); this.baySwitch = ramp;
      this.clickables.push({ obj: ramp.group, label: 'Kargo kapısı / rampa (M)', act: () => this.ctl.bay?.() });
      const gd = guard(); gd.position.set(0.11, 0.07, 0); gd.scale.setScalar(1.7); pg.add(gd);
      for (const sx of [-1, 1]) {
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.024), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0xffb64a, emissiveIntensity: 0.3, roughness: 0.3 })); scr.position.set(sx * 0.13, -0.075, 0.002); pg.add(scr);
        for (let i = 0; i < 3; i++) { const k = knob(0.008, 0.009); k.group.position.set(sx * 0.13 - 0.035 + i * 0.035, -0.115, 0); pg.add(k.group); }
      }
      const k = knob(0.01, 0.01); k.group.position.set(0, -0.15, 0); pg.add(k.group);
    });
  }

  // ---------------- centre sticks, side consoles ----------------
  _sides() {
    const m = mats(), g = this.group;
    const sideTex = panelTextures({ w: 0.3, h: 1.2, color: '#303336', screws: false, border: false, wear: 0.05, px: 600 });
    this.sticks = [];
    this.tillers = [];
    const grip = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.88, metalness: 0.02 });
    microSurface(grip, 0.25, 0.4);
    for (const sx of [-1, 1]) {
      // centre stick on the floor in front of the seat: boot, column, grip with trim hat and trigger
      const base = new THREE.Group(); base.position.set(sx * 0.62, 0.04, -14.32); g.add(base);
      const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.07, 20), m.rubber); boot.position.y = 0.035; base.add(boot);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.006, 8, 24), m.dark); ring.rotation.x = Math.PI / 2; ring.position.y = 0.004; base.add(ring);
      const stick = new THREE.Group(); stick.position.y = 0.05; base.add(stick);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.42, 16), m.metal); col.position.y = 0.21; col.rotation.x = 0.06; stick.add(col);
      const prof = [[0, 0], [0.02, 0], [0.024, 0.03], [0.027, 0.08], [0.025, 0.12], [0.016, 0.14], [0, 0.145]].map(([x, y]) => new THREE.Vector2(x, y));
      const gr = new THREE.Mesh(new THREE.LatheGeometry(prof, 24), grip); gr.position.set(0, 0.4, -0.02); gr.rotation.x = -0.3; gr.scale.set(1, 1.1, 1.25); stick.add(gr);
      const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.007, 12), m.chrome); hat.position.set(sx * 0.012, 0.552, -0.06); stick.add(hat);
      const trig = rbox(0.012, 0.03, 0.008, 0.003, m.red); trig.position.set(0, 0.47, -0.045); trig.rotation.x = -0.3; stick.add(trig);
      const rel = rbox(0.016, 0.01, 0.014, 0.003, m.red); rel.position.set(0, 0.538, -0.04); stick.add(rel);
      const clip = rbox(0.11, 0.075, 0.008, 0.004, m.dark); clip.position.set(0, 0.47, 0.05); clip.rotation.x = -0.5; stick.add(clip);
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.066), new THREE.MeshStandardMaterial({ color: 0xe6e4d8, roughness: 0.95 })); sheet.position.set(0, 0.473, 0.0545); sheet.rotation.x = -0.5; stick.add(sheet);
      this.sticks.push(stick);
      // side console: tiller forward, armrest, oxygen mask box
      const D = new THREE.Group(); D.position.set(sx * 1.08, 0.5, -13.95); g.add(D);
      const body = rbox(0.32, 0.5, 1.4, 0.015, panelMaterial(sideTex, { roughness: 0.8 })); body.position.y = -0.25; D.add(body);
      const top = new THREE.Group(); top.rotation.x = -Math.PI / 2; top.position.y = 0.002; D.add(top);
      top.add(panelMesh(0.3, 1.38, 0.006, panelMaterial(panelTextures({ w: 0.3, h: 1.38, color: GREY2, screws: true, px: 1400, legends: [{ t: 'NOSE WHEEL STEERING', x: 0, y: 0.6, s: 0.005 }, { t: 'OXYGEN', x: 0, y: -0.48, s: 0.0055 }, { t: 'LIGHTING', x: 0, y: 0.1, s: 0.005 }] })), { r: 0.004, bevel: 0.0015, sideMat: m.dark }));
      const til = new THREE.Group(); til.position.set(-sx * 0.02, 0.03, -0.52); D.add(til);
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.016, 24), m.black); til.add(tw);
      const th = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.045, 10), grip); th.position.set(0.036, 0.028, 0); til.add(th);
      this.tillers.push(til);
      for (let i = 0; i < 3; i++) { const k = knob(0.011, 0.011); k.group.position.set(-0.08 + i * 0.08, 0.1, 0); top.add(k.group); }
      const arm = rbox(0.1, 0.06, 0.34, 0.03, (() => { const a = new THREE.MeshStandardMaterial({ color: 0x3b3833, roughness: 0.95 }); microSurface(a, 0.1, 0.7); return a; })()); arm.position.set(-sx * 0.02, 0.1, 0.18); D.add(arm);
      const oxy = rbox(0.14, 0.06, 0.14, 0.01, m.dark); oxy.position.set(0, 0.03, 0.5); D.add(oxy);
    }
  }

  // ---------------- overhead: toggle-switch panels ----------------
  _overhead() {
    const m = mats(), g = this.group;
    const O = new THREE.Group(); O.position.set(0, OVH.y, OVH.z); O.rotation.x = Math.PI / 2 - OVH.tilt; g.add(O);
    this.sec.overhead = O;
    const W = 0.9, L = 1.12;
    const L_ = (t, x, y, s = 0.0042, box = false) => ({ t, x, y, s, box });
    const legends = [
      L_('ENGINE START', -0.2, 0.52, 0.0055, true), L_('IGNITION', 0.3, 0.52, 0.0055, true), L_('OFF', 0.25, 0.4, 0.003), L_('NORM', 0.3, 0.46, 0.003), L_('CONT', 0.35, 0.4, 0.003),
      L_('1', -0.33, 0.47), L_('2', -0.245, 0.47), L_('3', -0.155, 0.47), L_('4', -0.07, 0.47), L_('START', -0.4, 0.44, 0.0035), L_('OFF', -0.4, 0.39, 0.0035),
      L_('ELECTRICAL', -0.2, 0.31, 0.0055, true), L_('BAT', -0.38, 0.265), L_('GEN 1', -0.28, 0.265), L_('GEN 2', -0.2, 0.265), L_('GEN 3', -0.12, 0.265), L_('GEN 4', -0.04, 0.265), L_('APU GEN', 0.05, 0.265),
      L_('APU', 0.3, 0.31, 0.0055, true), L_('MASTER', 0.22, 0.265), L_('START', 0.32, 0.265), L_('BLEED', 0.4, 0.265),
      L_('FUEL', 0, 0.09, 0.0055, true), L_('PUMPS', -0.3, 0.05), L_('1 AFT', -0.36, 0.015, 0.0032), L_('1 FWD', -0.28, 0.015, 0.0032), L_('2 AFT', -0.2, 0.015, 0.0032), L_('2 FWD', -0.12, 0.015, 0.0032),
      L_('3 FWD', 0.12, 0.015, 0.0032), L_('3 AFT', 0.2, 0.015, 0.0032), L_('4 FWD', 0.28, 0.015, 0.0032), L_('4 AFT', 0.36, 0.015, 0.0032), L_('CROSSFEED', 0, -0.03, 0.0035),
      L_('EXTERIOR LIGHTS', 0, -0.16, 0.0055, true), L_('NAV', -0.36, -0.205), L_('BEACON', -0.26, -0.205), L_('STROBE', -0.16, -0.205), L_('LAND L', -0.05, -0.205), L_('LAND R', 0.05, -0.205), L_('TAXI', 0.15, -0.205), L_('FORM', 0.26, -0.205), L_('LOGO', 0.36, -0.205),
      L_('ANTI-ICE', -0.28, -0.33, 0.005, true), L_('PRESSURIZATION', 0.05, -0.33, 0.005, true), L_('HYDRAULICS', 0.35, -0.33, 0.005, true),
      L_('WING', -0.37, -0.375), L_('ENG', -0.3, -0.375), L_('PITOT', -0.22, -0.375), L_('WSHLD', -0.14, -0.375), L_('AUTO', -0.03, -0.375), L_('MAN', 0.08, -0.375), L_('DUMP', 0.17, -0.375), L_('1', 0.27, -0.375), L_('2', 0.33, -0.375), L_('3', 0.39, -0.375), L_('4', 0.45, -0.375),
      L_('INTERIOR LIGHTS', -0.2, -0.46, 0.0045, true), L_('EMERGENCY', 0.25, -0.46, 0.0045, true),
    ];
    O.add(panelMesh(W, L, 0.05, panelMaterial(panelTextures({ w: W, h: L, legends, color: '#6d7378', screws: true, px: 1800, shade: { top: 0.5, amount: 0.4 } })), { r: 0.01, bevel: 0.003, sideMat: m.dark }));
    const sw = (x, y, label, act, scale = 1.45) => {
      const s = toggleSwitch([-0.5, 0.5], 0); s.group.position.set(x, y, 0); s.group.scale.setScalar(scale); O.add(s.group); this.switches.push(s);
      if (label) this.clickables.push({ obj: s.group, label, act: act || (() => { s.set(s.i ? 0 : 1); }) });
      return s;
    };
    const lamp = (t, x, y, lit, w = 0.03, h = 0.014) => { const b = pushButton(t, w, h, { color: '#8a8f93', lit, font: 0.5 }); b.group.position.set(x, y, 0); O.add(b.group); return b; };
    this.ob = {};
    // engine start: four switches with START lamps + ignition selector
    this.engSw = [-0.33, -0.245, -0.155, -0.07].map((x, i) => sw(x, 0.42, `ENGINE START ${i + 1} (APU havası gerekir · otomatik: Ctrl+E)`, () => this.ctl.engineSw?.(i)));
    this.ob.startL = [-0.33, -0.245, -0.155, -0.07].map((x) => lamp('START', x, 0.365, '#7dff9a'));
    const ign = knob(0.014, 0.014); ign.group.position.set(0.3, 0.43, 0); O.add(ign.group);
    // electrical
    this.battSw = sw(-0.38, 0.22, 'BAT (akü)', () => this.ctl.battery?.());
    this.ob.gen = [-0.28, -0.2, -0.12, -0.04].map((x, i) => sw(x, 0.22, `GEN ${i + 1} (motor çalışınca devrede)`));
    this.ob.apuGenSw = sw(0.05, 0.22, 'APU GEN');
    this.ob.batL = lamp('ON', -0.38, 0.165, '#7dff9a');
    this.ob.genL = [-0.28, -0.2, -0.12, -0.04].map((x) => lamp('OFF', x, 0.165, '#ffa21e'));
    this.ob.apuGenL = lamp('ON', 0.05, 0.165, '#7dff9a');
    // APU
    this.jfsSw = sw(0.22, 0.22, 'APU MASTER (APU çalıştır / kapat)', () => this.ctl.apu?.());
    const apuStart = pushButton('START', 0.034, 0.02, { lit: '#7dff9a', font: 0.42 }); apuStart.group.position.set(0.32, 0.215, 0); O.add(apuStart.group); this.buttons.push(apuStart);
    this.clickables.push({ obj: apuStart.mesh, label: 'APU START', act: () => this.ctl.apu?.() });
    this.ob.apuStart = apuStart;
    this.ob.apuL = lamp('AVAIL', 0.32, 0.165, '#7dff9a');
    this.ob.apuBleed = sw(0.4, 0.22, 'APU BLEED');
    // fuel pumps (8) + crossfeed valves
    this.ob.pumps = [-0.36, -0.28, -0.2, -0.12, 0.12, 0.2, 0.28, 0.36].map((x, i) => sw(x, -0.02, `Yakıt pompası ${i + 1}`));
    this.ob.pumpL = [-0.36, -0.28, -0.2, -0.12, 0.12, 0.2, 0.28, 0.36].map((x) => lamp('PRESS', x, -0.075, '#ffa21e', 0.03, 0.012));
    for (const x of [-0.04, 0.04]) { const k = knob(0.012, 0.012); k.group.position.set(x, -0.06, 0); O.add(k.group); }
    // exterior lights
    this.ob.nav = sw(-0.36, -0.245, 'NAV ışıkları (L)', () => this.ctl.lights?.());
    this.ob.beacon = sw(-0.26, -0.245, 'BEACON (L ile birlikte)', () => this.ctl.lights?.());
    this.ob.strobe = sw(-0.16, -0.245, 'STROBE (L ile birlikte)', () => this.ctl.lights?.());
    this.ob.landL = sw(-0.05, -0.245, 'İniş farı sol (Shift+L)', () => this.ctl.landLight?.());
    this.ob.landR = sw(0.05, -0.245, 'İniş farı sağ (Shift+L)', () => this.ctl.landLight?.());
    this.ob.taxi = sw(0.15, -0.245, 'Taksi farı (Shift+L)', () => this.ctl.landLight?.());
    const fk = knob(0.012, 0.012); fk.group.position.set(0.26, -0.25, 0); O.add(fk.group);
    this.ob.logo = sw(0.36, -0.245, 'LOGO ışığı (L ile birlikte)', () => this.ctl.lights?.());
    // anti-ice, pressurisation, hydraulics (decorative toggles + rotary)
    for (const x of [-0.37, -0.3, -0.22, -0.14]) sw(x, -0.41, 'Anti-ice');
    const pk = knob(0.013, 0.013); pk.group.position.set(-0.03, -0.42, 0); O.add(pk.group);
    for (const x of [0.08, 0.17]) sw(x, -0.41, 'Kabin basınçlandırma');
    for (const x of [0.27, 0.33, 0.39, 0.45]) sw(x, -0.41, 'Hidrolik pompa');
    // interior lights knobs, emergency switches
    for (const x of [-0.33, -0.25, -0.17, -0.09]) { const k = knob(0.011, 0.011); k.group.position.set(x, -0.51, 0); O.add(k.group); }
    this.clickables.push({ obj: O.children[O.children.length - 4], label: 'Panel ışıkları (tıkla: kademe)', act: () => this._cyclePanelLights() });
    for (const x of [0.17, 0.25, 0.33]) { const s = sw(x, -0.51, 'Acil durum'); const gd = guard(); gd.position.set(x, -0.51, 0); gd.scale.setScalar(1.9); O.add(gd); void s; }
    // fire handles along the forward edge of the overhead (pull = decorative)
    this.fire = [-0.3, -0.1, 0.1, 0.3].map((x, i) => {
      const b = pushButton(`ENG ${i + 1}\nFIRE`, 0.064, 0.034, { color: '#5a5a5a', lit: '#ff3a2e', font: 0.34 }); b.group.position.set(x, -0.6 + 0.04, 0); O.add(b.group); return b;
    });
    // the rest of the systems (bleed air, pressurisation, oxygen, wipers, probes, defensive systems, cargo): rows of
    // toggle switches and small lit legends, decorative and static (merged into a few draw calls by batchStatic)
    const taken = (x, y) => O.children.some((c) => Math.abs(c.position.x - x) < 0.028 && Math.abs(c.position.y - y) < 0.03);
    const deco = new THREE.Group(); O.add(deco);
    for (const y of [0.5, 0.315, 0.12, -0.13, -0.3, -0.46]) {
      for (let x = -0.42; x <= 0.421; x += 0.06) {
        if (taken(x, y)) continue;
        const k = (Math.round(x * 100) + Math.round(y * 100)) % 3;
        if (k === 0) { const t = toggleSwitch([-0.5, 0.5], (Math.round(x * 50) & 1)); t.group.position.set(x, y, 0); t.group.scale.setScalar(1.3); t.update(1); deco.add(t.group); }
        else if (k === 1) { const b = pushButton('ON', 0.026, 0.016, { color: '#8a8f93', font: 0.5 }); b.group.position.set(x, y, 0); deco.add(b.group); }
        else { const kn = knob(0.0085, 0.009); kn.group.position.set(x, y, 0); kn.set(((x * 37) % 1.5)); deco.add(kn.group); }
      }
    }
    legends.length = 0;
    this.navSw = this.ob.nav; this.acSw = this.ob.beacon; this.ldgSw = this.ob.landL;
  }

  // ---------------- seats (blue-grey covers), pedals, visors ----------------
  _seats() {
    const m = mats(), g = this.group;
    const qc = document.createElement('canvas'); qc.width = 256; qc.height = 384;
    const qx = qc.getContext('2d'); qx.fillStyle = '#56616d'; qx.fillRect(0, 0, 256, 384);
    for (let i = 0; i < 5000; i++) { qx.fillStyle = `rgba(${120 + Math.random() * 60},${135 + Math.random() * 60},${150 + Math.random() * 60},0.09)`; qx.fillRect(Math.random() * 256, Math.random() * 384, 3, 2); }
    const qt = new THREE.CanvasTexture(qc); qt.colorSpace = THREE.SRGBColorSpace;
    const cush = new THREE.MeshStandardMaterial({ map: qt, roughness: 1 });
    const frame = new THREE.MeshStandardMaterial({ color: 0x5a6065, roughness: 0.55, metalness: 0.35 });
    microSurface(cush, 0.1, 0.8); microSurface(frame, 0.3, 0); // fabric grain, worn seat frame
    const seat = (x, z, s = 1) => {
      const S = new THREE.Group(); S.position.set(x, 0.02, z); S.scale.setScalar(s); g.add(S);
      const post = rbox(0.14, 0.4, 0.3, 0.02, frame); post.position.set(0, 0.2, 0.05); S.add(post);
      const rail = rbox(0.5, 0.05, 0.6, 0.01, m.dark); rail.position.set(0, 0.03, 0.05); S.add(rail);
      const pan = rbox(0.52, 0.11, 0.52, 0.04, cush); pan.position.set(0, 0.45, -0.05); S.add(pan);
      const back = rbox(0.52, 0.78, 0.13, 0.05, cush); back.position.set(0, 0.88, 0.22); back.rotation.x = -0.16; S.add(back);
      const wing = (sx) => { const w = rbox(0.06, 0.5, 0.2, 0.02, cush); w.position.set(sx * 0.24, 0.85, 0.14); w.rotation.x = -0.16; S.add(w); };
      wing(-1); wing(1);
      const head = rbox(0.32, 0.24, 0.13, 0.05, cush); head.position.set(0, 1.4, 0.3); head.rotation.x = -0.16; S.add(head);
      for (const sx of [-1, 1]) { const ar = rbox(0.06, 0.05, 0.36, 0.02, frame); ar.position.set(sx * 0.3, 0.64, 0.02); S.add(ar); }
      return S;
    };
    seat(-0.62, -13.55); seat(0.62, -13.55); seat(0, -12.75, 0.9);
    this.pedals = [];
    for (const sx of [-0.62, 0.62]) for (const px of [-0.11, 0.11]) {
      const p = new THREE.Group(); p.position.set(sx + px, 0.12, -14.62); g.add(p);
      const pad = rbox(0.09, 0.17, 0.025, 0.01, m.rubber); pad.rotation.x = -0.5; p.add(pad);
      this.pedals.push({ p, sgn: px < 0 ? -1 : 1, z0: -14.62 });
    }
    for (const sx of [-1, 1]) { const v = rbox(0.42, 0.006, 0.22, 0.004, new THREE.MeshStandardMaterial({ color: 0x1a2a20, transparent: true, opacity: 0.6, roughness: 0.3 })); v.position.set(sx * 0.62, 1.62, -14.75); v.rotation.x = 0.5; g.add(v); }
    // circuit breaker panel on the ceiling aft of the overhead (one instanced mesh)
    const cbW = 1.3, cbL = 0.6;
    const cb = panelMesh(cbW, cbL, 0.03, panelMaterial(panelTextures({ w: cbW, h: cbL, color: '#2c2f32', screws: true, px: 900, legends: [{ t: 'BATTERY BUS', x: -0.45, y: 0.27, s: 0.004 }, { t: 'DC EMERGENCY', x: 0, y: 0.27, s: 0.004 }, { t: 'AC TRANSFER', x: 0.45, y: 0.27, s: 0.004 }] })), { r: 0.01, bevel: 0.003, sideMat: m.dark });
    const CB = new THREE.Group(); CB.position.set(0, 2.12, -13.2); CB.rotation.x = Math.PI / 2 - 0.3; g.add(CB); CB.add(cb);
    const rows = 7, cols = 26, inst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.014, 10), m.black, rows * cols);
    const mt = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), sc = new THREE.Vector3(1, 1, 1);
    let k = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { mt.compose(new THREE.Vector3(-0.6 + c * 0.048, 0.22 - r * 0.07, 0.007), q, sc); inst.setMatrixAt(k++, mt); }
    inst.instanceMatrix.needsUpdate = true; CB.add(inst);
  }

  // ---------------- per frame ----------------
  // FlightGear C-17 deck (c17fgdeck.js): replaces the procedural panel / glareshield / pedestal / seats / consoles
  async loadFG() {
    const { loadC17FG, C17FG } = await import('./c17fgdeck.js');
    if (this.parkHandle) this.parkHandle.parent?.remove(this.parkHandle);
    await loadC17FG(this);
    this.fgCut = C17FG.cut;
    this.fgEye = C17FG.eye;
    return this.fg;
  }

  update(dt, s) {
    if (s.cockpit) s.cockpit.rev = s.rev ?? 0;
    this._s = s;
    const fm = this.fm, cs = s.ctlState || {}, d = s.cockpit || {};
    const power = s.power !== false;
    // gear lights (three greens / red in transit)
    if (this.gearLight) this.gearLight.emissiveIntensity = fm.gearPos > 0.01 && fm.gearPos < 0.99 ? 3 : 0;
    const transit = fm.gearPos > 0.01 && fm.gearPos < 0.99, down = fm.gearPos >= 0.99;
    for (const lm of this.gearLamps || []) {
      lm.emissive.setHex(transit ? 0xff2a1a : 0x30ff50);
      lm.emissiveIntensity = power ? (transit ? 2.2 : down ? 1.6 : 0) : 0;
      lm.color.setHex(transit ? 0x2a0a08 : 0x0a1a0c);
    }
    // master warning / caution: flash until acknowledged (a new message re-arms them)
    const warn = d.warn || s.warn || [];
    this.lastWarn = warn;
    const redRe = /PULL UP|FIRE|ENGINE|OVERSPEED/;
    const fresh = warn.filter((w) => !(this.ack && this.ack.has(w)));
    if (this.ack && warn.length === 0) this.ack = null;
    const blink = ((s.simTime ?? 0) * 2.5) % 1 < 0.6;
    for (const { b, kind } of this.masters) b.mat.emissiveIntensity = fresh.some((w) => (kind === 'warn') === redRe.test(w)) && blink ? 2.5 : 0;
    if (this.parkHandle) this.parkHandle.position.z = cs.parking ? 0.018 : 0;
    this.baySwitch.set(cs.bay ? 1 : 0);
    this.navSw?.set(cs.lights ? 1 : 0); this.acSw?.set(cs.lights ? 1 : 0); this.ldgSw?.set(cs.landLight ? 1 : 0);
    {
      const es0 = cs.engStates || [];
      this.engSw.forEach((sw, i) => sw.set(es0[i] ? (es0[i] !== 'off' ? 1 : 0) : cs.engRunning ? 1 : 0));
      this.jfsSw.set((cs.apu ?? 'off') !== 'off' ? 1 : 0);
      this.battSw.set(cs.battery ? 1 : 0);
    }
    for (const sw of this.switches) sw.update(dt);
    for (const b of this.buttons) { if (b.press > 0) { b.press -= dt; b.mesh.position.z = 0.0013; } else b.mesh.position.z = 0.0025; }
    // panel lighting: legends glow at night, flood lights, display dimming; daylight fill through the windows
    const pl = this.state.panelLights * (s.night ? 1 : 0.15);
    for (const mt of this.litMats) mt.emissiveIntensity = power ? pl * (s.night ? 2.5 : 1.2) : 0;
    if (!this._litPanels) { this._litPanels = []; this.group.traverse((o) => { if (o.isMesh) for (const mt of [].concat(o.material)) if (mt?.userData?.panelLit) this._litPanels.push(mt); }); }
    for (const mt of this._litPanels) mt.emissiveIntensity = power ? pl * (s.night ? 3 : 1) : 0;
    const dim = s.night ? 0.35 + 0.65 * this.state.panelLights : 0.92;
    if (this._scrDim !== dim) { this._scrDim = dim; for (const sc of Object.values(this.screens)) sc.mesh.material.color.setScalar(dim); }
    for (const l of this.floods) l.intensity = s.night && power ? this.state.panelLights * this.floodLevel : 0;
    if (this._dispGlass) this._dispGlass.roughness = s.night ? 0.3 : 0.06;
    this.sky.intensity = s.night ? 0 : this.skyLevel * clamp((this.world?.sunDirection?.y ?? 0.5) * 2, 0.25, 1);
    this._displays(dt, s.cockpit, power);
    // sticks, pedals, tillers, levers
    for (const st of this.sticks) st.rotation.set(-fm.controls.pitch * 0.22, 0, -fm.controls.roll * 0.22);
    for (const pd of this.pedals) pd.p.position.z = pd.z0 + pd.sgn * (fm.controls.yaw || 0) * 0.05;
    for (const t of this.tillers || []) t.rotation.y = -(fm._steer || 0) * 1.5;
    const thr = s.throttle ?? fm.controls.throttle;
    const rev = s.rev ?? 0;
    for (const l of this.levers.thr || []) l.rotation.x = -0.5 + thr * 1.0 - rev * 0.25;
    if (this.levers.flap) this.levers.flap.rotation.x = -(s.flap || 0) * 0.75;
    if (this.levers.sb) this.levers.sb.rotation.x = -(s.sb || 0) * 0.75;
    if (this.fg) this.fg.update(dt, power && s.night ? 0.25 + 0.75 * this.state.panelLights : 0);
    if (this.trimWheel) this.trimWheel.rotation.x = -(fm.controls.trim || 0) * 6;
    for (const rm of this.radioMats || []) rm.color.setScalar(power ? 1 : 0.04);
    for (const gq of this.gauges || []) {
      const r = d.r || {};
      gq.np.rotation.z = gq.kind === 'clock' ? -((((d.time ?? 12) % 1) * 60 + (d.simTime ?? 0) / 60) / 60) * Math.PI * 2
        : gq.kind === 'cab' ? -clamp(num(r.altitude) / 40000, 0, 1) * Math.PI * 1.6 * 0.2 - 0.2
        : -(-1.0 + (s.flap || 0) * 2.0);
    }
    if (this.myGear) this.myGear.position.y = (cs.gearHandle ?? 1) ? -0.05 : 0.05;
    // overhead switches follow the systems; lamps
    const es = cs.engStates || [];
    const lit = (b, v, k = 1.4) => { b.mat.emissiveIntensity = v ? k : 0; };
    this.ob.startL.forEach((b, i) => lit(b, power && (es[i] === 'crank' || es[i] === 'light'), 1.6));
    this.ob.gen.forEach((sw, i) => sw.set(es[i] === 'run' ? 1 : 0));
    this.ob.genL.forEach((b, i) => lit(b, power && es[i] !== 'run', 1.0));
    lit(this.ob.batL, cs.battery);
    this.ob.apuGenSw.set(cs.apu === 'on' ? 1 : 0); lit(this.ob.apuGenL, power && cs.apu === 'on');
    lit(this.ob.apuL, cs.apu === 'on', 1.4); lit(this.ob.apuStart, cs.apu === 'start', 1.6);
    this.ob.apuBleed.set(cs.apu === 'on' ? 1 : 0);
    const anyRun = es.some((x) => x === 'run');
    for (const p of this.ob.pumps) p.set(power && (anyRun || cs.apu !== 'off') ? 1 : 0);
    this.ob.pumpL.forEach((b) => lit(b, power && !anyRun, 0.7));
    this.ob.strobe.set(cs.lights ? 1 : 0); this.ob.logo.set(cs.lights ? 1 : 0); this.ob.landR.set(cs.landLight ? 1 : 0); this.ob.taxi.set(cs.landLight ? 1 : 0);
    this.fire.forEach((b, i) => lit(b, (d.warn || []).includes('FIRE') && i === 0, 2.5));
    // AFCS button lamps (game-side annunciation: FD on with power, A/T when the throttle sits at a detent)
    if (this.afcsBtn.FD) lit(this.afcsBtn.FD, power, 1.2);
    if (this.afcsBtn['A/T']) lit(this.afcsBtn['A/T'], power && thr > 0.95, 1.2);
    // AFCS windows (~4 Hz)
    if (this.fcu && (this.fcu.t -= dt) <= 0) {
      this.fcu.t = 0.25;
      const x = this.fcu.ctx, W = 1024;
      x.clearRect(0, 0, W, 64);
      if (power) {
        const r = d.r || {};
        x.font = '600 36px "Consolas", monospace'; x.textBaseline = 'middle'; x.textAlign = 'center';
        x.fillStyle = '#ffb64a'; x.shadowColor = '#ff8a1a'; x.shadowBlur = 8;
        const spd = Math.round(d.cas ?? r.ias ?? 0), hdg = String(Math.round(((r.heading ?? 0) % 360 + 360) % 360)).padStart(3, '0');
        const alt = String(Math.round((r.altitude ?? 0) / 100) * 100).padStart(5, '0'), vs = Math.round((r.vsi ?? 0) / 100);
        x.fillText(String(spd).padStart(3, '0'), W * (0.5 + -0.34 / 0.8), 34);
        x.fillText(hdg, W * (0.5 + -0.14 / 0.8), 34);
        x.fillText(alt, W * (0.5 + 0.1 / 0.8), 34);
        x.fillText(`${vs >= 0 ? '+' : '-'}${String(Math.abs(vs)).padStart(2, '0')}oo`, W * (0.5 + 0.31 / 0.8), 34);
      }
      this.fcu.tex.needsUpdate = true;
    }
    // annunciator panel (~5 Hz) + clock (1 Hz)
    if (this.ann && (this.ann.t -= dt) <= 0) {
      this.ann.t = 0.2;
      this.annTest = Math.max(0, (this.annTest || 0) - 0.2);
      const x = this.ann.ctx, cw = 128, ch = 96;
      x.fillStyle = '#0b0c0d'; x.fillRect(0, 0, 512, 384);
      ANN.forEach(([t, col, test], i) => {
        const cx = (i % 4) * cw, cy = Math.floor(i / 4) * ch;
        const on = power && (this.annTest > 0 || !!test(d, es, cs));
        const rgb = col === 'r' ? '255,58,48' : col === 'a' ? '255,162,30' : '60,240,90';
        x.fillStyle = on ? `rgb(${rgb})` : '#141617'; x.fillRect(cx + 3, cy + 3, cw - 6, ch - 6);
        x.fillStyle = on ? '#101010' : '#5a5f63'; x.font = `600 22px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
        t.split('\n').forEach((l, k, a) => x.fillText(l, cx + cw / 2, cy + ch / 2 + (k - (a.length - 1) / 2) * 24));
      });
      this.ann.tex.needsUpdate = true;
    }
    if (this.clock && (this.clock.t -= dt) <= 0) {
      this.clock.t = 1;
      const x = this.clock.ctx, h = d.time ?? 12, el = d.simTime ?? 0;
      x.fillStyle = '#0a0b0c'; x.fillRect(0, 0, 256, 256);
      x.fillStyle = power ? '#ffb64a' : '#3a3030'; x.font = '600 56px "Consolas", monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
      const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60 + el / 60) % 60;
      x.fillText(`${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, 128, 100);
      x.font = '500 34px "Consolas", monospace'; x.fillText(`ET ${String(Math.floor(el / 60)).padStart(2, '0')}:${String(Math.floor(el % 60)).padStart(2, '0')}`, 128, 160);
      this.clock.tex.needsUpdate = true;
    }
    // first officer's HUD symbology (~12 Hz)
    if (this.hud2 && (this.hud2.t -= dt) <= 0) {
      this.hud2.t = 1 / 12;
      this._drawHud(this.hud2, d, power);
    }
  }

  // displays: one screen per ~30 ms round robin (each ~3-4 Hz), everything on the first frame; dark without power
  _displays(dt, d, power) {
    if (!d || !this.mfd) return;
    if (!power) {
      if (!this._dark) { for (const sc of Object.values(this.screens)) { sc.ctx.fillStyle = '#020303'; sc.ctx.fillRect(0, 0, sc.w, sc.h); sc.tex.needsUpdate = true; } this._dark = true; }
      return;
    }
    if (this._dark) { this._dark = false; this.redrawAll = true; }
    const names = Object.keys(this.screens);
    if (this.redrawAll) { for (const n of names) this._draw(n, d); this.redrawAll = false; return; }
    if (this.redraw) { this._draw(this.redraw, d); this.redraw = null; }
    if ((this.t += dt) < 1 / 33) return;
    this.t = 0;
    this._draw(names[this.k++ % names.length], d);
  }

  _drawHud(h, d, power) {
    const x = h.ctx, W = 512, H = 392, r = d.r || {};
    x.clearRect(0, 0, W, H);
    if (!power) { h.tex.needsUpdate = true; return; }
    x.strokeStyle = '#4cff6a'; x.fillStyle = '#4cff6a'; x.lineWidth = 2.5; x.lineCap = 'round';
    x.font = `600 22px ${FONT}`; x.textBaseline = 'middle';
    const pitch = num(r.pitch), bank = num(r.bank), cas = Math.round(num(d.cas, num(r.ias))), alt = Math.round(num(r.altitude)), hdg = Math.round(((num(r.heading) % 360) + 360) % 360);
    // pitch ladder in a clipped window
    x.save(); x.beginPath(); x.rect(140, 60, 232, 272); x.clip();
    x.translate(256, 196); x.rotate(-bank * D2R);
    const ppd = 9;
    for (let p = -30; p <= 30; p += 5) {
      const y = (p - pitch) * -ppd; if (Math.abs(y) > 150) continue;
      const w = p === 0 ? 120 : 50;
      x.beginPath();
      if (p < 0) x.setLineDash([8, 6]); else x.setLineDash([]);
      x.moveTo(-w, y); x.lineTo(-18, y); x.moveTo(18, y); x.lineTo(w, y); x.stroke(); x.setLineDash([]);
      if (p) { x.textAlign = 'right'; x.fillText(String(Math.abs(p)), -w - 6, y); x.textAlign = 'left'; x.fillText(String(Math.abs(p)), w + 6, y); }
    }
    x.restore();
    // flight path marker / boresight
    x.beginPath(); x.arc(256, 196, 9, 0, 7); x.moveTo(236, 196); x.lineTo(247, 196); x.moveTo(265, 196); x.lineTo(276, 196); x.moveTo(256, 176); x.lineTo(256, 187); x.stroke();
    // airspeed / altitude boxes
    x.textAlign = 'center'; x.font = `700 30px ${FONT}`;
    x.strokeRect(40, 178, 84, 38); x.fillText(String(cas), 82, 197);
    x.strokeRect(388, 178, 100, 38); x.fillText(String(alt), 438, 197);
    x.font = `600 18px ${FONT}`; x.fillText('KCAS', 82, 232); x.fillText('FT', 438, 232);
    x.fillText(`VS ${Math.round(num(r.vsi) / 50) * 50}`, 438, 256);
    x.fillText(`M ${num(r.mach).toFixed(2)}`, 82, 256);
    // heading tape (top)
    x.beginPath(); x.moveTo(150, 36); x.lineTo(362, 36); x.stroke();
    for (let k = -4; k <= 4; k++) {
      const hv = Math.round(hdg / 10) * 10 + k * 10, dx = (hv - hdg) * 2.4; if (Math.abs(dx) > 100) continue;
      x.beginPath(); x.moveTo(256 + dx, 36); x.lineTo(256 + dx, 28); x.stroke();
      x.fillText(String(((hv % 360) + 360) % 360 / 10 | 0), 256 + dx, 16);
    }
    x.beginPath(); x.moveTo(256, 38); x.lineTo(250, 48); x.lineTo(262, 48); x.closePath(); x.fill();
    // gear / flap / rad alt
    x.textAlign = 'left'; x.font = `600 18px ${FONT}`;
    const fl = num(d.flap);
    x.fillText(`FLAP ${fl < 0.05 ? 'UP' : fl > 0.95 ? 'LAND' : 'T/O'}`, 40, 320);
    x.fillText(`GEAR ${d.gear > 0.99 ? 'DN' : d.gear < 0.01 ? 'UP' : 'TRANS'}`, 40, 345);
    x.textAlign = 'right';
    if (num(r.agl, 1e9) < 2500) x.fillText(`RA ${Math.round(num(r.agl))}`, 488, 320);
    x.fillText(`G ${num(r.gload, 1).toFixed(1)}`, 488, 345);
    h.tex.needsUpdate = true;
  }
}
