// Cockpits of the fighters: a FlightGear cockpit (tools/gltf/pack_jetpit.mjs) that is alive. The model brings its needles, drums,
// lamps and switches with it as animation records (fgrig.js); fgstate.js feeds the properties they read; every switch can be
// clicked, turned by dragging or with the wheel. Daylight is baked (CabinLight), at night the lettering and small lamps shine.
//
// Config of an aircraft (sim/f22/<id>cockpit.js):
//   url, cg              assets/models/<id>_pit.glb, origin of the flight model in the model frame
//   live, liveRe, defaults      properties (fgstate.js)
//   hooks { prop: (C, value, dir) => ... }   switches that do something in the simulation; the others keep their position
//   nasal(script, C)     FlightGear scripts behind a button
//   labels { prop: [name, values | fn] }, names [[/object/, name]]   what the mouse tells
//   screens { name: { obj: /part/, px: [w, h], hz, draw(ctx, w, h, c, C) } }    glass { obj, ... }
//   hud { obj: /glass/, style: 'us' | 'navy' | 'ru' (hudstyles.js), scale: size of the letters, fpm: true (Russian: flight path marker and horizon always), low: degrees
//         below the line of sight where something covers the glass, trim: degrees to each side where posts stand before it, tint, env }
//   surfaces [[/material/, kind, over]], light { gain, soft, sun, floor }, lamps [{ p, range, hex, dir, cone, day, night }]
//   glow { hex, day, night }  lettering;  hide /parts/;  setup(C), tick(C, dt, s)
import * as THREE from 'three';
import { FGRig } from './fgrig.js';
import { FGState } from './fgstate.js';
import { lamps } from './xlamps.js';
import { CabinLight } from '../aircraft/cabinLight.js';
import { glassOutline } from './hud.js';
import { pitPx, watchDisplay, fitDisplay, coarse } from '../world/gfx.js';

const N = 8, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Ray();
const num = (x, d) => (x === undefined || x === '' || isNaN(+x) ? d : +x);

export class JetCockpit {
  constructor({ fm, body, eye, world }, cfg) {
    Object.assign(this, { fm, body, eye, world, cfg }); this.group = new THREE.Group(); this.group.name = 'cockpit'; this.noDress = this.noBatch = true; this.group.position.set(-cfg.cg[0], -cfg.cg[1], -cfg.cg[2]);
    this.state = { masterArm: true }; this.ctl = {}; this.screens = {}; this.jobs = []; this.zones = []; this.dragging = null; this.hov = null; this.dim = 1; this.reach = cfg.reach || 1.7;
    this.fg = new FGState(cfg); this.c = this.fg.c; this.lu = { uPL: { value: Array.from({ length: N }, () => new THREE.Vector4()) }, uPC: { value: Array.from({ length: N }, () => new THREE.Color(0, 0, 0)) }, uPD: { value: Array.from({ length: N }, () => new THREE.Vector4()) }, uPN: { value: 0 } };
    this.lampList = (cfg.lamps || []).map((l) => ({ ...l, p: new THREE.Vector3(...l.p), w: 1 / (l.range * l.range), hex: new THREE.Color(l.hex ?? 0xffffff), d: l.dir && new THREE.Vector3(...l.dir).normalize(), cone: l.dir ? l.cone || 0.01 : 0, v: 0 }));
  }

  async load(renderer, progress = () => {}) {
    const C = this.cfg, scr = Object.values(C.screens || {}), keep = [...scr.map((s) => s.obj), ...(C.hud ? [C.hud.obj] : [])], keepRe = keep.length ? new RegExp(keep.map((r) => r.source).join('|')) : null, noDraw = keepRe;
    const hook = (m, name, rig, obj) => { if (noDraw?.test(obj)) return null; let r = C.paint?.(m, name, rig, obj, this); if (r === null) return null; r ||= m; if (r.map && !r.userData.pit) { r.map.anisotropy = 8; } if (!r.userData.pit) { r.userData.pit = 1; r.userData.noWorld = true; if (r.isMeshStandardMaterial) { const prev = r.onBeforeCompile, own = prev !== THREE.Material.prototype.onBeforeCompile ? prev : null; r.onBeforeCompile = (sh, q) => { own?.call(r, sh, q); lamps(sh, this.lu); }; r.customProgramCacheKey = () => 'jetpit' + (own ? ':' + r.name : ''); } } return r; };
    const rig = (this.rig = new FGRig({ name: C.id + '_pit', bind: (n) => this.fg.bind(n), shadows: true, hook })); rig.hookObj = (key) => (noDraw?.test(key) ? '#hid' : '') + (C.back?.(key) || ''); // (the answer of hook() depends on the object)
    await rig.load(C.url, { drop: C.hide, keep: keepRe, onProgress: progress }); this.group.add(rig.group);
    this.cab = CabinLight.of(rig.group, { gain: 2.2, soft: 0.5, sun: 0.35, floor: 0.03, ...(C.light || {}) }); if (this.cab) this.cab.dress(rig.group, C.surfaces || []);
    const first = rig.meshes[0]; if (first) { first.renderOrder = -1.05; first.frustumCulled = false; first.onBeforeRender = (r, sc, cam) => this.lampsTo(cam); }
    for (const [k, s] of Object.entries(C.screens || {})) this._screen(k, s); if (C.hud) this._hud(C.hud); this._zones(); C.setup?.(this); return this;
  }
  build() {}

