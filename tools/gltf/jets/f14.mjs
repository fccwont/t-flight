// F-14B Tomcat: FlightGear f-14b (FGAddon / github.com/Zaretto/f-14b), GPL-2.0-or-later.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { borrow, graft, recolor, shade } from './parts.mjs';

// pilot and radar officer: the figures of the source's ejection model (Models/Stores/ES/pilot.ac, pilot-rio.ac, already in the
// aircraft frame; _dbg/f14/crew/crew2.glb by ac2glb.mjs), palette baked into the vertices, one part each: 'crew|pilot', 'crew|rio'
async function crew(doc, sharp) {
  const src = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read('_dbg/f14/crew/crew2.glb'), buf = doc.getRoot().listBuffers()[0], anim = doc.getRoot().listNodes().find((n) => n.getName() === 'animated'), mat = doc.createMaterial('crew').setRoughnessFactor(0.85).setMetallicFactor(0).setDoubleSided(true), px = new Map();
  for (const t of src.getRoot().listTextures()) { const { data, info } = await sharp(t.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); px.set(t, { data, w: info.width, h: info.height }); }
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a);
  for (const who of ['pilot', 'rio']) {
    const P = [], N = [], C = [], I = []; for (const n of src.getRoot().listNodes()) { if (n.getExtras().inst !== who || !n.getMesh()) continue; const W = n.getWorldMatrix(); for (const p of n.getMesh().listPrimitives()) {
      const a = p.getAttribute('POSITION'), b = p.getAttribute('NORMAL'), u = p.getAttribute('TEXCOORD_0'), c = p.getAttribute('COLOR_0'), T = px.get(p.getMaterial().getBaseColorTexture()), f = p.getMaterial().getBaseColorFactor(), o = P.length / 3, v = [], x = p.getIndices();
      for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); P.push(...[0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k])); N.push(...b.getElement(i, v).slice(0, 3)); let k = [1, 1, 1]; if (T && u) { u.getElement(i, v); const X = Math.min(T.w - 1, Math.max(0, Math.floor((v[0] - Math.floor(v[0])) * T.w))), Y = Math.min(T.h - 1, Math.max(0, Math.floor((v[1] - Math.floor(v[1])) * T.h))), q = (Y * T.w + X) * 4; k = [0, 1, 2].map((j) => lin(T.data[q + j] / 255)); } if (c) { c.getElement(i, v); k = k.map((q, j) => q * v[j]); } C.push(...k.map((q, j) => q * f[j]), 1); }
      for (let i = 0; i < x.getCount(); i++) I.push(x.getScalar(i) + o); } }
    anim.addChild(doc.createNode(`crew|${who}`).setExtras({ inst: 'crew', obj: who, fg: [] }).setMesh(doc.createMesh(`crew_${who}`).addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(acc(new Uint32Array(I), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3')).setAttribute('COLOR_0', acc(new Float32Array(C), 'VEC4'))))); console.log(`crew ${who}: ${I.length / 3} triangles`);
  }
}

// cockpit: the source shows the radar officer's instruments only in his view and the head-up display only in the pilot's: always true here
const VIEW = /^\/?sim\/current-view\/name$/;
function noView(c) { // -> true or the condition without the view
  if (c.t === 'equals' && c.k?.some((k) => k.t === 'property' && VIEW.test(k.v))) return true; if (!c.k || !['condition', 'and', 'or', 'not'].includes(c.t)) return c;
  const k = c.k.map(noView); if (c.t === 'or') return k.includes(true) ? true : { ...c, k }; if (c.t === 'not') return k[0] === true ? c : { ...c, k }; const r = k.filter((x) => x !== true); return r.length ? { ...c, k: r } : true;
}
// a flat pane right behind the front windscreen: there the head-up display throws its picture (no combiner glass in the F-14)
function hudPane(doc, anim) {
  const n = [0, -0.893, 0.449], q = (x, t) => [x, 0.02 + 0.38 * t + n[1] * 0.004, -6.63 + 0.77 * t + n[2] * 0.004], P = [...q(-0.152, 0.03), ...q(0.152, 0.03), ...q(0.152, 0.99), ...q(-0.152, 0.99)], buf = doc.getRoot().listBuffers()[0], acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a);
  anim.addChild(doc.createNode('interior|hud-pane').setExtras({ inst: 'interior', obj: 'hud-pane', fg: [] }).setMesh(doc.createMesh('hud-pane').addPrimitive(doc.createPrimitive().setMaterial(doc.createMaterial('hudpane').setBaseColorFactor([0, 0, 0, 0]).setAlphaMode('BLEND')).setIndices(acc(new Uint32Array([0, 1, 2, 0, 2, 3]), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array([...n, ...n, ...n, ...n]), 'VEC3')))));
}
const D = '\\d+', DISPLAYS = [ // symbols of the electronic displays: drawn by sim/f22/f14cockpit.js instead
  `v_(loc|gs)pointer|ap-(heading|altitude|attitude)(-lock)?|apc|dlc|compas|static-indexes|reticle|ref-bars|bank-index|compas-index|rudder-index|pitch-ladder`, // VDI
  `locpointer|gspointer|sw-seeker|piper|tacan-(from|to)|ac-reticle|(g|sw|sp)-label|lock-1|lock-circle-1|master-arm-locked|(sw|gun)-digit|sw-rng-${D}-\\w.*|closure-rate-(scale|pointer)`, // HUD
  `dest-bearing|hsd-dest-mode|(gs|tas)-drum-${D}|windspeed-${D}-drum-${D}|miles-drum-(${D}|decimal-point)|course-drum-${D}|(crs|rng)-label|nav-lubber-line|aircraft-symbol|tacan-bearing|deviation-marks|course-needle|deviation-bar|miles-drums-off|compass-rose`, // HSD
  `ecm-bkg|(re_)?MP${D}-scan|(rtr_)?(AI|MP)${D}(hdg|symb|symb-carrier|alt${D})|(rtr_)?(horizon-line|center-cross|az-field-\\w+|own-ac|pulse-srch|tws-auto|stand-by|rng-label|miles-drum-${D})|hr_.*|re_ecm-bkg`,
  `(rtr_)?TK${D}(hdg|symb|alt${D})|h_(miles|rng|crs|course|tacan|nav|aircraft|deviation|compass).*|dr_horizon-line|radar-sweep|(mp|tk)${D}|ddd_AI${D}|frame|(rt|dr|h)_screen-bkg-off`, // RIO
].join('|');
const CREW = '(A1_)?(L-(visor|oxy-tube|mask-tube|life-jacket|head|harness|face-mask|collar|chest)|L[LR]-\\w+|hand|thumb|light)|A1_(object|cylinder|disk)|liv_(helmet|patch)_(rio|pilot)';

export default {
  src: '_dbg/fgga/f-14b', acdir: 'f-14b', entry: 'Models/f-14b.xml', args: ['--noatlas', '^(side|topbottom)'],
  drop: /^(all-cockpit|GPU|GroundRefuellingBowser|AfterBurnerR?|ALS-FlameTrail|flammes\w*|smoke\w*|trail\w*|tiptrail|f-14b-external-lighting|fuel-dump)\||ManeuverVortex|ShockWave|gear-indexer|shoot-lights|lock-lights|exttank|mk-83|Canopy_0Inside/,
  fixed: { 'sim/multiplay/generic/int[5]': 0, 'sim/multiplay/generic/int[6]': 0, '/sim/rendering/rembrandt/enabled': 0 },
  paint: /^(side|topbottom)/, texMax: 4096,
  // VF-103 'Jolly Rogers' (F-14B) instead of the NASA test aircraft of the model file
  async edit(doc, { sharp }) {
    await crew(doc, sharp);
    // the frame of the canopy seen from inside: dark grey paint (pure black swallowed every light)
    for (const n of doc.getRoot().listNodes()) { if (n.getExtras().obj !== 'CanopyInside' || !n.getMesh()) continue; for (const q of n.getMesh().listPrimitives()) { const c = q.getAttribute('COLOR_0'), v = []; if (c) for (let i = 0; i < c.getCount(); i++) { c.getElement(i, v); if (v[0] < 0.03) c.setElement(i, [0.034, 0.036, 0.039, v[3] ?? 1].slice(0, v.length)); } } }
    for (const t of doc.getRoot().listTextures()) { const m = /^(side\d|topbottom\d)\.nasa/.exec(t.getName()); if (m) t.setName(`${m[1]}.jollyrogers.png`).setImage(await sharp(`_dbg/fgga/f-14b/Models/Liveries/${m[1]}.jollyrogers.png`).resize(1024, 1024, { fit: 'fill' }).png().toBuffer()).setMimeType('image/png'); } },
  pit: {
    title: 'F-14B Tomcat cockpit: FlightGear f-14b by Alexis Bory (cockpit and systems), Enrique Laso, Anders Gidenstam, Richard Harrison and contributors',
    license: 'GPL-2.0-or-later, https://github.com/Zaretto/f-14b , https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/f-14b/',
    entry: 'Models/Cockpit/all-cockpit.xml', args: ['--noatlas', '^all-cockpit-atlas-0', '--bigtex', '^all-cockpit-atlas-0'], sharpTex: /^all-cockpit/,
    drop: new RegExp(`\\|(${CREW}|${DISPLAYS})$`), fixed: {}, clear: /^hudpane$/,
    eyes: [[0, 0.35, -5.3], [0, 0.28, -5.5], [0, 0.4, -3.75]],
    async edit(doc, { sharp, anim }) {
      for (const n of anim.listChildren()) { const e = n.getExtras(); n.setExtras({ ...e, fg: (/\|(screen-bkg(-off)?|(rt|dr|h)_screen-bkg)$/.test(`|${e.obj}`) ? [] : e.fg).filter((a) => { if (!a.cond) return true; const c = noView(a.cond); if (c === true) { delete a.cond; return a.t !== 'select'; } a.cond = c; return true; }) }); }
      // light of the panels: the source mixes it from dome-red/green/blue and instrument-red/green/blue (the converter only keeps the 1 1 1 in front of
      // it, a lamp that never goes out): lettering that is lit at night; the power switch acts on all of it (jetpit.js)
      for (const n of anim.listChildren()) { const e = n.getExtras(); for (const r of e.fg || []) if (r.t === 'material' && r.em) { if (!r.emp && r.cond) r.emp = 'controls/lighting/instruments-norm'; if (/^controls\/lighting\/(instruments|panel)-norm$/.test(r.emp || '')) delete r.cond; } n.setExtras(e); }
      // a single white triangle of the crew figures is left on the left console
      for (const n of doc.getRoot().listNodes()) if (n.getName() === 'static') for (const q of n.getMesh()?.listPrimitives() || []) if (q.getMaterial()?.getName() === 'atlas1_ds' && q.getIndices().getCount() <= 6) q.dispose();
      for (const m of doc.getRoot().listMaterials()) m.setEmissiveFactor([0, 0, 0]); // (lit lamps: the rig lets their picture shine)
      hudPane(doc, anim);
      // knobs grey, throttle grips dark (the source paints them nearly white), worn floor plate and pedals darker and without the green tinge
      shade(doc, /\|((hdg|crs|brt|A1m_brt|(hud|vdi)-\w+|filter|chan-sel|chan|function|aa1_(mode|vol)|mode|pitch-lad-brt|fg-bingo)-knob|(instrument|console|acm|indexer|formation|temp)-wheel)$/, [0.34, 0.34, 0.35]);
      shade(doc, /\|(r-throttle-arm|throttle-L)$/, [0.17, 0.17, 0.175]); shade(doc, /\|flap-handle$/, [0.5, 0.5, 0.5]);
      // structure of the panels, walls and consoles: even gull grey as in the photographs (the source painted light and shadow into these tiles,
      // here the light is worked out), black panels a little deeper, floor and pedals grey metal
      await recolor(doc, sharp, /^all-cockpit-atlas/, (r, g, b, u, v) => {
        const n = (f, k) => { const x = u * f, y = v * f, i = Math.floor(x), j = Math.floor(y), a = x - i, c = y - j, h = (p, q) => { const s = Math.sin(p * 127.1 + q * 311.7 + k) * 43758.5453; return s - Math.floor(s); }; return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - c) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * c - 0.5; }, l = 0.3 * r + 0.55 * g + 0.15 * b, T = (u0, u1, v0, v1) => u >= u0 && u < u1 && v >= v0 && v < v1;
        if (T(0.4375, 0.5625, 0.5625, 0.625) || T(0.5625, 0.59375, 0.78125, 0.8125) || T(0.6875, 0.71875, 0.59375, 0.625)) { const d = n(420, 1) * 7 + n(1300, 5) * 5; return [90 + d, 97 + d, 104 + d]; }
        if (T(0, 0.0625, 0.75, 0.8125)) { const k = 0.62 + 0.38 * Math.min(1, l / 190); return [84 * k, 90 * k, 95 * k]; }
        if (T(0.875, 0.9065, 0.0065, 0.0565)) return r > 1.6 * g && r > 90 ? null : [176, 10, 10]; // joke text on the bottle behind the seat
        if (T(0.875, 0.9065, 0.0625, 0.0945)) return [l * 0.6, l * 0.63, l * 0.56]; // parachute pack: grey green cloth
        if (T(0.8125, 0.875, 0.0625, 0.125)) return [l * 0.62, l * 0.64, l * 0.5]; // cushions: olive cloth, less yellow
        if (T(0.8125, 0.875, 0, 0.0625)) return [l * 0.7, l * 0.73, l * 0.56]; // seat kit under them: the same cloth, not bright green
        return l < 52 ? [r * 0.86, g * 0.86, b * 0.87] : null;
      });
      // the two collecting pictures are nearly empty without the display symbols: the first one goes, the second one is cut to its used corner
      const off = doc.createMaterial('screen-off').setBaseColorFactor([0.012, 0.016, 0.013, 1]).setRoughnessFactor(0.3); for (const n of doc.getRoot().listNodes()) for (const q of n.getMesh()?.listPrimitives() || []) if (q.getMaterial()?.getBaseColorTexture()?.getName() === 'atlas0a') q.setMaterial(off);
      const t1 = doc.getRoot().listTextures().find((t) => t.getName() === 'atlas1'), m1 = await sharp(t1.getImage()).metadata(), done = new Set(); t1.setImage(new Uint8Array(await sharp(t1.getImage()).extract({ left: m1.width / 8, top: 0, width: m1.width / 16, height: m1.height / 4 }).png().toBuffer())).setMimeType('image/png');
      for (const n of doc.getRoot().listNodes()) for (const q of n.getMesh()?.listPrimitives() || []) { if (q.getMaterial()?.getBaseColorTexture() !== t1 || done.has(q)) continue; done.add(q); const a = q.getAttribute('TEXCOORD_0'), o = new Float32Array(a.getCount() * 2), e = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); o[i * 2] = (e[0] - 0.125) * 16; o[i * 2 + 1] = e[1] * 4; } q.setAttribute('TEXCOORD_0', doc.createAccessor().setBuffer(doc.getRoot().listBuffers()[0]).setType('VEC2').setArray(o)); }
      void borrow; void graft;
    },
  },
  title: 'F-14B Tomcat (outside model): FlightGear f-14b by Alexis Bory, Enrique Laso, Anders Gidenstam, Richard Harrison and contributors',
  license: 'GPL-2.0-or-later, https://github.com/Zaretto/f-14b , https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/f-14b/',
};
