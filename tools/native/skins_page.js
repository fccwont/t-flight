// The paint schemes that sim/f22/skins.js lays over the skin of the F-22, F-117, SR-71, A400M and C-17, as numbers and one picture with the
// markings each, for the native program (coats.rpp):  node tools/native/skins.mjs
//   aircraft;scheme;name;picture;mode;colours (4 x 3, linear);scale, keep, metal, rough;soft;number of markings;centre + size;cell;view, side, |x| from, to
import * as THREE from 'three';
import { SKINS, paintSkin } from '../../sim/f22/skins.js';

const n = (v) => +(+v).toFixed(5);
async function all() {
  const lines = [];
  for (const ac of ['f22', 'f117', 'sr71', 'a400', 'c17']) for (const s of SKINS[ac]) {
    const root = new THREE.Group(); root.userData.skinId = '-'; paintSkin(root, ac, s.id, true);
    const u = root.userData.skin, k = u.uSkK.value, v4 = (a) => a.value.slice(0, k).flatMap((v) => [v.x, v.y, v.z, v.w].map(n)).join(' ');
    let file = '';
    if (k && s.mode) { const b = await new Promise((r) => u.uSkT.value.image.toBlob(r, 'image/png')); file = `${ac}_${s.id}_marks.png`; await fetch('/put/' + file, { method: 'PUT', body: b }); }
    lines.push([ac, s.id, s.name, file && `native/data/paints/${file}`, s.mode, u.uSkC.value.flatMap((c) => [c.r, c.g, c.b].map(n)).join(' '), [u.uSkQ.value.x, u.uSkQ.value.y, u.uSkQ.value.z, u.uSkQ.value.w].map(n).join(' '), n(u.uSkS.value), s.mode ? k : 0, v4(u.uSkA), v4(u.uSkB), v4(u.uSkD)].join(';'));
  }
  await fetch('/put/skins.txt', { method: 'PUT', body: lines.join('\n') + '\n' });
  return `${lines.length} schemes`;
}
window.all = all; window.ready = true;
