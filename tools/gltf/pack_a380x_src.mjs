// Reader for the FlyByWire A380X cockpit (Asobo-optimised glTF): real vertex layout, sub-ranges, node matrices.
//   positions float3, tangents / normals signed bytes, TEXCOORD marked SHORT = half float, primitives of a mesh share one
//   vertex / index accessor with extras.ASOBO_primitive { BaseVertexIndex, StartIndex, PrimitiveCount, VertexCount }.
import fs from 'node:fs';

const half = new Float32Array(65536);
for (let h = 0; h < 65536; h++) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  half[h] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? 0 : s * 65504) : s * (1 + m / 1024) * 2 ** (e - 15);
}

export const M4 = {
  id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
  trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
    const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    return [(1 - yy - zz) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0, (xy - wz) * s[1], (1 - xx - zz) * s[1], (yz + wx) * s[1], 0, (xz + wy) * s[2], (yz - wx) * s[2], (1 - xx - yy) * s[2], 0, t[0], t[1], t[2], 1];
  },
  pt(m, x, y, z) { return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]; },
  dir(m, x, y, z) { return [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z]; },
  inv(m) {
    const a = m, o = new Array(16);
    const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
    const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
    return o;
  },
};

export class Src {
  constructor(file) {
    this.g = JSON.parse(fs.readFileSync(file, 'utf8'));
    this.b = fs.readFileSync(file.replace(/\.gltf$/, '.bin'));
    this.dv = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength);
    const N = this.g.nodes;
    this.parent = new Int32Array(N.length).fill(-1);
    N.forEach((n, i) => n.children?.forEach((c) => (this.parent[c] = i)));
    this.byName = new Map();
    N.forEach((n, i) => { if (n.name && !this.byName.has(n.name)) this.byName.set(n.name, i); });
    this._w = new Map();
  }
  // plain accessor (float / int) -> numbers
  acc(i) {
    const a = this.g.accessors[i], v = this.g.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type], sz = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
    const st = v.byteStride || n * sz, o0 = (v.byteOffset || 0) + (a.byteOffset || 0), out = new Float64Array(a.count * n), D = this.dv;
    const rd = { 5120: (o) => D.getInt8(o), 5121: (o) => D.getUint8(o), 5122: (o) => D.getInt16(o, true), 5123: (o) => D.getUint16(o, true), 5125: (o) => D.getUint32(o, true), 5126: (o) => D.getFloat32(o, true) }[a.componentType];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = rd(o0 + k * st + c * sz);
    return out;
  }
  local(i) { const n = this.g.nodes[i]; return n.matrix ? n.matrix : M4.trs(n.translation, n.rotation, n.scale); }
  world(i) { if (this._w.has(i)) return this._w.get(i); const p = this.parent[i], m = p < 0 ? this.local(i) : M4.mul(this.world(p), this.local(i)); this._w.set(i, m); return m; }
  // one primitive -> { pos, nrm, uv, uv2, col, idx, joints, weights } (own compact vertex range)
  prim(q) {
    const g = this.g, D = this.dv, A = q.attributes, ex = q.extras?.ASOBO_primitive || {}, a = g.accessors[A.POSITION], v = g.bufferViews[a.bufferView], st = v.byteStride;
    const base = ex.BaseVertexIndex || 0, nv = ex.VertexCount ?? a.count, nt = ex.PrimitiveCount ?? g.accessors[q.indices].count / 3, si = ex.StartIndex || 0;
    const off = (k) => { const x = g.accessors[A[k]], w = g.bufferViews[x.bufferView]; return (w.byteOffset || 0) + (x.byteOffset || 0) + base * st; };
    const P = off('POSITION'), N = off('NORMAL'), T0 = off('TEXCOORD_0'), T1 = A.TEXCOORD_1 != null ? off('TEXCOORD_1') : -1, C = A.COLOR_0 != null ? off('COLOR_0') : -1, TG = off('TANGENT');
    const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), uv2 = new Float32Array(nv * 2), col = new Float32Array(nv * 4).fill(1), tan = new Float32Array(nv * 4);
    const cs = A.COLOR_0 != null && g.accessors[A.COLOR_0].componentType === 5123;
    for (let i = 0; i < nv; i++) {
      const o = i * st;
      for (let k = 0; k < 3; k++) { pos[i * 3 + k] = D.getFloat32(P + o + k * 4, true); nrm[i * 3 + k] = Math.max(-1, D.getInt8(N + o + k) / 127); }
      for (let k = 0; k < 4; k++) tan[i * 4 + k] = Math.max(-1, D.getInt8(TG + o + k) / 127);
      for (let k = 0; k < 2; k++) { uv[i * 2 + k] = half[D.getUint16(T0 + o + k * 2, true)]; if (T1 >= 0) uv2[i * 2 + k] = half[D.getUint16(T1 + o + k * 2, true)]; }
      if (C >= 0) for (let k = 0; k < 4; k++) col[i * 4 + k] = cs ? half[D.getUint16(C + o + k * 2, true)] : D.getUint8(C + o + k) / 255;
    }
    const ia = g.accessors[q.indices], iv = g.bufferViews[ia.bufferView], i0 = (iv.byteOffset || 0) + (ia.byteOffset || 0), idx = new Uint32Array(nt * 3), s4 = ia.componentType === 5125;
    for (let i = 0; i < nt * 3; i++) idx[i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i] = s4 ? D.getUint32(i0 + (si + i) * 4, true) : D.getUint16(i0 + (si + i) * 2, true); // (Direct3D winding: 0 2 1)
    let joints = null, weights = null;
    if (A.JOINTS_0 != null) {
      joints = new Uint16Array(nv * 4); weights = new Float32Array(nv * 4);
      const J = off('JOINTS_0'), W = off('WEIGHTS_0'), wa = g.accessors[A.WEIGHTS_0], ja = g.accessors[A.JOINTS_0];
      for (let i = 0; i < nv; i++) for (let k = 0; k < 4; k++) {
        joints[i * 4 + k] = ja.componentType === 5123 ? D.getUint16(J + i * st + k * 2, true) : D.getUint8(J + i * st + k);
        weights[i * 4 + k] = wa.type === 'SCALAR' ? +(k === 0) : wa.componentType === 5123 ? D.getUint16(W + i * st + k * 2, true) / 65535 : D.getFloat32(W + i * st + k * 4, true);
      }
    }
    return { pos, nrm, tan, uv, uv2, col, idx, joints, weights, mat: q.material };
  }
  path(i) { const out = []; for (let k = i; k >= 0; k = this.parent[k]) out.unshift(this.g.nodes[k].name); return out.join('/'); }
}
