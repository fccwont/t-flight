// Boeing 777-9 glass cockpit: live canvases on the FlightGear 777X display faces (b779Cockpit.js layout).
// PFD / ND / CDU / ISFD pages come from the 737 deck (b737Displays.js, same Boeing symbology); the 777 adds:
// - upper EICAS for two GE9X: N1 / EGT dials with THR REF, TAT, total fuel, flap / gear indication, wingtip status and
//   the CAS message list (warnings red, cautions amber, advisories / memos white), from the deck (b779Deck.js cas())
// - lower MFD synoptics (display select panel on the glareshield: ENG, ELEC, HYD, FUEL, AIR, DOOR, GEAR, FCTL, CAM,
//   CHKL, COMM, NAV, STAT): secondary engine, electrical / hydraulic / fuel schematics, gear, flight controls and the
//   electronic checklist (the sim checklist's open items, ticked live)
// - head-up displays (captain / F/O, deployed combiners): green conformal symbology, additive over the outside view
import * as THREE from 'three';
import { B737Displays } from '../b737/b737Displays.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const pad = (n, w) => String(Math.round(n)).padStart(w, '0');
const C = { white: '#f2f2f2', green: '#3fe05a', magenta: '#ff4fff', cyan: '#30e8f0', amber: '#ffb000', red: '#ff3030', grey: '#8a8f96', dim: '#4a4d52', hud: '#5cff7a' };
const KG = 0.45359237;

