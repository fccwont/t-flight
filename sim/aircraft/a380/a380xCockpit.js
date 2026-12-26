// Airbus A380-800 flight deck, medium / high quality: the FlyByWire A380X cockpit (original 3D assets by FlyByWire
// Simulations, CC BY-NC 4.0, github.com/flybywiresim/aircraft-large-files) packed by tools/gltf/pack_a380x.mjs.
// quality=low, GPUs without BC textures and load errors keep the FlightGear deck of a380Cockpit.js.
//
// Same logic as A380Cockpit (FCU, A/T law, autobrake, checklist guides, systems of a380Deck.js); new here: the model
// (a380xPit.js), its controls (a380xDeck.js), light levels (a380xLook.js) and screens (a380xDisplays.js).
// Source frame s: metres, x left, y up, z forward -> pit frame (-x, y + DY, -z + DZ) -> body = pit + (0, -CGZ, -CGX).
// DY / DZ put the source windscreen on the windscreen of our exterior model (within 3 cm).
import * as THREE from 'three';
import { A380Cockpit } from './a380Cockpit.js';
import { A380XPit, a380xSupported, coated } from './a380xPit.js';
import { A380XDeck } from './a380xDeck.js';
import { A380XLook } from './a380xLook.js';
import { A380XDisplays } from './a380xDisplays.js';

const BASE = new URL('../../../assets/models/', import.meta.url).href;
export const A380XPIT_CREDITS = '3D flight deck: A380X cockpit by FlyByWire Simulations (flybywiresim.com), CC BY-NC 4.0, https://github.com/flybywiresim/aircraft-large-files — simplified and repacked for this simulator; not endorsed by FlyByWire';
const DY = -4.82, DZ = 12.42;
const EYE = [0.524, 3.158, 32.07]; // source frame: FlyByWire's pilot camera
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// big shells that throw shadows into the deck (the small parts would only cost draw calls)
const CASTER = /WINDOW_STRUCTURE|WINDSHIELD_FRAME|CEILING|GLARESHIELD|SIDEWALLS?_?(01|02|FRONT)|BACKWALL|MIP0[1-4]|OVHD01|SEATS0|PEDESTAL0[124]|SIDEBOARDS01|WINDOW_RIM|SEAT_TEXTILE|LEATHER/;
const UNIT = new THREE.BoxGeometry(1, 1, 1), ZONE = new THREE.MeshBasicMaterial();
// knobs: round zones (x, y, z axis), so that the corners of the box do not cover the neighbours
const ROUND = ['X', 'Y', 'Z'].map((a) => { const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 10); if (a === 'X') g.rotateZ(Math.PI / 2); if (a === 'Z') g.rotateX(Math.PI / 2); return g; });
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

export { a380xSupported };
export class A380XCockpit extends A380Cockpit {
  constructor(opts) {
    super(opts);
    this.group.name = 'a380x-pit';
    this.batches = [];
    this.duBright = { pfdL: 1, ndL: 1, mfdL: 1, pfdR: 1, ndR: 1, mfdR: 1, ewd: 1, sd: 1 };
    this.knobLt = { integ: 0.8, main: 0.5, ped: 0.5, amb: 0.2 };
    this._ez = {};
    this._pr = new Map();
  }

  // source frame -> body
  src(x, y, z) { const P = this.PIT; return new THREE.Vector3(-x + P.ox, y + DY + P.oy, -z + DZ + P.oz); }

