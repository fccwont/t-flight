// The pavement of all airports for the plan on the page "Pist ve park yeri":   node tools/native/paves.mjs   -> native/data/ui/pave.gz
// (read by native/src/picker.rpp). What sim/ui/aptpicker.js draws: the Gateway polygons, else the aprons and taxiways of OpenStreetMap.
//   int 'PAVE', number of airports;   per airport: 4 letters, place of its areas (ints from the beginning), number of areas, 4 floats min x, max x, min z, max z
//   per area: int kind (1 pavement, 2 apron, 3 line of a taxiway), width in cm, number of rings;   per ring: int number of points, points as 2 shorts (quarters of a metre)
import fs from 'node:fs'; import zlib from 'node:zlib';
const M = 111194.926644, D = Math.PI / 180, XP = 'scenery/earth/airports/xp/', json = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)));
const known = new Set(fs.readFileSync('native/data/fields/plans.txt', 'utf8').split('\n').filter((l) => l.startsWith('airport;')).map((l) => l.split(';')[1])), all = [];
for (const l of fs.readFileSync('native/data/fields/list.txt', 'utf8').split('\n')) {
  const w = l.trim().split(' '); if (w[0] !== 'airport' || !known.has(w[1])) continue;
  const id = w[1], lat = +w[2], lon = +w[3], kx = M * Math.cos(lat * D), at = (la, lo) => [(lo - lon) * kx, (lat - la) * M], areas = [], box = [1e9, -1e9, 1e9, -1e9];
  const ring = (r) => { const p = []; for (let i = 0; i + 1 < r.length; i += 2) p.push(at(r[i], r[i + 1])); return p; };
  if (fs.existsSync(`${XP}${id}.json.gz`)) {
    for (const pv of json(`${XP}${id}.json.gz`).pavements) {
      const rs = pv.rings.map(ring); for (const r of rs) for (let i = 0; i < r.length; i += 4) { box[0] = Math.min(box[0], r[i][0]); box[1] = Math.max(box[1], r[i][0]); box[2] = Math.min(box[2], r[i][1]); box[3] = Math.max(box[3], r[i][1]); }
      if (pv.s !== 3) areas.push([1, 0, rs]);
    }
  } else if (fs.existsSync(`scenery/earth/airports/${id}.json.gz`)) {
    const j = json(`scenery/earth/airports/${id}.json.gz`);
    for (const a of j.aprons) { const r = ring(a.outer); if (r.length > 2) areas.push([2, 0, [r]]); }
    for (const t of j.taxiways) areas.push([3, Math.round(t.w * 100), [ring(t.pts)]]);
  }
  all.push([id, areas, box]);
}
const I = [0x45564150, all.length], F = new Float32Array(1), U = new Uint32Array(F.buffer), f = (v) => { F[0] = v; return U[0]; }, q = (v) => Math.max(-32767, Math.min(32767, Math.round(v * 4))) & 65535, head = [];
for (const [id, areas, box] of all) { head.push(I.length + 1); I.push(Buffer.from(id).readUInt32LE(0), 0, areas.length, ...box.map(f)); }
all.forEach(([, areas], n) => { I[head[n]] = I.length; for (const [kind, wide, rs] of areas) { I.push(kind, wide, rs.length); for (const r of rs) { I.push(r.length); for (const [x, z] of r) I.push((q(x) | (q(z) << 16)) >>> 0); } } });
fs.mkdirSync('native/data/ui', { recursive: true });
fs.writeFileSync('native/data/ui/pave.gz', zlib.gzipSync(Buffer.from(new Uint32Array(I.map((v) => v >>> 0)).buffer), { level: 9 }));
console.log(all.length, 'airports,', all.reduce((s, a) => s + a[1].length, 0), 'areas,', I.length * 4, 'bytes,', fs.statSync('native/data/ui/pave.gz').size, 'packed; without any:', all.filter((a) => !a[1].length).map((a) => a[0]).join(' ') || 'none');
