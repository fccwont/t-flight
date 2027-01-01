// Aircraft data for the native game: flight/<id>.js -> native/data/aircraft/<id>.json (one file each).
//   node tools/native/specs.mjs
// Everything that is a number, a text or a list goes over as it is. The few functions become a number the program knows:
// `lapse` 0 turbofan (FS.jetLapse), 1 constant (shaft power models), 2 Concorde's Olympus, 3 the FJ33 of the Vision Jet.
import fs from 'node:fs';
import vm from 'node:vm';

globalThis.window = globalThis;
const own = fs.readdirSync('flight').filter((f) => f.endsWith('.js') && !['aircraft.js', 'audio.js', 'panel.js', 'sim.js', 'world.js', 'fdm.js'].includes(f));
for (const f of ['engine/math.js', 'flight/fdm.js', ...own.map((f) => 'flight/' + f)]) vm.runInThisContext(fs.readFileSync(f, 'utf8'), { filename: f });

const out = 'native/data/aircraft';
fs.mkdirSync(out, { recursive: true });
let n = 0;
for (const [id, S] of Object.entries(FS)) {
  if (!S || typeof S !== 'object' || !S.surfaces) continue;
  const lapse = !S.thrustLapse ? 0 : id === 'CONCORDE' ? 2 : id === 'SF50' ? 3 : 1;
  if (lapse === 1 && (S.thrustLapse(0.4, 0.8) !== 1 || S.thrustLapse(1.2, 0) !== 1)) throw new Error(id + ': unknown thrustLapse');
  const data = JSON.parse(JSON.stringify({ id: id.toLowerCase(), lapse, ...S })); // (functions drop out)
  // the sink rate of the helper's flare, a straight line over the height: [ft/min at the ground, more for every foot]
  const sink = S.approachTune?.flareVs;
  if (sink) data.approachTune.sink = [-sink(0), +((sink(0) - sink(1)) / 3.28084).toFixed(4)];
  fs.writeFileSync(`${out}/${id.toLowerCase()}.json`, JSON.stringify(data));
  n++;
}
console.log(n, 'aircraft');
