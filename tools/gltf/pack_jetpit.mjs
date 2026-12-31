// Cockpit of a fighter from a FlightGear aircraft -> assets/models/<id>_pit.glb with baked daylight (read by sim/f22/fgrig.js,
// sim/f22/jetpit.js)
//
//   node tools/gltf/pack_jetpit.mjs <id> [--conv] [--list] [--nolight] [--rays 144]
//
// tools/gltf/jets/<id>.mjs, key 'pit':
//   entry, args              cockpit xml, more options for ac2glb.mjs (src, acdir as for the outside model)
//   drop, fixed              as in pack_jet.mjs (parts left out, conditions decided here)
//   eyes [[x, y, z] ...]     head positions for the light; blockers: outside model as light blocker (default true)
//   noBlock                  parts of the outside model that keep no light out (default: pilot, glass, mirrors)
//   clear, dropLight         materials that let light through / nodes that throw no shadow
//   bake [...]               more options for cabinlight.mjs; keep { obj: regex } nodes kept although they are empty
//   edit(doc, api)           own changes before the bake; finish(doc, api) after it (--keep: takes the light of the last bake again)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { weld, dedup, prune, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), id = process.argv[2], flag = (k) => process.argv.includes(k), arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const J = (await import(pathToFileURL(path.join(ROOT, `tools/gltf/jets/${id}.mjs`)).href)).default, C = J.pit, WORK = path.join(ROOT, '_dbg/jets/work'), rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
const RAW = path.join(WORK, `${id}_pit0.glb`), MID = path.join(WORK, `${id}_pit1.glb`), LIT = path.join(WORK, `${id}_pit2.glb`), OUT = path.join(ROOT, `assets/models/${id}_pit.glb`); fs.mkdirSync(WORK, { recursive: true });
if (flag('--conv') || !fs.existsSync(RAW)) { const a = ['tools/gltf/ac2glb.mjs', '--src', C.src || J.src, '--acdir', C.acdir || J.acdir, '--entry', C.entry, '--out', rel(RAW), '--license', J.license, '--fgtree', ...(C.args || [])]; if (C.drop) a.push('--drop', C.drop.source); console.log(execFileSync(process.execPath, a, { cwd: ROOT, maxBuffer: 1 << 26 }).toString().split('\n').slice(-5).join('\n')); }
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder }), doc = await io.read(RAW), R = doc.getRoot();

// ---- conditions with fixed properties (same as pack_jet.mjs)
const norm = (p) => String(p).trim().replace(/^\/+/, '').replace(/\[0\]/g, ''), F = Object.fromEntries(Object.entries(C.fixed || {}).map(([k, v]) => [norm(k), v])), get = (p) => F[norm(p)];
const props = (t, o = []) => { if (!t) return o; if (t.t === 'property' && t.v) o.push(norm(t.v)); for (const k of t.k || []) props(k, o); return o; }, val = (x) => (x.t === 'property' ? get(x.v) : x.t === 'value' ? (isNaN(+x.v) ? x.v : +x.v) : NaN);
const cond = (c) => { const k = c.k || []; switch (c.t) { case 'condition': case 'and': return k.every(cond); case 'or': return k.some(cond); case 'not': return !cond(k[0]); case 'property': return !!get(c.v) && get(c.v) !== 'false'; case 'equals': return String(val(k[0])) === String(val(k[1])); case 'not-equals': return String(val(k[0])) !== String(val(k[1])); case 'less-than': return val(k[0]) < val(k[1]); case 'greater-than': return val(k[0]) > val(k[1]); case 'less-than-equals': return val(k[0]) <= val(k[1]); case 'greater-than-equals': return val(k[0]) >= val(k[1]); default: return true; } };
const tri = (c) => { const k = c.k || []; if (props(c).every((p) => p in F)) return cond(c); if (c.t === 'condition' || c.t === 'and') { const r = k.map(tri); return r.includes(false) ? false : r.every((x) => x === true) ? true : null; } if (c.t === 'or') { const r = k.map(tri); return r.includes(true) ? true : r.every((x) => x === false) ? false : null; } if (c.t === 'not') { const r = tri(k[0]); return r === null ? null : !r; } return null; };
const anim = R.listNodes().find((n) => n.getName() === 'animated'); let gone = 0;
for (const n of anim?.listChildren() || []) {
  const e = n.getExtras(), key = `${e.inst}|${e.obj}`; let out = !!C.drop?.test(key), fg = e.fg || [];
  fg = fg.filter((a) => { if (!a.cond) return true; const r = tri(a.cond); if (r === false) { if (a.t === 'select') out = true; return a.t !== 'material'; } if (r === true) { delete a.cond; return a.t !== 'select'; } return true; });
  for (const a of fg) { delete a.objs; if (a.act) for (const q of a.act) for (const b of q.b || []) delete b.objs; }
  if (out) { n.dispose(); gone++; } else n.setExtras({ inst: e.inst, obj: e.obj, fg });
}
if (C.edit) await C.edit(doc, { sharp, tri, anim });
await doc.transform(prune({ keepAttributes: true, keepLeaves: true }), dedup(), weld());
const count = () => { let t = 0; for (const n of R.listNodes()) for (const p of n.getMesh()?.listPrimitives() || []) t += p.getIndices().getCount() / 3; return t; };
if (flag('--list')) for (const n of R.listNodes()) if (n.getMesh()) { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], v = []; let t = 0; for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], v[k]); b[k + 3] = Math.max(b[k + 3], v[k]); } } t += p.getIndices().getCount() / 3; } console.log(n.getName().padEnd(44), String(t).padStart(6), b.map((x) => x.toFixed(3)).join(' '), (n.getExtras().fg || []).map((a) => a.t + ':' + (a.p || 'expr')).join(' ').slice(0, 130)); }
console.log(`${id}: ${gone} parts left out, ${anim?.listChildren().length || 0} animated nodes, ${count()} triangles`); await io.write(MID, doc);

