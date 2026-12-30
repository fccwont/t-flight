// F/A-18C front office: parts of the OpenHornet reference cockpit with the lettering of hornet-vr-trainer (both CC BY-NC-SA 4.0), put together by
// tools/gltf/jets/f18_pit.mjs, on the common base of jetpit.js. Every switch, key, lamp and needle belongs to the model and is moved by
// properties: f18/sw switches, f18/g guards, f18/n knobs, f18/k keys, f18/i instruments, f18/lamp lamps. Displays (three displays with twenty
// keys each, up-front control, engine and fuel display, threat display) are drawn here; the native game has more pages (native/src/f18pages.rpp).
import * as THREE from 'three';
import { JetCockpit } from './jetpit.js';
import { radar, threats, mapPage, text, font, line, ring, clamp, pad, DEG } from './jetpages.js';

const S = 'f18/sw/', N = 'f18/n/', G = 'f18/g/', K = 'f18/k/', I = 'f18/i/', L = 'f18/lamp/';
const AF = ['KAPALI', 'AÇIK'], PC = (v) => `%${Math.round(v * 100)}`, sw = (c, p) => +c.store[p] || 0, rel = (a) => ((a + 540) % 360) - 180;

// ready aircraft: where the switches stand
const D = {
  [`${S}probe`]: 0, [`${S}wtank`]: 1, [`${S}ctank`]: 1, [`${S}iffmaster`]: 0, [`${S}mode4`]: 2, [`${S}crypto`]: 1, [`${S}relay`]: 0, [`${S}gxmt`]: 1, [`${S}obogs`]: 1, [`${S}mc`]: 1, [`${S}antcomm`]: 1, [`${S}antiff`]: 1, [`${S}antiskid`]: 1, [`${S}ircool`]: 1,
  [`${S}video`]: 1, [`${S}att`]: 1, [`${S}recmode`]: 1, [`${S}dispenser`]: 1, [`${S}lgen`]: 1, [`${S}rgen`]: 1, [`${S}flir`]: 0, [`${S}nitemode`]: 0, [`${S}extpwr`]: 0, [`${S}record`]: 0, [`${N}bleed`]: 3, [`${N}radar`]: 2, [`${N}ins`]: 3, [`${N}ecm`]: 3, [`${N}seljett`]: 1, [`${N}rwrmode`]: 0,
  [`${N}ddil_mode`]: 2, [`${N}ddir_mode`]: 2, [`${N}ddil_brt`]: 0.8, [`${N}ddir_brt`]: 0.8, [`${N}ddil_cont`]: 0.6, [`${N}ddir_cont`]: 0.6, [`${N}ufcbrt`]: 0.9, [`${N}ifeibrt`]: 0.9, [`${N}hudbrt`]: 0.8, [`${N}hudbal`]: 0.5, [`${N}blacklevel`]: 0.5, [`${N}aoabrt`]: 1, [`${N}rwrint`]: 0.8, [`${N}rwrvol`]: 0.5,
  [`${N}cabtemp`]: 0.5, [`${N}suittemp`]: 0.5, [`${N}rudtrim`]: 0.5, [`${N}oxyflow`]: 0.9, [`${N}formation`]: 0.5, [`${N}position`]: 0.8, [`${N}consoles`]: 0.6, [`${N}instlt`]: 0.7, [`${N}flood`]: 0.3, [`${N}warnlt`]: 0.8, [`${N}chartlt`]: 0, [`${N}comm1`]: 5 / 24, [`${N}comm2`]: 2 / 24, [`${N}vol1`]: 0.6, [`${N}vol2`]: 0.6, [`${N}radbug`]: 0.2, [`${N}ilschan1`]: 0.5, [`${N}ilschan2`]: 0.5,
  ...Object.fromEntries(['vox', 'ics', 'rwrtone', 'wpn', 'midsb', 'midsa', 'tcn', 'aux'].map((k) => [`${N}v_${k}`, 0.5])),
};

