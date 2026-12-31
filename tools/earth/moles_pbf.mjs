// Breakwaters, groynes and piers out of OpenStreetMap PBF extracts, in the form Overpass gives them (moles.overpassql), added to what is there:
//   node tools/earth/moles_pbf.mjs <raw.json> <greece.osm.pbf> [more.osm.pbf …]      then: python tools/earth/bake_moles.py <raw.json>
// Two passes for each extract: the ways first, then the places of their nodes. Data © OpenStreetMap contributors, ODbL 1.0.
import fs from 'node:fs';
import { blocks, decodeBlock, tagMap } from './pbf.mjs';
const [raw, ...files] = process.argv.slice(2), have = fs.existsSync(raw) ? JSON.parse(fs.readFileSync(raw, 'utf8')) : { version: 0.6, elements: [] }, seen = new Set(have.elements.map((e) => e.id)), t0 = Date.now();
const none = () => {};
for (const file of files) {
  const ways = [], at = new Map();
  for await (const { data } of blocks(file)) decodeBlock(data, { node: none, relation: none, way(id, tagsFn, refsFn) {
    const l = tagsFn(); if (!l || !l.length || !l.includes('man_made')) return; const tags = tagMap(l);
    if (!/^(breakwater|groyne|pier)$/.test(tags.man_made || '') || seen.has(id)) return; const refs = Array.from(refsFn()); ways.push({ id, tags, refs }); for (const r of refs) at.set(r, null);
  } });
  for await (const { data } of blocks(file)) decodeBlock(data, { node(id, lat, lon) { if (at.has(id)) at.set(id, { lat: +lat.toFixed(7), lon: +lon.toFixed(7) }); }, way: none, relation: none });
  let n = 0;
  for (const w of ways) { const geometry = w.refs.map((r) => at.get(r)).filter(Boolean); if (geometry.length < 2) continue; have.elements.push({ type: 'way', id: w.id, geometry, tags: w.tags }); seen.add(w.id); n++; }
  console.log(file, `${n} new, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
fs.writeFileSync(raw, JSON.stringify(have)); console.log(have.elements.length, 'in all');
