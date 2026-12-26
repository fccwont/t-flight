// Procedural Cessna 172SP exterior. Body frame: nose −Z, up +Y, right wing +X, origin = CG.
import * as THREE from 'three';
import { DEG, clamp, lerp, monotoneSpline, paramSurface, nacaSection, loftSections, mirrorX, merge, xf, rod, tube, latheZ } from './geom.js';
import { atlasUV } from './livery.js';

// ---------------- Fuselage shape ----------------
// z, top, bottom, half width, y of max width, superellipse exponent top / bottom
const ST = [
  [-2.132, -0.045, -0.095, 0.02, -0.07, 2.2, 2.2],
  [-2.127, 0.04, -0.235, 0.2, -0.07, 2.3, 2.3],
  [-2.117, 0.1, -0.325, 0.3, -0.07, 2.4, 2.4],
  [-2.1, 0.135, -0.37, 0.335, -0.07, 2.4, 2.4],
  [-2.02, 0.22, -0.46, 0.42, -0.08, 2.6, 2.6],
  [-1.85, 0.3, -0.54, 0.48, -0.08, 2.8, 2.8],
  [-1.55, 0.36, -0.59, 0.51, -0.06, 3.0, 3.0],
  [-1.15, 0.41, -0.61, 0.548, 0.06, 4.4, 3.4],
  [-0.95, 0.54, -0.61, 0.56, 0.14, 5.5, 3.6],
  [-0.7, 0.71, -0.6, 0.562, 0.18, 5.5, 3.8],
  [-0.42, 0.875, -0.59, 0.562, 0.2, 5.0, 3.8],
  [0.2, 0.89, -0.58, 0.56, 0.18, 4.4, 3.8],
  [0.8, 0.885, -0.56, 0.545, 0.17, 4.0, 3.6],
  [1.25, 0.84, -0.5, 0.5, 0.14, 3.4, 3.2],
  [1.7, 0.7, -0.44, 0.43, 0.1, 3.0, 3.0],
  [2.3, 0.52, -0.38, 0.33, 0.06, 2.8, 2.8],
  [3.1, 0.33, -0.33, 0.24, 0.0, 2.6, 2.6],
  [4.0, 0.2, -0.29, 0.165, -0.04, 2.4, 2.4],
  [4.8, 0.1, -0.25, 0.115, -0.08, 2.3, 2.3],
  [5.4, 0.03, -0.19, 0.07, -0.09, 2.2, 2.2],
  [5.62, -0.03, -0.15, 0.015, -0.09, 2.2, 2.2],
];
export const FUS_Z0 = ST[0][0], FUS_Z1 = ST[ST.length - 1][0];
const SPL = [1, 2, 3, 4, 5, 6].map((c) => monotoneSpline(ST.map((s) => s[0]), ST.map((s) => s[c])));
export function fusSec(z, out = {}, inset = 0) {
  out.top = SPL[0](z) - inset;
  out.bot = SPL[1](z) + inset;
  out.hw = Math.max(0.001, SPL[2](z) - inset);
  out.mid = SPL[3](z);
  out.nT = SPL[4](z);
  out.nB = SPL[5](z);
  return out;
}
const _S = {};
export function fusPoint(z, t, out, inset = 0) {
  const S = fusSec(z, _S, inset);
  const s = Math.sin(t), c = Math.cos(t);
  const up = c >= 0, e = 2 / (up ? S.nT : S.nB);
  out.set(S.hw * Math.sign(s) * Math.abs(s) ** e, S.mid + (up ? S.top - S.mid : S.mid - S.bot) * Math.sign(c) * Math.abs(c) ** e, z);
  return out;
}

// ---------------- Wing planform ----------------
const DIH = 1.73 * DEG;
export const WING = {
  te: 1.22,
  le: (x) => (x <= 2.6 ? -0.42 : lerp(-0.42, 0.1, (x - 2.6) / (5.28 - 2.6))),
  y: (x) => 0.925 + Math.max(0, x) * Math.tan(DIH),
  inc: (x) => (x <= 2.6 ? 1.5 : lerp(1.5, -1.5, (x - 2.6) / 2.9)) * DEG,
  flapHinge: 0.8, ailHinge: 0.85,
};
function wingStation(x, opts = {}) {
  const le = opts.le ?? WING.le(x), te = opts.te ?? WING.te, c = te - le, inc = WING.inc(x);
  const tc = opts.tc ?? c;
  return {
    x, le, chord: c,
    o: new THREE.Vector3(x, WING.y(x) + (opts.dy || 0), le),
    c: new THREE.Vector3(0, -Math.sin(inc), Math.cos(inc)).multiplyScalar(c),
    t: new THREE.Vector3(-Math.sin(DIH) * Math.cos(inc), Math.cos(DIH) * Math.cos(inc), Math.sin(inc)).multiplyScalar(tc * (opts.ts ?? 1)),
  };
}
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

// Wing UV: u = (x + 5.6) / 11.2, v = 0.5 ± 0.5 · chord fraction (top / bottom)
const wingUV = (si, p, pos, st) => {
  const f = clamp((pos.z - st.le) / st.chord, 0, 1);
  return [(pos.x + 5.6) / 11.2, p.y >= 0 ? 0.5 + 0.5 * f : 0.5 - 0.5 * f];
};

