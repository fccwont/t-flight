// Arcade air combat for the F-22 page (War Thunder-like game layer). Everything here is invented for gameplay — the
// weapon names, numbers and behaviour do not describe any real weapon.
//  - weapons: KM-2 (short range, heat seeking), OM-7 (medium range, radar guided), 20 mm gun with tracers
//  - AI "bandits" (the same airframe, aggressor paint): pursue, shoot back, break + drop flares when a missile comes
//  - countermeasures (flares + chaff), damage / kills, waves, rearm when stopped on the ground or the deck
//  - screen overlay: target brackets, off-screen arrows, seeker circle, lock, gun lead marker, missile warning,
//    weapon panel, kill feed
// Missiles: point mass, motor + drag + gravity, proportional navigation limited by the available g, proximity fuze.
import * as THREE from 'three';
import { EnemyBases } from './bases.js';
import { DropZones, DZ_GOOD } from './airdrop.js';
import { ReconSites } from './recon.js';
import { FIGHTERS } from './roster.js';
import { tag, tagAt } from './tags.js';

const G = 9.81, DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rhoAt = (y) => (window.FS?.airDensity ? window.FS.airDensity(Math.max(0, y)) : 1.225 * Math.exp(-y / 8500));
const rnd = (a, b) => a + Math.random() * (b - a);

export const WEAPONS = {
  ir: { id: 'ir', name: 'KM-2', kind: 'kısa menzil · ısı', max: 2, burn: 2.4, thrust: 290, drag: 1.0e-4, maxG: 40, life: 22, fuze: 9, nav: 4, gimbal: 55, seekFov: 2.8, range: 7500, rmin: 300 },
  rdr: { id: 'rdr', name: 'OM-7', kind: 'orta menzil · radar', max: 6, burn: 6, thrust: 210, drag: 0.7e-4, maxG: 32, life: 80, fuze: 13, nav: 3.5, gimbal: 65, range: 36000, rmin: 900, active: 9000 },
  gun: { id: 'gun', name: 'TOP', kind: '20 mm', max: 480, muzzle: 1050, rate: 100, spread: 0.0022, dmg: 9 },
  // B-2: free-fall bombs (made up)
  bomb: { id: 'bomb', name: 'GB-500', kind: 'serbest düşüşlü bomba', max: 24, drag: 8e-5, radius: 48, dmg: 170, interval: 0.22 },
  // A400M: parachute supply pallets out of the cargo ramp
  cargo: { id: 'cargo', name: 'PALET', kind: 'paraşütlü ikmal', max: 6, interval: 1.4, mass: 2000 },
  // SR-71: reconnaissance cameras (unlimited film)
  cam: { id: 'cam', name: 'KAMERA', kind: 'keşif sensörleri', max: 1 },
};
const BOMB_K = WEAPONS.bomb.drag;
const ORDER = ['ir', 'rdr', 'gun'];
const CM_MAX = 60;
// difficulty: wave size, bandit g limit, bandit missiles, gun accuracy (rad), chance a player flare decoys a bandit
// missile, chance a bandit flare decoys a player missile
const LEVELS = {
  easy: { n: 2, gMax: 5.5, missiles: 0, gunAcc: 0.014, cmP: 0.5, theirCm: 0.12, name: 'Kolay' },
  normal: { n: 3, gMax: 7, missiles: 2, gunAcc: 0.008, cmP: 0.36, theirCm: 0.2, name: 'Orta' },
  hard: { n: 4, gMax: 8.5, missiles: 4, gunAcc: 0.005, cmP: 0.25, theirCm: 0.3, name: 'Zor' },
};

// ---------- textures ----------
function puffTex() {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * S * 0.24;
    const px = S / 2 + Math.cos(a) * r, py = S / 2 + Math.sin(a) * r, rr = rnd(S * 0.1, S * 0.24);
    const g = x.createRadialGradient(px, py, 0, px, py, rr);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, S, S);
  }
  // soft round edge
  x.globalCompositeOperation = 'destination-in';
  const m = x.createRadialGradient(S / 2, S / 2, S * 0.18, S / 2, S / 2, S / 2);
  m.addColorStop(0, 'rgba(0,0,0,1)');
  m.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = m;
  x.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function glowTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// ---------- particles: one Points draw per blend mode, CPU simulated ----------
const P_VS = /* glsl */ `
  attribute vec4 aCol;
  attribute vec2 aSize;
  uniform float uScale, uMax;
  varying vec4 vCol;
  varying float vRot;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float d = max(0.1, -mv.z);
    vCol = aCol;
    // fade puffs the camera flies through instead of filling the screen
    vCol.a *= clamp((d - 0.5) / (aSize.x * 0.8 + 0.5), 0.0, 1.0);
    vRot = aSize.y;
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min(aSize.x * uScale / d, uMax);
    #include <logdepthbuf_vertex>
  }`;
const P_FS = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 uLight;
  varying vec4 vCol;
  varying float vRot;
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    vec2 c = gl_PointCoord - 0.5;
    float s = sin(vRot), k = cos(vRot);
    c = mat2(k, -s, s, k) * c + 0.5;
    float a = texture2D(map, c).a * vCol.a;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vCol.rgb * uLight, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

class Particles {
  constructor(scene, max, additive, tex) {
    this.max = max;
    this.n = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max * 2);
    this.vel = new Float32Array(max * 3);
    this.c0 = new Float32Array(max * 3);
    this.c1 = new Float32Array(max * 3);
    // per particle: age, life, s0, s1, a0, drag, lift, spin
    this.p = new Float32Array(max * 8);
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aCol', this.aCol);
    geo.setAttribute('aSize', this.aSize);
    geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, uScale: { value: 800 }, uMax: { value: 600 }, uLight: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: P_VS, fragmentShader: P_FS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 13 : 12;
    scene.add(this.points);
  }
  // c0 -> c1 colour over the life (linear RGB, may be > 1 for bloom)
  spawn(x, y, z, vx, vy, vz, life, s0, s1, a0, c0, c1 = c0, drag = 0, lift = 0) {
    let i = this.n;
    if (i >= this.max) i = (Math.random() * this.max) | 0; // full: overwrite a random one
    else this.n++;
    const i3 = i * 3, i8 = i * 8;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.c0[i3] = c0[0]; this.c0[i3 + 1] = c0[1]; this.c0[i3 + 2] = c0[2];
    this.c1[i3] = c1[0]; this.c1[i3 + 1] = c1[1]; this.c1[i3 + 2] = c1[2];
    const p = this.p;
    p[i8] = 0; p[i8 + 1] = life; p[i8 + 2] = s0; p[i8 + 3] = s1; p[i8 + 4] = a0; p[i8 + 5] = drag; p[i8 + 6] = lift; p[i8 + 7] = rnd(-0.6, 0.6);
    this.size[i * 2 + 1] = Math.random() * 6.28;
    this.col[i * 4 + 3] = 0;
  }
  _move(d, s) {
    const d3 = d * 3, s3 = s * 3;
    for (let k = 0; k < 3; k++) { this.pos[d3 + k] = this.pos[s3 + k]; this.vel[d3 + k] = this.vel[s3 + k]; this.c0[d3 + k] = this.c0[s3 + k]; this.c1[d3 + k] = this.c1[s3 + k]; }
    for (let k = 0; k < 8; k++) this.p[d * 8 + k] = this.p[s * 8 + k];
    for (let k = 0; k < 4; k++) this.col[d * 4 + k] = this.col[s * 4 + k];
    this.size[d * 2] = this.size[s * 2]; this.size[d * 2 + 1] = this.size[s * 2 + 1];
  }
  update(dt) {
    const P = this.p, pos = this.pos, vel = this.vel, col = this.col, size = this.size;
    let i = 0;
    while (i < this.n) {
      const i8 = i * 8;
      const age = (P[i8] += dt), life = P[i8 + 1];
      if (age >= life) { this.n--; if (i < this.n) this._move(i, this.n); continue; }
      const k = age / life, i3 = i * 3;
      const dr = Math.max(0, 1 - P[i8 + 5] * dt);
      vel[i3] *= dr; vel[i3 + 1] = vel[i3 + 1] * dr + P[i8 + 6] * dt; vel[i3 + 2] *= dr;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt;
      const e = 1 - (1 - k) * (1 - k);
      size[i * 2] = P[i8 + 2] + (P[i8 + 3] - P[i8 + 2]) * e;
      size[i * 2 + 1] += P[i8 + 7] * dt;
      col[i * 4] = this.c0[i3] + (this.c1[i3] - this.c0[i3]) * k;
      col[i * 4 + 1] = this.c0[i3 + 1] + (this.c1[i3 + 1] - this.c0[i3 + 1]) * k;
      col[i * 4 + 2] = this.c0[i3 + 2] + (this.c1[i3 + 2] - this.c0[i3 + 2]) * k;
      col[i * 4 + 3] = life < 0.1 ? P[i8 + 4] : P[i8 + 4] * Math.min(1, age * 12) * Math.pow(1 - k, 1.4); // very short ones (flashes, tracer heads): full
      i++;
    }
    this.points.geometry.setDrawRange(0, this.n);
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = true;
  }
  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }
}