// ---- daylight
if (!flag('--nolight') && !flag('--keep')) {
  const a = ['tools/gltf/cabinlight.mjs', rel(MID), rel(LIT), ...C.eyes.flatMap((e) => ['--eye', e.join(',')]), '--rays', arg('--rays', '144'), '--bounces', '4', '--threads', arg('--threads', '4')]; if (C.blockers !== false) {
    // the outside model without its crew and glass keeps the light out
    const b = await io.read(C.blockers || path.join(WORK, `${id}_ext0.glb`)), re = C.noBlock || /pilot|glass|tricky|^crew|mirror/i, F2 = path.join(WORK, `${id}_block.glb`); let k = 0;
    for (const n of b.getRoot().listNodes()) { const e = n.getExtras(); if (e.obj && re.test(`${e.inst}|${e.obj}`)) { n.dispose(); k++; } } for (const m of b.getRoot().listMeshes()) for (const p of m.listPrimitives()) if (p.getMaterial()?.getAlphaMode() === 'BLEND') p.dispose();
    await b.transform(prune()); await io.write(F2, b); console.log('light blockers:', k, 'parts left out'); a.push('--blockers', `${rel(F2)}@0,0,0`);
  }
  if (C.clear) a.push('--clear', C.clear.source); if (C.dropLight) a.push('--drop', C.dropLight.source); a.push(...(C.bake || ['--split', '0.08', '--fine', '0.02', '--max', '260000']));
  console.log(execFileSync(process.execPath, a, { cwd: ROOT, maxBuffer: 1 << 26 }).toString().split('\n').slice(-6).join('\n'));
}
const d2 = await io.read(flag('--nolight') ? MID : LIT); let webp = false; if (C.finish) await C.finish(d2, { sharp });
for (const t of d2.getRoot().listTextures()) { const im = sharp(t.getImage()), m = await im.metadata(), d = await im.webp({ quality: C.sharpTex?.test(t.getName()) ? 95 : 90, alphaQuality: 100, effort: 5, smartSubsample: true }).toBuffer(); if (d.length < t.getImage().length || m.format === 'png') { t.setImage(d).setMimeType('image/webp'); webp = true; } }
if (webp) d2.createExtension(EXTTextureWebP).setRequired(true);
await d2.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeTexcoord: 16, quantizeNormal: 10, quantizeGeneric: 16, quantizationVolume: 'scene' })); await io.write(OUT, d2);
fs.writeFileSync(path.join(ROOT, `assets/models/${id}_pit-LICENSE.txt`), `${C.title || J.title}\n${C.license || J.license}\nConverted and changed for T-Flight (tools/gltf/ac2glb.mjs, tools/gltf/pack_jetpit.mjs, tools/gltf/jets/${id}.mjs).\n`);
let tris = 0; for (const n of d2.getRoot().listNodes()) for (const p of n.getMesh()?.listPrimitives() || []) tris += p.getIndices().getCount() / 3; console.log(`${rel(OUT)}: ${tris} triangles, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB, textures ${d2.getRoot().listTextures().map((t) => `${t.getName()} ${(t.getSize() || []).join('x')}`).join(', ')}`);