  async load(progress = () => {}) {
    const ac = this.ac;
    progress(0.05, 'A380 kokpiti yükleniyor…');
    this.PIT = { ox: 0, oy: -ac.CGZ, oz: -ac.CGX };
    const pit = (this.pit = new A380XPit({ world: this.world, renderer: this.renderer, hi: /high|ultra/.test(ac.Q?.level) }));
    await pit.load(BASE, (f) => progress(0.05 + 0.8 * f, 'A380 kokpiti yükleniyor…'));
    this.model = pit.group;
    pit.group.position.copy(this.src(0, 0, 0));
    this.group.add(pit.group);
    ac.root.add(this.group);
    const e = this.src(...EYE), f = this.src(-EYE[0], EYE[1], EYE[2]);
    ac.eye.copy(e);
    if (ac.seats) { ac.seats[0].eye.copy(e); ac.seats[1].eye.copy(f); }
    progress(0.9, 'Göstergeler bağlanıyor…');
    for (const m of pit.meshes) m.castShadow = CASTER.test(m.name) && !m.material.transparent && !m.material.userData.mv;
    this.zones = new THREE.Group();
    this.zones.name = 'a380x-zones';
    this.zones.visible = false; // (the raycaster does not look at visible)
    this.group.add(this.zones);
    this.look = new A380XLook({ world: this.world, pit, cp: this });
    this.deck = new A380XDeck(this);
    this.deck.feed();
    this._displays();
    this.deck.bind();
    this.look.floodLights(this.group, (x, y, z) => this.src(x, y, z));
    const edges = new THREE.EdgesGeometry(UNIT);
    this.highlight = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.9, depthTest: false }));
    this.guideBox = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthTest: false }));
    for (const b of [this.highlight, this.guideBox]) { b.matrixAutoUpdate = false; b.visible = false; b.renderOrder = 10; this.group.add(b); }
    const st = this.sys.state;
    this.mcp.hdg = st.ap?.hdgBug ?? 0;
    this.mcp.alt = st.ap?.altTarget ?? 10000;
    this.deck.setAb(0);
    this.stats = { ...pit.stats, zones: this.hits.length };
    this.group.visible = false;
    progress(1, 'A380 kokpiti hazır');
    return this;
  }

  // ------------------------------------------------------------------------------------------- click zones
  _zone(ctl, geo = UNIT) {
    const h = new THREE.Mesh(geo, ZONE);
    h.matrixAutoUpdate = false; h.userData.ctl = ctl; h.userData.noLOD = true;
    this.zones.add(h); this.hits.push(h);
    return h;
  }
  _place(h, c, q, s) { // c, q in the source frame
    h.position.copy(this.src(c.x, c.y, c.z)); h.quaternion.multiplyQuaternions(TURN, q); h.scale.copy(s); h.updateMatrix(); h.matrixWorldNeedsUpdate = true;
  }
  // zone on a part of the model; follow: moves with the lever
  hitPart(name, ctl, { pad = 0.002, follow = false } = {}) {
    const b = this.pit.box(name); if (!b) return null;
    const s = b.s, d = [Math.abs(s.y - s.z), Math.abs(s.x - s.z), Math.abs(s.x - s.y)], ax = d.indexOf(Math.min(...d)), m = 0.012;
    const h = this._zone(ctl, /^(KNOB_|PUSH_KNOB|LIGHTING_Knob|ENG_START)/.test(name) ? ROUND[ax] : UNIT);
    h.userData.name = name;
    this._place(h, b.c, b.q, b.s.set(Math.max(b.s.x + pad, m), Math.max(b.s.y + pad, m), Math.max(b.s.z + pad, m)));
    if (follow) { const p = this.pit.byName.get(name), x = p.box; (this._follow ||= []).push({ h, p, c: new THREE.Vector3((x[0] + x[3]) / 2, (x[1] + x[4]) / 2, (x[2] + x[5]) / 2), s: h.scale.clone(), e: null }); }
    return h;
  }
  hitScreen(name, ctl) {
    const S = this.displays?.screens[name]; if (!S) return null;
    const h = this._zone(ctl), g = S.mesh.geometry.parameters;
    h.position.copy(S.mesh.position); h.quaternion.copy(S.mesh.quaternion); h.scale.set(g.width, g.height, 0.004); h.updateMatrix(); h.matrixWorldNeedsUpdate = true;
    return h;
  }

  // pushbutton travel (down and up again), wall clock: the page may be paused
  press(name) { const p = this.pit.byName.get(name); if (p) this._pr.set(p.ch.has(name) ? name : p.ch.keys().next().value, performance.now()); }
  // our exterior model's tinted window glass: its veil and edges would show in the source's own, differently cut windows
  setVisible(v) { super.setVisible(v); for (const m of this.ac.model?.children || []) if (m.material?.name === 'col') m.visible = !v; }

  // 0..1 value approaching its target (levers)
  ease(key, target, speed = 4) { const v = this._ez[key]; return (this._ez[key] = v == null ? target : v + clamp(target - v, -speed * this._rdt, speed * this._rdt)); }

  // ------------------------------------------------------------------------------------------- displays
  // plane of a source screen quad: u runs to the pilots' right, v down
  _quad(name, pos, uv, px, lift = 0.0005, xr = null) { // xr: only the strip x0..x1 of it
    const n = pos.length / 3, V = [], c = new THREE.Vector3(); let mu = 0, mv = 0;
    for (let i = 0; i < n; i++) { const p = new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); V.push(p); c.add(p); mu += uv[i * 2]; mv += uv[i * 2 + 1]; }
    c.multiplyScalar(1 / n); mu /= n; mv /= n;
    let uu = 0, vv = 0, w = 0; const pu = new THREE.Vector3(), pv = new THREE.Vector3();
    V.forEach((p, i) => { const u = uv[i * 2] - mu, v = uv[i * 2 + 1] - mv, d = p.clone().sub(c); uu += u * u; vv += v * v; w += u * v; pu.addScaledVector(d, u); pv.addScaledVector(d, v); });
    const D = uu * vv - w * w, R = pu.clone().multiplyScalar(vv).addScaledVector(pv, -w).divideScalar(D).normalize(), dn = pv.clone().multiplyScalar(uu).addScaledVector(pu, -w).divideScalar(D);
    if (R.x > 0) R.negate(); // (the pilots' right is -x)
    const N = new THREE.Vector3().crossVectors(R, dn.negate()).normalize(); if (_v.set(0, EYE[1], EYE[2]).sub(c).dot(N) < 0) N.negate(); // towards the seats
    const U = new THREE.Vector3().crossVectors(N, R).normalize();
    let r0 = 9, r1 = -9, u0 = 9, u1 = -9;
    for (const p of V) { const d = _v.copy(p).sub(c), a = d.dot(R), b = d.dot(U); r0 = Math.min(r0, a); r1 = Math.max(r1, a); u0 = Math.min(u0, b); u1 = Math.max(u1, b); }
    if (xr) { r0 = c.x - xr[1]; r1 = c.x - xr[0]; }
    c.addScaledVector(R, (r0 + r1) / 2).addScaledVector(U, (u0 + u1) / 2).addScaledVector(N, lift);
    const flip = (a) => new THREE.Vector3(-a.x, a.y, -a.z);
    return { name, c: this.src(c.x, c.y, c.z), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(flip(R), flip(U), flip(N))), s: [r1 - r0, u1 - u0], px };
  }

  _displays() {
    const S = this.pit.J.screens, F = [], hi = /high|ultra/.test(this.ac.Q?.level) ? 512 : 384;
    const one = (mat, node, name, px, lift) => { const s = (S[mat] || []).find((x) => !node || x.node === node); if (s) F.push(this._quad(name, s.pos, s.uv, px, lift)); else console.warn('A380X: no screen', mat, node); };
    one('SCREEN_DU_PFDL', '', 'pfdL', hi); one('SCREEN_DU_NDL', '', 'ndL', hi); one('SCREEN_DU_EWD', '', 'ewd', hi); one('SCREEN_DU_NDR', '', 'ndR', hi); one('SCREEN_DU_PFDR', '', 'pfdR', hi);
    one('SCREEN_DU_SD', '', 'sd', hi); one('SCREEN_DU_MFD', 'SCREEN_DU_MFDL', 'mfdL', hi); one('SCREEN_DU_MFD', 'SCREEN_DU_MFDR', 'mfdR', hi);
    one('SCREEN_ISIS_1', '', 'isis', 256); one('SCREEN_ISIS_2', '', 'isis2', 256); one('CLOCK', '', 'clock', 128); one('BAT', '', 'bat', 128); one('RTPI', '', 'rtpi', 128);
    one('SCREEN_DU_RMP_1', '', 'rmp1', 256); one('SCREEN_DU_RMP_2', '', 'rmp2', 256); one('SCREEN_DU_RMP_3', '', 'rmp3', 256);
    one('SCREEN_OIT_LEFT', '', 'oitL', 384); one('SCREEN_OIT_RIGHT', '', 'oitR', 384);
    // the FCU windows are strips of one mesh; the two EFIS strips stay dark
    const fcu = S.FCU?.[0];
    if (fcu) {
      const up = fcu.pos.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i]; return i; }, G = new Map();
      for (let i = 0; i < fcu.idx.length; i += 3) { const a = root(fcu.idx[i]); up[root(fcu.idx[i + 1])] = a; up[root(fcu.idx[i + 2])] = a; }
      for (const i of new Set(fcu.idx)) { const r = root(i); if (!G.has(r)) G.set(r, { x: 0, pos: [], uv: [] }); const q = G.get(r); q.pos.push(...fcu.pos.slice(i * 3, i * 3 + 3)); q.uv.push(...fcu.uv.slice(i * 2, i * 2 + 2)); }
      const Q = [...G.values()]; for (const q of Q) for (let i = 0; i < q.pos.length; i += 3) q.x += q.pos[i] / (q.pos.length / 3);
      const at = (x) => Q.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
      for (const [n, x0, x1, px] of [['baroL', 0.2456, 0.2842, 128], ['fcuSpd', 0.0668, 0.1152, 192], ['fcuHdg', 0.0143, 0.0627, 192], ['fcuAlt', -0.0668, -0.0166, 192], ['fcuVs', -0.115, -0.068, 192], ['baroR', -0.2842, -0.2456, 128]]) { const q = at((x0 + x1) / 2); F.push(this._quad(n, q.pos, q.uv, px, 0.0004, [x0, x1])); }
    }
    // all source screen faces in switched-off black behind the canvases (also the tablets and the EFIS strips), and black
    // plates behind the joints that would show the daylight outside
    const pos = [], idx = []; for (const s of Object.values(S).flat()) { const o = pos.length / 3; for (const x of s.pos) pos.push(x); for (const i of s.idx) idx.push(o + i); }
    const plate = (...c) => { const o = pos.length / 3; for (const p of c) pos.push(...p); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    plate([-0.2, 2.335, 31.95], [-0.2, 2.335, 32.32], [0.2, 2.335, 32.32], [0.2, 2.335, 31.95]); // under the lever slots of the pedestal
    plate([-1, 2.72, 33.02], [-1, 2.88, 33.02], [1, 2.88, 33.02], [1, 2.72, 33.02]); // between main panel and glareshield
    plate([-0.37, 3.9, 31.38], [-0.37, 3.39, 32.62], [0.37, 3.39, 32.62], [0.37, 3.9, 31.38]); // above the overhead panel: its joint, and no sunlight through the button holes
    plate([-1.2, 1.97, 32.5], [-1.2, 1.97, 33.4], [1.2, 1.97, 33.4], [1.2, 1.97, 32.5]); // under the footwells
    plate([0.6, 2, 30.68], [1, 2, 30.68], [1, 4.1, 30.68], [0.6, 4.1, 30.68]); // behind the door edge
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const off = new THREE.Mesh(g, coated(new THREE.MeshStandardMaterial({ name: 'a380x:screens-off', color: 0x030304, roughness: 0.2, metalness: 0, envMapIntensity: 0.4, side: THREE.DoubleSide })));
    off.name = 'a380x:screens-off'; off.material.userData.noWorld = true; off.userData.noLOD = true; off.castShadow = true; this.pit.group.add(off);
    const list = F.map((f) => [f.name, f.c.toArray(), f.s, 0, f.px]);
    this.displays = new A380XDisplays({ parent: this.group, world: this.world, fm: this.fm, sys: this.sys, ctl: this, layout: { screens: list, mcp: false } });
    for (const f of F) { const me = this.displays.screens[f.name].mesh; me.quaternion.copy(f.q); me.material.userData.noWorld = true; me.name = 'a380x-du:' + f.name; me.updateMatrix(); }
  }

  duOn(n) { return /^(fcu|baro)/.test(n) ? !!this._r?.powered && (this.deck?.bat() ?? true) : this.deck?.duOn(n) ?? true; }

  // ------------------------------------------------------------------------------------------- per frame
  update(dt, r, inside) {
    const now = performance.now();
    this._rdt = Math.min(0.1, (now - (this._rt ?? now)) / 1000); this._rt = now;
    super.update(dt, r, inside);
    if (!inside || !r || !this.deck) return;
    const pit = this.pit;
    this.deck.poseLevers();
    for (const [a, t] of this._pr) { const x = now - t; pit.pose(a, x < 60 ? x / 60 : x < 130 ? 1 : Math.max(0, 1 - (x - 130) / 80)); if (x > 260) { pit.pose(a, 0); this._pr.delete(a); } }
    if (now - (this._lt || 0) > 66) { this._lt = now; this.deck.lamps(!!r.powered); this._bright(); }
    pit.flush();
    for (const f of this._follow || []) { // zones of the levers
      const E = f.p.W.elements; if (f.e && f.e === E[12] + E[13] * 3 + E[14] * 7 + E[5] * 11 + E[6] * 13) continue;
      f.e = E[12] + E[13] * 3 + E[14] * 7 + E[5] * 11 + E[6] * 13;
      f.p.W.decompose(_v, _q, _s);
      this._place(f.h, _v.copy(f.c).applyMatrix4(f.p.W), _q, f.s);
    }
  }

  // DU brightness knobs; at night the screens are dimmed a little like the real auto-brightness
  _bright() {
    const auto = 1 - 0.35 * (this._nightK ?? 0);
    for (const [n, S] of Object.entries(this.displays.screens)) {
      const v = (this.duBright[n] ?? 1), k = auto * (0.06 + 0.94 * v * v) * (v > 0 ? 1 : 0);
      if (S._k !== k) { S._k = k; S.mesh.material.color.setScalar(k); }
    }
  }

  dispose() { this.pit?.dispose(); }
}