export class B779Displays extends B737Displays {
  constructor(opts) {
    super(opts);
    this.page = 'eng';
    for (const [n, S] of Object.entries(this.screens)) {
      if (!n.startsWith('hud')) continue;
      const m = S.mesh.material;
      Object.assign(m, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      m.userData.noWorld = true;
      S.mesh.renderOrder = 4;
    }
  }

  update(dt, r, inside) {
    if (!inside || !r) return;
    this.t += dt;
    this.frame++;
    const powered = !!r.powered;
    const ctl = this.ctl;
    // HUDs every frame when deployed (conformal symbology must not lag), the rest round-robin 2 per frame
    for (const side of ['hudL', 'hudR']) {
      const S = this.screens[side];
      if (!S) continue;
      const on = powered && ctl?.hudOn?.(side === 'hudR');
      S.mesh.visible = !!on;
      if (on) this._draw(side, S, r, powered);
    }
    const names = this._rr || (this._rr = Object.keys(this.screens).filter((n) => !n.startsWith('hud')));
    for (let k = 0; k < 2; k++) {
      const n = names[(this.frame * 2 + k) % names.length];
      this._draw(n, this.screens[n], r, powered && (ctl?.duOn?.(n) ?? true));
    }
  }

  _draw(n, S, r, powered) {
    const g = S.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, S.w, S.h);
    if (powered) {
      g.save();
      g.scale(S.w / 512, S.w / 512);
      const H = S.h * (512 / S.w);
      if (n.startsWith('pfd')) this.pfd(g, r, n === 'pfdR');
      else if (n.startsWith('nd')) this.nd(g, r, n === 'ndR');
      else if (n === 'eicas') this.eicas(g, r);
      else if (n === 'mfd') this.mfd(g, r, H);
      else if (n.startsWith('cdu')) this.cdu(g, r, n === 'cduR', H);
      else if (n === 'isfd') this.isfd(g, r);
      else if (n.startsWith('hud')) this.hud(g, r, H, n === 'hudR');
      g.restore();
    }
    S.tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------- upper EICAS
  eicas(g, r) {
    const ctl = this.ctl, fm = this.fm;
    const n1 = r.n1 || [0, 0], egt = r.itt || [0, 0];
    g.textBaseline = 'middle';
    const dial = (x, y, rad, val, max, red, txt, tgt = null, cmd = null) => {
      const a0 = Math.PI, span = Math.PI * 1.2, f = clamp(val / max, 0, 1.1);
      g.fillStyle = '#3c3f44'; g.beginPath(); g.moveTo(x, y); g.arc(x, y, rad, a0, a0 + span * f); g.closePath(); g.fill();
      g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.arc(x, y, rad, a0, a0 + span); g.stroke();
      const rr = a0 + span * clamp(red / max, 0, 1);
      g.strokeStyle = C.red; g.lineWidth = 4; g.beginPath(); g.moveTo(x + Math.cos(rr) * (rad - 4), y + Math.sin(rr) * (rad - 4)); g.lineTo(x + Math.cos(rr) * (rad + 8), y + Math.sin(rr) * (rad + 8)); g.stroke();
      const a = a0 + span * f;
      g.strokeStyle = C.white; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); g.stroke();
      if (tgt != null) { const at = a0 + span * clamp(tgt / max, 0, 1); g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(x + Math.cos(at) * (rad - 6), y + Math.sin(at) * (rad - 6)); g.lineTo(x + Math.cos(at) * (rad + 8), y + Math.sin(at) * (rad + 8)); g.stroke(); }
      if (cmd != null) { const at = a0 + span * clamp(cmd / max, 0, 1); g.fillStyle = C.white; g.beginPath(); g.arc(x + Math.cos(at) * (rad + 5), y + Math.sin(at) * (rad + 5), 3, 0, 7); g.fill(); }
      g.strokeStyle = C.white; g.lineWidth = 1.5; g.strokeRect(x - 2, y - rad - 2, 64, 26);
      g.fillStyle = val > red ? C.red : C.white; g.font = '21px Arial'; g.textAlign = 'right'; g.fillText(txt, x + 58, y - rad + 11);
    };
    const thrRef = ctl?.thrRef?.() ?? null;
    const thr = (this.sys.state.engine?.throttle || 0);
    for (let i = 0; i < 2; i++) {
      const x = 74 + i * 140;
      dial(x, 110, 50, n1[i], 110, 104, (n1[i] || 0).toFixed(1), thrRef, 20 + thr * 82);
      dial(x, 236, 40, egt[i], 1100, 1060, String(Math.round(egt[i] || 0)));
    }
    g.font = '16px Arial'; g.textAlign = 'center'; g.fillStyle = C.cyan;
    g.fillText('N1', 144, 150); g.fillText('EGT', 144, 262);
    // thrust reference mode (THR REF) + TAT
    g.textAlign = 'left'; g.font = '17px Arial'; g.fillStyle = C.green;
    const ref = ctl?.thrRefMode?.() || 'TO';
    g.fillText(ref, 14, 22);
    g.fillStyle = C.green; g.fillText((thrRef ?? 0).toFixed(1), 60, 22);
    g.fillStyle = C.cyan; g.fillText('TAT', 150, 22);
    g.fillStyle = C.white; g.fillText(`${Math.round((r.oat ?? 15) + ((r.mach || 0) ** 2) * 40)}c`, 186, 22);
    const rev = r.reverserPos || [0, 0];
    for (let i = 0; i < 2; i++) {
      const x = 74 + i * 140;
      if (rev[i] > 0.05) { g.fillStyle = rev[i] > 0.95 ? C.green : C.amber; g.font = 'bold 16px Arial'; g.textAlign = 'center'; g.fillText('REV', x + 10, 48); }
      if (r.engines?.[i]?.starter) { g.fillStyle = C.green; g.font = '15px Arial'; g.textAlign = 'center'; g.fillText('START', x + 10, 290); }
    }
    // CAS messages (left lower)
    const cas = ctl?.cas?.(r) || [];
    g.textAlign = 'left'; g.font = 'bold 17px Arial';
    cas.slice(0, 9).forEach(([t, c], i) => { g.fillStyle = c === 'w' ? C.red : c === 'c' ? C.amber : C.white; g.fillText(t, 14, 322 + i * 21); });
    // right column: fuel, flaps, gear, wingtips
    g.textAlign = 'left'; g.fillStyle = C.cyan; g.font = '16px Arial';
    g.fillText('TOTAL FUEL', 330, 40);
    const fkg = (r.fuelTotalLbs || 0) * KG;
    g.fillStyle = fkg < 4000 ? C.amber : C.white; g.font = '25px Arial'; g.fillText((fkg / 1000).toFixed(1), 340, 66);
    g.font = '14px Arial'; g.fillStyle = C.cyan; g.fillText('KGS X', 402, 70); g.fillText('1000', 448, 70);
    // gear (DOWN green / UP / transit)
    const gr = r.gear || {}, pos = gr.posEach || [gr.pos ?? 1, gr.pos ?? 1, gr.pos ?? 1];
    const all = pos.every((p) => (p ?? 1) > 0.98), up = pos.every((p) => (p ?? 1) < 0.02);
    if (!up || this.t % 1 < 2) {
      g.font = 'bold 18px Arial'; g.textAlign = 'center';
      if (up) { if (ctl && ctl._gearUpT != null && ctl._gearUpT < 10) { g.strokeStyle = C.white; g.lineWidth = 1.5; g.strokeRect(380, 100, 80, 30); g.fillStyle = C.white; g.fillText('UP', 420, 116); } }
      else {
        g.strokeStyle = all ? C.green : C.amber; g.lineWidth = 2;
        if (all) { g.strokeRect(370, 100, 100, 30); g.fillStyle = C.green; g.fillText('DOWN', 420, 116); }
        else { pos.forEach((p, i) => { const x = [420, 390, 450][i], y = [104, 130, 130][i]; g.strokeStyle = p > 0.98 ? C.green : C.amber; g.strokeRect(x - 18, y - 11, 36, 22); }); g.fillStyle = C.white; g.font = '13px Arial'; g.fillText('GEAR', 420, 158); }
      }
    }
    // flaps (shown when not up)
    const fd = r.flapDeg ?? (fm.flap || 0) * 30;
    const sel = (fm.controls.flaps || 0) * 30;
    if (fd > 0.3 || sel > 0.3) {
      const x = 470, y0 = 186, h = 150;
      g.strokeStyle = C.white; g.lineWidth = 2; g.strokeRect(x - 10, y0, 20, h);
      g.fillStyle = '#d8d8d8'; g.fillRect(x - 9, y0 + 1, 18, (h - 2) * clamp(fd / 30, 0, 1));
      const sy = y0 + h * clamp(sel / 30, 0, 1);
      g.strokeStyle = C.magenta; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 22, sy); g.lineTo(x - 12, sy); g.stroke();
      const name = fm.spec.flapNames?.[ctl?.flapIdx?.() ?? 0] ?? String(Math.round(sel));
      g.fillStyle = Math.abs(fd - sel) < 0.5 ? C.green : C.magenta; g.font = '22px Arial'; g.textAlign = 'right'; g.fillText(name, x - 26, sy);
      g.fillStyle = C.white; g.font = '14px Arial'; g.textAlign = 'center'; g.fillText('FLAPS', x, y0 + h + 16);
    }
    // folding wingtips (777X)
    const tip = this.ctl?.ac?.tip ?? 1;
    if (tip < 0.99) { g.font = 'bold 15px Arial'; g.textAlign = 'left'; g.fillStyle = tip < 0.01 ? C.white : C.amber; g.fillText(tip < 0.01 ? 'WINGTIPS FOLDED' : 'WINGTIPS IN TRANSIT', 330, 200); }
    if (this.fm.controls.parkingBrake) { g.font = 'bold 15px Arial'; g.textAlign = 'left'; g.fillStyle = C.white; g.fillText('', 330, 220); }
  }

  // ---------------------------------------------------------------------------------------------- lower MFD
  mfd(g, r, H) {
    const page = this.ctl?.mfdPage || 'eng';
    g.textBaseline = 'middle';
    g.fillStyle = C.white; g.font = '18px Arial'; g.textAlign = 'center';
    const T = { eng: 'ENGINE', elec: 'ELECTRICAL', hyd: 'HYDRAULIC', fuel: 'FUEL', air: 'AIR', doors: 'DOORS', gear: 'GEAR', fctl: 'FLIGHT CONTROLS', cam: 'CAMERAS', chkl: 'CHECKLIST', comm: 'COMM', nav: 'NAV', stat: 'STATUS' };
    if (page !== 'chkl' && page !== 'eng') g.fillText(T[page] || page.toUpperCase(), 256, 18);
    const fn = this['_' + page];
    if (fn) fn.call(this, g, r, H);
    else { g.fillStyle = C.grey; g.font = '16px Arial'; g.fillText('NO DATA', 256, H / 2); }
  }

  _eng(g, r) {
    const n2 = r.n2 || [0, 0], ff = r.fuelFlowPph || [0, 0], oilP = r.oilPress || [0, 0], oilT = r.oilTempC || [0, 0];
    const A = (v, i) => +(Array.isArray(v) ? v[i] : v) || 0;
    const rows = [['N2', (i) => A(n2, i).toFixed(1)], ['FF', (i) => (A(ff, i) * KG / 1000).toFixed(1)], ['OIL PRESS', (i) => String(Math.round(A(oilP, i)))], ['OIL TEMP', (i) => String(Math.round(A(oilT, i)))], ['OIL QTY', (i) => String(18 - i)], ['VIB', (i) => (A(n2, i) > 50 ? 0.4 + 0.1 * i : 0).toFixed(1)]];
    g.font = '20px Arial';
    rows.forEach(([lbl, f], k) => {
      const y = 50 + k * 52;
      g.fillStyle = C.cyan; g.textAlign = 'center'; g.font = '16px Arial'; g.fillText(lbl, 256, y);
      g.fillStyle = C.white; g.font = '22px Arial';
      for (let i = 0; i < 2; i++) { g.strokeStyle = C.white; g.lineWidth = 1.2; g.strokeRect(96 + i * 250, y - 15, 74, 30); g.textAlign = 'right'; g.fillText(f(i), 164 + i * 250, y); }
    });
    g.fillStyle = C.grey; g.font = '14px Arial'; g.textAlign = 'center'; g.fillText('GE9X-105B1A', 256, 360);
  }

  _fuel(g, r) {
    const D = this.ctl?.deck, st = this.sys.state;
    const L = (r.fuelLeftLbs || 0) * KG, R = (r.fuelRightLbs || 0) * KG;
    const tank = (x, y, w, h, kg, name, pumps) => {
      g.strokeStyle = C.white; g.lineWidth = 2; g.strokeRect(x, y, w, h);
      g.fillStyle = C.white; g.font = '20px Arial'; g.textAlign = 'center'; g.fillText((kg / 1000).toFixed(1), x + w / 2, y + h / 2);
      g.fillStyle = C.cyan; g.font = '13px Arial'; g.fillText(name, x + w / 2, y + h - 12);
      pumps.forEach((on, i) => { const px = x + w * (i + 1) / (pumps.length + 1); g.strokeStyle = on ? C.green : C.amber; g.beginPath(); g.arc(px, y - 18, 10, 0, 7); g.stroke(); if (on) { g.fillStyle = C.green; g.fillRect(px - 2, y - 28, 4, 20); } });
    };
    const p = D?.s?.pump || [[0, 0], [0, 0], [0, 0]];
    tank(30, 90, 140, 110, L, 'LEFT', p[0]);
    tank(186, 90, 140, 110, 0, 'CENTER', p[1]);
    tank(342, 90, 140, 110, R, 'RIGHT', p[2]);
    const xf = !!st.fuel?.crossfeed;
    g.strokeStyle = xf ? C.green : C.white; g.lineWidth = 3;
    g.beginPath(); g.moveTo(100, 250); g.lineTo(412, 250); g.stroke();
    g.beginPath(); g.arc(256, 250, 12, 0, 7); g.stroke();
    if (!xf) { g.beginPath(); g.moveTo(244, 250); g.lineTo(268, 250); g.strokeStyle = '#000'; g.stroke(); g.strokeStyle = C.white; g.beginPath(); g.moveTo(256, 238); g.lineTo(256, 262); g.stroke(); }
    g.fillStyle = C.cyan; g.font = '14px Arial'; g.textAlign = 'center'; g.fillText('X FEED', 256, 280);
    for (let i = 0; i < 2; i++) { const x = i ? 412 : 100; g.strokeStyle = C.white; g.beginPath(); g.moveTo(x, 250); g.lineTo(x, 320); g.stroke(); g.fillStyle = C.white; g.fillText(`ENG ${i + 1}`, x, 336); }
    g.fillStyle = C.white; g.font = '17px Arial'; g.fillText(`TOTAL ${(((r.fuelTotalLbs || 0) * KG) / 1000).toFixed(1)}`, 256, 380);
  }

  _elec(g, r) {
    const D = this.ctl?.deck, st = this.sys.state, s = D?.s || {};
    const gen = r.genOnline || [false, false];
    const box = (x, y, t, on, sub = '') => { g.strokeStyle = on ? C.green : C.white; g.lineWidth = 2; g.strokeRect(x - 42, y - 18, 84, 36); g.fillStyle = on ? C.green : C.white; g.font = '16px Arial'; g.textAlign = 'center'; g.fillText(t, x, y - (sub ? 6 : 0)); if (sub) { g.font = '12px Arial'; g.fillText(sub, x, y + 10); } };
    box(80, 70, 'L IDG', gen[0], st.electrical?.gen1 ? '' : 'OFF');
    box(256, 70, 'APU GEN', !!s.apuGenOn, s.apu >= 1 ? '' : 'OFF');
    box(432, 70, 'R IDG', gen[1], st.electrical?.gen2 ? '' : 'OFF');
    const bus = !!r.powered;
    box(110, 170, 'L MAIN', bus);
    box(402, 170, 'R MAIN', bus);
    g.strokeStyle = bus ? C.green : C.white; g.beginPath(); g.moveTo(152, 170); g.lineTo(360, 170); g.stroke();
    for (const x of [80, 256, 432]) { g.beginPath(); g.moveTo(x, 88); g.lineTo(x === 256 ? 256 : x + (x < 256 ? 30 : -30), 152); g.stroke(); }
    box(256, 260, 'BATTERY', !!st.electrical?.battery, `${(r.volts || 0).toFixed(0)} V`);
    g.fillStyle = C.white; g.font = '15px Arial'; g.textAlign = 'center'; g.fillText(`APU ${s.apu >= 1 ? 'RUN' : s.apuStart ? 'START ' + Math.round((s.apu || 0) * 100) + '%' : 'OFF'}`, 256, 330);
  }

  _hyd(g, r) {
    const D = this.ctl?.deck, s = D?.s || {};
    const p = D?.hydPress?.(r) || [0, 0, 0];
    ['L', 'C', 'R'].forEach((n, i) => {
      const x = 100 + i * 156;
      g.strokeStyle = p[i] > 2500 ? C.green : C.amber; g.lineWidth = 2; g.strokeRect(x - 50, 70, 100, 60);
      g.fillStyle = C.white; g.font = '22px Arial'; g.textAlign = 'center'; g.fillText(String(Math.round(p[i])), x, 92);
      g.fillStyle = C.cyan; g.font = '14px Arial'; g.fillText(`${n} PRESS`, x, 118);
      g.fillStyle = C.white; g.font = '13px Arial';
      const src = i === 1 ? `C1 ${['OFF', 'AUTO', 'ON'][s.c1adp ?? 0]} · C2 ${['OFF', 'AUTO', 'ON'][s.c2adp ?? 0]}` : `EDP ${(i ? s.redp : s.ledp) ? 'ON' : 'OFF'} · ACMP ${['OFF', 'AUTO', 'ON'][(i ? s.racmp : s.lacmp) ?? 0]}`;
      g.fillText(src, x, 150);
    });
    g.fillStyle = C.grey; g.font = '14px Arial'; g.textAlign = 'center'; g.fillText('QTY  0.95  0.92  0.96 RF', 256, 220);
  }

  _gear(g, r) {
    const gr = r.gear || {}, pos = gr.posEach || [gr.pos ?? 1, gr.pos ?? 1, gr.pos ?? 1];
    [[256, 90, 'NOSE'], [170, 200, 'LEFT'], [342, 200, 'RIGHT']].forEach(([x, y, t], i) => {
      const p = pos[i] ?? 1, dn = p > 0.98;
      g.strokeStyle = dn ? C.green : p < 0.02 ? C.white : C.amber; g.lineWidth = 2; g.strokeRect(x - 40, y - 22, 80, 44);
      g.fillStyle = g.strokeStyle; g.font = '16px Arial'; g.textAlign = 'center'; g.fillText(dn ? 'DOWN' : p < 0.02 ? 'UP' : 'TRANSIT', x, y - 4); g.font = '12px Arial'; g.fillText(t, x, y + 12);
    });
    g.fillStyle = C.cyan; g.font = '14px Arial'; g.fillText('BRAKE TEMP', 256, 290);
    g.fillStyle = C.white; g.fillText(`AUTOBRAKE ${this.ctl?.abName?.() ?? ''}`, 256, 330);
    g.fillText(`PARKING BRAKE ${this.fm.controls.parkingBrake ? 'SET' : 'OFF'}`, 256, 356);
  }

  _fctl(g) {
    const s = this.fm.surf || {};
    const bar = (x, y, v, t, vert = true) => {
      g.strokeStyle = C.white; g.lineWidth = 1.5;
      if (vert) { g.strokeRect(x - 6, y - 40, 12, 80); g.fillStyle = C.green; g.fillRect(x - 10, y + clamp(v, -1, 1) * 38 - 2, 20, 4); }
      else { g.strokeRect(x - 40, y - 6, 80, 12); g.fillStyle = C.green; g.fillRect(x + clamp(v, -1, 1) * 38 - 2, y - 10, 4, 20); }
      g.fillStyle = C.cyan; g.font = '12px Arial'; g.textAlign = 'center'; g.fillText(t, x, y + (vert ? 54 : 22));
    };
    bar(70, 120, -(s.aileron || 0), 'L AIL'); bar(442, 120, s.aileron || 0, 'R AIL');
    bar(170, 120, s.aileron < 0 ? -s.aileron * 0.8 : 0, 'L SPLR'); bar(342, 120, s.aileron > 0 ? s.aileron * 0.8 : 0, 'R SPLR');
    bar(200, 300, -(s.elevator || 0), 'L ELEV'); bar(312, 300, -(s.elevator || 0), 'R ELEV');
    bar(256, 220, s.rudder || 0, 'RUDDER', false);
    g.fillStyle = C.white; g.font = '15px Arial'; g.textAlign = 'center';
    g.fillText(`STAB ${((this.fm.controls.trim || 0) * 4 + 4).toFixed(1)}`, 256, 370);
  }

  _air(g, r) {
    g.fillStyle = C.white; g.font = '16px Arial'; g.textAlign = 'center';
    const s = this.ctl?.deck?.s || {};
    g.fillText(`PACK L ${s.lpack ? 'ON' : 'OFF'}   PACK R ${s.rpack ? 'ON' : 'OFF'}`, 256, 80);
    g.fillText(`BLEED  L ${s.bleedL ? 'ON' : 'OFF'}  APU ${s.bleedApu ? 'ON' : 'OFF'}  R ${s.bleedR ? 'ON' : 'OFF'}`, 256, 130);
    const alt = Math.max(0, Math.min(8000, (r.altitude || 0) * 0.2));
    g.fillText(`CABIN ALT ${Math.round(alt / 10) * 10}   RATE ${Math.round(clamp((r.vsi || 0) * 0.2, -500, 500) / 10) * 10}`, 256, 200);
    g.fillText(`LDG ALT ${Math.round(s.ldgAlt ?? 0)}`, 256, 240);
  }

  _doors(g) {
    const d = this.ctl?.deck?.doorState?.() || {};
    g.fillStyle = C.white; g.font = '16px Arial'; g.textAlign = 'center';
    g.fillText(`FLIGHT DECK DOOR ${d.flightDeck ? 'OPEN' : 'CLOSED'}`, 256, 90);
    g.fillText(`L WINDOW ${d.winL ? 'OPEN' : 'CLOSED'}    R WINDOW ${d.winR ? 'OPEN' : 'CLOSED'}`, 256, 130);
    g.fillText('ENTRY 1L-5L / 1R-5R  CLOSED', 256, 180);
  }

  _stat(g, r) {
    g.fillStyle = C.white; g.font = '16px Arial'; g.textAlign = 'left';
    const lines = [`APU EGT ${Math.round((this.ctl?.deck?.s?.apu || 0) * 520)}  RPM ${Math.round((this.ctl?.deck?.s?.apu || 0) * 100)}`, `HYD QTY L 0.95 C 0.92 R 0.96`, `OXY PRESS 1850`, `GW ${((this.fm.spec.mass + (this.fm.massDelta || 0)) / 1000).toFixed(1)} T`];
    lines.forEach((t, i) => g.fillText(t, 40, 70 + i * 34));
  }

  _comm(g) {
    const st = this.sys.state;
    g.fillStyle = C.white; g.font = '18px Arial'; g.textAlign = 'left';
    g.fillText(`VHF L  ${st.com1.active.toFixed(3)}   SBY ${st.com1.standby.toFixed(3)}`, 40, 80);
    g.fillText(`VHF R  ${st.com2.active.toFixed(3)}   SBY ${st.com2.standby.toFixed(3)}`, 40, 120);
    g.fillText(`XPDR  ${st.xpdr.code}  ${st.xpdr.mode}`, 40, 170);
  }

  _nav(g) {
    const st = this.sys.state;
    g.fillStyle = C.white; g.font = '18px Arial'; g.textAlign = 'left';
    g.fillText(`NAV 1  ${st.nav1.active.toFixed(2)}  CRS ${pad(st.nav1.obs || 0, 3)}`, 40, 80);
    g.fillText(`NAV 2  ${st.nav2.active.toFixed(2)}  CRS ${pad(st.nav2.obs || 0, 3)}`, 40, 120);
    const d = this.ctl?.dest;
    g.fillText(`LNAV TO  ${d ? d.id : '----'}`, 40, 170);
  }

  _cam(g) { g.fillStyle = C.grey; g.font = '16px Arial'; g.textAlign = 'center'; g.fillText('GROUND MANEUVER CAMERA', 256, 150); g.fillText('NOT AVAILABLE', 256, 180); }

  // electronic checklist: the open checklist page of the sim (window checklist), items ticked live
  _chkl(g, r, H) {
    const list = this.ctl?.ecl?.() || null;
    g.textAlign = 'center'; g.fillStyle = C.white; g.font = '18px Arial';
    g.fillText(list ? list.name.toUpperCase() : 'CHECKLIST', 256, 18);
    if (!list) return;
    g.textAlign = 'left'; g.font = '15px Arial';
    list.items.slice(0, Math.floor((H - 50) / 24)).forEach(([t, v, done], i) => {
      const y = 50 + i * 24;
      g.fillStyle = done ? C.green : C.white;
      g.strokeStyle = g.fillStyle; g.lineWidth = 1.5; g.strokeRect(14, y - 8, 14, 14);
      if (done) { g.beginPath(); g.moveTo(16, y); g.lineTo(21, y + 5); g.lineTo(27, y - 6); g.stroke(); }
      g.fillText(t, 38, y); g.textAlign = 'right'; g.fillText(v, 498, y); g.textAlign = 'left';
    });
  }

  // ---------------------------------------------------------------------------------------------- HUD
  // conformal: the combiner sits ~0.5 m ahead of the eye; 1 deg ≈ px from the combiner geometry (ctl.hudPx)
  hud(g, r, H, fo) {
    const ctl = this.ctl, ppd = ctl?.hudPx ?? 12;
    const cx = 256, cy = H * 0.52;
    const pitch = r.pitch || 0, bank = r.bank || 0, hdg = r.heading || 0;
    g.strokeStyle = C.hud; g.fillStyle = C.hud; g.lineWidth = 2.5; g.textBaseline = 'middle';
    g.font = '20px Arial';
    // horizon + pitch ladder
    g.save(); g.beginPath(); g.rect(70, 30, 372, H - 70); g.clip();
    g.translate(cx, cy); g.rotate(-bank * DEG);
    g.beginPath(); g.moveTo(-400, pitch * ppd); g.lineTo(-40, pitch * ppd); g.moveTo(40, pitch * ppd); g.lineTo(400, pitch * ppd); g.stroke();
    for (let p = -20; p <= 30; p += 5) {
      if (!p) continue;
      const y = (pitch - p) * ppd;
      if (Math.abs(y) > H) continue;
      g.setLineDash(p < 0 ? [8, 6] : []);
      g.beginPath(); g.moveTo(-90, y); g.lineTo(-35, y); g.lineTo(-35, y + (p > 0 ? 8 : -8)); g.moveTo(90, y); g.lineTo(35, y); g.lineTo(35, y + (p > 0 ? 8 : -8)); g.stroke();
      g.setLineDash([]);
      g.textAlign = 'right'; g.fillText(String(Math.abs(p)), -96, y); g.textAlign = 'left'; g.fillText(String(Math.abs(p)), 96, y);
    }
    g.restore();
    // flight path vector (pitch - AoA, drift)
    const fpaY = cy + ((r.alpha || 0)) * ppd * Math.cos(bank * DEG);
    const drift = wrap180((r.track ?? hdg) - hdg);
    const fx = cx + clamp(drift, -12, 12) * ppd;
    g.beginPath(); g.arc(fx, fpaY, 9, 0, 7); g.moveTo(fx - 22, fpaY); g.lineTo(fx - 9, fpaY); g.moveTo(fx + 9, fpaY); g.lineTo(fx + 22, fpaY); g.moveTo(fx, fpaY - 9); g.lineTo(fx, fpaY - 17); g.stroke();
    // boresight
    g.beginPath(); g.moveTo(cx - 14, cy); g.lineTo(cx - 5, cy); g.lineTo(cx, cy + 6); g.lineTo(cx + 5, cy); g.lineTo(cx + 14, cy); g.stroke();
    // speed / altitude boxes, heading, FMA
    g.font = '24px Arial'; g.textAlign = 'center';
    g.strokeRect(40, cy - 16, 70, 32); g.fillText(String(Math.round(r.ias || 0)), 75, cy);
    g.strokeRect(402, cy - 16, 90, 32); g.fillText(String(Math.round(r.altitude || 0)), 447, cy);
    g.font = '18px Arial';
    if (ctl) { g.fillText(String(Math.round(ctl.mcp.spd)), 75, cy - 34); g.fillText(String(ctl.mcp.alt), 447, cy - 34); }
    g.fillText(`${Math.round(r.vsi || 0)}`, 447, cy + 34);
    // heading tape
    const hy = H - 26;
    g.save(); g.beginPath(); g.rect(150, hy - 24, 212, 48); g.clip();
    for (let a = Math.floor((hdg - 30) / 5) * 5; a <= hdg + 30; a += 5) {
      const x = cx + wrap180(a - hdg) * 4;
      g.beginPath(); g.moveTo(x, hy - 18); g.lineTo(x, hy - (a % 10 ? 12 : 6)); g.stroke();
      if (a % 10 === 0) g.fillText(pad(((a % 360) + 360) % 360 / 10, 2), x, hy + 6);
    }
    g.restore();
    g.beginPath(); g.moveTo(cx, hy - 26); g.lineTo(cx - 6, hy - 34); g.lineTo(cx + 6, hy - 34); g.closePath(); g.stroke();
    const fma = ctl?.fma?.(r) || [];
    g.font = '18px Arial';
    [fma[0], fma[1], fma[2]].forEach((t, i) => { if (t) g.fillText(t, 130 + i * 126, 26); });
    if (fma[3]) g.fillText(fma[3], 256, 52);
  }
}
