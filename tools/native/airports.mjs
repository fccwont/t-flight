// Writes native/data/airports.txt: every airport of the scenery with its runways, for the native game.
//   node tools/native/airports.mjs
// One line each: code;name;kind;lat;lon;height in feet;runway|runway ...   runway = lat,lon,heading,length,width,surface,name of one end,name of the other
// The runways of the airports that are drawn (native/data/fields/plans.txt, tools/native/fields.mjs) are taken from there: exactly where they lie.
import fs from 'node:fs'; import zlib from 'node:zlib';
const F = 'native/data/fields', M = 111194.926644, drawn = new Map(); if (fs.existsSync(`${F}/plans.txt`)) { // code -> height of the highest runway end in feet, runways
  const at = new Map(fs.readFileSync(`${F}/list.txt`, 'utf8').split('\n').map((l) => l.split(' ')).filter((w) => w[0] === 'airport').map((w) => [w[1], [+w[2], +w[3]]])); let q = null;
  for (const l of fs.readFileSync(`${F}/plans.txt`, 'utf8').split('\n')) { const w = l.trim().split(';'); if (w[0] === 'airport') { const b = zlib.gunzipSync(fs.readFileSync(`${F}/${w[1]}.gz`)); drawn.set(w[1], q = { at: at.get(w[1]), feet: -1e9, runways: [], elev: b.readDoubleLE(24), plane: [0, 1, 2, 3].map((i) => b.readFloatLE(64 + i * 4)) }); } else if (w[0] === 'runway') { const h = w[5] * Math.PI / 180; for (const e of [-1, 1]) q.feet = Math.max(q.feet, Math.round((q.elev + q.plane[0] * (+w[3] + Math.sin(h) * e * w[6] / 2 - q.plane[2]) + q.plane[1] * (+w[4] - Math.cos(h) * e * w[6] / 2 - q.plane[3])) / 0.3048)); q.runways.push([(q.at[0] - w[4] / M).toFixed(7), (q.at[1] + w[3] / (M * Math.cos(q.at[0] * Math.PI / 180))).toFixed(7), w[5], Math.round(+w[6]), w[7], w[8], w[1], w[2]].join(',')); } }
}
const root = 'scenery/earth', seen = new Set(), out = [];
for (const d of fs.readdirSync(root).sort()) {
  if (!/^[NS]\d\d[EW]\d\d\d$/.test(d) || !fs.existsSync(`${root}/${d}/tile.json`)) continue;
  for (const a of JSON.parse(fs.readFileSync(`${root}/${d}/tile.json`, 'utf8')).airports || []) {
    if (seen.has(a.ident) || !a.runways?.length) continue; seen.add(a.ident);
    const own = drawn.get(a.ident), r = own?.runways.length ? own.runways.join('|') : a.runways.map((r) => [r.lat, r.lon, r.hdg, r.len, r.wid, r.surface, r.le || '', r.he || ''].join(',')).join('|');
    out.push([a.ident, String(a.name || '').replace(/[;|]/g, ' '), a.type, a.lat, a.lon, own?.feet ?? a.elevFt ?? 0, r].join(';'));
  }
}
fs.writeFileSync('native/data/airports.txt', out.join('\n'));
console.log(out.length, 'airports', out.find((l) => l.startsWith('LTBA')));
