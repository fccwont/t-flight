// F-117A Nighthawk: cockpit only (the outside model is assets/models/f117.glb). There is no open cockpit of this aircraft to start from:
// panels, consoles, tub and canopy frame are modelled in millimetres after the drawings of the flight manual TO 1F-117A-1A and
// photographs (f117_front.mjs, f117_wings.mjs, f117_side.mjs, f117_tub.mjs); seat, throttle and stick grip are borrowed real parts.
//   node tools/gltf/jets/f117_src.mjs && node tools/gltf/pack_jetpit.mjs f117 [--rays 128]     (f117_src: empty source, light blockers)
import { pit } from './f117_pit.mjs';
export default {
  src: '', acdir: '', entry: '', license: '',
  pit: {
    entry: '', fixed: {}, eyes: [[0, 1.1, -4.72], [0, 1.02, -4.9], [0, 0.95, -4.8]], bake: ['--split', '0.13', '--fine', '0.045', '--max', '200000'], noBlock: /glass/i, sharpTex: /^f117_(front|side)$/, edit: pit,
    title: 'F-117A cockpit: panels, consoles, tub and canopy frame modelled for T-Flight after the drawings of the flight manual TO 1F-117A-1A and photographs. ACES II seat, throttle and stick grip: F-22A Raptor of Grinnelli Designs (https://github.com/grinnellidesigns/f-22a, GPL-3.0-or-later)', license: 'GPL-3.0-or-later',
  },
};