export function buildExterior(Q, M) {
  const hi = Q.level !== 'low';
  // Static geometry is merged per (part, material). Detachable parts (see sim/CONTRACT.md "Damage") live in
  // their own groups from the start, so breaking one off is just reparenting that group into a debris body.
  const root = new THREE.Group();
  root.name = 'exterior';
  const parts = {};
  const node = (name, parent = root, pivot = null) => {
    const g = new THREE.Group();
    g.name = name;
    if (pivot) g.position.copy(pivot);
    parent.add(g);
    // holder cancels the pivot so children keep body coordinates
    let h = g;
    if (pivot) { h = new THREE.Group(); h.position.copy(pivot).negate(); g.add(h); }
    parts[name] = g;
    g.userData.holder = h;
    return h;
  };
  const P = { body: root };
  P.rightWingInner = node('rightWingInner');
  P.leftWingInner = node('leftWingInner');
  P.rightWingOuter = node('rightWingOuter', P.rightWingInner); // outer panels ride on the inner ones
  P.leftWingOuter = node('leftWingOuter', P.leftWingInner);
  P.hstab = node('hstab');
  P.vstab = node('vstab');
  P.noseGear = node('noseGear', root, new THREE.Vector3(0, -0.5, -1.55));
  let cur = 'body';
  const buckets = new Map(); // part -> Map(material -> [geo])
  const add = (mat, geo, part = cur) => {
    let b = buckets.get(part);
    if (!b) buckets.set(part, (b = new Map()));
    if (!b.has(mat)) b.set(mat, []);
    b.get(mat).push(geo);
  };
  const sideKey = (sx, what) => (sx < 0 ? 'left' : 'right') + what;
  const anim = {};
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const nAF = hi ? 22 : 12; // airfoil resolution (per side)

  // ---- Fuselage skin ----
  const L = FUS_Z1 - FUS_Z0;
  const nu = hi ? 170 : 90, nv = hi ? 80 : 44;
  // concentrate rows near the nose lip
  const zOf = (u) => {
    const a = 0.06; // first 6 % of u covers the lip region (−2.132..−2.05)
    return u < a ? FUS_Z0 + (u / a) * 0.08 : FUS_Z0 + 0.08 + ((u - a) / (1 - a)) * (L - 0.08);
  };
  const fusUV = (z, v) => [(z - FUS_Z0) / L, v];
  const fus = paramSurface(nu, nv, (u, v, out) => fusPoint(zOf(u), v * Math.PI * 2, out), { closedV: true, uv: (u, v) => fusUV(zOf(u), v) });
  const fusMesh = new THREE.Mesh(fus, M.paintFus);
  fusMesh.name = 'fuselage';
  fusMesh.castShadow = fusMesh.receiveShadow = true;
  root.add(fusMesh);

  // glass (inset slightly), cabin z range only
  const gz0 = -1.2, gz1 = 2.05;
  const glassGeo = paramSurface(hi ? 70 : 40, nv, (u, v, out) => fusPoint(lerp(gz0, gz1, u), v * Math.PI * 2, out, 0.004), { closedV: true, uv: (u, v) => fusUV(lerp(gz0, gz1, u), v) });
  const glass = new THREE.Mesh(glassGeo, M.glass);
  glass.name = 'glass';
  glass.renderOrder = 5;
  root.add(glass);

  // interior shell (inward-facing), cabin only
  const iz0 = -1.15, iz1 = 2.35;
  const shellGeo = paramSurface(hi ? 80 : 44, nv, (u, v, out) => fusPoint(lerp(iz0, iz1, u), v * Math.PI * 2, out, 0.028), { closedV: true, flip: true, uv: (u, v) => fusUV(lerp(iz0, iz1, u), v) });
  const shell = new THREE.Mesh(shellGeo, M.interiorShell);
  shell.name = 'cabinShell';
  shell.receiveShadow = true;
  // rear bulkhead + firewall caps
  const capAt = (z, inset, facing) => {
    const pts = [];
    const p = new THREE.Vector3();
    const N = 40;
    for (let i = 0; i < N; i++) { fusPoint(z, (i / N) * Math.PI * 2, p, inset); pts.push(p.clone()); }
    const pos = [0, fusSec(z).mid, z], idx = [];
    pts.forEach((q) => pos.push(q.x, q.y, q.z));
    for (let i = 0; i < N; i++) { const a = 1 + i, b = 1 + ((i + 1) % N); facing > 0 ? idx.push(0, a, b) : idx.push(0, b, a); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const bulk = merge([capAt(iz1 - 0.002, 0.028, 1), capAt(iz0 + 0.002, 0.028, -1)]);
  const bulkMesh = new THREE.Mesh(bulk, M.cabinTrim);
  bulkMesh.receiveShadow = true;

  // ---- Spinner + cowl inlets ----
  const nose = new THREE.Group();
  for (const sx of [-1, 1]) {
    const ring = new THREE.TorusGeometry(0.058, 0.014, 8, hi ? 28 : 14);
    xf(ring, [sx * 0.245, -0.005, -2.118], [0, 0, 0], [1, 0.82, 1]);
    add(M.paintPlain, ring);
    const hole = new THREE.CircleGeometry(0.058, hi ? 24 : 12);
    xf(hole, [sx * 0.245, -0.005, -2.112], [0, Math.PI, 0], [1, 0.82, 1]);
    add(M.black, hole);
  }
  // lower cowl air exit + exhaust (right side)
  add(M.black, xf(new THREE.BoxGeometry(0.34, 0.02, 0.12), [0, -0.605, -1.25]));
  add(M.steel, rod([0.2, -0.56, -1.42], [0.24, -0.69, -1.3], 0.022, 10));
  add(M.black, xf(new THREE.CircleGeometry(0.018, 10), [0.241, -0.692, -1.299], [Math.PI / 2 + 0.6, 0, 0]));

  // ---- Wings ----
  const flapHingeFrac = (x) => (WING.flapHinge - WING.le(x)) / (WING.te - WING.le(x));
  const ailHingeFrac = (x) => (WING.ailHinge - WING.le(x)) / (WING.te - WING.le(x));
  const NACA = (opt) => nacaSection(0.02, 0.4, 0.12, nAF, opt);
  const wingParts = [];
  // A: root → flap end, cut at flap hinge
  {
    const xs = [0, 0.3, 0.6, 1.0, 1.5, 2.0, 2.4, 2.6, 2.75, 2.95];
    const st = xs.map((x) => wingStation(x));
    wingParts.push(loftSections(st, (i) => NACA({ x1: flapHingeFrac(xs[i]) }), { capEnd: true, uv: wingUV }));
  }
  // B: gap between flap and aileron, full chord
  {
    const xs = [2.95, 3.05];
    wingParts.push(loftSections(xs.map((x) => wingStation(x)), NACA({}), { capStart: true, capEnd: true, uv: wingUV }));
  }
  // C: aileron span, cut at aileron hinge
  {
    const xs = range(3.05, 5.1, hi ? 8 : 4);
    wingParts.push(loftSections(xs.map((x) => wingStation(x)), (i) => NACA({ x1: ailHingeFrac(xs[i]) }), { capStart: true, capEnd: true, uv: wingUV }));
  }
  // D: outboard of aileron + rounded tip
  {
    const st = [wingStation(5.1), wingStation(5.2), wingStation(5.28)];
    const tip = wingStation(5.28);
    const ct = tip.chord;
    const N = hi ? 8 : 4;
    for (let k = 1; k <= N; k++) {
      const f = k / N, a = (f * Math.PI) / 2;
      const x = 5.28 + 0.2 * Math.sin(a);
      const le = tip.le + (1 - Math.cos(a)) * 0.42 * ct, te = WING.te - (1 - Math.cos(a)) * 0.18 * ct;
      st.push(wingStation(x, { le, te, tc: ct, ts: Math.max(0.06, Math.cos(a) ** 0.7) / ((te - le) / ct) * ((te - le) / ct), dy: 0.012 * Math.sin(a) }));
    }
    wingParts.push(loftSections(st, NACA({}), { capStart: true, capEnd: true, uv: wingUV }));
  }
  {
    const inR = merge([wingParts[0]]), outR = merge(wingParts.slice(1));
    const flipU = (g) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); return g; };
    const panel = (geo, part, name) => {
      const m = new THREE.Mesh(geo, M.paintWing);
      m.name = name;
      m.castShadow = m.receiveShadow = true;
      P[part].add(m);
    };
    panel(inR, 'rightWingInner', 'wingInnerR');
    panel(outR, 'rightWingOuter', 'wingOuterR');
    panel(flipU(mirrorX(inR)), 'leftWingInner', 'wingInnerL');
    panel(flipU(mirrorX(outR)), 'leftWingOuter', 'wingOuterL');
  }

  // flaps & ailerons (hinged parts)
  const hinged = (geo, pivot, axis, mat, name, parent = root) => {
    geo.translate(-pivot.x, -pivot.y, -pivot.z);
    const g = new THREE.Group();
    g.position.copy(pivot);
    g.userData.base = pivot.clone();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    g.name = name;
    parent.add(g);
    return { group: g, axis: axis.clone().normalize(), mesh: m };
  };
  {
    const xs = range(0.6, 2.92, hi ? 8 : 4);
    const fl = loftSections(xs.map((x) => wingStation(x)), (i) => NACA({ x0: flapHingeFrac(xs[i]), nose: true }), { capStart: true, capEnd: true, uv: wingUV });
    const xsA = range(3.08, 5.08, hi ? 8 : 4);
    const ai = loftSections(xsA.map((x) => wingStation(x)), (i) => NACA({ x0: ailHingeFrac(xsA[i]), nose: true }), { capStart: true, capEnd: true, uv: wingUV });
    const xm = 1.76, xa = 4.08;
    const fp = v3(xm, WING.y(xm) - 0.035, WING.flapHinge + 0.02);
    const ap = v3(xa, WING.y(xa) - 0.04, WING.ailHinge + 0.035);
    const axR = v3(Math.cos(DIH), Math.sin(DIH), 0), axL = v3(Math.cos(DIH), -Math.sin(DIH), 0);
    const flL = mirrorX(fl), aiL = mirrorX(ai);
    for (const g of [flL, aiL]) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
    anim.flapR = hinged(fl, fp.clone(), axR, M.paintWing, 'flapR', P.rightWingInner);
    anim.flapL = hinged(flL, v3(-fp.x, fp.y, fp.z), axL, M.paintWing, 'flapL', P.leftWingInner);
    anim.aileronR = hinged(ai, ap.clone(), axR, M.paintWing, 'aileronR', P.rightWingOuter);
    anim.aileronL = hinged(aiL, v3(-ap.x, ap.y, ap.z), axL, M.paintWing, 'aileronL', P.leftWingOuter);
    // flap wells (dark) visible when flaps extend
    for (const sx of [-1, 1]) {
      const y = WING.y(1.76);
      add(M.darkGrey, xf(new THREE.BoxGeometry(2.3, 0.03, 0.05), [sx * 1.77, y - 0.02, WING.flapHinge + 0.06], [0, 0, sx * DIH]), sideKey(sx, 'WingInner'));
    }
  }

  // wing root fairings (top fillet between wing and cabin roof)

  // ---- Struts (aerofoil-section tubes) + fairings ----
  for (const sx of [-1, 1]) {
    cur = sideKey(sx, 'WingInner');
    const A = v3(sx * 0.56, -0.32, 0.12), B = v3(sx * 2.62, WING.y(2.62) - 0.06, 0.0);
    const d = B.clone().sub(A), Ln = d.length();
    d.normalize();
    const zc = v3(0, 0, 1), side = new THREE.Vector3().crossVectors(d, zc).normalize(), fwd = new THREE.Vector3().crossVectors(side, d).normalize();
    const strut = paramSurface(hi ? 12 : 6, hi ? 16 : 10, (u, v, out) => {
      const a = v * Math.PI * 2;
      const ch = 0.05, th = 0.019;
      out.copy(A).addScaledVector(d, u * Ln).addScaledVector(fwd, Math.cos(a) * ch).addScaledVector(side, Math.sin(a) * th * (1 - 0.35 * Math.cos(a)));
      return out;
    }, { closedV: true });
    add(M.paintPlain, strut);
    const f1 = new THREE.SphereGeometry(1, 12, 8);
    f1.scale(0.035, 0.09, 0.12);
    xf(f1, [B.x, B.y + 0.02, B.z]);
    add(M.paintPlain, f1);
    const f2 = new THREE.SphereGeometry(1, 12, 8);
    f2.scale(0.05, 0.08, 0.14);
    xf(f2, [A.x - sx * 0.015, A.y, A.z]);
    add(M.paintPlain, f2);
  }
  cur = 'hstab';

  // ---- Horizontal tail ----
  const ST0 = { y: -0.085, hinge: 5.3 };
  const hLE = (x) => 4.56 + 0.27 * (Math.abs(x) / 1.62) ** 1.4;
  const hTE = (x) => 5.8 - 0.16 * (Math.abs(x) / 1.62);
  const hStation = (x, le = hLE(x), te = hTE(x), ts = 1, tcRef = null) => ({
    x, le, chord: te - le,
    o: v3(x, ST0.y, le), c: v3(0, 0, te - le), t: v3(0, (tcRef ?? te - le) * ts, 0),
  });
  const SYM = (t, opt) => nacaSection(0, 0.4, t, hi ? 14 : 8, opt);
  {
    const xs = range(0, 1.62, hi ? 6 : 3);
    const st = xs.map((x) => hStation(x));
    const frac = (x) => (ST0.hinge - hLE(x)) / (hTE(x) - hLE(x));
    const parts = [loftSections(st, (i) => SYM(0.1, { x1: frac(xs[i]) }), { capEnd: false, uv: (si, p, pos) => [0.5, 0.5] })];
    // rounded tip of the stabilizer (in front of hinge)
    const tipSt = [];
    const N = hi ? 6 : 3;
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI / 2;
      const x = 1.62 + 0.11 * Math.sin(a);
      const le = hLE(1.62) + (1 - Math.cos(a)) * 0.33;
      tipSt.push(hStation(x, le, hTE(1.62), Math.max(0.08, Math.cos(a) ** 0.8) * (hTE(1.62) - hLE(1.62)) / (hTE(1.62) - le)));
    }
    parts.push(loftSections(tipSt, (i) => SYM(0.1, { x1: clamp((ST0.hinge - tipSt[i].le) / tipSt[i].chord, 0.05, 0.99) }), { capEnd: true }));
    const hsR = merge(parts);
    add(M.paintPlain, hsR);
    add(M.paintPlain, mirrorX(hsR));
    // elevator (both halves, one hinged group) + trim tab
    const xe = range(0.11, 1.72, hi ? 8 : 4);
    const est = xe.map((x) => hStation(x, hLE(Math.min(x, 1.62)), hTE(Math.min(x, 1.62))));
    const el = loftSections(est, (i) => SYM(0.1, { x0: clamp((ST0.hinge - est[i].le) / est[i].chord, 0.2, 0.9), nose: true }), { capStart: true, capEnd: true });
    const elev = merge([el, mirrorX(el)]);
    anim.elevator = hinged(elev, v3(0, ST0.y, ST0.hinge + 0.02), v3(1, 0, 0), M.paintPlain, 'elevator', P.hstab);
    const tab = new THREE.BoxGeometry(0.5, 0.012, 0.1);
    tab.translate(0, 0, 0.05);
    const tg = new THREE.Group();
    const tm = new THREE.Mesh(tab, M.paintPlain);
    tm.castShadow = true;
    tg.add(tm);
    const tabTE = hTE(0.5);
    tg.position.set(0.5, 0, tabTE - 0.1 - (ST0.hinge + 0.02));
    anim.elevator.group.add(tg);
    anim.trimTab = { group: tg, axis: v3(1, 0, 0) };
  }

  // ---- Vertical tail: fin, dorsal, rudder ----
  const FT = 1.33, FB = 0.04; // fin top (before the rounded cap) and root height
  const fLE = (y) => 4.24 + 0.92 * ((y - FB) / (FT - FB));
  const fTE = (y) => 5.92 - 0.06 * ((y - FB) / (FT - FB));
  const fH = (y) => 5.42 + 0.12 * ((y + 0.2) / (FT + 0.25));
  const vStation = (y, le = fLE(y), te = fTE(y), ts = 1) => ({ y, le, chord: te - le, o: v3(0, y, le), c: v3(0, 0, te - le), t: v3((te - le) * ts, 0, 0) });
  const finUV = (si, p, pos, st, dup) => {
    // section point y ≥ 0 → +x side; LE seam duplicate belongs to the lower (−x) run
    const side = p.y > 1e-6 ? 1 : p.y < -1e-6 ? -1 : dup ? -1 : 1;
    return atlasUV(pos.x, pos.y, pos.z, side);
  };
  const seamLE = (sec) => {
    // mark the leading-edge point as UV seam
    let k = 0;
    sec.forEach((p, i) => { if (p.x < sec[k].x) k = i; });
    sec[k] = { ...sec[k], seam: true, y: 0 };
    return sec;
  };
  cur = 'vstab';
  {
    const ys = range(FB - 0.08, FT, hi ? 8 : 4);
    const st = ys.map((y) => vStation(y));
    const N = hi ? 5 : 3;
    for (let k = 1; k <= N; k++) {
      const a = (k / N) * Math.PI / 2;
      const y = FT + 0.08 * Math.sin(a);
      const le = fLE(FT) + (1 - Math.cos(a)) * 0.25;
      st.push(vStation(y, le, fTE(FT), Math.max(0.1, Math.cos(a) ** 0.8) * (fTE(FT) - fLE(FT)) / (fTE(FT) - le)));
    }
    const fin = loftSections(st, (i) => seamLE(SYM(0.09, { x1: clamp((fH(st[i].y) - st[i].le) / st[i].chord, 0.05, 0.98) })), { capEnd: true, uv: finUV });
    add(M.paintAtlas, fin);
    // dorsal fin: lofted along z
    const dz = range(1.95, 4.55, hi ? 12 : 6);
    const topLine = monotoneSpline([1.95, 2.6, 3.4, 4.2, 4.55], [0.615, 0.56, 0.48, 0.43, 0.47]);
    const dst = dz.map((z) => {
      const top = topLine(z), base = fusSec(z).top - 0.06, h = Math.max(0.02, top - base);
      const w = 0.012 + 0.035 * clamp((z - 1.95) / 2.5, 0, 1);
      return { z, le: z, chord: 1, o: v3(0, top, z), c: v3(0, -h, 0), t: v3(w / 0.12 * 1, 0, 0) };
    });
    const dorsal = loftSections(dst, seamLE(SYM(0.12, {})), { uv: finUV });
    add(M.paintAtlas, dorsal, 'body');
    // rudder
    const yr = range(-0.1, FT + 0.04, hi ? 10 : 5);
    const rst = [];
    // rounded bottom
    for (let k = 3; k >= 1; k--) {
      const a = (k / 3) * Math.PI / 2;
      const y = -0.1 - 0.1 * Math.sin(a);
      const te = fTE(y) - (1 - Math.cos(a)) * 0.28;
      rst.push(vStation(y, fLE(y), te, Math.max(0.1, Math.cos(a) ** 0.6) * (fTE(y) - fLE(y)) / (te - fLE(y))));
    }
    yr.forEach((y) => rst.push(vStation(y)));
    const RT = FT + 0.04;
    for (let k = 1; k <= 4; k++) {
      const a = (k / 4) * Math.PI / 2;
      const y = RT + 0.07 * Math.sin(a);
      const te = fTE(RT) - (1 - Math.cos(a)) * 0.25;
      rst.push(vStation(y, fLE(RT), te, Math.max(0.1, Math.cos(a) ** 0.6) * (fTE(RT) - fLE(RT)) / (te - fLE(RT))));
    }
    const rudGeo = loftSections(rst, (i) => seamLE(SYM(0.09, { x0: clamp((fH(rst[i].y) - rst[i].le) / rst[i].chord, 0.3, 0.95), nose: true })), { capStart: true, capEnd: true, uv: finUV });
    const hb = v3(0, -0.2, fH(-0.2) + 0.015), ht = v3(0, RT + 0.07, fH(RT + 0.07) + 0.015);
    anim.rudder = hinged(rudGeo, hb, ht.clone().sub(hb), M.paintAtlas, 'rudder', P.vstab);
  }
  cur = 'body';

  // ---- Prop & spinner ----
  const propGroup = new THREE.Group();
  propGroup.position.set(0, -0.1, -2.2);
  root.add(propGroup);
  const propRot = new THREE.Group();
  propGroup.add(propRot);
  const spinner = latheZ(range(0, 1, hi ? 18 : 10).map((f) => [Math.max(0.001, 0.168 * (1 - f) ** 0.62 * (1 - 0.12 * f)), 0.08 - f * 0.38]).reverse(), hi ? 32 : 16);
  spinner.rotateY(0); // profile in z: from tip (−0.26) to base (+0.08)
  const spinMesh = new THREE.Mesh(spinner, M.paintPlain);
  spinMesh.castShadow = true;
  propRot.add(spinMesh);
  // blades
  const blade = paramSurface(hi ? 26 : 12, hi ? 18 : 10, (u, v, out) => {
    const r = 0.16 + u * 0.79, rn = u;
    let ch = 0.07 + 0.07 * Math.sin(Math.min(1, rn * 1.25) * Math.PI * 0.75);
    if (rn > 0.86) ch *= Math.sqrt(Math.max(0, 1 - ((rn - 0.86) / 0.14) ** 2)) * 0.85 + 0.15 * (1 - (rn - 0.86) / 0.14);
    if (rn < 0.1) ch = lerp(0.05, ch, rn / 0.1);
    const beta = Math.atan(1.55 / (2 * Math.PI * r));
    const a = v * Math.PI * 2;
    const cx = Math.cos(a) * ch / 2, ty = Math.sin(a) * ch * (0.06 + 0.1 * (1 - rn)) * (Math.sin(a) > 0 ? 1.3 : 0.7);
    const cb = Math.cos(beta), sb = Math.sin(beta);
    out.set(cx * cb + ty * sb, r, -cx * sb + ty * cb);
    return out;
  }, { closedV: true });
  // vertex colours: front aluminium, back matte black, tips painted
  {
    const n = blade.attributes.normal, pos = blade.attributes.position, col = [];
    for (let i = 0; i < pos.count; i++) {
      const r = pos.getY(i);
      let c = n.getZ(i) < 0 ? [0.72, 0.73, 0.75] : [0.05, 0.05, 0.055];
      if (r > 0.86) c = r > 0.915 ? [0.85, 0.1, 0.08] : [0.95, 0.85, 0.82];
      col.push(...c);
    }
    blade.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  const blade2 = blade.clone().rotateZ(Math.PI);
  const blades = new THREE.Mesh(merge2([blade, blade2]), M.prop);
  blades.castShadow = true;
  propRot.add(blades);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.96, hi ? 64 : 32), M.propDisc);
  disc.position.z = 0.01;
  disc.renderOrder = 6;
  propGroup.add(disc);
  anim.prop = { group: propRot, blades, disc };

  // ---- Landing gear ----
  // nose: fixed outer strut + moving piston/fork/wheel/fairing
  add(M.steel, rod([0, -0.5, -1.55], [0, -0.86, -1.55], 0.036, 12), 'noseGear');
  add(M.black, rod([0.05, -0.62, -1.55], [0.05, -0.62, -1.75], 0.016, 8), 'noseGear'); // shimmy damper
  const noseMove = new THREE.Group();
  noseMove.name = 'noseWheel';
  P.noseGear.add(noseMove);
  parts.noseWheel = noseMove;
  const noseSteer = new THREE.Group();
  noseSteer.position.set(0, 0, -1.55);
  noseMove.add(noseSteer);
  {
    const parts = [];
    const chrome = rod([0, -0.8, 0], [0, -0.99, 0], 0.025, 12);
    const fork = merge([xf(new THREE.BoxGeometry(0.02, 0.2, 0.06), [0.075, -1.06, 0.0]), xf(new THREE.BoxGeometry(0.02, 0.2, 0.06), [-0.075, -1.06, 0.0]), xf(new THREE.BoxGeometry(0.17, 0.03, 0.08), [0, -0.975, 0])]);
    const links = merge([xf(new THREE.BoxGeometry(0.015, 0.1, 0.02), [0, -0.9, 0.05], [0.4, 0, 0]), xf(new THREE.BoxGeometry(0.015, 0.1, 0.02), [0, -0.97, 0.05], [-0.4, 0, 0])]);
    const nm1 = new THREE.Mesh(chrome, M.chrome), nm2 = new THREE.Mesh(merge([fork, links]), M.steel);
    const tire = tireGeo(0.18, 0.13, hi);
    tire.translate(0, -1.14, 0);
    const hub = rod([-0.055, -1.14, 0], [0.055, -1.14, 0], 0.07, 16);
    const nm3 = new THREE.Mesh(tire, M.rubber), nm4 = new THREE.Mesh(hub, M.paintPlain);
    const fair = fairingGeo(0.11, 0.2, 0.62, hi);
    xf(fair, [0, -1.06, -0.05]);
    const nm5 = new THREE.Mesh(fair, M.paintAtlasFair);
    for (const m of [nm1, nm2, nm3, nm4, nm5]) { m.castShadow = true; noseSteer.add(m); }
    void parts;
  }
  anim.nose = { move: noseMove, steer: noseSteer, part: parts.noseGear };
  // mains: spring legs pivoting at the fuselage
  anim.mains = [];
  for (const sx of [-1, 1]) {
    const g = new THREE.Group();
    const piv = v3(sx * 0.45, -0.56, 0.42);
    g.position.copy(piv);
    g.name = sideKey(sx, 'Gear');
    parts[g.name] = g;
    root.add(g);
    const leg = paramSurface(6, 12, (u, v, out) => {
      const A = v3(0, 0, 0), B = v3(sx * 0.74, -0.53, 0);
      const a = v * Math.PI * 2;
      const w = lerp(0.045, 0.03, u), t = lerp(0.016, 0.012, u);
      out.copy(A).lerp(B, u);
      const dir = B.clone().sub(A).normalize(), perp = v3(-dir.y, dir.x, 0);
      out.addScaledVector(perp, Math.sin(a) * t).add(v3(0, 0, Math.cos(a) * w));
      return out;
    }, { closedV: true });
    const lm = new THREE.Mesh(leg, M.paintPlain);
    const tire = tireGeo(0.215, 0.15, hi);
    const ax = v3(sx * 0.8, -0.54, 0);
    tire.translate(ax.x, ax.y, ax.z);
    const hub = rod([ax.x - 0.06, ax.y, 0], [ax.x + 0.06, ax.y, 0], 0.085, 16);
    const brake = xf(new THREE.BoxGeometry(0.04, 0.07, 0.09), [ax.x - sx * 0.09, ax.y + 0.07, 0.05]);
    const fair = fairingGeo(0.135, 0.24, 0.8, hi);
    xf(fair, [ax.x, ax.y + 0.03, -0.03]);
    const step = xf(new THREE.BoxGeometry(0.1, 0.012, 0.07), [sx * 0.42, -0.31, 0.06]);
    const meshes = [lm, new THREE.Mesh(tire, M.rubber), new THREE.Mesh(hub, M.paintPlain), new THREE.Mesh(brake, M.steel), new THREE.Mesh(fair, M.paintAtlasFair), new THREE.Mesh(step, M.steel)];
    for (const m of meshes) { m.castShadow = true; g.add(m); }
    anim.mains.push({ group: g, side: sx });
  }

  // ---- Antennas, pitot, details ----
  // COM whips on the cabin top (wing centre section)
  add(M.black, tube([[0, 1.05, 0.05], [0, 1.2, 0.18], [0, 1.36, 0.42]], 0.006, 8, 5));
  add(M.black, tube([[0, 1.05, 0.62], [0, 1.2, 0.75], [0, 1.34, 1.0]], 0.006, 8, 5));
  add(M.black, xf(new THREE.BoxGeometry(0.03, 0.012, 0.06), [0, 1.05, 0.06]));
  add(M.black, xf(new THREE.BoxGeometry(0.03, 0.012, 0.06), [0, 1.05, 0.63]));
  // VOR cat-whiskers on the fin top
  for (const sx of [-1, 1]) add(M.steel, rod([0, 1.4, 5.33], [sx * 0.42, 1.43, 5.6], 0.005, 6), 'vstab');
  // belly: transponder stub, marker boat, ADF sense
  add(M.black, rod([0, -0.58, 0.95], [0, -0.68, 0.98], 0.006, 6));
  add(M.black, xf(new THREE.CapsuleGeometry(0.02, 0.18, 4, 8), [0, -0.37, 2.4], [Math.PI / 2, 0, 0]));
  add(M.black, xf(new THREE.BoxGeometry(0.02, 0.05, 0.12), [0, 0.47, 2.75], [0.3, 0, 0])); // ELT/GPS blade on top of tailcone
  // pitot tube under the left wing
  {
    const x = -3.45, y = WING.y(3.45) - 0.07;
    add(M.steel, rod([x, y + 0.05, 0.0], [x, y - 0.06, 0.0], 0.008, 8), 'leftWingOuter');
    add(M.steel, rod([x, y - 0.06, 0.02], [x, y - 0.06, -0.32], 0.009, 8), 'leftWingOuter');
  }
  // stall warning slot (left LE), fuel vent tube, tie-downs
  add(M.black, xf(new THREE.BoxGeometry(0.07, 0.012, 0.02), [-1.55, WING.y(1.55) + 0.01, -0.435]), 'leftWingInner');
  add(M.steel, rod([-2.45, WING.y(2.45) - 0.05, 0.05], [-2.45, WING.y(2.45) - 0.14, -0.05], 0.005, 6), 'leftWingInner');
  for (const sx of [-1, 1]) add(M.steel, xf(new THREE.TorusGeometry(0.025, 0.006, 6, 12), [sx * 3.0, WING.y(3) - 0.1, 0.2], [0, Math.PI / 2, 0]), sideKey(sx, 'WingOuter'));
  add(M.steel, xf(new THREE.TorusGeometry(0.025, 0.006, 6, 12), [0, -0.25, 5.25], [0, Math.PI / 2, 0]));
  // door handles + external steps
  for (const sx of [-1, 1]) add(M.chrome, rod([sx * 0.568, 0.2, 0.18], [sx * 0.568, 0.2, 0.32], 0.008, 8));
  // tail stinger
  add(M.paintPlain, xf(new THREE.ConeGeometry(0.025, 0.16, 10), [0, -0.09, 5.68], [-Math.PI / 2, 0, 0]));

  // ---- Lights (fixtures) ----
  const tipX = 5.47, tipY = WING.y(5.4) + 0.015, tipZ = 0.12;
  const lights = {
    navL: v3(-tipX, tipY, tipZ), navR: v3(tipX, tipY, tipZ),
    strobeL: v3(-tipX - 0.01, tipY + 0.02, tipZ + 0.15), strobeR: v3(tipX + 0.01, tipY + 0.02, tipZ + 0.15),
    tail: v3(0, -0.2, 5.93), beacon: v3(0, 1.45, 5.24),
    landing: v3(-1.72, WING.y(1.72) + 0.005, -0.44), taxi: v3(-1.92, WING.y(1.92) + 0.005, -0.44),
  };
  const lens = (p, r, mat) => { const g = new THREE.SphereGeometry(r, 10, 8); g.translate(p.x, p.y, p.z); add(mat, g); };
  cur = 'leftWingOuter';
  lens(lights.navL, 0.03, M.lensRed);
  cur = 'rightWingOuter';
  lens(lights.navR, 0.03, M.lensGreen);
  cur = 'body';
  lens(lights.tail, 0.022, M.lensClear);
  add(M.lensRed, xf(new THREE.SphereGeometry(0.04, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [lights.beacon.x, lights.beacon.y - 0.02, lights.beacon.z], [0, 0, 0], [1, 1.3, 1.4]), 'vstab');
  add(M.black, xf(new THREE.CylinderGeometry(0.035, 0.04, 0.03, 12), [lights.beacon.x, lights.beacon.y - 0.03, lights.beacon.z]), 'vstab');
  // landing / taxi lamps in the left wing leading edge
  cur = 'leftWingInner';
  for (const p of [lights.landing, lights.taxi]) {
    add(M.lensClear, xf(new THREE.CircleGeometry(0.05, 16), [p.x, p.y, p.z - 0.004], [0, Math.PI, 0]));
    add(M.chrome, xf(new THREE.SphereGeometry(0.048, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), [p.x, p.y, p.z + 0.03], [-Math.PI / 2, 0, 0], [1, 1, 0.6]));
  }

  cur = 'body';

  // ---- merge static buckets (per part) ----
  for (const [part, b] of buckets) {
    for (const [mat, list] of b) {
      const g = merge(list);
      const m = new THREE.Mesh(g, mat);
      m.name = part === 'body' ? '' : part + 'Static';
      m.castShadow = m.receiveShadow = true;
      P[part].add(m);
    }
  }
  return { root, anim, glass, shell, bulk: bulkMesh, lights, fuselage: fusMesh, parts, spinner: spinMesh };
}

