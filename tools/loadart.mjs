// Loading-screen pictures (assets/ui/load/<aircraft>.jpg): flies each aircraft above the clouds on the real GPU and takes
// one or more views.   node tools/loadart.mjs a320 [alt=2600] [time=8.2] [views=yaw,pitch,distFactor;...]  -> _shots/load_<id>_<n>.png
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [id, ...rest] = process.argv.slice(2), o = Object.fromEntries(rest.map((a) => a.split('=')));
const L = { c172: 8.3, sr22: 7.9, pa18: 6.9, g115: 7.5, cap10: 7.2, ea300: 7.1, c402: 11.1, b58: 9.1, b350: 14.2, sf50: 9.4, g120tp: 8.4, lj35: 14.8, b737: 39.5, a320: 37.6, a380: 72.7, b744: 70.9, b779: 78, b77f: 64.5, concorde: 61.7, an225: 84, f22: 18.9, f15: 19.4, f16: 15, f14: 19.1, f18: 17.1, a10: 16.3, mig29: 17.3, su35: 21.9, b2: 40, a400: 45, f117: 20, sr71: 32.7, c17: 53 }[id];
const alt = +(o.alt || 2600), views = (o.views || '2.5,0.12,1.0;-2.45,0.14,1.0;2.75,0.05,0.95').split(';').map((v) => v.split(',').map(Number));
const mil = ['f22', 'f15', 'f16', 'f14', 'f18', 'a10', 'mig29', 'su35', 'b2', 'a400', 'f117', 'sr71', 'c17'].includes(id);
const init = `(()=>{const s=document.createElement('style');s.textContent='body>*:not(canvas):not(#app):not(#game){visibility:hidden!important}canvas#view{visibility:visible!important}canvas:not(#view){visibility:hidden!important}';document.head.append(s);
window.MIL=${mil};sim.settings.time=${o.time || 8.2};sim.fm.pos[1]=${alt};window.hold=[...sim.fm.pos];setInterval(()=>{sim.fm.pos[1]=${alt}},16);})();`;
const sc = views.map(([y, p, d], i) => ({ name: 'v' + i, js: (i ? '' : init) + `sim.setView('orbit');sim.setOrbit?.(${y},${p},${(d * L).toFixed(1)},[0,0,0])`, settle: i ? 2500 : 9000, sample: 300, shot: `_shots/load_${id}_${i}.png` }));
writeFileSync(`_dbg/load_${id}.json`, JSON.stringify(sc));
spawn(process.execPath, ['tools/gpuperf.js', (mil ? `f22.html?ac=${id}&start=air&view=orbit&oyaw=${views[0][0]}&opitch=${views[0][1]}&odist=${(views[0][2] * L).toFixed(1)}&` : 'flight.html?start=cruise&') + `world=${o.world || 'earth'}&noaerial&nowarm=1&auto=1&quality=high&aircraft=${id}`, `_dbg/load_${id}.json`, '240000', '1920', '1080'], { stdio: 'inherit', env: { ...process.env, MAXSEC: '400' } });
