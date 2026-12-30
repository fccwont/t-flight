// node tools/gltf/jets/f18_pose.mjs <in.glb> <out.glb> "prop=value,prop=value;..." [regex of the parts to keep]: the moving parts of a FlightGear glb brought into place for
// these values, written as resting parts (for offline pictures). Several poses: one file each, <out>_0.glb, <out>_1.glb ...
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import * as M from './f18_gear.mjs';
const [, , IN, OUT, POSES, KEEP] = process.argv, keep = KEEP ? new RegExp(KEEP) : null, norm = (p) => String(p).trim().replace(/^\/+/, '').replace(/\[0\]/g, '');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const mul4 = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }, I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const interp = (t, v) => { if (v <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (v <= t[i][0]) { const [a, b] = [t[i - 1], t[i]]; return a[1] + ((b[1] - a[1]) * (v - a[0])) / (b[0] - a[0]); } return t[t.length - 1][1]; };
const list = POSES.split(';');
for (let q = 0; q < list.length; q++) {
  const V = Object.fromEntries(list[q].split(',').filter(Boolean).map((x) => { const [k, v] = x.split('='); return [norm(k), +v]; })), G = (p) => V[norm(p)] ?? 0;
  const val = (x) => (x.t === 'property' ? G(x.v) : x.t === 'value' ? +x.v : ex(x)), ex = (x) => { const k = x.k || []; switch (x.t) { case 'property': return G(x.v); case 'value': return +x.v; case 'sum': return k.reduce((s, y) => s + ex(y), 0); case 'product': return k.reduce((s, y) => s * ex(y), 1); default: return k.length ? ex(k[0]) : 0; } };
  const cond = (c) => { const k = c.k || []; switch (c.t) { case 'condition': case 'and': return k.every(cond); case 'or': return k.some(cond); case 'not': return !cond(k[0]); case 'property': return !!G(c.v); case 'greater-than': return val(k[0]) > val(k[1]); case 'less-than': return val(k[0]) < val(k[1]); case 'equals': return val(k[0]) === val(k[1]); default: return true; } };
  const doc = await io.read(IN); if (process.env.GEAR) { M.gear(doc); M.rims(doc); } const anim = doc.getRoot().listNodes().find((n) => n.getName() === 'animated');
  for (const n of anim.listChildren()) {
    const e = n.getExtras(), key = `${e.inst}|${e.obj}`; if (keep && !keep.test(key)) { n.dispose(); continue; } let W = I4(), out = false;
    for (const a of e.fg || []) {
      if (a.t === 'select') { if (a.cond && !cond(a.cond)) out = true; continue; } if (!['rotate', 'translate'].includes(a.t) || (a.cond && !cond(a.cond))) continue;
      let v = a.expr ? ex(a.expr) : a.p ? G(a.p) : 0; v = a.interp ? interp(a.interp, v) : v * (a.f ?? 1) + (a.o ?? 0); if (a.min != null) v = Math.max(a.min, v); if (a.max != null) v = Math.min(a.max, v);
      let T; if (a.t === 'translate') { const l = Math.hypot(...a.a); T = I4(); for (let i = 0; i < 3; i++) T[12 + i] = (a.a[i] / l) * v; } else { const R = M.turn(a.a, v), c = a.c || [0, 0, 0]; T = [...R[0], 0, ...R[1], 0, ...R[2], 0, 0, 0, 0, 1]; for (let i = 0; i < 3; i++) T[12 + i] = c[i] - (R[0][i] * c[0] + R[1][i] * c[1] + R[2][i] * c[2]); }
      W = mul4(T, W);
    }
    if (out) n.dispose(); else { n.setMatrix(W); n.setExtras({ ...e, fg: [] }); }
  }
  await io.write(list.length > 1 ? OUT.replace(/\.glb$/, `_${q}.glb`) : OUT, doc);
}
