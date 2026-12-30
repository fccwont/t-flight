// checks.mjs: makes the rpp source of the check lists out of _dbg/civ/checks/lists.json (written by checklists.mjs from sim/ui/checklist*.js).
//   node --expose-internals tools/native/port/checks.mjs
// Conditions and hints become the cases of two big switches, not function values: the rpp compiler gets slow with many of them.
import fs from 'node:fs'; import { createRequire } from 'node:module'; const require = createRequire(import.meta.url), acorn = require('internal/deps/acorn/acorn/dist/acorn');
const R = JSON.parse(fs.readFileSync('_dbg/civ/checks/lists.json', 'utf8')), S = 'native/src/', notes = [];
// ---- what the classes of the decks hold ----
const classes = new Map(), TYPE = String.raw`(?:[A-Za-z_][\w.]*(?:<[^>]*>)?(?:\[\])*)`;
for (const f of ['a320deck', 'a380deck', 'b744deck', 'b779deck', 'b737cockpit', 'b737fgcockpit', 'b779cockpit', 'b744cockpit', 'a380cockpit', 'a320cockpit', 'concordepit', 'an225pit', 'cockpit']) {
  let at = null; for (const line of fs.readFileSync(S + f + '.rpp', 'utf8').split('\n')) {
    let m = /^(?:priv |abstract )*class (\w+)(?:<\w+>)?(?: extends ([\w.]+))?/.exec(line); if (m) { at = { file: f, name: m[1], up: m[2], of: {} }; classes.set(f + '.' + m[1], at); const one = /\{(.*)\}/.exec(line); if (one) scan(one[1], at); continue; }
    if (/^\}/.test(line)) at = null; else if (at && /^    \S/.test(line)) scan(line, at);
  }
}
function scan(line, at) {
  const s = line.replace(/\/\/.*/, '').trim(), m = new RegExp(`^(?:priv |final )*(${TYPE}) (\\w+)\\((.*)\\) \\{`).exec(s); if (m && !/^(return|new|else|if|for|while|fun)$/.test(m[1])) { if (!(m[2] in at.of)) at.of[m[2]] = { fun: m[1] }; return; }
  let d = 0, k = 0; const parts = []; for (let i = 0; i < s.length; i++) { if ('({['.includes(s[i])) d++; else if (')}]'.includes(s[i])) d--; else if (s[i] === ';' && !d) { parts.push(s.slice(k, i).trim()); k = i + 1; } }
  for (const p of parts) { const q = new RegExp(`^(?:priv |final )*(${TYPE}) (\\w+)(?: = .*)?$`).exec(p); if (q && !/^(return|new|pack|cont|break)$/.test(q[1])) at.of[q[2]] = { t: q[1] }; }
}
const typeOf = (t, file) => { t = t.trim(); if (t.endsWith('[]')) return { k: 'list', of: typeOf(t.slice(0, -2), file) }; let m = /^Map<String, *(.*)>$/.exec(t); if (m) return { k: 'map', of: typeOf(m[1], file) }; if (t === 'double') return { k: 'num' }; if (t === 'int') return { k: 'int' }; if (t === 'bool') return { k: 'bool' }; if (t === 'String') return { k: 'text' };
  const c = classes.get(t.includes('.') ? t : file + '.' + t); return c ? { k: 'cls', c } : { k: 'any', name: t }; };
const memberOf = (c, name) => { for (let k = c; k; k = k.up ? classes.get(k.up.includes('.') ? k.up : k.file + '.' + k.up) : null) for (const n of [name, name.replace(/^_/, ''), name + '0', name.toLowerCase()]) if (k.of[n]) return { ...k.of[n], n, file: k.file }; return null; };
// ---- names of the readings ----
const num = { k: 'num' }, int = { k: 'int' }, bool = { k: 'bool' }, text = { k: 'text' }, list = (of) => ({ k: 'list', of });
const READ = { ias: ['r.ias', num], altitude: ['r.altitude', num], fieldElevFt: ['r.fieldfeet', num], vsi: ['r.vsi', num], agl: ['r.agl', num], gs: ['r.gs', num], mach: ['r.mach', num], rpm: ['r.rpm', num], heading: ['r.heading', num], compass: ['r.compass', num], trueHeading: ['r.trueheading', num], truePitch: ['r.truepitch', num], turnRate: ['r.turnrate', num], gload: ['r.gload', num],
  engineRunning: ['r.running', bool], powered: ['r.powered', bool], suction: ['r.suction', num], oat: ['r.oat', num], map: ['r.map', num], pctPower: ['r.percent', num], fuelFlow: ['r.fuelflow', num], fuelLeft: ['r.fuelleft', num], fuelRight: ['r.fuelright', num], fuelTotalGal: ['r.gallons', num], caps: ['r.caps', bool], gMax: ['r.gmax', num], gMin: ['r.gmin', num], n1: ['r.n1', list(num)], n2: ['r.n2', list(num)], itt: ['r.itt', list(num)],
  genOnline: ['r.genonline', list(bool)], reheat: ['r.ab', list(num)], reverse: ['max(r.rev[0], r.rev[1])', num], torqueEach: ['r.torque', list(num)], rpmEach: ['r.np', list(num)], oilPressEach: ['r.oilpress', list(num)], feather: ['r.feather', list(num)], cabinAlt: ['r.cabinfeet', num], cabinDiff: ['r.cabindiff', num], tot: ['r.itt[0]', num], torque: ['r.torque[0]', num], ng: ['r.ng', num], np: ['r.np[0]', num],
  fuelFrontL: ['litres(0)', num], fuelRearL: ['litres(1)', num], fuelAcroL: ['litres(0)', num], fuelWingL: ['litres(1)', num], spinning: ['spinning()', bool], oilPress: ['r.oilpressure', num] };
