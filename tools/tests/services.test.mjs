// Ground services (sim/world/earth/services.js) without a browser: every aircraft type on synthetic stands (open apron,
// gate with a terminal ahead and neighbours, parked right beside others); all vehicles are called at once and must reach
// their door and return without touching the aircraft, each other or anything around.   node tools/tests/services.test.mjs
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
const NG = { a320: 5.1, b737: 4.9, b779: 6.6, b77f: 6.2, b744: 7.6, a380: 6.1, concorde: 18, an225: 14, lj35: 2.5, c172: 1 };
const LEN = { a320: 37.6, b737: 39.5, b77f: 64.45, b779: 78.05, b744: 70.9, a380: 72.7 }, SPAN = { a320: 34.1, b737: 35.9, b77f: 64.8, b779: 71.9, b744: 65.4, a380: 79.8 };
const STANDS = { open: {}, gate: { wall: 28, side: 12 }, tight: { wall: 22, side: 7.5 } };
const only = process.argv[2];
let bad = 0;
for (const kind of Object.keys(NG)) for (const [stand, S] of Object.entries(STANDS)) {
  if (only && kind !== only) continue;
  const place = [], models = {}; let rings = [];
  for (const k in LEN) models[k] = { len: LEN[k], span: SPAN[k] };
  if (S.side && LEN[kind]) for (const s of [-1, 1]) place.push({ m: kind, x: s * (SPAN[kind] + S.side), z: -NG[kind], dx: 0, dz: -1 });
  if (S.wall) rings = [[[-300, -NG[kind] - S.wall], [300, -NG[kind] - S.wall], [300, -NG[kind] - S.wall - 40], [-300, -NG[kind] - S.wall - 40]]];
  const b = { a: { x: 0, z: 0, _radius: 2000 }, R: { at: () => 1 }, place, bldRings: rings, acDone: true };
  const fm = { spec: { gear: [{ steer: true, pos: [0, 0, 0] }] }, pos: [0, 0, 0], q: [0, 0, 0, 1], vel: [0, 0, 0], onGround: true };
  const msgs = [], fuel = { total: 5000, totalCap: 40000 };
  const G = new GroundServices({ scene: new THREE.Scene(), fm, kind, world: { aptGen: { terrainUniforms: () => ({}), built: new Map([['X', b]]), models }, groundAt: () => ({ height: 950 }) }, sys: { fuel, set: (k, v) => (fuel.total = v) }, message: (m) => msgs.push(m) });
  const hits = {}, note = (k) => (hits[k] = (hits[k] || 0) + 1), dt = 0.05;
  const step = () => {
    G.update(dt);
    const vis = G.fleet.filter((v) => v.mesh.visible), B = vis.map((v) => v.box(v.pos, v.dir, -0.05));
    vis.forEach((v, i) => {
      if (v.route?.off) {
        const door = v.pos.distanceTo(v.tgt.p) < 3;
        for (const o of G._obs.own) if (!(o.clr && B[i].h < o.clr) && !(door && o.kind === 'fus') && obbHit(B[i], o)) note(`${v.key} > own ${o.kind}`);
        for (const o of G._obs.out) if (!(o.clr && B[i].h < o.clr) && obbHit(B[i], o)) note(`${v.key} > ${o.kind || 'thing'}`);
        if (G._obs.bad(v.pos.x, v.pos.z)) note(`${v.key} > building`);
      }
      for (let j = i + 1; j < vis.length; j++) if ((v.route?.off || vis[j].route?.off) && obbHit(B[i], B[j])) { const w = vis[j], k = `${v.key} x ${w.key}`; if (process.env.DETAIL && !hits[k]) { const d = (q) => { const l = q.pos.clone().sub(G.F.N), s = G.all.find((x) => x.v.includes(q)); return `${q.key}[${s.state} ${q.route ? (q.route.off ? `drive ${q.route.i}/${q.route.segs.length} ${q.route.s.toFixed(0)}of${q.route.segs[q.route.i].len.toFixed(0)} w${q.route.wait}` : `wait ${q.route.wait}`) : 'stand'} stb ${l.dot(G.F.r).toFixed(1)} fwd ${l.dot(G.F.f).toFixed(1)} tgt ${q.tgt.p.clone().sub(G.F.N).dot(G.F.r).toFixed(1)},${q.tgt.p.clone().sub(G.F.N).dot(G.F.f).toFixed(1)}]`; }; console.log('   ', kind, stand, d(v), 'x', d(w)); } note(k); }
    });
  };
  let ms = 0, top = 0;
  for (let i = 0; i < 6000 && !G.ready; i++) { const q = performance.now(); step(); const d = performance.now() - q; ms += d; top = Math.max(top, d); }
  const none = G.fleet.filter((v) => !v.home || !v.tgt).map((v) => v.key + (v.tgt ? ' no spot' : ' no target'));
  for (const id in G.sv) G.call(id);
  let t = 0; const at = {};
  while (t < 400 && G.all.some((s) => s.state === 'coming')) { step(); t += dt; for (const id in G.sv) if (G.sv[id].state === 'work') at[id] ??= Math.round(t); }
  const arr = t; for (let i = 0; i < 200; i++) step();
  G.setGoal(0); G.dismissAll(); t = 0; while (t < 400 && G.busy) { step(); t += dt; }
  const ok = !Object.keys(hits).length && !none.length && !G.busy && arr < 399 && (!G.T || G.tug);
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${kind.padEnd(8)} ${stand.padEnd(5)} arrive ${JSON.stringify(at)} back ${Math.round(t)} s, layout ${Math.round(ms)} ms (frame ${Math.round(top)}), blocked ${G._hits}${G.T && !G.tug ? ' NO TUG SPOT' : ''}${none.length ? ' ' + none : ''} ${JSON.stringify(hits).slice(0, 300)}`);
}
console.log(bad ? `${bad} failed` : 'all ok'); process.exit(bad ? 1 : 0);
