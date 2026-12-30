// The office of the F/A-18C: the parts of the OpenHornet reference cockpit in real size (f18_oh.mjs) with the real lettering of its panels
// (hornet-vr-trainer), both CC BY-NC-SA 4.0; painted, made movable and completed (displays, lamps, dials, head-up display) here.
//   part numbers = "i" in _dbg/f18/oh/pit.json; panels = lettering plates (f18_kit.mjs legend); pictures of the heights: _dbg/f18/depth.py
import { Office, PARTS, origin, lever, cover, knob } from './f18_kit.mjs';
import { front } from './f18_front.mjs';
import { rest } from './f18_rest.mjs';
import { write } from './kit.mjs';

export const LIFT = [[0, 6], [8, 20], [23, 50], [43, 78], [80, 106], [130, 138], [255, 255]]; // matt paint: panels at about 4 per cent

// ---------------------------------------------------------------------------------------------------- what is what
const LEG = { 130: 'UFC', 134: 'HUD PANEL', 159: 'HDG-CRS', 178: 'IFEI', 187: 'HUD VIDEO', 243: 'JETT STATION', 230: 'RWR CONTROL', 252: 'LANDING GEAR', 445: 'DEFOG', 14: 'SPIN', 36: 'MASTER ARM', 193: 'DISP-EMC', 257: 'SELECT JETT', 330: 'LDG CHKLST', 331: 'AV COOL', 345: 'ECS LEGEND', 387: 'INTR LT', 411: 'SNSR', 446: 'KY58 FWD', 447: 'KY58 AFT', 501: '_ELEC', 529: 'FIRE TEST', 571: 'COMM', 639: 'FUEL PANEL', 675: 'FCS PANEL', 699: 'EXT LT', 760: 'OBOGS', 799: 'APU ENG', 820: 'ANT SEL', 849: 'MC HYD', 882: 'CIRCUIT BREAKER PLACARD', 914: 'OHA10A1' };
const B = [0, 1], T = [0, 1, 2], S = [-1, 0, 1];
// name, part, panel, way to the last position in the lettering picture [right, up], positions
const SWITCH = [
  ['crank', 816, 'APU ENG', [0, -1], S], ['apu', 817, 'APU ENG', [1, 0], B], ['probe', 648, 'FUEL PANEL', [0, 1], S], ['wtank', 654, 'FUEL PANEL', [0, 1], T], ['ctank', 660, 'FUEL PANEL', [0, 1], T], ['dump', 666, 'FUEL PANEL', [0, 1], B], ['gain', 694, 'FCS PANEL', [0, 1], B],
  ['ils', 628, 'COMM', [-1, 0], B], ['iffmaster', 630, 'COMM', [1, 0], B], ['mode4', 632, 'COMM', [1, 0], T], ['crypto', 634, 'COMM', [1, 0], T], ['relay', 636, 'COMM', [1, 0], T], ['gxmt', 638, 'COMM', [1, 0], T], ['obogs', 772, 'OBOGS', [-1, 0], B], ['hydisol', 865, 'MC HYD', [0, 1], B], ['mc', 863, 'MC HYD', [0, -1], T],
  ['antcomm', 845, 'ANT SEL', [0, -1], T], ['antiff', 843, 'ANT SEL', [0, -1], T], ['antspare', 847, 'ANT SEL', [0, -1], B], ['wingfold', 715, 'EXT LT', [1, 0], B], ['strobe', 714, 'EXT LT', [1, 0], T], ['firetest', 550, 'FIRE TEST', [0.35, 0.94], S],
  ['hookbypass', 295, 'SELECT JETT', [0, 1], B], ['landlight', 297, 'SELECT JETT', [0, -1], B], ['antiskid', 301, 'SELECT JETT', [0, -1], B], ['flap', 299, 'SELECT JETT', [0, 1], T], ['launchbar', 303, 'SELECT JETT', [0, 1], B], ['arm', 47, 'MASTER ARM', [1, 0], B], ['ircool', 33, 'SPIN', [-1, 0], T], ['spin', 35, 'SPIN', [-1, 0], B],
  ['reject', [112, 113], 'HUD PANEL', [0, 1], T], ['daynight', [114, 115], 'HUD PANEL', [0, 1], B], ['altsource', [116, 117], 'HUD PANEL', [0, 1], B], ['video', [118, 119], 'HUD PANEL', [0, -1], T], ['att', [120, 121], 'HUD PANEL', [0, 1], T], ['hdg', 157, 'HDG-CRS', [-1, 0], S], ['crs', 155, 'HDG-CRS', [-1, 0], S], ['record', 183, 'HUD VIDEO', [1, 0], B], ['recmode', 185, 'HUD VIDEO', [0, 1], T],
  ['dispenser', 213, 'DISP-EMC', [1, 0], T], ['auxrel', 216, 'DISP-EMC', [1, 0], B], ['pitot', 385, 'ECS LEGEND', [0, -1], B], ['antiice', 356, 'ECS LEGEND', [0, -1], S], ['cabinpress', 371, 'ECS LEGEND', [0, 1], T], ['ecsmode', 369, 'ECS LEGEND', [0, 1], T], ['wshield', 444, 'DEFOG', [1, 0], S], ['lgen', 527, '_ELEC', [0, 1], B], ['rgen', 521, '_ELEC', [0, 1], B], ['batt', 514, '_ELEC', [0, 1], S],
  ['flir', 434, 'SNSR', [0, 1], T], ['ltd', 439, 'SNSR', [0, 1], B], ['nflr', 432, 'SNSR', [0, 1], B], ['nitemode', [393, 394], 'INTR LT', [0, 1], T], ['lighttest', [395, 396], 'INTR LT', [0, 1], B], ['avcool', 338, 'AV COOL', [-1, 0], B],
];
const COVER = [['gain', 687, 686, 'FCS PANEL', 'red'], ['antspare', 834, 833, 'ANT SEL', 'red'], ['spin', 19, 18, 'SPIN', 'yellow']];
const KNOB = [
  ['rudtrim', [695, 696], 'FCS PANEL', {}], ['ilschan1', 579, 'COMM', {}], ['ilschan2', 580, 'COMM', {}], ['oxyflow', 783, 'OBOGS', {}], ['formation', [717, 718], 'EXT LT', {}], ['position', [719, 720], 'EXT LT', {}], ['hudbrt', 100, 'HUD PANEL', {}], ['hudbal', 102, 'HUD PANEL', {}], ['ifeibrt', 186, 'HUD VIDEO', { mark: false }], ['ecm', 203, 'DISP-EMC', { steps: true, ang: [-54, -19, 17, 52, 90] }],
  ['bleed', [377, 379], 'ECS LEGEND', { steps: true, ang: [-90, 0, 90, 180] }], ['cabtemp', 381, 'ECS LEGEND', {}], ['suittemp', 382, 'ECS LEGEND', {}], ['temp3', 383, 'ECS LEGEND', {}], ['radar', 419, 'SNSR', { steps: true, ang: [-60, -20, 20, 60] }], ['ins', 421, 'SNSR', { steps: true, ang: [-105, -75, -45, -15, 15, 45, 75, 105] }], ['flood', 401, 'INTR LT', {}], ['warnlt', 403, 'INTR LT', {}], ['chartlt', 405, 'INTR LT', {}], ['consoles', 407, 'INTR LT', {}], ['instlt', [409, 410], 'INTR LT', {}],
  ['kymode', 493, 'KY58 FWD', {}], ['kyvol', 495, 'KY58 FWD', {}], ['kyfill', 497, 'KY58 FWD', {}], ['kypower', 499, 'KY58 FWD', {}], ['hmd', [16, 17], 'SPIN', {}],
];

