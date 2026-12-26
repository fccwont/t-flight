// Ground handling garage of a real airport and the drive between it and the stands (services.js, pushback.js).
//  DEPOTS: airport id -> list of { x, z (front middle of the hall, metres from the airport reference point), hdg (direction the doors
//  look to, degrees), n bays }. aptgen.js paves its forecourt and builds the hall (sim/world/gse.js).
//  Road: way over the apron / taxiways round buildings, parked aircraft, equipment and masts (A* on a 4 m grid, soft clearance),
//  then a smooth line, driven on its right-hand side.
import * as THREE from 'three';

export const BAY = 6.4, DOOR_W = 5.0, DOOR_H = 6.2, HALL_D = 17, HALL_H = 8.6, ANNEX = 7;
export const DEPOTS = {
  // Esenboga: south end of Apron 2, where the airport's ground equipment park is
  // The other aprons are cut off from it by the runways: an invented hall on a free edge of each.
  LTAC: [
    { x: 596.3, z: 766.8, hdg: 351.6 },
    { x: -518.7, z: 1188.8, hdg: 120 },
    { x: -715.7, z: 84, hdg: 36 },
    { x: 104.3, z: -1173.2, hdg: 37 },
  ].map((q) => ({ n: 7, name: 'YER HİZMETLERİ · GROUND HANDLING', ...q })),
};
const rad = Math.PI / 180;
// hall geometry in world coordinates: out = unit vector through the doors, along = to the right seen from outside in …
export const depotFrames = (a) => (DEPOTS[a.id] || []).map((D) => depotFrame(a, D));
export function depotFrame(a, D = DEPOTS[a.id]?.[0]) {
  if (!D) return null;
  const h = D.hdg * rad, out = new THREE.Vector3(Math.sin(h), 0, -Math.cos(h)), along = new THREE.Vector3(-out.z, 0, out.x), n = D.n || 7;
  const front = new THREE.Vector3(a.x + D.x, 0, a.z + D.z), Wm = n * BAY, w = Wm + ANNEX;
  // local frame of buildGseGarage: x along, -z out, hall at x = -w/2 … -w/2 + Wm; origin = middle of the footprint
  const c = front.clone().addScaledVector(out, -HALL_D / 2), door = (i) => front.clone().addScaledVector(along, -w / 2 + BAY * (i + 0.5));
  return { out, along, n, w, c, yaw: Math.atan2(-out.x, -out.z), door, front, spec: { type: 'gse', w, d: HALL_D, h: HALL_H, bays: n, doorW: DOOR_W, doorH: DOOR_H, open: 'all', name: D.name } };
}
// paved ground under the hall and in front of it (joined to the apron), ring in world metres
export const depotPads = (a) => (DEPOTS[a.id] || []).map((D) => depotPad(a, D));
function depotPad(a, D) {
  const F = depotFrame(a, D), q = (l, o) => { const p = F.front.clone().addScaledVector(F.along, l).addScaledVector(F.out, o); return [p.x, p.z]; }, s = F.w / 2 + 3, e = D.reach || 26;
  return [q(-s, -HALL_D - 2), q(s, -HALL_D - 2), q(s, e), q(-s, e)];
}

