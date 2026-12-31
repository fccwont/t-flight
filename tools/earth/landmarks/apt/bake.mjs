// Bakes the airport models: node tools/earth/landmarks/apt/bake.mjs [ICAO…] [--fast]   (no ids = all; several processes may
// run on different airports, then `--index` rebuilds the catalogue from the per-airport .json files)
//   scenery/earth/airports/models/<ICAO>.near|far.lm.gz + <ICAO>.json, catalog.json
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { bakeAO, pack } from '../kit.mjs'; import { Mesh, Terminal, tower, obb, clean, area, ccw, despike, clipRect } from './aptkit.mjs'; import { links, findLinks } from './links.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), APT = path.resolve(HERE, '../../../../scenery/earth/airports'), OUT = path.join(APT, 'models'); fs.mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2), only = args.filter((a) => a[0] !== '-'), fast = args.includes('--fast'), K = 111194.9266;
const SPEC = {}; for (const f of fs.readdirSync(HERE).filter((f) => /^specs.*\.mjs$/.test(f))) Object.assign(SPEC, (await import(pathToFileURL(path.join(HERE, f)))).default);
const gz = (f) => (fs.existsSync(f) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f))) : null), segD = (p, a, b) => { const x = b[0] - a[0], z = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * z) / (x * x + z * z || 1))); return [a[0] + x * t, a[1] + z * t]; };
export function load(id) {
  const D = gz(path.join(APT, id + '.json.gz')), X = gz(path.join(APT, 'xp', id + '.json.gz'));
  const cen = (o) => { let a = 0, b = 0; for (let i = 0; i < o.length; i += 2) { a += o[i]; b += o[i + 1]; } return [a / o.length * 2, b / o.length * 2]; };
  const T = D.buildings.filter((b) => b.kind === 'terminal'), any = D.buildings.slice(), ar = (b) => { const o = b.outer, k = Math.cos(o[0] * Math.PI / 180), r = []; for (let i = 0; i < o.length; i += 2) r.push([(o[i + 1] - o[1]) * K * k, (o[0] - o[i]) * K]); return area(r); };
  T.sort((a, b) => ar(b) - ar(a)); any.sort((a, b) => ar(b) - ar(a));
  const tw = [...(D.towers || []).map((t) => ({ p: t.p, h: t.h, s: 'osm' })), ...D.buildings.filter((b) => b.kind === 'tower').map((b) => ({ p: cen(b.outer), h: b.h, a: ar(b) | 0, s: 'bld' })), ...((X && X.objs) || []).filter((o) => /control_towers|Control_Towers|\/towers\//.test(o.d) && !/base_buildings|_base\.|office/i.test(o.d)).map((o) => ({ p: [o.lat, o.lon], s: 'xp ' + o.d.split('/').pop() }))];
  return { D, X, T, any, tw, cen, ar };
}
export function bakeOne(id, S = SPEC[id]) {
  const { D, X, T, any, tw, cen } = load(id), t0 = Date.now();
  const items = (S.T || []).map((s) => ({ s, b: s.ring ? { outer: s.ring } : s.bi != null ? any[s.bi] : T[s.i ?? 0] })); for (const q of items) if (!q.b) throw new Error(id + ': no building for ' + JSON.stringify(q.s).slice(0, 80));
  const o0 = items.length ? cen(items[0].b.outer) : S.tower[0].at || tw[S.tower[0].k || 0].p, kx = K * Math.cos(o0[0] * Math.PI / 180);
  const L = (la, lo) => [(lo - o0[1]) * kx, (o0[0] - la) * K], ll = ([x, z]) => [+(o0[0] - z / K).toFixed(7), +(o0[1] + x / kx).toFixed(7)], pts = (a) => { const r = []; for (let i = 0; i + 1 < a.length; i += 2) r.push(L(a[i], a[i + 1])); return r; };
  // airside / landside: distance to stands + taxiways against public roads + car parks, ahead of the wall
  const dens = (r, st) => { const o = []; for (let i = 0; i + 1 < r.length; i++) { const l = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]), n = Math.max(1, Math.ceil(l / st)); for (let k = 0; k <= n; k++) o.push([r[i][0] + (r[i + 1][0] - r[i][0]) * k / n, r[i][1] + (r[i + 1][1] - r[i][1]) * k / n]); } return o; };
  const near = (p) => p[0] * p[0] + p[1] * p[1] < 1.2e6, A = [...D.stands.flatMap((s) => pts(s.line || s.p || []).slice(-2)), ...D.taxiways.flatMap((t) => dens(pts(t.pts), 20)), ...D.aprons.flatMap((a) => dens(pts(a.outer), 25))].filter(near), G = [...D.roads.filter((r) => !/service|track|path|foot/.test(r.cls)).flatMap((r) => dens(pts(r.pts), 15)), ...(D.parkings || []).flatMap((a) => dens(pts(a.outer), 12))].filter(near);
  const md = (P, m, n) => { let b = 1e9; for (const p of P) { const x = p[0] - m[0], z = p[1] - m[1], d = Math.hypot(x, z); if (d < b && x * n[0] + z * n[1] > 0.55 * d) b = d; } return b; };
  const out = { id, lat: +o0[0].toFixed(7), lon: +o0[1].toFixed(7), heading: 0, T: [], tw: [], lod: {}, est: S.est || 0, src: S.src };
  const frames = items.map(({ s, b }) => {
    let R = s.spike ? despike(pts(b.outer), s.spike) : clean(pts(b.outer)); let u = s.ax != null ? [Math.sin(s.ax * Math.PI / 180), -Math.cos(s.ax * Math.PI / 180)] : obb(R), v = [-u[1], u[0]];
    const c = [0, 1].map((k) => R.reduce((q, p) => q + p[k], 0) / R.length); let vs;
    if (s.air != null) { const a = [Math.sin(s.air * Math.PI / 180), -Math.cos(s.air * Math.PI / 180)]; vs = a; if (Math.abs(a[0] * v[0] + a[1] * v[1]) < 0.7) { const t = u; u = v; v = [-t[0], -t[1]]; } }
    else { let sx = 0, sz = 0; for (const p of A) { const x = p[0] - c[0], z = p[1] - c[1], d = Math.hypot(x, z) + 30; if (d < 400) { sx += x / d / d; sz += z / d / d; } } let gx = 0, gz2 = 0; for (const p of G) { const x = p[0] - c[0], z = p[1] - c[1], d = Math.hypot(x, z) + 30; if (d < 400) { gx += x / d / d; gz2 += z / d / d; } } const na = Math.hypot(sx, sz) || 1, ng = Math.hypot(gx, gz2) || 1; vs = [sx / na - gx / ng, sz / na - gz2 / ng]; const spanU = Math.max(...R.map((p) => p[0] * u[0] + p[1] * u[1])) - Math.min(...R.map((p) => p[0] * u[0] + p[1] * u[1])), spanV = Math.max(...R.map((p) => p[0] * v[0] + p[1] * v[1])) - Math.min(...R.map((p) => p[0] * v[0] + p[1] * v[1])); if (Math.abs(vs[0] * v[0] + vs[1] * v[1]) < Math.abs(vs[0] * u[0] + vs[1] * u[1]) * (spanU > spanV * 1.25 ? 0.6 : 1)) { const t = u; u = v; v = [-t[0], -t[1]]; } }
    if (vs[0] * v[0] + vs[1] * v[1] < 0) v = [-v[0], -v[1]]; u = [v[1], -v[0]]; // looking to the airside: u to the left hand
    if (s.flip) u = [-u[0], -u[1]];
    if (s.cut) { const U = R.map((p) => p[0] * u[0] + p[1] * u[1]), V = R.map((p) => p[0] * v[0] + p[1] * v[1]), a = Math.min(...U), b2 = Math.max(...U), c2 = Math.min(...V), d = Math.max(...V), q = s.cut; R = clean(clipRect(R, u, v, [a + (b2 - a) * q[0], a + (b2 - a) * q[1], c2 + (d - c2) * q[2], c2 + (d - c2) * q[3]])); }
    const memo = new Map(), side = (p, q) => { const k = `${p[0].toFixed(1)},${p[1].toFixed(1)},${q[0].toFixed(1)},${q[1].toFixed(1)}`; if (memo.has(k)) return memo.get(k); const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], f = n[0] * v[0] + n[1] * v[1]; let r = f > 0.6 ? 'a' : f < -0.6 ? 'l' : 's'; if (s.pier && l > 12) { const da = md(A, m, n), dg = md(G, m, n); if (da < 110 && da < dg) r = 'a'; } memo.set(k, r); return r; };
    return { R, u, v, side, o: c };
  });
  if (process.env.FRAMES) return frames.map((f, i) => ({ id, i, R: f.R.map((p) => [(p[0] * f.u[0] + p[1] * f.u[1]), (p[0] * f.v[0] + p[1] * f.v[1])]), side: f.R.map((p, k) => f.side(p, f.R[(k + 1) % f.R.length])), air: Math.round((Math.atan2(f.v[0], -f.v[1]) * 180 / Math.PI + 360) % 360), tw: tw.map((t) => { const q = L(...t.p); return [q[0] * f.u[0] + q[1] * f.u[1], q[0] * f.v[0] + q[1] * f.v[1]]; }), name: items[i].b.name }));
  out.air = frames.map((f) => Math.round((Math.atan2(f.v[0], -f.v[1]) * 180 / Math.PI + 360) % 360));
  const spots = (S.tower || []).map((t) => { if (t.rel) { const f = frames[0], xz = [f.o[0] + f.u[0] * t.rel[0] + f.v[0] * t.rel[1], f.o[1] + f.u[1] * t.rel[0] + f.v[1] * t.rel[1]]; return { ...t, xz, p: ll(xz) }; } const q = t.at ? { p: t.at } : tw[t.k || 0]; if (!q) throw new Error(id + ': no tower spot'); return { ...t, xz: L(...q.p), p: q.p }; });
  for (const lod of ['near', 'far']) {
    const m = new Mesh(), hi = lod === 'near';
    items.forEach(({ s }, i) => { const F = frames[i], t = new Terminal(m, F.R, { seed: 77 + i * 31 + id.charCodeAt(3), ...s }, { ...F, hi }); t.build();
      if (hi) { const e = s.sign === null ? null : s.sign?.line ? t.line(s.sign.e || 'l') : t.edge(s.sign?.e || 'l', s.sign?.k || 0), sg = { ...s.sign }; const ov = s.over > 1 && sg.out == null, oo = ov ? s.over + 0.1 : sg.out ?? 0.3, c = e && [0, 1].map((i2) => e.o[i2] + e.r[i2] * e.L * (sg.at ?? 0.5) + e.n[i2] * oo); if (ov && c && !s.arc) { sg.h = Math.min(sg.h ?? 2.4, (s.th ?? 0.8) * 1.25 + 0.8); sg.y = +(t.h(c) + (s.th ?? 0.8) / 2 + sg.h / 2 + 1.2).toFixed(1); } const hR = t.H; out.T.push({ r: F.R.map(ll), h: +(hR).toFixed(1), n: s.name, sign: e && (i === 0 || s.sign) ? { p: ll(c), n: e.n.map((x) => +x.toFixed(4)), l: +e.L.toFixed(1), y: sg.y ?? +(hR + 1).toFixed(1), h: sg.h ?? 2.4, col: sg.col, t: sg.t } : undefined }); } });
    for (const t of spots) { const r = tower(m, ...t.xz, t, hi); if (hi) out.tw.push({ p: t.p.map((x) => +x.toFixed(7)), h: t.H, cab: +r.cab[1].toFixed(1) });
      if (t.base) for (const b of [].concat(t.base)) { const a = (b.rot ?? t.rot ?? 0) * Math.PI / 180, u = [Math.cos(a), -Math.sin(a)], v = [Math.sin(a), Math.cos(a)], c = [t.xz[0] + u[0] * (b.x || 0) + v[0] * (b.z || 0), t.xz[1] + u[1] * (b.x || 0) + v[1] * (b.z || 0)], R = ccw([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [c[0] + u[0] * p * b.w / 2 + v[0] * q * b.l / 2, c[1] + u[1] * p * b.w / 2 + v[1] * q * b.l / 2])); new Terminal(m, R, { f: { all: { b: [[1e3, 'w', { fh: 3.5, p: 3 }]] } }, col: 0xd9d6cf, plant: 2, ...b }, { u, v, hi, side: () => 'l', o: c }).build(); if (hi) out.tw.at(-1).r = R.map(ll); } }
    for (let i = 0; i < m.P.length; i++) if (!isFinite(m.P[i])) throw new Error(id + ': NaN vertex ' + (i / 3 | 0));
    if (S.links) {
      const dw = (p) => Math.min(...frames.flatMap((f) => f.R.map((q, k) => { const r = segD(p, q, f.R[(k + 1) % f.R.length]); return Math.hypot(r[0] - p[0], r[1] - p[1]); })));
      const J = findLinks(D.jetbridges.map(pts), ((X && X.facs) || []).filter((f) => /term_bridge/.test(f.d)).map((f) => ({ P: pts(f.ring), h: f.h })), frames.map((f) => f.R), dw, ((X && X.facs) || []).filter((f) => /building_Tall|Tall_0/.test(f.d) && f.ring.length >= 6).map((f) => pts(f.ring)));
      links(m, J, S.links, hi); if (hi) console.log(id, 'links', J.length, J.map((l) => Math.round(Math.hypot(l.a[0] - l.e[0], l.a[1] - l.e[1])) + (l.lv[0] ? 'a' : '') + (l.lv[1] ? 'u' : '') + (l.snap ? '*' : '')).join(' '));
    }
    if (S.extra) S.extra(m, { hi, L, T, any, frames, M: Mesh });
    bakeAO(m, { rays: fast ? 8 : hi ? 20 : 20, dist: 40 }); const z = zlib.gzipSync(pack([m]), { level: 9 }); fs.writeFileSync(path.join(OUT, `${id}.${lod}.lm.gz`), z); out.lod[lod] = { tris: m.tris, bytes: z.length };
  }
  const all = [...out.T.flatMap((t) => t.r), ...out.tw.map((t) => t.p)].map((p) => L(...p)); out.R = Math.ceil(Math.max(...all.map((p) => Math.hypot(p[0], p[1])))) + 20;
  fs.writeFileSync(path.join(OUT, id + '.json'), JSON.stringify(out)); console.log(id, out.lod.near.tris, out.lod.far.tris, (out.lod.near.bytes / 1024 | 0) + ' KB', frames.map((f) => 'air ' + Math.round((Math.atan2(f.v[0], -f.v[1]) * 180 / Math.PI + 360) % 360)).join(','), ((Date.now() - t0) / 1000).toFixed(1) + ' s');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let bad = 0; if (!args.includes('--index')) for (const id of only.length ? only : Object.keys(SPEC)) try { bakeOne(id); } catch (e) { bad++; console.log(id, 'HATA', e.stack.split('\n').slice(0, 3).join(' | ')); }
  const items = fs.readdirSync(OUT).filter((f) => /^L[TG]\w\w\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(OUT, f)))).filter((d) => SPEC[d.id]);
  fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify({ version: 1, note: 'Airport models: own work of the T-Engine project; footprints from OpenStreetMap (ODbL).', airports: items })); console.log('catalog', items.length, bad ? bad + ' HATA' : '');
}
