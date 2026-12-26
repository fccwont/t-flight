// Boeing 737-800 exterior from the FlightGear 737-800YV (github.com/YV3399/737-800YV, GPL-2.0) -> assets/models/b737fg.glb
// (+ b737fg-LICENSE.txt). The real airline repaints of Models/Liveries-800 (THY, AJet, Pegasus, SunExpress, Corendon...)
// are made for this model's UV layout (one 2048 skin "737-800.png": fuselage, doors, fin, engines, winglets) and are
// swapped in at runtime by sim/aircraft/liveries.js (packed by pack_liveries.mjs).
//
// Source (Models/ only, codeload tarball, .rgb -> .png by sgi2png.mjs: same checkout as pack_b737pit.mjs) in _dbg/fg737yv.
// Stripped XML copies (_ext.xml, _LWing.xml ...): airframe only - no cockpit (b737_pit.glb), passenger seats, pushback,
// lights (we draw our own), effects, services; animations kept: rotate / translate / spin (flaps, slats, Krueger flaps,
// spoilers, ailerons, elevators, rudder, gear with oleos / links / doors, wheels, fans, reversers, doors); dropped:
// select (split-scimitar winglets, light models), material, pick, shader. Blended winglets (.002) as on every Turkish
// 737-800 livery.
// Usage (repo root): node tools/gltf/pack_b737fg.mjs [--dump]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MOD = path.join(ROOT, '_dbg/fg737yv/Models');
const KEEP_MODELS = new Set(['LeftWing', 'RightWing', 'NoseGear', 'VertStab', 'HorzStab', 'Winglet2']);

function strip(file, keepModel = () => false) {
  let s = fs.readFileSync(file, 'latin1').replace(/<!--[\s\S]*?-->/g, '');
  const re = /<(\/?)([A-Za-z_][\w.\-:]*)([^>]*?)(\/?)>/g;
  const ranges = [];
  let m, depth = 0, start = -1, kept = 0, dropped = 0;
  while ((m = re.exec(s))) {
    const close = !!m[1], self = !!m[4], tag = m[2];
    if (!close && !self) {
      if (depth === 1 && !['path', 'offsets', 'name'].includes(tag)) start = m.index;
      depth++;
    } else if (close) {
      depth--;
      if (depth === 1 && start >= 0) {
        const body = s.slice(start, re.lastIndex);
        let keep = false;
        if (tag === 'animation') {
          const t = (body.match(/<type>\s*([^<]*?)\s*<\/type>/) || [, ''])[1];
          keep = ['rotate', 'translate', 'spin'].includes(t);
        } else if (tag === 'model') keep = keepModel(body);
        else if (tag === 'effect') keep = /Effects\/glass/i.test(body);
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

const SUB = { LeftWing: 'LWing.xml', RightWing: 'RWing.xml', NoseGear: 'NoseGear.xml', VertStab: 'VertStab.xml', HorzStab: 'HorzStab.xml', Winglet2: 'winglet2.xml' };
for (const f of Object.values(SUB)) fs.writeFileSync(path.join(MOD, '_' + f), strip(path.join(MOD, f)));
let top = strip(path.join(MOD, '737-800.xml'), (body) => KEEP_MODELS.has((body.match(/<name>\s*([^<]*?)\s*<\/name>/) || [])[1]));
for (const f of Object.values(SUB)) top = top.replace(new RegExp(`Models/${f.replace('.', '\\.')}<`, 'i'), `Models/_${f}<`);
fs.writeFileSync(path.join(MOD, '_ext.xml'), top);

execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'),
  '--src', '_dbg/fg737yv', '--acdir', '737-800YV', '--entry', 'Models/_ext.xml',
  // split-scimitar winglets, interior (floor, cabin), the inner window panes (seen from the cabin only)
  '--drop', String.raw`\|(lhwinglet\.001|rhwinglet\.001|floor|windows\.int|rearwindows\.int)$`,
  '--noatlas', String.raw`^(737-800|newwings|Fairing|HorzStab)\.png$`,
  '--opaque', String.raw`^(737-800|newwings|Fairing|HorzStab|gear|mainwheel)\.png$`,
  '--fgtree', '--fgonce',
  '--out', 'assets/models/b737fg.glb',
  '--license', 'GPL-2.0, FlightGear Boeing 737-800YV authors (YV3399 / 737-800YV contributors) - https://github.com/YV3399/737-800YV',
  ...process.argv.slice(2),
], { cwd: ROOT, stdio: 'inherit' });
if (!process.argv.includes('--dump')) fs.writeFileSync(path.join(ROOT, 'assets/models/b737fg-LICENSE.txt'), `assets/models/b737fg.glb
Boeing 737-800 exterior from the FlightGear 737-800YV (https://github.com/YV3399/737-800YV, Models/737-800.xml +
737-800.ac, LWing / RWing / NoseGear / HorzStab / VertStab / winglet2), (c) the FlightGear 737-800YV / 737 authors
(YV3399 et al.). Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation records) by tools/gltf/ac2glb.mjs via tools/gltf/pack_b737fg.mjs;
flight deck (b737_pit.glb), cabin, ground services, effects and light models are not included here.
Airline liveries: assets/liveries/ (CREDITS.txt).
`);
