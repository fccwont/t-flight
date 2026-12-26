// Enemy bases for the B-2 bombing game (invented, game only): three compounds on flat open land, each with hardened
// aircraft shelters, a fuel tank farm, a radar dome, command buildings, ammo dumps and two flak sites. Buildings use the
// world's facade / metal / concrete materials and the CC0 crate models, so they sit in the same look as the towns.
// Targets take damage from bomb blasts, burn and smoke when destroyed; flak sites fire bursts at the bomber.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rnd = (a, b) => a + Math.random() * (b - a);
const TILE = 12; // world facade textures: 1 UV unit = 12 m

// box with UVs in metres / TILE on every face
function boxUV(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, size = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * size[f][0] / TILE, uv.getY(k) * size[f][1] / TILE); }
  return g;
}
function scaleUV(g, su, sv) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return g; }

export const KINDS = {
  shelter: { name: 'Uçak sığınağı', hp: 220, r: 18 },
  tank: { name: 'Yakıt tankı', hp: 70, r: 9 },
  radar: { name: 'Radar', hp: 90, r: 8 },
  hq: { name: 'Komuta binası', hp: 160, r: 16 },
  depot: { name: 'Cephane deposu', hp: 60, r: 9 },
  aa: { name: 'Uçaksavar', hp: 60, r: 7 },
};

// flak site: sandbag ring, twin-barrel gun that tracks the aircraft (o.userData.turret / cradle); m = EnemyBases.mat
export const aaBuilder = (m) => (o) => {
  const bag = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.85, 7, 24).rotateX(Math.PI / 2), m.sand); bag.position.y = 0.6; bag.scale.y = 0.8; o.add(bag);
  const turret = new THREE.Group(); turret.position.y = 0.8; o.add(turret);
  const base2 = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 1, 16), m.olive); base2.position.y = 0.5; turret.add(base2);
  const cradle = new THREE.Group(); cradle.position.y = 1.4; turret.add(cradle);
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 1.6), m.olive); cradle.add(box);
  for (const sx of [-0.35, 0.35]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 4.6, 8).rotateX(Math.PI / 2), m.dark); b.position.set(sx, 0.1, -2.6); cradle.add(b); }
  cradle.rotation.x = 0.6;
  o.userData.turret = turret; o.userData.cradle = cradle;
};

export class EnemyBases {
  constructor({ scene, world, combat }) {
    Object.assign(this, { scene, world, combat });
    this.bases = [];
    this.targets = [];
    this.bursts = []; // scheduled flak bursts
  }

