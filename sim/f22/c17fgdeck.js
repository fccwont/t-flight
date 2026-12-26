// C-17A flight deck imported from FlightGear (github.com/FGMEMBERS/C-17, GPL-3.0; converted by
// tools/gltf/pack_c17pit.mjs -> assets/models/c17_pit.glb): deck shell with the window frames, seats, side consoles and
// sticks, the main instrument panel (four MFD bezels, ADI + ALT/ASI per pilot, gear lever with its lights, standby
// engine display, trim / flap / speed brake / brake gauges, RMI / DME, clocks, fuel), the glareshield with the AFCS
// (MCP) panel, CNC radio heads and panel-light controls, the centre pedestal (two CDUs, the throttle quadrant: four
// levers, spoiler / flap / stab trim levers, parking brake).
// Placement: FG model frame = nose tip origin, x aft, y right, z up; the converter's pit frame X = FG y, Y = FG z,
// Z = FG x  ->  body = pit + C17FG.off (our exterior's nose tip at body z -20.3, both at real scale; the FG pilot
// view x 2.5 / z 1.68 lands on the seat centre line).
// What stays ours (c17cockpit.js): the live MFD canvases (drawn onto the FG screen faces), the HUD combiners with live
// symbology, the overhead panel (FG has none), the caution / advisory panel, MASTER WARN / CAUT, the animated sticks
// (the FG sticks are cut out of the shell), pedals, floor / aft bulkhead, the cargo ramp switch; every ctl callback.
// The FG animations run from our sim through fgGet() (FG property -> our state); the FG picks are replaced by our
// own hit zones on the FG parts.
import * as THREE from 'three';
import { SR71FGPit } from './sr71fgpit.js';
import { microSurface } from '../aircraft/pitLook.js';
import { Cockpit } from './cockpit.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { cutPieces, slimPosts, postAxes, splitShell, partMats, crewSeat, postMesh, headliner, overheadPose, bakeAO, glareTop, hudUnit, cutSides, sideLiner } from './c17pitParts.js';

export const C17FG = {
  url: new URL('../../assets/models/c17_pit.glb', import.meta.url).href,
  off: [0, 0, -20.3],
  eye: [-0.5, 1.66, -17.82],
  // discard box for the exterior skin while the camera is inside (body frame): the FG shell's volume
  cut: { z0: -19.24, z1: -16.79, y0: 0.3, x: 1.66 },
  license: 'C-17 flight deck: FlightGear C-17 (FGMEMBERS/C-17, IAHM-COL et al.), GPL-3.0 — https://github.com/FGMEMBERS/C-17',
};

const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ASI = [[0, 0], [60, 0.030411], [100, 0.101832], [250, 0.47506], [350, 0.776754], [360, 0.853588], [380, 1]];
const asiNorm = (v) => { v = clamp(v, 0, 375); for (let i = 1; i < ASI.length; i++) if (v <= ASI[i][0]) { const [a, b] = [ASI[i - 1], ASI[i]]; return a[1] + ((v - a[0]) / (b[0] - a[0])) * (b[1] - a[1]); } return 1; };
// the FG sticks (separate pieces of the deck shell): cut out, ours move with the controls
const STICK_CUT = [[-0.605, 0.335, 1.86, -0.415, 1.345, 2.135], [0.415, 0.335, 1.86, 0.605, 1.345, 2.135]];

