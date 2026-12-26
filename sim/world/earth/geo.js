// Geodetic <-> local world metres for the earth world (docs/EARTH_WORLD.md, "Coordinates").
// Local plane: east = +x, north = -z (same as the island world), origin at (lat0, lon0). The projection is a scaled
// plate carrée around the origin latitude: x = R·cos(lat0)·Δlon, z = −R·Δlat. It is linear in lon/lat, so every
// 1°x1° tile is an axis-aligned rectangle and its grids map to world space with a scale + offset only. Distances
// within ±150 km of the origin are within ~1.5 % (E-W) / exact (N-S); EarthWorld re-centres (rebases) the origin
// on the region it loads, and phase 2 rebases in flight when the aircraft gets far from it.
export const R_EARTH = 6371008.8;
export const DEG = Math.PI / 180;
export const M_PER_DEG = R_EARTH * DEG; // 111 194.9 m per degree of latitude

export class GeoFrame {
  constructor(lat0, lon0) {
    this.lat0 = lat0;
    this.lon0 = lon0;
    this.mz = M_PER_DEG;
    this.mx = M_PER_DEG * Math.cos(lat0 * DEG);
  }
  toXZ(lat, lon) { return [(lon - this.lon0) * this.mx, -(lat - this.lat0) * this.mz]; }
  toLatLon(x, z) { return [this.lat0 - z / this.mz, this.lon0 + x / this.mx]; }
  // world rectangle of a 1°x1° tile (SW corner lat, lon): x0 (west), z0 (north edge), w, h
  tileRect(lat, lon) { const [x0, z0] = this.toXZ(lat + 1, lon); return { x0, z0, w: this.mx, h: this.mz }; }
}

export const tileName = (lat, lon) => `${lat >= 0 ? 'N' : 'S'}${String(Math.abs(lat)).padStart(2, '0')}${lon >= 0 ? 'E' : 'W'}${String(Math.abs(lon)).padStart(3, '0')}`;
export const parseTile = (s) => { const m = /^([NS])(\d\d)([EW])(\d\d\d)$/.exec(s); return m ? { lat: (m[1] === 'N' ? 1 : -1) * +m[2], lon: (m[3] === 'E' ? 1 : -1) * +m[4] } : null; };
