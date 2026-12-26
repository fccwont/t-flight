// Airbus A320-200 (CFM56-5B) exterior from the FlightGear A320-family (github.com/legoboyvdlp/A320-family, GPL-2.0)
// -> assets/models/a320.glb (+ a320-LICENSE.txt)
//
// Source (sparse checkout, Models only) in _dbg/fga320/src/:
//   Models/A320-200-CFM.xml -> A320-common.xml (offsets z +0.83) -> Fuselage/fuselage.xml (res/A320-216.ac: airframe,
//   gear, doors, surfaces) + Fuselage/a320.cfm.xml (res/CFM56.ac, 2 x CFM56-5B), livery "Swiss (HB-JLS)" (the FG
//   default: Models/Liveries/CFM/4k/SWR-fuselage.png + 2k/SWR-engine.png; HB-JLS flies with the CFM56-5B4/P and the
//   wingtip fences this model shows).
// 1. Fuselage/_res/ = res/ with the Swiss skins copied over Fuse-Main.png / engine-CFM56.png (the names the .ac use).
// 2. Stripped XML copies (Models/_a320.xml, Fuselage/_fus.xml, Fuselage/_cfm.xml): airframe + engines only - no flight
//    deck (stage 2), particle effects, light sub-models (we draw our own), ground services, nasal; animations kept:
//    rotate / translate / spin / locked-track (gear side stays / drag struts / torque links) + named groups; dropped:
//    select (sharklet / wifi antennas / fast-fan disc: HB-JLS has fences, no antennas), pick, material.
// Usage (repo root): node tools/gltf/pack_a320.mjs [--dump]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fga320/src');
const MOD = path.join(SRC, 'Models');
const FUS = path.join(MOD, 'Fuselage');
const W = path.join(FUS, '_res');
fs.mkdirSync(W, { recursive: true });
for (const f of fs.readdirSync(path.join(FUS, 'res'))) fs.copyFileSync(path.join(FUS, 'res', f), path.join(W, f));
fs.copyFileSync(path.join(MOD, 'Liveries/CFM/4k/SWR-fuselage.png'), path.join(W, 'Fuse-Main.png'));
fs.copyFileSync(path.join(MOD, 'Liveries/CFM/2k/SWR-engine.png'), path.join(W, 'engine-CFM56.png'));

function strip(file, keepModel) {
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
          keep = ['rotate', 'translate', 'spin', 'locked-track', ''].includes(t) && !(t === '' && !/<name>/.test(body));
          if (/wiper|landing-light-pos|rat\//.test(body)) keep = t === 'rotate' || t === 'translate' || t === 'spin';
        } else if (tag === 'model') keep = keepModel(body);
        else if (tag === 'effect') keep = /glass/i.test(body);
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
fs.writeFileSync(path.join(FUS, '_fus.xml'), strip(path.join(FUS, 'fuselage.xml'), () => false).replace('res/A320-216.ac', '_res/A320-216.ac'));
fs.writeFileSync(path.join(FUS, '_cfm.xml'), strip(path.join(FUS, 'a320.cfm.xml'), () => false).replace('res/CFM56.ac', '_res/CFM56.ac'));
fs.writeFileSync(path.join(MOD, '_a320.xml'), `<?xml version="1.0"?>
<PropertyList>
  <path>empty.ac</path>
  <model><name>A320</name><path>Aircraft/A320-family/Models/Fuselage/_fus.xml</path><offsets><z-m>0.83109</z-m></offsets></model>
  <model><name>EnginesCFM</name><path>Aircraft/A320-family/Models/Fuselage/_cfm.xml</path><offsets><z-m>0.83109</z-m></offsets></model>
</PropertyList>
`);

execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'),
  '--src', '_dbg/fga320/src', '--acdir', 'A320-family', '--entry', 'Models/_a320.xml',
  '--drop', String.raw`\|(Sharklet|navglass\.sharklet|Antenna[12]|FanSpinningCFM56[LR])$`,
  '--noatlas', String.raw`^(Fuse-Main|engine-CFM56|Static-Elements|LandingGears)\.png$`,
  '--bigtex', String.raw`^Fuse-Main\.png$`,
  '--opaque', String.raw`^(Fuse-Main|engine-CFM56|Static-Elements|LandingGears)\.png$`,
  '--separate', String.raw`\|(Fuselage|Wings|WingtipFence|Hstabs(\.001)?)$`,
  '--fgtree', '--fgonce', // FG scene-graph order of the animation records (wheel spin / steering / oleo inner, leg retraction outer)
  '--out', 'assets/models/a320.glb',
  '--license', 'GPL-2.0, FlightGear A320-family authors (Josh Davidson / Octal450, Jonathan Redpath et al.) - https://github.com/legoboyvdlp/A320-family',
  ...process.argv.slice(2),
], { cwd: ROOT, stdio: 'inherit' });
if (!process.argv.includes('--dump')) fs.writeFileSync(path.join(ROOT, 'assets/models/a320-LICENSE.txt'), `assets/models/a320.glb
Airbus A320-200 (CFM56-5B) exterior from the FlightGear A320-family (https://github.com/legoboyvdlp/A320-family,
Models/A320-200-CFM.xml, Models/Fuselage/fuselage.xml + res/A320-216.ac, Models/Fuselage/a320.cfm.xml + res/CFM56.ac,
livery "Swiss (HB-JLS)" Models/Liveries/CFM/4k/SWR-fuselage.png + 2k/SWR-engine.png),
(c) the FlightGear A320-family authors (Josh Davidson / Octal450, Jonathan Redpath, legoboyvdlp et al.).
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation records) by tools/gltf/ac2glb.mjs via tools/gltf/pack_a320.mjs;
flight deck (a320_pit.glb), ground services, effects and light models are not included here.
`);