// FG property -> value from our sim state (ck._s = the update() argument)
export function fgGet(ck, p) {
  const s = ck._s || {}, d = s.cockpit || {}, r = d.r || {}, cs = s.ctlState || {}, fm = ck.fm;
  p = p.replace(/^\//, '').replace(/^fdm\/jsbsim\/instruments\//, 'I/');
  const power = s.power !== false;
  const alt = num(r.altitude), aalt = Math.abs(alt), ias = num(d.cas, num(r.ias)), hdg = ((num(r.heading) % 360) + 360) % 360;
  const gp = num(fm.gearPos, 1), transit = gp > 0.01 && gp < 0.99, test = (ck.annTest || 0) > 0;
  const thr = clamp(num(s.throttle ?? fm.controls?.throttle), 0, 1), rev = num(s.rev) > 0.5;
  let m;
  if (p.startsWith('I/controlsQuad/')) {
    if (/throttle-levers\/lever(\[\d\])?\/rotation$/.test(p)) return rev ? 0 : thr * 60;
    if (/selected$/.test(p)) return 1;
    if (/reverser-all$/.test(p)) return rev ? 1 : 0;
    if (/brake-parking$/.test(p)) return cs.parking ? 1 : 0;
    if (/flaps-lever\/rotation$/.test(p)) return clamp(num(s.flap), 0, 1) * 52;
    if (/spoilers-lever\/rotation$/.test(p)) return clamp(num(s.sb), 0, 1) * 45;
    if (/stabTrim-lever\/rotation$/.test(p)) return clamp(num(fm.controls?.trim) * 24, -24, 24);
    return 0;
  }
  if (p.startsWith('I/attitude-indicator/')) return /bank-indication$/.test(p) ? num(r.bank) : /pitch-indication$/.test(p) ? num(r.pitch) : 0;
  if (p.startsWith('I/altasi/')) {
    const k = p.slice(9);
    if (k === 'indicated-altitude-negative') return alt < 0 ? 1 : 0;
    if (k === 'indicated-altitude-under10000') return alt < 10000 ? 1 : 0;
    if (k === 'alt.100ft') return ((alt % 1000) + 1000) % 1000;
    if ((m = /^alt\.digit(\d)$/.exec(k))) { const i = +m[1]; return i === 5 ? ((aalt * 10) % 100) * 0.1 : Math.floor((aalt % 10 ** (6 - i)) * 10 ** (i - 5)); }
    if ((m = /^(inhg|mb)\.digit(\d)$/.exec(k))) { const v = m[1] === 'inhg' ? 29920 : 10132, i = +m[2]; return i === 4 ? (v % 100) * 0.1 : Math.floor((v % 10 ** (6 - i)) * 10 ** (i - 5)); }
    if (k === 'asitape-norm') return asiNorm(ias);
    return 0;
  }
  if (p.startsWith('I/gearsLever/')) {
    const k = p.slice(13);
    if (k === 'gear-cmd-pos') return (cs.gearHandle ?? 1) ? 1 : 0;
    if (/-down-led$/.test(k)) return power && (test || gp >= 0.99) ? 1 : 0;
    if (/in-transit-led$/.test(k)) return power && (test || transit) ? 1 : 0;
    if (k === 'knob-lit') return power && (test || transit) ? 1 : 0;
    if (/^limits/.test(k)) return power && test ? 1 : 0;
    if (k === 'safety-lock') return s.onGround ? 1 : 0;
    if (k === 'test-cmd') return test ? 1 : 0;
    return 0;
  }
  if (p.startsWith('I/flap-indicator/')) return /flap-pos-deg/.test(p) ? clamp(num(s.flap), 0, 1) * 40 : /slat-extended/.test(p) ? (num(s.flap) > 0.02 ? 1 : 0) : 0;
  if (/spoiler-needle-deflection$/.test(p)) { const sb = clamp(num(s.sb), 0, 1); return (sb <= 0 ? -0.0833 : sb) * 180; }
  if (/trim-indicators\/pitch\/needle-rotation-deg$/.test(p)) return clamp(num(fm.controls?.trim) * 40, -45, 135);
  if (/panel-lighting\//.test(p)) return ck.state.panelLights;
  if (/brakesIndicator\/brakePress$/.test(p)) return cs.parking || s.onGround ? 1 : 0;
  if (p === 'autopilot/settings/heading-bug-deg' || /radials\/selected-deg$/.test(p)) return hdg;
  if (p === 'autopilot/settings/target-altitude-ft') return Math.round(alt / 100) * 100;
  if (p === 'autopilot/settings/target-speed-kt') return Math.round(ias);
  if (p === 'controls/autoflight/autopilot/engage') return 0;
  if (p === 'instrumentation/altimeter/setting-inhg') return 29.92;
  if (p === 'controls/gear/antiskid') return ck.autobrakeI ? 1 : 0;
  if (p === 'sim/flaps/index') return num(s.flap);
  if (p === 'sim/sound/enabled' || p === 'sim/slats/enabled') return 1;
  return 0;
}

// called from C17Cockpit.loadFG() (after build(), before main.js batches the static procedural parts)
export async function loadC17FG(ck) {
  const G = ck.group.position;
  const off = [C17FG.off[0] - G.x, C17FG.off[1] - G.y, C17FG.off[2] - G.z];
  const P = (x, y, z) => new THREE.Vector3(x + off[0], y + off[1], z + off[2]); // pit frame -> deck group
  const faces = [];
  let shell = null;
  const fgp = new SR71FGPit({
    parent: ck.group, get: (p) => fgGet(ck, p), world: ck.world, url: C17FG.url, offset: off, name: 'c17-fg-deck', knob: true,
    envIntensity: 0.5, castShadow: false,
    // dial / LCD faces glow at night (white-on-black FG faces), not the panels
    dialMat: (mt) => !/C-17-Cockpit|maindash|dash-surface/i.test(mt.name),
    dialGlow: [0.55, 0.5, 0.42],
    prep: (m) => {
      const anim = m.getObjectByName('animated');
      for (const node of [...anim.children]) {
        const ud = node.userData || {};
        if (ud.obj === 'EFIS.screen' || (ud.inst === 'STBY ENG' && ud.obj === 'lcd')) { anim.remove(node); faces.push(node); }
        else if (ud.obj === 'c17-newouter') shell = node;
      }
      // our parts replace the FG seats / overhead strip, the FG window posts are slimmed under ours, the shell is split
      // into glareshield top (crinkle) / floor (rubber) / walls (c17pitParts.js)
      const M = partMats(), split = [];
      if (shell) shell.traverse((o) => { if (o.isMesh) split.push(o); });
      for (const o of split) {
        cutBoxes(o.geometry, STICK_CUT);
        cutPieces(o.geometry, [[0.17, 0.3, 2.0, 0.88, 1.65, 2.95], [-0.88, 0.3, 2.0, -0.17, 1.65, 2.95], [-0.34, 1.8, 1.76, 0.34, 2.11, 2.79], [-0.7, 1.3, 1.28, 0.7, 1.66, 1.805], [-0.61, 1.4, 1.7, 0.59, 1.64, 1.96]]);
        cutSides(o.geometry);
        slimPosts(o.geometry, postAxes());
        // creased smooth normals (the FG shell's faceted / pinched shading on the sills and posts), then the AO bake
        const old = o.geometry; o.geometry = toCreasedNormals(old, 0.75); old.dispose();
        bakeAO(o.geometry);
        o.material = [].concat(o.material).map((mt) => { const k = mt.clone(); k.vertexColors = true; return k; })[0];
        M.glare.vertexColors = M.floor.vertexColors = true;
        splitShell(o, M);
      }
    },
  });
  await fgp.load();
  ck.fg = fgp;
  // ---- live displays on the FG screen faces: captain PFD, centre-left, centre-right, FO PFD; ENG on the standby LCD
  const mfds = faces.filter((n) => n.userData.obj === 'EFIS.screen').map((n) => ({ n, x: centre(n).x })).sort((a, b) => a.x - b.x);
  const names = ['mfd1', 'mfd2', 'mfd3', 'mfd4'];
  const lcd = faces.find((n) => n.userData.obj === 'lcd');
  const fgScreens = mfds.map((f, i) => [names[i], f.n]);
  if (lcd) fgScreens.push(['eng1', lcd]);
  for (const [name, node] of fgScreens) {
    const sc = ck.screens[name];
    if (!sc) continue;
    let src = null; node.traverse((o) => { if (o.isMesh && !src) src = o; });
    if (!src) continue;
    // the FG faces are square (MFD) / wide (LCD): the canvas follows (the A400M pages scale with the canvas height)
    const bb = src.geometry.boundingBox || (src.geometry.computeBoundingBox(), src.geometry.boundingBox);
    const sz = bb.getSize(new THREE.Vector3());
    const wide = Math.hypot(sz.x, 0) || 0.15, high = Math.hypot(sz.y, sz.z) || 0.15;
    const ph = Math.round((sc.w * high) / wide);
    if (ph !== sc.h) {
      sc.cv.width = sc.w; sc.cv.height = ph; sc.h = ph;
      const tx = new THREE.CanvasTexture(sc.cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
      sc.tex.dispose(); sc.tex = tx; sc.mesh.material.map = tx; sc.mesh.material.needsUpdate = true;
    }
    sc.mesh.material.side = THREE.DoubleSide;
    const me = new THREE.Mesh(faceUV(src.geometry.clone(), name === 'eng1' ? ck._fgN : null), sc.mesh.material);
    if (!ck._fgN) ck._fgN = me.geometry.userData.n;
    me.position.set(off[0], off[1], off[2] + 0.002); // just proud of the FG bezel's black backing
    me.name = 'c17-fg-screen-' + name;
    ck.group.add(me);
    const old = sc.mesh;
    for (const c of ck.clickables) if (c.obj === old) c.obj = me;
    sc.mesh = me;
    sc.fg = true;
  }
  // our canvases the FG instruments replace (standby ADI / ASI / ALT: FG ADI + ALT/ASI per pilot; 2nd engine page)
  for (const n of ['sadi', 'sasi', 'salt', 'eng2']) delete ck.screens[n];
  // ---- the procedural parts the FG deck replaces
  const keep = new Set();
  const keepObj = (o) => { if (o) keep.add(o); return o; };
  const reparent = (o, pos, rx = null) => { if (!o) return; ck.group.add(o); o.position.copy(pos); if (rx != null) o.rotation.set(rx, 0, 0); keepObj(o); return o; };
  // caution / advisory panel + its bezel: under the captain's PFD (blank panel there on the FG deck)
  if (ck.ann) {
    const A = new THREE.Group(); A.name = 'c17-ann';
    const host = ck.ann.mesh.parent, bars = host.children.filter((c) => Math.abs(c.position.x - 0.09) < 0.09 && Math.abs(c.position.y - 0.165) < 0.08 && c !== ck.ann.mesh);
    for (const o of [ck.ann.mesh, ...bars]) { o.position.x -= 0.09; o.position.y -= 0.165; A.add(o); }
    reparent(A, P(-0.485, 1.105, 1.712), -0.28);
  }
  // MASTER WARN / CAUT: on the glareshield face beside the panel-light controls
  for (const { b } of ck.masters) {
    const side = Math.sign(b.group.position.x), warn = Math.abs(b.group.position.x) < 0.68;
    reparent(b.group, P(side * (warn ? 0.668 : 0.622) + (side > 0 ? -0.012 : 0), 1.505, 1.766), -0.1);
  }
  // HUD combiners where the FG HUD glass hangs (stowed projector / mount is part of the FG shell)
  for (const H of ck.sec.huds || []) {
    const side = Math.sign(H.position.x);
    for (const c of [...H.children]) if (c.userData.hudArm) H.remove(c);
    reparent(H, P(side * 0.53, 1.71, 1.975), -0.08);
  }
  for (const pj of ck.sec.hudProj || []) pj.parent?.remove(pj);
  // sticks (FG ones cut out) at the FG stick bases; the C-17 stick stands ~1 m tall from the lower floor
  for (const st of ck.sticks || []) {
    const base = st.parent, side = Math.sign(base.position.x);
    base.scale.setScalar(1.45);
    reparent(base, P(side * 0.51, 0.335, 1.995));
  }
  for (const pd of ck.pedals || []) {
    const side = Math.sign(pd.p.position.x), dx = pd.sgn * 0.11;
    reparent(pd.p, P(side * 0.51 + dx, 0.44, 1.66));
    pd.z0 = pd.p.position.z;
  }
  // overhead panel: on the FG overhead console strip (narrower than ours: scaled to fit), cargo ramp switch plate kept
  // overhead panel: flush under our headliner on the roof line, front edge behind the windscreen header (the FG strip it
  // used to hang from, low in the windscreen view, is removed)
  if (ck.sec.overhead) { const os = 0.66, op = overheadPose(os); ck.sec.overhead.scale.setScalar(os); reparent(ck.sec.overhead, P(op.pos.x, op.pos.y, op.pos.z), op.rx); }
  if (ck.sec.rampPlate) { ck.sec.rampPlate.scale.setScalar(0.8); reparent(ck.sec.rampPlate, P(-0.03, 0.984, 2.7), -Math.PI / 2); }
  for (const k of ['floor', 'cb']) for (const o of ck.sec?.[k] || []) keepObj(o);
  for (const sec of ['main', 'glare', 'hud', 'ped', 'sides', 'seats']) for (const o of ck.sec?.[sec] || []) if (!keep.has(o) && o.parent === ck.group) ck.group.remove(o);
  // night floods under the glareshield lip / above the pedestal, day fill: moved to the FG deck's geometry
  [[-0.5, 1.33, 2.02], [0.5, 1.33, 2.02], [0, 1.88, 2.35]].forEach((p, i) => ck.floods[i]?.position.copy(P(...p)));
  ck.sky.position.copy(P(0, 1.6, 2.05));
  ck.fcu = null; ck.gauges = []; ck.clock = null; ck.trimWheel = null; ck.tillers = [];
  // clickables whose object left the scene
  const attached = (o) => { for (let p = o; p; p = p.parent) if (p === ck.group) return true; return false; };
  ck.clickables = ck.clickables.filter((c) => attached(c.obj));
  // ---- hit zones on the FG controls
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const zone = (box, label, extra) => {
    if (box.isEmpty()) return null;
    const me = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), hitMat);
    box.getCenter(me.position);
    const sz = box.getSize(new THREE.Vector3());
    me.scale.set(Math.max(sz.x, 0.02), Math.max(sz.y, 0.02), Math.max(sz.z, 0.02));
    me.name = 'c17-hit';
    ck.group.add(me);
    const c = { obj: me, label, ...extra };
    ck.clickables.push(c);
    return c;
  };
  const B = (inst, obj) => fgp.box(inst, obj);
  zone(B(/^Gears lever$/, /^lever(\.knob)?$/), 'İniş takımı kolu (G)', { act: () => ck.ctl.gear?.() });
  zone(B(/^Gears lever$/, /^test\.button$/), 'Lamba testi (takım + caution / advisory paneli)', { act: () => { ck.annTest = 2; } });
  zone(B(/^controlsQuad$/, /^parkingbreak\.knob$/), 'Park freni (V)', { act: () => ck.ctl.parking?.() });
  // zone riding on a moving FG part (lever heads): child of its innermost FG pivot, in the model frame
  const zoneLive = (inst, obj, label, extra, grow) => {
    const b = B(inst, obj).expandByScalar(grow), L = fgp.find(inst, obj), c = zone(b, label, extra);
    const pg = L?.chain?.[0]?.g;
    if (c && pg) { pg.add(c.obj); c.obj.position.sub(new THREE.Vector3(...off)); }
    return c;
  };
  // the four lever heads side by side (one hand across them, like the old deck's drag): one zone on lever 1's pivot
  zoneLive(/^controlsQuad$/, /^throttle\.lever\.[1-4]\.led$/, 'Gaz kolları 1-4 (sürükle · R / F)', { drag: 'throttle' }, 0.003);
  for (const sd of ['left', 'right']) zoneLive(/^controlsQuad$/, new RegExp(`^speebrake\\.lever\\.${sd}$`), 'Spoiler kolu (tıkla: RET → 1/2 → FULL · N)', { act: () => ck.ctl.spoiler?.() }, 0.005);
  zone(B(/^controlsQuad$/, /^flap\.knob$/), 'Flap kolu (tıkla: UP → 1/2 → 3/4 → FULL)', { act: () => ck.ctl.flap?.() });
  zone(B(/^Brakes anti skid switch$/, /^switch$/), 'AUTOBRAKE / anti-skid (tıkla: OFF / MIN / MED / MAX / RTO)', { act: () => { ck.autobrakeI = (ck.autobrakeI + 1) % 5; } });
  for (const pl of [/^PanelLighting$/, /^PanelLighting-fo$/]) zone(B(pl, /knob/), 'Panel ışıkları (tıkla: kademe)', { act: () => ck._cyclePanelLights() });
  for (const [obj, t] of [[/^CMD-A$/, 'AP CMD A'], [/^CMD-B$/, 'AP CMD B'], [/^cap-fd$/, 'FD (kaptan)'], [/^fo-fd$/, 'FD (yardımcı pilot)'], [/^at-arm$/, 'A/T ARM'], [/^HDG-SEL_[01]$/, 'HDG SEL'], [/^ALT-HLD$/, 'ALT HLD'], [/^V\/S$/, 'V/S'], [/^APP$/, 'APPR'], [/^VOR-LOC$/, 'VOR / LOC'], [/^L-NAV$/, 'LNAV'], [/^V-NAV$/, 'VNAV'], [/^LVL-CHG\.$/, 'LVL CHG'], [/^SPEED$/, 'SPEED'], [/^N1$/, 'N1']]) zone(B(/^AUTOPILOT$/, obj), `AFCS ${t} (otopilot yok: gösterge)`, { act: () => {} });
  // instrument names on hover
  const LB = [[/^AI$/, 'ADI — kaptan'], [/^AI\.FO$/, 'ADI — yardımcı pilot'], [/^Altasi$/, 'İrtifa / hız göstergesi — kaptan'], [/^Altasi\.FO$/, 'İrtifa / hız göstergesi — yardımcı pilot'], [/^FlapIndicator$/, 'Flap / slat göstergesi'], [/^SpeedbrakeIndicator$/, 'Spoiler göstergesi'], [/^HStab Trim$/, 'Stabilizer trim göstergesi'], [/^Brakes pressure$/, 'Fren basıncı'], [/^CDU1$/, 'MCD 1 (görev bilgisayarı klavyesi)'], [/^CDU2$/, 'MCD 2']];
  for (const [inst, lb] of LB) {
    const b = B(inst, /./);
    if (b.isEmpty()) continue;
    const c = b.getCenter(new THREE.Vector3()), h = b.getSize(new THREE.Vector3()).multiplyScalar(0.36); // core only: neighbours overlap
    b.min.set(c.x - h.x, c.y - h.y, b.max.z - 0.004); b.max.set(c.x + h.x, c.y + h.y, b.max.z);
    zone(b, lb, null);
  }
  ck.levers = {}; // the FG quadrant animates the levers
  ck.parkHandle = null; ck.myGear = null; ck.gearLamps = []; ck.gearLight = null; ck.autobrake = null; ck.panelKnob = null;
  look(ck, fgp, shell);
  // aircraft data plate instead of the FG community placard (scrolling multiplayer ids)
  fgp.model.traverse((o) => { if (o.isMesh && o.material?.name === 'idPlackard_scroll') { faceUV(o.geometry); o.material = dataPlate(); } });
  ourParts(ck, off);
  // scene environment (sky reflections) bound per material again: the old anchor (procedural PFD) left the scene
  const anchor = ck.screens.mfd1?.mesh;
  if (anchor) { anchor.frustumCulled = false; ck._envTex = null; Cockpit.prototype._bindSceneEnv.call(ck, anchor); }
  return fgp;
}

// planar UVs over the face (the converter's atlas UVs of these untextured faces point at one texel): u to the right,
// v up the (tilted) panel, v = 1 at the top like the canvas
function faceUV(g, nHint) {
  const pos = g.attributes.position, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const idx = g.index;
  a.fromBufferAttribute(pos, idx ? idx.getX(0) : 0); b.fromBufferAttribute(pos, idx ? idx.getX(1) : 1); c.fromBufferAttribute(pos, idx ? idx.getX(2) : 2);
  const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
  if (n.z < 0) n.negate(); // the faces look aft (+Z) at the crew
  if (nHint) n.copy(nHint);
  g.userData.n = n.clone();
  const r = new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x).normalize();
  const up = new THREE.Vector3().crossVectors(n, r).normalize();
  if (up.y < 0) up.negate();
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i); const u = p.dot(r), v = p.dot(up); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i); uv[2 * i] = (p.dot(r) - u0) / (u1 - u0); uv[2 * i + 1] = (p.dot(up) - v0) / (v1 - v0); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// the shell texture (a re-used exterior map: grey-blue skin, brown floor, saturated blue seat cloth) -> the real deck:
// brown floor / kick panels -> dark grey rubber, seat cloth -> the C-17's muted blue sheepskin, greys slightly cooler
function regrade(tex) {
  const im = tex.image;
  if (!im || !im.width) return tex;
  const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
  const x = cv.getContext('2d', { willReadFrequently: true });
  x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, cv.width, cv.height), a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    const r = a[i], g = a[i + 1], b = a[i + 2], l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (r > b + 12 && r >= g) { const k = l * 0.55; a[i] = k; a[i + 1] = k * 1.02; a[i + 2] = k * 1.05; } // warm -> dark grey
    else { a[i] = l * 0.94 + r * 0.06; a[i + 1] = l * 0.93 + g * 0.07; a[i + 2] = l * 0.9 + b * 0.1; } // grey-blue skin map -> neutral paint grey
  }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = tex.colorSpace; t.flipY = tex.flipY; t.wrapS = tex.wrapS; t.wrapT = tex.wrapT; t.anisotropy = 8;
  t.channel = tex.channel; t.offset.copy(tex.offset); t.repeat.copy(tex.repeat);
  return t;
}

