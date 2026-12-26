// Small displays of the Extra 300L panel on one canvas: six-cylinder engine monitor (neon bars and digits), COM radio (LCD),
// altimeter setting drum. Redrawn only when something shown has changed.
import * as THREE from 'three';

const S = 512, AREA = { scrEDM: [0, 0, 512, 280], scrCOM: [0, 292, 398, 128], baroW: [0, 428, 160, 82] }; // canvas pixels
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// seven segments: a top, b upper right, c lower right, d bottom, e lower left, f upper left, g middle
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '', A: 'abcefg', b: 'cdefg', C: 'adef', d: 'bcdeg', E: 'adefg', F: 'aefg', L: 'def', O: 'abcdef', P: 'abefg', r: 'eg', t: 'defg', I: 'ef', n: 'ceg' };
const DE = [0, -22, 14, -35, 8, -12], DC = [0, 14, -9, 21, -4, 10]; // spread between the cylinders, deg F

function digits(g, text, x, y, h, on, off = null) { // returns the width
  const w = h * 0.52, t = h * 0.105, gap = h * 0.2, x0 = x; g.lineCap = 'round'; g.lineWidth = t;
  for (const ch of text) {
    if (ch === '.') { g.fillStyle = on; g.beginPath(); g.arc(x - gap * 0.42, y + h - t * 0.5, t * 0.72, 0, 7); g.fill(); x += gap * 0.1; continue; }
    const k = SEG[ch] ?? '', a = t * 0.9, sl = (q) => (h - q) * 0.09, P = { a: [a, 0, w - a, 0], b: [w, a, w, h / 2 - a], c: [w, h / 2 + a, w, h - a], d: [a, h, w - a, h], e: [0, h / 2 + a, 0, h - a], f: [0, a, 0, h / 2 - a], g: [a, h / 2, w - a, h / 2] };
    for (const s of 'abcdefg') { const lit = k.includes(s); if (!lit && !off) continue; const [p, q, r, u] = P[s]; g.strokeStyle = lit ? on : off; g.beginPath(); g.moveTo(x + p + sl(q), y + q); g.lineTo(x + r + sl(u), y + u); g.stroke(); }
    x += w + gap;
  }
  return x - x0;
}

export class EA300Screens {
  constructor({ sys, aniso }) {
    this.sys = sys; this.page = 0; this.t = 0; this.hold = 0; this.lean = false; this.peak = 0; this.step1 = false; this.prev = null; this.key = {};
    const c = (this.c = document.createElement('canvas')); c.width = c.height = S; this.g = c.getContext('2d'); this.g.fillStyle = '#020202'; this.g.fillRect(0, 0, S, S);
    this.tex = new THREE.CanvasTexture(c); Object.assign(this.tex, { flipY: false, colorSpace: THREE.SRGBColorSpace, anisotropy: aniso });
    this.mat = new THREE.MeshStandardMaterial({ name: 'screen', map: this.tex, emissiveMap: this.tex, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.22, metalness: 0 });
  }
  map(name, g) { const [x, y, w, h] = AREA[name], uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / S, (y + uv.getY(i) * h) / S); }
  step() { if (this.lean) this.leanFind(); this.page = (this.page + 1) % 10; this.hold = 30; }
  leanFind() { this.lean = !this.lean; this.peak = 0; this.hold = 0; }

  update(D, R, { pow, cb, night, dim, st }) {
    this.mat.emissiveIntensity = 0.62 - 0.5 * night + 0.25 * dim * night; if (!R.oat && R.oat !== 0 && !R.volts) return;
    const lit = pow && cb('egtCht'), egt = Math.max(60, R.egt || 60), cht = Math.max(60, R.cht || 60);
    this.t += D; if (this.hold > 0) this.hold -= D; else if (!this.lean && this.t > 4) { this.t = 0; this.page = (this.page + 1) % 10; }
    if (this.lean) this.peak = Math.max(this.peak, egt);
    const run = egt > 400, E = DE.map((d) => Math.round((egt + (run ? d : 0)) / 2) * 2), C = DC.map((d) => Math.round(cht + (run ? d * clamp((cht - 90) / 250, 0, 1) : 0))), i = this.page;
    let a, b; if (this.lean) { a = String(Math.round((egt - this.peak) / 5) * 5); b = 'LF'; } else if (i < 6) { a = String(E[i]); b = String(C[i]); } else [a, b] = [[(R.volts || 0).toFixed(1), 'bAt'], [String(Math.round((R.oat ?? 15) * 1.8 + 32)), 'OAt'], [String(Math.max(...E) - Math.min(...E)), 'dIF'], [String(Math.round((R.fuelFlow || 0) * 10) / 10), 'FF']][i - 6];
    const bars = E.map((e, k) => [clamp(Math.round(((e - 700) / 900) * 12), 0, 12), clamp(Math.round((C[k] / 460) * 12), 0, 12)]);
    if (this._new('edm', lit ? [a, b, i, bars.join()].join('|') : 'off')) {
      const g = this._area('scrEDM', '#050303'), O = '#ff8a35', M = '#33150a'; if (lit) {
        bars.forEach(([e, c], k) => { const x = 34 + k * 74; for (let q = 0; q < 12; q++) { const f = q < e !== (q === c - 1); g.fillStyle = f ? O : M; g.fillRect(x, 150 - q * 11.6, 46, 8); } g.fillStyle = !this.lean && k === i ? O : M; g.beginPath(); g.arc(x + 23, 172, 5, 0, 7); g.fill(); });
        const w = 260 - a.replace('.', '').length * 47.5; digits(g, a, 14 + w, 196, 66, O, '#1c0c06'); digits(g, b, 322, 196, 66, O, '#1c0c06');
      }
    }
    const on = pow && cb('com') && R.com1?.powered !== false && st.electrical.avionics, A = st.com1.active.toFixed(3), B = st.com1.standby.toFixed(3);
    if (this._new('com', on ? A + B + this.step1 : 'off')) {
      const g = this._area('scrCOM', on ? '#b9c19c' : '#6f7566'); if (on) { const K = '#14160f', k = '#a9b18d'; digits(g, A, 104, 14, 58, K, k); g.fillStyle = K; g.font = '600 21px Bahnschrift, "Roboto Condensed", Arial'; g.fillText('ACT', 26, 52); g.fillText('STB', 26, 110); digits(g, B, 178, 88, 27, K, k); if (this.step1) g.fillText('MHz', 98, 110); }
    }
    const q = st.altimeter.baro.toFixed(2); if (this._new('baro', q)) { const g = this._area('baroW', '#0c0c0c'); g.fillStyle = '#eceae2'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 50px Bahnschrift, "Roboto Condensed", Arial'; g.fillText(q.replace('.', ''), 80, 44); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; }
  }
  _new(k, v) { if (this.key[k] === v) return false; this.key[k] = v; this.tex.needsUpdate = true; return true; }
  _area(n, bg) { const [x, y, w, h] = AREA[n], g = this.g; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = bg; g.fillRect(x, y, w, h); g.setTransform(1, 0, 0, 1, x, y); return g; }
  dispose() { this.tex.dispose(); this.mat.dispose(); }
}
