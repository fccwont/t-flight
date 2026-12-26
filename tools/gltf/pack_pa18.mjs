// Piper PA-18-150 Super Cub (FlightGear "J3Cub", variant PA-18; GPL) -> assets/models/pa18.glb (exterior) + pa18_pit.glb (cabin, panel,
// instruments, seats, sticks) + LICENSE files + assets/liveries/pa18/<id>/pa18paint.jpg.
// The variant logic of the source (J-3 / PA-18, tyres, floats, skis, glass sides, FG1000, damage) is resolved with fixed settings
// (pack_pa18_fix.mjs); what is left is split into an outer shell and a cabin. Both files stay in the source's own frame (FG axes, origin near
// the wing's leading edge): PA18Aircraft.js places them on the flight model's wheels.
// Changes: the used parts of the 4096 px sheet laid out again on smaller sheets, the cowling unwrapped anew; the present paints carried over from
// the drawings of the older FlightGear Piper-PA-18 (paints by Brett Harrison; pack_pa18_paint.mjs); attitude indicator from the same project's
// FGAddon archive; compass of the source's J-3 set on the glareshield; gauge faces, panel lettering and placards redrawn for a PA-18-150
// (pack_pa18_art.mjs); deck between panel and windscreen closed; panel sheet meshed finer; daylight of the cabin baked per vertex (cabinlight.mjs).
// Source: _dbg/fgga/J3Cub, _dbg/pa18w/dl_ai (attitude indicator), _dbg/fgga/Piper-PA-18 (paints).
// Usage: node tools/gltf/pack_pa18.mjs [--art] [--ext] [--paint] [--pit] [--light [--rays 32 --bounces 3]] [--lic] [--install]
//        (none = all but --install). Everything is written to _dbg/pa18w/out; --install copies it into assets/.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseAC } from './fgac.mjs';
import { FIX } from './pack_pa18_fix.mjs';
import { readModel, writeAC, objects, islands, packRects, simplify, fg, newell, tri, repage, mergeMats, settle, litBehind } from './pack_pa18_lib.mjs';
import { SCALE, PLACARDS, drawDials, drawPanel, drawSmall, drawPlacards } from './pack_pa18_art.mjs';
import { trace, bake, shade, airbrush, unbolt, flat, paintOne, cover, spread } from './pack_pa18_paint.mjs';
import { io, remesh, evenLight, packNormals, smoothNormals, meshNodes } from './pack_cap10_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), req = createRequire(path.join(ROOT, 'tools/gltf/x.js')), sharp = req('sharp'), { prune } = req('@gltf-transform/functions');
const J3 = path.join(ROOT, '_dbg/fgga/J3Cub'), OLD = path.join(ROOT, '_dbg/fgga/Piper-PA-18/Models'), WORK = path.join(ROOT, '_dbg/pa18w/src'), MOD = path.join(WORK, 'Models'), INT = path.join(MOD, 'Interior');
const flags = process.argv.filter((a) => /^--(art|ext|paint|pit|light|lic)$/.test(a)), on = (n) => (flags.length ? flags.includes('--' + n) : !process.argv.includes('--install'));
const LIC = 'GPL-3.0, FlightGear J3Cub / PA-18 (David Megginson, Jim Wilson, Don Lavelle, Erik Hofman, Anders Gidenstam, Gilberto Agostinho, Wayne Bragg and the c172p team), modified for T-Flight';
export const S = 4096;

// ---- parts: the outer shell and the cabin, both resolved
const PIT = /_interior|^(aileron_cable_centre|bulkhead_.*|cabin_.*|door_handle|floor_lever.*|roof_strut.*|rudderpedal.*|brake_(rear|front).*|screen_strut.*|seat_.*|spar(_shadowed)?|stick_.*|throttle_.*|trim_.*|window_handle|AltStaticAir|carb_heat.*|firewalls_p18|flap_handle.*|fuel_(ball|fuel|guage|selector).*|glass_p18|mixture.*|panel_screws.*|primer.*|nose_strut.*)$/;
const NONE = /^(tie_down|window_l_1_interior_glass|landinglight2|.*_0_interior$|screen_interior|window_top_interior)/; // (inner panes: the outer glass alone is drawn)
export const GLASS = /^(screen|window_(l|r|rear_l|rear_r)_0|window_top|landinglightcover_p18)$/;
export function parts() {
  const mats = [], out = [], src = {};
  for (const f of ['J3Cub', 'PA-18']) {
    const m = readModel(path.join(MOD, f + '.xml'), WORK, 'J3Cub', FIX), ac = parseAC(m.ac), base = mats.length; for (const w of ac.mats) if (w.name === 'metal_wires') w.rgb = [0.55, 0.553, 0.56]; mats.push(...ac.mats); src[f] = m; // (its bare fittings are lilac)
    for (const { o, loc } of objects(ac)) {
      if (m.gone.has(o.name) || src['J3Cub'].gone.has(o.name) || NONE.test(o.name)) continue;
      out.push({ pit: PIT.test(o.name), o: { type: 'poly', name: o.name, loc: [0, 0, 0], texture: o.texture, texrep: [1, 1], texoff: [0, 0], crease: o.crease, kids: [], verts: o.verts.map((v) => v.map((x, k) => x + loc[k])), surfs: o.surfs.map((s) => ({ flags: s.flags, mat: s.mat + base, refs: s.refs.map((r) => [r[0], r[1] * o.texrep[0] + o.texoff[0], r[2] * o.texrep[1] + o.texoff[1]]) })) }, loc: [0, 0, 0] });
    }
  }
  return { mats, all: out, src };
}
const world = (mats, objs) => ({ mats, roots: [{ type: 'world', name: '', loc: [0, 0, 0], texrep: [1, 1], texoff: [0, 0], crease: 61, verts: [], surfs: [], kids: objs }] });

// ---- objects moved from the 4096 px sheet onto a tight one; returns the layout for painting. groups: [{ objs, only(o, s), virt }]: each group gets
// texels of its own even where the source shares them; virt: the corners already belong to a new unwrapping, nothing is cut from the source
export function layout(groups, W, H, { pad = 3, k = null, weight = () => 1 } = {}) {
  const at = new Map(), rects = []; for (const g of groups) { const I = islands(g.objs, S, pad, g.only); for (const r of I.rects) { r.k = 0; r.virt = !!g.virt; rects.push(r); } for (const { o } of g.objs) for (const s of o.surfs) { const e = I.at.get(s); if (e) { at.set(s, e); e.r.k = Math.max(e.r.k, weight(o.name)); } } }
  const order = [(a, b) => b.w * b.h * b.k ** 2 - a.w * a.h * a.k ** 2, (a, b) => b.h * b.k - a.h * a.k, (a, b) => Math.max(b.w, b.h) * b.k - Math.max(a.w, a.h) * a.k, (a, b) => b.w * b.k - a.w * a.k]; let best = null;
  for (const cmp of order) for (const flat of [0, 1]) { const L = [...rects].sort(cmp), fit = (m) => packRects(L, W, H, m, flat) != null; let scale = k; if (!scale) { let lo = 0.2, hi = 1.5; for (let i = 0; i < 13; i++) { const m = (lo + hi) / 2; fit(m) ? (lo = m) : (hi = m); } scale = Math.min(1, lo); } if ((!best || scale > best.scale + 1e-3) && fit(scale)) best = { L, flat, scale }; }
  if (!best) throw Error('sheet too small'); packRects(best.L, W, H, best.scale, best.flat);
  for (const [s, e] of at) { const r = e.r; s.refs.forEach((q, i) => { q[1] = (r.X + ((e.P[i][0] - r.x) * r.W) / r.w) / W; q[2] = 1 - (r.Y + ((e.P[i][1] - r.y) * r.H) / r.h) / H; }); }
  return { rects, W, H, scale: best.scale };
}
// a 4096 px source picture cut and set again into that layout -> raw rgb
export async function compose(L, file, bg) {
  const im = sharp(file, { limitInputPixels: false }).removeAlpha(), raw = await im.raw().toBuffer(), parts = [];
  for (const r of L.rects) if (!r.virt) parts.push({ input: await sharp(raw, { raw: { width: S, height: S, channels: 3 } }).extract({ left: r.x, top: r.y, width: r.w, height: r.h }).resize(r.W, r.H, { fit: 'fill', kernel: 'lanczos3' }).png({ compressionLevel: 1 }).toBuffer(), left: r.X, top: r.Y });
  const { data, info } = await sharp({ create: { width: L.W, height: L.H, channels: 3, background: bg } }).composite(parts).raw().toBuffer({ resolveWithObject: true }); if (info.channels === 3) return data;
  const out = Buffer.alloc(L.W * L.H * 3); for (let i = 0, j = 0; i < data.length; i += 4) { out[j++] = data[i]; out[j++] = data[i + 1]; out[j++] = data[i + 2]; } return out; // (composite adds an alpha channel)
}

