// C-17A flight deck from the FlightGear C-17 (github.com/FGMEMBERS/C-17, GPL-3.0) -> assets/models/c17_pit.glb
//   (+ c17_pit-LICENSE.txt)
//
// Source: the default-branch tarball (codeload.github.com/FGMEMBERS/C-17/tar.gz/refs/heads/master), only Models/ kept
// in _dbg/fgc17/Models (payload vehicles, liveries, pilots, cargo bay, lights left out).
// Models/pit.xml = the three flight-deck sub-models of Models/C-17.xml with their offsets: C-17-Cockpit.xml (deck shell,
// HUD glass, Instruments.xml: MFD bezels, ADI / ALT-ASI, gear lever, AFCS panel, CDUs, radios, clocks, trims...;
// Pedestal/Instruments.xml: throttle quadrant), Maindash/maindash.xml, Pedestal/pedestal.xml.
// Dropped: the FG MFD contents (radar-map AI blips, the textured PFD tapes: our live canvases go on the screen faces),
// the HUD glass (we draw our own combiners).
// Usage (repo root): node tools/gltf/pack_c17pit.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fgc17');
fs.writeFileSync(path.join(SRC, 'Models/pit.xml'), `<?xml version="1.0"?>
<PropertyList>
  <model><path>Models/Panels/Cockpit/C-17-Cockpit.xml</path></model>
  <model><path>Models/Panels/Cockpit/Maindash/maindash.xml</path>
    <offsets><x-m>1.5707</x-m><y-m>-0.077085</y-m><z-m>1.0013</z-m></offsets></model>
  <model><path>Models/Panels/Cockpit/Pedestal/pedestal.xml</path>
    <offsets><x-m>1.2971</x-m><y-m>-0.029434</y-m><z-m>0.33719</z-m></offsets></model>
</PropertyList>
`);
const extra = process.argv.slice(2);
execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'),
  '--src', '_dbg/fgc17', '--acdir', 'C-17', '--entry', 'Models/pit.xml',
  '--drop', '^(map|pfdb)\\||\\|hudglas1',
  '--separate', '\\|(EFIS\\.screen|lcd|c17-newouter)$',
  '--noatlas', '^(C-17-Cockpit|maindash)\\.png$',
  '--out', 'assets/models/c17_pit.glb',
  '--license', 'GPL-3.0, the FlightGear C-17 contributors (IAHM-COL et al.) - https://github.com/FGMEMBERS/C-17',
  ...extra,
], { cwd: ROOT, stdio: 'inherit' });
fs.writeFileSync(path.join(ROOT, 'assets/models/c17_pit-LICENSE.txt'), `assets/models/c17_pit.glb
C-17A Globemaster III flight deck (deck shell, main instrument panel, glareshield AFCS panel, instruments, centre
pedestal / throttle quadrant) from the FlightGear C-17 aircraft (https://github.com/FGMEMBERS/C-17, Models/Panels/...),
(c) the FlightGear C-17 contributors (IAHM-COL et al., see the repository history).
Licence: GNU General Public License v3 (GPL-3.0), https://www.gnu.org/licenses/gpl-3.0.html
Converted (geometry, textures, FlightGear animation records) by tools/gltf/ac2glb.mjs via tools/gltf/pack_c17pit.mjs.
The source of this conversion is the repository above.
`);
