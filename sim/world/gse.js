// Ground-support-equipment (GSE) / pushback garage, one per airport (layout.js building type 'gse'). Procedural:
// ribbed metal cladding hall with roller-shutter bays (bay 1 open: lit interior, the pushback tug's home), office
// annex with windows, signage, chevron door jambs, bollards, floodlights, lane markings, GPU / baggage carts / cones.
// Local frame: x along the airport's u axis, z along v; the doors face −z (airside); origin on the ground at the
// footprint centre. gseBays(b) gives the bay centres so the pushback (sim/aircraft/jet/pushback.js) can drive in / out.
import * as THREE from 'three';
import { extendStandard } from './shaderlib.js';
import { MODE } from './lights.js';
import { gseBays, GSE } from './layout.js';

export { gseBays };

const FONT = 'Arial, Helvetica, sans-serif';
const { ANNEX_W } = GSE, ANNEX_H = 4.3;

function canvasTex(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function noise(g, w, h, a, n = 4000) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * a})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 6);
  }
}

let MATS = null;
function materials() {
  if (MATS) return MATS;
  const world = (m, night = false) => {
    extendStandard(m, night ? { emissive: 'totalEmissiveRadiance *= uNight;', key: 'gseE' } : { key: 'gse' });
    return m;
  };
  // cladding: 4 m wide × 8 m tall tile in metres-UV (ShapeGeometry), vertical trapezoid ribs, dark plinth,
  // orange GSE band at 6 m, light streaking
  const clad = canvasTex(512, 1024, (g, w, h) => {
    g.fillStyle = '#e4e6e8'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      const gr = g.createLinearGradient(x, 0, x + 32, 0);
      gr.addColorStop(0, '#c9ccd0'); gr.addColorStop(0.2, '#f1f2f3'); gr.addColorStop(0.5, '#e2e4e6'); gr.addColorStop(0.8, '#d0d3d6'); gr.addColorStop(1, '#bfc3c7');
      g.fillStyle = gr; g.fillRect(x, 0, 32, h);
    }
    noise(g, w, h, 0.05);
    g.fillStyle = '#3b4047'; g.fillRect(0, h - h / 8, w, h / 8); // plinth: bottom 1 m
    g.fillStyle = '#e8701a'; g.fillRect(0, h * (2 / 8) - 22, w, 22); // band at 6 m
    g.fillStyle = '#23272c'; g.fillRect(0, h * (2 / 8), w, 6);
  }, { repeat: true });
  clad.repeat.set(1 / 4, 1 / 8);
  const office = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#d9dcdf'; g.fillRect(0, 0, w, h);
    noise(g, w, h, 0.04, 1500);
    g.fillStyle = '#3b4047'; g.fillRect(0, h - h / 4.3, w, h / 4.3); // 1 m plinth on a 4.3 m tile
    // two window panes per 4 m, sill 1.1 m, head 3.0 m
    for (const x0 of [0.25, 2.25]) {
      const px = (x0 / 4) * w, pw = (1.5 / 4) * w, py = h * (1 - 3.0 / 4.3), ph = h * (1.9 / 4.3);
      g.fillStyle = '#56606a'; g.fillRect(px - 4, py - 4, pw + 8, ph + 8);
      const gl = g.createLinearGradient(0, py, 0, py + ph);
      gl.addColorStop(0, '#9fb8c8'); gl.addColorStop(1, '#2d3d4a');
      g.fillStyle = gl; g.fillRect(px, py, pw, ph);
      g.fillStyle = '#56606a'; g.fillRect(px + pw / 2 - 2, py, 4, ph);
    }
  }, { repeat: true });
  office.repeat.set(1 / 4, 1 / 4.3);
  const officeLit = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (const x0 of [0.25, 2.25]) { g.fillStyle = '#ffe2b0'; g.fillRect((x0 / 4) * w, h * (1 - 3.0 / 4.3), (1.5 / 4) * w, h * (1.9 / 4.3)); }
  }, { repeat: true });
  officeLit.repeat.copy(office.repeat);
  const shutter = canvasTex(256, 512, (g, w, h) => {
    for (let y = 0; y < h; y += 16) {
      const gr = g.createLinearGradient(0, y, 0, y + 16);
      gr.addColorStop(0, '#b7bec6'); gr.addColorStop(0.5, '#d5dadf'); gr.addColorStop(1, '#8f979f');
      g.fillStyle = gr; g.fillRect(0, y, w, 16);
    }
    g.fillStyle = '#2a3036'; g.fillRect(0, h * 0.42, w, 18); // vision slots
    g.fillStyle = '#6b8ea8'; for (let x = 12; x < w; x += 48) g.fillRect(x, h * 0.42 + 4, 30, 10);
    g.fillStyle = '#1b1d20'; g.fillRect(0, h - 10, w, 10);
    noise(g, w, h, 0.06, 1500);
  });
  const chevron = canvasTex(64, 512, (g, w, h) => {
    g.fillStyle = '#f2c200'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111';
    for (let y = -64; y < h + 64; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 32); g.lineTo(w, y + 64); g.lineTo(0, y + 32); g.fill(); }
  });
  const bollard = canvasTex(64, 128, (g, w, h) => {
    g.fillStyle = '#f2c200'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111'; for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 14);
  });
  const roof = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#5d6166'; g.fillRect(0, 0, w, h);
    noise(g, w, h, 0.12, 6000);
    g.fillStyle = 'rgba(255,255,255,0.05)'; for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 2);
  }, { repeat: true });
  roof.repeat.set(4, 4);
  const floor = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8c8c88'; g.fillRect(0, 0, w, h);
    noise(g, w, h, 0.1, 5000);
    g.fillStyle = 'rgba(40,35,30,0.25)'; g.beginPath(); g.ellipse(w / 2, h / 2, 60, 30, 0.4, 0, Math.PI * 2); g.fill(); // oil stain
  }, { repeat: true });
  floor.repeat.set(3, 3);
  const std = (o, night) => world(new THREE.MeshStandardMaterial(o), night);
  MATS = {
    clad: std({ map: clad, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }),
    office: std({ map: office, emissiveMap: officeLit, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.4, metalness: 0.2 }, true),
    shutter: std({ map: shutter, roughness: 0.5, metalness: 0.5 }),
    chevron: std({ map: chevron, roughness: 0.6 }),
    bollard: std({ map: bollard, roughness: 0.55 }),
    roof: std({ map: roof, roughness: 0.85 }),
    coping: std({ color: 0xb9bec4, roughness: 0.35, metalness: 0.7 }),
    dark: std({ color: 0x2a2e33, roughness: 0.6, metalness: 0.3 }),
    floor: std({ map: floor, emissive: 0xfff0d8, emissiveMap: floor, emissiveIntensity: 0.5, roughness: 0.8, side: THREE.DoubleSide }, true), // (lit by the ceiling lamps at night)
    inner: std({ color: 0xc9ccce, emissive: 0xc9bfae, emissiveIntensity: 0.3, roughness: 0.8, side: THREE.DoubleSide }, true),
    lamp: std({ color: 0xffffff, emissive: 0xfff3dc, emissiveIntensity: 1.6, roughness: 0.2 }),
    flood: std({ color: 0xffffff, emissive: 0xfff3dc, emissiveIntensity: 2.5, roughness: 0.2 }, true),
    yellowPaint: std({ color: 0xf2c200, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }),
    red: std({ color: 0xb3261e, roughness: 0.5, metalness: 0.2 }),
    blue: std({ color: 0x1f4f8f, roughness: 0.5, metalness: 0.3 }),
    rubber: std({ color: 0x141414, roughness: 0.95 }),
    white: std({ color: 0xeef0f2, roughness: 0.5, metalness: 0.1 }),
    steel: std({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.8 }),
    orange: std({ color: 0xff5a10, roughness: 0.6 }),
  };
  return MATS;
}

