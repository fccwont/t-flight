// Boeing (McDonnell Douglas) C-17A Globemaster III visuals: Sketchfab glTF (assets/models/c17.glb, "c17 Globemaster
// with animation" by pilotcandle5470, CC-BY-4.0) in the flight-model body frame.
// The model ships ONE 10 s showcase clip that takes the aircraft from "everything out" (t = 0: spoilers up,
// reversers open, flaps / slats down, ailerons drooped, ramp + doors open, gear down) to clean cruise (t = 9.5).
// It is cut into independent part groups (one AnimationAction each, time set from the sim every frame):
//   spoilers L/R 0-1 s, reversers 0-1 s, flaps L/R 1-2 s, aileron droop 2-3 s, slats 3-4 s, aft ramp + upper door
//   3-6 s, paratroop doors 5-6 s, crew door 5-6 s, landing gear + doors 5-9 s ("bearing" spin tracks dropped).
// On top of the clip: aileron roll deflection (about the droop hinge), roll spoilers, elevators cut out of the
// stabilizer skin (meshsplit.js), rudder on its hinge line, fans / compressors / turbines spinning with N2, wheels
// rolling (fm.gearState omega), nav / strobe / beacon / landing lights, contrails, cargo pallets in the hold.
// Flight deck: C17Cockpit (c17cockpit.js) with the FlightGear C-17 deck (c17fgdeck.js, GPL-3.0) loaded into it
// (?pit=proc: the procedural deck only); the model's simplified panel / seats are hidden, and from inside the skin is
// discarded within the FG shell's volume (the FG window frames carry the view).
// Model space: nose +Z, left +X, up +Y, ~0.877 scale (46.5 m long vs 53.0 m real) -> body = S * (-mx, my - CGY, CGZ - mz).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { splitRegions, hinge } from './meshsplit.js';
import { A400Aircraft } from './a400aircraft.js';
import { C17Cockpit } from './c17cockpit.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const _wq = new THREE.Quaternion();
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
export const C17MODEL = { url: 'assets/models/c17.glb', s: 1.14, cg: [2.9, 3.8] };
export const C17CREDITS = '3D model (CC-BY-4.0): "c17 Globemaster with animation" — pilotcandle5470 (sketchfab.com/runzew68), https://sketchfab.com/3d-models/c17-globemaster-with-animation-809e3e068f324db6b9cfe57611a69726' +
  ' · kokpit (CC BY-NC 4.0, T-Flight için sadeleştirildi ve yeniden paketlendi): "C-17" — Delta Simulations, https://github.com/Delta-Simulations/MSFS-C-17 (bu oyunla bağlantılı değildir) · yedek kokpit (GPL-3.0): FlightGear C-17, FGMEMBERS C-17 contributors (IAHM-COL et al.), https://github.com/FGMEMBERS/C-17';

// clip part groups: track-name regex, [deployed time, stowed time]
const GROUPS = [
  ['sb', /^airbreak/, 0, 1, true], ['rev', /^(inside)?pushback/, 0, 1], ['flap', /^flaps/, 1, 2, true], ['ail', /^aileron/, 2, 3, true],
  ['slat', /^wingedge/, 3, 4], ['troop', /^(backdoor|glass3)/, 5, 6], ['crew', /^(frontdoor|glass5)/, 5, 6],
  ['gear', /^(backlandgear|frontlandgear|frontlandinggear)/, 5, 9], ['ramp', /^(taildoor|tialdoor)/, 3, 6],
];
// model point -> body
const S = C17MODEL.s, [CGZ, CGY] = C17MODEL.cg;
const B = (x, y, z) => [-x * S, (y - CGY) * S, (CGZ - z) * S];

