// Boeing 747-400 flight deck from the FlightGear 747-400 (github.com/Gijsrooy/747-400, GPL-2.0)
// -> assets/models/b744_pit.glb (+ b744_pit-LICENSE.txt)
// Source: _dbg/fg744/747-400-main/Models/Cockpit (cockpit.xml + overhead.xml + Instruments: standby ASI / ADI / ALT,
// brake pressure, clocks, 3 CDUs). cockpit.xml carries its own FG <offsets> (x -25.60, z 2.65): the pit frame is the
// exterior's (b744.glb) frame:  pit = (FG y, FG z, FG x)  ->  body = pit - (0, CGZ, CGX)  (B744Aircraft).
// The FG Nasal canvas displays (PFD / ND / EICAS / CDU) are not converted: b744Displays.js draws them live on the
// screen faces. Static switches without FG picks (window heat, yaw dampers, IRS, wing / storm lights, EEC, VNAV...)
// stay separate nodes so b744Deck.js can give them hit zones.
// Usage (repo root): node tools/gltf/pack_b744pit.mjs [--dump]
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(ROOT);
const extra = process.argv.slice(2);
process.argv = [process.argv[0], path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fg744/747-400-main', '--entry', 'Models/Cockpit/cockpit.xml', '--acdir', '747-400',
  '--fgtree', // FG scene-graph order (yoke: wheel roll inside the column pitch; knob / lever chains)
  '--out', 'assets/models/b744_pit.glb',
  // the two big panel textures (main / centre panels, overhead: 2048 px with small legends) keep full resolution
  '--noatlas', String.raw`^(cockpit|overhead)\.png$`,
  '--separate', String.raw`\|(cockpitshell|cockpit\.windows|pedestal(\.002)?|yoke_base|Circle\.003_1|ohpanel|cdu[123]\.screen|ScreenBackground|windowheat\..*|yawdamper\..*|irs\.[lcr]|light\.(wing|storm|dome|glare\.panel|ind)|eec\.\d\.(l|u|cover)|btn\.vnav|btn\.eicas\.(hyd|ecs)|stby\.(alt|ai)\.knob|starter\.sel\.\d|sw\.fltdkdoor|recirc\..*|gasper\..*|humid\..*|trim\.air\..*|cargoheat\..*|outflow\..*|landingalt\.selector|pack\.rst\..*|zone\.rst\..*|fire\.apu|fire\.cargo\..*|EVAC)$`,
  '--license', 'GPL-2.0, the FlightGear Boeing 747-400 authors (Gijs de Rooy et al.), https://github.com/Gijsrooy/747-400',
  ...extra];
await import(pathToFileURL(path.join(ROOT, 'tools/gltf/ac2glb.mjs')).href);

// ---- post: EXT_meshopt_compression (positions 16 bit, normals 10 bit; UVs float for the scrolling digit drums) + LICENSE
if (!extra.includes('--dump')) {
  const fs = await import('node:fs');
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS, EXTMeshoptCompression } = await import('@gltf-transform/extensions');
  const { reorder, quantize } = await import('@gltf-transform/functions');
  const { MeshoptEncoder } = await import('meshoptimizer');
  await MeshoptEncoder.ready;
  const OUT = path.join(ROOT, 'assets/models/b744_pit.glb');
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(OUT);
  await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(POSITION|NORMAL)$/, patternTargets: /^(POSITION|NORMAL)$/, quantizationVolume: 'scene', quantizePosition: 16, quantizeNormal: 10 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(OUT, doc);
  console.log(`meshopt: ${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB`);
  fs.writeFileSync(path.join(ROOT, 'assets/models/b744_pit-LICENSE.txt'), `assets/models/b744_pit.glb
Boeing 747-400 flight deck from the FlightGear Boeing 747-400 (https://github.com/Gijsrooy/747-400,
Models/Cockpit/cockpit.xml with overhead.xml and Models/Cockpit/Instruments: flight deck shell, glareshield + MCP,
main / centre panels, overhead, control stand with the four thrust levers, CDUs, radios, standby instruments,
yokes, seats), (c) Gijs de Rooy and the FlightGear 747-400 contributors.
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation / pick records) by tools/gltf/ac2glb.mjs via
tools/gltf/pack_b744pit.mjs; the Nasal canvas displays and sounds are not included (the displays are drawn live by
sim/aircraft/b744/b744Displays.js).
`);
}
