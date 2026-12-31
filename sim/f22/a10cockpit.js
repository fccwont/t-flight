// A-10 office: the cockpit of the FlightGear A-10 (GPL-2.0, github.com/l0k1/A-10) on the common base of jetpit.js. Round gauges, drums,
// caution panel, armament panel and about 110 switches come with the model; the colour display (MPCD), the threat scope and the
// line of the countermeasures display are drawn here.
import * as THREE from 'three';
import { JetCockpit } from './jetpit.js';
import { threats, mapPage, text, font, line, clamp, pad } from './jetpages.js';

const A = 'sim/model/A-10/', N = A + 'A-10-nav/', SY = 'systems/A-10-', AF = (o = {}) => ['KAPALI', 'AÇIK'].map((s, i) => o[i] || s), PC = (v) => `%${Math.round(v * 100)}`;
const D = {
  'controls/lighting/panel-norm': 0.7, 'controls/lighting/instruments-norm': 0.7, 'controls/lighting/panel-int': 0.6, [`${A}controls/lighting/formation`]: 0.4, [`${A}controls/hud/intens`]: 0.8, 'controls/hud/m-sel': 1, 'controls/armament/master-arm-switch': 1,
  'controls/armament/ripple': 1, 'controls/armament/ripple-delay': 0.5, 'controls/armament/aim9-knob': 1, 'controls/electric/engine/generator': 1, 'controls/electric/engine[1]/generator': 1, 'controls/APU/generator': 0, [`${A}controls/switches/inverter`]: 1,
  'controls/fuel/tank/boost-pump': 1, 'controls/fuel/tank[1]/boost-pump': 1, 'controls/fuel/tank[2]/boost-pump': 1, 'controls/fuel/tank[3]/boost-pump': 1, [`${A}controls/fuel/fuel-dsp-sel`]: 0, [`${A}controls/sas/pitch-sas-switch`]: 1, 'controls/gear/antiskid': 1,
  [`${N}selector-nav_crs`]: 1, 'instrumentation/tacan/switch-position': 1, 'instrumentation/tacan/frequencies/selected-channel': 20, 'instrumentation/tacan/frequencies/selected-channel[3]': 2, 'instrumentation/tacan/frequencies/selected-channel[4]': 'X', [`${A}instrumentation/tacan/mode`]: 2,
  'instrumentation/comm/frequencies/selected-mhz': 251.0, [`${A}instrumentation/nav/frequencies/freq-whole`]: 11030, 'instrumentation/nav/power-btn': 1, 'instrumentation/nav/volume': 0.6, 'instrumentation/rwr/display-lighting-intens': 0.8, 'A-10/displays/cmsc/cmsc-disp-int': 0.8,
  'A-10/avionics/ew-mode-knob': 1, 'A-10/avionics/ew-rwr-switch': 1, 'A-10/avionics/ew-mws-switch': 1, 'A-10/avionics/ew-jmr-switch': 1, 'A-10/avionics/ew-disp-switch': 1, [`${SY}ejectable-seat/armed`]: 1, 'instrumentation/heading-indicator-fg/offset-deg': 0,
  'instrumentation/nav[1]/radials/selected-deg': 0, 'instrumentation/nav[2]/radials/selected-deg': 0, mpcd: 'arm', rng: 20,
  'sim/aoa-indexer/too-fast-deg': 4, 'sim/aoa-indexer/fast-deg': 5.4, 'sim/aoa-indexer/slow-deg': 6.7, 'sim/aoa-indexer/too-slow-deg': 8, [`${SY}oxygen/oxy-level`]: 5, [`${SY}hydraulics/hyd-res`]: 100, [`${SY}hydraulics/hyd-res[1]`]: 100,
};
const ammo = (c) => c.d?.f22?.ammo || c.d?.weapons || {}, sel = (c) => c.d?.f22?.sel, on = (c, i) => c.n2[i] > 50, gen = (c, i) => on(c, i) && !!c.store[`controls/electric/engine${i ? '[1]' : ''}/generator`], apu = (c) => (c.ctl.apu === 'on' ? 1 : c.ctl.apu === 'start' ? 0.5 : 0);
const crs = (c) => +c.store['instrumentation/nav[1]/radials/selected-deg'] || 0, off = (c) => ((c.wp.brg - crs(c) + 540) % 360) - 180, ch = (c) => clamp((+c.store['instrumentation/tacan/frequencies/selected-channel'] || 0) + (+c.store['instrumentation/tacan/frequencies/selected-channel[3]'] || 0), 0, 129);
// fuel of a side (lb): the wing tanks run dry first, the main tanks in the body hold 3300 each
const mains = (c) => Math.min(c.fuel / 2, 3300), wing = (c) => Math.max(0, c.fuel / 2 - 3300), shown = (c, r) => { const k = Math.round(+c.store[`${A}controls/fuel/fuel-dsp-sel`] || 0); void r; return k === 1 ? mains(c) : k === 2 ? wing(c) : k === 3 ? 0 : c.fuel / 2; };
// bombs: three on each of the stations 3, 4, 8, 9 (from 1); the middle ones of the inner racks go first, like showStores()
const ORDER = [3, 7, 2, 8], bombs = (c, n) => { const left = ammo(c).bomb ?? 12, k = ORDER.indexOf(n); let q = 0; for (let i = 0; i < 12; i++) if (i % 4 === k && i >= 12 - left) q++; return q; };
const oil = (p) => (p < 5 ? 0 : p < 43 ? (0.0214 * p) / 43 : 0.0214 + ((p - 43) / 17) * 0.12);