const NUMBERS = new Set('engine.throttle engine.reverse engine.mixture engine.prop engine.magnetos strobeSel fuel.selector'.split(' '));
const FIELDS = { 'engine.throttle': 'st.throttle', 'engine.reverse': 'st.reverse', 'electrical.battery': 'st.battery', 'electrical.avionics': 'st.avionics', 'electrical.gen1': 'st.gen1', 'electrical.gen2': 'st.gen2', 'lights.beacon': 'st.beacon', 'lights.landing': 'st.landing', 'lights.taxi': 'st.taxi', 'lights.nav': 'st.nav', 'lights.strobe': 'st.strobe', 'fuel.crossfeed': 'st.crossfeed', 'engine1.fuel': 'st.fuel[0]', 'engine2.fuel': 'st.fuel[1]', pitotHeat: 'st.pitotheat' };
const CONCORDE = { pumps: ['D.pumps', list(bool)], lpValve: ['D.lp', list(bool)], eng: ['D.eng', { k: 'list', of: { k: 'cls', c: classes.get('concordepit.Olympus') } }], csd: ['D.csd', list(bool)], cg: ['D.cg', num], transferring: ['D.transferring', text] };
const AFCS = { fd: ['D.fd', list(bool)], at: ['D.thrust', list(bool)], speed: ['D.speed', text], vertical: ['D.vertical', text] };
const HELP = { // helpers of the browser game: name -> (arguments) => expression
  sw: (a) => ({ c: `sw(${bo(a[0])}${a[1] ? ', ' + bo(a[1]) : ''})`, t: text }), pct: (a) => ({ c: `mx.round(${nu(a[0])} * 100)`, t: int, whole: true }), N: (a) => ({ c: `mx.round(${nu(a[0])})`, t: int, whole: true }), K: (a) => ({ c: `mx.round(${nu(a[0])} * 1.852)`, t: int, whole: true }), KMHc: (a) => ({ c: `mx.round(${nu(a[0])} * 1.852)`, t: int, whole: true }), wrap: (a) => ({ c: `turned(${nu(a[0])})`, t: num }), deg3: (a) => ({ c: `three(${nu(a[0])})`, t: text }),
  gearHandle: () => ({ c: 'handle()', t: text }), gearGreen: () => ({ c: 'green()', t: bool }), green: () => ({ c: 'green()', t: bool }), down: () => ({ c: 'st.geardown', t: bool }), gearDown: () => ({ c: 'st.geardown && green()', t: bool }), engRun: (a) => ({ c: `r.running && r.engineon[${ix(a[1])}]`, t: bool }), jn: (a) => ({ c: `r.${lit(a[1])}[${ix(a[2])}]`, t: num }), flapDeg: () => ({ c: 'mx.round(f.flaps * 40)', t: int, whole: true }), sbOut: () => ({ c: 'f.speedbrake > 0.05', t: bool }),
  a32: () => DECK, a3: () => DECK, b4: () => DECK, b7: () => DECK, cd: () => DECK, b7flapName: () => ({ c: 'flapname()', t: text }), a3flap: () => ({ c: 'flapname()', t: text }), b7tips: () => ({ c: 'who.outside.tip', t: num }), noseIdx: () => ({ c: 'notch()', t: int }), e6: (a) => ({ c: `D.six[${ix(a[1])}]`, t: { k: 'cls', c: classes.get('an225pit.Engine') } }),
  run: (a) => ({ c: `runs(${a[1] ? ix(a[1]) : '0'})`, t: bool }), ng: (a) => ({ c: `core(${a[1] ? ix(a[1]) : '0'})`, t: num }), n2: () => ({ c: 'mx.round(r.n2[0])', t: int, whole: true }), kt: () => ({ c: 'mx.round(r.ias)', t: int, whole: true }), fl: () => ({ c: 'flapname()', t: text }), mags: (a) => ({ c: `mags(${ix(a[1])})`, t: bool }), mag: () => ({ c: 'magnetos()', t: text }), pc: (a) => ({ c: `both("${lit(a[1])}")`, t: text }), both: (a) => ({ c: `{side(1, "${lit(a[1])}"), side(2, "${lit(a[1])}")}`, t: list(num), pair: [`side(1, "${lit(a[1])}")`, `side(2, "${lit(a[1])}")`] }) };
