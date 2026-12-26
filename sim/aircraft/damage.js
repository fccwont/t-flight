// Airframe damage visuals: scuffs / scratched-to-metal / soot via a shader hook on the paint materials
// (driven by a small list of damage spheres in body coordinates), vertex dents & crumples (CPU, recomputed
// only when the damage changes), bent prop blades, crazed / broken windows.
import * as THREE from 'three';

const _p = new THREE.Vector3();

// ---------- cheap deterministic 3D value noise (CPU, 0..1) ----------
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v), w);
}

const GLSL_NOISE = /* glsl */ `
float dmgHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dmgNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dmgHash(i), dmgHash(i + vec3(1,0,0)), f.x), mix(dmgHash(i + vec3(0,1,0)), dmgHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(dmgHash(i + vec3(0,0,1)), dmgHash(i + vec3(1,0,1)), f.x), mix(dmgHash(i + vec3(0,1,1)), dmgHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

function chain(mat, key, fn) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (sh, r) { prev.call(this, sh, r); fn(sh); };
  mat.customProgramCacheKey = function () { return prevKey.call(this) + '|' + key; };
  mat.needsUpdate = true;
}

export class DamageVisuals {
  constructor(ext, M, Q, setup) {
    this.ext = ext;
    this.M = M;
    this.N = Q.low ? 6 : 12;
    this.spheres = [];
    this.U = {
      uDmgS: { value: Array.from({ length: this.N }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uDmgP: { value: Array.from({ length: this.N }, () => new THREE.Vector4()) },
      uDmgG: { value: new THREE.Vector3() }, // global grime, soot
      uCrack: { value: 0 }, uBreak: { value: 0 },
    };
    this._bakeBodyPos(ext.root);
    for (const m of [M.paintFus, M.paintAtlas, M.paintWing, M.paintPlain]) this._hookPaint(m);
    // broken glass: separate material swapped in when cracked / destroyed
    this.glassIntact = M.glass;
    this.glassBroken = M.glass.clone();
    this.glassBroken.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
    this.glassBroken.customProgramCacheKey = THREE.Material.prototype.customProgramCacheKey;
    this.glassBroken.userData = {};
    setup?.(this.glassBroken);
    this._hookGlass(this.glassBroken);
    // deformable meshes: everything painted + glass + cabin shell
    this.deform = [];
    const paint = new Set([M.paintFus, M.paintAtlas, M.paintWing, M.paintPlain, M.glass, M.interiorShell]);
    const add = (o) => {
      if (!o.isMesh || !paint.has(o.material) || !o.geometry.attributes.aBody) return;
      const g = o.geometry, b = g.attributes.aBody.array, box = new THREE.Box3();
      for (let i = 0; i < b.length; i += 4) box.expandByPoint(_p.set(b[i], b[i + 1], b[i + 2]));
      this.deform.push({ mesh: o, box, pos0: g.attributes.position.array.slice(), nor0: g.attributes.normal.array.slice(), dirty: false });
    };
    // exterior skin only: the glass / cabin shell stay put (the cockpit interior is not deformed)
    ext.root.traverse(add);
    // prop blades: original positions for bending
    const bg = ext.anim.prop.blades.geometry;
    this.blade0 = bg.attributes.position.array.slice();
    this.bladeN0 = bg.attributes.normal.array.slice();
    this.bent = false;
    this._deformDirty = false;
  }

  // aBody = body-frame position (w = 2 marks "has damage coords"); computed once in the pristine pose
  _bakeBodyPos(root) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), m = new THREE.Matrix4();
    const doMesh = (o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position || o.geometry.attributes.aBody) return;
      m.multiplyMatrices(inv, o.matrixWorld);
      const p = o.geometry.attributes.position, a = new Float32Array(p.count * 4);
      for (let i = 0; i < p.count; i++) {
        _p.fromBufferAttribute(p, i).applyMatrix4(m);
        a[i * 4] = _p.x; a[i * 4 + 1] = _p.y; a[i * 4 + 2] = _p.z; a[i * 4 + 3] = 2;
      }
      o.geometry.setAttribute('aBody', new THREE.BufferAttribute(a, 4));
    };
    root.traverse(doMesh);
    // glass / shell / bulk live in the interior group but are built in body coordinates
    for (const o of [this.ext.glass, this.ext.shell]) {
      const p = o.geometry.attributes.position, a = new Float32Array(p.count * 4);
      for (let i = 0; i < p.count; i++) { a[i * 4] = p.getX(i); a[i * 4 + 1] = p.getY(i); a[i * 4 + 2] = p.getZ(i); a[i * 4 + 3] = 2; }
      o.geometry.setAttribute('aBody', new THREE.BufferAttribute(a, 4));
    }
  }

  _hookPaint(mat) {
    const U = this.U, N = this.N;
    chain(mat, 'dmg' + N, (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aBody;\nvarying vec4 vBody;\nvarying vec3 vBodyN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = aBody;\nvBodyN = objectNormal;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec4 vBody;
varying vec3 vBodyN;
uniform vec4 uDmgS[${N}];
uniform vec4 uDmgP[${N}];
uniform vec3 uDmgG;
${GLSL_NOISE}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
float dmgScr = 0.0, dmgSoot = 0.0;
if (vBody.w > 1.5) {
  vec3 bp = vBody.xyz;
  // scrape streaks run along the body (z); on surfaces facing fore/aft they run vertically instead
  vec3 bn = normalize(vBodyN);
  vec3 sp = abs(bn.z) > 0.7 ? vec3(bp.x * 45.0, bp.y * 3.0, bp.z * 45.0) : vec3(bp.x * 45.0, bp.y * 45.0, bp.z * 3.0);
  float streak = dmgNoise(sp);
  float blot = dmgNoise(bp * 6.0);
  for (int i = 0; i < ${N}; i++) {
    vec4 S = uDmgS[i];
    if (S.w <= 0.0) continue;
    float d = distance(bp, S.xyz);
    float f = 1.0 - smoothstep(S.w * 0.3, S.w, d + (blot - 0.5) * S.w * 0.5);
    if (f <= 0.0) continue;
    vec4 Pp = uDmgP[i];
    // Pp.w > 0: scrape from below -> only surfaces facing down / sideways get scratched
    float face = mix(1.0, smoothstep(0.35, -0.45, bn.y), Pp.w);
    dmgScr += f * Pp.x * face * smoothstep(0.35, 0.7, streak * 0.75 + blot * 0.45);
    dmgSoot += f * Pp.y * (0.4 + 0.6 * blot);
  }
  float g2 = dmgNoise(bp * 2.1 + 3.0);
  dmgSoot += uDmgG.x * smoothstep(0.35, 0.85, g2) * 0.6 + uDmgG.y * (0.5 + 0.5 * g2);
  dmgScr = clamp(dmgScr, 0.0, 1.0);
  dmgSoot = clamp(dmgSoot, 0.0, 0.92);
  vec3 alu = vec3(0.47, 0.48, 0.5) * (0.75 + 0.5 * streak);
  diffuseColor.rgb = mix(diffuseColor.rgb, alu, dmgScr * 0.92);
  diffuseColor.rgb *= 1.0 - dmgSoot * (0.75 + 0.25 * blot);
}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.62, clamp(max(dmgScr * 0.8, dmgSoot * 1.2), 0.0, 1.0));')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.75, dmgScr);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - clamp(max(dmgScr, dmgSoot) * 1.5, 0.0, 1.0);\n#endif');
    });
  }

  _hookGlass(mat) {
    const U = this.U;
    chain(mat, 'crack', (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aBody;\nvarying vec4 vBody;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = aBody;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec4 vBody;
uniform float uCrack, uBreak;
${GLSL_NOISE}
// distance to the nearest Voronoi edge + cell id
vec2 dmgVor(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int l = -1; l <= 1; l++) {
    vec3 g = vec3(float(l), float(j), float(k));
    vec3 o = vec3(dmgHash(i + g), dmgHash(i + g + 17.1), dmgHash(i + g + 31.7));
    vec3 r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = dmgHash(i + g + 5.3); } else if (d < d2) d2 = d;
  }
  return vec2(sqrt(d2) - sqrt(d1), id);
}`)
        .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
{
  float wm = texture2D(alphaMap, vAlphaMapUv).g;
  vec3 bp = vBody.xyz;
  // star cracks from a few impact points (windshield halves, door windows): radial lines + broken rings
  float line = 0.0;
  for (int k = 0; k < 4; k++) {
    vec3 c = k == 0 ? vec3(0.24, 0.55, -0.93) : k == 1 ? vec3(-0.32, 0.68, -0.83) : k == 2 ? vec3(-0.55, 0.35, 0.05) : vec3(0.55, 0.42, 0.45);
    vec3 d = bp - c;
    vec2 q = k < 2 ? d.xy : d.zy;
    float r = length(q) + abs(k < 2 ? d.z : d.x) * 0.5;
    float sd = float(k) * 1.37;
    float a = atan(q.y, q.x) / 6.2831853;
    float n = 11.0;
    float jit = (dmgNoise(vec3(r * 9.0, sd, 0.5)) - 0.5) * 0.35 + (dmgNoise(vec3(r * 40.0, sd, 2.0)) - 0.5) * 0.08;
    float u = a * n + jit + sd;
    float f = fract(u), id = floor(u);
    float len = 0.18 + 0.75 * dmgHash(vec3(id, sd, 1.0));
    float wAng = 0.0022 / max(r, 0.01) * n / 6.2831853;
    float rad = (1.0 - smoothstep(wAng * 0.4, wAng, min(f, 1.0 - f))) * (1.0 - smoothstep(len * 0.6, len, r));
    float rr = r * (1.0 + 0.12 * (dmgNoise(vec3(a * 14.0, sd, 3.0)) - 0.5));
    float ring = 0.0;
    for (int j = 1; j <= 3; j++) {
      float R = float(j) * 0.07 + 0.03 * dmgHash(vec3(float(j), sd, 7.0));
      ring += (1.0 - smoothstep(0.0012, 0.003, abs(rr - R))) * step(0.42, dmgNoise(vec3(a * 9.0, float(j), sd)));
    }
    float core = 1.0 - smoothstep(0.015, 0.045, r);
    line = max(line, max(max(rad, ring * (1.0 - smoothstep(0.15, 0.3, r))), core));
  }
  // fine crazing all over (only when shattered)
  vec2 v2 = dmgVor(bp * 11.0 + 2.0);
  line = max(line, uBreak * 1.6 * (1.0 - smoothstep(0.0, 0.03, v2.x)) * step(0.55, dmgNoise(bp * 2.5)));
  line = clamp(line, 0.0, 1.0) * uCrack * step(0.5, wm);
  vec2 v1 = dmgVor(bp * 3.2);
  if (wm > 0.5 && v1.y < uBreak && v1.x > 0.015) discard;   // panes partly shattered out
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.95), line);
  diffuseColor.a = max(diffuseColor.a, line * 0.7);
}`);
    });
  }

  // ---------- damage spheres ----------
  // c: body-frame centre. opts: r, scr (scratch to metal), soot, dent (m, inward), push (Vector3 body, m), merge
  addSphere(c, { r = 0.5, scr = 0.6, soot = 0.1, dent = 0, push = null, below = 0 } = {}) {
    for (const s of this.spheres) {
      if (s.c.distanceTo(c) < Math.max(s.r, r) * 0.6) {
        s.r = Math.min(1.6, Math.max(s.r, r) * 1.05);
        s.scr = Math.min(1.4, s.scr + scr * 0.6);
        s.soot = Math.min(1, s.soot + soot * 0.6);
        if (dent > s.dent) { s.dent = Math.min(0.2, dent); this._deformDirty = true; }
        if (push) { s.push = (s.push || new THREE.Vector3()).add(push); this._deformDirty = true; }
        this._upload();
        return s;
      }
    }
    const s = { c: c.clone(), r, scr, soot, dent, push: push ? push.clone() : null, below, seed: Math.random() * 100 };
    if (this.spheres.length >= this.N) {
      // full: fold into the weakest one
      this.spheres.sort((a, b) => b.r * (b.scr + b.soot) - a.r * (a.scr + a.soot));
      this.spheres.pop();
    }
    this.spheres.push(s);
    if (dent > 0 || push) this._deformDirty = true;
    this._upload();
    return s;
  }

  _upload() {
    const S = this.U.uDmgS.value, Pv = this.U.uDmgP.value;
    for (let i = 0; i < this.N; i++) {
      const s = this.spheres[i];
      if (s) { S[i].set(s.c.x, s.c.y, s.c.z, s.r); Pv[i].set(s.scr, s.soot, s.dent, s.below); } else S[i].set(0, 0, 0, 0);
    }
  }

  setGlobal(grime, soot) { this.U.uDmgG.value.set(grime, soot, 0); }

  setGlass(crack, broken) {
    this.U.uCrack.value = crack;
    this.U.uBreak.value = broken;
    const want = crack > 0 || broken > 0 ? this.glassBroken : this.glassIntact;
    if (this.ext.glass.material !== want) {
      this.glassBroken.opacity = this.glassIntact.opacity;
      this.glassBroken.envMapIntensity = this.glassIntact.envMapIntensity;
      this.ext.glass.material = want;
    }
  }

  // vertex dents: recomputed from the sphere list (call once per frame; cheap no-op unless something changed)
  applyDeform() {
    if (!this._deformDirty) return;
    this._deformDirty = false;
    const dents = this.spheres.filter((s) => s.dent > 0 || s.push);
    for (const d of this.deform) {
      let hit = false;
      for (const s of dents) if (d.box.distanceToPoint(s.c) < s.r) { hit = true; break; }
      if (!hit && !d.dirty) continue;
      const g = d.mesh.geometry, pos = g.attributes.position, arr = pos.array, body = g.attributes.aBody.array, n0 = d.nor0, p0 = d.pos0;
      let touched = false;
      for (let i = 0, n = pos.count; i < n; i++) {
        const bx = body[i * 4], by = body[i * 4 + 1], bz = body[i * 4 + 2];
        let dx = 0, dy = 0, dz = 0;
        for (const s of dents) {
          const ex = bx - s.c.x, ey = by - s.c.y, ez = bz - s.c.z;
          const dd = ex * ex + ey * ey + ez * ez;
          if (dd >= s.r * s.r) continue;
          const t = 1 - Math.sqrt(dd) / s.r, f = t * t * (3 - 2 * t);
          const n1 = vnoise(bx * 5 + s.seed, by * 5, bz * 5), n2 = vnoise(bx * 17, by * 17 + s.seed, bz * 17);
          const k = -s.dent * f * (0.45 + 0.9 * n1) + s.dent * f * 0.5 * (n2 - 0.5);
          dx += n0[i * 3] * k; dy += n0[i * 3 + 1] * k; dz += n0[i * 3 + 2] * k;
          if (s.push) { const fp = f * (0.7 + 0.6 * n1); dx += s.push.x * fp; dy += s.push.y * fp; dz += s.push.z * fp; }
        }
        if (dx || dy || dz) touched = true;
        arr[i * 3] = p0[i * 3] + dx; arr[i * 3 + 1] = p0[i * 3 + 1] + dy; arr[i * 3 + 2] = p0[i * 3 + 2] + dz;
      }
      if (touched || d.dirty) {
        pos.needsUpdate = true;
        if (touched) g.computeVertexNormals();
        else { g.attributes.normal.array.set(n0); g.attributes.normal.needsUpdate = true; }
        g.computeBoundingSphere();
        d.dirty = touched;
      }
    }
  }

  // ---------- prop ----------
  bendProp(on, seed = 1) {
    if (on === this.bent) return;
    this.bent = on;
    const g = this.ext.anim.prop.blades.geometry, pos = g.attributes.position, a = pos.array, b0 = this.blade0;
    if (!on) {
      a.set(b0);
      g.attributes.normal.array.set(this.bladeN0);
      g.attributes.normal.needsUpdate = true;
    } else {
      // tips curl aft (toward the aircraft), each blade differently; slight forward "S" on the second
      const amt = [1.15 + 0.3 * Math.sin(seed * 7.1), 0.75 + 0.3 * Math.cos(seed * 3.3)];
      const r0 = 0.42;
      for (let i = 0; i < pos.count; i++) {
        const x = b0[i * 3], y = b0[i * 3 + 1], z = b0[i * 3 + 2];
        const r = Math.hypot(x, y);
        if (r <= r0) { a[i * 3] = x; a[i * 3 + 1] = y; a[i * 3 + 2] = z; continue; }
        const blade = y >= 0 ? 0 : 1;
        const t = (r - r0) / (0.95 - r0);
        const phi = amt[blade] * t * t * 1.25; // curl angle grows toward the tip
        const ux = x / r, uy = y / r;
        // rotate the radial/axial pair about the bend line at r0 (keeps blade length), plus a little twist
        const s = r - r0;
        const nr = r0 + s * Math.cos(phi) - z * Math.sin(phi) * 0.3;
        const nz = z * Math.cos(phi) + s * Math.sin(phi);
        const tw = 0.25 * t * t * (blade ? -1 : 1);
        a[i * 3] = ux * nr - uy * tw * 0.2;
        a[i * 3 + 1] = uy * nr + ux * tw * 0.2;
        a[i * 3 + 2] = nz;
      }
      g.computeVertexNormals();
    }
    pos.needsUpdate = true;
    g.computeBoundingSphere();
  }

  reset() {
    this.spheres.length = 0;
    this._upload();
    this.setGlobal(0, 0);
    this.setGlass(0, 0);
    this._deformDirty = true;
    this.applyDeform();
    this.bendProp(false);
  }
}
