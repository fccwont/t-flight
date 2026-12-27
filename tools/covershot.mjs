// Pictures for the cover (assets/ui/cover.jpg): an A320 banking in front of the Bosphorus bridge, few clouds, afternoon light.
//   node tools/covershot.mjs && node tools/gpuperf.js "flight.html?start=cruise&world=earth&noaerial&nowarm=1&auto=1&notraffic=1&quality=high&aircraft=a320&clouds=few" _shots/cover.json 200000 1920 1080
//   -> _shots/cover_<n>.png; save the best one as assets/ui/cover.jpg (quality 90), then python tools/coverart.py for the titled ones
// C(lat, lon, altitude m, heading, bank to the right, camera direction, distance, height above the aircraft, camera pitch, fov, shift to the right, hour)
// (&noaerial: the private map key and its pictures must never get into a shipped picture)
import { writeFileSync } from 'node:fs';
const init = `(()=>{const s=document.createElement('style');s.textContent='body>*:not(canvas):not(#app):not(#game){visibility:hidden!important}canvas#view{visibility:visible!important}canvas:not(#view){visibility:hidden!important}';document.head.append(s);
const rad=Math.PI/180;window.C=(lat,lon,alt,H,bank,D,R,up,pitch,fov,side,t)=>{const [x,z]=sim.world.geo.toXZ(lat,lon);sim.settings.time=t;sim.world.env.time=t;clearInterval(window.hold);const put=()=>{sim.fm.reset([x,alt,z],H,130,false,3,0);sim.fm.q=TE.quat.multiply(sim.fm.q,TE.quat.fromAxisAngle([0,0,1],-bank*rad))};put();window.hold=setInterval(put,12);
const dx=Math.sin(D*rad),dz=-Math.cos(D*rad),rx=-dz,rz=dx;window.__camHook=(c)=>{const p=[x,alt,z];c.position.set(p[0]-dx*R+rx*side,p[1]+up,p[2]-dz*R+rz*side);c.fov=fov;c.near=1;c.updateProjectionMatrix();c.lookAt(c.position.x+dx*1000,c.position.y+Math.tan(pitch*rad)*1000,c.position.z+dz*1000)}};
sim.setView('orbit');})();`;
const V = [ // (the first one only lets everything load; the last one became the cover of 27 Dec 2026: the aircraft stands left of the middle, the menu has a card on the right)
  'C(41.0350,29.0245,330,172,18,31,56,4,-7.5,42,3,18.35)',
  'C(41.0350,29.0245,330,172,18,31,56,4,-7.5,42,3,18.35)',
  'C(41.0350,29.0245,330,177,20,31,57,4.5,-7.6,42,3.4,18.2)',
  'C(41.0350,29.0245,330,168,16,31,57,3.5,-7.4,42,3.2,18.5)',
];
writeFileSync('_shots/cover.json', JSON.stringify(V.map((v, i) => ({ name: 'c' + i, js: (i ? '' : init) + v, settle: i ? 9000 : 26000, sample: 200, shot: `_shots/cover_${i}.png` }))));
