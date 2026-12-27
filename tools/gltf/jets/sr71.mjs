// SR-71A office (tools/gltf/jets/sr71_pack.mjs): panels after the declassified flight manual SR-71A-1 (docs/SR71_COCKPIT.md); outer skin of
// the tub from the FlightGear Lockheed-SR71 (GPL-2.0-or-later). Two pictures of 4096 px: front (5 px a mm) and sides (4 px a mm).
import { Kit } from './sr71_kit.mjs';
import * as KIT from './sr71_kit.mjs';
import { front, pedestal, wings, PNL } from './sr71_front.mjs';
import { side } from './sr71_side.mjs';
import { tub } from './sr71_tub.mjs';

const PATCH = [['steel', '#7c8387'], ['tip', '#c9ccc8'], ['white', '#eceee6'], ['black', '#17181a'], ['red', '#a3231a'], ['yellow', '#dfae1e'], ['orange', '#d9641c'], ['dark', '#1f2223'], ['panel', PNL], ['grey', '#7f888d'], ['green', '#2f7a4a'], ['clear', '#c8cdc8'], ['tub', '#717a80'], ['tubD', '#5b646a'], ['tubL', '#7b848a'], ['zinc', '#77693f'], ['rivet', '#868f94'], ['bolt', '#4b5054'], ['inner', '#24282c'], ['hood', '#1d1f21'], ['leather', '#232527'], ['seal', '#6b2f22'], ['floor', '#3c4348'], ['boot', '#151617'], ['mast', '#141516'], ['grip', '#0c0d0e'], ['seat', '#3a4046'], ['guard', '#101113'], ['red2', '#7d2a2c'], ['red2D', '#5e1f21'], ['red2M', '#6e2527'], ['web', '#6d6a58'], ['lens', '#d9d2b8'], ['paper', '#d6d2c0'], ['pedal', '#33383b'], ['plate', '#2a2e31'], ['buckle', '#565b5e']];
export default {
  pit: {
    title: 'SR-71A front cockpit: panels, consoles, seat and tub modelled for T-Flight after the declassified flight manual SR-71A-1 and photographs; outer skin of the tub, windshield and canopy: FlightGear Lockheed-SR71 (FGAddon, https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/Lockheed-SR71/)',
    license: 'GPL-2.0-or-later as a whole',
    eyes: [[0, -0.18, -10.25], [0, -0.26, -10.4], [0, -0.35, -10.3]], bake: ['--split', '0.10', '--fine', '0.03', '--max', '230000'],
    async edit(doc, { sharp, parts, root }) {
      const F = front(); if (parts.has('ped')) pedestal(F);
      const S = new Kit({ id: 'sr71', px: 4 }); for (const [n, c] of PATCH) S.patch(n, c); S.spare(812, 4, 208, 440).spare(703, 258, 106, 186).spare(4, 768, 1010, 70); S._free = { x: 940, y: 590 }; S._free2 = { x: 4, y: 742 };
      const dgS = S.strip({ w: 3.1, h: 4.6, size: 3.5 }); if (parts.has('wings')) wings(S, F.C, F.digitsOn(S), dgS); if (parts.has('side')) side({ K: S }); if (parts.has('tub')) tub({ K: S, C: F.C, root });
      await KIT.write(doc, F.K, sharp, { name: 'sr71_front', inst: 'front', bg: PNL }); await KIT.write(doc, S, sharp, { name: 'sr71_side', inst: 'side', bg: PNL });
    },
  },
};
