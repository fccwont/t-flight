// List of the models that stand for real buildings: landmarks and the terminals of the airports (scenery/earth/landmarks and
// scenery/earth/airports/models), for native/src/marks.rpp.
//   node tools/native/marks.mjs   -> native/data/marks.txt
// Per line: folder, id, latitude, longitude, heading, how near it gets its fine model, how it stands (flat | min | sea | on), height of
// the sea or 0, own shadow picture (radius, 0 = the size of the model, -1 = none), light from below at night (3), corners of its ground,
// lamps for the night (place 3, colour 3, size, strength; strength below 0 = blinking).
import fs from 'node:fs';
const out = [], line = (folder, d, near, shadow) => {
  const how = d.sea != null ? 'sea' : d.flat ? 'flat' : d.ground === 'min' ? 'min' : 'on', ring = how === 'min' ? d.clear.map((p) => p.join(':')).join(',') : '-';
  const lamps = (d.lights || []).map((l) => [...l.p, ...l.c, l.s, l.blink ? -l.i : l.i].map((v) => +v.toFixed(3)).join(':')).join(',') || '-';
  out.push([folder, d.id, d.lat, d.lon, d.heading || 0, near, how, d.sea ?? 0, shadow, ...(d.flood || [0.5, 0.42, 0.3]), ring, lamps].join(' '));
};
for (const d of JSON.parse(fs.readFileSync('scenery/earth/landmarks/catalog.json', 'utf8')).landmarks) line('landmarks', d, d.near || 1800, d.shadow === 'csm' ? -1 : d.shadowR || 0);
for (const d of JSON.parse(fs.readFileSync('scenery/earth/airports/models/catalog.json', 'utf8')).airports) line('airports/models', d, 1700 + d.R, -1);
fs.writeFileSync('native/data/marks.txt', out.join('\n') + '\n'); console.log(out.length, 'models');
