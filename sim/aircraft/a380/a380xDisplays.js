// Screens of the FlyByWire A380X deck: the A380 pages of a380Displays.js on the source's screen faces, plus the small ones
// the FlightGear deck did not have: baro windows, second ISIS (heading), radio panels, onboard information terminals,
// battery voltage, rudder trim indicator, chronometer.
import { A380Displays } from './a380Displays.js';

const F = (sz, b = '') => `${b}${sz}px "Arial Narrow", Arial, sans-serif`;
const C = { white: '#f4f4f4', green: '#28e04a', cyan: '#33c8ff', amber: '#ffaa10', grey: '#8b919a', yellow: '#ffee30' };
const EXTRA = /^(baro|isis2|rmp|oit|bat|rtpi|clock)/;
const pad = (n, w) => String(Math.round(n)).padStart(w, '0');

export class A380XDisplays extends A380Displays {
  constructor(o) {
    super(o);
    const n = Object.keys(this.screens);
    this._rest = n.filter((k) => !k.startsWith('pfd') && !k.startsWith('fcu') && !EXTRA.test(k));
    this._more = n.filter((k) => EXTRA.test(k));
  }

  update(dt, r, inside) {
    super.update(dt, r, inside);
    if (!inside || !r || !this._more.length) return;
    if (this.frame % 5 === 2) { const n = this._more[((this.frame / 5) | 0) % this._more.length]; this._draw(n, this.screens[n], r, !!r.powered && this.ctl.duOn(n)); }
  }

  _draw(n, S, r, powered) {
    if (!EXTRA.test(n) || n === 'clock') { super._draw(n, S, r, powered); return; }
    const g = S.g, H = S.h * (512 / S.w);
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = n.startsWith('baro') ? '#0d0e0c' : '#000'; g.fillRect(0, 0, S.w, S.h);
    if (powered) {
      g.save(); g.scale(S.w / 512, S.w / 512); g.textBaseline = 'middle'; g.textAlign = 'center';
      if (n.startsWith('baro')) this._baro(g, n === 'baroR' ? 1 : 0, H);
      else if (n === 'isis2') this._hdg(g, r, H);
      else if (n.startsWith('rmp')) this._rmp(g, +n[3], H);
      else if (n.startsWith('oit')) this._oit(g, r, H);
      else if (n === 'bat') { g.fillStyle = C.green; g.font = F(H * 0.8, 'bold '); const v = (r.volts || 0).toFixed(1); g.fillText(v, 130, H * 0.54); g.fillText(v, 382, H * 0.54); }
      else if (n === 'rtpi') { const t = (this.fm.controls.rudderTrim || 0) * 20; g.fillStyle = C.green; g.font = F(H * 0.72, 'bold '); g.fillText(`${Math.abs(t) < 0.05 ? '' : t < 0 ? 'L ' : 'R '}${Math.abs(t).toFixed(1)}`, 256, H * 0.54); }
      g.restore();
    }
    S.tex.needsUpdate = true;
  }

  // bearing pointers of the VOR / ADF keys on the EFIS panel: NAV 1 single, NAV 2 double, ADF green; station below
  nd(g, r, fo) {
    super.nd(g, r, fo);
    const v = this.ctl.deck?.s.efis[fo ? 1 : 0].lh; if (!v) return;
    const hdg = r.heading || 0, w = (a) => ((a + 540) % 360) - 180;
    const L = v > 0 ? [['VOR1', r.nav1], ['VOR2', r.nav2]].map(([n, q]) => (q?.valid && !q.isLoc ? [n, w(q.radial + 180 - hdg), q.ident, q.distance / 1852] : [n])) : [r.adf?.valid ? ['ADF1', w(r.adf.bearing), r.adf.ident, r.adf.distance] : ['ADF1']];
    L.forEach(([n, rel, id, d], i) => {
      const c = v > 0 ? C.white : C.green, x = i ? 502 : 10; g.fillStyle = g.strokeStyle = c;
      g.textAlign = i ? 'right' : 'left'; g.font = F(19); g.fillText(n, x, 430); g.fillText(id || '---', x, 452); if (d != null) g.fillText(`${d.toFixed(1)} NM`, x, 474);
      if (rel == null) return;
      g.lineWidth = 3;
      for (const [a, head] of [[rel, 1], [w(rel + 180), 0]]) {
        if (Math.abs(a) > 48.5) continue; // (outside the arc)
        g.save(); g.translate(256, 420); g.rotate(a * Math.PI / 180); g.beginPath();
        for (const o of i ? [-6, 6] : [0]) { g.moveTo(o, -205); g.lineTo(o, head ? -296 : -318); }
        if (head) { g.moveTo(-13, -296); g.lineTo(0, -326); g.lineTo(13, -296); if (i) g.closePath(); }
        g.stroke(); g.restore();
      }
    });
  }

