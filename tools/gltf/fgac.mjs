// FlightGear model readers for ac2glb.mjs: AC3D (.ac) parser + PropertyList XML parser + model-XML walker.
//
// AC3D: OBJECT world/poly/group trees with name, loc (translation), rot (3x3, row-major like the OSG plugin), texture,
// texrep / texoff, crease, numvert, numsurf / SURF flags (low nibble: 0 polygon, 1 closed line, 2 line; 0x10 smooth,
// 0x20 double-sided) / mat / refs (vertex index + u v, origin bottom-left), kids. MATERIAL lines (rgb amb emis spec shi
// trans). "data N" blocks are skipped.
//
// FlightGear axes: x aft, y right, z up. AC3D files are y-up: FG = (ax, -az, ay).
import fs from 'node:fs';
import path from 'node:path';

// ------------------------------------------------------------------------------------------------------------ AC3D
export function parseAC(file) {
  const lines = fs.readFileSync(file, 'latin1').split(/\r?\n/);
  let i = 0;
  const mats = [];
  const tok = (l) => l.match(/"[^"]*"|\S+/g) || [];
  const unq = (s) => (s && s[0] === '"' ? s.slice(1, -1) : s);
  if (!/^\s*AC3D/.test(lines[0])) throw new Error(`${file}: not AC3D`);
  i = 1;
  function readObject() {
    while (i < lines.length && !/^\s*OBJECT/i.test(lines[i])) i++;
    if (i >= lines.length) return { type: 'group', name: '', loc: [0, 0, 0], verts: [], surfs: [], kids: [], texrep: [1, 1], texoff: [0, 0] };
    const t = tok(lines[i++]);
    const o = { type: t[1].toLowerCase(), name: '', loc: [0, 0, 0], rot: null, texture: null, texrep: [1, 1], texoff: [0, 0], crease: 61, verts: [], surfs: [], kids: [] };
    for (;;) {
      if (i >= lines.length) return o;
      const l = lines[i];
      const t = tok(l);
      i++;
      if (!t.length) continue;
      const k = t[0].toLowerCase();
      if (k === 'name') o.name = unq(l.slice(l.indexOf(' ') + 1).trim());
      else if (k === 'data') {
        let n = +t[1], got = 0;
        while (got < n && i < lines.length) { got += lines[i].length + 1; i++; }
      } else if (k === 'texture') o.texture = unq(l.slice(l.indexOf(' ') + 1).trim());
      else if (k === 'texrep') o.texrep = [+t[1], +t[2]];
      else if (k === 'texoff') o.texoff = [+t[1], +t[2]];
      else if (k === 'rot') o.rot = t.slice(1, 10).map(Number);
      else if (k === 'loc') o.loc = t.slice(1, 4).map(Number);
      else if (k === 'crease') o.crease = +t[1];
      else if (k === 'url' || k === 'subdiv' || k === 'hidden' || k === 'locked' || k === 'folded') { /* ignore */ }
      else if (k === 'numvert') {
        const n = +t[1];
        for (let j = 0; j < n; j++) { const v = tok(lines[i++]); o.verts.push([+v[0], +v[1], +v[2]]); }
      } else if (k === 'numsurf') {
        const n = +t[1];
        for (let j = 0; j < n; j++) {
          const s = { flags: 0, mat: 0, refs: [] };
          for (;;) {
            const st = tok(lines[i++]);
            if (!st.length) continue;
            const sk = st[0].toLowerCase();
            if (sk === 'surf') s.flags = parseInt(st[1], 16);
            else if (sk === 'mat') s.mat = +st[1];
            else if (sk === 'refs') {
              const m = +st[1];
              for (let r = 0; r < m; r++) { const rv = tok(lines[i++]); s.refs.push([+rv[0], +(rv[1] ?? 0), +(rv[2] ?? 0)]); }
              break;
            }
          }
          o.surfs.push(s);
        }
      } else if (k === 'kids') {
        const n = +t[1];
        for (let j = 0; j < n; j++) o.kids.push(readObject());
        return o;
      }
    }
  }
  const roots = [];
  while (i < lines.length) {
    const l = lines[i];
    if (/^MATERIAL/.test(l)) {
      const t = tok(l);
      const g = (key, n) => { const p = t.indexOf(key); return p < 0 ? null : t.slice(p + 1, p + 1 + n).map(Number); };
      mats.push({ name: unq(t[1]), rgb: g('rgb', 3), amb: g('amb', 3), emis: g('emis', 3), spec: g('spec', 3), shi: g('shi', 1)?.[0] ?? 0, trans: g('trans', 1)?.[0] ?? 0 });
      i++;
    } else if (/^OBJECT/i.test(l)) roots.push(readObject());
    else i++;
  }
  return { file, mats, roots };
}

