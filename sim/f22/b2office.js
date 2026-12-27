// B-2A crew station: panels, pedestal and cabin after the published photographs (docs/B2_COCKPIT.md), put together from real parts
// (tools/gltf/jets/b2*.mjs: ACES II seats of the Grinnelli F-22A, throttles of the C-17 by Delta Simulations, console panels, stick
// masts and pedals of the FlightGear F-15, grips of the FlightGear F-16) on the common base jetpit.js. Display pages: b2mfd.js.
// The model frame is the body frame of the flight model. Old cockpit: b2cockpit.js (?pit=old).
import * as THREE from 'three';
import { JetCockpit } from './jetpit.js';
import { B2Mfd } from './b2mfd.js';
import { PIT as F15 } from './f15cockpit.js';

const on = (v) => (v ? 1 : 0), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), AF = ['KAPALI', 'AÇIK'], PCT = (v) => `%${Math.round(v * 100)}`, num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
export const PAGES = ['EICAS', 'PFD', 'FCS', 'HSD', 'FUEL', 'WPN', 'SYS'], SEL = [...PAGES, 'RNG+', 'RNG-'];
const LIST = { pO: ['FCS', 'SYS', 'FUEL', 'WPN'], pC: ['PFD', 'HSD'], pI: ['EICAS', 'ENG', 'FUEL', 'SYS'], pH: ['HSD', 'WPN', 'FUEL', 'EICAS'], mI: ['ENG', 'EICAS', 'SYS', 'FUEL'], mC: ['PFD', 'HSD'], mO: ['WPN', 'FCS', 'SYS', 'FUEL'], mH: ['HSD', 'WPN', 'FUEL', 'EICAS'] };
const NAME = { pO: 'Sol dış ekran', pC: 'Sol orta ekran', pI: 'Sol iç ekran', pH: 'Sol alt ekran', mI: 'Sağ iç ekran', mC: 'Sağ orta ekran', mO: 'Sağ dış ekran', mH: 'Sağ alt ekran' };
const WHAT = { EICAS: 'motorlar ve uyarılar', ENG: 'motor çubukları', PFD: 'uçuş verileri', FCS: 'kumanda yüzeyleri', HSD: 'harita', FUEL: 'yakıt', WPN: 'silahlar', SYS: 'hidrolik ve elektrik', MORE: 'sonraki sayfa' };
const EVERY = { PFD: 1 / 20, HSD: 1 / 8, FCS: 1 / 10, EICAS: 1 / 6, ENG: 1 / 6, FUEL: 1 / 2, WPN: 1 / 5, SYS: 1 / 3 };
const DEP = ['ALT', 'HDG', 'SPD', 'A/P', 'A/T', 'LVL', 'MENU', 'A', 'B', 'C', 'D', '1', '2', '3', 'E', 'F', 'G', 'H', '4', '5', '6', 'I', 'J', 'K', 'L', '7', '8', '9', 'M', 'N', 'O', 'P', '.', '0', '-', 'Q', 'R', 'S', 'T', 'BK', 'CLR', 'ENT', 'U', 'V', 'W', 'X', 'NAV', 'COM', 'WPN', 'Y', 'Z', '/', 'SP', '<', '>', 'TST'];
const COM = ['COM1', 'COM2', 'SAT', 'HF', 'L16', 'A', 'B', 'C', '1', '2', 'D', 'E', 'F', '3', '4', 'G', 'H', 'J', '5', '6', 'K', 'L', 'M', '7', '8', 'N', 'P', 'R', '9', '0', 'S', 'T', 'U', '.', 'CLR', 'PG-', 'PG+', 'TST', 'KEY', 'ENT'];
const AUD = ['COM 1', 'COM 2', 'SATCOM', 'HF', 'Dahili konuşma (ICS)', 'Link 16', 'Have Quick', 'Guard', 'Tehdit uyarı sistemi (DMS)', 'EMCON (yayın sessizliği)', 'Isı fişeği at', 'Uyarıyı onayla'], ICS = ['ICS', 'COM 1', 'COM 2', 'HF', 'SATCOM', 'Link 16'];

