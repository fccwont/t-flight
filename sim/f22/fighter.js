// Fighters with a FlightGear outside model (F-15, F-14, MiG-29, Su-35): model, moving parts, burners, lights, vapour, missiles on
// the rails, explosion. What differs from jet to jet is in the config of sim/f22/<id>aircraft.js:
//   id, name, url        assets/models/<id>.glb (tools/gltf/pack_jet.mjs)
//   cg [0, y, z]         point of the model that is the origin of the flight model (x right, y up, z aft, metres)
//   fixed { prop: v }    FlightGear properties with one value;   values(v, s, fm, dt, ac): own ones, every frame
//   surf { role: [prop, /object/] }   control surfaces; degrees per unit and sign are measured at load, so law() works in
//                        degrees with + = trailing edge down (rudders: to the right). law(set, sf, s, fm): set(role, deg)
//   gear [{ wheel: /object/, r }]      nose, left, right: spin and stroke are measured too (gear/gear[i]/...)
//   nozzles [{ pos, r }], nozzleProp [..]   burner plumes (model frame); cold: true: fans, nothing glows
//   nav [left, right, tail], strobes [], land [x, y, z] (noseZ: tip of the nose; the beam starts there, else it floods the belly and the nose gear doors), vapor { x, y, z }, tips [x, y, z]
//   glass /material/, pilot /object/, stores { ir: [/object/ ...], rdr: [...], bomb: [...] } in the order they are fired, gun [x, y, z]
//   paint(m, name, rig, obj)  material tuning / replacement (null: not drawn)
//   pit(ac, opts, progress)   the office (jetpit.js)
import * as THREE from 'three';
import { FGRig } from './fgrig.js';

const DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4();
const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }, MUL = { transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true };

export function dotTex(soft = 0.5) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(soft, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------- burner plume of a round nozzle: three nested shells (soft at the rim), shock diamonds in the core, hot disc inside the pipe
const VS = /* glsl */ `varying vec3 vP, vN, vV; varying float vT;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() { vP = position; vT = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }`;
const FS_ = /* glsl */ `uniform float uAB, uDry, uTime, uLayer, uLen, uR; varying vec3 vP, vN, vV; varying float vT;
  #include <logdepthbuf_pars_fragment>
  float h1(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    #include <logdepthbuf_fragment>
    float t = clamp(vP.z, 0.0, 1.0), z = t * uLen / uR; // z in nozzle radii
    float rim = pow(abs(dot(normalize(vN), normalize(vV))), 1.0 + uLayer * 1.6);
    float fl = 0.88 + 0.12 * h1(floor(uTime * 45.0) + uLayer * 7.0) + 0.06 * sin(uTime * 63.0 + z * 1.7);
    float sp = 2.55 * (1.0 + 0.04 * z), c = 0.5 + 0.5 * cos(6.2832 * (z / sp - 0.42)), dia = pow(c, 7.0) * exp(-z * 0.075) * smoothstep(0.2, 1.2, z);
    float fade = pow(1.0 - t, 1.5) * (1.0 - 0.25 * uLayer);
    vec3 hot = vec3(1.0, 0.72, 0.42), blue = vec3(0.42, 0.45, 1.0), red = vec3(1.0, 0.36, 0.12);
    vec3 col = mix(mix(hot, blue, uLayer * 0.75), red, smoothstep(0.25, 1.0, t) * (0.55 + 0.3 * uLayer));
    float a = fade * fl * rim * uAB * (uLayer < 0.25 ? 0.3 + 1.05 * dia : uLayer < 0.75 ? 0.24 + 0.2 * dia : 0.15);
    a += uDry * (1.0 - t) * (1.0 - t) * 0.045 * rim * (1.0 - uLayer);
    gl_FragColor = vec4(col * (0.85 + 1.5 * dia * (1.0 - uLayer)), clamp(a, 0.0, 1.0));
  }`;
const DISC = /* glsl */ `uniform float uAB, uDry, uTime; varying vec3 vP;
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    float r = length(vP.xy), a = atan(vP.y, vP.x), ring = exp(-pow((r - 0.62) * 9.0, 2.0)) + 0.8 * exp(-pow((r - 0.3) * 9.0, 2.0)), sp = 0.75 + 0.25 * cos(a * 18.0);
    float e = smoothstep(1.0, 0.86, r), fl = 0.9 + 0.1 * sin(uTime * 71.0 + a * 3.0);
    vec3 c = vec3(1.0, 0.46, 0.16) * (uAB * (0.55 + 1.7 * ring * sp) * fl) + vec3(1.0, 0.2, 0.05) * uDry * (0.05 + 0.22 * ring * sp);
    gl_FragColor = vec4(c * e * 1.7, clamp(e * (uAB * 0.9 + uDry * 0.4), 0.0, 1.0));
  }`;
export function makePlume(r0) {
  const g = new THREE.Group(), layers = [], shape = [[[0, 0.6], [0.1, 0.66], [0.35, 0.5], [1, 0.05]], [[0, 0.82], [0.12, 0.9], [0.4, 0.74], [1, 0.12]], [[0, 0.97], [0.12, 1.12], [0.45, 1.02], [1, 0.3]]];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.SplineCurve(shape[i].map(([z, r]) => new THREE.Vector2(r * r0, z))), geo = new THREE.LatheGeometry(c.getPoints(14), 28).rotateX(Math.PI / 2); geo.scale(1, 1, 1);
    // (lathe: y up -> z aft)
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { uAB: { value: 0 }, uDry: { value: 0 }, uTime: { value: 0 }, uLayer: { value: i / 2 }, uLen: { value: 1 }, uR: { value: r0 } }, vertexShader: VS, fragmentShader: FS_, ...ADD, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.renderOrder = 10; g.add(m); layers.push(m);
  }
  const d = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.ShaderMaterial({ uniforms: { uAB: { value: 0 }, uDry: { value: 0 }, uTime: { value: 0 } }, vertexShader: VS, fragmentShader: DISC, ...ADD })); d.renderOrder = 9; g.userData = { layers, disc: d }; return g;
}

