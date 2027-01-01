// The shaders of the game for Vulkan: turns the OpenGL texts (recorded ones of the browser and those of native/src) into SPIR-V.
//   node tools/native/spirv.mjs            translates every text in native/data/shaders/want/ and adds it to native/data/shaders/all.bin
//   node tools/native/spirv.mjs --blocks   the program that packs pictures (blocks.rpp) → native/data/shaders/blocks.bin
//   node tools/native/spirv.mjs --try <recorded.json>   only tries (made by _dbg/vk/texts.py)
// A wanted text is a file "<key>.txt": first line = number of attributes, then "place name" for each, then the length of the vertex
// text in characters, the vertex text and the pixel text. (Khronos' glslang as web assembly: npm package @webgpu/glslang 0.0.15.)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '../..');
const GLSLANG = path.join(ROOT, 'tools/native/glslang/glslang.js');

// ---- the preprocessor: only what is really compiled stays, so that the declarations can be read ----
const TOKEN = /[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[uUfFlL]*|0[xX][0-9a-fA-F]+[uU]?|\s+|[^\sA-Za-z_0-9]/g;
const tokens = (s) => s.match(TOKEN) ?? [];
export function plain(text, pixel = false) {
  if (!/^\s*#version/.test(text) && /\b(attribute|varying|gl_FragColor)\b/.test(text)) // the oldest dialect of the browsers
    text = '#version 300 es\n#define attribute in\n#define varying ' + (pixel ? 'in\n#define gl_FragColor pc_fragColor\nlayout(location = 0) out vec4 pc_fragColor;' : 'out') + '\n#define texture2D texture\n#define textureCube texture\n' + text;
  text = text.replace(/\r/g, '').replace(/\\\n/g, ' ').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, '') || ' ').replace(/\/\/[^\n]*/g, '');
  const es = /^\s*#version\s+300\s+es/.test(text);
  const macros = new Map([['__VERSION__', { body: es ? '300' : '460' }]]);
  if (es) { macros.set('GL_ES', { body: '1' }); macros.set('GL_FRAGMENT_PRECISION_HIGH', { body: '1' }); }
  const expand = (s, hidden = new Set()) => {
    if (![...macros.keys()].some((k) => s.includes(k))) return s;
    const t = tokens(s); let out = '';
    for (let i = 0; i < t.length; i++) {
      const m = !hidden.has(t[i]) && macros.get(t[i]);
      if (!m) { out += t[i]; continue; }
      const hide = new Set(hidden).add(t[i]);
      if (!m.args) { out += expand(m.body, hide); continue; }
      let j = i + 1; while (j < t.length && /^\s+$/.test(t[j])) j++;
      if (t[j] !== '(') { out += t[i]; continue; }
      const given = ['']; let deep = 1;
      for (j++; j < t.length && deep; j++) {
        if (t[j] === '(') deep++;
        if (t[j] === ')' && --deep === 0) break;
        if (t[j] === ',' && deep === 1) { given.push(''); continue; }
        given[given.length - 1] += t[j];
      }
      const by = new Map(m.args.map((a, k) => [a, expand((given[k] ?? '').trim(), hidden)]));
      out += expand(tokens(m.body).map((x) => by.has(x) ? by.get(x) : x).join(''), hide);
      i = j;
    }
    return out;
  };
  const truth = (s) => {
    s = s.replace(/\bdefined\s*\(\s*(\w+)\s*\)|\bdefined\s+(\w+)/g, (_, a, b) => macros.has(a ?? b) ? '1' : '0');
    s = expand(s).replace(/\b[A-Za-z_]\w*\b/g, '0').replace(/(\d)[uU]\b/g, '$1');
    if (!/^[\d\s.()+\-*/%<>=!&|^~]*$/.test(s)) throw new Error('#if ' + s);
    return !!Function(`return (${s})`)();
  };
  const stack = []; let live = true, out = '', part = '';
  const flush = () => { out += expand(part); part = ''; };
  for (const line of text.split('\n')) {
    const d = /^\s*#\s*(\w*)\s*(.*)$/.exec(line);
    if (!d) { if (live) part += line + '\n'; continue; }
    const [, what, rest] = d;
    if (live) flush();
    switch (what) {
      case 'if': case 'ifdef': case 'ifndef': {
        const on = live && (what === 'if' ? truth(rest) : macros.has(rest.trim().split(/\s/)[0]) === (what === 'ifdef'));
        stack.push({ outer: live, done: on }); live = on; break;
      }
      case 'elif': { const s = stack.at(-1); live = s.outer && !s.done && truth(rest); s.done ||= live; break; }
      case 'else': { const s = stack.at(-1); live = s.outer && !s.done; s.done = true; break; }
      case 'endif': live = stack.pop().outer; break;
      case 'define': if (live) {
        const m = /^(\w+)(\(([^)]*)\))?\s*(.*)$/.exec(rest);
        macros.set(m[1], { args: m[2] ? m[3].split(',').map((a) => a.trim()).filter(Boolean) : null, body: m[4].trim() });
      } break;
      case 'undef': if (live) macros.delete(rest.trim()); break;
      case 'error': if (live) throw new Error('#error ' + rest); break;
    }
  }
  flush();
  return out;
}

