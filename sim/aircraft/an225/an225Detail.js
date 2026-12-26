// An-225 flight deck, pass 3: dense printed panel detail. The photos (_dbg/an225ref/an225_01..06) show every free
// square centimetre of the Antonov panels filled: inset sub-plates with screws, rows of small round dials, lamp strips,
// toggle rows, digit windows, louvred hoods and Cyrillic placards. The live / clickable items stay real 3D; this module
// paints the remaining free area into the panel slab's colour + height (-> normal) + roughness + emissive maps, so the
// density costs no draw calls. occupancy(cp, anchor, w, h, legends) collects what already sits on a slab (gauges,
// lamps, switches, knobs, windows, child meshes, legends) as rectangles; detailPainter(rects, opts) returns the paint
// callback for panelTextures (sim/f22/cockpitParts.js) that fills the rest.
import * as THREE from 'three';
import { FONT } from '../../f22/cockpitParts.js';

const WORDS = ['ТОПЛИВО', 'НАСОС', 'ГЕН', 'АККУМ', 'ПОДКАЧ', 'ОБОГРЕВ', 'ЗАПУСК', 'КЛАПАН', 'ДАВЛ', 'ОТКАЗ', 'КОНТРОЛЬ', 'ВКЛ', 'ВЫКЛ',
  'РЕЗЕРВ', 'ОСНОВН', 'ПРОВЕРКА', 'СВЕТ', 'СИГНАЛ', 'ТАБЛО', 'АЗС', 'ПОС', 'СКВ', 'ВСУ', 'ЛЕВ', 'ПРАВ', 'ГИДРО', 'ШАССИ', 'ТОРМОЗ',
  'ПРОТИВОПОЖ', 'ОЧЕРЕДЬ', 'АВТОМАТ', 'РУЧН', 'ЗАКР', 'ОТКР', 'ТЕСТ', 'ЯРКОСТЬ', 'ДЕНЬ', 'НОЧЬ', 'КОНТР.ЛАМП', 'ПИТАНИЕ', 'СЕТЬ', 'ШИНА'];
const LAMPC = [['#4a3410', '#7a5a1c'], ['#1c3a1e', '#2f5d33'], ['#3a3a36', '#5c5c56'], ['#43160f', '#6e2a1e'], ['#14243e', '#28406a']];

export function occupancy(cp, anchor, w, h, legends = []) {
  const rects = [];
  anchor.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(anchor.matrixWorld).invert(), v = new THREE.Vector3(), m = new THREE.Matrix4();
  const pt = (a, x, y, rw, rh) => {
    m.multiplyMatrices(inv, a.matrixWorld); v.set(x, y, 0).applyMatrix4(m);
    if (Math.abs(v.z) > 0.06 || Math.abs(v.x) > w / 2 + rw || Math.abs(v.y) > h / 2 + rh) return;
    rects.push([v.x - rw / 2, v.y - rh / 2, v.x + rw / 2, v.y + rh / 2]);
  };
  for (const gg of cp.G.gauges) { if (gg.rect) pt(gg.anchor, 0, 0, gg.w + 0.02, gg.h + 0.02); else pt(gg.anchor, 0, 0, gg.r * 2.5, gg.r * 2.5); }
  for (const c of cp.G.cards) pt(c.anchor, 0, 0, c.r * 2.4, c.r * 2.4);
  for (const wn of cp.G.windows) pt(wn.gauge.anchor, wn.gauge.r === 1 ? wn.x : wn.x * wn.gauge.r, wn.gauge.r === 1 ? wn.y : wn.y * wn.gauge.r, (wn.gauge.r === 1 ? wn.w : 0.03) + 0.01, (wn.gauge.r === 1 ? wn.h : 0.03) + 0.01);
  for (const it of cp.lamps.items) pt(it.anchor, it.x, it.y, it.w + 0.008, it.h + 0.008);
  for (const it of cp.sw.items) pt(it.anchor, it.x, it.y, 0.03, 0.04);
  for (const it of cp.kn.items) pt(it.anchor, it.x, it.y, it.r * 3, it.r * 3);
  const bb = new THREE.Box3();
  anchor.traverse((o) => {
    if (!o.isMesh || o === anchor) return;
    bb.setFromObject(o).applyMatrix4(inv);
    if (bb.max.x - bb.min.x > w * 0.9 && bb.max.y - bb.min.y > h * 0.9) return; // the slab itself
    rects.push([bb.min.x - 0.006, bb.min.y - 0.006, bb.max.x + 0.006, bb.max.y + 0.006]);
  });
  for (const L of legends) {
    const s = L.s || 0.0042, tw = String(L.t).length * s * 0.62 + 0.006, al = L.a || 'center';
    const x0 = al === 'left' ? L.x : al === 'right' ? L.x - tw : L.x - tw / 2;
    rects.push([x0, L.y - s * 0.8, x0 + tw, L.y + s * 0.8]);
  }
  for (const a of anchor.userData.ao || []) if (a.w && a.h) rects.push([a.x - a.w / 2, a.y - a.h / 2, a.x + a.w / 2, a.y + a.h / 2]);
  return rects;
}

