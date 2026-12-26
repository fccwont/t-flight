// A400M flight deck shell from FlightGear: the A380-omega deck (GPL-2.0, assets/models/a380_pit.glb, same import as the civil
// A380). The A400M deck is the A380's closest relative (same eight-LCD Airbus layout, FCU, KCCUs, sidesticks); no detailed
// A400M office exists for FlightGear. The A400M pages, warnings and callbacks stay ours (a400cockpit.js / a400mfd.js).
// Called from A400Aircraft after A400Cockpit.build(); on any error the procedural deck stays.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Cockpit } from './cockpit.js';
import { SR71FGPit } from './sr71fgpit.js';
import { A380Look } from '../aircraft/a380/a380Look.js';

const URL_PIT = new URL('../../assets/models/a380_pit.glb', import.meta.url).href;
const EYE = [-0.54, -1.58, -19.5]; // captain's eye in the pit frame
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// our screen -> FG display objects
const FACES = { pfdL: ['panel', ['Cube.237']], ndL: ['panel', ['nd.l', 'vsd.l']], ewd: ['panel', ['ewd']], ndR: ['panel', ['nd.r', 'vsd.r']], pfdR: ['panel', ['Cube.233']], sd: ['pedestal', ['sd']], mfdL: ['pedestal', ['mfd.l']], mfdR: ['pedestal', ['mfd.r']], isis: ['panel', ['Plane.013']] };

function get(ck, p) {
  const s = ck._s || {}, cs = s.ctlState || {}, fm = ck.fm, c = fm.controls, es = cs.engStates || [];
  p = p.replace(/^\//, '');
  const i = +(/engine\[(\d)\]/.exec(p)?.[1] ?? 0);
  if (/\/throttle$/.test(p)) return clamp(s.throttle ?? c.throttle, 0, 1);
  if (/cutoff$/.test(p)) return es[i] ? (es[i] === 'off' ? 1 : 0) : cs.engRunning ? 0 : 1;
  if (p === 'controls/flight/elevator') return -(c.pitch || 0);
  if (p === 'controls/flight/aileron') return c.roll || 0;
  if (p === 'controls/flight/rudder') return c.yaw || 0;
  if (/flight\/flaps$/.test(p)) return s.flap || 0;
  if (/flight\/(spoilers|speedbrake)$/.test(p)) return s.sb || 0;
  if (/gear-down$/.test(p)) return (cs.gearHandle ?? 1) ? 1 : 0;
  if (/brake-parking$/.test(p)) return cs.parking ? 1 : 0;
  if (/gear\[\d\]\/position-norm$/.test(p)) return fm.gearPos ?? 1;
  if (/outputs\/avionics$/.test(p)) return s.power === false ? 0 : 24;
  if (/lighting\/(nav|beacon|strobe|logo)/.test(p)) return cs.lights ? 1 : 0;
  if (/landing-lights|taxi-light/.test(p)) return cs.landLight ? 1 : 0;
  if (/APU\/(master-switch|start)/.test(p)) return cs.apu && cs.apu !== 'off' ? 1 : 0;
  if (/contact\/(batt|apu_bat|ess)/.test(p)) return cs.battery ? 1 : 0;
  if (/contact\/engine_|apu_gen|bus_tie|bleed-on|pack-on|hotair-on|pump|ac_ess|commercial|galley|pax_sys|elmu|xfr|trim/.test(p)) return 1;
  if (p === 'instrumentation/altimeter/setting-inhg') return 29.92;
  return 0;
}

// plane over the crew-facing side of an FG display object: { c, w, h, tilt }
function faceOf(nodes, model) {
  const inv = model.matrixWorld.clone().invert(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), M = new THREE.Matrix4();
  const tris = [];
  for (const n of nodes) n.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry, p = g.attributes.position, ix = g.index, cnt = ix ? ix.count : p.count; M.multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < cnt; i += 3) {
      const q = [a, b, c].map((v, k) => v.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(M).clone());
      const t = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])), l = t.length();
      if (l > 1e-10) tris.push({ q, t, nz: t.z / l });
    }
  });
  let sel = tris.filter((x) => x.nz > 0.5);
  if (!sel.length) sel = tris.filter((x) => x.nz < -0.5).map((x) => ({ ...x, t: x.t.negate() }));
  if (!sel.length) return null;
  const n = new THREE.Vector3(), bx = new THREE.Box3();
  for (const x of sel) { n.add(x.t); for (const v of x.q) bx.expandByPoint(v); }
  n.normalize();
  const s = bx.getSize(new THREE.Vector3()), ctr = bx.getCenter(new THREE.Vector3()).addScaledVector(n, 0.0025);
  return { c: ctr, w: s.x - 0.005, h: Math.hypot(s.y, s.z) - 0.005, tilt: -Math.atan2(n.y, n.z) };
}

