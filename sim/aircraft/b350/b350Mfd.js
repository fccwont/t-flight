// Colour multi-function display in the middle of the King Air 350 panel. The FlightGear model brings the unit with its keys
// and knobs, its pages were Nasal programs; this draws our own: ND (heading-up arc ahead), MAP (centred, north up) and RDR
// (the weather radar is not simulated: the page says so). Range knob 5-160 nm; keys: airports, stations, runway names, centre.
import * as THREE from 'three';

const W = 640, H = 470, NM = 1852, D2R = Math.PI / 180;
const RANGES = [5, 10, 20, 40, 80, 160];
const CY = '#45d6e0', GN = '#4fdc62', WH = '#e8ecec', MG = '#e36be0', AM = '#f0b040', GY = '#8b9596';
const FONT = '"Arial Narrow", Arial, sans-serif';

export class B350Mfd {
  constructor({ parent, world, sys, fm, rect }) {
    Object.assign(this, { world, sys, fm });
    this.mode = 0; this.ri = 2; this.t = 9; this.key = { arpt: true, sta: true, 'nd-centered': false };
    const cv = (this.cv = document.createElement('canvas'));
    cv.width = W; cv.height = H;
    this.g = cv.getContext('2d');
    this.tex = new THREE.CanvasTexture(cv);
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.mat = new THREE.MeshStandardMaterial({ map: this.tex, emissiveMap: this.tex, emissive: 0x000000, roughness: 0.25 });
    world?.setupMaterial?.(this.mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(rect.w, rect.h), this.mat);
    m.position.set(rect.x, rect.y, rect.z); m.name = 'b350-mfd';
    parent.add(m);
  }

  range(d) { this.ri = Math.max(0, Math.min(RANGES.length - 1, this.ri + d)); this.t = 9; }
  get rangeNm() { return RANGES[this.ri]; }
  setMode(d) { this.mode = Math.max(0, Math.min(2, this.mode + d)); this.t = 9; }
  toggle(k) { this.key[k] = !this.key[k]; this.t = 9; }

  update(dt, r, dusk) {
    const live = !!this.sys.avionicsPowered;
    this.mat.emissive.setScalar(live ? 0.95 - 0.5 * dusk : 0);
    this.t += dt;
    if (this.t < 0.2 && live === this._live) return;
    this.t = 0; this._live = live;
    this._draw(live, r || {});
    this.tex.needsUpdate = true;
  }