export class FighterAircraft {
  constructor({ scene, renderer, world, fm, quality }, cfg) {
    Object.assign(this, { scene, renderer, world, fm, quality, cfg }); this.root = new THREE.Group(); this.root.name = cfg.id; this.body = new THREE.Group(); this.root.add(this.body);
    this.eye = new THREE.Vector3(...fm.spec.pilotEye); this.inside = false; this.fx = []; this.dot = dotTex(0.35); this.smokeTex = dotTex(0.6); this.v = { ...cfg.fixed }; this.sm = {}; this.probePos = 0; this.air = true;
  }
  // model frame -> body frame
  at(p) { return new THREE.Vector3(p[0], p[1] - this.cfg.cg[1], p[2] - this.cfg.cg[2]); }

  async load(progress = () => {}) {
    const C = this.cfg, v = this.v, set = (p, x = 0) => { if (!(p in v)) v[p] = x; }; let k0 = 0, k1 = 0; const part = () => progress(k0 * 0.35 + k1 * 0.65, `${C.name} yükleniyor…`);
    for (let i = 0; i < 3; i++) for (const p of ['position-norm', 'compression-norm', 'rollspeed-ms']) set(`gear/gear${i ? `[${i}]` : ''}/${p}`, p === 'position-norm' ? 1 : 0);
    for (const p of ['canopy/position-norm', 'gear/tailhook/position-norm', 'surface-positions/speedbrake-pos-norm', 'surface-positions/flap-pos-norm', 'controls/flight/NWS', ...(C.props || []), ...(C.nozzleProp || []), ...Object.values(C.surf).map((s) => s[0])]) set(p.replace(/\[0\]/g, ''));
    const glass = new THREE.MeshStandardMaterial({ name: 'glass_out', color: C.glassColor ?? 0x05070a, metalness: 0, roughness: 0.05, side: THREE.DoubleSide, ...ADD }); glass.userData = { noWorld: true, order: 6 };
    this.glassIn = new THREE.MeshBasicMaterial({ color: new THREE.Color(...(C.tintIn || [0.95, 0.965, 0.955])), side: THREE.DoubleSide, ...MUL }); this.glassTint = new THREE.MeshBasicMaterial({ color: new THREE.Color(...(C.tintOut || [0.72, 0.77, 0.78])), side: THREE.DoubleSide, ...MUL }); this.glassOut = glass;
    const hook = (m, name, rig, obj) => { if (C.glass?.test(name)) return glass; let r = C.paint?.(m, name, rig, obj); if (r === null) return null; r ||= m; if (r.map) r.map.anisotropy = 8; if (!r.userData.setup) { r.userData.setup = 1; this.world.setupMaterial?.(r); } return r; };
    const rig = (this.rig = new FGRig({ name: C.id, bind: (n) => (n in v ? () => v[n] : undefined), shadows: true, hook }));
    const stores = Object.values(C.stores || {}).flat(), keep = stores.length ? new RegExp(stores.map((r) => r.source).join('|')) : null;
    const pit = C.pit?.(this, (k) => { k1 = k; part(); }).catch((e) => { console.error(`${C.name} cockpit`, e); return null; });
    await rig.load(C.url, { offset: C.cg.map((x) => -x), drop: C.drop, keep, own: (key) => (C.pilot?.test(key) ? 'pilot' : keep?.test(key) ? key : null), onProgress: (k) => { k0 = k; part(); } }); this.model = rig.group; this.body.add(rig.group);
    if (rig.unknown.size) console.log(`${C.name}: properties without a source`, [...rig.unknown].join(', '));
    for (const me of rig.meshes) if (me.material === glass) { const t = me.clone(); t.material = this.glassTint; t.renderOrder = 5; t.raycast = () => {}; t.castShadow = me.castShadow = t.receiveShadow = false; rig.group.add(t); (this.tints ||= []).push(t); (this.glasses ||= []).push(me); }
    this._measure(); this._buildFx(); this.showStores({ ir: 99, rdr: 99, bomb: C.stores?.rack ? 0 : 99 });
    this.cockpit = (await pit) || null; if (this.cockpit) { this.cockpit.group.visible = false; if (!this.cockpit.group.parent) this.body.add(this.cockpit.group); }
    this.scene.add(this.root); progress(1, `${C.name} hazır`); return this;
  }