// ---- the declarations of a text ----
function statements(text) {
  const out = []; let at = 0, deep = 0, round = 0, open = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') round++;
    else if (c === ')') round--;
    else if (c === '{') { if (deep++ === 0) open = !/^\s*(struct|uniform|layout|buffer|const)\b|=\s*$/.test(text.slice(at, i)); }
    else if (c === '}') { if (--deep === 0 && open) { out.push(text.slice(at, i + 1)); at = i + 1; open = false; } }
    else if (c === ';' && !deep && !round) { out.push(text.slice(at, i + 1)); at = i + 1; }
  }
  if (text.slice(at).trim()) out.push(text.slice(at));
  return out;
}
const RESERVED = /\b(sample|patch|buffer|shared|precise|subroutine|resource|input|output|filter|common|partition|active|half|fixed|superp|noinline|template|this|goto|inline|external|interface|namespace|using|sizeof|cast|packed|class|union|enum|typedef|public|static|extern|asm|volatile|coherent|restrict|readonly|writeonly)\b/g;
const SAMPLER = /^[iu]?(sampler|image)/;
const BASIC = { float: [4, 4], int: [4, 4], uint: [4, 4], bool: [4, 4], vec2: [8, 8], ivec2: [8, 8], uvec2: [8, 8], bvec2: [8, 8], vec3: [12, 16], ivec3: [12, 16], uvec3: [12, 16], bvec3: [12, 16], vec4: [16, 16], ivec4: [16, 16], uvec4: [16, 16], bvec4: [16, 16], mat2: [32, 16], mat3: [48, 16], mat4: [64, 16] };
// the numbers OpenGL gives the types
export const GL = { float: 0x1406, vec2: 0x8B50, vec3: 0x8B51, vec4: 0x8B52, int: 0x1404, ivec2: 0x8B53, ivec3: 0x8B54, ivec4: 0x8B55, uint: 0x1405, uvec2: 0x8DC6, uvec3: 0x8DC7, uvec4: 0x8DC8, bool: 0x8B56, bvec2: 0x8B57, bvec3: 0x8B58, bvec4: 0x8B59, mat2: 0x8B5A, mat3: 0x8B5B, mat4: 0x8B5C, sampler2D: 0x8B5E, sampler3D: 0x8B5F, samplerCube: 0x8B60, sampler2DShadow: 0x8B62, sampler2DArray: 0x8DC1, sampler2DArrayShadow: 0x8DC4, samplerCubeShadow: 0x8DC5, isampler2D: 0x8DCA, isampler3D: 0x8DCB, isamplerCube: 0x8DCC, isampler2DArray: 0x8DCF, usampler2D: 0x8DD2, usampler3D: 0x8DD3, usamplerCube: 0x8DD4, usampler2DArray: 0x8DD7 };
const up = (n, a) => Math.ceil(n / a) * a;

