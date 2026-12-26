// Cessna 172SP cabin look (same approach as b737/b737Look.js and jet/lj35Look.js), for the glTF interior
// (modelCockpit.js, profile 'c172' only — the Learjet re-uses that model's panel and keeps its own look).
//  - recolour(): the Sketchfab atlas ships orange-brown leather door / side panels and a mottled rust-grey floor + a
//    baked highlight on the glareshield. Real 172SPs: grey-beige plastic / vinyl trim, cream-grey frames, charcoal
//    carpet, black crinkle glareshield. Done once on a canvas copy of the base-colour map (no shader cost).
//  - bindEnv(): three.js ignores per-material envMapIntensity when the env comes from scene.environment (every
//    material got scene.environmentIntensity → grey wash on the black panel, seats as shiny as the knobs). Binds the
//    env per material so the authored strengths apply, scaled for an enclosed cabin.
import * as THREE from 'three';

// floor strip + glareshield in the Interior_Body_MAT atlas (fractions of the 1024² texture, flipY = false)
const STRIP = { x0: 210 / 1024, x1: 1015 / 1024, y0: 508 / 1024, y1: 594 / 1024 };

export function recolourInterior(mat) {
  const t = mat?.map, img = t?.image;
  if (!img || !img.width) return false;
  const W = img.width, H = img.height;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, W, H), d = id.data;
  const sx0 = Math.floor(STRIP.x0 * W), sx1 = Math.ceil(STRIP.x1 * W), sy0 = Math.floor(STRIP.y0 * H), sy1 = Math.ceil(STRIP.y1 * H);
  for (let y = 0; y < H; y++) {
    const inY = y >= sy0 && y < sy1;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255;
      const l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
      const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), sat = mx > 0 ? (mx - mn) / mx : 0;
      if (inY && x >= sx0 && x < sx1) {
        // charcoal carpet / black crinkle glareshield: flatten the baked mottling and highlight, keep a little grain
        const k = 0.12 + (l - 0.3) * 0.2;
        r = k * 0.98; gg = k; b = k * 1.04;
      } else if (sat > 0.18 && r > b) {
        // orange-brown leather → grey-beige vinyl (keeps the panel seams / shading from the luminance)
        const w = Math.min(1, (sat - 0.18) / 0.25);
        const nl = Math.min(0.62, l * 1.25 + 0.06);
        const tr = nl * 1.02, tg = nl * 1.0, tb = nl * 0.93;
        r += (tr - r) * w * 0.85; gg += (tg - gg) * w * 0.85; b += (tb - b) * w * 0.85;
      } else if (l > 0.6 && sat < 0.18) {
        // white plastic trim → cream-grey (was paper white and clipped in sunlight)
        r = r * 0.86 + 0.02; gg = gg * 0.85 + 0.02; b = b * 0.82 + 0.02;
      }
      d[i] = r * 255; d[i + 1] = gg * 255; d[i + 2] = b * 255;
    }
  }
  g.putImageData(id, 0, 0);
  const nt = new THREE.CanvasTexture(cv);
  for (const k of ['flipY', 'wrapS', 'wrapT', 'colorSpace', 'anisotropy', 'magFilter', 'minFilter', 'channel']) nt[k] = t[k];
  nt.offset.copy(t.offset); nt.repeat.copy(t.repeat); nt.rotation = t.rotation; nt.center.copy(t.center);
  nt.needsUpdate = true;
  mat.map = nt;
  mat.needsUpdate = true;
  t.dispose();
  return true;
}

// per-material env strength bound to scene.environment; anchor: a mesh drawn whenever the cabin is
export function bindEnv(roots, anchor, scale = 0.8) {
  const list = [], seen = new Set();
  for (const r of roots) r?.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m || seen.has(m) || m.envMapIntensity === undefined || m.envMap) continue;
      seen.add(m);
      list.push([m, m.envMapIntensity]);
    }
  });
  let tex = null, kk = -1;
  const prev = anchor.onBeforeRender;
  anchor.onBeforeRender = function (r, scene, ...rest) {
    prev?.call(this, r, scene, ...rest);
    const env = scene.environment, k = scene.environmentIntensity * scale;
    if (env === tex && k === kk) return;
    const swap = env !== tex;
    tex = env; kk = k;
    for (const [m, base] of list) {
      m.envMap = env; m.envMapIntensity = base * k;
      if (swap) m.needsUpdate = true;
    }
  };
  return list.length;
}
