// Boeing 777-9 (777X) flight deck from the FlightGear 777 family by Franck VMD (github.com/franck-vmd/Boeing-777-Flightgear,
// GPL-2.0) -> assets/models/b779_pit.glb (+ b779_pit.LICENSE.txt)
// Source (sparse raw fetch, only what Models/CockpitX/flightdeck-X9.xml references: CockpitX + InstrumentsX parts and
// textures; no EFB / Nasal / sounds) in _dbg/fg777/777-VMD/ (_dbg/fg777/fetch.mjs walks the XML <path>/<texture> and
// .ac texture references through the GitHub raw files).
// The entry XML keeps its FG <offsets> (x -28.8 m), so the pit frame is the exterior's (b779.glb) frame:
//   pit = (FG y, FG z, FG x)  ->  body = pit - (0, CGZ, CGX)  (B779Aircraft).
// Usage (repo root): node tools/gltf/pack_b779pit.mjs [--dump]
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(ROOT);
const extra = process.argv.slice(2);
process.argv = [process.argv[0], path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fg777/777-VMD', '--entry', 'Models/CockpitX/flightdeck-X9.xml', '--acdir', '777-VMD',
  '--out', 'assets/models/b779_pit.glb',
  // FG 3D-layered displays (PFD tapes / needles, EICAS N1 / EGT dials, flap / gear / pressurisation symbology, ISFD,
  // HUD symbology): drawn live by b779Displays.js on the screen faces instead; the display power-off covers, EFBs
  '--drop', String.raw`^PFD[12]\|(?!EFIS\.screenfond$)|^(N1|EGT|FlapGear|pressu)\||^UEICAS\|(apu|background|Gr-on\.001|Plane\.012|tatlabel|Display_1\.00[234]|Power\.off.*|EFIS\.screenoff)$|^STDBY AI\|(AI|AI\.001|Bank_ind|Display_1.*|Plane\.028|Roll\.needle|Slip\.needle)$|^hud1?\|(?!hudholder|rond|vitre)|^MFD\|MFD\.(screenoff|effect)$|^interior\|(EFB_.*|PanelL\.wall\.EFBKnob.*)$`,
  // screen faces (live canvases), the deck shell / glareshield / windows the look pass restyles: own nodes
  '--separate', String.raw`\|(EFIS\.screenfond|EFIS\.screen|ND\.screen[LR]|Display_1(\.001)?|MFD\.screen(\.001)?|StbyAI\.screenoff(\.001)?|CDuscreen|CDuscreen\.effet|cockpit_ORIGINAL|cockpit_Windows.*|Glassinterrieur.*|Shield|Shield_Bottom_Tray|cockpit_floor|Panel\.main.*|vitreL|vitreR|hudholder.*|Pedestal\.OK)$`,
  '--license', 'GPL-2.0, Franck VMD and the FlightGear Boeing 777 authors, https://github.com/franck-vmd/Boeing-777-Flightgear',
  ...extra];
await import(pathToFileURL(path.join(ROOT, 'tools/gltf/ac2glb.mjs')).href);

// ---- post: EXT_meshopt_compression (positions 16 bit over the whole deck, normals 10 bit; UVs stay float: the
// scrolling FG drums / tapes move map.offset, KHR_texture_transform would fight that) + LICENSE
if (!extra.includes('--dump')) {
  const fs = await import('node:fs');
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS, EXTMeshoptCompression } = await import('@gltf-transform/extensions');
  const { reorder, quantize } = await import('@gltf-transform/functions');
  const { MeshoptEncoder } = await import('meshoptimizer');
  await MeshoptEncoder.ready;
  const OUT = path.join(ROOT, 'assets/models/b779_pit.glb');
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(OUT);
  await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(POSITION|NORMAL)$/, patternTargets: /^(POSITION|NORMAL)$/, quantizationVolume: 'scene', quantizePosition: 16, quantizeNormal: 10 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(OUT, doc);
  console.log(`meshopt: ${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB`);
  fs.writeFileSync(path.join(ROOT, 'assets/models/b779_pit-LICENSE.txt'), `assets/models/b779_pit.glb
Boeing 777-9 (777X) flight deck from the FlightGear Boeing 777 family by Franck VMD
(https://github.com/franck-vmd/Boeing-777-Flightgear, 777-VMD/Models/CockpitX/flightdeck-X9.xml with its CockpitX /
InstrumentsX parts: flight deck shell, glareshield + MCP, overhead, pedestal, CDUs, radios, display units, standby
instruments, HUDs, yokes, seats), (c) Franck VMD and the FlightGear 777 contributors.
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures, FlightGear animation / pick records) by tools/gltf/ac2glb.mjs via
tools/gltf/pack_b779pit.mjs; the EFB tablets, Nasal canvas displays and sounds are not included (the displays are
drawn live by sim/aircraft/b779/b779Displays.js).
`);
}
