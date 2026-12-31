// More airline liveries for the FlightGear-based airliners (GPL-2.0 community repaints, same UV layouts as the glbs):
// packs _dbg/liv2/* and the 737-800YV repaints into assets/liveries/<model>/<id>/ and writes the list used by the menu
// to sim/aircraft/liveryData.js. Sources and authors: assets/liveries/CREDITS.txt. Existing files are kept.
//   node tools/gltf/pack_liveries2.mjs [model...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), OUT = path.join(ROOT, 'assets/liveries'), S = path.join(ROOT, '_dbg/liv2');
sharp.concurrency(2);
const T = {
  a320: { DLH: 'Lufthansa', AEE: 'Aegean', AFR: 'Air France', BAW: 'British Airways', QTR: 'Qatar Airways', KZR: 'Air Astana', AZA: 'Alitalia', IBS: 'Iberia Express', AUA: 'Austrian Airlines', SAS: 'SAS', FIN: 'Finnair', EZY: 'easyJet', WZZ: 'Wizz Air', EWE: 'Eurowings', CFG: 'Condor', EDW: 'Edelweiss', EIN: 'Aer Lingus', TAP: 'TAP Air Portugal', CSA: 'Czech Airlines', CTN: 'Croatia Airlines', SBI: 'S7 Airlines', IRA: 'Iran Air', AAL: 'American Airlines', DAL: 'Delta', JBU: 'JetBlue', NKS: 'Spirit', ACA: 'Air Canada', TAM: 'LATAM', VOI: 'Volaris', ANA: 'ANA', CCA: 'Air China', CES: 'China Eastern', IGO: 'IndiGo', VTI: 'Vistara', ANZ: 'Air New Zealand', SAA: 'South African Airways', SEY: 'Air Seychelles' },
  b737: { RYR: 'Ryanair', FDB: 'flydubai', KLM: 'KLM', 'PH-BXA': 'KLM retro', BA: 'British Airways (Comair)', SAS: 'SAS', NAX: 'Norwegian', LOT: 'LOT', EXS: 'Jet2', TUI: 'TUIfly', 'PH-HSC': 'Transavia', AEA: 'Air Europa', ENT: 'Enter Air', TVS: 'Smartwings', BER: 'Air Berlin', BMS: 'Blue Air', ROT: 'TAROM', AUI: 'Ukraine International', AFL: 'Aeroflot', PBD: 'Pobeda', SBI: 'S7 Airlines', UTA: 'UTair', ELY: 'El Al', 'MSR new': 'EgyptAir', IAW: 'Iraqi Airways', ETH: 'Ethiopian Airlines', AAL: 'American Airlines', DAL: 'Delta', UAL: 'United', 'SWA-new': 'Southwest', ASA2: 'Alaska Airlines', WJA: 'WestJet', CMP: 'Copa Airlines', 'GOL nova': 'GOL', 'QFA-new': 'Qantas', VOZ: 'Virgin Australia', JAL: 'Japan Airlines', ANA: 'ANA', KAL: 'Korean Air', CCA: 'Air China', 'B-5198': 'Air China Peony', CES: 'China Eastern', GIA: 'Garuda Indonesia', LNI: 'Lion Air', 'MAS-2009': 'Malaysia Airlines', 'VT-AXA': 'Air India Express', SAA: 'South African Airways', 'ZS-ZWP': 'Kulula "Flying 101"' },
  b779: { uae: 'Emirates', qtr: 'Qatar Airways', etd: 'Etihad', baw: 'British Airways', cpa: 'Cathay Pacific', aic: 'Air India', eth: 'Ethiopian Airlines' },
  a380: { 'A6-EDA': ['uae', 'Emirates'], 'A6-EEI': ['uae-wild', 'Emirates "United for Wildlife"'], 'G-XLEA': ['baw', 'British Airways'], 'D-AIMB': ['dlh', 'Lufthansa'], 'F-HPJC': ['afr', 'Air France'], 'VH-OQB': ['qfa', 'Qantas'], ETD: ['etd', 'Etihad'], KAL: ['kal', 'Korean Air'], '9M-MNA': ['mas', 'Malaysia Airlines'], airchina: ['csn', 'China Southern'], 'F-WWDD': ['airbus', 'Airbus'] },
  b744: { DLH: ['dlh', 'Lufthansa'], 'n_DLH-2018': ['dlh18', 'Lufthansa 2018'], BAW: ['baw', 'British Airways'], AFR: ['afr', 'Air France'], QFA: ['qfa', 'Qantas'], DAL: ['dal', 'Delta'], UAL: ['ual', 'United'], n_UPS: ['ups', 'UPS'], BOE: ['boeing', 'Boeing'] },
};
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-'), has = (f) => fs.existsSync(f);
const rawOf = async (f, w, h) => sharp(f, { limitInputPixels: false }).resize(w, h, { fit: 'fill' }).flatten({ background: '#ffffff' }).raw().toBuffer({ resolveWithObject: true });
const jobs = [], list = {};
const add = (ac, id, name, mats) => { (list[ac] ||= []).push([id, name, mats.map((m) => m[0])]); for (const m of mats) jobs.push([ac, id, ...m]); };
for (const [k, n] of Object.entries(T.a320)) add('a320', slug(k), n, [['Fuse-Main', `${S}/a320/${k}-fuselage.png`, 4096, 4096], ['engine-CFM56', has(`${S}/a320/${k}-engine.png`) ? `${S}/a320/${k}-engine.png` : path.join(ROOT, '_dbg/liv/a320/CFM56-white.png'), 2048, 2048]]);
for (const [k, n] of Object.entries(T.b737)) add('b737', slug(k), n, [['737-800', path.join(ROOT, `_dbg/fg737yv/Models/Liveries-800/${k}.png`), 2048, 2048]]);
const M = JSON.parse(fs.readFileSync(`${S}/b777/map.json`));
const X9 = path.join(OUT, 'b779/thy');
for (const [k, n] of Object.entries(T.b779)) {
  const m = M[k], mats = Object.entries(m).sort().map(([s, f]) => [s, `${S}/b777/${f}.png`, s === 'AFR1' ? 4096 : 2048, s === 'AFR1' ? 4096 : 2048]);
  // no plug texture of its own: the one without titles (made for the THY skin); wing skin without the "777X" titles
  if (!m.AFR1rac) mats.push(['AFR1rac', X9 + '/AFR1rac.jpg', 2048, 2048]);
  mats.push(['AFR6', X9 + '/AFR6.jpg', 'thy']);
  add('b779', k, n, mats);
}
for (const ac of ['a380', 'b744']) for (const [k, [id, n]] of Object.entries(T[ac])) add(ac, id, n, [[ac === 'a380' ? 'F-WWDD' : 'BOE', k === 'BOE' ? path.join(ROOT, '_dbg/fg744/747-400-main/Models/BOE.png') : `${S}/${ac}/${k}.png`, ac === 'a380' ? 2048 : 4096, 1024]]);

