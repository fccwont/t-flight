// Ground vehicles from FlightGear (GPL, assets/models/static/gse-LICENSE.txt), packed by tools/gltf/pack_gse.mjs. They replace
// the procedural ones of aptgse.js by key ('fuel', 'cater@3.4', …); lifts are the same geometry with its moving parts
// (bones) set to the height. Front = -z, wheels on y = 0, metres.
import * as THREE from 'three';

let P = null, loading = null;
export const fgReady = () => !!P;
export function loadFGSE() {
  return (loading ||= fetch(new URL('../../../assets/models/static/gse.bin', import.meta.url).href).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(setFGSE).catch((e) => { console.warn('FlightGear GSE', e); }));
}
export function setFGSE(buf) { // (also used by the Node test)
  const jl = new DataView(buf).getUint32(0, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, jl))), base = 4 + jl, al = (n) => (n + 3) & ~3;
  const out = {};
  for (const [name, m] of Object.entries(meta.models)) out[name] = { ...m, lods: m.lods.map((l) => {
    let o = base + l.off; const pos = new Float32Array(buf, o, l.nv * 3); o += l.nv * 12;
    const nrm = new Int8Array(buf, o, l.nv * 4); o += l.nv * 4; const uv = new Uint16Array(buf, o, l.nv * 2); o += l.nv * 4;
    const bone = new Uint8Array(buf, o, l.nv); o += al(l.nv); return { nv: l.nv, pos, nrm, uv, bone, idx: new Uint16Array(buf, o, l.ni) };
  }) };
  P = out;
}
export function fgseTexture() {
  const t = new THREE.TextureLoader().load(new URL('../../../assets/models/static/gse.webp', import.meta.url).href);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const cl = (v, a, b) => Math.min(b, Math.max(a, v));
// moving parts: (v = [x, y, z], bone) -> v, for a platform height h
const LIFT = {
  // platform at 3.0 m when stowed; the crossed arms (7.36 m) turn about their middle (0.98 m up) and carry the box
  cater(m, h) {
    const up = Math.max(0, h - 3.0), a = Math.asin(Math.min(0.95, up / 7.36)), zc = -9.157 * -1 + m.sh[2], s = Math.sin(a), c = Math.cos(a), yc = 1.05;
    return (v, b) => { if (b === 1) v[1] += up; else if (b) { const k = b === 2 ? 1 : -1, dy = v[1] - yc, dz = v[2] - zc; v[1] = yc + up / 2 + dy * c - dz * s * k; v[2] = zc + dz * c + dy * s * k; } };
  },
  // platform 5.0 m: the flight tilts about its foot, the struts below shorten
  stairs(m, h) {
    const z0 = 5.5 + m.sh[2], z1 = 12 + m.sh[2], d = 5.0 - Math.max(2.75, h);
    return (v, b) => { if (!b) return; const t = cl((z1 - v[2]) / (z1 - z0), 0, 1), S = 0.15 + 4.85 * t; v[1] -= d * t * (b === 1 ? 1 : cl((v[1] - 1) / Math.max(0.3, S - 1), 0, 1)); };
  },
  // conveyor 0.9 m at the front end when lowered, turning about its rear end
  belt(m, h) {
    const zp = m.z[1] - 0.6, yp = 0.45, L = zp - m.z[0], a = Math.asin(cl((h - 0.95) / L, 0, 0.6)), s = Math.sin(a), c = Math.cos(a);
    return (v, b) => { if (!b) return; const dy = v[1] - yp, dz = v[2] - zp; v[1] = yp + dy * c - dz * s; v[2] = zp + dz * c + dy * s; };
  },
  // both decks modelled at 3.1 m: the front one goes to the sill, the rear one stays at dolly height
  kLoader(m, h) {
    const f = Math.max(0.95, h) - 3.1, r = 0.62 - 3.1, sc = (v, y0, H, d) => { v[1] = y0 + (v[1] - y0) * Math.max(0.12, 1 + d / H); };
    return (v, b) => { if (b === 1) v[1] += f; else if (b === 3) v[1] += r; else if (b === 2) sc(v, 0.7, 2.3, f); else if (b === 4) sc(v, 0.35, 2.6, r); else if (b === 5 && f < 0) v[1] += f * 0.65; };
  },
};
class Mix {
  constructor(lo) { this.lod = lo ? 1 : 0; this.p = []; this.n = []; this.u = []; this.i = []; }
  add(name, dz = 0, dy = 0, h = null) {
    const m = P[name], l = m.lods[this.lod], b0 = this.p.length / 3, f = LIFT[name]?.(m, h ?? 0), v = [0, 0, 0];
    for (let k = 0; k < l.nv; k++) {
      v[0] = l.pos[k * 3]; v[1] = l.pos[k * 3 + 1]; v[2] = l.pos[k * 3 + 2];
      f?.(v, l.bone[k]);
      this.p.push(v[0], v[1] + dy, v[2] + dz); this.n.push(l.nrm[k * 4] / 127, l.nrm[k * 4 + 1] / 127, l.nrm[k * 4 + 2] / 127); this.u.push(l.uv[k * 2] / 65535, l.uv[k * 2 + 1] / 65535);
    }
    for (const q of l.idx) this.i.push(q + b0);
    return this;
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i); g.computeBoundingBox(); g.computeBoundingSphere(); g.userData.fg = true;
    return g;
  }
}
const DECK = 0.62; // trailer deck height
const train = (g, item, n, first, pitch) => { g.add('bagTrac'); for (let k = 0; k < n; k++) item(first + k * pitch); return g; };
const one = (name) => (g, h) => g.add(name, 0, 0, h);
const KEYS = {
  fuel: one('fuel'), disp: one('fuel'), water: one('fuel'), lav: one('fuel'), bus: one('bus'), gpu: one('gpu'), deice: one('deice'), follow: one('follow'), fire: one('fire'),
  tugTBL: one('tugTBL'), tugTB: one('tugTB'), bagTrac: one('bagTrac'), bagCart: one('bagCart'), dolly: one('dolly'),
  cater: (g, h = 0) => g.add('cater', 0, 0, h), stairs: (g, h = 3.4) => g.add('stairs', 0, 0, h), belt: (g, h = 2) => g.add('belt', 0, 0, h), kLoader: (g, h = 3) => g.add('kLoader', 0, 0, h),
  uld: one('uld'), uldDolly: (g) => g.add('dolly').add('uld', 0, DECK), pallet: (g) => g.add('dolly').add('uld', 0, DECK),
  bagTrain: (g, n = 3) => train(g, (z) => g.add('bagCart', z), n, 3.4, 3.75),
  uldTrain: (g, n = 2) => train(g, (z) => g.add('dolly', z).add('uld', z, DECK), n, 3.3, 3.75),
  palletTrain: (g, n = 2) => KEYS.uldTrain(g, n),
};
// geometry for a key, or null (not loaded / no FlightGear model: chocks, cones)
export function fgseGeo(type, h, lo) { const f = P && KEYS[type]; return f ? f(new Mix(lo), h).geo() : null; }
