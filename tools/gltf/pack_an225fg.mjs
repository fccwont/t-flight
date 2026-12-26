// Antonov An-225 Mriya exterior from the FlightGear "AN-225-Mrija" (github.com/HerbyW/AN-225-Mrija, GPL-2.0)
// -> assets/models/an225fg.glb (+ an225fg-LICENSE.txt)
//
// Source (codeload tarball, Sounds removed) in _dbg/fgan225full/AN-225-Mrija-master/:
//   Models/AN-225-Mrija.xml + AN225-48.ac (one 2048 skin AN225-tx-001.png = the FG default livery "AN-225-Mrija",
//   UR-82060 Antonov Airlines blue / yellow), Models/Interior/interior.xml (hold lining + inner visor skin).
// Models/_an225/an225.xml = AN-225-Mrija.xml with only the airframe (+ the hold lining): no flight deck (an225_pit.glb),
// Buran / ICE / coach payload sub-models, stairs, ramps, chokes, effects, light sub-models (we draw our own), nasal;
// animations kept: rotate / translate / spin of the 7 + 7 main gear legs (32 wheels), 2 nose legs, gear doors, slats,
// Fowler flaps + covers + track fairings, spoilers, ailerons, elevators, 4 rudder sections, 6 fans, nose visor;
// dropped: material, select (gear hidden when stowed is done at runtime), range.
// Usage (repo root): node tools/gltf/pack_an225fg.mjs [--dump]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRCREL = '_dbg/fgan225full/AN-225-Mrija-master';
const SRC = path.join(ROOT, SRCREL);
const MOD = path.join(SRC, 'Models');
const W = path.join(MOD, '_an225');
fs.mkdirSync(W, { recursive: true });
for (const f of fs.readdirSync(MOD)) if (/\.(ac|png)$/i.test(f)) fs.copyFileSync(path.join(MOD, f), path.join(W, f));
for (const f of ['an-225interior-48b.ac', 'loadroom.png']) fs.copyFileSync(path.join(MOD, 'Interior', f), path.join(W, f));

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
const HOLD = !process.argv.includes('--nohold');
let x = strip(path.join(MOD, 'AN-225-Mrija.xml'), (b) => HOLD && /Interior\/interior\.xml/.test(b));
x = x.replace(/Aircraft\/AN-225-Mrija\/Models\/Interior\/interior\.xml/g, 'interior.xml');
fs.writeFileSync(path.join(W, 'an225.xml'), x);
fs.writeFileSync(path.join(W, 'interior.xml'), strip(path.join(MOD, 'Interior/interior.xml'), () => false));

const argv = process.argv.slice(2).filter((a) => a !== '--nohold');
execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'),
  '--src', SRCREL, '--acdir', 'AN-225-Mrija', '--entry', 'Models/_an225/an225.xml',
  '--drop', String.raw`\|(CP-Bulkheads|Engineer_corner|planchet|Plane)$`,
  '--noatlas', String.raw`^(AN225-tx-001|loadroom)\.png$`,
  '--bigtex', String.raw`^AN225-tx-001\.png$`,
  '--opaque', String.raw`^(AN225-tx-001|loadroom)\.png$`,
  '--fgtree',
  '--out', 'assets/models/an225fg.glb',
  '--license', 'GPL-2.0, FlightGear AN-225-Mrija authors (Herbert Wagner "HerbyW", firefly, eagle, Lee Elliott) - https://github.com/HerbyW/AN-225-Mrija',
  ...argv,
], { cwd: ROOT, stdio: 'inherit' });
if (!process.argv.includes('--dump')) fs.writeFileSync(path.join(ROOT, 'assets/models/an225fg-LICENSE.txt'), `assets/models/an225fg.glb
Antonov An-225 Mriya exterior from the FlightGear "AN-225-Mrija" (https://github.com/HerbyW/AN-225-Mrija,
Models/AN225-48.ac, Models/AN-225-Mrija.xml, Models/Interior/an-225interior-48b.ac, livery "AN-225-Mrija"
Models/AN225-tx-001.png), (c) Herbert Wagner (HerbyW) 2014-2016, firefly (3D model improvements), eagle (liveries),
Lee Elliott (original model).
Licence: GNU General Public License v2 or later (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation records) by tools/gltf/ac2glb.mjs via tools/gltf/pack_an225fg.mjs;
flight deck (assets/models/an225_pit.glb), payloads, stairs, effects and light models are not included.
`);
