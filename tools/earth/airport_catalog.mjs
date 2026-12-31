// Airport catalogue of the earth world: which airports are shown (the allow-list), their Turkish names, province
// (menu grouping) and the invented ILS table (idents / frequencies; docs/EARTH_WORLD.md "Airports of Turkey"):
//   node tools/earth/airport_catalog.mjs  -> scenery/earth/airports/catalog.json
// Input: OurAirports (airports.csv + runways.csv, public domain), the baked layouts in scenery/earth/airports/xp
// (X-Plane Scenery Gateway, tools/earth/bake_xpgw.mjs) and scenery/earth/airports (OSM, tools/earth/bake_airports.mjs).
// An airport is shown when it is listed in NAMES below (all Turkish airports with scheduled service + the large
// military / GA fields with a Gateway layout); it appears in the sim once its terrain tile is installed.
// ILS: there is no free ILS database, so every paved runway >= 1800 m at a shown airport (except military-only
// fields) gets an invented localiser on both ends: ident "I" + ICAO letters 3-4 + runway number (+ L/R/C), unique;
// frequency from the 40 ILS channels (108.10-111.95, odd tenths + 50 kHz), assigned greedily so that the same channel
// is at least ~250 km away (both ends of a runway and all runways of an airport always differ).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const APT = path.join(ROOT, 'scenery', 'earth', 'airports');

