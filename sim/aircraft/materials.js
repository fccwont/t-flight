// Material set for the aircraft. Every lit material is passed through world.setupMaterial().
import * as THREE from 'three';

export function canvasTex(cv, renderer, { srgb = true, repeat = false, mips = true } = {}) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() || 1);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (!mips) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  return t;
}

export function makeMaterials(Q, setup, tex) {
  const hi = Q.level !== 'low';
  const all = [];
  const reg = (m) => { setup(m); all.push(m); return m; };
  const paint = (o) => reg(hi
    ? new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.07, ...o })
    : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0, ...o }));
  const std = (o) => reg(new THREE.MeshStandardMaterial(o));
  const M = {
    all,
    paintFus: paint({ map: tex.fusExt, alphaTest: 0.5 }),
    paintAtlas: paint({ map: tex.atlas }),
    paintWing: paint({ map: tex.wing }),
    paintPlain: paint({ color: 0xefefec }),
    glass: reg(new THREE.MeshPhysicalMaterial({
      color: 0x9fb4b6, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.2, alphaMap: tex.glassMask, alphaTest: 0.02,
      side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6, specularIntensity: 1,
    })),
    chrome: std({ color: 0xdadde2, metalness: 1, roughness: 0.12 }),
    steel: std({ color: 0x8c9096, metalness: 0.85, roughness: 0.35 }),
    rubber: std({ color: 0x1a1a1b, roughness: 0.85, metalness: 0 }),
    black: std({ color: 0x0c0c0d, roughness: 0.6, metalness: 0 }),
    darkGrey: std({ color: 0x3a3c40, roughness: 0.7, metalness: 0.1 }),
    prop: std({ vertexColors: true, metalness: 0.55, roughness: 0.38, transparent: true }),
    propDisc: std({ color: 0x777777, alphaMap: tex.propDisc, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6 }),
    lensRed: std({ color: 0x550000, emissive: 0xff1a10, emissiveIntensity: 0.2, roughness: 0.1, transparent: true, opacity: 0.95 }),
    lensGreen: std({ color: 0x003300, emissive: 0x10ff40, emissiveIntensity: 0.2, roughness: 0.1, transparent: true, opacity: 0.95 }),
    lensClear: std({ color: 0xaaaaaa, emissive: 0xfff4e0, emissiveIntensity: 0.0, roughness: 0.05, metalness: 0.2 }),
    interiorShell: std({ map: tex.fusInt, alphaTest: 0.5, roughness: 0.92, metalness: 0, envMapIntensity: 0.45 }),
    cabinTrim: std({ color: 0x55534f, roughness: 0.9, envMapIntensity: 0.4 }),
  };
  M.paintAtlasFair = M.paintPlain;
  return M;
}