// ---------- the combat layer ----------
export class Combat {
  constructor({ scene, world, fm, ac, camera, renderer, sound, settings, canvas, bomber = false, airlift = false, recon = false }) {
    Object.assign(this, { scene, world, fm, ac, camera, renderer, sound, settings, bomber, airlift, recon });
    this.order = recon ? ['cam'] : airlift ? ['cargo'] : bomber ? ['bomb'] : ORDER;
    this.bombs = [];
    this.cv = canvas;
    this.g = canvas.getContext('2d', { willReadFrequently: false });
    this.smoke = new Particles(scene, 14000, false, puffTex());
    this.hot = new Particles(scene, 5000, true, glowTex());
    this.glowTex = this.hot.mat.uniforms.map.value;
    // tracers: short additive line segments
    const N = 600;
    const tg = new THREE.BufferGeometry();
    this.trPos = new Float32Array(N * 6);
    this.trCol = new Float32Array(N * 6);
    tg.setAttribute('position', new THREE.BufferAttribute(this.trPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('color', new THREE.BufferAttribute(this.trCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracers = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tracers.frustumCulled = false;
    this.tracers.renderOrder = 14;
    this.trMax = N;
    scene.add(this.tracers);
    // one flash light, moved to the newest nearby explosion
    this.flash = new THREE.PointLight(0xffa860, 0, 900, 1.6);
    scene.add(this.flash);
    this.me = { name: 'Sen', pos: new THREE.Vector3(), vel: new THREE.Vector3(), fwd: new THREE.Vector3(), alive: true, hp: 100, isPlayer: true };
    this.bandits = [];
    this.missiles = [];
    this.bullets = [];
    this.flares = [];
    this.feed = [];
    this.tones = {};
    this.sel = recon ? 'cam' : airlift ? 'cargo' : bomber ? 'bomb' : 'ir';
    this.wind = [0, 0, 0];
    this.ammo = this._full();
    this.cm = CM_MAX;
    this.kills = 0;
    this.wave = 0;
    this.waveT = 6;
    this.lock = null; // radar lock
    this.seeker = null; // KM-2 seeker lock
    this.trigger = false;
    this.gunAcc = 0;
    this.bayT = 0;
    this.hitT = 0;
    this.killT = 0;
    this.dmgT = 0;
    this.rearmT = 0;
    this.cmQueue = 0;
    this.time = 0;
    this._v = new THREE.Vector3(); this._v2 = new THREE.Vector3(); this._v3 = new THREE.Vector3(); this._v4 = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._m = new THREE.Matrix4();
  }

  // (net: multiplayer, sim/net/multiplayer.js: the other players take the place of the AI aircraft)
  get level() { return LEVELS[this.settings.combat] || (this.net ? LEVELS.normal : null); }
  get active() { return !!this.level; }

  // bomb load: the aircraft's bays decide (B-2: 2 x 12 rounds, F-117: 2 x 2)
  get bombMax() { return this.ac.bombBay?.max ?? WEAPONS.bomb.max; }
  _full() { const L = this.load || {}; return { ir: L.ir ?? WEAPONS.ir.max, rdr: L.rdr ?? WEAPONS.rdr.max, gun: L.gun ?? WEAPONS.gun.max, bomb: this.bombMax, cargo: WEAPONS.cargo.max, cam: 1 }; }

  // ---------- assets taken from the loaded F-22 / the B-2 targets ----------
  async init(progress) {
    if (this.recon || this.airlift || this.bomber) this.missileTpl = this._plainMissile(); // (missiles of other players)
    if (this.recon) {
      this.bases = new ReconSites({ scene: this.scene, world: this.world, combat: this });
      await this.bases.build(progress);
      return;
    }
    if (this.airlift) {
      this.bases = new DropZones({ scene: this.scene, world: this.world, combat: this });
      await this.bases.build(progress);
      return;
    }
    if (this.bomber) {
      this._bombTemplate();
      this.bases = new EnemyBases({ scene: this.scene, world: this.world, combat: this });
      await this.bases.build(progress);
      return;
    }
    if (this.ac.missile) { await this._initFighter(); return; }
    const ac = this.ac, model = ac.model;
    ac.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(ac.body.matrixWorld).invert();
    // missile: the side-bay missile meshes of the model (Rocket_*), in the body frame, nose = -Z
    const sideMeshes = [[], []]; // model +X = left
    model.traverse((o) => { if (o.isMesh && /^Rocket_/.test(o.material?.name || '')) { o.geometry.computeBoundingBox(); const c = o.geometry.boundingBox.getCenter(new THREE.Vector3()); sideMeshes[c.x > 0 ? 0 : 1].push(o); } });
    this.bayMissiles = sideMeshes;
    const tpl = new THREE.Group();
    if (sideMeshes[0].length) {
      for (const o of sideMeshes[0]) {
        const m = new THREE.Mesh(o.geometry, o.material);
        m.matrixAutoUpdate = false;
        m.matrix.multiplyMatrices(inv, o.matrixWorld);
        tpl.add(m);
      }
      const box = new THREE.Box3().setFromObject(tpl), c = box.getCenter(new THREE.Vector3());
      for (const m of tpl.children) m.matrix.premultiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
      this.bayPoint = [c.clone(), c.clone().setX(-c.x)]; // body positions of the two side-bay rounds
    } else {
      tpl.add(this._plainMissile());
      this.bayPoint = [new THREE.Vector3(-1.2, -0.15, -2.1), new THREE.Vector3(1.2, -0.15, -2.1)];
    }
    tpl.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.missileTpl = tpl;
    // bandit airframe: a clone of the jet with the gear and bays up, aggressor paint (darker blue-grey)
    const keep = { g: ac.actGear.time, b: ac.actBay.time };
    ac.actGear.time = 0; ac.actBay.time = 7.92;
    ac.mixer.update(0);
    this.banditTpl = model.clone(true);
    ac.actGear.time = keep.g; ac.actBay.time = keep.b;
    ac.mixer.update(0);
    const paint = new Map();
    this.banditTpl.traverse((o) => {
      if (/^Circle_47/.test(o.name)) o.visible = false; // boarding ladder
      if (!o.isMesh) return;
      o.castShadow = true;
      if (/^(Body|Body_1|Body\.001|Tail|Body_cabin)$/.test(o.material?.name || '')) {
        if (!paint.has(o.material)) { const m = o.material.clone(); m.color.multiply(new THREE.Color(0.62, 0.68, 0.78)); paint.set(o.material, m); }
        o.material = paint.get(o.material);
      }
    });
  }

  // fighters on the common base (fighter.js): their own missiles leave rails and pylons, the opponents fly another type
  async _initFighter() {
    const ac = this.ac, C = ac.cfg, foe = FIGHTERS[C.id]?.foe || 'f22'; this.ft = ac; this.load = { ir: C.stores?.ir?.length ?? 2, rdr: C.stores?.rdr?.length ?? 4, gun: C.gunRounds ?? WEAPONS.gun.max }; this.gunPos = C.gun ? ac.at(C.gun) : null;
    const round = (k) => { const g = ac.missile(k); return g?.children.length ? g : this._plainMissile(); }; this.tpl = { ir: round('ir'), rdr: round('rdr') }; this.missileTpl = this.tpl.rdr; this.ammo = this._full(); this._bayMeshes();
    this.banditTpl = new THREE.Group(); this.foeGlow = FIGHTERS[foe]?.glow || window.FS.F22.engines.map((e) => [e.pos[0], e.pos[1], 5.9]);
    try {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]), g = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL(`../../assets/ui/fly/${foe}.glb`, import.meta.url).href)).scene;
      g.traverse((o) => { if (!o.isMesh) return; o.castShadow = !o.material.transparent; this.world.setupMaterial?.(o.material); if (foe === 'f22' && /^(Body|Body_1|Body\.001|Tail|Body_cabin)$/.test(o.material.name || '')) o.material.color.multiply(new THREE.Color(0.62, 0.68, 0.78)); }); this.banditTpl = g;
    } catch (e) { console.warn('opponent model', foe, e); }
  }

