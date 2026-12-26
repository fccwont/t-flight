// Atmosphere model behind the sky bake (GPU) and the sun / ambient colours (CPU): Rayleigh + aerosol + ozone with
// multiple scattering (after Hillaire 2020). Two small tables (transmittance, multiple scattering) are computed on the
// CPU when the haze changes; both sides then march the same way. Radiance is per unit of solar irradiance above the air.
const RG = 6360e3, RT = 6440e3, HTOP = RT - RG, HH = Math.sqrt(RT * RT - RG * RG);
const BR = [5.802e-6, 13.558e-6, 33.1e-6], BO = [0.65e-6, 1.881e-6, 0.085e-6];
const HR = 8000, HM = 1200, GM = 0.78, SSA = 1.08; // aerosol extinction / scattering
const ALB = 0.18; // mean ground albedo
const TO_RGB = [0.11, 0.063]; // the three wavelengths above stand for wide bands: red and blue take a little of green
export const TW = 64, TH = 24, MW = 32, MH = 12;
const ozo = (h) => Math.max(0, 1 - Math.abs(h - 25000) / 15000);
// aerosol scattering at sea level for the weather's haze factor (0.45 = clear air, 6 = fog)
export const aerosol = (hazeM) => 3.2e-5 * Math.pow(hazeM / 0.45, 1.1) * 0.8;

export class Atmosphere {
  constructor() {
    this.trans = new Float32Array(TW * TH * 4);
    this.ms = new Float32Array(MW * MH * 4);
    this.bm = -1;
  }

  // returns true when the tables were rebuilt
  setHaze(hazeM) {
    const bm = aerosol(hazeM);
    if (Math.abs(bm - this.bm) < 1e-9) return false;
    this.bm = bm;
    const T = this.trans;
    for (let j = 0; j < TH; j++) {
      const rho = (j / (TH - 1)) * HH, r = Math.sqrt(rho * rho + RG * RG), h = r - RG;
      const dmin = RT - r, dmax = rho + HH;
      for (let i = 0; i < TW; i++) {
        const d = dmin + (i / (TW - 1)) * (dmax - dmin);
        const mu = d < 1 ? 1 : Math.max(-1, Math.min(1, (HH * HH - rho * rho - d * d) / (2 * r * d)));
        let oR = 0, oM = 0, oO = 0;
        const N = 28;
        for (let k = 0; k < N; k++) {
          const a = k / N, b = (k + 1) / N, t = d * (a * a + b * b) / 2, ds = d * (b * b - a * a);
          const hq = Math.max(0, h + (2 * r * mu * t + t * t) / (Math.sqrt(r * r + 2 * r * mu * t + t * t) + r));
          oR += Math.exp(-hq / HR) * ds; oM += Math.exp(-hq / HM) * ds; oO += ozo(hq) * ds;
        }
        const o = (j * TW + i) * 4;
        for (let c = 0; c < 3; c++) T[o + c] = Math.exp(-(BR[c] * oR + bm * SSA * oM + BO[c] * oO));
        T[o + 3] = 1;
      }
    }
    // multiple scattering: isotropic second order, summed as a geometric series
    const M = this.ms, nA = 4, nE = 6, tt = [0, 0, 0]; // (azimuth: half circle, the other half mirrors it)
    for (let j = 0; j < MH; j++) {
      const v = j / (MH - 1), h = Math.max(5, v * v * HTOP * 0.98), r = RG + h;
      for (let i = 0; i < MW; i++) {
        const u = (i / (MW - 1)) * 2 - 1, mus = Math.sign(u) * u * u, sx = Math.sqrt(Math.max(0, 1 - mus * mus));
        const L2 = [0, 0, 0], F = [0, 0, 0];
        for (let e = 0; e < nE; e++) for (let a = 0; a < nA; a++) {
          const ce = -1 + (2 * (e + 0.5)) / nE, se = Math.sqrt(1 - ce * ce), ph = ((a + 0.5) / nA) * Math.PI;
          this._march(h, r, ce, se * Math.cos(ph), sx, mus, 12, true, L2, F, tt);
        }
        const o = (j * MW + i) * 4, n = nE * nA;
        for (let c = 0; c < 3; c++) M[o + c] = (L2[c] / n) / (1 - F[c] / n);
        M[o + 3] = 1;
      }
    }
    return true;
  }

  // transmittance from height h to space in direction cosine mu (no ground test)
  T(h, mu, out) {
    h = Math.max(0, Math.min(HTOP, h));
    const r = RG + h, rho = Math.sqrt(h * (2 * RG + h));
    const d = Math.max(0, -r * mu + Math.sqrt(Math.max(0, r * r * mu * mu + (RT - r) * (RT + r))));
    const dmin = RT - r, dmax = rho + HH;
    const x = Math.max(0, Math.min(1, (d - dmin) / Math.max(dmax - dmin, 1))) * (TW - 1), y = (rho / HH) * (TH - 1);
    const i = Math.min(TW - 2, x | 0), j = Math.min(TH - 2, y | 0), fx = x - i, fy = y - j, A = this.trans, o = (j * TW + i) * 4, p = o + TW * 4;
    for (let c = 0; c < 3; c++) out[c] = (A[o + c] * (1 - fx) + A[o + 4 + c] * fx) * (1 - fy) + (A[p + c] * (1 - fx) + A[p + 4 + c] * fx) * fy;
    return out;
  }

