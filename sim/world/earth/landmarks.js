// Landmark models of the earth world (docs/EARTH_WORLD.md "Landmarks"): scenery/earth/landmarks/catalog.json lists
// position, heading, footprint and sources of every model; <id>.near.lm.gz / <id>.far.lm.gz are baked offline by
// tools/earth/landmarks/bake.mjs. Each landmark replaces the OSM buildings / points inside its footprint (cleared()),
// may level the terrain under it (flattenTile), streams its far mesh within ~22 km and its near mesh close up, is one
// draw call per LOD, and has its own static shadow map (rendered only when the sun has moved) + baked sky occlusion.
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';
import { LightSet, MODE } from '../lights.js';

const FAR_R = 22000;

const VPARS = /* glsl */ `
attribute vec3 aCol; attribute vec4 aT;
varying vec3 vCol; varying vec4 vT; varying vec2 vU; varying vec3 vLP; varying vec3 vLN;
uniform float uTimeL;
`;
const FPARS = /* glsl */ `
uniform sampler2D uNoise; uniform highp sampler2D uLmSM; uniform mat4 uLmM; uniform float uLmOn; uniform float uLmTexel; uniform vec3 uFlood;
varying vec3 vCol; varying vec4 vT; varying vec2 vU; varying vec3 vLP; varying vec3 vLN;
float lmShadow() {
  if (uLmOn < 0.5) return 1.0;
  vec3 q = (uLmM * vec4(vLP + normalize(vLN) * 0.22, 1.0)).xyz;
  if (q.x <= 0.001 || q.y <= 0.001 || q.x >= 0.999 || q.y >= 0.999) return 1.0;
  float n = 1.0 / uLmTexel; vec2 p = q.xy * n - 0.5; ivec2 i = ivec2(floor(p)); vec2 f = fract(p);
  float z = q.z - 0.0012;
  vec4 d = vec4(texelFetch(uLmSM, i, 0).r, texelFetch(uLmSM, i + ivec2(1, 0), 0).r, texelFetch(uLmSM, i + ivec2(0, 1), 0).r, texelFetch(uLmSM, i + ivec2(1, 1), 0).r);
  vec4 s = step(vec4(z), d);
  return mix(mix(s.x, s.y, f.x), mix(s.z, s.w, f.x), f.y);
}
// anti-aliased periodic line: 1 on the line of width w around integer multiples of p, average tone when sub-pixel
float lline(float x, float p, float w) { float q = x / p, fw = max(fwidth(q) * 1.2, 1e-5), h = 0.5 * w / p; float d = abs(fract(q + 0.5) - 0.5); return mix(clamp((h - d) / fw + 0.5, 0.0, 1.0), min(1.0, 2.0 * h), smoothstep(0.35, 0.9, fw)); }
float lband(float x, float c, float hw) { float a = max(fwidth(x), 1e-4); return clamp((hw - abs(x - c)) / a + 0.5, 0.0, 1.0) * min(1.0, 2.0 * hw / a + 0.3); }
float circ(vec2 p, float r, float hw) { return lband(length(p), r, hw); }
float pitchLines(vec2 p) { // x across (±34), y along (±52.5)
  vec2 a = abs(p); float w = 0.06, m = 0.0;
  float inX = step(a.x, 34.06), inY = step(a.y, 52.56);
  m = max(m, lband(a.x, 34.0, w) * inY); m = max(m, lband(a.y, 52.5, w) * inX); m = max(m, lband(p.y, 0.0, w) * inX);
  m = max(m, circ(p, 9.15, w)); m = max(m, 1.0 - smoothstep(0.1, 0.2, length(p)));
  m = max(m, lband(a.x, 20.16, w) * step(36.0, a.y) * inY); m = max(m, lband(a.y, 36.0, w) * step(a.x, 20.16));
  m = max(m, lband(a.x, 9.16, w) * step(47.0, a.y) * inY); m = max(m, lband(a.y, 47.0, w) * step(a.x, 9.16));
  vec2 pp = vec2(p.x, a.y - 41.5); m = max(m, 1.0 - smoothstep(0.1, 0.2, length(pp))); m = max(m, circ(pp, 9.15, w) * step(a.y, 36.0));
  m = max(m, circ(a - vec2(34.0, 52.5), 1.0, w) * inX * inY);
  return m;
}
`;
const COLOR = /* glsl */ `
  vec3 lB = vCol; float lR = 0.85, lMe = 0.0, lGls = 0.0; vec3 lE = vec3(0.0);
  int lm = int(vT.x + 0.5); float lA = vT.z / 255.0;
  float lFl = vT.y / 255.0;
  vec2 nq = abs(vLN.y) > 0.75 ? vLP.xz : vec2(vLN.x * vLN.z > 0.02 ? vLP.x - vLP.z : vLP.x + vLP.z, vLP.y); // wall / floor plane
  vec3 nz = texture(uNoise, nq / 23.0).rgb, nz2 = texture(uNoise, nq / 3.1).rgb;
  vec3 vdir = normalize(vWPos - cameraPosition); vec3 wn = normalize(vWNrm) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 rdir = reflect(vdir, wn); float fres = 0.04 + 0.96 * pow(1.0 - clamp(-dot(vdir, wn), 0.0, 1.0), 5.0);
  vec3 skyR = skyColor(normalize(vec3(rdir.x, max(rdir.y, 0.03), rdir.z)));
  if (lm == 1) { // ashlar
    float bh = lA > 0.0 ? lA * 2.0 : 0.45; float row = floor(vU.y / bh); float u = vU.x + mod(row, 2.0) * bh;
    float j = max(lline(vU.y, bh, 0.02), lline(u, bh * 2.0, 0.02));
    float nr = 1.0 - smoothstep(0.3, 1.2, fwidth(vU.y) / bh);
    lB *= (0.84 + 0.32 * nz.r) * (0.93 + 0.14 * nz2.g) * (1.0 + (hash12(vec2(floor(u / (bh * 2.0)), row)) - 0.5) * 0.24 * nr) * (1.0 - 0.38 * j);
  } else if (lm == 2) { // lead sheets
    float sw = lA > 0.0 ? lA * 4.0 : 0.7;
    lB *= (0.8 + 0.4 * nz.g) * (0.94 + 0.12 * nz2.r) * (1.0 - 0.28 * lline(vU.x, sw, 0.05)) * (1.0 - 0.14 * lline(vU.y, 2.2, 0.03)); lR = 0.55; lMe = 0.25;
  } else if (lm == 3 || lm == 11) { // glazing: curtain wall with mullions / single panes
    float px = lm == 3 ? (lA > 0.0 ? lA * 8.0 : 1.6) : 1e4, py = lm == 3 ? (lA > 0.0 ? lA * 8.0 : 1.6) * 1.25 : 1e4;
    float mu = lm == 3 ? max(lline(vU.x, px, 0.07), lline(vU.y, py, 0.07)) : 0.0;
    vec2 c = floor(vU / vec2(lm == 3 ? px : 2.5, lm == 3 ? py : 3.0));
    float h = hash12(c + 3.7);
    lB = mix(vCol * (0.75 + 0.5 * h), vec3(0.45, 0.47, 0.48), mu); lR = mix(0.12, 0.45, mu); lGls = 1.0 - mu;
    lE = glassSky(vWPos, rdir, c) * (0.16 + 0.84 * fres) * (1.0 - mu) + mix(vec3(1.0, 0.74, 0.44), vec3(0.95, 0.95, 1.0), step(0.7, fract(h * 7.0))) * (1.0 - mu) * uNight * lFl * (0.25 + 0.75 * step(0.45, h));
    lFl = 0.0;
  } else if (lm == 4 || lm == 17) { // tensioned PTFE membrane (outside / translucent inside)
    lB *= (0.94 + 0.1 * nz.r) * (1.0 - 0.10 * lline(vU.x, 2.4, 0.09)); lR = 0.42;
    if (lm == 17) { float thr = max(dot(uSunDir, vec3(0.0, 1.0, 0.0)), 0.0); lE = lB * (uSunColor * thr * 0.34 + skyColor(vec3(0.0, 1.0, 0.0)) * 0.4); }
    else { lE = lB * uSunColor * max(-dot(uSunDir, wn), 0.0) * 0.12; lB += skyR * fres * 0.08; }
  } else if (lm == 5) { // PVC mesh facade: finer weave, darker, slightly see-through look
    lB *= (0.92 + 0.14 * nz.r) * (1.0 - 0.10 * lline(vU.y, 2.6, 0.05)); lR = 0.5; lB *= 0.86 + 0.14 * lline(vU.x + vU.y, 0.12, 0.05);
    lE = lB * uSunColor * max(-dot(uSunDir, wn), 0.0) * 0.10 + skyR * fres * 0.10;
  } else if (lm == 6) { // football pitch
    float st = step(0.5, fract(vU.y / 10.5 + 0.25)), st2 = step(0.5, fract(vU.x / 8.5));
    vec2 ap = abs(vU); float fw = max(fwidth(vU.x), fwidth(vU.y));
    lB *= mix(1.0, 0.84 + 0.26 * abs(st - st2 * 0.35), 1.0 - smoothstep(4.0, 9.0, fw)) * (0.9 + 0.2 * nz2.r);
    lB = mix(lB, vec3(0.72), pitchLines(vU) * 0.9); lR = 0.95;
  } else if (lm == 7) { // seat rows: tip-up shells 0.5 m wide; uv.y 0..1 over the strip, green / white terrace mosaic
    float s = vU.x / 0.5, id = floor(s), f = abs(fract(s) - 0.5); float fw = fwidth(s);
    float nr = 1.0 - smoothstep(0.25, 0.8, fw);
    if (nr > 0.05 && f > 0.455 && lA < 0.5) discard;
    if (nr > 0.05 && lA < 0.5 && vU.y > 0.8 && length(vec2(max(f - 0.33, 0.0), (vU.y - 0.8) * 0.6)) > 0.125) discard;
    vec2 g = vLP.xz + vec2(0.0, vLP.y * 1.3);
    vec2 cq = mix(g, floor(g / 0.55) * 0.55, nr);
    float w1 = sin((cq.x * 0.62 + cq.y * 0.78) / 5.2 + 2.1 * sin((cq.x - cq.y) / 21.0)) + 0.8 * sin(cq.y / 8.3 - cq.x / 11.0);
    float grn = vCol.r > 0.05 ? smoothstep(-0.05, 0.05, w1 - 0.12) : 0.0;
    lB = mix(vCol, vec3(0.012, 0.135, 0.075), grn) * (lA < 0.5 ? 1.0 : 0.8) * (0.9 + 0.2 * hash12(vec2(id, floor(vLP.y * 2.4))) * nr + 0.1 * (1.0 - nr));
    lB *= 1.0 - 0.35 * nr * smoothstep(0.38, 0.47, f); lR = 0.45;
  } else if (lm == 8) { lB *= (0.82 + 0.32 * nz.r) * (0.94 + 0.12 * nz2.b) * (1.0 - 0.10 * lline(vU.y, 2.4, 0.03)) * (1.0 - 0.08 * lline(vU.x, 2.4, 0.03)); // cast concrete, panel joints
  } else if (lm == 9) { float ps = lA > 0.0 ? lA * 8.0 : 0.6; float nr = 1.0 - smoothstep(0.3, 1.0, fwidth(vU.x) / ps);
    lB *= (0.84 + 0.3 * nz.r) * (1.0 + (hash12(floor(vU / ps)) - 0.5) * 0.18 * nr) * (1.0 - 0.3 * max(lline(vU.x, ps, 0.02), lline(vU.y, ps, 0.02))) * (1.0 - 0.10 * lline(vU.x, 9.0, 0.6)) * (1.0 - 0.10 * lline(vU.y, 9.0, 0.6));
  } else if (lm == 10) { lB *= (0.82 + 0.36 * nz.r) * (0.88 + 0.24 * nz2.r); // asphalt; aux: parking bays 2.5 m
    if (lA > 0.1) { float md = abs(fract(vU.y / 16.0) - 0.5) * 16.0; float bay = step(2.9, md); lB = mix(lB, vec3(0.5), max(lline(vU.x, 2.5, 0.12) * bay, lband(md, 7.95, 0.07)) * 0.8); }
  } else if (lm == 12) { float vz = lline(vU.y, 0.36, 0.07), vx = lline(vU.x, 0.24, 0.1); lB *= (0.75 + 0.5 * nz.g) * (0.85 + 0.3 * nz2.r) * (1.0 - 0.3 * vz) * (1.0 - 0.18 * vx);
  } else if (lm == 13) { lE = vCol * lA * 2.6 * uNight; lB = vec3(0.75); lR = 0.3; lFl = 0.0; }
  else if (lm == 14) { lB *= 0.92 + 0.16 * nz.r; lR = 0.42; lMe = 0.15; }
  else if (lm == 15) { // old lime plaster: blotches, rain streaks, thin brick bands telling through
    float str = texture(uNoise, vec2(vU.x / 5.0, vU.y / 60.0)).g; lB *= (0.74 + 0.5 * nz.r) * (0.86 + 0.28 * str) * (0.95 + 0.1 * nz2.g); lR = 0.95; }
  else if (lm == 16) { float ps = lA > 0.0 ? lA * 4.0 : 0.6; float row = floor(vU.y / ps); float nr = 1.0 - smoothstep(0.3, 1.0, fwidth(vU.y) / ps);
    lB *= (0.9 + 0.18 * nz.r) * (0.95 + 0.1 * nz2.r) * (1.0 + (hash12(vec2(floor((vU.x + mod(row, 2.0) * ps) / (ps * 2.0)), row)) - 0.5) * 0.13 * nr) * (1.0 - 0.2 * max(lline(vU.y, ps, 0.012), lline(vU.x + mod(row, 2.0) * ps, ps * 2.0, 0.012))); lR = 0.6; }
  else if (lm == 18) { lB *= (0.7 + 0.6 * nz.r) * (0.75 + 0.5 * nz2.r); lR = 1.0; }
  else if (lm == 19) { lB *= (0.55 + 0.9 * nz.r) * (0.7 + 0.6 * nz2.g); lR = 0.95; lB *= mix(0.45, 1.0, smoothstep(0.2, 1.2, vLP.y)); }
  else if (lm == 20) { float row = floor(vU.y / 0.1); lB *= (0.8 + 0.4 * nz.r) * (1.0 - 0.25 * max(lline(vU.y, 0.1, 0.02), lline(vU.x + mod(row, 2.0) * 0.14, 0.28, 0.02))); }
  else if (lm == 21) { // Turkish flag, uv = (0..1.5, 0..1) of the hoist width (official construction)
    vec2 f = vU; float w = max(fwidth(f.x), 1e-4);
    float a = smoothstep(w, -w, length(f - vec2(0.5, 0.5)) - 0.25), b = smoothstep(w, -w, length(f - vec2(0.5625, 0.5)) - 0.2);
    vec2 sp = f - vec2(0.8208, 0.5); float an = atan(sp.y, -sp.x); float k = 1.2566371; float r = length(sp); float aa = abs(mod(an + 0.5 * k, k) - 0.5 * k);
    float sd = r * cos(aa) + r * sin(aa) * 3.0777 - 0.125; float star = smoothstep(w, -w, sd * 0.31);
    lB = mix(vec3(0.60, 0.006, 0.012), vec3(0.85), clamp(a * (1.0 - b) + star, 0.0, 1.0)); lR = 0.8; lE = lB * uSunColor * 0.05; }
  else if (lm == 22) { // rubble masonry: uneven courses of random stones, wide mortar
    vec2 rp = vU / vec2(0.62, 0.3); rp += (texture(uNoise, vU / 7.0).rg - 0.5) * vec2(2.4, 1.6); float rr = floor(rp.y); rp.x += hash12(vec2(rr, 3.1)) * 7.0; float ri = floor(rp.x), rk = hash12(vec2(ri, rr));
    vec2 rf = abs(fract(rp) - 0.5); float near = 1.0 - smoothstep(0.3, 1.1, fwidth(rp.y)); float mo = smoothstep(0.36, 0.47, max(rf.x, rf.y + (rk - 0.5) * 0.08));
    lB *= mix(vec3(1.0), mix(vec3(0.72, 0.70, 0.70), vec3(1.28, 1.2, 1.06), rk), near) * mix(1.0, 0.72, mo * near) * (0.78 + 0.44 * nz.r) * (0.85 + 0.3 * nz2.g); lR = 0.95; }
  else if (lm == 23) { // terminal glazing: tinted curtain wall with a real room behind it (floor, lit ceiling, columns, back wall)
    float fh = max(lA * 16.0, 2.0); vec3 N3 = normalize(vLN) * (gl_FrontFacing ? 1.0 : -1.0); vec2 T2 = normalize(vec2(N3.z, -N3.x) + 1e-5);
    vec3 dt = vec3(dot(vdir.xz, T2), vdir.y, max(-dot(vdir, N3), 0.05)); float fy = mod(vU.y, fh), id = floor(vU.y / fh);
    float ty = (dt.y > 0.0 ? fh - 0.5 - fy : fy) / max(abs(dt.y), 1e-3), tz = 13.0 / dt.z, tc = 2.6 / dt.z; ty = max(ty, 0.0);
    vec3 room; float t = min(ty, tz); vec2 hp = vec2(vU.x + dt.x * t, dt.z * t);
    float lod = 1.0 - smoothstep(0.25, 1.1, fwidth(vU.x));
    if (ty < tz) { if (dt.y > 0.0) { float ls = lline(hp.y, 3.2, 0.5) * step(0.25, fract(hp.x / 4.0)); room = vec3(0.30, 0.29, 0.27) + vec3(1.0, 0.94, 0.82) * ls * 1.3; } else room = vec3(0.24, 0.22, 0.20) * (0.85 + 0.3 * lline(hp.x, 1.2, 0.05)); }
    else { float bw = floor(hp.x / 5.0), yb = fy + dt.y * t, hb = hash12(vec2(bw, id)); room = vec3(0.34, 0.32, 0.29); if (yb < fh * 0.62 && hb > 0.35) room = mix(vec3(0.10, 0.12, 0.16), vec3(0.55, 0.36, 0.20), fract(hb * 7.3)) * (0.7 + 0.6 * step(fh * 0.5, yb)); }
    float cx = abs(fract((vU.x + dt.x * tc) / 9.0) - 0.5) * 9.0; if (tc < t && cx < 0.38) room = vec3(0.42, 0.41, 0.39) * (1.0 - cx);
    room *= exp(-0.045 * t); room = mix(vec3(0.26, 0.25, 0.23), room, lod);
    float mv = lline(vU.x, 1.5, 0.07), mh = lline(vU.y, fh * 0.5, 0.07), sp = lband(fy, fh - 0.22, 0.26), mu = max(max(mv, mh), sp);
    vec3 day = uSunColor * max(uSunDir.y, 0.0) * 0.05 + skyColor(vec3(0.0, 1.0, 0.0)) * 0.10;
    vec3 warm = mix(vec3(1.0, 0.80, 0.55), vec3(1.0, 0.95, 0.86), hash12(vec2(id, floor(vU.x / 27.0)))); float pane = hash12(floor(vec2(vU.x / 1.5, vU.y / fh * 2.0)) + 1.7);
    vec3 refl = glassSky(vWPos, rdir, floor(vec2(vU.x / 1.5, vU.y / fh * 2.0)));
    lE = (room * (day + warm * uNight * 0.62) * (0.45 + 0.9 * vCol) + refl * (0.14 + fres * 0.86) * (0.95 + 0.1 * pane * lod)) * (1.0 - mu);
    lB = mix(vCol * 0.10, vec3(0.50, 0.52, 0.53), mu); lR = mix(0.1, 0.45, mu); lGls = 1.0 - mu; lFl *= mu * 0.4; }
  else if (lm == 24) { float pw = lA > 0.0 ? lA * 8.0 : 1.5, nr = 1.0 - smoothstep(0.3, 1.0, fwidth(vU.x) / pw); // aluminium composite panels: shadow gaps, slightly uneven tone
    float j = max(lline(vU.x, pw, 0.025), lline(vU.y, pw * 0.75, 0.025)); lB *= (0.95 + 0.1 * nz.r) * (1.0 + (hash12(floor(vU / vec2(pw, pw * 0.75))) - 0.5) * 0.07 * nr) * (1.0 - 0.42 * j) * (1.0 - 0.10 * smoothstep(0.55, 0.9, texture(uNoise, vec2(vU.x / 4.0, vU.y / 50.0)).g)); lR = 0.42; lMe = 0.08; }
  else if (lm == 25) { // standing-seam sheet: seams, sheet joints, run-off streaks, slightly different bays
    float s = lline(vU.x, 0.6, 0.05); lB *= (0.88 + 0.2 * nz.r) * (0.95 + 0.1 * texture(uNoise, vec2(vU.x / 3.0, vU.y / 70.0)).g) * (1.0 - 0.22 * s) * (1.0 - 0.07 * lline(vU.y, 12.0, 0.08)) * (0.965 + 0.07 * hash12(vec2(floor(vU.x / 9.0), floor(vU.y / 12.0)))); lR = 0.48; lMe = 0.2; }
  else if (lm == 26) { float dx = abs(fract(vU.x / 5.0) - 0.5) * 5.0; float door = step(dx, 1.9) * step(vU.y, 4.0); // baggage hall / service doors
    lB = mix(vCol * (0.93 + 0.1 * nz.r), vCol * 0.45 * (1.0 - 0.35 * lline(vU.y, 0.28, 0.05)), door) * (1.0 - 0.5 * lband(dx, 1.95, 0.07) * step(vU.y, 4.1)); lR = 0.6; }
  else { lB *= 0.92 + 0.16 * nz.r; }
  // daylight through translucent roofs onto the stands (flood 0.7..0.85 = bowl)
  if (lFl > 0.69 && lFl < 0.86 && uLmOn > -0.5) lE += lB * (uSunColor * max(uSunDir.y, 0.0) * 0.16 + skyColor(vec3(0.0, 1.0, 0.0)) * 0.2);
  float lAO = 0.22 + 0.78 * vT.w / 255.0;
  lE += lB * uFlood * lFl * uNight * (0.35 + 0.65 * lAO);
  diffuseColor = vec4(lB, 1.0);
`;

