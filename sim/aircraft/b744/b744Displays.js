// Boeing 747-400 glass cockpit: live canvases on the FlightGear 747-400 display faces (b744Cockpit.js layout).
// PFD / ND / CDU pages come from the 737 deck (b737Displays.js, same Boeing symbology); the 747 adds:
// - upper EICAS for four CF6-80C2: N1 dials (THR REF, command, max), EGT dials, TAT / THR REF mode, the EICAS
//   message list (warnings red, cautions amber, advisories / memos white: b744Deck.cas()), total fuel, gear, flaps
// - lower EICAS pages (display select panel: ENG, STAT, ELEC, FUEL, ECS, HYD, DRS, GEAR; screen click / CHKL):
//   secondary engine (N2, FF, oil, vibration x 4), the 747 electrical (4 IDGs, APU gens, ext power, bus ties), fuel
//   (main 1-4, centre, stabilizer, crossfeed), 4 hydraulic systems, bleed / packs, doors, gear, the checklist
// Main displays need AC power (IDG / APU / external); on the battery alone only the captain's PFD / ND, the upper
// EICAS and the left CDU stay lit (b744Deck.duOn).
import { B779Displays } from '../b779/b779Displays.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const C = { white: '#f2f2f2', green: '#3fe05a', magenta: '#ff4fff', cyan: '#30e8f0', amber: '#ffb000', red: '#ff3030', grey: '#8a8f96', dim: '#4a4d52' };
const KG = 0.45359237;

