// Ground services from the garage at the real Esenboga layout (tools/tests/data/ltac.json.gz, exported from the running game): all
// vehicles called at once must leave their bays, serve the aircraft and be back in the garage without touching anything.
//   node tools/tests/depot.test.mjs <type> [stand no, nearest first | x,z]
import { register } from 'node:module';
const three = new URL('../../vendor/three/build/three.module.js', import.meta.url).href, jsm = new URL('../../vendor/three/jsm/', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,n){if(s==='three')return{url:${JSON.stringify(three)},shortCircuit:true};if(s.startsWith('three/addons/'))return{url:${JSON.stringify(jsm)}+s.slice(13),shortCircuit:true};return n(s,c)}`));
const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'width' ? 1 : any()), apply: () => any(), set: () => true });
globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => any() }), createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }) };
globalThis.location ??= { search: '' }; globalThis.self ??= globalThis;
const THREE = await import(three);
const { GroundServices } = await import('../../sim/world/earth/services.js');
const { obb, obbHit, footprint } = await import('../../sim/world/earth/aptgse.js');
const { setFGSE } = await import('../../sim/world/earth/fgse.js'); { const f = (await import('node:fs')).readFileSync(new URL('../../assets/models/static/gse.bin', import.meta.url)); setFGSE(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength)); }
const { depotFrames, depotPads } = await import('../../sim/world/earth/depot.js');
const fs = await import('node:fs'), zlib = await import('node:zlib');
const D = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('./data/ltac.json.gz', import.meta.url)))), Rr = D.R, m = new Uint8Array(Rr.W * Rr.H);
{ let o = 0; for (let i = 0; i < Rr.rl.length; i += 2) { m.fill(Rr.rl[i], o, o + Rr.rl[i + 1]); o += Rr.rl[i + 1]; } }
const R = { at: (x, z) => { const c = Math.floor((x - Rr.x0) / Rr.C), r = Math.floor((z - Rr.z0) / Rr.C); return c < 0 || r < 0 || c >= Rr.W || r >= Rr.H ? 0 : m[r * Rr.W + c]; } };
const kind = process.argv[2] || 'a320', no = +(process.argv[3] || 0) || 0, NG = { a320: 5.1, b737: 4.9, b779: 6.6, b77f: 6.2, b744: 7.6, a380: 6.1, concorde: 18, an225: 14, lj35: 2.5, c172: 1 };
const a = { id: 'LTAC', ...D.a }, deps = depotFrames(a), P0 = D.fm.pos;
const near = D.stands.filter((s) => !D.place.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 45)).sort((p, q) => Math.hypot(p.x - P0[0], p.z - P0[2]) - Math.hypot(q.x - P0[0], q.z - P0[2])), [sx, sz] = (process.argv[3] || '').split(',').map(Number), S = sz ? D.stands.slice().sort((p, q) => Math.hypot(p.x - sx, p.z - sz) - Math.hypot(q.x - sx, q.z - sz))[0] : near[no]; // (or "x,z")
for (const q of depotPads(a)) { const xs = q.map((p) => p[0]), zs = q.map((p) => p[1]), inP = (x, z) => { let c = false; for (let i = 0, j = 3; i < 4; j = i++) if ((q[i][1] > z) !== (q[j][1] > z) && x < (q[j][0] - q[i][0]) * (z - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) c = !c; return c; }; for (let z = Math.min(...zs); z < Math.max(...zs); z += Rr.C) for (let x = Math.min(...xs); x < Math.max(...xs); x += Rr.C) if (inP(x, z)) { const k = Math.floor((z - Rr.z0) / Rr.C) * Rr.W + Math.floor((x - Rr.x0) / Rr.C); if (m[k] === 0) m[k] = 1; } }
let dep = deps[0]; // (the one in use, set once the services are ready)
const padOf = (v, dep) => { const dx = v.x - dep.front.x, dz = v.z - dep.front.z; return Math.abs(dx * dep.along.x + dz * dep.along.z) < dep.w / 2 + 4 && Math.abs(dx * dep.out.x + dz * dep.out.z) < 30; };
const pad = (v) => padOf(v, dep);
const b = { a, R, depots: deps, place: D.place, gse: { V: D.gse.filter((v) => !deps.some((q) => padOf(v, q)) && Math.hypot(v.x - S.x, v.z - S.z) > 30) }, bridgeFeet: D.bridgeFeet, mastFeet: D.mastFeet, bldRings: D.bldRings, acDone: true };
const yaw = Math.atan2(-S.dx, -S.dz), fm = { spec: { gear: [{ steer: true, pos: [0, 0, 0] }] }, pos: [S.x - S.dx * NG[kind], 0, S.z - S.dz * NG[kind]], q: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], vel: [0, 0, 0], onGround: true };
const msgs = [], fuel = { total: 5000, totalCap: 40000 };
const G = new GroundServices({ scene: new THREE.Scene(), fm, kind, world: { aptGen: { terrainUniforms: () => ({}), built: new Map([['X', b]]), models: D.models }, groundAt: () => ({ height: 950 }) }, sys: { fuel, set: (k, v) => (fuel.total = v) }, message: (q) => msgs.push(q) });
await new Promise((r) => setTimeout(r, 0));
const hits = {}, note = (k, v) => { hits[k] = (hits[k] || 0) + 1; if (process.env.DETAIL && hits[k] === 1) console.log(`   ${k} at ${v.pos.x.toFixed(0)},${v.pos.z.toFixed(0)} t ${T.toFixed(0)}`); };
const own = () => G._obs.own, all = [...D.bridgeFeet, ...b.gse.V.filter((v) => !v.small && v.B).map((v) => v.B)];
const dt = 0.05; let T = 0;
const hall = (v) => pad(v.pos) && (v.pos.x - dep.front.x) * dep.out.x + (v.pos.z - dep.front.z) * dep.out.z < 7;
const pip = (g, x, z) => { let c = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) { const [xi, zi] = g[i], [xj, zj] = g[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const step = () => {
  G.update(dt); T += dt;
  const vis = G.fleet.filter((v) => v.mesh.visible), B = vis.map((v) => v.box(v.pos, v.dir, -0.05));
  vis.forEach((v, i) => {
    if (v.route?.off) {
      const door = v.pos.distanceTo(v.tgt.p) < 3;
      for (const o of own()) if (!(o.clr && B[i].h < o.clr) && !(door && o.kind === 'fus') && obbHit(B[i], o)) note(`${v.key} > own ${o.kind}`, v);
      for (const o of all) if (obbHit(B[i], o)) { if (process.env.DETAIL && !hits[`${v.key} > equipment`]) console.log(`     ${v.sv.state} ${v.route.road ? 'road' : 'stand'} seg ${v.route.i}/${v.route.segs.length} s ${v.route.s.toFixed(0)}/${v.route.segs[v.route.i].len.toFixed(0)}, thing at ${o.x.toFixed(0)},${o.z.toFixed(0)} ${o.hx.toFixed(1)}x${o.hz.toFixed(1)} known ${G._obs.out.includes(o)}; holds ${v.home.p.x.toFixed(0)},${v.home.p.z.toFixed(0)} clear ${G.garage.R.clear(v.pos.x, v.pos.z).toFixed(1)}`); note(`${v.key} > equipment`, v); }
      if (!hall(v)) { const c = R.at(v.pos.x, v.pos.z); if (c === 3 || (c === 0 && ![[3, 0], [-3, 0], [0, 3], [0, -3]].some(([x, z]) => R.at(v.pos.x + x, v.pos.z + z)))) note(`${v.key} > off pavement ${c}`, v); if (D.bldRings.some((g) => pip(g, v.pos.x, v.pos.z))) note(`${v.key} > building`, v); }
      else { const s = (v.pos.x - dep.front.x) * dep.along.x + (v.pos.z - dep.front.z) * dep.along.z, l = s - (dep.door(v.bay.i).clone().sub(dep.front).dot(dep.along)); const f = (v.pos.x - dep.front.x) * dep.out.x + (v.pos.z - dep.front.z) * dep.out.z; if (f < 0 && Math.abs(l) > 0.8) note(`${v.key} > garage wall`, v); }
    }
    for (let j = i + 1; j < vis.length; j++) if ((v.route?.off || vis[j].route?.off) && obbHit(B[i], B[j])) { const w = vis[j], k = `${v.key} x ${w.key}`; if (process.env.DETAIL && !hits[k]) for (const q of [v, w]) console.log(`     ${q.key}: ${q.sv.state} ${q.busy || ''} ${q.route ? `${q.route.road ? 'road' : 'stand'} seg ${q.route.i}/${q.route.segs.length} s ${q.route.s.toFixed(0)}/${q.route.segs[q.route.i].len.toFixed(0)} v ${q.route.v.toFixed(1)} off ${q.route.off} wait ${q.route.wait} pass ${(q.route.pass || 0).toFixed(1)}` : 'stands'} at ${q.pos.x.toFixed(0)},${q.pos.z.toFixed(0)} dir ${q.dir.x.toFixed(1)},${q.dir.z.toFixed(1)}; holds ${q.home.p.x.toFixed(0)},${q.home.p.z.toFixed(0)}`); note(k, v); }
  });
};
let ms = 0, top = 0;
for (let i = 0; i < 8000 && !G.ready; i++) { const q = performance.now(); step(); const d = performance.now() - q; ms += d; top = Math.max(top, d); }
dep = G.garage?.D || dep;
if (process.env.DETAIL) for (const v of G.fleet) console.log(`   ${v.key}: holds ${v.home?.p.x.toFixed(0)},${v.home?.p.z.toFixed(0)} dir ${v.home?.d.x.toFixed(1)},${v.home?.d.z.toFixed(1)} works ${v.tgt?.p.x.toFixed(0)},${v.tgt?.p.z.toFixed(0)} after [${v.after?.map((q) => q.key)}] blocked ${G._hits}`);
if (process.env.WAYS) for (const v of G.fleet) for (const [n, gs] of [['to', v.bay.to], ['ret', v.bay.ret], ['door', G._toDoor(G.F, v.home.p, v.home.d, v.tgt)], ['home', G._toHome(G.F, v.tgt, v.home.p, v.home.d)]]) gs.forEach((g, i) => { const w = g.pts.filter((p) => !hall({ pos: p }) && !R.at(p.x, p.z)); if (w.length) console.log(`   ${v.key} ${n}[${i}]${g.reverse ? 'R' : ''} ${w.length} pts off, from ${w[0].x.toFixed(0)},${w[0].z.toFixed(0)}; ends ${g.pts[0].x.toFixed(0)},${g.pts[0].z.toFixed(0)} -> ${g.pts.at(-1).x.toFixed(0)},${g.pts.at(-1).z.toFixed(0)} (holds ${v.home.p.x.toFixed(0)},${v.home.p.z.toFixed(0)} dir ${v.home.d.x.toFixed(1)},${v.home.d.z.toFixed(1)})`); });
const noBay = G.fleet.filter((v) => !v.bay).map((v) => v.key), len = G.fleet.map((v) => (v.bay ? Math.round(v.bay.to[0].len) : 0));
T = 0; for (const id in G.sv) G.call(id);
const at = {}, dbg = (process.env.TRACE || '').split(',').map(Number); while (T < 600 && G.all.some((s) => s.state === 'coming')) { step(); if (dbg.some((q) => q && Math.abs(T - q) < dt / 2)) for (const v of G.fleet) console.log(`   t${T.toFixed(0)} ${v.key} ${v.sv.state} pos ${v.pos.x.toFixed(0)},${v.pos.z.toFixed(0)} ${v.route ? `road ${!!v.route.road} gate ${!!v.route.gate} seg ${v.route.i} s ${v.route.s.toFixed(0)} stop ${v.route.stop} held ${v.route.held?.toFixed(0)} wait ${v.route.wait}` : 'no route'} onRoad ${v.onRoad} for ${v.waitsFor?.key}`); for (const id in G.sv) if (G.sv[id].state === 'work') at[id] ??= Math.round(T); }
const come = T; for (let i = 0; i < 200; i++) step();
G.setGoal(0); G.dismissAll(); T = 0; while (T < 600 && G.busy) step();
const home = G.fleet.every((v) => v.bay && v.pos.distanceTo(v.bay.p) < 0.1), ok = !Object.keys(hits).length && !noBay.length && home && come < 599 && (!G.T || G.tugRoad());
console.log(`${ok ? 'ok  ' : 'FAIL'} ${kind.padEnd(8)} stand ${no} (${S.x.toFixed(0)},${S.z.toFixed(0)}) way ${len} m, arrive ${JSON.stringify(at)}, back ${Math.round(T)} s, plan ${Math.round(ms)} ms, ways ${Math.round(G.garage?.ms)} (frame ${Math.round(top)})${noBay.length ? ' no bay: ' + noBay : ''}${home ? '' : ' not home'}${G.T && !G.tugRoad() ? ' no tug road' : ''} ${Object.keys(hits).length ? JSON.stringify(hits) : ''}`);
process.exit(ok ? 0 : 1);