function lmMaterial(noise, side) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side });
  const uniforms = { uLmSM: { value: null }, uLmM: { value: new THREE.Matrix4() }, uLmOn: { value: 0 }, uLmTexel: { value: 1 / 1536 }, uFlood: { value: new THREE.Vector3(0.5, 0.42, 0.3) } };
  extendStandard(m, {
    uniforms, vertexPars: VPARS, vertexMain: 'vCol = aCol * aCol; vT = aT; vU = uv; vLP = position; vLN = normal;', fragPars: FPARS, color: COLOR,
    rough: 'roughnessFactor = lR; ', emissive: 'totalEmissiveRadiance += lE;', key: 'earth-lm' + side,
    onShader: (sh) => {
      sh.fragmentShader = sh.fragmentShader
        .replace('wCloudShadow = cloudShadow(vWPos);', 'wCloudShadow = cloudShadow(vWPos) * lmShadow();')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = lMe;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = 1.0 - lGls;') // (what glass mirrors is in lE)
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= lAO; reflectedLight.indirectSpecular *= lAO;');
    },
  });
  m.defines = { ...(m.defines || {}), USE_UV: '' };
  m.userData.uniforms = uniforms;
  return m;
}

const shadowMat = () => new THREE.ShaderMaterial({
  uniforms: { uM: { value: new THREE.Matrix4() } }, side: THREE.DoubleSide,
  vertexShader: `uniform mat4 uM; varying float vD; void main() { vec3 q = (uM * vec4(position, 1.0)).xyz; vD = q.z;
    #ifdef USE_REVERSED_DEPTH_BUFFER
      gl_Position = vec4(q.xy * 2.0 - 1.0, 1.0 - q.z, 1.0);
    #else
      gl_Position = vec4(q.xyz * 2.0 - 1.0, 1.0);
    #endif
  }`,
  fragmentShader: 'varying float vD; void main() { gl_FragColor = vec4(vD, 0.0, 0.0, 1.0); }',
});