function signTex(id, name) {
  return canvasTex(1024, 160, (g, w, h) => {
    g.fillStyle = '#16324f'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e8701a'; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#ffffff'; g.font = `bold 92px ${FONT}`; g.textBaseline = 'middle';
    g.fillText(name ? 'TGS' : 'GSE', 40, h / 2 + 4);
    g.fillStyle = '#e8701a'; g.fillRect(250, 34, 10, h - 68);
    g.fillStyle = '#ffffff';
    let fs = 64;
    do g.font = `bold ${fs--}px ${FONT}`; while (g.measureText((name || 'PUSHBACK · GROUND SERVICES')).width > w - 290 - 150 && fs > 20);
    g.fillText((name || 'PUSHBACK · GROUND SERVICES'), 290, h / 2 - 4);
    g.font = `bold 40px ${FONT}`; g.fillStyle = '#9fb6cc'; g.textAlign = 'right'; g.fillText(id, w - 36, h - 36);
  });
}
function numTex(n) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#16324f'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.font = `bold 96px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(n), w / 2, h / 2 + 6);
  });
}

// wall: rectangle (with optional door holes) in its own plane; metres UV. Facing: 'front' = −z, 'back' = +z,
// 'left' = −x, 'right' = +x. a0/a1 = span of the shape's horizontal axis a: back a = x, front a = −x, left a = z,
// right a = −z (the face is rotated into place, so mirrored walls take negated spans).
function wall(g, mat, side, a0, a1, y0, y1, plane, holes = []) {
  const s = new THREE.Shape();
  s.moveTo(a0, y0); s.lineTo(a1, y0); s.lineTo(a1, y1); s.lineTo(a0, y1); s.closePath();
  for (const [h0, h1, hy0, hy1] of holes) {
    const p = new THREE.Path();
    p.moveTo(h0, hy0); p.lineTo(h0, hy1); p.lineTo(h1, hy1); p.lineTo(h1, hy0); p.closePath();
    s.holes.push(p);
  }
  const geo = new THREE.ShapeGeometry(s);
  // shape (a, y) → local; ShapeGeometry faces +z: rotate so the face points outward, keeping 'a' running along +x / +z
  const m = new THREE.Mesh(geo, mat);
  if (side === 'back') m.position.z = plane;
  else if (side === 'front') { m.rotation.y = Math.PI; m.position.z = plane; } // shape a = −x
  else if (side === 'right') { m.rotation.y = Math.PI / 2; m.position.x = plane; } // shape a = −z
  else { m.rotation.y = -Math.PI / 2; m.position.x = plane; } // shape a = z
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}

