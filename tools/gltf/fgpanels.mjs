// FlightGear 2D panels (Panels/*.xml: the Concorde flight engineer station + pedestal bottom) -> JSON + texture atlas
// for the runtime canvas renderer (sim/aircraft/concorde/concordePanels.js).
//
//   node tools/gltf/fgpanels.mjs      (after ac2glb.mjs: reads the panel list + pit-frame corners from concorde_pit.glb)
//
// Output: assets/models/concorde_panels.json  { atlas: {w, h}, tex: {file: [x, y, w, h]}, panels: [{ path, bl, br, tl,
//           w, h, yoff, inst: [{ name, x, y, w, h, wb, hb, layers }] }] }
//         assets/models/concorde_panels.webp  (all panel textures)
// layer: { t: 'texture'|'text'|'switch'|'group', w, h, tex: [file, x1, y1, x2, y2], cond, tf: [{ t: rotation|x-shift|
//          y-shift, p | expr, o, s, min, max, interp, cond }], col, size, chunks: [{ t, v | p, fmt, s, o }], layers, em }
// FG semantics kept: y up from the bottom-left, rotation positive clockwise, transformations applied in order,
// value = (clamp(prop, min, max) -> table) * scale + offset. Includes (<x include="file">) and params aliases resolved.
// FlightGear Concorde: GPL v2+, FlightGear Concorde authors.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { parseXML, kid, kids, num, txt, overlay } from './fgac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fgconcorde');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(path.join(ROOT, 'assets/models/concorde_pit.glb'));
const PANELS = doc.getRoot().listScenes()[0].getExtras().panels;
const fgPath = (p, dir) => (/^Aircraft\/Concorde\//i.test(p.trim()) ? path.join(SRC, p.trim().replace(/^Aircraft\/Concorde\//i, '')) : path.join(dir, p.trim()));
const missing = new Set();

// resolve include="" attributes (included file = base, the element's own children override)
function includes(el, dir) {
  let e = el;
  if (el.attrs?.include) {
    const f = fgPath(el.attrs.include, dir);
    if (fs.existsSync(f)) {
      const inc = parseXML(fs.readFileSync(f, 'latin1'));
      e = overlay({ ...inc, tag: el.tag, attrs: {} }, { ...el, kids: el.kids });
      e = { ...e, attrs: { ...el.attrs, include: undefined } };
      dir = path.dirname(f);
    } else missing.add(el.attrs.include);
  }
  return { ...e, kids: e.kids.map((k) => includes(k, dir)) };
}
function alias(a, root) {
  const parts = a.replace(/^(\.\.\/)+/, '').split('/').filter(Boolean);
  let e = root;
  for (const p of parts) { e = kid(e, p); if (!e) return a; }
  return e.text;
}
const prop = (e, root) => { const p = kid(e, 'property'); return p ? (p.attrs.alias ? alias(p.attrs.alias, root) : p.text).replace(/^\//, '') : undefined; };
function tree(e, root) {
  const o = { t: e.tag };
  if (e.attrs.alias) o.v = alias(e.attrs.alias, root);
  else if (e.kids.length) o.k = e.kids.map((k) => tree(k, root));
  else o.v = e.text;
  return o;
}
const texFiles = new Set();
function layer(l, root, inst) {
  const o = { t: txt(l, 'type') || 'texture' };
  if (kid(l, 'w')) o.w = num(l, 'w');
  if (kid(l, 'h')) o.h = num(l, 'h');
  const c = kid(l, 'condition');
  if (c) o.cond = tree(c, root);
  if (txt(l, 'emissive') === 'true') o.em = 1;
  const tx = kid(l, 'texture');
  if (tx) {
    const f = fgPath(txt(tx, 'path'), path.join(SRC, 'Panels'));
    const rel = path.relative(SRC, f).replace(/\\/g, '/');
    if (fs.existsSync(f)) { texFiles.add(rel); o.tex = [rel, num(tx, 'x1', 0), num(tx, 'y1', 0), num(tx, 'x2', 1), num(tx, 'y2', 1)]; }
    else missing.add(rel);
  }
  const tfs = kids(kid(l, 'transformations'), 'transformation');
  if (tfs.length) o.tf = tfs.map((t) => {
    const r = { t: txt(t, 'type') };
    const p = prop(t, root);
    if (p) r.p = p;
    const ex = kid(t, 'expression');
    if (ex) r.expr = tree(ex, root);
    if (kid(t, 'offset')) r.o = num(t, 'offset');
    if (kid(t, 'scale')) r.s = num(t, 'scale');
    if (kid(t, 'min')) r.min = num(t, 'min');
    if (kid(t, 'max')) r.max = num(t, 'max');
    const ip = kid(t, 'interpolation');
    if (ip) r.interp = kids(ip, 'entry').map((e) => [num(e, 'ind'), num(e, 'dep')]);
    const tc = kid(t, 'condition');
    if (tc) r.cond = tree(tc, root);
    return r;
  });
  if (o.t === 'text') {
    const col = kid(l, 'color');
    o.col = col ? [num(col, 'red', 1), num(col, 'green', 1), num(col, 'blue', 1)] : [1, 1, 1];
    o.size = num(l, 'point-size', 10);
    o.font = txt(l, 'font') || '';
    o.chunks = kids(kid(l, 'chunks'), 'chunk').map((ch) => {
      const t = txt(ch, 'type') || 'literal';
      const r = { t };
      if (t === 'literal') r.v = txt(ch, 'text');
      else { r.p = prop(ch, root); r.fmt = txt(ch, 'format') || (t === 'number-value' ? '%.0f' : '%s'); if (kid(ch, 'scale')) r.s = num(ch, 'scale'); if (kid(ch, 'offset')) r.o = num(ch, 'offset'); }
      return r;
    });
  }
  if (o.t === 'switch' || o.t === 'group') o.layers = kids(kid(l, 'layers') || l, 'layer').map((k) => layer(k, root, inst));
  return o;
}

const out = { panels: [] };
for (const P of PANELS) {
  const f = path.join(SRC, P.path);
  if (!fs.existsSync(f)) { missing.add(P.path); continue; }
  const pr = parseXML(fs.readFileSync(f, 'latin1'));
  const pd = path.dirname(f);
  const panel = { path: P.path, bl: P.bl, br: P.br, tl: P.tl, w: num(pr, 'w', 1024), h: num(pr, 'h', 768), yoff: num(pr, 'y-offset', 0), xoff: num(pr, 'x-offset', 0), inst: [] };
  for (const ie of kids(kid(pr, 'instruments'), 'instrument')) {
    // the panel's <instrument> overrides the included instrument file (params, size, position)
    let root = ie;
    let idir = pd;
    if (ie.attrs.include) {
      const inf = fgPath(ie.attrs.include, pd);
      if (!fs.existsSync(inf)) { missing.add(ie.attrs.include); continue; }
      const base = parseXML(fs.readFileSync(inf, 'latin1'));
      root = overlay(base, { ...ie, kids: ie.kids.filter((k) => k.tag !== 'condition') });
      idir = path.dirname(inf);
    }
    root = includes(root, idir);
    const wb = num(root, 'w-base', num(root, 'w', 0)), hb = num(root, 'h-base', num(root, 'h', 0));
    const inst = { name: txt(root, 'name'), x: num(ie, 'x'), y: num(ie, 'y'), w: num(ie, 'w', wb), h: num(ie, 'h', hb), wb, hb };
    inst.layers = kids(kid(root, 'layers'), 'layer').map((l) => layer(l, root, inst));
    // mouse actions: rect relative to the instrument centre in w-base units (FG scales them by w / w-base)
    const acts = kids(kid(root, 'actions'), 'action').map((a) => {
      const r = { name: txt(a, 'name') || '', btn: num(a, 'button', 0), x: num(a, 'x'), y: num(a, 'y'), w: num(a, 'w'), h: num(a, 'h') };
      const c = kid(a, 'condition');
      if (c) r.cond = tree(c, root);
      if (txt(a, 'repeatable') === 'true') r.rep = 1;
      r.b = kids(a, 'binding').map((b) => {
        const o = { cmd: txt(b, 'command') };
        const p = prop(b, root);
        if (p) o.p = p;
        const p2 = kids(b, 'property');
        if (p2.length > 1) o.p2 = p2.map((q) => (q.attrs.alias ? alias(q.attrs.alias, root) : q.text).replace(/^\//, ''));
        for (const k of ['step', 'min', 'max']) if (kid(b, k)) o[k] = num(b, k);
        if (kid(b, 'wrap')) o.wrap = txt(b, 'wrap') === 'true';
        const vs = kids(b, 'value');
        if (vs.length === 1) o.v = vs[0].attrs.alias ? alias(vs[0].attrs.alias, root) : vs[0].text;
        else if (vs.length > 1) o.vs = vs.map((q) => q.text);
        if (kid(b, 'script')) o.script = txt(b, 'script').trim().slice(0, 300);
        if (kid(b, 'condition')) o.cond = tree(kid(b, 'condition'), root);
        return o;
      }).filter((o) => !/generic\/click/.test(o.p || ''));
      return r;
    }).filter((a) => a.b.length);
    if (acts.length) inst.acts = acts;
    panel.inst.push(inst);
  }
  out.panels.push(panel);
}

// ---- texture atlas (cap 512 px per texture)
const items = [];
for (const rel of texFiles) {
  const m = await sharp(path.join(SRC, rel)).metadata();
  const sc = Math.min(1, 512 / Math.max(m.width, m.height));
  items.push({ rel, w: Math.max(2, Math.round(m.width * sc)), h: Math.max(2, Math.round(m.height * sc)) });
}
items.sort((a, b) => b.h - a.h);
const W = 4096, PAD = 2;
let x = 0, y = 0, rowH = 0;
for (const it of items) {
  if (x + it.w + PAD * 2 > W) { x = 0; y += rowH; rowH = 0; }
  it.x = x + PAD; it.y = y + PAD;
  x += it.w + PAD * 2; rowH = Math.max(rowH, it.h + PAD * 2);
}
const H = 1 << Math.ceil(Math.log2(y + rowH));
const comps = [];
for (const it of items) comps.push({ input: await sharp(path.join(SRC, it.rel)).ensureAlpha().resize(it.w, it.h, { fit: 'fill' }).png().toBuffer(), left: it.x, top: it.y });
const img = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(comps).webp({ quality: 95, alphaQuality: 100 }).toBuffer();
fs.writeFileSync(path.join(ROOT, 'assets/models/concorde_panels.webp'), img);
out.atlas = { w: W, h: H };
out.tex = Object.fromEntries(items.map((it) => [it.rel, [it.x, it.y, it.w, it.h]]));
const js = JSON.stringify(out);
fs.writeFileSync(path.join(ROOT, 'assets/models/concorde_panels.json'), js);
console.log(`panels ${out.panels.length}, instruments ${out.panels.reduce((a, p) => a + p.inst.length, 0)}, textures ${items.length} -> atlas ${W}x${H} ${(img.length / 1048576).toFixed(1)} MB, json ${(js.length / 1048576).toFixed(1)} MB`);
if (missing.size) console.log('missing:', [...missing].slice(0, 20).join(', '));
