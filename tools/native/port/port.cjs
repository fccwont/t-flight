// Turns cockpit code of the browser game (displays, panels, systems of a type) into rpp for the native program. The result is ordinary
// source with its comments that is worked on by hand afterwards; what the tool cannot do is marked with HAND.
//   node --expose-internals tools/native/port/port.cjs tools/native/port/<family>.cjs [only this rpp file]
// Types are worked out from the code itself: values flow from calls into parameters, from assignments into fields and variables, until
// nothing changes any more. names.cjs says how the classes of the native program are called and what they hold.
const fs = require('fs'), path = require('path'), acorn = require('internal/deps/acorn/acorn/dist/acorn');
const ATLAS = require('./names.cjs'), family = require(path.resolve(process.argv[2])), ONLY = process.argv[3];

// ------------------------------------------------------------------------------------------------ types
let changed = false, warnings = [];
const T = (k, x) => ({ k, ...x }), any = () => T('any'), find = (t) => { while (t.ref) t = t.ref; return t; }, isT = (t, ...k) => k.includes(find(t).k);
const PRIM = new Set(['num', 'int', 'bool', 'text', 'colour']);
const parseType = (s) => {
  s = s.trim(); let m; if (s.endsWith('!')) { const t = parseType(s.slice(0, -1)); return { ...find(t), solid: true }; } if (s.endsWith('?')) { const t = parseType(s.slice(0, -1)); return { ...find(t), nil: true }; } if (s.endsWith('[]')) return T('list', { of: parseType(s.slice(0, -2)) }); if ((m = /^map<(.*)>$/.exec(s))) return T('map', { of: parseType(m[1]) });
  if (s.startsWith('fun(')) { let d = 0, i = 3, from = 4; const A = []; for (; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')') { if (!--d) break; } else if (s[i] === ',' && d === 1) { A.push(s.slice(from, i)); from = i + 1; } } if (i > from) A.push(s.slice(from, i)); return T('fun', { args: A.map(parseType), ret: s[i + 1] === ':' ? parseType(s.slice(i + 2)) : T('void'), fixed: true }); }
  if (s === 'value') return T('num', { word: true, fixed: true }); if (PRIM.has(s) || ['void', 'any', 'match', 'js', 'picture'].includes(s)) return T(s); if (ATLAS.types[s]) return T('ext', { name: s }); const c = classes.get(s); if (c) return T('cls', { c }); throw new Error('unknown type ' + s);
};
const classes = new Map(), become = (d, s) => { if (find(d) === find(s)) return; changed = true; d = find(d); s = find(s); const nil = d.nil; if (PRIM.has(s.k) || s.k === 'void' || s.k === 'nul') { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, { k: s.k === 'int' ? 'num' : s.k }); if (s.word) d.word = true; if (nil || s.nil) d.nil = true; } else { d.ref = s; if (nil) s.nil = true; } };
const joinPrim = (a, b) => { if (a === b) return a; const s = new Set([a, b]); if (s.has('text')) return s.has('colour') ? 'colour' : 'text'; if (s.has('colour')) return 'colour'; if (s.has('num') || s.has('bool')) return 'num'; return 'num'; };
function flow(s, d, why) {
  s = find(s); d = find(d); if (s === d) return; if (s.k === 'js' || d.k === 'js') return;
  if (s.k === 'nul') { if (!d.nil) { d.nil = true; changed = true; } return; } if (s.nil && !d.nil && !d.solid) { d.nil = true; changed = true; }
  if (d.k === 'nul') { become(d, s); d.nil = true; return; } if (d.k === 'any') { if (s.k !== 'any') become(d, s); else if (!s.hint) s.hint = d; return; } if (s.k === 'any') { if (!s.hint || find(s.hint).k === 'any') s.hint = d; return; }
  if (PRIM.has(s.k) && PRIM.has(d.k)) { if (d.fixed || s.word) return; const k = joinPrim(s.k === 'int' ? 'num' : s.k, d.k); if (k !== d.k && d.k !== 'int') { d.k = k; changed = true; } return; }
  if (s.k === 'text' && (d.k === 'list' && find(d.of).k === 'text' || d.k === 'fun')) return;
  unify(s, d, why);
}
function unify(a, b, why) {
  a = find(a); b = find(b); if (a === b) return; if (a.k === 'any') { if (b.k === 'any' && a.hint && !b.hint && find(a.hint) !== b) b.hint = a.hint; a.ref = b; changed = true; return; } if (b.k === 'any') { b.ref = a; changed = true; return; } if (a.k === 'nul' || b.k === 'nul') { flow(a, b); return; }
  if (PRIM.has(a.k) && PRIM.has(b.k)) { flow(a, b); flow(b, a); return; }
  if (a.k === 'list' && b.k === 'list') { const x = a.of, y = b.of; a.ref = b; changed = true; unify(x, y, why); return; }
  if (a.k === 'match' && b.k === 'list' || a.k === 'list' && b.k === 'match') return;
  if (a.k === 'map' && b.k === 'map') { const x = a.of, y = b.of; a.ref = b; changed = true; unify(x, y, why); return; }
  if (a.k === 'rec' && b.k === 'map') { a.ref = b; changed = true; for (const [, t] of a.fields) flow(t, b.of); return; } if (a.k === 'map' && b.k === 'rec') { unify(b, a, why); return; }
  if (a.k === 'rec' && b.k === 'rec') { a.ref = b; changed = true; b.dyn ||= a.dyn; for (const [k, t] of a.fields) { if (b.fields.has(k)) unify(t, b.fields.get(k), why); else b.fields.set(k, t); } if (!b.name) b.name = a.name; return; }
  if (a.k === 'rec' && b.k === 'ext' && !a.fields.size) return; if (a.k === 'ext' && b.k === 'rec' && !b.fields.size) return; if (a.k === 'rec' && b.k === 'ext') { const t = ATLAS.types[b.name]; if (t.make) { for (const [k, x] of a.fields) if (t.of[k]) flow(x, memberOf(b, k)); a.ref = b; changed = true; } return; }
  if (a.k === 'fun' && b.k === 'fun') { const n = Math.min(a.args.length, b.args.length); for (let i = 0; i < n; i++) flow(b.args[i], a.args[i]); if (find(b.ret).k !== 'void') flow(a.ret, b.ret); else a.drop = true; return; }
  if (a.k === 'list' && b.k === 'rec' && b.tuple) { a.ref = b; changed = true; for (const [, t] of b.fields) flow(a.of, t); return; } if (a.k === 'rec' && a.tuple && b.k === 'list') { unify(b, a, why); return; }
  if (a.k === 'cls' && b.k === 'cls') return; if (a.k === 'ext' && b.k === 'ext' && a.name === b.name) return; if (a.k === 'match' && b.k === 'match') return; if (a.k === 'map' && b.k === 'list' || a.k === 'void' || b.k === 'void') return; const w = `types ${show(a)} and ${show(b)}${why ? ' at ' + why : ''}`; if (!warnings.includes(w)) warnings.push(w);
}
const show = (t, d = 0) => { t = find(t); if (d > 3) return '…'; switch (t.k) { case 'list': return show(t.of, d + 1) + '[]'; case 'map': return `map<${show(t.of, d + 1)}>`; case 'rec': return t.name || `{${[...t.fields].map(([k, v]) => k + ':' + show(v, d + 1)).join(' ')}}`; case 'fun': return `fun(${t.args.map((x) => show(x, d + 1)).join(',')}):${show(t.ret, d + 1)}`; case 'cls': return t.c.name; case 'ext': return t.name; default: return t.k; } };
const extCache = new Map();
function memberOf(t, name) { // of a class of the native program
  const def = ATLAS.types[t.name]?.of[name]; if (!def) return null; const key = t.name + '.' + name; let m = extCache.get(key); if (!m) { const s = Array.isArray(def) ? def[0] : def; m = parseType(s); if (PRIM.has(m.k)) m.fixed = true; m.solid = !s.endsWith('?'); m.def = Array.isArray(def) ? def : [def, '$.' + name.toLowerCase()]; extCache.set(key, m); } return m;
}

