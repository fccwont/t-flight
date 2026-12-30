// Writing models for the native program: files made of chunks, points in its layouts, pictures (used by airports_page.js and fly_page.js).
import * as THREE from 'three';

export const LAY = { four: 32, tex: 32, colour: 24, runway: 72, ac: 28 }, LAYNO = { four: 0, tex: 1, colour: 2, runway: 3, ac: 4 };
export const H = THREE.DataUtils.toHalfFloat, fnv = (h, u8) => { for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return h >>> 0; }, text = (t) => new TextEncoder().encode(t);
export class File { constructor() { this.l = []; }
  add(tag, ...parts) { const bufs = parts.map((p) => new Uint8Array(p.buffer, p.byteOffset, p.byteLength)); let n = 0; for (const b of bufs) n += b.length; const pad = (4 - n % 4) % 4; this.l.push(text(tag.padEnd(4)), new Uint8Array(new Uint32Array([(n + pad) / 4]).buffer), ...bufs); if (pad) this.l.push(new Uint8Array(pad)); }
  blob() { return new Blob(this.l); } }

// points of a geometry in one of the layouts; matrix = its place; colour = of the material
export class Points {
  constructor(lay) { this.lay = lay; this.size = LAY[lay]; this.b = new ArrayBuffer(1 << 16); this.n = 0; this.i = []; this.lo = [1e9, 1e9, 1e9]; this.hi = [-1e9, -1e9, -1e9]; this.view(); }
  view() { this.f = new Float32Array(this.b); this.h = new Uint16Array(this.b); this.c = new Int8Array(this.b); this.u = new Uint8Array(this.b); }
  room(k) { const need = (this.n + k) * this.size; if (need <= this.b.byteLength) return; let s = this.b.byteLength; while (s < need) s *= 2; const b = new ArrayBuffer(s); new Uint8Array(b).set(new Uint8Array(this.b, 0, this.n * this.size)); this.b = b; this.view(); }
  add(g, M, col, o = {}) {
    const A = g.attributes, P = A.position, N = A.normal, n = P.count, base = this.n, v = new THREE.Vector3(), w = new THREE.Vector3(), NM = new THREE.Matrix3().getNormalMatrix(M), flip = M.determinant() < 0 !== !!o.back, sg = o.back ? -1 : 1;
    this.room(n); const four = A[o.four], uv = A[o.uv || 'uv'], C = o.white ? null : A.color, T = o.tex, tuv = new THREE.Vector2(), r = this.size;
    if (T) T.updateMatrix();
    for (let i = 0; i < n; i++) {
      const at = (base + i) * r, f = at >> 2, h = at >> 1; v.fromBufferAttribute(P, i).applyMatrix4(M); this.f[f] = v.x; this.f[f + 1] = v.y; this.f[f + 2] = v.z;
      this.lo[0] = Math.min(this.lo[0], v.x); this.lo[1] = Math.min(this.lo[1], v.y); this.lo[2] = Math.min(this.lo[2], v.z); this.hi[0] = Math.max(this.hi[0], v.x); this.hi[1] = Math.max(this.hi[1], v.y); this.hi[2] = Math.max(this.hi[2], v.z);
      if (N) w.fromBufferAttribute(N, i).applyMatrix3(NM).normalize().multiplyScalar(sg); else w.set(0, 1, 0);
      for (let k = 0; k < 3; k++) this.c[at + 12 + k] = Math.round(Math.max(-1, Math.min(1, w.getComponent(k))) * 127);
      if (this.lay === 'four') { for (let k = 0; k < 4; k++) this.f[f + 4 + k] = four && k < four.itemSize ? four.getComponent(i, k) : 0; }
      else if (this.lay === 'runway') { this.f[f + 4] = A.aDir.getX(i); this.f[f + 5] = A.aDir.getY(i); ['aRw', 'aRw2', 'aRw3'].forEach((q, j) => { for (let k = 0; k < 4; k++) this.f[f + 6 + j * 4 + k] = A[q].getComponent(i, k); }); }
      else if (this.lay === 'ac') { this.u[at + 15] = A.aSlot ? A.aSlot.getX(i) : 0; for (let k = 0; k < 4; k++) this.u[at + 16 + k] = Math.round(C.getComponent(i, k) * 255); if (A.aLUv) { this.f[f + 5] = A.aLUv.getX(i); this.f[f + 6] = A.aLUv.getY(i); } }
      else {
        let q = h + 8; if (this.lay === 'tex') { tuv.set(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0); if (T) tuv.applyMatrix3(T.matrix); this.f[f + 4] = tuv.x; this.f[f + 5] = tuv.y; q = h + 12; }
        for (let k = 0; k < 3; k++) this.h[q + k] = H((C ? C.getComponent(i, k) : 1) * (col ? col[k] : 1)); this.h[q + 3] = H(o.alpha !== undefined ? o.alpha * (C && C.itemSize === 4 ? C.getW(i) : 1) : 1);
      }
    }
    this.n += n; const I = g.index, m = I ? I.count : n;
    for (let i = 0; i + 2 < m; i += 3) { const a = I ? I.getX(i) : i, b = I ? I.getX(i + 1) : i + 1, c = I ? I.getX(i + 2) : i + 2; if (flip) this.i.push(base + a, base + c, base + b); else this.i.push(base + a, base + b, base + c); }
  }
  ball() { const c = [0, 1, 2].map((k) => (this.lo[k] + this.hi[k]) / 2); return [...c, Math.hypot(...[0, 1, 2].map((k) => (this.hi[k] - this.lo[k]) / 2))]; }
  bytes() { return new Uint8Array(this.b, 0, this.n * this.size); }
}

export const sent = new Set();
export const put = (name, body) => fetch('/put/' + name, { method: 'PUT', body });
export const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// a picture as png, its first row = the first row of the texture
export async function png(name, t, layer = 0) {
  const im = t.image, w = im.width, h = im.height, c = canvasOf(w, h), g = c.getContext('2d');
  if (im.data) { const d = new Uint8ClampedArray(im.data.buffer, im.data.byteOffset + layer * w * h * 4, w * h * 4), id = new ImageData(new Uint8ClampedArray(d), w, h); g.putImageData(id, 0, 0); }
  else { if (t.flipY) { g.translate(0, h); g.scale(1, -1); } g.drawImage(im, 0, 0); }
  const h32 = fnv(2166136261 ^ w, new Uint8Array(g.getImageData(0, 0, w, h).data.buffer)).toString(16).padStart(8, '0'); name ||= `p_${h32}.png`;
  if (!sent.has(name)) { sent.add(name); await put(name, await new Promise((r) => c.toBlob(r, 'image/png'))); } return { file: name, w, h };
}
