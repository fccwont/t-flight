// Airbus A380-800 exterior from the FlightGear "A380-omega" (github.com/LincolnWorks-FlightGear/A380-omega, GPL-2.0)
// -> assets/models/a380.glb (+ a380-LICENSE.txt)
//
// Source (codeload tarball, sounds / docs / databases removed) in _dbg/fga380/A380-omega-master/:
//   Models/A380.xml + a380.ac (airframe, <offsets> x -30 z -8.7), Models/trent900.xml/.ac (4 x Trent 900),
//   livery "Singapore Airlines" 9V-SKA (Models/Liveries/9V-5KA.png: the Trent 900 launch customer = the engine the
//   model carries; Emirates flies GP7200s).
// 1. 9V-5KA.png is copied over Liveries/F-WWDD.png (the name the .ac files reference) in a work copy (Models/_a380/).
// 2. Models/_a380/a380.xml = A380.xml with only the airframe + engines: no pushback, flight deck (stage 2), light
//    sub-models, effects, nasal; animations kept: rotate / translate / spin + named groups (gear, doors, slats / droop
//    nose, flaps + flap-track fairings, 16 spoilers, 6 ailerons, 4 elevators, THS, 2 rudders, fans, reversers);
//    dropped: material (livery switch), select.
// Usage (repo root): node tools/gltf/pack_a380.mjs [--dump]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fga380/A380-omega-master');
const MOD = path.join(SRC, 'Models');
const W = path.join(MOD, '_a380');
fs.mkdirSync(path.join(W, 'Liveries'), { recursive: true });
for (const f of fs.readdirSync(MOD)) if (/\.(ac|png)$/i.test(f)) fs.copyFileSync(path.join(MOD, f), path.join(W, f));
fs.copyFileSync(path.join(MOD, 'Liveries/9V-5KA.png'), path.join(W, 'Liveries/F-WWDD.png'));

function strip(file, keepModel) {
  let s = fs.readFileSync(file, 'latin1').replace(/<!--[\s\S]*?-->/g, '');
  const re = /<(\/?)([A-Za-z_][\w.\-:]*)([^>]*?)(\/?)>/g;
  const ranges = [];
  let m, depth = 0, start = -1, kept = 0, dropped = 0;
  while ((m = re.exec(s))) {
    const close = !!m[1], self = !!m[4], tag = m[2];
    if (!close && !self) {
      if (depth === 1 && !['path', 'offsets'].includes(tag)) start = m.index;
      depth++;
    } else if (close) {
      depth--;
      if (depth === 1 && start >= 0) {
        const body = s.slice(start, re.lastIndex);
        let keep = false;
        if (tag === 'animation') {
          const t = (body.match(/<type>\s*([^<]*?)\s*<\/type>/) || [, ''])[1];
          keep = ['rotate', 'translate', 'spin', ''].includes(t) && !(t === '' && !/<name>/.test(body));
        } else if (tag === 'model') keep = keepModel(body);
        else if (tag === 'effect') keep = /glass|transparent/i.test(body);
        if (keep) kept++; else { ranges.push([start, re.lastIndex]); dropped++; }
        start = -1;
      }
    }
  }
  for (const [a, b] of ranges.reverse()) s = s.slice(0, a) + s.slice(b);
  s = s.replace(/<condition>[\s\S]*?<\/condition>/g, '');
  console.log(path.basename(file), 'kept', kept, 'dropped', dropped);
  return s;
}
fs.writeFileSync(path.join(W, 'a380.xml'), strip(path.join(MOD, 'A380.xml'), (b) => /trent900/.test(b)).replace(/Aircraft\/A380-omega\/Models\/trent900\.xml/g, 'trent900.xml'));
fs.writeFileSync(path.join(W, 'trent900.xml'), strip(path.join(MOD, 'trent900.xml'), () => false));

execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'),
  '--src', '_dbg/fga380/A380-omega-master', '--acdir', 'A380-omega', '--entry', 'Models/_a380/a380.xml',
  '--noatlas', String.raw`^(F-WWDD|wing|tail|extra|landing-gears|rr_fan)\.png$`,
  '--bigtex', String.raw`^F-WWDD\.png$`,
  '--opaque', String.raw`^(F-WWDD|wing|tail|extra|rr_fan)\.png$`,
  '--separate', String.raw`\|(fuselage.*|belly|wingseg[LR]\..*|vstab|winglet\..*)$`,
  '--fgtree', // FG scene-graph order (wheel spin / bogie tilt / steering inner, leg retraction outer)
  '--out', 'assets/models/a380.glb',
  '--license', 'GPL-2.0, FlightGear A380-omega authors (Muraleedharan, Tapaninen, Toryx, Hamilton, Dalvi, Cunningham, Ampere) - https://github.com/LincolnWorks-FlightGear/A380-omega',
  ...process.argv.slice(2),
], { cwd: ROOT, stdio: 'inherit' });
if (!process.argv.includes('--dump')) fs.writeFileSync(path.join(ROOT, 'assets/models/a380-LICENSE.txt'), `assets/models/a380.glb
Airbus A380-800 exterior from the FlightGear "Advanced A380 for FlightGear" A380-omega
(https://github.com/LincolnWorks-FlightGear/A380-omega, Models/a380.ac, Models/A380.xml, Models/trent900.ac/.xml,
livery "Singapore Airlines" 9V-SKA Models/Liveries/9V-5KA.png), (c) the A380-omega authors (Narendran Muraleedharan
"omega95", Tapaninen, Toryx, Hamilton, Dalvi, Cunningham, Ampere).
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation records) by tools/gltf/ac2glb.mjs via tools/gltf/pack_a380.mjs;
flight deck, pushback tug, effects and light models are not included.
`);