function dataPlate() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#101112'; x.fillRect(0, 0, 512, 256); x.strokeStyle = '#b79a45'; x.lineWidth = 5; x.strokeRect(12, 12, 488, 232);
  x.fillStyle = '#d2b45c'; x.textAlign = 'center'; x.font = '700 64px "Arial Narrow", Arial, sans-serif'; x.fillText('C-17A', 256, 92);
  x.font = '600 38px "Arial Narrow", Arial, sans-serif'; x.fillText('GLOBEMASTER III', 256, 146); x.fillText('4 × F117-PW-100', 256, 206);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.2, name: 'c17-plate' });
}

// our parts in the pit frame (c17pitParts.js): posts, headliner, seats, sidewall trim panels
function ourParts(ck, off) {
  const G = new THREE.Group(); G.name = 'c17-parts'; G.position.set(...off); ck.group.add(G);
  const eyeL = new THREE.Vector3(-0.5, 1.66, 2.48), eyeR = new THREE.Vector3(0.5, 1.66, 2.48);
  for (const [A, B] of postAxes()) G.add(postMesh(A, B, A[0] > 0.01 ? eyeR : eyeL));
  G.add(headliner());
  G.add(glareTop());
  for (const sx of [-1, 1]) G.add(hudUnit(sx));
  for (const sx of [-1, 1]) { const S = crewSeat(); S.position.set(sx * 0.52, 0.34, 2.42); G.add(S); }
  for (const sx of [-1, 1]) G.add(sideLiner(sx));
  return G;
}

