// Airbus A320 flight deck from the FlightGear A320-family (github.com/legoboyvdlp/A320-family, GPL-2.0)
// -> assets/models/a320_pit.glb (+ a320_pit-LICENSE.txt)
// Source: _dbg/fga320/src/Models/FlightDeck/a320.flightdeck.xml (res/fd_complete.ac: shell, glareshield + FCU + EFIS
// panels, main panel, pedestal, overhead, sidesticks, seats) + Models/Instruments (PFD / ND / ECAM / ISIS screen
// faces). Models/_pit.xml places it as A320-interior.xml does (x -16.474, z -0.095 in the A320-common frame, which
// itself sits +0.831 m up): the pit frame is the exterior's (a320.glb) frame: pit = (FG y, FG z, FG x)
//   ->  body = pit - (0, CGZ, CGX)  (A320Aircraft).
// The FG Nasal canvas displays (PFD / ND / E/WD / SD / ISIS / MCDU / DCDU) are not converted: a320Displays.js draws
// them live on the screen faces.
// Usage (repo root): node tools/gltf/pack_a320pit.mjs [--dump]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(ROOT);
fs.writeFileSync(path.join(ROOT, '_dbg/fga320/src/Models/_pit.xml'), `<?xml version="1.0"?>
<PropertyList>
  <path>empty.ac</path>
  <model><name>Flightdeck</name><path>Aircraft/A320-family/Models/FlightDeck/a320.flightdeck.xml</path>
    <offsets><x-m>-16.47411</x-m><y-m>-0.00015</y-m><z-m>0.73626</z-m></offsets></model>
</PropertyList>
`);
const extra = process.argv.slice(2);
process.argv = [process.argv[0], path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fga320/src', '--entry', 'Models/_pit.xml', '--acdir', 'A320-family',
  '--fgtree', '--fgonce', // FG scene-graph order (stick / lever chains; same-named groups wrap once)
  '--out', 'assets/models/a320_pit.glb',
  '--noatlas', String.raw`^(fd_main|fd_other|Main-Panel|Pedestal_low|Pedestal_up|ohpanel2-tex|fcu|VU11x)\.png$`,
  '--separate', String.raw`\|(exped)$`, // FCU EXPED button: no FG pick (own hit zone)
  '--license', 'GPL-2.0, the FlightGear A320-family authors (Josh Davidson / Octal450, Jonathan Redpath et al.), https://github.com/legoboyvdlp/A320-family',
  ...extra];
await import(pathToFileURL(path.join(ROOT, 'tools/gltf/ac2glb.mjs')).href);

if (!extra.includes('--dump')) {
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS, EXTMeshoptCompression } = await import('@gltf-transform/extensions');
  const { reorder, quantize } = await import('@gltf-transform/functions');
  const { MeshoptEncoder } = await import('meshoptimizer');
  await MeshoptEncoder.ready;
  const OUT = path.join(ROOT, 'assets/models/a320_pit.glb');
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(OUT);
  await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(POSITION|NORMAL)$/, patternTargets: /^(POSITION|NORMAL)$/, quantizationVolume: 'scene', quantizePosition: 16, quantizeNormal: 10 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(OUT, doc);
  console.log(`meshopt: ${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB`);
  fs.writeFileSync(path.join(ROOT, 'assets/models/a320_pit-LICENSE.txt'), `assets/models/a320_pit.glb
Airbus A320 flight deck from the FlightGear A320-family (https://github.com/legoboyvdlp/A320-family,
Models/FlightDeck/a320.flightdeck.xml + res/fd_complete.ac and textures, Models/Instruments screen faces: flight deck
shell, glareshield with FCU and EFIS control panels, main instrument panel, pedestal (MCDUs, thrust levers, engine
masters, radios), overhead panel, sidesticks, seats), (c) Josh Davidson (Octal450), Jonathan Redpath and the
FlightGear A320-family contributors.
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation / pick records) by tools/gltf/ac2glb.mjs via
tools/gltf/pack_a320pit.mjs; the Nasal canvas displays and sounds are not included (the displays are drawn live by
sim/aircraft/a320/a320Displays.js).
`);
}
