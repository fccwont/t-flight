// Boeing 777-9 (777X) exterior from the FlightGear 777 family by Franck VMD (github.com/franck-vmd/Boeing-777-Flightgear,
// GPL-2.0) -> assets/models/b779.glb (+ b779-LICENSE.txt)
//
// Source (sparse: only what the 777-9 exterior needs; the repo is 3.2 GB) in _dbg/fg777/777-VMD/:
//   Models/777-X9-v2.xml, Models/Liveries-X9/777-X9.ac + the "6 BOEING BLEU" livery textures (AFR2BOBB.xml: Boeing
//   house colours of the 777X flight-test fleet).
// 1. The livery's textures are copied over the default (Air France) names the .ac references.
// 2. Models/b779.xml = 777-X9-v2.xml with only the airframe: no sub-models (flight deck, cabin seats, crew, ground
//    services, effects), no nasal / sound; animations kept: rotate / translate / spin / select of the airframe (gear,
//    doors, surfaces, slats, spoilers, folding wingtips, reversers, fans, steering, bogies) + the named groups; dropped:
//    material, pick, wing-flex, cabin doors / interior lights.
// 3. ac2glb.mjs: cabin interior objects (walls, galleys, bins...) and the engine plumbing under the cowls left out.
// Usage (repo root): node tools/gltf/pack_b779.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fg777/777-VMD');
const LIV = path.join(SRC, 'Models/Liveries-X9');
// AFR2BOBB.xml ("6 BOEING BLEU")
const LIVERY = { 'AFR1.png': 'AFR1BOBB.png', 'AFR3.png': 'AFR3BOBB.png', 'AFR4.png': 'AFR4BOBB.png', 'AFR5.png': 'AFR5BOBL.png', 'AFR8.png': 'AFR8BOB.png', 'AFR1rac.png': 'AFR1BOBBrac.png' };
for (const [dst, src] of Object.entries(LIVERY)) if (fs.existsSync(path.join(LIV, src))) fs.copyFileSync(path.join(LIV, src), path.join(LIV, dst));

let s = fs.readFileSync(path.join(SRC, 'Models/777-X9-v2.xml'), 'latin1').replace(/<!--[\s\S]*?-->/g, '');
const KEEPT = new Set(['rotate', 'translate', 'spin', 'select', '']);
const SKIPP = /wingflexer|multiplay\/generic\/float\[(1[0-1]|2[0-9]|3[0-9]|7[3-4]|77|5[3-4]|58|59|57)\]|cabin|electrical|wipers|door-positions|airspeed-kt|fire-services|EVAC|oxygen|shake|groundspeed|gear-agl/;
const re = /<(\/?)([A-Za-z_][\w.\-:]*)([^>]*?)(\/?)>/g;
const ranges = [];
let m, depth = 0, start = -1;
let kept = 0, dropped = 0;
while ((m = re.exec(s))) {
  const close = !!m[1], self = !!m[4], tag = m[2];
  if (!close && !self) {
    if (depth === 1 && tag !== 'path') start = m.index;
    depth++;
  } else if (close) {
    depth--;
    if (depth === 1 && start >= 0) {
      const body = s.slice(start, re.lastIndex);
      let keep = false;
      if (tag === 'animation') {
        const t = (body.match(/<type>\s*([^<]*?)\s*<\/type>/) || [, ''])[1];
        const props = [...body.matchAll(/<property>\s*([^<]*?)\s*<\/property>/g)].map((q) => q[1]).join(' ');
        keep = KEEPT.has(t) && !SKIPP.test(props) && !(t === '' && !/<name>/.test(body));
        // folding wingtips: no engine-running condition (we drive them ourselves)
        if (keep && /BaileD|BaileG/.test(body)) keep = true;
      } else if (tag === 'effect') keep = /glass|transparent/i.test(body);
      if (keep) kept++; else { ranges.push([start, re.lastIndex]); dropped++; }
      start = -1;
    }
  }
}
for (const [a, b] of ranges.reverse()) s = s.slice(0, a) + s.slice(b);
s = s.replace(/<condition>[\s\S]*?<\/condition>/g, ''); // FG conditions (engine running, power) are ours to apply
fs.writeFileSync(path.join(SRC, 'Models/b779.xml'), s);
console.log('b779.xml: kept', kept, 'dropped', dropped);

const CABIN = ['mur', 'cloison', 'galleycart', 'cafetiere1', 'bar', 'bouteilleN', 'bouteilleT', 'coca', 'fanta', 'verre', 'plancher', 'plancher eclairage', 'plafond',
  'rideau', 'sortiewc', 'sortiewclumiere', 'placar', 'lumiere auto porte', 'lumiere auto porte eteint', 'portecloison2', 'portecloison4', 'portecloison5', 'spot ext',
  'LHEngChrome1.001', 'Cube.002', 'wiperglace', 'redflash', 'greenflash', 'whiteflash', 'whiteflash1', 'whiteflash2', 'Strobe01', 'Strobe02', 'Strobe03', 'Beacon01', 'Beacon02'];
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'),
  '--src', '_dbg/fg777/777-VMD', '--acdir', '777-VMD', '--entry', 'Models/b779.xml',
  '--drop', `\\|(${CABIN.map(esc).join('|')}|porte automatique.*|.*(Human|siege|flare).*)$`,
  '--noatlas', '^AFR[0-9]+(rac)?\\.png$',
  '--bigtex', '^AFR(1|6)\\.png$',
  '--opaque', '^AFR[0-9]+(rac)?\\.png$',
  '--separate', '\\|(glassehublot|Fuselage|Wings|Wingsal|Wingsar|LHEngChrome|LHEngChrome1|Tail|redlight)$',
  '--fgtree', // FG scene-graph order of the animation records (gear groups outer, wheel spin / bogie tilt inner)
  '--out', 'assets/models/b779.glb',
  '--license', 'GPL-2.0, Franck VMD (FlightGear Boeing 777 family, 777-X9) - https://github.com/franck-vmd/Boeing-777-Flightgear',
  ...process.argv.slice(2),
], { cwd: ROOT, stdio: 'inherit' });
if (!process.argv.includes('--dump')) fs.writeFileSync(path.join(ROOT, 'assets/models/b779-LICENSE.txt'), `assets/models/b779.glb
Boeing 777-9 (777X) exterior from the FlightGear Boeing 777 family by Franck VMD
(https://github.com/franck-vmd/Boeing-777-Flightgear, 777-VMD/Models/Liveries-X9/777-X9.ac, Models/777-X9-v2.xml,
livery "BOEING BLEU" textures), (c) Franck VMD and the FlightGear 777 contributors.
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation records) by tools/gltf/ac2glb.mjs via tools/gltf/pack_b779.mjs;
cabin interior, crew, ground equipment and the flight deck are not included.
`);
