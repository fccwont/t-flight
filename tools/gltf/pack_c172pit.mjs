// Cessna 172 cabin + airframe from FlightGear c172p (github.com/c172p-team/c172p, GPL-2.0-or-later)
//   -> assets/models/c172_pit.glb (+ c172_pit-LICENSE.txt)
//
// Source: the default-branch tarball (codeload.github.com/c172p-team/c172p/tar.gz/refs/heads/master; NOT a git clone,
// the history is 1.5 GB), Models/ extracted to _dbg/fgc172/Models.
// 1. Models/pit.xml = Models/c172p.xml (c172-common.ac + all its animations: surfaces, prop, doors, gear...) with only
//    the steam-gauge C172P panel (Interior/Panel/c172p-panel/c172p.xml), the OAT and the pedals kept as sub-models
//    (no G1000 panel, floats, skis, bush kit, damage, effects, lights, sound).
// 2. ac2glb.mjs --nested-scope (c172p.xml animates the panel's Throttle / Mixture), drop the hand-held GPS, the FG light
//    volumes (procedural_light halos, landing / taxi cones), the 172RG gear panel and the walk-around hotspots; the exterior / cabin skins keep their resolution (--noatlas) and the
//    exterior skins' alpha channels (FG gloss / reflection masks, not cut-outs) are ignored (--opaque).
// Usage (repo root): node tools/gltf/pack_c172pit.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fgc172');
let s = fs.readFileSync(path.join(SRC, 'Models/c172p.xml'), 'latin1').replace(/<!--[\s\S]*?-->/g, '');
const keep = /<name>(c172p|OAT-object|PilotPedals|CoPilotPedals)<\/name>/;
const drop = new Set(['multiplay', 'nasal', 'sound', 'light', 'offsets']);
const re = /<(\/?)([A-Za-z_][\w.\-:]*)([^>]*?)(\/?)>/g;
const ranges = [];
let m, depth = 0, start = -1;
while ((m = re.exec(s))) {
  const close = !!m[1], self = !!m[4], tag = m[2];
  if (!close && !self) {
    if (depth === 1 && (tag === 'model' || drop.has(tag))) start = m.index;
    depth++;
  } else if (close) {
    depth--;
    if (depth === 1 && start >= 0 && (tag === 'model' || drop.has(tag))) {
      if (!(tag === 'model' && keep.test(s.slice(start, re.lastIndex)))) ranges.push([start, re.lastIndex]);
      start = -1;
    }
  }
}
for (const [a, b] of ranges.reverse()) s = s.slice(0, a) + s.slice(b);
fs.writeFileSync(path.join(SRC, 'Models/pit.xml'), s);
console.log('pit.xml:', (s.match(/<model>/g) || []).length, 'models,', (s.match(/<animation>/g) || []).length, 'animations');

execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'),
  '--src', '_dbg/fgc172', '--acdir', 'c172p', '--entry', 'Models/pit.xml', '--nested-scope',
  '--drop', '^(Garmin196|Gear)\\||HotSpot|Hotspot|BeaconOffX|\\|procedural_light$|\\|(landinglight|taxilight)$',
  '--noatlas', '^(fuselage|wing|tail|interior|panel)\\.png$',
  '--opaque', '^(fuselage|wing|tail)\\.png$', // (interior.png / panel.png alpha = real cut-outs: windows, holes)
  '--normals', 'fuselage.png=fuselage-normal.png,wing.png=wing-normal.png,tail.png=tail-normal.png,panel_parts.png=panel_parts-normal.png',
  '--out', 'assets/models/c172_pit.glb',
  '--license', 'GPL-2.0-or-later, the c172p team (FlightGear Cessna 172P: Models/c172-common.ac, Models/Interior) - https://github.com/c172p-team/c172p',
], { cwd: ROOT, stdio: 'inherit' });
fs.writeFileSync(path.join(ROOT, 'assets/models/c172_pit-LICENSE.txt'), `assets/models/c172_pit.glb
Cessna 172P cabin, instrument panel and airframe from the FlightGear c172p aircraft
(https://github.com/c172p-team/c172p, Models/c172-common.ac, Models/c172p.xml, Models/Interior/...),
(c) the c172p team (see their Thanks file / git history) and the FlightGear contributors.
Licence: GNU General Public License v2 or later (GPL-2.0-or-later), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation records) by tools/gltf/ac2glb.mjs via tools/gltf/pack_c172pit.mjs.
`);