// ICAO -> [Turkish name, kind] (kind: c = civil / scheduled, m = military, g = general aviation)
const NAMES = {
  LTAC: ['Ankara Esenboğa', 'c'], LTAD: ['Etimesgut Hava Üssü', 'm'], LTAE: ['Akıncı Hava Üssü', 'm'], LTAF: ['Adana Şakirpaşa', 'c'],
  LTAG: ['İncirlik Hava Üssü', 'm'], LTAH: ['Afyon Hava Üssü', 'm'], LTAI: ['Antalya Havalimanı', 'c'], LTAJ: ['Gaziantep Havalimanı', 'c'],
  LTAL: ['Kastamonu Havalimanı', 'c'], LTAN: ['Konya Havalimanı', 'c'], LTAO: ['Malatya Tulga', 'g'], LTAP: ['Amasya Merzifon', 'c'],
  LTAR: ['Sivas Nuri Demirağ', 'c'], LTAS: ['Zonguldak Çaycuma', 'c'], LTAT: ['Malatya Erhaç', 'c'], LTAU: ['Kayseri Erkilet', 'c'],
  LTAV: ['Sivrihisar Havaalanı', 'g'], LTAW: ['Tokat Havalimanı', 'c'], LTAY: ['Denizli Çardak', 'c'], LTAZ: ['Nevşehir Kapadokya', 'c'],
  LTBA: ['İstanbul Atatürk', 'c'], LTBD: ['Aydın Çıldır', 'g'], LTBF: ['Balıkesir Merkez', 'c'], LTBG: ['Bandırma Hava Üssü', 'm'],
  LTBH: ['Çanakkale Havalimanı', 'c'], LTBI: ['Eskişehir Hava Üssü', 'm'], LTBJ: ['İzmir Adnan Menderes', 'c'], // (LTBK Gaziemir AB shares LTBJ's grounds: its field plane fought LTBJ's flattening)
  LTBL: ['Çiğli Hava Üssü', 'm'], LTBN: ['Kütahya Havaalanı', 'g'], LTBO: ['Uşak Havalimanı', 'c'], LTBP: ['Yalova Havaalanı', 'g'],
  LTBQ: ['Kocaeli Cengiz Topel', 'c'], LTBR: ['Bursa Yenişehir', 'c'], LTBS: ['Dalaman Havalimanı', 'c'], LTBT: ['Akhisar Hava Üssü', 'm'],
  LTBU: ['Tekirdağ Çorlu', 'c'], LTBV: ['Bodrum İmsık', 'g'], LTBW: ['İstanbul Hezarfen', 'g'], LTBX: ['Samandıra Kara Hava Üssü', 'm'],
  LTBY: ['Eskişehir Hasan Polatkan', 'c'], LTBZ: ['Kütahya Zafer', 'c'], LTCA: ['Elazığ Havalimanı', 'c'], LTCB: ['Ordu-Giresun', 'c'],
  LTCC: ['Diyarbakır Havalimanı', 'c'], LTCD: ['Erzincan Yıldırım Akbulut', 'c'], LTCE: ['Erzurum Havalimanı', 'c'], LTCF: ['Kars Harakani', 'c'],
  LTCG: ['Trabzon Havalimanı', 'c'], LTCI: ['Van Ferit Melen', 'c'], LTCJ: ['Batman Havalimanı', 'c'], LTCK: ['Muş Sultan Alparslan', 'c'],
  LTCL: ['Siirt Havalimanı', 'c'], LTCM: ['Sinop Havalimanı', 'c'], LTCN: ['Kahramanmaraş Havalimanı', 'c'], LTCO: ['Ağrı Ahmed-i Hani', 'c'],
  LTCP: ['Adıyaman Havalimanı', 'c'], LTCR: ['Mardin Prof. Dr. Aziz Sancar', 'c'], LTCS: ['Şanlıurfa GAP', 'c'], LTCT: ['Iğdır Şehit Bülent Aydın', 'c'],
  LTCU: ['Bingöl Havalimanı', 'c'], LTCV: ['Şırnak Şerafettin Elçi', 'c'], LTCW: ['Hakkari Yüksekova Selahaddin Eyyubi', 'c'], LTDA: ['Hatay Havalimanı', 'c'],
  LTDB: ['Çukurova Uluslararası', 'c'], LTFB: ['Selçuk Efes', 'g'], LTFC: ['Isparta Süleyman Demirel', 'c'], LTFD: ['Balıkesir Koca Seyit', 'c'],
  LTFE: ['Milas-Bodrum Havalimanı', 'c'], LTFG: ['Gazipaşa-Alanya', 'c'], LTFH: ['Samsun Çarşamba', 'c'], LTFJ: ['İstanbul Sabiha Gökçen', 'c'],
  LTFM: ['İstanbul Havalimanı', 'c'], LTFO: ['Rize-Artvin Havalimanı', 'c'],
  // Greece: every airport with scheduled service + the large air bases
  LGAV: ['Atina Elefterios Venizelos', 'c'], LGTS: ['Selanik Makedonya', 'c'], LGIR: ['Kandiye Nikos Kazancakis', 'c'], LGRP: ['Rodos Diagoras', 'c'],
  LGKR: ['Korfu Kapodistrias', 'c'], LGKO: ['İstanköy İppokratis', 'c'], LGSA: ['Hanya Daskaloyannis', 'c'], LGSR: ['Santorini', 'c'],
  LGMK: ['Mikonos', 'c'], LGZA: ['Zakintos Dionisios Solomos', 'c'], LGKF: ['Kefalonya', 'c'], LGPZ: ['Preveze Aktion', 'c'],
  LGKV: ['Kavala Büyük İskender', 'c'], LGAL: ['Dedeağaç Dimokritos', 'c'], LGMT: ['Midilli Odisseas Elitis', 'c'], LGSM: ['Sisam Aristarhos', 'c'],
  LGSK: ['Skiathos Papadiamantis', 'c'], LGKP: ['Kerpe', 'c'], LGLM: ['Limni İfestos', 'c'], LGHI: ['Sakız Omiros', 'c'],
  LGRX: ['Patras Araksos', 'c'], LGIO: ['Yanya Kral Pirus', 'c'], LGKL: ['Kalamata', 'c'], LGBL: ['Volos Nea Anhialos', 'c'],
  LGST: ['Sitia', 'c'], LGPA: ['Paros', 'c'], LGNX: ['Nakşa Apollon', 'c'], LGML: ['Milos', 'c'], LGSO: ['Siros', 'c'],
  LGIK: ['İkarya İkaros', 'c'], LGLE: ['Leros', 'c'], LGPL: ['Astipalya', 'c'], LGKY: ['Kilimli', 'c'], LGKS: ['Kaşot', 'c'], LGKJ: ['Meis', 'c'],
  LGKC: ['Çuha Adası Onasis', 'c'], LGSY: ['Skiros', 'c'], LGKA: ['Kesriye Aristotelis', 'c'], LGKZ: ['Kozani Filippos', 'c'],
  LGLR: ['Larisa Hava Üssü', 'm'], LGTG: ['Tanagra Hava Üssü', 'm'], LGEL: ['Elefsina Hava Üssü', 'm'], LGAD: ['Andravida Hava Üssü', 'm'],
};
// Greek regions (OurAirports iso_region GR-x)
const GREEK = { A: 'Doğu Makedonya ve Trakya', B: 'Orta Makedonya', C: 'Batı Makedonya', D: 'Epir', E: 'Teselya', F: 'İyon Adaları', G: 'Batı Yunanistan', H: 'Orta Yunanistan', I: 'Attika', J: 'Mora', K: 'Kuzey Ege', L: 'Güney Ege', M: 'Girit' };
// province by plate code (OurAirports iso_region TR-xx)
const PROV = ',Adana,Adıyaman,Afyonkarahisar,Ağrı,Amasya,Ankara,Antalya,Artvin,Aydın,Balıkesir,Bilecik,Bingöl,Bitlis,Bolu,Burdur,Bursa,Çanakkale,Çankırı,Çorum,Denizli,Diyarbakır,Edirne,Elazığ,Erzincan,Erzurum,Eskişehir,Gaziantep,Giresun,Gümüşhane,Hakkari,Hatay,Isparta,Mersin,İstanbul,İzmir,Kars,Kastamonu,Kayseri,Kırklareli,Kırşehir,Kocaeli,Konya,Kütahya,Malatya,Manisa,Kahramanmaraş,Mardin,Muğla,Muş,Nevşehir,Niğde,Ordu,Rize,Sakarya,Samsun,Siirt,Sinop,Sivas,Tekirdağ,Tokat,Trabzon,Tunceli,Şanlıurfa,Uşak,Van,Yozgat,Zonguldak,Aksaray,Bayburt,Karaman,Kırıkkale,Batman,Şırnak,Bartın,Ardahan,Iğdır,Yalova,Karabük,Kilis,Osmaniye,Düzce'.split(',');