export async function loadA400Deck(ck, ac) {
  const off = [0, ac.eye.y - EYE[1], ac.eye.z - EYE[2]], P = (x, y, z) => new THREE.Vector3(x + off[0], y + off[1], z + off[2]);
  const look = new A380Look({ world: ck.world }), faces = {};
  const fgp = new SR71FGPit({
    parent: ck.group, get: (p) => get(ck, p), world: ck.world, url: URL_PIT, offset: off, name: 'a400-fg-deck', envIntensity: 0.6, castShadow: false, decoder: MeshoptDecoder, dialMat: () => false,
    prep: (m) => {
      m.traverse((o) => { // meshopt-quantised attributes -> float (the batching bakes matrices into the vertices)
        const g = o.geometry; if (!g) return;
        for (const k of ['position', 'normal', 'uv']) {
          const a = g.attributes[k]; if (!a || (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized)) continue;
          const f = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j);
          g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize));
        }
      });
      m.updateMatrixWorld(true);
      const anim = m.getObjectByName('animated') || m, all = anim.children.filter((n) => n.userData?.inst);
      for (const [name, [inst, objs]] of Object.entries(FACES)) {
        const ns = all.filter((n) => n.userData.inst === inst && objs.includes(n.userData.obj)), f = ns.length && faceOf(ns, m);
        if (f) { faces[name] = f; for (const n of ns) anim.remove(n); } else console.warn('a400 deck: no face', name);
      }
      look.restyle(m);
      look.seats(all.filter((n) => n.userData.inst === 'flightdeck' && /^Cube\.(009|010|011|012|022|023|412|413|415|416|417|418|421|424|425|426|427)$/.test(n.userData.obj)));
    },
  });
  const lights = new Set([...ck.floods, ck.sky]), old = ck.group.children.filter((o) => !lights.has(o));
  await fgp.load();
  for (const o of old) ck.group.remove(o);
  ck.fg = fgp; ck.fgLook = look;

  // ---- our live pages on the FG faces
  const cover = ck._dispGlass;
  for (const [name, f] of Object.entries(faces)) {
    const sc = ck.screens[name]; if (!sc) continue;
    const g = new THREE.Group(); g.position.copy(f.c).add(new THREE.Vector3(...off)); g.rotation.x = f.tilt; ck.group.add(g);
    const ph = Math.round((sc.w * f.h) / f.w);
    if (Math.abs(ph - sc.h) > 2) { sc.cv.height = ph; sc.h = ph; const t = new THREE.CanvasTexture(sc.cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; sc.tex.dispose(); sc.tex = t; sc.mesh.material.map = t; }
    const me = new THREE.Mesh(new THREE.PlaneGeometry(f.w, f.h), sc.mesh.material), gl = new THREE.Mesh(new THREE.PlaneGeometry(f.w, f.h), cover);
    gl.position.z = 0.0015; gl.renderOrder = 3; g.add(me, gl);
    for (const c of ck.clickables) if (c.obj === sc.mesh) c.obj = me;
    sc.mesh = me;
  }
  for (const n of Object.keys(ck.screens)) if (!faces[n]) delete ck.screens[n];
  // ---- FCU windows: cut-outs of our one strip canvas
  for (const [u, x0, x1] of [[0.0875, -0.112, -0.068], [0.3375, -0.054, -0.016], [0.625, 0.034, 0.086], [0.8875, 0.088, 0.128]]) {
    const w = x1 - x0, g = new THREE.PlaneGeometry(w, 0.013), uv = g.attributes.uv, du = 0.07;
    for (let i = 0; i < uv.count; i++) uv.setX(i, u + (uv.getX(i) - 0.5) * 2 * du * 0.9);
    const me = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: ck.fcu.tex, toneMapped: false, transparent: true })); me.position.copy(P((x0 + x1) / 2, -1.795, -20.236)); ck.group.add(me);
  }
  // ---- master warning / caution on the glareshield, either side of the FCU
  for (const { b, kind } of ck.masters) { const sx = Math.sign(b.group.position.x); b.group.position.copy(P(sx * (kind === 'warn' ? 0.4 : 0.445), -1.79, -20.2)); b.group.rotation.set(0, 0, 0); b.group.scale.setScalar(0.9); ck.group.add(b.group); }
  // ---- lights
  [[-0.5, -1.5, -19.85], [0.5, -1.5, -19.85], [0, -1.3, -19.3]].forEach((p, i) => ck.floods[i]?.position.copy(P(...p)));
  ck.sky.position.copy(P(0, -1.15, -19.6));

  // ---- hit zones
  const attached = (o) => { for (let p = o; p; p = p.parent) if (p === ck.group) return true; return false; };
  ck.clickables = ck.clickables.filter((c) => attached(c.obj));
  const hit = new THREE.MeshBasicMaterial({ visible: false }), C = () => ck.ctl;
  const zone = (inst, obj, label, o) => {
    const b = fgp.box(inst, obj); if (b.isEmpty()) return console.warn('a400 deck: no zone', label);
    const s = b.getSize(new THREE.Vector3()), me = new THREE.Mesh(new THREE.BoxGeometry(...s.toArray().map((v) => Math.max(0.018, v + 0.003))), hit);
    b.getCenter(me.position); ck.group.add(me); ck.clickables.push({ obj: me, label, ...o });
  };
  const Pd = /^pedestal$/, O = /^ohp$/, Pn = /^panel$/;
  zone(Pn, /^lever\.gear$/, 'İniş takımı kolu (G)', { act: () => C().gear?.() });
  zone(Pd, /^throttle/, 'Güç kolları (sürükle · R / F)', { drag: 'throttle' });
  for (let i = 0; i < 4; i++) zone(Pd, new RegExp(`^sw\\.eng\\.${i + 1}\\.master$`), `ENG MASTER ${i + 1}: marş / kapat (APU havası gerekir · otomatik: Ctrl+E)`, { act: () => C().engineSw?.(i) });
  zone(Pd, /^brake_selector$/, 'Park freni (V)', { act: () => C().parking?.() });
  zone(Pd, /^flapselector$/, 'Flap kolu (FBW: takımla otomatik)', { act: () => {} });
  zone(Pd, /^speed_brake$/, 'Speed brake kolu (N)', { act: () => C().speedbrake?.() });
  zone(Pd, /^sd\./, 'ECAM kontrol paneli — tıkla: SD sayfası', { act: () => { const l = ck.PAGES.sd, p = ck.state.pages; p.sd = l[(l.indexOf(p.sd) + 1) % l.length]; ck.redraw = 'sd'; } });
  for (const k of ['1', '2', 'apu', 'ess']) zone(O, new RegExp(`^btn\\.elec\\.bat\\.${k}$`), 'BAT (akü): aç / kapa', { act: () => C().battery?.() });
  zone(O, /^btn\.apu\.master$/, 'APU MASTER: çalıştır / kapat', { act: () => C().apu?.() });
  zone(O, /^btn\.apu\.start$/, 'APU START', { act: () => C().apu?.() });
  for (const k of ['nav', 'beacon', 'strobe', 'logo']) zone(O, new RegExp(`^sw\\.${k}$`), `${k.toUpperCase()} ışıkları (L)`, { act: () => C().lights?.() });
  for (const k of ['land', 'nose']) zone(O, new RegExp(`^sw\\.${k}$`), 'İniş / taksi farı (Shift+L)', { act: () => C().landLight?.() });
  zone(O, /^sw\.storm$/, 'Kokpit ışıkları (tıkla: parlaklık)', { act: () => ck._cyclePanelLights() });
  zone(O, /^btn\.fuel\.outer\.xfr$/, 'Kargo rampası / kapı (M)', { act: () => C().bay?.() });
  // what update() moves on the procedural deck: detached, harmless
  ck._litPanels = null; ck.fgDeck = true;
  const anchor = ck.screens.pfdL.mesh; anchor.frustumCulled = false; ck._envTex = null; Cockpit.prototype._bindSceneEnv.call(ck, anchor);
  ac.eye.x = EYE[0];
  return fgp;
}
