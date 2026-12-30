// Outside model of a fighter from a FlightGear aircraft -> assets/models/<id>.glb + licence file (read by sim/f22/fgrig.js)
//
//   node tools/gltf/pack_jet.mjs <id> [--conv] [--list]     --conv: run ac2glb.mjs again, --list: what is left, with sizes
//
// tools/gltf/jets/<id>.mjs (default export):
//   src, acdir, entry        FlightGear tree (relative to the project), aircraft folder name, model xml
//   args                     more options for ac2glb.mjs
//   drop                     regex on "inst|object": left out (office, ground equipment, light cones, flames ...)
//   fixed                    { property: value }: select conditions that read only these are decided here
//   edit(doc, api)           own changes before packing
//   paint                    regex on texture names: skins kept as they are (jpeg / webp q 92), everything else q 85
//   license, title           text of the licence file
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { weld, dedup, prune, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), id = process.argv[2], flag = (k) => process.argv.includes(k);
const C = (await import(pathToFileURL(path.join(ROOT, `tools/gltf/jets/${id}.mjs`)).href)).default, WORK = path.join(ROOT, '_dbg/jets/work'), RAW = path.join(WORK, `${id}_ext0.glb`), OUT = process.env.OUT ? path.resolve(process.env.OUT) : path.join(ROOT, `assets/models/${id}.glb`); // OUT=file: a trial that leaves the game's model alone
fs.mkdirSync(WORK, { recursive: true });
if (flag('--conv') || !fs.existsSync(RAW)) {
  const a = ['tools/gltf/ac2glb.mjs', '--src', C.src, '--acdir', C.acdir, '--entry', C.entry, '--out', path.relative(ROOT, RAW), '--license', C.license, '--fgtree', ...(C.args || [])]; if (C.drop) a.push('--drop', C.drop.source);
  console.log(execFileSync(process.execPath, a, { cwd: ROOT, maxBuffer: 1 << 26 }).toString().split('\n').slice(-9).join('\n'));
}
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }), doc = await io.read(RAW), R = doc.getRoot();

// ---- FlightGear conditions (same meaning as sim/aircraft/concorde/fgProps.js)
const norm = (p) => String(p).trim().replace(/^\/+/, '').replace(/\[0\]/g, ''), F = Object.fromEntries(Object.entries(C.fixed || {}).map(([k, v]) => [norm(k), v])), get = (p) => F[norm(p)];
const props = (t, o = []) => { if (!t) return o; if (t.t === 'property' && t.v) o.push(norm(t.v)); for (const k of t.k || []) props(k, o); return o; };
const val = (x) => (x.t === 'property' ? get(x.v) : x.t === 'value' ? (isNaN(+x.v) ? x.v : +x.v) : NaN);
const cond = (c) => {
  const k = c.k || []; switch (c.t) {
    case 'condition': case 'and': return k.every(cond); case 'or': return k.some(cond); case 'not': return !cond(k[0]); case 'property': return !!get(c.v) && get(c.v) !== 'false';
    case 'equals': return val(k[0]) === val(k[1]) || String(val(k[0])) === String(val(k[1])); case 'not-equals': return String(val(k[0])) !== String(val(k[1]));
    case 'less-than': return val(k[0]) < val(k[1]); case 'greater-than': return val(k[0]) > val(k[1]); case 'less-than-equals': return val(k[0]) <= val(k[1]); case 'greater-than-equals': return val(k[0]) >= val(k[1]); default: return true;
  }
};
// three-valued: a condition with an unknown part may still be decided (and: one false, or: one true)
const tri = (c) => { const k = c.k || []; if (props(c).every((p) => p in F)) return cond(c); if (c.t === 'condition' || c.t === 'and') { const r = k.map(tri); return r.includes(false) ? false : r.every((x) => x === true) ? true : null; } if (c.t === 'or') { const r = k.map(tri); return r.includes(true) ? true : r.every((x) => x === false) ? false : null; } if (c.t === 'not') { const r = tri(k[0]); return r === null ? null : !r; } return null; };

const anim = R.listNodes().find((n) => n.getName() === 'animated'), KEEP = new Set(['rotate', 'translate', 'spin', 'select', 'textranslate', 'texrotate', 'keep']); let gone = 0;
for (const n of anim?.listChildren() || []) {
  const e = n.getExtras(), key = `${e.inst}|${e.obj}`; let fg = (e.fg || []).filter((a) => KEEP.has(a.t) || (C.lamps?.test(key) && a.t === 'material')), out = !!C.drop?.test(key);
  fg = fg.filter((a) => { if (a.t !== 'select' || !a.cond) return true; const r = tri(a.cond); if (r === false) out = true; return r === null; });
  if (out) { n.dispose(); gone++; } else n.setExtras({ inst: e.inst, obj: e.obj, fg });
}
if (C.edit) await C.edit(doc, { sharp, tri });
const size = (n) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; let t = 0; for (const p of n.getMesh()?.listPrimitives() || []) { const a = p.getAttribute('POSITION'), v = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], v[k]); b[k + 3] = Math.max(b[k + 3], v[k]); } } t += p.getIndices().getCount() / 3; } return [b, t]; };
await doc.transform(prune({ keepAttributes: true, keepLeaves: true }), dedup(), weld());
if (flag('--list')) for (const n of R.listNodes()) if (n.getMesh()) { const [b, t] = size(n); console.log(n.getName().padEnd(44), String(t).padStart(6), b.map((v) => v.toFixed(2)).join(' '), (n.getExtras().fg || []).map((a) => a.t + ':' + (a.p || 'expr')).join(' ').slice(0, 150)); }

let webp = false;
for (const t of R.listTextures()) {
  const im = sharp(t.getImage()), m = await im.metadata(), paint = C.paint?.test(t.getName()), max = paint ? C.paintMax || 4096 : C.texMax || 2048, q = paint ? 92 : 85; let s = im; if (Math.max(m.width, m.height) > max) s = s.resize(Math.min(m.width, max), Math.min(m.height, max), { fit: 'fill' });
  const d = await s.webp({ quality: q, alphaQuality: 100, effort: 5, smartSubsample: true }).toBuffer(); if (d.length < t.getImage().length * 1.15 || Math.max(m.width, m.height) > max) { t.setImage(d).setMimeType('image/webp'); webp = true; }
}
if (webp) doc.createExtension(EXTTextureWebP).setRequired(true);
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeTexcoord: 14, quantizeNormal: 10, quantizationVolume: 'scene' }));
await io.write(OUT, doc);
let tris = 0; for (const m of R.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
fs.writeFileSync(path.join(ROOT, `assets/models/${id}-LICENSE.txt`), `${C.title}\n${C.license}\nConverted and changed for T-Flight (tools/gltf/ac2glb.mjs, tools/gltf/pack_jet.mjs, tools/gltf/jets/${id}.mjs).\n`);
console.log(`${id}: ${gone} parts left out, ${anim?.listChildren().length || 0} animated nodes, ${tris} triangles, ${R.listMaterials().length} materials (${R.listMaterials().map((m) => m.getName()).join(', ')}), ${R.listTextures().map((t) => t.getName() + ' ' + (t.getSize() || []).join('x')).join(', ')}, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`);
