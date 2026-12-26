// Concorde exterior details rigged on top of ConcordeAircraft (model space: nose -Z, right +X, up +Y, metres / 1.02):
//   - variable intakes (4): the upper ramps lower into the duct with Mach (closed below M1.3, fully down at M2.0,
//     like the real AICU schedule), the floor spill / auxiliary door (inward at low speed + high power for the take-off
//     airflow, outward a little at high Mach), compressor faces deep in the ducts spinning with N1
//   - retractable main landing lights under the forward fuselage (extend / retract with the switch, ~6 s)
//   - front left passenger door (plug door: out, then forward along the fuselage) and the right service door
//   - leading-edge vortex condensation over the ogee wing + wingtip vortices at high AoA in humid air (subtle)
// update(dt, fm, r) per frame; state: ext.intakeRamp (0..1 avg), ext.doorK, ext.landExt [l, r].
import * as THREE from 'three';
import { hinge } from '../../f22/meshsplit.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));

// intake ducts (model): x span, mouth (lip) z, roof / floor y
export const INTAKES = [[-6.12, -5.05], [-5.0, -3.93], [3.93, 5.0], [5.05, 6.12]];
const LIP_Z = 4.93, ROOF_Y = 1.1, FLOOR_Y = 0.16, FACE_Z = 7.6;

const VORTEX_VS = /* glsl */ `
  attribute float aT;
  varying float vT; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vT = aT; vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }`;
const VORTEX_FS = /* glsl */ `
  uniform float uK, uTime, uLen;
  varying float vT; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
  #include <logdepthbuf_pars_fragment>
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    #include <logdepthbuf_fragment>
    float core = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
    vec2 q = vec2(vT * uLen * 1.6 - uTime * 9.0, vUv.y * 6.0);
    float n = 0.55 * n2(q) + 0.3 * n2(q * 2.3 + 7.1) + 0.15 * n2(q * 5.1);
    float env = smoothstep(0.0, 0.08, vT) * (1.0 - smoothstep(0.55, 1.0, vT));
    float a = uK * core * env * smoothstep(0.2, 0.72, n);
    gl_FragColor = vec4(vec3(0.93, 0.95, 0.97), clamp(a, 0.0, 0.5));
  }`;

// tube along a curve with a radius profile r(t); attribute aT = t
function tube(points, radius, segs = 48, radial = 10) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const fr = curve.computeFrenetFrames(segs, false);
  const pos = [], nor = [], uv = [], at = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, P = curve.getPointAt(t), r = radius(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const n = fr.normals[i].clone().multiplyScalar(Math.cos(a)).add(fr.binormals[i].clone().multiplyScalar(Math.sin(a)));
      pos.push(P.x + n.x * r, P.y + n.y * r, P.z + n.z * r);
      nor.push(n.x, n.y, n.z);
      uv.push(t, j / radial);
      at.push(t);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(at, 1));
  g.setIndex(idx);
  return { g, len: curve.getLength() };
}

// compressor face: hub + 23 twisted blades (one merged geometry, facing -Z)
function compressorFace(R) {
  const pos = [];
  const N = 23, r0 = R * 0.32;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, w = (Math.PI * 2 / N) * 0.42;
    const tw = 0.5; // blade twist (z offset of the leading edge)
    const p = (ang, r, z) => [Math.cos(ang) * r, Math.sin(ang) * r, z];
    const A = p(a - w, r0, 0), B = p(a + w, r0, tw * 0.1), C = p(a + w * 0.7, R, tw * 0.14), D = p(a - w * 0.7, R, 0);
    pos.push(...A, ...B, ...C, ...A, ...C, ...D);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const hub = new THREE.ConeGeometry(r0, r0 * 1.6, 20, 1, false).rotateX(-Math.PI / 2).translate(0, 0, -r0 * 0.6).toNonIndexed();
  hub.deleteAttribute('uv');
  return { blades: g, hub };
}