  Ms(h, mus, out) {
    const x = (0.5 + 0.5 * Math.sign(mus) * Math.sqrt(Math.abs(mus))) * (MW - 1), y = Math.sqrt(Math.max(0, Math.min(1, h / HTOP))) * (MH - 1);
    const i = Math.min(MW - 2, x | 0), j = Math.min(MH - 2, y | 0), fx = x - i, fy = y - j, A = this.ms, o = (j * MW + i) * 4, p = o + MW * 4;
    for (let c = 0; c < 3; c++) out[c] = (A[o + c] * (1 - fx) + A[o + 4 + c] * fx) * (1 - fy) + (A[p + c] * (1 - fx) + A[p + 4 + c] * fx) * fy;
    return out;
  }

  static sunVis(h, mus) {
    const m = -Math.sqrt(h * (2 * RG + h)) / (RG + h), x = Math.max(0, Math.min(1, (mus - m + 0.007) / 0.014));
    return x * x * (3 - 2 * x);
  }

  // view ray: mu = vertical cosine, vx = component along the sun's azimuth; sun (sx, mus)
  _march(h0, r0, mu, vx, sx, mus, N, iso, L, F, view) {
    const disc = mu * mu * r0 * r0 - h0 * (2 * RG + h0), hit = mu < 0 && disc > 0;
    const tmax = hit ? -r0 * mu - Math.sqrt(disc) : -r0 * mu + Math.sqrt(r0 * r0 * mu * mu + (RT - r0) * (RT + r0));
    const cs = mu * mus + vx * sx;
    const pR = iso ? 1 / (4 * Math.PI) : (3 / (16 * Math.PI)) * (1 + cs * cs);
    const g2 = GM * GM, pM = iso ? pR : ((3 / (8 * Math.PI)) * (1 - g2) * (1 + cs * cs)) / ((2 + g2) * Math.pow(1 + g2 - 2 * GM * cs, 1.5));
    const T = [1, 1, 1], S = [0, 0, 0], P = [0, 0, 0];
    for (let k = 0; k < N; k++) {
      const a = k / N, b = (k + 1) / N, t = tmax * (a * a + b * b) / 2, ds = tmax * (b * b - a * a);
      const r = Math.sqrt(r0 * r0 + 2 * r0 * mu * t + t * t), h = Math.max(0, h0 + (2 * r0 * mu * t + t * t) / (r + r0));
      const dR = Math.exp(-h / HR), dM = Math.exp(-h / HM) * this.bm, dO = ozo(h);
      const ms = (r0 * mus + t * cs) / r, vis = Atmosphere.sunVis(h, ms);
      this.T(h, ms, S);
      if (!iso) this.Ms(h, ms, P);
      for (let c = 0; c < 3; c++) {
        const sR = BR[c] * dR, ext = Math.max(sR + dM * SSA + BO[c] * dO, 1e-12), e = Math.exp(-ext * ds), w = (T[c] * (1 - e)) / ext;
        L[c] += w * ((sR * pR + dM * pM) * S[c] * vis + (iso ? 0 : (sR + dM) * P[c]));
        if (F) F[c] += w * (sR + dM);
        T[c] *= e;
      }
    }
    if (hit) {
      const ms = (r0 * mus + tmax * cs) / RG;
      this.T(0, Math.max(ms, 0), S);
      for (let c = 0; c < 3; c++) L[c] += T[c] * (ALB / Math.PI) * S[c] * Math.max(ms, 0);
    }
    view[0] = T[0]; view[1] = T[1]; view[2] = T[2];
  }

  // sky radiance; rd, sd = unit vectors [x, y, z]
  radiance(rd, sd, alt = 300, N = 32) {
    const h = Math.max(alt, 5), sx = Math.hypot(sd[0], sd[2]), L = [0, 0, 0];
    const vx = sx > 1e-6 ? (rd[0] * sd[0] + rd[2] * sd[2]) / sx : 0;
    this._march(h, RG + h, rd[1], vx, sx, sd[1], N, false, L, null, [0, 0, 0]);
    L[0] += (L[1] - L[0]) * TO_RGB[0]; L[2] += (L[1] - L[2]) * TO_RGB[1];
    return L;
  }

  sunT(sd, alt = 300) {
    const t = this.T(alt, sd[1], [0, 0, 0]), v = Atmosphere.sunVis(alt, sd[1]);
    return t.map((x) => x * v);
  }

