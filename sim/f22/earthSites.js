// Jets page in the Türkiye world: air bases, carrier stations and practice ranges (docs/EARTH_WORLD.md "Jets page").
// Bases are real airfields of the airport catalogue (scenery/earth/airports/catalog.json) used as runways to fly from.
// The ranges are invented training ranges: empty, flat land without buildings, chosen by tools/earth/mil_ranges.mjs.
const DEG = Math.PI / 180, M = 111194.9; // metres per degree of latitude

export const BASES = [
  { id: 'LTAG', name: 'İncirlik', lat: 37.0021, lon: 35.4259, range: 'C' },
  { id: 'LTAN', name: 'Konya', lat: 37.979, lon: 32.5619, range: 'A' },
  { id: 'LTCC', name: 'Diyarbakır', lat: 37.8939, lon: 40.201, range: 'D' },
  { id: 'LTBI', name: 'Eskişehir', lat: 39.7841, lon: 30.5821, range: 'B' },
  { id: 'LTBG', name: 'Bandırma', lat: 40.318, lon: 27.9777, range: 'B' },
  { id: 'LTBF', name: 'Balıkesir', lat: 39.6193, lon: 27.926, range: 'B' },
  { id: 'LTBL', name: 'Çiğli', lat: 38.513, lon: 27.0101, range: 'B' },
  { id: 'LTAE', name: 'Akıncı', lat: 40.0789, lon: 32.5656, range: 'E' },
  { id: 'LTAU', name: 'Kayseri', lat: 38.7704, lon: 35.4954, range: 'C' },
  { id: 'LTAP', name: 'Merzifon', lat: 40.8294, lon: 35.522, range: 'E' },
  { id: 'LTAT', name: 'Erhaç', lat: 38.4353, lon: 38.091, range: 'D' },
  // Greece (the nearest range is used)
  { id: 'LGLR', name: 'Larisa', lat: 39.6502, lon: 22.4655 },
  { id: 'LGBL', name: 'Nea Anhialos', lat: 39.2196, lon: 22.7943 },
  { id: 'LGTG', name: 'Tanagra', lat: 38.3398, lon: 23.565 },
  { id: 'LGEL', name: 'Elefsina', lat: 38.0638, lon: 23.556 },
  { id: 'LGAD', name: 'Andravida', lat: 37.9207, lon: 21.2926 },
  { id: 'LGRX', name: 'Araksos', lat: 38.1511, lon: 21.4256 },
  { id: 'LGPZ', name: 'Aktion', lat: 38.9255, lon: 20.7653 },
  { id: 'LGKL', name: 'Kalamata', lat: 37.0683, lon: 22.0255 },
  { id: 'LGSY', name: 'Skiros', lat: 38.9676, lon: 24.4872 },
  { id: 'LGLM', name: 'Limni', lat: 39.9171, lon: 25.2363 },
  { id: 'LGSA', name: 'Suda (Hanya)', lat: 35.5312, lon: 24.1507 },
];
// open deep sea, more than 65 km from any coast
export const CARRIER_SITES = [
  { id: 'med', name: 'Doğu Akdeniz', lat: 36.0, lon: 31.3, heading: 270 },
  { id: 'black', name: 'Karadeniz', lat: 42.0, lon: 30.6, heading: 30 },
];
export const RANGES = {
  A: [[38.00328, 33.03539], [37.87468, 32.99089], [38.20203, 32.66458]],
  B: [[39.42257, 30.77871], [39.63301, 31.08298], [39.50441, 30.91563]],
  C: [[38.39718, 35.25432], [38.33873, 35.29931], [38.43225, 35.17935]],
  D: [[38.55311, 37.56746], [38.34267, 37.47791], [38.64664, 37.53761]],
  E: [[39.69399, 32.56442], [39.85767, 32.35051], [39.85767, 32.16716]],
};
const RECON_FAR = 160000; // m from the first site at the start of the recon run

export const tileOf = (lat, lon) => `N${Math.floor(lat)}E${String(Math.floor(lon)).padStart(3, '0')}`;
export const moveLL = (p, dx, dz) => [p[0] - dz / M, p[1] + dx / (M * Math.cos(p[0] * DEG))];

// what the installed scenery offers: bases on installed tiles with a range on installed tiles. The chosen base may be any
// airport of the catalogue (scenery/earth/airports/catalog.json: icao, name, lat, lon); its range is the nearest one
export function pickSites(tiles, settings, catalog = []) {
  const has = new Set(tiles), ok = (p) => has.has(tileOf(p[0], p[1]));
  const bases = BASES.filter((b) => ok([b.lat, b.lon]));
  const other = catalog.find((a) => a.icao === settings.base && ok([a.lat, a.lon]));
  const base = bases.find((b) => b.id === settings.base) || (other && { id: other.icao, name: other.name, lat: other.lat, lon: other.lon }) || bases[0] || null;
  const near = (list) => list.map((k) => [k, base ? Math.hypot(RANGES[k][0][0] - base.lat, RANGES[k][0][1] - base.lon) : 0]).sort((a, b) => a[1] - b[1])[0]?.[0];
  const open = Object.keys(RANGES).filter((k) => RANGES[k].every(ok));
  const key = base && open.includes(base.range) ? base.range : near(open);
  const site = CARRIER_SITES.find((s) => s.id === settings.cvn) || CARRIER_SITES[0];
  return { bases, base, range: key ? RANGES[key] : [], rangeKey: key || null, site };
}

// recon run-in: 160 km from the first site on the side of the middle of the country
export function reconStart(range) {
  const f = range[0], dx = (34.8 - f[1]) * Math.cos(f[0] * DEG), dy = 39.0 - f[0], l = Math.hypot(dx, dy) || 1;
  return moveLL(f, (dx / l) * RECON_FAR, (-dy / l) * RECON_FAR);
}

// where a flight begins ([lat, lon], to load the right tiles and put the floating origin there)
export function startPlace(start, S) {
  if (['cat', 'deck', 'final3', 'final8'].includes(start) || (['air', 'fight'].includes(start) && S.navy)) return [S.site.lat, S.site.lon];
  if (['strike', 'airdrop'].includes(start) && S.range.length) return S.range[0];
  if (start === 'recon' && S.range.length) return reconStart(S.range);
  return S.base ? [S.base.lat, S.base.lon] : [S.site.lat, S.site.lon];
}