// ---------------------------------------------------------------------------------------------------- live values
const psi = (n) => 3000 * clamp((n - 18) / 34, 0, 1), flapsel = (c) => (c.gear > 0.5 || c.flap > 0.05 ? (c.flap > 0.6 ? 2 : 1) : 0), rwr = (c) => c.power && sw(c, 'rwr_on') !== -1;
const aim = (c) => c.d?.f22 || {}, onspeed = (c) => c.gear > 0.9 && !c.wow && c.power, hot = (c, t) => aim(c).bandits?.some((b) => b.dist < t && Math.abs(rel(b.hdg + 180 - b.brg)) < 25);
const CAUT = {
  lgen: (c) => c.n2[0] < 55 || !sw(c, `${S}lgen`), rgen: (c) => c.n2[1] < 55 || !sw(c, `${S}rgen`), battsw: (c) => c.ctl.battery !== false && !c.gen && c.power, fuello: (c) => c.fuel < 1600, gentie: () => 0, fces: () => 0, fcshot: () => 0, apuacc: (c) => (c.ctl.apu || 'off') !== 'off' && c.wow, ckseat: (c) => c.wow && c.throttle > 0.7 && c.canopy > 0.02,
};
const LAMP = {
  ...CAUT, mcaution: (c) => c.master, fire_l: () => 0, fire_r: () => 0, apufire: () => 0, extgh: () => 0, go: () => 0, nogo: () => 0, lbleed: () => 0, rbleed: () => 0, spdbrk: (c) => c.sb > 0.02, stby: (c) => sw(c, `${N}ecm`) === 1, lbar_r: () => 0, lbar_g: (c) => c.bar, rec: (c) => sw(c, `${N}ecm`) === 3 && hot(c, 60000), xmit: (c) => sw(c, `${N}ecm`) === 4, aspj: () => 0, disp: () => 0, rcdr: (c) => sw(c, `${S}recmode`) === 2,
  sam: () => 0, aaa: () => 0, ai: (c) => hot(c, 40000), cw: (c) => aim(c).msl?.some((m) => m.in), aa: (c) => c.arm && c.mode === 'aa', ag: (c) => c.arm && c.mode === 'ag', emergjett: () => 0, ecmjett: () => 0,
  st_nose: (c) => c.gear > 0.98, st_left: (c) => c.gear > 0.98, st_right: (c) => c.gear > 0.98, st_half: (c) => flapsel(c) === 1, st_full: (c) => flapsel(c) === 2, st_flaps: (c) => c.flap > 0.1 && c.ias > 250, gearhandle: (c) => Math.abs(c.gear - (c.gearHandle ? 1 : 0)) > 0.02 || (c.gear < 0.02 && !c.wow && c.ias < 175 && c.alt < 7500 && c.vs < -250), st_ctr: () => 0, st_li: () => 0, st_ri: () => 0, st_lo: () => 0, st_ro: () => 0,
  hook: (c) => Math.abs((c.ctl.hookHandle ? 1 : 0) - c.hook) > 0.03, rwr_power: rwr, rwr_display: (c) => rwr(c), rwr_special: () => 0, rwr_offset: () => 0, rwr_bit: () => 0, aoa_slow: (c) => onspeed(c) && c.alpha > 8.6, aoa_on: (c) => onspeed(c) && Math.abs(c.alpha - 8.1) < 0.85, aoa_fast: (c) => onspeed(c) && c.alpha < 7.6,
};
const live = {
  [`${I}ias`]: (c) => c.ias, [`${I}alt100`]: (c) => ((c.alt % 1000) + 1000) % 1000, [`${I}alt1k`]: (c) => roll(c.alt, 1000), [`${I}alt10k`]: (c) => roll(c.alt, 10000), [`${I}vsi`]: (c) => clamp(c.vs, -6000, 6000), [`${I}pitch`]: (c) => clamp(c.pitch, -80, 80), [`${I}roll`]: (c) => c.roll, [`${I}slip`]: (c) => c.ball * 6, [`${I}radalt`]: (c) => (c.agl > 5000 ? 5200 : c.agl), [`${I}radbug`]: (c) => sw(c, `${N}radbug`) * 1000,
  [`${I}hyd1`]: (c) => psi(c.n2[0]), [`${I}hyd2`]: (c) => psi(c.n2[1]), [`${I}brake`]: (c) => psi(Math.max(...c.n2, 45)), [`${I}cabin`]: (c) => (c.alt < 8000 ? c.alt : 8000 + Math.max(0, c.alt - 24500) * 0.42), [`${I}voltu`]: (c) => (c.power ? 25 + 3 * c.gen : 16), [`${I}volte`]: (c) => (c.power ? 25 + 3 * c.gen : 16), [`${I}hours`]: (c) => (c.clock / 3600) % 12, [`${I}minutes`]: (c) => (c.clock / 60) % 60, [`${I}seconds`]: (c) => Math.floor(c.clock % 60),
  [`${I}thr_l`]: (c) => lever(c, 0), [`${I}thr_r`]: (c) => lever(c, 1), [`${I}stick_x`]: (c) => c.stick.roll * 14, [`${I}stick_y`]: (c) => -c.stick.pitch * 12,
  [`${S}gearhandle`]: (c) => (c.gearHandle ? 1 : 0), [`${S}hookhandle`]: (c) => (c.ctl.hookHandle ? 1 : 0), [`${S}batt`]: (c) => (c.ctl.battery === false ? 0 : 1), [`${S}apu`]: (c) => ((c.ctl.apu || 'off') !== 'off' ? 1 : 0), [`${S}landlight`]: (c) => (c.ctl.landLight ? 1 : 0), [`${S}strobe`]: (c) => (c.ctl.lights ? 2 : 1), [`${S}parkbrake`]: (c) => (c.ctl.parking ? 1 : 0), [`${S}arm`]: (c) => (c.arm ? 1 : 0), [`${S}flap`]: flapsel, [`${S}launchbar`]: (c) => (c.bar ? 1 : 0),
};
const roll = (v, k) => { const n = Math.floor(v / k), f = v / k - n, e = k === 1000 ? 0.9 : 0.99; return ((n % 10) + 10) % 10 + (f > e ? (f - e) / (1 - e) : 0); }, lever = (c, i) => ((c.ctl.engStates?.[i] ?? 'run') === 'off' ? -0.15 : c.throttle);
const liveRe = [[/^f18\/lamp\/(\w+)$/, (c, m) => (c.power && (sw(c, `${S}lighttest`) || LAMP[m[1]]?.(c)) ? 1 : 0)]];

