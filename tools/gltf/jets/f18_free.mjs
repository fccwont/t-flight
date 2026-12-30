// The pieces of the F/A-18C's office that stand free (throttle grips, stick grip, pedals) in a size a game can use: from the single files of the
// OpenHornet project (https://www.OpenHornet.com, CC BY-NC-SA 4.0; meshes collected by _dbg/f18/mf.py).
//   node tools/gltf/jets/f18_free.mjs    _dbg/f18/oh/mf.json + mf.bin + stick.obj -> _dbg/f18/oh/free.json + free.bin
// Every piece in a frame of its own: x right, y up, z aft, metres.
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
const DIR = '_dbg/f18/oh/', J = JSON.parse(fs.readFileSync(DIR + 'mf.json', 'utf8')), B = fs.readFileSync(DIR + 'mf.bin'), out = [], bins = []; let at = 0; await MeshoptSimplifier.ready;
const raw = (name) => { const e = J.find((x) => x.file.includes(name)); if (!e) throw new Error('no file ' + name); const cut = (o, n) => B.buffer.slice(B.byteOffset + o, B.byteOffset + o + n); return { P: new Float32Array(cut(e.p, e.n * 12)), I: new Uint32Array(cut(e.x, e.t * 12)) }; };
// list of [mesh, matrix function] -> one piece; mm: largest error
function piece(name, L, mm) {
  const pos = [], idx = [], seen = new Map(); for (const [{ P, I }, put] of L) for (let k = 0; k < I.length; k += 3) { const t = [0, 1, 2].map((q) => { const v = I[k + q] * 3, p = put(P[v], P[v + 1], P[v + 2]), key = p.map((x) => Math.round(x * 2e5)).join(); let i = seen.get(key); if (i === undefined) { i = pos.length / 3; seen.set(key, i); pos.push(...p); } return i; }); if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) idx.push(...t); }
  const V = new Float32Array(pos), [S] = MeshoptSimplifier.simplify(new Uint32Array(idx), V, 3, 0, mm / 1000, ['ErrorAbsolute']), used = new Map(), Q = [], X = new Uint32Array(S.length); S.forEach((v, k) => { let i = used.get(v); if (i === undefined) { i = Q.length / 3; used.set(v, i); Q.push(V[v * 3], V[v * 3 + 1], V[v * 3 + 2]); } X[k] = i; });
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; Q.forEach((x, k) => { lo[k % 3] = Math.min(lo[k % 3], x); hi[k % 3] = Math.max(hi[k % 3], x); }); const F = Buffer.from(new Float32Array(Q).buffer), G = Buffer.from(X.buffer);
  out.push({ name, n: Q.length / 3, t: X.length / 3, p: at, x: at + F.length, lo, hi }); bins.push(F, G); at += F.length + G.length; console.log(name.padEnd(12), `${idx.length / 3} -> ${X.length / 3} triangles`, lo.map((x) => +x.toFixed(4)), hi.map((x) => +x.toFixed(4)));
}
const grip = (x, y, z) => [-x, z, y]; // (raw: x left, y aft, z up)
piece('gripR', [[raw('OH4A9_107'), grip], [raw('OH4A9_108'), grip]], 0.2);
piece('gripL', [[raw('OH4A9_206'), grip], [raw('OH4A9_207'), grip]], 0.2);
const flat = (x, y, z) => [x, y, z]; // (caps of the thumb switches: axis z)
piece('tdc', [[raw('OH4A9_113'), flat], [raw('OH4A9_114'), flat], [raw('OH4A9_120'), (x, y, z) => [x, y, z + 0.0075]]], 0.2);
piece('spdcap', [[raw('OH4A9_117'), flat], [raw('OH4A9_122'), flat]], 0.2); piece('hat', [[raw('OH4A9_118'), flat]], 0.15);
piece('liftR', [[raw('OH4A9_104'), flat]], 0.2); piece('liftL', [[raw('OH4A9_204'), flat]], 0.2); piece('friction', [[raw('OH4A9_24_'), flat]], 0.3); piece('coverplate', [[raw('OH4A9A4_10'), flat]], 0.15);
piece('pedalL', [[raw('OH2A8A1_10_LH'), flat]], 0.35); piece('pedalR', [[raw('OH2A8A1_11_RH'), flat]], 0.35);
{ const P = [], I = []; for (const l of fs.readFileSync(DIR + 'stick.obj', 'latin1').split('\n')) { if (l.startsWith('v ')) P.push(...l.split(/\s+/).slice(1, 4).map((x) => +x / 1000)); else if (l.startsWith('f ')) { const q = l.trim().split(/\s+/).slice(1).map((s) => parseInt(s, 10) - 1); for (let i = 1; i + 1 < q.length; i++) I.push(q[0], q[i], q[i + 1]); } } piece('stick', [[{ P, I }, flat]], 0.15); }
fs.writeFileSync(DIR + 'free.json', JSON.stringify(out)); fs.writeFileSync(DIR + 'free.bin', Buffer.concat(bins));
