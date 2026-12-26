// Bakes the landmark models: node tools/earth/landmarks/bake.mjs [id…]  (no ids = all)
//   scenery/earth/landmarks/<id>.near.lm.gz, <id>.far.lm.gz, catalog.json (position, clear ring, sources), CREDITS.txt
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { bakeAO, pack } from './kit.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = path.resolve(HERE, '../../../scenery/earth/landmarks');
const MODELS = JSON.parse(fs.readFileSync(path.join(HERE, 'models.json'), 'utf8'));
const only = process.argv.slice(2).filter((a) => a[0] !== '-'), fast = process.argv.includes('--fast');
const catF = path.join(OUT, 'catalog.json'), cat = fs.existsSync(catF) ? JSON.parse(fs.readFileSync(catF, 'utf8')) : { version: 1, landmarks: [] };
const list = [];
for (const file of MODELS) {
  const mod = await import(pathToFileURL(path.join(HERE, file))); const { meta } = mod, old = cat.landmarks.find((l) => l.id === meta.id);
  if (only.length && !only.includes(meta.id)) { if (old) list.push(old); continue; }
  const t0 = Date.now(), res = {};
  for (const lod of ['near', 'far']) {
    const m = mod.build(lod); if (m.P.some((v) => !isFinite(v))) throw new Error(meta.id + ': NaN');
    bakeAO(m, { rays: fast ? 8 : lod === 'near' ? 28 : 32, dist: meta.aoDist || 45 });
    const z = zlib.gzipSync(pack([m]), { level: 9 }); fs.writeFileSync(path.join(OUT, `${meta.id}.${lod}.lm.gz`), z); res[lod] = { tris: m.tris, verts: m.P.length / 3, bytes: z.length };
  }
  const a = meta.heading * Math.PI / 180, K = 111194.9266, kx = K * Math.cos(meta.lat * Math.PI / 180);
  const geo = (ring) => ring.map(([x, z]) => { const e = Math.cos(a) * x - Math.sin(a) * z, s = Math.sin(a) * x + Math.cos(a) * z; return [+(meta.lat - s / K).toFixed(7), +(meta.lon + e / kx).toFixed(7)]; });
  list.push({ ...meta, lat: +meta.lat.toFixed(7), lon: +meta.lon.toFixed(7), clear: geo(mod.clear), pad: mod.pad && geo(mod.pad), lights: mod.lights, lod: res });
  console.log(meta.id, JSON.stringify(res), ((Date.now() - t0) / 1000).toFixed(1) + ' s');
}
fs.writeFileSync(catF, JSON.stringify({ version: 1, note: 'Landmark models: own work of the T-Engine project; positions / footprints derived from OpenStreetMap (ODbL). confirmed / estimated list what is measured and what was scaled from photos.', landmarks: list }, null, 1));

fs.writeFileSync(path.join(OUT, 'CREDITS.txt'), `T-Engine landmark models - sources and licences
Models (*.lm.gz): own work of the T-Engine project, built procedurally by tools/earth/landmarks/*.mjs. No third-party meshes or textures.
Positions, footprints, plan geometry, tagged heights: (c) OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
Dimensions and proportions were checked against Wikipedia (CC BY-SA 4.0 facts) and Wikimedia Commons photos; no photo is contained in the game.
${list.map((l) => `\n${l.name}\n  confirmed: ${(l.confirmed || []).join('; ')}\n  estimated: ${(l.estimated || []).join('; ')}\n  ${(l.sources || []).join('\n  ')}`).join('\n')}
`);
