// Common part of the imported flight decks (C-17, A400M): click zones on the parts of a model (a380xPit.js), knobs and levers with
// the mouse, live canvases on the source's screen faces, animation helpers.   class MyDeck extends xdeck(Cockpit) { ... }
//   this.off   source frame (metres, x left, y up, z forward) -> body frame: (-x, y, -z) + off
//   this.pit   the loaded model            this.screens / this.jobs   canvases, drawn one a frame
//   _hit(part, { label, act | turn | drag | step })   click zone; knobs turn by dragging, by the mouse wheel or by clicks on
//   their left / right half; follow: rides on a moving part, at: only a piece of the part, first: wins against what lies under it (a number: by how much)
import * as THREE from 'three';
import { watchDisplay, fitDisplay, coarse } from '../world/gfx.js';

const UNIT = new THREE.BoxGeometry(1, 1, 1), ZONE = new THREE.MeshBasicMaterial(), TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();

export const xdeck = (Base) => class extends Base {
  constructor(o) {
    super(o); this.noDress = this.noBatch = true; this.off = [0, 0, 0]; this.hits = []; this.jobs = []; this._used = new Set(); this._tg = new Map(); this._pr = new Map(); this._amp = new Map(); this._fol = []; this._lev = [];
  }
  // source frame -> body frame
  src(x, y, z) { return new THREE.Vector3(-x + this.off[0], y + this.off[1], -z + this.off[2]); }

  // ---------------------------------------------------------------------------------------------------- screens
  // face of a source screen: our canvas fills exactly the part of the texture that the face shows
  _face(s) {
    const g = new THREE.BufferGeometry(), n = s.pos.length / 3, uv = new Float32Array(n * 2), b = [9, 9, -9, -9]; for (let i = 0; i < n; i++) { const u = s.uv[i * 2], v = s.uv[i * 2 + 1]; b[0] = Math.min(b[0], u); b[1] = Math.min(b[1], v); b[2] = Math.max(b[2], u); b[3] = Math.max(b[3], v); }
    for (let i = 0; i < n; i++) { uv[i * 2] = (s.uv[i * 2] - b[0]) / (b[2] - b[0]); uv[i * 2 + 1] = (s.uv[i * 2 + 1] - b[1]) / (b[3] - b[1]); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex([...s.idx]); g.computeVertexNormals(); return { g, b };
  }
  _canvas(w, h, o = {}) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const ctx = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 4; tex.minFilter = THREE.LinearMipmapLinearFilter;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide, ...o }); mat.userData.noWorld = true; if (!o.transparent) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); } return { cv, ctx, tex, mat, w, h };
  }
  _job(name, s, every, draw, o = {}) {
    const { g, b } = this._face(s), px = o.px(b), c = this._canvas(px[0], px[1], o.mat), me = new THREE.Mesh(g, c.mat), j = { name, ...c, mesh: me, every, draw, last: -1e9, seen: 0, b }; me.name = 'xdeck-scr:' + name; me.renderOrder = o.order ?? 0; watchDisplay(j, me);
    this.pit.group.add(me); this.jobs.push(j); this.screens[name] = j; if (s.part) this._follow(me, s.part); return j;
  }
  // object that moves with a part of the model
  _follow(o, part) { const p = typeof part === 'number' ? this.pit.parts[part] : this.pit.byName.get(part); if (!p) return; o.matrixAutoUpdate = false; this._fol.push({ o, p, k: NaN }); }

  _displays(d, on, now) {
    if (!on) { if (!this._dark) { this._dark = true; for (const j of this.jobs) { j.ctx.setTransform(1, 0, 0, 1, 0, 0); if (j.name === 'hud2') j.ctx.clearRect(0, 0, j.w, j.h); else { j.ctx.fillStyle = '#010101'; j.ctx.fillRect(0, 0, j.w, j.h); } j.tex.needsUpdate = true; } } return; }
    const draw = (j) => { const t = performance.now(); if (j.W || j.w * j.h > 90000) fitDisplay(j); try { j.draw(j, d); } catch (e) { if (!this._err) console.error(this.group.name, 'display', j.name, (this._err = e)); } j.ctx.getImageData(0, 0, 1, 1); j.tex.needsUpdate = true; j.last = now; return performance.now() - t; }; // (getImageData: the browser really draws now, so the time is the true one)
    if (this._dark || this.redrawAll) { this._dark = this.redrawAll = false; for (const j of this.jobs) draw(j); return; }
    if (now < (this._cool || 0) && !this.redraw) return; let best = null, m = 1; // one screen a frame, the most overdue of those in sight; drawing takes a sixth of the time at most
    for (const j of this.jobs) { if (now - j.seen > 400 && !(this.redraw === j.name)) continue; const x = this.redraw === j.name ? 1e6 : j.W && coarse(j) ? 1e5 : (now - j.last) / 1000 / j.every(); if (x >= m) { m = x; best = j; } }
    this.redraw = null; if (best) this._cool = now + 6 * draw(best);
  }

  // ---------------------------------------------------------------------------------------------------- click zones
  // at: [centre, size] in the source frame, when only a piece of the part is meant (the grip of a lever)
  _hit(part, ctl, { pad = 0.003, min = 0.014, follow = false, at = null, first = null } = {}) {
    const b = Array.isArray(part) ? { c: new THREE.Vector3(...part[0]), q: new THREE.Quaternion(), s: new THREE.Vector3(...part[1]) } : this.pit.box(part); if (!b) { console.warn(this.group.name + ': no part', part); return null; } if (at) { b.c.set(...at[0]); b.s.set(...at[1]); }
    const h = new THREE.Mesh(UNIT, ZONE); h.matrixAutoUpdate = false; h.userData = { ctl, name: part, noLOD: true, first }; if (!Array.isArray(part)) this._used.add(part);
    const thin = Math.min(b.s.x, b.s.y, b.s.z), wide = (v) => Math.max(v + pad, v === thin ? 0.006 : min); b.s.set(wide(b.s.x), wide(b.s.y), wide(b.s.z)); // (flat boxes for push buttons, else a row of them hides itself from the side)
    this._place(h, b.c, b.q, b.s); this.zones.add(h); this.hits.push(h); ctl.obj = h;
    if (follow) { const p = this.pit.byName.get(part), x = p.box; h.userData.f = { p, k: NaN, c: at ? b.c.clone().applyMatrix4(p.rest.clone().invert()) : new THREE.Vector3((x[0] + x[3]) / 2, (x[1] + x[4]) / 2, (x[2] + x[5]) / 2), s: h.scale.clone() }; this._lev.push(h); } return h;
  }
  _place(h, c, q, s) { h.position.copy(this.src(c.x, c.y, c.z)); h.quaternion.multiplyQuaternions(TURN, q); h.scale.copy(s); h.updateMatrix(); h.matrixWorldNeedsUpdate = true; }
  // the ray often meets the box of a neighbour first (the boxes reach into the panel): of those close behind each other the one aimed at best
  _pick(rc) {
    const L = rc.intersectObjects(this.hits, false); let best = L[0] || null, m = 1e9;
    for (const h of L) { // measured in the space of the box, where every box is a unit cube
      if (h.distance > L[0].distance + 0.045) break; const o = h.object, f = o.userData.first; if (o.userData.ctl.screen) continue; _m.copy(o.matrixWorld).invert(); const p = _v.copy(rc.ray.origin).applyMatrix4(_m), e = _s.copy(rc.ray.origin).add(rc.ray.direction).applyMatrix4(_m).sub(p);
      const z = o.scale, k = z.x <= z.y && z.x <= z.z ? 'x' : z.y <= z.z ? 'y' : 'z', flat = z[k] < 0.6 * Math.min(k === 'x' ? 9 : z.x, k === 'y' ? 9 : z.y, k === 'z' ? 9 : z.z); // push button: where the ray meets its face; knob or lever: how close it passes
      p.addScaledVector(e, flat && Math.abs(e[k]) > 1e-6 ? (Math.sign(p[k]) * 0.5 - p[k]) / e[k] : -p.dot(e) / e.lengthSq()); if (flat) p[k] = 0;
      const s = p.length() + (h.distance - L[0].distance) * 7 - (typeof f === 'number' ? f : f === true || f?.() ? 0.45 : 0); if (s < m) { m = s; best = h; }
    } return best;
  }
  press(anim) { this._pr.set(anim, performance.now()); }
  // part towards k (0..1 of its travel), at most `v` a second
  to(anim, k, v = 5) { const t = this._tg.get(anim); if (t) { t.to = k; t.v = v; } else { this._tg.set(anim, { x: k, to: k, v }); this.pit.pose(anim, k); } }

  // ---------------------------------------------------------------------------------------------------- mouse
  pointer(type, rc) {
    if (!this.group.visible || !this.zones) return { consumed: false }; const hit = this._pick(rc); if (!hit || hit.distance > this.reach) { this._hover(null); this.hov = null; return { consumed: false }; }
    const o = hit.object, c = o.userData.ctl; this._hover(c); this.hov = c;
    if (type === 'down') {
      if (c.screen) this._screenHit(c.screen, hit.uv);
      else if (c.turn || c.drag || c.step) { this.dragging = c; this._d = { x: 0, moved: 0, side: o.worldToLocal(_v.copy(hit.point)).x > 0 ? -1 : 1 }; } // (zones are turned like the source: x to the left)
      else c.act?.();
    }
    return { consumed: true, cursor: c.turn || c.step ? 'ew-resize' : 'pointer', label: typeof c.label === 'function' ? c.label() : c.label || '' };
  }
  _screenHit(name, uv) { void name; void uv; }
  dragMove(dx, dy) {
    const c = this.dragging, D = this._d; if (!c) return false; D.moved += Math.abs(dx) + Math.abs(dy); if (c.drag) { c.drag(dx, dy); return true; }
    D.x += c.axis ? dy : dx - dy; const px = c.px || (c.step ? 34 : 7); while (Math.abs(D.x) >= px) { const s = Math.sign(D.x); D.x -= s * px; (c.turn || c.step)(s, false); } return true;
  }
  dragEnd() { const c = this.dragging, D = this._d; this.dragging = null; if (c && D && D.moved < 4) { if (c.turn) c.turn(D.side, true); else c.act?.(); } }
  // mouse wheel over a knob turns it (true: used, the view does not zoom)
  wheel(dy) { const c = this.hov; if (!c?.turn || this.dragging) return false; c.turn(dy < 0 ? 1 : -1, false); return true; }

  // ---------------------------------------------------------------------------------------------------- every frame
  // parts on their way, buttons going down and up again, then everything that rides on them
  _animate(dt) {
    const pit = this.pit, now = performance.now(); for (const [a, t] of this._tg) if (t.x !== t.to) { const m = t.v * dt; t.x = Math.abs(t.to - t.x) <= m ? t.to : t.x + Math.sign(t.to - t.x) * m; pit.pose(a, t.x); }
    for (const [a, t] of this._pr) { const x = now - t, k = this._amp.get(a) || 1; pit.pose(a, k * (x < 60 ? x / 60 : x < 130 ? 1 : Math.max(0, 1 - (x - 130) / 80))); if (x > 260) { pit.pose(a, 0); this._pr.delete(a); } }
    pit.flush(); this._moves();
  }
  // zones and glass that ride on moving parts
  _moves() {
    const key = (E) => E[12] + E[13] * 3 + E[14] * 7 + E[5] * 11 + E[6] * 13; for (const f of this._fol) { const k = key(f.p.W.elements); if (k === f.k) continue; f.k = k; f.o.matrix.multiplyMatrices(f.p.W, f.p.inv); f.o.matrixWorldNeedsUpdate = true; }
    for (const h of this._lev) { const f = h.userData.f, k = key(f.p.W.elements); if (k === f.k) continue; f.k = k; f.p.W.decompose(_v, _q, _s); this._place(h, _v.copy(f.c).applyMatrix4(f.p.W), _q, f.s); }
  }
};
