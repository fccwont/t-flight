// The helper "Otomatik iniş" lands the types given, without pictures (the desktop version has the same check: native/src/lands.rpp).
//   node sim/ui/test/lands.mjs <id> ... [--wind=knots from the right]
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { run, fakeWorld, root, FS, FT, NM, KT } from '../../systems/test/harness.mjs';
import { ApproachAssist } from '../autopilot.js';
import { JetSystems } from '../../systems/jet/JetSystems.js';
import { SingleJetSystems } from '../../systems/jet/SingleJetSystems.js';
import { TurbopropSystems } from '../../systems/jet/TurbopropSystems.js';
import { CAP10Systems } from '../../systems/single/CAP10Systems.js';
import { EA300Systems } from '../../systems/single/EA300Systems.js';
import { TutorSystems } from '../../systems/single/TutorSystems.js';
import { PistonSingleSystems } from '../../systems/single/PistonSingleSystems.js';
import { PistonTwinSystems } from '../../systems/twin/PistonTwinSystems.js';
import { B58Systems } from '../../systems/twin/B58Systems.js';
import { B350Systems } from '../../systems/twin/B350Systems.js';

const OWN = { cap10: CAP10Systems, ea300: EA300Systems, g115: TutorSystems, sr22: PistonSingleSystems, pa18: PistonSingleSystems, c402: PistonTwinSystems, b58: B58Systems, b350: B350Systems, g120tp: TurbopropSystems, sf50: SingleJetSystems }; // the rest: JetSystems
const talk = process.argv.includes('--talk');

const side = +(process.argv.find((a) => a.startsWith('--wind='))?.slice(7) ?? 0);
for (const id of process.argv.slice(2).filter((a) => !a.startsWith('--'))) {
  const K = id.toUpperCase();
  if (!FS[K]) vm.runInThisContext(fs.readFileSync(path.join(root, `flight/${id}.js`), 'utf8'), { filename: id });
  const S = FS[K], world = fakeWorld(), fm = new FS.FlightModel(S), sys = new (OWN[id] || JetSystems)(fm, world);
  const rw = world.airports[0].runways[0];
  if (S.minRunway > rw.length) rw.length = 3800;
  const env = { groundAt: (x, z) => world.groundAt(x, z), wind: [-side / KT, 0, 0] };
  const v = (S.approachIas?.loc ?? 160) * (S.vSpeeds.vref < 90 ? 0.6 : 1);
  sys.reset('air');
  Object.assign(fm.controls, { throttle: 0.5, flaps: 0, trim: S.startTrim?.approach ?? 0, gear: 0, speedbrake: 0 });
  fm.reset([0, 2400 / FT, 800 + 9 * NM], 0, v / KT, false, S.vSpeeds.vref > 155 ? 8 : 3, 0);
  sys.set('gear.handle', 'UP');
  sys.set('engine.throttle', 0.5);
  const A = new ApproachAssist({ fm, sys, world, env, message: () => {} });
  A.start(world.airports[0], 0, 0, true);
  let touch = '';
  run({ world, fm, sys, env }, 900, (t, r) => {
    A.update(1 / 60, r);
    if (!touch && fm.touchdown) touch = `touches at ${t.toFixed(0)} s with ${(-fm.touchdown.vs * 196.85).toFixed(0)} ft/min, ${r.ias.toFixed(0)} kt, nose ${(r.truePitch ?? r.pitch).toFixed(1)}, ${fm.pos[0].toFixed(1)} m beside the line, ${-(A.status?.along ?? 0).toFixed(0)} m behind the threshold`;
    if (talk && Math.floor(t / 5) !== Math.floor((t - 1 / 60) / 5)) console.log(`  ${t.toFixed(0)} s ${A.phase} along ${(A.status?.along ?? 0).toFixed(0)} agl ${(A.status?.agl ?? 0).toFixed(0)} ias ${r.ias.toFixed(0)}/${(A.status?.iasT ?? 0).toFixed(0)} climb ${(fm.vel[1] * 196.85).toFixed(0)}/${(A.status?.vsCmd ?? 0).toFixed(0)} nose ${(r.truePitch ?? r.pitch).toFixed(1)} throttle ${fm.controls.throttle.toFixed(2)} stick ${fm.controls.pitch.toFixed(2)} trim ${fm.controls.trim.toFixed(2)} flap ${fm.surf.flap?.toFixed(2)}`);
    return A.active ? undefined : false;
  });
  const bad = Object.entries(fm.damage || {}).filter(([k, x]) => x !== 'ok' && k !== 'fuselage' && x !== false).map(([k, x]) => `${k}:${x}`).join(',');
  console.log(id.padEnd(9), touch || 'NEVER DOWN', `; ends ${A.phase} ${fm.pos[0].toFixed(1)} m beside`, fm.crashed ? `CRASHED ${fm.crashed}` : '', bad);
}