function dotTex(soft = 0.5) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(soft, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class C17Aircraft {
  constructor({ scene, renderer, world, fm, quality, ai = false }) {
    Object.assign(this, { scene, renderer, world, fm, quality, ai });
    this.root = new THREE.Group();
    this.root.name = 'c17';
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.eye = new THREE.Vector3(...fm.spec.pilotEye);
    this.inside = false;
    this.fx = [];
    this.dot = dotTex(0.35);
    this.smokeTex = dotTex(0.6);
    this.bayPos = 0; // aft ramp 0 (closed) .. 1 (open)
    this.doorPos = 0; // crew entry door
    this.revPos = 0;
    this.slatPos = 0;
    this.sbPos = [0, 0];
    this.surf = {};
    this.fans = [];
    this.wheels = [];
    this.cargoLeft = 8;
  }

  async load(progress = () => {}) {
    const gltf = await new GLTFLoader().loadAsync(C17MODEL.url, (e) => e.total && progress(e.loaded / e.total, 'C-17 modeli yükleniyor…'));
    const src = (this.src = gltf.scene);
    src.updateMatrixWorld(true);
    const M = new THREE.Group();
    M.rotation.y = Math.PI;
    M.scale.setScalar(S);
    M.position.set(0, -CGY * S, CGZ * S);
    this.model = M;
    this.body.add(M);
    M.add(src);
    const box = new THREE.Box3(), cen = new THREE.Vector3();
    const centerOf = (o) => box.setFromObject(o).getCenter(new THREE.Vector3());
    src.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      const m = o.material;
      if (m.map) m.map.anisotropy = 8;
      // window glass: dielectric (the model's metalness 0.9 mirrored the sky over the whole view -> grey wash)
      if (/glass/i.test(m.name)) { m.transparent = true; m.opacity = Math.min(m.opacity, 0.35); m.depthWrite = false; m.roughness = 0.05; m.metalness = 0; o.castShadow = false; }
      this.world.setupMaterial?.(m);
    });
    // from the flight deck the skin / window frames showed the exterior paint (light grey, sky lit): interior trim
    const pitMats = new Set();
    src.traverse((o) => { if (o.isMesh && /^(connect|airframemap|wall)$/.test(o.material.name)) pitMats.add(o.material); });
    this._pitU = { uPit: { value: 0 }, uBodyInv: { value: new THREE.Matrix4() }, uCut: { value: new THREE.Vector4(0, 0, 99, 0) } };
    for (const m of pitMats) this._pitLining(m);
    this._pitMats = pitMats;
    // the model's simplified flight deck (screens, panel cover, seats, stick): replaced by the C17Cockpit
    this.pitParts = [];
    src.traverse((o) => { if (/^(screen\d|control2|driverseat)/.test(o.name)) this.pitParts.push(o); });
    for (const o of this.pitParts) o.visible = false;

    // ---- the showcase clip, cut into part groups ----
    const clip = gltf.animations[0];
    this.mixer = new THREE.AnimationMixer(src);
    this.act = {};
    const used = new Set();
    for (const [name, re, t0, t1, sided] of GROUPS) {
      const tracks = clip.tracks.filter((t) => re.test(t.name) && !used.has(t));
      tracks.forEach((t) => used.add(t));
      if (!tracks.length) continue;
      if (sided) {
        // left (+x in the model) and right halves, by the animated node's position
        for (const side of ['L', 'R']) {
          const tr = tracks.filter((t) => { const o = src.getObjectByName(t.name.split('.')[0]); return o && (centerOf(o).x > 0) === (side === 'L'); });
          if (!tr.length) continue;
          const a = this.mixer.clipAction(new THREE.AnimationClip(name + side, clip.duration, tr));
          a.play(); a.paused = true;
          this.act[name + side] = { a, t0, t1 };
        }
      } else {
        const a = this.mixer.clipAction(new THREE.AnimationClip(name, clip.duration, tracks));
        a.play(); a.paused = true;
        this.act[name] = { a, t0, t1 };
      }
    }
    // anything left (unnamed aft door parts move 4-5 s; the bearing spin tracks are dropped): ramp group
    const rest = clip.tracks.filter((t) => !used.has(t) && !/^bearing/.test(t.name));
    if (rest.length) {
      const a = this.mixer.clipAction(new THREE.AnimationClip('ramp2', clip.duration, rest));
      a.play(); a.paused = true;
      this.act.ramp2 = { a, t0: 3, t1: 6 };
    }
    // aileron hinge axis = the droop rotation (clip 2 -> 3 s), applied on top of the clip pose for roll
    this.ailerons = [];
    for (const side of ['L', 'R']) {
      const g = this.act['ail' + side];
      if (!g) continue;
      const nodes = [...new Set(g.a.getClip().tracks.map((t) => t.name.split('.')[0]))].map((n) => src.getObjectByName(n)).filter(Boolean);
      this._at(g, 3); const q3 = nodes.map((o) => o.quaternion.clone());
      this._at(g, 2); const q2 = nodes.map((o) => o.quaternion.clone());
      nodes.forEach((o, i) => {
        const dq = q3[i].clone().invert().multiply(q2[i]); // local rotation: stowed -> drooped (trailing edge down)
        const ang = 2 * Math.acos(clamp(dq.w, -1, 1));
        const axis = new THREE.Vector3(dq.x, dq.y, dq.z).normalize();
        if (ang > 1e-3) this.ailerons.push({ o, axis, side });
      });
    }

    // ---- elevators: cut out of the stabilizer skin (body mesh, above y 12.2), rudder on its hinge line ----
    this._tail(src);
    // ---- engines: fan / compressor / turbine / bearing spin about the engine axis (model z) ----
    src.updateMatrixWorld(true);
    const spinners = [];
    src.traverse((o) => { if (/^(fan|compressor|turbine|bearing)/.test(o.name) && !/^Object/.test(o.name)) spinners.push(o); });
    for (const o of spinners) {
      const c = centerOf(o);
      const piv = new THREE.Group();
      piv.position.copy(src.worldToLocal(c.clone()));
      src.add(piv);
      piv.updateMatrixWorld(true);
      piv.attach(o);
      this.fans.push({ piv, dir: c.x > 0 ? 1 : -1, k: /^fan/.test(o.name) ? 1 : 1.6 });
    }
    // ---- wheels: re-centred on their hub so they can roll about the axle (smallest bbox axis) ----
    src.traverse((o) => {
      if (!/^frontwheel/.test(o.name)) return;
      const mesh = o.isMesh ? o : o.children.find((c) => c.isMesh);
      if (!mesh) return;
      mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox, c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
      mesh.geometry = mesh.geometry.clone().translate(-c.x, -c.y, -c.z);
      mesh.position.add(c.clone().multiply(mesh.scale).applyQuaternion(mesh.quaternion));
      const axis = sz.x <= sz.y && sz.x <= sz.z ? new THREE.Vector3(1, 0, 0) : sz.y <= sz.z ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
      const wc = centerOf(mesh);
      let nose = false;
      for (let p = o; p; p = p.parent) if (/^frontlandgear/.test(p.name)) nose = true;
      void wc;
      // axle axis: fixed later from the gear-down pose (body x in the wheel's own frame); the bbox guess is a fallback
      this.wheels.push({ mesh, axis, q0: mesh.quaternion.clone(), nose, ang: 0, fixed: false });
    });

    // ---- cargo: pallets on the hold floor (aft ones leave first) ----
    this._cabin(M);
    M.updateMatrixWorld(true);
    this._buildFx();
    if (!this.ai) {
      // flight deck of the Delta Simulations C-17 (c17xcockpit.js); ?pit=fg / ?pit=proc and cards without block-compressed
      // textures get the older ones below
      if (!/pit=(proc|fg)/.test(location.search)) try {
        const { C17XCockpit, c17xSupported } = await import('./c17xcockpit.js');
        if (c17xSupported(this.renderer)) { const ck = new C17XCockpit({ fm: this.fm, body: this.body, eye: this.eye, world: this.world }); ck.build(); await ck.load(this.renderer, (f) => progress(0.55 + 0.42 * f, 'C-17 kokpiti yükleniyor…')); this.cockpit = ck; }
      } catch (e) { console.warn('C-17 flight deck not loaded, older deck used', e); this.body.children.filter((o) => o.name === 'c17x-pit').forEach((o) => this.body.remove(o)); }
      const own = !!this.cockpit;
      if (!own) { this.cockpit = new C17Cockpit({ fm: this.fm, body: this.body, eye: this.eye, world: this.world }); this.cockpit.build(); }
      this.cockpit.group.visible = false;
      // the FlightGear C-17 flight deck (GPL-3.0): ?pit=proc keeps the procedural one only
      if (!/pit=proc/.test(location.search)) {
        try {
          if (!own) await this.cockpit.loadFG();
          this.eye.set(...this.cockpit.fgEye);
          const c = this.cockpit.fgCut;
          this._pitU.uCut.value.set(c.z0, c.z1, c.y0, c.x);
          // the exterior's own window glass inside the FG shell volume: hidden from inside (the FG frames carry the view)
          this.pitGlass = [];
          const inv = new THREE.Matrix4().copy(this.body.matrixWorld).invert(), bb = new THREE.Box3(), cc = new THREE.Vector3();
          this.src.updateMatrixWorld(true);
          this.src.traverse((o) => { if (o.isMesh && /glass/i.test(o.material.name)) { bb.setFromObject(o).applyMatrix4(inv).getCenter(cc); if (cc.z < c.z1 + 0.3 && cc.z > c.z0 - 0.6 && cc.y > c.y0) this.pitGlass.push(o); } });
        } catch (e) { console.warn('C-17 FG deck not loaded, procedural deck kept', e); }
      }
    }
    this.scene.add(this.root);
    this._apply({ gearPos: 1, flap: 0, sb: 0, onGround: true }, 0);
    progress(1, 'C-17 hazır');
  }

  // set one part group to a time and evaluate
  _at(g, t) { g.a.time = clamp(t, 0, 9.999); this.mixer.update(0); }

  _tail(src) {
    src.updateMatrixWorld(true);
    const bodyMeshes = [];
    src.traverse((o) => { if (o.isMesh && /^body_107$/.test(o.parent?.name || '')) bodyMeshes.push(o); });
    // stabilizer planform (model, left = +x): trailing edge z -25.7 (root) .. -25.5 (tip 9.3), elevator = aft 30 %
    const reg = (s) => {
      const p = (x, k) => [s * x, k ? -23.4 - (x - 0.7) * 0.13 : -26.4];
      return { name: s > 0 ? 'L' : 'R', poly: [p(0.7, 0), p(9.2, 0), p(9.2, 1), p(0.7, 1)], yMin: 12.2 };
    };
    const regs = [reg(1), reg(-1)];
    const groups = { L: new THREE.Group(), R: new THREE.Group() };
    for (const g of Object.values(groups)) src.add(g);
    for (const o of bodyMeshes) {
      // the model's own (simplified) flight deck panels: replaced by the C17Cockpit
      if (/^screen$/.test(o.material.name)) { o.visible = false; this.pitParts.push(o); continue; }
      let geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      // interior trim of the model's flight deck (panel housing): cleared for the C17Cockpit
      if (/^wall$/.test(o.material.name)) geo = splitRegions(geo, [{ name: 'pit', poly: [[-1.8, 16.3], [1.8, 16.3], [1.8, 20.6], [-1.8, 20.6]], yMin: 3.75 }]).rest;
      const sp = splitRegions(geo, regs);
      const keep = new THREE.Mesh(sp.rest, o.material);
      keep.castShadow = keep.receiveShadow = true;
      src.add(keep);
      for (const k of ['L', 'R']) {
        if (!sp.parts[k].attributes.position.count) continue;
        const me = new THREE.Mesh(sp.parts[k], o.material);
        me.castShadow = true;
        groups[k].add(me);
      }
      o.visible = false;
    }
    for (const k of ['L', 'R']) {
      const s = k === 'L' ? 1 : -1;
      // hinge on the elevator's leading edge, mid thickness
      const h = hinge(src, groups[k], [s * 0.7, 12.55, -23.4], [s * 9.2, 12.5, -24.5]);
      const c = new THREE.Box3().setFromObject(groups[k]).getCenter(new THREE.Vector3()).sub(h.group.position);
      h.sign = c.clone().applyAxisAngle(h.axis, 0.2).y - c.y < 0 ? 1 : -1; // + = trailing edge down
      this.surf['elev' + k] = h;
    }
    // rudder (node 'tailwing'): hinge line along its leading (forward, +z) edge
    const rud = src.getObjectByName('tailwing_98');
    if (rud) {
      const pts = [];
      rud.updateMatrixWorld(true);
      rud.traverse((o) => {
        if (!o.isMesh) return;
        const p = o.geometry.attributes.position, v = new THREE.Vector3();
        for (let i = 0; i < p.count; i++) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).clone());
      });
      const ys = pts.map((p) => p.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const front = (yy) => pts.filter((p) => Math.abs(p.y - yy) < 0.4).reduce((a, p) => (p.z > a.z ? p : a), new THREE.Vector3(0, yy, -99));
      const a = front(y0), b = front(y1);
      const grp = new THREE.Group();
      src.add(grp);
      grp.attach(rud);
      const h = hinge(src, grp, [0, a.y, a.z], [0, b.y, b.z]);
      // + = trailing edge to the body's right (model -x) = nose right
      const c = new THREE.Box3().setFromObject(grp).getCenter(new THREE.Vector3()).sub(h.group.position);
      h.sign = c.clone().applyAxisAngle(h.axis, 0.2).x - c.x < 0 ? 1 : -1;
      this.surf.rudder = h;
    }
  }

  _cabin(M) {
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x5b5a3e, roughness: 0.85 });
    const palMat = new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.9 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0xc8a020, roughness: 0.7 });
    for (const m of [crateMat, palMat, strapMat]) this.world.setupMaterial?.(m);
    this.palletTpl = A400Aircraft.pallet(crateMat, palMat, strapMat);
    this.pallets = [];
    // hold floor at model y ~1.68 (the cargo rollers); 8 pallets in pairs along the hold, aft first out
    for (let i = 0; i < 8; i++) {
      const p = this.palletTpl.clone();
      p.scale.setScalar(1 / S); // pallet size in metres, the model group is scaled
      p.position.set(0, 1.7, -2.2 + i * 2.35 / S);
      M.add(p);
      this.pallets.push(p);
    }
  }

  _buildFx() {
    const L = (color, pos, size = 0.6) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.fromArray(pos); s.scale.setScalar(size); this.body.add(s); return s;
    };
    // model +x = left wing tip: red
    this.lightsNav = [L(0xff2a1a, B(22.35, 3.62, -3.6)), L(0x22ff55, B(-22.35, 3.62, -3.6)), L(0xffffff, B(0, 13.84, -21.2), 0.6)];
    this.strobes = [L(0xffffff, B(22.4, 3.66, -4.2), 1.3), L(0xffffff, B(-22.4, 3.66, -4.2), 1.3)];
    this.beacons = [L(0xff3020, B(0, 6.35, 4.76), 1.2), L(0xff3020, B(0, 0.55, 4.76), 1.2)];
    this.landSpot = new THREE.SpotLight(0xfff4e0, 0, 600, 0.3, 0.5, 1.5);
    this.landSpot.position.fromArray(B(0, 1.3, 15.5));
    this.landSpot.target.position.set(0, -14, -110);
    this.body.add(this.landSpot, this.landSpot.target);
    this.trails = this.fm.spec.engines.map((e) => {
      const n = 160, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6 * 3), 3));
      const mat = new THREE.PointsMaterial({ map: this.smokeTex, color: 0xffffff, size: 7, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.scene.add(pts);
      return { pts, n, list: [], src: new THREE.Vector3(e.pos[0], e.pos[1], e.pos[2] + 7), t: 0 };
    });
  }

  reset() {
    for (const f of this.fx) this.scene.remove(f.s);
    this.fx = [];
    this.boom = false;
    for (const t of this.trails) t.list = [];
    this.model.visible = true;
    this.setCargo(8);
  }

  setCargo(n) {
    this.cargoLeft = n;
    this.pallets?.forEach((p, i) => (p.visible = i >= this.pallets.length - n));
  }
  // world position of the ramp's trailing edge (where a pallet leaves the aircraft)
  rampExit(out = new THREE.Vector3()) {
    return out.fromArray(B(0, 1.1, -11.6)).applyMatrix4(this.body.matrixWorld);
  }

  setInterior(inside) {
    this.inside = inside;
  }

  // interior trim of the flight deck, drawn on the model's own skin / window frame meshes while the camera is in the
  // cockpit (uPit): inside the deck volume (body frame) the window posts + sills are dark grey, the side walls and
  // ceiling the C-17's light grey trim with panel seams; ambient damped (a closed roof, not the open sky)
  _pitLining(m) {
    const prev = m.onBeforeCompile, U = this._pitU, frame = m.name === 'connect';
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'uniform mat4 uBodyInv;\nvarying vec3 vBodyP;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vBodyP = (uBodyInv * modelMatrix * vec4(transformed, 1.0)).xyz;`);
      sh.fragmentShader = 'uniform float uPit;\nuniform vec4 uCut;\nvarying vec3 vBodyP;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        // FG flight deck loaded: inside its shell volume the skin is the FG model's (no double walls / frames)
        if (uPit > 0.5 && vBodyP.z > uCut.x && vBodyP.z < uCut.y && vBodyP.y > uCut.z && abs(vBodyP.x) < uCut.w) discard;`).replace('#include <map_fragment>', `#include <map_fragment>
        float inPit = uPit * step(vBodyP.z, -15.7) * step(0.15, vBodyP.y) * step(abs(vBodyP.x), 2.6);
        if (inPit > 0.5) {
          ${frame ? 'vec3 c = vec3(0.028, 0.03, 0.032);' : `float seam = 1.0 - smoothstep(0.003, 0.009, abs(fract(vBodyP.z * 1.4) - 0.5) * 0.7);
          vec3 c = vec3(0.33, 0.34, 0.345) * (0.97 + 0.03 * sin(vBodyP.z * 6.1 + vBodyP.y * 2.7)) * (1.0 - 0.35 * seam);`}
          diffuseColor.rgb = c;
        }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (uPit * step(vBodyP.z, -15.7) * step(0.15, vBodyP.y) > 0.5) roughnessFactor = 0.85;`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        if (uPit * step(vBodyP.z, -15.7) * step(0.15, vBodyP.y) > 0.5) metalnessFactor = 0.0;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (uPit * step(vBodyP.z, -15.7) * step(0.15, vBodyP.y) > 0.5) { reflectedLight.indirectDiffuse *= 0.6; reflectedLight.indirectSpecular *= 0.2;
          // the skin is a single thin surface: its inner (back) face takes the outer face's shadow-map depth and so
          // got full sun on the ceiling (both face sides). Inside, the lining sees the sun only through the windows -> damped
          ${frame ? '' : 'reflectedLight.directDiffuse *= 0.2; reflectedLight.directSpecular *= 0.05;'} }`);
    };
    const key = m.customProgramCacheKey?.bind(m);
    m.customProgramCacheKey = () => (key ? key() : '') + 'c17pit' + (frame ? 'F' : 'W');
    m.needsUpdate = true;
  }

  // all clip-driven parts from a sim state
  _apply(s, dt) {
    const fm = this.fm, A = this.act;
    const set = (k, deploy) => { const g = A[k]; if (g) g.a.time = clamp(g.t1 - clamp(deploy, 0, 1) * (g.t1 - g.t0), 0, 9.999); };
    const fl = clamp(s.flap ?? fm.flap ?? 0, 0, 1);
    const onG = !!s.onGround;
    const ail = clamp(fm.surf?.aileron || 0, -1, 1);
    // spoilers: speedbrake (lift dump on the ground) + roll spoilers on the down-going wing
    const sb = clamp(s.sb || 0, 0, 1);
    const rollL = Math.max(0, -ail - 0.15) * 0.6, rollR = Math.max(0, ail - 0.15) * 0.6;
    const k = dt ? Math.min(1, dt * 4) : 1;
    this.sbPos[0] += (Math.max(sb, rollL) - this.sbPos[0]) * k;
    this.sbPos[1] += (Math.max(sb, rollR) - this.sbPos[1]) * k;
    set('sbL', this.sbPos[0]); set('sbR', this.sbPos[1]);
    set('flapL', fl); set('flapR', fl);
    set('ailL', fl * 0.6); set('ailR', fl * 0.6); // ailerons droop with the flaps
    // slats: out with any flap
    this.slatPos = clamp(this.slatPos + ((fl > 0.02 ? 1 : 0) - this.slatPos) * (dt ? Math.min(1, dt * 0.6) : 1), 0, 1);
    set('slat', this.slatPos);
    // thrust reversers: deployed on the ground with the throttles at idle and the speed brakes out
    const revWant = onG && (s.throttle ?? fm.controls.throttle) < 0.05 && sb > 0.5 && Math.hypot(fm.vel[0], fm.vel[2]) > 8 ? 1 : 0;
    this.revPos = clamp(this.revPos + (revWant - this.revPos) * (dt ? Math.min(1, dt * 1.5) : 1), 0, 1);
    set('rev', this.revPos);
    // aft ramp + upper cargo door: ~level for an airdrop in flight, down to the ground when parked
    const want = s.bay ? 1 : 0;
    this.bayPos = clamp(this.bayPos + (want ? 1 : -1) * (dt || 0) / 7, 0, 1);
    if (!dt) this.bayPos = want;
    const rampK = onG ? this.bayPos : this.bayPos * 0.62;
    set('ramp', rampK); set('ramp2', rampK);
    // crew door + paratroop doors: open when parked with the engines stopped
    const parked = onG && Math.hypot(fm.vel[0], fm.vel[2]) < 0.3 && (s.n2 ?? 0) < 5;
    this.doorPos = clamp(this.doorPos + ((parked ? 1 : 0) - this.doorPos) * (dt ? Math.min(1, dt * 0.5) : 1), 0, 1);
    set('crew', ease(this.doorPos));
    set('troop', s.bay && !onG && s.troops ? 1 : 0);
    // gear: clip 5 s (down) -> 9 s (up, doors shut)
    set('gear', clamp(s.gearPos ?? 1, 0, 1));
    this.mixer.update(0);
    // aileron roll deflection on top of the droop (+ aileron = right wing down: left TE down)
    for (const a of this.ailerons) a.o.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(a.axis, (a.side === 'L' ? 1 : -1) * ail * 20 * DEG));
  }

  _set(name, deg) { const h = this.surf[name]; if (h) h.set(deg * DEG * h.sign); }

  update(dt, s) {
    const fm = this.fm;
    this.root.position.set(fm.pos[0], fm.pos[1], fm.pos[2]);
    this.root.quaternion.set(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const sf = fm.surf;
    this._apply(s, dt);
    // elevators (+ elevator = nose up -> trailing edge up), rudder (+ = nose right)
    const el = -sf.elevator * 25;
    this._set('elevL', el); this._set('elevR', el);
    this._set('rudder', (sf.rudder || 0) * 28);
    // engines: N2 -> spool (fan ~ 40 rev/s drawn slower: aliasing)
    const spin = (s.n2 > 1 ? clamp(s.n2 / 100, 0, 1) : 0) * 9;
    for (const f of this.fans) f.piv.rotation.z += f.dir * spin * f.k * dt;
    // wheels roll with fm.gearState omega
    const gs = fm.gearState || [];
    if (!s.paused) for (const w of this.wheels) {
      if (!w.fixed && (s.gearPos ?? 1) > 0.995) {
        // the axle is the body's lateral axis with the gear down and locked: express it in the wheel frame
        w.mesh.quaternion.copy(w.q0);
        w.mesh.updateWorldMatrix(true, false);
        const qm = w.mesh.getWorldQuaternion(new THREE.Quaternion()), qb = this.body.getWorldQuaternion(new THREE.Quaternion());
        w.axis = new THREE.Vector3(1, 0, 0).applyQuaternion(qb).applyQuaternion(qm.invert()).normalize();
        w.fixed = true;
      }
      const st = gs[w.nose ? 0 : 1];
      w.ang = (w.ang + (st?.omega || 0) * dt) % (Math.PI * 2);
      w.mesh.quaternion.copy(w.q0).multiply(_wq.setFromAxisAngle(w.axis, w.ang));
    }
    // lights
    const t = s.simTime || 0;
    for (const l of this.lightsNav) { l.visible = !!s.lights; l.material.opacity = s.night ? 1 : 0.55; }
    for (const l of this.strobes) l.visible = !!s.lights && (t % 1.2) < 0.06;
    for (const l of this.beacons) l.visible = !!s.lights && ((t + 0.3) % 1.0) < 0.12;
    this.landSpot.intensity = s.landLight && (s.gearPos ?? 1) > 0.98 ? (s.night ? 2200 : 500) : 0;
    // contrails above ~28 000 ft
    this.root.updateMatrixWorld(true);
    const alt = fm.pos[1] * 3.28084, con = fm.engineRunning === false ? 0 : clamp((alt - 28000) / 4000, 0, 1);
    for (const tr of this.trails) {
      tr.t += dt;
      if (tr.t > 0.06 && !s.paused) {
        tr.t = 0;
        if (con > 0) { tr.list.unshift(tr.src.clone().applyMatrix4(this.body.matrixWorld)); if (tr.list.length > tr.n) tr.list.pop(); }
        else if (tr.list.length) tr.list.pop();
      }
      const arr = tr.pts.geometry.attributes.position.array, Lst = tr.list;
      let k = 0;
      for (let i = 0; i + 1 < Lst.length; i++) {
        const a = Lst[i], c = Lst[i + 1];
        for (let j = 0; j < 6; j++) { const f = j / 6; arr[k++] = a.x + (c.x - a.x) * f; arr[k++] = a.y + (c.y - a.y) * f; arr[k++] = a.z + (c.z - a.z) * f; }
      }
      tr.pts.geometry.attributes.position.needsUpdate = true;
      tr.pts.geometry.setDrawRange(0, k / 3);
      tr.pts.material.opacity += ((con * 0.65) - tr.pts.material.opacity) * Math.min(1, dt * 2);
      tr.pts.visible = tr.list.length > 1;
    }
    s.rev = this.revPos;
    if (this._pitU) {
      this._pitU.uPit.value = this.inside ? 1 : 0;
      if (this.pitGlass && this._glassIn !== this.inside) { this._glassIn = this.inside; for (const o of this.pitGlass) o.visible = !this.inside; }
      // body frame of the current render (matrixWorld is final in onBeforeRender; a frame-old matrix would slide the
      // trim region by v * dt)
      if (this.inside && !this._pitHooked) {
        this._pitHooked = true;
        const inv = this._pitU.uBodyInv.value, body = this.body;
        const hook = () => { inv.copy(body.matrixWorld).invert(); };
        this.src.traverse((o) => { if (o.isMesh && this._pitMats.has(o.material)) o.onBeforeRender = hook; });
      }
    }
    if (this.cockpit) {
      this.cockpit.group.visible = this.inside || (s.camDist ?? 1e9) < 22;
      // the FG deck shell is the FG fuselage's nose section: larger than our skin in places -> inside views only
      if (this.cockpit.fgShell && this._shellIn !== this.inside) { this._shellIn = this.inside; for (const o of this.cockpit.fgShell) o.visible = this.inside; }
      if (this.cockpit.group.visible) this.cockpit.update(dt, s);
    }
    if (fm.damage.destroyed && !this.boom && !this.noExplode && !s.paused) { this.boom = true; this._explode(); }
    if (this.fx.length) this._updateFx(dt);
  }

  _explode() { A400Aircraft.prototype._explode.call(this); }
  _updateFx(dt) { A400Aircraft.prototype._updateFx.call(this, dt); }
}
