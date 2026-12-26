// FlightGear 2D panels of the Concorde flight deck (the flight engineer station, pedestal bottom), drawn live into
// canvas textures on quads at their FlightGear positions. Data: assets/models/concorde_panels.json + .webp atlas
// (tools/gltf/fgpanels.mjs). Values come from the cockpit's FGProps (fgProps.js), so the engineer gauges move with
// the sim wherever a property is mapped; unmapped switches show their FG default (stage 3 binds them).
// Panel units: FG 2D panel coordinates (origin bottom-left, y up), PX px per unit in the canvas.
import * as THREE from 'three';
import { evalCond, evalExpr, interp } from './fgProps.js';

const BASE = new URL('../../../assets/models/', import.meta.url).href;
const PX = 1.25;
const DEG = Math.PI / 180;

// printf subset: %d %i %f %.Nf %0N.Mf %s %x
function fmt(f, v) {
  return String(f).replace(/%([-0 +]*)(\d+)?(?:\.(\d+))?([dfisx])/g, (m, fl, w, pr, t) => {
    let s;
    if (t === 's') s = String(v);
    else if (t === 'x') s = Math.round(+v || 0).toString(16);
    else if (t === 'd' || t === 'i') s = String(Math.trunc(+v || 0));
    else s = (+v || 0).toFixed(pr != null ? +pr : 6);
    if (w && s.length < +w) s = (fl.includes('0') ? s.padStart(+w, '0') : s.padStart(+w, ' '));
    return s;
  }).replace(/%%/g, '%');
}

export class ConcordePanels {
  constructor({ parent, props, world }) {
    Object.assign(this, { parent, props, world });
    this.items = [];
    this.i = 0;
    this.t = 0;
  }

