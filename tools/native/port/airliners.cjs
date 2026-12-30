// The airliners on FlightGear decks: displays, decks and the logic of their cockpits.
const D = 'sim/aircraft/';
const DROP = ['load', 'setVisible', '_index', '_grab', '_pivot', '_hit', '_toggle', '_button', '_knob', '_click', '_build', '_pick', 'pointer', '_box', 'guide', '_fgPivot', '_unblock', '_buildHits', '_hitBox', '_displays', 'toBody', 'at3', '_skinPatch', '_face', '_faceOf', '_boxFace', '_carpet', '_parkingBrake', 'ecl'];
const own = (what, name) => [new RegExp(`this\\.${what}\\b`, 'g'), `this.${name}`]; // a parent's field under the class of the child
// the little helpers of feed(): written out, so that every property has its two plain functions
const FEED = [[/^ *const rw = .*\n/m, ''], [/^ *const bool = .*\n/m, ''], [/^ *const loc = [^\n]*\n[^\n]*\n/m, ''], [/\b(rw|bool)\(/g, 'P.addRW('],
  [/\bloc\(('[^']*'|`[^`]*`), (\w+), '(\w+)', (\w+)\)/g, (m, re, obj, key, ix) => `P.addRW(${re}, (m) => ${obj}().${key}[${ix}(m)], (m, v) => { ${obj}().${key}[${ix}(m)] = v; })`],
  [/\bloc\(('[^']*'|`[^`]*`), (\w+), '(\w+)'\)/g, (m, re, obj, key) => `P.addRW(${re}, () => ${obj}().${key}, (m, v) => { ${obj}().${key} = v; })`]];
// set and press of the deck only hand on to the systems
const HANDON = [[/^  _set\(p, v\) \{.*\n/m, ''], [/^  _press\(p\) \{.*\n/m, ''], [/\bthis\._(set|press)\(/g, (m, x) => `this.sys.${x}(`]];
// pages of a display that are found by their name
const pages = (find, call, names, other = '') => [find, `switch (page) { ${names.split(' ').map((n) => `case '${n}': ${call.replace(/@/g, n)}; break;`).join(' ')} ${other ? `default: ${other}` : ''} }\n`];
// (P.get gives a number here: words have numbers of their own)
const PROPTEXT = [/  if \(prop\.cmd === 'property-toggle'[\s\S]*?\n  void inst;\n  return '';/, "  return P.said(prop.cmd, prop.p);"];
const GROUP = [["const acts = G.acts.map((a) => ({ ...a, btn: +a.btn || 0 }));", 'const acts = G.acts;'], [/const timers = \[\.\.\.new Set\(.*\n/, 'const timers = G.timers;\n'], [/a\.btn === (0|b)\b/g, (m, x) => 'a.nr === ' + x]];
// ...arr('name'): one switch of a row; split thrust levers; the engine switches of a side; what a control shows without a text of its own
const ROWS = [[/^ *const arr = .*\n/m, ''], [/\.\.\.arr\('(\w+)'\)/g, (m, x) => `(m) => +!!s().${x}[ix(m)], (m, v) => { s().${x}[ix(m)] = T(v); }`]];
const SPLIT = [['st.engine.levers = [Math.max(L[0], L[1]), Math.max(L[2], L[3])];', 'st.engine.levers = [Math.max(L[0], L[1]), Math.max(L[2], L[3])]; st.engine.split = true;'], [/delete st\.engine\.levers;/g, 'st.engine.split = false;'],
  [', es = st[`engine${k + 1}`];', ';'], [/\bes\.(fuel|ign) = ([^;]*);/g, (m, x, v) => 'this.sys.set(`engine${k + 1}.' + x + '`, ' + v + ');']];
const RADIOS = [["const q = st[k ? 'com2' : 'com1']; return `${q.active.toFixed(3)} / ${q.standby.toFixed(3)}`;", 'const a = k ? st.com2.active : st.com1.active, b = k ? st.com2.standby : st.com1.standby; return `${a.toFixed(3)} / ${b.toFixed(3)}`;']];
// a new flight: the switches are the same object as before, so the resets are counted
const AFRESH = [['if (st !== this._st) {', 'if (this.sys.resets !== this.seen) {'], ['this._st = st;', 'this.seen = this.sys.resets;']];
const CLICKED = '    fun act(cockpit.Act[] acts, double dir, bool wheel = false) { act(cp.tree, acts, dir, wheel); }\n';
const FIRST = [['const obj = objs.slice().sort()[0];', 'const obj = objs.reduce((a, b) => (b < a ? b : a), objs[0]);']];
module.exports = {
  records: { s: 'Panel' },
  out: 'native/src',
  files: [
    { js: D + 'b737/b737Displays.js', skip: ['SCREENS', 'MCP_Y', 'MCP_Z', 'MCP_WIN', 'Z0', 'TILT'], classes: { B737Displays: { skip: ['constructor', 'update', 'drawMcp'], fields: { ctl: 'B737Cockpit!' } } } },
    { js: D + 'b737/b737Cockpit.js', skip: ['PIT_URL', 'PIT'], patch: [["    Object.assign(this, { ac, sys, fm, world, renderer });\n    this.group = new THREE.Group();\n    this.group.name = 'b737-pit';\n    this.hits = [];\n    this.inside = false;\n    this.anims = [];\n", '    super(ac, sys, fm, world);\n'], ['constructor({ ac, sys, fm, world, renderer })', 'constructor(ac, sys, fm, world)'], ['class B737Cockpit {', 'class B737Cockpit extends Cockpit {'],
      ["    this.look?.night(this._nightK, !!r.powered && this.panelLt !== false);\n    for (const a of this.anims) a();\n    this.autoAnim?.(dt);\n", ''], [/    \/\/ yokes\n    const s = fm\.surf[\s\S]*?\n    }\n    this\.displays\?\.update\(dt, r, inside\);\n/, ''], ['if (!r || !this.model) return;', '']],
      classes: { B737Cockpit: { extends: 'cockpit', skip: DROP, fields: { dest: 'airport?', cmd: 'text', logo: 'bool' } } } },
    { js: D + 'b737/b737FgCockpit.js', skip: ['PIT_URL', 'PIT', 'EYE', 'toBody'], patch: [[/  constructor\(opts\) {\n    super\(opts\);[\s\S]*?\n  }\n/, ''], ...FEED.filter((x) => /rw/.test(String(x[0]))), [/    if \(!inside \|\| !r \|\| !this\.model\) return;\n    const now[\s\S]*?this\._animT = now;\n/, ''], [/    for \(const L of this\.live\) .*\n/, ''], [/, pw\);/g, ', () => pw());']], classes: { B737FgCockpit: { skip: DROP, fields: { yokesHidden: 'bool' } } } },
    { js: D + 'b779/b779Displays.js', patch: [['ctl?.cas?.(r) || []', 'this.cp.deck.cas(r)'], ['this.ctl?.ecl?.() || null', 'this.ctl.ecl()'], own('ctl', 'cp'), [/\.deck\b/g, '.dk'], pages(/    const fn = this\['_' \+ page\];\n    if \(fn\)[^\n]*\n    else \{.*\n/, 'this._@(g, r, H)', 'eng elec hyd fuel air doors gear fctl cam chkl comm nav stat', "g.fillStyle = C.grey; g.font = '16px Arial'; g.fillText('NO DATA', 256, H / 2);")], classes: { B779Displays: { skip: ['constructor', 'update', '_draw'], fields: { cp: 'B779Cockpit!', t: 'num' } } } },
    { js: D + 'b779/b779Cockpit.js', skip: ['PIT_URL', 'B779PIT_CREDITS', 'EYE'], patch: [["    this.group.name = 'b779-pit';\n    this.THREE = THREE;\n", ''], ['constructor(opts) {\n    super(opts);', 'constructor(ac, sys, fm, world) {\n    super(ac, sys, fm, world);']], classes: { B779Cockpit: { skip: DROP, fields: { dk: 'B779Deck!', _gearUpT: 'num?' } } } },
    { js: D + 'b779/b779Deck.js', patch: [...HANDON, ...FEED, PROPTEXT, ...GROUP, ['    this.sys.b779 = this;\n', ''], ["? 'HDG' : null);", "? 'HDG' : '');"]], hints: { 'GUIDE.G': 'map<text>', 'B779Deck._ctl()': 'control?', '_ctl.ctl': 'control', '_ctl.prop': 'binding?', 'VALUE.prop': 'binding?', 'constructor.cp': 'B779Cockpit!' }, classes: { B779Deck: { extends: 'deck', skip: ['bind'], fields: { cp: 'B779Cockpit!' } } } },
    { js: D + 'a320/a320Displays.js', patch: [['fcu(g, S) {', 'fcu(g, wide, high) {'], ['W = S.w, H = S.h', 'W = wide, H = high'], own('ctl', 'pit'), [/\.deck\b/g, '.da'], pages(/    const fn = this\['_sd_' \+ page\];\n    if \(fn\)[^\n]*\n/, 'this._sd_@(g, r, D)', 'eng bleed press elec hyd fuel apu cond door wheel fctl sts cruise'), [/, gs = fm\.gearState \|\| \[\]/, ''], ["(gs[i < 2 ? 1 : 2]?.brakeHeat || 0)", '0'], [/\(e\.fuelUsed \|\| 0\)/g, '(r.fuelUsedLbs || 0) / 2'], [/\(r\.engines\?\.\[i\]\?\.fuelUsed \|\| 0\)/g, '(r.fuelUsedLbs || 0) / 2'], [/\(e\.oilQty \?\? 17\)/g, '(17)'], [/\(r\.engines\?\.\[i\]\?\.oilQty \?\? 17\)/g, '(17)'], [/const t = r\.fuelTanks \|\| \{\}, tot/, 'const tot'], ["(t.left ?? (r.fuelTotalLbs || 0) / 2)", '(r.fuelLeftLbs || 0)'], ["(t.right ?? (r.fuelTotalLbs || 0) / 2)", '(r.fuelRightLbs || 0)']], hints: { 'mcduPage.side': 'num' }, classes: { A320Displays: { skip: ['update', '_draw'], fields: { pit: 'A320Cockpit!' } } } },
    { js: D + 'a320/a320Cockpit.js', skip: ['PIT_URL', 'A320PIT_CREDITS', 'EYE'], patch: [own('deck', 'da'), ['this.dest = { id: a.id, x: a.x, z: a.z };', 'this.dest = a;'], ["    this.group.name = 'a320-pit';\n", ''], ['constructor(opts) {\n    super(opts);', 'constructor(ac, sys, fm, world) {\n    super(ac, sys, fm, world);']], hints: { 'duOn.n': 'text' }, classes: { A320Cockpit: { skip: DROP, fields: { da: 'A320Deck!', _hdgTouched: 'bool' }, code: `fun outside(cockpit.Outside o) {
    var x = extLights();
    if (x == null) return;
    o.known = true;
    o.logo = x.logo;
    o.wing = x.wing;
    o.turnoff = x.turnoff;
    o.nose = x.nose;
    o.land = x.land;
}
bool apuon() { return apuRunning(); }` } } },
    { js: D + 'a320/a320Deck.js', patch: [...AFRESH, ['const first = !this._st;', 'const first = false;'], ['const move = (dv, e = {}) => { if (e.shiftKey)', 'const move = (dv, ev) => { if (ev?.shiftKey)'], ...HANDON, ...FEED.slice(0, 2), FEED[3], ['    this.sys.a320 = this;\n', ''], [" && /Rev/.test(JSON.stringify(acts))", ' && G.reverse'], ['    if (this.s) { for (const k of Object.keys(this.s)) delete this.s[k]; Object.assign(this.s, fresh); } else this.s = fresh;\n', '    this.s = fresh;\n'], ['this.cp.props.vals?.clear?.()', 'this.cp.props.forget()']], hints: { ev: 'event?', 'hydPress.G': 'bool', 'duOn.n': 'text', efisBtn: 'map<bool>[]', 'A320Deck._ctl()': 'control?', 'constructor.cp': 'A320Cockpit!' }, classes: { A320Deck: { extends: 'deck', skip: ['bind', '_exec'], code: '    fun act(cockpit.Act[] acts, double dir, bool wheel = false) { act(cp.tree, acts, dir, wheel); }\n', fields: { cp: 'A320Cockpit!', seen: 'num' } } } },
    // ---- 747-400
    { js: D + 'b744/b744Displays.js', patch: [['SC = this.screens.eicas, H = SC ? (SC.h * 512) / SC.w : 512', 'H = this.tall'], own('ctl', 'pit'), [/\.deck\b/g, '.db'], [/  _(eng|stat|elec|fuel|hyd|air|doors|gear)\(g(?:, r)?\) \{/g, (m, x) => `  _${x}(g, r, H) {`],
      pages(/    const fn = this\['_' \+ page\];\n    if \(fn\)[^\n]*\n    else \{.*\n/, 'this._@(g, r, H)', 'eng stat elec fuel air hyd doors gear chkl', "g.fillStyle = C.grey; g.font = '16px Arial'; g.fillText('NO DATA', 256, H / 2);")],
      classes: { B744Displays: { skip: ['constructor', 'update', '_draw'], fields: { pit: 'B744Cockpit!', tall: 'num' } } } },
    { js: D + 'b744/b744Cockpit.js', skip: ['PIT_URL', 'B744PIT_CREDITS', 'EYE'], patch: [own('deck', 'db'), ["    this.group.name = 'b744-pit';\n", ''], ['constructor(opts) {\n    super(opts);', 'constructor(ac, sys, fm, world) {\n    super(ac, sys, fm, world);'],
      ['    if (this.pbLever) this.pbLever.rotation.z = this.fm.controls.parkingBrake ? -30 * DEG : 0; // pulled up = set\n', '']],
      hints: { 'duOn.n': 'text' }, classes: { B744Cockpit: { skip: DROP, fields: { db: 'B744Deck!' } } } },
    { js: D + 'b744/b744Deck.js', patch: [...AFRESH, ...HANDON, ...FEED.slice(0, 2), FEED[3], ['    this.sys.b744 = this;\n', ''], ['    this._hookOutputs();\n', ''], ['({ f: on ? 1 : 0, run: on, starting: false, lead: false })', '({ f: on ? 1 : 0, run: on, starting: false, lead: false, g: 1 })'],
      ["    if (this.s) { for (const k of Object.keys(this.s)) delete this.s[k]; Object.assign(this.s, fresh); } else this.s = fresh;\n", '    this.s = fresh;\n'], ['this.cp.props.vals?.clear?.()', 'this.cp.props.forget()'],
      ['  n1(i) { const n = this.fm.n1; return Array.isArray(n) && n.length > 3 ? n[i] : (this.sys.eng?.[side(i)]?.n1 || 0) * this.eng[i].f; }', '  n1(i) { return this.each[i]; }'],
      ...ROWS, ...SPLIT, ...RADIOS, ...FIRST, ['function VALUE(d, inst, obj) {', 'function VALUE(d, inst, obj, prop) {'],
      ['const val = () => VALUE(this, inst, obj);', "const prop = acts.flatMap((a) => a.b).find((x) => x.p && /toggle|adjust|assign/.test(x.cmd));\n    const val = () => VALUE(this, inst, obj, prop);"],
      [/  \/\/ generic: the first property the action writes\n[\s\S]*?\n}\n/, "  return prop ? cp.props.said(prop.cmd, prop.p) : '';\n}\n"],
      ['const adj = (d, e = {}) => { const code', 'const adj = (d, ev) => { const code'], ['i = e.shiftKey ? 2 : 3;', 'i = ev?.shiftKey ? 2 : 3;'],
      ['const move = (dv, e = {}) => { cp.at.on = false; if (e.shiftKey)', 'const move = (dv, alone) => { cp.at.on = false; if (alone)'], ['this._shift ? { shiftKey: true } : {})', 'this._shift)'], ['wheel: (d, e) => move(d * 0.05, e)', 'wheel: (d, e) => move(d * 0.05, e.shiftKey)'], ['if (e.shiftKey && !e.altKey) this.toga();', 'if (e.shiftKey) this.toga();']],
      hints: { ev: 'event?', 'duOn.n': 'text', 'running.i': 'int', 'B744Deck._ctl()': 'control?', 'constructor.cp': 'B744Cockpit!' },
      classes: { B744Deck: { extends: 'deck', skip: ['bind', '_exec', '_hookOutputs'], code: CLICKED, fields: { cp: 'B744Cockpit!', each: 'num[]', seen: 'num' } } } },
    // ---- A380: the pages and systems of the FlightGear deck, in the FlyByWire A380X
    { js: D + 'a380/a380Displays.js', patch: [own('ctl', 'pit'), [/\.deck\b/g, '.db'], [/  _sd_(press|fctl|door)\(g(?:, r)?\) \{/g, (m, x) => `  _sd_${x}(g, r, D) {`], [/  _att\(r\) \{[\s\S]*?\n  \}\n/, ''], [/const \{ pitch, bank \} = this\._att\(r\)/g, 'const pitch = r.pitch || 0, bank = r.bank || 0'], ['Math.cos(hd) * d)?.height', 'Math.cos(hd) * d)'],
      ['.slice(this.pit.ewdClear || 0)', '.slice(this.pit.ewdClear, 99)'], ['const e = this.pit?.ecl?.();', 'const e = this.pit.ecl();\n    if (!e) return;'], ['(e?.items || [])', 'e.items'],
      pages(/    const fn = this\['_sd_' \+ page\];\n    if \(fn\)[^\n]*\n/, 'this._sd_@(g, r, D)', 'eng apu bleed cond press elec elecdc fuel hyd fctl wheel door')],
      hints: { 'fcuWin.n': 'text', 'mfdA.right': 'bool' }, classes: { A380Displays: { skip: ['constructor', 'update', '_draw'], fields: { pit: 'A380Cockpit!' } } } },
    { js: D + 'a380/a380Cockpit.js', skip: ['PIT_URL', 'A380PIT_CREDITS', 'EYE'], patch: [own('deck', 'db'), ["    this.group.name = 'a380-pit';\n", ''], ['constructor(opts) {\n    super(opts);', 'constructor(ac, sys, fm, world) {\n    super(ac, sys, fm, world);'],
      ['    if (r && this.db && this.model) this.db.post();', '    if (r) this.db.post();'], ['    if (!inside || !this.model) return;\n', '']],
      hints: { 'duOn.n': 'text' }, classes: { A380Cockpit: { skip: [...DROP, '_boxFace'], fields: { db: 'A380Deck!', ndMode: 'num[]', ewdClear: 'num' } } } },
    { js: D + 'a380/a380Deck.js', patch: [...AFRESH, ...HANDON, ...FEED.slice(0, 2), FEED[3], ['    this.sys.a380 = this;\n', ''], ['    this._hookOutputs();\n', ''], ['({ f: on ? 1 : 0, run: on, starting: false, lead: false })', '({ f: on ? 1 : 0, run: on, starting: false, lead: false, g: 1 })'],
      ["    if (this.s) { for (const k of Object.keys(this.s)) delete this.s[k]; Object.assign(this.s, fresh); } else this.s = fresh;\n", '    this.s = fresh;\n'], ['this.cp.props.vals?.clear?.()', 'this.cp.props.forget()'],
      ['  n1(i) { const n = this.fm.n1; return Array.isArray(n) && n.length > 3 ? n[i] : (this.sys.eng?.[side(i)]?.n1 || 0) * this.eng[i].f; }', '  n1(i) { return this.each[i]; }'],
      [/^ *const flag = .*\n/m, ''], [/\.\.\.flag\(s, '(\w+)'\)/g, (m, x) => `() => +!!s().${x}, (m, v) => { s().${x} = T(v); }`], [/\(cp\.ndMode \?\?= \[2, 2\]\)/g, 'cp.ndMode'], [/, es = st\[`engine\$\{k \+ 1\}`\];/, ';'], [/\bes\.(fuel|ign) = ([^;]*);/g, (m, x, v) => 'this.sys.set(`engine${k + 1}.' + x + '`, ' + v + ');'],
      ['    const fresh = {\n      el, apuMaster', '    const fuelP = {};\n    for (const k of FUELP) fuelP[k] = on;\n    const fresh = {\n      el, apuMaster'], ['fuelP: Object.fromEntries(FUELP.map((k) => [k, on])),', 'fuelP,'],
      [/efis: \[0, 1\]\.map\(\(\) => \((\{[^\n]*\})\)\),/, 'efis: [half(), half()],'], ['    const fuelP = {};\n', '    const half = () => { const o = { ls: false, vv: false, cstr: true, wpt: false, vord: false, ndb: false, arpt: true, taxi: false, wx: false, terr: false, traf: false, baroStd: false, hpa: false, lh: 0, rh: 0 }; return o; };\n    const fuelP = {};\n'], ['    this.lev = null;\n', ''],
      ['const sys = (a, b) => ([a, b].some((i) => this.eng[i].run && !s.hydDisc[i] && (s.hyd[i][0] || s.hyd[i][1])) ? 5000 : ac ? 3000 : 0);', 'const press = (a) => (this.pumped(a) || this.pumped(a + 1) ? 5000 : ac ? 3000 : 0);'], ['return [sys(0, 1), sys(2, 3)];', 'return [press(0), press(2)];'],
      ['  // A/THR states for the FMA / FCU\n', '  pumped(i) { const s = this.s; return this.eng[i].run && !s.hydDisc[i] && (s.hyd[i][0] || s.hyd[i][1]); }\n'],
      ["const st = [ap.on ? (F.ap1", "const stat = [ap.on ? (F.ap1"], ['appr, st, athrActive: at.arm', 'appr, st: stat, athrActive: at.arm'],
      ['const obj = G.nodes.map((n) => n.userData.obj).sort()[0];', 'const obj = G.obj;'], ['(adj, pull, push, g) => ({', '(adj, pull, push) => ({'], ['label, guide: g ?? guide, cursor', 'label, guide, cursor'], ['(e.shiftKey ? push : pull)?.();', 'if (ev.shiftKey) push(); else pull();'], ['click: (p, e = {}) => { if (ev.shiftKey) push()', 'click: (p, ev) => { if (ev.shiftKey) push()'], ['wheel: (d, e = {}) => adj(d > 0 ? 1 : -1, e),', 'wheel: (d, ev) => adj(d > 0 ? 1 : -1, !!ev.shiftKey),'],
      [/return knob\(\(d(?:, e)?\) => \{[^\n]*/g, (m) => m.replace(/knob\(\(d(?:, e)?\)/, 'knob((d, far)').replace(/e\.shiftKey \?/g, 'far ?')],
      ['function VALUE(d, obj) {', 'function VALUE(d, obj, prop) {'], ['const val = () => VALUE(this, obj);', "const prop = acts.flatMap((a) => a.b).find((x) => x.p && /toggle|adjust|assign/.test(x.cmd));\n    const val = () => VALUE(this, obj, prop);"],
      [/  const P = cp\.props;\n  const n = cp\.fgNodes[\s\S]*?\n}\n/, "  return prop ? cp.props.said(prop.cmd, prop.p) : '';\n}\n"]],
      hints: { ev: 'event?', 'duOn.n': 'text', 'running.i': 'int', 'constructor.cp': 'A380Cockpit!', 'A380Deck._ctl()': 'control?', 'press.a': 'int', 'pumped.i': 'int' },
      classes: { A380Deck: { extends: 'deck', skip: ['bind', '_exec', '_hookOutputs'], code: CLICKED, fields: { cp: 'A380Cockpit!', each: 'num[]', seen: 'num' } } } },
    { js: D + 'a380/a380xDisplays.js', skip: ['EXTRA'], patch: [own('ctl', 'pit'), [/\.deck\b/g, '.db']], hints: { '_baro.i': 'int' }, classes: { A380XDisplays: { skip: ['constructor', 'update', '_draw', 'clock', '_rmp', '_oit'], fields: { } } } },
  ],
  names: { fo: 'bool', G: 'pickgroup', acts: 'act[]', obj: 'text', inst: 'text' },
};
