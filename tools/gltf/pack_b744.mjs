// Boeing 747-400 exterior from the FlightGear 747-400 (github.com/Gijsrooy/747-400, GPL-2.0)
// -> assets/models/b744.glb (+ b744-LICENSE.txt)
//
// Source (codeload tarball, sounds removed) in _dbg/fg744/747-400-main/:
//   Models/747-400.xml + 747-400.ac, Models/GE_CF6-80C2B1F.xml/.ac (4 x CF6-80C2B1F), livery "KLM Royal Dutch
//   Airlines" (Models/Liveries/KLM.png, PH-BFT "City of Tokyo" - the most detailed of the two skins: panel lines,
//   doors, placards; KLM's 747-400s flew with the CF6-80C2, the engine the model carries).
// 1. KLM.png is copied over BOE.png (the name the .ac files reference) in a work copy (Models/_b744/).
// 2. Models/b744.xml = 747-400.xml with only the airframe + the 4 engines: no pushback, flight deck (next stage),
//    effects (tyre smoke, contrails, fire, fuel dump), light sub-models (we draw our own), nasal; animations kept:
//    rotate / translate / spin of gear, doors, surfaces, Kruegers, flaps, spoilers, fans, reversers + named groups;
//    dropped: wing flex (JSBSim wing forces), material, pick, select (engine fire / lights).
// Usage (repo root): node tools/gltf/pack_b744.mjs [--dump]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fg744/747-400-main');
const MOD = path.join(SRC, 'Models');
const W = path.join(MOD, '_b744');
fs.mkdirSync(W, { recursive: true });
for (const f of fs.readdirSync(MOD)) if (/\.(ac|png)$/i.test(f)) fs.copyFileSync(path.join(MOD, f), path.join(W, f));
fs.copyFileSync(path.join(MOD, 'Liveries/KLM.png'), path.join(W, 'BOE.png'));

function strip(file, keepModel) {
  let s = fs.readFileSync(file, 'latin1').replace(/<!--[\s\S]*?-->/g, '');
  const re = /<(\/?)([A-Za-z_][\w.\-:]*)([^>]*?)(\/?)>/g;
  const ranges = [];
  let m, depth = 0, start = -1, kept = 0, dropped = 0;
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
          const props = [...body.matchAll(/<property[^>]*>\s*([^<]*?)\s*<\/property>/g)].map((q) => q[1]).join(' ');
          keep = ['rotate', 'translate', 'spin', ''].includes(t) && !/forces\/wing|doors\/(cockpit|lav)/.test(props) && !(t === '' && !/<name>/.test(body));
          if (t === 'spin' || t === 'translate') keep = keep || /alias=/.test(body);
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
fs.writeFileSync(path.join(W, 'b744.xml'), strip(path.join(MOD, '747-400.xml'), (b) => /GE_CF6/.test(b)).replace(/Aircraft\/747-400\/Models\/GE_CF6-80C2B1F\.xml/g, 'GE_CF6-80C2B1F.xml'));
fs.writeFileSync(path.join(W, 'GE_CF6-80C2B1F.xml'), strip(path.join(MOD, 'GE_CF6-80C2B1F.xml'), () => false));

execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'),
  '--src', '_dbg/fg744/747-400-main', '--acdir', '747-400', '--entry', 'Models/_b744/b744.xml',
  '--drop', '\\|(cockpitdoor|lav1door1|lav1door1\\.003|lav1door2|lav2door1|lav2door2)$',
  '--noatlas', '^(BOE|747-400_(wingtop|wingbottom|misc|engine))\\.png$',
  '--bigtex', '^BOE\\.png$',
  '--opaque', '^(BOE|747-400_.*)\\.png$',
  '--separate', '\\|(fuselage.*|wing_(left|right)\\.[123].*|vstab|winglet_.*)$',
  '--fgtree', // FG scene-graph order of the animation records (wheel spin / bogie tilt / steering inner, leg retraction outer)
  '--out', 'assets/models/b744.glb',
  '--license', 'GPL-2.0, FlightGear Boeing 747-400 authors - https://github.com/Gijsrooy/747-400',
  ...process.argv.slice(2),
], { cwd: ROOT, stdio: 'inherit' });
if (!process.argv.includes('--dump')) fs.writeFileSync(path.join(ROOT, 'assets/models/b744-LICENSE.txt'), `assets/models/b744.glb
Boeing 747-400 exterior from the FlightGear Boeing 747-400 (https://github.com/Gijsrooy/747-400, Models/747-400.ac,
Models/747-400.xml, Models/GE_CF6-80C2B1F.ac/.xml, livery "KLM Royal Dutch Airlines" Models/Liveries/KLM.png),
(c) the FlightGear 747-400 authors (Gijs de Rooy et al.).
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation records) by tools/gltf/ac2glb.mjs via tools/gltf/pack_b744.mjs;
flight deck, pushback tug, effects and light models are not included.
`);
