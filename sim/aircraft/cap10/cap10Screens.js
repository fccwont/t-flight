// Displays and lamps the FlightGear CAP 10 C panel has no live geometry for: KY 97A frequency display, GPS 155XL pages, the
// chronometer and accelerometer LCDs, annunciators, stall lamp, trim and flap position LEDs, GMA 340 key LEDs and markers.
// Small canvases / quads laid on the source's own faces.
import * as THREE from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), DEG = Math.PI / 180, NM = 1852, KMH = 1.852;
const deg3 = (v) => String(Math.round(((v % 360) + 360) % 360) || 360).padStart(3, '0');
// seven segments: a b c d e f g
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
const PTS = { a: [[0, 0], [1, 0]], b: [[1, 0], [1, 1]], c: [[1, 1], [1, 2]], d: [[0, 2], [1, 2]], e: [[0, 1], [0, 2]], f: [[0, 0], [0, 1]], g: [[0, 1], [1, 1]] };

export class CAP10Screens {
  constructor(o) { Object.assign(this, o); this.page = 0; this.row = 0; this.target = null; this.t = 1; this.t2 = 1; this.lamps = []; }

  _canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.aniso; return { c, g: c.getContext('2d'), tex, w, h }; }

  // text in slanted seven-segment figures; returns the width used
  _seg(g, text, x, y, h, color, dim) {
    const w = h * 0.5, gap = h * 0.27, t = h * 0.115; let X = x; g.lineCap = 'butt';
    const bar = (s) => { const [[a, b], [c, d]] = PTS[s], sk = (v) => (1 - v / 2) * h * 0.1, x0 = X + a * w + sk(b), x1 = X + c * w + sk(d), y0 = y + (b * h) / 2, y1 = y + (d * h) / 2, L = Math.hypot(x1 - x0, y1 - y0), ux = ((x1 - x0) / L) * t * 0.62, uy = ((y1 - y0) / L) * t * 0.62; g.beginPath(); g.moveTo(x0 + ux, y0 + uy); g.lineTo(x1 - ux, y1 - uy); g.stroke(); };
    for (const ch of text) {
      if (ch === '.' || ch === ':') { g.fillStyle = color; for (const v of ch === '.' ? [1.97] : [0.6, 1.4]) g.fillRect(X - gap * 0.62, y + (v * h) / 2 - t * 0.5, t, t); if (ch === ':') X += gap * 0.3; continue; }
      g.lineWidth = t; if (dim) { g.strokeStyle = dim; for (const s of 'abcdefg') bar(s); } g.strokeStyle = color; for (const s of SEG[ch] || '') bar(s); X += w + gap;
    } return X - x;
  }

  build(G, pit) {
    const box = (inst, obj) => { const b = pit.box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`)); return b.isEmpty() ? null : { c: b.getCenter(new THREE.Vector3()), s: b.getSize(new THREE.Vector3()) }; };
    const quad = (b, d, mat, kx = 1, ky = kx) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(b.s.x * kx, b.s.y * ky), mat); o.position.copy(b.c); o.position.z += b.s.z / 2 + d; o.name = 'screen'; G.add(o); return o; };
    // self-lit display / reflecting LCD
    const lit = (tex) => { const m = new THREE.MeshStandardMaterial({ color: 0x0a0b0c, roughness: 0.18, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, envMapIntensity: 0.22 }); m.userData.noWorld = true; return m; };
    const lcd = (tex) => { const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.28, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, envMapIntensity: 0.3 }); this.world?.setupMaterial?.(m); return m; };
    let b = box('ky97a', 'Display-Off'); if (b) { this.com = this._canvas(640, Math.round((640 * b.s.y) / b.s.x)); this.comMat = lit(this.com.tex); quad(b, 0.0002, this.comMat); }
    b = box('gps155', 'face-on'); if (b) { this.gps = this._canvas(720, Math.round((720 * b.s.y) / b.s.x)); this.gpsMat = lit(this.gps.tex); quad(b, 0.0002, this.gpsMat); }
    b = box('accelerometer', 'screen'); if (b) { this.acc = this._canvas(384, Math.round((384 * b.s.y) / b.s.x)); this.accMat = lcd(this.acc.tex); quad(b, 0.0003, this.accMat); }
    b = box('chrono', 'face'); if (b) { const w = b.s.x; this.chr = this._canvas(420, 116); this.chrMat = lcd(this.chr.tex); const q = { c: b.c.clone(), s: new THREE.Vector3(w * 0.815, w * 0.225, b.s.z) }; q.c.y += w * 0.0005; this.chrQuad = quad(q, 0.0003, this.chrMat); }

    const P = this.props, L = () => this.r?.lamps || {}, A = this.anim;
    // a lamp glows through its own legend: copy of the face, added on top
    const lamp = (inst, obj, color, on, gain = 1) => { const src = this.faces?.[`${inst}|${obj}`]; for (const m0 of src || []) { const m = new THREE.MeshBasicMaterial({ map: m0.material.map, color: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }); m.userData.noWorld = true; const o = new THREE.Mesh(m0.geometry, m); o.applyMatrix4(m0.matrix); o.renderOrder = 3; o.visible = false; o.name = 'lamp'; G.add(o); this.lamps.push({ o, m, c: new THREE.Color(color), on, gain, v: 0 }); } };
    lamp('_panel', 'battery-lamp', 0xffffff, () => L().master); for (const k of ['002', '003', '004']) lamp('_panel', 'warning.' + k, 0xffffff, () => L().blank);
    lamp('_panel', 'fuel-pump-lamp', 0xffffff, () => L().pump); lamp('_panel', 'oil-press-lamp', 0xffffff, () => L().oil); lamp('_panel', 'front-low-fuel-lamp', 0xffffff, () => L().front); lamp('_panel', 'rear-low-fuel-lamp', 0xffffff, () => L().rear);
    lamp('_panel', 'alarmedecrochage', 0xffffff, () => this.r?.stallWarning || L().blank); lamp('_panel', 'led-jaune', 0xffc040, () => (this.sys.powered && this.sys.cb('trim') && Math.abs(this.fm.controls.trim || 0) < 0.03) || L().blank, 1.3);
    lamp('flaps-switch', 'lampoff', 0x50ff70, () => (this.sys.powered && Math.abs((this.fm.flap || 0) - 0.375) < 0.03) || L().blank, 1.6); lamp('flaps-switch', 'lamp1off', 0x50ff70, () => (this.sys.powered && (this.fm.flap || 0) > 0.97) || L().blank, 1.6);
    // audio panel LEDs: thin green bars
    const led = new THREE.Color(0x46ff6a);
    for (const k of ['crew', 'lo', 'hi', 'pilot', 'pa', 'spkr', 'com1_2', 'com3mic', 'com2mic', 'com1mic', 'adf', 'dme', 'nav2', 'nav1', 'mkr', 'com1', 'com2', 'com3']) { const q = box('gma340', `gma340\\.led\\.${k}`); if (!q) continue; const m = new THREE.MeshBasicMaterial({ color: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); m.userData.noWorld = true; const o = quad(q, 0.0003, m); o.visible = false; this.lamps.push({ o, m, c: led, on: () => P.get(`cap10/gma/${k}`), gain: 1.1, v: 0 }); }
    for (const [k, c] of [['O', 0x3a78ff], ['M', 0xffa020], ['I', 0xffffff]]) lamp('gma340', `gma340.Marker.${k}`, c, () => P.get('cap10/mk/' + k), 1.5);
  }

  // ---- GPS 155XL
  _airports() {
    const p = this.fm.pos, L = (this.world?.airports || []).map((a) => ({ a, d: Math.hypot(a.x - p[0], a.z - p[2]) / NM })).sort((x, y) => x.d - y.d).slice(0, 12);
    return L.map(({ a, d }) => ({ a, d, brg: (Math.atan2(a.x - p[0], -(a.z - p[2])) / DEG + 360) % 360 }));
  }
  key(k) {
    const n = this._airports();
    if (k === 'NRST') { this.page = 3; this.row = 0; } else if (k === 'NAV') this.page = this.page === 0 ? 1 : 0; else if (k === 'WPT' || k === 'RTE' || k === 'MSG') this.page = 2;
    else if (k === 'UP' || k === 'DOWN') { if (this.page === 3) this.row = clamp(this.row + (k === 'UP' ? -1 : 1), 0, Math.max(0, Math.min(11, n.length - 1))); else this.range = clamp((this.range ?? 2) + (k === 'UP' ? -1 : 1), 0, 4); }
    else if (k === 'DIR' || k === 'ENT') { const q = n[this.page === 3 ? this.row : 0]; if (q) { this.target = q.a; this.page = 0; } } else if (k === 'CLR') { this.target = null; this.page = 0; }
    this.t = 1;
  }

  _draw(r) {
    const { g, w, h } = this.gps, near = this._airports(), v = this.fm.vel, gs = Math.hypot(v[0], v[2]) * 1.94384, trk = gs > 2 ? (Math.atan2(v[0], -v[2]) / DEG + 360) % 360 : r?.trueHeading || 0, C = '#ffbf52', D = '#b98630';
    g.fillStyle = '#0b0803'; g.fillRect(0, 0, w, h); g.textBaseline = 'middle';
    const T = (t, x, y, s = 34, c = C, al = 'left', b = 600) => { g.font = `${b} ${s}px "Roboto Mono","Consolas",monospace`; g.fillStyle = c; g.textAlign = al; g.fillText(t, x, y); };
    const p = this.fm.pos, to = (a) => ({ a, d: Math.hypot(a.x - p[0], a.z - p[2]) / NM, brg: (Math.atan2(a.x - p[0], -(a.z - p[2])) / DEG + 360) % 360 }), tg = this.target ? to(this.target) : near[0], u = h / 236;
    if (this.page === 3) {
      T('NEAREST APT', 16, 24 * u, 30, D); const s0 = clamp(this.row - 1, 0, Math.max(0, near.length - 4)); T('BRG', 470, 24 * u, 30, D, 'right'); T('DIS', w - 18, 24 * u, 30, D, 'right');
      near.slice(s0, s0 + 4).forEach((n, i) => { const y = (68 + i * 46) * u, sel = s0 + i === this.row; if (sel) { g.fillStyle = C; g.fillRect(8, y - 21 * u, 250, 42 * u); } T(n.a.id || n.a.name, 18, y, 38, sel ? '#0b0803' : C); T(deg3(n.brg) + '°', 470, y, 38, C, 'right'); T(n.d.toFixed(1), w - 18, y, 38, C, 'right'); });
      if (!near.length) T('NO DATA', w / 2, h / 2, 38, C, 'center');
    } else if (this.page === 1) {
      // track-up map
      const R = [2, 5, 10, 20, 50][this.range ?? 2], cx = w * 0.62, cy = h * 0.72, k = (h * 0.62) / R; g.strokeStyle = D; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R * k, 0, 7); g.stroke(); g.save(); g.beginPath(); g.rect(250, 0, w - 250, h); g.clip();
      for (const n of this._airports()) { const a = (n.brg - trk) * DEG, x = cx + Math.sin(a) * n.d * k, y = cy - Math.cos(a) * n.d * k; if (x < 240 || x > w + 40 || y < -20 || y > h + 20) continue; g.strokeStyle = C; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 8, 0, 7); g.stroke(); T(n.a.id || '', x + 14, y - 12, 26); if (tg && n.a === tg.a) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke(); } } g.restore();
      g.fillStyle = C; g.beginPath(); g.moveTo(cx, cy - 16); g.lineTo(cx + 11, cy + 14); g.lineTo(cx, cy + 7); g.lineTo(cx - 11, cy + 14); g.fill();
      T('MAP', 16, 24 * u, 30, D); T(`${R}nm`, 16, 72 * u, 36); T('TRK', 16, 116 * u, 28, D); T(gs > 2 ? deg3(trk) + '°' : '---°', 232, 116 * u, 38, C, 'right'); T('GS', 16, 160 * u, 28, D); T(`${Math.round(gs)}kt`, 232, 160 * u, 38, C, 'right'); if (tg) { T(tg.a.id || '', 16, 206 * u, 34); T(tg.d.toFixed(1), 232, 206 * u, 38, C, 'right'); }
    } else if (this.page === 2) {
      const row = (n, t, x, y) => { T(n, x, y * u, 30, D); T(t, x + 330, y * u, 40, C, 'right'); }; T('PRESENT POSITION', 16, 24 * u, 30, D);
      row('ALT', `${Math.round(p[1] * 3.28084)}ft`, 16, 74); row('GS', `${Math.round(gs * KMH)}km/h`, 16, 124); row('TRK', gs > 2 ? deg3(trk) + '°' : '---°', 16, 174); row('NEAR', near[0]?.a.id || '---', 372, 74); row('DIS', near[0] ? near[0].d.toFixed(1) : '--', 372, 124); row('BRG', near[0] ? deg3(near[0].brg) + '°' : '---', 372, 174);
    } else if (tg) {
      // course deviation bar towards the target
      const y = 34 * u; T(tg.a.id || '', 16, y, 50); T('CDI', 250, y, 26, D); g.strokeStyle = D; g.lineWidth = 3; for (let i = -5; i <= 5; i++) { g.beginPath(); g.arc(490 + i * 34, y, i ? 5 : 9, 0, 7); g.stroke(); } const xt = clamp(((((tg.brg - trk + 540) % 360) - 180) / 25), -1, 1); g.fillStyle = C; g.fillRect(490 + xt * 170 - 4, y - 24, 8, 48);
      const row = (n, t, x, yy) => { T(n, x, yy * u, 30, D); T(t, x + 330, yy * u, 42, C, 'right'); }, m = gs > 15 ? (tg.d / gs) * 60 : null;
      row('DIS', `${tg.d < 100 ? tg.d.toFixed(1) : Math.round(tg.d)}nm`, 16, 96); row('BRG', deg3(tg.brg) + '°', 16, 150); row('ETE', m == null ? '--:--' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`, 16, 204); row('GS', `${Math.round(gs)}kt`, 372, 96); row('TRK', gs > 2 ? deg3(trk) + '°' : '---°', 372, 150); row('ALT', `${Math.round(p[1] * 3.28084)}`, 372, 204);
    } else T('NO DATA', w / 2, h / 2, 38, C, 'center');
    this.gps.tex.needsUpdate = true;
  }

  _com() {
    const { g, w, h } = this.com, st = this.sys.state.com1, f = (v) => (+v).toFixed(2).padStart(6, ' '), key = f(st.active) + f(st.standby) + (this.anim.tx > 0 ? 1 : 0); if (key === this._ck) return; this._ck = key;
    g.fillStyle = '#080504'; g.fillRect(0, 0, w, h); const H = h * 0.62, y = h * 0.19, C = '#ff7a26'; this._seg(g, f(st.active), w * 0.035, y, H, C); this._seg(g, f(st.standby), w * 0.555, y, H, C);
    if (this.anim.tx > 0) { g.fillStyle = C; g.font = `700 ${h * 0.36}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('T', w * 0.5, h * 0.5); } this.com.tex.needsUpdate = true;
  }

  _acc(on) {
    const { g, w, h } = this.acc, st = this.sys.state, s = (v) => (v < 0 ? '-' : '+') + Math.abs(v).toFixed(1), page = st.acc?.page || 0, a = page ? `CLUB ${(this.anim.hours || 0).toFixed(1)}H` : `FLGT  ${s(clamp(this.anim.g ?? 1, -9.9, 9.9))}G`, b = page ? 'LIM +6.0 -4.5' : `${s(st.gMax ?? 1)}    ${s(st.gMin ?? 1)}`, key = on + a + b; if (key === this._ak) return; this._ak = key;
    g.fillStyle = on ? '#8d9b56' : '#66724a'; g.fillRect(0, 0, w, h); if (on) { g.fillStyle = '#151a0a'; g.font = `700 ${h * 0.4}px "Roboto Mono",Consolas,monospace`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(a, w / 2, h * 0.29); g.fillText(b, w / 2, h * 0.75); } this.acc.tex.needsUpdate = true;
  }

  _chr(on) {
    const { g, w, h } = this.chr, t = this.sys.state.chrono?.t || 0, s = Math.floor(t), H = Math.floor(s / 3600), txt = H ? `${H}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${Math.floor(t * 10) % 10}`, key = on + txt; if (key === this._hk) return; this._hk = key;
    g.fillStyle = on ? '#4f8f86' : '#1f5a56'; g.fillRect(0, 0, w, h); if (on) { const k = this._seg(g, txt, 0, -999, h * 0.62, '#000'); this._seg(g, txt, (w - k) / 2, h * 0.2, h * 0.62, '#08211e', 'rgba(8,33,30,.07)'); } this.chr.tex.needsUpdate = true;
  }

  update(dt, r, night, inside) {
    this.r = r; const on = this.props.on, st = this.sys.state, P = !!this.sys.powered; this.t += dt || 0; this.t2 += dt || 0;
    if (this.comMat) { const v = on.com1(); this.comMat.emissiveIntensity = v ? 1.5 - 0.95 * night : 0; if (v) this._com(); }
    if (this.gpsMat) { const v = on.gps(); this.gpsMat.emissiveIntensity = v ? 1.05 - 0.6 * night : 0; if (v && inside && this.t > 0.33) { this.t = 0; this._draw(r); } }
    if (this.t2 > 0.1) { this.t2 = 0; if (this.acc) this._acc(P && this.sys.cb('gauges')); if (this.chr) this._chr(P && !!st.chrono?.on); }
    const bl = night * 0.1; if (this.accMat) this.accMat.emissiveIntensity = P ? bl : 0; if (this.chrMat) this.chrMat.emissiveIntensity = P && st.chrono?.on ? bl : 0;
    // filament / LED brightness: the dimmer works on the strip, the daylight level is well above the night level
    const D = (1.9 - 1.25 * night) * (0.25 + 0.75 * (st.warnDim ?? 1));
    for (const L of this.lamps) { const t = L.on() ? 1 : 0; L.v += (t - L.v) * Math.min(1, (dt || 1) * 18); const k = L.v * D * L.gain; if ((L.o.visible = k > 0.01)) L.m.color.copy(L.c).multiplyScalar(k); }
  }
}