// ------------------------------------------------------------------------------------------------ lamps
const eng = (c) => c.d?.eng || {}, st = (c, i) => eng(c).e?.[i]?.state || 'off', up = (c, i) => st(c, i) === 'run' && c.n2[i] > 55, W = (c, re) => (c.warn || []).some((x) => re.test(x)), any = (c, f) => [0, 1, 2, 3].some((i) => f(c, i)), blink = (c) => (c.t * 2.5) % 1 < 0.6;
const fire = (c) => c.burn || W(c, /FIRE/);
const CAUT = {
  gen1: (c) => !up(c, 0) || !c.store['b2/sw/gen1'], gen2: (c) => !up(c, 1) || !c.store['b2/sw/gen2'], gen3: (c) => !up(c, 2) || !c.store['b2/sw/gen3'], gen4: (c) => !up(c, 3) || !c.store['b2/sw/gen4'], batt: (c) => !!c.ctl.battery && !any(c, up) && c.ctl.apu !== 'on',
  hyd1: (c) => c.n2[0] < 45 || !c.store['b2/sw/hp1'], hyd2: (c) => c.n2[1] < 45 || !c.store['b2/sw/hp2'], hyd3: (c) => c.n2[2] < 45 || !c.store['b2/sw/hp3'], hyd4: (c) => c.n2[3] < 45 || !c.store['b2/sw/hp4'], fcs: (c) => W(c, /FCS|FLCS|FLT/), adc: (c) => !c.store['b2/sw/pit'] && c.alt > 8000, fuellow: (c) => c.fuel < 6600, bingo: (c) => c.fuel < 13200,
  oil: (c) => any(c, (q, i) => up(q, i) && q.oil[i] < 20), bleed: (c) => !c.store['b2/sw/bl1'] || !c.store['b2/sw/bl2'], bayo: (c) => num(c.d?.bayPos) > 0.05, apd: (c) => c.t - (c.apOff ?? -99) < 8, cabalt: (c) => c.store['b2/sw/ram'] && c.alt > 14000, oxy: (c) => !c.store['fdm/jsbsim/systems/ecs/liquid-oxygen-activated'] && c.alt > 10000,
};
const RED = { fire1: fire, fire2: fire, fire3: fire, fire4: fire, gear: (c) => c.gear > 0.01 && c.gear < 0.99, stall: (c) => W(c, /AOA|STALL/), pullup: (c) => W(c, /PULL UP|TERRAIN/) };
const LAMP = {
  ...CAUT, ...RED, stall: (c) => RED.stall(c) && blink(c), pullup: (c) => RED.pullup(c) && blink(c), b_stall: (c) => RED.stall(c) && blink(c), apuon: (c) => c.ctl.apu && c.ctl.apu !== 'off' && (c.ctl.apu === 'on' || blink(c)), aice: (c) => c.ice > 0, parkb: (c) => !!c.ctl.parking, dragr: (c) => c.sb > 0.1,
  warnP: (c) => c.red && blink(c), warnM: (c) => c.red && blink(c), cautP: (c) => c.master, cautM: (c) => c.master, b_mc: (c) => c.master, b_ap: (c) => LAMP.apd(c) && blink(c), b_cfg: (c) => c.wow && c.throttle > 0.7 && (c.sb > 0.1 || !!c.ctl.parking || num(c.d?.bayPos) > 0.05),
  ap: (c) => !!c.ctl.ap?.on, at: (c) => !!c.ctl.ap?.at, gearN: (c) => c.gear > 0.99, gearL: (c) => c.gear > 0.99, gearR: (c) => c.gear > 0.99, gearred: (c) => c.gear > 0.01 && c.gear < 0.99, armed: (c) => c.store['b2/sw/marm'], bayopn: (c) => num(c.d?.bayPos) > 0.05, bayuns: (c) => num(c.d?.bayPos) < 0.02, rel: (c) => c.store['b2/sw/marm'] && num(c.d?.bayPos) > 0.85 && num(c.d?.b2?.bombs) > 0, dragopn: (c) => c.sb > 0.1, park: (c) => !!c.ctl.parking, antiskid: (c) => !c.store['b2/sw/antis'],
  apurdy: (c) => c.ctl.apu === 'on', batlt: (c) => !!c.ctl.battery, ...Object.fromEntries([1, 2, 3, 4].map((i) => [`ign${i}`, (c) => st(c, i - 1) === 'light' || st(c, i - 1) === 'crank'])), extpwr: (c) => c.wow && c.store['b2/ext'] , gndair: (c) => c.wow && c.store['b2/air'], call: (c) => c.t - (c.callT ?? -9) < 3 && blink(c), icing: (c) => c.ice > 0, ductov: () => 0, nvis: (c) => c.store['b2/emer'], dome: (c) => c.store['b2/sw/dome'], flood: (c) => c.store['b2/n/flood'] > 0.02,
  com1: (c) => c.aud === 0, com2: (c) => c.aud === 1, l16: (c) => c.store['b2/l16'], emcon: (c) => c.store['b2/emcon'], ...Object.fromEntries(ICS.map((_, i) => [`ic${i}`, (c) => (c.ics ?? 0) === i])),
  ...Object.fromEntries(['fp1', 'fp2', 'fp3', 'fp4', 'xfl', 'xfr', 'cgf', 'cga'].map((n) => [n, (c) => c.store[`b2/sw/${n}`]])),
};
for (const s of ['bl', 'br']) Object.assign(LAMP, { [s + '_pull']: (c) => (RED.pullup(c) || RED.stall(c)) && blink(c), [s + '_gear']: RED.gear, [s + '_fuel']: (c) => CAUT.fuellow(c) || CAUT.bingo(c), [s + '_hyd']: (c) => ['hyd1', 'hyd2', 'hyd3', 'hyd4'].some((k) => CAUT[k](c)), [s + '_elec']: (c) => ['gen1', 'gen2', 'gen3', 'gen4'].some((k) => CAUT[k](c)), [s + '_bay']: CAUT.bayo });
const TEST = /^(ap|at|gear[NLR]|ic\d|dome|flood)$/, lamp = (c, k) => (c.power ? on((c.t - (c.lampTest ?? -9) < 3 && !TEST.test(k)) || LAMP[k]?.(c)) : k === 'flood' || k === 'dome' ? 0 : 0);