function centre(node) {
  const b = new THREE.Box3();
  node.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); b.union(o.geometry.boundingBox); } });
  return b.getCenter(new THREE.Vector3());
}

// drop the triangles whose centroid lies in one of the boxes [x0, y0, z0, x1, y1, z1] (geometry frame)
function cutBoxes(g, boxes) {
  const pos = g.attributes.position, idx = g.index;
  const n = idx ? idx.count : pos.count, keep = [];
  const c = [0, 0, 0];
  for (let t = 0; t < n; t += 3) {
    const ia = idx ? idx.getX(t) : t, ib = idx ? idx.getX(t + 1) : t + 1, ic = idx ? idx.getX(t + 2) : t + 2;
    for (let k = 0; k < 3; k++) c[k] = (pos.getComponent(ia, k) + pos.getComponent(ib, k) + pos.getComponent(ic, k)) / 3;
    if (boxes.some((b) => c[0] > b[0] && c[0] < b[3] && c[1] > b[1] && c[1] < b[4] && c[2] > b[2] && c[2] < b[5])) continue;
    keep.push(ia, ib, ic);
  }
  g.setIndex(keep);
}

// ---- material pass: the FG WIP grey -> C-17 deck colours (after the reference photos, _dbg/c17ref): light-medium
// grey panels, near-black glareshield and AFCS heads, dark grey pedestal / consoles, grey-blue seat cloth, dark floor.
// The shell's texture is a flat AO-ish grey: kept as detail under a colour multiply; roughness / micro-surface ours.
function look(ck, fgp, shell) {
  const seen = new Set();
  fgp.model.traverse((o) => {
    if (!o.isMesh && !o.isBatchedMesh) return;
    for (const mt of [].concat(o.material)) {
      if (!mt || seen.has(mt) || mt.transparent) continue;
      seen.add(mt);
      const n = mt.name || '';
      // shell: the FG map is a re-used exterior skin (random streaks): plain satin paint over our baked AO instead
      if (/C-17-Cockpit/i.test(n) && mt.vertexColors) { mt.map = null; mt.color.set(0xa2a7aa); mt.roughness = 0.66; mt.metalness = 0; microSurface(mt, 0.16, 0.6); }
      else if (/C-17-Cockpit/i.test(n)) { mt.color.setRGB(0.78, 0.8, 0.82); mt.roughness = 0.8; mt.metalness = 0; if (mt.map) mt.map = regrade(mt.map); microSurface(mt, 0.18, 0); }
      else if (/maindash|dash-surface/i.test(n)) { mt.color.setRGB(1.0, 1.02, 1.05); mt.roughness = 0.72; mt.metalness = 0; microSurface(mt, 0.15, 0); }
      else { mt.roughness = Math.max(mt.roughness ?? 0.6, 0.55); mt.metalness = Math.min(mt.metalness ?? 0, 0.2); }
      mt.envMapIntensity = 0.5;
    }
    o.receiveShadow = true;
  });
  // the shell carries the big furniture: it casts (sun through the windows over the panel / seats)
  if (shell) shell.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  ck.fgShell = [];
  fgp.model.traverse((o) => { if (o.isMesh && /C-17-Cockpit/i.test(o.material?.name || '')) { o.castShadow = true; ck.fgShell.push(o); } });
}
