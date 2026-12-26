// A400M airdrop game (invented, game only): three friendly drop zones (DZ) on flat open land, each a small field
// camp with a panel cross, a ring of markers and green smoke, guarded from afar by enemy flak sites (the flak code,
// site finder and burning wrecks are shared with the B-2 bases, bases.js). The player opens the cargo ramp (M) and
// pushes pallets out (J); each one falls, opens its parachute and drifts down. Score by the distance from the DZ
// centre; two good pallets close a DZ, all three closed = mission complete. The predicted landing point (CARP) is
// computed with the same physics as the pallets and drawn by the combat overlay.
import * as THREE from 'three';
import { EnemyBases, aaBuilder } from './bases.js';

const DEG = Math.PI / 180, G = 9.81;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rnd = (a, b) => a + Math.random() * (b - a);
export const DZ_NEED = 2; // good pallets per drop zone
export const DZ_GOOD = 150; // m from the centre that counts
const CHUTE_T = 1.6; // s after leaving the ramp until the canopy starts to open
const CHUTE_OPEN = 1.8; // s to inflate
const V_TERM = 7.5; // m/s descent under the canopy
const FREE_K = 4e-3; // pallet drag (free fall): a = k rho |v| v

// one step of the pallet fall: free fall with a little drag, then the canopy (drag toward the air mass)
export function palletStep(p, v, t, h, wind) {
  const open = clamp((t - CHUTE_T) / CHUTE_OPEN, 0, 1);
  const rx = v.x - wind[0], ry = v.y, rz = v.z - wind[2];
  const sp = Math.hypot(rx, ry, rz);
  const k = FREE_K * 1.1 * sp + open * open * (G / (V_TERM * V_TERM)) * sp;
  v.x -= rx * k * h; v.y -= (ry * k + G) * h; v.z -= rz * k * h;
  p.addScaledVector(v, h);
  return open;
}

export function chuteMesh() {
  const g = new THREE.Group();
  // canopy: shallow dome, olive and sand gores
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const x = c.getContext('2d');
  for (let i = 0; i < 16; i++) { x.fillStyle = i % 2 ? '#6b6f4a' : '#c9b98d'; x.fillRect(i * 16, 0, 16, 32); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, side: THREE.DoubleSide });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(6, 24, 8, 0, Math.PI * 2, 0, 1.15), mat);
  dome.scale.y = 0.55;
  dome.position.y = 11;
  dome.castShadow = true;
  g.add(dome);
  // rigging lines: skirt -> pallet corners
  const pts = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, r = 6 * Math.sin(1.15);
    pts.push(Math.cos(a) * r, 11 + 6 * Math.cos(1.15) * 0.55, Math.sin(a) * r, 0, 1.5, 0);
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x3a3a30, transparent: true, opacity: 0.7 })));
  g.userData.dome = dome;
  return g;
}

export class DropZones extends EnemyBases {
  constructor(opts) {
    super(opts);
    this.pallets = [];
    this.score = 0;
    this.drops = 0;
    this.hits = 0;
    this.smokeT = 0;
  }

  get done() { return this.bases.filter((b) => b.dz.done).length; }