// drum of the altimeter: rolls over the last tenth of the next lower digit
const roll = (v, u) => { const q = Math.max(0, v) / u, f = Math.floor(q), r = q - f; return (f % 10) + (r > 0.9 ? (r - 0.9) * 10 : 0); };

const SAY = { btlL: 'Yangın söndürme 1-2: yangın yok, şişe kapalı', btlR: 'Yangın söndürme 3-4: yangın yok, şişe kapalı', call: 'Mürettebat çağrısı' };
function depKey(C, k) {
  const d = C.dep; if (/^\d$/.test(k)) { if (d.buf.length < 5) d.buf += k; } else if (k === 'CLR') d.buf = ''; else if (k === 'BK') d.buf = d.buf.slice(0, -1); else if (['ALT', 'HDG', 'SPD'].includes(k)) { if (d.buf) C.ctl.apSet?.(k.toLowerCase(), +d.buf); d.buf = ''; d.page = k; }
  else if (k === 'ENT') { if (d.buf) C.ctl.apSet?.((['HDG', 'SPD'].includes(d.page) ? d.page : 'ALT').toLowerCase(), +d.buf); d.buf = ''; } else if (k === 'A/P' || k === 'LVL') C.ctl.ap?.(); else if (k === 'A/T') C.ctl.apAT?.(); else if (['NAV', 'COM', 'WPN', 'MENU'].includes(k)) d.page = k; else if (k === 'TST') C.c.lampTest = C.c.t; C.stir('dep');
}
const ack = (C) => { C.c.ack = C.c.sig; C.c.ackR = C.c.sigR; };
function pageKey(C, id, side, i) { const act = C.mfd.key(C.ui[id], side, i); if (act?.startsWith('page:')) C.ui[id] = act.slice(5); else if (act === 'more') { const L = LIST[id]; C.ui[id] = L[(L.indexOf(C.ui[id]) + 1) % L.length]; } C.stir(); }
function press(C, k) {
  let m; if ((m = /^([pm][OCIH])_([lrbt])(\d)$/.exec(k))) { pageKey(C, m[1], m[2].toUpperCase(), m[3] - 1); return; }
  if ((m = /^([pm])sel_(\d)$/.exec(k))) { const p = SEL[m[2]]; if (p === 'RNG+' || p === 'RNG-') C.mfd.key('HSD', 'L', p === 'RNG+' ? 1 : 3); else C.ui[m[1] + 'H'] = p; C.stir(); return; }
  if ((m = /^dep_(\d+)$/.exec(k))) { depKey(C, DEP[m[1]]); return; } if ((m = /^dep_L(\d)$/.exec(k))) { depKey(C, ['ALT', 'HDG', 'SPD', 'MENU'][m[1] - 1]); return; }
  if ((m = /^com_(\d+)$/.exec(k))) { const t = COM[m[1]], q = C.com; if (/^\d$/.test(t) || t === '.') q.buf = (q.buf + t).slice(-7); else if (t === 'CLR') q.buf = ''; else if (t === 'ENT') { const f = +q.buf; if (f >= 30 && f < 400) q.f[q.sel] = f.toFixed(3); q.buf = ''; } else if (/COM1|COM2|SAT|HF|L16/.test(t)) q.sel = { COM1: 0, COM2: 1, HF: 2, SAT: 3, L16: 4 }[t]; else if (/^PG/.test(t)) q.page = q.page ? 0 : 1; C.stir('com'); return; }
  if ((m = /^au_(\d+)$/.exec(k))) { const i = +m[1]; if (i < 5 || i === 7) { C.c.aud = i; C.ctl.say?.(`Ses paneli: ${AUD[i]}`); } else if (i === 5) C.fg.s['b2/l16'] = on(!C.fg.s['b2/l16']); else if (i === 9) { C.fg.s['b2/emcon'] = on(!C.fg.s['b2/emcon']); C.ctl.say?.(`EMCON ${C.fg.s['b2/emcon'] ? 'açık: radar ve telsiz sessiz' : 'kapalı'}`); } else if (i === 10) C.ctl.flares?.(); else if (i === 11) ack(C); return; }
  if ((m = /^ic(\d)$/.exec(k))) { C.c.ics = +m[1]; return; }
  switch (k) {
    case 'warnP': case 'warnM': case 'cautP': case 'cautM': case 'silence': ack(C); break; case 'lamptest': case 'firetest': case 'engtest': C.c.lampTest = C.c.t; break; case 'ap': C.ctl.ap?.(); break; case 'at': C.ctl.apAT?.(); break; case 'rel': C.ctl.release?.(); break; case 'park': C.ctl.parking?.(); break;
    case 'extpwr': C.fg.s['b2/ext'] = on(!C.fg.s['b2/ext']); break; case 'gndair': C.fg.s['b2/air'] = on(!C.fg.s['b2/air']); break; case 'call': C.c.callT = C.c.t; break; case 'domek': C.set('b2/sw/dome', C.value('b2/sw/dome') ? 0 : 1); break; case 'nvis': C.fg.s['b2/emer'] = on(!C.fg.s['b2/emer']); break;
  }
  if (SAY[k]) C.ctl.say?.(SAY[k]);
}

