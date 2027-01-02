// loose.mjs <from> <to>: copies the sources of the native game for a build and makes them quick to translate.
// The rpp compiler (0.10.3) walks through all classes once for every function value that holds an object, so 3,600 switches of cockpits took it more than
// ten minutes. In the classes below (there is one object of each at a time) the function values use a global variable instead of holding their object:
//   P.add("x", m -> s.on ? 1.0 : 0.0)   becomes   P.add("x", m -> me_Pit.s.on ? 1.0 : 0.0)   with   me_Pit = this;   at the head of the method.
// Lines stay where they are, so places in messages are right. --say = numbers for every file.
import fs from 'node:fs'; import path from 'node:path';
const [from, to] = process.argv.slice(2).filter((a) => !a.startsWith('--')), talk = process.argv.includes('--say');
const ONE = {
  b744deck: ['B744Deck'], b779deck: ['B779Deck'], a380deck: ['A380Deck'], a320deck: ['A320Deck'], a380pit: '*', b737pit: '*', b744pit: '*', b779pit: '*', a320pit: '*',
  b350pit: ['Pit'], g115pit: ['Pit'], cap10pit: ['Pit'], pa18pit: ['Pit'], b58pit: ['Pit'], sr22pit: ['Pit'], c402pit: ['Pit'], sf50pit: ['Pit'], c172pit: ['Pit'], g120tppit: ['Pit'], ea300pit: ['Pit'],
  lighter: ['Lighter'], basics: ['Basics'], mig29: ['Pit'], f14: ['Pit'], f15: ['Pit'], f16: ['Pit'], f18: ['Pit'], a10: ['Pit'], su27: ['Panel'], b2: ['Pit'], sr71: ['Pit'], f117: ['Pit'], concordepit: ['Pit', 'Deck'], an225pit: ['Pit', 'Cabin'], lj35pit: ['Pit'],
};
const WORDS = new Set('return new throw case instanceof if else while for do switch break cont continue def try catch finally var final static priv abstract extends super null true false in step unsafe lock pack extern class interface enum struct and or not fun'.split(' '));

// tokens: { t: 'id' | 'num' | 'op' | 'text', v, a, b }; the parts between { } of a text come as tokens of their own (in: true)
function tokens(s, a = 0, end = s.length, out = [], within = false) {
  let i = a;
  while (i < end) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < end && s[i] !== '\n') i++; continue; }
    if (c === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i) + 2; continue; }
    if (c === '"') { i = text(s, i, out, within); continue; }
    if (c === "'") { let k = i + 1; while (s[k] !== "'") k += s[k] === '\\' ? 2 : 1; out.push({ t: 'text', v: s.slice(i, k + 1), a: i, b: k + 1, within }); i = k + 1; continue; }
    const m = /^(?:[A-Za-z_][A-Za-z0-9_]*)/.exec(s.slice(i, i + 80)); if (m) { out.push({ t: 'id', v: m[0], a: i, b: i + m[0].length, within }); i += m[0].length; continue; }
    const n = /^(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+)/.exec(s.slice(i, i + 40)); if (n) { out.push({ t: 'num', v: n[0], a: i, b: i + n[0].length, within }); i += n[0].length; continue; }
    const o = s.startsWith('->', i) ? '->' : s.startsWith('..', i) ? '..' : c; out.push({ t: 'op', v: o, a: i, b: i + o.length, within }); i += o.length;
  }
  return out;
}
function text(s, i, out, within) {
  const long = s.startsWith('"""', i), q = long ? '"""' : '"'; let k = i + q.length; const first = i; out.push({ t: 'text', v: '"', a: first, b: k, within });
  while (!s.startsWith(q, k)) {
    if (s[k] === '\\') { k += 2; continue; }
    if (s[k] === '{') { // up to its }
      let d = 1, e = k + 1; while (d > 0) { const c = s[e]; if (c === undefined || (!long && c === '\n')) { e = -1; break; } if (c === '"') { const skip = []; e = text(s, e, skip, true); continue; } if (c === '{') d++; else if (c === '}') d--; e++; }
      if (e > 0 && !/^[\d\-\s}]/.test(s[k + 1])) { tokens(s, k + 1, e - 1, out, true); k = e; continue; }
    }
    k++;
  }
  return k + q.length;
}
const is = (t, v) => t && t.t === 'op' && t.v === v, id = (t, v) => t && t.t === 'id' && (v === undefined || t.v === v);
const OPEN = { '(': ')', '[': ']', '{': '}' }, SHUT = new Set([')', ']', '}']);
function match(T, i) { let d = 0; for (let k = i; k < T.length; k++) { const t = T[k]; if (t.t !== 'op') continue; if (OPEN[t.v]) d++; else if (SHUT.has(t.v) && --d === 0) return k; } throw Error('no end for the bracket at ' + T[i].a); }
// the end of a type that begins at i (index after it) or -1
function type(T, i) {
  if (id(T[i], 'fun')) { if (!is(T[i + 1], '(')) return -1; let k = match(T, i + 1) + 1; if (is(T[k], '->')) k = type(T, k + 1); return tail(T, k); }
  if (is(T[i], '(')) return tail(T, match(T, i) + 1);
  if (!id(T[i]) || (WORDS.has(T[i].v) && T[i].v !== 'var')) return -1;
  let k = i + 1; while (is(T[k], '.') && id(T[k + 1])) k += 2;
  if (is(T[k], '<')) { let d = 0; for (; k < T.length; k++) { if (is(T[k], '<')) d++; else if (is(T[k], '>') && --d === 0) break; } k++; }
  return tail(T, k);
}
function tail(T, k) { while (k > 0 && ((is(T[k], '[') && is(T[k + 1], ']')) || is(T[k], '*'))) k += is(T[k], '*') ? 1 : 2; return k; }

