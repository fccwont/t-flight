// F-22A office from FlightGear (github.com/racerretrocoder/Flightgear-F-22A-Raptor, GPL-2.0) -> assets/models/f22_pit.glb
//   Models/Interior/protocp.ac (tub, panel, consoles, ACES II seat, stick, throttles, switches) + Instruments/hud/hud.ac.
// Source files are kept in _dbg/fgmil/f22p. The FG display pages are left out: sim/f22/f22fgpit.js puts our live screens on
// the screen faces. AC3D (x aft, y up, z left) -> glTF (x right, y up, z aft), FG origin kept (FG pilot eye 0, 0.3, -5.1).
// Untextured parts share one vertex-coloured material; everything the sim moves or clicks is a node of its own.
// Usage: node tools/gltf/pack_f22pit.mjs [--list]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core'; import sharp from 'sharp';
import { parseAC } from './fgac.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), SRC = path.join(ROOT, '_dbg/fgmil/f22p/Models/Interior');
const FILES = [{ f: 'protocp.ac', at: [0, 0, 0] }, { f: 'Instruments/hud/hud.ac', at: [-5.843, 0.025, 0], node: 'hud' }];
const DROP = /-axis$|axis$|^stick(aileron|elevator)$|^main-chute|^pitot-tubes|^wavefront obj$|^(mfd\dscreen|smallscreen2?)$/;
// single nodes: [name, regex, optional box test on the centre (pit frame)]
const NODES = [['stick', /^Stick$/], ['throtL', /^lthrot$/], ['throtR', /^(rthrot|rthrot2|throtbutton)$/], ['gear', /^LDGHNDL$/], ['hook', /^hooksw$/], ['pbrake', /^pbrake$/], ['marm', /^MSTARM$/], ['bayL', /^lbd$/], ['bayR', /^rbd$/],
  ['ldg', /^LDGLIGHT$/], ['taxi', /^taxi$/], ['nav', /^navlights$/], ['beacon', /^beaconlights$/], ['pnl', /^PNLLT$/], ['batt', /^BATSWITCH$/], ['jfsL', /^jfsStartL$/], ['jfsR', /^jfsStartR$/], ['apu', /^apustart$/], ['cutL', /^cutoffL$/], ['cutR', /^cutoffR$/],
  ['jett', /^jett$/], ['pedR', /^CPT-R-pedal$/], ['pedL', /^CPT-L-pedal$/], ['eject', /^EJECT$/]];