// ---------------------------------------------------------------------------------------------------- displays
const GR = '#48f07e', WH = '#eafff0', DIM = '#1f7d42', BK = '#020604', CY = '#6fd8ff', YE = '#ffd84a';
const keys = (x, w, h, k) => { font(x, 20, 600); x.fillStyle = GR; const us = [0.17, 0.335, 0.5, 0.665, 0.83], vs = [0.83, 0.665, 0.5, 0.335, 0.17]; for (const [n, s, on] of k) { const i = (n - 1) % 5, a = Math.floor((n - 1) / 5), p = [[8, vs[i] * h, 'left'], [us[i] * w, 16, 'center'], [w - 8, vs[4 - i] * h, 'right'], [us[4 - i] * w, h - 14, 'center']][a]; text(x, s, p[0], p[1], p[2]); if (on) { const l = x.measureText(s).width + 10; x.strokeStyle = GR; x.lineWidth = 2; x.strokeRect(p[2] === 'left' ? p[0] - 5 : p[2] === 'right' ? p[0] - l + 5 : p[0] - l / 2, p[1] - 13, l, 26); } } };
const wipe = (x, w, h) => { x.fillStyle = BK; x.fillRect(0, 0, w, h); };
const PAGE = {
  menu(x, w, h) { wipe(x, w, h); keys(x, w, h, [[5, 'STORES'], [4, 'RDR ATTK'], [3, 'EW'], [2, 'HSI'], [1, 'ADI'], [11, 'FCS'], [12, 'ENG'], [13, 'CHKLST'], [18, 'MENU']]); font(x, 24, 600); text(x, 'TAC', w / 2, h * 0.42, 'center'); },
  stores(x, w, h, c) { wipe(x, w, h); x.strokeStyle = GR; x.lineWidth = 2; const X = w / 2; for (const s of [-1, 1]) { x.beginPath(); for (const [a, b] of [[0, 70], [16, 110], [20, 170], [44, 230], [170, 250], [170, 290], [50, 290], [46, 330], [90, 370], [90, 390], [20, 390], [0, 380]]) x.lineTo(X + s * a, b); x.stroke(); } const f = aim(c), a = f.ammo || {}; font(x, 21, 600); x.fillStyle = GR; text(x, `${a.gun ?? 578}`, X, 48, 'center'); text(x, c.arm ? 'ARM' : 'SAFE', X, h - 56, 'center'); if (a.ir) { for (const s of [-1, 1]) text(x, '9M', X + s * 176, 230, 'center'); } if (a.rdr) for (const s of [-1, 1]) text(x, '7M', X + s * 42, 350, 'center'); keys(x, w, h, [[18, 'MENU'], [15, 'GUN', f.sel === 'gun'], [6, 'A/A', c.mode === 'aa']]); },
  attack(x, w, h, c) { radar(x, w, h, c, { col: GR, dim: DIM, back: BK }); keys(x, w, h, [[18, 'MENU']]); },
  ew(x, w, h, c) { threats(x, w, h, c, { col: GR, dim: DIM, back: BK }); keys(x, w, h, [[18, 'MENU']]); },
  hsi(x, w, h, c, C) { wipe(x, w, h); mapPage(x, w / 2, h / 2, w * 0.36, c, { range: C.fg.s.hsirange || 40, col: GR, dim: DIM, size: 18 }); font(x, 20, 600); x.fillStyle = GR; text(x, `${Math.round(c.tas)}T`, 50, h - 64); text(x, `${Math.round(c.d?.r?.gs || 0)}G`, w - 50, h - 64, 'right'); if (c.wp.on) { text(x, `${pad(c.wp.brg, 3)}°/${c.wp.dist.toFixed(1)}`, 50, 52); } keys(x, w, h, [[18, 'MENU'], [15, `SCL/${C.fg.s.hsirange || 40}`]]); },
  adi(x, w, h, c) { const cx = w / 2, cy = h / 2, k = 5; x.save(); x.beginPath(); x.arc(cx, cy, w * 0.36, 0, 7); wipe(x, w, h); x.clip(); x.translate(cx, cy); x.rotate(-c.roll * DEG); x.fillStyle = '#6b7f86'; x.fillRect(-w, -h * 2 + c.pitch * k, 2 * w, h * 2); x.fillStyle = '#2a2420'; x.fillRect(-w, c.pitch * k, 2 * w, h * 2); x.strokeStyle = x.fillStyle = WH; x.lineWidth = 2; font(x, 18, 600); for (let p = -80; p <= 80; p += 10) { const y = (c.pitch - p) * k; if (Math.abs(y) > h * 0.36) continue; line(x, -46, y, 46, y); if (p) text(x, Math.abs(p), 54, y); } x.restore(); x.strokeStyle = GR; x.lineWidth = 3; line(x, cx - 60, cy, cx - 20, cy, cx + 20, cy, cx + 60, cy, cx, cy - 6, cx, cy + 6); keys(x, w, h, [[18, 'MENU']]); },
  fcs(x, w, h, c) { wipe(x, w, h); font(x, 20, 600); x.fillStyle = GR; const e = Math.round(clamp(-c.stick.pitch * 12, -24, 10)), a = Math.round(c.stick.roll * 15), r = Math.round(c.stick.yaw * 20), f = Math.round(c.flap * 45); [['LEF', f ? 12 : Math.round(clamp(c.alpha, 0, 30))], ['TEF', f], ['AIL', a], ['RUD', r], ['STAB', e]].forEach(([n, v], i) => { const y = 110 + i * 54; text(x, n, w / 2, y, 'center'); text(x, Math.abs(v), w / 2 - 90, y, 'right'); text(x, Math.abs(v), w / 2 + 90, y); }); keys(x, w, h, [[18, 'MENU'], [6, 'FCS', true]]); },
  eng(x, w, h, c) { wipe(x, w, h); font(x, 22, 600); x.fillStyle = GR; text(x, 'LEFT', 150, 70, 'center'); text(x, 'RIGHT', w - 110, 70, 'center'); [['N1 RPM', c.n1], ['N2 RPM', c.n2], ['EGT', c.egt], ['FF', c.ff], ['NOZ POS', [c.nozzle * 100, c.nozzle * 100]], ['OIL PRESS', c.oil]].forEach(([n, v], i) => { const y = 116 + i * 46; text(x, n, w / 2, y, 'center'); text(x, Math.round(v[0]), 150, y, 'center'); text(x, Math.round(v[1]), w - 110, y, 'center'); }); keys(x, w, h, [[18, 'MENU']]); },
  chk(x, w, h, c) { wipe(x, w, h); font(x, 21, 600); x.fillStyle = GR; ['CHECKLIST', c.gear > 0.5 ? 'LAND' : 'T.O.', 'HOOK', 'WING', 'FLAPS', 'TRIM', 'HARNESS', 'ANTISKID', 'SEAT ARMED'].forEach((s, i) => text(x, s, 70, 66 + i * 38)); text(x, `A/C WT ${Math.round((23700 + c.fuel) / 10) * 10}`, 70, h - 60); keys(x, w, h, [[18, 'MENU']]); },
};
const KEY = { menu: { 5: 'stores', 4: 'attack', 3: 'ew', 2: 'hsi', 1: 'adi', 11: 'fcs', 12: 'eng', 13: 'chk' } };
const FIRST = { ddil: 'fcs', ddir: 'attack', mpcd: 'hsi' };
const show = (n) => (x, w, h, c, C) => (PAGE[C.fg.s['page_' + n] || FIRST[n]] || PAGE.menu)(x, w, h, c, C);
// engine and fuel display: three windows (engines | fuel, time)
// (three windows in 560 x 346 points: engines x 0-254, fuel x 387-560 above, time below)
function ifei(x, w, h, c) {
  const hms = (t) => `${pad(Math.floor(t / 3600), 2)}:${pad(Math.floor(t / 60) % 60, 2)}:${pad(Math.floor(t) % 60, 2)}`, lb = (v) => Math.round(v / 10) * 10;
  wipe(x, w, h); x.fillStyle = '#ecfff2'; [['RPM', c.n2, 1, 30], ['TEMP', c.egt, 1, 76], ['FF X100', c.ff, 0.01, 122], ['OIL', c.oil, 1, 308]].forEach(([n, v, k, y]) => { font(x, 14, 600); text(x, n, 127, y, 'center'); font(x, 34, 600); text(x, Math.round(v[0] * k), 92, y, 'right'); text(x, Math.round(v[1] * k), 236, y, 'right'); });
  x.strokeStyle = '#ecfff2'; for (const s of [0, 1]) { const X = s ? 228 : 26, d = s ? -1 : 1, Y = 176; x.lineWidth = 1.6; for (let i = 0; i < 6; i++) { const a = i * 18 * DEG; line(x, X + d * Math.cos(a) * 58, Y + Math.sin(a) * 58, X + d * Math.cos(a) * 66, Y + Math.sin(a) * 66); } const a = clamp(c.nozzle, 0, 1) * 90 * DEG; x.lineWidth = 4; line(x, X, Y, X + d * Math.cos(a) * 54, Y + Math.sin(a) * 54); }
  font(x, 14, 600); text(x, 'NOZ', 127, 196, 'center'); text(x, 'BINGO', 474, 128, 'center'); font(x, 35, 600); text(x, lb(c.fuel), 526, 36, 'right'); text(x, lb(Math.min(c.fuel, 10810)), 526, 88, 'right'); text(x, sw(c, 'bingo') || 2500, 526, 162, 'right'); font(x, 18, 600); text(x, 'T', 546, 36, 'center'); text(x, 'I', 546, 88, 'center'); font(x, 29, 600); text(x, hms(c.clock), 544, 260, 'right');
}
// (640 x 380 points: scratch pad above, five options on the right, the channels of both radios in the lower corners)
function ufc(x, w, h, c) {
  wipe(x, w, h); x.fillStyle = '#5cff7a'; font(x, 38, 600); const o = c.ufc || {}, ch = (k) => { const v = Math.round(sw(c, N + k) * 24); return v < 20 ? v + 1 : 'GMCS '[v - 20]; }; text(x, o.pad || '', 296, 26, 'right'); [26, 108, 190, 272, 355].forEach((y, i) => text(x, o.opt?.[i] || '', 410, y)); text(x, ch('comm1'), 22, 355, 'center'); text(x, ch('comm2'), 618, 355, 'center');
}