export function buildGseGarage(b, airportId, lights, toWorld) {
  const M = materials();
  const g = new THREE.Group();
  g.name = 'gse';
  const { w, d, h } = b, DOOR_W = b.doorW || GSE.DOOR_W, DOOR_H = b.doorH || GSE.DOOR_H, isOpen = (i) => b.open === 'all' || i === bays.open; // (real airports: every bay open, depot.js)
  const Wm = w - ANNEX_W, x0 = -w / 2, xm = x0 + Wm, z0 = -d / 2, z1 = d / 2;
  const bays = gseBays(b);
  const box = (sx, sy, sz, mat, x, y, z, parent = g) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const cyl = (r0, r1, len, mat, x, y, z, seg = 16) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, seg), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // ---- main hall shell (front wall with the bay openings; front faces −z)
  const holes = bays.xs.map((x) => [-(x + DOOR_W / 2), -(x - DOOR_W / 2), 0, DOOR_H]); // front wall shape runs along −x
  wall(g, M.clad, 'front', -xm, -x0, 0, h, z0, holes);
  wall(g, M.clad, 'back', x0, xm, 0, h, z1);
  wall(g, M.clad, 'left', z0, z1, 0, h, x0);
  wall(g, M.clad, 'right', -z1, -z0, ANNEX_H, h, xm);
  // roof slab + parapet coping, rooftop plant
  box(Wm + 0.4, 0.35, d + 0.4, M.roof, (x0 + xm) / 2, h + 0.17, 0);
  for (const [sx, sz, x, z] of [[Wm + 0.5, 0.25, (x0 + xm) / 2, z0 - 0.08], [Wm + 0.5, 0.25, (x0 + xm) / 2, z1 + 0.08], [0.25, d + 0.5, x0 - 0.08, 0], [0.25, d + 0.5, xm + 0.08, 0]]) box(sx, 0.55, sz, M.coping, x, h + 0.35, z);
  box(3.2, 1.5, 2.2, M.coping, x0 + Wm * 0.7, h + 1.1, z1 - 3);
  box(2.2, 1.0, 1.6, M.coping, x0 + Wm * 0.35, h + 0.85, z1 - 2.5);
  for (let i = 0; i < 3; i++) box(0.7, 0.08, 0.7, M.dark, x0 + Wm * 0.7 - 1 + i, h + 1.9, z1 - 3);
  cyl(0.2, 0.2, 2.2, M.steel, x0 + 2, h + 1.2, z1 - 2);

  // ---- bay doors: roller drum housing above each, chevron jambs, bay number plate; bay 1 open, the rest closed
  bays.xs.forEach((x, i) => {
    box(DOOR_W + 0.5, 0.75, 0.6, M.coping, x, DOOR_H + 0.38, z0 - 0.3);
    for (const s of [-1, 1]) box(0.22, DOOR_H, 0.22, M.chevron, x + s * (DOOR_W / 2 + 0.11), DOOR_H / 2, z0 - 0.11);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), new THREE.MeshStandardMaterial({ map: numTex(i + 1), roughness: 0.5 }));
    plate.position.set(x + DOOR_W / 2 - 0.7, DOOR_H + 0.38, z0 - 0.61); // on the roller-drum housing
    plate.rotation.y = Math.PI;
    g.add(plate);
    // floodlight on a bracket at the roof edge over each door
    box(0.08, 0.08, 0.9, M.dark, x, h + 0.05, z0 - 0.4);
    box(0.6, 0.14, 0.4, M.dark, x, h - 0.02, z0 - 0.9);
    box(0.5, 0.03, 0.32, M.flood, x, h - 0.1, z0 - 0.9);
    if (lights && toWorld) lights.add(toWorld(x, h - 0.15, z0 - 1.0), [1, 0.9, 0.75], 0.7, 3, MODE.STEADY, 0, 0);
    if (!isOpen(i)) {
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W, DOOR_H), M.shutter);
      sh.position.set(x, DOOR_H / 2, z0 + 0.12);
      sh.rotation.y = Math.PI;
      sh.receiveShadow = true;
      g.add(sh);
    }
    // painted lane in front of the bay
    for (const s of [-1, 1]) {
      const ln = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 14), M.yellowPaint);
      ln.rotation.x = -Math.PI / 2;
      ln.position.set(x + s * (DOOR_W / 2 - 0.2), 0.07, z0 - 7);
      g.add(ln);
    }
    // bollards either side of the door
    for (const s of [-1, 1]) cyl(0.12, 0.12, 1.1, M.bollard, x + s * (DOOR_W / 2 + 0.55), 0.55, z0 - 0.5, 12);
  });
  // hatched keep-clear box in front of the open (tug) bay
  {
    const xo = bays.xs[bays.open];
    const c = canvasTex(256, 256, (gg, W, H) => {
      gg.strokeStyle = '#f2c200'; gg.lineWidth = 10; gg.strokeRect(5, 5, W - 10, H - 10);
      gg.lineWidth = 7;
      for (let k = -W; k < W * 2; k += 36) { gg.beginPath(); gg.moveTo(k, H); gg.lineTo(k + H, 0); gg.stroke(); }
    });
    const hatch = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W - 0.6, 6), new THREE.MeshStandardMaterial({ map: c, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, depthWrite: false }));
    extendStandard(hatch.material, { key: 'gseT' });
    hatch.rotation.x = -Math.PI / 2;
    hatch.position.set(xo, 0.075, z0 - 3.2);
    g.add(hatch);
  }
  // main sign above the doors
  {
    const sy = DOOR_H + 0.9, sh = Math.min(1.5, h - sy - 0.15), sw = Math.min(Wm - 2, sh / 0.156);
    const st = signTex(airportId, b.name), sm = new THREE.MeshStandardMaterial({ map: st, emissive: 0xffffff, emissiveMap: st, emissiveIntensity: 0.15, roughness: 0.4 });
    extendStandard(sm, { key: 'gse' });
    const s = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 0.18), [M.dark, M.dark, M.dark, M.dark, M.dark, sm]);
    s.position.set((x0 + xm) / 2, sy + sh / 2, z0 - 0.12);
    g.add(s);
  }

  // ---- interior (seen through the open bay): floor, liner walls, ceiling light rows, workshop decor
  {
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(Wm - 0.2, d - 0.2), M.floor);
    fl.rotation.x = -Math.PI / 2;
    fl.position.set((x0 + xm) / 2, 0.04, 0);
    fl.receiveShadow = true;
    g.add(fl);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(Wm - 0.2, d - 0.2), M.inner);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set((x0 + xm) / 2, h - 0.05, 0);
    g.add(ceil);
    for (const x of bays.xs) for (let z = z0 + 3; z < z1 - 1; z += 4) box(0.3, 0.06, 2.2, M.lamp, x, h - 0.12, z);
    // partition walls between bays (so the open bay reads as its own garage)
    for (let i = 1; i < bays.xs.length; i++) {
      const xp = (bays.xs[i - 1] + bays.xs[i]) / 2;
      box(0.2, h - 0.1, d - 0.4, M.inner, xp, h / 2, 0);
    }
    if (isOpen(bays.xs.length - 1)) box(0.2, ANNEX_H + 0.2, d - 0.4, M.inner, xm, (ANNEX_H + 0.2) / 2, 0); // (towards the office)
    const xo = bays.xs[bays.open], left = xo - (bays.xs.length > 1 ? (bays.xs[1] - bays.xs[0]) / 2 : DOOR_W / 2) + 0.6;
    // workbench + red tool cabinet + shelving on the open bay's side wall
    box(0.8, 0.9, 3.2, M.steel, left + 0.4, 0.45, z1 - 5);
    box(0.85, 0.06, 3.3, M.dark, left + 0.42, 0.93, z1 - 5);
    box(0.6, 1.2, 1.0, M.red, left + 0.3, 0.6, z1 - 7.4);
    for (let k = 0; k < 4; k++) box(0.5, 0.04, 2.6, M.steel, left + 0.25, 1.4 + k * 0.6, z1 - 2.2);
    // tyre stack and oil drums at the back
    for (let k = 0; k < 4; k++) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.14, 10, 20), M.rubber);
      t.rotation.x = Math.PI / 2;
      t.position.set(xo + 2.0, 0.15 + k * 0.28, z1 - 1.2);
      t.castShadow = true;
      g.add(t);
    }
    for (const [dx, col] of [[-1.2, M.blue], [-0.5, M.blue], [-0.85, M.red]]) cyl(0.3, 0.3, 0.9, col, xo + dx, 0.45, z1 - 1.0 + (col === M.red ? -0.6 : 0));
  }

  // ---- office annex (+x end): windows, door with canopy
  {
    const xa = xm, xb = x0 + w;
    wall(g, M.office, 'front', -xb, -xa, 0, ANNEX_H, z0);
    wall(g, M.office, 'back', xa, xb, 0, ANNEX_H, z1);
    wall(g, M.office, 'right', -z1, -z0, 0, ANNEX_H, xb);
    box(ANNEX_W + 0.3, 0.3, d + 0.3, M.roof, (xa + xb) / 2, ANNEX_H + 0.15, 0);
    box(ANNEX_W + 0.4, 0.4, 0.2, M.coping, (xa + xb) / 2, ANNEX_H + 0.3, z0 - 0.1);
    box(1.1, 2.2, 0.08, M.dark, xb - 1.6, 1.1, z0 - 0.04);
    box(1.8, 0.12, 1.2, M.coping, xb - 1.6, 2.6, z0 - 0.6);
    box(0.5, 0.12, 0.25, M.flood, xb - 1.6, 2.5, z0 - 0.6);
  }

  // ---- outside: ground power unit, baggage carts, cones, fire point
  {
    const xg = x0 + w + 2.5;
    box(1.4, 1.3, 2.4, M.white, xg, 0.95, z0 + 3);
    box(1.42, 0.25, 2.42, M.blue, xg, 0.35, z0 + 3);
    for (const [sx, sz] of [[-0.6, -0.9], [0.6, -0.9], [-0.6, 0.9], [0.6, 0.9]]) {
      const t = cyl(0.22, 0.22, 0.14, M.rubber, xg + sx, 0.22, z0 + 3 + sz, 12);
      t.rotation.z = Math.PI / 2;
    }
    for (let k = 0; k < 2; k++) {
      const zc = z0 + 7 + k * 3.2;
      box(1.5, 0.12, 2.6, M.steel, xg, 0.55, zc);
      for (const s of [-1, 1]) box(0.06, 0.9, 2.6, M.steel, xg + s * 0.72, 1.0, zc);
      for (const [sx, sz] of [[-0.6, -1], [0.6, -1], [-0.6, 1], [0.6, 1]]) {
        const t = cyl(0.2, 0.2, 0.12, M.rubber, xg + sx, 0.2, zc + sz, 12);
        t.rotation.z = Math.PI / 2;
      }
    }
    for (const [cx, cz] of [[-4.5, -1.2], [-3.6, -1.6], [w / 2 - 9, -1.5]]) {
      cyl(0.04, 0.2, 0.7, M.orange, cx, 0.38, z0 + cz, 12);
      box(0.42, 0.04, 0.42, M.rubber, cx, 0.02, z0 + cz);
    }
    box(0.5, 1.2, 0.3, M.red, x0 - 0.5, 0.6, z0 + 1.5);
  }
  return g;
}
