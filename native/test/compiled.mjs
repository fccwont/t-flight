// Is the compiled program the same as the JavaScript version the big comparison (parity.mjs) looks at? Both fly the same script; the
// mathematics of the C library may differ in the last digit, so the paths may drift apart a little.
//   node native/test/compiled.mjs [aircraft,aircraft…]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from './tool.mjs';
import { web } from './web.mjs';
const ids = process.argv[2] ? process.argv[2].split(',') : fs.readdirSync('native/data/aircraft').map((f) => f.slice(0, -5)).sort();
const exe = build('script');
const said = execFileSync(exe, [path.resolve('native/data/aircraft'), ...ids], { encoding: 'utf8', maxBuffer: 1e8 }).trim().split(/\r?\n/);
web('script');
const buf = new DataView(new ArrayBuffer(8)), num = (s) => { buf.setBigInt64(0, BigInt(s)); return buf.getFloat64(0); }, worst = {}, NAMES = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz', 'qx', 'qy', 'qz', 'qw'];
let now = '', spent = 0, steps = 0, same = 0, all = 0;
for (const l of said) {
  const [id, g, s, ...v] = l.split(' '); if (id === 'time') { console.log(`one step (1/240 s): compiled ${g} µs, JavaScript ${(spent * 1000 / steps).toFixed(3)} µs`); break; }
  if (now !== id + g) { now = id + g; begin(fs.readFileSync(`native/data/aircraft/${id}.json`, 'utf8'), g === '1'); worst[id] ??= { d: 0 }; }
  const a = performance.now(); fly(240); spent += performance.now() - a; steps += 240;
  v.forEach((b, i) => { const n = num(b), j = look(i), d = Math.abs(n - j); all++; if (n === j || (n !== n && j !== j)) same++; else if (!(d <= worst[id].d)) worst[id] = { d, at: `${NAMES[i]} ${j} / ${n} after ${s} s ${g === '1' ? 'from the runway' : 'in the air'}` }; });
}
for (const id of ids) console.log(id.padEnd(9), worst[id].d === 0 ? 'exactly the same' : `largest difference ${worst[id].d.toExponential(1)}  (${worst[id].at})`);
console.log(`${same} of ${all} numbers exactly the same`);