// ---------------------------------------------------------------------------------------------------- switches
const pulse = (C, p, ms = 200) => { C.fg.s[p] = 1; setTimeout(() => (C.fg.s[p] = 0), ms); };
const hooks = {
  [`${S}gearhandle`]: (C) => { C.ctl.gear?.(); return false; }, [`${S}hookhandle`]: (C) => { C.ctl.hook?.(); return false; }, [`${S}batt`]: (C, v) => { if (!!v !== (C.c.ctl.battery !== false)) C.ctl.battery?.(); return false; }, [`${S}apu`]: (C) => { C.ctl.apu?.(); return false; }, [`${S}landlight`]: (C) => { C.ctl.landLight?.(); return false; }, [`${S}strobe`]: (C) => { C.ctl.lights?.(); return false; }, [`${S}parkbrake`]: (C) => { C.ctl.parking?.(); return false; },
  [`${S}arm`]: (C, v) => { C.state.masterArm = !!v; C.ctl.masterArm?.(!!v); return false; }, [`${S}flap`]: () => false, [`${S}launchbar`]: () => false, [`${S}canopy`]: (C, v) => { if (v) C.ctl.canopy?.(); C.fg.s[`${S}canopy`] = v; setTimeout(() => (C.fg.s[`${S}canopy`] = 0), 600); },
  [`${S}crank`]: (C, v) => { if (v) C.ctl.engineSw?.(v < 0 ? 0 : 1); C.fg.s[`${S}crank`] = v; setTimeout(() => (C.fg.s[`${S}crank`] = 0), 1200); }, [`${S}lighttest`]: (C, v) => v,
};
// a key: its work, then it comes up again
function press(C, n) {
  const c = C.c, s = C.fg.s, r = /^(ddil|ddir|mpcd)_(\d+)$/.exec(n);
  if (r) { const q = 'page_' + r[1], p = s[q] || FIRST[r[1]], to = KEY[p]?.[r[2]]; if (+r[2] === 18) s[q] = 'menu'; else if (to) s[q] = to; else if (p === 'hsi' && +r[2] === 15) s.hsirange = { 10: 20, 20: 40, 40: 80, 80: 160, 160: 10 }[s.hsirange || 40]; } else if (n === 'mcaution') c.ack = c.sig; else if (n === 'aa' || n === 'ag') c.mode = c.mode === n ? '' : n;
  else if (n === 'ufc_ap') c.ufc = { pad: '', opt: ['ATTH', 'HSEL', 'BALT', 'RALT', ''] }; else if (n === 'ufc_on') C.ctl.apToggle?.(); else if (/^ufc_\d$/.test(n)) (c.ufc ||= {}).pad = ((c.ufc.pad || '') + n.slice(4)).slice(-7); else if (n === 'ufc_clr') c.ufc = {}; else if (n === 'ifei_up' || n === 'ifei_down') s.bingo = clamp((s.bingo || 2500) + (n === 'ifei_up' ? 100 : -100), 0, 20000);
  else if ((n === 'fire_l' || n === 'fire_r')) { const i = n === 'fire_l' ? 0 : 1; if ((c.ctl.engStates?.[i] ?? 'off') !== 'off') C.ctl.engineSw?.(i); } else if (n === 'apufire' && (c.ctl.apu || 'off') !== 'off') C.ctl.apu?.(); else if (n === 'rwr_power') s.rwr_on = s.rwr_on === -1 ? 0 : -1;
}

