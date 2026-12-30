// Models of the airdrop for the native program, made without a browser: node tools/native/drop.mjs   -> native/data/fly/{pallet,cargochute,dz_cross,dz_tent}.gz, list.txt
// The shapes of sim/f22/{airdrop,a400aircraft}.js; the parachute has bulging gores and a vent, the tents have walls.
import fs from 'node:fs'; import zlib from 'node:zlib';
import * as THREE from '../../vendor/three/build/three.module.js';

const out = 'native/data/fly', half = THREE.DataUtils.toHalfFloat, col = (h) => new THREE.Color(h).toArray();
// points with a colour each, one part for every kind of surface (layout 'colour' of tools/native/kit_page.js)
class Part { constructor(rough, metal) { Object.assign(this, { rough, metal, p: [], n: [], c: [], i: [] }); }
  point(p, n, c) { this.p.push(...p); this.n.push(...n); this.c.push(...c); return this.p.length / 3 - 1; }
  face(q, c, both = false) { const a = new THREE.Vector3(...q[0]), u = new THREE.Vector3(...q[1]).sub(a), v = new THREE.Vector3(...q[q.length - 1]).sub(a), n = u.cross(v).normalize().toArray(); for (const s of both ? [1, -1] : [1]) { const k = q.map((p) => this.point(p, n.map((x) => x * s), c)); for (let i = 1; i + 1 < k.length; i++) this.i.push(k[0], s > 0 ? k[i] : k[i + 1], s > 0 ? k[i + 1] : k[i]); } }
  box(w, h, d, x, y, z, c) { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z); this.shape(g, c); }
  shape(g, c, back = false) { const P = g.attributes.position, N = g.attributes.normal, b = this.p.length / 3, s = back ? -1 : 1; for (let i = 0; i < P.count; i++) this.point([P.getX(i), P.getY(i), P.getZ(i)], [N.getX(i) * s, N.getY(i) * s, N.getZ(i) * s], c); for (let i = 0; i < g.index.count; i += 3) { const [q, r, t] = [0, 1, 2].map((k) => b + g.index.getX(i + k)); this.i.push(q, back ? t : r, back ? r : t); } }
}
function write(id, parts) {
  const l = [], chunk = (tag, ...b) => { const n = b.reduce((a, x) => a + x.length, 0), h = Buffer.alloc(8); h.write(tag, 0, 'latin1'); h.writeUInt32LE(Math.ceil(n / 4), 4); l.push(h, ...b, Buffer.alloc((4 - n % 4) % 4)); };
  for (const q of parts) {
    const n = q.p.length / 3, b = Buffer.alloc(n * 24), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = q.p[i * 3 + k]; lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); b.writeFloatLE(v, i * 24 + k * 4); b.writeInt8(Math.round(q.n[i * 3 + k] * 127), i * 24 + 12 + k); b.writeUInt16LE(half(q.c[i * 3 + k]), i * 24 + 16 + k * 2); b.writeUInt16LE(half(1), i * 24 + 22); }
    const head = Buffer.alloc(36); [17, -1, 1, n, q.i.length].forEach((v, k) => head.writeInt32LE(v, k * 4)); for (let k = 0; k < 3; k++) head.writeFloatLE((lo[k] + hi[k]) / 2, 20 + k * 4); head.writeFloatLE(Math.hypot(...[0, 1, 2].map((k) => (hi[k] - lo[k]) / 2)), 32);
    chunk('MESH', head, b, Buffer.from(new Uint32Array(q.i).buffer));
  }
  chunk('LOOK', Buffer.from(new Float32Array(parts.flatMap((q) => [q.rough, q.metal])).buffer)); chunk('END ');
  fs.writeFileSync(`${out}/${id}.gz`, zlib.gzipSync(Buffer.concat(l), { level: 9 })); console.log(id, parts.length, 'parts', parts.reduce((n, q) => n + q.i.length / 3, 0), 'triangles');
}
// the pallet as it stands in the hold: base at 0, long side along z
{ const wood = new Part(0.9, 0), box = new Part(0.85, 0), strap = new Part(0.7, 0); wood.box(2.2, 0.15, 2, 0, 0.075, 0, col(0x8a6a45)); box.box(2, 1.4, 1.8, 0, 0.85, 0, col(0x5b5a3e));
  for (const z of [-0.5, 0.5]) strap.box(2.04, 1.44, 0.08, 0, 0.85, z, col(0xc8a020)); for (const x of [-0.6, 0.6]) strap.box(0.08, 1.44, 1.84, x, 0.85, 0, col(0xc8a020)); write('pallet', [wood, box, strap]); }
