// What the recording of Concorde's flight deck does not hold: the actions behind its switches (from the FlightGear model) and the engineer's
// flat panels with every layer. node tools/native/concorde_deck.mjs -> native/data/aircraft/concorde_deck.json, concorde_panels.png
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const V = pathToFileURL('vendor/three/').href;
registerHooks({ resolve: (s, c, next) => (s === 'three' ? next(V + 'build/three.module.js', c) : s.startsWith('three/addons/') ? next(V + 'jsm/' + s.slice(13), c) : next(s, c)) });
const { ConcordeCockpit } = await import(pathToFileURL('sim/aircraft/concorde/concordeCockpit.js'));
const own = ConcordeCockpit.prototype;
const { ConcordeDeck } = await import(pathToFileURL('sim/aircraft/concorde/concordeDeck.js'));
// What a script of FlightGear's does here, as one word: the real nasal() of the deck is asked, on a deck that only notes it.
const scripted = (script) => {
  let word = '';
  const deck = { sys: { state: { gear: {}, ap: {} }, ap: {}, set: () => {}, press: () => {} }, fm: { controls: { flaps: 0.5 }, spec: { flapNotches: [0, 0.5, 1] } }, r: { powered: true, heading: 0 }, mode: (k) => { word = 'mode ' + k; return k; }, cancelWarnings: () => {} };
  const said = ConcordeDeck.prototype.nasal.call(deck, script);
  if (said === 'nose') return 'nose ' + (deck.fm.controls.flaps > 0.5 ? 1 : -1);
  return word || (['gear', 'brake', 'hdg', 'mws'].includes(said) ? said : '');
};
// ---- the language of the recordings (tools/native/capture.js, tongueOf) ----
const NORM = (p) => String(p).trim().replace(/^\/+/, '').replace(/\[0\]/g, ''), OPN = { sum: 2, difference: 3, dif: 3, product: 4, prod: 4, div: 5, mod: 6, abs: 7, neg: 8, sqr: 9, sqrt: 10, floor: 11, ceil: 12, rint: 13, round: 13, sin: 14, cos: 15, tan: 16, atan: 17, atan2: 18, deg2rad: 19, rad2deg: 20, min: 21, max: 22, and: 25, condition: 25, or: 26, not: 27, equals: 28, 'not-equals': 29, 'less-than': 30, 'greater-than': 31, 'less-than-equals': 32, 'greater-than-equals': 33 };
const props = [], idx = new Map(), strings = [], tables = [], code = (s) => { let i = strings.indexOf(s); if (i < 0) i = strings.push(s) - 1; return 1e6 + i; };
const plain = (v) => (v === true ? 1 : v === false || v === undefined || v === null || v === '' || Number.isNaN(v) ? 0 : typeof v === 'string' ? (v.trim() !== '' && !isNaN(+v) ? +v : code(v)) : +v);
const P = (n) => { n = NORM(n); let i = idx.get(n); if (i === undefined) { i = props.length; idx.set(n, i); props.push(n); } return i; };
const expr = (e, o) => {
  const k = e.k || [], A = k.filter((x) => x.t !== 'clipMin' && x.t !== 'clipMax' && x.t !== 'entry');
  if (e.t === 'property') o.push(1, P(e.v)); else if (e.t === 'value') o.push(0, plain(e.v)); else if (e.t === 'clip') { expr(A[0] || { t: 'value', v: 0 }, o); const lo = k.find((x) => x.t === 'clipMin'), hi = k.find((x) => x.t === 'clipMax'); o.push(0, lo ? +lo.v : -1e30, 0, hi ? +hi.v : 1e30, 23, 0); }
  else if (e.t === 'table') { expr(A[0] || { t: 'value', v: 0 }, o); const t = k.filter((x) => x.t === 'entry').map((en) => [+(en.k.find((q) => q.t === 'ind')?.v ?? 0), +(en.k.find((q) => q.t === 'dep')?.v ?? 0)]).sort((x, y) => x[0] - y[0]); o.push(24, tables.push(t.flat()) - 1); }
  else if (OPN[e.t]) { for (const x of A) expr(x, o); o.push(OPN[e.t], A.length); } else if (A.length) expr(A[0], o); else o.push(0, +e.v || 0); return o;
};
const acts = (l) => (l || []).map((a) => ({ n: a.btn ?? 0, m: a.name || '', ...(a.cond ? { k: expr(a.cond, []) } : {}), b: (a.b || []).map((b) => ({ c: b.cmd || '', p: b.p ? NORM(b.p) : '', ...(b.p2 ? { q: [].concat(b.p2).map(NORM) } : {}), ...(b.v !== undefined ? { v: String(b.v) } : {}), ...(b.vs ? { l: b.vs.map(String) } : {}), ...(b.step !== undefined || b.f !== undefined ? { s: +(b.step ?? b.f) || 0 } : {}), ...(b.min != null ? { lo: +b.min } : {}), ...(b.max != null ? { hi: +b.max } : {}), ...(b.wrap !== undefined ? { w: String(b.wrap) === 'true' ? 1 : 2 } : {}), ...(b.script ? { x: scripted(b.script) } : {}), ...(b.cond ? { k: expr(b.cond, []) } : {}) })) }));
// ---- the switches, in the order of ConcordeCockpit._rig and _panelHits ----
const glb = fs.readFileSync('assets/models/concorde_pit.glb'), J = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
const HIDE = /human|^Tablet$|Steward|Observer 2/i, picks = new Map(), root = J.nodes.find((n) => n.name === 'animated');
for (const i of root.children) {
  const ud = J.nodes[i].extras || {};
  if (HIDE.test(ud.inst || '')) continue;
  for (const a of ud.fg || []) if (a.t === 'pick') {
    const name = a.act?.find((x) => x.name)?.name || '', key = `${ud.inst}|${ud.obj}|${name}`;
    if (!picks.has(key)) picks.set(key, { inst: ud.inst, name, obj: ud.obj, acts: a.act || [] });
  }
}
const hits = [], hit = (inst, obj, name, list) => {
  const all = (list || []).map((a) => ({ ...a, btn: +a.btn || 0 })), first = all.find((a) => a.btn === 0) || all[0], prop = first?.b?.find((b) => b.p && !/generic\/click/.test(b.p));
  const nice = own._niceName(inst, obj, name || all.find((a) => a.name)?.name || obj, prop);
  return { i: inst, o: obj, l: nice, g: own._guideOf(inst, obj, all) || '', p: prop?.p ? NORM(prop.p) : '', c: prop?.cmd || '', a: acts(all) };
};
const LARGE = /^(FlightDeckDoor|Seat|Seat_[01])$/; // (longer than 0.6 m: the browser game leaves them out)
for (const p of picks.values()) if (!LARGE.test(p.obj || '')) hits.push(hit(p.inst || '', p.obj || '', p.name, p.acts));
const flat = JSON.parse(fs.readFileSync('assets/models/concorde_panels.json', 'utf8')), nPicks = hits.length, tex = flat.tex, r4 = (v) => +(+v).toFixed(4);
const panels = flat.panels.map((p, no) => {
  const short = p.path.replace(/^Panels\/Concorde-|\.xml$/g, '');
  for (const ins of p.inst) {
    if (!ins.acts) continue;
    const sx = ins.wb ? ins.w / ins.wb : 1, sy = ins.hb ? ins.h / ins.hb : 1, cx = ins.x + (p.xoff || 0), cy = ins.y + (p.yoff || 0), rects = new Map();
    for (const a of ins.acts) {
      const x0 = cx + a.x * sx, y0 = cy + a.y * sy, k = [x0, y0, x0 + a.w * sx, y0 + a.h * sy].map((v) => Math.round(v)).join(',');
      if (!rects.has(k)) rects.set(k, []);
      rects.get(k).push(a);
    }
    for (const l of rects.values()) hits.push({ ...hit(`Engineer ${short}`, ins.name || '', l.find((a) => a.name)?.name || ins.name || '', l), f: no });
  }
  const layer = (l, ins) => {
    const q = {};
    if (l.cond) q.k = expr(l.cond, []);
    if (l.tf?.length) q.f = l.tf.map((t) => ({ t: ['rotation', 'x-shift', 'y-shift'].indexOf(t.t), ...(t.cond ? { k: expr(t.cond, []) } : {}), ...(t.expr ? { v: expr(t.expr, []) } : t.p ? { v: [1, P(t.p)] } : {}), ...(t.min != null ? { lo: +t.min } : {}), ...(t.max != null ? { hi: +t.max } : {}), ...(t.interp ? { i: [...t.interp].sort((a, b) => a[0] - b[0]).flat().map(Number) } : {}), ...(t.s != null ? { s: +t.s } : {}), ...(t.o != null ? { o: +t.o } : {}) }));
    if (l.t === 'switch' || l.t === 'group') { q[l.t === 'switch' ? 'w' : 'g'] = (l.layers || []).map((x) => layer(x, ins)).filter(Boolean); return q; }
    if (l.t === 'text') {
      q.t = (l.chunks || []).map((c) => (c.t === 'literal' ? { v: c.v ?? '' } : { p: P(c.p), m: c.fmt ?? '', ...(c.t === 'number-value' ? { s: c.s ?? 1, o: c.o ?? 0 } : { x: 1 }) }));
      const c = l.col || [1, 1, 1]; q.c = ((c[0] * 255) | 0) << 16 | ((c[1] * 255) | 0) << 8 | (c[2] * 255) | 0; q.z = l.size || 10; if (l.font === 'led') q.b = 1;
      return q;
    }
    const r = l.tex && tex[l.tex[0]];
    if (!r) return null;
    const [, x1, y1, x2, y2] = l.tex;
    q.r = [r[0] + x1 * r[2], r[1] + (1 - y2) * r[3], Math.max(0.5, (x2 - x1) * r[2]), Math.max(0.5, (y2 - y1) * r[3])].map(r4); q.s = [r4(l.w ?? ins.wb), r4(l.h ?? ins.hb)];
    return q;
  };
  return { n: short, w: p.w, h: p.h, i: p.inst.map((ins) => ({ x: r4(ins.x + (p.xoff || 0)), y: r4(ins.y + (p.yoff || 0)), sx: r4(ins.wb ? ins.w / ins.wb : 1), sy: r4(ins.hb ? ins.h / ins.hb : 1), l: ins.layers.map((l) => layer(l, ins)).filter(Boolean) })) };
});
fs.writeFileSync('native/data/aircraft/concorde_deck.json', JSON.stringify({ hits, panels, props, strings, tables }));
console.log(`${nPicks} switches of the model, ${hits.length - nPicks} of the panels, ${props.length} names, ${strings.length} words, ${tables.length} tables, ${fs.statSync('native/data/aircraft/concorde_deck.json').size} bytes`);
execFileSync('python', ['-I', '-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGBA").save(sys.argv[2], optimize=True)', 'assets/models/concorde_panels.webp', 'native/data/aircraft/concorde_panels.png']);
// against the recording
const rec = JSON.parse(fs.readFileSync('_dbg/out/fg/concorde_outside.json', 'utf8')).hits;
let a = 0, off = 0;
for (const h of rec) {
  const at = hits.findIndex((q, i) => i >= a && (h.l === q.l || h.l.startsWith(q.l + ': ')) && h.g === q.g);
  if (at < 0) { console.log('not found', h.l, '|', h.g); off++; continue; }
  for (let i = a; i < at; i++) console.log('left out in the browser:', hits[i].i, hits[i].o, hits[i].l);
  a = at + 1;
}
console.log(`${rec.length} recorded, ${off} not found, ${hits.length - a} left at the end`);