export class B744Displays extends B779Displays {
  // ---------------------------------------------------------------------------------------------- upper EICAS
  eicas(g, r) {
    const ctl = this.ctl, D = ctl?.deck, fm = this.fm, SC = this.screens.eicas, H = SC ? (SC.h * 512) / SC.w : 512;
    if (!D) return;
    g.textBaseline = 'middle';
    const dial = (x, y, rad, val, max, red, txt, tgt = null, cmd = null, on = true) => {
      const a0 = Math.PI, span = Math.PI * 1.2, f = clamp(val / max, 0, 1.1);
      if (on) { g.fillStyle = '#3c3f44'; g.beginPath(); g.moveTo(x, y); g.arc(x, y, rad, a0, a0 + span * f); g.closePath(); g.fill(); }
      g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.arc(x, y, rad, a0, a0 + span); g.stroke();
      const rr = a0 + span * clamp(red / max, 0, 1);
      g.strokeStyle = C.red; g.lineWidth = 4; g.beginPath(); g.moveTo(x + Math.cos(rr) * (rad - 4), y + Math.sin(rr) * (rad - 4)); g.lineTo(x + Math.cos(rr) * (rad + 7), y + Math.sin(rr) * (rad + 7)); g.stroke();
      const a = a0 + span * f;
      if (on) { g.strokeStyle = C.white; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); g.stroke(); }
      if (tgt != null) { const at = a0 + span * clamp(tgt / max, 0, 1); g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(x + Math.cos(at) * (rad - 5), y + Math.sin(at) * (rad - 5)); g.lineTo(x + Math.cos(at) * (rad + 7), y + Math.sin(at) * (rad + 7)); g.stroke(); }
      if (cmd != null && on) { const at = a0 + span * clamp(cmd / max, 0, 1); g.fillStyle = C.white; g.beginPath(); g.arc(x + Math.cos(at) * (rad + 4), y + Math.sin(at) * (rad + 4), 2.5, 0, 7); g.fill(); }
      g.strokeStyle = C.white; g.lineWidth = 1.3; g.strokeRect(x - 4, y - rad - 1, 48, 20);
      g.fillStyle = val > red ? C.red : C.white; g.font = '17px Arial'; g.textAlign = 'right'; g.fillText(on ? txt : '', x + 41, y - rad + 9);
    };
    const thrRef = ctl.thrRef?.() ?? null;
    for (let i = 0; i < 4; i++) {
      const x = 40 + i * 74, run = D.eng[i].run || D.eng[i].starting || D.n2(i) > 1;
      dial(x, 92, 30, D.n1(i), 110, 104, D.n1(i).toFixed(1), thrRef, 20 + D.lever(i) * 80, run);
      dial(x, 192, 26, D.egt(i), 1000, 960, String(Math.round(D.egt(i))), null, null, run);
      if ((this.sys.state.engine?.reverse || 0) > 0.05 && run) { g.fillStyle = (r.reverserPos?.[i < 2 ? 0 : 1] || 0) > 0.95 ? C.green : C.amber; g.font = 'bold 13px Arial'; g.textAlign = 'center'; g.fillText('REV', x + 6, 48); }
      if (D.s.start[i]) { g.fillStyle = C.green; g.font = '12px Arial'; g.textAlign = 'center'; g.fillText('START', x + 4, 230); }
      else if (!D.s.fuelRun[i] && D.n2(i) > 5) { g.fillStyle = C.amber; g.font = '12px Arial'; g.textAlign = 'center'; g.fillText('FUEL OFF', x + 4, 230); }
    }
    g.font = '14px Arial'; g.textAlign = 'center'; g.fillStyle = C.cyan;
    g.fillText('N1', 152, 130); g.fillText('EGT', 152, 224);
    // THR REF mode + TAT
    g.textAlign = 'left'; g.font = '15px Arial'; g.fillStyle = C.green;
    g.fillText(ctl.thrRefMode?.() || 'TO', 10, 18);
    g.fillText((thrRef ?? 0).toFixed(1), 48, 18);
    g.fillStyle = C.cyan; g.fillText('TAT', 120, 18);
    g.fillStyle = C.white; g.fillText(`${Math.round((r.oat ?? 15) + ((r.mach || 0) ** 2) * 40)}c`, 150, 18);
    // EICAS messages (right top column)
    const cas = D.cas(r) || [];
    g.font = 'bold 14px Arial'; g.textAlign = 'left';
    cas.slice(0, 11).forEach(([t, c], i) => { g.fillStyle = c === 'w' ? C.red : c === 'c' ? C.amber : C.white; g.fillText(t, 326, 18 + i * 18); });
    // fuel, gear, flaps (lower part)
    const y0 = 262;
    g.fillStyle = C.cyan; g.font = '14px Arial'; g.textAlign = 'left'; g.fillText('TOTAL FUEL', 14, y0);
    const fkg = (r.fuelTotalLbs || 0) * KG;
    g.fillStyle = fkg < 20000 ? C.amber : C.white; g.font = '22px Arial'; g.fillText((fkg / 1000).toFixed(1), 14, y0 + 26);
    g.fillStyle = C.cyan; g.font = '12px Arial'; g.fillText('KGS X 1000', 78, y0 + 30);
    const gr = r.gear || {}, pos = gr.posEach || [gr.pos ?? 1, gr.pos ?? 1, gr.pos ?? 1];
    const all = pos.every((p) => (p ?? 1) > 0.98), up = pos.every((p) => (p ?? 1) < 0.02);
    g.textAlign = 'center'; g.font = 'bold 16px Arial';
    if (!up) {
      g.strokeStyle = all ? C.green : C.amber; g.lineWidth = 2; g.strokeRect(186, y0 - 12, 92, 28);
      g.fillStyle = all ? C.green : C.amber; g.fillText(all ? 'DOWN' : 'TRANSIT', 232, y0 + 2);
      g.fillStyle = C.cyan; g.font = '12px Arial'; g.fillText('GEAR', 232, y0 + 26);
    } else if (ctl._gearUpT != null && ctl._gearUpT < 10) { g.strokeStyle = C.white; g.strokeRect(196, y0 - 12, 72, 28); g.fillStyle = C.white; g.fillText('UP', 232, y0 + 2); }
    const fd = r.flapDeg ?? (fm.flap || 0) * 30, sel = (fm.controls.flaps || 0) * 30;
    if (fd > 0.3 || sel > 0.3) {
      const x = 300, yA = y0 - 14, h = Math.max(60, H - yA - 40);
      g.strokeStyle = C.white; g.lineWidth = 2; g.strokeRect(x - 9, yA, 18, h);
      g.fillStyle = '#d8d8d8'; g.fillRect(x - 8, yA + 1, 16, (h - 2) * clamp(fd / 30, 0, 1));
      const sy = yA + h * clamp(sel / 30, 0, 1);
      g.strokeStyle = C.magenta; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 20, sy); g.lineTo(x - 11, sy); g.stroke();
      const name = fm.spec.flapNames?.[ctl.flapIdx?.() ?? 0] ?? String(Math.round(sel));
      g.fillStyle = Math.abs(fd - sel) < 0.5 ? C.green : C.magenta; g.font = '19px Arial'; g.textAlign = 'right'; g.fillText(name, x - 24, sy);
      g.fillStyle = C.white; g.font = '12px Arial'; g.textAlign = 'center'; g.fillText('FLAPS', x, yA + h + 12);
    }
  }

  // ---------------------------------------------------------------------------------------------- lower EICAS
  mfd(g, r, H) {
    const page = this.ctl?.mfdPage || 'eng';
    g.textBaseline = 'middle';
    g.fillStyle = C.white; g.font = '17px Arial'; g.textAlign = 'center';
    const T = { eng: '', stat: 'STATUS', elec: 'ELECTRICAL', fuel: 'FUEL', air: 'ECS', hyd: 'HYDRAULIC', doors: 'DOORS', gear: 'GEAR', chkl: '' };
    if (T[page]) g.fillText(T[page], 256, 16);
    const fn = this['_' + page];
    if (fn) fn.call(this, g, r, H);
    else { g.fillStyle = C.grey; g.font = '16px Arial'; g.fillText('NO DATA', 256, H / 2); }
  }

  _eng(g) {
    const D = this.ctl?.deck;
    if (!D) return;
    const rows = [['N2', (i) => D.n2(i).toFixed(1)], ['FF', (i) => ((D.ff(i) * KG) / 1000).toFixed(1)], ['OIL P', (i) => String(Math.round(D.oilP(i)))],
      ['OIL T', (i) => String(Math.round(D.eng[i].f > 0.1 ? 40 + D.n2(i) * 0.6 : 15))], ['OIL Q', (i) => String(18 - (i % 2))], ['VIB', (i) => (D.n2(i) > 50 ? 0.3 + 0.1 * i : 0).toFixed(1)]];
    rows.forEach(([lbl, f], k) => {
      const y = 30 + k * 44;
      g.fillStyle = C.cyan; g.textAlign = 'center'; g.font = '14px Arial'; g.fillText(lbl, 256, y);
      g.fillStyle = C.white; g.font = '19px Arial';
      for (let i = 0; i < 4; i++) { const x = [70, 170, 342, 442][i]; g.strokeStyle = C.white; g.lineWidth = 1.1; g.strokeRect(x - 34, y - 13, 68, 26); g.textAlign = 'right'; g.fillText(D.eng[i].f > 0.02 || D.n2(i) > 1 ? f(i) : '', x + 30, y); }
    });
    g.fillStyle = C.grey; g.font = '13px Arial'; g.textAlign = 'center'; g.fillText('CF6-80C2B1F', 256, 30 + 6 * 44);
  }

  _stat(g, r) {
    const D = this.ctl?.deck, s = D?.s || {};
    g.fillStyle = C.white; g.font = '15px Arial'; g.textAlign = 'left';
    const hp = D?.hydPress?.() || [0, 0, 0, 0];
    const lines = [`APU  EGT ${Math.round((s.apu || 0) * 480)}  RPM ${Math.round((s.apu || 0) * 100)}  OIL 0.95`,
      `HYD QTY  ${hp.map(() => '0.98').join('  ')}`, `HYD PRESS  ${hp.map((p) => Math.round(p)).join('  ')}`,
      `IRS  ${(s.irs || []).map((m) => ['OFF', 'ALIGN', 'NAV', 'ATT'][m]).join(' / ')}`, `OXY PRESS 1850`,
      `GW ${((this.fm.spec.mass + (this.fm.massDelta || 0)) / 1000).toFixed(1)} T   CG 22.0 %`, `BRAKE SOURCE  ${hp[3] > 1500 ? 'NORM' : hp[1] > 1500 ? 'ALTN' : 'ACCUM'}`];
    lines.forEach((t, i) => g.fillText(t, 26, 52 + i * 30));
    void r;
  }

  _elec(g, r) {
    const D = this.ctl?.deck, s = D?.s || {};
    if (!D) return;
    const box = (x, y, t, on, sub = '', w = 84) => { g.strokeStyle = on ? C.green : C.white; g.lineWidth = 2; g.strokeRect(x - w / 2, y - 16, w, 32); g.fillStyle = on ? C.green : C.white; g.font = '14px Arial'; g.textAlign = 'center'; g.fillText(t, x, y - (sub ? 6 : 0)); if (sub) { g.font = '11px Arial'; g.fillText(sub, x, y + 9); } };
    const xs = [64, 192, 320, 448];
    for (let i = 0; i < 4; i++) {
      box(xs[i], 52, `IDG ${i + 1}`, D.genOn(i), s.drive[i] ? 'DRIVE DISC' : s.genCtl[i] ? (D.eng[i].run ? '' : 'OFF') : 'GEN OFF', 96);
      box(xs[i], 132, `AC ${i + 1}`, D.acPower(), s.busTie[i] ? '' : 'ISLN', 80);
      g.strokeStyle = D.genOn(i) ? C.green : C.white; g.beginPath(); g.moveTo(xs[i], 68); g.lineTo(xs[i], 116); g.stroke();
    }
    g.strokeStyle = D.acPower() ? C.green : C.white; g.lineWidth = 2; g.beginPath(); g.moveTo(40, 172); g.lineTo(472, 172); g.stroke();
    g.fillStyle = C.cyan; g.font = '12px Arial'; g.textAlign = 'center'; g.fillText('SYNC BUS', 256, 186);
    box(130, 226, 'APU 1', s.apu >= 1 && s.apuGen[0], s.apu >= 1 ? (s.apuGen[0] ? 'ON' : 'AVAIL') : '');
    box(226, 226, 'APU 2', s.apu >= 1 && s.apuGen[1], s.apu >= 1 ? (s.apuGen[1] ? 'ON' : 'AVAIL') : '');
    box(322, 226, 'EXT 1', s.ext[0], s.ext[0] ? 'ON' : D.extAvail() ? 'AVAIL' : '');
    box(418, 226, 'EXT 2', s.ext[1], s.ext[1] ? 'ON' : D.extAvail() ? 'AVAIL' : '');
    box(256, 296, 'MAIN BAT', !!s.bat, `${(r.volts || 0).toFixed(0)} V`, 110);
  }

  _fuel(g, r) {
    const D = this.ctl?.deck, s = D?.s || {};
    if (!D) return;
    const tot = (r.fuelTotalLbs || 0) * KG;
    // FG 747-400 distribution (main 1 / 4 outboard 13 %, main 2 / 3 26 % each, centre the rest, reserves 2 x 2 %)
    const qty = [0.12, 0.26, 0.26, 0.12].map((k) => tot * k), ctr = tot * 0.2, stab = tot * 0.04;
    const tank = (x, y, w, h, kg, name, pumps) => {
      g.strokeStyle = C.white; g.lineWidth = 2; g.strokeRect(x, y, w, h);
      g.fillStyle = C.white; g.font = '17px Arial'; g.textAlign = 'center'; g.fillText((kg / 1000).toFixed(1), x + w / 2, y + h / 2 - 4);
      g.fillStyle = C.cyan; g.font = '11px Arial'; g.fillText(name, x + w / 2, y + h - 10);
      pumps.forEach((on, i) => { const px = x + (w * (i + 1)) / (pumps.length + 1); g.strokeStyle = on ? C.green : C.amber; g.beginPath(); g.arc(px, y - 13, 8, 0, 7); g.stroke(); if (on) { g.fillStyle = C.green; g.fillRect(px - 2, y - 21, 4, 16); } });
    };
    const xs = [8, 106, 306, 404];
    for (let i = 0; i < 4; i++) tank(xs[i], 60, 98, 80, qty[i], `MAIN ${i + 1}`, s.pump[i]);
    tank(206, 60, 98, 80, ctr, 'CENTER', s.ctrOvrd);
    tank(206, 186, 98, 56, stab, 'STAB', s.stab);
    g.lineWidth = 3;
    g.strokeStyle = s.xfeed.some(Boolean) ? C.green : C.white; g.beginPath(); g.moveTo(57, 170); g.lineTo(453, 170); g.stroke();
    for (let i = 0; i < 4; i++) {
      const x = xs[i] + 49;
      g.strokeStyle = s.xfeed[i] ? C.green : C.white; g.beginPath(); g.arc(x, 170, 8, 0, 7); g.stroke();
      if (!s.xfeed[i]) { g.beginPath(); g.moveTo(x, 162); g.lineTo(x, 178); g.stroke(); }
      g.strokeStyle = s.fuelRun[i] ? C.green : C.white; g.beginPath(); g.moveTo(x, 178); g.lineTo(x, 268); g.stroke();
      g.fillStyle = D.eng[i].run ? C.green : C.white; g.font = '13px Arial'; g.textAlign = 'center'; g.fillText(`ENG ${i + 1}`, x, 282);
    }
    g.fillStyle = C.white; g.font = '16px Arial'; g.fillText(`TOTAL ${(tot / 1000).toFixed(1)}   FUEL TEMP 12c`, 256, 316);
  }

  _hyd(g) {
    const D = this.ctl?.deck, s = D?.s || {};
    if (!D) return;
    const p = D.hydPress();
    for (let i = 0; i < 4; i++) {
      const x = 64 + i * 128;
      g.strokeStyle = p[i] > 2500 ? C.green : C.amber; g.lineWidth = 2; g.strokeRect(x - 52, 60, 104, 56);
      g.fillStyle = C.white; g.font = '20px Arial'; g.textAlign = 'center'; g.fillText(String(Math.round(p[i])), x, 82);
      g.fillStyle = C.cyan; g.font = '12px Arial'; g.fillText(`SYS ${i + 1} PRESS`, x, 104);
      g.fillStyle = C.white; g.font = '12px Arial';
      g.fillText(`EDP ${s.edp[i] ? (D.eng[i].run ? 'ON' : 'ON (LO)') : 'OFF'}`, x, 140);
      g.fillText(`DEM ${['AUX', 'OFF', 'AUTO', 'ON'][s.dem[i] + 1]}`, x, 160);
      g.fillText('QTY 0.98', x, 180);
    }
    g.fillStyle = C.grey; g.font = '13px Arial'; g.textAlign = 'center'; g.fillText('SYS 4: NORMAL BRAKES · SYS 1 / 2: ALTN BRAKES', 256, 230);
  }

  _air(g, r) {
    const D = this.ctl?.deck, s = D?.s || {};
    if (!D) return;
    g.font = '14px Arial'; g.textAlign = 'center';
    for (let i = 0; i < 4; i++) { const x = 64 + i * 128; g.fillStyle = s.bleed[i] && D.eng[i].run ? C.green : C.white; g.fillText(`BLEED ${i + 1} ${s.bleed[i] ? (D.eng[i].run ? 'ON' : '—') : 'OFF'}`, x, 60); }
    g.fillStyle = s.apuBleed && s.apu >= 1 ? C.green : C.white; g.fillText(`APU BLEED ${s.apuBleed ? (s.apu >= 1 ? 'ON' : '—') : 'OFF'}`, 256, 92);
    g.fillStyle = C.white; g.fillText(`ISLN L ${s.isln[0] ? 'OPEN' : 'CLOSED'}   ISLN R ${s.isln[1] ? 'OPEN' : 'CLOSED'}`, 256, 120);
    for (let i = 0; i < 3; i++) { const x = 128 + i * 128; g.fillStyle = s.pack[i] && D.bleedAir() ? C.green : C.white; g.fillText(`PACK ${i + 1} ${['OFF', 'NORM', 'A', 'B'][s.pack[i]]}`, x, 160); }
    const alt = clamp((r.altitude || 0) * 0.2, 0, 8000);
    g.fillStyle = C.white; g.fillText(`CABIN ALT ${Math.round(alt / 10) * 10}   RATE ${Math.round(clamp((r.vsi || 0) * 0.2, -500, 500) / 10) * 10}   ΔP ${(clamp((r.altitude || 0) / 4500, 0, 8.9)).toFixed(1)}`, 256, 210);
    g.fillText(`ANTI-ICE  NAC ${s.engAI.map((a) => (a ? 'ON' : '-')).join(' ')}   WING ${s.wingAI ? 'ON' : 'OFF'}`, 256, 250);
  }

  _doors(g) {
    const D = this.ctl?.deck;
    const cargo = !!D?.doorState?.().cargo;
    g.fillStyle = C.white; g.font = '15px Arial'; g.textAlign = 'center';
    g.fillText('ENTRY 1L-5L · 1R-5R   CLOSED', 256, 70);
    g.fillText('UPPER DECK L / R   CLOSED', 256, 104);
    g.fillStyle = cargo ? C.amber : C.white; g.fillText(`FWD CARGO ${cargo ? 'OPEN' : 'CLOSED'}`, 256, 150);
    g.fillStyle = C.white; g.fillText('AFT CARGO · BULK   CLOSED', 256, 184);
    g.fillText('E/E ACCESS · NOSE   CLOSED', 256, 218);
  }

  _gear(g, r) {
    const gr = r.gear || {}, pos = gr.posEach || [gr.pos ?? 1, gr.pos ?? 1, gr.pos ?? 1];
    const items = [[256, 70, 'NOSE', pos[0]], [150, 150, 'WING L', pos[1]], [362, 150, 'WING R', pos[2]], [200, 220, 'BODY L', pos[1]], [312, 220, 'BODY R', pos[2]]];
    for (const [x, y, t, p0] of items) {
      const p = p0 ?? 1, dn = p > 0.98;
      g.strokeStyle = dn ? C.green : p < 0.02 ? C.white : C.amber; g.lineWidth = 2; g.strokeRect(x - 42, y - 20, 84, 40);
      g.fillStyle = g.strokeStyle; g.font = '14px Arial'; g.textAlign = 'center'; g.fillText(dn ? 'DOWN' : p < 0.02 ? 'UP' : 'TRANSIT', x, y - 4); g.font = '11px Arial'; g.fillText(t, x, y + 11);
    }
    g.fillStyle = C.white; g.font = '14px Arial';
    g.fillText(`AUTOBRAKES ${this.ctl?.abName?.() ?? ''}   PARKING BRAKE ${this.fm.controls.parkingBrake ? 'SET' : 'OFF'}`, 256, 280);
  }
}
