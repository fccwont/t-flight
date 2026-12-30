// F/A-18C Hornet: FlightGear F/A-18C of the FGUK group (StuartC, Mathias Froehlich and contributors), GPL-2.0, in the paint of the
// U.S. Navy's Blue Angels. Its legs, ailerons and wheels get the movements that are missing in the source (f18_gear.mjs).
import { gear, rims } from './f18_gear.mjs';
import { pit } from './f18_pit.mjs';
export const PAINT = ['fuselage', 'wing-stab', 'rudder'], BA = '_dbg/f18/src/Models/Liveries/BA/';
// the paint as on photographs: the blue a little more towards violet, the yellow golden
export function real(r, g, b) {
  if (b > r * 1.35 && b > 30) { const k = Math.min(1, (b / Math.max(1, r) - 1.35) / 0.8); return [r + 4 * k, g * (1 - 0.2 * k), b * (1 - 0.05 * k)]; }
  if (r > b * 1.7 && g > b * 1.4 && r > 90) return [Math.min(255, r * 1.05), g * 1.06, b * 0.62]; return [r, g, b];
}
export async function tint(sharp, file, fn = real) { const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }); for (let i = 0; i < data.length; i += 3) { const c = fn(data[i], data[i + 1], data[i + 2]); for (let k = 0; k < 3; k++) data[i + k] = c[k]; } return sharp(data, { raw: info }); }
const MOVES = { // what the source moves with the flaps or not at all: own properties, one for each side (sim/f22/f18aircraft.js)
  Stabilizer: (e, s) => [{ ...e.fg.find((a) => a.t === 'rotate'), p: `f18/stab-${s}` }],
  Aileron: (e, s) => e.fg.map((a) => (a.p === 'surface-positions/flap-pos-norm' ? { ...a, p: `f18/ail-${s}` } : a)),
  Rudder: (e, s) => e.fg.map((a) => (a.p === 'surface-positions/rudder-pos-norm' ? { ...a, p: `f18/rud-${s}` } : a)),
};
export default {
  src: '_dbg/f18/src', acdir: 'F-18C', entry: 'Models/FA-18C_Hornet.xml', args: ['--noatlas', '^(fuselage|wing-stab|rudder)'],
  // the office (a better one: f18_pit.mjs), cones and flares of the lamps, their lit and their missing twins
  drop: /^(map|rwr|twinmount|Gradar|altimeter|airspeed|AI|aoa_indexer|percentfuel|rpm-\d|fueltank|LandingLight\w*|EJ200-[LR]|HUD_ADDS|aoa-gauge|Beacon\w*|GreenLight\w*|RedLight\w*|pilot|gmeter|vsi)\||\|([blrt]\d(\.\d+)?|[bt][lr]-knob.*|Interior_.*|enter.*|clr.*|\d\.001|BackSupport\d|ControlStick|Cylinder.*|EjectionSeat|\w*Light(2)?(On|None)|\w*LightOn)$/,
  fixed: { 'sim/current-view/internal': 0 },
  paint: /^(fuselage|wing-stab|rudder)/, texMax: 4096,
  async edit(doc, { sharp }) {
    const R = doc.getRoot(), anim = R.listNodes().find((n) => n.getName() === 'animated'), px = {};
    for (const t of R.listTextures()) { const n = PAINT.find((k) => t.getName().startsWith(k)); if (!n) continue; const im = await tint(sharp, `${BA}${n}.jpg`); px[n] = await im.clone().raw().toBuffer({ resolveWithObject: true }); t.setName(`f18_${n}`).setImage(new Uint8Array(await im.png().toBuffer())).setMimeType('image/png'); }
    gear(doc); rims(doc);
    for (const n of anim.listChildren()) {
      const e = n.getExtras(); let fg = e.fg || []; const m = /^(Left|Right)(Stabilizer|Aileron|Rudder)/.exec(e.obj); if (m) fg = MOVES[m[2]](e, m[1] === 'Left' ? 'l' : 'r');
      fg = fg.map((a) => ({ ...a, ...(a.p === 'instrumentation/doors/crew/position-norm' && { p: 'canopy/position-norm' }), ...(a.p === 'gear/tailhook/position-norm' && { f: 62 }) }));
      if (/Carrier/.test(e.obj)) fg = [{ t: 'keep' }]; n.setExtras({ ...e, fg }); // (pylons: only with the paints of the squadrons)
    }
    // grey, white and black paint of the small parts: not as extreme as in the source; rails at the wing tips in the colour of the tips
    const seen = new Set(); let tip = null; const wing = px['wing-stab'], yellow = (u, v) => { const x = Math.min(wing.info.width - 1, Math.floor((u - Math.floor(u)) * wing.info.width)), y = Math.min(wing.info.height - 1, Math.floor((v - Math.floor(v)) * wing.info.height)), i = (y * wing.info.width + x) * 3; return wing.data[i] > 180 && wing.data[i + 2] < 90; };
    for (const n of R.listNodes()) if (/OutboardBody$/.test(n.getExtras().obj || '')) for (const q of n.getMesh().listPrimitives()) { const u = q.getAttribute('TEXCOORD_0'), v = []; for (let i = 0; i < u.getCount() && !tip; i++) { u.getElement(i, v); if (yellow(...v) && yellow(v[0] + 0.004, v[1]) && yellow(v[0] - 0.004, v[1])) tip = { uv: [...v], mat: q.getMaterial() }; } }
    if (!tip) throw new Error('no yellow at the wing tip');
    for (const n of R.listNodes()) for (const q of n.getMesh()?.listPrimitives() || []) {
      const c = q.getAttribute('COLOR_0'); if (c && !seen.has(c)) { seen.add(c); const v = [], t = c.getComponentType() === 5126 ? 1 : 0; if (/^atlas/.test(q.getMaterial()?.getName() || '')) for (let i = 0; i < c.getCount(); i++) { c.getElement(i, v); const f = (x) => 0.017 + x * 0.72; c.setElement(i, [f(v[0]), f(v[1]), f(v[2]), v[3] ?? 1].slice(0, v.length)); } void t; }
      if (/^(Left|Right)OuterWing_1$/.test(n.getExtras().obj || '')) { const u = q.getAttribute('TEXCOORD_0').clone(), k = c?.clone(); for (let i = 0; i < u.getCount(); i++) { u.setElement(i, tip.uv); k?.setElement(i, [1, 1, 1, 1].slice(0, k.getElementSize())); } q.setAttribute('TEXCOORD_0', u).setMaterial(tip.mat); if (k) q.setAttribute('COLOR_0', k); }
    }
    console.log('wing tip', tip.uv.map((x) => x.toFixed(3)).join(' '), tip.mat.getName());
  },
  title: 'F/A-18C Hornet (outside model): FlightGear F/A-18C by the FGUK group (StuartC, Mathias Froehlich and contributors); Blue Angels paint by Gary Brown',
  license: 'GPL-2.0, https://github.com/FGMEMBERS/F-18C',
  // the office: a file of its own with a licence of its own.  node tools/gltf/jets/f18_src.mjs && node tools/gltf/pack_jetpit.mjs f18
  pit: {
    entry: '', fixed: {}, eyes: [[0, 1.255, -3.52], [0, 1.12, -3.75], [0, 0.95, -3.62]], bake: ['--split', '0.13', '--fine', '0.045', '--max', '200000'], noBlock: /pilot|glass|canopyglas|mirror/i, sharpTex: /^f18_/, edit: pit,
    title: 'F/A-18C cockpit: parts of the OpenHornet project in real size (OpenHornet \u00a9 2015-2023 by OpenHornet, https://www.OpenHornet.com), lettering of the panels from hornet-vr-trainer (https://github.com/bpdbdc/hornet-vr-trainer), both CC BY-NC-SA 4.0; reduced, painted, completed and made movable for T-Flight',
    license: 'CC-BY-NC-SA-4.0, https://creativecommons.org/licenses/by-nc-sa/4.0/',
  },
};