const files = new Map(), read = (name) => {
  if (files.has(name)) return files.get(name); const p = path.join(from, name + '.rpp'); if (!fs.existsSync(p)) { files.set(name, null); return null; }
  const s = fs.readFileSync(p, 'utf8'), T = tokens(s), F = { name, s, T, classes: new Map() }; files.set(name, F);
  for (let i = 0; i < T.length; i++) {
    if (is(T[i], '{')) { i = match(T, i); continue; }
    if (!id(T[i], 'class')) continue;
    const C = { name: T[i + 1].v, file: name, fields: new Map(), methods: [] }; let k = i + 2;
    while (!is(T[k], '{')) { if (id(T[k], 'extends')) { const l = [T[++k].v]; while (is(T[k + 1], '.')) { k += 2; l.push(T[k].v); } C.parent = l; } k++; }
    const end = match(T, k); body(F, C, k + 1, end); F.classes.set(C.name, C); i = end;
  }
  return F;
};
function body(F, C, i, end) {
  const T = F.T;
  while (i < end) {
    if (is(T[i], ';')) { i++; continue; }
    const at = i; let priv = false, stat = false; while (id(T[i]) && ['priv', 'static', 'final', 'abstract'].includes(T[i].v)) { if (T[i].v === 'priv') priv = true; if (T[i].v === 'static') stat = true; i++; }
    let name;
    if (id(T[i], 'fun') && id(T[i + 1]) && is(T[i + 2], '(')) { name = i + 1; i += 2; }                        // fun name(
    else if (id(T[i], C.name) && is(T[i + 1], '(')) { name = i; i += 1; }                                        // constructor
    else {
      const k = type(T, i); if (k < 0 || !(id(T[k]) || id(T[k], 'operator'))) throw Error(`${F.name}.rpp: a member that is not understood at ${line(F.s, T[at].a)}: ${F.s.slice(T[at].a, T[at].a + 60)}`);
      name = k; i = k + 1;
      if (!is(T[i], '(')) { // fields
        for (;;) { C.fields.set(T[name].v, { priv, stat, field: true }); while (!is(T[i], ';') && !is(T[i], ',')) i = T[i].t === 'op' && OPEN[T[i].v] ? match(T, i) + 1 : i + 1; if (is(T[i], ';')) break; name = i + 1; i += 2; }
        i++; continue;
      }
    }
    const p = i, q = match(T, i); i = q + 1; const known = C.fields.get(T[name].v); if (!known) C.fields.set(T[name].v, { priv, stat });
    while (!is(T[i], '{') && !is(T[i], ';')) i++;
    if (is(T[i], ';')) { i++; continue; }
    const e = match(T, i); C.methods.push({ name: T[name].v, params: [p, q], open: i, end: e, stat }); i = e + 1;
  }
}
const line = (s, a) => s.slice(0, a).split('\n').length;
function members(C, F, own = true) { // of the class and its parents
  const all = new Map(); if (C.parent) { const [a, b] = C.parent.length > 1 ? C.parent : [F.name, C.parent[0]], G = read(a), P = G?.classes.get(b); if (P) for (const [k, v] of members(P, G, a === F.name)) if (!v.priv || a === F.name) all.set(k, v); }
  for (const [k, v] of C.fields) all.set(k, v); return all;
}
// names that belong to a method itself: its parameters, variables, loops, parameters of function values
function locals(T, M) {
  const l = new Set();
  for (let i = M.params[0]; i < M.end; i++) {
    const t = T[i]; if (t.t !== 'id') continue; const b = T[i - 1], n = T[i + 1];
    if (WORDS.has(t.v)) { if (t.v === 'var' && is(n, '(')) { const e = match(T, i + 1); for (let k = i + 2; k < e; k++) if (id(T[k])) l.add(T[k].v); } continue; }
    if (id(T[i - 2], 'for') && is(b, '(')) l.add(t.v);
    if (is(n, '->')) l.add(t.v);
    const typed = (b.t === 'id' && (!WORDS.has(b.v) || b.v === 'var')) || is(b, ']') || is(b, '>') || is(b, '*') || (is(b, ')') && taking(T, i - 1));
    if (typed && n.t === 'op' && ['=', ';', ':', ',', ')'].includes(n.v)) l.add(t.v);
    if (is(b, '(') || is(b, ',')) { let k = i; while (id(T[k]) && (is(T[k + 1], ',') || is(T[k + 1], ')'))) { if (is(T[k + 1], ')')) { if (is(T[k + 2], '->')) for (let j = i; j <= k; j += 2) l.add(T[j].v); break; } k += 2; } }
  }
  return l;
}
// the ) at i ends the values of a function type: fun(double) name
function taking(T, i) { let d = 0; for (let k = i; k >= 0; k--) { if (is(T[k], ')')) d++; else if (is(T[k], '(') && --d === 0) return id(T[k - 1], 'fun'); } return false; }
// the outermost function values of a method: [first token of the body, after its last one]
function values(T, M) {
  const l = [];
  for (let i = M.open + 1; i < M.end; i++) {
    if (!is(T[i], '->')) continue;
    if (is(T[i - 1], ')')) { let d = 0, k = i - 1; for (; k >= 0; k--) { if (is(T[k], ')')) d++; else if (is(T[k], '(') && --d === 0) break; } if (id(T[k - 1], 'fun')) continue; }
    const a = i + 1; let e;
    if (is(T[a], '{')) e = match(T, a) + 1;
    else { let ask = 0; for (e = a; e < M.end; e++) { const t = T[e]; if (t.t !== 'op') { if (T[a].within !== t.within && !t.within) break; continue; } if (OPEN[t.v]) { e = match(T, e); continue; } if (SHUT.has(t.v) || t.v === ',' || t.v === ';') break; if (t.v === '?') ask++; if (t.v === ':' && --ask < 0) break; } }
    l.push([a, e]); i = e - 1;
  }
  return l;
}
let many = 0, held = 0; fs.mkdirSync(to, { recursive: true });
for (const f of fs.readdirSync(from)) {
  if (!f.endsWith('.rpp')) continue; const name = f.slice(0, -4); let s = fs.readFileSync(path.join(from, f), 'utf8');
  if (ONE[name]) {
    const F = read(name), T = F.T, put = [], set = [];
    for (const C of F.classes.values()) {
      if (ONE[name] !== '*' && !ONE[name].includes(C.name)) continue;
      const all = members(C, F), g = `me_${C.name}`; let used = false, n = 0, skipped = 0;
      for (const M of C.methods) {
        if (M.stat) continue; const V = values(T, M); if (!V.length) continue; const own = locals(T, M); let here = false;
        for (const [a, e] of V) {
          let bad = false; for (let i = a; i < e; i++) if (id(T[i], 'super')) bad = true; if (bad) { skipped++; continue; }
          const l = [];
          for (let i = a; i < e; i++) { const t = T[i]; if (t.t !== 'id' || is(T[i - 1], '.') || id(T[i - 1], 'new')) continue; if (t.v === 'this') { l.push([t.a, t.b, g]); continue; } const m = all.get(t.v); if (!m || m.stat || own.has(t.v) || (!m.field && !is(T[i + 1], '('))) continue; l.push([t.a, t.a, g + '.']); }
          if (l.length) { put.push(...l); here = used = true; n++; }
        }
        if (here) { let k = M.open + 1; if (id(T[k], 'super') && is(T[k + 1], '(')) k = match(T, k + 1) + 2; put.push([T[k - 1].b, T[k - 1].b, ` ${g} = this;`]); }
      }
      if (used) set.push(`priv ${C.name} ${g} = null;`); many += n; if (talk) console.log(`${name}.${C.name}: ${n} of ${C.methods.reduce((q, M) => q + values(T, M).length, 0)} function values${skipped ? `, ${skipped} with super` : ''}`);
    }
    put.sort((a, b) => b[0] - a[0] || b[1] - a[1]); for (const [a, b, t] of put) s = s.slice(0, a) + t + s.slice(b); if (set.length) s = s.replace(/\n*$/, '\n') + set.join('\n') + '\n';
  }
  const p = path.join(to, f); if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== s) fs.writeFileSync(p, s);
}
for (const f of fs.readdirSync(to)) if (f.endsWith('.rpp') && !fs.existsSync(path.join(from, f))) fs.rmSync(path.join(to, f));
if (talk) console.log(`${many} function values hold nothing now`);
