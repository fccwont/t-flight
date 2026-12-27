// FlightGear animation records of the imported A380-800 exterior (assets/models/a380.glb, node.userData.fg written by
// tools/gltf/ac2glb.mjs: rotate / translate / spin / select with centre + axis already in the pit frame) evaluated
// into one matrix per object. FG order: the first record is the innermost transform (applied first to the vertices).
//   get(prop) -> FG property value (FG units: deg, m, norm); spin records keep their angle in st.spin[i] (deg) unless
//   spinFn(rec) returns an absolute angle (deg) for it (wheels roll with our own wheel omega).
import * as THREE from 'three';

const DEG = Math.PI / 180;
const _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _T = new THREE.Matrix4(), _R = new THREE.Matrix4(), _Ti = new THREE.Matrix4();

// (FlightGear sorts these tables itself; in some of its files they run downward)
const sorted = (t) => { if (t.some((e, i) => i && e[0] < t[i - 1][0])) t.sort((a, b) => a[0] - b[0]); t.up = true; };
export function interp(tab, v) {
  if (!tab?.length) return v;
  if (!tab.up) sorted(tab);
  if (v <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) {
    if (v <= tab[i][0]) { const [a, b] = tab[i - 1], [c, d] = tab[i]; return b + ((d - b) * (v - a)) / (c - a || 1); }
  }
  return tab[tab.length - 1][1];
}

// the few SGExpression nodes the 777 uses (bogie pitch: rad2deg(atan((c3 - c1) / 1.49)) - 19)
export function evalExpr(e, get) {
  if (!e) return 0;
  const k = e.k || [], ev = (x) => evalExpr(x, get), args = () => k.map(ev);
  switch (e.t) {
    case 'expression': return k.length ? ev(k[0]) : +e.v || 0;
    case 'property': return get(String(e.v).replace(/^\//, ''));
    case 'value': return +e.v || 0;
    case 'sum': return args().reduce((a, b) => a + b, 0);
    case 'difference': case 'dif': { const a = args(); return a.slice(1).reduce((x, y) => x - y, a[0] ?? 0); }
    case 'product': case 'prod': return args().reduce((a, b) => a * b, 1);
    case 'div': { const a = args(); return a.slice(1).reduce((x, y) => (y ? x / y : 0), a[0] ?? 0); }
    case 'atan': return Math.atan(ev(k[0]));
    case 'rad2deg': return ev(k[0]) / DEG;
    case 'deg2rad': return ev(k[0]) * DEG;
    case 'abs': return Math.abs(ev(k[0]));
    case 'neg': return -ev(k[0]);
    default: return k.length ? ev(k[0]) : +e.v || 0;
  }
}

export function recValue(a, get) {
  let v = a.expr ? evalExpr(a.expr, get) : a.p ? get(a.p) : 0;
  if (a.interp) v = interp(a.interp, v);
  else v = v * (a.f ?? 1) + (a.o ?? 0);
  if (a.min != null) v = Math.max(a.min, v);
  if (a.max != null) v = Math.min(a.max, v);
  return v;
}

// recs -> out (Matrix4). st: per-object state { spin: [] }; dt for the FG spin records
export function fgMatrix(recs, get, st, dt, out, spinFn) {
  out.identity();
  for (let i = 0; i < recs.length; i++) {
    const a = recs[i];
    if (a.t === 'rotate' || a.t === 'spin') {
      let ang;
      if (a.t === 'spin') {
        const own = spinFn?.(a);
        if (own != null) ang = own;
        else { st.spin[i] = ((st.spin[i] || 0) + (a.p ? get(a.p) : 0) * (a.f ?? 1) * 6 * dt) % 360; ang = st.spin[i]; }
      } else ang = recValue(a, get);
      if (!ang) continue;
      const c = a.c || [0, 0, 0];
      _a.set(...(a.a || [0, 0, 1])).normalize();
      _q.setFromAxisAngle(_a, ang * DEG);
      _T.makeTranslation(c[0], c[1], c[2]).multiply(_R.makeRotationFromQuaternion(_q)).multiply(_Ti.makeTranslation(-c[0], -c[1], -c[2]));
      out.premultiply(_T);
    } else if (a.t === 'translate') {
      const d = recValue(a, get);
      if (!d) continue;
      _a.set(...(a.a || [0, 0, 1])).normalize();
      out.premultiply(_T.makeTranslation(_a.x * d, _a.y * d, _a.z * d));
    }
  }
  return out;
}
