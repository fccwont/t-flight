// Where every aircraft can be parked on every airport:   node tools/native/stands.mjs [LTDB,LTFM …]      -> native/data/fields/stands.txt
//   aircraft;<id>;<id> …      sizes;<half its width>:<nose>:<tail>;… (metres from its middle, tail > 0)      airport;<ID>      places;<x>;<z>;… (every parking place it has)      stand;<name>;<x>;<z>;<heading>;<one word per aircraft: metres its middle stays behind the point where its nose wheel stops; empty = no room>
// Measured with the real outline of the aircraft (native/data/fly/dn_<id>.gz) against everything that stands there and cannot be left out: buildings, passenger
// bridges, masts (native/data/fields/<ID>.gz) and the models of the terminals (scenery/earth/airports/models). The nose wheel goes to the point of the
// parking place (the way of X-Plane and of the parked airliners there); when something is in the way the aircraft stays further back. Parked aircraft and
// vehicles do not count: the game leaves out those that would be in the way (Fields.keep in native/src/fields.rpp).
// It works in PARTS=4 processes. With PIC=<folder> it also draws <ID>_<aircraft>.pgm, seen from above.    Run again for a new aircraft or after tools/native/fields.mjs.
import fs from 'node:fs'; import zlib from 'node:zlib'; import { spawn } from 'node:child_process';
if (!process.argv[2]) { // all of them: several processes, the large airports spread over them
  const O = 'native/data/fields', all = fs.readFileSync(`${O}/plans.txt`, 'utf8').split('\n').filter((l) => l.startsWith('airport;')).map((l) => l.split(';')[1]).sort((a, b) => fs.statSync(`${O}/${b}.gz`).size - fs.statSync(`${O}/${a}.gz`).size), n = +(process.env.PARTS || 4), order = fs.readFileSync(`${O}/plans.txt`, 'utf8').split('\n').filter((l) => l.startsWith('airport;')).map((l) => l.split(';')[1]);
  const texts = await Promise.all(Array.from({ length: n }, (_, k) => new Promise((done) => { const f = `${process.env.TEMP || '.'}/stands_${process.pid}_${k}.txt`, p = spawn(process.execPath, [process.argv[1], all.filter((_, i) => i % n === k).join(',')], { env: { ...process.env, OUT: f } }); let s = ''; p.stdout.on('data', (d) => { s += d; }); p.stderr.on('data', (d) => process.stderr.write(d)); p.on('close', (c) => { console.log(s.split('\n').filter((l) => /place|^L|^\d+ without/.test(l) && !/before its wheel/.test(l)).join('\n')); const t = c === 0 ? fs.readFileSync(f, 'utf8') : ''; if (t) fs.rmSync(f); done(t); }); })));
  if (texts.some((t) => !t)) { console.log('a part failed'); process.exit(1); }
  const parts = new Map(); for (const t of texts) for (const a of t.split('\nairport;').slice(1)) parts.set(a.slice(0, 4), 'airport;' + a.trimEnd()); fs.writeFileSync(`${O}/stands.txt`, texts[0].split('\n').slice(0, 2).join('\n') + '\n' + order.map((i) => parts.get(i)).join('\n') + '\n'); console.log(parts.size, 'airports ->', `${O}/stands.txt`); process.exit(0);
}
const F = 'native/data/fields', M = 111194.926644, D = Math.PI / 180, t00 = Date.now();
const open = (p) => { const b = zlib.gunzipSync(fs.readFileSync(p)), a = new ArrayBuffer((b.length + 11) & ~7); new Uint8Array(a).set(b); return { u8: new Uint8Array(a), i32: new Int32Array(a), u32: new Uint32Array(a), f32: new Float32Array(a), i16: new Int16Array(a), u16: new Uint16Array(a), a, n: b.length }; };
const chunks = function* (e) { let p = 0; while (p + 8 <= e.n) { const w = p / 4, n = e.u32[w + 1]; yield [String.fromCharCode(...e.u8.subarray(p, p + 4)), w + 2, n]; p += 8 + n * 4; } };
const WIDE = { 0: 8, 1: 8, 2: 6, 3: 18, 4: 7 }, LAY = (k) => (k <= 4 || k === 20 ? 0 : k <= 9 || k === 14 || k === 15 || k === 16 || k === 18 || k === 22 ? 1 : k === 13 ? 3 : k === 23 ? 4 : 2);
// every cell of one metre that a triangle touches
function fill(a, b, c, put) {
  const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), z0 = Math.min(a[2], b[2], c[2]), z1 = Math.max(a[2], b[2], c[2]);
  for (const [p, q] of [[a, b], [b, c], [c, a]]) { const n = Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[2] - q[2]) / 0.5)); for (let i = 0; i <= n; i++) { const t = i / n; put(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t); } if (p[1] !== q[1] && n === 1) put(p[0], Math.max(p[1], q[1]), p[2]); }
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-6 || (x1 - x0 < 1 && z1 - z0 < 1)) return;
  for (let j = Math.floor(z0); j <= z1; j++) for (let i = Math.floor(x0); i <= x1; i++) {
    const x = i + 0.5, z = j + 0.5, u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d; if (u < 0 || v < 0 || u + v > 1) continue; put(x, u * a[1] + v * b[1] + (1 - u - v) * c[1], z);
  }
}
// ---- the aircraft as they stand: lowest point of their skin over every square metre
const ids = 'a320 b737 b744 b779 a380 concorde b77f an225 c172 sr22 pa18 g115 cap10 ea300 sf50 g120tp c402 b58 b350 lj35 f22 f15 f16 f14 mig29 su35 b2 f117 sr71 c17 a400 f18 a10'.split(' ').filter((i) => fs.existsSync(`${F}/../fly/dn_${i}.gz`));
const craft = ids.map((id) => {
  const e = open(`${F}/../fly/dn_${id}.gz`), g = JSON.parse(fs.readFileSync(`native/data/aircraft/${id}.json`, 'utf8')).gear, s = g.find((q) => q.steer), ng = s && s.pos[2] < 0 ? -s.pos[2] : 0, low = new Map(); let nose = 1e9, tail = -1e9, half = 0;
  for (const [t, w] of chunks(e)) if (t === 'MESH') {
    const W = WIDE[LAY(e.i32[w])], n = e.i32[w + 3], ni = e.i32[w + 4], v = w + 9, ix = v + n * W, at = (i) => { const o = v + e.u32[ix + i] * W; return [e.f32[o], e.f32[o + 1], e.f32[o + 2]]; };
    for (let i = 0; i < ni; i += 3) fill(at(i), at(i + 1), at(i + 2), (x, y, z) => { if (y > 30) return; const k = (Math.floor(x) + 64) * 256 + Math.floor(z) + 128; if (!(low.get(k) <= y)) low.set(k, y); nose = Math.min(nose, z); tail = Math.max(tail, z); half = Math.max(half, Math.abs(x)); });
  }
  const cells = [...low].map(([k, y]) => [(k >> 8) - 64 + 0.5, (k & 255) - 128 + 0.5, y]), body = Math.min(4, half * 0.12 + 0.6);
  for (let i = 1; i <= 3; i++) for (let x = -Math.ceil(body); x < body; x++) cells.push([x + 0.5, nose - i + 0.5, 0]); // three metres in front of the nose stay free
  for (const c of cells) c[2] = Math.abs(c[0]) < body ? 0.35 : Math.max(0.35, c[2] - 0.6);
  cells.sort((p, q) => p[1] - q[1]); return { id, ng, nose, tail, half, c: new Float32Array(cells.flat()), legs: g.map((q) => [q.pos[0], q.pos[2]]), wide: half > 25 };
});
console.log(craft.map((c) => `${c.id} nose ${(-c.nose - c.ng).toFixed(1)} before its wheel, ${(c.tail - c.nose).toFixed(1)} x ${(c.half * 2).toFixed(1)}`).join('\n'));
// ---- the airports
const shapes = new Map(), many = open(`${F}/shapes.gz`); for (const [t, w] of chunks(many)) if (t === 'SHAP') shapes.set(many.u32[w], w);
const half = (h) => { const e = (h >> 10) & 31, m = (h & 1023) / 1024, v = e === 0 ? m / 16384 : (1 + m) * 2 ** (e - 15); return h & 32768 ? -v : v; };
const models = Object.fromEntries(fs.readFileSync('native/data/marks.txt', 'utf8').split('\n').map((l) => l.split(' ')).filter((w) => w[0] === 'airports/models').map((w) => [w[1], w]));
const plans = {}; { let p = null; for (const l of fs.readFileSync(`${F}/plans.txt`, 'utf8').split('\n')) { const w = l.trim().split(';'); if (w[0] === 'airport') p = plans[w[1]] = { runways: [], stands: [] }; else if (w[0] === 'runway') p.runways.push(w.slice(3, 7).map(Number).concat(+w[7])); else if (w[0] === 'stand') { const q = { name: w[1], x: +w[2], z: +w[3], h: +w[4], sort: w[5] }; if (!p.stands.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 1)) p.stands.push(q); else p.stands.find((o) => Math.hypot(o.x - q.x, o.z - q.z) < 1).sort += w[5]; } } }
const want = process.argv[2] ? process.argv[2].split(',') : Object.keys(plans), out = [['aircraft', ...ids].join(';'), ['sizes', ...craft.map((c) => [c.half, c.nose, c.tail].map((v) => v.toFixed(2)).join(':'))].join(';')], none = [];
for (const id of want) {
  const P = plans[id], e = open(`${F}/${id}.gz`), H = {};
  for (const [t, w] of chunks(e)) { if (t === 'HEAD') Object.assign(H, { lat: new Float64Array(e.a, w * 4, 3)[0], lon: new Float64Array(e.a, w * 4, 3)[1], elev: new Float64Array(e.a, w * 4, 3)[2], rect: e.f32.subarray(w + 6, w + 10), plane: e.f32.subarray(w + 14, w + 18) }); if (t === 'MASK') Object.assign(H, { mw: e.i32[w], mh: e.i32[w + 1], mask: (w + 2) * 4 }); }
  const kx = M * Math.cos(H.lat * D), local = (la, lo) => [(lo - H.lon) * kx, (H.lat - la) * M];
  // all parking places the airport has (X-Plane), after those that are kept free for the player
  const X = `scenery/earth/airports/xp/${id}.json.gz`, S = P.stands.map((s) => ({ ...s, free: true }));
  if (fs.existsSync(X)) { const j = JSON.parse(zlib.gunzipSync(fs.readFileSync(X))); for (const s of j.starts) { if (s.type === 'misc' && j.starts.some((q) => q.type !== 'misc')) continue; const [x, z] = local(s.lat, s.lon), name = String(s.name || '').replace(/\s*-?\s*\([A-F]\)$/, '').replace(/;/g, ' '), old = S.find((q) => Math.hypot(q.x - x, q.z - z) < 1); if (old) { old.cat = s.cat; old.gate = s.type === 'gate'; } else S.push({ name, x, z, h: s.hdg, cat: s.cat, gate: s.type === 'gate' }); } }
  // without those: the painted lines of OpenStreetMap, their end away from the taxiways (as sim/world/earth/aptgen.js)
  const detail = `scenery/earth/airports/${id}.json.gz`; if (!S.some((s) => s.cat != null) && fs.existsSync(detail)) {
    const j = JSON.parse(zlib.gunzipSync(fs.readFileSync(detail))), ways = j.taxiways.map((t) => { const l = []; for (let i = 0; i + 1 < t.pts.length; i += 2) l.push(local(t.pts[i], t.pts[i + 1])); return l; });
    const foot = (x, z) => { let b = [1e9, 0, 0]; for (const l of ways) for (let i = 0; i + 1 < l.length; i++) { const [xa, za] = l[i], ex = l[i + 1][0] - xa, ez = l[i + 1][1] - za, f = Math.max(0, Math.min(1, ((x - xa) * ex + (z - za) * ez) / (ex * ex + ez * ez || 1))), px = xa + ex * f, pz = za + ez * f, d = Math.hypot(x - px, z - pz); if (d < b[0]) b = [d, px, pz]; } return b; };
    const add = (x, z, dx, dz, ref) => { if (!S.some((q) => Math.hypot(q.x - x, q.z - z) < 1)) S.push({ name: String(ref || '').replace(/;/g, ' '), x, z, h: (Math.atan2(dx, -dz) / D + 360) % 360, cat: '' }); };
    for (const s of j.stands) if (s.line && s.line.length >= 4) { let l = []; for (let i = 0; i + 1 < s.line.length; i += 2) l.push(local(s.line[i], s.line[i + 1])); if (foot(...l[0])[0] > foot(...l[l.length - 1])[0]) l.reverse(); const e = l[l.length - 1], p = l[l.length - 2], n = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1; add(...e, (e[0] - p[0]) / n, (e[1] - p[1]) / n, s.ref); }
    for (const s of j.stands) if (s.p && !s.gate) { const [x, z] = local(...s.p), [d, fx, fz] = foot(x, z); if (d > 20 && d < 220) add(x, z, (x - fx) / d, (z - fz) / d, s.ref); }
  }
  if (!S.length) { none.push(id + ' has no parking place at all'); }
  const x0 = Math.floor(Math.min(...S.map((s) => s.x), 0) - 160), z0 = Math.floor(Math.min(...S.map((s) => s.z), 0) - 160), nx = Math.ceil(Math.max(...S.map((s) => s.x), 0) + 160) - x0, nz = Math.ceil(Math.max(...S.map((s) => s.z), 0) + 160) - z0, top = new Float32Array(nx * nz);
  const ground = (x, z) => H.elev + H.plane[0] * (x - H.plane[2]) + H.plane[1] * (z - H.plane[3]);
  const mark = (x, y, z) => { const i = Math.floor(x) - x0, j = Math.floor(z) - z0; if (i < 0 || j < 0 || i >= nx || j >= nz) return; const h = y - ground(x, z); if (h > 0.35 && h > top[j * nx + i]) top[j * nx + i] = h; };
  const inside = (a, b, c) => Math.max(a[0], b[0], c[0]) >= x0 && Math.min(a[0], b[0], c[0]) <= x0 + nx && Math.max(a[2], b[2], c[2]) >= z0 && Math.min(a[2], b[2], c[2]) <= z0 + nz, soft = [];
  for (const [t, w] of chunks(e)) {
    if (t === 'MESH') { const k = e.i32[w]; if (k < 3 || k === 13) continue; const W = WIDE[LAY(k)], n = e.i32[w + 3], ni = e.i32[w + 4], v = w + 9, ix = v + n * W, at = (i) => { const o = v + e.u32[ix + i] * W; return [e.f32[o], e.f32[o + 1], e.f32[o + 2]]; }; for (let i = 0; i < ni; i += 3) { const a = at(i), b = at(i + 1), c = at(i + 2); if (inside(a, b, c)) fill(a, b, c, mark); } }
    if (t === 'MANY') {
      const k = e.i32[w], levels = e.i32[w + 4], n = e.i32[w + 5], each = e.i32[w + 2] || n >= 24, sh = shapes.get(e.u32[w + 10 + (levels - 1) * 2]); if (sh == null) continue; const r = Math.hypot(many.f32[sh + 4], many.f32[sh + 5], many.f32[sh + 6]) + many.f32[sh + 7], base = w + 10 + levels * 2, W = WIDE[many.u32[sh + 1]], np = many.u32[sh + 2], ni = many.u32[sh + 3], v = sh + 8, ix = v + np * W;
      for (let c = 0; c < n; c++) {
        const o = base + c * 11, h = o * 2, m = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m.push(half(e.u16[h + i * 4 + j])); const px = e.f32[o + 6], py = e.f32[o + 7], pz = e.f32[o + 8]; if (px < x0 - 60 || pz < z0 - 60 || px > x0 + nx + 60 || pz > z0 + nz + 60) continue;
        if (k >= 21 && each) { soft.push([px, pz, r * Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[6], m[7], m[8])), k]); continue; }
        const at = (i) => { const q = v + many.u32[ix + i] * W, x = many.f32[q], y = many.f32[q + 1], z = many.f32[q + 2]; return [px + m[0] * x + m[3] * y + m[6] * z, py + m[1] * x + m[4] * y + m[7] * z, pz + m[2] * x + m[5] * y + m[8] * z]; };
        for (let i = 0; i < ni; i += 3) fill(at(i), at(i + 1), at(i + 2), mark);
      }
    }
  }
  // the terminals and towers (the far model has the same outline)
  const L = models[id]; if (L) {
    const g = open(`scenery/earth/airports/models/${id}.near.lm.gz`), n = g.i32[2], ni = g.i32[3], fr = g.f32.subarray(4, 10), V = [new Float32Array(n), new Float32Array(n), new Float32Array(n)], [ox, oz] = local(+L[2], +L[3]), co = Math.cos(+L[4] * D), si = Math.sin(+L[4] * D), oy = ground(ox, oz);
    for (let k = 0; k < 3; k++) { let a = 0; for (let i = 0; i < n; i++) { a = (a + g.u16[20 + k * n + i]) & 65535; V[k][i] = fr[k] + a * fr[3 + k]; } }
    let p = 40 + Math.floor((n * 6 + 3) / 4) * 4; p += n * 4; p += Math.floor((n * 10 + 3) / 4) * 4; let a = 0; const ix = new Uint32Array(ni); for (let i = 0; i < ni; i++) { a += g.i32[p / 4 + i]; ix[i] = a; }
    const at = (i) => { const x = V[0][i], z = V[2][i]; return [ox + x * co - z * si, oy + V[1][i], oz + x * si + z * co]; };
    for (let i = 0; i < ni; i += 3) { const q = at(ix[i]), b = at(ix[i + 1]), c = at(ix[i + 2]); if (inside(q, b, c)) fill(q, b, c, mark); }
  }
  // one metre more all round
  const wide = new Float32Array(nx * nz); for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { let h = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const q = top[(j + v) * nx + i + u]; if (q > h) h = q; } wide[j * nx + i] = h; }
  const hard = (x, z) => { if (!H.mw) return false; const u = (x - H.rect[0]) / H.rect[2], v = (z - H.rect[1]) / H.rect[3]; return u >= 0 && v >= 0 && u < 1 && v < 1 && e.u8[H.mask + (Math.floor(v * H.mh) * H.mw + Math.floor(u * H.mw)) * 4 + 1] > 140; };
  const onrunway = (x, z, r) => P.runways.some(([cx, cz, h, l, w]) => { const s = Math.sin(h * D), c = Math.cos(h * D), dx = x - cx, dz = z - cz; return Math.abs(dx * s - dz * c) < l / 2 + r && Math.abs(dx * c + dz * s) < w / 2 + r; });
  // how far back must it stay? -1 = there is no room
  const room = (A, s, most = 45) => {
    const c = Math.cos(s.h * D), n = Math.sin(s.h * D);
    next: for (let d = 0; d <= most; d++) {
      const ox = s.x - n * (A.ng + d), oz = s.z + c * (A.ng + d);
      for (const [lx, lz] of A.legs) if (!hard(ox + c * lx - n * lz, oz + n * lx + c * lz)) continue next;
      for (let i = 0; i < A.c.length; i += 3) { const x = Math.floor(ox + c * A.c[i] - n * A.c[i + 1]) - x0, z = Math.floor(oz + n * A.c[i] + c * A.c[i + 1]) - z0; if (x < 0 || z < 0 || x >= nx || z >= nz || wide[z * nx + x] > A.c[i + 2]) continue next; }
      if (onrunway(ox, oz, A.half + 20)) return -1; return A.ng + d;
    }
    return -1;
  };
  const inway = (A, s, back) => { const c = Math.cos(s.h * D), n = Math.sin(s.h * D), ox = s.x - n * back, oz = s.z + c * back, mid = (A.nose + A.tail) / 2, len = (A.tail - A.nose) / 2; let k = 0; for (const [x, z, r] of soft) { const dx = x - ox, dz = z - oz, u = dx * c + dz * n, v = -dx * n + dz * c; if (Math.abs(u) < A.half + r * 0.8 && Math.abs(v - mid) < len + r * 0.8) k++; } return k; };
  const lines = new Map(), names = new Set(), count = [];
  craft.forEach((A, ai) => {
    // the best ones first: those kept free for the player and of the right size, near the point; only airliners at the passenger bridges
    const list = S.map((s) => { const b = room(A, s); return b < 0 ? null : { s, b, k: inway(A, s, b) }; }).filter(Boolean), liner = /^(a3|b7[347]|b779|concorde)/.test(A.id) && A.id !== 'b77f', small = A.half < 9.5 && !/^(f|m|s[ur]\d)/.test(A.id);
    const size = (s) => (s.gate && !liner ? 4 : A.wide ? (/b/.test(s.sort || '') ? 0 : /[EF]/.test(s.cat || '') ? 1 : s.free ? 2 : 3) : small && /[AB]/.test(s.cat || '') ? 0 : s.free && /s/.test(s.sort) ? 1 : /[EF]/.test(s.cat || '') ? 3 : 2);
    list.sort((p, q) => (p.b - A.ng > 6) - (q.b - A.ng > 6) || size(p.s) - size(q.s) || (size(p.s) > 1 ? p.k - q.k : 0)); const take = [], far = A.wide ? 100 : 60;
    for (const q of list) if (take.length < (A.wide ? 6 : 8) && take.every((o) => Math.hypot(o.s.x - q.s.x, o.s.z - q.s.z) >= far)) take.push(q);
    for (const q of take) { if (!lines.has(q.s)) lines.set(q.s, Array(ids.length).fill('')); lines.get(q.s)[ai] = q.b.toFixed(1); }
    count.push(take.length); if (!take.length) none.push(`${id} ${A.id}`);
    if (process.env.PIC && take.length && (process.env.AC || 'a380 a320 f22').split(' ').includes(A.id)) { const img = new Uint8Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) img[j * nx + i] = top[j * nx + i] > 0 ? 40 + Math.min(100, top[j * nx + i] * 5) : hard(i + x0, j + z0) ? 200 : 235; for (const [x, z, r] of soft) for (let t = 0; t < 60; t++) { const i = Math.round(x + Math.cos(t / 9.55) * Math.min(r, 20) - x0), j = Math.round(z + Math.sin(t / 9.55) * Math.min(r, 20) - z0); if (i >= 0 && j >= 0 && i < nx && j < nz) img[j * nx + i] = 150; } for (const q of take) { const c = Math.cos(q.s.h * D), n = Math.sin(q.s.h * D), ox = q.s.x - n * q.b, oz = q.s.z + c * q.b; for (let i = 0; i < A.c.length; i += 3) img[(Math.floor(oz + n * A.c[i] + c * A.c[i + 1]) - z0) * nx + Math.floor(ox + c * A.c[i] - n * A.c[i + 1]) - x0] = 0; } fs.writeFileSync(`${process.env.PIC}/${id}_${A.id}.pgm`, Buffer.concat([Buffer.from(`P5 ${nx} ${nz} 255\n`), Buffer.from(img)])); }
  });
  out.push(`airport;${id}`, ['places', ...S.flatMap((s) => [s.x.toFixed(1), s.z.toFixed(1)])].join(';')); const order = [...lines].sort(([p], [q]) => (q.free ? 1 : 0) - (p.free ? 1 : 0) || p.name.localeCompare(q.name, 'en', { numeric: true }));
  for (const [s, v] of order) { const own = (s.name || 'P').replace(/\s*[-_]\s*\(?(?:[A-F]|HJ|[HJM])\)?$/, '') || s.name; let name = own, i = 2; while (names.has(name)) name = `${own} ${i++}`; names.add(name); out.push(['stand', name, s.x.toFixed(2), s.z.toFixed(2), s.h.toFixed(2), ...v].join(';')); }
  console.log(id, S.length, 'places,', lines.size, 'used; per aircraft', count.join(' '));
}
if (process.env.OUT) fs.writeFileSync(process.env.OUT, out.join('\n') + '\n');
console.log(none.length, 'without a place:', none.join(', ')); console.log(((Date.now() - t00) / 1000).toFixed(1), 's');