export function office() {
  const K = new Office(), F = (k) => { const f = K.legends[k] || K.legend(k); origin(f); return f; };
  for (const k of Object.values(LEG)) F(k);
  for (const [n, id, k, d, p, o] of SWITCH) lever(K, n, id, F(k), d, p, o);
  for (const [n, id, b, k, c] of COVER) cover(K, n, id, b, F(k), c);
  for (const [n, id, k, o] of KNOB) knob(K, n, id, F(k), o);
  front(K); rest(K);
  for (const [i, k] of Object.entries(LEG)) K.fix(+i, F(k));
  for (const p of PARTS) {
    if (K.used.has(p.i)) continue; const n = p.name, a = p.asm;
    K.fix(p, /Phillips|Socket Head|Hex Head|^9\d+A|DZUS|Rivet|MS20426/.test(n) ? 'screw' : /BasePlate/.test(n) ? 'dark' : /cover|Guard/.test(n) ? 'red' : /Toggle|MS24524|MS250|MS35333|MS21382/.test(n) ? 'steel' : a === 'COMPOUND' ? 'gull' : 'panel');
  }
  return K;
}
export async function pit(doc, { sharp } = {}) { const K = office(); await write(doc, K, sharp, { name: 'f18_pit', inst: 'f18', lift: LIFT, bg: '#2a2d2f', lit: ['white'] }); return K; }