  _plainMissile() {
    const pts = [[0, -1.5], [0.08, -1.35], [0.085, 1.4], [0.06, 1.5], [0, 1.5]].map(([r, y]) => new THREE.Vector2(r, y));
    return new THREE.Mesh(new THREE.LatheGeometry(pts, 16).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8dbdf, roughness: 0.5, metalness: 0.3 }));
  }

  // ---------- multiplayer: what the other players do. Only the shooter's computer decides on hits ----------
  netMissile(b, w, target) {
    if (!b.alive || !this.missileTpl) return;
    const q = b.root.quaternion, W = WEAPONS[w];
    const m = this._launch(W, new THREE.Vector3(0, -1, -1).applyQuaternion(q).add(b.pos), b.vel.clone().add(new THREE.Vector3(0, -6, 0).applyQuaternion(q)), b.fwd.clone(), target, b);
    m.ghost = true;
  }
  netFlare(b) { if (b.alive) this._dropFlare(b, 0.36); }
  netGun(b, dt) {
    const W = WEAPONS.gun; b.gunAcc = Math.min(6, (b.gunAcc || 0) + dt * W.rate / 3); // (tracers only: every third round)
    const mz = new THREE.Vector3(1.05, 0.55, -4.6).applyQuaternion(b.root.quaternion).add(b.pos);
    while (b.gunAcc >= 1) {
      b.gunAcc -= 1;
      const v = b.fwd.clone().add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(W.spread)).normalize().multiplyScalar(W.muzzle).add(b.vel);
      this.bullets.push({ pos: mz.clone().addScaledVector(v, Math.random() / 60), vel: v, t: 0, owner: b, ghost: true, tracer: true, col: [1.0, 0.45, 0.25] });
    }
    this.hot.spawn(mz.x, mz.y, mz.z, b.vel.x, b.vel.y, b.vel.z, 0.05, 1.2, 2.2, 1, [6, 4, 1.6], [3, 1.2, 0.2]);
  }

  // ---------- control ----------
  reset() {
    for (const b of this.bandits) this.scene.remove(b.root);
    for (const m of this.missiles) this.scene.remove(m.mesh);
    for (const b of this.bombs) this.scene.remove(b.mesh);
    this.bandits = []; this.missiles = []; this.bullets = []; this.flares = []; this.feed = []; this.bombs = [];
    this.bases?.reset();
    this.smoke.clear(); this.hot.clear();
    this.ammo = this._full();
    this.cm = CM_MAX;
    this.me.hp = 100; this.me.alive = true;
    this.kills = 0; this.wave = 0;
    this.waveT = this.settings.start === 'fight' ? 6 : this.settings.start === 'aar' ? 1e9 : 40; // other starts: time to climb out first (none while refuelling)
    this.lock = this.seeker = null;
    this.trigger = false; this.bayT = 0; this.cmQueue = 0;
    this._bayMeshes();
  }
  cycle() {
    this.sel = this.order[(this.order.indexOf(this.sel) + 1) % this.order.length];
    this.seeker = null;
    this.sound.click();
    return `${WEAPONS[this.sel].name} · ${WEAPONS[this.sel].kind}`;
  }
  // radar: next bandit in the 60 deg cone, sorted by angle off the nose
  nextTarget() {
    const list = this.bandits.filter((b) => b.alive && this._offNose(b.pos) < 60 && b.pos.distanceTo(this.me.pos) < 45000).sort((a, b) => this._offNose(a.pos) - this._offNose(b.pos));
    if (!list.length) { this.lock = null; return 'Radar: hedef yok'; }
    const i = list.indexOf(this.lock);
    this.lock = list[(i + 1) % list.length];
    this._beep(1400, 0.06, 2);
    return `Radar kilidi: ${this.lock.name}`;
  }
  countermeasures() {
    if (!this.me.alive) return;
    if (this.cm <= 0) { this._beep(300, 0.15); return; }
    this.cmQueue = Math.min(this.cmQueue + 4, this.cm); // a salvo of 4 over ~0.5 s
  }

  _bayMeshes() {
    // hide the side-bay rounds that have been fired (left first)
    if (this.ft) { this.ft.showStores(this.ammo); return; }
    if (!this.bayMissiles) return;
    const n = this.ammo.ir;
    this.bayMissiles[0].forEach((o) => (o.visible = n >= 2));
    this.bayMissiles[1].forEach((o) => (o.visible = n >= 1));
  }

  _offNose(p) {
    const d = this._v.copy(p).sub(this.me.pos).normalize();
    return Math.acos(clamp(d.dot(this.me.fwd), -1, 1)) / DEG;
  }

  // ---------- per-frame ----------
  update(dt, ctx) {
    const fm = this.fm, me = this.me;
    this.time += dt;
    me.pos.set(fm.pos[0], fm.pos[1], fm.pos[2]);
    me.vel.set(fm.vel[0], fm.vel[1], fm.vel[2]);
    this._q.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    me.fwd.set(0, 0, -1).applyQuaternion(this._q);
    me.alive = !fm.crashed;
    const agl = ctx.agl;
    this.airborne = !fm.onGround && agl > 60;
    // visual light level of smoke (day / dusk / night)
    const night = this.world.isNight;
    const lv = night ? 0.09 : 1;
    this.smoke.mat.uniforms.uLight.value.setRGB(lv, lv * 0.99, lv * 0.97);
    const H = this.renderer.domElement.height, sc = H / (2 * Math.tan((this.camera.fov * DEG) / 2));
    this.smoke.mat.uniforms.uScale.value = this.hot.mat.uniforms.uScale.value = sc;
    this.smoke.mat.uniforms.uMax.value = this.hot.mat.uniforms.uMax.value = H * 0.7;
    if (ctx.wind) this.wind = ctx.wind;
    if (this.airlift) {
      // pallets on board: the ramp view and the aircraft mass
      this.ac.setCargo?.(this.ammo.cargo);
      this.fm.payloadDelta = -(WEAPONS.cargo.max - this.ammo.cargo) * WEAPONS.cargo.mass;
    }
    if (this.active && ctx.flying && this.airlift) {
      this._cargoRelease(dt);
      this._dispense(dt);
      this._rearm(dt);
    } else if (this.active && ctx.flying && this.recon) {
      this._rearm(dt);
    } else if (this.active && ctx.flying && this.bomber) {
      this._bombRelease(dt);
      this._rearm(dt);
    } else if (this.active && ctx.flying) {
      this._waves(dt);
      this._sensors(dt);
      this._gun(dt);
      this._dispense(dt);
      this._rearm(dt);
    }
    // the world keeps moving even with combat off (smoke clears, wrecks fall)
    for (const b of this.bandits) this._bandit(b, dt);
    this.bandits = this.bandits.filter((b) => { if (b.gone) this.scene.remove(b.root); return !b.gone; });
    this._missiles(dt);
    this._bombs(dt);
    this.bases?.update(dt, ctx);
    this._bullets(dt);
    this._flares(dt);
    // player damage smoke / fire
    if (me.hp < 55 || fm.crashed) {
      const n = fm.crashed ? 3 : 1, burn = me.hp < 30 || fm.crashed;
      for (let i = 0; i < n; i++) {
        const p = this._v.copy(me.fwd).multiplyScalar(-7 + rnd(-1, 1)).add(me.pos);
        if (fm.pos[1] > 2 && Math.random() < 0.8) this.smoke.spawn(p.x, p.y, p.z, me.vel.x * 0.1, me.vel.y * 0.1 + 1, me.vel.z * 0.1, rnd(5, 9), 2.5, burn ? 18 : 12, burn ? 0.55 : 0.35, burn ? [0.12, 0.12, 0.12] : [0.6, 0.6, 0.6], burn ? [0.25, 0.25, 0.25] : [0.75, 0.75, 0.75], 0.4, 1.2);
        if (burn && fm.pos[1] > 2) this.hot.spawn(p.x, p.y, p.z, me.vel.x * 0.7, me.vel.y * 0.7, me.vel.z * 0.7, rnd(0.2, 0.45), 3, 1.5, 1, [7, 3.2, 0.8], [1.2, 0.2, 0], 2);
      }
    }
    this.lastDt = Math.max(dt, 1 / 240);
    this._tracers();
    this.smoke.update(dt);
    this.hot.update(dt);
    // timers
    this.bayT = Math.max(0, this.bayT - dt);
    this.hitT = Math.max(0, this.hitT - dt);
    this.killT = Math.max(0, this.killT - dt);
    this.dmgT = Math.max(0, this.dmgT - dt);
    this.flash.intensity *= Math.exp(-dt * 9);
    // all bases down: new targets after a while
    if (this.missionT && (this.missionT -= dt) <= 0) { this.missionT = 0; this.bases.reset(); this._push(this.world.isEarth ? 'Yeni hedefler: eğitim hedefleri yeniden kuruldu' : 'Yeni hedefler: üsler yeniden kuruldu', 'info'); }
    for (const f of this.feed) f.t -= dt;
    this.feed = this.feed.filter((f) => f.t > 0);
    this._audio(dt, ctx);
  }

  // ---------- waves ----------
  _waves(dt) {
    if (this.net) return;
    const L = this.level;
    const alive = this.bandits.filter((b) => b.alive).length;
    if (alive || !this.airborne || !this.me.alive) return;
    if ((this.waveT -= dt) > 0) return;
    this.wave++;
    const n = Math.min(6, L.n + Math.floor((this.wave - 1) / 2));
    // ahead of the player, 16-22 km, at a sensible altitude
    // (turned toward the middle of the map when ahead would be off the edge)
    const h0 = Math.atan2(this.me.fwd.x, -this.me.fwd.z);
    const d = rnd(17000, 22000), alt = clamp(this.me.pos.y + rnd(-800, 1500), 2500, 9500);
    const hd = new THREE.Vector3(), side = new THREE.Vector3(), c = new THREE.Vector3();
    for (const off of [0, 25, -25, 50, -50, 80, -80, 115, -115, 150, -150, 180]) {
      const a = h0 + off * DEG;
      hd.set(Math.sin(a), 0, -Math.cos(a));
      side.set(-hd.z, 0, hd.x);
      c.copy(this.me.pos).addScaledVector(hd, d).addScaledVector(side, rnd(-3000, 3000));
      if (this.world.isEarth || (Math.abs(c.x) < 33000 && Math.abs(c.z) < 33000)) break;
    }
    for (let i = 0; i < n; i++) {
      const p = c.clone().addScaledVector(side, (i - (n - 1) / 2) * 900).add(new THREE.Vector3(0, 0, 0).addScaledVector(hd, (i % 2) * 600));
      p.y = alt + (i % 2) * 300;
      const v = this.me.pos.clone().sub(p).setY(0).normalize().multiplyScalar(250);
      this._spawnBandit(p, v, i);
    }
    this.waveT = 8;
    this._push(`DALGA ${this.wave} · ${n} haydut yaklaşıyor`, 'info');
  }

  _spawnBandit(pos, vel, i) {
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    const m = this.banditTpl.clone(true);
    body.add(m);
    // afterburner glow
    const glows = (this.foeGlow || this.fm.spec.engines.map((e) => [e.pos[0], e.pos[1], 5.9])).map((e) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff9a50, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.set(e[0], e[1], e[2]);
      s.scale.set(1.6, 1, 1);
      body.add(s);
      return s;
    });
    this.scene.add(root);
    const L = this.level;
    const b = {
      name: `Haydut ${(this.wave - 1) * 6 + i + 1}`,
      root, glows, pos: pos.clone(), vel: vel.clone(), up: new THREE.Vector3(0, 1, 0), fwd: vel.clone().normalize(),
      hp: 100, alive: true, dead: false, gone: false, cm: 30, missiles: L.missiles, gunCool: 0, msCool: rnd(8, 16), cmCool: 0,
      mode: 'attack', modeT: 0, ab: 0.4, spin: 0, deadT: 0, jink: rnd(0, 100), lastHitBy: null, id: i,
    };
    this.bandits.push(b);
    return b;
  }

  // ---------- sensors: radar lock + KM-2 seeker ----------
  _sensors(dt) {
    const me = this.me;
    // radar lock upkeep
    if (this.lock && (!this.lock.alive || this._offNose(this.lock.pos) > 62 || this.lock.pos.distanceTo(me.pos) > 48000)) { this.lock = null; this._beep(500, 0.12); }
    // auto-acquire with the radar weapon or the gun when nothing is locked
    if (!this.lock && (this.sel === 'rdr' || this.sel === 'gun') && me.alive) {
      let best = null, ba = 1e9;
      for (const b of this.bandits) {
        if (!b.alive) continue;
        const a = this._offNose(b.pos), d = b.pos.distanceTo(me.pos);
        if (a < 25 && d < 40000 && a < ba) { ba = a; best = b; }
      }
      if (best) { this.lock = best; this._beep(1400, 0.06, 2); }
    }
    // KM-2 seeker: searches a small circle on the nose (or slaved to the radar lock), then tracks
    const W = WEAPONS.ir;
    if (this.sel !== 'ir' || !this.ammo.ir || !me.alive) { this.seeker = null; return; }
    const range = (b) => {
      // tail aspect is easier to see (hot exhaust); burners make it easier still
      const los = this._v.copy(b.pos).sub(me.pos).normalize();
      const tail = clamp(los.dot(b.fwd), -1, 1); // 1 = looking at its tail
      return W.range * (0.5 + 0.35 * (tail + 1) / 2 + 0.15 * b.ab) * 1.1;
    };
    if (this.seeker) {
      const s = this.seeker, d = s.pos.distanceTo(me.pos);
      if (!s.alive) this.seeker = null;
      else if (this._offNose(s.pos) > 40 || d > range(s) * 1.15) { this.seeker = null; }
    }
    if (!this.seeker) {
      let best = null, ba = 1e9;
      for (const b of this.bandits) {
        if (!b.alive) continue;
        const a = this._offNose(b.pos), d = b.pos.distanceTo(me.pos);
        const fov = b === this.lock ? 30 : W.seekFov;
        if (a < fov && d < range(b) && a < ba) { ba = a; best = b; }
      }
      if (best) this.seeker = best;
    }
  }

  // ---------- firing ----------
  fire() {
    if (!this.active) return 'Muharebe kapalı — menüden zorluk seç';
    if (!this.me.alive) return null;
    if (this.recon) return this.bases.toggleCameras();
    if (this.airlift) return this._cargoKey();
    if (this.bomber) return this._bombKey();
    if (this.sel === 'gun') return null; // held: see _gun
    const W = WEAPONS[this.sel];
    if (!this.ammo[this.sel]) { this._beep(300, 0.15); return `${W.name} kalmadı — gemiye/piste in, dur: yeniden silahlan`; }
    if (this.fm.onGround) return 'Yerde silah kullanılamaz';
    let target = null, msg = '';
    if (this.sel === 'ir') { target = this.seeker; msg = target ? `${W.name} atıldı → ${target.name}` : `${W.name} atıldı (kilit yok)`; }
    else {
      if (!this.lock) { this._beep(300, 0.15); return 'Radar kilidi yok (Shift+Tab: hedef seç)'; }
      target = this.lock;
      msg = `${W.name} atıldı → ${target.name} · ${(target.pos.distanceTo(this.me.pos) / 1000).toFixed(1)} km`;
    }
    this.ammo[this.sel]--;
    // launch point: side bays for the KM-2 (left first), main bay for the OM-7
    let lp;
    if (this.ft) lp = this.ft.station(this.sel, this.ammo[this.sel]) || new THREE.Vector3(0, -1.2, 0); // from its rail or pylon
    else if (this.sel === 'ir') lp = this.bayPoint[this.ammo.ir === 1 ? 0 : 1].clone().add(new THREE.Vector3(0, -0.45, 0));
    else { const k = this.ammo.rdr; lp = new THREE.Vector3(((k % 3) - 1) * 0.55, -1.15, -1.2); }
    this._bayMeshes();
    this.bayT = 2.2;
    const pos = lp.applyQuaternion(this._q).add(this.me.pos);
    const eject = new THREE.Vector3(0, this.sel !== 'ir' ? -9 : this.ft ? -1 : -4, this.ft && this.sel === 'ir' ? -12 : 0).applyQuaternion(this._q);
    this._launch(W, pos, this.me.vel.clone().add(eject), this.me.fwd.clone(), target, this.me);
    this.net?.missile(W.id, target);
    this.sound.burst(1.4, 700, 0.45, 'bandpass', 0.5);
    return msg;
  }

  _launch(W, pos, vel, dir, target, owner) {
    const tpl = this.tpl?.[W.id] || this.missileTpl, bx = tpl.userData.box, mesh = tpl.clone(true);
    mesh.position.copy(pos);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffc080, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.set(0, 0, bx ? (bx.max.z - bx.min.z) / 2 - 0.15 : 1.3);
    glow.scale.setScalar(0);
    mesh.add(glow);
    this.scene.add(mesh);
    const m = { W, pos: pos.clone(), vel: vel.clone(), t: 0, target, owner, mesh, glow, trail: 0, dead: false, lastR: 1e9, ign: owner.isPlayer ? 0.28 : 0.12, active: !!W.active ? false : true };
    this.missiles.push(m);
    if (target?.isPlayer) { this._push(`${owner.name} füze attı!`, 'warn'); this.sound.say('missile', 2); }
    return m;
  }

  _gun(dt) {
    const W = WEAPONS.gun;
    const firing = (this.trigger || this.padTrigger) && this.sel === 'gun' && this.ammo.gun > 0 && this.me.alive && !this.fm.onGround;
    this.gunFiring = firing;
    if (!firing) { this.gunAcc = 0; return; }
    this.gunAcc += dt * W.rate;
    const muzzle = (this.gunPos ? this._v3.copy(this.gunPos) : this._v3.set(1.05, 0.55, -4.6)).applyQuaternion(this._q).add(this.me.pos);
    while (this.gunAcc >= 1 && this.ammo.gun > 0) {
      this.gunAcc -= 1;
      this.ammo.gun--;
      const d = this._v.copy(this.me.fwd);
      d.x += rnd(-1, 1) * W.spread; d.y += rnd(-1, 1) * W.spread; d.z += rnd(-1, 1) * W.spread;
      d.normalize();
      const v = d.multiplyScalar(W.muzzle).add(this.me.vel);
      this.bullets.push({ pos: muzzle.clone().addScaledVector(v, Math.random() / 120), vel: v.clone(), t: 0, owner: this.me, tracer: this.ammo.gun % 3 === 0, col: [1.0, 0.75, 0.35] });
    }
    // muzzle flash
    this.hot.spawn(muzzle.x, muzzle.y, muzzle.z, this.me.vel.x, this.me.vel.y, this.me.vel.z, 0.05, 1.2, 2.2, 1, [6, 4, 1.6], [3, 1.2, 0.2]);
  }

  _dispense(dt) {
    if (this.cmQueue <= 0) return;
    this.cmT = (this.cmT || 0) - dt;
    if (this.cmT > 0) return;
    this.cmT = 0.12;
    this.cmQueue--;
    this.cm--;
    this._dropFlare(this.me, this.level.cmP);
  }

  // a flare (+ chaff): may decoy missiles chasing the dropper
  _dropFlare(owner, p) {
    const q = owner.isPlayer ? this._q : owner.root.quaternion;
    const side = (this.flares.length % 2 ? 1 : -1);
    const v = new THREE.Vector3(side * rnd(12, 22), -rnd(10, 20), rnd(4, 10)).applyQuaternion(q).add(owner.vel);
    const pos = new THREE.Vector3(side * 1.4, -0.9, 3).applyQuaternion(q).add(owner.pos);
    const f = { pos, vel: v, t: 0, life: rnd(4, 5.2), alive: true, isFlare: true, owner, name: 'flare' };
    this.flares.push(f);
    for (const m of this.missiles) {
      if (m.dead || m.target !== owner) continue;
      const roll = Math.random();
      m.lastR = 1e9;
      if (m.W.id === 'ir' && roll < p) m.target = f; // seeker goes for the brighter flare
      else if (m.W.id === 'rdr' && roll < p * 0.6) m.target = { pos: owner.pos.clone(), vel: owner.vel.clone().multiplyScalar(0.2), alive: true, isChaff: true, t: 0, name: 'chaff' };
    }
    if (owner.isPlayer) this.net?.flare();
    if (owner.isPlayer) this.sound.burst(0.12, 1800, 0.12, 'bandpass', 2);
  }

  _rearm(dt) {
    const full = this.recon ? this.me.hp >= 100 : this.airlift ? this.ammo.cargo === WEAPONS.cargo.max && this.cm === CM_MAX && this.me.hp >= 100 : this.bomber ? this.ammo.bomb === this.bombMax && this.me.hp >= 100 : ((F) => this.ammo.ir === F.ir && this.ammo.rdr === F.rdr && this.ammo.gun === F.gun)(this._full()) && this.cm === CM_MAX && this.me.hp >= 100;
    const still = this.fm.onGround && Math.hypot(this.fm.vel[0], this.fm.vel[2]) < 2 && !this.fm.crashed;
    if (full || !still) { this.rearmT = 0; return; }
    if ((this.rearmT += dt) > 4) {
      this.ammo = this._full();
      this.cm = CM_MAX; this.me.hp = 100;
      this._bayMeshes();
      this.rearmT = 0;
      this._push(this.recon ? 'Onarıldı · yakıt ikmali' : this.airlift ? 'Paletler yüklendi · onarıldı' : 'Yeniden silahlandı · onarıldı', 'info');
    }
  }

  // ---------- AI ----------
  _bandit(b, dt) {
    const L = this.level || LEVELS.normal, me = this.me;
    if (b.dead) return this._wreck(b, dt);
    if (b.remote) return; // placed by the network
    const h = Math.min(dt, 1 / 30);
    const toMe = this._v.copy(me.pos).sub(b.pos), dist = toMe.length();
    // threat: a player missile guiding on me
    let threat = null;
    for (const m of this.missiles) if (!m.dead && m.target === b && m.pos.distanceTo(b.pos) < (m.W.id === 'rdr' ? 9000 : 5000)) { threat = m; break; }
    const engage = this.active && me.alive && this.airborne;
    b.mode = threat ? 'defend' : engage ? 'attack' : 'patrol';
    const want = this._v2;
    let gUse = L.gMax, spdT = 250;
    if (b.mode === 'defend') {
      // beam / break: turn perpendicular to the missile's line of sight and go down
      const los = this._v3.copy(b.pos).sub(threat.pos).normalize();
      want.crossVectors(los, new THREE.Vector3(0, 1, 0));
      if (want.dot(b.fwd) < 0) want.negate();
      want.y = -0.25;
      want.normalize();
      spdT = 320;
      if ((b.cmCool -= h) <= 0 && b.cm > 0 && threat.pos.distanceTo(b.pos) < 3500) { b.cmCool = 0.3; b.cm--; this._dropFlare(b, L.theirCm); }
    } else if (b.mode === 'attack') {
      // lead pursuit, with a slow weave so it is not a straight line
      const tl = clamp(dist / 900, 0, 2.5);
      want.copy(me.pos).addScaledVector(me.vel, tl).sub(b.pos).normalize();
      b.jink += h;
      if (dist > 2500) { const s = Math.sin(b.jink * 0.35 + b.id * 2); want.x += s * 0.18 * want.z; want.z -= s * 0.18 * want.x; want.normalize(); }
      spdT = dist > 4000 ? 360 + clamp((dist - 4000) / 200, 0, 60) : 240 + clamp(dist / 40, 0, 80);
      // spread out: avoid the other bandits
      for (const o of this.bandits) if (o !== b && o.alive) { const d = b.pos.distanceTo(o.pos); if (d < 500) want.addScaledVector(this._v3.copy(b.pos).sub(o.pos).normalize(), (500 - d) / 900); }
      want.normalize();
    } else {
      // patrol: wide orbit around the spot it is at
      b.anchor ||= b.pos.clone();
      const r = this._v3.copy(b.pos).sub(b.anchor).setY(0);
      want.set(-r.z, 0, r.x).normalize().addScaledVector(r.normalize(), -0.3 * clamp(r.length() / 6000, 0, 1)).normalize();
      if (!isFinite(want.x)) want.copy(b.fwd);
      spdT = 220;
      gUse = 3;
    }
    if (b.mode !== 'patrol') b.anchor = null;
    // terrain / altitude limits
    const gnd = Math.max(0, this.world.groundAt(b.pos.x, b.pos.z)?.height ?? 0);
    const agl = b.pos.y - gnd;
    if (agl < 900) want.y = Math.max(want.y, (900 - agl) / 700);
    if (b.pos.y > 12000) want.y = Math.min(want.y, -0.2);
    if (this.world.isEarth) { if (dist > 45000) want.addScaledVector(this._v3.copy(me.pos).sub(b.pos).setY(0).normalize(), 0.8); } // big map: the fight stays around the player
    else if (Math.abs(b.pos.x) > 38000 || Math.abs(b.pos.z) > 38000) want.addScaledVector(this._v3.set(-b.pos.x, 0, -b.pos.z).normalize(), 0.8);
    want.normalize();
    // turn toward it within the g limit (low speed -> less g)
    const spd = b.vel.length();
    const fwd = b.fwd.copy(b.vel).divideScalar(spd || 1);
    const ang = Math.acos(clamp(fwd.dot(want), -1, 1));
    const gAv = gUse * clamp(spd / 200, 0.4, 1);
    const maxTurn = (gAv * G / Math.max(spd, 80)) * h;
    const lat = this._v3.set(0, 0, 0);
    if (ang > 1e-4) {
      const ax = new THREE.Vector3().crossVectors(fwd, want).normalize();
      const turn = Math.min(ang, maxTurn);
      const nf = fwd.clone().applyAxisAngle(ax, turn);
      lat.copy(nf).sub(fwd).multiplyScalar(spd / h);
      fwd.copy(nf);
    }
    // energy: thrust toward the speed target, gravity along the path
    const acc = clamp(spdT - spd, -15, 22) - G * fwd.y * 0.7 - (ang > 0.3 ? 4 : 0);
    const ns = clamp(spd + acc * h, 130, 440);
    b.ab = clamp((spdT - spd) / 40 + (ang > 0.3 ? 0.5 : 0), 0, 1);
    b.vel.copy(fwd).multiplyScalar(ns);
    b.pos.addScaledVector(b.vel, h);
    // attitude: lift vector = turn acceleration + 1 g, rolled toward smoothly
    const lift = lat.add(this._v.set(0, G, 0));
    lift.addScaledVector(fwd, -lift.dot(fwd));
    if (lift.lengthSq() > 1e-6) {
      lift.normalize();
      b.up.lerp(lift, 1 - Math.exp(-h * 5)).addScaledVector(fwd, -b.up.dot(fwd)).normalize();
    }
    this._pose(b);
    for (const s of b.glows) { s.material.opacity = 0.25 + b.ab * 0.75; s.scale.set(1.4 + b.ab * 1.5, 0.9 + b.ab * 0.8, 1); }
    // crashed into the ground
    if (agl < 15) { this._kill(b, null, 'yere çakıldı'); b.pos.y = gnd + 2; this._explosion(b.pos, 1.4, gnd < 1); b.gone = true; return; }
    if (!engage || b.mode !== 'attack') return;
    // weapons: gun inside 900 m with the nose on, a heat missile from 1.5-5.5 km
    const off = Math.acos(clamp(fwd.dot(this._v.copy(me.pos).sub(b.pos).normalize()), -1, 1)) / DEG;
    b.gunCool -= h; b.msCool -= h;
    if (dist < 950 && off < 4 && b.gunCool <= 0) this._banditGun(b, L);
    // heat missiles only from outside the player's nose (no head-on shots: you get to see them coming)
    const aspect = this._v.copy(me.pos).sub(b.pos).normalize().dot(me.fwd);
    if (b.missiles > 0 && b.msCool <= 0 && dist > 1200 && dist < 4500 && off < 18 && aspect > -0.3) {
      b.missiles--;
      b.msCool = rnd(14, 24);
      const W = WEAPONS.ir;
      this._launch(W, b.pos.clone().addScaledVector(b.up, -1.2), b.vel.clone(), fwd.clone(), me, b);
    }
  }

  _pose(b) {
    const back = this._v.copy(b.fwd).negate(), right = new THREE.Vector3().crossVectors(b.up, back).normalize();
    const up = new THREE.Vector3().crossVectors(back, right);
    this._m.makeBasis(right, up, back);
    b.root.quaternion.setFromRotationMatrix(this._m);
    b.root.position.copy(b.pos);
  }

  _banditGun(b, L) {
    b.gunCool = 0.012;
    b.burst = (b.burst || 0) + 1;
    if (b.burst > 60) { b.burst = 0; b.gunCool = rnd(1.2, 2.5); }
    const W = WEAPONS.gun;
    const d = this._v.copy(this.me.pos).addScaledVector(this.me.vel, b.pos.distanceTo(this.me.pos) / W.muzzle).sub(b.pos).normalize();
    d.x += rnd(-1, 1) * L.gunAcc; d.y += rnd(-1, 1) * L.gunAcc; d.z += rnd(-1, 1) * L.gunAcc;
    d.normalize();
    const v = d.multiplyScalar(W.muzzle).add(b.vel);
    const p = b.pos.clone().addScaledVector(b.fwd, 6);
    this.bullets.push({ pos: p, vel: v, t: 0, owner: b, tracer: b.burst % 3 === 0, col: [1.0, 0.45, 0.3] });
  }

  _wreck(b, dt) {
    // falling, burning, spinning; explodes on the ground (or in the air after a while)
    b.deadT += dt;
    b.vel.y -= G * dt;
    b.vel.multiplyScalar(1 - dt * 0.12);
    b.pos.addScaledVector(b.vel, dt);
    b.spinA = (b.spinA || 0) + b.spin * dt;
    b.fwd.copy(b.vel).normalize();
    b.up.applyAxisAngle(b.fwd, b.spin * dt).addScaledVector(b.fwd, -b.up.dot(b.fwd)).normalize();
    this._pose(b);
    for (const s of b.glows) s.material.opacity = 0;
    for (let i = 0; i < 2; i++) {
      const p = b.pos;
      this.hot.spawn(p.x + rnd(-2, 2), p.y + rnd(-1, 1), p.z + rnd(-2, 2), b.vel.x * 0.6, b.vel.y * 0.6, b.vel.z * 0.6, rnd(0.25, 0.6), 4, 2, 1, [7, 3, 0.7], [1.5, 0.25, 0], 1.5);
      this.smoke.spawn(p.x, p.y, p.z, b.vel.x * 0.05, b.vel.y * 0.05 + 2, b.vel.z * 0.05, rnd(8, 13), 4, 26, 0.7, [0.06, 0.06, 0.06], [0.2, 0.2, 0.2], 0.5, 1);
    }
    const gnd = this.world.groundAt(b.pos.x, b.pos.z)?.height ?? 0;
    if (b.pos.y < Math.max(0, gnd) + 3 || b.deadT > 25) {
      b.pos.y = Math.max(b.pos.y, Math.max(0, gnd) + 2);
      this._explosion(b.pos, 1.5, gnd < 1);
      b.gone = true;
    }
  }

  _damage(b, dmg, by, how) {
    if (!b.alive) return;
    if (b.isPlayer) {
      dmg *= this.bomber || this.airlift ? 0.6 : 0.75; // arcade: the player survives a near miss
      b.hp -= dmg;
      this.dmgT = 0.6;
      this.sound.impact(Math.min(1, dmg / 60));
      if (b.hp <= 0) {
        b.hp = 0;
        this.fm._destroy?.(`${by?.name || 'Düşman'} tarafından vuruldun (${how})`);
        this._push(`${by?.name || 'Düşman'} seni düşürdü`, 'warn');
      } else if (dmg > 20) this._push(`Hasar aldın · gövde %${Math.round(b.hp)}`, 'warn');
      return;
    }
    if (b.remote) { // another player: their own computer takes the damage
      if (!by?.isPlayer || !this.net) return;
      this.hitT = 0.25; b.hp = Math.max(1, b.hp - dmg * 0.75);
      this.net.hit(b, dmg, how);
      return;
    }
    b.hp -= dmg;
    b.lastHitBy = by;
    if (by?.isPlayer) this.hitT = 0.25;
    if (b.hp <= 0) this._kill(b, by, how);
  }

  _kill(b, by, how) {
    if (!b.alive) return;
    b.alive = false;
    b.dead = true;
    b.spin = rnd(1.5, 3.5) * (Math.random() < 0.5 ? -1 : 1);
    b.vel.y -= 15;
    const killer = by || b.lastHitBy;
    if (this.lock === b) this.lock = null;
    if (this.seeker === b) this.seeker = null;
    if (killer?.isPlayer) {
      this.kills++;
      this.killT = 2;
      this._push(`${b.name} imha edildi · ${how}`, 'kill');
    } else this._push(`${b.name} ${how}`, 'info');
  }

  // ---------- B-2 bombs ----------
  _bombTemplate() {
    // a slim low-drag body with a yellow band and four tail fins (nose -Z)
    const pts = [[0, 1.15], [0.05, 1.12], [0.11, 1.0], [0.165, 0.72], [0.18, 0.35], [0.18, -0.45], [0.15, -0.8], [0.09, -1.05], [0.07, -1.12], [0, -1.12]].map(([r, y]) => new THREE.Vector2(r, y));
    const olive = new THREE.MeshStandardMaterial({ color: 0x4b5238, roughness: 0.55, metalness: 0.35 });
    const band = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.5, metalness: 0.2 });
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 20).rotateX(-Math.PI / 2), olive));
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.183, 0.183, 0.06, 20, 1, true).rotateX(Math.PI / 2), band);
    ring.position.z = -0.75;
    g.add(ring);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4, f = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.3, 0.42), olive);
      f.position.set(Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.9);
      f.rotation.z = a - Math.PI / 2;
      g.add(f);
    }
    for (const m of [olive, band]) this.world.setupMaterial?.(m);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.bombTpl = g;
  }
  _bayOpen() { return (this.ac.bayPos ?? 1) > 0.85; }
  _bombKey() {
    if (!this.ammo.bomb) { this._beep(300, 0.15); return 'Bomba kalmadı — piste in ve dur: yeniden silahlan'; }
    if (this.fm.onGround) return 'Yerde bomba bırakılamaz';
    if (!this._bayOpen()) { this._beep(300, 0.15); return 'Önce M ile bomba yuvalarını aç'; }
    this._dropBomb();
    this.bombT = WEAPONS.bomb.interval;
    return `${WEAPONS.bomb.name} bırakıldı · kalan ${this.ammo.bomb}`;
  }
  // holding J keeps releasing a stick, alternating the two bays
  _bombRelease(dt) {
    this.ccip = this.ammo.bomb && !this.fm.onGround ? this._ccip() : null;
    if (!this.trigger || !this.ammo.bomb || this.fm.onGround || !this._bayOpen()) return;
    if ((this.bombT -= dt) > 0) return;
    this.bombT = WEAPONS.bomb.interval;
    this._dropBomb();
  }
  _dropBomb() {
    const n = this.ammo.bomb--;
    // two bays at body x = +-3.75 m, rounds spread fore-aft along each bay
    const side = n % 2 ? 1 : -1, row = Math.floor(n / 2) % 6;
    const bb = this.ac.bombBay; // { x, y, z0, dz, rows } per aircraft (default: the B-2's two long bays)
    const pos = (bb ? new THREE.Vector3(side * bb.x, bb.y, bb.z0 + (row % bb.rows) * bb.dz) : new THREE.Vector3(side * 3.75, -1.9, -2.2 + row * 0.9)).applyQuaternion(this._q).add(this.me.pos);
    const vel = this.me.vel.clone().add(new THREE.Vector3(rnd(-0.3, 0.3), -3, rnd(-0.3, 0.3)).applyQuaternion(this._q));
    const mesh = this.bombTpl.clone();
    mesh.position.copy(pos);
    mesh.quaternion.copy(this._q);
    this.scene.add(mesh);
    this.bombs.push({ pos, vel, mesh, t: 0, dead: false });
    this.sound.burst(0.15, 420, 0.25, 'bandpass', 1.5);
  }
  _bombStep(p, v, h) {
    const k = BOMB_K * rhoAt(p.y) * v.length();
    v.x -= v.x * k * h; v.y -= (v.y * k + G) * h; v.z -= v.z * k * h;
    p.addScaledVector(v, h);
  }
  // continuously computed impact point (same ballistics as the bombs)
  _ccip() {
    const p = new THREE.Vector3(0, -1.9, 0).applyQuaternion(this._q).add(this.me.pos), v = new THREE.Vector3(0, -3, 0).applyQuaternion(this._q).add(this.me.vel); // (pushed away downwards like the bombs)
    let t = 0;
    for (let i = 0; i < 1600; i++) {
      this._bombStep(p, v, 0.05);
      t += 0.05;
      const gh = Math.max(0, this.world.groundAt(p.x, p.z)?.height ?? 0);
      if (p.y <= gh) { p.y = gh; return { pos: p, t }; }
    }
    return null;
  }
  _bombs(dt) {
    if (!this.bombs.length) return;
    const sub = Math.max(1, Math.ceil(dt / (1 / 60))), h = dt / sub;
    for (const b of this.bombs) {
      for (let s = 0; s < sub && !b.dead; s++) {
        this._bombStep(b.pos, b.vel, h);
        b.t += h;
        const g = this.world.groundAt(b.pos.x, b.pos.z), gh = Math.max(0, g?.height ?? 0);
        if (b.pos.y <= gh) { b.pos.y = gh; this._bombHit(b, !!g?.water || gh < 0.3); }
      }
      if (b.dead) continue;
      b.mesh.position.copy(b.pos);
      // weathervanes nose-down along the fall
      const sp = b.vel.length();
      if (sp > 1) b.mesh.quaternion.slerp(this._q2.setFromUnitVectors(this._v.set(0, 0, -1), this._v2.copy(b.vel).divideScalar(sp)), Math.min(1, dt * 1.5));
    }
    this.bombs = this.bombs.filter((b) => { if (b.dead) this.scene.remove(b.mesh); return !b.dead; });
  }
  _bombHit(b, water) {
    b.dead = true;
    this._explosion(b.pos.clone().setY(b.pos.y + 1), 1.7, water, !water);
    if (!this.bases) return;
    const near = this.bases.targets.some((t) => t.alive && t.pos.distanceTo(b.pos) < WEAPONS.bomb.radius + t.r);
    const dead = this.bases.blast(b.pos, WEAPONS.bomb.radius, WEAPONS.bomb.dmg);
    for (const t of dead) { this.kills++; this._push(`${t.name} imha edildi · ${t.base.name}`, 'kill'); }
    if (dead.length) this.killT = Math.max(this.killT, 1.5);
    else if (near) this.hitT = 0.3;
    if (this.bases.left === 0 && !this.missionT) { this.missionT = 30; this._push(this.world.isEarth ? 'GÖREV TAMAMLANDI — tüm eğitim hedefleri vuruldu' : 'GÖREV TAMAMLANDI — tüm üsler imha edildi', 'kill'); }
  }

  // ---------- A400M cargo pallets ----------
  _rampOpen() { return (this.ac.bayPos ?? 0) > 0.97; }
  _cargoKey() {
    if (!this.ammo.cargo) { this._beep(300, 0.15); return 'Palet kalmadı — piste in ve dur: yeniden yüklenir'; }
    if (this.fm.onGround) return 'Yerde palet atılamaz';
    if (!this._rampOpen()) { this._beep(300, 0.15); return 'Önce M ile kargo rampasını aç'; }
    this._dropPallet();
    this.cargoT = WEAPONS.cargo.interval;
    return `Palet atıldı · kalan ${this.ammo.cargo}`;
  }
  // the pallet leaves the ramp edge, pushed aft by its extraction chute
  _palletStart() {
    return { p: this.ac.rampExit(new THREE.Vector3()), v: this.me.vel.clone().add(this._v3.set(0, -1.5, 4).applyQuaternion(this._q)) };
  }
  // holding J pushes out a stick of pallets
  _cargoRelease(dt) {
    if (this.ammo.cargo && !this.fm.onGround && this.airborne) { const s = this._palletStart(); this.carp = this.bases.carp(s.p, s.v, this.wind); }
    else this.carp = null;
    if (!this.trigger || !this.ammo.cargo || this.fm.onGround || !this._rampOpen()) return;
    if ((this.cargoT -= dt) > 0) return;
    this.cargoT = WEAPONS.cargo.interval;
    this._dropPallet();
  }
  _dropPallet() {
    this.ammo.cargo--;
    const s = this._palletStart();
    this.bases.drop(this.ac.palletTpl, s.p, s.v, Math.atan2(-this.me.fwd.x, -this.me.fwd.z));
    this.sound.burst(0.4, 220, 0.3, 'lowpass', 1);
  }

  // ---------- missiles ----------
  _missiles(dt) {
    const sub = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / sub;
    for (const m of this.missiles) {
      if (m.dead) continue;
      // another player was already moved to the end of this frame: take the target back and move it along with the missile
      const T = m.target?.remote ? m.target : null, end = T && this._v4.copy(T.pos);
      if (T) T.pos.addScaledVector(T.vel, -dt);
      for (let s = 0; s < sub && !m.dead; s++) { if (T) T.pos.addScaledVector(T.vel, h); this._missileStep(m, h); }
      if (T) T.pos.copy(end);
      // visuals
      m.mesh.position.copy(m.pos);
      const sp = m.vel.length();
      if (sp > 1) m.mesh.quaternion.setFromUnitVectors(this._v.set(0, 0, -1), this._v2.copy(m.vel).divideScalar(sp));
      const burning = m.t > m.ign && m.t < m.ign + m.W.burn;
      m.glow.scale.setScalar(burning ? rnd(2.6, 3.4) : 0);
    }
    this.missiles = this.missiles.filter((m) => { if (m.dead) this.scene.remove(m.mesh); return !m.dead; });
  }

  _missileStep(m, h) {
    const W = m.W;
    const p0 = this._v3.copy(m.pos);
    m.t += h;
    const sp = m.vel.length(), f = this._v.copy(m.vel).divideScalar(sp || 1);
    const rho = window.FS?.airDensity ? window.FS.airDensity(Math.max(0, m.pos.y)) : 1.225 * Math.exp(-m.pos.y / 8500);
    const motor = m.t > m.ign && m.t < m.ign + W.burn;
    // guidance (after the motor lights): proportional navigation, g limited by dynamic pressure
    let ax = 0, ay = -G, az = 0;
    const T = m.target;
    if (T && (!T.alive && !T.dead && !T.isChaff && !T.isFlare)) m.target = null;
    if (T && T.isFlare && !T.alive) m.target = null;
    if (m.target && m.t > m.ign + 0.15) {
      const r = this._v2.copy(m.target.pos).sub(m.pos), R = r.length();
      // seeker gimbal
      if (Math.acos(clamp(r.dot(f) / R, -1, 1)) / DEG > W.gimbal) { m.target = null; m.why = 'gimbal ' + (R | 0); }
      // OM-7 needs the launcher's radar lock until it goes active
      else if (W.active && !m.active) {
        if (R < W.active) m.active = true;
        else if (m.owner.isPlayer && this.lock !== m.target && !m.target.isChaff) { m.target = null; m.why = 'lock'; }
      }
      if (m.target) {
        const vr = new THREE.Vector3().copy(m.target.vel).sub(m.vel);
        const om = new THREE.Vector3().crossVectors(r, vr).divideScalar(R * R);
        const vc = -r.dot(vr) / R;
        // true proportional navigation: a = N Vc (omega x los)
        const a = new THREE.Vector3().crossVectors(om, r.clone().divideScalar(R)).multiplyScalar(W.nav * Math.max(vc, 150));
        a.y += G;
        // long shots loft a little (thinner air, more range)
        if (W.active && R > 14000 && m.t < W.burn + 6) a.y += G * 2.2 * clamp((R - 14000) / 14000, 0, 1);
        a.addScaledVector(f, -a.dot(f));
        const q = 0.5 * rho * sp * sp, amax = W.maxG * G * clamp(q / 120000, 0.12, 1);
        const al = a.length();
        if (al > amax) a.multiplyScalar(amax / al);
        ax += a.x; ay += a.y; az += a.z;
        // proximity fuze: closest point of this step's path to the target
        const d = R;
        if (d < W.fuze || (d > m.lastR && m.lastR < W.fuze * 2.5)) { m.pos.copy(m.target.pos).addScaledVector(r.normalize(), -Math.min(d, m.lastR)); return this._detonate(m, Math.min(d, m.lastR)); }
        m.lastR = d;
      }
    }
    if (motor) { ax += f.x * W.thrust; ay += f.y * W.thrust; az += f.z * W.thrust; }
    const dr = W.drag * rho * sp * sp;
    ax -= f.x * dr; ay -= f.y * dr; az -= f.z * dr;
    m.vel.x += ax * h; m.vel.y += ay * h; m.vel.z += az * h;
    m.pos.addScaledVector(m.vel, h);
    // smoke trail while the motor burns (long white WT-style trail), a thin one after
    const seg = m.pos.distanceTo(p0), step = motor ? 3.5 : 14;
    m.trail += seg;
    // puffs evenly spaced along this step's path (a continuous trail at any frame rate)
    while (m.t > m.ign && m.trail > step && m.t < m.ign + W.burn + 1.5) {
      m.trail -= step;
      const k = motor ? 1 : 0.3, b = this._v2.copy(p0).lerp(m.pos, clamp(1 - m.trail / Math.max(seg, 1e-3), 0, 1)).addScaledVector(f, -1.6);
      this.smoke.spawn(b.x, b.y, b.z, rnd(-1, 1), rnd(-1, 1) + 0.5, rnd(-1, 1), rnd(8, 12) * (motor ? 1 : 0.5), 2.2, 14 * k + 3, 0.55 * k + 0.1, [0.97, 0.97, 0.97], [0.86, 0.86, 0.87], 0.3, 0.6);
    }
    if (motor && m.t > m.ign) { const b = this._v2.copy(f).multiplyScalar(-1.6).add(m.pos); this.hot.spawn(b.x, b.y, b.z, m.vel.x * 0.85, m.vel.y * 0.85, m.vel.z * 0.85, 0.05, 1.6, 0.6, 1, [8, 5, 2.4], [3, 1, 0.2]); }
    const gnd = this.world.groundAt(m.pos.x, m.pos.z)?.height ?? 0;
    if (m.pos.y < Math.max(0, gnd)) { m.pos.y = Math.max(0, gnd) + 1; return this._detonate(m, 1e9, true); }
    // lost missiles self-destruct after a few seconds
    if (!m.target && m.t > m.ign + 0.5) m.lostT = (m.lostT || 0) + h;
    if (m.t > W.life || m.lostT > 4 || (!motor && m.t > m.ign + W.burn && sp < 160)) return this._detonate(m, 1e9);
  }

  _detonate(m, missDist, ground = false) {
    m.dead = true;
    this._explosion(m.pos, ground ? 0.9 : 0.6, ground && m.pos.y < 2);
    if (m.ghost) return;
    // blast: everything near the burst (not the shooter)
    const lethal = m.W.fuze * 1.9;
    const hit = (b) => {
      if (b === m.owner || !b.alive) return;
      const d = b.pos.distanceTo(m.pos);
      if (d > lethal) return;
      const dmg = d < m.W.fuze * 0.55 ? 120 : 120 * (1 - (d - m.W.fuze * 0.55) / (lethal - m.W.fuze * 0.55)) + 15;
      this._damage(b, dmg, m.owner, m.W.name);
    };
    for (const b of this.bandits) hit(b);
    hit(this.me);
    void missDist;
  }

  // ---------- bullets ----------
  _bullets(dt) {
    const keep = [];
    for (const u of this.bullets) {
      u.t += dt;
      const p0 = this._v3.copy(u.pos);
      u.vel.y -= G * dt;
      u.vel.multiplyScalar(1 - 0.25 * dt);
      u.pos.addScaledVector(u.vel, dt);
      let done = u.t > 2.2;
      // hit test: segment vs a 6.5 m sphere around each aircraft, relative motion
      const targets = u.ghost ? [] : u.owner.isPlayer ? this.bandits : [this.me];
      for (const b of targets) {
        if (done || !b.alive) continue;
        const c1 = b.pos, c0 = this._v2.copy(b.pos).addScaledVector(b.vel, -dt);
        // in the target's frame the bullet goes p0 - c0 -> p1 - c1
        const ax = p0.x - c0.x, ay = p0.y - c0.y, az = p0.z - c0.z;
        const bx = u.pos.x - c1.x - ax, by = u.pos.y - c1.y - ay, bz = u.pos.z - c1.z - az;
        const bb = bx * bx + by * by + bz * bz;
        const t = bb > 0 ? clamp(-(ax * bx + ay * by + az * bz) / bb, 0, 1) : 0;
        const dx = ax + bx * t, dy = ay + by * t, dz = az + bz * t;
        if (dx * dx + dy * dy + dz * dz < 6.5 * 6.5) {
          done = true;
          this._damage(b, WEAPONS.gun.dmg, u.owner, 'top');
          const hp = this._v2.copy(p0).lerp(u.pos, t);
          for (let i = 0; i < 5; i++) this.hot.spawn(hp.x, hp.y, hp.z, b.vel.x + rnd(-25, 25), b.vel.y + rnd(-25, 25), b.vel.z + rnd(-25, 25), rnd(0.1, 0.3), 0.7, 0.2, 1, [8, 6, 3], [3, 1, 0.2], 2);
          this.smoke.spawn(hp.x, hp.y, hp.z, b.vel.x * 0.3, b.vel.y * 0.3, b.vel.z * 0.3, 1.5, 1, 5, 0.5, [0.3, 0.3, 0.3], [0.5, 0.5, 0.5], 1.5);
        }
      }
      if (!done) {
        const gnd = this.world.groundAt(u.pos.x, u.pos.z)?.height ?? 0;
        if (u.pos.y < Math.max(0, gnd)) {
          done = true;
          if (u.pos.distanceTo(this.me.pos) < 4000) this.smoke.spawn(u.pos.x, Math.max(0, gnd) + 1, u.pos.z, 0, 6, 0, 1.2, 1, 5, 0.6, gnd < 1 ? [0.95, 0.97, 1] : [0.45, 0.4, 0.35]);
        }
      }
      if (!done) keep.push(u);
    }
    this.bullets = keep;
  }

  _tracers() {
    let n = 0;
    const P = this.trPos, C = this.trCol;
    for (const u of this.bullets) {
      if (!u.tracer || n >= this.trMax) continue;
      // glowing head (visible end-on, when the streak is only a dot)
      if (u.t > 0.03) this.hot.spawn(u.pos.x, u.pos.y, u.pos.z, 0, 0, 0, this.lastDt * 1.5, 1.4, 1.4, 1, [u.col[0] * 6, u.col[1] * 6, u.col[2] * 6]);
      const k = n * 6, len = 0.022, f = clamp(1 - u.t / 2.2, 0.2, 1);
      P[k] = u.pos.x; P[k + 1] = u.pos.y; P[k + 2] = u.pos.z;
      P[k + 3] = u.pos.x - u.vel.x * len; P[k + 4] = u.pos.y - u.vel.y * len; P[k + 5] = u.pos.z - u.vel.z * len;
      C[k] = u.col[0] * 4 * f; C[k + 1] = u.col[1] * 4 * f; C[k + 2] = u.col[2] * 4 * f;
      C[k + 3] = u.col[0] * f; C[k + 4] = u.col[1] * f; C[k + 5] = u.col[2] * f;
      n++;
    }
    const g = this.tracers.geometry;
    g.setDrawRange(0, n * 2);
    g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
  }

  // ---------- flares ----------
  _flares(dt) {
    for (const f of this.flares) {
      f.t += dt;
      f.vel.multiplyScalar(1 - dt * 1.4);
      f.vel.y -= G * 0.35 * dt;
      f.pos.addScaledVector(f.vel, dt);
      if (f.t > f.life) { f.alive = false; continue; }
      const k = 1 - f.t / f.life;
      this.hot.spawn(f.pos.x, f.pos.y, f.pos.z, 0, 0, 0, 0.06, 3.2 * k + 0.8, 2 * k, 1, [12, 9, 5], [8, 4, 1.5]);
      if (Math.random() < 0.7) this.smoke.spawn(f.pos.x, f.pos.y, f.pos.z, rnd(-0.5, 0.5), 0.6, rnd(-0.5, 0.5), rnd(2.5, 4), 0.8, 4.5, 0.4, [0.92, 0.92, 0.92], [0.8, 0.8, 0.8], 0.5);
    }
    this.flares = this.flares.filter((f) => f.alive);
  }

  // ---------- explosions ----------
  _explosion(p, size = 1, water = false, dirt = false) {
    const s = size;
    for (let i = 0; i < 26 * s; i++) {
      const v = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(5, 30) * s);
      this.hot.spawn(p.x, p.y, p.z, v.x, v.y, v.z, rnd(0.5, 1.2), rnd(5, 9) * s, rnd(14, 24) * s, 1, [9, 5, 1.6], [1.6, 0.3, 0.05], 2.5, 3);
    }
    for (let i = 0; i < 22 * s; i++) {
      const v = new THREE.Vector3(rnd(-1, 1), rnd(-0.6, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(3, 14) * s);
      const c = water ? [0.92, 0.95, 1] : dirt && i % 2 ? [0.32, 0.26, 0.19] : [0.08, 0.075, 0.07];
      this.smoke.spawn(p.x + v.x * 0.3, p.y + v.y * 0.3, p.z + v.z * 0.3, v.x, v.y + (water ? 6 : 0), v.z, rnd(7, 13), rnd(6, 10) * s, rnd(22, 36) * s, water ? 0.8 : 0.75, c, water ? [0.85, 0.88, 0.92] : dirt && i % 2 ? [0.5, 0.45, 0.38] : [0.22, 0.21, 0.2], 0.6, water ? -2 : 1.5);
    }
    // sparks / debris
    for (let i = 0; i < 30 * s; i++) {
      const v = new THREE.Vector3(rnd(-1, 1), rnd(-0.3, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(40, 110));
      this.hot.spawn(p.x, p.y, p.z, v.x, v.y, v.z, rnd(0.6, 1.6), 0.9, 0.3, 1, [10, 6, 2.5], [2, 0.5, 0.1], 0.8, -G);
    }
    const d = p.distanceTo(this.camera.position);
    if (d < 6000) { this.flash.position.copy(p); this.flash.intensity = 4e5 * s; }
    if (this.sound.ctx && d < 12000) {
      const vol = clamp(1.1 - d / 9000, 0.05, 1) * s;
      setTimeout(() => { this.sound.burst(1.6, 120, vol); this.sound.burst(0.5, 700, vol * 0.4, 'bandpass', 0.7); }, Math.min(4000, (d / 340) * 1000));
    }
  }

  _push(text, kind) { this.feed.unshift({ text, kind, t: 6 }); if (this.feed.length > 6) this.feed.length = 6; }

  // ---------- audio: KM-2 growl, lock tones, missile warning, gun ----------
  _osc(name, type, freq) {
    const ctx = this.sound.ctx;
    if (!ctx) return null;
    if (!this.tones[name]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = freq; g.gain.value = 0;
      o.connect(g); g.connect(this.sound.master); o.start();
      this.tones[name] = { o, g };
    }
    return this.tones[name];
  }
  _beep(freq, dur, n = 1) {
    const ctx = this.sound.ctx;
    if (!ctx) return;
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * dur * 1.6;
      o.type = 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06, t + 0.005); g.gain.setValueAtTime(0.06, t + dur); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.01);
      o.connect(g); g.connect(this.sound.master); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  _audio(dt, ctx) {
    if (!this.sound.ctx) return;
    const on = this.active && ctx.flying && !ctx.paused && this.me.alive;
    // KM-2 seeker: low growl searching, high tone with a lock
    const growl = this._osc('growl', 'triangle', 420);
    const want = on && this.sel === 'ir' && this.ammo.ir > 0 && this.airborne;
    growl.o.frequency.value = this.seeker ? 1250 : 380 + Math.sin(this.time * 31) * 25;
    growl.g.gain.value = want ? (this.seeker ? 0.035 : 0.014) : 0;
    // missile warning: fast beeps while an enemy missile guides on us
    this.warn = on && this.missiles.some((m) => !m.dead && m.target === this.me && m.t > m.ign);
    const mw = this._osc('mw', 'square', 1050);
    mw.g.gain.value = this.warn && (this.time * 7) % 1 < 0.5 ? 0.03 : 0;
    // gun: 100 Hz buzz + noise
    const gun = this._osc('gun', 'sawtooth', 100);
    gun.g.gain.value = on && this.gunFiring ? 0.09 : 0;
  }

  // ---------- screen overlay ----------
  draw(show) {
    const cv = this.cv, g = this.g;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    g.clearRect(0, 0, W, H);
    if (!show || !this.active) return;
    const cam = this.camera, me = this.me;
    cam.updateMatrixWorld();
    const proj = (p) => {
      const v = this._v.copy(p).applyMatrix4(cam.matrixWorldInverse);
      const behind = v.z > -1;
      const c = this._v2.copy(v).applyMatrix4(cam.projectionMatrix);
      return { x: ((c.x + 1) / 2) * W, y: ((1 - c.y) / 2) * H, behind, cx: v.x, cy: v.y };
    };
    const u = dpr;
    const font = (px, w = 600) => (g.font = `${w} ${Math.round(px * u)}px "Segoe UI", system-ui, sans-serif`);
    const RED = '#ff5040', WHITE = '#f2f2f2';
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const shadowed = (fn) => { g.save(); g.shadowColor = 'rgba(0,0,0,0.75)'; g.shadowBlur = 3 * u; fn(); g.restore(); };
    // ---- bandits: brackets on screen, arrows at the edge ----
    const labels = [];
    for (const b of this.bandits) {
      if (!b.alive) continue;
      const d = b.pos.distanceTo(me.pos);
      const s = proj(b.pos);
      const onScreen = !s.behind && s.x > 0 && s.x < W && s.y > 0 && s.y < H;
      const locked = b === this.lock, seek = b === this.seeker;
      shadowed(() => {
        g.strokeStyle = RED; g.fillStyle = RED; g.lineWidth = 1.6 * u;
        if (onScreen) {
          const r = clamp((10 / Math.max(1, d)) * (H / 2) / Math.tan((cam.fov * DEG) / 2) + 6 * u, 12 * u, 60 * u);
          const k = r * 0.45;
          g.beginPath();
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            g.moveTo(s.x + sx * r, s.y + sy * (r - k)); g.lineTo(s.x + sx * r, s.y + sy * r); g.lineTo(s.x + sx * (r - k), s.y + sy * r);
          }
          g.stroke();
          if (locked) { g.beginPath(); g.moveTo(s.x, s.y - r - 7 * u); g.lineTo(s.x + r + 7 * u, s.y); g.lineTo(s.x, s.y + r + 7 * u); g.lineTo(s.x - r - 7 * u, s.y); g.closePath(); g.stroke(); }
          font(12);
          g.textAlign = 'center';
          g.textBaseline = 'top';
          // labels of bandits close together on screen stack instead of overlapping
          let ly = s.y + r + 4 * u;
          while (labels.some((l) => Math.abs(l[0] - s.x) < 60 * u && Math.abs(l[1] - ly) < 14 * u)) ly += 14 * u;
          labels.push([s.x, ly]);
          g.fillText(`${(d / 1000).toFixed(1)} km`, s.x, ly);
          g.textBaseline = 'bottom';
          if (d < 9000 || locked) { font(11, 500); g.fillText(b.name + (b.hp < 100 ? ` · %${Math.max(0, Math.round(b.hp))}` : ''), s.x, s.y - r - 3 * u); }
        } else {
          // edge arrow toward it
          let ax = s.cx, ay = -s.cy;
          if (s.behind && Math.hypot(ax, ay) < 1e-3) ay = 1;
          const a = Math.atan2(ay, ax), R = Math.min(W, H) * 0.42;
          const x = W / 2 + Math.cos(a) * R, y = H / 2 + Math.sin(a) * R;
          g.save(); g.translate(x, y); g.rotate(a);
          g.beginPath(); g.moveTo(11 * u, 0); g.lineTo(-6 * u, -7 * u); g.lineTo(-3 * u, 0); g.lineTo(-6 * u, 7 * u); g.closePath();
          g.globalAlpha = locked ? 1 : 0.8; g.fill();
          g.restore();
          font(11); g.textAlign = 'center'; g.textBaseline = 'middle';
          const lx = x - Math.cos(a) * 18 * u;
          let ly = y - Math.sin(a) * 18 * u;
          while (labels.some((l) => Math.abs(l[0] - lx) < 30 * u && Math.abs(l[1] - ly) < 13 * u)) ly += 13 * u;
          labels.push([lx, ly]);
          g.fillText(`${(d / 1000).toFixed(1)}`, lx, ly);
        }
      });
      void seek;
    }
    // ---- flying missiles (theirs: red dot, ours: white) ----
    for (const m of this.missiles) {
      const s = proj(m.pos);
      if (s.behind || m.pos.distanceTo(me.pos) > 12000) continue;
      g.fillStyle = m.owner.isPlayer ? 'rgba(255,255,255,0.85)' : RED;
      g.beginPath(); g.arc(s.x, s.y, 2.5 * u, 0, 7); g.fill();
    }
    if (this.recon) this.bases.draw(proj, W, H, u, font, shadowed);
    else if (this.airlift) this._drawZones(proj, W, H, u, font, shadowed, WHITE);
    else if (this.bomber) this._drawTargets(proj, W, H, u, font, shadowed, RED, WHITE);
    if (!me.alive) return this._panel(W, H, u, font);
    // ---- seeker circle (KM-2) ----
    const nose = this._v3.copy(me.fwd).multiplyScalar(3000).add(me.pos);
    const ns = proj(nose);
    if (this.sel === 'ir' && this.ammo.ir > 0) {
      const tgt = this.seeker ? proj(this.seeker.pos) : ns;
      const R = (WEAPONS.ir.seekFov * DEG) * (H / 2) / Math.tan((cam.fov * DEG) / 2);
      if (!tgt.behind) shadowed(() => {
        g.strokeStyle = this.seeker ? RED : WHITE; g.lineWidth = (this.seeker ? 2 : 1.4) * u;
        g.beginPath(); g.arc(tgt.x, tgt.y, Math.max(10 * u, R), 0, Math.PI * 2); g.stroke();
      });
    }
    // ---- gun lead marker ----
    const tg = this.lock || this._nearestAhead(2500);
    if (this.sel === 'gun' && tg && tg.alive) {
      const Wg = WEAPONS.gun;
      // where the nose must point so the shells meet the target: P0 + (Vown + u Vm) t - g t^2/2 = Pt + Vt t
      let t = tg.pos.distanceTo(me.pos) / Wg.muzzle;
      const aim = new THREE.Vector3();
      for (let i = 0; i < 4; i++) {
        aim.copy(tg.pos).addScaledVector(tg.vel, t).sub(me.pos).addScaledVector(me.vel, -t);
        aim.y += 0.5 * G * t * t;
        t = aim.length() / Wg.muzzle;
      }
      const d = tg.pos.distanceTo(me.pos);
      if (d < 2500) {
        const s = proj(aim.normalize().multiplyScalar(3000).add(me.pos));
        if (!s.behind) shadowed(() => {
          g.strokeStyle = d < 1000 ? RED : WHITE; g.lineWidth = 1.6 * u;
          g.beginPath(); g.arc(s.x, s.y, 7 * u, 0, 7); g.stroke();
          g.beginPath(); g.arc(s.x, s.y, 1.5 * u, 0, 7); g.fill();
        });
      }
    }
    // ---- gun cross (for outside views; the HUD has its own) ----
    if (!ns.behind && !this.bomber && !this.airlift && !this.recon) shadowed(() => {
      g.strokeStyle = 'rgba(242,242,242,0.7)'; g.lineWidth = 1.2 * u;
      g.beginPath(); g.moveTo(ns.x - 9 * u, ns.y); g.lineTo(ns.x - 3 * u, ns.y); g.moveTo(ns.x + 3 * u, ns.y); g.lineTo(ns.x + 9 * u, ns.y);
      g.moveTo(ns.x, ns.y - 9 * u); g.lineTo(ns.x, ns.y - 3 * u); g.moveTo(ns.x, ns.y + 3 * u); g.lineTo(ns.x, ns.y + 9 * u); g.stroke();
    });
    // ---- hit marker ----
    if (this.hitT > 0) shadowed(() => {
      g.strokeStyle = WHITE; g.lineWidth = 2 * u; g.globalAlpha = this.hitT / 0.25;
      const x = W / 2, y = H / 2, a = 8 * u, b = 16 * u;
      g.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(x + sx * a, y + sy * a); g.lineTo(x + sx * b, y + sy * b); }
      g.stroke();
    });
    // ---- big centre notices ----
    shadowed(() => {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      if (this.killT > 0) { g.globalAlpha = Math.min(1, this.killT * 1.5); font(26, 700); g.fillStyle = WHITE; g.fillText(this.killText || 'İMHA EDİLDİ', W / 2, H * 0.3); g.globalAlpha = 1; }
      else this.killText = null;
      if (this.warn && (this.time * 3) % 1 < 0.6) { font(22, 700); g.fillStyle = RED; g.fillText('FÜZE UYARISI', W / 2, H * 0.22); }
    });
    // ---- missile warning arrows around the centre ----
    if (this.warn) for (const m of this.missiles) {
      if (m.dead || m.target !== me) continue;
      const s = proj(m.pos);
      let ax = s.cx, ay = -s.cy;
      const a = Math.atan2(ay, ax), R = Math.min(W, H) * 0.16;
      shadowed(() => {
        g.save(); g.translate(W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R); g.rotate(a);
        g.fillStyle = RED; g.beginPath(); g.moveTo(14 * u, 0); g.lineTo(-6 * u, -9 * u); g.lineTo(-6 * u, 9 * u); g.closePath(); g.fill();
        g.restore();
      });
    }
    // red damage flash
    if (this.dmgT > 0) { g.fillStyle = `rgba(160,0,0,${(this.dmgT * 0.35).toFixed(3)})`; g.fillRect(0, 0, W, H); }
    this._panel(W, H, u, font);
  }

  // B-2: bases (far) / single targets (near), the bomb impact point
  _drawTargets(proj, W, H, u, font, shadowed, RED, WHITE) {
    const g = this.g, me = this.me, c = new THREE.Vector3(), shown = [], rows = [];
    for (const base of this.bases.bases) {
      const alive = base.targets.filter((t) => t.alive);
      if (!alive.length) continue;
      c.set(base.x, base.y + 15, base.z);
      const d = c.distanceTo(me.pos), s = proj(c);
      const on = !s.behind && s.x > 0 && s.x < W && s.y > 0 && s.y < H;
      shadowed(() => {
        g.strokeStyle = RED; g.fillStyle = RED; g.lineWidth = 1.6 * u;
        if (!on) {
          let ax = s.cx, ay = -s.cy;
          if (s.behind && Math.hypot(ax, ay) < 1e-3) ay = 1;
          const a = Math.atan2(ay, ax), R = Math.min(W, H) * 0.42, x = W / 2 + Math.cos(a) * R, y = H / 2 + Math.sin(a) * R;
          g.save(); g.translate(x, y); g.rotate(a);
          g.beginPath(); g.moveTo(11 * u, 0); g.lineTo(-6 * u, -7 * u); g.lineTo(-3 * u, 0); g.lineTo(-6 * u, 7 * u); g.closePath(); g.fill();
          g.restore();
          font(11); g.textAlign = 'center'; g.textBaseline = 'middle';
          tagAt(g, rows, `${base.name} ${(d / 1000).toFixed(0)} km`, x, y, a, u);
          return;
        }
        if (d > 6000) {
          const r = 12 * u;
          g.strokeRect(s.x - r, s.y - r, r * 2, r * 2);
          g.beginPath(); g.moveTo(s.x - 4 * u, s.y); g.lineTo(s.x + 4 * u, s.y); g.moveTo(s.x, s.y - 4 * u); g.lineTo(s.x, s.y + 4 * u); g.stroke();
          font(12); g.textAlign = 'center'; g.textBaseline = 'top';
          tag(g, rows, `${base.name} · ${(d / 1000).toFixed(1)} km · ${alive.length}/${base.targets.length} hedef`, s.x, s.y + r + 4 * u, u, true);
        } else for (const t of alive) {
          const p = proj(t.pos);
          if (p.behind) continue;
          const r = 5 * u;
          g.beginPath(); g.moveTo(p.x, p.y - r); g.lineTo(p.x + r, p.y); g.lineTo(p.x, p.y + r); g.lineTo(p.x - r, p.y); g.closePath(); g.stroke();
          // names only close in, and never on top of each other
          if (d < 2500 && !shown.some((q) => Math.abs(q[0] - p.x) < 70 * u && Math.abs(q[1] - p.y) < 13 * u)) {
            shown.push([p.x, p.y]);
            font(10, 500); g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText(t.name, p.x, p.y - r - 2 * u);
          }
        }
      });
    }
    // bomb impact point (CCIP): ring + cross, red when it is on a target
    const k = this.ccip;
    if (k && this.ammo.bomb) {
      const s = proj(k.pos);
      if (!s.behind) {
        const onT = this.bases.targets.some((t) => t.alive && t.pos.distanceTo(k.pos) < t.r + WEAPONS.bomb.radius * 0.45);
        shadowed(() => {
          g.strokeStyle = onT ? RED : WHITE; g.fillStyle = g.strokeStyle; g.lineWidth = 2 * u;
          const r = 11 * u;
          g.beginPath(); g.arc(s.x, s.y, r, 0, Math.PI * 2); g.stroke();
          g.beginPath(); g.moveTo(s.x - r * 1.8, s.y); g.lineTo(s.x - r * 0.5, s.y); g.moveTo(s.x + r * 0.5, s.y); g.lineTo(s.x + r * 1.8, s.y);
          g.moveTo(s.x, s.y + r * 0.5); g.lineTo(s.x, s.y + r * 1.8); g.stroke();
          font(11); g.textAlign = 'left'; g.textBaseline = 'middle';
          g.fillText(`${Math.round(k.t)} s${onT ? ' · HEDEF' : ''}`, s.x + r * 2.1, s.y);
        });
      }
    }
  }

  // A400M: drop zones (green), the pallet impact point for a release now (CARP ring)
  _drawZones(proj, W, H, u, font, shadowed, WHITE) {
    const g = this.g, me = this.me, c = new THREE.Vector3(), rows = [], GREEN = '#5dff7a';
    for (const base of this.bases.bases) {
      c.set(base.x, base.y + 10, base.z);
      const d = c.distanceTo(me.pos), s = proj(c), done = base.dz.done;
      const on = !s.behind && s.x > 0 && s.x < W && s.y > 0 && s.y < H;
      const col = done ? 'rgba(240,240,240,0.55)' : GREEN;
      shadowed(() => {
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1.6 * u;
        if (!on) {
          if (done) return;
          let ax = s.cx, ay = -s.cy;
          if (s.behind && Math.hypot(ax, ay) < 1e-3) ay = 1;
          const a = Math.atan2(ay, ax), R = Math.min(W, H) * 0.42, x = W / 2 + Math.cos(a) * R, y = H / 2 + Math.sin(a) * R;
          g.save(); g.translate(x, y); g.rotate(a);
          g.beginPath(); g.moveTo(11 * u, 0); g.lineTo(-6 * u, -7 * u); g.lineTo(-3 * u, 0); g.lineTo(-6 * u, 7 * u); g.closePath(); g.fill();
          g.restore();
          font(11); g.textAlign = 'center'; g.textBaseline = 'middle';
          tagAt(g, rows, `${base.name} ${(d / 1000).toFixed(0)} km`, x, y, a, u);
          return;
        }
        // the 150 m zone ring on the ground when close, a diamond when far
        if (d < 9000) {
          g.beginPath();
          let ok = true;
          for (let i = 0; i <= 32 && ok; i++) {
            const a = (i / 32) * Math.PI * 2, p = proj(c.set(base.x + Math.cos(a) * DZ_GOOD, base.y + 1, base.z + Math.sin(a) * DZ_GOOD));
            if (p.behind) ok = false;
            else if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
          }
          if (ok) g.stroke();
        } else {
          const r = 9 * u;
          g.beginPath(); g.moveTo(s.x, s.y - r); g.lineTo(s.x + r, s.y); g.lineTo(s.x, s.y + r); g.lineTo(s.x - r, s.y); g.closePath(); g.stroke();
        }
        font(12); g.textAlign = 'center'; g.textBaseline = 'top';
        const txt = `${base.name} ${done ? 'TAMAM' : `${base.dz.got}/2`} · ${(d / 1000).toFixed(1)} km`, hw = g.measureText(txt).width / 2 + 4 * u, b = this.hudBox;
        if (!b || s.x + hw < b[0] * W || s.x - hw > b[2] * W || s.y + 28 * u < b[1] * H || s.y + 14 * u > b[3] * H) tag(g, rows, txt, s.x, s.y + 14 * u, u, true); // (not across the head-up display, which names the next zone itself)
      });
    }
    const k = this.carp;
    if (k && this.ammo.cargo) {
      const s = proj(k.pos);
      if (!s.behind) {
        const n = this.bases.nearest(k.pos), inZone = n && n.d < DZ_GOOD && !n.b.dz.done;
        shadowed(() => {
          g.strokeStyle = inZone ? GREEN : WHITE; g.fillStyle = g.strokeStyle; g.lineWidth = 2 * u;
          const r = 11 * u;
          g.beginPath(); g.arc(s.x, s.y, r, 0, Math.PI * 2); g.stroke();
          g.beginPath(); g.moveTo(s.x - r * 1.8, s.y); g.lineTo(s.x - r * 0.5, s.y); g.moveTo(s.x + r * 0.5, s.y); g.lineTo(s.x + r * 1.8, s.y);
          g.moveTo(s.x, s.y + r * 0.5); g.lineTo(s.x, s.y + r * 1.8); g.stroke();
          font(11); g.textAlign = 'left'; g.textBaseline = 'middle';
          g.fillText(`${Math.round(k.t)} s${inZone ? ' · BIRAK' : n && n.d < 3000 ? ` · ${Math.round(n.d)} m` : ''}`, s.x + r * 2.1, s.y);
        });
      }
    }
  }

  _nearestAhead(maxD) {
    let best = null, bd = maxD;
    for (const b of this.bandits) {
      if (!b.alive) continue;
      const d = b.pos.distanceTo(this.me.pos);
      if (d < bd && this._offNose(b.pos) < 30) { bd = d; best = b; }
    }
    return best;
  }

  // weapon panel (bottom right), lock status (bottom centre), kill feed (top right)
  _panel(W, H, u, font) {
    const g = this.g, me = this.me;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = 3 * u;
    const x = W - 22 * u, lh = 20 * u;
    let y = H - 40 * u - (this.padB || 0) * u; // padB: the flight-data strip reaches under the list (small windows)
    g.textAlign = 'right'; g.textBaseline = 'alphabetic';
    // hull bar
    const hp = clamp(me.hp, 0, 100) / 100;
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x - 130 * u, y - 7 * u, 130 * u, 5 * u);
    g.fillStyle = hp > 0.5 ? '#e8e8e8' : hp > 0.25 ? '#ffb040' : '#ff5040';
    g.fillRect(x - 130 * u, y - 7 * u, 130 * u * hp, 5 * u);
    font(11, 500); g.fillStyle = 'rgba(240,240,240,0.75)'; g.fillText(`GÖVDE %${Math.round(hp * 100)}`, x - 136 * u, y - 1 * u);
    y -= lh * 1.1;
    if (!this.bomber && !this.recon) {
      font(13, 600);
      g.fillStyle = this.cm ? '#f0f0f0' : '#ff7060';
      g.fillText(`Karşı tedbir  ${this.cm}`, x, y);
      y -= lh * 1.3;
    } else y -= lh * 0.3;
    for (const id of [...this.order].reverse()) {
      const Wp = WEAPONS[id], n = this.ammo[id], on = this.sel === id;
      font(on ? 15 : 13, on ? 700 : 500);
      g.fillStyle = !n ? 'rgba(255,110,90,0.8)' : on ? '#ffffff' : 'rgba(240,240,240,0.6)';
      g.fillText(`${on ? '▸ ' : ''}${Wp.name}  ${Wp.kind}   ${n}`, x, y);
      y -= lh;
    }
    font(11, 500); g.fillStyle = 'rgba(240,240,240,0.55)';
    g.fillText(this.net ? `Düşürme ${this.net.k} · Düşme ${this.net.d}` : this.recon ? `Puan ${this.bases.score} · Fotoğraf ${this.bases.photos}/${this.bases.bases.length}${this.bases.done ? ' · GÖREV TAMAM' : ''}` : this.airlift ? `Puan ${this.bases.score} · İsabet ${this.bases.hits}/${this.bases.drops} · Bölge ${this.bases.done}/${this.bases.bases.length}` : this.bomber ? `İmha ${this.kills} · Kalan hedef ${this.bases.left} · Üs ${this.bases.bases.filter((b) => !b.alive).length}/${this.bases.bases.length}` : `İmha ${this.kills} · Dalga ${this.wave} · Haydut ${this.bandits.filter((b) => b.alive).length}`, x, y - 2 * u);
    // lock status, over the weapon list (not in front of the cockpit displays)
    font(13, 600);
    let st = '';
    if (this.sel === 'ir') st = !this.ammo.ir ? '' : this.seeker ? `ISI KİLİDİ · ${this.seeker.name} · ${(this.seeker.pos.distanceTo(me.pos) / 1000).toFixed(1)} km` : 'Arayıcı: hedefi daireye al';
    else if (this.sel === 'rdr') {
      if (this.lock) {
        const d = this.lock.pos.distanceTo(me.pos), W2 = WEAPONS.rdr;
        st = `RADAR KİLİDİ · ${this.lock.name} · ${(d / 1000).toFixed(1)} km · ${d < W2.rmin ? 'ÇOK YAKIN' : d > W2.range ? 'MENZİL DIŞI' : 'MENZİLDE'}`;
      } else st = 'Radar: hedef yok (Shift+Tab)';
    } else if (this.sel === 'bomb') {
      if (!this.ammo.bomb) st = '';
      else if (!this._bayOpen()) st = 'Bomba yuvaları KAPALI — M ile aç';
      else {
        const near = this.bases.bases.filter((b) => b.alive).map((b) => ({ b, d: Math.hypot(b.x - me.pos.x, b.z - me.pos.z) })).sort((a, b) => a.d - b.d)[0];
        st = `Yuvalar AÇIK · J bırak (basılı: seri)${near ? ` · ${near.b.name} ${(near.d / 1000).toFixed(1)} km` : ''}`;
      }
    } else if (this.sel === 'cargo') {
      if (!this.ammo.cargo) st = '';
      else if (!this._rampOpen()) st = this.ac.bayPos > 0.02 ? 'Rampa açılıyor…' : 'Kargo rampası KAPALI — M ile aç';
      else {
        const near = this.bases.bases.filter((b) => !b.dz.done).map((b) => ({ b, d: Math.hypot(b.x - me.pos.x, b.z - me.pos.z) })).sort((a, b) => a.d - b.d)[0];
        st = `Rampa AÇIK · J palet at (basılı: seri)${near ? ` · ${near.b.name} ${(near.d / 1000).toFixed(1)} km` : ''}`;
      }
    } else if (this.lock) st = `${this.lock.name} · ${(this.lock.pos.distanceTo(me.pos) / 1000).toFixed(2)} km`;
    if (this.rearmT > 0) st = `${this.airlift ? 'Paletler yükleniyor' : 'Yeniden silahlanıyor'}… ${Math.ceil(4 - this.rearmT)}`;
    g.fillStyle = (this.seeker && this.sel === 'ir') || (this.lock && this.sel === 'rdr') ? '#ff6a58' : 'rgba(240,240,240,0.85)';
    if (st && this.airborne !== undefined) g.fillText(st, x, y - lh * 1.35);
    // kill feed
    g.textAlign = 'right';
    let fy = 70 * u;
    for (const f of this.feed) {
      g.globalAlpha = clamp(f.t, 0, 1);
      font(13, f.kind === 'kill' ? 700 : 500);
      g.fillStyle = f.kind === 'kill' ? '#ffffff' : f.kind === 'warn' ? '#ff7a66' : 'rgba(240,240,240,0.85)';
      g.fillText(f.text, W - 22 * u, fy);
      fy += 20 * u;
    }
    g.restore();
  }

  // for the MFD SMS page
  stores() { return { aim120: this.ammo.rdr, aim9: this.ammo.ir, gun: this.ammo.gun, armed: this.active }; }
}
