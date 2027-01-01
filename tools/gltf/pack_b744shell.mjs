// The room of the 747-400 flight deck: window frames, ceiling, side consoles, oxygen masks, lockers, seats, floor and door of the
// FlightGear Boeing 777 by Franck VMD (github.com/franck-vmd/Boeing-777-Flightgear, GPL-2.0) -> assets/models/b744_shell.glb
// The 747-400 of FlightGear (GPL-2.0 as well) has very good panels, but its room is only 247 flat faces without window frames. Both
// decks come from the same works and have almost the same measures: sim/aircraft/b744/b744Cockpit.js puts this room around the panels.
// Usage (repo root): node tools/gltf/pack_b744shell.mjs [--dump]
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(ROOT);
const extra = process.argv.slice(2);
process.argv = [process.argv[0], path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fg777/777-VMD', '--entry', 'Models/CockpitX/flightdeck-X9.xml', '--acdir', '777-VMD',
  '--out', 'assets/models/b744_shell.glb',
  // only the room itself: no panels, displays, yokes, throttles or glareshield of the 777, no closed sun shades
  '--drop', String.raw`^(?!interior\|)|^interior\|(Yoke.*|EFB_.*|PanelL\.wall\.EFBKnob.*|feuille.*|Brake_Press.*|FMC_R.*|GlareShield.*|InBoardDspl.*|Lettering_(FLP_R|GB)|MST_.*|Panel\.center_L|Panel\.main.*|PilotView.*|Plate\d|Shield.*|[RL]Hpedal|Border_FW_R|Gloves|FloodR.*|BoutonD\d|BoutonG\d|cockpit_Windows(G\.00[13]|D\.00[136]))$`,
  '--separate', String.raw`\|(cockpit_ORIGINAL|cockpit_Windows.*|Glassinterrieur.*|Glass[GD]interieur|cockpit_floor)$`,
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
  const OUT = path.join(ROOT, 'assets/models/b744_shell.glb');
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(OUT);
  // the first sheet is that of the walls, seats, consoles and the door (53 m2, 230 points per metre); the other ones belong to small
  // parts and are finer than anybody can see: half the size, a quarter of the memory
  const sharp = (await import('sharp')).default;
  for (const t of doc.getRoot().listTextures()) {
    const im = sharp(Buffer.from(t.getImage())), { width } = await im.metadata();
    if (width <= 2048 || t.getName() === 'atlas0a') continue;
    const half = im.resize(width >> 1);
    t.setImage(await (t.getMimeType() === 'image/webp' ? half.webp({ quality: 92, alphaQuality: 100, effort: 5 }) : half.jpeg({ quality: 90, chromaSubsampling: '4:4:4' })).toBuffer());
  }
  await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(POSITION|NORMAL)$/, patternTargets: /^(POSITION|NORMAL)$/, quantizationVolume: 'scene', quantizePosition: 16, quantizeNormal: 10 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(OUT, doc);
  console.log(`meshopt: ${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB`);
  fs.writeFileSync(path.join(ROOT, 'assets/models/b744_shell-LICENSE.txt'), `assets/models/b744_shell.glb
Room of the flight deck (window frames, ceiling, side consoles, seats, floor) for the Boeing 747-400, taken from the FlightGear
Boeing 777 family by Franck VMD (https://github.com/franck-vmd/Boeing-777-Flightgear, 777-VMD/Models/CockpitX/flightdeck.ac),
(c) Franck VMD and the FlightGear 777 contributors.
Licence: GNU General Public License v2 (GPL-2.0), https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Converted (geometry, textures) by tools/gltf/ac2glb.mjs via tools/gltf/pack_b744shell.mjs.
`);
}