let DECK = null, held = {}, extra = [], id = '', made = 0, vars = {};
const q = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\{/g, '\\{').replace(/\n/g, '\\n') + '"', lit = (e) => e.v;
const nu = (e) => (e.t.k === 'bool' ? `(${e.c} ? 1.0 : 0.0)` : e.t.k === 'null' ? '0' : e.c), ix = (e) => (e.v !== undefined ? String(e.v) : e.t.k === 'int' && !e.whole ? e.c : `(int) ${e.c}`);
const bo = (e) => { switch (e.t.k) { case 'bool': return e.c; case 'num': case 'int': return `${wrapped(e)} != 0`; case 'text': return `${wrapped(e)} != ""`; case 'null': return 'false'; case 'list': return 'true'; default: return `${e.c} != null`; } };
const te = (e) => { switch (e.t.k) { case 'text': return e.c; case 'int': case 'num': return e.v !== undefined ? q(e.v) : e.whole || e.t.k === 'int' && !e.whole && false ? `say.whole(${e.c})` : e.t.k === 'int' ? `"" + ${wrapped(e)}` : `say.num(${e.c})`; case 'bool': return `(${e.c} ? "true" : "false")`; default: throw Error('no text: ' + e.c); } };
const wrapped = (e) => (/^[\w.]+(\[[^\]]*\]|\([^()]*\))*$/.test(e.c) || e.v !== undefined ? e.c : `(${e.c})`);
const low = (c, ops) => { let d = 0; for (let i = 0; i < c.length; i++) { const x = c[i]; if (x === '"') { i++; while (c[i] !== '"') i += c[i] === '\\' ? 2 : 1; continue; } if ('([{'.includes(x)) d++; else if (')]}'.includes(x)) d--; else if (!d && ops.some((o) => c.startsWith(o, i))) return true; } return false; };
const tight = (c, ops) => (low(c, ops) ? `(${c})` : c);
const parse = (src) => { const n = acorn.parseExpressionAt(src, 0, { ecmaVersion: 'latest' }); return n; };
function call(n, args) { // the body of a function with these parameters
  const keep = vars; vars = { ...vars }; n.params.forEach((p, i) => { if (p.type === 'Identifier' && args[i]) vars[p.name] = args[i]; }); const r = n.body.type === 'BlockStatement' ? ex(n.body.body.at(-1).argument) : ex(n.body); vars = keep; return r;
}
function loop(kind, L, n, more) { // every, some, filter(..).length, map(..).join: a method of its own
  const name = `q${++made}`, each = (el, i) => (n === null || n.type === 'Identifier' && n.name === 'Boolean' ? el : n.type === 'Identifier' ? HELP[n.name]([el]) : call(n, [el, i]));
  if (L.items) { const l = L.items.map((e, i) => each(e, { c: String(i), v: i, t: int })); if (kind === 'every' || kind === 'some') return { c: l.map((e) => tight(bo(e), kind === 'every' ? ['||', '?'] : ['?'])).join(kind === 'every' ? ' && ' : ' || '), t: bool }; if (kind === 'count') return { c: `(${l.map((e) => `(${bo(e)} ? 1 : 0)`).join(' + ')})`, t: int }; if (kind === 'join') return { c: l.map(te).join(` + ${q(more)} + `), t: text }; }
  let head = '', el = null, tail = '', pad = '        ';
  if (L.t.k === 'map') { head = `${pad}for (k : ${L.c}) {\n${pad}    var x = ${L.c}[k];\n`; el = { c: 'x', t: L.t.of }; tail = `${pad}}\n`; }
  else if (L.flat) { head = `${pad}for (l : ${L.c}) for (x : l) {\n`; el = { c: 'x', t: L.t.of }; tail = `${pad}}\n`; }
  else if (kind === 'join') { head = `${pad}for (i : 0..${L.c}.length - 1) {\n${pad}    var x = ${L.c}[i];\n`; el = { c: 'x', t: L.t.of }; tail = `${pad}}\n`; }
  else { head = `${pad}for (x : ${L.c}) {\n`; el = { c: 'x', t: L.t.of }; tail = `${pad}}\n`; }
  const e = each(el, { c: 'i', t: int }), P = pad + '    ';
  if (kind === 'every') extra.push(`    priv bool ${name}() {\n${head}${P}if (!(${bo(e)})) return false;\n${tail}        return true;\n    }`);
  if (kind === 'some') extra.push(`    priv bool ${name}() {\n${head}${P}if (${bo(e)}) return true;\n${tail}        return false;\n    }`);
  if (kind === 'count') extra.push(`    priv int ${name}() {\n        int n = 0;\n${head}${P}if (${bo(e)}) n++;\n${tail}        return n;\n    }`);
  if (kind === 'join') extra.push(`    priv String ${name}() {\n        String[] all = {};\n${head}${P}all.add(${te(e)});\n${tail}        return all.join(${q(more)});\n    }`);
  return { c: name + '()', t: kind === 'join' ? text : kind === 'count' ? int : bool };
}
const path = (e, p) => { // a switch by its path
  if (p === 'xpdr.mode') return { c: 'switches.MODES[st.mode]', t: text, words: ['st.mode', { OFF: 'switches.OFF', SBY: 'switches.STANDBY', ON: 'switches.ON', ALT: 'switches.ALT' }] }; if (p === 'gear.handle') return { c: 'handle()', t: text, words: ['st.geardown', { DOWN: true, UP: false }] }; if (p === 'fuel.selector') return { c: 'tank()', t: text }; if (p === 'altimeter.baro') return { c: 'st.baro', t: num };
  if (FIELDS[p]) return { c: FIELDS[p], t: NUMBERS.has(p) ? num : bool }; if (/^(engine[12]?|fuel|lights|electrical|ice|env|xpdr|gear|cb)$/.test(p)) return { path: p, c: 'st', t: { k: 'cls', c: null } }; if (NUMBERS.has(p) || /^engine[12]\.(mixture|prop|cowl|cond)$/.test(p)) return { c: `st.get("${p}")`, t: num }; if (p === 'fuel.selector') return { c: 'tank()', t: text }; return { c: `sys.on("${p}")`, t: bool }; };
