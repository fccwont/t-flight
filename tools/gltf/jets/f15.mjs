// F-15C Eagle: FlightGear F-15 (FGAddon), GPL-2.0-or-later. Four short range missiles on the wing rails, four medium range ones on the fuselage.
const W = { 0: 'AIM-9', 1: 'none', 2: 'AIM-9', 3: 'AIM-7', 4: 'AIM-7', 5: 'none', 6: 'AIM-7', 7: 'AIM-7', 8: 'AIM-9', 9: 'none', 10: 'AIM-9' };
import { borrow, graft, recolor, shade, greyBlue } from './parts.mjs';
export default {
  src: '_dbg/fgga/F-15', acdir: 'F-15', entry: 'Models/f15c.xml', args: ['--noatlas', '^livery'],
  drop: /^(all-interior|GPU|GroundRefuellingBowser|AfterBurner|ALS-FlameTrail|flammes\w*|smoke\w*|trail\w*|tiptrail|lighting-(internal|external)|Backseater|fuel-dump)\||aircraft-ladder|StandbyCompass|GlassInside|CFT|FanLHighSpeed|FanRHighSpeed|su59-l|su59-r|CanopyLockShootLight|CanopyRefuelReady|Fasteners|radio-call|canopy-outside-handle/,
  fixed: { 'sim/model/f15/variant': 'C', 'fdm/jsbsim/propulsion/cft': 0, '/sim/rendering/rembrandt/enabled': 0, 'sim/model/hide-pilot': 0, 'sim/model/hide-pilots-auto': 0, '/sim/current-view/internal': 0, 'sim/current-view/internal': 0, 'sim/walker/outside': 0,
    'fdm/jsbsim/systems/electrics/ac-essential-bus1': 75, 'sim/model/f15/lights/master-test-lights': 0, ...Object.fromEntries(Object.entries(W).flatMap(([i, t]) => [[`payload/weight[${i}]/selected`, t], [`payload/weight[${i}]/weight-lb`, t === 'none' ? 0 : 1]])) },
  paint: /^livery/, paintMax: 4096, texMax: 4096,
  // the fans are always the slow ones (the blurred discs are not used)
  async edit(doc) { for (const n of doc.getRoot().listNodes()) { const e = n.getExtras(); if (/\|Fan[LR]$/.test(`|${e.obj}`)) n.setExtras({ ...e, fg: e.fg.filter((a) => a.t !== 'select') }); } },
  pit: {
    title: 'F-15C cockpit: FlightGear F-15 by Richard Harrison, Enrique Laso ("Flying toaster"), Nikolai V. Chr., Joshua Davidson. ACES II seat: F-22A Raptor of Grinnelli Designs (https://github.com/grinnellidesigns/f-22a, GPL-3.0-or-later). Stick grip: FlightGear F-16 by Nikolai V. Chr. and contributors (https://github.com/NikolaiVChr/f16, GPL-2.0-or-later)',
    license: 'GPL-3.0-or-later as a whole (cockpit and grip GPL-2.0-or-later, seat GPL-3.0-or-later), https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/F-15/',
    entry: 'Models/Cockpit/all-interior.xml', args: ['--noatlas', '^all-interior', '--bigtex', '^all-interior', '--separate', '\\|(VSDImage|TEWSImage|MPCDImage|HUDImage\\d|(Hud)?GlareShield)$'], sharpTex: /^all-interior/,
    drop: /WindscreenGlass|CanopyGlass|\|(aces2|seat-cushion)$/,
    fixed: { 'sim/model/f15/variant': 'C' },
    eyes: [[0, 1.402, -5.0], [0, 1.3, -5.25], [0, 1.1, -5.1]],
    // the real ACES II seat (modelled for the Grinnelli F-22A, GPL-3.0-or-later) instead of the coarse one; the blue-grey paint a little greyer
    async edit(doc, { sharp }) {
      await borrow(doc, sharp, { from: '_dbg/f22x/pit_raw.glb', nodes: /F22_ACES_II$/, name: 'aces2_seat', tex: { map: '_dbg/jets/f22seat/f22_aces_ii.png', nrm: '_dbg/jets/f22seat/f22_aces_ii_nrm.png' }, at: [0, 1.472, -4.81], tol: 0.0006 });
      // the grip of the FlightGear F-16 (NikolaiVChr, GPL-2.0) on the mast instead of the coarse one: same family of grips, all buttons modelled
      const K = [0.02, 0.02, 0.022]; await graft(doc, { from: '_dbg/jets/work/f16stick.glb', name: 'stick-grip', like: 'interior|stick-handle-parts', drop: /\|pickle-button$/, rough: 0.55, keep: (p) => p[2] > -0.062 && p[2] < 0.08,
        paint: [[/Pickle|Trigger/, [0.42, 0.018, 0.015]], [/Trim$/, [0.16, 0.165, 0.17]], [/Missile-Step/, [0.3, 0.3, 0.3]], [/Target-Man|Pinky/, [0.07, 0.07, 0.075]], [/static/, [0.05, 0.052, 0.056]], [/./, K]], fit: (p) => [p[0] - 0.034, p[1] + 0.822, p[2] - 5.514] });
      shade(doc, /\|(Hud)?GlareShield$/, [0.05, 0.05, 0.053]); // black cloth, as in the real one
      const gb = greyBlue(0.55); await recolor(doc, sharp, /^all-interior/, (r, g, b, u, v) => { const q = gb(r, g, b) || [r, g, b]; if (u > 0.31 && u < 0.352 && v > 0.846 && v < 0.878) { const l = 0.3 * q[0] + 0.55 * q[1] + 0.15 * q[2], k = Math.max(0, Math.min(1, (l - 112) / 12)) * 0.88; return [q[0] + (99 - q[0]) * k, q[1] + (110 - q[1]) * k, q[2] + (117 - q[2]) * k]; } return q; }); // (heel marks on the floor: weaker)
    },
  },
  title: 'F-15C Eagle (outside model): FlightGear F-15 by Richard Harrison, Enrique Laso ("Flying toaster", 3D model), Nikolai V. Chr., Joshua Davidson; liveries by various FlightGear contributors',
  license: 'GPL-2.0-or-later, https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/F-15/',
};