// merge that keeps a colour attribute
function merge2(list) {
  const out = list[0].clone();
  const pos = [], nor = [], col = [], uv = [], idx = [];
  let base = 0;
  for (const g of list) {
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); col.push(...g.attributes.color.array); uv.push(...g.attributes.uv.array);
    for (const i of g.index.array) idx.push(i + base);
    base += g.attributes.position.count;
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

// Tire: lathe around X axis
function tireGeo(R, W, hi) {
  const prof = [];
  const N = hi ? 14 : 8;
  for (let i = 0; i <= N; i++) {
    const a = -Math.PI / 2 + (i / N) * Math.PI;
    prof.push(new THREE.Vector2(R * 0.55 + (R * 0.45) * Math.cos(a) ** 0.7, (W / 2) * Math.sin(a)));
  }
  const g = new THREE.LatheGeometry(prof, hi ? 32 : 18);
  g.rotateZ(Math.PI / 2);
  return g;
}

// Wheel fairing (speed pant): teardrop along z, open nothing (tire pokes out below)
function fairingGeo(hw, hh, len, hi) {
  return paramSurface(hi ? 24 : 12, hi ? 24 : 14, (u, v, out) => {
    const z = -len * 0.4 + u * len;
    const f = u < 0.4 ? Math.sqrt(1 - ((0.4 - u) / 0.4) ** 2) : 1 - ((u - 0.4) / 0.6) ** 1.6 * 0.92;
    const a = v * Math.PI * 2;
    const s = Math.sin(a), c = Math.cos(a);
    out.set(hw * f * Math.sign(s) * Math.abs(s) ** 0.8, hh * f * Math.sign(c) * Math.abs(c) ** 0.9 + (u > 0.4 ? (u - 0.4) * 0.12 : 0), z);
    return out;
  }, { closedV: true, uv: (u, v, p) => [0, 0] });
}
