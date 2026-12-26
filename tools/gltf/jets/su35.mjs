// Sukhoi Su-35S: FlightGear Su-27SK (github.com/yanes19/SU-27SK, GPL-2.0) changed into a Su-35S (outside: su35_ext.mjs, cockpit: su35_front.mjs)
import { ext } from './su35_ext.mjs';
import { pit } from './su35_pit.mjs';

// instances of the office that stay (everything on the instrument panel is new, see su35_front.mjs)
const KEEP = ['panel', 'seat2', 'Stick', 'Throttle-blocks', 'pedals', 'Cockpit-body-transverseR', 'Flares-chaffs-IFF-cp', 'TargetDistribution-panel', 'Engines-Fire-emergency-panel', 'OC-Radio-panel', 'Engines-power-CP', 'PU-184-Radio-Panel', 'SDU-panel', 'Left-Power-switches-panel', 'Comms-G6-16-panel', 'VHF-UHF-Radios-panel', 'fuel-ctrl-panel', 'PNK-panel', 'wcs-panel', 'rwr-jammer-CP', 'AC-Limiters-panel', 'acs-panel', 'Power-switches-panel', 'Lighting-panel', 'AoA-pitot-panel', 'Radar-N001-panel', 'Gears-handle'];
export default {
  src: '_dbg/jets/su27', acdir: 'SU-27SK', entry: 'Models/SU-27.xml', args: ['--noatlas', '^Su-27_Flanker', '--bigtex', '^Su-27_Flanker', '--separate', '^(R-73|R-27R)\\||\\|(object.001|SpeedbrakePushrod|EngineBlocks|HULL_Ariels.002)$'],
  drop: /^(?!(interior|NozzleL|R-73|R-27R|pilot)\|)|\|(HULL_Ariels\.002|SpeedbrakePushrod)$/,
  fixed: { 'sim/current-view/internal': 0 }, edit: ext,
  pit: {
    entry: 'Models/SU-27.xml', args: ['--separate', '^panel\\|'],
    drop: new RegExp(`^(?!(${KEEP.map((k) => k.replace(/[.]/g, '\\.')).join('|')})\\|)`),
    fixed: {}, eyes: [[0, 1.42, 5.42], [0, 1.34, 5.36], [0, 1.2, 5.3]], edit: pit, bake: ['--split', '0.11', '--fine', '0.03', '--max', '225000'], noBlock: /pilot|glass|tricky|^crew|mirror/i,
    title: 'Su-35S cockpit: tub, side consoles, seat, stick and throttles from the FlightGear Su-27SK by Yanes Bechir, the FGUK team, Sidi Liang and contributors; instrument panel modelled for T-Flight after photographs', license: 'GPL-2.0, https://github.com/yanes19/SU-27SK',
  },
  paint: /^Su-27_Flanker/, paintMax: 4096, texMax: 2048,
  title: 'Su-35S (outside model): changed from the FlightGear Su-27SK by Yanes Bechir, the FGUK team, Sidi Liang and contributors', license: 'GPL-2.0, https://github.com/yanes19/SU-27SK',
};