  async build(progress = () => {}) {
    const w = this.world, M = w.bmats || {};
    const plain = (c, r = 0.8, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const concTex = new THREE.TextureLoader().load('assets/textures/concrete_diff.jpg');
    concTex.wrapS = concTex.wrapT = THREE.RepeatWrapping;
    concTex.colorSpace = THREE.SRGBColorSpace;
    concTex.anisotropy = 8;
    this.mat = {
      conc: M.concrete || plain(0xb9b7b0, 0.9), metal: M.hangar || plain(0xb0b5b9, 0.5, 0.4), door: M.hangarDoor || plain(0x6f7b84, 0.6, 0.4),
      wall: M.industrial || plain(0xa9aaa5), roof: M.roofFlat || plain(0x707070), white: M.white || plain(0xf0f0ec, 0.6),
      apron: new THREE.MeshStandardMaterial({ map: concTex, color: 0xd0cec8, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      olive: plain(0x4a4f38, 0.7, 0.3), sand: plain(0x9c8a64, 1), dark: plain(0x2a2c2a, 0.6, 0.5),
      char: plain(0x1c1b1a, 1), charM: plain(0x2a2623, 0.9, 0.2),
    };
    // only the materials made here (the world's own ones are already set up)
    for (const mm of Object.values(this.mat)) if (!Object.values(M).includes(mm)) w.setupMaterial?.(mm);
    progress(0.2);
    try {
      const g = await new GLTFLoader().loadAsync('assets/mmo/models/wooden_crate_01/wooden_crate_01.gltf');
      g.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(g.scene);
      this.crate = { obj: g.scene, size: box.getSize(new THREE.Vector3()), min: box.min.clone() };
    } catch (e) { this.crate = null; }
    progress(0.6);
    this.sites = this._findSites(3);
    this.sites.forEach((s, i) => this._buildBase(s, i));
    progress(1);
  }

  // flat land, away from airports, towns and each other
  _findSites(n) {
    const w = this.world, H = (x, z) => w.terrainHeight(x, z);
    // Türkiye world: fixed practice ranges on empty land (earthSites.js), their tiles are loaded by main.js
    if (w.isEarth) return (w.rangeSites || []).slice(0, n).map(([x, z], i) => ({ x, z, h: H(x, z), k: [0.31, 0.72, 0.12][i] }));
    const towns = w.towns || [], aps = w.airports || [];
    const cands = [];
    let seed = 7;
    const r01 = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let x = -32000; x <= 32000; x += 1400) for (let z = -32000; z <= 32000; z += 1400) {
      const px = x + (r01() - 0.5) * 900, pz = z + (r01() - 0.5) * 900, h = H(px, pz);
      if (h < 6 || h > 400) continue;
      let flat = true;
      for (let k = 0; k < 12 && flat; k++) {
        const a = (k / 12) * Math.PI * 2;
        for (const rr of [120, 230]) { const hh = H(px + Math.cos(a) * rr, pz + Math.sin(a) * rr); if (Math.abs(hh - h) > 14 || hh < 3) { flat = false; break; } }
      }
      if (!flat) continue;
      if (aps.some((a) => Math.hypot(a.x - px, a.z - pz) < 4500)) continue;
      if (towns.some((t) => Math.hypot(t.x - px, t.z - pz) < (t.r || 800) + 1500)) continue;
      cands.push({ x: px, z: pz, h, k: r01() });
    }
    cands.sort((a, b) => a.k - b.k);
    const out = [];
    for (const c of cands) {
      if (out.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > 9000)) out.push(c);
      if (out.length >= n) break;
    }
    return out;
  }

  _buildBase(site, idx) {
    const w = this.world, m = this.mat;
    const g = new THREE.Group();
    const yaw = (site.k * 360) * DEG;
    const gy = w.groundAt(site.x, site.z)?.height ?? site.h;
    g.position.set(site.x, gy, site.z);
    g.rotation.y = yaw;
    this.scene.add(g);
    g.updateMatrixWorld(true);
    const base = { name: `${w.isEarth ? 'Eğitim hedefi' : 'Üs'} ${'ABC'[idx]}`, group: g, x: site.x, z: site.z, y: gy, targets: [], alive: true };
    this.bases.push(base);
    const loc = new THREE.Vector3();
    // terrain height under a local point, in the base frame
    const hAt = (lx, lz) => { loc.set(lx, 0, lz).applyMatrix4(g.matrixWorld); return (w.groundAt(loc.x, loc.z)?.height ?? gy) - gy; };
    // apron: concrete following the ground
    {
      const W = 300, D = 210, geo = new THREE.PlaneGeometry(W, D, 30, 21).rotateX(-Math.PI / 2);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, hAt(p.getX(i), p.getZ(i)) + 0.12);
      scaleUV(geo, W / 24, D / 24);
      geo.computeVertexNormals();
      const ap = new THREE.Mesh(geo, m.apron);
      ap.receiveShadow = true;
      g.add(ap);
    }
    const add = (kind, lx, lz, build, rot = 0) => {
      const o = new THREE.Group();
      o.position.set(lx, hAt(lx, lz), lz);
      o.rotation.y = rot;
      build(o);
      o.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; c.userData.mat0 = c.material; } });
      g.add(o);
      const K = KINDS[kind];
      const t = { kind, name: K.name, base, group: o, hp: K.hp, max: K.hp, r: K.r, alive: true, pos: new THREE.Vector3(), burnT: 0, fireT: 0 };
      g.updateMatrixWorld(true);
      o.getWorldPosition(t.pos);
      t.pos.y += kind === 'radar' ? 6 : 3;
      base.targets.push(t);
      this.targets.push(t);
      return t;
    };
    // hardened aircraft shelters (arched concrete, steel doors)
    const shelter = (o) => {
      const R = 11, L = 32;
      const arch = new THREE.CylinderGeometry(R, R, L, 28, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
      scaleUV(arch, (Math.PI * R) / TILE, L / TILE);
      const a = new THREE.Mesh(arch, m.conc); a.scale.y = 0.78; o.add(a);
      const back = new THREE.Mesh(new THREE.CircleGeometry(R, 28, 0, Math.PI), m.conc); back.scale.y = 0.78; back.position.z = -L / 2; back.rotation.y = Math.PI; o.add(back);
      const door = new THREE.Mesh(new THREE.CircleGeometry(R * 0.86, 28, 0, Math.PI), m.door); door.scale.y = 0.78; door.position.z = L / 2 - 0.6; o.add(door);
      const lip = new THREE.Mesh(boxUV(R * 2.1, 1.2, 2.2), m.conc); lip.position.set(0, 0.6, L / 2); o.add(lip);
    };
    for (let i = 0; i < 3; i++) add('shelter', -95 + i * 42, -62, shelter);
    // fuel tank farm
    const tank = (o) => {
      const R = 7, H = 9;
      const body = new THREE.Mesh(scaleUV(new THREE.CylinderGeometry(R, R, H, 36, 1), (2 * Math.PI * R) / TILE, H / TILE), m.metal); body.position.y = H / 2; o.add(body);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(R, 36, 6, 0, Math.PI * 2, 0, 0.45), m.metal); cap.scale.y = 0.45; cap.position.y = H - R * Math.cos(0.45) * 0.45; o.add(cap);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.1, 0.25, 6, 36).rotateX(Math.PI / 2), m.dark); ring.position.y = H; o.add(ring);
    };
    add('tank', 95, 35, tank); add('tank', 115, 35, tank); add('tank', 105, 55, tank);
    // radar dome on a pedestal
    add('radar', -110, 62, (o) => {
      const ped = new THREE.Mesh(scaleUV(new THREE.CylinderGeometry(3.4, 4, 8, 20), 2, 0.7), m.conc); ped.position.y = 4; o.add(ped);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(6, 32, 20), m.white); dome.position.y = 12.5; o.add(dome);
    });
    // command building + barracks
    const building = (w2, h2, d2) => (o) => {
      const b = new THREE.Mesh(boxUV(w2, h2, d2), [m.wall, m.wall, m.roof, m.roof, m.wall, m.wall]); b.position.y = h2 / 2; o.add(b);
    };
    add('hq', -20, 55, building(32, 9, 16));
    add('hq', 30, 70, building(40, 6, 12), 0.08);
    // ammo dumps: crate stacks behind earth berms
    const depot = (o) => {
      const berm = new THREE.Mesh(new THREE.TorusGeometry(9, 1.6, 6, 20, Math.PI * 1.5).rotateX(Math.PI / 2), m.sand); berm.rotation.y = Math.PI * 0.75; berm.scale.y = 0.6; o.add(berm);
      const c = this.crate;
      for (let i = 0; i < 12; i++) {
        const x = (i % 3) - 1, z = Math.floor(i / 3) % 2 - 0.5, y = Math.floor(i / 6);
        if (c) {
          const k = c.obj.clone(true), s = 1.4 / Math.max(c.size.x, c.size.z);
          k.scale.setScalar(s);
          k.position.set(x * 1.6, -c.min.y * s + y * c.size.y * s, z * 1.6);
          k.rotation.y = rnd(-0.1, 0.1);
          o.add(k);
        } else { const b = new THREE.Mesh(boxUV(1.4, 1.2, 1.4), m.olive); b.position.set(x * 1.6, 0.6 + y * 1.2, z * 1.6); o.add(b); }
      }
    };
    add('depot', 45, -5, depot); add('depot', 70, -18, depot);
    // flak sites: sandbag ring, twin-barrel gun that tracks the bomber
    const aa = aaBuilder(m);
    add('aa', -140, -5, aa).cool = rnd(0, 2);
    add('aa', 140, -80, aa).cool = rnd(0, 2);
  }

  reset() {
    for (const t of this.targets) {
      t.hp = t.max; t.alive = true; t.burnT = 0;
      t.group.scale.set(1, 1, 1); t.group.rotation.x = t.group.rotation.z = 0;
      t.group.traverse((c) => { if (c.isMesh) { c.material = c.userData.mat0; c.visible = true; } });
    }
    for (const b of this.bases) b.alive = true;
    this.bursts = [];
  }

  // bomb blast at p: damage falls off with distance; returns the targets destroyed
  blast(p, radius, dmg) {
    const out = [];
    for (const t of this.targets) {
      if (!t.alive) continue;
      const d = Math.max(0, t.pos.distanceTo(p) - t.r);
      if (d > radius) continue;
      t.hp -= dmg * (1 - d / radius) ** 1.2 + 5;
      if (t.hp <= 0) { this._destroy(t); out.push(t); }
    }
    return out;
  }

  _destroy(t) {
    t.alive = false;
    t.burnT = t.kind === 'tank' ? 90 : t.kind === 'depot' ? 50 : 60;
    const m = this.mat;
    t.group.traverse((c) => { if (c.isMesh) c.material = Array.isArray(c.material) ? c.material.map(() => m.char) : c.material.metalness > 0.2 ? m.charM : m.char; });
    const squash = { shelter: 0.5, tank: 0.35, radar: 0.45, hq: 0.4, depot: 0.3, aa: 0.6 }[t.kind];
    t.group.scale.set(1.05, squash, 1.05);
    t.group.rotation.z = rnd(-0.06, 0.06);
    // secondary explosion (fuel, ammo)
    const C = this.combat;
    const big = t.kind === 'tank' || t.kind === 'depot';
    setTimeout(() => C._explosion(t.pos.clone().setY(t.pos.y + 2), big ? 1.6 : 0.9, false, true), rnd(200, 700));
    const b = t.base;
    if (b.alive && b.targets.every((x) => !x.alive)) { b.alive = false; C._push(`${b.name} İMHA EDİLDİ`, 'kill'); C.killT = 2.5; C.baseKillName = b.name; }
  }

  get left() { return this.targets.filter((t) => t.alive).length; }

  update(dt, ctx) {
    const C = this.combat, me = C.me;
    // burning wreckage
    for (const t of this.targets) {
      if (t.burnT <= 0) continue;
      t.burnT -= dt;
      t.fireT -= dt;
      if (t.fireT > 0) continue;
      t.fireT = 0.07;
      const k = clamp(t.burnT / 40, 0.2, 1), p = t.pos, s = t.r * 0.5;
      C.hot.spawn(p.x + rnd(-s, s), p.y - 1, p.z + rnd(-s, s), rnd(-1, 1), rnd(3, 7), rnd(-1, 1), rnd(0.5, 1.1), 3 * k + 1.5, 6 * k, 1, [7, 3, 0.7], [1.4, 0.25, 0], 0.5, 2);
      if (Math.random() < 0.7) C.smoke.spawn(p.x + rnd(-s, s), p.y + 2, p.z + rnd(-s, s), rnd(-1, 1) + 3, rnd(5, 9), rnd(-1, 1), rnd(12, 20), 5, 30 * k + 10, 0.6 * k + 0.15, [0.07, 0.07, 0.07], [0.3, 0.3, 0.3], 0.15, 0.6);
    }
    // flak
    const L = C.level;
    const on = L && ctx.flying && !ctx.paused && me.alive && C.airborne;
    const acc = { easy: 1.7, normal: 1.2, hard: 0.9 }[C.settings.combat] || 1.2;
    for (const t of this.targets) {
      if (t.kind !== 'aa' || !t.alive) continue;
      const d = t.pos.distanceTo(me.pos);
      const tur = t.group.userData.turret;
      if (tur && d < 12000) {
        // aim: yaw toward the bomber in the base frame, barrels up by the elevation
        const lp = t.group.worldToLocal(me.pos.clone());
        tur.rotation.y = Math.atan2(-lp.x, -lp.z);
        t.group.userData.cradle.rotation.x = clamp(Math.atan2(lp.y, Math.hypot(lp.x, lp.z)), 0.1, 1.4);
      }
      if (!on || d > 7500 || me.pos.y - t.pos.y > 8500) continue;
      if ((t.cool -= dt) > 0) continue;
      t.cool = rnd(0.45, 1.1);
      const tof = d / 800;
      const err = (35 + d * 0.012) * acc;
      const aim = me.pos.clone().addScaledVector(me.vel, tof).add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(err));
      this.bursts.push({ t: tof, pos: aim });
      // muzzle flash
      const mz = t.pos.clone().add(new THREE.Vector3(0, 2, 0));
      C.hot.spawn(mz.x, mz.y, mz.z, 0, 4, 0, 0.06, 2.5, 3.5, 1, [8, 5, 2], [3, 1, 0.2]);
    }
    for (const b of this.bursts) {
      if ((b.t -= dt) > 0) continue;
      b.done = true;
      const p = b.pos;
      for (let i = 0; i < 7; i++) C.smoke.spawn(p.x + rnd(-3, 3), p.y + rnd(-3, 3), p.z + rnd(-3, 3), rnd(-3, 3), rnd(-2, 3), rnd(-3, 3), rnd(6, 10), 5, 16, 0.75, [0.05, 0.05, 0.05], [0.22, 0.22, 0.22], 0.8, 0.3);
      C.hot.spawn(p.x, p.y, p.z, 0, 0, 0, 0.12, 6, 10, 1, [10, 6, 2], [3, 1, 0.2]);
      const d = p.distanceTo(me.pos);
      if (d < 32 && me.alive) C._damage(me, 26 * (1 - d / 32), { name: 'Uçaksavar' }, 'flak');
      if (C.sound.ctx && d < 3000) C.sound.burst(0.5, 160, clamp(0.5 - d / 6000, 0.05, 0.5));
    }
    this.bursts = this.bursts.filter((b) => !b.done);
  }
}