// ------------------------------------------------------------------------------------------------ files
const COLOUR = /^(#[0-9a-fA-F]{3,8}|rgba?\([^()]*\))$/, NAMED = { black: '#000000', white: '#ffffff', red: '#ff0000' };
const files = []; for (const f of family.files) {
  let src = fs.readFileSync(f.js, 'utf8').replace(/\r\n/g, '\n').replace(/\.map\(Number\)/g, '.map((c) => +c)'); for (const [a, b] of f.patch || []) { if (typeof a === 'string' ? !src.includes(a) : !a.test(src)) console.log(`${f.js}: nothing to change for ${String(a).slice(0, 80)}`); src = src.replace(a, typeof b === 'string' ? () => b : b); } const comments = [], ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true, onComment: comments });
  files.push({ ...f, src, ast, comments, at: 0, scope: { names: new Map(), up: null }, exports: new Map(), used: new Set() });
}
const tables = (list) => { for (let i = 0; i < list.length; i++) { const s = list[i], q = s.type === 'VariableDeclaration' && s.declarations.length === 1 ? s.declarations[0] : null, t = q?.init; if (t?.type !== 'MemberExpression' || !t.computed || t.object.type !== 'ObjectExpression' || !t.object.properties.length || !t.object.properties.every((p) => p.type === 'Property' && !p.computed && /Function/.test(p.value.type) && !p.value.params.length)) continue; const next = list[i + 1]; if (next?.type !== 'IfStatement' || next.test.name !== q.id.name || next.alternate) continue; const pos = { start: s.start, end: s.end, loc: s.loc };
  list.splice(i, 2, { type: 'SwitchStatement', ...pos, discriminant: t.property, cases: t.object.properties.map((p) => ({ type: 'SwitchCase', start: p.start, end: p.end, loc: p.loc, test: { type: 'Literal', value: String(p.key.name ?? p.key.value), start: p.key.start, end: p.key.end, loc: p.key.loc }, consequent: p.value.body.type === 'BlockStatement' ? p.value.body.body : [{ type: 'ReturnStatement', argument: p.value.body, start: p.value.body.start, end: p.value.body.end, loc: p.value.body.loc }] })) }); } };
const plainPath = (n) => !n ? false : n.type === 'Identifier' || n.type === 'ThisExpression' || n.type === 'MemberExpression' && (!n.computed || n.property.type === 'Literal') && plainPath(n.object) || n.type === 'ChainExpression' && plainPath(n.expression) || n.type === 'LogicalExpression' && plainPath(n.left) && n.right.type === 'ObjectExpression' && !n.right.properties.length || n.type === 'CallExpression' && !n.arguments.length && n.callee.type === 'Identifier' || n.type === 'UnaryExpression' && n.operator === '!' && plainPath(n.argument);
const copy = (n) => (Array.isArray(n) ? n.map(copy) : n && typeof n === 'object' && !(n instanceof RegExp) ? Object.fromEntries(Object.entries(n).map(([k, v]) => [k, k === 'loc' ? v : copy(v)])) : n);
const shorts = (list) => { for (let i = 0; i < list.length; i++) { const s = list[i]; if (s.type !== 'VariableDeclaration' || s.kind !== 'const') continue; s.declarations = s.declarations.filter((d) => { if (d.id.type !== 'Identifier' || d.init?.type !== 'ArrowFunctionExpression' || d.init.params.length || !plainPath(d.init.body)) return true; const name = d.id.name; let other = 0; const calls = []; const look2 = (n, set) => { if (!n || typeof n.type !== 'string') return; if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === name && !n.arguments.length) { calls.push(set); return; } if (n.type === 'Identifier' && n.name === name) { other++; return; } for (const k in n) { if (k === 'loc') continue; const v = n[k]; if (k === 'key' && !n.computed || k === 'property' && !n.computed) continue; if (Array.isArray(v)) v.forEach((x, j) => look2(x, (y) => { v[j] = y; })); else if (v && typeof v.type === 'string') look2(v, (y) => { n[k] = y; }); } }; list.forEach((x) => { if (x !== s) look2(x, () => {}); }); s.declarations.forEach((q) => { if (q !== d) look2(q.init, (y) => { q.init = y; }); }); if (other) return true; for (const set of calls) set(copy(d.init.body)); return false; }); if (!s.declarations.length) { list.splice(i, 1); i--; } } };
const deep = (n) => { if (!n || typeof n.type !== 'string') return; if (n.type === 'BlockStatement' || n.type === 'Program') { tables(n.body); if (n.type === 'BlockStatement') { shorts(n.body); shorts(n.body); } } for (const k in n) { if (k === 'loc') continue; const v = n[k]; if (Array.isArray(v)) v.forEach(deep); else if (v && typeof v.type === 'string') deep(v); } }; for (const f of files) deep(f.ast);
const byPath = new Map(files.map((f) => [path.resolve(f.js), f]));
const bind = (scope, name, x) => { const b = { js: name, cell: any(), ...x, scope }; scope.names.set(name, b); return b; }, look = (scope, name) => { for (let s = scope; s; s = s.up) if (s.names.has(name)) return s.names.get(name); return null; };
const patternNames = (p, out = []) => { if (!p) return out; if (p.type === 'Identifier') out.push(p); else if (p.type === 'ArrayPattern') p.elements.forEach((e) => patternNames(e, out)); else if (p.type === 'ObjectPattern') p.properties.forEach((q) => patternNames(q.value || q.argument, out)); else if (p.type === 'AssignmentPattern') patternNames(p.left, out); else if (p.type === 'RestElement') patternNames(p.argument, out); return out; };
const hintOf = (name, file, where) => { const h = file.hints || {}; const s = h[where + '.' + name] ?? h[name] ?? family.names?.[name] ?? ATLAS.names[name]; return s ? parseType(s) : null; };

