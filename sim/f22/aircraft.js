// F-22A visuals: Sketchfab glTF (assets/models/f22.glb, "F22 Raptor FREE" by NLM-Group, CC-BY-4.0) in the
// flight-model body frame, driven by the model's own animation clip split into parts:
//   gear      0.42-1.46 s doors open, 1.46-6.67 s gear down        -> fm.gearPos (G)
//   bays      7.92-14.17 s weapon bay doors + side-bay AIM-9 trapeze -> bay handle (M)
//   ladder    7.92-9.17 s boarding ladder                           -> parked, canopy open, engines off
//   surfaces  15.5-24.2 s (exercise of the flight controls)         -> not played: the hinge axis of each surface
//             is taken from the clip and the surface is rotated from fm.surf (stabilators, flaperons, ailerons,
//             twin rudders; rudders splay as the speedbrake)
// plus: canopy on its rear hinge, two afterburner plumes that follow the thrust vectoring, nozzle glow, nav /
// anti-collision lights, landing light, tail hook, LERX vapour, wingtip vortices, fireball + smoke when destroyed.
// Model: nose +Z, left wing +X, scale 6.855 -> body = (-mx s, (my - 0.12) s, -(mz + 0.32) s) (see flight/f22.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Cockpit } from './cockpit.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export const MODEL = { url: 'assets/models/f22.glb', scale: 6.855, cg: [0, 0.12, -0.32] };
// air-to-air refuelling probe (made up for the game, the real jet takes a boom on its spine): retracts into the
// right side of the nose, ahead of the canopy, in sight of the pilot. Body frame.
export const PROBE = { base: [0.72, 0.5, -6.3], tip: [0.66, 0.74, -9.55] };

// the probe as a mesh group (local +z = along the probe, origin at the base, length 1 -> scaled)
export function probeMesh(world) {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0x8d9398, roughness: 0.35, metalness: 0.7 });
  const d = new THREE.MeshStandardMaterial({ color: 0x3b3f43, roughness: 0.5, metalness: 0.5 });
  world?.setupMaterial?.(m); world?.setupMaterial?.(d);
  const b = new THREE.Vector3(...PROBE.base), t = new THREE.Vector3(...PROBE.tip), L = b.distanceTo(t);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, L, 12).rotateX(Math.PI / 2).translate(0, 0, L / 2), m); g.add(tube);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.07, 0.22, 12).rotateX(Math.PI / 2).translate(0, 0, L - 0.05), d); g.add(nozzle);
  const fair = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 8).scale(1, 0.8, 3), m); g.add(fair);
  g.position.copy(b);
  g.lookAt(t.clone().sub(b).add(b)); // parent is the body frame: aim local +z at the tip
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
const GEAR_T = [0, 6.67], BAY_T = [7.92, 14.17], LADDER_T = [7.92, 9.17];
const GEAR_NODES = ['Cube055_27', 'Cube059_32', 'Empty003_12', 'Empty004_16', 'Empty005_18', 'Cylinder013_25', 'Cube056_28', 'Cylinder018_31', 'Cube060_33', 'Cube016_68', 'Cube050_69', 'Cube051_70', 'Cube052_71', 'Cube048_91', 'Cube049_92'];
const BAY_NODES = ['Cube068_76', 'Cube069_78', 'Cube064_83', 'Cube058_88', 'Cube061_89', 'Cube062_90'];
const LADDER_NODES = ['Circle_47'];
// control surfaces: node -> role. Model +X = left.
const SURF = {
  Cube043_66: 'stabL', Cube044_79: 'stabR', Empty009_39: 'flapL', Empty011_43: 'flapR',
  Empty010_41: 'ailL', Empty012_45: 'ailR', Empty008_37: 'rudL', Empty007_35: 'rudR',
};
const CANOPY_NODES = ['Cube002_19', 'Cube006_51', 'Cube054_20'];
const CANOPY_HINGE = [0, 0.245, 0.452]; // model: rear bottom of the canopy frame