// ---- small XML pieces. The converter runs with --fgtree: a later animation of the same object sits inside the earlier one
const names = (l) => l.map((n) => `<object-name>${n}</object-name>`).join(''), v3 = (t, p, m = '-m') => `<${t}><x${m}>${p[0]}</x${m}><y${m}>${p[1]}</y${m}><z${m}>${p[2]}</z${m}></${t}>`;
const line = (a, b) => `<axis><x1-m>${a[0]}</x1-m><y1-m>${a[1]}</y1-m><z1-m>${a[2]}</z1-m><x2-m>${b[0]}</x2-m><y2-m>${b[1]}</y2-m><z2-m>${b[2]}</z2-m></axis>`, table = (t) => `<interpolation>${t.map(([a, b]) => `<entry><ind>${a}</ind><dep>${b}</dep></entry>`).join('')}</interpolation>`;
export const anim = (type, objs, prop, how, c, a) => `<animation><type>${type}</type>${names(objs)}<property>${prop}</property>${Array.isArray(how) ? table(how) : `<factor>${how}</factor>`}${c ? v3('center', c) : ''}${Array.isArray(a[0]) ? line(...a) : v3('axis', a, '')}</animation>\n`;
export const DOOR = [[0, 0], [0.5, 0], [1, -130]], FLIP = [[0, 0], [0.12, 0], [0.6, 89]], HANDLE = [[0, 0], [0.12, 90], [1, 90]], DC = [0.17, 0.352, -0.823], WC = [0.55, 0.352, -0.025];
const convert = (args) => execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/pa18w/src', '--acdir', 'J3Cub', '--fgtree', ...args, '--license', LIC], { cwd: ROOT, stdio: 'inherit' });

function prepare() {
  if (fs.existsSync(path.join(MOD, 'PA-18.ac'))) return; fs.mkdirSync(path.join(MOD, 'Liveries'), { recursive: true });
  for (const f of fs.readdirSync(path.join(J3, 'Models'))) if (/\.(ac|xml|png)$/.test(f) && f !== 'texture1000.png') fs.copyFileSync(path.join(J3, 'Models', f), path.join(MOD, f));
  fs.cpSync(path.join(J3, 'Models/Interior'), INT, { recursive: true }); for (const n of ['default', 'cream', 'red', 'tahoe', 'blue']) fs.copyFileSync(path.join(J3, `Models/Liveries/${n}-texture.png`), path.join(MOD, `Liveries/${n}-texture.png`));
  fs.mkdirSync(path.join(INT, 'ai'), { recursive: true }); for (const f of ['ai.png', 'ai_pa18.ac', 'ai_pa18.xml']) fs.copyFileSync(path.join(ROOT, '_dbg/pa18w/dl_ai', f), path.join(INT, 'ai', f));
}