const nodes = new Map(), screens = {}, keys = [];
const get = (n, k) => { const N = nodes.get(n) || nodes.set(n, new Map()).get(n); return N.get(k) || N.set(k, { p: [], n: [], u: [], c: [] }).get(k); };
let tris = 0; const list = [];
for (const F of FILES) {
  const ac = parseAC(path.join(SRC, F.f));
  const walk = (o, l0) => {
    const l = (o.loc || [0, 0, 0]).map((v, i) => v + l0[i]);
    if (o.verts?.length && o.surfs?.length) {
      const P = o.verts.map((v) => [-(v[2] + l[2]) + F.at[2], v[1] + l[1] + F.at[1], v[0] + l[0] + F.at[0]]);
      const lo = [0, 1, 2].map((k) => Math.min(...P.map((p) => p[k]))), hi = [0, 1, 2].map((k) => Math.max(...P.map((p) => p[k]))), c = lo.map((v, k) => (v + hi[k]) / 2), s = lo.map((v, k) => hi[k] - v);
      list.push([F.node || '', o.name, o.surfs.length, c.map((v) => v.toFixed(3)).join(), s.map((v) => v.toFixed(3)).join(), o.texture || '-'].join(' '));
      if (/^(mfd\dscreen|smallscreen2?)$/.test(o.name)) screens[o.name] = [c, s];
      if (!(F.node ? /^(hudglass|tint|locka|lock-axis)$/ : DROP).test(o.name) && !(s[2] > 1.2 && /^box$/.test(o.name)) && !(s[2] > 0.5 && /^(i4|i7|CL5|object|rect2)$/.test(o.name) && s[0] < 0.2 && c[2] < -5.7)) {
        const node = F.node || NODES.find(([, re]) => re.test(o.name))?.[0] || 'static';
        if (s[0] < 0.018 && s[1] < 0.05 && Math.abs(s[0] - 0.016) < 0.003 && o.surfs.length <= 19) keys.push([o.name, ...c.map((v) => +v.toFixed(4))]);
        const T = o.texture ? path.join(SRC, path.dirname(F.f), o.texture.replace(/\\/g, '/').replace(/^.*Interior\//, '')) : '', tex = T && fs.existsSync(T) ? T : '';
        const tr = o.texrep || [1, 1], to = o.texoff || [0, 0];
        const N = []; const at = P.map(() => []);
        o.surfs.forEach((q, i) => { let n = [0, 0, 0]; const r = q.refs; if ((q.flags & 15) !== 0 || r.length < 3) { N.push(null); return; }
          for (let k = 0; k < r.length; k++) { const a = P[r[k][0]], b = P[r[(k + 1) % r.length][0]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
          const A = Math.hypot(...n) || 1; N.push([n.map((v) => v / A), A]); for (const k of r) at[k[0]].push(i); });
        o.surfs.forEach((q, i) => {
          if (!N[i]) return; const m = ac.mats[q.mat] || { rgb: [0.5, 0.5, 0.5] }, G = get(node, tex || '-'), fn = N[i][0];
          const cn = q.refs.map((r) => { if (!(q.flags & 16)) return fn; const a = [0, 0, 0]; for (const j of at[r[0]]) { const [g, A] = N[j]; if (g[0] * fn[0] + g[1] * fn[1] + g[2] * fn[2] > 0.72) for (let k = 0; k < 3; k++) a[k] += g[k] * A; } const L = Math.hypot(...a) || 1; return a.map((v) => v / L); });
          for (let k = 1; k + 1 < q.refs.length; k++) { tris++; for (const j of [0, k, k + 1]) { const r = q.refs[j]; G.p.push(...P[r[0]]); G.n.push(...cn[j]); G.u.push(r[1] * tr[0] + to[0], 1 - (r[2] * tr[1] + to[1])); G.c.push(...m.rgb); } }
        });
      }
    }
    for (const k of o.kids || []) walk(k, l);
  };
  for (const r of ac.roots) walk(r, [0, 0, 0]);
}
if (process.argv.includes('--list')) { console.log(list.join('\n')); process.exit(); }
const doc = new Document(), buf = doc.createBuffer(), sc = doc.createScene('f22_pit'), mats = new Map();
for (const [name, N] of nodes) {
  const mesh = doc.createMesh(name), node = doc.createNode(name).setMesh(mesh);
  for (const [tex, G] of N) {
    if (!mats.has(tex)) {
      const m = doc.createMaterial(tex === '-' ? 'paint' : path.basename(tex)).setRoughnessFactor(0.75).setMetallicFactor(0).setDoubleSided(true);
      if (tex !== '-') { const im = sharp(tex), md = await im.metadata(), k = Math.min(1, 1024 / Math.max(md.width, md.height)); const st = md.hasAlpha ? (await sharp(tex).stats()).channels[3].min : 255;
        m.setBaseColorTexture(doc.createTexture(path.basename(tex)).setMimeType('image/webp').setImage(await im.resize(Math.round(md.width * k)).webp({ quality: 88 }).toBuffer())); if (st < 128) m.setAlphaMode('MASK').setAlphaCutoff(0.4); }
      mats.set(tex, m);
    }
    // weld identical corners
    const map = new Map(), idx = [], p = [], n = [], u = [], c = [];
    for (let i = 0; i < G.p.length / 3; i++) {
      const key = [...G.p.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * 2e4)), ...G.n.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * 60)), ...G.c.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * 255)), ...(tex === '-' ? [] : G.u.slice(i * 2, i * 2 + 2).map((v) => Math.round(v * 4096)))].join();
      let k = map.get(key); if (k == null) { k = p.length / 3; map.set(key, k); p.push(...G.p.slice(i * 3, i * 3 + 3)); n.push(...G.n.slice(i * 3, i * 3 + 3)); u.push(...G.u.slice(i * 2, i * 2 + 2)); c.push(...G.c.slice(i * 3, i * 3 + 3).map((v) => Math.round(255 * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)))); }
      idx.push(k);
    }
    const A = (a, t, nrm) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a).setNormalized(!!nrm);
    const pr = doc.createPrimitive().setMaterial(mats.get(tex)).setIndices(A(new Uint32Array(idx), 'SCALAR')).setAttribute('POSITION', A(new Float32Array(p), 'VEC3')).setAttribute('NORMAL', A(new Float32Array(n), 'VEC3'));
    { const q = new Uint8Array((c.length / 3) * 4).fill(255); for (let i = 0; i < c.length / 3; i++) q.set(c.slice(i * 3, i * 3 + 3), i * 4); pr.setAttribute('COLOR_0', A(q, 'VEC4', true)); } if (tex !== '-') pr.setAttribute('TEXCOORD_0', A(new Float32Array(u), 'VEC2'));
    mesh.addPrimitive(pr);
  }
  sc.addChild(node);
}
sc.setExtras({ screens, keys });
doc.getRoot().getAsset().copyright = 'GPL-2.0, FlightGear F-22A Raptor (racerretrocoder and contributors)';
const out = path.join(ROOT, 'assets/models/f22_pit.glb'); await new NodeIO().setVertexLayout('separate').write(out, doc);
fs.writeFileSync(out.replace('.glb', '-LICENSE.txt'), `assets/models/f22_pit.glb
F-22A cockpit (tub, instrument panel, side consoles, seat, stick, throttles, HUD frame) from the FlightGear F-22A Raptor,
https://github.com/racerretrocoder/Flightgear-F-22A-Raptor (Models/Interior), (c) its contributors (see the repository history).
Licence: GNU General Public License v2.0, https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted by tools/gltf/pack_f22pit.mjs (display pages left out). The source of this conversion is the repository above.
`);
console.log(tris, 'tris', (fs.statSync(out).size / 1e6).toFixed(1) + 'MB', 'mats', mats.size, 'nodes', [...nodes.keys()].join(' ')); console.log(JSON.stringify(screens), keys.length, 'keys');
