// Material pass shared by the six military cockpits (called once from main.js, before the static meshes are merged):
//  - paint never darker than real paint: the authored blacks were ~0.6 % reflective, which hid every seam, screw and
//    bevel; real matt black is 3-5 %
//  - sky occlusion: the tub gets less skylight the deeper it lies below the canopy sill and the less it faces up
//    (contact-like depth without a baked map or SSAO)
//  - handling wear: rounded edges rub through to primer / bare metal in patches, a little dust on what faces up
// dressPit(cockpit, eye, opts): eye = pilot's eye in the cockpit group's frame ([0,0,0] when the group sits at the eye)
//   opts: floor (min albedo), sill / deep (m below the eye: full sky / darkest), low (darkest factor), wear 0..1, env (scale of the env light)
import * as THREE from 'three';

const PARS = /* glsl */ `
uniform mat4 uPdM; uniform vec4 uPdA; uniform vec4 uPdB; // A: albedo floor, sill, deep, darkest; B: wear, dust, -, -
float pdH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float pdN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pdH(i), pdH(i + vec3(1,0,0)), f.x), mix(pdH(i + vec3(0,1,0)), pdH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pdH(i + vec3(0,0,1)), pdH(i + vec3(1,0,1)), f.x), mix(pdH(i + vec3(0,1,1)), pdH(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
// sheet-metal skin for the plain painted surfaces (materials without a map): panel joints on an irregular grid, quarter-turn
// fasteners along them, fine crackle paint; the grid lies in the plane the surface faces most
const SKIN = /* glsl */ `
vec4 pdSkin(vec3 p, vec3 n) { // xy: height gradient (tangent plane), z: albedo factor, w: 1 = metal showing
  vec3 a = abs(n); vec2 q = a.x > a.y && a.x > a.z ? p.zy : a.y > a.z ? p.xz : p.xy;
  float px = max(length(fwidth(q)), 1e-5);
  vec2 S = vec2(uPdB.z, uPdB.z * 0.62), c = q / S; float row = floor(c.y); c.x += pdH(vec3(row, 3.1, 7.7)) * 0.8;
  vec2 id = floor(c), f = (fract(c) - 0.5) * S, h = S * 0.5; // metres from the plate centre
  vec2 e = h - abs(f), sg = sign(f);
  float w = 0.0011, aa = clamp(w * 1.6 / px, 0.0, 1.0);
  vec2 g = vec2(1.0) - smoothstep(vec2(w), vec2(w + max(px, 0.0009)), e);
  float jt = max(g.x, g.y) * aa;
  vec2 lip = sg * (vec2(1.0) - smoothstep(vec2(w), vec2(w * 3.2), e)) * aa * 0.55;
  // fasteners 11 mm inside the joints, about every 6 cm
  vec2 np = max(floor(S / 0.062), 1.0), sp = S / np, k = (floor((f + h) / sp) + 0.5) * sp - h;
  vec2 d1 = vec2(f.x - k.x, e.y - 0.011), d2 = vec2(e.x - 0.011, f.y - k.y), d = dot(d1, d1) < dot(d2, d2) ? d1 : d2;
  float R = 0.0034, l = length(d), ra = clamp(R * 1.4 / px, 0.0, 1.0), hd = (1.0 - smoothstep(R - px, R + px, l)) * ra;
  float ang = pdH(vec3(id, floor(f.x * 31.0))) * 6.28, sl = abs(dot(d, vec2(cos(ang), sin(ang)))); float slot = hd * (1.0 - smoothstep(0.0004, 0.0004 + px, sl));
  float ring = (1.0 - smoothstep(0.0, max(px, 0.0008), abs(l - R))) * ra;
  float tone = 0.97 + 0.06 * pdH(vec3(id, 1.7)), grime = pdN(vec3(q * 9.0, 2.0)) * 0.6 + pdN(vec3(q * 31.0, 5.0)) * 0.4;
  float scr = smoothstep(0.84, 0.92, pdN(vec3(q.x * 26.0, q.y * 210.0, id.x + 4.0))) * smoothstep(0.52, 0.72, pdN(vec3(q * 7.0, 9.0))) * clamp(0.004 / px, 0.0, 1.0);
  return vec4(lip + d / R * (ring - slot) * 0.35, tone * (0.88 + 0.24 * grime) * (1.0 - 0.72 * jt) * (1.0 - 0.45 * max(ring, slot)) , max(hd * 0.16, scr * 0.16));
}
`;
const SURF = /* glsl */ `
vec3 pdP = (uPdM * vec4(-vViewPosition, 1.0)).xyz, pdG = normalize(mat3(uPdM) * normal);
{
  float mt = 1.0 - metalnessFactor;
  diffuseColor.rgb = mix(diffuseColor.rgb, uPdA.x + diffuseColor.rgb * (1.0 - uPdA.x), mt);
  #ifndef FLAT_SHADED
  float cv = length(fwidth(normalize(vNormal))) / max(length(fwidth(vViewPosition)), 1e-5); // 1 / edge radius
  float ew = smoothstep(130.0, 520.0, cv) * smoothstep(0.42, 0.75, pdN(pdP * 70.0) * 0.6 + pdN(pdP * 23.0) * 0.4) * uPdB.x * mt;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.23, 0.23, 0.22), ew * 0.55); roughnessFactor = mix(roughnessFactor, 0.42, ew * 0.6);
  #endif
  #ifdef PIT_SKIN
  vec3 gN = normalize(mat3(uPdM) * normalize(vNormal)); vec4 sk = pdSkin(pdP, gN);
  diffuseColor.rgb = mix(diffuseColor.rgb * sk.z, vec3(0.2), sk.w * uPdB.x); roughnessFactor = clamp(roughnessFactor + 0.1 - sk.w * 0.5, 0.05, 1.0);
  { vec3 a = abs(gN), t = a.x > a.y && a.x > a.z ? vec3(0.0, sk.y, sk.x) : a.y > a.z ? vec3(sk.x, 0.0, sk.y) : vec3(sk.xy, 0.0);
    normal = normalize(normal + transpose(mat3(uPdM)) * t * 0.7); pdG = normalize(mat3(uPdM) * normal); }
  #endif
  float ds = smoothstep(0.55, 0.95, pdG.y) * (0.35 + 0.65 * pdN(pdP * 11.0)) * uPdB.y * mt;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.17), ds * 0.1); roughnessFactor = min(1.0, roughnessFactor + ds * 0.12);
}
`;
const OCC = /* glsl */ `
{
  float d = smoothstep(uPdA.z, uPdA.y, pdP.y), o = mix(uPdA.w, 1.0, d * d) * (0.62 + 0.38 * clamp(pdG.y * 0.5 + 0.5, 0.0, 1.0) * 1.0);
  reflectedLight.indirectDiffuse *= o; reflectedLight.indirectSpecular *= o * o;
}
`;

export function dressPit(cockpit, eye = [0, 0, 0], o = {}) {
  const uni = { uPdM: { value: new THREE.Matrix4() }, uPdA: { value: new THREE.Vector4(o.floor ?? 0.026, o.sill ?? -0.12, o.deep ?? -1.05, o.low ?? 0.3) }, uPdB: { value: new THREE.Vector4(o.wear ?? 1, o.dust ?? 1, o.plate ?? 0.21, 0) } };
  // which materials get plates: opts.skin = regexp on material / mesh names (never small parts: joints would cross buttons)
  const want = (m, mt) => !!o.skin && (o.skin.test(mt.name) || o.skin.test(m.name));
  const skins = [], seen = new Set(), T = new THREE.Matrix4().makeTranslation(-eye[0], -eye[1], -eye[2]), g = cockpit.group;
  const roots = [g, ...(o.also || [])];
  for (const r of roots) r.traverse((m) => {
    if (!m.isMesh) return;
    for (const mt of [].concat(m.material)) {
      if (!mt?.isMeshStandardMaterial || seen.has(mt) || mt.transparent || mt.blending !== THREE.NormalBlending) continue;
      seen.add(mt);
      const prev = mt.onBeforeCompile, skin = want(m, mt), k0 = mt.customProgramCacheKey.call(mt) + (skin ? '|dressS' : '|dress');
      if (skin) skins.push(mt.name || m.name || '?');
      mt.onBeforeCompile = function (sh, rn) {
        prev?.call(this, sh, rn);
        Object.assign(sh.uniforms, uni);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + (skin ? '#define PIT_SKIN\n' : '') + PARS + (skin ? SKIN : ''))
          .replace('#include <lights_physical_fragment>', SURF + '\n#include <lights_physical_fragment>')
          .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + OCC);
      };
      mt.customProgramCacheKey = () => k0;
      mt.needsUpdate = true;
    }
  });
  if (cockpit._envMats) for (const e of cockpit._envMats) if (seen.has(e[0])) e[1] = Math.min(1, e[1] * (o.env ?? 2));
  // view space -> cockpit frame, once per frame
  cockpit.dress = { uni, skins, update: (cam) => { uni.uPdM.value.copy(g.matrixWorld).invert().multiply(cam.matrixWorld).premultiply(T); } };
  return seen.size;
}
