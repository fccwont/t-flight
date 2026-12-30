// native/data/aircraft/an225_banks.json from what the browser game wrote down (an225_tables.sh -> _dbg/out/an225_tables.json):
// what stands where on the An-225's flight deck. What each needle, lamp and window shows is said in native/src/an225pit.rpp.
// node tools/native/an225_tables.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const t = JSON.parse(readFileSync('_dbg/out/an225_tables.json', 'utf8'));
const three = (m) => [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14].map((i) => m[i]);      // the three directions and the place
const LIT = { amber: 0, green: 1, red: 2, white: 3, blue: 4 };
const n4 = (v) => +(+v).toFixed(5);
const out = {
  // turning point, half length and half width as parts of the radius, how far above the face, way round, at once, angle now
  needles: t.sets.map((s) => s.list.map((n) => [...three(n.m), n4(n.r), n4(n.len), n4(n.w), n4(0.0022 + 0.0007 * (n.i + (n.z || 0))), +n.wrap, +n.fast, n4(n.a)])),
  bars: t.bars.map((b) => [...three(b.m), n4(b.x), n4(b.y0), n4(b.y1), n4(b.w)]),
  switches: t.sw.map((s) => [...three(s.m), n4(s.a)]),
  knobs: t.kn.map((k) => [...three(k.m), n4(k.r), n4(k.r * (k.big ? 0.9 : 1.1)), n4(k.v)]),
  windows: t.windows.map((w) => ({ at: w.px, ink: w.color, paper: w.bg || '#050505', size: w.size || 0.8 })),
  lamps: t.lamps.map((l) => ({ at: l.px, text: l.text, kind: LIT[l.kind], button: l.button ? 1 : 0 })),
};
if (t.cards.length || t.extras.length) throw new Error('compass cards or moving extras are not known here');
writeFileSync('native/data/aircraft/an225_banks.json', JSON.stringify(out));
console.log(out.needles.map((l) => l.length), out.bars.length, out.switches.length, out.knobs.length, out.windows.length, out.lamps.length);