async function fetchBin(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const b = new Uint8Array(await r.arrayBuffer());
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b.buffer;
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
// tools/earth/landmarks/kit.mjs pack()
function parseLm(buf) {
  const dv = new DataView(buf); let p = 8; const out = [];
  if (dv.getUint32(0, true) !== 0x314b4d4c) throw new Error('landmark file: bad magic');
  for (let l = dv.getUint32(4, true); l > 0; l--) {
    const n = dv.getUint32(p, true), ni = dv.getUint32(p + 4, true); p += 8;
    const f = new Float32Array(buf, p, 6); p += 24;
    const take = (T, k) => { const a = new T(buf, p, k); p += Math.ceil(a.byteLength / 4) * 4; return a; };
    const q = take(Uint16Array, n * 3), uvq = take(Int16Array, n * 2), b8 = take(Uint8Array, n * 10), iq = take(Int32Array, ni);
    const P = new Float32Array(n * 3), N = new Int8Array(n * 4), UV = new Float32Array(n * 2), C = new Uint8Array(n * 4), T = new Uint8Array(n * 4), I = new Uint32Array(ni);
    for (let k = 0; k < 3; k++) { let a = 0; for (let i = 0; i < n; i++) { a = (a + q[k * n + i]) & 0xffff; P[i * 3 + k] = f[k] + a * f[3 + k]; } }
    for (let k = 0; k < 2; k++) { let a = 0; for (let i = 0; i < n; i++) { a = (a + uvq[k * n + i]) << 16 >> 16; UV[i * 2 + k] = a / 50; } }
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { N[i * 4 + k] = Math.max(-127, b8[k * n + i] - 128); C[i * 4 + k] = b8[(3 + k) * n + i]; }
      for (let k = 0; k < 4; k++) T[i * 4 + k] = b8[(6 + k) * n + i];
    }
    let a = 0; for (let i = 0; i < ni; i++) { a += iq[i]; I[i] = a; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    g.setAttribute('aCol', new THREE.BufferAttribute(C, 4, true));
    g.setAttribute('aT', new THREE.BufferAttribute(T, 4, false));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    out.push(g);
  }
  return out;
}

export class Landmarks {
  constructor(world, base) {
    this.world = world; this.base = base + 'landmarks/';
    this.items = [];
    this.group = new THREE.Group(); this.group.name = 'earth-landmarks';
    this.tick = 0;
  }
  // airport terminals + control towers (tools/earth/landmarks/apt); aptgen.js leaves out the OSM / gateway buildings they replace
  static async loadAirports(world, base) {
    const L = new Landmarks(world, base); L.base = base + 'airports/models/'; L.group.name = 'earth-airport-models'; L.apt = new Map();
    if (/[?&]noaptmodels/.test(location.search)) return L;
    try {
      const r = await fetch(L.base + 'catalog.json', { cache: 'no-cache' });
      if (r.ok) for (const d of (await r.json()).airports) {
        L._add({ ...d, near: 1700 + d.R, shadow: 'csm', clear: [[d.lat, d.lon]] });
        const it = L.items[L.items.length - 1], xz = (p) => world.geo.toXZ(p[0], p[1]); it.R = d.R;
        L.apt.set(d.id, { it, T: d.T.map((t) => ({ ...t, ring: t.r.map(xz), sign: t.sign && { ...t.sign, xz: xz(t.sign.p) } })), tw: d.tw.map((t) => ({ ...t, xz: xz(t.p), ring: t.r && t.r.map(xz) })) });
      }
    } catch (e) { console.warn('airport models', e); }
    return L;
  }
  static async load(world, base) {
    const L = new Landmarks(world, base);
    if (/[?&]nolandmarks/.test(location.search)) return L;
    try {
      const r = await fetch(L.base + 'catalog.json', { cache: 'no-cache' });
      if (r.ok) for (const d of (await r.json()).landmarks) L._add(d);
    } catch (e) { console.warn('landmarks', e); }
    return L;
  }
  _add(d) {
    const g = this.world.geo, [x, z] = g.toXZ(d.lat, d.lon);
    const ring = d.clear.map(([la, lo]) => g.toXZ(la, lo));
    const R = Math.max(...ring.map((p) => Math.hypot(p[0] - x, p[1] - z)));
    const pad = d.pad ? d.pad.map(([la, lo]) => g.toXZ(la, lo)) : null; // smaller tree-free area
    this.items.push({ d, x, z, ring, pad, R, y: null, near: null, far: null, state: {} });
  }
  // inside a landmark footprint: no OSM buildings, points of interest or trees there
  cleared(x, z, trees = false) {
    for (const t of this.items) {
      const dx = x - t.x, dz = z - t.z; if (dx * dx + dz * dz > t.R * t.R) continue;
      let c = false; const r = trees && t.pad || t.ring;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
      if (c) return true;
    }
    return false;
  }
  // building box (centre, size, axis angle) that stands mostly on an airport terminal / tower model
  inApt(x, z, w, d, ang) {
    if (!this.apt) return false;
    const pip = (r, px, pz) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > pz) !== (r[j][1] > pz) && px < (r[j][0] - r[i][0]) * (pz - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
    for (const A of this.apt.values()) {
      const dx = x - A.it.x, dz = z - A.it.z, R = A.it.R + 60; if (dx * dx + dz * dz > R * R) continue;
      const c = Math.cos(ang), s = Math.sin(ang), P = [[x, z]]; for (const [a, b] of [[0.4, 0.4], [-0.4, 0.4], [0.4, -0.4], [-0.4, -0.4]]) P.push([x + c * w * a - s * d * b, z + s * w * a + c * d * b], [x + c * w * a + s * d * b, z - s * w * a + c * d * b]);
      const rings = [...A.T.map((t) => t.ring), ...A.tw.filter((t) => t.ring).map((t) => t.ring)];
      if (P.some((p) => rings.some((r) => pip(r, ...p)))) return true;
    }
    return false;
  }
  // paved squares of a landmark (noRoads): OSM footways / streets are not drawn across them
  noRoad(x, z) {
    for (const t of this.items) { if (!t.d.noRoads) continue; const dx = x - t.x, dz = z - t.z; if (dx * dx + dz * dz > t.R * t.R) continue; const r = t.ring; let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; if (c) return true; }
    return false;
  }
  // called for every loaded tile before its LOD pyramid is built: level the ground under the models that ask for it
  flattenTile(t) {
    for (const it of this.items) {
      if (!t.contains(it.x, it.z)) continue;
      const f = it.d.flat, h = t.heightAt(it.x, it.z);
      it.y = it.d.sea != null ? it.d.sea : Math.max(0.3, h);
      if (!f) { if (it.d.ground === 'min') { let m = it.y; for (const p of it.ring) m = Math.min(m, Math.max(0.3, t.heightAt(p[0], p[1]))); it.y = (m + it.y) / 2; } continue; }
      const a = it.d.heading * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a); // main rectangle + extra ones ({ x, z } offsets in the model frame)
      for (const q of [...(it.d.flats || []), f]) { const lx = q.x || 0, lz = q.z || 0, x = it.x + c * lx - sn * lz, z = it.z + sn * lx + c * lz, w = q.width || q.r * 2, l = q.length || q.r * 2; this.world.tileSet.flatten([{ x, z, elev: it.y + 0.05, _radius: q.r ? q.r * 1.5 : Math.hypot(w, l) / 2 + 10, _blend: q.blend || 120, _flat: [{ cx: x, cz: z, heading: it.d.heading, length: l, width: w }] }], t); }
    }
  }

  _mesh(it, g, lod) {
    const m = new THREE.Mesh(g, it.mats[lod]);
    m.rotation.y = -it.d.heading * Math.PI / 180;
    m.position.set(it.x, it.y, it.z);
    m.updateMatrix(); m.matrixAutoUpdate = false; m.updateMatrixWorld(true);
    m.receiveShadow = true; m.castShadow = it.d.shadow === 'csm' && lod === 'near'; m.name = 'lm-' + it.d.id;
    this.group.add(m);
    return m;
  }
  _load(it, lod) {
    if (it.state[lod]) return;
    it.state[lod] = 'load';
    if (!it.mats) {
      it.mats = {};
      for (const k of ['near', 'far']) { it.mats[k] = lmMaterial(this.world.noiseTex, THREE.DoubleSide); if (it.d.flood) it.mats[k].userData.uniforms.uFlood.value.set(...it.d.flood); }
    }
    fetchBin(`${this.base}${it.d.id}.${lod}.lm.gz`).then((b) => {
      if (it.state[lod] !== 'load') return;
      it[lod] = this._mesh(it, parseLm(b)[0], lod); it[lod].visible = false; it.state[lod] = 'ok';
    }).catch((e) => { console.warn('landmark', it.d.id, lod, e); it.state[lod] = 'fail'; });
    if (!it.lights && it.d.lights) {
      const ls = new LightSet(), a = it.d.heading * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      for (const l of it.d.lights) ls.add([it.x + c * l.p[0] - s * l.p[2], it.y + l.p[1], it.z + s * l.p[0] + c * l.p[2]], l.c, l.s, l.i, l.blink ? MODE.BLINK : MODE.STEADY, 0, 0);
      it.lights = ls.build([it.x, it.y, it.z]); this.group.add(it.lights);
    }
  }
  _drop(it, lod) {
    if (it[lod]) { this.group.remove(it[lod]); it[lod].geometry.dispose(); it[lod] = null; }
    it.state[lod] = null;
    if (lod === 'near' && it.sm) { it.sm.dispose(); it.sm = null; it.mats.near.userData.uniforms.uLmOn.value = 0; }
    if (lod === 'far' && it.lights) { this.group.remove(it.lights); it.lights.geometry.dispose(); it.lights = null; }
  }
  // static shadow map: orthographic depth along the sun over the model bounds; again only after the sun moved ~0.6°
  _shadow(it, L) {
    const r = this.world.renderer, size = this.world.quality === 'high' ? 2048 : 1536, u = it.mats.near.userData.uniforms;
    if (!it.sm) {
      it.sm = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, generateMipmaps: false });
      it.smDir = null;
    }
    const a = it.d.heading * Math.PI / 180, l = (this._l || (this._l = new THREE.Vector3())).copy(L).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
    if (it.smDir && it.smDir.dot(l) > 0.99995) return;
    it.smDir = l.clone();
    const g = it.near.geometry, bs = g.boundingSphere, R = it.d.shadowR || bs.radius * 1.01;
    const up = Math.abs(l.y) > 0.98 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0), rt = new THREE.Vector3().crossVectors(up, l).normalize(), u2 = new THREE.Vector3().crossVectors(l, rt), c = it.d.shadowR ? new THREE.Vector3(0, 10, 0) : bs.center;
    const k = 0.5 / R; // uv = 0.5 + (p - c)·axis / 2R; depth grows away from the sun
    const M = new THREE.Matrix4().set(rt.x * k, rt.y * k, rt.z * k, 0.5 - rt.dot(c) * k, u2.x * k, u2.y * k, u2.z * k, 0.5 - u2.dot(c) * k, -l.x * k, -l.y * k, -l.z * k, 0.5 + l.dot(c) * k, 0, 0, 0, 1);
    if (!this._sm) { this._sm = shadowMat(); this._sc = new THREE.Scene(); this._cam = new THREE.OrthographicCamera(); this._sc.matrixWorldAutoUpdate = false; }
    this._sm.uniforms.uM.value.copy(M);
    const mesh = new THREE.Mesh(g, this._sm); mesh.frustumCulled = false; this._sc.add(mesh);
    const old = r.getRenderTarget(), cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), ae = r.autoClear, xs = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false; r.autoClear = true; r.setClearColor(0xffffff, 1); r.setRenderTarget(it.sm); r.clear(); r.render(this._sc, this._cam);
    r.setRenderTarget(old); r.setClearColor(cc, ca); r.autoClear = ae; r.shadowMap.autoUpdate = xs;
    this._sc.remove(mesh);
    u.uLmSM.value = it.sm.texture; u.uLmM.value.copy(M); u.uLmTexel.value = 1 / size; u.uLmOn.value = 1;
  }
  update(cp) {
    const night = this.world.sky ? this.world.sky.night : 0, L = this.world._lightDir || this.world.sunDirection;
    for (const it of this.items) {
      const d = Math.hypot(cp.x - it.x, cp.z - it.z, cp.y - (it.y || 0)), nr = it.d.near || 1800;
      if (it.y == null || d > FAR_R) { if (d > FAR_R * 1.2 && (it.state.far || it.state.near)) { this._drop(it, 'near'); this._drop(it, 'far'); } if (it.far) it.far.visible = false; if (it.near) it.near.visible = false; if (it.lights) it.lights.visible = false; continue; }
      this._load(it, 'far');
      if (d < nr * 1.35) this._load(it, 'near'); else if (d > nr * 2.2 && it.state.near) this._drop(it, 'near');
      const n = !!it.near && d < nr;
      if (it.near) { it.near.visible = n; if (n && it.d.shadow !== 'csm') this._shadow(it, L); }
      if (it.far) it.far.visible = !n;
      if (it.lights) it.lights.visible = night > 0.02;
    }
  }
}