const live = {
  'engines/engine/egt-degf': (c) => (c.egt[0] < 60 ? 0 : clamp(0.231 + (c.egt[0] - 60) / 1000, 0, 1.1)), 'engines/engine[1]/egt-degf': (c) => (c.egt[1] < 60 ? 0 : clamp(0.231 + (c.egt[1] - 60) / 1000, 0, 1.1)),
  'engines/engine/oil-pressure-psi': (c) => oil(c.oil[0]), 'engines/engine[1]/oil-pressure-psi': (c) => oil(c.oil[1]), 'engines/engine/oilp-norm': (c) => (c.oil[0] > 27 ? 0.6 : 0), 'engines/engine[1]/oilp-norm': (c) => (c.oil[1] > 27 ? 0.6 : 0),
  'engines/engine/itt-norm': (c) => c.egt[0] / 1000, 'engines/engine[1]/itt-norm': (c) => c.egt[1] / 1000,
  [`${SY}hydraulics/hyd-psi`]: (c) => 3000 * clamp((c.n2[0] - 18) / 34, 0, 1), [`${SY}hydraulics/hyd-psi[1]`]: (c) => 3000 * clamp((c.n2[1] - 18) / 34, 0, 1),
  [`${SY}fuel/feed-line-press`]: (c) => (c.n2[0] > 15 ? 22 : 0), [`${SY}fuel/feed-line-press[1]`]: (c) => (c.n2[1] > 15 ? 22 : 0),
  'consumables/fuel/tank/level-gal_us': (c) => wing(c) / 6.5, 'consumables/fuel/tank[1]/level-gal_us': (c) => mains(c) / 6.5, 'consumables/fuel/tank[2]/level-gal_us': (c) => mains(c) / 6.5, 'consumables/fuel/tank[3]/level-gal_us': (c) => wing(c) / 6.5,
  [`${A}consumables/fuel/fuel-dsp-drum`]: (c) => Math.round(c.fuel / 10) * 10, [`${A}consumables/fuel/fuel-dsp-left`]: (c) => c.store[`${A}controls/fuel/fuel-test-ind`] ? 3000 : shown(c, 0), [`${A}consumables/fuel/fuel-dsp-right`]: (c) => c.store[`${A}controls/fuel/fuel-test-ind`] ? 3000 : shown(c, 1), [`${A}consumables/fuel/diff-lbs`]: () => 0,
  [`${SY}electrical/l-generator-caution-light`]: (c) => (c.power && !gen(c, 0) ? 1 : 0), [`${SY}electrical/r-generator-caution-light`]: (c) => (c.power && !gen(c, 1) ? 1 : 0), [`${SY}electrical/apu-gen-caution-light`]: (c) => (c.power && apu(c) && !c.store['controls/APU/generator'] ? 1 : 0),
  [`${SY}electrical/instrument-inverter-caution-light`]: (c) => (c.power && !gen(c, 0) && !gen(c, 1) && !(+c.store[`${A}controls/switches/inverter`] > 0) ? 1 : 0),
  [`${A}systems/apu/rpm-norm`]: (c) => (c.apuN ?? 0), [`${A}systems/apu/temp`]: (c) => (c.apuT ?? 15), 'controls/APU/off-start-switch': (c) => (c.ctl.apu && c.ctl.apu !== 'off' ? 1 : 0), 'controls/electric/battery-switch': (c) => (c.ctl.battery ? 1 : 0),
  'systems/bleed-air/ats-valve': (c) => (c.ctl.engStates?.[0] === 'start' || c.ctl.engStates?.[0] === 'crank' ? 1 : 0), 'systems/bleed-air/ats-valve[1]': (c) => (c.ctl.engStates?.[1] === 'start' || c.ctl.engStates?.[1] === 'crank' ? 1 : 0),
  [`${A}controls/engines/engine/throttle`]: (c) => (c.ctl.engStates?.[0] === 'off' ? 0 : 0.1 + 0.9 * c.throttle), [`${A}controls/engines/engine[1]/throttle`]: (c) => (c.ctl.engStates?.[1] === 'off' ? 0 : 0.1 + 0.9 * c.throttle), [`${A}controls/engines/engine/starter-switch-position`]: () => 1, [`${A}controls/engines/engine[1]/starter-switch-position`]: () => 1,
  'sim/flaps/current-setting': (c) => c.flap * 2, 'surface-positions/left-flap-pos-norm': (c) => c.flap * 0.667, [`${A}controls/gear/ld-gear-handle-anim`]: (c) => (c.gearHandle ? -1 : 0), 'controls/gear/brake-parking': (c) => (c.ctl.parking ? 1 : 0),
  [`${A}controls/canopy/canopy-switch`]: (c) => (c.canopy > 0.5 ? 1 : 2), [`${A}controls/lighting/land-lights-switch`]: (c) => (c.ctl.landLight ? 2 : 1), [`${A}controls/lighting/nav-lights-switch`]: (c) => (c.ctl.lights ? 2 : 1),
  [`${A}instrumentation/g-meter/g-max`]: (c) => c.gMax, [`${A}instrumentation/g-meter/g-min`]: (c) => Math.min(1, c.gMin), [`${A}instrumentation/warnings/master-caution`]: (c) => (c.master ? 1 : 0),
  'ai/submodels/submodel[1]/count': (c) => ammo(c).gun ?? 1174, 'A-10/stores/ecm-mounted-left': () => 1, 'A-10/stores/aim9-light': (c) => (c.power && sel(c) === 'ir' && (ammo(c).ir ?? 2) > 0 && c.arm ? 1 : 0), 'controls/armament/master-arm': (c) => (c.arm ? 1 : 0),
  'instrumentation/tacan/frequencies/selected-channel[1]': (c) => Math.floor(ch(c) / 100), 'instrumentation/tacan/frequencies/selected-channel[2]': (c) => Math.floor(ch(c) / 10) % 10,
  'instrumentation/tacan/indicated-distance-nm': (c) => Math.min(999, c.wp.dist), [`${A}instrumentation/tacan/indicated-bearing-mag-deg`]: (c) => c.wp.brg, [`${A}instrumentation/cdi/needle-deflection`]: (c) => { if (!c.wp.on) return 0; const q = off(c); return clamp(Math.abs(q) > 90 ? -(Math.sign(q) * 180 - q) : q, -10, 10); },
  [`${A}instrumentation/cdi/to-flag`]: (c) => (c.wp.on && Math.abs(off(c)) < 90 ? 1 : 0), [`${A}instrumentation/cdi/from-flag`]: (c) => (c.wp.on && Math.abs(off(c)) >= 90 ? 1 : 0),
  'instrumentation/nav/in-range': () => 0, 'instrumentation/nav[2]/in-range': () => 0, 'instrumentation/nav[2]/nav-distance': () => 0, 'sim/time/utc/hour': (c) => Math.floor(c.clock / 3600), 'sim/time/utc/minute': (c) => Math.floor(c.clock / 60) % 60, 'sim/time/utc/second': (c) => Math.floor(c.clock) % 60,
  [`${N}selector-ils`]: (c) => (c.store.ilsbtn ? 1 : 0), 'instrumentation/heading-indicator-fg/offset-deg': (c) => c.bug ?? 0,
};
const liveRe = [
  [/^systems\/electrical\/(outputs\/.+|R-AC-volts)$/, (c) => (c.power ? 28 : 0)],
  // station lights: green where the chosen weapon hangs, or where the button was pressed
  [/^A-10\/stations\/station(?:\[(\d+)\])?\/selected$/, (c, m) => { const n = +(m[1] || 0), s = sel(c); return n === 11 ? (c.store.gunrate === 0 ? 0 : 1) : (s === 'bomb' && ORDER.includes(n)) || (s === 'ir' && n === 10) || c.store['stn' + n] ? 1 : 0; }],
  [/^payload\/armament\/station\/id-(\d+)-count$/, (c, m) => { const n = +m[1]; return n === 0 ? 1 : n === 10 ? ammo(c).ir ?? 2 : ORDER.includes(n) ? bombs(c, n) : 0; }],
  [/^systems\/A-10-fuel\/tank(\[\d\])?\/boost-pump$/, (c, m) => (c.power && (gen(c, 0) || gen(c, 1) || apu(c) === 1) && c.store[`controls/fuel/tank${m[1] || ''}/boost-pump`] ? 1 : 0)],
];
// what lights the master caution
const CA = { gen0: (c) => !gen(c, 0), gen1: (c) => !gen(c, 1), oil: (c) => Math.min(...c.oil) <= 27, hyd: (c) => Math.min(...c.n2) < 28, fuel: (c) => mains(c) < 660, hot: (c) => Math.max(...c.egt) > 990, seat: (c) => !c.store[`${SY}ejectable-seat/armed`], canopy: (c) => c.canopy > 0.02 && !c.wow };