// opts: seed, density (0..1 chance a free cell grows a module), plate (inset colour), minimal (skip big plates)
export function detailPainter(rects, { seed = 7, density = 0.9, plate, cell = 0.01, margin = 0.003, edge = 0.02 } = {}) {
  let sd = seed * 7919 + 13;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  return ({ g, hg, rg, eg, X, Y, px, w, h }) => {
    const nx = Math.floor(w / cell), ny = Math.floor(h / cell);
    const occ = new Uint8Array(nx * ny);
    const mark = (x0, y0, x1, y1, pad = 0) => {
      const i0 = Math.max(0, Math.floor((x0 - pad + w / 2) / cell)), i1 = Math.min(nx - 1, Math.ceil((x1 + pad + w / 2) / cell) - 1);
      const j0 = Math.max(0, Math.floor((y0 - pad + h / 2) / cell)), j1 = Math.min(ny - 1, Math.ceil((y1 + pad + h / 2) / cell) - 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) occ[j * nx + i] = 1;
    };
    for (const r of rects) mark(...r, margin);
    const eC = Math.ceil(edge / cell);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (i < eC || j < eC || i >= nx - eC || j >= ny - eC) occ[j * nx + i] = 1;
    const free = (i, j, cw, ch) => { if (i + cw > nx || j + ch > ny) return false; for (let b = j; b < j + ch; b++) for (let a = i; a < i + cw; a++) if (occ[b * nx + a]) return false; return true; };
    const P = (v) => v * px;
    // ---- primitives (metre coordinates, panel centre origin, y up)
    const rect = (ctx, x, y, rw, rh, fill) => { ctx.fillStyle = fill; ctx.fillRect(X(x), Y(y + rh), P(rw), P(rh)); };
    const raised = (x, y, rw, rh, up = 1) => { // height: bevelled plate edge
      const b = Math.max(2, P(0.0018));
      for (let k = 0; k < b; k++) { const c = Math.round(128 + up * 40 * (1 - k / b)); hg.strokeStyle = `rgb(${c},${c},${c})`; hg.lineWidth = 1; hg.strokeRect(X(x) + k + 0.5, Y(y + rh) + k + 0.5, P(rw) - 2 * k - 1, P(rh) - 2 * k - 1); }
    };
    const screw = (x, y, r = 0.0022) => {
      const gr = g.createRadialGradient(X(x) - P(r) * 0.3, Y(y) - P(r) * 0.3, 0, X(x), Y(y), P(r));
      gr.addColorStop(0, '#9aa0a2'); gr.addColorStop(1, '#3b3f41'); g.fillStyle = gr; g.beginPath(); g.arc(X(x), Y(y), P(r), 0, 7); g.fill();
      g.strokeStyle = '#1b1d1e'; g.lineWidth = Math.max(1, P(r) * 0.35); const a = rnd() * 3; g.beginPath(); g.moveTo(X(x) - Math.cos(a) * P(r) * 0.7, Y(y) - Math.sin(a) * P(r) * 0.7); g.lineTo(X(x) + Math.cos(a) * P(r) * 0.7, Y(y) + Math.sin(a) * P(r) * 0.7); g.stroke();
      hg.fillStyle = '#b4b4b4'; hg.beginPath(); hg.arc(X(x), Y(y), P(r), 0, 7); hg.fill();
      rg.fillStyle = '#606060'; rg.beginPath(); rg.arc(X(x), Y(y), P(r), 0, 7); rg.fill();
    };
    const text = (t, x, y, s, col = '#e6e8e2', lit = true, al = 'center') => {
      for (const [ctx, c] of [[g, col], [eg, '#fff']]) { if (ctx === eg && !lit) continue; ctx.font = `600 ${P(s)}px ${FONT}`; ctx.textAlign = al; ctx.textBaseline = 'middle'; ctx.fillStyle = c; ctx.fillText(t, X(x), Y(y)); }
    };
    const dial = (x, y, r) => { // small round instrument: black square bezel, raised ring, black face, ticks, needle, glass glint
      rect(g, x - r * 1.12, y - r * 1.12, r * 2.24, r * 2.24, '#191b1c'); raised(x - r * 1.12, y - r * 1.12, r * 2.24, r * 2.24, 1.2);
      g.fillStyle = '#2a2c2d'; g.beginPath(); g.arc(X(x), Y(y), P(r), 0, 7); g.fill();
      g.fillStyle = '#0d0e0f'; g.beginPath(); g.arc(X(x), Y(y), P(r * 0.86), 0, 7); g.fill();
      hg.fillStyle = '#c0c0c0'; hg.beginPath(); hg.arc(X(x), Y(y), P(r), 0, 7); hg.fill(); hg.fillStyle = '#7a7a7a'; hg.beginPath(); hg.arc(X(x), Y(y), P(r * 0.86), 0, 7); hg.fill();
      rg.fillStyle = '#202020'; rg.beginPath(); rg.arc(X(x), Y(y), P(r * 0.86), 0, 7); rg.fill(); // glass: glossy
      g.strokeStyle = '#d8dad4'; eg.strokeStyle = '#fff'; const n = 9 + Math.floor(rnd() * 4);
      for (let k = 0; k <= n; k++) {
        const a = -2.36 + 4.72 * k / n, r0 = k % 2 ? 0.72 : 0.62;
        for (const ctx of [g, eg]) { ctx.lineWidth = Math.max(1, P(r * 0.05)); ctx.beginPath(); ctx.moveTo(X(x + Math.sin(a) * r * r0), Y(y + Math.cos(a) * r * r0)); ctx.lineTo(X(x + Math.sin(a) * r * 0.8), Y(y + Math.cos(a) * r * 0.8)); ctx.stroke(); }
      }
      if (r > 0.014) for (let k = 0; k <= 4; k++) { const a = -2.36 + 4.72 * k / 4; text(String(k * (rnd() < 0.5 ? 2 : 5)), x + Math.sin(a) * r * 0.45, y + Math.cos(a) * r * 0.45, r * 0.22); }
      const a = -2.2 + rnd() * 3.5; g.strokeStyle = '#f0f0ea'; g.lineWidth = Math.max(1.5, P(r * 0.09)); g.beginPath(); g.moveTo(X(x), Y(y)); g.lineTo(X(x + Math.sin(a) * r * 0.74), Y(y + Math.cos(a) * r * 0.74)); g.stroke();
      g.fillStyle = '#222'; g.beginPath(); g.arc(X(x), Y(y), P(r * 0.1), 0, 7); g.fill();
      const gl = g.createLinearGradient(X(x - r), Y(y + r), X(x + r * 0.2), Y(y - r * 0.2)); gl.addColorStop(0, 'rgba(255,255,255,0.16)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gl; g.beginPath(); g.arc(X(x), Y(y), P(r * 0.86), 0, 7); g.fill();
      for (const [sx, sy] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) screw(x + sx * r * 0.98, y + sy * r * 0.98, r * 0.08);
    };
    const lampRow = (x, y, n, lw, lh, dx) => {
      for (let k = 0; k < n; k++) {
        const cx = x + k * dx, [c0, c1] = pick(LAMPC);
        rect(g, cx - lw / 2 - 0.0015, y - lh / 2 - 0.0015, lw + 0.003, lh + 0.003, '#121314'); raised(cx - lw / 2 - 0.0015, y - lh / 2 - 0.0015, lw + 0.003, lh + 0.003, 1.4);
        const gr = g.createLinearGradient(0, Y(y + lh / 2), 0, Y(y - lh / 2)); gr.addColorStop(0, c1); gr.addColorStop(1, c0);
        g.fillStyle = gr; g.fillRect(X(cx - lw / 2), Y(y + lh / 2), P(lw), P(lh));
        rg.fillStyle = '#303030'; rg.fillRect(X(cx - lw / 2), Y(y + lh / 2), P(lw), P(lh));
        if (lh > 0.009) text(pick(WORDS).slice(0, 6), cx, y, Math.min(lh * 0.38, lw / 6), 'rgba(230,225,205,0.45)', false);
      }
    };
    const toggles = (x, y, n, dx, labels = true) => {
      for (let k = 0; k < n; k++) {
        const cx = x + k * dx, up = rnd() < 0.5 ? 1 : -1;
        g.fillStyle = '#b9bdbf'; g.beginPath(); g.arc(X(cx), Y(y), P(0.0042), 0, 7); g.fill(); g.strokeStyle = '#3a3d3f'; g.lineWidth = 1; g.stroke();
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = P(0.0026); g.beginPath(); g.moveTo(X(cx + 0.002), Y(y - 0.002)); g.lineTo(X(cx + 0.004), Y(y + up * 0.012 - 0.003)); g.stroke(); // shadow
        g.strokeStyle = '#e2e4e2'; g.lineWidth = P(0.0022); g.beginPath(); g.moveTo(X(cx), Y(y)); g.lineTo(X(cx), Y(y + up * 0.011)); g.stroke();
        g.fillStyle = '#f2f2ee'; g.beginPath(); g.arc(X(cx), Y(y + up * 0.011), P(0.0018), 0, 7); g.fill();
        hg.fillStyle = '#d0d0d0'; hg.beginPath(); hg.arc(X(cx), Y(y), P(0.0045), 0, 7); hg.fill();
        if (labels) text(pick(WORDS).slice(0, 5), cx, y + 0.016, 0.0034);
      }
    };
    const digits = (x, y, rw, rh) => {
      rect(g, x - rw / 2 - 0.003, y - rh / 2 - 0.003, rw + 0.006, rh + 0.006, '#151617'); raised(x - rw / 2 - 0.003, y - rh / 2 - 0.003, rw + 0.006, rh + 0.006, 1.3);
      rect(g, x - rw / 2, y - rh / 2, rw, rh, '#070808'); rg.fillStyle = '#1c1c1c'; rg.fillRect(X(x - rw / 2), Y(y + rh / 2), P(rw), P(rh));
      text(String(Math.floor(rnd() * 9000 + 1000)), x, y, rh * 0.62, '#3f2a14', false);
    };
    const grille = (x, y, rw, rh) => {
      rect(g, x - rw / 2, y - rh / 2, rw, rh, '#121314'); raised(x - rw / 2, y - rh / 2, rw, rh, 1.5);
      for (let yy = y - rh / 2 + 0.003; yy < y + rh / 2 - 0.002; yy += 0.0045) { rect(g, x - rw / 2 + 0.003, yy, rw - 0.006, 0.0018, '#2d3031'); hg.fillStyle = '#a8a8a8'; hg.fillRect(X(x - rw / 2 + 0.003), Y(yy + 0.0018), P(rw - 0.006), P(0.0018)); }
    };
    const buttons = (x, y, n, dx, s = 0.011) => {
      for (let k = 0; k < n; k++) { const cx = x + k * dx; rect(g, cx - s / 2, y - s / 2, s, s, '#cfd1cc'); raised(cx - s / 2, y - s / 2, s, s, 2); rect(g, cx - s / 2, y - s / 2, s, s * 0.25, 'rgba(0,0,0,0.25)'); }
    };
    const knobDot = (x, y, r) => {
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(X(x + r * 0.25), Y(y - r * 0.3), P(r * 1.05), 0, 7); g.fill();
      const gr = g.createRadialGradient(X(x - r * 0.3), Y(y + r * 0.3), 0, X(x), Y(y), P(r)); gr.addColorStop(0, '#4a4d4f'); gr.addColorStop(1, '#111213');
      g.fillStyle = gr; g.beginPath(); g.arc(X(x), Y(y), P(r), 0, 7); g.fill(); hg.fillStyle = '#e0e0e0'; hg.beginPath(); hg.arc(X(x), Y(y), P(r), 0, 7); hg.fill();
      g.strokeStyle = '#e8e8e2'; g.lineWidth = Math.max(1, P(r * 0.15)); const a = rnd() * 6; g.beginPath(); g.moveTo(X(x), Y(y)); g.lineTo(X(x + Math.sin(a) * r * 0.9), Y(y + Math.cos(a) * r * 0.9)); g.stroke();
    };
    // darker instrument plates behind the occupied items (Antonov panels: gauges sit on grey-blue cluster plates)
    for (const r of rects) {
      const [x0, y0, x1, y1] = r; if (x1 - x0 < 0.02 || y1 - y0 < 0.02 || x1 - x0 > w * 0.8) continue;
      const pd = 0.004; g.fillStyle = 'rgba(25,45,50,0.16)'; g.fillRect(X(x0 - pd), Y(y1 + pd), P(x1 - x0 + 2 * pd), P(y1 - y0 + 2 * pd));
      raised(x0 - pd, y0 - pd, x1 - x0 + 2 * pd, y1 - y0 + 2 * pd, 0.8);
    }
    // ---- a module = inset sub-plate filled with one or two kinds of content
    const module = (x0, y0, mw, mh) => {
      const tone = plate || (rnd() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)');
      rect(g, x0, y0, mw, mh, tone); raised(x0, y0, mw, mh, 1);
      g.strokeStyle = 'rgba(15,25,28,0.55)'; g.lineWidth = Math.max(1, P(0.0008)); g.strokeRect(X(x0), Y(y0 + mh), P(mw), P(mh));
      rg.fillStyle = 'rgba(180,180,180,0.4)'; rg.fillRect(X(x0), Y(y0 + mh), P(mw), P(mh));
      if (mw > 0.05 && mh > 0.05) for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) screw(x0 + 0.005 + sx * (mw - 0.01), y0 + 0.005 + sy * (mh - 0.01));
      const ix = x0 + 0.012, iw = mw - 0.024, top = y0 + mh - 0.008;
      let y = top;
      if (mh > 0.045 && rnd() < 0.7) { text(pick(WORDS) + (rnd() < 0.4 ? ' ' + pick(WORDS) : ''), x0 + mw / 2, y - 0.004, 0.0048); y -= 0.012; }
      const rows = [];
      while (y - y0 > 0.02) {
        const room = y - y0 - 0.006, k = rnd();
        if (k < 0.3 && room > 0.042 && iw > 0.04) { const r = Math.min(0.022, room / 2.6, iw / 2.4), n = Math.max(1, Math.floor(iw / (r * 2.5))); rows.push(['dial', y - r * 1.25, r, n]); y -= r * 2.55; }
        else if (k < 0.5 && room > 0.022) { const lh = 0.009 + rnd() * 0.006, lw = lh * (1.6 + rnd()), n = Math.max(1, Math.floor(iw / (lw + 0.005))); rows.push(['lamp', y - lh / 2 - 0.003, lw, lh, n]); y -= lh + 0.009; }
        else if (k < 0.72 && room > 0.032) { const n = Math.max(1, Math.floor(iw / 0.022)); rows.push(['tog', y - 0.022, n]); y -= 0.034; }
        else if (k < 0.8 && room > 0.022 && iw > 0.05) { rows.push(['dig', y - 0.01, Math.min(0.06, iw * 0.8), 0.014]); y -= 0.024; }
        else if (k < 0.88 && room > 0.02) { const n = Math.max(1, Math.floor(iw / 0.017)); rows.push(['btn', y - 0.008, n]); y -= 0.02; }
        else if (k < 0.95 && room > 0.026) { const n = Math.max(1, Math.floor(iw / 0.03)); rows.push(['knob', y - 0.012, n]); y -= 0.028; }
        else if (room > 0.02) { rows.push(['grille', y - 0.01, Math.min(iw, 0.09), 0.016]); y -= 0.024; }
        else break;
      }
      for (const r of rows) {
        if (r[0] === 'dial') { const [, yy, rr, n] = r, dx = iw / n; for (let q = 0; q < n; q++) dial(ix + dx * (q + 0.5), yy, rr); }
        if (r[0] === 'lamp') { const [, yy, lw, lh, n] = r, dx = iw / n; lampRow(ix + dx / 2, yy, n, lw, lh, dx); }
        if (r[0] === 'tog') { const [, yy, n] = r, dx = iw / n; toggles(ix + dx / 2, yy, n, dx); }
        if (r[0] === 'dig') digits(x0 + mw / 2, r[1], r[2], r[3]);
        if (r[0] === 'btn') { const [, yy, n] = r, dx = iw / n; buttons(ix + dx / 2, yy, n, dx); }
        if (r[0] === 'knob') { const [, yy, n] = r, dx = iw / n; for (let q = 0; q < n; q++) knobDot(ix + dx * (q + 0.5), yy, 0.0075); }
        if (r[0] === 'grille') grille(x0 + mw / 2, r[1], r[2], r[3]);
      }
    };
    // ---- greedy fill: scan rows top-down, grow the largest free rectangle (capped) at each free cell
    for (let j = ny - 1; j >= 0; j--) for (let i = 0; i < nx; i++) {
      if (occ[j * nx + i] || rnd() > density) continue;
      // grow width then height (downward)
      let cw = 0; while (cw < 22 && i + cw < nx && !occ[j * nx + i + cw]) cw++;
      let ch = 0; while (ch < 26 && j - ch >= 0 && free(i, j - ch, cw, 1)) ch++;
      if (cw < 2 || ch < 1) { occ[j * nx + i] = 1; continue; }
      if (cw >= 3 && ch >= 3 || cw >= 5 && ch >= 2) {
        const x0 = i * cell - w / 2, y1 = (j + 1) * cell - h / 2, mh = ch * cell, mw = cw * cell;
        module(x0 + 0.002, y1 - mh + 0.002, mw - 0.004, mh - 0.004);
      } else {
        const x0 = i * cell - w / 2, y1 = (j + 1) * cell - h / 2;
        const k = rnd();
        if (k < 0.45 && cw >= 3) lampRow(x0 + 0.008, y1 - 0.007, Math.max(1, Math.floor((cw * cell - 0.006) / 0.016)), 0.012, 0.008, 0.016);
        else if (k < 0.75) { g.fillStyle = '#16181a'; g.fillRect(X(x0 + 0.002), Y(y1 - 0.004), P(cw * cell - 0.004), P(Math.min(ch * cell, 0.012))); text(pick(WORDS), x0 + cw * cell / 2, y1 - 0.004 - Math.min(ch * cell, 0.012) / 2 + 0.004, 0.004); }
      }
      for (let b = j - ch + 1; b <= j; b++) for (let a = i; a < i + cw; a++) occ[b * nx + a] = 1;
    }
  };
}