  // irradiance of the sky dome on a level surface
  irradiance(sd, alt = 300) {
    const E = [0, 0, 0], nE = 8, nA = 4, az0 = Math.atan2(sd[2], sd[0]);
    for (let e = 0; e < nE; e++) for (let a = 0; a < nA; a++) {
      const y2 = (e + 0.5) / nE, y = Math.sqrt(y2), s = Math.sqrt(1 - y2), az = az0 + ((a + 0.5) / nA) * Math.PI; // cosine-weighted, mirrored about the sun plane
      const L = this.radiance([s * Math.cos(az), y, s * Math.sin(az)], sd, alt, 16);
      for (let c = 0; c < 3; c++) E[c] += (L[c] * Math.PI) / (nE * nA);
    }
    return E;
  }
}

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
const v3 = (a) => `vec3(${a.map((x) => x.toExponential(4)).join(', ')})`;
// uniforms: uTransT, uMsT (tables), uBm, uAlt
export const ATMO_GLSL = /* glsl */ `
uniform sampler2D uTransT; uniform sampler2D uMsT; uniform float uBm; uniform float uAlt;
const float RG = ${f(RG)}, RT = ${f(RT)}, HTOP = ${f(HTOP)}, HH = ${HH.toFixed(2)};
const vec3 BR = ${v3(BR)}, BO = ${v3(BO)};
vec3 airT(float h, float mu) {
  h = clamp(h, 0.0, HTOP);
  float r = RG + h, rho = sqrt(h * (2.0 * RG + h));
  float d = max(0.0, -r * mu + sqrt(max(0.0, r * r * mu * mu + (RT - r) * (RT + r))));
  float dmin = RT - r, dmax = rho + HH;
  vec2 uv = vec2(clamp((d - dmin) / max(dmax - dmin, 1.0), 0.0, 1.0), rho / HH);
  return textureLod(uTransT, (uv * vec2(${f(TW - 1)}, ${f(TH - 1)}) + 0.5) / vec2(${f(TW)}, ${f(TH)}), 0.0).rgb;
}
vec3 airMs(float h, float mus) {
  vec2 uv = vec2(0.5 + 0.5 * sign(mus) * sqrt(abs(mus)), sqrt(clamp(h / HTOP, 0.0, 1.0)));
  return textureLod(uMsT, (uv * vec2(${f(MW - 1)}, ${f(MH - 1)}) + 0.5) / vec2(${f(MW)}, ${f(MH)}), 0.0).rgb;
}
vec3 atmo(vec3 rd, vec3 sd) {
  float h0 = max(uAlt, 5.0), r0 = RG + h0, mu = rd.y;
  float disc = mu * mu * r0 * r0 - h0 * (2.0 * RG + h0);
  bool hit = mu < 0.0 && disc > 0.0;
  float tmax = hit ? -r0 * mu - sqrt(disc) : -r0 * mu + sqrt(r0 * r0 * mu * mu + (RT - r0) * (RT + r0));
  float cs = dot(rd, sd);
  float pR = 0.0596831 * (1.0 + cs * cs);
  float pM = 0.1193662 * ${f(1 - GM * GM)} * (1.0 + cs * cs) / (${f(2 + GM * GM)} * pow(max(${f(1 + GM * GM)} - ${f(2 * GM)} * cs, 1e-3), 1.5));
  vec3 T = vec3(1.0), L = vec3(0.0);
  const int N = 32;
  for (int k = 0; k < N; k++) {
    float a = float(k) / float(N), b = float(k + 1) / float(N), t = tmax * (a * a + b * b) * 0.5, ds = tmax * (b * b - a * a);
    float r = sqrt(r0 * r0 + 2.0 * r0 * mu * t + t * t), h = max(0.0, h0 + (2.0 * r0 * mu * t + t * t) / (r + r0));
    float dM = exp(-h / ${f(HM)}) * uBm, ms = (r0 * sd.y + t * cs) / r;
    float hz = -sqrt(h * (2.0 * RG + h)) / r, vis = smoothstep(hz - 0.007, hz + 0.007, ms);
    vec3 sR = BR * exp(-h / ${f(HR)});
    vec3 ext = max(sR + dM * ${f(SSA)} + BO * max(0.0, 1.0 - abs(h - 25000.0) / 15000.0), vec3(1e-12));
    vec3 e = exp(-ext * ds);
    L += T * (1.0 - e) / ext * ((sR * pR + dM * pM) * airT(h, ms) * vis + (sR + dM) * airMs(h, ms));
    T *= e;
  }
  if (hit) {
    float ms = max((r0 * sd.y + tmax * cs) / RG, 0.0);
    L += T * ${f(ALB / Math.PI)} * airT(0.0, ms) * ms;
  }
  return L + (L.ggg - L) * vec3(${f(TO_RGB[0])}, 0.0, ${f(TO_RGB[1])});
}
`;
