// World shadow cascades: a middle box (a few hundred metres) and a far box (1.4-2.6 km) share one depth atlas on a second,
// zero-intensity directional light (always directional shadow #1; shaderlib samples it beyond the crisp near box around the
// aircraft). The world stands still, so a box is redrawn only when its snapped centre or the sun moved, and now and then
// for what streams in or drives about: sharper than one big map redrawn every few frames, and cheaper.
import * as THREE from 'three';
import { U } from './shaderlib.js';

const RANGE = 29900, NEAR = 100, BACK = 15000; // depth range along the light

export class WorldCascades {
  constructor({ tile, mid, far }) {
    const light = (this.light = new THREE.DirectionalLight(0xffffff, 0)), sh = (this.shadow = light.shadow);
    sh.mapSize.set(tile, tile);
    sh.normalBias = 0.25;
    sh.bias = 0; // (built into the matrices, per box)
    sh.camera.layers.set(5); // only world geometry casts here: the player's aircraft is inside the near box
    sh.autoUpdate = false;
    sh._frameExtents = new THREE.Vector2(2, 1);
    this.dir = new THREE.Vector3(0, 0, 0);
    this.boxes = [mid, far].map((ext, i) => ({
      i, ext, step: ext * (i ? 0.15 : 0.2), ahead: ext * (i ? 0.55 : 0.4), every: i ? 4 : 0.8, texel: (2 * ext) / tile, t: -1e9, dirty: true,
      cam: new THREE.OrthographicCamera(-ext, ext, ext, -ext, NEAR, NEAR + RANGE), frustum: new THREE.Frustum(), m: new THREE.Matrix4(),
      pos: new THREE.Vector3(1e9, 0, 0), next: new THREE.Vector3(), vp: new THREE.Vector4(i, 0, 1, 1),
    }));
    this.active = this.boxes[0];
    sh.getViewportCount = () => 1;
    sh.getViewport = () => this.active.vp;
    sh.getCamera = () => this.active.cam;
    sh.getFrustum = () => this.active.frustum;
    sh.updateMatrices = () => this._matrices();
    this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Matrix4(), new THREE.Vector3()];
    U.uShTile.value.set(1 / (2 * tile), 1 / tile, 1.5 / (2 * tile), 1.5 / tile);
  }

  update(camera, L, on) {
    this.t = performance.now() / 1000;
    if (!on) { this.shadow.needsUpdate = false; return; }
    // the sun drifts: refresh both boxes together (their coordinates share one light frame)
    if (this.dir.dot(L) < 0.9999995) { this.dir.copy(L); for (const b of this.boxes) b.dirty = true; }
    const [up, right, up2, , fw] = this._v, D = this.dir;
    up.set(Math.abs(D.y) > 0.99 ? 1 : 0, Math.abs(D.y) > 0.99 ? 0 : 1, 0);
    right.crossVectors(up, D).normalize(); up2.crossVectors(D, right);
    camera.getWorldDirection(fw);
    const h = Math.hypot(fw.x, fw.z) || 1, k = Math.min(1, h * 1.4) / h, cp = camera.position;
    let pick = null;
    for (const b of this.boxes) {
      const x = cp.x + fw.x * k * b.ahead, y = Math.min(cp.y, 3000), z = cp.z + fw.z * k * b.ahead;
      const snap = (v, s) => Math.round(v / s) * s, st = Math.round(b.step / b.texel) * b.texel;
      const a = snap(x * right.x + y * right.y + z * right.z, st), c = snap(x * up2.x + y * up2.y + z * up2.z, st), d = snap(x * D.x + y * D.y + z * D.z, 200);
      b.next.set(right.x * a + up2.x * c + D.x * d, right.y * a + up2.y * c + D.y * d, right.z * a + up2.z * c + D.z * d);
      if (!b.dirty && b.next.distanceToSquared(b.pos) > 1) b.dirty = true;
      // one box per frame; a changed one first, then the one whose refresh is most overdue
      const late = b.dirty ? 1e6 - b.i : this.t - b.t - b.every;
      if (late > 0 && (!pick || late > pick.late)) { b.late = late; pick = b; }
    }
    this.shadow.needsUpdate = false;
    if (!pick) return;
    this.active = pick;
    const map = this.shadow.map;
    if (map) { map.scissorTest = true; map.scissor.set(pick.i * this.shadow.mapSize.x, 0, this.shadow.mapSize.x, this.shadow.mapSize.y); }
    this.shadow.needsUpdate = true;
  }

  // called by three right before the active box is drawn
  _matrices() {
    const b = this.active, sh = this.shadow, D = this.dir, [up, , , tmp] = this._v;
    b.pos.copy(b.next); b.t = this.t; b.dirty = false; b.on = true;
    const c = b.cam;
    c.layers.mask = sh.camera.layers.mask;
    c._reversedDepth = sh.camera._reversedDepth;
    c.updateProjectionMatrix();
    c.up.set(Math.abs(D.y) > 0.99 ? 1 : 0, Math.abs(D.y) > 0.99 ? 0 : 1, 0);
    c.position.copy(b.pos).addScaledVector(D, BACK);
    c.lookAt(up.copy(b.pos));
    c.updateMatrixWorld();
    sh._updateMatrix(c, b.m, b.frustum);
    // depth offset for this box: a constant plus what one texel spans in depth on level ground
    const cot = Math.sqrt(Math.max(0, 1 - D.y * D.y)) / Math.max(D.y, 0.05);
    const off = Math.min(12, (b.i ? 0.7 : 0.12) + b.texel * 0.95 * cot) / RANGE;
    tmp.makeTranslation(0, 0, c._reversedDepth ? off : -off);
    b.m.premultiply(tmp);
    // the varying carries the far box; the middle box is a scale + offset of it (same light frame)
    const [m, f] = this.boxes;
    if (b === f) sh.matrix.copy(f.m);
    if (m.on && f.on) {
      const e = tmp.copy(sh.matrix).invert().premultiply(m.m).elements;
      U.uShMidS.value.set(e[0], e[5], e[10]); U.uShMidO.value.set(e[12], e[13], e[14]);
    }
  }
}
