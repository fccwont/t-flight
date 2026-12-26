// Displays the FlightGear Grob G 115E panel has no live geometry for: the ZKV 500 GPS screen, the warning lamps, the KMA 26 key and marker lamps, the ELT lamp. Small canvases / quads placed on the source's own faces.
import * as THREE from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), DEG = Math.PI / 180, NM = 1852;
const deg3 = (v) => String(Math.round(((v % 360) + 360) % 360) || 360).padStart(3, '0');
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

export class G115Screens {
  constructor(o) { Object.assign(this, o); this.page = 0; this.row = 0; this.target = null; this.t = 1; this.lamps = []; }

  _canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.aniso; return { c, g: c.getContext('2d'), tex, w, h }; }

  build(G, pit) {
    const box = (inst, obj) => { const b = pit.box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`)); return b.isEmpty() ? null : { c: b.getCenter(new THREE.Vector3()), s: b.getSize(new THREE.Vector3()) }; };
    const quad = (b, k, d, mat) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(b.s.x * k, b.s.y * k), mat); o.position.copy(b.c); o.position.z += d; o.name = 'screen'; G.add(o); return o; };
    const screen = (tex) => { const m = new THREE.MeshStandardMaterial({ color: 0x0b0d0c, roughness: 0.22, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, envMapIntensity: 0.25 }); m.userData.noWorld = true; return m; };
    const gb = box('ZKV500', 'LCD\\.display'); if (gb) { this.gps = this._canvas(448, 288); this.gpsMat = screen(this.gps.tex); quad(gb, 1, 0.0006, this.gpsMat); }
    // a lamp: lens quad whose colour comes on by emissive only
    const lamp = (inst, obj, color, on, label) => {
      const b = box(inst, obj); if (!b) return; let map = null;
      let face = null; // unlit legend grey on the dark lens; lit: the lens glows, the legend brighter
      if (label) { const draw = (bg, fg) => { const k = this._canvas(184, 80), g = k.g; g.fillStyle = bg; g.fillRect(0, 0, 184, 80); g.fillStyle = fg; g.font = '700 40px "Roboto Condensed",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 92, 42); return k.tex; }; face = draw('#242628', '#9c9c98'); map = draw('#5c5c5c', '#ffffff'); }
      const m = new THREE.MeshStandardMaterial({ color: face ? 0xffffff : 0x141414, map: face, roughness: 0.45, emissive: color, emissiveIntensity: 0, emissiveMap: map, envMapIntensity: 0.3 }); m.userData.noWorld = true;
      this.lamps.push({ m, on, o: quad(b, 1, 0.0005, m), warn: inst === 'WarningPanel' });
    };
    const A = this.anim, R = () => this.r || {}, an = () => R().annunciators || {}, cb = (n) => this.sys.cb(n);
    const W = { WarnFuel: ['FUEL', 0xffa020, () => cb('fuelLoLev') && (an().lowFuelL || an().lowFuelR)], WarnGen: ['GEN', 0xff3018, () => an().gen1 || !(R().rpm > 700)], WarnLoOil: ['LO OIL', 0xff3018, () => an().oilPress], WarnLoVolt: ['LO VOLT', 0xffa020, () => cb('loVoltWarning') && R().volts < 25], WarnStarter: ['STARTER', 0xffa020, () => this.sys.main.starter] };
    for (const [k, [t, c, f]] of Object.entries(W)) lamp('WarningPanel', k, c, () => A.test > 0 || f(), t);
    for (const [o, k] of [['Com1L', 'com1'], ['Com2L', 'com2'], ['Com3L', 'com3'], ['Nav1L', 'nav1'], ['Nav2L', 'nav2'], ['MkrL', 'mkr'], ['AdfL', 'adf'], ['DmeL', 'dme'], ['AuxL', 'aux'], ['MoniL', 'moni']]) lamp('KMA26', o, 0x58e070, () => this.props.on.kma() && A.kma[k]);
    const mk = (k) => () => this.props.on.kma() && (A.sens === 0 && A.mkTest > 0 ? true : R().markers?.[k]);
    lamp('KMA26', 'OuterLamp', 0x3a7cff, mk('outer')); lamp('KMA26', 'MiddleLamp', 0xffa020, mk('middle')); lamp('KMA26', 'InnerLamp', 0xf4f0e8, mk('inner'));
    lamp('ELT', 'LED', 0xff3018, () => A.elt && (performance.now() % 1000) < 500);
  }

  // ---- ZKV 500
  _airports() {
    const p = this.fm.pos, L = (this.world?.airports || []).map((a) => ({ a, d: Math.hypot(a.x - p[0], a.z - p[2]) / NM })).sort((x, y) => x.d - y.d).slice(0, 5);
    return L.map(({ a, d }) => ({ a, d, brg: (Math.atan2(a.x - p[0], -(a.z - p[2])) / DEG + 360) % 360 }));
  }
  enter() { const q = this._airports()[this.page === 2 ? this.row : 0]; if (q) { this.target = q.a; this.page = 0; } }
  escape() { this.target = null; }

  _draw(r) {
    const { g, w, h } = this.gps, near = this._airports(), v = this.fm.vel, gs = Math.hypot(v[0], v[2]) * 1.94384, trk = gs > 2 ? (Math.atan2(v[0], -v[2]) / DEG + 360) % 360 : r?.trueHeading || 0;
    g.fillStyle = '#0c1410'; g.fillRect(0, 0, w, h); g.textBaseline = 'middle';
    const T = (t, x, y, s = 26, c = '#cfe8d6', al = 'left', b = 500) => { g.font = `${b} ${s}px "Roboto Condensed","Roboto Mono",Arial,sans-serif`; g.fillStyle = c; g.textAlign = al; g.fillText(t, x, y); };
    g.fillStyle = '#1d3428'; g.fillRect(0, 0, w, 34); T(['NAV', 'POSITION', 'NEAREST'][this.page], 12, 18, 23, '#e8f4ea', 'left', 600); T(`${this.page + 1}/3`, w - 12, 18, 21, '#9fc0aa', 'right');
    const tg = this.target ? { a: this.target, d: Math.hypot(this.target.x - this.fm.pos[0], this.target.z - this.fm.pos[2]) / NM, brg: (Math.atan2(this.target.x - this.fm.pos[0], -(this.target.z - this.fm.pos[2])) / DEG + 360) % 360 } : near[0];
    if (this.page === 2) {
      near.forEach((n, i) => { const y = 62 + i * 45; if (i === this.row) { g.fillStyle = '#274a38'; g.fillRect(4, y - 21, w - 8, 42); } T(n.a.id || n.a.name, 14, y, 30, '#e8f4ea', 'left', 600); T(deg3(n.brg) + '°', 250, y, 28, '#cfe8d6', 'right'); T(n.d.toFixed(1) + ' NM', w - 14, y, 28, '#cfe8d6', 'right'); });
      if (!near.length) T('NO AIRPORT DATA', w / 2, 150, 28, '#cfe8d6', 'center');
    } else if (this.page === 1) {
      const row = (n, t, y) => { T(n, 14, y, 25, '#8fb29b'); T(t, w - 14, y, 34, '#e8f4ea', 'right', 600); };
      row('GS', `${Math.round(gs)} KT`, 66); row('TRK', gs > 2 ? deg3(trk) + '°' : '---°', 114); row('ALT', `${Math.round(this.fm.pos[1] * 3.28084)} FT`, 162); row('VS', `${Math.round((v[1] * 196.85) / 50) * 50} FPM`, 210); row('NEAR', near[0] ? `${near[0].a.id} ${near[0].d.toFixed(1)}` : '---', 258);
    } else if (tg) {
      T(tg.a.id || '', 14, 66, 44, '#ffffff', 'left', 700); T((tg.a.name || '').slice(0, 24), 14, 102, 20, '#9fc0aa');
      const row = (n, t, y) => { T(n, 14, y, 24, '#8fb29b'); T(t, 216, y, 33, '#e8f4ea', 'right', 600); };
      row('DIST', `${tg.d < 100 ? tg.d.toFixed(1) : Math.round(tg.d)}`, 142); row('BRG', deg3(tg.brg) + '°', 184); row('GS', `${Math.round(gs)}`, 226); const m = gs > 15 ? (tg.d / gs) * 60 : null; row('ETE', m == null ? '--:--' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`, 266);
      // course rose, track up
      g.save(); g.translate(334, 168); g.strokeStyle = '#5d8b70'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 92, 0, 7); g.stroke();
      for (let i = 0; i < 12; i++) { const a = (i * 30 - trk) * DEG; g.beginPath(); g.moveTo(Math.sin(a) * 92, -Math.cos(a) * 92); g.lineTo(Math.sin(a) * (i % 3 ? 82 : 76), -Math.cos(a) * (i % 3 ? 82 : 76)); g.stroke(); }
      T('N', Math.sin(-trk * DEG) * 62, -Math.cos(-trk * DEG) * 62, 22, '#cfe8d6', 'center', 600);
      const b = wrap180(tg.brg - trk) * DEG; g.rotate(b); g.fillStyle = '#e8c35a'; g.beginPath(); g.moveTo(0, -72); g.lineTo(9, -50); g.lineTo(3, -50); g.lineTo(3, 60); g.lineTo(-3, 60); g.lineTo(-3, -50); g.lineTo(-9, -50); g.fill(); g.restore();
    } else T('NO AIRPORT DATA', w / 2, 150, 28, '#cfe8d6', 'center');
    this.gps.tex.needsUpdate = true;
  }

  update(dt, r, night, inside) {
    this.r = r; const pow = !!(r?.powered ?? this.sys.state.electrical.battery), A = this.anim;
    if (this.gpsMat) { const on = this.props.on.gps(); this.gpsMat.emissiveIntensity = on ? 0.75 - 0.45 * night : 0; this.t += dt || 0; if (on && inside && this.t > 0.33) { this.t = 0; this._draw(r); } }
    const k = 1.1 - 0.75 * night;
    for (const L of this.lamps) L.m.emissiveIntensity = pow && L.on() ? (L.warn && A.dimWarn > 0.5 ? 0.3 : 1) * k : 0;
  }
}
