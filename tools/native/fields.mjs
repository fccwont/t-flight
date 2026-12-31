// The airports for the native program:  node tools/native/fields.mjs [LTBA,LTFM …]     -> native/data/fields
//   <ID>.gz  ground, buildings, signs, parked aircraft and vehicles of one airport    shapes.gz  what stands at many of them    *.png  pictures
//   plans.txt  one airport after the other, by region: airport;<ID>;name;city;region;height   runway;end;other end;x;z;heading;length;width;surface   stand;name;x;z;heading;s or b (big)
//   list.txt  airport <ID> <lat> <lon> <elevation> <pictures: file:repeat:plain …>    paint <ID in the files> <slots> <on> <size> <base pictures> <paint pictures>
// The pages (tools/native/airports_page.js) run in two browsers at the same time (PAGES=1: one); without a list only what is missing is made (ALL=1: everything).
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { spawn } from 'node:child_process'; import { promisify } from 'node:util';
const TMP = '_dbg/out/fld', OUT = 'native/data/fields', gz = promisify(zlib.gzip); fs.mkdirSync(TMP, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const run = (what, sec) => new Promise((r) => { const p = spawn(process.execPath, ['tools/native/page.mjs', 'tools/native/airports.html', what, String(sec)], { env: { ...process.env, OUT: TMP } }); let s = ''; p.stdout.on('data', (d) => { s += d; process.stdout.write(d); }); p.stderr.on('data', (d) => process.stdout.write(d)); p.on('close', () => r(s)); });
const all = Object.keys(JSON.parse(fs.readFileSync('scenery/earth/airports/catalog.json', 'utf8')).airports.reduce((o, a) => (o[a.icao] = 1, o), {})).sort();
let want = process.argv[2] ? process.argv[2].split(',') : all; if (!process.argv[2] && !process.env.ALL) want = want.filter((i) => !fs.existsSync(`${TMP}/${i}.json`));
const t0 = Date.now(), pages = +(process.env.PAGES || 2), halves = Array.from({ length: pages }, (_, k) => want.filter((_, i) => i % pages === k)).filter((l) => l.length), most = +(process.env.MOST || 45);
await Promise.all(halves.map(async (l) => { for (let i = 0; i < l.length; i += most) await run(`apt.packs(${JSON.stringify(l.slice(i, i + most))})`, 40 + most * 8); }));
const ids = fs.readdirSync(TMP).filter((f) => /^[A-Z]\w+\.json$/.test(f)).map((f) => f.slice(0, -5)).sort(), lines = [], paints = new Map(), fnv = (s) => { let h = 2166136261; for (const c of Buffer.from(s)) h = Math.imul(h ^ c, 16777619); return h >>> 0; }; let bytes = 0;
const pack = async (name, b) => { const z = await gz(b, { level: 9 }); fs.writeFileSync(`${OUT}/${name}`, z); bytes += z.length; };
for (let i = 0; i < ids.length; i += 6) await Promise.all(ids.slice(i, i + 6).map(async (id) => { const f = `${OUT}/${id}.gz`, s = `${TMP}/${id}.fld`; if (!fs.existsSync(f) || fs.statSync(f).mtimeMs < fs.statSync(s).mtimeMs) await pack(`${id}.gz`, fs.readFileSync(s)); else bytes += fs.statSync(f).size; }));
const REGIONS = eval(fs.readFileSync('sim/ui/aptpicker.js', 'utf8').match(/const REGIONS = (\[[\s\S]*?\n\])/)[1]).map(([n, c]) => [n, c.split(',')]), plans = [];
const used = new Set();
for (const id of ids) { const m = JSON.parse(fs.readFileSync(`${TMP}/${id}.json`, 'utf8')); lines.push(['airport', id, m.lat, m.lon, m.elev.toFixed(2), ...m.pictures.map((p) => { used.add(p.file); return `${p.file}:${p.repeat}:${p.plain}`; })].join(' ')); for (const [k, p] of Object.entries(m.paints)) paints.set(k, p); const g0 = REGIONS.findIndex((r) => r[1].includes(id)), g = g0 < 0 ? REGIONS.findIndex((r) => r[1].includes(m.place.city)) : g0; plans.push([g < 0 ? 99 : g, m.place.type === 'large_airport' ? 0 : 1, m.place.name, m, g < 0 ? 'Diğer' : REGIONS[g][0]]); }
for (const [k, p] of [...paints].sort()) { const base = p.base ? Array.from({ length: p.layers }, (_, i) => `${p.model}_${i}.png`) : []; base.forEach((f) => used.add(f)); lines.push(['paint', fnv(k), k.replace('|', '/') || '-', p.slots, p.on ? 1 : 0, p.size, base.join(',') || '-', p.on ? p.files.map((f) => f || '-').join(',') : '-'].join(' ')); }
await pack('shapes.gz', Buffer.concat([...fs.readdirSync(TMP).filter((f) => f.endsWith('.shp')).sort().map((f) => fs.readFileSync(`${TMP}/${f}`)), Buffer.from('END \0\0\0\0', 'latin1')]));
for (const f of used) { const s = `${TMP}/${f}`; if (!fs.existsSync(s)) { console.log('missing', f); continue; } fs.copyFileSync(s, `${OUT}/${f}`); bytes += fs.statSync(s).size; }
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.png') && !used.has(f)) fs.rmSync(`${OUT}/${f}`);
fs.writeFileSync(`${OUT}/list.txt`, lines.join('\n') + '\n');
const num = (v) => typeof v === 'number' ? +v.toFixed(3) : v; plans.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2], 'tr'));
fs.writeFileSync(`${OUT}/plans.txt`, plans.map(([, , name, m, region]) => [['airport', m.id, name, m.place.city, region, m.elev.toFixed(2)], ...m.runways.map((r) => ['runway', ...r]), ...m.stands.map((r) => ['stand', ...r, 's']), ...m.bigstands.map((r) => ['stand', ...r, 'b'])].map((r) => r.map(num).join(';')).join('\n')).join('\n') + '\n');
console.log(`${ids.length} of ${all.length} airports, ${paints.size} paints, ${used.size} pictures, ${(bytes / 1e6).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
