// C-17A flight deck of the Delta Simulations C-17 for MSFS (github.com/Delta-Simulations/MSFS-C-17, 3D assets
// CC BY-NC 4.0): assets/models/c17x_pit.bin + c17x_tex.bin, packed by tools/gltf/pack_c17x.mjs. Container, part matrices and
// lamp table are those of the A380X deck (A380XPit); this class only builds the materials:
//   PLAIN / PLAINT   every untextured colour of the source, one small palette texture (PLAINT: clear covers)
//   LETTER           white panel lettering, coverage texture (BC4)     PLACARD   coloured placards and lamp captions
//   GAUGE            faces and drums of the mechanical instruments     GLASS     panes: reflection only
// Source frame: metres, x left, y up, z forward; the group turns it 180 deg about y (x right, z aft).
import * as THREE from 'three';
import { A380XPit, a380xSupported, fill, coated } from '../aircraft/a380/a380xPit.js';
import { lamps, xlamps } from './xlamps.js';

export const c17xSupported = a380xSupported;
export const C17X = { base: new URL('../../assets/models/', import.meta.url).href, eye: [0.532, 1.888, 17.8] };

const tex1 = (data, w, srgb) => { const t = new THREE.DataTexture(data, w, 1, THREE.RGBAFormat); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.repeat.set(1 / w, 1); t.needsUpdate = true; return t; };
const enc = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

export class C17XPit extends xlamps(A380XPit) {
  constructor(o) { super({ eye: [0, 1.888, 17.8], ...o, file: 'c17x' }); }

  _materials(J) {
    const tx = (n) => (n && this.tex.get(n)) || null, W1 = tex1(new Uint8Array([255, 255, 255, 255]), 1), n = J.pal.length;
    // palette: colour + opacity, roughness + metalness, own light (luminous paint)
    const C = new Uint8Array(n * 4), R = new Uint8Array(n * 4), E = new Uint8Array(n * 4);
    J.pal.forEach(([r, g, b, a, ro, me, gl], i) => {
      C.set([enc(r), enc(g), enc(b), Math.round(a * 255)], i * 4);
      R.set([255, Math.round(255 * Math.max(0.16, ro)), Math.round(255 * Math.min(0.85, me)), 255], i * 4);
      E.set(gl ? [235, 235, 220, 255] : [0, 0, 0, 255], i * 4);
    });
    const pal = tex1(C, n, true), rgh = tex1(R, n), glo = tex1(E, n, true);
    const std = (name, o) => { const m = new THREE.MeshStandardMaterial({ envMapIntensity: 0.6, ...o }); m.name = 'c17x:' + name; m.userData.src = name; m.userData.noWorld = true; m.onBeforeCompile = (sh) => { fill(sh, this.u); m.userData.chunk?.(sh); lamps(sh, this.u); }; m.customProgramCacheKey = () => 'c17x' + (m.userData.key || ''); return (this.mats[name] = m); };
    const decal = (m, order = 1) => { m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; m.userData.order = order; return m; };
    std('PLAIN', { map: pal, roughnessMap: rgh, metalnessMap: rgh, roughness: 1, metalness: 1, emissiveMap: glo, emissive: 0xffffff, emissiveIntensity: 0 }).userData.floor = 0.03; // (what black plastic and paint reflect: the source has 0.5 %)
    { const m = std('PLAINT', { map: pal, roughnessMap: rgh, roughness: 1, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 0.9 }); m.userData.order = 2; m.userData.floor = 0.03; }
    { const m = decal(std('LETTER', { color: 0xd9dbd6, alphaMap: tx('LETTER'), roughness: 0.6, metalness: 0, emissive: 0xfff3dc, emissiveIntensity: 0 }));
      m.userData.key = 'L'; m.userData.chunk = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>', 'diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).r;'); }; }
    decal(std('PLACARD', { map: tx('COLOUR'), roughness: 0.55, metalness: 0, emissiveMap: tx('COLOUR'), emissive: 0xffffff, emissiveIntensity: 0 }), 1.1);
    std('GAUGE', { map: tx('COLOUR'), roughness: 0.6, metalness: 0, emissiveMap: tx('COLOUR'), emissive: 0xfff3dc, emissiveIntensity: 0 });
    { const m = coated(new THREE.MeshStandardMaterial({ color: 0, roughness: 0.07, metalness: 0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, envMapIntensity: 0.35 })); m.name = 'c17x:GLASS'; { const f = m.onBeforeCompile; m.onBeforeCompile = (sh) => { f(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.indirectSpecular *= 0.22;'); }; m.customProgramCacheKey = () => 'c17xG'; } /* (they mirror the dim cabin, not the open sky) */ m.userData.order = 3; m.userData.role = 'glass'; m.userData.noWorld = true; this.mats.GLASS = m; }
    for (const d of J.mats) {
      const bolts = /^Bolts Decal/.test(d.n), em = tx(d.em), orm = tx(d.orm), m = std(d.n, { map: tx(d.map) || W1, side: d.ds ? THREE.DoubleSide : THREE.FrontSide });
      m.roughnessMap = m.metalnessMap = m.aoMap = orm || W1;
      if (orm) m.roughness = m.metalness = 1; else { m.roughness = d.rm?.[0] ?? 0.7; m.metalness = Math.min(0.4, d.rm?.[1] ?? 0); }
      if (tx(d.nrm)) { m.normalMap = tx(d.nrm); m.normalScale.set(1, -1); } // (Direct3D normal maps)
      if (d.col) m.color.setRGB(d.col[0], d.col[1], d.col[2]);
      if (d.alpha === 'BLEND' || bolts) decal(m, 0.5);
      if (/seats/i.test(d.n)) { // the covers are violet in the source, the sheepskins of the real aircraft are blue
        m.userData.key = 'S'; m.userData.chunk = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  { vec3 c = diffuseColor.rgb; diffuseColor.rgb = mix(c, c * vec3(0.5, 1.5, 1.3), smoothstep(0.1, 0.3, (c.b - c.g) / max(c.b, 1e-3)) * smoothstep(0.8, 1.0, c.r / max(c.g, 1e-3))); }'); };
      }
      if (em) { m.emissiveMap = em; m.emissive.setRGB(1, 1, 1); m.emissiveIntensity = 0; }
    }
  }

  // variants with part matrices / single lamps: the material's own shader change on top, the captions of dark lamps hardly
  // show (third channel of the lamp table), and the small lamps of the deck
  _moving(def, mv, leg) {
    const m = super._moving(def, mv, leg); if (m.userData.wrapped) return m;
    const f = m.onBeforeCompile, k = m.customProgramCacheKey, c = def.userData.chunk; m.userData.wrapped = true;
    m.onBeforeCompile = (sh) => {
      f(sh); c?.(sh); lamps(sh, this.u); if (!leg) return;
      sh.vertexShader = 'varying float vOff;\n' + sh.vertexShader.replace('vLeg = lv.r;', 'vLeg = lv.r; vOff = lv.b;');
      sh.fragmentShader = 'varying float vOff;\n' + sh.fragmentShader.replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\n  diffuseColor.rgb *= 1.0 - 0.86 * vOff * (1.0 - min(1.0, vLeg));');
    };
    m.customProgramCacheKey = () => k() + 'c17' + (def.userData.key || ''); return m;
  }

  _parts(J) {
    super._parts(J); J.legends.forEach((l, i) => { if (l.k === 'p') this.ld[i * 4 + 2] = 1; });
  }
}
