// Airbus A380-800 flight deck from the FlightGear "A380-omega" (github.com/LincolnWorks-FlightGear/A380-omega, GPL-2.0
// since the 2015 relicensing - License/README; the deck XML headers still carry the older CC-BY-NC 3.0 notice of
// Tapaninen / Muraleedharan) -> assets/models/a380_pit.glb (+ a380_pit-LICENSE.txt)
// Source: _dbg/fga380/A380-omega-master/Models/FlightDeck (flightdeck.xml: shell, glareshield + FCU + EFIS panels,
// main / centre panels, overhead, pedestal with the KCCU / MFD / thrust levers, sidesticks, pedals, seats, brake gauge).
// A380.xml places flightdeck.xml at raw x 10.48, y -0.02, z 6.90 (minus the airframe offsets x 30, z 8.7): a wrapper
// XML (Models/_a380pit/pit.xml) gives the same offsets, so the pit frame is the exterior's (a380.glb) frame:
//   pit = (FG y, FG z, FG x)  ->  body = pit - (0, CGZ, CGX)  (A380Aircraft).
// The FG canvas / 3D PFD instruments (Models/Instruments/PFD, Nasal canvas ND / EWD / SD / MFD) are not converted:
// a380Displays.js draws the screens live on the FG display faces.
// Usage (repo root): node tools/gltf/pack_a380pit.mjs [--dump]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(ROOT);
const SRC = '_dbg/fga380/A380-omega-master';
fs.mkdirSync(path.join(SRC, 'Models/_a380pit'), { recursive: true });
fs.writeFileSync(path.join(SRC, 'Models/_a380pit/pit.xml'), `<?xml version="1.0"?>
<PropertyList>
  <model>
    <path>Aircraft/A380-omega/Models/FlightDeck/flightdeck.xml</path>
    <offsets><x-m>-19.52</x-m><y-m>-0.02</y-m><z-m>-1.80</z-m></offsets>
  </model>
</PropertyList>
`);
const extra = process.argv.slice(2);
process.argv = [process.argv[0], path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', SRC, '--entry', 'Models/_a380pit/pit.xml', '--acdir', 'A380-omega',
  '--fgtree', // FG scene-graph order (sidestick roll inside pitch; knob / lever chains)
  '--drop', String.raw`^PFD\|`, // the FG 3D PFD instrument (a380Displays.js draws the PFDs)
  '--out', 'assets/models/a380_pit.glb',
  // display faces without animations (PFDs, ISIS, clock) and the crew seats stay separate nodes (a380Cockpit: live screens, seat restyle)
  '--separate', String.raw`^(panel\|(Cube\.(233|237)|Plane\.01[34])|flightdeck\|Cube\.(009|010|011|012|022|023|412|413|415|416|417|418|421|424|425|426|427))$`,
  '--noatlas', String.raw`^(cockpit_[1-4]|overhead|center_console|dashboard|mcp|frame)\.png$`,
  '--license', 'GPL-2.0, the FlightGear A380-omega authors (N. Muraleedharan, Tapaninen, Toryx et al.), https://github.com/LincolnWorks-FlightGear/A380-omega',
  ...extra];
await import(pathToFileURL(path.join(ROOT, 'tools/gltf/ac2glb.mjs')).href);

// ---- post: EXT_meshopt_compression (positions 16 bit, normals 10 bit) + LICENSE
if (!extra.includes('--dump')) {
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS, EXTMeshoptCompression } = await import('@gltf-transform/extensions');
  const { reorder, quantize } = await import('@gltf-transform/functions');
  const { MeshoptEncoder } = await import('meshoptimizer');
  await MeshoptEncoder.ready;
  const OUT = path.join(ROOT, 'assets/models/a380_pit.glb');
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(OUT);
  await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(POSITION|NORMAL)$/, patternTargets: /^(POSITION|NORMAL)$/, quantizationVolume: 'scene', quantizePosition: 16, quantizeNormal: 10 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(OUT, doc);
  console.log(`meshopt: ${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB`);
  fs.writeFileSync(path.join(ROOT, 'assets/models/a380_pit-LICENSE.txt'), `assets/models/a380_pit.glb
Airbus A380-800 flight deck from the FlightGear "A380-omega" (https://github.com/LincolnWorks-FlightGear/A380-omega,
Models/FlightDeck/flightdeck.xml with fcu / glare / hud / inner / misc / ohp / panel / pedals / pedestal / brk:
flight deck shell, glareshield with FCU + EFIS control panels, main / centre panels, overhead, pedestal with KCCUs,
ECAM control panel, engine masters and thrust levers, sidesticks, rudder pedals, seats, brake / accumulator gauge),
(c) Narendran Muraleedharan (omega95), Tapaninen, Toryx and the A380-omega contributors.
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html - the
A380-omega was relicensed to GPL-2.0 on 2015-05-31 (A380-omega License/README); some flight-deck XML headers still
carry the earlier Creative Commons BY-NC 3.0 notice (Tapaninen, Muraleedharan 2014).
Converted (geometry, textures, FlightGear animation / pick records) by tools/gltf/ac2glb.mjs via
tools/gltf/pack_a380pit.mjs; the Nasal canvas displays, the 3D PFD instrument and sounds are not included (the
displays are drawn live by sim/aircraft/a380/a380Displays.js).
`);
}