function csv(t) {
  const rows = []; let r = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; } else if (c === '\n') { r.push(f); rows.push(r); r = []; f = ''; } else if (c !== '\r') f += c;
  }
  const H = rows.shift();
  return rows.map((x) => Object.fromEntries(H.map((h, i) => [h, x[i]])));
}
const get = async (u) => (await fetch(u)).text();
const OA = 'https://davidmegginson.github.io/ourairports-data/';
const [aps, rws] = await Promise.all([get(OA + 'airports.csv'), get(OA + 'runways.csv')]).then((t) => t.map(csv));
const gz = (f) => { try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(f))); } catch (e) { return null; } };

const M = 111194.9, d2r = Math.PI / 180;
const out = [];
for (const [icao, [name, kind]] of Object.entries(NAMES)) {
  const A = aps.find((a) => a.ident === icao);
  if (!A) { console.log('missing in OurAirports', icao); continue; }
  const xp = gz(path.join(APT, 'xp', icao + '.json.gz')), osm = fs.existsSync(path.join(APT, icao + '.json.gz'));
  // runways: Gateway layout, else OurAirports
  let runways = [];
  if (xp && xp.runways.length) {
    for (const r of xp.runways) {
      const [e0, e1] = r.ends, len = Math.hypot((e1.lat - e0.lat) * M, (e1.lon - e0.lon) * M * Math.cos(e0.lat * d2r));
      runways.push({ ends: [e0.num, e1.num], len: Math.round(len), paved: r.surf === 1 || r.surf === 2 || r.surf >= 20 });
    }
  } else {
    for (const r of rws.filter((q) => q.airport_ident === icao && q.closed !== '1')) runways.push({ ends: [r.le_ident, r.he_ident], len: Math.round(+r.length_ft * 0.3048), paved: /asp|con|pem|bit/i.test(r.surface) });
  }
  const [land, code] = (A.iso_region || '').split('-'), plate = +code;
  out.push({ icao, name, kind, city: land === 'GR' ? GREEK[code] || 'Yunanistan' : PROV[plate] || A.municipality, town: A.municipality, type: A.type, sched: A.scheduled_service === 'yes', iata: A.iata_code || '',
    lat: +(+A.latitude_deg).toFixed(5), lon: +(+A.longitude_deg).toFixed(5), elevFt: +A.elevation_ft || 0, gateway: xp ? xp.sceneryId : null, osm, runways, ils: [] });
}

