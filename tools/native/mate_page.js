// The aircraft of other players for the native program (used by fly_page.js): two light models each, up_<id> as it flies (wheels up,
// assets/ui/fly) and dn_<id> as it stands (assets/ui/show, 0 = the ground under its wheels, moved to where the flying one is), both in the first
// of its real paints. All pictures of a model lie together in one, so that it takes a handful of draws instead of up to 175.
import * as THREE from 'three';
import { applyLivery, liveryList } from '../../sim/aircraft/liveries.js';
import { paintSkin, SKINS } from '../../sim/f22/skins.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { put, fnv, sent, canvasOf } from './kit_page.js';

let MOST = 90000, SIZE = 2048; const EDGE = 6; // triangles of a model; pixels of the common picture; border around every picture in it
const near = (v, list) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

let HALF = false; // the pictures of other paints are kept at half the size
async function store(c, cut) {
  if (HALF && Math.max(c.width, c.height) > 512) { const q = canvasOf(c.width / 2, c.height / 2), g = q.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, q.width, q.height); c = q; }
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, name = `p_${fnv(2166136261 ^ c.width, new Uint8Array(d.buffer)).toString(16).padStart(8, '0')}.${cut ? 'png' : 'jpg'}`;
  if (!sent.has(name)) { sent.add(name); await put(name, await new Promise((r) => c.toBlob(r, cut ? 'image/png' : 'image/jpeg', HALF ? 0.84 : 0.9))); } return name;
}
// only the points that these triangles need
export function compact(g, ix) {
  const o = new THREE.BufferGeometry(), to = new Map(), I = new Uint32Array(ix.length); for (let i = 0; i < ix.length; i++) { let n = to.get(ix[i]); if (n === undefined) { n = to.size; to.set(ix[i], n); } I[i] = n; }
  for (const k of ['position', 'normal', 'uv', 'color']) { const a = g.attributes[k]; if (!a) continue; const z = a.itemSize, f = new Float32Array(to.size * z); for (const [from, n] of to) for (let c = 0; c < z; c++) f[n * z + c] = a.getComponent(from, c); o.setAttribute(k, new THREE.BufferAttribute(f, z)); }
  o.setIndex(new THREE.BufferAttribute(I, 1)); return o;
}
export const indices = (g) => (g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i));
function lighter(parts) {
  const all = parts.reduce((n, p) => n + indices(p.g).length / 3, 0); if (all < MOST * 1.15) return parts;
  return parts.map((p) => { const ix = indices(p.g), P = p.g.attributes.position, v = new Float32Array(P.count * 3); if (ix.length < 900) return p; for (let i = 0; i < P.count; i++) for (let k = 0; k < 3; k++) v[i * 3 + k] = P.getComponent(i, k); const [to] = MeshoptSimplifier.simplify(ix, v, 3, Math.ceil((ix.length / 3) * (MOST / all)) * 3, 0.003, []); return { ...p, g: compact(p.g, to) }; });
}
// How much a see-through picture hides where it is used, and its colour there.
const seen = new Map();
function cover(g, t) {
  const im = t.image; if (!seen.has(t.source.uuid)) { const c = canvasOf(128, 128), q = c.getContext('2d', { willReadFrequently: true }); q.drawImage(im, 0, 0, 128, 128); seen.set(t.source.uuid, q.getImageData(0, 0, 128, 128).data); }
  const d = seen.get(t.source.uuid), U = g.attributes.uv, ix = indices(g), s = [0, 0, 0, 0]; let n = 0;
  for (let i = 0; i + 2 < ix.length; i += 3) { const u = (U.getX(ix[i]) + U.getX(ix[i + 1]) + U.getX(ix[i + 2])) / 3, v = (U.getY(ix[i]) + U.getY(ix[i + 1]) + U.getY(ix[i + 2])) / 3, k = (Math.floor((v - Math.floor(v)) * 127.9) * 128 + Math.floor((u - Math.floor(u)) * 127.9)) * 4; for (let c = 0; c < 4; c++) s[c] += d[k + c] / 255; n++; }
  return s.map((x) => x / Math.max(1, n));
}
// All pictures of a model in one or two: those with holes apart (png). A picture that is laid many times over a part stays alone.
async function together(parts) {
  const sheets = new Map(), out = [], white = { w: 16, h: 16, cut: false, parts: [] };
  for (const p of parts) {
    const m = p.m, t = m.map, look = new THREE.MeshStandardMaterial({ color: m.color, side: m.side, vertexColors: m.vertexColors, transparent: m.transparent, opacity: m.opacity, roughness: near(m.roughness, [0.3, 0.5, 0.7, 0.9]), metalness: m.metalness > 0.5 ? 0.35 : 0 }), q = { ...p, m: look };
    if (m.transparent && t && m.opacity >= 0.6) { const [r, g, b, a] = cover(p.g, t); if (a < 0.55) { if (a < 0.03) continue; look.color = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace).multiply(m.color); look.opacity = a; out.push(q); continue; } }
    if (m.transparent && m.opacity < 0.95 && !(t && m.opacity >= 0.6)) { out.push(q); continue; }
    look.transparent = false; look.opacity = 1; if (!t) { white.parts.push(q); continue; }
    const U = p.g.attributes.uv; if (!U) { white.parts.push(q); continue; }
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < U.count; i++) { const x = U.getX(i), y = U.getY(i); a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); }
    const su = Math.floor(a + 0.02), sv = Math.floor(b + 0.02), cut = m.alphaTest > 0 || m.transparent, key = `${t.source.uuid} ${cut} ${t.flipY}`; q.shift = [su, sv];
    if (!sheets.has(key)) sheets.set(key, { t, cut, w: t.image.width, h: t.image.height, parts: [], wide: false }); const s = sheets.get(key); s.parts.push(q); if (c - su > 1.02 || d - sv > 1.02) s.wide = true;
  }
  const drawn = (s, w, h) => { const c = canvasOf(w, h), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; if (s.t.flipY) { g.translate(0, h); g.scale(1, -1); } g.drawImage(s.t.image, 0, 0, w, h); return c; };
  for (const s of sheets.values()) if (s.wide) { const k = Math.min(1, 512 / Math.max(s.w, s.h)), c = drawn(s, Math.max(4, Math.round(s.w * k)), Math.max(4, Math.round(s.h * k))), map = new THREE.Texture(c); map.wrapS = THREE.RepeatWrapping; map.userData.file = await store(c, s.cut); for (const q of s.parts) { q.m.map = map; out.push(q); } }
  for (const cut of [false, true]) {
    const l = [...sheets.values()].filter((s) => !s.wide && s.cut === cut), big = Math.min(1024, ...(l.length > 1 ? [1024] : [2048])); if (!cut && white.parts.length && l.length) l.push(white); if (!l.length) continue;
    // rows of pictures, the highest first; everything a little smaller until it fits
    let k = 1, size = 256, fits = false; const lay = () => { let x = 0, y = 0, row = 0; for (const s of l) { const f = s === white ? 1 : Math.min(1, (l.length === 1 ? 2048 : big) / Math.max(s.w, s.h)) * k; s.W = Math.max(4, Math.round(s.w * f)); s.H = Math.max(4, Math.round(s.h * f)); } l.sort((a, b) => b.H - a.H || b.W - a.W); for (const s of l) { const w = s.W + EDGE * 2, h = s.H + EDGE * 2; if (w > size) return false; if (x + w > size) { x = 0; y += row; row = 0; } if (y + h > size) return false; s.x = x + EDGE; s.y = y + EDGE; x += w; row = Math.max(row, h); } return true; };
    while (!(fits = lay()) && size < SIZE) size *= 2; while (!fits && k > 0.1) { k *= 0.94; fits = lay(); }
    const c = canvasOf(size, size), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; if (!cut) { g.fillStyle = '#808080'; g.fillRect(0, 0, size, size); }
    for (const s of l) { if (s === white) { g.fillStyle = '#fff'; g.fillRect(s.x - EDGE, s.y - EDGE, s.W + EDGE * 2, s.H + EDGE * 2); continue; } const im = drawn(s, s.W, s.H); if (!cut) { g.fillStyle = '#fff'; g.fillRect(s.x - EDGE, s.y - EDGE, s.W + EDGE * 2, s.H + EDGE * 2); } g.drawImage(im, 0, 0, s.W, s.H, s.x - EDGE, s.y - EDGE, s.W + EDGE * 2, s.H + EDGE * 2); g.clearRect(s.x, s.y, s.W, s.H); if (!cut) g.fillRect(s.x, s.y, s.W, s.H); g.drawImage(im, s.x, s.y); }
    const map = new THREE.Texture(c); map.userData.file = await store(c, cut);
    for (const s of l) for (const q of s.parts) { const U = q.g.attributes.uv, n = q.g.attributes.position.count, f = new Float32Array(n * 2), o = q.g.clone(); for (let i = 0; i < n; i++) { const u = s === white ? 0.5 : Math.min(1, Math.max(0, U.getX(i) - q.shift[0])), v = s === white ? 0.5 : Math.min(1, Math.max(0, U.getY(i) - q.shift[1])); f[i * 2] = (s.x + u * s.W) / size; f[i * 2 + 1] = (s.y + v * s.H) / size; } o.setAttribute('uv', new THREE.BufferAttribute(f, 2)); q.g = o; q.m.map = map; out.push(q); }
    if (l.includes(white)) white.parts = [];
  }
  return [...out, ...white.parts];
}
// The paint of the An-225 is worked out by its shader: photographed without light from the left, the right, above and below, every kind of part apart.
async function painted(s) {
  const { paintShowroom } = await import('../../sim/aircraft/an225/An225Aircraft.js'), r = new THREE.WebGLRenderer({ preserveDrawingBuffer: true, antialias: true }), out = [], scene = new THREE.Scene(); paintShowroom(s, r); r.setClearColor(0xcccccc, 1); r.setPixelRatio(1);
  const list = []; s.traverse((o) => { if (o.isMesh) list.push(o); });
  for (const o of list) {
    const k = /^paintan225-(\d)/.exec(o.material.name)?.[1]; if (!k) { out.push({ g: o.geometry, M: o.matrixWorld.clone(), m: o.material }); continue; }
    const m = o.material, was = m.onBeforeCompile; m.onBeforeCompile = (sh, q) => { was(sh, q); sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'gl_FragColor = vec4( diffuseColor.rgb, 1.0 );').replace('#include <tonemapping_fragment>', ''); }; m.customProgramCacheKey = () => 'flat225-' + k; m.side = THREE.DoubleSide;
    const g = compact(o.geometry, indices(o.geometry)).applyMatrix4(o.matrixWorld), /* (the file has small whole numbers: they would not hold the metres) */ P = g.attributes.position, x = new THREE.Mesh(o.geometry, m); x.matrixAutoUpdate = false; x.matrix.copy(o.matrixWorld); scene.clear(); scene.add(x); scene.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromBufferAttribute(P), z = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()), wide = k === '0' ? 2048 : 512, views = [[-1, 0], [1, 0], [0, 1], [0, -1]], ix = indices(g), group = [[], [], [], []], v = [0, 1, 2].map(() => new THREE.Vector3()), n = new THREE.Vector3(), e = new THREE.Vector3();
    for (let i = 0; i < ix.length; i += 3) { v.forEach((q, j) => q.fromBufferAttribute(P, ix[i + j])); n.copy(v[1]).sub(v[0]).cross(e.copy(v[2]).sub(v[0])); group[Math.abs(n.y) > Math.abs(n.x) ? (n.y > 0 ? 2 : 3) : Math.abs(n.x) < 1e-9 ? (v[0].x < 0 ? 0 : 1) : n.x < 0 ? 0 : 1].push(ix[i], ix[i + 1], ix[i + 2]); }
    for (let q = 0; q < 4; q++) {
      if (!group[q].length) continue; const [sx, sy] = views[q], side = sx !== 0, W = side ? wide : Math.round(wide / 2), a = side ? z.z : z.x, h = side ? z.y : z.z, H = Math.max(16, Math.round((W * h) / a));
      const cam = new THREE.OrthographicCamera(-a / 2, a / 2, h / 2, -h / 2, 0.01, 500); cam.up.set(0, side ? 1 : 0, side ? 0 : -1); cam.position.set(c.x + sx * 200, c.y + sy * 200, c.z); cam.lookAt(c); r.setSize(W, H, false); r.render(scene, cam);
      const im = canvasOf(W, H); im.getContext('2d').drawImage(r.domElement, 0, 0); const o2 = compact(g, Uint32Array.from(group[q])), Q = o2.attributes.position, f = new Float32Array(Q.count * 2);
      for (let i = 0; i < Q.count; i++) { const u = side ? ((Q.getZ(i) - c.z) * -sx) / a + 0.5 : ((Q.getX(i) - c.x) * sy) / a + 0.5, w = side ? 0.5 - (Q.getY(i) - c.y) / h : 0.5 + (Q.getZ(i) - c.z) / h; f[i * 2] = Math.min(1, Math.max(0, u)); f[i * 2 + 1] = Math.min(1, Math.max(0, w)); }
      o2.setAttribute('uv', new THREE.BufferAttribute(f, 2)); const t = new THREE.Texture(im); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; out.push({ g: o2, M: new THREE.Matrix4(), m: new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, metalness: 0 }) });
    }
  }
  r.dispose(); r.forceContextLoss(); return out;
}
// The scene of a glb in the first of its real paints, as parts.
export async function dressed(id, s, meshes, air, paint = 'default') {
  if (id === 'an225') return painted(s);
  if (liveryList(id).length) await applyLivery(s, id, paint); if (SKINS[id]) { paintSkin(s, id, paint, air); await s.userData.skinReady; }
  return meshes(s).map((o) => ({ g: o.geometry, M: o.matrixWorld.clone(), m: o.material }));
}
// "b737:pgt" = the same in this paint, lighter: for the traffic (up_b737_pgt, dn_b737_pgt)
export async function mate(what, { load, meshes, write }) {
  const [id, paint] = what.split(':'), more = paint ? `_${paint}` : ''; MOST = paint ? 26000 : 90000; SIZE = paint ? 1024 : 2048;
  await MeshoptSimplifier.ready; const l = [], up = await load(`assets/ui/fly/${id}.glb`), b = new THREE.Box3().setFromObject(up), mid = (b.min.z + b.max.z) / 2;
  for (const air of [true, false]) {
    const s = air ? up : await load(`assets/ui/show/${id}.glb`), M = new THREE.Matrix4().makeTranslation(0, 0, air ? 0 : mid), box = new THREE.Box3().setFromObject(s).applyMatrix4(M);
    const parts = lighter((await dressed(id, s, meshes, air, paint)).map((p) => ({ ...p, M: M.clone().multiply(p.M) }))); l.push(await write((air ? 'up_' : 'dn_') + id + more, await together(parts), { box: [...box.min.toArray(), ...box.max.toArray()] }));
  }
  return l.join('\n');
}
// The other paints of an aircraft for these models: only the common pictures, in the order of the model's list (write in fly_page.js); the way they
// are packed depends on nothing but their sizes, so the points of the model fit all of them. First the default at full size, to compare.
export async function coats(id, paints, { load, meshes }) {
  await MeshoptSimplifier.ready; MOST = 90000; SIZE = 2048; const out = [];
  for (const air of [true, false]) {
    const s = await load(`assets/ui/${air ? 'fly' : 'show'}/${id}.glb`), name = (air ? 'up_' : 'dn_') + id;
    for (const paint of ['', ...paints]) {
      HALF = paint !== ''; const files = []; for (const { m } of await together(await dressed(id, s, meshes, air, paint || 'default'))) { const f = m.map?.userData.file; if (f && !(m.transparent && m.opacity < 0.95 && !(m.map && m.opacity >= 0.6)) && !files.includes(f)) files.push(f); }
      out.push([name, paint, files]);
    }
  }
  HALF = false; return JSON.stringify(out);
}
