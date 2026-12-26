// Boeing 777F (777-200F freighter) exterior from the FlightGear 777 family by Franck VMD
// (github.com/franck-vmd/Boeing-777-Flightgear, GPL-2.0) -> assets/models/b77f.glb (+ b77f-LICENSE.txt)
//
// Source (sparse raw downloads, the repo is 3.2 GB) in _dbg/fg777/777-VMD/:
//   Models/777-200F-v2.xml, Models/Liveries-F/777-200F.ac + the "11 AIR Turkish" livery (AFR2Turkish.xml: Turkish
//   Cargo, TC-LJL) baked in as the default skin; the other freighter repaints are runtime liveries
//   (tools/gltf/pack_liveries.mjs -> assets/liveries/b77f/).
// Same recipe as pack_b779.mjs: Models/b77f.xml = the model XML with only the airframe animations (gear, surfaces,
// slats, spoilers, reversers, fans, steering, bogies, main-deck cargo door "C30" = float[52]); cabin / galley /
// crew / ground services left out.
// Usage (repo root): node tools/gltf/pack_b77f.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fg777/777-VMD');
const LIV = path.join(SRC, 'Models/Liveries-F');
// AFR2Turkish.xml ("11 AIR Turkish" = Turkish Cargo): originals kept as AFR*_orig.png
const LIVERY = { 'AFR1.png': 'AFR1Turkish.png', 'AFR3.png': 'AFR3Turkish.png', 'AFR4.png': 'AFR4Turkish.png', 'AFR5.png': 'AFR5Turkish.png', 'AFR8.png': 'AFR8storme.png' };
for (const [dst, src] of Object.entries(LIVERY)) {
  const orig = path.join(LIV, dst.replace('.png', '_orig.png'));
  if (!fs.existsSync(orig)) fs.copyFileSync(path.join(LIV, dst), orig);
  fs.copyFileSync(path.join(LIV, src), path.join(LIV, dst));
}

let s = fs.readFileSync(path.join(SRC, 'Models/777-200F-v2.xml'), 'latin1').replace(/<!--[\s\S]*?-->/g, '');
const KEEPT = new Set(['rotate', 'translate', 'spin', 'select', '']);
// dropped: wing flex, pax / service doors (float 10-11, 26-29), APU doors, wc, crew, door-positions (RAT), lights
const SKIPP = /wingflexer|multiplay\/generic\/float\[(1[0-9]|2[0-9]|3[0-9]|7[3-4]|77|5[3-9]|6[2-9])\]|cabin|electrical|wipers|door-positions|airspeed-kt|fire-services|EVAC|oxygen|shake|groundspeed|gear-agl|services\//;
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
      } else if (tag === 'effect') keep = /glass|transparent/i.test(body);
      if (keep) kept++; else { ranges.push([start, re.lastIndex]); dropped++; }
      start = -1;
    }
  }
}
for (const [a, b] of ranges.reverse()) s = s.slice(0, a) + s.slice(b);
s = s.replace(/<condition>[\s\S]*?<\/condition>/g, '');
fs.writeFileSync(path.join(SRC, 'Models/b77f.xml'), s);
console.log('b77f.xml: kept', kept, 'dropped', dropped);

const CABIN = ['mur', 'mur.001', 'panneau mur', 'plancher', 'Sieges777200', 'galleycart', 'cafetiere1', 'cuvette', 'eau', 'eau wc', 'robinet', 'bouton poussoir', 'porte wc',
  'lumiere auto porte', 'lumiere auto porte eteint', 'spot ext', 'spote', 'spote.001', 'LHEngChrome1.001', 'Cube.002', 'wiperglace', 'redflash', 'greenflash', 'whiteflash',
  'whiteflash1', 'whiteflash2', 'Strobe01', 'Strobe02', 'Strobe03', 'Beacon01', 'Beacon02', 'portesouteD', 'portesouteG', 'HeliRat', 'HeliRat.001', 'HeliRat.002', 'Rat',
  'Plane', 'Cylinder.001']; // (main-deck roller floor: the hold is a dark box in B77FAircraft.js, seen through the open door)
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'),
  '--src', '_dbg/fg777/777-VMD', '--acdir', '777-VMD', '--entry', 'Models/b77f.xml',
  '--drop', `\\|(${CABIN.map(esc).join('|')}|porte automatique.*|cage[0-9].*|.*(Human|siege|flare|LND-on|taxi-on).*)$`,
  '--noatlas', '^AFR[0-9]+\\.png$',
  '--bigtex', '^AFR(1|6)\\.png$',
  '--opaque', '^AFR[0-9]+\\.png$',
  '--separate', '\\|(hublot|Fuselage|Wings|Wingsal|Wingsar|LHEngChrome|LHEngChrome1|Tail|redlight)$',
  '--fgtree',
  '--out', 'assets/models/b77f.glb',
  '--license', 'GPL-2.0, Franck VMD (FlightGear Boeing 777 family, 777-200F) - https://github.com/franck-vmd/Boeing-777-Flightgear',
  ...process.argv.slice(2),
], { cwd: ROOT, stdio: 'inherit' });
if (!process.argv.includes('--dump')) fs.writeFileSync(path.join(ROOT, 'assets/models/b77f-LICENSE.txt'), `assets/models/b77f.glb
Boeing 777F (777-200F freighter) exterior from the FlightGear Boeing 777 family by Franck VMD
(https://github.com/franck-vmd/Boeing-777-Flightgear, 777-VMD/Models/Liveries-F/777-200F.ac, Models/777-200F-v2.xml,
livery "11 AIR Turkish" = Turkish Cargo TC-LJL: Liveries-F/AFR1/3/4/5Turkish.png, AFR8storme.png),
(c) Franck VMD and the FlightGear 777 contributors.
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation records) by tools/gltf/ac2glb.mjs via tools/gltf/pack_b77f.mjs;
cabin / cargo-hold interior, crew, ground equipment and the flight deck are not included.
`);