export class ConcordeExterior {
  constructor(ac, M) {
    this.ac = ac;
    this.M = M;
    this.t = 0;
    this.ramp = [0, 0, 0, 0];
    this.spill = [0, 0, 0, 0];
    this.intakeRamp = 0;
    this.landExt = [0, 0];
    this.doorK = 0;
    this.vk = 0;
    const setup = (m) => { ac.world?.setupMaterial?.(m); return m; };
    this.mDark = setup(new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.55, metalness: 0.5, side: THREE.DoubleSide }));
    this.mDuct = setup(new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.8, metalness: 0.2, side: THREE.BackSide }));
    this.mBlade = setup(new THREE.MeshStandardMaterial({ color: 0x5d6064, roughness: 0.45, metalness: 0.7, envMapIntensity: 0.5, side: THREE.DoubleSide }));
    this.mWell = setup(new THREE.MeshStandardMaterial({ color: 0x4a4744, roughness: 0.9, side: THREE.DoubleSide }));
    this.mLamp = setup(new THREE.MeshStandardMaterial({ color: 0xcfd3d6, roughness: 0.3, metalness: 0.7 }));
    this.mLens = setup(new THREE.MeshStandardMaterial({ color: 0xfff4e0, roughness: 0.1, emissive: 0xfff1d8, emissiveIntensity: 0 }));
    this._intakes();
    this._landingLights();
    this._vortices();
  }

  // ---------------------------------------------------------------------------------------------- intakes
  _intakes() {
    const M = this.M;
    this.ramps = [];
    this.spills = [];
    this.fans = [];
    const face = compressorFace(0.42);
    INTAKES.forEach(([x0, x1], i) => {
      const w = x1 - x0 - 0.06, xc = (x0 + x1) / 2, h = ROOF_Y - FLOOR_Y;
      // dark duct liner (seen from inside): the mouth to the compressor face
      const duct = new THREE.Mesh(new THREE.BoxGeometry(w, h - 0.04, FACE_Z - LIP_Z - 0.15), this.mDuct);
      duct.position.set(xc, (ROOF_Y + FLOOR_Y) / 2, (LIP_Z + 0.15 + FACE_Z) / 2);
      M.add(duct);
      // upper ramps: forward + rear panel, hinged at the roof (forward one at its leading edge)
      const fwd = new THREE.Mesh(new THREE.BoxGeometry(w - 0.02, 0.025, 1.1).translate(0, -0.0125, 0.55), this.mDark);
      const hf = hinge(M, fwd, [x0, ROOF_Y - 0.03, LIP_Z + 0.35], [x1, ROOF_Y - 0.03, LIP_Z + 0.35]);
      const rear = new THREE.Mesh(new THREE.BoxGeometry(w - 0.02, 0.025, 0.9).translate(0, -0.0125, -0.45), this.mDark);
      const hr = hinge(M, rear, [x0, ROOF_Y - 0.03, LIP_Z + 2.4], [x1, ROOF_Y - 0.03, LIP_Z + 2.4]);
      this.ramps.push({ hf, hr });
      // floor spill / auxiliary inlet door (hinged at its forward edge)
      const sp = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.02, 0.55).translate(0, 0, 0.275), this.mDark);
      const hs = hinge(M, sp, [x0, FLOOR_Y + 0.01, LIP_Z + 1.3], [x1, FLOOR_Y + 0.01, LIP_Z + 1.3]);
      this.spills.push(hs);
      // compressor face
      const fan = new THREE.Group();
      fan.position.set(xc, (ROOF_Y + FLOOR_Y) / 2, FACE_Z - 0.1);
      fan.add(new THREE.Mesh(face.blades, this.mBlade), new THREE.Mesh(face.hub, this.mDark));
      M.add(fan);
      this.fans.push({ o: fan, side: i < 2 ? 0 : 1, ang: Math.random() * 6, dir: xc < 0 ? 1 : -1 });
    });
  }

  // ---------------------------------------------------------------------------------------------- landing lights
  _landingLights() {
    this.lamps = [];
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      const body = new THREE.CylinderGeometry(0.09, 0.11, 0.42, 16).translate(0, -0.21, 0);
      g.add(new THREE.Mesh(body, this.mLamp));
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.085, 16).rotateX(Math.PI / 2).translate(0, -0.425, 0), this.mLens);
      g.add(lens);
      const h = hinge(this.M, g, [s * 0.62, 0.86, -8.2], [s * 0.62 + 1, 0.86, -8.2]); // axis +x, inside the belly (0.81)
      // retracted: lamp folded aft flush with the skin; extended: down and slightly forward (beam ~6 deg below the nose)
      h.group.rotation.set(0, 0, 0);
      this.lamps.push({ h, lens: lens.material, tip: lens });
    }
  }

  // ---------------------------------------------------------------------------------------------- vortex condensation
  _vortices() {
    this.vort = [];
    const mats = [];
    const mk = (pts, rad, segs = 64) => {
      const { g, len } = tube(pts, rad, segs, 12);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uK: { value: 0 }, uTime: { value: 0 }, uLen: { value: len } },
        vertexShader: VORTEX_VS, fragmentShader: VORTEX_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      mats.push(mat);
      const me = new THREE.Mesh(g, mat);
      me.frustumCulled = false;
      me.renderOrder = 9;
      me.visible = false;
      this.M.add(me);
      this.vort.push(me);
      return me;
    };
    for (const s of [-1, 1]) {
      // leading-edge vortex: rolls up just inboard of the ogee leading edge, over the upper surface, trailing aft
      // (leading edge: x 2 / 5 / 8 / 11 at z -11 / -1.3 / 4.7 / 9.3; upper surface ~1.4 mid-span)
      mk([[s * 1.75, 1.78, -10.2], [s * 2.7, 1.78, -5.8], [s * 3.9, 1.74, -1.8], [s * 5.3, 1.7, 2.2], [s * 6.7, 1.64, 5.8], [s * 8.0, 1.52, 9.0], [s * 9.2, 1.42, 12.2], [s * 10.1, 1.42, 16.5], [s * 10.8, 1.55, 24], [s * 11.3, 1.75, 33]],
        (t) => 0.05 + 0.6 * Math.pow(t, 0.75));
      // wingtip vortex
      mk([[s * 12.05, 0.68, 14.2], [s * 11.9, 0.72, 18], [s * 11.7, 0.85, 26], [s * 11.5, 1.0, 36]], (t) => 0.04 + 0.22 * t, 32);
    }
    this.vmats = mats;
  }

  // ---------------------------------------------------------------------------------------------- doors
  // geo: the cut door skin (model space); hinge edge + swing: plug door (out 0.12 m, then forward along the side)
  addDoor(mesh, side, box) {
    const g = new THREE.Group();
    this.M.add(g);
    g.add(mesh);
    // door well: the dim cabin entry behind the opening (seen only while the door is open)
    const well = new THREE.Mesh(new THREE.PlaneGeometry(box.z1 - box.z0 + 0.06, box.y1 - box.y0 + 0.06).rotateY(side * Math.PI / 2), this.mWell);
    well.position.set(side * 1.12, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2);
    well.visible = false;
    this.M.add(well);
    (this.doors ??= []).push({ g, side, box, mesh, well });
  }

  // ---------------------------------------------------------------------------------------------- per frame
  update(dt, fm, r) {
    const ac = this.ac;
    this.t += dt;
    const st = ac.sys?.state || {};
    const mach = r?.mach ?? 0;
    const n1 = fm?.jetN1 || r?.n1 || [0, 0];
    const k = dt ? Math.min(1, dt * 1.5) : 1;
    // ---- intakes: AICU schedule (ramps 0 below M1.3 .. 1 at M2.0); manual override per intake (sys.state.intake)
    const man = st.intake?.mode === 'manual' ? st.intake.pos : null;
    const auto = smooth(1.3, 2.0, mach);
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const tgt = man ? clamp(+man[i] || 0, 0, 1) : auto;
      this.ramp[i] += (tgt - this.ramp[i]) * k;
      sum += this.ramp[i];
      const R = this.ramps[i];
      R.hf.set(this.ramp[i] * 11 * DEG); // forward ramp: trailing edge down into the duct (axis +x)
      R.hr.set(-this.ramp[i] * 9 * DEG); // rear ramp: leading edge down
      // spill door: aux inlet open (inward / up) at low speed + high N1, spill (outward / down) at high Mach
      const e = n1[i < 2 ? 0 : 1] || 0;
      const aux = smooth(60, 85, e) * (1 - smooth(0.18, 0.4, mach));
      const spl = smooth(1.6, 2.0, mach) * 0.35;
      const sTgt = aux * 1 - spl;
      this.spill[i] += (sTgt - this.spill[i]) * k;
      this.spills[i].set(-this.spill[i] * 18 * DEG); // + = trailing edge up (inward)
    }
    this.intakeRamp = sum / 4;
    // ---- compressor faces
    for (const f of this.fans) {
      const om = ((n1[f.side] || 0) / 100) * 34;
      if (dt) f.ang = (f.ang + om * dt * f.dir) % (Math.PI * 2);
      f.o.rotation.z = f.ang;
    }
    // ---- landing lights: extend with the switch (ac.landingExtend [l, r] overrides), ~6 s
    const lt = st.lights || {};
    const want = Array.isArray(ac.landingExtend) ? ac.landingExtend : [!!lt.landing, !!lt.landing];
    for (let i = 0; i < 2; i++) {
      this.landExt[i] = dt ? approach(this.landExt[i], want[i] ? 1 : 0, dt / 6) : want[i] ? 1 : 0;
      const L = this.lamps[i];
      // folded aft (+90 deg about the lateral axis) -> down, 6 deg forward of vertical
      const e = smooth(0, 1, this.landExt[i]);
      L.h.set(((1 - e) * -90 + e * 6) * DEG);
      L.h.group.visible = this.landExt[i] > 0.01;
    }
    // ---- doors: open on the ground, nearly stopped; close on their own otherwise
    const gs = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0);
    if (ac.doorsOpen && (!fm?.onGround && fm?.wow === false || gs > 2.6)) ac.doorsOpen = false;
    this.doorK = dt ? approach(this.doorK, ac.doorsOpen ? 1 : 0, dt / 4) : ac.doorsOpen ? 1 : 0;
    for (const d of this.doors || []) {
      const out = smooth(0, 0.3, this.doorK), fwd = smooth(0.25, 1, this.doorK);
      d.g.position.set(d.side * (0.13 * out + 0.04 * fwd), 0, -fwd * 1.0);
      d.well.visible = this.doorK > 0.005;
    }
    // ---- vortex condensation: high AoA, humid air (clouds / rain / low altitude), dense air
    const env = ac.world?.env || {};
    const alpha = r?.alpha ?? 0;
    const altFt = r?.altitude ?? (fm?.pos?.[1] || 0) * 3.28084;
    const humid = (env.rain > 0 ? 1 : ({ overcast: 0.9, broken: 0.75, scattered: 0.55, few: 0.45, clear: 0.3 }[env.clouds] ?? 0.5)) * (1 - smooth(8000, 20000, altFt));
    const ias = r?.ias ?? 0;
    const vt = smooth(9, 15, alpha) * humid * smooth(110, 150, ias);
    this.vk += (vt - this.vk) * (dt ? Math.min(1, dt * 1.2) : 1);
    for (let i = 0; i < this.vort.length; i++) {
      const me = this.vort[i];
      me.visible = this.vk > 0.01;
      if (!me.visible) continue;
      const u = me.material.uniforms;
      u.uK.value = this.vk * (i % 2 ? 0.55 : 0.8);
      u.uTime.value = this.t;
    }
  }

  // world position of a landing light lens (for the light sprites)
  lampPos(i, out) { return this.lamps[i].tip.getWorldPosition(out); }
}
