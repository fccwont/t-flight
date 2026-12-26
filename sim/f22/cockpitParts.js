// Building blocks for the F-22 cockpit (sim/f22/cockpit.js): procedural PBR panel textures (paint grain, bevelled
// panel edges, Dzus fasteners, white legends) with matching normal maps, bevelled panel / bezel meshes, and the
// small hardware: toggle switches, rotary knobs, lit push buttons, guarded switches, handles.
// Units: metres. A panel's local frame: x right, y up, front face toward +z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const FONT = '"Bahnschrift SemiCondensed", "Bahnschrift", "Arial Narrow", Arial, sans-serif';
const PX = 2600; // texture px per metre on panels (~0.4 mm per px)

export function roundRectShape(w, h, r, x0 = 0, y0 = 0) {
  const s = new THREE.Shape(), x = x0 - w / 2, y = y0 - h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
export function roundRectPath(w, h, r, x0 = 0, y0 = 0) {
  const p = new THREE.Path(), x = x0 - w / 2, y = y0 - h / 2;
  r = Math.min(r, w / 2, h / 2);
  p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r);
  p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r);
  p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y);
  return p;
}

// deterministic noise
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// height canvas -> normal map canvas (Sobel)
function normalFromHeight(hc, strength = 2) {
  const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const oc = out.getContext('2d'), img = oc.createImageData(w, h), d = img.data;
  const H = (x, y) => src[((Math.min(h - 1, Math.max(0, y)) * w) + Math.min(w - 1, Math.max(0, x))) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  oc.putImageData(img, 0, 0);
  return out;
}

// Paint a panel face: base colour with grain, bevelled border, fasteners, legends. Returns { map, normalMap, emissiveMap, roughnessMap }.
// legends: [{ t, x, y, s (text height m), a: 'center'|'left'|'right', c (colour), box (draw outline) }] in panel metres (origin centre).
// marks: [{ type: 'ring'|'line'|'arc'|'dot', ... }] extra silk-screen; holes: [{ x, y, w, h }] dark recess (for bezels behind)
export function panelTextures({ w, h, color = '#232629', legends = [], marks = [], screws = true, border = true, wear = 0.5, px = PX, shade = null, ao = [], paint = null }) {
  const W = Math.max(32, Math.round(w * px)), Hh = Math.max(32, Math.round(h * px));
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = Hh; return c; };
  const col = mk(), hei = mk(), emi = mk(), rou = mk();
  const g = col.getContext('2d'), hg = hei.getContext('2d'), eg = emi.getContext('2d'), rg = rou.getContext('2d');
  const X = (x) => (x + w / 2) * px, Y = (y) => (h / 2 - y) * px;
  seed = Math.floor(w * 1e4 + h * 1e3) || 7;
  // base paint + grain + faint wear
  g.fillStyle = color; g.fillRect(0, 0, W, Hh);
  hg.fillStyle = '#808080'; hg.fillRect(0, 0, W, Hh);
  rg.fillStyle = '#c8c8c8'; rg.fillRect(0, 0, W, Hh);
  eg.fillStyle = '#000'; eg.fillRect(0, 0, W, Hh);
  const img = g.getImageData(0, 0, W, Hh), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 7;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 40 * wear * w * h * 100; i++) { // scuffs (lighter, rougher-lower = slightly polished)
    const x = rnd() * W, y = rnd() * Hh, l = 4 + rnd() * 30, a = rnd() * Math.PI;
    g.strokeStyle = `rgba(255,255,255,${0.02 + rnd() * 0.04})`; g.lineWidth = 0.6 + rnd();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    rg.strokeStyle = 'rgba(150,150,150,0.5)'; rg.lineWidth = 1;
    rg.beginPath(); rg.moveTo(x, y); rg.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); rg.stroke();
  }
  // baked ambient occlusion: shade = { top, bottom, left, right } fractions of the panel that darken toward that edge
  if (shade) {
    for (const [side, f] of Object.entries(shade)) {
      const a = side === 'amount' ? 0 : f;
      if (!a) continue;
      const k = shade.amount ?? 0.5;
      const gr = side === 'top' ? g.createLinearGradient(0, 0, 0, Hh * a) : side === 'bottom' ? g.createLinearGradient(0, Hh, 0, Hh * (1 - a))
        : side === 'left' ? g.createLinearGradient(0, 0, W * a, 0) : g.createLinearGradient(W, 0, W * (1 - a), 0);
      gr.addColorStop(0, `rgba(0,0,0,${k})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, Hh);
    }
  }
  // baked contact shadows: ao = [{ x, y, w, h, r (blur m), k (strength) }] (rect, e.g. a bezel) or { x, y, d } (round foot of a switch / knob)
  for (const a of ao) {
    g.save();
    g.shadowColor = `rgba(0,0,0,${a.k ?? 0.8})`;
    g.shadowBlur = (a.r ?? 0.008) * px;
    g.fillStyle = `rgba(0,0,0,${a.k ?? 0.8})`;
    if (a.d) { g.beginPath(); g.arc(X(a.x), Y(a.y), (a.d / 2) * px, 0, Math.PI * 2); g.fill(); }
    else g.fillRect(X(a.x - a.w / 2), Y(a.y + a.h / 2), a.w * px, a.h * px);
    g.restore();
  }
  // bevelled border (height ramp) + a thin seam line
  if (border) {
    const b = Math.max(3, 0.0025 * px);
    for (let i = 0; i < b; i++) {
      const v = Math.round(128 - (b - i) / b * 70);
      hg.strokeStyle = `rgb(${v},${v},${v})`; hg.lineWidth = 1;
      hg.strokeRect(i + 0.5, i + 0.5, W - 2 * i - 1, Hh - 2 * i - 1);
    }
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, Hh - 2);
    g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1; g.strokeRect(3.5, 3.5, W - 7, Hh - 7);
  }
  // Dzus fasteners in the corners (and along long edges)
  if (screws) {
    const r = 0.0032 * px, m = 0.0065 * px;
    const pts = [[m, m], [W - m, m], [m, Hh - m], [W - m, Hh - m]];
    if (Hh > 0.16 * px) pts.push([m, Hh / 2], [W - m, Hh / 2]);
    if (W > 0.16 * px) pts.push([W / 2, m], [W / 2, Hh - m]);
    for (const [x, y] of pts) {
      const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      gr.addColorStop(0, '#6c7074'); gr.addColorStop(1, '#2a2c2e');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#151617'; g.lineWidth = Math.max(1, r * 0.28);
      const a = rnd() * Math.PI;
      g.beginPath(); g.moveTo(x - Math.cos(a) * r * 0.75, y - Math.sin(a) * r * 0.75); g.lineTo(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75); g.stroke();
      const hgr = hg.createRadialGradient(x, y, 0, x, y, r * 1.2);
      hgr.addColorStop(0, '#b0b0b0'); hgr.addColorStop(0.8, '#9a9a9a'); hgr.addColorStop(1, '#808080');
      hg.fillStyle = hgr; hg.beginPath(); hg.arc(x, y, r * 1.2, 0, Math.PI * 2); hg.fill();
      hg.strokeStyle = '#505050'; hg.lineWidth = Math.max(1, r * 0.28);
      hg.beginPath(); hg.moveTo(x - Math.cos(a) * r * 0.75, y - Math.sin(a) * r * 0.75); hg.lineTo(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75); hg.stroke();
      rg.fillStyle = '#707070'; rg.beginPath(); rg.arc(x, y, r, 0, Math.PI * 2); rg.fill();
    }
  }
  // silk-screen marks
  for (const mk2 of marks) {
    g.strokeStyle = mk2.c || '#d9dcd6'; eg.strokeStyle = '#fff';
    g.lineWidth = eg.lineWidth = (mk2.lw || 0.0006) * px;
    for (const ctx of [g, eg]) {
      ctx.beginPath();
      if (mk2.type === 'ring') ctx.arc(X(mk2.x), Y(mk2.y), mk2.r * px, 0, Math.PI * 2);
      else if (mk2.type === 'arc') ctx.arc(X(mk2.x), Y(mk2.y), mk2.r * px, -mk2.a1, -mk2.a0, false);
      else if (mk2.type === 'line') { ctx.moveTo(X(mk2.x0), Y(mk2.y0)); ctx.lineTo(X(mk2.x1), Y(mk2.y1)); }
      else if (mk2.type === 'box') ctx.rect(X(mk2.x - mk2.w / 2), Y(mk2.y + mk2.h / 2), mk2.w * px, mk2.h * px);
      ctx.stroke();
    }
    if (mk2.type === 'stripes') { // yellow/black hazard stripes
      g.save(); g.beginPath(); g.rect(X(mk2.x - mk2.w / 2), Y(mk2.y + mk2.h / 2), mk2.w * px, mk2.h * px); g.clip();
      g.fillStyle = '#d8b21c'; g.fillRect(X(mk2.x - mk2.w / 2), Y(mk2.y + mk2.h / 2), mk2.w * px, mk2.h * px);
      g.fillStyle = '#111';
      const st = 0.006 * px;
      for (let x = -mk2.h * px; x < mk2.w * px + mk2.h * px; x += st * 2) {
        g.beginPath(); const x0 = X(mk2.x - mk2.w / 2) + x, y0 = Y(mk2.y + mk2.h / 2);
        g.moveTo(x0, y0); g.lineTo(x0 + st, y0); g.lineTo(x0 + st - mk2.h * px, y0 + mk2.h * px); g.lineTo(x0 - mk2.h * px, y0 + mk2.h * px); g.fill();
      }
      g.restore();
    }
  }
  // optional extra painter (dense printed detail, e.g. sim/aircraft/an225/an225Detail.js): draws into all four maps
  if (paint) paint({ g, hg, rg, eg, X, Y, px, W, H: Hh, w, h });
  // legends: white paint, also backlit in the emissive map
  g.textBaseline = eg.textBaseline = 'middle';
  for (const L of legends) {
    const s = (L.s || 0.0042) * px;
    g.font = eg.font = `600 ${s}px ${FONT}`;
    g.textAlign = eg.textAlign = L.a || 'center';
    g.fillStyle = L.c || '#e3e6e0'; eg.fillStyle = '#fff';
    g.fillText(L.t, X(L.x), Y(L.y));
    eg.fillText(L.t, X(L.x), Y(L.y));
    if (L.box) {
      const tw = g.measureText(L.t).width + s * 0.6, x0 = L.a === 'left' ? X(L.x) - s * 0.3 : L.a === 'right' ? X(L.x) - tw + s * 0.3 : X(L.x) - tw / 2;
      g.strokeStyle = L.c || '#e3e6e0'; g.lineWidth = s * 0.1; g.strokeRect(x0, Y(L.y) - s * 0.75, tw, s * 1.5);
    }
  }
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  // no legends / silk-screen -> no emissive map; the roughness map only matters on big panels with scuffs
  const lit = legends.length || marks.length || paint;
  return { map: tex(col, true), normalMap: tex(normalFromHeight(hei, 3)), emissiveMap: lit ? tex(emi, true) : null, roughnessMap: w * h > 0.02 ? tex(rou) : null, canvas: col };
}

// shared, lit-panel material (legends glow with the panel lights)
export function panelMaterial(texs, opts = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: texs.map, normalMap: texs.normalMap, roughnessMap: texs.roughnessMap, emissiveMap: texs.emissiveMap,
    emissive: new THREE.Color(texs.emissiveMap ? 0x7dff9a : 0x000000), emissiveIntensity: 0, roughness: opts.roughness ?? 0.78, metalness: opts.metalness ?? 0.05,
  });
  m.normalScale.setScalar(opts.normal ?? 0.8);
  m.envMapIntensity = opts.env ?? 0.45;
  m.userData.panelLit = true;
  return m;
}

// flat face texture coordinates: ExtrudeGeometry UVs are shape x / y in metres -> map them to 0..1 over w x h
export function fitUV(geo, w, h, x0 = 0, y0 = 0) {
  const uv = geo.attributes.uv, pos = geo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - x0 + w / 2) / w, (pos.getY(i) - y0 + h / 2) / h);
  uv.needsUpdate = true;
  return geo;
}

// bevelled slab (panel) with a textured front face; holes: [{ x, y, w, h, r }]
export function panelMesh(w, h, depth, mat, { r = 0.006, bevel = 0.003, holes = [], sideMat } = {}) {
  const s = roundRectShape(w, h, r);
  for (const hl of holes) s.holes.push(roundRectPath(hl.w, hl.h, hl.r ?? 0.004, hl.x, hl.y));
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 8 });
  geo.translate(0, 0, -depth);
  fitUV(geo, w + 2 * bevel, h + 2 * bevel);
  const mesh = new THREE.Mesh(geo, sideMat ? [mat, sideMat] : mat);
  return mesh;
}

const M = {};
export function mats() {
  if (M.black) return M;
  M.black = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.6, metalness: 0.2 });
  M.dark = new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.72, metalness: 0.15 });
  M.grip = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.9, metalness: 0.0 });
  M.metal = new THREE.MeshStandardMaterial({ color: 0xa7abb0, roughness: 0.32, metalness: 0.95 });
  M.chrome = new THREE.MeshStandardMaterial({ color: 0xd9dde0, roughness: 0.18, metalness: 1.0 });
  M.white = new THREE.MeshStandardMaterial({ color: 0xd8dad6, roughness: 0.5, metalness: 0.0 });
  M.red = new THREE.MeshStandardMaterial({ color: 0xa01c16, roughness: 0.45, metalness: 0.1 });
  M.yellow = new THREE.MeshStandardMaterial({ color: 0xd9b21e, roughness: 0.5, metalness: 0.05 });
  M.olive = new THREE.MeshStandardMaterial({ color: 0x4b4d3c, roughness: 0.92, metalness: 0.0 }); // seat cushions
  M.rubber = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.95, metalness: 0.0 });
  M.key = new THREE.MeshStandardMaterial({ color: 0xd4d6d0, roughness: 0.5, metalness: 0.0 }); // white OSB keycaps
  M.panel = new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.8, metalness: 0.1 }); // near-black panel bodies
  for (const m of Object.values(M)) m.envMapIntensity = 0.45;
  return M;
}

// toggle switch (bat handle) on a hex nut; positions: angle list (rad, + = toward +y); returns { group, lever, set(i) }
export function toggleSwitch(positions = [-0.45, 0.45], init = 0) {
  const m = mats(), g = new THREE.Group();
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.003, 6), m.metal);
  nut.rotation.x = Math.PI / 2; nut.position.z = 0.0015;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.005, 16), m.chrome);
  collar.rotation.x = Math.PI / 2; collar.position.z = 0.004;
  const lever = new THREE.Group();
  const bat = new THREE.Mesh(new THREE.CylinderGeometry(0.0019, 0.0013, 0.02, 10), m.chrome);
  bat.position.y = 0.01;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 12, 8), m.chrome);
  tip.position.y = 0.02;
  lever.add(bat, tip);
  lever.position.z = 0.005;
  const pivot = new THREE.Group(); pivot.add(lever); pivot.position.z = 0.004;
  lever.rotation.x = Math.PI / 2; // bat points out of the panel (+z)
  g.add(nut, collar, pivot);
  const sw = { group: g, pivot, positions, i: init, target: positions[init] };
  sw.set = (i) => { sw.i = i; sw.target = positions[i]; };
  sw.update = (dt) => { pivot.rotation.x += (-(sw.target) - pivot.rotation.x) * Math.min(1, dt * 25); };
  pivot.rotation.x = -positions[init];
  return sw;
}

// rotary knob with a pointer line (lathe), returns { group, knob, set(angle) }
export function knob(r = 0.009, h = 0.011, pointer = true) {
  const m = mats(), g = new THREE.Group();
  const prof = [[0, 0], [r, 0], [r, h * 0.15], [r * 0.96, h * 0.2], [r * 0.96, h * 0.82], [r * 0.82, h], [0, h]].map(([x, y]) => new THREE.Vector2(x, y));
  const k = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), m.black);
  k.rotation.x = Math.PI / 2;
  const rot = new THREE.Group(); rot.add(k);
  if (pointer) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.0012, r * 0.85, 0.0006), m.white);
    p.position.set(0, r * 0.42, h + 0.0003);
    rot.add(p);
  }
  // skirt
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.4, 0.0012, 28), m.dark);
  skirt.rotation.x = Math.PI / 2; skirt.position.z = 0.0006;
  g.add(skirt, rot);
  return { group: g, rot, set: (a) => { rot.rotation.z = -a; } };
}

// lit push button with a legend (canvas), returns { group, mat, setLit(b) }
export function pushButton(text, w = 0.016, h = 0.012, { color = '#e6e9e3', lit = '#9dffb0', font = 0.42, cap = '#1b1d1f' } = {}) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = Math.round(128 * h / w);
  const x = c.getContext('2d');
  x.fillStyle = cap; x.fillRect(0, 0, c.width, c.height);
  if (cap !== '#1b1d1f') { // light keycap: soft edge shading like a moulded key
    const gr = x.createLinearGradient(0, 0, 0, c.height); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)');
    x.fillStyle = gr; x.fillRect(0, 0, c.width, c.height);
    x.strokeStyle = 'rgba(0,0,0,0.35)'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, c.width - 3, c.height - 3);
  }
  x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle';
  const lines = String(text).split('\n'), fs = Math.min(c.height * font, (c.width * 0.9) / Math.max(...lines.map((l) => l.length)) * 1.7);
  x.font = `600 ${fs}px ${FONT}`;
  lines.forEach((l, i) => x.fillText(l, c.width / 2, c.height / 2 + (i - (lines.length - 1) / 2) * fs * 1.05));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  let et = t;
  if (cap !== '#1b1d1f') { // light keycap: only the legend is backlit
    const ec = document.createElement('canvas'); ec.width = c.width; ec.height = c.height;
    const ex = ec.getContext('2d'); ex.fillStyle = '#000'; ex.fillRect(0, 0, ec.width, ec.height);
    ex.fillStyle = '#fff'; ex.textAlign = 'center'; ex.textBaseline = 'middle'; ex.font = x.font;
    lines.forEach((l, i) => ex.fillText(l, ec.width / 2, ec.height / 2 + (i - (lines.length - 1) / 2) * fs * 1.05));
    et = new THREE.CanvasTexture(ec); et.colorSpace = THREE.SRGBColorSpace;
  }
  const face = new THREE.MeshStandardMaterial({ map: t, emissiveMap: et, emissive: new THREE.Color(lit), emissiveIntensity: 0, roughness: 0.55 });
  face.envMapIntensity = 0.45;
  const side = mats().black;
  const geo = new RoundedBoxGeometry(w, h, 0.005, 2, 0.0012);
  const b = new THREE.Mesh(geo, [side, side, side, side, face, side]);
  b.position.z = 0.0025;
  const g = new THREE.Group(); g.add(b);
  return { group: g, mesh: b, mat: face, press: 0 };
}

// rounded box helper
export const rbox = (w, h, d, r, mat, seg = 2) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2)), mat);

// guard (red U frame) over a switch
export function guard() {
  const m = mats(), g = new THREE.Group();
  const side = (sx) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.0015, 0.024, 0.012), m.red); b.position.set(sx * 0.008, 0, 0.006); return b; };
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.0175, 0.0015, 0.012), m.red);
  top.position.set(0, 0.012, 0.006);
  g.add(side(-1), side(1), top);
  return g;
}

// Cockpit side wall / tub skin: frames (ribs) with rivet rows, stringers, panel seams, a few placards.
// Returns textures for a w x h (m) surface, u along w (fore-aft), v up.
export function wallTextures(w, h, { color = '#1b1d1f', px = 900, frames = 0.16 } = {}) {
  const W = Math.round(w * px), H = Math.round(h * px);
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const col = mk(), hei = mk(), rou = mk();
  const g = col.getContext('2d'), hg = hei.getContext('2d'), rg = rou.getContext('2d');
  seed = 99;
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  hg.fillStyle = '#808080'; hg.fillRect(0, 0, W, H);
  rg.fillStyle = '#d0d0d0'; rg.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 6; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  // vertical frames (raised ribs) with rivets
  const fw = 0.018 * px;
  for (let x = frames * px * 0.5; x < W; x += frames * px) {
    const gr = hg.createLinearGradient(x - fw / 2, 0, x + fw / 2, 0);
    gr.addColorStop(0, '#808080'); gr.addColorStop(0.2, '#c0c0c0'); gr.addColorStop(0.8, '#c0c0c0'); gr.addColorStop(1, '#808080');
    hg.fillStyle = gr; hg.fillRect(x - fw / 2, 0, fw, H);
    g.fillStyle = 'rgba(255,255,255,0.035)'; g.fillRect(x - fw / 2, 0, fw * 0.35, H);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + fw * 0.3, 0, fw * 0.25, H);
    for (let y = 0.02 * px; y < H; y += 0.025 * px) {
      for (const ox of [-fw * 0.8, fw * 0.8]) {
        hg.fillStyle = '#a8a8a8'; hg.beginPath(); hg.arc(x + ox, y, 0.0016 * px, 0, Math.PI * 2); hg.fill();
        g.fillStyle = 'rgba(160,165,170,0.25)'; g.beginPath(); g.arc(x + ox, y, 0.0014 * px, 0, Math.PI * 2); g.fill();
      }
    }
  }
  // horizontal stringer + panel seams
  for (const fy of [0.3, 0.62]) {
    const y = H * fy;
    hg.fillStyle = '#b0b0b0'; hg.fillRect(0, y - 0.006 * px, W, 0.012 * px);
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, y + 0.005 * px, W, 0.003 * px);
  }
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1.5;
  for (let i = 0; i < 5; i++) { const x = rnd() * W; g.beginPath(); g.moveTo(x, H * 0.31); g.lineTo(x, H * 0.61); g.stroke(); }
  // placards
  const plac = (x, y, txt, bg, fg) => {
    g.font = `700 ${0.009 * px}px ${FONT}`;
    const tw = g.measureText(txt).width + 0.01 * px;
    g.fillStyle = bg; g.fillRect(x, y, tw, 0.016 * px);
    g.fillStyle = fg; g.textBaseline = 'middle'; g.fillText(txt, x + 0.005 * px, y + 0.008 * px);
  };
  plac(W * 0.12, H * 0.68, 'CAUTION  NO STEP', '#c9a51c', '#111');
  plac(W * 0.55, H * 0.4, 'OXYGEN HOSE', '#d8dad6', '#111');
  plac(W * 0.78, H * 0.7, 'CANOPY JETT  ▲', '#d8dad6', '#a01c16');
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: tex(col, true), normalMap: tex(normalFromHeight(hei, 2.5)), roughnessMap: tex(rou) };
}

// crinkle / anti-glare finish (glareshield, HUD unit): tiling normal map of soft random wrinkles
let crinkle = null;
export function crinkleNormal(repeat = 6) {
  if (!crinkle) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
    seed = 4242;
    for (let i = 0; i < 1400; i++) {
      const x = rnd() * 256, y = rnd() * 256, r = 2 + rnd() * 6, v = 100 + rnd() * 70;
      for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
        const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        gr.addColorStop(0, `rgba(${v},${v},${v},0.6)`); gr.addColorStop(1, 'rgba(128,128,128,0)');
        g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
      }
    }
    crinkle = new THREE.CanvasTexture(normalFromHeight(c, 4));
    crinkle.wrapS = crinkle.wrapT = THREE.RepeatWrapping;
  }
  const t = crinkle.clone();
  t.needsUpdate = true;
  t.repeat.set(repeat, repeat);
  return t;
}