// ---------------------------------------------------------------------------------------------------------- colour display
const G = '#79f7a4', WH = '#e9f2ec', CY = '#76d4ff', YL = '#ffe06a';
function mpcd(x, w, h, c, C) {
  x.fillStyle = '#03070a'; x.fillRect(0, 0, w, h); const pg = c.store.mpcd, a = ammo(c), f = c.d?.f22 || {}; font(x, 21, 600);
  // the names of the pages stand above the buttons of the lower edge
  [['MSN', 'nav'], ['SMS', 'arm'], ['SYS', 'sys']].forEach(([t, k], i) => { const X = w / 2 + (i - 1) * 112; x.fillStyle = k === pg ? '#03070a' : CY; if (k === pg) { x.fillStyle = CY; x.fillRect(X - 31, h - 33, 62, 26); x.fillStyle = '#03070a'; } text(x, t, X, h - 19, 'center'); });
  if (pg === 'nav') { mapPage(x, w / 2, h / 2 - 4, 186, c, { range: c.store.rng || 20, size: 19 }); x.fillStyle = CY; text(x, `R ${c.store.rng || 20}`, 12, 22); text(x, `${pad(c.hdg, 3)}°`, w / 2, 16, 'center'); if (c.wp.on) { x.fillStyle = YL; text(x, `${pad(c.wp.brg, 3)}/${c.wp.dist.toFixed(1)}`, w - 10, 22, 'right'); } return; }
  if (pg === 'sys') { const R = [['FAN %', c.n1, 0], ['CORE %', c.n2, 0], ['ITT °C', c.egt, 0], ['FF PPH', c.ff, 0], ['OIL PSI', c.oil, 0]]; font(x, 25, 600); x.fillStyle = WH; text(x, 'L', 340, 52, 'right'); text(x, 'R', 462, 52, 'right'); R.forEach(([n, v], i) => { const y = 104 + i * 56; x.fillStyle = CY; text(x, n, 60, y); x.fillStyle = G; text(x, Math.round(v[0]), 346, y, 'right'); text(x, Math.round(v[1]), 468, y, 'right'); }); x.fillStyle = CY; text(x, 'FUEL LB', 60, 398); x.fillStyle = c.fuel < 1500 ? YL : G; text(x, Math.round(c.fuel / 10) * 10, 468, 398, 'right'); return; }
  // stores: the eleven stations from left to right
  const s = sel(c), arm = C.state.masterArm; x.fillStyle = arm ? YL : CY; font(x, 24, 700); text(x, arm ? 'ARM' : 'SAFE', 14, 26); x.fillStyle = WH; text(x, 'DSMS', w / 2, 26, 'center'); x.fillStyle = s === 'gun' ? '#fff' : G; text(x, `${a.gun ?? 1174}`, w / 2, 196, 'center'); font(x, 17, 600); text(x, 'GUN HEI', w / 2, 220, 'center');
  for (let n = 0; n < 11; n++) { const X = 40 + n * 43.2, y = 330 - 90 * Math.cos(((n - 5) / 5) * 1.1), q = n === 10 ? a.ir ?? 2 : ORDER.includes(n) ? bombs(c, n) : 0, pod = n === 0, hot = (n === 10 && s === 'ir') || (ORDER.includes(n) && s === 'bomb'); x.lineWidth = 2; x.strokeStyle = pod || q ? (hot ? '#fff' : G) : '#35503f'; x.fillStyle = x.strokeStyle; x.strokeRect(X - 18, y - 30, 36, 62); font(x, 15, 600); text(x, String(n + 1), X, y - 42, 'center'); font(x, 21, 700); text(x, pod ? 'ECM' : q || '—', X, y - 12, 'center'); font(x, 14, 600); text(x, pod ? '131' : q ? (n === 10 ? 'A9M' : 'M82') : '', X, y + 14, 'center'); }
  font(x, 20, 600); x.fillStyle = CY; text(x, `FLR ${f.cm ?? 0}`, w - 14, 26, 'right'); if (s) { x.fillStyle = '#fff'; text(x, `${{ ir: 'AIM-9M', bomb: 'MK-82 CCIP', gun: 'GAU-8/A' }[s] || ''} ${arm ? 'RDY' : 'STBY'}`, w / 2, 412, 'center'); } if (f.lock) { x.fillStyle = YL; text(x, 'TRK', 14, 60); }
}
const PAGES = { 21: 'nav', 22: 'nav', 23: 'arm', 24: 'sys', 25: 'sys', 20: 'nav', 26: 'sys' };