function read(text) {
  const all = statements(text.replace(/\b(highp|mediump|lowp)\b/g, '').replace(RESERVED, '$1_'));
  const u = [], ins = [], outs = [], structs = new Map(), rest = [], consts = new Map();
  const names = (s) => s.split(',').map((x) => { const m = /^\s*(\w+)\s*(?:\[\s*([^\]]*?)\s*\])?\s*$/.exec(x); if (!m) throw new Error('declaration ' + s); return { name: m[1], many: m[2] === undefined ? 0 : m[2] }; });
  const number = (s) => { if (!s) return 0; const t = String(s).replace(/\b[A-Za-z_]\w*\b/g, (k) => consts.has(k) ? consts.get(k) : 'NaN'); const v = Function(`return (${t})`)(); if (!(v > 0)) throw new Error('size ' + s); return Math.trunc(v); };
  for (const one of all) {
    const s = one.trim(); let m;
    if (!s || s === ';' || /^precision\b/.test(s)) continue;
    if ((m = /^const\s+int\s+(\w+)\s*=\s*([^;,]+);$/.exec(s))) { try { consts.set(m[1], number(m[2])); } catch { /* not a plain number */ } rest.push(one); continue; }
    if ((m = /^struct\s+(\w+)\s*\{([\s\S]*)\}\s*;$/.exec(s))) {
      structs.set(m[1], m[2].split(';').map((x) => x.trim()).filter(Boolean).flatMap((x) => { const q = /^(\w+)\s+([\s\S]+)$/.exec(x); return names(q[2]).map((n) => ({ type: q[1], name: n.name, many: number(n.many) })); }));
      rest.push({ struct: m[1], text: one }); continue;
    }
    if ((m = /^(?:layout\s*\(([^)]*)\)\s*)?uniform\s+(\w+)\s+([^{]+);$/.exec(s))) { const of = (w) => { const q = new RegExp(w + '\\s*=\\s*(\\d+)').exec(m[1] ?? ''); return q ? +q[1] : -1; }; for (const n of names(m[3])) u.push({ type: m[2], name: n.name, many: number(n.many), place: of('location'), unit: of('binding') }); continue; }
    if (/^(?:layout\s*\([^)]*\)\s*)?uniform\b/.test(s)) throw new Error('uniform block');
    if ((m = /^((?:(?:layout\s*\([^)]*\)|flat|smooth|noperspective|centroid|invariant)\s*)*)\b(in|out)\s+(\w+)\s+([^;(]+);$/.exec(s))) {
      const place = /location\s*=\s*(\d+)/.exec(m[1]);
      for (const n of names(m[4])) (m[2] === 'in' ? ins : outs).push({ how: m[1].replace(/layout\s*\([^)]*\)/, '').replace(/\s+/g, ' ').trim(), type: m[3], name: n.name, many: number(n.many), place: place ? +place[1] : -1 });
      continue;
    }
    rest.push(one);
  }
  const code = rest.map((r) => typeof r === 'string' ? r : '').join('');
  const words = new Set(code.match(/[A-Za-z_]\w*/g) ?? []);
  return { u, ins, outs, structs, rest, uses: (n) => words.has(n) };
}

// Where the values lie in the block both shaders share (std140), and the names OpenGL would tell.
function measure(type, many, structs) {
  let size, align;
  if (BASIC[type]) [size, align] = BASIC[type];
  else {
    const s = structs.get(type); if (!s) throw new Error('type ' + type);
    let at = 0; align = 16;
    for (const f of s) { const m = measure(f.type, f.many, structs); at = up(at, m.align) + m.size; align = Math.max(align, m.align); }
    size = up(at, 16);
  }
  if (!many) return { size, align, stride: 0 };
  const stride = up(size, 16);
  return { size: stride * many, align: 16, stride };
}
function leaves(type, many, name, at, structs, out) {
  const m = measure(type, many, structs);
  if (BASIC[type]) { out.push({ name: many ? name + '[0]' : name, type: GL[type], count: many || 1, at, stride: m.stride || up(m.size, 16) }); return; }
  for (let i = 0; i < (many || 1); i++) {
    let here = at + i * m.stride; const start = here;
    let off = 0;
    for (const f of structs.get(type)) { const q = measure(f.type, f.many, structs); off = up(off, q.align); leaves(f.type, f.many, `${name}${many ? `[${i}]` : ''}.${f.name}`, start + off, structs, out); off += q.size; }
  }
}
const LOCATIONS = { mat2: 2, mat3: 3, mat4: 4 };

