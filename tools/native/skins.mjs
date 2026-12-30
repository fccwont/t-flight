// The paint schemes of the F-22, F-117, SR-71, A400M and C-17 for the native game: native/data/paints/skins.txt and one picture each.
//   node tools/native/skins.mjs
import { spawnSync } from 'node:child_process';
const r = spawnSync('node', ['tools/native/page.mjs', 'tools/native/skins.html', 'all()', '60'], { encoding: 'utf8', env: { ...process.env, OUT: 'native/data/paints', MINFREE: process.env.MINFREE || '600' } });
console.log(r.stdout + r.stderr);