// the canopy 6 m wide in radius, 11 m over the pallet, sixteen gores olive and sand; lines from its edge to the top of the load
{ const cloth = new Part(0.9, 0), line = new Part(0.8, 0), R = 6, G = 16, S = 4, V = 9, top = 0.09, end = 1.18, colours = [col(0x6b6f4a), col(0xc9b98d)];
  const at = (g, s, v) => { const t = top + ((end - top) * v) / V, a = ((g + s / S) / G) * Math.PI * 2, bulge = Math.sin((s / S) * Math.PI), r = R * Math.sin(t) * (1 + 0.035 * bulge * (v / V)), y = R * Math.cos(t) * 0.55 + (v === V ? 0.16 * (1 - bulge) - 0.1 : 0); return new THREE.Vector3(Math.cos(a) * r, 11 + y, Math.sin(a) * r); };
  for (let g = 0; g < G; g++) for (let s = 0; s < S; s++) for (let v = 0; v < V; v++) { const p = [at(g, s, v), at(g, s + 1, v), at(g, s + 1, v + 1), at(g, s, v + 1)], n = (q, i) => { const u = i === 0 || i === 3 ? s : s + 1, w = i < 2 ? v : v + 1, e = 0.02, a = at(g, u - e, w === V ? V - e : w), b = at(g, u + e, w === V ? V - e : w), c = at(g, u, Math.max(0, w - (w === V ? 2 * e : e))), d = at(g, u, w === V ? V - e : w + e); return b.sub(a).cross(d.sub(c)).normalize().negate().toArray(); };
    const N = p.map(n), out2 = N.map((q, i) => { const v3 = new THREE.Vector3(...q); return v3.dot(p[i].clone().sub(new THREE.Vector3(0, 8, 0))) < 0 ? v3.negate().toArray() : q; }), c = colours[g % 2]; for (const s2 of [1, -1]) { const k = p.map((q, i) => cloth.point(q.toArray(), out2[i].map((x) => x * s2), s2 > 0 ? c : c.map((x) => x * 0.8))); const f = (a, b, d) => { const u = p[b].clone().sub(p[a]), w = p[d].clone().sub(p[a]), o = u.cross(w).dot(new THREE.Vector3(...out2[a])) > 0; if (o === s2 > 0) cloth.i.push(k[a], k[b], k[d]); else cloth.i.push(k[a], k[d], k[b]); }; f(0, 1, 2); f(0, 2, 3); } }
  const dark = col(0x3a3a30); for (let g = 0; g < G; g++) { const a = at(g, 0, V), b = new THREE.Vector3(Math.sign(a.x) * 0.5, 1.6, Math.sign(a.z) * 0.5), d = b.clone().sub(a).normalize(), u = d.clone().cross(new THREE.Vector3(0, 1, 0)).normalize(), w = d.clone().cross(u), r = 0.022, q = (o, i) => o.clone().addScaledVector(u, r * Math.cos((i * 2 * Math.PI) / 3)).addScaledVector(w, r * Math.sin((i * 2 * Math.PI) / 3)).toArray(); for (let i = 0; i < 3; i++) line.face([q(a, i), q(a, i + 1), q(b, i + 1), q(b, i)], dark, true); }
  write('cargochute', [cloth, line]); }
// the ground of a zone: a cross of orange panels with a white middle, two rings of markers at 75 and 150 m; the program bends it to the ground
{ const p = new Part(0.85, 0), orange = col(0xe0662a), white = col(0xf2efe6), flat = (cx, cz, w, l, c, rot = 0, y = 0.08) => p.shape(new THREE.PlaneGeometry(w, l, Math.max(1, Math.round(w / 6)), Math.max(1, Math.round(l / 6))).rotateX(-Math.PI / 2).rotateY(rot).translate(cx, y, cz), c);
  flat(0, 0, 6, 36, orange); flat(12, 0, 18.01, 6, orange); flat(-12, 0, 18.01, 6, orange); flat(0, 0, 5, 5, white, 0, 0.12);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; flat(Math.cos(a) * 75, Math.sin(a) * 75, 3, 3, i % 2 ? white : orange, a); } for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; flat(Math.cos(a) * 150, Math.sin(a) * 150, 2.5, 6, white, -a); } write('dz_cross', [p]); }
// a tent 8 m long, its ridge along x
{ const p = new Part(0.95, 0), c = col(0x59603f), roof = col(0x646b48), dark = col(0x16170f), L = 4, W = 2.6, h = 1.55, H = 2.95, e = 0.28, y = h - 0.18;
  for (const s of [1, -1]) { p.face([[-L, 0, W * s], [L, 0, W * s], [L, h, W * s], [-L, h, W * s]].slice()[s > 0 ? 'slice' : 'reverse'](), c); p.face([[-L - 0.15, y, (W + e) * s], [L + 0.15, y, (W + e) * s], [L + 0.15, H, 0], [-L - 0.15, H, 0]][s > 0 ? 'slice' : 'reverse'](), roof, true); p.face([[L * s, 0, W * s], [L * s, 0, -W * s], [L * s, h, -W * s], [L * s, H - 0.04, 0], [L * s, h, W * s]], c); p.face([[(L + 0.02) * s, 0, 0.75 * s], [(L + 0.02) * s, 0, -0.75 * s], [(L + 0.02) * s, 1.95, -0.35 * s], [(L + 0.02) * s, 1.95, 0.35 * s]], dark); }
  write('dz_tent', [p]); }
const f = `${out}/list.txt`, list = new Map(fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.startsWith('model ')).map((l) => [l.split(' ')[1], l])); for (const id of ['pallet', 'cargochute', 'dz_cross', 'dz_tent']) list.set(id, `model ${id}`); fs.writeFileSync(f, [...list.values()].join('\n') + '\n'); console.log([...list.keys()].join(' '));
