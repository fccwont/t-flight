// Texture loading: terrain texture arrays (diffuse + normal), single textures, procedural canvases.
import * as THREE from 'three';

const BASE = new URL('../../assets/', import.meta.url).href;
export const TERRAIN_LAYERS = ['grass', 'grass_aerial', 'forest', 'rock', 'sand', 'snow', 'dirt'];

// HTMLImageElement loading (keeps headless virtual time waiting on the network), then a synchronous
// resize through a canvas.
async function loadBitmap(url, size) {
  const img = new Image();
  img.decoding = 'sync';
  img.src = url;
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('load failed ' + url)); });
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, size, size);
  return c;
}

function bitmapToData(bmp, size, flipY = true) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (flipY) { ctx.translate(0, size); ctx.scale(1, -1); }
  ctx.drawImage(bmp, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

// Builds DataArrayTextures for terrain layers. Returns { diff, norm, avg: [THREE.Color linear] }
export async function loadTerrainArrays(size, withNormals, progress) {
  const n = TERRAIN_LAYERS.length;
  const diff = new Uint8Array(size * size * 4 * n);
  const norm = withNormals ? new Uint8Array(size * size * 4 * n) : null;
  const avg = [];
  let done = 0;
  const total = n * (withNormals ? 2 : 1);
  await Promise.all(TERRAIN_LAYERS.map(async (name, i) => {
    const bmp = await loadBitmap(`${BASE}textures/${name}_diff.jpg`, size);
    const d = bitmapToData(bmp, size);
    diff.set(d, i * size * size * 4);
    let r = 0, g = 0, b = 0;
    const step = 4 * 7;
    let cnt = 0;
    for (let k = 0; k < d.length; k += step) { r += srgbToLin(d[k] / 255); g += srgbToLin(d[k + 1] / 255); b += srgbToLin(d[k + 2] / 255); cnt++; }
    avg[i] = new THREE.Color(r / cnt, g / cnt, b / cnt);
    progress && progress(++done / total);
    if (withNormals) {
      const nb = await loadBitmap(`${BASE}textures/${name}_nor.jpg`, size);
      norm.set(bitmapToData(nb, size), i * size * size * 4);
      progress && progress(++done / total);
    }
  }));
  const mk = (data, srgb) => {
    const t = new THREE.DataArrayTexture(data, size, size, n);
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { diff: mk(diff, true), norm: norm ? mk(norm, false) : null, avg };
}

export async function loadTexture(name, size, srgb, repeat = true) {
  const bmp = await loadBitmap(`${BASE}textures/${name}.jpg`, size);
  const t = new THREE.Texture(bmp);
  t.flipY = true;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

export function dataTexture(data, w, h, opts = {}) {
  const t = new THREE.DataTexture(data, w, h, opts.format || THREE.RGBAFormat, opts.type || THREE.UnsignedByteType);
  t.wrapS = t.wrapT = opts.wrap || THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = opts.mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = !!opts.mip;
  if (opts.srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export function canvasTexture(cv, opts = {}) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = opts.anisotropy || 8;
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