const flip = (f) => (C) => { C.ctl[f]?.(); return false; }, turn = (f, k) => (C, v, d) => { C.ctl[f]?.(Math.sign(d) * k); return d > 0 && v >= 1 ? -1 : d < 0 && v <= -1 ? 0.98 : v; }, engSw = (i) => ({ [`b2/sw/eng${i + 1}`]: (C) => { C.ctl.engineSw?.(i); return false; } });
// white, cream and red lettering of the own panels is lit from behind (dark print on light plates stays dark)
// (read from the picture itself and a little sharper, so that thin strokes keep their light from afar; the main panel is dark all
// over: lower limits there, without the frame of the caution lights and the name plates of the seats)
const LIT = (front) => `#include <emissivemap_fragment>
#ifdef USE_MAP
  { vec3 q = texture2D(map, vMapUv, -1.2).rgb; float mx = max(q.r, max(q.g, q.b)), mn = min(q.r, min(q.g, q.b)), red = step(q.b * 1.35, q.r) * step(${front ? '0.2' : '0.34'}, q.r) * step(${front ? '0.06' : '0.14'}, q.g);
    float own = ${front ? '(1.0 - step(0.118, vMapUv.x) * step(vMapUv.x, 0.445) * step(vMapUv.y, 0.265)) * (1.0 - step(0.27, vMapUv.x) * step(vMapUv.x, 0.508) * step(0.735, vMapUv.y))' : '1.0'};
    float w = max(smoothstep(${front ? '0.24, 0.55' : '0.5, 0.78'}, mn), red * smoothstep(${front ? '0.22, 0.5' : '0.3, 0.6'}, mx)) * step(vMapUv.y, 0.915) * own; totalEmissiveRadiance += uFgGlow * q * w * 1.3; }
#endif`;
const scr = (id) => ({ obj: new RegExp(`\\|scr_${id}$`), px: [768, 768], hz: 20, rough: 0.14, env: 0.42, day: 1.25, night: 0.5, draw: (x, w, h, c, C) => C.mfd.draw(x, x.canvas.width, x.canvas.height, C.ui[id], c.d) });
const sub = (page) => (x, w, h, c, C) => C.mfd.draw(x, x.canvas.width, x.canvas.height, page, c.d);