// ------------------------------------------------------------------------------------------------- PropertyList XML
// element: { tag, attrs, kids: [element], text }
export function parseXML(src) {
  src = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, a) => a.replace(/</g, '&lt;'));
  const root = { tag: '#root', attrs: {}, kids: [], text: '' };
  const stack = [root];
  const re = /<(\/?)([A-Za-z_][\w.\-:]*)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[5] != null) { top.text += m[5]; continue; }
    if (m[1]) { stack.pop(); continue; }
    const attrs = {};
    m[3].replace(/([\w\-:]+)\s*=\s*"([^"]*)"/g, (a, k, v) => { attrs[k] = v; return ''; });
    const el = { tag: m[2], attrs, kids: [], text: '' };
    top.kids.push(el);
    if (!m[4]) stack.push(el);
  }
  const fix = (e) => { e.text = e.text.trim().replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); e.kids.forEach(fix); };
  fix(root);
  return root.kids.find((k) => k.tag === 'PropertyList') || root;
}
export const kid = (e, tag) => e?.kids.find((k) => k.tag === tag) || null;
export const kids = (e, tag) => (e ? e.kids.filter((k) => k.tag === tag) : []);
export const num = (e, tag, d = 0) => { const k = kid(e, tag); return k && k.text !== '' && !isNaN(+k.text) ? +k.text : d; };
export const txt = (e, tag, d = '') => kid(e, tag)?.text ?? d;

// overlay merge (FG copyProperties semantics, simplified: same tag + index merge, leaves overwrite)
export function overlay(base, ov) {
  if (!ov) return base;
  const out = { ...base, kids: base.kids.map((k) => k) };
  const cnt = {};
  for (const ok of ov.kids) {
    const idx = (cnt[ok.tag] = (cnt[ok.tag] ?? -1) + 1);
    const same = out.kids.filter((k) => k.tag === ok.tag);
    const tgt = same[idx];
    if (!tgt) out.kids.push(ok);
    else if (!ok.kids.length) out.kids[out.kids.indexOf(tgt)] = { ...tgt, text: ok.text, attrs: { ...tgt.attrs, ...ok.attrs }, kids: [] };
    else out.kids[out.kids.indexOf(tgt)] = overlay(tgt, ok);
  }
  return out;
}

// "Aircraft/Concorde/x" -> <root>/x ; relative paths against the xml dir
// (other aircraft: setAircraftDir('c172p') maps "Aircraft/c172p/x" the same way)
let acDirName = 'Concorde';
export function setAircraftDir(name) { acDirName = name; }
export function resolvePath(p, fromDir, root) {
  p = p.trim();
  const re = new RegExp(`^Aircraft/${acDirName}/`, 'i');
  if (re.test(p)) return path.join(root, p.replace(re, ''));
  const local = path.join(fromDir, p);
  // FG also resolves model paths against the aircraft dir ("Models/Panels/..." from any sub-dir: the C-17)
  if (!fs.existsSync(local) && fs.existsSync(path.join(root, p))) return path.join(root, p);
  return local;
}
