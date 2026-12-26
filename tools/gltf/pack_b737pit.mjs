// Boeing 737-800 flight deck (FlightGear 737-800YV, GPL-2.0-or-later) -> assets/models/b737_pit.glb
// Source: https://github.com/YV3399/737-800YV (Models/ only, codeload tarball) in _dbg/fg737yv, .rgb -> .png by
// sgi2png.mjs, plus two wrapper XMLs written here: the cockpit (cockpit.xml) and the nose of the FG fuselage /
// cockpit windows (737-800.ac moved by the FG cockpit offset 18.32 m) as the flight-deck walls.
// Usage (repo root): node tools/gltf/pack_b737pit.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fg737yv');
fs.writeFileSync(path.join(SRC, 'Models/shell.xml'), '<?xml version="1.0"?>\n<PropertyList><path>737-800.ac</path><offsets><x-m>18.32</x-m></offsets></PropertyList>\n');
fs.writeFileSync(path.join(SRC, 'Models/pit737.xml'), '<?xml version="1.0"?>\n<PropertyList>\n <model><name>cockpit</name><path>cockpit.xml</path></model>\n <model><name>shell</name><path>shell.xml</path></model>\n</PropertyList>\n');
spawnSync('node', [path.join(ROOT, 'tools/gltf/sgi2png.mjs'), path.join(SRC, 'Models')], { stdio: 'inherit' });
process.chdir(ROOT);
process.argv = [process.argv[0], path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fg737yv', '--entry', 'Models/pit737.xml', '--acdir', '737-800YV',
  '--out', 'assets/models/b737_pit.glb',
  // the add-on EFB at the model origin, the rest of the exterior
  '--drop', String.raw`^cockpit\|(EFB|Btn|Circle\.007$)|^shell\|(?!fuselage$|windows\.int$|windows\.frame$)`,
  '--clip', String.raw`shell\|fuselage:z<5.6`,
  // static pedestal levers we animate (thrust, speedbrake, flap, start levers) + the shell parts the look restyles
  '--separate', String.raw`^pedestal\|(quadone|quadtwo|sbarm|flaparm|cutoffNo[12]_[01])$|^shell\||^flightdesk\|(sunshield\.002|Tube\.0(00|1[0-3]))$`,
  '--alpha', 'lettering',
  '--license', 'GPL-2.0-or-later, FlightGear Boeing 737-800YV authors (YV3399 / 737-800YV contributors), https://github.com/YV3399/737-800YV'];
await import(pathToFileURL(path.join(ROOT, 'tools/gltf/ac2glb.mjs')).href);