  _baro(g, i, H) {
    const e = this.ctl.deck.s.efis[i], b = this.sys.state.altimeter?.baro ?? 29.92;
    g.fillStyle = '#ff9a2e'; g.font = `${Math.round(H * 0.28)}px Arial`; g.fillText(e.baroStd ? '' : 'QNH', 256, H * 0.18);
    g.font = `bold ${Math.round(H * 0.49)}px "Courier New", monospace`; g.fillText(e.baroStd ? 'Std' : e.hpa ? pad(b * 33.8639, 4) : b.toFixed(2), 256, H * 0.64);
  }

  // standby navigation: heading rose
  _hdg(g, r, H) {
    const h = r.heading || 0, cx = 256, cy = H * 0.56, R = 185;
    g.save(); g.translate(cx, cy); g.rotate(-h * Math.PI / 180); g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 3;
    for (let a = 0; a < 360; a += 10) { g.save(); g.rotate(a * Math.PI / 180); g.beginPath(); g.moveTo(0, -R); g.lineTo(0, -R + (a % 30 ? 12 : 22)); g.stroke(); if (a % 30 === 0) { g.font = F(36); g.fillText(['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'][a / 30], 0, -R + 46); } g.restore(); }
    g.restore();
    g.fillStyle = C.yellow; g.fillRect(cx - 3, cy - R - 26, 6, 30); g.fillRect(cx - 3, cy - 46, 6, 92); g.fillRect(cx - 44, cy - 8, 88, 6); g.fillRect(cx - 18, cy + 34, 36, 6);
    g.fillStyle = C.white; g.font = F(44, 'bold '); g.fillText(pad(((h % 360) + 360) % 360, 3), cx, 30);
  }

  _rmp(g, i, H) {
    const st = this.sys.state, row = [['VHF1', st.com1], ['VHF2', st.com2], ['VHF3', null]], h = (H - 34) / 3;
    g.fillStyle = C.grey; g.font = F(26); g.fillText('ACTIVE', 250, 18); g.fillText('STBY', 430, 18);
    row.forEach(([n, c], k) => { const y = 34 + h * (k + 0.5); g.textAlign = 'left'; g.fillStyle = C.white; g.font = F(34); g.fillText(n, 14, y); g.textAlign = 'center'; g.fillStyle = c ? C.green : C.grey; g.font = F(52, 'bold '); g.fillText(c ? (+c.active || 0).toFixed(3) : 'DATA', 250, y); g.fillStyle = c ? C.cyan : C.grey; g.font = F(42); g.fillText(c ? (+c.standby || 0).toFixed(3) : '---', 430, y); g.strokeStyle = '#30343a'; g.beginPath(); g.moveTo(8, 34 + h * k); g.lineTo(504, 34 + h * k); g.stroke(); });
    void i;
  }

  // onboard information terminal: take-off data from the live state
  _oit(g, r, H) {
    const V = this.fm.spec.vSpeeds || {}, D = this.ctl.deck, fob = (r.fuelTotalLbs || 0) * 0.45359, gw = (this.fm.mass || 0);
    g.fillStyle = '#10151c'; g.fillRect(0, 0, 512, H); g.fillStyle = '#22303f'; g.fillRect(0, 0, 512, 44);
    g.textAlign = 'left'; g.fillStyle = C.white; g.font = F(26, 'bold '); g.fillText('OIS   T.O PERFORMANCE', 16, 23);
    const row = (y, a, b, c = C.green) => { g.textAlign = 'left'; g.fillStyle = C.grey; g.font = F(24); g.fillText(a, 24, y); g.textAlign = 'right'; g.fillStyle = c; g.font = F(28, 'bold '); g.fillText(b, 488, y); };
    const kt = (v) => (v ? `${Math.round(v)} KT` : '---'); let y = 78; const s = (H - 100) / 7;
    for (const [a, b, c] of [['V1', kt(V.v1 ?? V.vr)], ['VR', kt(V.vr ?? V.rotate)], ['V2', kt(V.v2)], ['FLAPS', this.fm.spec.flapNames[this.ctl.flapIdx()], C.cyan], ['FOB', `${(fob / 1000).toFixed(1)} T`], ['GW', gw ? `${(gw / 1000).toFixed(1)} T` : '---'], ['EXT PWR', D.extAvail() ? 'AVAIL' : '---', C.cyan]]) { row(y, a, b, c); y += s; }
  }

  clock(g, r, H) {
    const h = this.ctl.deck?.s.chrono?.[0];
    if (!h || !h.m) { super.clock(g, r, H); return; }
    g.textAlign = 'center'; g.fillStyle = C.green; g.font = F(120); g.fillText(`${pad(Math.floor(h.t / 60) % 100, 2)}:${pad(Math.floor(h.t) % 60, 2)}`, 256, H * 0.42); g.font = F(54); g.fillText('CHR', 256, H * 0.8);
  }
}
