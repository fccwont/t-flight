// Aircraft shown in the menu: one model on a plain grey floor. Drag = turn, wheel = zoom. Draws only when something
// changes. Models: assets/ui/show/<id>.glb (tools/showbake.mjs: right +x, up +y, nose -z, wheels on y = 0).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { applyLivery, liveryList } from '../aircraft/liveries.js';
import { paintSkin } from '../f22/skins.js';
import { FIGHTERS } from '../f22/roster.js';

const MIL = new Set(['f22', 'b2', 'f117', 'sr71', 'a400', 'c17', ...Object.keys(FIGHTERS)]); // paint schemes: sim/f22/skins.js
const YAW = 0.68, PITCH = 0.17;
// plain overcast surroundings: bright sky, grey ground
function skyRoom() {
  const g = new THREE.SphereGeometry(10, 32, 24), P = g.attributes.position, c = [];
  for (let i = 0; i < P.count; i++) { const y = P.getY(i) / 10, k = Math.max(0, y); y < -0.02 ? c.push(0.3, 0.31, 0.32) : c.push(0.92 + 0.35 * k, 0.96 + 0.4 * k, 1 + 0.5 * k); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return new THREE.Scene().add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
}

export class AcViewer {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true }));
    r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    r.toneMapping = THREE.NeutralToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const s = (this.scene = new THREE.Scene()), pm = new THREE.PMREMGenerator(r);
    s.environment = pm.fromScene(skyRoom(), 0.02).texture; s.environmentIntensity = 0.8; pm.dispose();
    this.sun = new THREE.DirectionalLight(0xffffff, 2.1); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.radius = 5; this.sun.shadow.normalBias = 0.03;
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.3 })); this.floor.receiveShadow = true;
    s.add(this.sun, this.sun.target, this.floor);
    this.cam = new THREE.PerspectiveCamera(24, 2, 0.1, 2000);
    this.yaw = YAW; this.pitch = PITCH; this.zoom = 1; this.cur = null; this.seq = 0;
    let d = null;
    canvas.addEventListener('pointerdown', (e) => { d = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!d) return;
      this.yaw -= (e.clientX - d[0]) * 0.007; this.pitch = Math.max(0, Math.min(1.4, this.pitch + (e.clientY - d[1]) * 0.005)); d = [e.clientX, e.clientY]; this.draw();
    });
    for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => (d = null));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.max(0.3, Math.min(1.4, this.zoom * Math.exp(e.deltaY * 0.001))); this.draw(); }, { passive: false });
    canvas.addEventListener('dblclick', () => { this.yaw = YAW; this.pitch = PITCH; this.zoom = 1; this.draw(); });
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  // the model stays on screen until the next one is ready
  async show(id, livery = 'default') {
    const n = ++this.seq;
    if (this.cur?.id !== id) {
      this.loader ||= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const g = await this.loader.loadAsync(new URL(`../../assets/ui/show/${id}.glb`, import.meta.url).href);
      if (n !== this.seq) { this._free(g.scene); return false; }
      const o = g.scene;
      o.traverse((m) => { if (m.isMesh) { m.castShadow = !m.material.transparent; m.receiveShadow = true; if (m.material.map) m.material.map.anisotropy = 8; } });
      if (id === 'an225') (await import('../aircraft/an225/An225Aircraft.js')).paintShowroom(o, this.renderer);
      if (liveryList(id).length) await applyLivery(o, id, livery, this.renderer);
      if (MIL.has(id)) { paintSkin(o, id, livery); await o.userData.skinReady; }
      if (n !== this.seq) { this._free(o); return false; }
      if (this.cur) { this.scene.remove(this.cur.o); this._free(this.cur.o); }
      const box = new THREE.Box3().setFromObject(o), R = box.getSize(new THREE.Vector3()).length() / 2;
      this.cur = { id, o, box, R };
      this.yaw = YAW; this.pitch = PITCH; this.zoom = 1;
      this.scene.add(o);
      this.floor.scale.setScalar(R * 8);
      this.sun.position.set(R * 0.9, R * 2.4, -R * 0.7);
      Object.assign(this.sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: R * 0.5, far: R * 5 }); this.sun.shadow.camera.updateProjectionMatrix();
      this.renderer.shadowMap.needsUpdate = true;
    } else if (liveryList(id).length) { await applyLivery(this.cur.o, id, livery, this.renderer); if (n !== this.seq) return false; }
    if (MIL.has(id)) { paintSkin(this.cur.o, id, livery); await this.cur.o.userData.skinReady; }
    this.draw();
    return true;
  }

  _free(o) { // (airline textures are shared and cached by liveries.js: only the model's own go)
    o.traverse((m) => { if (!m.isMesh) return; m.geometry.dispose(); (m.material.userData.mapDefault || m.material.map)?.dispose(); m.material.normalMap?.dispose(); m.material.dispose(); });
  }

  draw() { this._raf ||= requestAnimationFrame(() => { this._raf = 0; this.render(); }); }

  // distance at which the model fits the canvas from this direction
  _fit(yaw, pitch) {
    const c = this.cam, b = this.cur.box, d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const f = d.clone().negate(), r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(), u = new THREE.Vector3().crossVectors(r, f), t = Math.tan((c.fov * Math.PI) / 360), p = new THREE.Vector3();
    let D = 0;
    const cy = (b.min.y + b.max.y) / 2;
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? b.max.x : b.min.x, (i & 2 ? b.max.y : b.min.y) - cy, i & 4 ? b.max.z : b.min.z);
      D = Math.max(D, p.dot(d) + Math.abs(p.dot(u)) / (t * 0.98), p.dot(d) + Math.abs(p.dot(r)) / (t * c.aspect * 0.94));
    }
    return { d, D, cy };
  }

  render() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || !this.cur) return;
    const s = this.renderer.getSize(new THREE.Vector2());
    if (s.x !== w || s.y !== h) this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    const { d, cy } = this._fit(this.yaw, this.pitch), D = this._fit(YAW, PITCH).D * 0.92; // size stays the same while turning
    this.cam.position.copy(d).multiplyScalar(D * this.zoom); this.cam.position.y = Math.max(0.15, this.cam.position.y + cy);
    this.cam.near = Math.max(0.05, D * 0.02); this.cam.far = D * 8; this.cam.updateProjectionMatrix();
    this.cam.lookAt(0, cy, 0);
    this.renderer.render(this.scene, this.cam);
  }
}