// Both texts of a program → texts for Vulkan and what the game has to know about them. at = [[place, name], …] of the attributes.
export function convert(vertex, pixel, at) {
  const v = read(plain(vertex)), p = read(plain(pixel, true));
  const structs = new Map([...v.structs, ...p.structs]);
  const values = [], samplers = [];
  for (const [side, x] of [[v, 'v'], [p, 'p']]) for (const u of side.u) {
    if (!side.uses(u.name)) continue;
    const list = SAMPLER.test(u.type) ? samplers : values;
    let e = list.find((q) => q.name === u.name);
    if (!e) list.push(e = { ...u, v: false, p: false });
    else if (e.type !== u.type || e.many !== u.many) throw new Error(`${u.name}: ${e.type}[${e.many}] and ${u.type}[${u.many}]`);
    e[x] = true;
  }
  let size = 0; const list = [];
  for (const u of values) { const m = measure(u.type, u.many, structs); u.at = up(size, m.align); size = u.at + m.size; const from = list.length; leaves(u.type, u.many, u.name, u.at, structs, list); for (let i = from; i < list.length; i++) list[i].place = i === from ? u.place : -1; }
  size = up(size, 16);
  let bind = 1;
  for (const s of samplers) { s.bind = bind++; if (!GL[s.type]) throw new Error('sampler ' + s.type); }
  // attributes
  const taken = new Set(), ins = [];
  const known = new Map(at.map(([place, name]) => [name, place]));
  for (const a of v.ins) if (v.uses(a.name)) ins.push(a);
  for (const a of ins) if (known.has(a.name) || a.place >= 0) { a.place = known.has(a.name) ? known.get(a.name) : a.place; for (let k = 0; k < (LOCATIONS[a.type] ?? 1); k++) taken.add(a.place + k); }
  for (const a of ins) if (a.place < 0) { const n = LOCATIONS[a.type] ?? 1; let k = 0; while ([...Array(n).keys()].some((q) => taken.has(k + q))) k++; a.place = k; for (let q = 0; q < n; q++) taken.add(k + q); }
  // what goes from the points to the pixels
  let place = 0; const between = new Map();
  for (const o of v.outs) {
    const i = p.ins.find((q) => q.name === o.name && p.uses(q.name));
    if (!i) continue;
    if (i.type !== o.type || i.many !== o.many) throw new Error(`${o.name}: ${o.type}[${o.many}] and ${i.type}[${i.many}]`);
    between.set(o.name, { place, how: i.how }); place += (LOCATIONS[o.type] ?? 1) * (o.many || 1);
  }
  for (const i of p.ins) if (p.uses(i.name) && !between.has(i.name)) throw new Error('nobody writes ' + i.name);
  if (place > 31) throw new Error(place + ' places between the shaders');
  const many = (x) => x.many ? `[${x.many}]` : '';
  const head = (side, key) => {
    let s = '#version 460\n';
    const need = [...new Set([...side.structs.keys()])];
    const known_ = new Set(need);
    // (structures only the other shader has are needed for the block as well)
    for (const u of values) if (structs.has(u.type) && !known_.has(u.type)) { known_.add(u.type); need.push(u.type); }
    const put = new Set();
    const define = (n) => { if (put.has(n)) return; put.add(n); for (const f of structs.get(n)) if (structs.has(f.type)) define(f.type); s += `struct ${n} { ${structs.get(n).map((f) => `${f.type} ${f.name}${many(f)};`).join(' ')} };\n`; };
    need.forEach(define);
    if (values.length) s += `layout(std140, binding = 0) uniform Values {\n${values.map((u, i) => `  ${u.type} ${u[key] ? u.name : `other${i}_`}${many(u)};\n`).join('')}};\n`;
    for (const u of samplers) if (u[key]) s += `layout(binding = ${u.bind}) uniform ${u.type} ${u.name}${many(u)};\n`;
    return s;
  };
  const body = (side) => side.rest.map((r) => typeof r === 'string' ? r : '').join('').replace(/\bgl_VertexID\b/g, 'gl_VertexIndex').replace(/\bgl_InstanceID\b/g, 'gl_InstanceIndex').replace(/\bgl_PointCoord\b/g, 'vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)');
  let vs = head(v, 'v'), ps = head(p, 'p');
  for (const a of ins) vs += `layout(location = ${a.place}) in ${a.type} ${a.name};\n`;
  for (const o of v.outs) { const b = between.get(o.name); vs += b ? `layout(location = ${b.place}) ${b.how.replace('invariant', '')} out ${o.type} ${o.name}${many(o)};\n` : `${o.type} ${o.name}${many(o)};\n`; }
  for (const i of p.ins) { const b = between.get(i.name); if (b) ps += `layout(location = ${b.place}) ${i.how} in ${i.type} ${i.name}${many(i)};\n`; }
  let next = 0;
  for (const o of p.outs) ps += `layout(location = ${o.place >= 0 ? o.place : next++}) out ${o.type} ${o.name}${many(o)};\n`;
  return { vs: vs + body(v), ps: ps + body(p), size, values: list, samplers, attributes: ins.map((a) => ({ place: a.place, name: a.name, type: GL[a.type] })) };
}