// ====================================================================================================== exterior
export const EW = 4096, EH = 2048;
// the cowling gets an unwrapping of its own (cylinder about the thrust line + front view): the source's is coarse and skewed there
function unwrapNose(q) {
  const D = 640 / S, R = 0.42, ZC = -0.66, src = new Map();
  for (const s of q.o.surfs) {
    if (s.flags & 15) continue; const P = s.refs.map((r) => fg(q.o.verts[r[0]], q.loc)), n = newell(P); if (!n) continue; const c = [0, 1, 2].map((k) => P.reduce((a, p) => a + p[k], 0) / P.length), l = Math.hypot(c[1], c[2] - ZC) || 1, front = n[0] < -0.75 && c[0] < -1.2; if (!front && (c[1] * n[1] + (c[2] - ZC) * n[2]) / l < 0.1) continue; // (inner lips keep the old corners)
    src.set(s, s.refs.map((r) => [r[1], r[2]])); const a0 = Math.atan2(c[1], c[2] - ZC); s.refs.forEach((r, i) => { const p = P[i]; if (front) { r[1] = 0.55 + (p[1] + 0.35) * D; r[2] = 1 - (0.02 - p[2] * D); return; } let a = Math.atan2(p[1], p[2] - ZC); while (a - a0 > Math.PI) a -= 2 * Math.PI; while (a - a0 < -Math.PI) a += 2 * Math.PI; r[1] = 0.01 + (p[0] + 1.45) * D; r[2] = 1 - (0.02 + (a * R + 1.6) * D); });
  }
  return src;
}
export async function exterior() {
  const { mats, all } = parts(), L = all.filter((q) => !q.pit);
  // the tail-wheel springs (5300 faces each) and the whip aerials (1500) are far too fine for their size
  for (const q of L) { const n = { tail_spring_left: 420, tail_spring_right: 420, antenna_vhf: 260, tail_wheel_strut_end: 260, oilfilter_p18: 90, antenna_adf: 120, antenna_elt_p18: 90 }[q.o.name]; if (n) await simplify(q.o, n); }
  for (const q of L) if (q.o.name === 'nose_p18') q.o.crease = 48; // (round cowling with few corners: the source's 30 degrees leave facets)
  const sheet = L.filter((q) => q.o.texture === 'texture.png'), nose = sheet.find((q) => q.o.name === 'nose_p18'), src = unwrapNose(nose), own = (n) => (/^(aileron_[lr]|door|propeller_0_p18)$/.test(n) ? 1 : n === 'flaps_p18' ? 2 : 0), lay = layout([{ objs: sheet, only: (o, s) => !src.has(s) && !own(o.name) }, { objs: sheet, only: (o) => own(o.name) === 1 }, { objs: sheet, only: (o) => own(o.name) === 2 }, { objs: [nose], only: (o, s) => src.has(s), virt: true }], EW, EH, { weight: (n) => (/^(tyre_|propeller_1|exhaust|suspension|tail_wheel|oilfilter|rudder_hinge|elevator_hinge|aileron_hinge|handle_|fuelcap|brake_cable|axle|step|cable_)/.test(n) ? 0.7 : 1) });
  // seen from the seats: the inner lip under the windscreen and the edges of the door are rubber (a tread texel of the tyres, black in every paint),
  // the upper rim of the cowling takes a clean place of the cowling's top (the source has it on a noisy line)
  const mid = (o, s) => { const P = s.refs.map((r) => fg(o.verts[r[0]], [0, 0, 0])); return { n: newell(P), c: [0, 1, 2].map((k) => P.reduce((a, p) => a + p[k], 0) / P.length), x0: Math.min(...P.map((p) => p[0])) }; }, tyre = sheet.find((q) => q.o.name === 'tyre_l').o, tread = tyre.surfs.map((s) => ({ s, m: mid(tyre, s) })).sort((a, b) => Math.hypot(b.m.c[0] - 0.03, b.m.c[2] + 1.608) - Math.hypot(a.m.c[0] - 0.03, a.m.c[2] + 1.608))[0].s, black = [1, 2].map((k) => tread.refs.reduce((a, r) => a + r[k], 0) / tread.refs.length), seal = (s) => { s.seal = true; src.delete(s); s.refs.forEach((r, i) => { r[1] = black[0] + (i % 2) * 2e-4; r[2] = black[1] + (i >> 1 & 1) * 2e-4; }); };
  const top = nose.o.surfs.filter((s) => { const m = mid(nose.o, s); return src.has(s) && m.n && m.n[2] > 0.97 && Math.abs(m.c[1]) < 0.2 && m.c[0] > -1 && m.c[0] < -0.7; })[0], plain = [0, 1].map((k) => src.get(top).reduce((a, r) => a + r[k], 0) / src.get(top).length); let sealed = 0, rim = 0, side = 0;
  for (const s of nose.o.surfs) { const m = mid(nose.o, s); if (!m.n || m.x0 < -0.53 || m.c[2] < -0.6) continue; if (s.refs.length > 20 && m.n[0] > 0.5) { src.set(s, s.refs.map(() => plain)); s.back = 0.1; rim++; } else if ((m.c[1] * m.n[1] + (m.c[2] + 0.66) * m.n[2]) / Math.hypot(m.c[1], m.c[2] + 0.66) < -0.05) { if (Math.abs(m.n[1]) > 0.92 && Math.abs(m.c[1]) > 0.33) { src.set(s, s.refs.map(() => plain)); side++; } /* (its edge seen through the side windows: body paint) */ else { seal(s); sealed++; } } }
  const jamb = (o, s) => s.refs.every((r) => { const p = fg(o.verts[r[0]], [0, 0, 0]); return p[1] > 0.33 && p[1] < 0.375 && p[0] > -0.25 && p[0] < 1.2; }); // door opening of the fuselage
  { const w = sheet.find((q) => q.o.name === 'window_l_1').o, n = w.surfs.length; w.surfs = w.surfs.filter((s) => { const m = mid(w, s); return !(m.n && m.n[2] < -0.9 && m.c[2] < -0.515); }); if (n - w.surfs.length !== 1) throw Error('left window frame'); } // (its lower edge lies inside the skin and drew a dotted line along the sill in the cabin)
  const sill = (o, s) => s.refs.every((r) => { const p = fg(o.verts[r[0]], [0, 0, 0]); return p[0] > 1 && p[0] < 1.52 && Math.abs(p[1]) > 0.32 && Math.abs(p[1]) < 0.365 && p[2] > -0.5 && p[2] < -0.465; }); // under the rear windows
  for (const q of sheet) { const rear = /^window_rear_[lr]_1$/.test(q.o.name); if (rear) { const n = q.o.surfs.length; q.o.surfs = q.o.surfs.filter((s) => { const m = mid(q.o, s); return !(m.n && m.n[1] * m.c[1] < 0 && Math.abs(m.n[1]) > 0.7); }); if (n - q.o.surfs.length > 1) throw Error('rear window'); } /* (one stray face on the inside) */ if (rear || /^(door|fuselage_p18)$/.test(q.o.name)) for (const s of q.o.surfs) { const n = mid(q.o, s).n; if (n && Math.abs(n[1]) < 0.7 && (rear || q.o.name === 'door' || jamb(q.o, s) || sill(q.o, s))) { seal(s); sealed++; } } }
  for (const q of sheet) if (/^antenna_(vhf|elt|vor)/.test(q.o.name)) for (const s of q.o.surfs) { const z = s.refs.map((r) => fg(q.o.verts[r[0]], [0, 0, 0])[2]); if (Math.max(...z) - Math.min(...z) > 0.04 || Math.max(...z) > 0.255) seal(s); } // the whips black, their feet white
  if (rim !== 1 || side !== 2 || sealed < 20) throw Error('windscreen lip'); console.log('  rubber faces', sealed); for (const q of sheet) q.o.texture = 'pa18paint.png';
  console.log('exterior', L.length, 'objects, sheet scale', lay.scale.toFixed(3), 'islands', lay.rects.length);
  writeAC(path.join(MOD, 'T_ext.ac'), world(mats, L.map((q) => q.o)));
  const GL = ['axle_l', 'wheel_strut_l_p18', 'suspension_lower_l', 'suspension_low_2_l', 'suspension_coil_l', 'tyre_l'], GR = GL.map((n) => n.replace('_l_p18', '_r_p18').replace(/_l$/, '_r')), TW = ['tail_wheel_strut_end', 'tail_wheel_axle', 'tail_wheel'], up = [[5.17082, -0.001975, -0.650119], [5.166, -0.000937, -0.622607]];
  fs.writeFileSync(path.join(MOD, 'T_ext.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>T_ext.ac</path>\n`
    + anim('rotate', ['door'], 'pa18/door', DOOR, DC, [1, 0, 0]) + anim('rotate', ['window_r_1', 'window_r_0'], 'pa18/door', FLIP, WC, [1, 0, 0])
    // bungee legs and tail spring by their travel in metres
    + anim('rotate', GL, 'pa18/oleo1', -104.7, [0.3, -0.36, -1.175], [1, 0, 0]) + anim('rotate', GR, 'pa18/oleo2', -104.7, [0.3, 0.36, -1.175], [-1, 0, 0]) + anim('rotate', ['tail_wheel_strut', 'tail_spring_left', 'tail_spring_right', ...TW], 'pa18/oleo0', -144, [4.83158, -0.004478, -0.519235], [0, 1, 0])
    + anim('rotate', TW, 'pa18/steer', 1, null, up) + anim('rotate', ['tail_wheel_strut_top'], 'pa18/steer', 1, null, [[4.85226, 0.001662, -0.533458], [4.84928, 0.001506, -0.509553]]) + anim('translate', ['tail_spring_left'], 'pa18/steer', 0.00133, null, [1, 0, 0]) + anim('translate', ['tail_spring_right'], 'pa18/steer', -0.00133, null, [1, 0, 0])
    + anim('spin', ['tyre_l'], 'pa18/wheel1', 1, [0.03, -0.907, -1.608], [0, -1, 0]) + anim('spin', ['tyre_r'], 'pa18/wheel2', 1, [0.03, 0.907, -1.608], [0, -1, 0]) + anim('spin', ['tail_wheel'], 'pa18/wheel0', 1, [5.23013, -0.000774, -0.7319], [0, -1, 0])
    + anim('rotate', ['aileron_l'], 'surface-positions/left-aileron-pos-norm', -18, null, [[1.219, -2.35, 0.059], [1.219, -4.473, 0.09]]) + anim('rotate', ['aileron_r'], 'surface-positions/right-aileron-pos-norm', 18, null, [[1.219, 2.324, 0.061], [1.219, 4.438, 0.095]])
    + anim('rotate', ['elevator_p18'], 'surface-positions/elevator-pos-norm', [[-1, -29], [1, 34]], [4.892, 0, -0.198], [0, 1, 0]) + anim('rotate', ['rudder_p18'], 'surface-positions/rudder-pos-norm', 30, [4.895, 0, 0.29], [0, 0, 1])
    + anim('translate', ['flaps_p18'], 'surface-positions/flap-pos-norm', [[0, 0], [1, 0.02], [2, 0.022]], null, [1, 0, 0]) + anim('rotate', ['flaps_p18'], 'surface-positions/flap-pos-norm', 30, [1.2006, -0.0033, 0.0359], [0, 1, 0])
    + anim('spin', ['propeller_0_p18', 'propeller_1_p18'], 'pa18/prop', 1, [-1.29104, 0, -0.50759], [-1, 0, 0]) + '</PropertyList>\n');
  return { L, lay, sheet, src };
}
// the six paints -> { id: raw rgb }
const PAINTS = { // base coat, then what the old drawings do not show: bare metal spinner, legs, hubs
  default: { base: [246, 180, 20] }, 'g-blln': { file: 'G-BLLN', base: [232, 232, 230], spinner: [196, 199, 203] }, 'cs-aqn': { file: 'CS-AQN', base: [91, 170, 230], wheel: [226, 227, 226], spinner: [196, 199, 203] },
  'hb-oyb': { file: 'HB-OYB', base: [255, 241, 200], leg: [196, 32, 2], wheel: [226, 227, 226], spinner: [196, 199, 203] }, 'd-elqy': { file: 'D-ELQY', base: [232, 232, 230], spinner: [196, 199, 203] }, usarmy: { file: '15445', base: [255, 206, 0], spinner: [196, 199, 203] } };
export async function paints({ lay, sheet, src }, log = console.log) {
  const n = EW * EH, new4 = []; for (const k of ['default', 'cream', 'red', 'tahoe']) { const file = path.join(MOD, `Liveries/${k}-texture.png`), d = await compose(lay, file, '#f6b414'), raw = await sharp(file, { limitInputPixels: false }).removeAlpha().raw().toBuffer(); bake(d, EW, EH, sheet, src, raw, S); new4.push(d); }
  const T = trace(sheet, EW, EH), Sh = shade(new4, n, (j) => T.own[j] === 2); log('  trim patches of the source removed', unbolt(Sh, new4[0], new4[3], T.own, EW, EH));
  const ids = Object.keys(PAINTS).filter((k) => PAINTS[k].file), old = {}; for (const k of ids) old[k] = await sharp(path.join(OLD, `Liveries/2048x2048/${PAINTS[k].file}.png`)).removeAlpha().raw().toBuffer(); const o5 = Object.values(old), m = 2048 * 2048, So = airbrush(o5, m, (j) => (j % 2048) < 1536 && j / 2048 < 1400), out = {};
  for (const [k, p] of Object.entries(PAINTS)) out[k] = paintOne(T, Sh, new4[0], new4[2], n, p.file ? flat(old[k], So, 2048, 2048) : null, p); return { out, T, Sh };
}
// ====================================================================================================== cabin
const FLOOR = [3405, 2110, 3905, 2985], FIRE = [3405, 2985, 3905, 3115]; // plywood and firewall foot on the source's sheet
const METAL = [[222, 332, 274, 380], [225, 603, 278, 651], [28, 809, 42, 841], [74, 809, 89, 841], [78, 795, 113, 812], [48, 800, 70, 850], [414, 794, 450, 812], [434, 807, 449, 840], [468, 807, 483, 839], [448, 799, 471, 850], [478, 786, 488, 809], [224, 839, 273, 858]].map((r) => r.map((v, i) => v + (i % 2 ? 2121 : 3405))), SPOTS = [[3476, 2617, 3511, 2643], [3822, 2616, 3848, 2641]], PLATE = [3234, 59, 3293, 109], LETTERS = [[3148, 4012, 3182, 4038], [3236, 3937, 3272, 3960]], SMEAR = [3060, 3932, 3385, 4066], WOOD = [170, 137, 97]; // stick plates, pedal brackets and slots in the floor; blurred plate painted on the spar
// flat paints of tubes, levers and pedals, 32 px squares on one small picture
export const PAL = { black: [24, 24, 25], rubber: [17, 17, 17], steel: [112, 113, 115], chrome: [168, 170, 172], red: [150, 20, 15], cast: [64, 65, 67], firewall: [52, 53, 52], root: [176, 172, 162] };
const SUBS = [['panel', 'panel/panel_pa18'], ['lowvolt', 'low-voltage/low_voltage_pa18'], ['dome', 'dome-light/dome-light'], ['ignition', 'magneto-switch/magneto-switch'], ['alt', 'alt/alt_pa18'], ['asi', 'asi/asi_pa18'], ['ai', 'ai/ai_pa18'], ['vor', 'vor/vor_pa18'], ['tc', 'tc/tc_pa18'], ['adfrx', 'kr87-adf/kr87_pa18'], ['adfind', 'kr87-adf/ki227_228_pa18'], ['xpdr', 'kt76a/kt76a_pa18'], ['nav1', 'kx165/kx165_pa18'], ['dme', 'ki266/ki266_pa18'], ['oil', 'oil/oil_pa18'], ['iat', 'temp/iat_pa18'], ['tach', 'tach/tach_pa18'], ['vsi', 'vsi/vsi_pa18'], ['hi', 'hi/hi'], ['bat', 'bat/battery-gauge_pa18'], ['breakers', 'breakers-switches/breakers-switches'], ['parkbrk', 'parking-brake/parking-brake'], ['elt', 'elt/elt'], ['hobbs', 'hobbs/hobbs']];

// a longer horizon card: the source's ends 27 mm from the middle, so that its white rim came into sight at 12 degrees of pitch. The new one
// reaches 48 mm and bends back behind the panel sheet; the second half-disc behind it goes
function horizonCard(from) {
  const ac = parseAC(from('ai/ai_pa18.ac')), find = (n) => objects(ac).find((q) => q.o.name === n), card = find('Pitch'), roll = find('Roll'), C = [-0.1807, -0.04394, -0.45106], back = ([x, y, z]) => [x - card.loc[0], z - card.loc[1], -y - card.loc[2]];
  const H = [-0.0476, -0.0465, -0.044, -0.04, -0.0345, -0.0273, -0.0185, 0, 0.0185, 0.0273, 0.0345, 0.04, 0.044, 0.0465, 0.0476], row = (h) => { const a = Math.abs(h), w = Math.max(0.002, a < 0.0185 ? 0.0291 : Math.sqrt(Math.max(0, 0.0291 ** 2 - (a - 0.0185) ** 2))); return [-w, w].map((y) => ({ p: [C[0] - Math.max(0, a - 0.0273) * 0.36, C[1] + y, C[2] + h], uv: [0.7505 + y * 7.6, Math.max(0.06, Math.min(0.94, 0.503 + h * 15.09))] })); };
  const verts = [], surfs = [], mat = card.o.surfs[0].mat, R = H.map((h) => row(h).map((q) => { verts.push(back(q.p)); return [verts.length - 1, ...q.uv]; }));
  for (let i = 0; i + 1 < R.length; i++) surfs.push({ flags: 0x10, mat, refs: [R[i][0], R[i][1], R[i + 1][1], R[i + 1][0]] }); card.o.verts = verts; card.o.surfs = surfs; if (newell(surfs[6].refs.map((r) => fg(verts[r[0]], card.loc)))[0] < 0) throw Error('horizon card faces forward');
  const n = roll.o.surfs.length; roll.o.surfs = roll.o.surfs.filter((s) => s.refs.every((r) => fg(roll.o.verts[r[0]], roll.loc)[0] > -0.182)); if (n - roll.o.surfs.length < 16) throw Error('backing disc'); for (const m of ac.mats) if (m.name === 'face') m.rgb = [0.8, 0.8, 0.8]; writeAC(path.join(INT, 'ai/ai_pa18.ac'), ac);
}
// the gauge files with the scales of the redrawn faces and without the source's procedural lights; always written from the originals
function gauges() {
  const from = (p) => { const a = path.join(J3, 'Models/Interior', p); return fs.existsSync(a) ? a : path.join(ROOT, '_dbg/pa18w/dl_ai', path.basename(p)); };
  horizonCard(from); { const c = parseAC(from('breakers-switches/breakers-switches.ac')), q = objects(c).find((e) => e.o.name === 'breakers-base'), n = q.o.surfs.length; q.o.surfs = q.o.surfs.filter((s) => s.refs.some((r) => fg(q.o.verts[r[0]], q.loc)[1] < 0.252)); console.log('  scraps of a left-out breaker', n - q.o.surfs.length); writeAC(path.join(INT, 'breakers-switches/breakers-switches.ac'), c); }
  for (const p of ['alt/alt_pa18', 'asi/asi_pa18', 'vsi/vsi_pa18', 'tach/tach_pa18', 'oil/oil_pa18', 'bat/battery-gauge_pa18']) { let c = 0; const s = fs.readFileSync(from(p + '.ac'), 'latin1').replace(/^(MATERIAL .*? rgb )0\.[68]\d* 0\.0+ 0\.0+( .*)$/gm, (_, a, b) => { c++; return `${a}1.000 1.000 1.000${b}`; }); if (c !== 1) throw Error(p + ': needle paint'); fs.writeFileSync(path.join(INT, p + '.ac'), s, 'latin1'); } // (the sheet alone colours the needles)
  { const f = path.join(INT, 'alt/alt_pa18.ac'), c = parseAC(f), w = c.mats.findIndex((m) => m.name === 'DefaultWhite'); for (const { o } of objects(c)) if (o.name === 'Face') for (const s of o.surfs) s.mat = w; writeAC(f, c); } // (altimeter face and bank marks: as light as the other dials)
  const kt = SCALE.asi.map(([v, a]) => [v / 1.150779, a]), T = { 'asi/asi_pa18': [kt], 'tach/tach_pa18': [[[0, 229], [3000, 0], [3500, -38]]], 'oil/oil_pa18': [[[60, 0], [260, 64]], [[0, 0], [100, 64]]], 'bat/battery-gauge_pa18': [[[-60, -36], [60, 36]]] };
  for (const [, p] of SUBS) { let s = fs.readFileSync(from(p + '.xml'), 'latin1').replace(/<model>(?:(?!<\/model>)[\s\S])*procedural_light(?:(?!<\/model>)[\s\S])*<\/model>/g, ''), i = 0; const t = T[p]; if (t) { s = s.replace(/<interpolation>[\s\S]*?<\/interpolation>/g, () => table(t[i++])); if (i !== t.length) throw Error(p + ': ' + i + ' scales'); if (p.startsWith('bat/')) s = s.replace(/(<\/interpolation>\s*<axis>\s*<x>)1(<\/x>)/, '$1-1$2'); } 
    // the source rolls the horizon card at half rate and shifts it for pitch along the case instead of along the card
    if (p === 'ai/ai_pa18') { const all = s.match(/<animation>[\s\S]*?<\/animation>/g), has = (a, t) => a.includes(`<type>${t}</type>`) && a.includes('<object-name>Pitch</object-name>'), roll = all.find((a) => has(a, 'rotate')), first = all.find((a) => has(a, 'translate')); if (!roll || !roll.includes('<factor>-0.5</factor>')) throw Error('horizon card'); s = s.replace(roll, () => '').replace(first, () => roll.replace('<factor>-0.5</factor>', '<factor>-1</factor>') + first); }
    if (p === 'tc/tc_pa18') { if (s.split('<factor>0.0040</factor>').length !== 2) throw Error('turn coordinator flag'); s = s.replace('<factor>0.0040</factor>', '<factor>0.0062</factor>'); } // (its red edge stayed in the window)
    // the setting knob turns with the setting
    if (p === 'alt/alt_pa18') { const k = objects(parseAC(path.join(INT, 'alt/alt_pa18.ac'))).find((q) => q.o.name === 'Knob'), B = k.o.verts.map((v) => fg(v, k.loc)), c = [0, 1, 2].map((i) => (Math.min(...B.map((v) => v[i])) + Math.max(...B.map((v) => v[i]))) / 2); s = s.replace('</PropertyList>', () => anim('rotate', ['Knob'], 'instrumentation/altimeter/setting-inhg', 900, c, [-1, 0, 0]) + '</PropertyList>'); }
    fs.writeFileSync(path.join(INT, p + '.xml'), s, 'latin1'); }
}
const centroid = (s) => [s.refs.reduce((a, r) => a + r[1], 0) / s.refs.length * S, (1 - s.refs.reduce((a, r) => a + r[2], 0) / s.refs.length) * S], inside = (c, r) => c[0] >= r[0] && c[0] <= r[2] && c[1] >= r[1] && c[1] <= r[3];
const poly = (name, texture, F, mat) => { const verts = [], surfs = F.map(({ P, U, ds }) => ({ flags: ds ? 0x20 : 0, mat, refs: P.map((p, i) => { verts.push([p[0], p[2], -p[1]]); return [verts.length - 1, U[i][0], U[i][1]]; }) })); return { o: { type: 'poly', name, loc: [0, 0, 0], texture, texrep: [1, 1], texoff: [0, 0], crease: 30, kids: [], verts, surfs }, loc: [0, 0, 0] }; };

export async function pit() {
  const { mats, all } = parts(), L = all.filter((q) => q.pit), file = path.join(MOD, 'texture.png'), raw = await sharp(file, { limitInputPixels: false }).removeAlpha().raw().toBuffer(), keys = Object.keys(PAL), out = [];
  { const a = L.find((q) => q.o.name === 'fuselage_interior_p18').o, b = L.find((q) => q.o.name === 'fuselage_interior_p18_solid').o; let c = 0; a.verts.forEach((v, i) => { for (const w of b.verts) { const d = Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]); if (d > 1e-6 && d < 0.0013) { a.verts[i] = [...w]; c++; break; } } }); console.log('  wall corners closed', c); } // (a gap of 1 mm in the left wall)
  const white = mats.findIndex((m) => m.rgb.every((v) => v > 0.99) && m.trans < 0.01), tone = (s) => { const c = centroid(s), i = (Math.max(0, Math.min(S - 1, Math.round(c[1]))) * S + Math.max(0, Math.min(S - 1, Math.round(c[0])))) * 3; return [raw[i], raw[i + 1], raw[i + 2]]; };
  const flatTo = (s, k) => { const i = keys.indexOf(k); s.refs.forEach((r, n) => { r[1] = (i * 32 + 12 + (n % 3) * 4) / (32 * keys.length); r[2] = 1 - (12 + ((n >> 1) % 3) * 4) / 32; }); return 'misc'; };
  // which sheet a face goes to
  const sort = (o, s) => {
    const n = o.name, c = s.refs.reduce((a, r) => { const p = fg(o.verts[r[0]], [0, 0, 0]); return a.map((v, k) => v + p[k] / s.refs.length); }, [0, 0, 0]);
    if (n === 'firewalls_p18') return flatTo(s, 'black'); if (/^(screen_strut|nose_strut|bulkhead_strut)/.test(n)) return flatTo(s, 'black');
    if (/^wing_[lr]_interior/.test(n)) return flatTo(s, 'root'); if (/^(rudderpedal|brake_|floor_lever)/.test(n)) return flatTo(s, /^rudderpedal/.test(n) ? 'cast' : 'steel'); if (/cable|_base$|^door_handle|^window_handle|^trim_handle|^flap_handle_mount/.test(n) && o.texture === 'texture.png') return flatTo(s, /_base$/.test(n) ? 'chrome' : 'steel');
    if (n === 'flap_handle_p18') return flatTo(s, c[0] < -0.33 ? 'rubber' : 'steel'); if (/^stick_/.test(n)) return flatTo(s, c[2] > -0.93 ? 'rubber' : 'black'); if (n === 'fuel_selector_p18') return flatTo(s, 'red');
    if (/^throttle_(front|back)$/.test(n)) { const t = tone(s); return flatTo(s, t[0] > 1.8 * t[2] + 20 && t[0] > 1.6 * t[1] ? 'red' : t[0] > 90 ? 'steel' : 'black'); }
    if (n === 'fuel_selector_base_p18') { const [x, y, w, h] = PLACARDS.fuel; s.refs.forEach((r) => { const p = fg(o.verts[r[0]], [0, 0, 0]); r[1] = (x + ((0.4075 - p[0]) / 0.111) * w) / 1024; r[2] = 1 - (y + ((-0.5635 - p[2]) / 0.09) * h) / 512; }); return 'placard'; }
    if (o.texture !== 'texture.png') return null; if (/^seat_/.test(n)) return 'seat'; const px = centroid(s); if (/^fuselage_interior/.test(n) && inside(px, FLOOR)) return 'floor'; if (/^fuselage_interior/.test(n) && inside(px, FIRE)) return flatTo(s, 'firewall'); return 'wall';
  };
  for (const q of L) { const by = new Map(); for (const s of q.o.surfs) { if (s.flags & 15) continue; const k = sort(q.o, s); (by.get(k) || by.set(k, []).get(k)).push(s); } for (const [k, surfs] of by) out.push({ sheet: k, loc: [0, 0, 0], o: { ...q.o, name: q.o.name + (k === 'floor' ? '_floor' : k === 'misc' && by.size > 1 ? '_foot' : ''), texture: k ? `cab_${k}.png` : q.o.texture, surfs } }); }
  // sheets cut from the source, without its painted light: divided by the wide blur of the used texels
  const sizes = { wall: [1024, 1024], floor: [512, 1024], seat: [1024, 1024] };
  for (const [k, [W, H]] of Object.entries(sizes)) {
    const objs = out.filter((q) => q.sheet === k), lay = layout([{ objs }], W, H), d = await compose(lay, file, '#808080'), n = W * H, Lu = Buffer.alloc(n), org = Buffer.from(d), ok = new Uint8Array(n), metal = new Uint8Array(n);
    for (const { o, loc } of objs) for (const s of o.surfs) { const r = tri(o, loc, s); for (let i = 0; i < r.length; i += 3) cover([r[i], r[i + 1], r[i + 2]].map((q) => [q[1] * W, (1 - q[2]) * H]), W, H, k === 'floor' ? 0 : 1, (j) => { ok[j] = 1; }); }
    // what is no wood or no wall is filled from its surroundings, the margins too: the blurred lightness must not see other things
    const each = (q, fn) => { for (const r of lay.rects) if (q[0] >= r.x && q[2] <= r.x + r.w && q[1] >= r.y && q[3] <= r.y + r.h) for (let y = Math.round(r.Y + ((q[1] - r.y) * r.H) / r.h); y < Math.min(H, r.Y + ((q[3] - r.y) * r.H) / r.h); y++) for (let x = Math.round(r.X + ((q[0] - r.x) * r.W) / r.w); x < Math.min(W, r.X + ((q[2] - r.x) * r.W) / r.w); x++) fn(y * W + x); };
    const calm = new Uint8Array(n); if (k === 'wall') { for (const m of [PLATE, ...LETTERS]) each(m, (j) => { ok[j] = 0; }); each(SMEAR, (j) => { calm[j] = 1; }); } if (k === 'floor') for (const m of METAL) each(m, (j) => { if (d[j * 3] - d[j * 3 + 2] < 34 || Math.max(d[j * 3], d[j * 3 + 1]) < 40) { ok[j] = 0; metal[j] = 1; } }); if (k === 'floor') for (const m of SPOTS) each(m, (j) => { ok[j] = 0; }); spread(d, ok, W, H, 40); for (let j = 0; j < n; j++) Lu[j] = 0.3 * d[j * 3] + 0.59 * d[j * 3 + 1] + 0.11 * d[j * 3 + 2];
    const im = sharp(Lu, { raw: { width: W, height: H, channels: 1 } }), b = await (k === 'floor' ? im.median(25) : im.blur(k === 'seat' ? 30 : 22)).raw().toBuffer({ resolveWithObject: true }), ch = b.info.channels; 
    for (let j = 0; j < n; j++) { const l = Lu[j], w = Math.max(20, b.data[j * ch]), r = Math.max(0.3, Math.min(1.05, l / w)), i = j * 3; if (k === 'wall') { const c = calm[j] ? 0.1 : 0.45, t = Math.max(0, Math.min(1, (r - 0.55) / 0.2)), v = 228 * (r + (1 - r) * (1 - c) * t) ** 0.75; /* faint painted dirt and shading weakened, lines and rivets stay */ d[i] = v; d[i + 1] = v * 0.995; d[i + 2] = v * 0.985; } else if (k === 'seat') { const v = Math.max(14, Math.min(98, 32 + w * 0.17 + (l - w) * 0.8)); d[i] = v * 1.01; d[i + 1] = v; d[i + 2] = v; } else if (metal[j]) { const v = 0.3 * org[i] + 0.59 * org[i + 1] + 0.11 * org[i + 2]; d[i] = v; d[i + 1] = v; d[i + 2] = v * 1.02; } else { const f = Math.max(0.45, Math.min(1.18, l / w)) ** 0.9; for (let c = 0; c < 3; c++) d[i + c] = WOOD[c] * f; } }
    await sharp(d, { raw: { width: W, height: H, channels: 3 } }).png().toFile(path.join(MOD, `cab_${k}.png`)); console.log('  cab_' + k, W + 'x' + H, 'scale', lay.scale.toFixed(2), 'islands', lay.rects.length);
  }
  { const n = keys.length, d = Buffer.alloc(32 * n * 32 * 3); for (let y = 0; y < 32; y++) for (let x = 0; x < 32 * n; x++) for (let c = 0; c < 3; c++) d[(y * 32 * n + x) * 3 + c] = x < 32 && y > 25 ? 8 : PAL[keys[x >> 5]][c]; await sharp(d, { raw: { width: 32 * n, height: 32, channels: 3 } }).png().toFile(path.join(MOD, 'cab_misc.png')); }
  // black skirt from the windscreen's foot down behind the glareshield
  const scr = all.find((q) => q.o.name === 'screen'), T = scr.o.surfs.flatMap((s) => { const r = tri(scr.o, [0, 0, 0], s), a = []; for (let i = 0; i < r.length; i += 3) a.push([0, 1, 2].map((k) => fg(scr.o.verts[r[i + k][0]], [0, 0, 0]))); return a; }), foot = [];
  for (let i = 0; i <= 36; i++) { const y = -0.352 + (0.708 * i) / 36; let m = null; for (const t of T) for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; if (a[1] <= y !== b[1] <= y) { const f = (y - a[1]) / (b[1] - a[1]), p = [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * f); if (!m || p[2] < m[2]) m = p; } } if (m && m[0] < -0.12) foot.push(m); }
  { const U = [0.02, 0.06], q = poly('deck_skirt', 'cab_misc.png', [], white); for (const a of foot) for (const [dx, dz] of [[0.003, 0.004], [0.012, -0.13]]) q.o.verts.push([a[0] + dx, a[2] + dz, -a[1]]); for (let i = 0; i + 1 < foot.length; i++) q.o.surfs.push({ flags: 0x30, mat: white, refs: [2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1].map((k) => [k, ...U]) }); q.o.crease = 80; out.push({ sheet: 'misc', ...q }); }
  // placards on the wing roots: laid on the surface, 1.5 mm in front of it
  const rootAt = (side, x, z) => { let best = null; for (const q of L) { if (!new RegExp(`^wing_${side < 0 ? 'l' : 'r'}_interior`).test(q.o.name)) continue; for (const s of q.o.surfs) { const r = tri(q.o, [0, 0, 0], s); for (let i = 0; i < r.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => fg(q.o.verts[r[i + k][0]], [0, 0, 0])), d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]); if (Math.abs(d) < 1e-7) continue; const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d, v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d; if (u < -0.01 || v < -0.01 || u + v > 1.01) continue; const y = a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v; if (best === null || Math.abs(y) < Math.abs(best)) best = y; } } } return best; };
  const gauge = (side) => (side < 0 ? { x: 0.585, z: 0.035, d: [-0.02467, 0.07443] } : { x: 0.602, z: 0.035, d: [-0.02363, 0.07305] }), level = (side, gal) => { const g = gauge(side), l = Math.hypot(...g.d); return [g.x + (g.d[0] / l) * 0.004402 * gal, g.z + (g.d[1] / l) * 0.004402 * gal]; }, marks = {};
  const plate = (name, key, side, x0, z1, w, h) => { const [px, py, pw, ph] = PLACARDS[key], C = [[x0, z1], [x0 + w, z1], [x0 + w, z1 - h], [x0, z1 - h]].map(([x, z]) => { const y = rootAt(side, x, z); if (y === null) throw Error(name + ' off the wing root at ' + x + ' ' + z); return [x, y - side * 0.0015, z]; }), uv = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => [(px + (side < 0 ? 1 - u : u) * pw) / 1024, 1 - (py + v * ph) / 512]); return { sheet: 'placard', ...poly(name, 'cab_placard.png', [{ P: C, U: uv, ds: 1 }], white) }; };
  for (const [side, k] of [[-1, 'gaugeL'], [1, 'gaugeR']]) { const h = 0.12, z1 = 0.122, x0 = level(side, 9)[0] + 0.012; marks[k] = [[0, 'E'], [4.5, '¼'], [9, '½'], [13.5, '¾'], [18, 'F']].map(([g, t]) => [((z1 - level(side, g)[1]) / h) * PLACARDS[k][3], t]); out.push(plate('placard_' + k, k, side, x0, z1, 0.05, h)); }
  { const q = [['close', 0.552, -0.536], ['open', 0.384, -0.69]].map(([k, x, z]) => { const [px, py, pw, ph] = PLACARDS[k], y = 0.3432, w = 0.057, h = 0.019; return { P: [[x, y, z], [x + w, y, z], [x + w, y, z - h], [x, y, z - h]], U: [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => [(px + u * pw) / 1024, 1 - (py + v * ph) / 512]), ds: 1 }; }); out.push({ sheet: 'placard', ...poly('placard_door', 'cab_placard.png', q, white) }); }
  out.push(plate('placard_speeds', 'speeds', -1, 0.2, 0.09, 0.12, 0.076)); await drawPlacards(sharp, path.join(MOD, 'cab_placard.png'), marks);
  writeAC(path.join(MOD, 'T_pit.ac'), world(mats, out.map((q) => q.o)));
  // compass of the source's J-3 as a small pod on the glareshield
  { const c = parseAC(path.join(INT, 'compass/compass.ac')), k = 0.8, C0 = [-0.1692, -0.0006, -0.4988], C1 = [-0.2, 0, -0.3335]; for (const q of objects(c)) { q.o.verts = q.o.verts.map((v) => { const p = fg(v, q.loc), r = p.map((x, i) => (x - C0[i]) * k + C1[i]); return [r[0], r[2], -r[1]]; }); q.o.loc = [0, 0, 0]; } const strip = (o) => { o.loc = [0, 0, 0]; o.kids.forEach(strip); }; c.roots.forEach(strip); writeAC(path.join(INT, 'compass/T_compass.ac'), c); const p = [-0.200024, -0.000279, -0.455798].map((x, i) => (x - C0[i]) * k + C1[i]); fs.writeFileSync(path.join(INT, 'compass/T_compass.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>T_compass.ac</path>\n<effect><inherits-from>glass</inherits-from><object-name>glass</object-name></effect>\n${anim('rotate', ['compass'], 'instrumentation/magnetic-compass/indicated-heading-deg', 1, p, [0, 0, 1])}</PropertyList>\n`); }
  gauges(); const E = 'controls/engines/current-engine/', cond = (o, t) => `<animation><type>select</type>${names(o)}<condition>${t}</condition></animation>\n`, lev = (op, i, v) => `<${op}><property>consumables/fuel/tank[${i}]/level-gal_us</property><value>${v}</value></${op}>`, fuel = (s, i, d) => { const n = (k) => [`fuel_fuel_${s}${k}`, `fuel_guage_${s}${k}`]; return cond(n(''), lev('less-than', i, 5.75)) + cond(n('-1'), `<and>${lev('greater-than-equals', i, 5.75)}${lev('less-than', i, 11.25)}</and>`) + cond(n('-2'), lev('greater-than-equals', i, 11.25)) + anim('translate', [`fuel_ball_${s}`, ...n(''), ...n('-1'), ...n('-2')], `consumables/fuel/tank[${i}]/level-gal_us`, 0.004402, null, d); };
  const X = [1, 0, 0], Y = [0, 1, 0], NY = [0, -1, 0], stick = (n, x) => anim('rotate', [n], 'controls/flight/elevator', -8, [x, 0, -1.135], Y) + anim('rotate', [n], 'controls/flight/aileron', -8, [x, 0, -1.135], X), brake = (o, k, c) => anim('rotate', o, 'controls/gear/brake-' + k, 30, c, NY), pedal = (o, c, a) => anim('rotate', [o], 'surface-positions/rudder-pos-norm', 15, c, a);
  fs.writeFileSync(path.join(MOD, 'T_pit.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>T_pit.ac</path>\n<effect><inherits-from>glass</inherits-from><object-name>glass_p18</object-name></effect>\n`
    + SUBS.map(([n, p]) => `<model><name>${n}</name><path>Interior/${p}.xml</path></model>\n`).join('') + '<model><name>compass</name><path>Interior/compass/T_compass.xml</path></model>\n'
    + anim('rotate', ['door_interior', 'door_handle', 'placard_door'], 'pa18/door', DOOR, DC, X) + anim('rotate', ['door_handle'], 'pa18/door', HANDLE, [0.415, 0.345, -0.521], Y) + anim('rotate', ['window_r_1_interior', 'window_handle'], 'pa18/door', FLIP, WC, X)
    + fuel('left', 1, [-0.02467, 0.00114, 0.07443]) + fuel('right', 2, [-0.02363, -0.00225, 0.07305]) + anim('translate', ['mixture_p18'], E + 'mixture', 0.08, null, [-1, 0, 0]) + anim('translate', ['carb_heat_p18'], E + 'carb-heat', 0.03, null, X) + anim('translate', ['cabin_heat_p18'], 'pa18/cabin-heat', 0.03, null, X) + anim('translate', ['cabin_def_p18'], 'pa18/defrost', 0.03, null, X)
    + anim('translate', ['primer_p18'], 'pa18/primer', 0.04, null, X) + anim('translate', ['AltStaticAir'], 'pa18/alt-static', [[0, -0.008], [1, 0.002]], null, X) + anim('rotate', ['trim_handle'], 'controls/flight/elevator-trim', 500, [0.418031, -0.343704, -0.898378], Y) + anim('rotate', ['throttle_front'], E + 'throttle', 36, [0.058, -0.332, -0.582], NY) + anim('rotate', ['throttle_back'], E + 'throttle', 36, [0.718, -0.332, -0.582], NY)
    + anim('rotate', ['flap_handle_p18'], 'controls/flight/flaps', [[0, -5], [1, 40]], [0.0167, -0.3063, -1.1063], Y) // (the source has it up with the flaps in; on the aircraft it is pulled up to lower them)
    + stick('stick_front', -0.05) + stick('stick_back', 0.655) + pedal('rudderpedal_l_p18', [-0.5249, -0.2567, -1.0118], Y) + pedal('rudderpedal_r_p18', [-0.5249, -0.2567, -1.0118], NY) + pedal('rudderpedal_rear_l', [0.2674, -0.2613, -1.1422], Y) + pedal('rudderpedal_rear_r', [0.2674, -0.2613, -1.1422], NY)
    + brake(['brake_front_l_p18', 'floor_lever_l_p18'], 'left', [-0.4968, -0.2194, -1.0111]) + brake(['brake_front_r_p18', 'floor_lever_r_p18'], 'right', [-0.4967, 0.204, -1.0111]) + brake(['brake_rear_l', 'floor_lever_rear_l'], 'left', [0.2925, -0.2721, -1.1382]) + brake(['brake_rear_r', 'floor_lever_rear_r'], 'right', [0.2926, 0.264, -1.1382])
    + anim('translate', ['cabin_cable_l_p18'], 'controls/gear/brake-left', 0.02, null, [-1, 0, 0]) + anim('translate', ['cabin_cable_r_p18'], 'controls/gear/brake-right', 0.02, null, [-1, 0, 0]) + anim('translate', ['cabin_rudder_cable_l'], 'surface-positions/rudder-pos-norm', 0.025, null, X) + anim('translate', ['cabin_rudder_cable_r'], 'surface-positions/rudder-pos-norm', -0.025, null, X)
    + anim('rotate', ['fuel_selector_p18'], 'consumables/fuel/tanks/selected', -90, [0.35242, -0.34196, -0.60791], Y) + '</PropertyList>\n');
  // objects of the sub-models that belong to other variants, and the source's invisible click patches
  const drop = ['.*\\|click.*', 'compass\\|screws', 'panel\\|panel_p18_fg1000', 'breakers\\|(gear_select_breaker|gear_advise_breaker|hydr_pump_breaker|breakers-base-hydr)']; // (last: three breakers of the amphibious floats)
  for (const [n, p] of SUBS) for (const g of readModel(path.join(INT, p + '.xml'), WORK, 'J3Cub', FIX).gone) drop.push(`${n}\\|${g.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
  return { out, drop: `^(${drop.join('|')})$` };
}
// ====================================================================================================== writing
const OUT = path.join(ROOT, '_dbg/pa18w/out'), A = path.join(ROOT, 'assets');
// the painted metal sheet of the panel lies on one plane (a dozen corners were up to 2.5 mm off), so that it can be meshed evenly
function flattenPanel(doc, z) {
  let c = 0; for (const n of meshNodes(doc)) if (n.getName() === 'panel|panel_p18') for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'), e = [], N = p.getAttribute('NORMAL'), q = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); if (e[2] < z - 1e-5 && e[2] > z - 0.0031) { a.setElement(i, [e[0], e[1], z]); c++; } N.getElement(i, q); if (q[2] > 0.95) N.setElement(i, [0, 0, 1]); } }
  return c;
}
const AUTHORS = '(c) David Megginson, Jim Wilson, Don Lavelle, Erik Hofman, Anders Gidenstam, Gilberto Agostinho, Wayne Bragg, with thanks to\nthe c172p team', SRC_URL = '"J3Cub" (its variant PA-18; FGAddon,\nhttps://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/J3Cub/)';
const GPL = 'Licence: GNU General Public License version 3, https://www.gnu.org/licenses/gpl-3.0.html (the source\'s README says "GPL", the text it ships\nas copying.txt is version 3; its Models/Liveries carries version 2).';
const TEXT = {
  'pa18-LICENSE.txt': `assets/models/pa18.glb and assets/liveries/pa18/*/pa18paint.jpg
Piper PA-18-150 Super Cub exterior, a modified version of the FlightGear ${SRC_URL},
${AUTHORS}.
The paint schemes G-BLLN, CS-AQN, HB-OYB, D-ELQY and U.S. Army 15445 were carried over from the FlightGear "Piper-PA-18"
(https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/Piper-PA-18/), (c) 2010-2024 Emmanuel Baranger (helijah),
Brett Harrison (paints), GPL version 2 or later.
${GPL}
Changes (December 2026, tools/gltf/pack_pa18*.mjs = the complete modification script): variants, floats, skis, tie-downs and damaged parts
left out; the used parts of the 4096 px texture laid out again on a 4096 x 2048 sheet, cowling unwrapped anew; the paints above drawn onto this
sheet; tail springs and aerials with fewer triangles; suspension, steering and door motions rewritten; converted to glTF.
Not an official Piper product.
`,
  'pa18_pit-LICENSE.txt': `assets/models/pa18_pit.glb
Piper PA-18-150 Super Cub cabin, instrument panel, instruments, seats and sticks, a modified version of the FlightGear
${SRC_URL},
${AUTHORS}.
Attitude indicator: Models/Interior/ai of the same project's FGAddon archive. Compass: the source's J-3 compass.
${GPL}
Changes (December 2026, tools/gltf/pack_pa18*.mjs = the complete modification script): variants, glass-panel version and duplicate gauges left
out; gauge faces, panel lettering and placards redrawn for a PA-18-150; compass moved to the glareshield; gap under the windscreen closed;
textures laid out again and their painted light removed, seats and floor recoloured; flap lever direction as on the aircraft; panel sheet meshed
finer; cabin daylight baked per vertex; converted to glTF. Not an official Piper product.
` };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepare(); fs.mkdirSync(OUT, { recursive: true }); const FROM = path.join(J3, 'Models/Interior'), val = (k) => (process.argv.includes(k) ? [k, process.argv[process.argv.indexOf(k) + 1]] : []);
  if (on('art')) { await drawDials(sharp, FROM, INT); await drawPanel(sharp, FROM, INT); await drawSmall(sharp, FROM, INT); }
  if (on('ext') || on('paint')) {
    const X = await exterior();
    if (on('paint')) { const { out } = await paints(X); for (const [id, d] of Object.entries(out)) { const im = sharp(d, { raw: { width: EW, height: EH, channels: 3 } }); if (id === 'default') { await im.png({ compressionLevel: 3 }).toFile(path.join(MOD, 'pa18paint.png')); continue; } const dir = path.join(OUT, 'liveries', id); fs.mkdirSync(dir, { recursive: true }); await im.jpeg({ quality: 86, mozjpeg: true }).toFile(path.join(dir, 'pa18paint.jpg')); console.log('  paint', id, (fs.statSync(path.join(dir, 'pa18paint.jpg')).size / 1024).toFixed(0), 'kB'); } }
    if (on('ext')) { const file = path.join(OUT, 'pa18.glb'); convert(['--entry', 'Models/T_ext.xml', '--out', file, '--noatlas', '^pa18paint', '--bigtex', '^pa18paint', '--separate', '\\|' + GLASS.source.slice(1)]); const doc = await io.read(file); mergeMats(doc, /^pa18paint$/, false); settle(doc, /^$/); await doc.transform(prune({ keepAttributes: true })); console.log('smooth glass', smoothNormals(doc, (n) => GLASS.test(n.getName().split('|').pop())), 'triangles'); packNormals(doc); await io.write(file, doc); }
  }
  const bare = path.join(ROOT, '_dbg/pa18w/pit1.glb'), fine = path.join(ROOT, '_dbg/pa18w/pit2.glb'), lit = path.join(OUT, 'pa18_pit.glb');
  if (on('pit')) {
    const { drop } = await pit(); convert(['--entry', 'Models/T_pit.xml', '--out', bare, '--noatlas', '^(cab_|panel\\.png)', '--drop', drop]); const doc = await io.read(bare), lamp = doc.createMaterial('lamp').setBaseColorFactor([0.9, 0.82, 0.66, 1]).setEmissiveFactor([1, 0.84, 0.58]).setRoughnessFactor(0.4).setMetallicFactor(0);
    // the lit lens glows, constant conditions go, own sheets keep their colours, the instrument pictures share one page
    for (const n of meshNodes(doc)) if (n.getName() === 'dome|dome_lighton') for (const p of n.getMesh().listPrimitives()) p.setMaterial(lamp);
    const fuel = doc.createMaterial('fuel').setBaseColorFactor([0.16, 0.3, 0.52, 0.6]).setAlphaMode('BLEND').setRoughnessFactor(0.15).setMetallicFactor(0).setDoubleSided(true); for (const n of meshNodes(doc)) if (/^interior\|fuel_fuel_/.test(n.getName())) for (const p of n.getMesh().listPrimitives()) p.setMaterial(fuel); // (100LL is blue; the source has the tubes all but black)
    console.log('records dropped', settle(doc, /^\/?sim\/model\/(variant|preload|j3cub\/(pa-18|fg1000))$/), 'materials merged', mergeMats(doc, /^cab_/), await repage(doc, sharp)); for (const m of doc.getRoot().listMaterials()) if (/^(tc|iat|hobbs)/.test(m.getName())) m.setRoughnessFactor(0.55); await doc.transform(prune({ keepAttributes: true })); // (their own sheets shone more than the other gauges)
    console.log('panel points flattened', flattenPanel(doc, -0.1804)); remesh(doc, (n) => n.getName() === 'panel|panel_p18', [-0.1804], 0.013); packNormals(doc); await io.write(fine, doc);
  }
  if (on('light')) {
    execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), fine, lit, '--eye', '0,-0.15,0.32', '--eye', '0,-0.2,0.98', '--blockers', path.join(OUT, 'pa18.glb'), '--clear', 'col', '--threads', process.env.THREADS || '2', '--low', '1', '--max', '180000', ...val('--rays'), ...val('--bounces')], { cwd: ROOT, stdio: 'inherit' });
    const d = await io.read(lit); console.log('light evened out at', evenLight(d, (q) => q.getName() === 'panel|panel_p18', 0.016), 'points of the panel, parts behind a cut-out', litBehind(d, [[/^ai\|Pitch$/, 'vsi|Face'], [/^vor\|GS_/, 'vor|Face'], [/^tc\|Background$/, 'tc|Face'], [/^xpdr\|Dial\d+$/, 'hi|Face']])); await io.write(lit, d);
  }
  if (on('lic')) for (const [f, t] of Object.entries(TEXT)) fs.writeFileSync(path.join(OUT, f), t);
  if (process.argv.includes('--install')) {
    for (const f of ['pa18.glb', 'pa18_pit.glb', ...Object.keys(TEXT)]) fs.copyFileSync(path.join(OUT, f), path.join(A, 'models', f));
    for (const id of fs.readdirSync(path.join(OUT, 'liveries'))) fs.copyFileSync(path.join(OUT, 'liveries', id, 'pa18paint.jpg'), path.join(A, 'liveries/pa18', id, 'pa18paint.jpg')); console.log('installed into assets/');
  }
  for (const f of ['pa18.glb', 'pa18_pit.glb']) if (fs.existsSync(path.join(OUT, f))) console.log(f, (fs.statSync(path.join(OUT, f)).size / 1048576).toFixed(2), 'MB');
}