  // ---- degrees and direction of every control surface, stroke and rolling direction of the wheels, from the model itself
  _measure() {
    const rig = this.rig, v = this.v, pose = (p, x, o, pt) => { const k = v[p]; v[p] = x; rig.update(0); const r = { m: o.part.M.clone(), q: rig.carry(o.part, pt.clone()) }; v[p] = k; return r; }; this.surf = {}; this.gearInfo = [];
    for (const [role, [prop0, re]] of Object.entries(this.cfg.surf)) {
      const o = rig.find(re)[0], p = prop0.replace(/\[0\]/g, ''); if (!o?.part) { console.warn(`${this.cfg.name}: no part for ${role}`); continue; }
      const c = o.box.getCenter(new THREE.Vector3()); c.z = o.box.max.z; const a = pose(p, 0, o, c), b = pose(p, 1, o, c), rel = b.m.multiply(a.m.clone().invert()), q = new THREE.Quaternion().setFromRotationMatrix(rel), deg = (2 * Math.acos(Math.min(1, Math.abs(q.w)))) / DEG;
      const move = role.startsWith('rud') ? b.q.x - a.q.x : a.q.y - b.q.y; this.surf[role] = { p, k: deg > 0.5 ? (move >= 0 ? 1 : -1) / deg : 0, deg: deg * Math.sign(move) };
    }
    (this.cfg.gear || []).forEach((g, i) => {
      const o = rig.find(g.wheel)[0], n = `gear/gear${i ? `[${i}]` : ''}`, comp = g.comp || `${n}/compression-norm`, roll = g.roll || `${n}/rollspeed-ms`; if (!o?.part) return;
      const c = o.box.getCenter(new THREE.Vector3()), a = pose(comp, 0, o, c).q, b = pose(comp, 1, o, c).q, r = o.part.recs.find((x) => x.t === 'spin'), low = a.clone(); low.y -= (o.box.max.y - o.box.min.y) / 2;
      if (r) r.a = { ...r.a, f: -Math.sign(r.ax?.x || 1) * Math.abs(r.a.f ?? 1) }; // forward: the top of the tire goes to the nose
      this.gearInfo[i] = { comp, roll, stroke: Math.max(0.02, b.y - a.y), rpm: Math.abs(r?.a.f ?? 1), low: this.at(low.toArray()).toArray(), r: (o.box.max.y - o.box.min.y) / 2 }; // low: contact point with the leg hanging free (body frame)
    });
    rig.update(0);
  }

