// The paints of the aircraft for the native game: node --import ./tools/native/browserless.mjs tools/native/paints.mjs
//   native/data/paints/list.txt   aircraft;paint;name;1 = the recording wears it;material=picture,...
// The pictures of the airliners stay in assets/liveries; the ones inside the models and of the fighters are written as jpg.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
import { LIVERIES, playerLiveries } from '../../sim/aircraft/liveries.js';
import { SKINS } from '../../sim/f22/skins.js';
const src = fs.readFileSync('sim/f22/skins.js', 'utf8'), PIC = new Function('return ' + /const PIC = (\{.*\});/.exec(src)[1])(), out = {};
const GLB = { b737: 'b737fg' };
for (const k of Object.keys(LIVERIES)) {
  const l = playerLiveries(k); if (l.length < 2) continue;
  out[k] = { glb: `assets/models/${GLB[k] || k}.glb`, paints: l.map((p) => ({ id: p.id, name: p.name.replace('FlightGear varsayılan', 'fabrika boyası'), files: Object.fromEntries(Object.entries(p.tex).map(([m, u]) => [m, 'assets/' + u.split('/assets/')[1]])) })) };
}
for (const k of Object.keys(PIC)) out[k] = { glb: `assets/models/${k}.glb`, paints: SKINS[k].map((p) => ({ id: p.id, name: p.name, files: p.id === 'default' ? {} : Object.fromEntries(Object.entries(PIC[k]).map(([m, part]) => [m, `assets/skins/${k}/${p.id}${part}.webp`]).filter(([, f]) => fs.existsSync(f))) })) };
fs.mkdirSync('native/data/paints', { recursive: true }); fs.writeFileSync('_dbg/out/paints.json', JSON.stringify(out));
const r = spawnSync('python', ['-I', 'tools/native/paints.py', '_dbg/out/paints.json'], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); console.log(r.stdout + r.stderr);
