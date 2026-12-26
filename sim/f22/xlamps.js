// Small lamps of the imported flight decks (C-17, A400M): floods, map lights and dome shine on the materials of the deck only
// (a three.js light costs time in every lit material of the scene, even switched off); Lambert, nothing beyond their range.
//   class MyPit extends xlamps(A380XPit)      lamps(shader, this.u) goes into every material of the deck
//   pit.addLamp(...).v = strength             pit.lampsTo(camera) before the first draw of the deck
import * as THREE from 'three';

const LAMPS = 8, _m = new THREE.Matrix4(), _v = new THREE.Vector3();
export const lamps = (sh, u) => {
  Object.assign(sh.uniforms, { uPL: u.uPL, uPC: u.uPC, uPD: u.uPD, uPN: u.uPN });
  sh.fragmentShader = `uniform vec4 uPL[${LAMPS}];\nuniform vec3 uPC[${LAMPS}];\nuniform vec4 uPD[${LAMPS}];\nuniform int uPN;\n` + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  for (int i = 0; i < ${LAMPS}; i++) { if (i >= uPN) break;
    vec3 lp = uPL[i].xyz + vViewPosition; float d2 = dot(lp, lp), wn = max(0.0, 1.0 - d2 * uPL[i].w); lp *= inversesqrt(d2); if (uPD[i].w > 0.0) wn *= smoothstep(uPD[i].w - 0.3, uPD[i].w + 0.15, -dot(lp, uPD[i].xyz));
    float nl = saturate((dot(geometryNormal, lp) + 0.12) / 1.12); vec3 h = normalize(lp + geometryViewDir); float sp = pow(saturate(dot(geometryNormal, h)), mix(90.0, 6.0, material.roughness)) * (1.0 - material.roughness);
    reflectedLight.directDiffuse += uPC[i] * (wn * wn * nl / (d2 + 0.02)) * (material.diffuseColor + 0.03 * sp);
  }`);
};

export const xlamps = (Base) => class extends Base {
  _parts(J) {
    super._parts(J);
    Object.assign(this.u, { uPL: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, uPC: { value: Array.from({ length: LAMPS }, () => new THREE.Color(0, 0, 0)) }, uPD: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, uPN: { value: 0 } }); this.lampList = [];
  }
  // p in the source frame, range in metres, dir + cone (cosine) for a spot; v = strength at 1 m
  addLamp(p, range, hex, dir = null, cone = 0) { const l = { p: new THREE.Vector3(...p), w: 1 / (range * range), hex: new THREE.Color(hex), d: dir && new THREE.Vector3(...dir).normalize(), cone: dir ? cone || 0.01 : 0, v: 0 }; this.lampList.push(l); return l; }
  // before the first draw of the deck: lamps that are lit, in the frame of the camera
  lampsTo(camera) {
    const u = this.u; let n = 0; _m.multiplyMatrices(camera.matrixWorldInverse, this.group.matrixWorld);
    for (const l of this.lampList) if (l.v > 1e-4 && n < LAMPS) { _v.copy(l.p).applyMatrix4(_m); u.uPL.value[n].set(_v.x, _v.y, _v.z, l.w); if (l.d) _v.copy(l.d).transformDirection(_m); u.uPD.value[n].set(_v.x, _v.y, _v.z, l.cone); u.uPC.value[n++].copy(l.hex).multiplyScalar(l.v); }
    u.uPN.value = n;
  }
};
