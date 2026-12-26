// Garmin GPSMAP 196 in the Baron's panel: the FG model brings the case and keys, its pages were Nasal programs. This
// draws our own two pages on the four-shade LCD: moving map (airports with runways, VOR / NDB, track up) and data page
// (nearest airport, speed, altitude, track). Keys: IN / OUT = range, PAGE = page, POWER.
import * as THREE from 'three';

const W = 340, H = 280, NM = 1852, KT = 1.943844, D2R = Math.PI / 180;
const BG = '#aeb6a4', DK = '#23281f', MD = '#6d7565', LT = '#8f9786';
const RANGES = [2, 5, 10, 20, 50, 100];
const FONT = 'Arial, sans-serif';

export class B58Gps {
  constructor({ parent, world, sys, fm, rect }) {
    Object.assign(this, { world, sys, fm });
    this.on = true; this.page = 0; this.ri = 2; this.t = 9; this.boot = 0;
    const cv = (this.cv = document.createElement('canvas'));
    cv.width = W; cv.height = H;
    this.g = cv.getContext('2d');
    this.tex = new THREE.CanvasTexture(cv);
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.mat = new THREE.MeshStandardMaterial({ map: this.tex, emissiveMap: this.tex, emissive: 0x000000, roughness: 0.3 });
    world?.setupMaterial?.(this.mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(rect.w, rect.h), this.mat);
    m.position.set(rect.x, rect.y, rect.z);
    m.name = 'gps196-screen';
    parent.add(m);
  }

  zoom(d) { this.ri = Math.max(0, Math.min(RANGES.length - 1, this.ri + d)); this.t = 9; }
  next() { this.page = 1 - this.page; this.t = 9; }
  power() { this.on = !this.on; this.boot = 0; this.t = 9; }

  update(dt, r, light) {
    const live = this.on && !!this.sys.avionicsPowered;
    if (live) this.boot += dt; else this.boot = 0;
    this.mat.emissive.setScalar(live ? 0.10 + 0.4 * light : 0);
    this.t += dt;
    if (this.t < 0.25 && live === this._live) return;
    this.t = 0; this._live = live;
    this._draw(live, r || {});
    this.tex.needsUpdate = true;
  }

  _draw(live, r) {
    const g = this.g, txt = (s, x, y, sz, al = 'left', w = 700, c = DK) => { g.fillStyle = c; g.font = `${w} ${sz}px ${FONT}`; g.textAlign = al; g.textBaseline = 'alphabetic'; g.fillText(s, x, y); };
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = live ? BG : '#4b5046'; g.fillRect(0, 0, W, H);
    if (!live) return;
    if (this.boot < 3) { txt('GPSMAP 196', W / 2, 128, 34, 'center'); txt('Uydular aranıyor', W / 2, 168, 20, 'center', 400); return; }
    const p = this.fm.pos, trk = (r.gs || 0) > 5 ? r.track || 0 : r.trueHeading || 0, gps = r.gps || {};
    const f3 = (v) => String(Math.round(((v % 360) + 360) % 360)).padStart(3, '0');
    if (this.page === 1) {
      const row = (k, v, x, y) => { txt(k, x, y, 17, 'left', 400); txt(v, x, y + 32, 32); };
      g.fillStyle = DK; g.fillRect(0, 0, W, 34); txt('KONUM', 10, 25, 21, 'left', 700, BG); txt(gps.valid ? gps.id.toUpperCase() : '----', W - 10, 25, 21, 'right', 700, BG);
      row('Yer hızı', `${Math.round(r.gs || 0)} kt`, 12, 64); row('İz', `${f3(trk)}°`, 184, 64);
      row('Yükseklik', `${Math.round(r.trueAltitude || 0)} ft`, 12, 132); row('Yön', gps.valid ? `${f3(gps.brg)}°` : '---', 184, 132);
      row('Mesafe', gps.valid ? `${gps.dist.toFixed(1)} nm` : '---', 12, 200); row('Süre', gps.eteText || '--:--', 184, 200);
      txt(String(gps.name || '').slice(0, 30), 12, 268, 17, 'left', 400);
      return;
    }
    const cx = W / 2, cy = H * 0.62, rng = RANGES[this.ri], k = (H * 0.5) / (rng * NM), s = Math.sin(trk * D2R), c = Math.cos(trk * D2R);
    const P = (x, z) => { const e = (x - p[0]) * k, n = -(z - p[2]) * k; return [cx + e * c - n * s, cy - (e * s + n * c)]; };
    const see = ([x, y], m = 30) => x > -m && x < W + m && y > -m && y < H + m;
    g.strokeStyle = LT; g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, H * 0.5, 0, 7); g.stroke();
    let n = 0;
    const lab = (id, x, y) => { if (n++ < 24) txt(id, x + 9, y + 5, 15); };
    for (const a of this.world?.airports || []) {
      const q = P(a.x, a.z);
      if (!see(q, 60)) continue;
      const rw = a.runways || [];
      g.strokeStyle = DK;
      let drawn = false;
      for (const w of rw) {
        const L = (w.length || 0) * k / 2, h = ((w.heading ?? 0) - trk) * D2R, o = w.cx != null ? P(w.cx, w.cz) : q;
        if (L < 5) continue;
        g.lineWidth = Math.max(2.5, (w.width || 40) * k); g.beginPath(); g.moveTo(o[0] - Math.sin(h) * L, o[1] + Math.cos(h) * L); g.lineTo(o[0] + Math.sin(h) * L, o[1] - Math.cos(h) * L); g.stroke(); drawn = true;
      }
      if (!drawn) { g.lineWidth = 2; g.beginPath(); g.arc(q[0], q[1], 5, 0, 7); g.stroke(); g.beginPath(); g.moveTo(q[0], q[1] - 8); g.lineTo(q[0], q[1] + 8); g.stroke(); }
      lab(String(a.id || a.name || '').toUpperCase().slice(0, 5), q[0], q[1]);
    }
    for (const v of this.sys.navaids || []) {
      if (v.type !== 'VOR' && v.type !== 'VORDME' && v.type !== 'NDB') continue;
      const q = P(v.x, v.z);
      if (!see(q)) continue;
      g.strokeStyle = MD; g.lineWidth = 2; g.beginPath();
      if (v.type === 'NDB') g.arc(q[0], q[1], 5, 0, 7); else for (let i = 0; i <= 6; i++) { const a = (i * Math.PI) / 3; g[i ? 'lineTo' : 'moveTo'](q[0] + Math.cos(a) * 7, q[1] + Math.sin(a) * 7); }
      g.stroke();
      lab(String(v.id || v.ident || '').toUpperCase().slice(0, 4), q[0], q[1]);
    }
    // own aircraft, data strips, range
    g.fillStyle = DK; g.beginPath(); g.moveTo(cx, cy - 13); g.lineTo(cx + 9, cy + 11); g.lineTo(cx, cy + 5); g.lineTo(cx - 9, cy + 11); g.fill();
    g.fillStyle = BG; g.fillRect(0, 0, W, 38); g.fillStyle = DK; g.fillRect(0, 38, W, 2);
    txt(`${Math.round(r.gs || 0)} kt`, 8, 28, 26); txt(`${f3(trk)}°`, W / 2, 28, 26, 'center'); txt(`${Math.round(r.trueAltitude || 0)} ft`, W - 8, 28, 26, 'right');
    g.fillStyle = BG; g.fillRect(6, H - 28, 74, 22); txt(`${rng} nm`, 10, H - 11, 18);
  }
}