export const CREDITS = 'F-22 kokpiti ve pilotu (GPL-3.0 veya sonrası, T-Flight için değiştirildi): "Grinnelli Designs F-22A Raptor" — Joseph Grinnelli, https://github.com/grinnellidesigns/f-22a · 3D modeller (CC-BY-4.0): "F22 Raptor FREE" — NLM-Group (sketchfab.com/NLM-Group), https://sketchfab.com/3d-models/f22-raptor-free-2a64abf0866a405c865466c7642ca689 · ' +
  '"Gerald R Ford aircraft Carrier" — waelXcm (sketchfab.com/waelXcm), https://sketchfab.com/3d-models/gerald-r-ford-aircraft-carrier-562bf516e1494df38d8f222504dc798b';

// ---------- afterburner plume ----------
const PLUME_VS = /* glsl */ `
  varying vec3 vP;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }`;
const PLUME_FS = /* glsl */ `
  uniform float uAB, uDry, uTime, uLayer;
  varying vec3 vP;
  #include <logdepthbuf_pars_fragment>
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    #include <logdepthbuf_fragment>
    float t = clamp(vP.z, 0.0, 1.0); // 0 nozzle .. 1 tip
    // shock diamonds along the core, spacing grows downstream
    float dia = pow(0.5 + 0.5 * cos(t * 7.5 * 6.2832 * (1.0 - 0.25 * t)), 6.0) * (1.0 - t) * uAB;
    float flick = 0.85 + 0.15 * hash(floor(uTime * 40.0) + uLayer * 7.0);
    float fade = pow(1.0 - t, 1.6 - 0.6 * uAB);
    vec3 core = mix(vec3(1.0, 0.92, 0.85), vec3(0.55, 0.65, 1.0), 0.35 * uLayer);
    vec3 outer = mix(vec3(1.0, 0.55, 0.18), vec3(1.0, 0.35, 0.08), t);
    vec3 col = mix(core, outer, smoothstep(0.0, 0.7, t + 0.35 * uLayer));
    float a = fade * flick * (0.35 + 0.9 * dia) * (uAB * (1.0 - 0.45 * uLayer));
    a += uDry * (1.0 - t) * 0.05 * (1.0 - uLayer);
    gl_FragColor = vec4(col * (0.85 + 1.7 * dia), clamp(a, 0.0, 1.0));
  }`;