// without names and lines: a third smaller, the driver does not need them
function bare(w) {
  const out = new Uint32Array(w.length); out.set(w.subarray(0, 5)); let n = 5;
  for (let i = 5; i < w.length;) { const c = w[i] & 65535, l = w[i] >>> 16; if (!l) throw new Error('broken'); if (!((c >= 2 && c <= 8) || c === 317 || c === 330)) { out.set(w.subarray(i, i + l), n); n += l; } i += l; }
  return out.slice(0, n);
}
let glslang = null;
export function spirv(text, stage) {
  glslang ??= createRequire(import.meta.url)(GLSLANG)();
  const log = []; const was = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = (...a) => log.push(a.join(' '));
  try { return bare(glslang.compileGLSL(text, stage, false, '1.3')); } catch (e) { throw new Error(stage + ': ' + (log.join('\n') || e.message)); } finally { [console.log, console.warn, console.error] = was; }
}

// ---- the file the game reads ----
export function pack(entries) {
  const parts = []; let n = 0;
  const int = (...a) => { parts.push(Buffer.from(new Uint32Array(a).buffer)); n += a.length * 4; };
  const text = (s) => { const b = Buffer.from(s, 'utf8'); const l = Buffer.alloc(up(b.length + 1, 4)); b.copy(l); int(b.length); parts.push(l); n += l.length; };
  const words = (w) => { parts.push(Buffer.from(w.buffer, w.byteOffset, w.byteLength)); n += w.byteLength; };
  int(0x32565053, entries.length);
  for (const e of entries) {
    const from = parts.length; const start = n; int(0);
    text(e.key); int(e.size, e.values.length, e.samplers.length, e.attributes.length, e.v.length, e.p.length);
    for (const u of e.values) { int(u.type, u.count, u.at, u.stride, u.place); text(u.name); }
    for (const s of e.samplers) { int(GL[s.type] ?? s.type, s.many || 1, s.bind, s.place, s.unit); text(s.many ? s.name + '[0]' : s.name); }
    for (const a of e.attributes) { int(a.place, a.type); text(a.name); }
    words(e.v); words(e.p);
    parts[from] = Buffer.from(new Uint32Array([(n - start) / 4 - 1]).buffer);
  }
  return Buffer.concat(parts);
}
export function unpack(b) {
  const w = new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); let i = 2; const out = [];
  const text = () => { const l = w[i++]; const s = Buffer.from(w.buffer, i * 4, l).toString('utf8'); i += up(l + 1, 4) / 4; return s; };
  for (let k = 0; k < w[1]; k++) {
    i++; const e = { key: text() }; const [size, nv, ns, na, lv, lp] = w.slice(i, i += 6); e.size = size;
    e.values = Array.from({ length: nv }, () => { const [type, count, at, stride, place] = w.slice(i, i += 5); return { type, count, at, stride, place: place | 0, name: text() }; });
    e.samplers = Array.from({ length: ns }, () => { const [type, count, bind, place, unit] = w.slice(i, i += 5); const name = text(); return { type, many: name.endsWith('[0]') ? count : 0, bind, place: place | 0, unit: unit | 0, name: name.replace(/\[0\]$/, '') }; });
    e.attributes = Array.from({ length: na }, () => { const [place, type] = w.slice(i, i += 2); return { place, type, name: text() }; });
    e.v = w.slice(i, i += lv); e.p = w.slice(i, i += lp); out.push(e);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const arg = process.argv.slice(2);
  if (arg[0] === '--try') {
    const list = JSON.parse(fs.readFileSync(arg[1], 'utf8')).slice(+(arg[2] ?? 0), +(arg[3] ?? 1e9)); let bad = 0, bytes = 0; const seen = new Map(), t = Date.now();
    for (const e of list) try {
      const c = convert(e.vs, e.fs, e.at); e.c = c; const a = spirv(c.vs, 'vertex'), b = spirv(c.ps, 'fragment'); bytes += a.byteLength + b.byteLength;
    } catch (x) { bad++; const m = String(x.message).split('\n').slice(0, 3).join(' | ').slice(0, 300); if (!seen.has(m)) seen.set(m, []); seen.get(m).push(e.where[0]); if (bad === 1 && e.c) { fs.writeFileSync(path.join(ROOT, '_dbg/vk/bad.vert'), e.c.vs); fs.writeFileSync(path.join(ROOT, '_dbg/vk/bad.frag'), e.c.ps); } }
    console.log(`${list.length} programs, ${bad} refused, ${(bytes / 1048576).toFixed(1)} MB, ${((Date.now() - t) / 1000).toFixed(1)} s`);
    for (const [m, w] of [...seen].sort((a, b) => b[1].length - a[1].length).slice(0, 25)) console.log(w.length, w.slice(0, 3).join(' '), m);
  } else if (arg[0] === '--blocks') { // the program that packs pictures (native/src/blocks.rpp)
    const s = fs.readFileSync(path.join(ROOT, 'native/src/blocks.rpp'), 'utf8'), a = s.indexOf('String[] text = {'), b = s.indexOf('\n    };', a);
    const text = s.slice(a, b).split('\n').slice(1).map((l) => /^\s*("(?:[^"\\]|\\.)*"),?\s*$/.exec(l)).filter(Boolean).map((m) => JSON.parse(m[1])).join('\n')
      .replace('layout(location = 0) uniform ivec4 size;', 'layout(push_constant) uniform Size { ivec4 size; };').replace('layout(std430, binding = 0) buffer', 'layout(std430, binding = 1) buffer');
    const w = spirv(text, 'compute'); fs.mkdirSync(path.join(ROOT, 'native/data/shaders'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'native/data/shaders/blocks.bin'), Buffer.from(w.buffer, w.byteOffset, w.byteLength)); console.log(`blocks: ${w.byteLength} bytes`);
  } else {
    const dir = path.join(ROOT, 'native/data/shaders'), want = path.join(dir, 'want'), to = path.join(dir, 'all.bin');
    const all = new Map((fs.existsSync(to) ? unpack(fs.readFileSync(to)) : []).map((e) => [e.key, e]));
    const files = fs.existsSync(want) ? fs.readdirSync(want).filter((f) => f.endsWith('.txt')) : []; let bad = 0; const done = [];
    for (const f of files) {
      const key = f.slice(0, -4); if (all.has(key) && !arg.includes('--anew')) { fs.unlinkSync(path.join(want, f)); continue; }
      const t = fs.readFileSync(path.join(want, f), 'utf8'); let i = 0; const line = () => { const j = t.indexOf('\n', i); const s = t.slice(i, j); i = j + 1; return s; };
      const at = Array.from({ length: +line() }, () => { const [a, b] = line().split(' '); return [+a, b]; }); const n = +line();
      try { const bytes = Buffer.from(t.slice(i), 'utf8'); const c = convert(bytes.subarray(0, n).toString('utf8'), bytes.subarray(n).toString('utf8'), at); all.set(key, { key, ...c, v: spirv(c.vs, 'vertex'), p: spirv(c.ps, 'fragment') }); done.push(f); } catch (e) { bad++; console.log(f, String(e.message).slice(0, 600)); }
    }
    fs.mkdirSync(dir, { recursive: true });
    // (a game that is just starting has the file open: then once more; the wanted texts are only taken away when it is written)
    for (let i = 0; ; i++) try { fs.writeFileSync(to, pack([...all.values()])); break; } catch (e) { if (i > 60) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); }
    for (const f of done) fs.rmSync(path.join(want, f), { force: true });
    console.log(`${done.length} new, ${bad} refused, ${all.size} programs, ${(fs.statSync(to).size / 1048576).toFixed(1)} MB`);
  }
}