  _buildBase(site, idx) {
    const w = this.world, m = this.mat;
    const g = new THREE.Group();
    const gy = w.groundAt(site.x, site.z)?.height ?? site.h;
    g.position.set(site.x, gy, site.z);
    g.rotation.y = site.k * Math.PI * 2;
    this.scene.add(g);
    g.updateMatrixWorld(true);
    const base = { name: `DZ ${'ABC'[idx]}`, group: g, x: site.x, z: site.z, y: gy, targets: [], alive: true, dz: { got: 0, done: false } };
    this.bases.push(base);
    const loc = new THREE.Vector3();
    const hAt = (lx, lz) => { loc.set(lx, 0, lz).applyMatrix4(g.matrixWorld); return (w.groundAt(loc.x, loc.z)?.height ?? gy) - gy; };
    const water = (lx, lz) => { loc.set(lx, 0, lz).applyMatrix4(g.matrixWorld); const gr = w.groundAt(loc.x, loc.z); return !gr || gr.water || gr.height < 2; };
    const plain = (c, r = 0.85) => { const mm = new THREE.MeshStandardMaterial({ color: c, roughness: r, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); w.setupMaterial?.(mm); return mm; };
    const orange = plain(0xe0662a), white = plain(0xf2efe6);
    // ground panel following the terrain
    const panel = (cx, cz, wd, ln, mat, rot = 0) => {
      const geo = new THREE.PlaneGeometry(wd, ln, 4, Math.max(1, Math.round(ln / 6))).rotateX(-Math.PI / 2).rotateY(rot);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, hAt(cx + p.getX(i), cz + p.getZ(i)) + 0.08), p.setX(i, cx + p.getX(i)), p.setZ(i, cz + p.getZ(i));
      geo.computeVertexNormals();
      const me = new THREE.Mesh(geo, mat); me.receiveShadow = true; g.add(me);
    };
    // the panel cross (visible from 1500 ft) and the 75 / 150 m marker rings
    panel(0, 0, 6, 36, orange); panel(0, 0, 36, 6, orange); panel(0, 0, 5, 5, white);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; panel(Math.cos(a) * 75, Math.sin(a) * 75, 3, 3, i % 2 ? white : orange, a); }
    for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; panel(Math.cos(a) * DZ_GOOD, Math.sin(a) * DZ_GOOD, 2.5, 6, white, -a); }
    // field camp beside the zone: tents + a stack of received supplies
    const tentMat = new THREE.MeshStandardMaterial({ color: 0x59603f, roughness: 0.95 }); w.setupMaterial?.(tentMat);
    for (let i = 0; i < 4; i++) {
      const tent = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 8, 3, 1).rotateZ(Math.PI / 2), tentMat);
      tent.scale.y = 0.75;
      tent.position.set(-200 + i * 11, hAt(-200 + i * 11, 40) + 1.4, 40);
      tent.castShadow = tent.receiveShadow = true;
      g.add(tent);
    }
    base.smoke = new THREE.Vector3(0, 0, 0).applyMatrix4(g.matrixWorld).setY(gy + 1);
    // enemy flak around it (not on the zone itself): three sites 1.3-1.9 km out, on land
    const aa = aaBuilder(m);
    let n = 0;
    for (let k = 0; k < 12 && n < 3; k++) {
      const a = (k / 12) * Math.PI * 2 + idx, r = 1300 + (k % 3) * 300, lx = Math.cos(a) * r, lz = Math.sin(a) * r;
      if (water(lx, lz)) continue;
      const o = new THREE.Group();
      o.position.set(lx, hAt(lx, lz), lz);
      aa(o);
      o.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; c.userData.mat0 = c.material; } });
      g.add(o);
      g.updateMatrixWorld(true);
      const t = { kind: 'aa', name: 'Uçaksavar', base: { ...base, targets: [] }, group: o, hp: 60, max: 60, r: 7, alive: true, pos: new THREE.Vector3(), burnT: 0, fireT: 0, cool: rnd(0, 2) };
      o.getWorldPosition(t.pos);
      t.pos.y += 3;
      this.targets.push(t);
      n++;
      k += 3; // spread them around the zone
    }
  }

  reset() {
    super.reset();
    for (const p of this.pallets) this.scene.remove(p.g);
    this.pallets = [];
    for (const b of this.bases) { b.dz.got = 0; b.dz.done = false; }
    this.score = 0; this.drops = 0; this.hits = 0;
  }

  // a pallet leaves the ramp at world position p with velocity v; yaw = aircraft heading (rad)
  drop(tpl, p, v, yaw) {
    const g = new THREE.Group();
    const box = tpl.clone();
    g.add(box);
    const chute = chuteMesh();
    chute.scale.setScalar(0.05);
    chute.visible = false;
    g.add(chute);
    g.position.copy(p);
    g.rotation.y = yaw;
    this.scene.add(g);
    this.pallets.push({ g, box, chute, pos: p.clone(), vel: v.clone(), t: 0, landed: false, age: 0 });
    this.drops++;
  }

  // where a pallet released now would land (same physics), or null
  carp(p0, v0, wind) {
    const p = p0.clone(), v = v0.clone();
    let t = 0;
    for (let i = 0; i < 2400; i++) {
      palletStep(p, v, t, 0.05, wind);
      t += 0.05;
      const gh = Math.max(0, this.world.groundAt(p.x, p.z)?.height ?? 0);
      if (p.y <= gh) { p.y = gh; return { pos: p, t }; }
    }
    return null;
  }

  nearest(p) {
    let best = null, bd = 1e12;
    for (const b of this.bases) { const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < bd) { bd = d; best = b; } }
    return best ? { b: best, d: bd } : null;
  }

  update(dt, ctx) {
    super.update(dt, ctx);
    const C = this.combat;
    // green smoke on the open zones
    if ((this.smokeT -= dt) <= 0) {
      this.smokeT = 0.12;
      for (const b of this.bases) {
        if (b.dz.done || b.smoke.distanceTo(C.me.pos) > 25000) continue;
        const s = b.smoke;
        C.smoke.spawn(s.x + rnd(-1, 1), s.y, s.z + rnd(-1, 1), rnd(-0.5, 0.5) + 2.5, rnd(2, 4), rnd(-0.5, 0.5) + 1, rnd(14, 22), 3, 26, 0.6, [0.32, 0.62, 0.3], [0.62, 0.74, 0.6], 0.1, 0.25);
      }
    }
    const wind = ctx.wind || [0, 0, 0];
    const sub = Math.max(1, Math.ceil(dt / (1 / 60))), h = dt / sub;
    for (const p of this.pallets) {
      if (p.landed) {
        // canopy collapses onto the ground, then the pallet is collected
        p.age += dt;
        const k = clamp(p.age / 2.5, 0, 1);
        p.chute.scale.set(1, Math.max(0.05, 1 - k), 1);
        p.chute.rotation.z = k * 1.2;
        if (p.age > 90) p.gone = true;
        continue;
      }
      let open = 0;
      for (let s = 0; s < sub && !p.landed; s++) {
        open = palletStep(p.pos, p.vel, p.t, h, wind);
        p.t += h;
        const gr = this.world.groundAt(p.pos.x, p.pos.z), gh = Math.max(0, gr?.height ?? 0);
        if (p.pos.y <= gh) { p.pos.y = gh; p.landed = true; this._land(p, !gr || gr.water || gh < 0.3); }
      }
      p.g.position.copy(p.pos);
      p.chute.visible = open > 0;
      if (open > 0) {
        const s = 0.15 + 0.85 * open;
        p.chute.scale.set(s, s * (0.6 + 0.4 * open), s);
        // pendulum swing under the canopy
        p.g.rotation.x = Math.sin(p.t * 1.7) * 0.06 * open;
        p.g.rotation.z = Math.sin(p.t * 1.3 + 1) * 0.05 * open;
      } else {
        // tumbling a little in free fall
        p.box.rotation.x = Math.min(0.5, p.t * 0.35);
      }
      if (open > 0) p.box.rotation.x *= Math.exp(-dt * 2);
    }
    this.pallets = this.pallets.filter((p) => { if (p.gone) this.scene.remove(p.g); return !p.gone; });
  }

  _land(p, water) {
    const C = this.combat;
    p.box.rotation.set(0, 0, 0);
    if (water) { p.gone = true; C._push('Palet denize düştü', 'warn'); C._explosion(p.pos.clone(), 0.5, true, false); return; }
    const n = this.nearest(p.pos);
    const d = n ? n.d : 1e9;
    let pts = 0, txt;
    if (d < 60) { pts = 100; txt = 'TAM İSABET'; }
    else if (d < DZ_GOOD) { pts = 60; txt = 'İSABETLİ'; }
    else if (d < 400) { pts = 20; txt = 'Bölgeye yakın'; }
    else txt = 'Iskaladı';
    this.score += pts;
    if (pts >= 60) this.hits++;
    C._push(`Palet indi · ${txt}${d < 5000 ? ` · ${n.b.name} ${Math.round(d)} m` : ''}${pts ? ` · +${pts}` : ''}`, pts >= 60 ? 'kill' : 'info');
    if (pts >= 60) {
      C.killT = 1.6; C.killText = txt;
      const b = n.b;
      if (!b.dz.done && ++b.dz.got >= DZ_NEED) {
        b.dz.done = true;
        C._push(`${b.name} İKMAL TAMAM`, 'kill');
        if (this.done === this.bases.length) { C._push('GÖREV TAMAMLANDI — tüm ikmal bölgeleri beslendi', 'kill'); C.killT = 3; C.killText = 'GÖREV TAMAM'; C.missionT = 40; }
      }
    }
  }
}