export const PIT = {
  id: 'b2', cg: [0, 0, 0], url: ['assets/models/b2_pit.glb', 'assets/models/b2_levers.glb'], reach: 2.45,
  live: {
    ...F15.live, 'b2/i/ias': (c) => c.ias, 'b2/i/spitch': (c) => c.pitch, 'b2/i/sroll': (c) => c.roll, 'b2/i/alt': (c) => ((c.altB % 1000) + 1000) % 1000, 'b2/d/alt0': (c) => roll(c.altB, 10000), 'b2/d/alt1': (c) => roll(c.altB, 1000), 'b2/d/alt2': (c) => (Math.max(0, c.altB) / 100) % 10, 'b2/i/hour': (c) => (c.clock / 3600) % 12, 'b2/i/min': (c) => (c.clock / 60) % 60, 'b2/i/sec': (c) => c.clock % 60, 'b2/i/aoa': (c) => clamp(c.alpha, -5, 15), 'b2/i/ra': (c) => clamp(c.agl / 1000, 0, 5), 'b2/i/g': (c) => clamp(c.nz, -1, 3), 'b2/i/park': (c) => c.parkS || 0,
    'b2/stick/pitch': (c) => c.stick.pitch, 'b2/stick/roll': (c) => c.stick.roll, 'b2/stick/yaw': (c) => c.stick.yaw, ...Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`b2/thr/${i}`, (c) => c.lev[i - 1]], [`b2/sw/eng${i}`, (c) => on((c.ctl.engStates?.[i - 1] ?? 'run') !== 'off')]])),
    'b2/sw/batt': (c) => on(c.ctl.battery), 'b2/sw/apu': (c) => on(c.ctl.apu && c.ctl.apu !== 'off'), 'b2/sw/bay': (c) => on(c.ctl.bay), 'b2/sw/drag': (c) => on(c.ctl.sbHandle), 'b2/sw/dragb': (c) => on(c.ctl.sbHandle), 'b2/sw/gear': (c) => on(c.gearHandle), 'b2/i/gear': (c) => c.gearS ?? 1, 'b2/sw/nav': (c) => on(c.ctl.lights), 'b2/sw/ldg': (c) => on(c.ctl.landLight), 'b2/sw/park': (c) => on(c.ctl.parking), 'sim/multiplay/generic/int[6]': (c) => on(c.ctl.landLight), 'sim/multiplay/generic/int[3]': (c) => on(c.ctl.lights),
  }, liveRe: [[/^b2\/lamp\/(.+)$/, (c, m) => lamp(c, m[1])]],
  defaults: { ...F15.defaults, 'b2/sw/marm': 1, 'b2/g/marm': 1, 'b2/n/store': 1, ...Object.fromEntries(['fp1', 'fp2', 'fp3', 'fp4', 'gen1', 'gen2', 'gen3', 'gen4', 'hp1', 'hp2', 'hp3', 'hp4', 'bl1', 'bl2', 'pit', 'antis', 'eec', 'acoll'].map((n) => [`b2/sw/${n}`, 1])), 'b2/n/flood': 0.6, 'b2/n/panel': 0.7, 'b2/n/console': 0.7, 'b2/n/caplt': 0.8, 'b2/n/store2': 0.6, 'b2/n/pdisp': 0.8, 'b2/n/mdisp': 0.8, 'b2/n/temp': 0.5, 'b2/n/flow': 0.6, 'b2/n/fog': 0.3, 'b2/n/suit': 0.4, 'b2/n/friction': 0.5, 'b2/n/tires': 1, 'b2/l16': 1, ...Object.fromEntries(Object.keys(LIST).flatMap((k) => [[`b2/n/${k}_brt`, 0.8], [`b2/n/${k}_con`, 0.6]])) },
  light: { gain: 5.9, soft: 0.5, sun: 0.4, floor: 0.07 }, surfaces: [[/aces2|quilt/, 'cloth'], [/b2_front|b2_ped/, 'plastic', { bump: 0.08, rough: 0.6 }], [/b2_consoles/, 'plastic', { bump: 0.12, rough: 0.62 }], [/b2_metal|b2_dark/, 'plastic', { bump: 0.16 }]],
  glow: { hex: 0xfff3dc, day: 0.24, night: 0.95 }, dimmer: (C) => 0.05 + 0.95 * (C.fg.s['b2/n/panel'] ?? 0.7),
  // flood lights under the brow (both crew members, middle), over the consoles, dome lights
  lamps: [...[[-0.55, 0.77, -6.24, 0.02], [0.55, 0.77, -6.24, -0.02], [0, 0.765, -6.27, 0]].map(([x, y, z, k]) => ({ p: [x, y, z], range: 0.62, hex: 0xeaf4ff, dir: [k, -0.93, 0.1], cone: 0.02, day: 0.11, night: 0.07, level: (C) => C.fg.s['b2/n/flood'] ?? 0.6 })), ...[-1, 1].map((s) => ({ p: [s * 1.13, 0.75, -5.88], range: 0.95, hex: 0xbfeaf0, dir: [-s * 0.25, -0.95, 0.12], cone: 0.12, day: 0.05, night: 0.085, level: (C) => C.fg.s['b2/n/console'] ?? 0.7 })), ...[-1, 1].map((s) => ({ p: [s * 0.1, 1.47, -5.98], range: 1.7, hex: 0xfff0d8, dir: [s * 0.2, -1, -0.1], cone: 0.3, day: 0.03, night: 0.12, level: (C) => C.fg.s['b2/sw/dome'] || 0 }))],
  screens: {
    ...Object.fromEntries(Object.keys(LIST).map((k) => [k, scr(k)])), eng: { obj: /\|scr_eng$/, px: [752, 232], hz: 4, rough: 0.2, env: 0.3, day: 1.4, night: 0.55, draw: sub('ENG7') }, pos: { obj: /\|scr_pos$/, px: [216, 472], hz: 6, rough: 0.2, env: 0.3, day: 1.3, night: 0.55, draw: sub('POS') },
    dep: { obj: /\|scr_dep$/, px: [564, 288], hz: 4, rough: 0.2, env: 0.3, day: 1.2, night: 0.55, draw: (x, w, h, c, C) => { if (c.d?.b2) { c.d.b2.depBuf = C.dep.buf; c.d.b2.depPage = C.dep.page; } C.mfd.draw(x, x.canvas.width, x.canvas.height, 'DEP', c.d); } }, com: { obj: /\|scr_com$/, px: [588, 444], hz: 2, rough: 0.2, env: 0.3, day: 1.2, night: 0.55, draw: (x, w, h, c, C) => { if (c.d) c.d.com = C.com; C.mfd.draw(x, x.canvas.width, x.canvas.height, 'COMM', c.d); } },
  },
  // (glowFrom differs per picture on purpose: it is part of the shader's cache key, jetpit.js gives all materials the same one)
  paint(m) {
    if (m.side === THREE.DoubleSide) m.shadowSide = THREE.BackSide; m.userData.glowFrom = /b2_front/.test(m.name) ? 0.43 : /b2_ped/.test(m.name) ? 0.44 : 0.42; m.userData.glowTo = 0.72; if (/b2_(metal|dark|quilt|levers|grip)|aces2/.test(m.name)) { m.userData.glowFrom = 3; m.userData.glowTo = 4; }
    if (/b2_(front|ped)/.test(m.name) && !m.userData.led) { m.userData.led = 1; const front = /front/.test(m.name); m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', LIT(front)); }; } return m;
  },
  hooks: {
    'b2/sw/marm': (C, v) => { C.state.masterArm = !!v; C.ctl.masterArm?.(!!v); return v; }, 'b2/g/marm': (C, v) => { if (!v && C.fg.s['b2/sw/marm']) C.set('b2/sw/marm', 0); return v; }, 'b2/sw/bay': flip('bay'), 'b2/sw/drag': flip('speedbrake'), 'b2/sw/dragb': flip('speedbrake'), 'b2/sw/gear': flip('gear'), 'b2/sw/batt': flip('battery'), 'b2/sw/apu': flip('apu'), 'b2/sw/nav': flip('lights'), 'b2/sw/ldg': flip('landLight'), 'b2/sw/park': flip('parking'), 'sim/multiplay/generic/int[3]': flip('lights'), ...engSw(0), ...engSw(1), ...engSw(2), ...engSw(3),
    'b2/sw/jett': (C, v) => { if (v && C.c.ctl.bay) C.ctl.bay?.(); if (v) setTimeout(() => (C.fg.s['b2/sw/jett'] = 0), 500); return v; }, 'b2/sw/sync': (C, v) => { if (v) { C.ctl.syncLevers?.(); setTimeout(() => (C.fg.s['b2/sw/sync'] = 0), 500); } return v; }, 'b2/sw/hatch': (C, v) => { if (v) { C.ctl.say?.('Kapak fırlatma: emniyet pimi takılı'); setTimeout(() => (C.fg.s['b2/sw/hatch'] = 0), 500); } return v; },
    'b2/n/alt': turn('apAlt', 100), 'b2/n/hdg': turn('apHdg', 1), 'b2/n/spd': turn('apSpd', 1), 'b2/n/store': (C, v) => { C.ctl.weaponSel?.(); return v; }, 'b2/n/panel': (C, v) => { C.ctl.panelLights?.(v); return v; }, 'b2/n/trimp': (C, v, d) => { C.ctl.trim?.(d); return v; }, 'b2/n/baro': (C, v) => { C.c.baro = v; return v; },
  },
  nasal(s, C, dir) { if (/int\[6\]/.test(s)) C.ctl.landLight?.(); else F15.nasal(s, C, dir); },
  changed(C, p, v) { const m = /^b2\/k\/(.+)$/.exec(p); if (!m || !v) return; setTimeout(() => (C.fg.s[p] = 0), 170); press(C, m[1]); },
  tick(C, dt) {
    if (C.c.d) C.c.d.agl = C.c.agl; const c = C.c, k = 1 - Math.exp(-dt * 9), lv = c.d?.b2?.lever || c.ctl.levers; c.altB = c.alt + (c.baro || 0) * 1000 * 0.92; for (let i = 0; i < 4; i++) c.lev[i] += (clamp(num(lv?.[i], c.throttle), 0, 1) - c.lev[i]) * k; c.parkS = (c.parkS || 0) + (on(c.ctl.parking) - (c.parkS || 0)) * k * 0.6; c.gearS = (c.gearS ?? 1) + (on(c.gearHandle) - (c.gearS ?? 1)) * k; c.burn = C.fm.damage?.engine === 'fire'; c.ice = c.store['b2/n/fog'] > 0.9 ? 1 : 0;
    if (c.apWas && !c.ctl.ap?.on) c.apOff = c.t; if (c.ctl.ap?.on) c.apOff = -99; c.apWas = !!c.ctl.ap?.on; const L = c.power ? Object.keys(CAUT).filter((n) => CAUT[n](c)) : [], R = c.power ? Object.keys(RED).filter((n) => RED[n](c)) : []; c.sig = L.join(); c.sigR = R.join(); if (c.sig !== c.old && L.some((n) => !(c.old || '').split(',').includes(n))) c.ack = null; if (c.sigR !== c.oldR && R.some((n) => !(c.oldR || '').split(',').includes(n))) c.ackR = null; c.old = c.sig; c.oldR = c.sigR; c.master = L.length > 0 && c.ack !== c.sig && c.ack === null; c.red = R.length > 0 && c.ackR === null;
    for (const j of C.jobs) { const id = j.name; if (!LIST[id]) continue; j.every = EVERY[C.ui[id]] || 0.2; const b = (C.fg.s[`b2/n/${id}_brt`] ?? 0.8) * (C.fg.s[`b2/n/${id[0]}disp`] ?? 0.8) / 0.64; if (j.b !== b) { j.b = b; j.s.day = 1.25 * b; j.s.night = 0.5 * b; } }
  },
  setup(C) {
    const zone = (o, k) => { const box = o.box.clone(); return { key: o.key, obj: o.obj, part: o.part, box, size: box.getSize(new THREE.Vector3()), mid: box.getCenter(new THREE.Vector3()), cmds: [], ...k }; };
    for (const o of C.rig.find(/\|lever_(pilot|mc)_\d$/)) { const i = +/(\d)$/.exec(o.obj)[1] - 1; const z = zone(o, { kind: 'drag', drag: (dx, dy, Q) => { const d = (-dy + dx * 0.3) / 260; Q.ctl.throttleEng ? Q.ctl.throttleEng(i, d) : Q.ctl.throttle?.(d); }, label: (Q) => `Gaz kolu ${i + 1}: %${Math.round(Q.c.lev[i] * 100)} (sürükle: dördü birden, Shift: yalnız ${i + 1}. motor)` }); { const b = z.box, z0 = b.min.z; b.min.y = b.max.y - 0.052; b.min.z = z0 + 0.082; b.max.z = z0 + 0.136; } /* (the grip only, what lies behind stays free) */ z.size = z.box.getSize(new THREE.Vector3()); z.mid = z.box.getCenter(new THREE.Vector3()); C.zones.push(z); }
    for (const id of Object.keys(LIST)) { const j = C.screens[id]; if (!j) continue; j.face.g.computeBoundingBox(); const box = j.face.g.boundingBox.clone(), q = box.getSize(new THREE.Vector3()); box.expandByVector(q.set(-q.x * 0.06, -q.y * 0.04, Math.max(0.002, q.z) * -0.36)); /* (wing displays stand at an angle: keep off the keys beside them) */ C.zones.push({ key: 'glass_' + id, obj: id, part: null, box, size: box.getSize(new THREE.Vector3()), mid: box.getCenter(new THREE.Vector3()), cmds: [], kind: 'press', act: (Q) => pageKey(Q, id, 'B', 4), label: (Q) => `${NAME[id]}: ${Q.ui[id]} (${WHAT[Q.ui[id]] || ''}), tıkla: sonraki sayfa` }); }
  },
  labels: {
    ...F15.labels, 'b2/sw/marm': ['MASTER ARM', ['SAFE', 'ARM']], 'b2/g/marm': ['MASTER ARM kapağı', AF], 'b2/sw/bay': ['Bomba kapakları (BAY DOORS)', AF], 'b2/g/jett': ['Acil kapak kapatma: koruma', AF], 'b2/sw/jett': ['Kapakları acil kapat'], 'b2/n/store': ['Mühimmat seçimi (Tab), yüklü olan GB-500', ['AĞIR', 'STANDART', 'KÜÇÜK']], 'b2/k/rel': ['Bırak (J)'], 'b2/sw/gear': ['İniş takımı kolu (G)', ['YUKARI', 'AŞAĞI']], 'b2/k/ap': ['Otopilot (A/P)'], 'b2/k/at': ['Otomatik gaz (A/T)'], 'b2/n/alt': ['Otopilot irtifası (ALT)'], 'b2/n/hdg': ['Otopilot başı (HDG)'], 'b2/n/spd': ['Otomatik gaz hızı (SPD)'], 'b2/sw/nav': ['Seyir ışıkları (NAV)', AF], 'b2/sw/acoll': ['Çarpışma önleme ışığı', AF], 'b2/sw/ldg': ['İniş farı', AF], 'b2/sw/drag': ['Drag rudder (hava freni)', ['OTO', 'AÇIK']], 'b2/sw/dragb': ['Drag rudder, iki yan (hava freni)', ['OTO', 'AÇIK']], 'b2/sw/dragl': ['Sol drag rudder denemesi', ['OTO', 'AÇIK']], 'b2/sw/dragrr': ['Sağ drag rudder denemesi', ['OTO', 'AÇIK']],
    'b2/k/lamptest': ['Lamba testi'], 'b2/k/firetest': ['Yangın uyarı testi'], 'b2/k/engtest': ['Uyarı ışıkları testi'], 'b2/k/silence': ['Sesli uyarıyı sustur'], 'b2/k/park': ['Park freni (V)'], 'b2/sw/park': ['Park freni kolu (V)', ['BIRAKILDI', 'ÇEKİLDİ']], 'b2/sw/batt': ['Akü (BATT)', AF], 'b2/sw/apu': ['APU', ['OFF', 'START']], ...Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`b2/sw/eng${i}`, [`Motor ${i} çalıştırma (START ${i})`, ['CUT OFF', 'RUN']]], [`b2/sw/gen${i}`, [`Jeneratör ${i}`, AF]], [`b2/sw/hp${i}`, [`Hidrolik pompa ${i}`, AF]], [`b2/sw/fp${i}`, [`Yakıt pompası ${i} (BOOST)`, AF]]])), 'b2/sw/sync': ['Gaz kollarını eşitle (SYNC)'], 'b2/sw/eec': ['Motor kontrolü', ['YEDEK', 'NORMAL']], 'b2/sw/xfl': ['Sol besleme geçişi (X-FEED)', AF], 'b2/sw/xfr': ['Sağ besleme geçişi (X-FEED)', AF], 'b2/sw/cgf': ['Ağırlık merkezi: yakıtı öne aktar', AF], 'b2/sw/cga': ['Ağırlık merkezi: yakıtı arkaya aktar', AF],
    'b2/n/flood': ['Panel üstü aydınlatma (FLOOD)', PCT], 'b2/n/panel': ['Panel yazı ışığı', PCT], 'b2/n/console': ['Konsol ışığı', PCT], 'b2/n/caplt': ['Uyarı ışıkları parlaklığı', PCT], 'b2/n/store2': ['Yedek göstergeler ışığı', PCT], 'b2/n/pdisp': ['Pilot ekranları parlaklığı', PCT], 'b2/n/mdisp': ['Görev komutanı ekranları parlaklığı', PCT], 'b2/sw/dome': ['Tavan ışığı (DOME)', AF], 'b2/k/domek': ['Tavan ışığı'], 'b2/k/nvis': ['Acil durum ışığı'], 'b2/n/sadj': ['Yedek ufuk ayarı'], 'b2/n/baro': ['Yedek altimetre basıncı', (v) => (29.92 + v).toFixed(2)], 'b2/n/temp': ['Kabin sıcaklığı', PCT], 'b2/n/flow': ['Hava akışı', PCT], 'b2/n/fog': ['Buğu ve buz önleme (DEFOG)', PCT], 'b2/n/suit': ['Elbise havalandırması', PCT], 'b2/sw/bl1': ['Sol motor havası (BLEED L)', AF], 'b2/sw/bl2': ['Sağ motor havası (BLEED R)', AF], 'b2/sw/ram': ['Dış hava (RAM AIR)', AF], 'b2/sw/pit': ['Prob ısıtma', AF], 'b2/n/trimp': ['Yunuslama trimi'], 'b2/n/trimr': ['Yatış trimi'], 'b2/n/trimy': ['İstikamet trimi'], 'b2/n/friction': ['Gaz kolu sertliği', PCT], 'b2/sw/antis': ['Kayma önleyici fren (ANTI SKID)', AF], 'b2/n/tires': ['Fren basıncı', ['DÜŞÜK', 'ORTA', 'YÜKSEK']],
    'b2/k/btlL': ['Yangın söndürme şişesi 1-2'], 'b2/k/btlR': ['Yangın söndürme şişesi 3-4'], 'b2/g/hatch': ['Kapak fırlatma: koruma', AF], 'b2/sw/hatch': ['Kapak fırlatma'], 'b2/k/extpwr': ['Dış güç (yer)'], 'b2/k/gndair': ['Yer klima bağlantısı'], 'b2/k/call': ['Mürettebat çağrısı'], 'b2/sw/exl': ['Sol kaçış kapağı', ['NORMAL', 'AÇ']], 'b2/sw/exb': ['İki kaçış kapağı', ['EMNİYET', 'AÇ']], 'b2/sw/exr': ['Sağ kaçış kapağı', ['NORMAL', 'AÇ']], 'b2/k/warnP': ['Ana ikaz (onayla)'], 'b2/k/warnM': ['Ana ikaz (onayla)'], 'b2/k/cautP': ['Ana uyarı (onayla)'], 'b2/k/cautM': ['Ana uyarı (onayla)'],
  },
  names: [
    [/k_([pm][OCIH])_([lrbt])(\d)$/, (C, z) => { const m = /k_([pm][OCIH])_([lrbt])(\d)$/.exec(z.key), t = C.mfd.label(C.ui[m[1]], m[2].toUpperCase(), m[3] - 1); return `${NAME[m[1]]} ${m[2] === 't' ? 'üst' : m[2] === 'b' ? 'alt' : m[2] === 'l' ? 'sol' : 'sağ'} tuş ${m[3]}: ${t ? `${t}${WHAT[t] ? ` (${WHAT[t]})` : ''}` : 'boş'}`; }], [/n_([pm][OCIH])_(brt|con)$/, (C, z) => { const m = /n_([pm][OCIH])_(brt|con)$/.exec(z.key); return `${NAME[m[1]]} ${m[2] === 'brt' ? 'parlaklığı' : 'kontrastı'}: ${PCT(C.value(`b2/n/${m[1]}_${m[2]}`))}`; }],
    [/k_([pm])sel_(\d)$/, (C, z) => { const m = /k_([pm])sel_(\d)$/.exec(z.key), t = SEL[m[2]]; return `Alt ekran: ${t}${WHAT[t] ? ` (${WHAT[t]})` : ' (harita menzili)'}`; }], [/k_dep_L(\d)$/, (C, z) => `Veri girişi satır tuşu: ${['ALT', 'HDG', 'SPD', 'MENU'][/(\d)$/.exec(z.key)[1] - 1]}`], [/k_dep_(\d+)$/, (C, z) => { const t = DEP[/(\d+)$/.exec(z.key)[1]]; return `Veri girişi (DEP): ${{ ALT: 'ALT (irtifayı gönder)', HDG: 'HDG (başı gönder)', SPD: 'SPD (hızı gönder)', ENT: 'ENT (onayla)', CLR: 'CLR (sil)', BK: 'BK (son rakamı sil)', 'A/P': 'otopilot', 'A/T': 'otomatik gaz' }[t] || t}`; }],
    [/k_com_(\d+)$/, (C, z) => `Telsiz paneli: ${COM[/(\d+)$/.exec(z.key)[1]]}`], [/k_au_(\d+)$/, (C, z) => AUD[/(\d+)$/.exec(z.key)[1]]], [/k_ic(\d)$/, (C, z) => `Kulaklık seçimi: ${ICS[/(\d)$/.exec(z.key)[1]]}`], ...F15.names,
  ],
};

export class B2Office extends JetCockpit {
  constructor(o) {
    super(o, PIT); const c = this.c; c.lev = [0, 0, 0, 0]; c.altB = 0; for (const k of ['n1', 'n2', 'ff', 'oil']) c[k] = [0, 0, 0, 0]; c.egt = [15, 15, 15, 15]; c.aud = 0;
    this.mfd = new B2Mfd(this.world, { slots: [0.132, 0.316, 0.5, 0.684, 0.868], top: true }); this.dep = { buf: '', page: 'NAV' }; this.com = { sel: 0, buf: '', page: 0, f: ['251.300', '311.000', '11.175', 'CH 07', 'NET A'] }; this.ui = Object.fromEntries(Object.entries(LIST).map(([k, l]) => [k, l[0]]));
  }
  // what was changed is drawn again at once
  stir(n) { for (const j of this.jobs) if (!n || j.name === n) j.last = -1e9; }
}