// what the mouse says: [name, words for the positions, first position]
const W = {
  crank: ['ENG CRANK (marş)', ['SOL', 'OFF', 'SAĞ'], -1], apu: ['APU', AF], probe: ['İkmal borusu (PROBE)', ['EMERG EXTD', 'RETRACT', 'EXTEND'], -1], wtank: ['Kanat tankları', ['STOP', 'NORM', 'ORIDE']], ctank: ['Orta tank', ['STOP', 'NORM', 'ORIDE']], dump: ['Yakıt boşaltma (DUMP)', AF], gain: ['FCS GAIN', ['NORM', 'ORIDE']], ils: ['ILS kanalı', ['UFC', 'MAN']], iffmaster: ['IFF MASTER', ['NORM', 'EMERG']], mode4: ['IFF MODE 4', ['OFF', 'DIS', 'DIS/AUD']], crypto: ['CRYPTO', ['ZERO', 'NORM', 'HOLD']], relay: ['RELAY', ['PLAIN', 'OFF', 'CIPHER']], gxmt: ['G XMT', ['COMM 2', 'OFF', 'COMM 1']],
  obogs: ['OBOGS (oksijen)', AF], hydisol: ['HYD ISOL', ['NORM', 'ORIDE']], mc: ['Görev bilgisayarı (MC)', ['1 OFF', 'NORM', '2 OFF']], antcomm: ['COMM 1 anteni', ['UPPER', 'AUTO', 'LOWER']], antiff: ['IFF anteni', ['UPPER', 'BOTH', 'LOWER']], antspare: ['Yedek şalter', AF], wingfold: ['İç kanat tankı', ['NORM', 'INHIBIT']], strobe: ['Dış ışıklar (STROBE)', ['DIM', 'OFF', 'BRT']], firetest: ['Yangın testi', ['TEST A', 'NORM', 'TEST B'], -1], hookbypass: ['HOOK BYPASS', ['FIELD', 'CARRIER']], landlight: ['İniş / taksi farı', AF], antiskid: ['Kayma önleyici (ANTI SKID)', AF], flap: ['FLAPS', ['AUTO', 'HALF', 'FULL']], launchbar: ['Fırlatma çubuğu (LAUNCH BAR)', ['RETRACT', 'EXTEND']],
  arm: ['MASTER ARM', ['SAFE', 'ARM']], ircool: ['IR COOL', ['OFF', 'NORM', 'ORIDE']], spin: ['SPIN', ['NORM', 'RCVY']], reject: ['HUD sembolleri', ['NORM', 'REJ 1', 'REJ 2']], daynight: ['HUD', ['DAY', 'NIGHT']], altsource: ['HUD irtifası', ['BARO', 'RDR']], video: ['HUD görüntüsü', ['OFF', 'VID', 'W/B']], att: ['ATT kaynağı', ['INS', 'AUTO', 'STBY']], hdg: ['HDG', ['SOL', '', 'SAĞ'], -1], crs: ['CRS', ['SOL', '', 'SAĞ'], -1], record: ['Kayıt kaynağı', ['HUD', 'L DDI']], recmode: ['Video kaydı', ['MAN', 'OFF', 'AUTO']], dispenser: ['DISPENSER', ['OFF', 'ON', 'BYPASS']], auxrel: ['AUX REL', ['NORM', 'ENABLE']],
  pitot: ['Pitot ısıtma', ['AUTO', 'ON']], antiice: ['Motor buz önleme', ['TEST', 'OFF', 'ON'], -1], cabinpress: ['Kabin basıncı', ['NORM', 'DUMP', 'RAM/DUMP']], ecsmode: ['ECS MODE', ['AUTO', 'MAN', 'OFF/RAM']], wshield: ['Ön cam', ['RAIN', 'OFF', 'ANTI ICE'], -1], lgen: ['Sol jeneratör', ['OFF', 'NORM']], rgen: ['Sağ jeneratör', ['OFF', 'NORM']], batt: ['Akü (BATT)', ['ORIDE', 'OFF', 'ON'], -1], flir: ['FLIR', ['OFF', 'STBY', 'ON']], ltd: ['LTD/R', ['SAFE', 'ARM']], nflr: ['LST/NFLR', AF], nitemode: ['Işık modu', ['DAY', 'NITE', 'NVG']], lighttest: ['Lamba testi', ['OFF', 'TEST']], avcool: ['AV COOL', ['NORM', 'EMERG']],
  extpwr: ['Yer elektriği (EXT PWR)', ['OFF', 'NORM', 'RESET'], -1], gndpwr1: ['GND PWR 1', ['B ON', 'AUTO', 'A ON'], -1], gndpwr2: ['GND PWR 2', ['B ON', 'AUTO', 'A ON'], -1], gndpwr3: ['GND PWR 3', ['B ON', 'AUTO', 'A ON'], -1], gndpwr4: ['GND PWR 4', ['B ON', 'AUTO', 'A ON'], -1], gentie: ['GEN TIE', ['RESET', 'NORM']], nuc: ['NUC WPN', ['DISABLE', 'ENABLE']], fcsbit: ['FCS BIT', AF], canopy: ['Kanopi', ['KAPAT', 'DUR', 'AÇ'], -1], parkbrake: ['Park freni', ['BIRAKILDI', 'ÇEKİLDİ']], foldhandle: ['Kanat katlama', ['SPREAD', 'FOLD']], gearhandle: ['İniş takımı kolu', ['YUKARI', 'AŞAĞI']], hookhandle: ['Kuyruk kancası', ['YUKARI', 'AŞAĞI']], adf: ['ADF', ['2', 'OFF', '1'], -1],
};
const V = {
  rudtrim: 'RUD TRIM', ilschan1: 'ILS kanalı', ilschan2: 'ILS kanalı', oxyflow: 'Oksijen akışı', formation: 'Formasyon ışıkları', position: 'Seyir ışıkları', hudbrt: 'HUD parlaklığı', hudbal: 'HUD dengesi', ifeibrt: 'IFEI parlaklığı', cabtemp: 'Kabin sıcaklığı', suittemp: 'Elbise sıcaklığı', temp3: 'Hava ayarı', flood: 'Aydınlatma (FLOOD)', warnlt: 'Uyarı ışıkları', chartlt: 'Harita ışığı', consoles: 'Konsol ışığı', instlt: 'Gösterge ışığı', kymode: 'KY-58 MODE', kyvol: 'KY-58 VOLUME', kyfill: 'KY-58 FILL', kypower: 'KY-58 POWER', hmd: 'HMD', vol1: 'COMM 1 sesi', vol2: 'COMM 2 sesi', ufcbrt: 'UFC parlaklığı', blacklevel: 'BLK LVL', aoabrt: 'AOA ışıkları', ddir_brt: 'Sağ ekran parlaklığı', ddir_cont: 'Sağ ekran kontrastı', ddil_brt: 'Sol ekran parlaklığı', ddil_cont: 'Sol ekran kontrastı', rwrint: 'RWR parlaklığı', rwrvol: 'RWR sesi',
  v_vox: 'VOX', v_ics: 'ICS sesi', v_rwrtone: 'RWR sesi', v_wpn: 'WPN sesi', v_midsb: 'MIDS B sesi', v_midsa: 'MIDS A sesi', v_tcn: 'TACAN sesi', v_aux: 'AUX sesi',
};
const T = { bleed: ['BLEED AIR', ['R OFF', 'OFF', 'L OFF', 'NORM']], ecm: ['ECM', ['OFF', 'STBY', 'BIT', 'REC', 'XMIT']], radar: ['Radar', ['OFF', 'STBY', 'OPR', 'EMERG']], ins: ['INS', ['OFF', 'CV', 'GND', 'NAV', 'IFA', 'GYRO', 'GB', 'TEST']], ddil_mode: ['Sol ekran', ['OFF', 'NIGHT', 'DAY']], ddir_mode: ['Sağ ekran', ['OFF', 'NIGHT', 'DAY']], rwrmode: ['RWR DIS TYPE', ['N', 'I', 'A', 'U', 'F']], seljett: ['SELECT JETT', ['L FUS MSL', 'SAFE', 'R FUS MSL', 'RACK LCHR', 'STORES']] };
const KN = {
  aa: 'A/A modu', ag: 'A/G modu', apufire: 'APU FIRE', fire_l: 'Sol motor FIRE (yakıtı keser)', fire_r: 'Sağ motor FIRE (yakıtı keser)', mcaution: 'MASTER CAUTION (onayla)', extgh: 'FIRE EXTGH', emergjett: 'EMERG JETT', ecmjett: 'ECM JETT', jett: 'Seçili yükü bırak (JETT)', downlock: 'DOWN LOCK ORIDE', wtonesil: 'WARN TONE SIL', fcsreset: 'FCS RESET', totrim: 'T/O TRIM', ifei_mode: 'IFEI MODE', ifei_qty: 'IFEI QTY', ifei_up: 'BINGO artır', ifei_down: 'BINGO azalt', ifei_zone: 'IFEI ZONE', ifei_et: 'IFEI ET (süre)', st_ctr: 'Orta istasyon', st_li: 'Sol iç istasyon', st_ri: 'Sağ iç istasyon', st_lo: 'Sol dış istasyon', st_ro: 'Sağ dış istasyon', rwr_power: 'RWR POWER', rwr_display: 'RWR DISPLAY', rwr_special: 'RWR SPECIAL', rwr_offset: 'RWR OFFSET', rwr_bit: 'RWR BIT',
  ufc_ap: 'UFC: A/P', ufc_iff: 'UFC: IFF', ufc_tcn: 'UFC: TCN', ufc_ils: 'UFC: ILS', ufc_dl: 'UFC: D/L', ufc_bcn: 'UFC: BCN', ufc_on: 'UFC: ON/OFF', ufc_clr: 'UFC: CLR', ufc_ent: 'UFC: ENT', ufc_ip: 'UFC: I/P', ufc_emcon: 'EMCON', mpcd_day_dn: 'AMPCD NIGHT', mpcd_day_up: 'AMPCD DAY', mpcd_sym_dn: 'AMPCD SYM −', mpcd_sym_up: 'AMPCD SYM +', mpcd_gain_dn: 'AMPCD GAIN −', mpcd_gain_up: 'AMPCD GAIN +', mpcd_cont_dn: 'AMPCD CONT −', mpcd_cont_up: 'AMPCD CONT +',
};
const chan = (v) => { const i = Math.round(v * 24); return i < 20 ? String(i + 1) : ['G', 'M', 'C', 'S', ''][i - 20]; };
for (const d of ['ddil', 'ddir', 'mpcd']) for (let i = 1; i <= 20; i++) KN[`${d}_${i}`] = `${{ ddil: 'Sol ekran', ddir: 'Sağ ekran', mpcd: 'Orta ekran' }[d]} tuş ${i}`; for (let i = 0; i < 10; i++) KN[`ufc_${i}`] = `UFC: ${i}`; for (let i = 1; i < 6; i++) KN[`ufc_o${i}`] = `UFC seçenek ${i}`;
const labels = {
  ...Object.fromEntries(Object.entries(W).map(([k, v]) => [S + k, v])), ...Object.fromEntries(Object.entries(V).map(([k, v]) => [N + k, [v, PC]])), ...Object.fromEntries(Object.entries(T).map(([k, v]) => [N + k, v])), ...Object.fromEntries(Object.entries(KN).map(([k, v]) => [K + k, [v]])),
  ...Object.fromEntries(['antspare', 'gain', 'gentie', 'spin'].map((k) => [G + k, ['Kapak', AF]])), [`${N}comm1`]: ['COMM 1 kanalı', chan], [`${N}comm2`]: ['COMM 2 kanalı', chan], [`${N}radbug`]: ['Alçak irtifa uyarısı', (v) => `${Math.round(v * 1000)} ft`],
};