  async load(eyeHint) {
    const [data, img] = await Promise.all([
      fetch(BASE + 'concorde_panels.json').then((r) => r.json()),
      new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = BASE + 'concorde_panels.webp'; }),
    ]);
    this.data = data;
    this.img = img;
    const V = (a) => new THREE.Vector3(...a);
    for (const p of data.panels) {
      const cv = document.createElement('canvas');
      cv.width = Math.round(p.w * PX);
      cv.height = Math.round(p.h * PX);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      const bl = V(p.bl), br = V(p.br), tl = V(p.tl), tr = br.clone().add(tl).sub(bl);
      const n = new THREE.Vector3().subVectors(br, bl).cross(new THREE.Vector3().subVectors(tl, bl)).normalize();
      const c = bl.clone().add(tr).multiplyScalar(0.5);
      if (eyeHint && n.dot(new THREE.Vector3().subVectors(eyeHint, c)) < 0) n.negate();
      const off = n.multiplyScalar(0.004); // just proud of the 3D panel face
      const g = new THREE.BufferGeometry();
      const P = [bl, br, tr, tl].map((v) => v.clone().add(off));
      g.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap((v) => v.toArray()), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: false, alphaTest: 0.35, roughness: 0.6, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 });
      this.world?.setupMaterial?.(mat);
      const me = new THREE.Mesh(g, mat);
      me.name = 'fg2d:' + p.path;
      me.receiveShadow = true;
      this.parent.add(me);
      this.items.push({ p, cv, ctx: cv.getContext('2d'), tex, mat, mesh: me });
    }
    for (const it of this.items) this._draw(it);
    return this;
  }

  // mouse action rectangles of every instrument (FG <actions>, button / condition / bindings) in the parent frame:
  // [{ c: centre, u, v: unit panel axes, w, h (m), n: normal, acts, name, inst, panel }] (rectangles sharing a spot merged)
  zones() {
    const out = [];
    for (const it of this.items) {
      const p = it.p;
      const bl = new THREE.Vector3(...p.bl), br = new THREE.Vector3(...p.br), tl = new THREE.Vector3(...p.tl);
      const U = br.clone().sub(bl), V = tl.clone().sub(bl);
      const lu = U.length(), lv = V.length();
      const n = new THREE.Vector3().crossVectors(U, V).normalize();
      const geoN = it.mesh.geometry.attributes.normal;
      if (geoN) n.set(geoN.getX(0), geoN.getY(0), geoN.getZ(0));
      const at = (x, y) => bl.clone().addScaledVector(U, x / p.w).addScaledVector(V, y / p.h).addScaledVector(n, 0.006);
      const short = p.path.replace(/^Panels\/Concorde-|\.xml$/g, '');
      for (const ins of p.inst) {
        if (!ins.acts) continue;
        const sx = ins.wb ? ins.w / ins.wb : 1, sy = ins.hb ? ins.h / ins.hb : 1;
        const cx = ins.x + (p.xoff || 0), cy = ins.y + (p.yoff || 0);
        const rects = new Map();
        for (const a of ins.acts) {
          const x0 = cx + a.x * sx, y0 = cy + a.y * sy, x1 = x0 + a.w * sx, y1 = y0 + a.h * sy;
          const k = [x0, y0, x1, y1].map((v) => Math.round(v)).join(',');
          let r = rects.get(k);
          if (!r) rects.set(k, (r = { x0, y0, x1, y1, acts: [] }));
          r.acts.push(a);
        }
        for (const r of rects.values()) {
          const c = at((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
          out.push({ c, u: U.clone().normalize(), v: V.clone().normalize(), n: n.clone(), w: (Math.abs(r.x1 - r.x0) / p.w) * lu, h: (Math.abs(r.y1 - r.y0) / p.h) * lv, acts: r.acts, name: ins.name || '', panel: short, item: it });
        }
      }
    }
    return out;
  }

  redraw(it) { if (it) this._draw(it); }

  // one panel per call (round robin), all of them every ~N frames
  update(dt, night = 0) {
    if (!this.items.length) return;
    this.t += dt;
    if (this.t < 0.05) return;
    this.t = 0;
    const it = this.items[this.i++ % this.items.length];
    this._draw(it);
    for (const x of this.items) x.mat.emissiveIntensity = 0.25 * night;
  }

  _val(tf) {
    const P = this.props;
    let v = tf.expr ? evalExpr(tf.expr, P.get) : tf.p ? +P.get(tf.p) || 0 : 0;
    if (tf.min != null) v = Math.max(tf.min, v);
    if (tf.max != null) v = Math.min(tf.max, v);
    if (tf.interp) v = interp(tf.interp, v);
    return v * (tf.s ?? 1) + (tf.o ?? 0);
  }

  _draw(it) {
    const { p, cv, ctx } = it;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    // FG panel space: y up from the bottom-left
    ctx.setTransform(PX, 0, 0, -PX, 0, cv.height);
    for (const ins of p.inst) {
      ctx.save();
      ctx.translate(ins.x + (p.xoff || 0), ins.y + (p.yoff || 0));
      const sx = ins.wb ? ins.w / ins.wb : 1, sy = ins.hb ? ins.h / ins.hb : 1;
      ctx.scale(sx, sy);
      for (const l of ins.layers) this._layer(ctx, l, ins);
      ctx.restore();
    }
    it.tex.needsUpdate = true;
  }

  _layer(ctx, l, ins) {
    const P = this.props;
    if (l.cond && !evalCond(l.cond, P.get)) return;
    ctx.save();
    for (const tf of l.tf || []) {
      if (tf.cond && !evalCond(tf.cond, P.get)) continue;
      const v = this._val(tf);
      if (tf.t === 'rotation') ctx.rotate(-v * DEG);
      else if (tf.t === 'x-shift') ctx.translate(v, 0);
      else if (tf.t === 'y-shift') ctx.translate(0, v);
    }
    if (l.t === 'switch') {
      const k = (l.layers || []).find((s) => !s.cond || evalCond(s.cond, P.get));
      if (k) this._layer(ctx, { ...k, cond: null }, ins);
    } else if (l.t === 'group') {
      for (const k of l.layers || []) this._layer(ctx, k, ins);
    } else if (l.t === 'text') {
      let s = '';
      for (const ch of l.chunks || []) {
        if (ch.t === 'literal') s += ch.v ?? '';
        else {
          let v = P.get(ch.p);
          if (ch.t === 'number-value') v = (+v || 0) * (ch.s ?? 1) + (ch.o ?? 0);
          s += fmt(ch.fmt, v);
        }
      }
      const c = l.col || [1, 1, 1];
      ctx.fillStyle = `rgb(${(c[0] * 255) | 0},${(c[1] * 255) | 0},${(c[2] * 255) | 0})`;
      ctx.font = `${l.font === 'led' ? 'bold ' : ''}${l.size || 10}px ${l.font === 'led' ? 'monospace' : 'Arial, sans-serif'}`;
      ctx.scale(1, -1);
      ctx.fillText(s, 0, 0);
    } else if (l.tex) {
      const r = this.data.tex[l.tex[0]];
      if (r) {
        const [f, x1, y1, x2, y2] = l.tex;
        const w = l.w ?? ins.wb, h = l.h ?? ins.hb;
        ctx.scale(1, -1);
        ctx.drawImage(this.img, r[0] + x1 * r[2], r[1] + (1 - y2) * r[3], Math.max(0.5, (x2 - x1) * r[2]), Math.max(0.5, (y2 - y1) * r[3]), -w / 2, -h / 2, w, h);
        void f;
      }
    }
    ctx.restore();
  }
}