  // ------------------------------------------------------------------------------------------------------ screens
  // flat face of kept parts: positions in the rig frame, uv over the whole face as the pilot sees it (top left = 0, 0)
  _face(re, lift = 0.0006) {
    const P = [], I = []; for (const k of this.rig.kept) { if (!re.test(k.key)) continue; const A = k.g.attributes.position, o = P.length / 3; for (let i = 0; i < A.count; i++) P.push(..._v.fromBufferAttribute(A, i).applyMatrix4(k.M).toArray()); const x = k.g.index; for (let i = 0; i < (x ? x.count : A.count); i++) I.push(o + (x ? x.getX(i) : i)); } if (!P.length) { console.warn(this.cfg.id, 'no part for the screen', re); return null; }
    const n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), mid = new THREE.Box3().setFromArray(P).getCenter(new THREE.Vector3()), eye = this.eye.clone().sub(this.group.position), sum = new THREE.Vector3();
    for (let i = 0; i < I.length; i += 3) { a.fromArray(P, I[i] * 3); b.fromArray(P, I[i + 1] * 3); c.fromArray(P, I[i + 2] * 3); n.copy(b).sub(a).cross(c.clone().sub(a)); if (n.lengthSq() < 1e-18) { I.splice(i, 3); i -= 3; continue; } if (n.dot(_o.copy(eye).sub(mid)) < 0) { n.negate(); const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } sum.add(n); }
    n.copy(sum).normalize(); const up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize(), rt = new THREE.Vector3().crossVectors(up, n), R = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i += 3) { a.fromArray(P, i); const u = a.dot(rt), v = a.dot(up); R[0] = Math.min(R[0], u); R[1] = Math.min(R[1], v); R[2] = Math.max(R[2], u); R[3] = Math.max(R[3], v); }
    const uv = []; for (let i = 0; i < P.length; i += 3) { a.fromArray(P, i); uv.push((a.dot(rt) - R[0]) / (R[2] - R[0]), (R[3] - a.dot(up)) / (R[3] - R[1])); a.addScaledVector(n, lift).toArray(P, i); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(I); g.computeVertexNormals(); return { g, n, up, rt, w: R[2] - R[0], h: R[3] - R[1], mid };
  }
  _screen(name, s) {
    const f = this._face(s.obj, s.lift); if (!f) return; const cv = document.createElement('canvas'), w = pitPx(s.px[0]), h = pitPx(s.px[1]); cv.width = w; cv.height = h; const ctx = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 4;
    // the glass of a tube: the picture glows, the sky shows a little in it
    const mat = new THREE.MeshStandardMaterial({ name: 'screen_' + name, color: s.tube ?? 0x040605, roughness: s.rough ?? 0.22, metalness: 0, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1, envMapIntensity: s.env ?? 0.35 }); mat.userData.noWorld = true; const me = new THREE.Mesh(f.g, mat); me.name = 'screen:' + name; me.receiveShadow = true; me.userData.noLOD = true;
    const j = { name, cv, ctx, tex, mat, w, h, sx: w / s.px[0], sy: h / s.px[1], s, last: -1e9, seen: 0, face: f, every: 1 / (s.hz || 10) }; watchDisplay(j, me); j.mesh = me; this.group.add(me); this.jobs.push(j); this.screens[name] = j;
  }
  // combiner glass of the head-up display: outline for the symbology (hud.js), faint reflection
  _hud(h) {
    const f = this._face(h.obj, 0); if (!f) return; const mat = new THREE.MeshStandardMaterial({ name: 'hud_glass', color: h.hex ?? 0x020604, roughness: 0.04, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: h.env ?? 0.3 }); mat.userData.noWorld = true;
    const me = (this.hudGlass = new THREE.Mesh(f.g, mat)); me.name = 'hud_glass'; me.renderOrder = 7; me.raycast = () => {}; me.userData.noLOD = true; this.group.add(me); const tint = new THREE.Mesh(f.g, new THREE.MeshBasicMaterial({ color: new THREE.Color(...(h.tint || [0.95, 0.985, 0.965])), transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide })); tint.renderOrder = 4; tint.raycast = () => {}; this.group.add(tint);
    this.hudStyle = h.style || 'us'; this.hudScale = h.scale || 1; this.hudFpm = h.fpm; if (h.low) this.hudLow = h.low;
    try { this.hudOutline = glassOutline(me, this.body, this.eye); if (h.trim) { const k = Math.tan((h.trim * Math.PI) / 180); for (const p of this.hudOutline) p.x = Math.max(k * p.z, Math.min(-k * p.z, p.x)); } } catch (e) { console.warn('HUD outline', e); }
  }
  _displays(now) {
    const on = !!this.c.power, draw = (j) => { const t = performance.now(), x = j.ctx; if (fitDisplay(j)) { j.sx = j.w / j.s.px[0]; j.sy = j.h / j.s.px[1]; } x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.setLineDash([]); if (on && j.s.on?.(this.c, this) !== false) { x.setTransform(j.sx, 0, 0, j.sy, 0, 0); try { j.s.draw(x, j.s.px[0], j.s.px[1], this.c, this); } catch (e) { if (!this._err) console.error(this.cfg.id, 'display', j.name, (this._err = e)); } } else { x.fillStyle = '#000'; x.fillRect(0, 0, j.w, j.h); } x.getImageData(0, 0, 1, 1); j.tex.needsUpdate = true; j.last = now; return performance.now() - t; }; // (getImageData: the browser really draws now, so the time is the true one)
    if (on !== this._on || this.redrawAll) { this._on = on; this.redrawAll = false; for (const j of this.jobs) draw(j); return; } if (now < (this._cool || 0)) return; let best = null, m = 1;
    for (const j of this.jobs) { if (now - j.seen > 400) continue; const q = coarse(j) ? 1e5 : (now - j.last) / 1000 / j.every; if (q >= m) { m = q; best = j; } } if (best) this._cool = now + 5 * draw(best);
  }

  // ------------------------------------------------------------------------------------------------------ switches
  _zones() {
    const by = new Map(), C = this.cfg; for (const o of this.rig.objs.values()) {
      if (!o.acts.length || C.noClick?.test(o.key)) continue; const acts = o.acts.map((a) => ({ t: a.t, f: a.f, act: a.act })), sig = JSON.stringify(acts.map((a) => a.act)); let z = by.get(sig + (o.part?.i ?? -1)); if (!z) { z = { sig, key: o.key, obj: o.obj, part: o.part, box: new THREE.Box3(), acts, p: null }; by.set(sig + (o.part?.i ?? -1), z); this.zones.push(z); } z.box.union(o.box);
    }
    for (const z of this.zones) {
      const s = z.box.getSize(_v), pad = (v) => Math.max(0.0015, (0.012 - v) / 2); z.box.expandByVector(new THREE.Vector3(pad(s.x), pad(s.y), pad(s.z))); z.size = z.box.getSize(new THREE.Vector3()); z.mid = z.box.getCenter(new THREE.Vector3()); z.cmds = z.acts.flatMap((a) => a.act.map((q) => ({ btn: q.btn, t: a.t, b: q.b }))); z.p = z.cmds.flatMap((q) => q.b).find((b) => b.p)?.p?.replace(/^\/+/, '').replace(/\[0\]/g, '') || ''; if (z.p) this.fg.bind(z.p); // (its value exists)
      const b = z.cmds[0]?.b[0]; z.kind = b?.cmd === 'property-adjust' ? 'adjust' : 'press'; if (z.kind === 'adjust') { const st = Math.abs(num(b.f, num(b.step, 1))), lo = num(b.min, null), hi = num(b.max, null); z.st = st; z.n = lo !== null && hi !== null && st ? Math.round((hi - lo) / st) + 1 : 99; }
    }
    for (const z of C.zones || []) this.zones.push({ ...z, box: z.box, size: z.box.getSize(new THREE.Vector3()), mid: z.box.getCenter(new THREE.Vector3()), cmds: [], kind: 'press' });
  }
  _pick(rc) {
    _m.copy(this.group.matrixWorld).invert(); _o.copy(rc.ray.origin).applyMatrix4(_m); _d.copy(rc.ray.direction).transformDirection(_m); const H = [];
    for (const z of this.zones) {
      _r.origin.copy(_o); _r.direction.copy(_d); if (z.part) { if (!z.part.vis) continue; const e = (z.inv ||= new THREE.Matrix4()); if (z.partV !== this.rig.sk.boneTexture.version) { z.partV = this.rig.sk.boneTexture.version; e.copy(z.part.M).invert(); } _r.applyMatrix4(e); }
      const p = _r.intersectBox(z.box, _v); if (!p) continue; const t = p.distanceTo(_r.origin); if (t > this.reach) continue; const k = z.mid.clone().sub(_r.origin), a = k.dot(_r.direction), off = Math.sqrt(Math.max(0, k.lengthSq() - a * a)) / Math.max(0.004, Math.min(z.size.x, z.size.y, z.size.z === 0 ? 1 : 1) / 2); H.push({ z, t, off });
    }
    if (!H.length) return null; H.sort((a, b) => a.t - b.t); let best = null; for (const h of H) { if (h.t > H[0].t + 0.05) break; if (!best || h.off < best.off) best = h; } return best;
  }
  // something solid in front of the switch (stick, coaming)?
  _hidden(rc, t) { let d = 1e9; for (const me of this.rig.meshes) { if (me.isSkinnedMesh || me.material.transparent) continue; const h = []; THREE.Mesh.prototype.raycast.call(me, rc, h); for (const x of h) d = Math.min(d, x.distance); } return d < t - 0.035; }

  value(p) { const b = this.fg.L[p] ? this.fg.L[p](this.c) : this.fg.s[p]; return b === true ? 1 : b === false || b === undefined ? 0 : b; }
  // a switch goes to v: the simulation first, else it keeps its own position
  set(p, v, dir = 1) { const h = this.cfg.hooks?.[p]; if (h) { const r = h(this, v, dir); if (r === undefined) { if (!this.fg.isLive(p)) this.fg.s[p] = v; } else if (r !== false) this.fg.s[p] = r; } else if (!this.fg.isLive(p)) this.fg.s[p] = v; this.cfg.changed?.(this, p, v, dir); }
  _do(b, dir) {
    const p = b.p?.replace(/^\/+/, '').replace(/\[0\]/g, ''); if (b.cmd === 'property-toggle') { this.set(p, this.value(p) ? 0 : 1, dir); return; }
    if (b.cmd === 'property-assign') { this.set(p, isNaN(+b.v) ? b.v : +b.v, dir); return; }
    if (b.cmd === 'property-cycle') { const L = [].concat(b.v ?? []).map((x) => (isNaN(+x) ? x : +x)), i = L.indexOf(this.value(p)); if (L.length) this.set(p, L[(i + 1 + L.length) % L.length], dir); return; }
    if (b.cmd === 'property-adjust') { const st = num(b.step, null) ?? num(b.f, 1) * dir, lo = num(b.min, -Infinity), hi = num(b.max, Infinity); let v = +this.value(p) + st * (b.step !== undefined ? 1 : 1); if (String(b.wrap) === 'true' && isFinite(hi) && isFinite(lo)) { const R = hi - lo; v = lo + ((((v - lo) % R) + R) % R); } this.set(p, clamp(+v.toFixed(6), lo, hi), dir); return; }
    if (b.cmd === 'nasal') this.cfg.nasal?.(b.script || '', this, dir);
  }
  // one notch of a zone; click: a toggle at the end of its travel goes back
  _step(z, dir, click = false) {
    if (z.act) { z.act(this, dir); return; } const L = z.cmds; if (!L.length) return;
    if (L.length > 1) { const q = L[dir > 0 ? 0 : 1] || L[0]; for (const b of q.b) this._do(b, 1); return; }
    if (z.kind === 'adjust' && click) { const b = L[0].b[0], v = +this.value(z.p), lo = num(b.min, -Infinity), hi = num(b.max, Infinity), up = Math.sign(num(b.f, 1)) || 1; if (z.n <= 2) dir = (v - lo) / (hi - lo) > 0.5 === up > 0 ? -1 : 1; else if (String(b.wrap) !== 'true') { z.go ??= 1; if ((z.go * up > 0 && v >= hi - 1e-6) || (z.go * up < 0 && v <= lo + 1e-6)) z.go = -z.go; dir = z.go; } }
    for (const b of L[0].b) this._do(b, dir);
  }
  label(z) {
    if (z.label) return typeof z.label === 'function' ? z.label(this) : z.label; const C = this.cfg, l = C.labels?.[z.p], v = this.value(z.p); if (l) { const t = typeof l[1] === 'function' ? l[1](v, this) : Array.isArray(l[1]) ? l[1][Math.round(v - (l[2] || 0))] ?? v : z.kind === 'adjust' && z.n > 6 && num(z.cmds[0].b[0].max, 0) === 1 ? `%${Math.round(v * 100)}` : ''; return t === '' || t === undefined ? l[0] : `${l[0]}: ${t}`; }
    for (const [re, t] of C.names || []) if (re.test(z.key)) return typeof t === 'function' ? t(this, z) : t; return z.obj.replace(/[-_.]+/g, ' ');
  }
  pointer(type, rc) {
    if (!this.group.visible || !this.zones.length) return { consumed: false }; const h = this._pick(rc); if (!h || (type === 'down' && this._hidden(rc, h.t))) { this.rig.hover(null); this.hov = null; return { consumed: false }; } const z = h.z; this.rig.hover(z.part); this.hov = z;
    if (type === 'down') { if (z.drag || (z.kind === 'adjust' && z.n > 2)) { this.dragging = z; this._g = { x: 0, moved: 0 }; } else this._step(z, 1, true); } return { consumed: true, cursor: z.drag ? 'ns-resize' : z.kind === 'adjust' && z.n > 2 ? 'ew-resize' : 'pointer', label: this.label(z) };
  }
  dragMove(dx, dy) { const z = this.dragging, g = this._g; if (!z) return false; g.moved += Math.abs(dx) + Math.abs(dy); if (z.drag) { z.drag(dx, dy, this); return true; } g.x += dx - dy; const px = z.n > 40 ? 5 : z.n > 8 ? 8 : 16; while (Math.abs(g.x) >= px) { const d = Math.sign(g.x); g.x -= d * px; this._step(z, d); } return true; }
  dragEnd() { const z = this.dragging, g = this._g; this.dragging = null; if (z && g.moved < 4) this._step(z, 1, true); }
  wheel(dy) { const z = this.hov; if (!z || z.kind !== 'adjust' || this.dragging) return false; this._step(z, dy < 0 ? 1 : -1); return true; }

  setInside(on) { this.inside = on; }

  // ------------------------------------------------------------------------------------------------------ every frame
  update(dt, s) {
    const C = this.cfg, c = this.fg.tick(dt, s, this.fm, this.target), now = performance.now(); C.tick?.(this, dt, s); this.rig.update(dt); this._displays(now);
    this.cab?.update(this.body.parent || this.body, this.world); const night = s.night ? 1 : clamp(1 - (this.world.sunDirection?.y ?? 1) * 6, 0, 1), k = 1 - Math.exp(-dt * 5); this.night = (this.night ?? night) + (night - (this.night ?? night)) * k;
    // lettering lit from behind, lamps of the panels, screens a little calmer at night
    const G = C.glow || {}, pw = c.power, dim = C.dimmer ? C.dimmer(this) : this.dim; this.rig.u.uFgGlow.value.set(G.hex ?? 0xdfffe6).multiplyScalar(pw * dim * ((G.day ?? 0.05) + ((G.night ?? 0.5) - (G.day ?? 0.05)) * this.night)); this.rig.u.uFgLamp.value = 2.2 - 1.3 * this.night;
    for (const j of this.jobs) j.mat.emissiveIntensity = (j.s.day ?? 1.25) + ((j.s.night ?? 0.55) - (j.s.day ?? 1.25)) * this.night;
    for (const l of this.lampList) { const v = pw * (l.level ? l.level(this) : 1) * ((l.day ?? 0) + ((l.night ?? 0) - (l.day ?? 0)) * this.night); l.v += (v - l.v) * k; }
  }
  // lamps in the frame of the camera (before the first draw)
  lampsTo(camera) {
    const u = this.lu; let n = 0; _m.multiplyMatrices(camera.matrixWorldInverse, this.group.matrixWorld); for (const l of this.lampList) if (l.v > 1e-4 && n < N) { _v.copy(l.p).applyMatrix4(_m); u.uPL.value[n].set(_v.x, _v.y, _v.z, l.w); if (l.d) _v.copy(l.d).transformDirection(_m); u.uPD.value[n].set(_v.x, _v.y, _v.z, l.cone); u.uPC.value[n++].copy(l.hex).multiplyScalar(l.v); } u.uPN.value = n;
  }
}