const C = 4;
export class Road {
  // at(x, z): pavement class (Raster), obs: oriented boxes { x, z, ax, az, hx, hz }, rings: building outlines, box: [x0, z0, x1, z1]
  constructor(at, obs, rings, [x0, z0, x1, z1]) {
    Object.assign(this, { at, obs, rings, x0, z0, W: Math.ceil((x1 - x0) / C) + 1, H: Math.ceil((z1 - z0) / C) + 1 });
  }
  *build() {
    const { W, H, x0, z0 } = this, n = W * H, d = (this.d = new Float32Array(n)), k = (this.k = new Uint8Array(n));
    for (let j = 0; j < H; j++) { for (let i = 0; i < W; i++) { const v = this.at(x0 + (i + 0.5) * C, z0 + (j + 0.5) * C); k[j * W + i] = v; d[j * W + i] = v === 1 || v === 2 ? 1e3 : 0; } if (j % 24 === 0) yield; }
    for (const o of this.obs) {
      const r = o.hx + o.hz, i0 = Math.max(0, ((o.x - r - x0) / C) | 0), i1 = Math.min(W - 1, ((o.x + r - x0) / C) | 0), j0 = Math.max(0, ((o.z - r - z0) / C) | 0), j1 = Math.min(H - 1, ((o.z + r - z0) / C) | 0);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const px = x0 + (i + 0.5) * C - o.x, pz = z0 + (j + 0.5) * C - o.z; if (Math.abs(px * o.ax[0] + pz * o.ax[1]) <= o.hx + 3.2 && Math.abs(px * o.az[0] + pz * o.az[1]) <= o.hz + 3.2) d[j * W + i] = 0; }
    }
    yield;
    for (const g of this.rings) {
      const zs = g.map((p) => p[1]), j0 = Math.max(0, Math.floor((Math.min(...zs) - z0) / C - 1)), j1 = Math.min(H - 1, Math.ceil((Math.max(...zs) - z0) / C + 1));
      for (let j = j0; j <= j1; j++) { const z = z0 + (j + 0.5) * C, xs = []; for (let a = 0, b = g.length - 1; a < g.length; b = a++) if ((g[a][1] > z) !== (g[b][1] > z)) xs.push(g[a][0] + ((z - g[a][1]) / (g[b][1] - g[a][1])) * (g[b][0] - g[a][0])); xs.sort((a, b) => a - b); for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.floor((xs[q] - x0) / C)); i <= Math.min(W - 1, Math.floor((xs[q + 1] - x0) / C)); i++) d[j * W + i] = 0; }
      for (let a = 0, b = g.length - 1; a < g.length; b = a++) { const L = Math.hypot(g[a][0] - g[b][0], g[a][1] - g[b][1]); for (let s = 0; s <= L; s += 3) { const t = L ? s / L : 0, i = Math.floor((g[b][0] + (g[a][0] - g[b][0]) * t - x0) / C), j = Math.floor((g[b][1] + (g[a][1] - g[b][1]) * t - z0) / C); if (i >= 0 && j >= 0 && i < W && j < H) d[j * W + i] = 0; } }
    }
    yield;
    // distance to the nearest blocked cell (two-pass chamfer), metres
    const e = C, q = C * Math.SQRT2;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const c = j * W + i; let v = d[c]; if (i) v = Math.min(v, d[c - 1] + e); if (j) { v = Math.min(v, d[c - W] + e); if (i) v = Math.min(v, d[c - W - 1] + q); if (i < W - 1) v = Math.min(v, d[c - W + 1] + q); } d[c] = v; }
    yield;
    for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) { const c = j * W + i; let v = d[c]; if (i < W - 1) v = Math.min(v, d[c + 1] + e); if (j < H - 1) { v = Math.min(v, d[c + W] + e); if (i < W - 1) v = Math.min(v, d[c + W + 1] + q); if (i) v = Math.min(v, d[c + W - 1] + q); } d[c] = v; }
    yield;
  }
  clear(x, z) { const i = Math.floor((x - this.x0) / C), j = Math.floor((z - this.z0) / C); return i < 0 || j < 0 || i >= this.W || j >= this.H ? 0 : this.d[j * this.W + i]; }
  _cell(p) { // nearest free cell
    const { W, H, x0, z0, d } = this, i0 = Math.floor((p.x - x0) / C), j0 = Math.floor((p.z - z0) / C);
    let best = -1, bd = 1e9;
    for (let j = Math.max(0, j0 - 5); j <= Math.min(H - 1, j0 + 5); j++) for (let i = Math.max(0, i0 - 5); i <= Math.min(W - 1, i0 + 5); i++) if (d[j * W + i] > 0) { const e = Math.hypot(i - i0, j - j0); if (e < bd) { bd = e; best = j * W + i; } }
    return best;
  }
  // way from a to b (Vector3): smoothed points about every 6 m incl. both ends, or null
  *route(a, b) {
    const { W, H, d, k, x0, z0 } = this, s = this._cell(a), t = this._cell(b);
    if (s < 0 || t < 0) return null;
    const g = new Float32Array(W * H).fill(1e9), from = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H), hp = [], hk = [], ti = t % W, tj = (t / W) | 0;
    const push = (c, f) => { let i = hp.length; hp.push(c); hk.push(f); while (i) { const p = (i - 1) >> 1; if (hk[p] <= hk[i]) break; [hp[p], hp[i]] = [hp[i], hp[p]]; [hk[p], hk[i]] = [hk[i], hk[p]]; i = p; } };
    const pop = () => { const r = hp[0], c = hp.pop(), f = hk.pop(); if (hp.length) { hp[0] = c; hk[0] = f; let i = 0; for (;;) { let m = 2 * i + 1; if (m >= hp.length) break; if (m + 1 < hp.length && hk[m + 1] < hk[m]) m++; if (hk[i] <= hk[m]) break; [hp[m], hp[i]] = [hp[i], hp[m]]; [hk[m], hk[i]] = [hk[i], hk[m]]; i = m; } } return r; };
    const est = (c) => 1.25 * Math.hypot((c % W) - ti, ((c / W) | 0) - tj);
    g[s] = 0; push(s, est(s));
    let it = 0;
    while (hp.length) {
      const c = pop();
      if (done[c]) continue;
      done[c] = 1;
      if (c === t) break;
      if (++it % 1500 === 0) yield;
      const i = c % W, j = (c / W) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
        const n = jj * W + ii, D = d[n];
        if (!(D > 0) || done[n]) continue;
        const f = g[c] + (di && dj ? Math.SQRT2 : 1) * ((D < 6 ? 7 : D < 10 ? 1.8 : 1) * (k[n] === 2 ? 1.25 : 1));
        if (f < g[n]) { g[n] = f; from[n] = c; push(n, f + est(n)); }
      }
    }
    if (from[t] < 0 && s !== t) return null;
    const P = [];
    for (let c = t; c >= 0; c = from[c]) { P.push(new THREE.Vector3(x0 + ((c % W) + 0.5) * C, 0, z0 + (((c / W) | 0) + 0.5) * C)); if (c === s) break; }
    P.reverse(); if (this.clear(a.x, a.z) >= 4) P[0] = a.clone(); if (this.clear(b.x, b.z) >= 4) P[P.length - 1] = b.clone();
    yield;
    // straighten: longest line of sight that keeps about the clearance of the found way
    const see = (p, q, lim) => { const L = p.distanceTo(q); for (let u = 2; u < L; u += 2) if (this.clear(p.x + ((q.x - p.x) * u) / L, p.z + ((q.z - p.z) * u) / L) < lim) return false; return true; };
    const S = [P[0]];
    for (let i = 0; i < P.length - 1;) {
      let j = i + 1, low = 1e9;
      for (let q = i + 1; q < Math.min(P.length, i + 60); q++) { low = Math.min(low, Math.max(4, this.clear(P[q].x, P[q].z))); if (see(P[i], P[q], Math.min(8, low))) j = q; }
      S.push(P[j]); i = j;
    }
    return S;
  }
  // rounded corners (radius up to R) + right-hand lane; ends are kept
  smooth(S, R = 14, lane = 3) {
    let o = [S[0].clone()];
    for (let i = 1; i < S.length - 1; i++) {
      const p = S[i], u = S[i - 1].clone().sub(p), v = S[i + 1].clone().sub(p), lu = u.length(), lv = v.length();
      const r = Math.min(R, lu * 0.48, lv * 0.48); if (r < 0.5) { o.push(p.clone()); continue; }
      u.multiplyScalar(r / lu); v.multiplyScalar(r / lv);
      for (let q = 0; q <= 4; q++) { const t = q / 4, w = (1 - t) * (1 - t), x = t * t; o.push(p.clone().addScaledVector(u, w).addScaledVector(v, x)); }
    }
    o.push(S[S.length - 1].clone());
    // even points
    const pts = [o[0]]; let left = 5;
    for (let i = 1; i < o.length; i++) { let a = o[i - 1]; const b = o[i]; let L = a.distanceTo(b); while (L > left) { a = a.clone().lerp(b, left / L); pts.push(a); L = a.distanceTo(b); left = 5; } left -= L; }
    const end = o[o.length - 1]; if (pts[pts.length - 1].distanceTo(end) < 2.5 && pts.length > 1) pts.pop(); pts.push(end);
    return pts.map((p, i) => {
      if (!i || i === pts.length - 1) return p;
      const t = pts[i + 1].clone().sub(pts[i - 1]).normalize(), k = Math.min(1, i / 4, (pts.length - 1 - i) / 4) * lane, q = new THREE.Vector3(p.x - t.z * k, 0, p.z + t.x * k);
      return this.clear(q.x, q.z) >= 4 ? q : p;
    });
  }
}