  _draw(live, r) {
    const g = this.g, txt = (s, x, y, sz, al = 'left', c = WH, w = 600) => { g.fillStyle = c; g.font = `${w} ${sz}px ${FONT}`; g.textAlign = al; g.textBaseline = 'alphabetic'; g.fillText(s, x, y); };
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#05080a'; g.fillRect(0, 0, W, H);
    if (!live) return;
    if (this.mode === 2) { txt('RDR', 24, 40, 28, 'left', CY); txt('RADAR STBY', W / 2, H / 2, 40, 'center', AM); return; }
    const p = this.fm.pos, hdg = r.heading || 0, st = this.sys.state, rose = this.mode === 0 && !this.key['nd-centered'];
    const up = this.mode === 0 ? hdg : 0, cx = W / 2, cy = rose ? H * 0.86 : H * 0.53, R = rose ? H * 0.68 : H * 0.4, k = R / (this.rangeNm * NM);
    const s = Math.sin(up * D2R), c = Math.cos(up * D2R), P = (x, z) => { const e = (x - p[0]) * k, n = -(z - p[2]) * k; return [cx + e * c - n * s, cy - (e * s + n * c)]; };
    const on = ([x, y], m = 20) => x > -m && x < W + m && y > 50 - m && y < H + m, f3 = (v) => String(Math.round(((v % 360) + 360) % 360) % 360).padStart(3, '0');
    // range rings and compass
    g.strokeStyle = '#59686a'; g.lineWidth = 1.5; g.setLineDash([6, 8]); g.beginPath(); g.arc(cx, cy, R / 2, 0, 7); g.stroke(); g.setLineDash([]);
    g.strokeStyle = WH; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
    for (let a = 0; a < 360; a += 10) {
      const t = (a - up) * D2R, L = a % 30 ? 8 : 15, sx = Math.sin(t), cs = Math.cos(t);
      g.beginPath(); g.moveTo(cx + sx * R, cy - cs * R); g.lineTo(cx + sx * (R + L), cy - cs * (R + L)); g.stroke();
      if (a % 30 === 0) { g.save(); g.translate(cx + sx * (R + 20), cy - cs * (R + 20)); g.rotate(t); txt(a % 90 ? String(a / 10) : 'NESW'[a / 90], 0, 0, 22, 'center'); g.restore(); }
    }
    // heading bug, selected course
    const bug = ((st.ap?.hdgBug || 0) - up) * D2R; g.save(); g.translate(cx, cy); g.rotate(bug); g.fillStyle = CY; g.beginPath(); g.moveTo(-13, -R - 13); g.lineTo(-13, -R); g.lineTo(13, -R); g.lineTo(13, -R - 13); g.lineTo(0, -R - 3); g.fill(); g.restore();
    let n = 0;
    const lab = (id, q, col) => { if (id && n++ < 40) txt(id, q[0] + 11, q[1] + 6, 19, 'left', col); };
    if (this.key.arpt) for (const a of this.world?.airports || []) {
      const q = P(a.x, a.z); if (!on(q)) continue;
      let drawn = false;
      g.strokeStyle = CY;
      for (const w of a.runways || []) {
        const l = ((w.length || 0) * k) / 2; if (l < 6) continue;
        const h = ((w.heading ?? 0) - up) * D2R, o = w.cx != null ? P(w.cx, w.cz) : q;
        g.lineWidth = Math.max(3, (w.width || 40) * k); g.beginPath(); g.moveTo(o[0] - Math.sin(h) * l, o[1] + Math.cos(h) * l); g.lineTo(o[0] + Math.sin(h) * l, o[1] - Math.cos(h) * l); g.stroke(); drawn = true;
      }
      if (!drawn) { g.lineWidth = 2.5; g.beginPath(); g.arc(q[0], q[1], 7, 0, 7); g.stroke(); }
      lab(String(a.id || a.name || '').toUpperCase().slice(0, 5), q, CY);
    }
    if (this.key.sta) for (const v of this.sys.navaids || []) {
      if (!/^(VOR|VORDME|NDB)$/.test(v.type)) continue;
      const q = P(v.x, v.z); if (!on(q)) continue;
      const tuned = v.type !== 'NDB' && (Math.abs(v.freq - st.nav1.active) < 0.01 || Math.abs(v.freq - st.nav2.active) < 0.01), col = tuned ? GN : GY;
      g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
      if (v.type === 'NDB') { g.arc(q[0], q[1], 6, 0, 7); g.moveTo(q[0] + 2, q[1]); g.arc(q[0], q[1], 2, 0, 7); } else for (let i = 0; i <= 6; i++) { const a = (i * Math.PI) / 3; g[i ? 'lineTo' : 'moveTo'](q[0] + Math.cos(a) * 8, q[1] + Math.sin(a) * 8); }
      g.stroke();
      if (tuned && r.nav1?.valid && !r.nav1.isLoc && Math.abs(v.freq - st.nav1.active) < 0.01) { const h = ((st.nav1.obs || 0) - up) * D2R, l = 2 * W; g.strokeStyle = GN; g.beginPath(); g.moveTo(q[0] - Math.sin(h) * l, q[1] + Math.cos(h) * l); g.lineTo(q[0] + Math.sin(h) * l, q[1] - Math.cos(h) * l); g.stroke(); }
      lab(String(v.id || v.ident || '').toUpperCase().slice(0, 4), q, col);
    }
    // own aircraft, track line
    if ((r.gs || 0) > 30) { const h = ((r.track || 0) - up) * D2R; g.strokeStyle = MG; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(h) * R, cy - Math.cos(h) * R); g.stroke(); }
    g.save(); g.translate(cx, cy); g.rotate((hdg - up) * D2R); g.strokeStyle = WH; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -16); g.lineTo(0, 16); g.moveTo(-15, 0); g.lineTo(15, 0); g.moveTo(-7, 13); g.lineTo(7, 13); g.stroke(); g.restore();
    // data
    g.fillStyle = '#05080a'; g.fillRect(0, 0, W, 48);
    txt(this.mode === 0 ? 'HDG' : 'N UP', 16, 34, 24, 'left', GN); txt(f3(hdg), 78, 35, 30);
    txt(`GS ${Math.round(r.gs || 0)}`, 190, 35, 26); txt(`TAS ${Math.round(r.tas || 0)}`, 318, 35, 26, 'left', WH); txt(`SAT ${Math.round(r.oat ?? 15)}°C`, W - 16, 35, 24, 'right');
    const gps = r.gps || {};
    if (gps.valid) { g.fillStyle = 'rgba(5,8,10,.8)'; g.fillRect(W - 176, H - 78, 176, 78); txt(gps.id.toUpperCase(), W - 14, H - 48, 24, 'right', CY); txt(`${gps.dist.toFixed(1)} NM  ${f3(gps.brg)}°`, W - 14, H - 18, 22, 'right'); }
    g.fillStyle = 'rgba(5,8,10,.8)'; g.fillRect(0, H - 40, 110, 40); txt(`${this.rangeNm} NM`, 16, H - 14, 24, 'left', CY);
  }
}