const lamp = (c, k) => sw(c, N + k);
export const PIT = {
  id: 'f18', url: 'assets/models/f18_pit.glb', live, liveRe, defaults: D, hooks, labels,
  light: { gain: 2.4, soft: 0.5, floor: 0.03 }, surfaces: [[/f18_pit/, 'plastic', { bump: 0.05, rough: 0.62 }]],
  // lettering lit from behind in the green of the night filters, green floods over the consoles
  glow: { hex: 0x9dffb4, day: 0, night: 0.55 }, dimmer: (C) => lamp(C.c, 'instlt') + 0.03, paint(m) { if (m.map) { m.userData.glowMask = true; m.userData.back = 1; } return m; },
  lamps: [-1, 1].map((s) => ({ p: [s * 0.42, 1.0, -3.95], range: 1.1, hex: 0xbfffd0, dir: [s * -0.25, -0.85, 0.35], cone: 0.2, night: 0.16, level: (C) => lamp(C.c, 'flood') })).concat([{ p: [0, 1.16, -3.95], range: 1.2, hex: 0xbfffd0, dir: [0, -0.6, -0.8], cone: 0.4, night: 0.12, level: (C) => lamp(C.c, 'flood') }]),
  hud: { obj: /\|hud-pane$/, style: 'navy', scale: 1, tint: [0.94, 0.985, 0.955], hex: 0x010503, env: 0.25 },
  screens: {
    ddil: { obj: /\|f18_ddil$/, px: [480, 480], hz: 12, tube: 0x020403, on: (c) => sw(c, `${N}ddil_mode`) > 0, draw: show('ddil') }, ddir: { obj: /\|f18_ddir$/, px: [480, 480], hz: 15, tube: 0x020403, on: (c) => sw(c, `${N}ddir_mode`) > 0, draw: show('ddir') }, mpcd: { obj: /\|f18_mpcd$/, px: [480, 476], hz: 12, tube: 0x020403, draw: show('mpcd') },
    ifei: { obj: /\|f18_ifei$/, px: [560, 346], hz: 5, tube: 0x040504, on: (c) => sw(c, `${N}ifeibrt`) > 0.02, draw: ifei }, ufc: { obj: /\|f18_ufc$/, px: [640, 380], hz: 6, tube: 0x020302, on: (c) => sw(c, `${N}ufcbrt`) > 0.02, draw: ufc }, rwr: { obj: /\|f18_rwr$/, px: [360, 360], hz: 8, tube: 0x020403, on: rwr, draw: (x, w, h, c) => threats(x, w, h, c, { col: GR, dim: DIM, back: BK, cm: false }) },
  },
  changed(C, p, v) { if (v === 1 && p.startsWith(K)) { press(C, p.slice(K.length)); pulse(C, p); } if (/^f18\/sw\/(hdg|crs|adf|firetest)$/.test(p) && v) setTimeout(() => (C.fg.s[p] = 0), 400); },
  tick(C, dt, s) {
    const c = C.c; c.arm = C.state.masterArm; c.bar = !!s.cat; c.mode ??= 'aa';
    const on = Object.keys(CAUT).filter((k) => CAUT[k](c)); c.sig = on.join(); if (c.sig !== c.old && on.some((k) => !(c.old || '').split(',').includes(k))) c.ack = null; c.old = c.sig; c.master = c.power && on.length > 0 && c.ack !== c.sig && c.ack === null;
  },
  setup(C) {
    // throttles: drag forward / back
    const by = new Map(); for (const o of C.rig.find(/\|thr_[lr]$/)) if (o.part) { if (!by.has(o.part)) by.set(o.part, new THREE.Box3()); by.get(o.part).union(o.box); }
    for (const [part, box] of by) { box.min.y += (box.max.y - box.min.y) * 0.35; C.zones.push({ key: 'throttle', obj: 'throttle', part, box, size: box.getSize(new THREE.Vector3()), mid: box.getCenter(new THREE.Vector3()), cmds: [], kind: 'drag', drag: (dx, dy) => C.ctl.throttle?.((-dy + dx * 0.3) / 260), label: (Q) => `Gaz kolları: ${Q.c.throttle > 0.8 ? 'art yakıcı' : `%${Math.round((Q.c.throttle / 0.78) * 100)}`}` }); }
  },
};

export class F18Cockpit extends JetCockpit { constructor(o) { super(o, { ...PIT, cg: o.cg }); } }
void CY; void YE; void ring;