  _buildFx() {
    const C = this.cfg, add = (o) => (this.body.add(o), o), L = (color, p, size = 0.5) => { const s = add(new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, ...ADD }))); s.position.copy(this.at(p)); s.scale.setScalar(size); return s; };
    this.plumes = C.nozzles.map((n) => { const p = add(makePlume(n.r)), u = p.userData; p.position.copy(this.at(n.pos)); p.rotation.set(-(n.pitch || 0) * DEG, (n.yaw || 0) * DEG, 0); u.home = p.rotation.clone(); u.r = n.r; add(u.disc).position.copy(this.at([n.pos[0], n.pos[1], n.pos[2] - (n.deep ?? 1.1)])); u.disc.scale.setScalar(n.r * (n.disc ?? 0.86)); u.glow = L(0xff9a50, [n.pos[0], n.pos[1], n.pos[2] + 0.25]); return p; });
    this.abLight = add(new THREE.PointLight(0xff8a3a, 0, 50, 2)); this.abLight.position.copy(this.at([0, C.nozzles[0].pos[1], C.nozzles[0].pos[2] + 3]));
    this.lightsNav = C.nav.map((p, i) => L([0xff2a1a, 0x22ff55, 0xffffff][i], p, i === 2 ? 0.4 : 0.5)); this.strobes = (C.strobes || []).map((p) => L(C.strobeColor ?? 0xffffff, p, 1.1));
    this.landSpot = add(new THREE.SpotLight(0xfff4e0, 0, 300, 0.3, 0.7, 1)); this.landSpot.position.copy(this.at(C.land)); if (C.noseZ != null) this.landSpot.position.z = this.at([0, 0, C.noseZ]).z + 0.6; add(this.landSpot.target).position.copy(this.landSpot.position).add(_v.set(0, -7, -65));
    // vapour over the strakes, wing tip trails
    const V = C.vapor || { x: 1.2, y: 0.5, z: -3, dx: 0.35, dz: 0.95 };
    this.vapor = [-1, 1].map((sx) => { const g = add(new THREE.Group()); for (let i = 0; i < 8; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })); s.position.copy(this.at([sx * (V.x + i * (V.dx ?? 0.35)), V.y, V.z + i * (V.dz ?? 0.95)])); s.scale.setScalar(0.8 + i * 0.3); g.add(s); } return g; });
    this.tipTrail = [-1, 1].map((sx) => { const n = 60, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })); line.frustumCulled = false; this.scene.add(line); return { line, n, pts: [], tip: this.at([sx * C.tips[0], C.tips[1], C.tips[2]]), sx }; });
  }

  // ---- missiles: shown while they are on board (n = rounds left); station(kind, n) = where round n leaves (body frame), missile(kind) = the round
  showStores(n) { if (this.cfg.stores?.rack && !n.rack) n = { ...n, bomb: 0 }; for (const [kind, L] of Object.entries(this.cfg.stores || {})) L.forEach((re, i) => this.rig.hide(re, i < L.length - (n[kind] ?? 0))); }
  station(kind, left) { const L = this.cfg.stores?.[kind]; if (!L?.length) return null; const re = L[clamp(L.length - 1 - left, 0, L.length - 1)]; (this._st ||= {}); return (this._st[re.source] ||= this.at(this.rig.box(re).getCenter(new THREE.Vector3()).toArray())).clone(); }
  missile(kind) { const L = this.cfg.stores?.[kind]; if (!L?.length) return null; return ((this._ms ||= {})[kind] ||= this.rig.copy(L[0])); }

  reset() { for (const f of this.fx) this.scene.remove(f.s); this.fx = []; this.boom = false; for (const t of this.tipTrail) t.pts = []; this.model.visible = true; }

  setInterior(inside) {
    this.inside = inside; for (const t of this.tints || []) t.visible = !inside; for (const g of this.glasses || []) { g.material = inside ? this.glassIn : this.glassOut; }
    if (this.cfg.pilot) this.rig.hide(this.cfg.pilot, inside); this.cockpit?.setInside?.(inside); this.cfg.setInside?.(this, inside);
  }

  // s: see acState() in main.js
  update(dt, s) {
    const fm = this.fm, C = this.cfg, v = this.v, t = s.simTime, sm = this.sm; this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]); this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const ease = (k, x, r) => (sm[k] = sm[k] === undefined ? x : sm[k] + clamp(x - sm[k], -r * dt, r * dt)); this.ease = ease;
    // ---- gear, hook, canopy, flight controls
    for (let i = 0; i < 3; i++) {
      const G = this.gearInfo[i], st = fm.gearState?.[i], n = `gear/gear${i ? `[${i}]` : ''}`; v[`${n}/position-norm`] = clamp(s.gearPos, 0, 1); if (!G) continue;
      v[G.comp] = ease('c' + i, clamp((st?.compression || 0) / G.stroke, 0, 1), 6); v[G.roll] = ((st?.omega || 0) * 9.549) / G.rpm;
    }
    v['controls/flight/NWS'] = s.onGround ? clamp((fm._steer || 0) / ((C.nwsDeg || 45) * DEG), -1, 1) * (C.nwsSign ?? 1) : 0;
    v['gear/tailhook/position-norm'] = (s.hookPos || 0) * (C.hookNorm ?? 1); v['canopy/position-norm'] = s.canopy || 0; v['surface-positions/speedbrake-pos-norm'] = s.sb || 0; v['surface-positions/flap-pos-norm'] = s.flap || 0;
    const set = (role, deg) => { const S = this.surf[role]; if (S) v[S.p] = deg * S.k; }; C.law(set, fm.surf, s, fm, this);
    const noz = clamp(s.nozzle ?? 0, 0, 1); for (const p of C.nozzleProp || []) v[p.replace(/\[0\]/g, '')] = noz; C.values?.(v, s, fm, dt, this); this.rig.update(dt);
    // ---- burners
    const ab = s.abLit ? s.ab : 0, dry = C.cold ? 0 : clamp((s.n2 - 70) / 30, 0, 1), len = 1.4 + ab * (C.plumeLen ?? 7.5), tvc = s.fcs?.tvc || 0;
    for (const p of this.plumes) {
      const u = p.userData, k = 0.8 + 0.28 * noz; p.scale.set(k, k, len); p.rotation.x = u.home.x - (C.tvc ? tvc : 0); p.visible = ab > 0.005 || dry > 0.02; u.disc.visible = p.visible;
      for (const m of [...u.layers, u.disc]) { const q = m.material.uniforms; q.uAB.value = clamp(ab * 1.4, 0, 1); q.uDry.value = dry; q.uTime.value = t; if (q.uLen) q.uLen.value = len; }
      u.glow.material.opacity = clamp(ab * 0.75 + dry * (s.night ? 0.25 : 0.03), 0, 1); u.glow.scale.setScalar(u.r * (2.2 + ab * 2.2));
    }
    this.abLight.intensity = ab * (s.night ? 90 : 25) * (0.9 + 0.1 * Math.random());
    // ---- lights
    for (const l of this.lightsNav) { l.visible = !!s.lights; l.material.opacity = s.night ? 1 : 0.55; } const flash = t % 1.2 < 0.06; for (const l of this.strobes) l.visible = !!s.lights && flash;
    this.landSpot.intensity = s.landLight ? (s.night ? 160 : 47) : 0; // (decay 1: the main beam lies far ahead, the runway right in front of the nose is not burnt out)
    // ---- vapour, tip trails
    const a = s.fcs?.alpha ?? 0, nz = s.fcs?.nzF ?? 1, sp = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]), vap = fm.onGround ? 0 : clamp((a - 12) / 9, 0, 1) * clamp((sp - 70) / 60, 0, 1) * clamp(1.3 - fm.pos[1] / 6000, 0, 1);
    for (const g of this.vapor) g.children.forEach((q, i) => { q.material.opacity = vap * (0.3 - i * 0.025) * (0.85 + 0.15 * Math.sin(t * 30 + i)); q.material.rotation = t * 0.5 + i; });
    const vort = fm.onGround ? 0 : clamp((nz - 3.5) / 3, 0, 1) * clamp(1.4 - fm.pos[1] / 7000, 0, 1); this.root.updateMatrixWorld(true);
    for (const T of this.tipTrail) {
      const w = (C.tipPos?.(T, v, this) || _w.copy(T.tip)).clone().applyMatrix4(this.body.matrixWorld); T.pts.unshift(w); if (T.pts.length > T.n) T.pts.pop(); const A = T.line.geometry.attributes.position; for (let i = 0; i < T.n; i++) { const p = T.pts[Math.min(i, T.pts.length - 1)]; A.setXYZ(i, p.x, p.y, p.z); }
      A.needsUpdate = true; T.line.material.opacity += (vort * 0.55 - T.line.material.opacity) * Math.min(1, dt * 6); T.line.visible = T.line.material.opacity > 0.004;
    }
    if (fm.damage.destroyed && !this.boom && !this.noExplode && !s.paused) { this.boom = true; this._explode(); } if (this.fx.length) this._updateFx(dt);
    // the office is also drawn from outside when the camera is close (seen through the canopy)
    if (this.cockpit) { const g = this.cockpit.group; g.visible = this.inside || (s.camDist ?? 1e9) < (C.pitDist ?? 18); if (g.visible) this.cockpit.update(dt, s); }
  }

  _explode() {
    const p = new THREE.Vector3(...this.fm.pos), wet = this.fm.pos[1] < 3;
    for (let i = 0; i < 30; i++) {
      const fire = i < 16, s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, color: fire ? 0xffa040 : wet ? 0xeef4ff : 0x2b2b2b, transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: fire ? 1 : 0.7 }));
      s.position.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * 8, Math.random() * 3, (Math.random() - 0.5) * 8)); s.scale.setScalar(3); this.scene.add(s);
      this.fx.push({ s, fire, age: -Math.random() * (fire ? 0.2 : 1.2), life: fire ? 1.6 + Math.random() : 9 + Math.random() * 6, vel: new THREE.Vector3((Math.random() - 0.5) * 8, fire ? 4 + Math.random() * 6 : 2 + Math.random() * 3, (Math.random() - 0.5) * 8), grow: fire ? 10 : 4.5 });
    }
    this.model.visible = !wet;
  }
  _updateFx(dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.age += dt; if (f.age < 0) { f.s.visible = false; continue; } f.s.visible = true; const k = f.age / f.life; if (k >= 1) { this.scene.remove(f.s); this.fx.splice(i, 1); continue; }
      f.s.position.addScaledVector(f.vel, dt); f.vel.multiplyScalar(1 - dt * 0.6); f.s.scale.setScalar(3 + f.grow * Math.sqrt(f.age) * 2); f.s.material.opacity = (f.fire ? 1 - k : 0.7 * (1 - k)) * (f.fire ? 1 : Math.min(1, f.age * 2));
    }
  }
}