export const PIT = {
  id: 'a10', url: 'assets/models/a10_pit.glb', live, liveRe, defaults: D,
  light: { gain: 3, soft: 0.5, floor: 0.035 }, surfaces: [[/seat|cushion/, 'cloth']],
  // night: lettering lit from behind (marked in the pictures by tools/gltf/jets/a10.mjs), two flood lamps at the frame, two for the consoles
  paint(m) { if (m.map && /^(atlas\d|A-10-(armament-panel$|nav-mode|emer-brake|throttle|hud-panel|fuel-aar)|emerg-flcs|fake-panel)/.test(m.name)) { m.userData.glowMask = true; m.userData.back = 1; } return m; },
  lamps: [-1, 1].flatMap((s) => [{ p: [s * 0.4, 1.3, 3.0], range: 1.2, hex: 0xe4ffe6, dir: [s * -0.3, -0.45, -0.84], cone: 0.35, night: 0.05, level: (C) => +C.fg.s['controls/lighting/panel-norm'] || 0 }, { p: [s * 0.42, 1.2, 2.95], range: 1.1, hex: 0xe4ffe6, dir: [0, -0.96, 0.28], cone: 0.2, night: 0.07, level: (C) => +C.fg.s['controls/lighting/panel-int'] || 0 }]),
  glow: { hex: 0xe9ffe4, day: 0.0, night: 0.55 }, dimmer: (C) => (+C.fg.s['controls/lighting/panel-norm'] || 0) + 0.05,
  hide: /\|(ccip|gun-cross)$/,
  hud: { obj: /\|hud-screen$/, style: 'us' },
  screens: {
    mpcd: { obj: /\|canvas_disp$/, px: [512, 512], hz: 6, on: () => true, draw: mpcd },
    rwr: { obj: /^rwr\|bkg$/, px: [420, 420], hz: 6, on: (c) => c.store['A-10/avionics/ew-rwr-switch'] > 0, draw: (x, w, h, c) => threats(x, w, h, c, { sym: () => '29' }) },
    cmsc: { obj: /\|cmsc_canvas$/, px: [512, 112], hz: 3, on: () => true, draw: (x, w, h, c) => { x.fillStyle = '#020503'; x.fillRect(0, 0, w, h); x.fillStyle = '#7dff9d'; font(x, 46, 700); const f = c.d?.f22 || {}, m = (f.msl || []).some((q) => q.in); text(x, m ? 'MISSILE' : c.store['A-10/avionics/ew-jmr-switch'] ? 'JMR STBY' : 'JMR OFF', 14, h / 2); text(x, `${pad(f.cm ?? 0, 3)}`, w - 14, h / 2, 'right'); } },
  },
  hooks: {
    'controls/armament/master-arm-switch': (C, v) => { C.state.masterArm = v > 0; C.ctl.masterArm?.(v > 0); return v; }, 'controls/gear/brake-parking': (C) => { C.ctl.parking?.(); return false; }, 'controls/electric/battery-switch': (C) => { C.ctl.battery?.(); return false; },
    [`${A}instrumentation/g-meter/g-max`]: (C) => { C.c.gMax = 1; return false; }, [`${A}instrumentation/g-meter/g-min`]: (C) => { C.c.gMin = 1; return false; }, 'instrumentation/heading-indicator-fg/offset-deg': (C, v, d) => { C.c.bug = (((C.c.bug ?? 0) + d + 540) % 360) - 180; return false; },
    'instrumentation/altimeter/setting-inhg': (C, v, d) => { C.fg.s.qnh = clamp((C.fg.s.qnh || 0) + d * 0.01, -2, 1.5); return false; },
    'A-10/stations/station[11]/selected': (C) => { C.fg.s.gunrate = C.fg.s.gunrate === 0 ? 1 : 0; return false; },
    'controls/MFD/button-pressed': (C, v) => { const S = C.fg.s; if (PAGES[v]) S.mpcd = PAGES[v]; else if (v === 1 || v === 2) S.rng = clamp((S.rng || 20) * (v === 1 ? 2 : 0.5), 5, 160); setTimeout(() => (S['controls/MFD/button-pressed'] = 0), 200); return v; },
  },
  nasal(s, C, dir) {
    const S = C.fg.s, m = /station\[(\d+)\]/.exec(s), turn = (k, d, lo, hi) => { S[k] = clamp((+S[k] || 0) + d, lo, hi); }, q = /\((-?\d+)/.exec(s), d = q ? +q[1] : dir;
    if (m) S['stn' + m[1]] = S['stn' + m[1]] ? 0 : 1; else if (/toggle_off_start_switch/.test(s)) C.ctl.apu?.(); else if (/eng_oper_switch|throttle_cutoff/.test(s)) C.ctl.engineSw?.(d); else if (/ejectSafety/.test(s)) S[`${SY}ejectable-seat/armed`] = S[`${SY}ejectable-seat/armed`] ? 0 : 1;
    else if (/canopy_switch/.test(s)) C.ctl.canopy?.(); else if (/land_lights/.test(s)) C.ctl.landLight?.(); else if (/nav_lights/.test(s)) C.ctl.lights?.(); else if (/inverter/.test(s)) turn(`${A}controls/switches/inverter`, dir, 0, 2);
    else if (/fuel_sel_knob/.test(s)) turn(`${A}controls/fuel/fuel-dsp-sel`, d, -1, 3); else if (/fill_dis_toggle/.test(s)) { const k = `controls/fuel/tank${d ? `[${d}]` : ''}/fill-dis`; S[k] = S[k] ? 0 : 1; } else if (/aar_receiver/.test(s)) S['systems/refuel/receiver-lever'] = S['systems/refuel/receiver-lever'] ? 0 : 1;
    else if (/nav0_ils_adjust/.test(s)) turn(`${A}instrumentation/nav/frequencies/freq-whole`, d * (/decimal/.test(s) ? 5 : 100), 10800, 11195); else if (/nav_mode_selector\(5/.test(s)) S.ilsbtn = S.ilsbtn ? 0 : 1; else if (/nav_mode_selector\(6/.test(s)) S['instrumentation/tacan/switch-position'] = S['instrumentation/tacan/switch-position'] ? 0 : 1;
  },
  tick(C, dt) {
    const c = C.c, k = (T) => 1 - Math.exp(-(dt || 0.02) / T); c.arm = C.state.masterArm; const want = apu(c) === 1 ? 100 : apu(c) ? 60 : 0; c.apuN = (c.apuN ?? want) + (want - (c.apuN ?? want)) * k(2.5); c.apuT = (c.apuT ?? 15) + ((want ? 480 : 15) - (c.apuT ?? 15)) * k(4);
    const L = c.power ? Object.keys(CA).filter((q) => CA[q](c)) : []; c.sig = L.join(); if (c.sig !== c.old && L.some((q) => !(c.old || '').includes(q))) c.ack = null; c.old = c.sig; c.master = c.power && L.length > 0 && c.ack === null;
  },
  // the throttles are dragged forward and back; the handles of gear and flaps and the caution light have no action in the source
  setup(C) {
    const zone = (re, o, cut = 0) => { const by = new Map(); for (const q of C.rig.find(re)) { const k = q.part ?? q; if (!by.has(k)) by.set(k, { part: q.part, box: new THREE.Box3() }); by.get(k).box.union(q.box); } for (const { part, box } of by.values()) { box.min.y += (box.max.y - box.min.y) * cut; box.expandByScalar(0.002); C.zones.push({ key: o.key, obj: o.key, part, box, size: box.getSize(new THREE.Vector3()), mid: box.getCenter(new THREE.Vector3()), cmds: [], kind: 'press', ...o }); } };
    // the yellow-green coating of the glass, thinner than in the source: the world behind it keeps its colours
    C.rig.group.traverse((m) => { if (m.isMesh && m.material.name === 'col' && m.material.opacity > 0.1) m.material.opacity = 0.05; });
    C.zones = C.zones.filter((z) => !/throttle/.test(z.key)); zone(/\|[lr]-throttle-(handle|arm)$/, { key: 'throttle', kind: 'drag', drag: (dx, dy) => C.ctl.throttle?.((-dy + dx * 0.3) / 260), label: (Q) => `Gaz kolları: %${Math.round(Q.c.throttle * 100)}` }, 0.35);
    zone(/\|ld-gear-handle$/, { key: 'gear', act: (Q) => Q.ctl.gear?.(), label: (Q) => `İniş takımı kolu: ${Q.c.gearHandle ? 'AŞAĞI' : 'YUKARI'}` }); zone(/\|flaps-lever$/, { key: 'flaps', act: (Q, d) => Q.ctl.flaps?.(d), label: (Q) => `Flap kolu: ${Math.round(Q.c.flap * 20)}°` });
    zone(/\|master-caution(-off|-on|-button)?$/, { key: 'caution', act: (Q) => { Q.c.ack = Q.c.sig; }, label: 'MASTER CAUTION (onayla)' });
  },
  labels: {
    'controls/armament/master-arm-switch': ['MASTER ARM', ['TRAIN', 'SAFE', 'ARM'], -1], 'A-10/stations/station[11]/selected': ['GAU-8 topu', ['SAFE', 'ARM']], 'controls/armament/aim9-knob': ['Isı güdümlü füze modu', (v) => Math.round(v)], 'controls/armament/ripple': ['Bırakılacak bomba', (v) => Math.round(v)], 'controls/armament/ripple-delay': ['Bomba aralığı', (v) => (+v).toFixed(1)],
    'instrumentation/altimeter/setting-inhg': ['Altimetre basıncı', (v) => (+v).toFixed(2)],
    'controls/hud/m-sel': ['HUD modu', (v) => Math.round(v)], [`${A}controls/hud/depr`]: ['Nişan açısı', (v) => (+v).toFixed(2)], [`${A}controls/hud/intens`]: ['HUD parlaklığı', PC], 'controls/lighting/panel-norm': ['Panel ışıkları', PC], 'controls/lighting/instruments-norm': ['Gösterge ışıkları', PC], 'controls/lighting/panel-int': ['Konsol ışıkları', PC], 'controls/lighting/strobe': ['Çakar ışık', AF()], [`${A}controls/lighting/formation`]: ['Formasyon ışıkları', PC],
    'instrumentation/heading-indicator-fg/offset-deg': ['Baş işareti'], 'instrumentation/nav[1]/radials/selected-deg': ['Rota', (v) => `${pad(((v % 360) + 360) % 360, 3)}°`], 'instrumentation/nav/power-btn': ['ILS gücü', AF()], 'instrumentation/nav/volume': ['ILS sesi', PC], 'instrumentation/rwr/display-lighting-intens': ['Tehdit göstergesi ışığı', PC],
    'instrumentation/tacan/frequencies/selected-channel': ['TACAN kanalı', (v, C) => ch(C.c)], 'instrumentation/tacan/frequencies/selected-channel[3]': ['TACAN kanalı', (v, C) => ch(C.c)], 'instrumentation/tacan/frequencies/selected-channel[4]': ['TACAN X/Y'], [`${A}instrumentation/tacan/mode`]: ['TACAN modu', (v) => Math.round(v)],
    'A-10/displays/cmsc/cmsc-disp-int': ['Karşı tedbir ekranı ışığı', PC], 'A-10/avionics/ew-mode-knob': ['Karşı tedbir modu', ['OFF', 'STBY']], 'A-10/avionics/ew-rwr-switch': ['Radar ikaz alıcısı', AF()], 'A-10/avionics/ew-mws-switch': ['Füze ikazı', AF()], 'A-10/avionics/ew-jmr-switch': ['Karıştırıcı', AF()], 'A-10/avionics/ew-disp-switch': ['Tedbir atıcı', AF()], 'A-10/avionics/ew-cms-jett-switch': ['Tedbirleri boşalt', AF()],
    'controls/electric/battery-switch': ['Batarya', AF()], 'controls/electric/engine/generator': ['Sol jeneratör', AF()], 'controls/electric/engine[1]/generator': ['Sağ jeneratör', AF()], 'controls/APU/generator': ['APU jeneratörü', AF()], 'controls/gear/brake-parking': ['Park freni', AF({ 0: 'BIRAKILDI', 1: 'ÇEKİLİ' })], [`${A}controls/gear/aux-lg-ext`]: ['Acil iniş takımı kolu'],
    'controls/fuel/tank/boost-pump': ['Sol kanat yakıt pompası', AF()], 'controls/fuel/tank[1]/boost-pump': ['Sol ana yakıt pompası', AF()], 'controls/fuel/tank[2]/boost-pump': ['Sağ ana yakıt pompası', AF()], 'controls/fuel/tank[3]/boost-pump': ['Sağ kanat yakıt pompası', AF()], 'controls/fuel/tank[4]/boost-pump': ['Kanat altı tank pompaları', AF()], 'controls/fuel/tank[5]/boost-pump': ['Gövde altı tank pompası', AF()],
    [`${A}controls/fuel/cross-feed-sw`]: ['Çapraz besleme', AF()], [`${A}controls/fuel/tk-gate-switch`]: ['Tank bağlantı vanası', AF({ 0: 'KAPALI', 1: 'AÇIK' })], [`${A}controls/fuel/fuel-test-ind`]: ['Yakıt göstergesi testi'], [`${A}controls/sas/pitch-sas-switch`]: ['SAS yunuslama', AF()], [`${N}selector-ptr`]: ['Yönlendirme çubukları', AF()], [`${A}instrumentation/warnings/audio-alt-volume`]: ['İkaz sesi', PC], [`${A}instrumentation/g-meter/g-max`]: ['G göstergesini sıfırla'],
  },
  names: [
    [/apu-start-switch/, 'APU'], [/l-eng-oper/, (C) => `Sol motor: ${C.c.ctl.engStates?.[0] === 'off' ? 'KAPALI' : 'ÇALIŞIYOR'}`], [/r-eng-oper/, (C) => `Sağ motor: ${C.c.ctl.engStates?.[1] === 'off' ? 'KAPALI' : 'ÇALIŞIYOR'}`], [/ejection-safety/, (C) => `Koltuk emniyeti: ${C.fg.s[`${SY}ejectable-seat/armed`] ? 'KURULU' : 'EMNİYETTE'}`], [/pilot\|handle/, 'Fırlatma kolu'], [/canopy-pos/, 'Kanopi'],
    [/light-land/, 'İniş farı'], [/nav-flash/, 'Seyir ışıkları'], [/inverter/, 'Çevirici (inverter)'], [/rcvr-handle/, 'Havada yakıt alma kapağı'], [/fill-disable/, 'Tank dolumunu kapat'], [/stn(\d+)-btn/, (C, z) => `İstasyon ${/stn(\d+)/.exec(z.key)[1]}`], [/ILS-btn/, 'ILS modu'], [/TCN-btn/, 'TACAN modu'], [/ILS_/, 'ILS frekansı'], [/VHF1_/, 'VHF telsizi'], [/fuel-gauges\|knob/, 'Yakıt göstergesi seçici'], [/MPCD_OSB(\d+)/, (C, z) => { const n = +/OSB(\d+)/.exec(z.key)[1]; return n === 1 ? 'Harita ölçeği +' : n === 2 ? 'Harita ölçeği −' : { nav: 'Harita sayfası', arm: 'Silah sayfası', sys: 'Motor sayfası' }[PAGES[n]] || `Ekran tuşu ${n}`; }],
  ],
};

export class A10Cockpit extends JetCockpit { constructor(o) { super(o, { ...PIT, cg: o.cg }); } }
void line;