function makePlume() {
  const g = new THREE.Group();
  const layers = [];
  for (let i = 0; i < 3; i++) {
    // 2-D nozzle: a flattened cone (wider than tall)
    const r0 = 0.46 - i * 0.08;
    const geo = new THREE.CylinderGeometry(r0 * (0.55 + 0.2 * i), r0, 1, 24, 12, true);
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0, 0.5);
    geo.scale(1.15, 0.72, 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uAB: { value: 0 }, uDry: { value: 0 }, uTime: { value: 0 }, uLayer: { value: i / 2 } },
      vertexShader: PLUME_VS, fragmentShader: PLUME_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = 10;
    g.add(m);
    layers.push(m);
  }
  g.userData.layers = layers;
  return g;
}
function dotTex(soft = 0.5) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(soft, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class F22Aircraft {
  constructor({ scene, renderer, world, fm, quality }) {
    Object.assign(this, { scene, renderer, world, fm, quality });
    this.root = new THREE.Group();
    this.root.name = 'f22';
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.eye = new THREE.Vector3(...fm.spec.pilotEye);
    this.inside = false;
    this.fx = [];
    this.dot = dotTex(0.35);
    this.smokeTex = dotTex(0.6);
    this.bayPos = 0;
    this.ladderPos = 0;
  }

  async load(progress = () => {}) {
    const gltf = await new GLTFLoader().loadAsync(MODEL.url, (e) => e.total && progress(e.loaded / e.total, 'F-22 modeli yükleniyor…'));
    const model = gltf.scene;
    const s = MODEL.scale, cg = MODEL.cg;
    const wrap = new THREE.Group();
    wrap.add(model);
    wrap.rotation.y = Math.PI;
    wrap.scale.setScalar(s);
    // body = R(pi) (m s) + t  with  R(pi)(x, y, z) = (-x, y, -z)  ->  t = (0, -0.12 s, -0.32 s)
    wrap.position.set(0, -cg[1] * s, cg[2] * s);
    this.model = wrap;
    this.body.add(wrap);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const m = o.material;
      if (!m) return;
      if (m.map) m.map.anisotropy = 8;
      if (/glass/i.test(m.name)) {
        // canopy: gold-tinted (the F-22's ITO coating), see-through from inside
        o.castShadow = false; // a transparent canopy must not black out the whole cockpit in the sun's shadow map
        // from outside two layers: a gold filter in front of the pilot, and the metal coating's own reflection of the sky
        const out = new THREE.MeshStandardMaterial({ name: m.name, color: new THREE.Color(0.17, 0.135, 0.07), metalness: 1, roughness: 0.07, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }); out.userData.noWorld = true;
        const tint = new THREE.Mesh(o.geometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 0.73, 0.56), transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide })); tint.renderOrder = 5; tint.raycast = () => {}; o.add(tint); (this.canopyTint ||= []).push(tint);
        o.renderOrder = 6; o.material = out;
        // from inside: an unlit gold filter that multiplies what is behind it (an added tint turns the night sky grey)
        o.userData.outMat = out;
        o.userData.inMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.93, 0.88, 0.74), transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide });
        (this.canopyGlass ||= []).push(o);
      }
      // the canopy sills / cockpit lining ship as full metal (metalness 1): mirror-chrome streaks along the rails from
      // the pilot's seat. Real: black crinkle paint / anti-glare finish.
      // the cabin skin's inner side lines the cockpit: full-metal reflections there read as chrome streaks along the
      // sills from the pilot's seat -> a matte dark interior variant while the camera is inside
      if (/^body_cabin$/i.test(m.name)) {
        o.userData.outMat = m;
        const im = m.clone(); im.metalnessMap = null; im.metalness = 0.12; im.roughnessMap = null; im.roughness = 0.8; im.color.setScalar(0.32);
        this.world.setupMaterial?.(im);
        o.userData.inMat = im;
        (this.cabinSkin ||= []).push(o);
      }
      // the paint ships glossy (roughness 0.28-0.38): a fin in the sun became a white mirror with spots. The real coat is half matt
      const matt = { tail: 2.25, body: 1.55, body_1: 1.55, 'body.001': 1.75, body_cabin: 1.55, gray: 2 }[m.name.toLowerCase()]; if (matt && !m.userData.matt) { m.userData.matt = 1; m.roughness *= matt; }
      if (/^cabin_black$/i.test(m.name)) { m.metalness = 0.1; m.roughness = 0.82; m.color?.setScalar(0.55); }
      if (/^grid$/i.test(m.name)) { m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; }
      this.world.setupMaterial?.(m);
    });
    // ---- split the clip ----
    const clip = gltf.animations[0];
    this.mixer = new THREE.AnimationMixer(model);
    const sub = (names, name) => {
      const tracks = clip.tracks.filter((t) => names.includes(t.name.split('.')[0]));
      const a = this.mixer.clipAction(new THREE.AnimationClip(name, clip.duration, tracks));
      a.play();
      a.paused = true;
      return a;
    };
    this.actGear = sub(GEAR_NODES, 'gear');
    this.actBay = sub(BAY_NODES, 'bays');
    this.actLadder = sub(LADDER_NODES, 'ladder');
    this.ladder = LADDER_NODES.map((n) => model.getObjectByName(n)).filter(Boolean);
    // ---- control surfaces: rest quaternion (t 0) and hinge axis (from the clip's largest deflection) ----
    this.surf = {};
    for (const [node, role] of Object.entries(SURF)) {
      const o = model.getObjectByName(node);
      const tr = clip.tracks.find((t) => t.name === node + '.quaternion');
      if (!o || !tr) continue;
      const q0 = new THREE.Quaternion().fromArray(tr.values, 0);
      let best = null, bestA = 0;
      for (let i = 0; i < tr.times.length; i++) {
        const q = new THREE.Quaternion().fromArray(tr.values, i * 4);
        const a = q.angleTo(q0);
        if (a > bestA) { bestA = a; best = q; }
      }
      const d = q0.clone().invert().multiply(best);
      const axis = new THREE.Vector3(d.x, d.y, d.z).normalize();
      o.quaternion.copy(q0);
      this.surf[role] = { o, q0, axis, sign: 1 };
    }
    model.updateMatrixWorld(true);
    // sign: + deflection = trailing edge down (horizontal surfaces) / trailing edge to the right (rudders, body +x)
    for (const [role, p] of Object.entries(this.surf)) {
      const box0 = new THREE.Box3().setFromObject(p.o), c0 = box0.getCenter(new THREE.Vector3());
      p.o.quaternion.copy(p.q0).multiply(new THREE.Quaternion().setFromAxisAngle(p.axis, 0.3));
      p.o.updateMatrixWorld(true);
      const c1 = new THREE.Box3().setFromObject(p.o).getCenter(new THREE.Vector3());
      p.o.quaternion.copy(p.q0);
      const rud = role.startsWith('rud');
      // world here = body frame (root not placed yet): +x right, -y down
      const moved = rud ? c1.x - c0.x : -(c1.y - c0.y);
      p.sign = moved >= 0 ? 1 : -1;
    }
    this.actGear.time = GEAR_T[1];
    this.mixer.update(0);
    // ---- canopy on a pivot at its rear hinge ----
    const hinge = new THREE.Group();
    hinge.position.fromArray(CANOPY_HINGE);
    model.add(hinge);
    model.updateMatrixWorld(true);
    for (const n of CANOPY_NODES) { const o = model.getObjectByName(n); if (o) hinge.attach(o); }
    this.canopy = hinge;
    this._buildFx();
    // refuelling probe (shown in the air-to-air refuelling game only)
    this.probe = probeMesh(this.world);
    this.probe.visible = false;
    this.probePos = 0;
    this.body.add(this.probe);
    const pit = { fm: this.fm, body: this.body, eye: this.eye, world: this.world };
    const pick = new URLSearchParams(location.search).get('pit'); // ?pit=fg / ?pit=proc: the older offices
    if (!pick) {
      try { const X = await import('./f22xpit.js'); if (X.f22xSupported(this.renderer)) { this.cockpit = await new X.F22XCockpit(pit).load(this.renderer, (k) => progress(k, 'F-22 kokpiti yükleniyor…')); this.pilot = await X.loadPilot().catch((e) => { console.warn('F-22 pilot', e); return null; }); if (this.pilot) { this.pilot.position.copy(this.eye); this.body.add(this.pilot); } } } catch (e) { console.warn('F-22 cockpit', e); }
    }
    if (!this.cockpit && pick !== 'proc') {
      try { this.cockpit = await new (await import('./f22fgpit.js')).F22FGCockpit(pit).load(); } catch (e) { console.warn('F-22 FG cockpit', e); }
    }
    this.cockpit ||= new Cockpit(pit);
    this.cockpit.build();
    this.cockpit.attachCanopy?.(this.canopy);
    this.cockpit.group.visible = false;
    this.scene.add(this.root);
    progress(1, 'F-22 hazır');
  }

  _buildFx() {
    const spec = this.fm.spec;
    this.plumes = spec.engines.map((e) => {
      const p = makePlume();
      p.position.set(e.pos[0], e.pos[1], 5.78);
      this.body.add(p);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: 0xff9040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.position.set(e.pos[0], e.pos[1], 5.9);
      glow.scale.set(1.5, 0.9, 1);
      this.body.add(glow);
      p.userData.glow = glow;
      return p;
    });
    this.abLight = new THREE.PointLight(0xff8a3a, 0, 50, 2);
    this.abLight.position.set(0, 0.1, 9);
    this.body.add(this.abLight);
    const L = (color, pos, size = 0.5) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.fromArray(pos);
      s.scale.setScalar(size);
      this.body.add(s);
      return s;
    };
    this.lightsNav = [L(0xff2a1a, [-6.72, -0.12, 2.2]), L(0x22ff55, [6.72, -0.12, 2.2]), L(0xffffff, [0, 0.35, 7.6], 0.4)];
    this.strobes = [L(0xffffff, [-3.05, 3.12, 6.3], 1.1), L(0xffffff, [3.05, 3.12, 6.3], 1.1)];
    this.landSpot = new THREE.SpotLight(0xfff4e0, 0, 300, 0.3, 0.5, 1.5);
    this.landSpot.position.set(0, -1.1, -5.6);
    this.landSpot.target.position.set(0, -8, -70);
    this.body.add(this.landSpot, this.landSpot.target);
    // tail hook between the engines
    const hook = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x2c2f33, metalness: 0.6, roughness: 0.45 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.9, roughness: 0.3 });
    const hs = spec.hook, len = Math.hypot(hs.down[1] - hs.pivot[1], hs.down[2] - hs.pivot[2]);
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, len, 12), dark);
    shank.rotation.x = Math.PI / 2;
    shank.position.z = len / 2;
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.26), steel);
    tip.position.set(0, -0.05, len);
    hook.add(shank, tip);
    shank.castShadow = tip.castShadow = true;
    hook.position.fromArray(hs.pivot);
    this.hookDown = Math.atan2(hs.pivot[1] - hs.down[1], hs.down[2] - hs.pivot[2]);
    this.hook = hook;
    this.body.add(hook);
    // LERX / wing-root vapour + wingtip vortices
    const vap = new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
    this.vapor = [-1, 1].map((sx) => {
      const g = new THREE.Group();
      for (let i = 0; i < 8; i++) {
        const s = new THREE.Sprite(vap.clone());
        s.position.set(sx * (1.2 + i * 0.35), 0.15, -4.2 + i * 0.95);
        s.scale.setScalar(0.8 + i * 0.3);
        g.add(s);
      }
      this.body.add(g);
      return g;
    });
    this.tipTrail = [-1, 1].map((sx) => {
      const n = 60, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
      line.frustumCulled = false;
      this.scene.add(line);
      return { line, n, pts: [], tip: new THREE.Vector3(sx * 6.7, -0.12, 3.0) };
    });
  }

  reset() {
    for (const f of this.fx) this.scene.remove(f.s);
    this.fx = [];
    this.boom = false;
    for (const t of this.tipTrail) t.pts = [];
    this.model.visible = true;
  }

  setInterior(inside) {
    if (this.inside !== inside) for (const o of [...(this.canopyGlass || []), ...(this.cabinSkin || [])]) o.material = inside ? o.userData.inMat : o.userData.outMat;
    this.inside = inside; for (const t of this.canopyTint || []) t.visible = !inside;
    if (this.pilot) this.pilot.visible = !inside;
    if (this.cockpit?.ownCanopy) { this.canopy.visible = !inside; this.cockpit.setInside(inside); } // the office brings its own canopy
  }

  _surface(role, deg) {
    const p = this.surf[role];
    if (!p) return;
    p.o.quaternion.copy(p.q0).multiply(new THREE.Quaternion().setFromAxisAngle(p.axis, deg * DEG * p.sign));
  }

  // s: { gearPos, hookPos, canopy, sb, flap, ab, abLit, n2, nozzle, thrust, lights, landLight, night, simTime, fcs, bay, ladder, paused }
  update(dt, s) {
    const fm = this.fm;
    this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
    this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const t = s.simTime;
    // refuelling probe: telescopes out of the nose
    this.probePos = clamp(this.probePos + (s.probe ? 1 : -1) * dt / 2, 0, 1);
    this.probe.visible = this.probePos > 0.01;
    this.probe.scale.set(1, 1, Math.max(0.05, this.probePos));
    // ---- clip parts ----
    this.bayPos = clamp(this.bayPos + (s.bay ? 1 : -1) * dt / 2.6, 0, 1);
    this.ladderPos = clamp(this.ladderPos + (s.ladder ? 1 : -1) * dt / 3, 0, 1);
    this.actGear.time = GEAR_T[0] + (GEAR_T[1] - GEAR_T[0]) * clamp(s.gearPos, 0, 1);
    this.actBay.time = BAY_T[0] + (BAY_T[1] - BAY_T[0]) * this.bayPos;
    // the clip slides the ladder in from ~10 m away: only show it hooked on the sill (end pose) once deployed
    this.actLadder.time = LADDER_T[1];
    this.mixer.update(0);
    for (const o of this.ladder) o.visible = this.ladderPos > 0.98;
    // ---- flight controls (degrees, + = trailing edge down / rudder TE right) ----
    const sf = fm.surf;
    this._surface('stabL', -sf.elevator * 25 + sf.aileron * 8);
    this._surface('stabR', -sf.elevator * 25 - sf.aileron * 8);
    this._surface('flapL', s.flap * 25 + sf.aileron * 18 - s.sb * 15);
    this._surface('flapR', s.flap * 25 - sf.aileron * 18 - s.sb * 15);
    this._surface('ailL', sf.aileron * 25 + s.sb * 20);
    this._surface('ailR', -sf.aileron * 25 + s.sb * 20);
    this._surface('rudL', sf.rudder * 30 - s.sb * 25);
    this._surface('rudR', sf.rudder * 30 + s.sb * 25);
    this.canopy.rotation.x = -s.canopy * 38 * DEG;
    this.hook.rotation.x = s.hookPos * this.hookDown; this.hook.visible = s.hookPos > 0.03; // stowed: behind its doors in the tail
    // ---- afterburner plumes (follow the nozzle vectoring) ----
    const ab = s.abLit ? s.ab : 0;
    const dry = clamp((s.n2 - 70) / 30, 0, 1);
    const len = 1.8 + ab * 9;
    const tvc = s.fcs?.tvc || 0;
    for (const p of this.plumes) {
      p.scale.set(0.95 + 0.25 * s.nozzle, 0.95 + 0.25 * s.nozzle, len);
      p.rotation.x = -tvc;
      p.visible = ab > 0.005 || dry > 0.02;
      for (const m of p.userData.layers) {
        const u = m.material.uniforms;
        u.uAB.value = clamp(ab * 1.4, 0, 1);
        u.uDry.value = dry;
        u.uTime.value = t;
      }
      p.userData.glow.material.opacity = clamp(ab * 0.9 + dry * (s.night ? 0.35 : 0.06), 0, 1);
      p.userData.glow.scale.set(1.4 + ab * 1.6, 0.85 + ab * 0.9, 1);
    }
    this.abLight.intensity = ab * (s.night ? 90 : 25) * (0.9 + 0.1 * Math.random());
    // ---- lights ----
    for (const l of this.lightsNav) { l.visible = s.lights; l.material.opacity = s.night ? 1 : 0.55; }
    const flash = (t % 1.2) < 0.06;
    for (const l of this.strobes) l.visible = s.lights && flash;
    this.landSpot.intensity = s.landLight ? (s.night ? 1200 : 350) : 0;
    // ---- vapour ----
    const a = s.fcs?.alpha ?? 0, nz = s.fcs?.nzF ?? 1;
    const vSp = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]);
    const vap = fm.onGround ? 0 : clamp((a - 12) / 9, 0, 1) * clamp((vSp - 70) / 60, 0, 1) * clamp(1.3 - fm.pos[1] / 6000, 0, 1);
    for (const g of this.vapor) g.children.forEach((sp, i) => {
      sp.material.opacity = vap * (0.3 - i * 0.025) * (0.85 + 0.15 * Math.sin(t * 30 + i));
      sp.material.rotation = t * 0.5 + i;
    });
    const vort = fm.onGround ? 0 : clamp((nz - 3.5) / 3, 0, 1) * clamp(1.4 - fm.pos[1] / 7000, 0, 1);
    this.root.updateMatrixWorld(true);
    for (const tt of this.tipTrail) {
      const w = tt.tip.clone().applyMatrix4(this.body.matrixWorld);
      tt.pts.unshift(w);
      if (tt.pts.length > tt.n) tt.pts.pop();
      const arr = tt.line.geometry.attributes.position.array;
      for (let i = 0; i < tt.n; i++) { const p = tt.pts[Math.min(i, tt.pts.length - 1)]; arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z; }
      tt.line.geometry.attributes.position.needsUpdate = true;
      tt.line.material.opacity += ((vort * 0.55) - tt.line.material.opacity) * Math.min(1, dt * 6);
    }
    if (fm.damage.destroyed && !this.boom && !this.noExplode && !s.paused) { this.boom = true; this._explode(); }
    if (this.fx.length) this._updateFx(dt);
    // the cockpit is also drawn from outside when the camera is close (seen through the canopy)
    if (this.cockpit) {
      this.cockpit.group.visible = this.inside || (s.camDist ?? 1e9) < 15; // ~340 draw calls: only worth it from close by
      if (!this.inside && this.cockpit.glow) this.cockpit.glow.visible = false;
      if (this.cockpit.group.visible) this.cockpit.update(dt, s);
    }
  }

  _explode() {
    const p = new THREE.Vector3(...this.fm.pos);
    const inWater = this.fm.pos[1] < 3;
    for (let i = 0; i < 30; i++) {
      const fire = i < 16;
      const m = new THREE.SpriteMaterial({ map: this.smokeTex, color: fire ? 0xffa040 : inWater ? 0xeef4ff : 0x2b2b2b, transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: fire ? 1 : 0.7 });
      const s = new THREE.Sprite(m);
      s.position.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * 8, Math.random() * 3, (Math.random() - 0.5) * 8));
      s.scale.setScalar(3);
      this.scene.add(s);
      this.fx.push({ s, fire, age: -Math.random() * (fire ? 0.2 : 1.2), life: fire ? 1.6 + Math.random() : 9 + Math.random() * 6, vel: new THREE.Vector3((Math.random() - 0.5) * 8, fire ? 4 + Math.random() * 6 : 2 + Math.random() * 3, (Math.random() - 0.5) * 8), grow: fire ? 10 : 4.5 });
    }
    this.model.visible = !inWater;
  }

  _updateFx(dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.age += dt;
      if (f.age < 0) { f.s.visible = false; continue; }
      f.s.visible = true;
      const k = f.age / f.life;
      if (k >= 1) { this.scene.remove(f.s); this.fx.splice(i, 1); continue; }
      f.s.position.addScaledVector(f.vel, dt);
      f.vel.multiplyScalar(1 - dt * 0.6);
      f.s.scale.setScalar(3 + f.grow * Math.sqrt(f.age) * 2);
      f.s.material.opacity = (f.fire ? 1 - k : 0.7 * (1 - k)) * (f.fire ? 1 : Math.min(1, f.age * 2));
    }
  }
}