// module level: classes first, then the rest
for (const f of files) for (let n of f.ast.body) {
  if (n.type === 'ExportNamedDeclaration' && n.declaration) { n.declaration.start0 = n.start; n = n.declaration; n.exported = true; }
  if (n.type === 'ClassDeclaration') { const c = { name: n.id.name, node: n, file: f, fields: new Map(), methods: new Map(), statics: new Map(), up: null }; classes.set(c.name, c); f.scope.names.set(c.name, { js: c.name, kind: 'class', c, cell: T('class', { c }), scope: f.scope, file: f }); }
}
for (const f of files) for (let n of f.ast.body) {
  if (n.type === 'ExportNamedDeclaration') n = n.declaration || n;
  if (n.type === 'ImportDeclaration') { const p = path.resolve(path.dirname(f.js), n.source.value), g = byPath.get(p); for (const s of n.specifiers) f.scope.names.set(s.local.name, { js: s.local.name, kind: 'import', from: g, what: s.imported?.name || '*', cell: any(), scope: f.scope }); }
  else if (n.type === 'VariableDeclaration') for (const d of n.declarations) for (const id of patternNames(d.id)) bind(f.scope, id.name, { kind: 'global', node: d, file: f, rpp: id.name });
  else if (n.type === 'FunctionDeclaration') bind(f.scope, n.id.name, { kind: 'global', node: n, file: f, rpp: n.id.name });
}
for (const f of files) for (const b of f.scope.names.values()) if (b.kind === 'import' && b.from) { const o = b.from.scope.names.get(b.what); if (o) { b.real = o; b.cell = o.cell; } else warnings.push(`${f.js}: ${b.what} is not in ${b.from.js}`); }
const real = (b) => (b?.real ? real(b.real) : b);
for (const c of classes.values()) if (c.node.superClass) { const b = real(look(c.file.scope, c.node.superClass.name)); if (b?.c) c.up = b.c; else c.foreign = c.node.superClass.name; }
for (const c of classes.values()) { const e = c.file.classes?.[c.name]?.extends; if (e) c.base = e; }
function baseOf(c) { return base0(c); }
const base0 = (c) => { for (let k = c; k; k = k.up) if (k.base) return T('ext', { name: k.base }); return null; };
const fieldOf = (c, name) => { for (let k = c; k; k = k.up) { if (k.methods.has(name)) return { m: k.methods.get(name), c: k }; if (k.getters?.has(name)) return { g: k.getters.get(name), c: k }; } for (let k = c; k; k = k.up) if (k.fields.has(name)) return { f: k.fields.get(name), c: k }; return null; };
const topmost = (c, name) => { let t = null; for (let k = c; k; k = k.up) if (k.fields.has(name)) t = k; return t; };
function field(c, name) { const h = fieldOf(c, name); if (h) return h; const t = hintOf(name, c.file, c.name) || any(), x = { name, cell: t, order: c.fields.size, uses: 0 }; c.fields.set(name, x); return { f: x, c }; }

