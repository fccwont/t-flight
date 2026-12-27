// Antonov An-225 Mriya cockpit from the FlightGear "AN-225-Mrija" (github.com/HerbyW/AN-225-Mrija, GPL-2.0-or-later),
// driven by sim/aircraft/an225/an225FGDeck.js:
//   assets/models/an225_pit.glb   main panel + lower centre panel with their instruments (default cockpit)
//   assets/models/an225_deck.glb  the whole flight deck: panels, side consoles, seats, overhead, engineer desk, bulkheads
//                                 (?an225model=fg; the FG aircraft origin is the glb origin)
// Source: the same tarball as pack_an225fg.mjs (SGI .rgb textures -> png first: node tools/gltf/sgi2png.mjs <Models/Interior>).
// Usage (repo root): node tools/gltf/pack_an225deck.mjs [pit|deck]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = '_dbg/fgan225full/AN-225-Mrija-master', only = process.argv[2];
const CREDIT = 'GPL-2.0-or-later, Herbert Wagner (HerbyW), firefly, Lee Elliott - FlightGear AN-225-Mrija, https://github.com/HerbyW/AN-225-Mrija';
const run = (...a) => execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', SRC, '--acdir', 'AN-225-Mrija', '--license', CREDIT, ...a], { cwd: ROOT, stdio: 'inherit' });

if (only !== 'deck') run('--entry', 'Models/Interior/Panel/panel.xml',
  '--drop', String.raw`\|(Engineer|overhead|seat|seatblock|sides)$|^throttlebox\||^speed_ind\|group$`, // (the speed dial is in its file twice)
  '--noatlas', String.raw`^panel\.png$`, '--keepbox', '-1.3,-1.2,-0.6,1.3,0.45,0.9',
  '--out', 'assets/models/an225_pit.glb');

if (only !== 'pit') {
  // the interior and the panel under one root, the panel where AN-225-Mrija.xml puts it
  fs.writeFileSync(path.join(ROOT, SRC, 'Models/Interior/_deck.xml'), `<?xml version="1.0"?>
<PropertyList>
  <model>
    <path>interior.xml</path>
  </model>
  <model>
    <path>Panel/panel.xml</path>
    <offsets><x-m>-23.05</x-m><y-m>0.00</y-m><z-m>3.99</z-m></offsets>
  </model>
</PropertyList>
`);
  run('--entry', 'Models/Interior/_deck.xml',
    '--drop', String.raw`\|FrontCargoDoor|^speed_ind\|group$`,
    '--noatlas', String.raw`^(panel|Seat)\.png$`,
    '--separate', String.raw`\|(CP-Bulkheads|Engineer_corner|planchet|Center_panel|Engineer|overhead|panel|seat|seatblock|sides)$|^throttlebox\|base$`,
    '--out', 'assets/models/an225_deck.glb');
}
