// An-225 flight deck: analogue instrument machinery (docs/AN225_COCKPIT.md). Soviet round gauges are drawn once into
// a dial-face atlas (one merged mesh for every face, one for the glass, one for the hub caps); all needles of the deck
// are ONE InstancedMesh (instance matrix = gauge frame x rotation x needle size), so ~60 live gauges cost a handful of
// draw calls. Counters (baro window, drum altitude, fuel totaliser, ABSU windows) live in one shared dynamic canvas
// redrawn at ~5 Hz. Cards that turn (PNP-72 HSI compass card, RMI card) and the attitude ball (PKP-77 style ADI:
// pitch moves the ball, bank turns the miniature aircraft, Soviet "outside-in" convention) are their own meshes.
// Angles: radians, clockwise from 12 o'clock. Gauge frame: x right, y up, face toward +z, units metres.
import * as THREE from 'three';
import { FONT } from '../../f22/cockpitParts.js';

const SLOT = 256, COLS = 8, ATLAS = SLOT * COLS; // 64 faces per atlas page
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const INK = '#eef0ea', DIM = '#9ea3a0', YEL = '#f1c232', RED_ = '#e0402c', GRN_ = '#4cbf5a', ORG = '#ff8c2a';

// ---------------------------------------------------------------------------------------------- dial drawing kit
// ctx is a 256 px slot, origin at its centre, unit = gauge radius (1 = edge): call D.begin(ctx) first.
export const D = {
  begin(g) { g.save(); g.translate(SLOT / 2, SLOT / 2); g.scale(SLOT / 2 * 0.98, SLOT / 2 * 0.98); g.lineCap = 'butt'; },
  end(g) { g.restore(); },
  bg(g, col = '#0d0e0f') {
    g.fillStyle = col; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
    const gr = g.createRadialGradient(0, 0, 0.7, 0, 0, 1); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = gr; g.fill();
  },
  // value -> angle helper for a linear scale
  lin(v0, v1, a0, a1) { return (v) => a0 + ((clamp(v, Math.min(v0, v1), Math.max(v0, v1)) - v0) / (v1 - v0)) * (a1 - a0); },
  ticks(g, f, from, to, step, r0, r1, lw = 0.025, col = INK) {
    g.strokeStyle = col; g.lineWidth = lw;
    for (let v = from; v <= to + 1e-6; v += step) {
      const a = f(v), s = Math.sin(a), c = -Math.cos(a);
      g.beginPath(); g.moveTo(s * r0, c * r0); g.lineTo(s * r1, c * r1); g.stroke();
    }
  },
  nums(g, f, list, r, size = 0.17, col = INK, fmt = (v) => String(v)) {
    g.fillStyle = col; g.font = `600 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const v of list) { const a = f(v); g.fillText(fmt(v), Math.sin(a) * r, -Math.cos(a) * r + size * 0.04); }
  },
  arc(g, f, v0, v1, r, w, col) {
    g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, f(v0) - Math.PI / 2, f(v1) - Math.PI / 2, f(v1) < f(v0)); g.stroke();
  },
  text(g, t, x, y, size = 0.12, col = INK, align = 'center', weight = 600) {
    g.fillStyle = col; g.font = `${weight} ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle';
    const lines = String(t).split('\n');
    lines.forEach((l, i) => g.fillText(l, x, y + (i - (lines.length - 1) / 2) * size * 1.1));
  },
  // text on a strip face (y-up metres space): flips back so glyphs are upright, size in metres
  rtext(g, t, x, y, size = 0.006, col = INK, align = 'center') {
    g.save(); g.translate(x, y); g.scale(1, -1); g.fillStyle = col; g.font = `600 ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(t, 0, 0); g.restore();
  },
  window(g, x, y, w, h) { // counter cut-out frame (the live digits are an overlay quad)
    g.fillStyle = '#000'; g.fillRect(x - w / 2, y - h / 2, w, h);
    g.strokeStyle = '#3a3c3e'; g.lineWidth = 0.02; g.strokeRect(x - w / 2, y - h / 2, w, h);
  },
};

// ---------------------------------------------------------------------------------------------- needle geometry
function needleGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.2); s.lineTo(0.5, -0.2); s.lineTo(0.42, 0.82); s.lineTo(0, 1.0); s.lineTo(-0.42, 0.82); s.closePath();
  return new THREE.ShapeGeometry(s);
}
function wideNeedleGeometry() { // "sword" pointer for big Soviet dials (white fill, tapered)
  const s = new THREE.Shape();
  s.moveTo(-0.35, -0.28); s.lineTo(0.35, -0.28); s.lineTo(0.5, 0.1); s.lineTo(0.22, 0.86); s.lineTo(0, 1.0); s.lineTo(-0.22, 0.86); s.lineTo(-0.5, 0.1); s.closePath();
  return new THREE.ShapeGeometry(s);
}

// ---------------------------------------------------------------------------------------------- the set
export class GaugeSet {
  constructor({ renderer } = {}) {
    this.renderer = renderer;
    this.gauges = [];
    this.pages = [];
    this.windows = [];
    this.cards = [];
    this.extras = []; // per-frame updaters (ADI, HSI parts)
    this.night = 0;
  }

  _slot() {
    const n = this.gauges.length + this.cards.length;
    const page = Math.floor(n / (COLS * COLS)), i = n % (COLS * COLS);
    if (!this.pages[page]) {
      const c = document.createElement('canvas'); c.width = c.height = ATLAS;
      const e = document.createElement('canvas'); e.width = e.height = ATLAS;
      const eg = e.getContext('2d'); eg.fillStyle = '#000'; eg.fillRect(0, 0, ATLAS, ATLAS);
      this.pages[page] = { c, e, g: c.getContext('2d'), eg };
    }
    return { page, col: i % COLS, row: Math.floor(i / COLS) };
  }

  // draws face(ctx) twice: colour atlas + emissive atlas (markings only: everything bright becomes backlit)
  _draw(slot, face) {
    const P = this.pages[slot.page];
    const g = P.g;
    g.save(); g.translate(slot.col * SLOT, slot.row * SLOT);
    g.beginPath(); g.rect(0, 0, SLOT, SLOT); g.clip();
    face(g);
    g.restore();
    // emissive: the white / coloured inks only (luminance key of the slot just drawn)
    const img = g.getImageData(slot.col * SLOT, slot.row * SLOT, SLOT, SLOT), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const l = Math.max(d[i], d[i + 1], d[i + 2]);
      const k = l > 110 ? Math.min(1, (l - 110) / 90) : 0;
      d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; d[i + 3] = 255;
    }
    P.eg.putImageData(img, slot.col * SLOT, slot.row * SLOT);
  }

  _uv(slot) { return [slot.col / COLS, 1 - (slot.row + 1) / COLS, 1 / COLS]; }

  // anchor: Object3D placed on a panel (face toward its +z); r: radius (m)
  // opts: face(g) (unit-radius drawing, D.begin already applied), needles: [{ get(r) -> angle, len, w, color, z, wide }],
  //       windows: [{ x, y, w, h (unit radius), get(r) -> string, color, size }], hole (0..1, ring face), card
  add(anchor, r, { face, needles = [], windows = [], hole = 0, name = '' } = {}) {
    const slot = this._slot();
    const gauge = { anchor, r, slot, needles: needles.map((n) => ({ len: 0.85, w: 0.07, color: INK, z: 0, ...n, a: null })), hole, name };
    this.gauges.push(gauge);
    this._draw(slot, (g) => { D.begin(g); face?.(g); D.end(g); });
    for (const w of windows) this.windows.push({ gauge, ...w, last: null });
    return gauge;
  }

  // turning card (compass rose / RMI): its own mesh, rotation from get(r) (angle of the card, clockwise)
  card(anchor, r, draw, get, z = 0.0012) {
    const slot = this._slot();
    this._draw(slot, (g) => { D.begin(g); draw(g); D.end(g); });
    const c = { anchor, r, slot, get, z, a: 0 };
    this.cards.push(c);
    return c;
  }

  extra(fn) { this.extras.push(fn); }

  // vertical "profile" instrument (УПРТ / УТ / УТП / ТСП): rectangular face w x h drawn in metres (face(g, w, h) with
  // origin at the centre, y up; use D.rtext for undistorted text), plus light columns: bars [{ x, y0, y1, w, get -> 0..1, color }]
  strip(anchor, w, h, face, bars = []) {
    const slot = this._slot();
    this._draw(slot, (g) => { g.save(); g.translate(SLOT / 2, SLOT / 2); g.scale(SLOT / w * 0.98, -SLOT / h * 0.98); g.fillStyle = '#0b0c0d'; g.fillRect(-w / 2, -h / 2, w, h); face?.(g, w, h); g.restore(); });
    const st = { anchor, w, h, slot, rect: true, needles: [], bars: bars.map((b) => ({ color: '#cfe8d0', ...b, v: 0 })) };
    this.gauges.push(st);
    return st;
  }

  finalize(root, { faceColorTint = 0xffffff } = {}) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const rel = (o) => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    this.root = root;
    const tex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; return t; };
    // ---- faces (one mesh per atlas page) ----
    this.faceMats = this.pages.map((P) => {
      const m = new THREE.MeshStandardMaterial({ map: tex(P.c), emissiveMap: tex(P.e), emissive: new THREE.Color(0xffe9c8), emissiveIntensity: 0, roughness: 0.6, metalness: 0, color: faceColorTint });
      m.envMapIntensity = 0.25;
      return m;
    });
    const faceGeos = this.pages.map(() => []), glassGeos = [], hubGeos = [];
    for (const G of this.gauges) {
      G.M = rel(G.anchor);
      const [u0, v0, s] = this._uv(G.slot);
      if (G.rect) {
        const geo = new THREE.PlaneGeometry(G.w, G.h), p = geo.attributes.position, uv = geo.attributes.uv;
        for (let i = 0; i < p.count; i++) uv.setXY(i, u0 + (p.getX(i) / G.w * 0.98 + 0.5) * s, v0 + (p.getY(i) / G.h * 0.98 + 0.5) * s);
        geo.applyMatrix4(G.M); faceGeos[G.slot.page].push(geo);
        continue;
      }
      const geo = G.hole > 0 ? new THREE.RingGeometry(G.r * G.hole, G.r, 48, 1) : new THREE.CircleGeometry(G.r, 48);
      const p = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, u0 + (p.getX(i) / G.r * 0.49 + 0.5) * s, v0 + (p.getY(i) / G.r * 0.49 + 0.5) * s);
      geo.applyMatrix4(G.M);
      faceGeos[G.slot.page].push(geo);
      const gl = new THREE.CircleGeometry(G.r * 1.0, 40); gl.translate(0, 0, 0.0075); gl.applyMatrix4(G.M); glassGeos.push(gl);
      if (G.needles.length) {
        const hb = new THREE.CircleGeometry(G.r * 0.085, 16); hb.translate(0, 0, 0.0042 + 0.0007 * G.needles.length); hb.applyMatrix4(G.M); hubGeos.push(hb);
      }
    }
    const merge = (list) => { const out = mergeAll(list); for (const g of list) g.dispose(); return out; };
    this.faceMeshes = faceGeos.map((list, i) => { const me = new THREE.Mesh(merge(list), this.faceMats[i]); me.receiveShadow = true; me.name = 'an225-faces'; root.add(me); return me; });
    // glass: black + additive -> only the sky / sun reflection over the dial
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.08, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    glassMat.envMapIntensity = 0.5; glassMat.userData.noWorld = true;
    this.glass = new THREE.Mesh(merge(glassGeos), glassMat); this.glass.renderOrder = 3; this.glass.name = 'an225-glass'; root.add(this.glass);
    this.glassMat = glassMat;
    const hubMat = new THREE.MeshStandardMaterial({ color: 0x121314, roughness: 0.4, metalness: 0.3 });
    if (hubGeos.length) { this.hubs = new THREE.Mesh(merge(hubGeos), hubMat); this.hubs.name = 'an225-hubs'; root.add(this.hubs); }
    // ---- needles: one InstancedMesh per needle shape ----
    const all = this.gauges.flatMap((G) => G.needles.map((n, i) => ({ G, n, i })));
    const mkInst = (geo, list) => {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0, emissive: 0xffe9c8, emissiveIntensity: 0, side: THREE.DoubleSide });
      mat.envMapIntensity = 0.3;
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
      im.count = list.length; im.frustumCulled = false; im.name = 'an225-needles';
      list.forEach((x, k) => { x.k = k; im.setColorAt(k, new THREE.Color(x.n.color)); });
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      root.add(im);
      return im;
    };
    this.needleSets = [
      { im: mkInst(needleGeometry(), all.filter((x) => !x.n.wide)), list: all.filter((x) => !x.n.wide) },
      { im: mkInst(wideNeedleGeometry(), all.filter((x) => x.n.wide)), list: all.filter((x) => x.n.wide) },
    ];
    // ---- light columns of the profile instruments: one InstancedMesh ----
    this.bars = this.gauges.filter((G) => G.rect).flatMap((G) => G.bars.map((b) => ({ G, b })));
    if (this.bars.length) {
      const bm = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true });
      this.barMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), bm, this.bars.length);
      this.barMesh.frustumCulled = false; this.barMesh.name = 'an225-bars';
      this.bars.forEach((x, k) => this.barMesh.setColorAt(k, new THREE.Color(x.b.color)));
      root.add(this.barMesh);
    }
    // ---- turning cards ----
    for (const C of this.cards) {
      const [u0, v0, s] = this._uv(C.slot);
      const geo = new THREE.CircleGeometry(C.r, 48);
      const p = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, u0 + (p.getX(i) / C.r * 0.49 + 0.5) * s, v0 + (p.getY(i) / C.r * 0.49 + 0.5) * s);
      C.mesh = new THREE.Mesh(geo, this.faceMats[C.slot.page]);
      C.mesh.position.z = C.z;
      C.anchor.add(C.mesh);
    }
    // ---- counters: one dynamic canvas, one merged quad mesh ----
    if (this.windows.length) {
      const cols = 6, cw = 256, ch = 64, rows = Math.ceil(this.windows.length / cols);
      const c = document.createElement('canvas'); c.width = cols * cw; c.height = Math.max(64, THREE.MathUtils.ceilPowerOfTwo(rows * ch));
      this.winCanvas = c; this.winCtx = c.getContext('2d');
      this.winCtx.fillStyle = '#000'; this.winCtx.fillRect(0, 0, c.width, c.height);
      this.winTex = tex(c);
      const geos = [];
      this.windows.forEach((W, i) => {
        const G = W.gauge, col = i % cols, row = Math.floor(i / cols);
        W.px = [col * cw, row * ch, cw, ch];
        const geo = new THREE.PlaneGeometry(W.w * G.r, W.h * G.r);
        const u0 = col * cw / c.width, u1 = (col + 1) * cw / c.width, v1 = 1 - row * ch / c.height, v0 = 1 - (row + 1) * ch / c.height;
        const uv = geo.attributes.uv;
        uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
        geo.translate(W.x * G.r, W.y * G.r, G.slot ? 0.0009 : 0.0048); // free windows sit on bevelled panel faces (+3 mm)
        geo.applyMatrix4(G.M || rel(G.anchor));
        geos.push(geo);
      });
      const m = new THREE.MeshBasicMaterial({ map: this.winTex, toneMapped: true });
      this.winMat = m;
      this.winMesh = new THREE.Mesh(merge(geos), m); this.winMesh.name = 'an225-counters'; root.add(this.winMesh);
    }
    this._m = new THREE.Matrix4(); this._r = new THREE.Matrix4(); this._s = new THREE.Matrix4(); this._t = new THREE.Matrix4();
    this._wt = 1;
  }

  update(dt, r) {
    if (!this.needleSets) return;
    const k = dt > 0 ? Math.min(1, dt * 7) : 1;
    for (const set of this.needleSets) {
      for (const x of set.list) {
        const n = x.n, G = x.G;
        let t = 0;
        try { t = n.get(r) || 0; } catch { t = 0; }
        if (n.a == null) n.a = t;
        if (n.wrap) { let d = ((t - n.a) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI; n.a += d * k; }
        else n.a += (t - n.a) * (n.fast ? 1 : k);
        this._t.makeTranslation(0, 0, 0.0022 + 0.0007 * (x.i + (n.z || 0)));
        this._r.makeRotationZ(-n.a);
        this._s.makeScale(n.w * G.r, n.len * G.r, 1);
        this._m.copy(G.M).multiply(this._t).multiply(this._r).multiply(this._s);
        set.im.setMatrixAt(x.k, this._m);
      }
      set.im.instanceMatrix.needsUpdate = true;
    }
    if (this.barMesh) {
      this.bars.forEach((x, bi) => {
        const b = x.b; let v = 0;
        try { v = clamp(b.get(r) || 0, 0, 1); } catch { v = 0; }
        b.v += (v - b.v) * k;
        const hgt = b.marker ? b.marker : Math.max(1e-4, (b.y1 - b.y0) * b.v);
        const yc = b.marker ? b.y0 + (b.y1 - b.y0) * b.v : b.y0 + hgt / 2;
        this._s.makeScale(b.w, hgt, 1); this._t.makeTranslation(b.x, yc, 0.0012);
        this._m.copy(x.G.M).multiply(this._t).multiply(this._s);
        this.barMesh.setMatrixAt(bi, this._m);
      });
      this.barMesh.instanceMatrix.needsUpdate = true;
    }
    for (const C of this.cards) {
      let t = 0;
      try { t = C.get(r) || 0; } catch { t = 0; }
      let d = ((t - C.a) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      C.a += d * k;
      C.mesh.rotation.z = -C.a;
    }
    for (const f of this.extras) f(dt, r, k);
    // counters at ~5 Hz
    if (this.winCtx && (this._wt += dt) > 0.2) {
      this._wt = 0;
      const g = this.winCtx;
      let dirty = false;
      for (const W of this.windows) {
        let s = '';
        try { s = String(W.get(r) ?? ''); } catch { s = ''; }
        if (s === W.last) continue;
        W.last = s; dirty = true;
        const [x, y, w, h] = W.px;
        g.fillStyle = W.bg || '#050505'; g.fillRect(x, y, w, h);
        g.fillStyle = W.color || INK; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = `${W.weight || 600} ${Math.round(h * (W.size || 0.8))}px ${W.font || '"Consolas", "Lucida Console", monospace'}`;
        const tw = g.measureText(s).width;
        g.save(); g.translate(x + w / 2, y + h / 2 + 2); if (tw > w * 0.94) g.scale((w * 0.94) / tw, 1); g.fillText(s, 0, 0); g.restore();
        if (W.drum) { // drum shading: darker top / bottom like rolling counter wheels
          const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.3, 'rgba(0,0,0,0)'); gr.addColorStop(0.7, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
          g.fillStyle = gr; g.fillRect(x, y, w, h);
        }
      }
      if (dirty) this.winTex.needsUpdate = true;
    }
  }

  // 0 day .. 1 night (instrument lighting on)
  setNight(v) {
    if (Math.abs(v - this.night) < 0.01 || !this.faceMats) return;
    this.night = v;
    for (const m of this.faceMats) m.emissiveIntensity = 0.9 * v;
    for (const s of this.needleSets) s.im.material.emissiveIntensity = 0.35 * v;
    if (this.winMat) this.winMat.color.setScalar(1 - 0.25 * v);
  }
}

function mergeAll(list) {
  // minimal merge (position / normal / uv), indexed -> non-indexed
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

// ---------------------------------------------------------------------------------------------- attitude (PKP-77 style)
// Ball: sky (blue-grey) over ground (brown), pitch ladder every 5 deg; pitch turns the ball, bank turns the
// miniature aircraft (Soviet presentation). Fixed ring face with the bank scale on the lower half + pitch / roll
// command bars (flight director, driven by fdCmd) + slip ball.
export function makeADI(set, anchor, r, getFd) {
  const ballR = r * 0.78;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const yOf = (lat) => (90 - lat) / 180 * 512;
  g.fillStyle = '#4f7fa8'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#6a4a2c'; g.fillRect(0, 256, 1024, 256);
  const sky = g.createLinearGradient(0, 0, 0, 256); sky.addColorStop(0, 'rgba(0,0,20,0.35)'); sky.addColorStop(1, 'rgba(255,255,255,0.08)');
  g.fillStyle = sky; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#f2f2ee'; g.fillRect(0, 254, 1024, 4);
  g.strokeStyle = '#f2f2ee'; g.fillStyle = '#f2f2ee'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let lat = -80; lat <= 80; lat += 5) {
    if (!lat) continue;
    const y = yOf(lat), major = lat % 10 === 0;
    for (const cx of [256, 768]) {
      const half = major ? 46 : 22;
      g.lineWidth = major ? 3 : 2;
      g.beginPath(); g.moveTo(cx - half, y); g.lineTo(cx + half, y); g.stroke();
      if (major) { g.font = '600 22px ' + FONT; g.fillText(String(Math.abs(lat)), cx - half - 22, y); g.fillText(String(Math.abs(lat)), cx + half + 22, y); }
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const ballMat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0 });
  ballMat.envMapIntensity = 0.2;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(ballR, 40, 24, 0, Math.PI * 2, 0, Math.PI), ballMat);
  const ballPivot = new THREE.Group(); ballPivot.position.z = -ballR * 0.55; anchor.add(ballPivot); ballPivot.add(ball);
  // fixed ring face with the bank scale (lower half, Soviet AGD / PKP layout) and the "С" / "Т" letters
  set.add(anchor, r, { hole: 0.8, name: 'ADI', face: (gg) => {
    gg.fillStyle = '#101112'; gg.beginPath(); gg.arc(0, 0, 1, 0, Math.PI * 2); gg.arc(0, 0, 0.78, 0, Math.PI * 2, true); gg.fill();
    const f = (b) => Math.PI + b * DEG; // bank scale centred at 6 o'clock
    D.ticks(gg, f, -60, 60, 15, 0.8, 0.92, 0.03);
    D.ticks(gg, f, -30, 30, 5, 0.8, 0.86, 0.02);
    D.text(gg, 'ПКП', 0, -0.89, 0.07, DIM);
  } });
  // miniature aircraft (orange-white, turns with bank) + FD bars + slip ball
  const symMat = new THREE.MeshStandardMaterial({ color: 0xf08a28, roughness: 0.5, emissive: 0xf08a28, emissiveIntensity: 0 });
  const sym = new THREE.Group(); sym.position.z = 0.0046; anchor.add(sym);
  for (const sx of [-1, 1]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.42, r * 0.045), symMat); w.position.x = sx * r * 0.3; sym.add(w); }
  const dot = new THREE.Mesh(new THREE.CircleGeometry(r * 0.05, 12), symMat); sym.add(dot);
  const fin = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.03, r * 0.12), symMat); fin.position.y = r * 0.07; sym.add(fin);
  const barMat = new THREE.MeshStandardMaterial({ color: 0xf2d24a, roughness: 0.5, emissive: 0xf2d24a, emissiveIntensity: 0 });
  const vBar = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.025, r * 1.0), barMat); vBar.position.z = 0.0040; anchor.add(vBar);
  const hBar = new THREE.Mesh(new THREE.PlaneGeometry(r * 1.0, r * 0.025), barMat); hBar.position.z = 0.0041; anchor.add(hBar);
  const tube = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.5, r * 0.09), new THREE.MeshStandardMaterial({ color: 0x1a1b1c, roughness: 0.2 }));
  tube.position.set(0, -r * 0.88, 0.0012); anchor.add(tube);
  const slip = new THREE.Mesh(new THREE.CircleGeometry(r * 0.04, 12), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.3 }));
  slip.position.set(0, -r * 0.88, 0.0016); anchor.add(slip);
  const st = { p: 0, b: 0 };
  set.extra((dt, R, k) => {
    st.p += ((R.pitch || 0) - st.p) * k;
    st.b += ((R.bank || 0) - st.b) * k;
    ballPivot.rotation.x = clamp(st.p, -80, 80) * DEG;
    sym.rotation.z = -st.b * DEG;
    const fd = getFd?.() || null;
    vBar.visible = hBar.visible = !!fd;
    if (fd) { vBar.position.x = clamp(fd.roll / 12, -1, 1) * r * 0.45; hBar.position.y = clamp(fd.pitch / 6, -1, 1) * r * 0.45; }
    slip.position.x = clamp(-(R.slip || 0) * 0.08, -1, 1) * r * 0.2;
  });
  const mats = [ballMat, symMat, barMat];
  set.adiMats = (set.adiMats || []).concat(mats);
  return { ball, sym };
}

// ---------------------------------------------------------------------------------------------- HSI (PNP-72 style)
// compass card turns with heading; course arrow (yellow) + deviation bar from NAV (obs / cdi), heading bug (orange
// triangle, ABSU heading select), glideslope pointers either side.
export function makeHSI(set, anchor, r, { getHdg, getCrs, getCdi, getGs, getBug }) {
  set.card(anchor, r * 0.86, (g) => {
    D.bg(g, '#121314');
    const f = (v) => v * DEG;
    D.ticks(g, f, 0, 355, 5, 0.86, 0.94, 0.02);
    D.ticks(g, f, 0, 350, 10, 0.8, 0.94, 0.03);
    g.save();
    for (let h = 0; h < 36; h += 3) {
      const a = h * 10 * DEG;
      g.save(); g.rotate(a);
      D.text(g, h === 0 ? 'С' : h === 9 ? 'В' : h === 18 ? 'Ю' : h === 27 ? 'З' : String(h), 0, -0.68, h % 9 === 0 ? 0.17 : 0.14, h % 9 === 0 ? YEL : INK);
      g.restore();
    }
    g.restore();
  }, (R) => -(getHdg(R) || 0) * DEG, 0.001);
  set.add(anchor, r, { hole: 0.86, name: 'HSI', face: (g) => {
    g.fillStyle = '#0f1011'; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.arc(0, 0, 0.86, 0, Math.PI * 2, true); g.fill();
    for (let a = 0; a < 360; a += 45) { g.save(); g.rotate(a * DEG); g.fillStyle = a ? INK : YEL; g.beginPath(); g.moveTo(0, -0.86); g.lineTo(-0.04, -0.97); g.lineTo(0.04, -0.97); g.fill(); g.restore(); }
    D.text(g, 'ПНП', 0.7, 0.86, 0.07, DIM);
  } });
  const yel = new THREE.MeshStandardMaterial({ color: 0xf2c232, roughness: 0.5, emissive: 0xf2c232, emissiveIntensity: 0 });
  const wht = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.5, emissive: 0xeeeeea, emissiveIntensity: 0 });
  const org = new THREE.MeshStandardMaterial({ color: 0xff8a2a, roughness: 0.5, emissive: 0xff8a2a, emissiveIntensity: 0 });
  // course arrow (head + tail) and deviation bar
  const crs = new THREE.Group(); crs.position.z = 0.0026; anchor.add(crs);
  const head = new THREE.Shape(); head.moveTo(0, r * 0.74); head.lineTo(-r * 0.07, r * 0.56); head.lineTo(-r * 0.022, r * 0.56); head.lineTo(-r * 0.022, r * 0.36); head.lineTo(r * 0.022, r * 0.36); head.lineTo(r * 0.022, r * 0.56); head.lineTo(r * 0.07, r * 0.56); head.closePath();
  crs.add(new THREE.Mesh(new THREE.ShapeGeometry(head), yel));
  const tail = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.044, r * 0.36), yel); tail.position.y = -r * 0.54; crs.add(tail);
  const dev = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.044, r * 0.66), yel); dev.position.z = 0.0003; crs.add(dev);
  for (const x of [-0.5, -0.25, 0.25, 0.5]) { const d = new THREE.Mesh(new THREE.CircleGeometry(r * 0.022, 10), wht); d.position.set(x * r, 0, 0.0001); crs.add(d); }
  // heading bug on the card edge
  const bug = new THREE.Group(); bug.position.z = 0.0024; anchor.add(bug);
  const bs = new THREE.Shape(); bs.moveTo(-r * 0.07, r * 0.86); bs.lineTo(r * 0.07, r * 0.86); bs.lineTo(r * 0.035, r * 0.78); bs.lineTo(-r * 0.035, r * 0.78); bs.closePath();
  bug.add(new THREE.Mesh(new THREE.ShapeGeometry(bs), org));
  // fixed aircraft symbol
  const ac = new THREE.Group(); ac.position.z = 0.0034; anchor.add(ac);
  ac.add(new THREE.Mesh(new THREE.PlaneGeometry(r * 0.04, r * 0.3), wht));
  const wing = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.3, r * 0.04), wht); wing.position.y = r * 0.04; ac.add(wing);
  // glideslope pointers (left + right edge)
  const gsP = [-1, 1].map((sx) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r * 0.04, 3), yel); m.rotation.z = sx > 0 ? Math.PI : 0; m.position.set(sx * r * 0.8, 0, 0.0036); anchor.add(m); return m; });
  const st = { crs: 0, cdi: 0, gs: 0, bug: 0 };
  const wrapA = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;
  set.extra((dt, R, k) => {
    const h = getHdg(R) || 0;
    st.crs += wrapA(st.crs, (getCrs(R) || 0) - h) * k;
    st.bug += wrapA(st.bug, (getBug(R) || 0) - h) * k;
    crs.rotation.z = -st.crs * DEG;
    bug.rotation.z = -st.bug * DEG;
    const c = getCdi(R);
    st.cdi += ((c == null ? 0 : clamp(c, -1, 1)) - st.cdi) * k;
    dev.position.x = st.cdi * r * 0.5;
    const gsv = getGs(R);
    st.gs += ((gsv == null ? 0 : clamp(gsv, -1, 1)) - st.gs) * k;
    for (const m of gsP) { m.visible = gsv != null; m.position.y = st.gs * r * 0.5; }
  });
  set.adiMats = (set.adiMats || []).concat([yel, wht, org]);
}