// ------------------------------------------------------------------------------------------------ what everything is
let cur = null, cls = null, file = null, fnode = null; // scope, class, file and function that are looked at
const inner = (f) => { const keep = cur; cur = { names: new Map(), up: cur }; const r = f(); cur = keep; return r; };
function declareFun(n, cell, name) { // parameters and scope of a function; once
  if (n.scope0) return; n.scope0 = { names: new Map(), up: cur, fn: n }; n.fcell = cell; n.cls = cls; n.file = file; cell.args = []; cell.ret = cell.ret || any(); cell.defaults = [];
  n.params.forEach((p, i) => { const q = p.type === 'AssignmentPattern' ? p.left : p, t = q.type === 'Identifier' ? hintOf(q.name, file, name || '') || any() : any(); cell.args.push(t); cell.defaults.push(p.type === 'AssignmentPattern' ? p.right : null); if (q.type === 'Identifier') bind(n.scope0, q.name, { kind: 'param', cell: t, rpp: q.name, node: p }); else for (const id of patternNames(q)) bind(n.scope0, id.name, { kind: 'local', rpp: id.name, node: id }); });
}
function inferFun(n) {
  const k = [cur, cls, file, fnode]; cur = n.scope0; cls = n.cls; file = n.file; fnode = n; n.params.forEach((p, i) => { const t = n.fcell.args[i]; if (p.type === 'AssignmentPattern') { flow(infer(p.right), t); if (p.left.type !== 'Identifier') destructure(p.left, t); } else if (p.type !== 'Identifier') destructure(p, t); });
  if (n.body.type === 'BlockStatement') inferBlock(n.body); else { const t = infer(n.body); if (find(t).k !== 'void') flow(t, n.fcell.ret); else if (find(n.fcell.ret).k === 'any') n.voidish = true; } [cur, cls, file, fnode] = k;
}
function destructure(p, t) {
  t = find(t); if (p.type === 'Identifier') { const b = look(cur, p.name); flow(t, b.cell); return; } if (p.type === 'AssignmentPattern') { destructure(p.left, t); flow(infer(p.right), p.left.type === 'Identifier' ? look(cur, p.left.name).cell : t); return; }
  if (p.type === 'ArrayPattern') { p.elements.forEach((e, i) => { if (!e) return; if (e.type === 'RestElement') { if (t.k === 'list') destructure(e.argument, t); return; } if (t.k === 'rec') { const x = t.fields.get('a' + i); if (x) { if (e.type === 'Identifier' && !t.names?.[i]) (t.names ||= {})[i] = e.name; destructure(e, x); } } else if (t.k === 'list') destructure(e, t.of); else if (t.k === 'match') destructure(e, T('text')); else if (t.k === 'ext') { const x = memberOf(t, 'a' + i); if (x) destructure(e, x); } }); return; }
  if (p.type === 'ObjectPattern') for (const q of p.properties) { if (q.type === 'RestElement') continue; const v = q.value.type === 'AssignmentPattern' ? q.value.left : q.value; const m = member(t, q.key.name ?? q.key.value); if (m) destructure(v, m); if (q.value.type === 'AssignmentPattern') flow(infer(q.value.right), look(cur, v.name).cell); }
}
function member(t, name, node) { // type of t.name
  t = find(t); switch (t.k) {
    case 'list': case 'text': return name === 'length' ? T('int') : null; case 'match': return name === 'length' ? T('int') : null; case 'map': if (name === 'size') return T('int'); return t.of;
    case 'rec': { let x = t.fields.get(name); if (!x) { x = any(); x.missing = true; t.fields.set(name, x); changed = true; } return x; }
    case 'cls': { if (!fieldOf(t.c, name)) { const b = baseOf(t.c), m = b && memberOf(b, name); if (m) return m; } const h = field(t.c, name); if (h.m) return h.m.fcell; if (h.g) return h.g.fcell.ret; return h.f.cell; } case 'class': { const s = t.c.statics.get(name); return s ? s.cell || s.fcell : null; }
    case 'ext': { const m = memberOf(t, name); if (!m && node) { const w = `${file.js}:${node.loc.start.line}: ${t.name} has no ${name}`; if (!warnings.includes(w)) warnings.push(w); } return m; } default: return null;
  }
}
const MATHNUM = new Set(['abs', 'min', 'max', 'floor', 'ceil', 'round', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sqrt', 'pow', 'exp', 'log', 'hypot', 'sign', 'trunc', 'random', 'log10', 'log2', 'tanh']);
const num = () => T('num'), text = () => T('text'), bool = () => T('bool');
const hintNum = (t) => { t = find(t); if (t.k === 'any' && !t.hint) t.hint = num(); };
function callArgs(f, args, node) { // values flow into the parameters
  f = find(f); let i = 0; for (const a of args) { if (a.type === 'SpreadElement') { const t = find(infer(a.argument)); for (; i < f.args.length; i++) { if (t.k === 'list') flow(t.of, f.args[i]); else if (t.k === 'rec') { const x = t.fields.get('a' + (i - args.indexOf(a))); if (x) flow(x, f.args[i]); } } continue; } const want = f.args[i], t = infer(a, want); if (want) flow(t, want, `${file.js}:${node.loc.start.line}`); i++; }
}
function infer(n, want) { const t = infer0(n, want) || any(); n.t = t; return t; }
function infer0(n, want) {
  switch (n.type) {
    case 'Literal': if (n.regex) return T('regex', { src: n.regex }); if (n.value === null) return T('nul'); if (typeof n.value === 'number') return num(); if (typeof n.value === 'boolean') return bool(); return T(COLOUR.test(n.value) || want && find(want).k === 'colour' && NAMED[n.value] ? 'colour' : 'text');
    case 'TemplateLiteral': n.expressions.forEach((e) => infer(e)); return T(/^rgba?\(/.test(n.quasis[0].value.cooked) ? 'colour' : 'text');
    case 'Identifier': { if (n.name === 'undefined') return T('nul'); if (n.name === 'NaN' || n.name === 'Infinity') return num(); const b = look(cur, n.name); if (!b) return null; n.b = b; return b.cell; }
    case 'ThisExpression': return cls ? T('cls', { c: cls, solid: true }) : null; case 'Super': return cls?.up ? T('cls', { c: cls.up, solid: true }) : null;
    case 'ParenthesizedExpression': return infer(n.expression, want); case 'ChainExpression': return infer(n.expression, want);
    case 'ArrayExpression': return inferArray(n, want);
    case 'ObjectExpression': return inferObject(n, want);
    case 'ArrowFunctionExpression': case 'FunctionExpression': {
      if (!n.fcell) declareFun(n, T('fun'), ''); if (want) { const w = find(want); if (w.k === 'fun') for (let i = 0; i < n.fcell.args.length; i++) if (w.args[i]) flow(w.args[i], n.fcell.args[i]); if (w.k === 'fun' && find(w.ret).k === 'void') n.voided = true; } inferFun(n); return n.fcell; }
    case 'UnaryExpression': { const t = infer(n.argument); if (n.operator === '!' || n.operator === 'delete') return bool(); if (n.operator === 'typeof') return text(); if (n.operator === 'void') return T('nul'); hintNum(t); return num(); }
    case 'UpdateExpression': infer(n.argument); hintNum(n.argument.t); return num();
    case 'BinaryExpression': return inferBinary(n);
    case 'LogicalExpression': {
      const a = infer(n.left), b = infer(n.right, a), x = find(a), y = find(b); if (n.operator === '&&') { if (x.k === 'bool' && (y.k === 'bool' || y.k === 'void')) return b; if (y.k === 'any') return any(); const r = PRIM.has(y.k) ? T(y.k) : y; if (!(n.res ||= any()).ref && find(n.res).k === 'any') n.res = r; if (PRIM.has(r.k) && r.k !== 'bool') r.nil0 = true; return r; }
      if (!PRIM.has(x.k) && x.k !== 'any' && never(x)) return a; if (x.k === 'nul') return b; if (y.k === 'nul') return a; if (x.k === 'any') { if (y.k !== 'any' && n.operator === '||' && y.k !== 'bool') flow(b, a); return y.k === 'any' ? a : PRIM.has(y.k) ? T(y.k) : b; }
      if (PRIM.has(x.k)) { if (PRIM.has(y.k)) return T(x.k === 'bool' && y.k === 'bool' ? 'bool' : joinPrim(x.k === 'int' ? 'num' : x.k, y.k)); return b; } if (y.k !== 'any' && !PRIM.has(y.k)) unify(b, a, `${file.js}:${n.loc.start.line}`); return a; }
    case 'ConditionalExpression': { infer(n.test); const a = infer(n.consequent, want), b = infer(n.alternate, want || a), x = find(a), y = find(b); if (x.k === 'nul') return y.k === 'nul' ? a : (PRIM.has(y.k) ? T(y.k, { nil: true }) : Object.assign(y, { nil: true })); if (y.k === 'nul') return PRIM.has(x.k) ? T(x.k, { nil: true }) : Object.assign(x, { nil: true }); if (x.k === 'any') return b; if (y.k === 'any') return a; if (PRIM.has(x.k) && PRIM.has(y.k)) return T(joinPrim(x.k === 'int' ? 'num' : x.k, y.k === 'int' ? 'num' : y.k), x.nil || y.nil ? { nil: true } : {}); if (!PRIM.has(x.k) && !PRIM.has(y.k)) unify(b, a, `${file.js}:${n.loc.start.line}`); return a; }
    case 'AssignmentExpression': {
      if (n.left.type === 'ArrayPattern' || n.left.type === 'ObjectPattern') { destructure(n.left, infer(n.right)); return null; } const t = infer(n.left), v = infer(n.right, t); if (n.left.type === 'Identifier' && n.left.b) n.left.b.mutated = true; if (n.left.type === 'MemberExpression' && n.left.fld) { n.left.fld.written = true; if (n.operator === '??=' || n.operator === '||=') n.left.fld.later = true; }
      if (n.operator === '=' || n.operator === '??=' || n.operator === '||=' || n.operator === '&&=') flow(v, t, `${file.js}:${n.loc.start.line}`); else if (n.operator === '+=' && isT(v, 'text')) flow(v, t); else hintNum(t); return t; }
    case 'SequenceExpression': { let t; for (const e of n.expressions) t = infer(e); return t; }
    case 'MemberExpression': return inferMember(n);
    case 'CallExpression': return inferCall(n, want);
    case 'NewExpression': {
      const c = n.callee; if (c.type === 'Identifier') { if (c.name === 'Map') { n.arguments.forEach((a) => infer(a)); return (n.keep ||= T('map', { of: any() })); } if (c.name === 'Set') { n.arguments.forEach((a) => infer(a)); return (n.keep ||= T('list', { of: any(), set: true })); } if (/Array$/.test(c.name)) { n.arguments.forEach((a) => infer(a)); return (n.keep ||= T('list', { of: c.name === 'Array' ? any() : num() })); } const b = real(look(cur, c.name)); if (b?.c) { const k = b.c.methods.get('constructor'); if (k) callArgs(k.fcell, n.arguments, n); else n.arguments.forEach((a) => infer(a)); return T('cls', { c: b.c, solid: true }); } }
      n.arguments.forEach((a) => infer(a)); return T('js'); }
    case 'SpreadElement': return infer(n.argument); case 'AwaitExpression': return infer(n.argument); case 'TaggedTemplateExpression': return text(); case 'ClassExpression': return T('js');
    default: return null;
  }
}
function inferArray(n, want) {
  const w = want && find(want), E = n.elements; if (!E.length) return (n.keep ||= T('list', { of: any() })); const each = w?.k === 'list' ? w.of : null, ts = E.map((e, i) => (e ? infer(e.type === 'SpreadElement' ? e.argument : e, e.type === 'SpreadElement' ? w : w?.k === 'rec' ? w.fields.get('a' + i) : each) : T('nul')));
  if (n.keep) { fillArray(n, ts); return n.keep; }
  // inner arrays with columns of different kinds are rows of a table
  const kinds = new Set(ts.map((t, i) => { const x = E[i]?.type === 'SpreadElement' ? find(find(t).of || t) : find(t); return PRIM.has(x.k) ? (x.k === 'int' ? 'num' : x.k) : x.k === 'nul' ? null : x.k; }).filter(Boolean)); if (kinds.has('any')) { if (ts.every((t) => find(t).k === 'any')) return null; if (!n.wait) { n.wait = 1; return null; } kinds.delete('any'); }
  if (n.tuple || w?.k === 'rec' && w.tuple || kinds.size > 1 && !(kinds.size === 2 && kinds.has('num') && kinds.has('bool')) && !E.some((e) => e?.type === 'SpreadElement')) { n.keep = T('rec', { fields: new Map(), tuple: true }); E.forEach((e, i) => { n.keep.fields.set('a' + i, any()); }); }
  else { if (E.length > 1 && E.every((e) => e?.type === 'ArrayExpression')) { if (ts.some((t) => find(t).k === 'rec') && ts.some((t) => find(t).k === 'list')) E.forEach((e) => { if (!e.tuple && find(e.t).k === 'list') { e.tuple = true; e.keep = null; infer(e); } }); } n.keep = T('list', { of: any() }); }
  changed = true; fillArray(n, ts); return n.keep;
}
function fillArray(n, ts) { const k = find(n.keep), why = `${file.js}:${n.loc.start.line}`; n.elements.forEach((e, i) => { if (!e) return; if (k.k === 'rec') { if (!k.fields.has('a' + i)) k.fields.set('a' + i, any()); flow(ts[i], k.fields.get('a' + i), why); } else if (e.type === 'SpreadElement') { const t = find(ts[i]); if (t.k === 'list') { if (PRIM.has(find(t.of).k)) flow(t.of, k.of); else unify(t.of, k.of, why); } } else flow(e.t, k.of, why); }); }
function inferObject(n, want) {
  const w = want && find(want); if (!n.keep) { n.keep = n.properties.some((p) => p.type === 'Property' && !p.computed && !/^[A-Za-z_$][\w$]*$/.test(String(p.key.name ?? p.key.value))) ? T('map', { of: any() }) : T('rec', { fields: new Map(), node: n }); changed = true; } const k = find(n.keep);
  for (const p of n.properties) {
    if (p.type === 'SpreadElement') { const t = find(infer(p.argument)); if (t.k === 'rec' && k.k === 'rec' && t !== k) for (const [q, x] of t.fields) { if (!k.fields.has(q)) k.fields.set(q, any()); flow(x, k.fields.get(q)); } continue; }
    if (p.computed) { infer(p.key); k.dyn = true; const t = infer(p.value); if (!k.each) k.each = any(); flow(t, k.each); continue; }
    const name = String(p.key.name ?? p.key.value), slot = k.k === 'rec' ? (k.fields.get(name) || (k.fields.set(name, any()), changed = true, k.fields.get(name))) : k.k === 'map' ? k.of : memberOf(k, name) || any(), t = infer(p.value, w && w !== k ? member(w, name) : slot); delete slot.missing; flow(t, slot, `${file.js}:${n.loc.start.line}`);
  } return n.keep;
}
function inferBinary(n) {
  const a = infer(n.left), b = infer(n.right, a), o = n.operator, x = find(a), y = find(b);
  if (['==', '===', '!=', '!=='].includes(o)) { if (y.k === 'nul') { if (n.left.fld) n.left.fld.nultest = true; } else if (x.k === 'any' && y.k !== 'any') { if (!x.hint) x.hint = y; } else if (y.k === 'any' && x.k !== 'any' && !y.hint) y.hint = x; return bool(); }
  if (['<', '>', '<=', '>='].includes(o)) { if (x.k !== 'text' && y.k !== 'text') { hintNum(a); hintNum(b); } return bool(); } if (o === 'in' || o === 'instanceof') { if (o === 'in' && y.k === 'rec') { y.dyn = true; } return bool(); }
  if (o === '+') { if (x.k === 'text' || y.k === 'text') return text(); if (x.k === 'any' && y.k === 'any') return null; if (x.k === 'any') hintNum(a); if (y.k === 'any') hintNum(b); return num(); } hintNum(a); hintNum(b); return num();
}
const never = (t) => { t = find(t); return !!t.solid || t.k === 'ext' && ATLAS.types[t.name].never || ['num', 'int', 'bool'].includes(t.k) || t.k === 'any' || t.k === 'text' && !t.nil; };
function inferMember(n) {
  const o = infer(n.object), t = find(o); if (n.computed && (n.object.type === 'ArrayExpression' || n.object.type === 'ObjectExpression')) { infer(n.property); const of = t.k === 'list' || t.k === 'map' ? t.of : t.k === 'rec' ? [...t.fields.values()][0] : null; if (of && t.k === 'rec') for (const x of t.fields.values()) flow(x, of); const x = of && find(of); return !x ? null : ['num', 'text'].includes(x.k) ? (n.maybe = n.maybe && n.maybe.k === x.k ? n.maybe : T(x.k, { nil: true })) : of; }
  if (n.computed) {
    const i = infer(n.property); if (t.k === 'list') { hintNum(i); return t.of; } if (t.k === 'match') return (n.maybe ||= T('text', { nil: true })); if (t.k === 'text') return text(); if (t.k === 'map') return t.of; if (t.k === 'rec') { if (t.tuple && n.property.type === 'Literal') return t.fields.get('a' + n.property.value); t.dyn = true; if (!t.each) { t.each = any(); } const plain = [...t.fields.values()].filter((x) => PRIM.has(find(x).k)), figures = plain.filter((x) => find(x).k !== 'text'); for (const x of figures.length ? figures : plain) flow(x, t.each); if (t.fields.size === 0 || [...t.fields.values()].every((x) => find(x).k === find([...t.fields.values()][0]).k)) { const fs0 = t.fields; const m = T('map', { of: t.each, was: fs0 }); for (const [, x] of fs0) { if (!PRIM.has(find(x).k)) unify(x, m.of); } t.ref = m; changed = true; return m.of; } return t.each; }
    if (t.k === 'ext' && ATLAS.types[t.name].index) return parseType(ATLAS.types[t.name].index); return null; }
  if (t.k === 'ext' && t.name === 'statepart') return num();
  const name = n.property.name; if (n.optional && !never(t) && !n.object.sure) { const keep = n.optional; n.optional = false; const r = inferMember(n); n.optional = keep; const x = r && find(r); if (x && ['num', 'text', 'int'].includes(x.k)) return (n.maybe ||= T(x.k === 'int' ? 'num' : x.k, { nil: true })); return r; }
  if (n.object.type === 'Identifier' && !look(cur, n.object.name)) { if (n.object.name === 'Math') return num(); return null; }
  if (t.k === 'any') { (t.shape ||= new Set()).add(name); return null; } const m = member(o, name, n); if (t.k === 'cls') { const h = fieldOf(t.c, name); if (h?.f) { n.fld = h.f; h.f.uses++; } } return m;
}
const LISTRET = { indexOf: num, findIndex: num, lastIndexOf: num, includes: bool, some: bool, every: bool, join: text, has: bool };
function inferCall(n, want) {
  const c = n.callee.type === 'ChainExpression' ? n.callee.expression : n.callee, A = n.arguments;
  if (c.type === 'Identifier') {
    const b = look(cur, c.name); if (!b) { A.forEach((a) => infer(a)); switch (c.name) { case 'String': return text(); case 'Number': case 'parseInt': case 'parseFloat': return num(); case 'Boolean': case 'isNaN': case 'isFinite': return bool(); default: return T('void'); } }
    c.b = b; c.t = b.cell; const f = find(b.cell); if (f.k === 'fun') { callArgs(f, A, n); return f.ret; } A.forEach((a) => infer(a)); return null; }
  if (c.type === 'Super') { const k = cls.up?.methods.get('constructor'); if (k) callArgs(k.fcell, A, n); else A.forEach((a) => infer(a)); return T('void'); }
  if (c.type !== 'MemberExpression') { const f = find(infer(c)); if (f.k === 'fun') { callArgs(f, A, n); return f.ret; } A.forEach((a) => infer(a)); return null; }
  const name = c.computed ? null : c.property.name, root = c.object.type === 'Identifier' && !look(cur, c.object.name) ? c.object.name : null;
  if (root === 'Math') { A.forEach((a) => { const t = infer(a); hintNum(a.type === 'SpreadElement' ? find(t).of || t : t); }); return num(); } if (root === 'Array') { if (name === 'from') { infer(A[0]); const f = A[1] && find(infer(A[1], T('fun', { args: [any(), num()], ret: any() }))); return (n.keep ||= T('list', { of: f ? f.ret : any() })); } A.forEach((a) => infer(a)); return bool(); }
  if (root === 'Object') { const ts = A.map((a) => infer(a)), t = find(ts[0]); if (name === 'keys') { if (t.k === 'rec') { t.dyn = true; } return T('list', { of: text() }); } if (name === 'values') return T('list', { of: t.k === 'map' ? t.of : t.k === 'rec' ? [...t.fields.values()][0] || any() : any() }); if (name === 'entries') { return T('list', { of: T('rec', { tuple: true, entry: true, fields: new Map([['a0', text()], ['a1', t.k === 'map' ? t.of : t.k === 'rec' ? [...t.fields.values()][0] || any() : any()]]) }) }); } if (name === 'assign') { for (const s of ts.slice(1)) { const u = find(s); if (t.k === 'cls' && u.k === 'rec') for (const [k, x] of u.fields) { const h = field(t.c, k); if (h.f) flow(x, h.f.cell); } else if (!PRIM.has(u.k)) unify(s, ts[0]); } return ts[0]; } return null; }
  if (root) { A.forEach((a) => infer(a)); if (root === 'performance' || root === 'Date') return num(); if (root === 'JSON') return text(); return T('void'); }
  const ot = infer(c.object), o = find(ot);
  if (o.k === 'regex') { A.forEach((a) => infer(a)); if (A[0]) { const t = find(A[0].t); if (t.k === 'any' && !t.hint) t.hint = text(); } return name === 'test' ? bool() : T('match', { nil: true }); }
  if (o.k === 'list') {
    if (['map', 'filter', 'some', 'every', 'find', 'findIndex', 'forEach', 'flatMap', 'reduce', 'sort'].includes(name) && A.length) {
      const fw = name === 'sort' ? [o.of, o.of] : name === 'reduce' ? [A[1] ? infer(A[1]) : o.of, o.of, num()] : [o.of, num()], isF = A[0].type === 'Identifier' && A[0].name === 'Boolean', f = isF ? null : find(infer(A[0], T('fun', { args: fw, ret: name === 'forEach' ? T('void') : any() })));
      if (f?.k === 'fun') for (let i = 0; i < Math.min(fw.length, f.args.length); i++) flow(fw[i], f.args[i]); if (name === 'forEach') return T('void'); if (name === 'some' || name === 'every') return bool(); if (name === 'findIndex') return num(); if (name === 'find') return PRIM.has(find(o.of).k) ? T(find(o.of).k, { nil: true }) : Object.assign(T('any'), { ref: find(o.of) }) && find(o.of); if (name === 'reduce') return A[1] ? A[1].t : o.of; if (name === 'map') return (n.keep ||= T('list', { of: f ? f.ret : any() })); if (name === 'flatMap') return f ? f.ret : null; return ot; }
    if (name === 'entries') return T('list', { of: T('rec', { tuple: true, entry: true, fields: new Map([['a0', num()], ['a1', o.of]]) }) }); if (name === 'flat') return find(o.of).k === 'list' ? find(o.of) : ot;
    if (name === 'push' || name === 'unshift' || name === 'add') { A.forEach((a) => { const t = infer(a, o.of); if (a.type === 'SpreadElement') flow(find(t).of || t, o.of); else flow(t, o.of, `${file.js}:${n.loc.start.line}`); }); return T('void'); } A.forEach((a) => infer(a, name === 'includes' || name === 'indexOf' ? o.of : undefined)); if (name === 'fill') { flow(A[0].t, o.of); return ot; } if (LISTRET[name]) return LISTRET[name](); if (name === 'pop' || name === 'shift' || name === 'at') return o.of; if (name === 'slice' || name === 'reverse' || name === 'concat' || name === 'splice' || name === 'sort') { if (name === 'concat') A.forEach((a) => { if (find(a.t).k === 'list') unify(a.t, ot); }); return ot; } if (name === 'set') return T('void'); return null; }
  if (o.k === 'map') { A.forEach((a, i) => { const t = infer(a, i ? o.of : undefined); if (name === 'set' && i === 1) flow(t, o.of); }); return name === 'get' ? o.of : name === 'has' ? bool() : name === 'delete' ? T('void') : name === 'values' ? T('list', { of: o.of }) : T('void'); }
  if (o.k === 'text' || o.k === 'colour') { A.forEach((a) => infer(a)); if (['startsWith', 'endsWith', 'includes', 'test'].includes(name)) return bool(); if (['indexOf', 'charCodeAt', 'length'].includes(name)) return num(); if (name === 'split') return T('list', { of: text() }); if (name === 'match') return T('match', { nil: true }); return text(); }
  if (o.k === 'num' || o.k === 'int') { A.forEach((a) => infer(a)); return text(); }
  if (o.k === 'any') { A.forEach((a) => infer(a)); if (['padStart', 'toUpperCase', 'startsWith', 'split', 'replace', 'trim', 'toLowerCase'].includes(name) && !o.hint) o.hint = text(); if (name === 'toFixed') { if (!o.hint) o.hint = num(); return text(); } (o.shape ||= new Set()).add(name + '()'); return null; }
  if (c.computed) { infer(c.property); A.forEach((a) => infer(a)); return null; }
  const m = member(ot, name, c); if (o.k === 'cls') { const h = fieldOf(o.c, name); if (h?.f) { c.fld = h.f; h.f.uses++; } } if (!m) { A.forEach((a) => infer(a)); return null; } const f = find(m); c.t = m; if (f.k === 'fun') { callArgs(f, A, n); return f.ret; } A.forEach((a) => infer(a)); return null;
}
// ---- statements
function hoist(list) { for (const s of list) { const d = s.type === 'VariableDeclaration' ? s : null; if (d) for (const q of d.declarations) for (const id of patternNames(q.id)) if (!cur.names.has(id.name)) bind(cur, id.name, { kind: 'local', rpp: id.name, node: q, cell: hintOf(id.name, file, fnode?.fname || '') || any() }); if (s.type === 'FunctionDeclaration' && !cur.names.has(s.id.name)) bind(cur, s.id.name, { kind: 'local', rpp: s.id.name, node: s }); } }
function inferBlock(b) { const keep = cur; cur = b.scope ||= { names: new Map(), up: cur }; hoist(b.body); for (const s of b.body) inferStatement(s); cur = keep; }
function inferDecl(d) { for (const q of d.declarations) { if (q.id.type === 'Identifier') { const b = look(cur, q.id.name); if (q.init) { const t = infer(q.init, b.cell); if (b.intloop) { if (b.cell.k !== 'int') { b.cell = T('int'); changed = true; } } else if (PRIM.has(find(t).k) || find(t).k === 'any' || find(t).k === 'nul') flow(t, b.cell); else if (find(b.cell).k === 'any') { if (find(t).solid === undefined && find(t).nil === undefined) { /* same thing */ } b.cell.ref = find(t); changed = true; } else if (find(b.cell) !== find(t)) unify(t, b.cell, `${file.js}:${q.loc.start.line}`); } else b.cell.late = true; } else if (q.init) destructure(q.id, infer(q.init)); } }
function inferStatement(s) {
  if (!s) return; switch (s.type) {
    case 'BlockStatement': inferBlock(s); return; case 'ExpressionStatement': infer(s.expression); return; case 'VariableDeclaration': inferDecl(s); return; case 'EmptyStatement': case 'BreakStatement': case 'ContinueStatement': return;
    case 'FunctionDeclaration': { const b = look(cur, s.id.name); s.fname = s.id.name; if (!s.fcell) { declareFun(s, b.cell.k === 'any' ? Object.assign(b.cell, T('fun')) : b.cell, s.id.name); } inferFun(s); return; }
    case 'IfStatement': infer(s.test); inferStatement(s.consequent); inferStatement(s.alternate); return; case 'ReturnStatement': if (s.argument) { const t = infer(s.argument, fnode.fcell.ret); if (find(t).k !== 'void') flow(t, fnode.fcell.ret, `${file.js}:${s.loc.start.line}`); } return;
    case 'ForStatement': { const keep = cur; cur = s.scope ||= { names: new Map(), up: cur }; if (s.init?.type === 'VariableDeclaration') { hoist([s.init]); const l = simpleLoop(s); if (l) look(cur, l.name).intloop = l.int; inferDecl(s.init); } else if (s.init) infer(s.init); if (s.test) infer(s.test); if (s.update) infer(s.update); inferStatement(s.body); cur = keep; return; }
    case 'ForOfStatement': { const keep = cur; cur = s.scope ||= { names: new Map(), up: cur }; if (s.left.type === 'VariableDeclaration') hoist([s.left]); const t = find(infer(s.right)), of = t.k === 'list' ? t.of : t.k === 'map' ? T('rec', { tuple: true, entry: true, fields: new Map([['a0', text()], ['a1', t.of]]) }) : t.k === 'text' ? text() : any(); if (s.left.type === 'VariableDeclaration') destructure(s.left.declarations[0].id, of); inferStatement(s.body); cur = keep; return; }
    case 'ForInStatement': { const keep = cur; cur = s.scope ||= { names: new Map(), up: cur }; hoist([s.left]); const t = find(infer(s.right)); if (t.k === 'rec') { t.dyn = true; } flow(text(), look(cur, s.left.declarations[0].id.name).cell); inferStatement(s.body); cur = keep; return; }
    case 'WhileStatement': case 'DoWhileStatement': infer(s.test); inferStatement(s.body); return; case 'ThrowStatement': infer(s.argument); return; case 'LabeledStatement': inferStatement(s.body); return;
    case 'SwitchStatement': { infer(s.discriminant); const keep = cur; cur = s.scope ||= { names: new Map(), up: cur }; for (const c of s.cases) hoist(c.consequent); for (const c of s.cases) { if (c.test) infer(c.test, s.discriminant.t); c.consequent.forEach(inferStatement); } cur = keep; return; }
    case 'TryStatement': inferBlock(s.block); if (s.handler) { const keep = cur; cur = s.handler.scope ||= { names: new Map(), up: cur }; if (s.handler.param) for (const id of patternNames(s.handler.param)) if (!cur.names.has(id.name)) bind(cur, id.name, { kind: 'local', rpp: id.name, cell: T('js') }); inferBlock(s.handler.body); cur = keep; } if (s.finalizer) inferBlock(s.finalizer); return;
    case 'ClassDeclaration': return; default: warnings.push(`${file.js}:${s.loc.start.line}: ${s.type}`);
  }
}
// for (let i = a; i < b; i += c) that counts: the variable is changed nowhere else
function simpleLoop(s) {
  if (s.loop !== undefined) return s.loop; s.loop = null; const d = s.init?.declarations; if (!d || s.init.type !== 'VariableDeclaration' || d[0].id.type !== 'Identifier' || !d[0].init || d.length > 2) return null; const name = d[0].id.name, u = s.update, t = s.test; if (!u || !t || t.type !== 'BinaryExpression' || t.left.type !== 'Identifier' || t.left.name !== name || !/^[<>]=?$/.test(t.operator)) return null;
  let step; if (u.type === 'UpdateExpression' && u.argument.name === name) step = u.operator === '++' ? 1 : -1; else if (u.type === 'AssignmentExpression' && u.left.name === name && (u.operator === '+=' || u.operator === '-=')) step = u.right.type === 'Literal' ? (u.operator === '+=' ? 1 : -1) * u.right.value : u.right; else return null;
  let touched = false; walk(s.body, (n) => { if ((n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && n.left.name === name) || (n.type === 'UpdateExpression' && n.argument.name === name)) touched = true; }); if (touched || d.length > 1 && !(d[1].init)) return null;
  const whole = (e) => e.type === 'Literal' ? Number.isInteger(e.value) : e.type === 'UnaryExpression' && e.operator === '-' ? whole(e.argument) : e.type === 'MemberExpression' && !e.computed && e.property.name === 'length' ? true : e.type === 'BinaryExpression' && '+-*'.includes(e.operator) ? whole(e.left) && whole(e.right) : false;
  return (s.loop = { name, from: d[0].init, extra: d[1], op: t.operator, to: t.right, step, int: typeof step === 'number' && Number.isInteger(step) && whole(d[0].init) });
}
function walk(n, f) { if (!n || typeof n.type !== 'string') return; f(n); for (const k in n) { if (['t', 'loc', 'keep', 'fcell', 'scope', 'scope0', 'cls', 'file', 'b', 'fld', 'loop', 'res', 'member'].includes(k)) continue; const v = n[k]; if (Array.isArray(v)) v.forEach((x) => x && walk(x, f)); else if (v && typeof v.type === 'string') walk(v, f); } }

// ---- classes and globals once, then again and again until nothing changes
const skipped = (f, c, name) => { const s = f.classes?.[c]; return s?.skip?.includes(name) || s?.only && !s.only.includes(name); };
for (const f of files) {
  file = f; cur = f.scope; for (const b of f.scope.names.values()) { if (b.kind !== 'global' || f.skip?.includes(b.js)) continue; const h = f.hints?.[b.js]; if (h) b.cell = parseType(h); }
  for (const c of classes.values()) if (c.file === f) { cls = c; c.getters = new Map(); for (const m of c.node.body.body) { if (m.type === 'PropertyDefinition') { (m.static ? c.statics : c.fields).set(m.key.name, { name: m.key.name, cell: any(), init: m.value, order: 0 }); continue; } if (m.type !== 'MethodDefinition') continue; const n = m.value; n.fname = m.key.name; n.member = m; const ret = f.hints?.[`${c.name}.${m.key.name}()`]; n.skip = skipped(f, c.name, m.key.name); { const b = baseOf(c); if (n.skip && b && ATLAS.types[b.name].of[m.key.name]) continue; } declareFun(n, T('fun', ret ? { ret: parseType(ret) } : {}), `${m.key.name}`); if (m.kind === 'get') c.getters.set(m.key.name, n); else if (m.static) c.statics.set(m.key.name, n); else c.methods.set(m.key.name, n); } }
  cls = null;
}
for (const c of classes.values()) for (const [name, t] of Object.entries({ ...c.file.classes?.[c.name]?.fields, ...c.file.classes?.[c.name]?.own })) { const h = field(c, name); if (h.f) { h.f.cell = parseType(t); h.f.given = true; } }
const pass = () => {
  for (const f of files) { file = f; cur = f.scope; cls = null; for (let n of f.ast.body) { if (n.type === 'ExportNamedDeclaration') n = n.declaration || n; if (n.type === 'VariableDeclaration') { const d = n.declarations.filter((q) => !patternNames(q.id).some((id) => f.skip?.includes(id.name))); if (d.length) inferDecl({ declarations: d }); } else if (n.type === 'FunctionDeclaration' && !f.skip?.includes(n.id.name)) inferStatement(n); }
    for (const c of classes.values()) if (c.file === f) { cls = c; for (const x of c.fields.values()) if (x.init) flow(infer(x.init), x.cell); for (const x of c.statics.values()) if (x.init) flow(infer(x.init), x.cell); cls = null; for (const n of [...c.methods.values(), ...c.getters.values(), ...[...c.statics.values()].filter((x) => x.type)]) if (!n.skip) inferFun(n); // (a method that replaces its parent's has the same parameters)
      if (c.up) for (const [name, n] of c.methods) { if (name === 'constructor') continue; const h = fieldOf(c.up, name); if (h?.m) { for (let i = 0; i < Math.max(n.fcell.args.length, h.m.fcell.args.length); i++) if (n.fcell.args[i] && h.m.fcell.args[i]) unifyBoth(n.fcell.args[i], h.m.fcell.args[i]); unifyBoth(n.fcell.ret, h.m.fcell.ret); } } } }
};
const sameFields = () => { for (const c of classes.values()) if (c.up) for (const [name, x] of c.fields) { const h = fieldOf(c.up, name); if (h?.f && h.f !== x) { unifyBoth(x.cell, h.f.cell); h.f.written ||= x.written; h.f.given ||= x.given; c.fields.delete(name); changed = true; } } };
const unifyBoth = (a, b) => { const x = find(a), y = find(b); if (PRIM.has(x.k) || PRIM.has(y.k)) { flow(a, b); flow(b, a); } else if (x.k !== 'void' && y.k !== 'void') unify(a, b); };
const cells = () => { const out = []; const scopes = new Set(); const visit = (n) => walk(n, (q) => { if (q.t) out.push(q.t); for (const s of [q.scope, q.scope0]) if (s && !scopes.has(s)) { scopes.add(s); for (const b of s.names.values()) out.push(b.cell); } if (q.fcell) out.push(...q.fcell.args, q.fcell.ret); }); for (const f of files) visit(f.ast); for (const c of classes.values()) for (const x of c.fields.values()) out.push(x.cell); return out; };
let turns = 0, before = -1, same = 0; for (; turns < 60; turns++) { changed = false; warnings = []; pass(); sameFields(); if (changed) continue; let n = 0; for (const c of cells()) { const t = find(c); if (t.k === 'any' && t.hint) { const h = find(t.hint); if (h !== t && h.k !== 'any') { become(t, h); n++; } } } same = n === before ? same + 1 : 0; before = n; if (!n || same > 2) break; }
module.exports = { baseOf, T, find, isT, PRIM, classes, files, look, real, fieldOf, topmost, show, warnings: () => warnings, warn: (w) => warnings.push(w), ATLAS, family, ONLY, COLOUR, NAMED, memberOf, member, patternNames, simpleLoop, walk, turns, cells };
require('./emit.cjs');