// ---------------------------------------------------------------- ILS table
const FREQS = [];
for (let k = 0; k < 40; k++) FREQS.push(+(108.1 + Math.floor(k / 2) * 0.2 + (k % 2) * 0.05).toFixed(2));
const used = []; // { f, lat, lon }
const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos(a.lat * d2r));
const idents = new Set();
const ends = [];
for (const a of out) {
  if (a.kind !== 'c') continue; // military / GA fields: no ILS
  for (const r of a.runways) if (r.paved && r.len >= 1800) for (const e of r.ends) if (/^\d\d[LRC]?$/.test(e)) ends.push({ a, e });
}
// big airports first (they get the cleanest channels)
const rank = { large_airport: 0, medium_airport: 1, small_airport: 2 };
const later = (e) => (e.a.icao.startsWith('LT') ? 0 : 1); // (the Turkish channels stay as they were)
ends.sort((p, q) => later(p) - later(q) || rank[p.a.type] - rank[q.a.type] || p.a.icao.localeCompare(q.a.icao) || p.e.localeCompare(q.e));
for (const { a, e } of ends) {
  let best = null;
  const h0 = [...(a.icao + e)].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 9973, 7) % 40;
  for (let k = 0; k < 40; k++) {
    const f = FREQS[(h0 + k) % 40];
    if (a.ils.some((q) => q.freq === f)) continue;
    let d = Infinity;
    for (const u of used) if (u.f === f) d = Math.min(d, km(u, a));
    if (d > 400) { best = { f, d }; break; }
    if (!best || d > best.d) best = { f, d };
  }
  let id = 'I' + a.icao.slice(2) + e;
  if (idents.has(id)) id = 'I' + a.icao[3] + a.icao[2] + e;
  idents.add(id);
  used.push({ f: best.f, lat: a.lat, lon: a.lon });
  a.ils.push({ rwy: e, id, freq: best.f });
}
let minD = Infinity, worst = '';
for (const a of out) for (const q of a.ils) for (const b of out) for (const p of b.ils) if (a !== b && p.freq === q.freq) { const d = km(a, b); if (d < minD) { minD = d; worst = `${a.icao}/${b.icao} ${q.freq}`; } }
out.sort((p, q) => p.city.localeCompare(q.city, 'tr') || p.name.localeCompare(q.name, 'tr'));
fs.writeFileSync(path.join(APT, 'catalog.json'), JSON.stringify({ version: 1, note: 'Shown earth airports (allow-list), Turkish names, provinces; ILS idents / frequencies are invented (no free ILS data). tools/earth/airport_catalog.mjs', airports: out }, null, 1));
console.log(`${out.length} airports (${out.filter((a) => a.gateway).length} with Gateway layout, ${out.filter((a) => !a.gateway).length} without: ${out.filter((a) => !a.gateway).map((a) => a.icao).join(' ')}), ${ends.length} ILS; closest same-channel pair ${minD.toFixed(0)} km (${worst})`);