const only = process.argv.slice(2); let bytes = 0, made = 0, miss = 0;
const run = async ([ac, id, mat, src, w, h]) => {
  if (w === 'thy' || (only.length && !only.includes(ac))) return;
  const f = path.join(OUT, ac, id, mat + '.jpg'); if (has(f) && has(f.replace('.jpg', '_lo.jpg'))) { bytes += fs.statSync(f).size; return; }
  if (!has(src)) { console.log('missing', src); miss++; return; }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const { data, info } = await rawOf(src, w, h), im = () => sharp(data, { raw: info });
  const b = await im().jpeg({ quality: 84, chromaSubsampling: '4:2:0' }).toBuffer(); fs.writeFileSync(f, b);
  await im().resize(512, 512, { fit: 'fill' }).jpeg({ quality: 82 }).toFile(f.replace('.jpg', '_lo.jpg')); bytes += b.length; made++;
};
let i = 0; await Promise.all([...Array(4)].map(async () => { while (i < jobs.length) await run(jobs[i++]); }));
fs.writeFileSync(path.join(ROOT, 'sim/aircraft/liveryData.js'), `// written by tools/gltf/pack_liveries2.mjs: [id, name, materials] per aircraft (assets/liveries/<model>/<id>/)\nexport default ${JSON.stringify(list, null, 1).replace(/\n\s{3,}/g, ' ').replace(/\n  \]/g, ' ]')};\n`);
console.log(jobs.length, 'made', made, 'missing', miss, (bytes / 1e6).toFixed(1), 'MB');
