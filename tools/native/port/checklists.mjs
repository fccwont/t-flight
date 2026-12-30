// checklists.mjs: takes the check lists of the browser game (sim/ui/checklist*.js) as they are at run time - texts, conditions and hints, with the
// values their functions hold - and writes them as JSON; checks.mjs makes rpp of it.
import inspector from 'node:inspector'; import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const root = process.cwd(), session = new inspector.Session(); session.connect();
const post = (m, p) => { let r; session.post(m, p, (e, x) => { if (e) throw new Error(JSON.stringify(e)); r = x; }); return r; };
// a copy of the module that gives everything away
const dir = path.join(root, '_dbg/civ/checks/src'); fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync('sim/ui').filter((n) => /^checklist.*\.js$/.test(n))) {
  let s = fs.readFileSync('sim/ui/' + f, 'utf8'); if (f === 'checklist.js') s += '\nexport { LISTS, ACTIONS, jetLists, jetActions, withAliases, b779Actions, b744Actions, an225Lists, an225Actions, concordeLists, concordeActions, a380Actions, a320Actions };\n';
  fs.writeFileSync(path.join(dir, f), s);
}
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
const all = {}; for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) Object.assign(all, await import(pathToFileURL(path.join(dir, f))));
const C = all, pick = { c172: () => [C.LISTS, C.ACTIONS], lj35: (v) => [C.withAliases(C.jetLists(v)), C.jetActions(v)], b737: (v) => [C.withAliases(C.jetLists(v)), C.jetActions(v)], a320: (v) => [C.a320Lists(v), C.a320Actions(v)], a380: (v) => [C.a380Lists(v), C.a380Actions(v)], b744: (v) => [C.b744Lists(v), C.b744Actions(v)],
  b779: (v) => [C.b779Lists(v), C.b779Actions(v)], b77f: (v) => [C.b779Lists(v), C.b779Actions(v)], concorde: (v) => [C.concordeLists(v), C.concordeActions(v)], an225: (v) => [C.an225Lists(v), C.an225Actions(v)], sr22: (v) => [C.sr22Lists(v), C.singleActions(v)], pa18: (v) => [C.pa18Lists(v), C.singleActions(v)], g115: (v) => [C.g115Lists(v), C.g115Actions(v)],
  cap10: (v) => [C.cap10Lists(v), C.cap10Actions(v)], ea300: (v) => [C.ea300Lists(v), C.ea300Actions(v)], g120tp: (v) => [C.g120tpLists(v), C.g120tpActions(v)], sf50: (v) => [C.sf50Lists(v), C.sf50Actions(v)], b58: (v) => [C.b58Lists(v), C.b58Actions(v)], b350: (v) => [C.b350Lists(v), C.b350Actions(v)], c402: (v) => [C.c402Lists(v), C.c402Actions(v)] };
// a function with what it holds
globalThis.__hold = null;
const held = (f) => {
  globalThis.__hold = f; const r = post('Runtime.evaluate', { expression: 'globalThis.__hold' }).result, P = post('Runtime.getProperties', { objectId: r.objectId, ownProperties: true }), out = {};
  const S = P.internalProperties?.find((x) => x.name === '[[Scopes]]'); if (S) for (const s of post('Runtime.getProperties', { objectId: S.value.objectId, ownProperties: true }).result) {
    if (!/Closure|Block|Module|Local/.test(s.value?.description || '')) continue; if (/Global/.test(s.value.description)) continue;
    for (const q of post('Runtime.getProperties', { objectId: s.value.objectId, ownProperties: true }).result) if (!(q.name in out) && q.value) { const v = q.value; out[q.name] = v.type === 'function' ? { fun: v.description.slice(0, 900) } : v.type === 'object' && v.subtype !== 'null' ? { obj: JSON.stringify(post('Runtime.callFunctionOn', { objectId: v.objectId, functionDeclaration: 'function(){try{return JSON.stringify(this)}catch(e){return ""}}', returnByValue: true }).result.value || '').slice(0, 4000) } : { v: v.value === undefined ? (v.unserializableValue ?? null) : v.value }; }
  }
  const src = f.toString(), used = {}; for (const [k, v] of Object.entries(out)) if (new RegExp('(?<![\\w$.])' + k.replace(/\$/g, '\\$') + '(?![\\w$])').test(src)) used[k] = v; return { src, held: used };
};
const R = {}; for (const id of Object.keys(pick)) {
  const spec = JSON.parse(fs.readFileSync(`native/data/aircraft/${id}.json`, 'utf8')), v = spec.vSpeeds || {}, [L, A] = pick[id](v);
  R[id] = { lists: L.map((l) => ({ name: l.name, items: l.items.map((it) => ({ what: it[0], goal: it[1], check: held(it[2]), hint: it[3] || '', guide: it[4] || '', act: A[`${it[0]}|${it[1]}`] ? held(A[`${it[0]}|${it[1]}`]) : null })) })) };
  console.log(id, R[id].lists.length, 'lists,', R[id].lists.reduce((a, l) => a + l.items.length, 0), 'items');
}
fs.writeFileSync('_dbg/civ/checks/lists.json', JSON.stringify(R)); process.exit(0);