function member(o, name) {
  if (o.obj) { const v = o.obj[name]; if (v === undefined) return { t: { k: 'null' }, c: 'null', none: true }; return { c: typeof v === 'string' ? q(v) : String(v), v, t: typeof v === 'string' ? text : Number.isInteger(v) ? { k: 'int' } : num }; } if (o.is === 'ctx') return { r: { is: 'r' }, s: { path: '', c: 'st', t: { k: 'cls', c: null } }, fm: { is: 'fm' }, sys: { is: 'sys' }, mem: { is: 'mem' } }[name]; if (o.is === 'start1' && name === 'startFail') return { c: `sys.startfail[${o.i}]`, t: text };
  if (o.path !== undefined) return path(o, o.path ? o.path + '.' + name : name); if (o.is === 'r') { if (name === 'raw') return { is: 'r' }; if (name === 'ap') return { is: 'ap', t: { k: 'any' }, c: 'sys.ap' }; if (name === 'gear') return { is: 'gear' }; if (name === 'flown') return { is: 'flown' }; if (name === 'annunciators') return { is: 'lamps' }; if (name === 'engines') return { is: 'engines' }; if (name === 'running') return { c: 'r.engineon', t: list(bool) }; const x = READ[name]; if (!x) throw Error('reading ' + name); return { c: x[0], t: x[1] }; }
  if (o.is === 'ap') { if (name === 'on') return { c: 'sys.ap.on', t: bool }; if (name === 'lateral') return { c: 'kap.SIDE[sys.ap.lateral]', t: text, words: ['sys.ap.lateral', { APR: 'kap.APR', NAV: 'kap.NAV', HDG: 'kap.HDG', ROL: 'kap.ROL', REV: 'kap.REV' }] }; if (name === 'armLat') return { c: '(sys.ap.armside == kap.NONE ? "" : kap.SIDE[sys.ap.armside])', t: text }; if (name === 'armed') return { is: 'armed' }; }
  if (o.is === 'flown') return { c: `flown("${name}")`, t: bool }; if (o.is === 'lamps') return { c: name === 'fuelImbalance' ? 'r.imbalance' : 'false', t: bool }; if (o.is === 'start') return { c: `sys.startfail[${o.i}]`, t: text };
  if (o.is === 'fm') { const X = { controls: { is: 'c' }, onGround: { c: 'f.onground', t: bool }, flap: { c: 'f.flap', t: num }, spec: { is: 'spec' }, gearPos: { c: 'f.gearpos', t: num } }; if (X[name]) return X[name]; }
  if (o.is === 'c') return name === 'parkingBrake' ? { c: 'f.parking', t: bool } : { c: 'f.' + name.toLowerCase(), t: num }; if (o.is === 'spec') return { c: 'f.s.' + name.toLowerCase(), t: list(name === 'flapNames' ? text : num) }; if (o.is === 'mem') return /^(magChk|invT|pumpT|feather|fth)$/.test(name) && !(name === 'magChk' && !TWIN.has(id)) ? (name === 'invT' || name === 'pumpT' ? { c: `had("${name}")`, t: num } : { is: 'memlist', n: name }) : name === 'magChk' ? { c: 'had("magChk")', t: num } : { c: `has("${name}")`, t: bool };
  if (o.is === 'sys') { if (name === 'canopyOpen' || name === 'doorOpen') return { c: 'who.outside.doorgoal', t: bool, fun: true }; if (name === 'main') return { is: 'main' }; if (name === 'dgErr') return { c: 'gyrooff()', t: num }; if (/^(a320|a380|b744|b779|concorde|an225)$/.test(name)) return DECK; if (name === 'eng') return { is: 'eng' }; }
  if (o.is === 'main' && name === 'prime') return { c: 'primed()', t: num }; if (o.is === 'engstart') return { c: `r.starter[${o.i}]`, t: bool };
  if (o.is === 'concorde') { if (name === 'intake') return { is: 'intake' }; if (name === 'afcs') return { is: 'afcs' }; const x = CONCORDE[name]; if (x) return { c: x[0], t: x[1] }; } if (o.is === 'intake') return { c: 'D.auto', t: list(bool) }; if (o.is === 'afcs') { const x = AFCS[name]; return { c: x[0], t: x[1] }; }
  if (o.is === 'an225') { if (name === 'apu') return { is: 'vsu' }; if (name === 'absu') return { is: 'absu' }; if (name === 'eng6') return { c: 'D.six', t: list({ k: 'cls', c: classes.get('an225pit.Engine') }) }; return { c: 'D.' + name, t: list(bool) }; } if (o.is === 'vsu') return { run: { c: 'D.apu', t: num }, master: { c: 'D.master', t: bool }, starting: { c: 'D.cranking', t: bool }, bleed: { c: 'D.bleed', t: bool } }[name]; if (o.is === 'absu') return { c: 'D.speed', t: num };
  if (o.is === 'gear' && name === 'green') return { c: 'r.green', t: list(bool) };
  if (o.t?.k === 'cls' && o.t.c) { const m = memberOf(o.t.c, name); if (!m) throw Error(`${o.t.c.name} has no ${name}`); return { c: `${o.c}.${m.n}`, t: typeOf(m.fun || m.t, m.file), fun: !!m.fun }; } if (o.t?.k === 'map' && name !== 'length') return { c: `${o.c}["${name}"]`, t: o.t.of };
  if ((o.t?.k === 'list' || o.t?.k === 'text' || o.t?.k === 'map') && name === 'length') return o.count ? o.count() : { c: `${wrapped(o)}.length`, t: int }; throw Error(`member ${name} of ${JSON.stringify(o).slice(0, 90)}`);
}
const TWIN = new Set(['b58', 'c402', 'b350']);
function ex(n) {
  switch (n.type) {
    case 'Literal': if (n.regex) return { regex: n.regex.pattern }; return typeof n.value === 'string' ? { c: q(n.value), v: n.value, t: text } : typeof n.value === 'boolean' ? { c: String(n.value), t: bool } : { c: String(n.value), v: n.value, t: Number.isInteger(n.value) ? { k: 'int' } : num };
    case 'ParenthesizedExpression': return ex(n.expression); case 'ChainExpression': return ex(n.expression);
    case 'TemplateLiteral': { const p = []; n.quasis.forEach((x, i) => { if (x.value.cooked) p.push(q(x.value.cooked)); if (n.expressions[i]) p.push(tight(te(ex(n.expressions[i])), ['?', '==', '&&', '||', ' + '])); }); if (!p.length) return { c: '""', t: text }; { const all = n.quasis.map((x, i) => [x.value.cooked, n.expressions[i] ? ex(n.expressions[i]).v : '']).flat(); if (!all.includes(undefined)) return { c: q(all.join('')), v: all.join(''), t: text }; } if (!p[0].startsWith('"')) p.unshift('""'); return { c: p.join(' + '), t: text }; }
    case 'Identifier': { if (n.name in vars) return vars[n.name]; if (n.name === 's') return { path: '', c: 'st', t: { k: 'cls', c: null } }; if (n.name === 'r') return { is: 'r' }; if (n.name === 'fm') return { is: 'fm' }; if (n.name === 'mem') return { is: 'mem' }; if (n.name === 'sys') return { is: 'sys' }; if (n.name === 'c') return { is: 'ctx' }; if (n.name === 'MAGS') return { c: 'MAGS', t: list(text) };
      const h = held[n.name]; if (h && 'v' in h) return typeof h.v === 'string' ? { c: q(h.v), v: h.v, t: text } : typeof h.v === 'boolean' ? { c: String(h.v), t: bool } : { c: String(h.v), v: h.v, t: Number.isInteger(h.v) ? { k: 'int' } : num }; if (h?.obj) return { obj: JSON.parse(h.obj) }; throw Error('name ' + n.name); }
    case 'UnaryExpression': { const a = ex(n.argument); if (n.operator === '!') { const b = bo(a); return { c: /^[\w.]+(\[[^\]]*\]|\([^()]*\))*$/.test(b) ? '!' + b : ` != 0`.length && / != 0$/.test(b) && !low(b.slice(0, -5), ['&&', '||', '?', '==', '<', '>']) ? b.replace(/ != 0$/, ' == 0') : `!(${b})`, t: bool }; } if (n.operator === '-') return { c: `-${wrapped(a)}`, v: a.v !== undefined ? -a.v : undefined, t: a.t }; if (n.operator === '+') return a; break; }
    case 'ConditionalExpression': { const t = ex(n.test), a = ex(n.consequent), b = ex(n.alternate), k = a.t.k === 'text' || b.t.k === 'text' ? text : a.t.k === 'bool' ? bool : num, w = k === text ? te : k === bool ? bo : nu; return { c: `${tight(bo(t), ['?'])} ? ${tight(w(a), ['?'])} : ${w(b)}`, t: k }; }
    case 'LogicalExpression': {
      if (n.right.type === 'ObjectExpression') return ex(n.left); if (n.operator === '??') { const a = ex(n.left); if (a.none) return ex(n.right); if (a.v !== undefined || a.t) return a; return ex(n.right); }
      if (n.operator === '||' && (n.right.type === 'Literal' && (n.right.value === 0) || n.right.type === 'ArrayExpression')) return ex(n.left);
      if (n.operator === '||' && n.right.type === 'Literal' && typeof n.right.value === 'number') { const a = ex(n.left); if (a.v !== undefined) return a; return { c: `(${wrapped(a)} != 0 ? ${a.c} : ${n.right.value})`, t: num }; }
      const a = ex(n.left), b = ex(n.right); if (n.operator === '&&') return { c: `${tight(bo(a), ['||', '?'])} && ${tight(bo(b), ['||', '?'])}`, t: bool }; return { c: `${tight(bo(a), ['?'])} || ${tight(bo(b), ['?'])}`, t: bool }; }
    case 'BinaryExpression': {
      const a = ex(n.left), b = ex(n.right), o = n.operator, eq = o === '===' || o === '!==';
      if (eq && a.words && b.v !== undefined) { const w = a.words[1][b.v]; if (typeof w === 'boolean') return { c: (o === '===') === w ? a.words[0] : '!' + a.words[0], t: bool }; return { c: `${a.words[0]} ${o === '===' ? '==' : '!='} ${w}`, t: bool }; }
      if (a.t?.k === 'bool' && b.v !== undefined && typeof b.v === 'number') { const v = b.v, yes = o === '===' ? v === 1 : o === '!==' ? v === 0 : o === '>=' ? v <= 1 && v > 0 : o === '>' ? v >= 0 && v < 1 : null; const no = o === '===' ? v === 0 : o === '!==' ? v === 1 : o === '<' ? v <= 1 : null; if (yes) return a; if (no) return { c: '!' + wrapped(a), t: bool }; }
      if (a.t?.k === 'bool' && b.t?.k === 'bool' && eq) return { c: `${wrapped(a)} ${o === '===' ? '==' : '!='} ${wrapped(b)}`, t: bool };
      if (eq) return { c: `${tight(a.t.k === 'bool' ? nu(a) : a.c, ['?', '&&', '||'])} ${o === '===' ? '==' : '!='} ${tight(b.c, ['?'])}`, t: bool }; if (/^[<>]=?$/.test(o)) return { c: `${tight(nu(a), ['?'])} ${o} ${tight(nu(b), ['?'])}`, t: bool };
      if (o === '+' && (a.t.k === 'text' || b.t.k === 'text') && a.v !== undefined && b.v !== undefined) return { c: q('' + a.v + b.v), v: '' + a.v + b.v, t: text }; if (o === '+' && (a.t.k === 'text' || b.t.k === 'text')) return { c: `${tight(te(a), ['?'])} + ${tight(te(b), ['?'])}`, t: text }; if (o === '&') return { c: `bit(${nu(a)}, ${nu(b)})`, t: bool }; if (o === '<<') return { c: String(1 << b.v), v: undefined, t: int, one: true };
      const whole = a.t.k === 'int' && b.t.k === 'int' && o !== '/', A = /[*/%]/.test(o) ? tight(nu(a), ['?', ' + ', ' - ', '==', '<']) : tight(nu(a), ['?']), B = /[*/%]/.test(o) ? tight(nu(b), ['?', ' + ', ' - ', ' * ', ' / ']) : tight(nu(b), ['?', ' + ', ' - ']); if (a.v !== undefined && b.v !== undefined) { const v = eval(`${a.v} ${o} ${b.v}`); return { c: String(v), v, t: Number.isInteger(v) ? int : num }; }
      return { c: `${o === '/' && a.t.k === 'int' && a.v !== undefined ? A + '.0' : A} ${o} ${o === '/' && b.v !== undefined && Number.isInteger(b.v) ? B + '.0' : B}`, t: whole ? int : num, whole: whole && (a.whole || b.whole) }; }
    case 'ArrayExpression': return { items: n.elements.map(ex), t: { k: 'list', of: num } };
    case 'MemberExpression': {
      const o = ex0(n.object); if (!n.computed) return member(o, n.property.name); const k = ex(n.property);
      if (o.items) { extra.LISTS ??= {}; const words = o.items.map((e) => e.v), name = words.every((w, i) => w === ['OFF', 'R', 'L', 'BOTH', 'START'][i]) ? 'MAGS' : `{${words.map(q).join(', ')}}`; const at = k.t.k === 'bool' ? `${wrapped(k)} ? 1 : 0` : ix(k); return { c: `pick(${name}, ${at})`, t: text }; } if (o.obj && Array.isArray(o.obj)) return { c: `pick(MAGS, ${ix(k)})`, t: text }; if (o.names) return { c: o.names(k), t: text };
      if (o.path !== undefined && k.v !== undefined) return path(o, o.path ? o.path + '.' + k.v : String(k.v)); if (o.is === 'mem') return member(o, String(k.v)); if (o.is === 'memlist') return o.n === 'magChk' ? { c: `had("${o.n}${ix(k)}")`, t: num } : { c: `has("${o.n}${ix(k)}")`, t: bool }; if (o.is === 'engines') return { is: 'start1', i: ix(k) }; if (o.is === 'eng') return { is: 'engstart', i: ix(k) };
      if (o.t?.k === 'list') return { c: `${o.c}[${ix(k)}]`, t: o.t.of }; if (o.t?.k === 'map') return { c: `${o.c}["${k.v}"]`, t: o.t.of }; if (o.t?.k === 'cls') return member(o, String(k.v)); throw Error('index of ' + JSON.stringify(o).slice(0, 80)); }
    case 'CallExpression': return cal(n);
    case 'ObjectExpression': return { names: (k) => { const e = n.properties.map((p) => [p.key.name ?? p.key.value, p.value.value]); return e.slice(0, -1).map(([a, b]) => `${k.c} == ${q(a)} ? ${q(b)} : `).join('') + q(e.at(-1)[1]); } };
  } throw Error(n.type);
}
const ex0 = (n) => (n.type === 'ChainExpression' || n.type === 'ParenthesizedExpression' ? ex0(n.expression) : n.type === 'LogicalExpression' && n.right.type === 'ObjectExpression' ? ex(n.left) : n.type === 'MemberExpression' && !n.computed && n.property.name === 'startFail' ? ex(n) : ex(n));
function cal(n) {
  const f = n.callee.type === 'ChainExpression' ? n.callee.expression : n.callee;
  if (f.type === 'Identifier') { if (f.name === 'Boolean') return { c: bo(ex(n.arguments[0])), t: bool }; const h = HELP[f.name]; if (!h) throw Error('helper ' + f.name); return h(n.arguments.map((a) => (a.type === 'Identifier' && ['fm', 's', 'r', 'sys'].includes(a.name) ? { is: a.name, t: { k: 'any' }, c: a.name } : a.type === 'Identifier' && a.name === 'c' ? null : ex(a)))); }
  if (f.object.type === 'Identifier' && f.object.name === 'Math') { const m = f.property.name, sp = n.arguments[0].type === 'SpreadElement' ? ex(n.arguments[0].argument) : null; if (sp) { if (sp.pair) return { c: `${m}(${sp.pair.join(', ')})`, t: num }; return { c: `${m}(${sp.c}[0], ${sp.c}[1])`, t: num }; } const a = n.arguments.map(ex); if (/round|floor|ceil|trunc/.test(m)) return { c: `${m === 'round' || m === 'trunc' ? 'mx.' : ''}${m}(${nu(a[0])})`, t: int, whole: true }; return { c: `${m}(${a.map((x) => (m === 'max' || m === 'min') && x.v !== undefined && Number.isInteger(x.v) ? x.c + '.0' : nu(x)).join(', ')})`, t: num, whole: a.every((x) => x.whole || x.v !== undefined) }; }
  if (f.object.type === 'Identifier' && f.object.name === 'Object') return ex(n.arguments[0]);
  const m = f.property.name, a0 = n.arguments[0];
  if (m === 'filter' || m === 'map') { const L = ex(f.object); if (L.cas) return { ...L, picked: true }; return { t: L.t, c: L.c, L, fn: a0, how: m, count: () => loop('count', L, a0) }; }
  if (m === 'join') { const L = ex(f.object); if (L.cas) return { c: 'config()', t: text }; if (L.how === 'map') return loop('join', L.L, L.fn, a0.value); return { c: `${L.c}.join(${q(a0.value)})`, t: text }; }
  if (m === 'test') { const x = te(ex(a0)); return { c: `${x}.contains("FLX") || ${x}.contains("TOGA")`, t: bool }; }
  const o = ex(f.object); if (o.fun === undefined && o.is === 'gear') return { c: 'green()', t: bool };
  if (m === 'every' || m === 'some') { if (o.cas) return { c: 'config() != ""', t: bool }; return loop(m, o, a0); } if (m === 'flat') return { c: o.c, t: { k: 'list', of: o.t.of.of }, flat: true }; if (m === 'includes') { if (o.is === 'armed') return { c: `sys.ap.armside == kap.${a0.value}`, t: bool }; if (o.path === 'cb' || o.path?.startsWith('cb') || true) return { c: 'fuseout()', t: bool }; }
  if (m === 'toFixed') return { c: `say.fixed(${nu(o)}, ${a0?.value ?? 0})`, t: text }; if (m === 'cas') return { cas: true }; if (o.is === 'sys' && m === 'canopyOpen') return { c: 'who.outside.doorgoal', t: bool };
  const x = member(o, m); if (x.fun) return { c: x.c === 'who.outside.doorgoal' ? x.c : `${x.c}(${n.arguments.map((a) => { const e = ex(a); return e.is ? e.is : /n1|n2|egt|running|genOn/.test(m) ? ix(e) : nu(e); }).join(', ')})`, t: x.t }; throw Error('call of ' + m);
}
function stmts(list, want, pad) { // body of a function: declarations, ifs, returns
  let out = ''; for (const s of list) {
    if (s.type === 'VariableDeclaration') for (const d of s.declarations) { const e = ex(d.init); if (e.is || e.path !== undefined || e.t?.k === 'cls' || e.t?.k === 'list' || want === bo) vars[d.id.name] = e.t?.k === 'text' || e.t?.k === 'num' ? (out += `${pad}var ${d.id.name}1 = ${e.c};\n`, { ...e, c: d.id.name + '1' }) : e; else { out += `${pad}var ${d.id.name}1 = ${e.c};\n`; vars[d.id.name] = { ...e, c: d.id.name + '1' }; } }
    else if (s.type === 'IfStatement') out += `${pad}if (${bo(ex(s.test))}) return ${want(ex(s.consequent.argument))};\n`; else if (s.type === 'ReturnStatement') out += `${pad}return ${want(ex(s.argument))};\n`; else throw Error(s.type);
  } return out;
}
function body(x, want, pad) { held = x.held; vars = {}; const n = parse(x.src); if (n.body.type === 'BlockStatement') return stmts(n.body.body, want, pad); return `${pad}return ${want(ex(n.body))};\n`; }
// ---- the files ----
const FAMILY = { airliners: ['a320', 'a380', 'b744', 'b779', 'concorde', 'an225', 'lj35'], singles: ['c172', 'sr22', 'pa18', 'g115', 'cap10', 'ea300', 'g120tp', 'sf50', 'b58', 'b350', 'c402'] };
const PIT = { a320: ['a320deck.A320Deck', 'a320deck'], a380: ['a380deck.A380Deck', 'a380deck'], b744: ['b744deck.B744Deck', 'b744deck'], b779: ['b779deck.B779Deck', 'b779deck'], concorde: ['concordepit.Deck', 'concordepit'], an225: ['an225pit.Cabin', 'an225pit'] };
const cap = (s) => s[0].toUpperCase() + s.slice(1); let bad = 0, count = 0;
for (const [fam, ids] of Object.entries(FAMILY)) {
  const packs = new Set(['captain', 'checks', 'kap', 'mx', 'say', 'small', 'switches', 'systems']); let out = '';
  for (id of ids) {
    extra = []; made = 0; const D = PIT[id]; if (D) packs.add(D[1]); DECK = id === 'concorde' ? { is: 'concorde' } : id === 'an225' ? { is: 'an225', c: 'D', t: { k: 'cls', c: classes.get('an225pit.Cabin') } } : D ? { c: 'D', t: { k: 'cls', c: classes.get(D[0]) } } : null;
    let k = 0, lists = '', done = '', todo = ''; const same = new Map();
    for (const l of R[id].lists) { lists += `        list(${q(l.name)});\n`; for (const it of l.items) {
      lists += `        item(${q(it.what)}, ${q(it.goal)}, ${q(it.hint)}, ${q(it.guide)});\n`;
      for (const [x, want, where] of [[it.check, bo, 0], [it.act, te, 1]]) { if (!x) continue; count++; let b; const e0 = extra.length; try { b = body(x, want, '                '); } catch (e) { bad++; extra.length = e0; notes.push(`${id} ${it.what} | ${it.goal}: ${e.message.slice(0, 150)}  ${x.src.replace(/\s+/g, ' ').slice(0, 200)}`); continue; }
        const short = b.trim(); const line = short.includes('\n') ? `            case ${k}: {\n${b}            }\n` : `            case ${k}: ${short}\n`; if (where) todo += line; else done += line; } k++; } }
    if (/^(a380|b744|b779)$/.test(id)) extra.push('    String[][] warnings() { return D.cas(r); }');
    out += `// ${id}\nclass ${cap(id)} extends checks.Checks {\n${D ? `    ${D[0]} D;\n` : ''}    ${cap(id)}(captain.Captain c) {\n        super(c);\n${lists}    }\n    bool done(int n) {\n        switch (n) {\n${done}        }\n        return false;\n    }\n    String todo(int n) {\n        switch (n) {\n${todo}        }\n        return "";\n    }\n${extra.join('\n')}${extra.length ? '\n' : ''}}\n\n`;
  }
  fs.writeFileSync(`${S}checks${fam}.rpp`, `// Check lists of the ${fam}, made by tools/native/port/checks.mjs from sim/ui/checklist*.js: change them there.\n${[...packs].sort().map((p) => `pack ${p};`).join('\n')}\n\npriv final String[] MAGS = {"OFF", "R", "L", "BOTH", "START"};\npriv String pick(String[] all, int i) { return i >= 0 && i < all.length ? all[i] : "?"; }\npriv bool bit(double v, double b) { return (int) v / (int) b % 2 == 1; }\n\n${out.trimEnd()}\n`);
}
console.log(count, 'functions,', bad, 'not translated'); for (const n of [...new Set(notes)].slice(0, 60)) console.log(n);
