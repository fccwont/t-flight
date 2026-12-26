// Skid marks / gouges: ring buffer of thin ground-aligned quads in one mesh. Each segment is an independent quad
// (start edge = previous end edge of its track), laid a few cm above world.groundAt().height.
import * as THREE from 'three';

function streakTexture(w = 64, h = 64) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  const img = g.createImageData(w, h);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const col = [];
  for (let x = 0; x < w; x++) col.push(0.55 + 0.45 * rnd());
  for (let x = 0; x < w; x++) {
    const e = Math.sin((x + 0.5) / w * Math.PI) ** 0.6; // soft edges across the track
    for (let y = 0; y < h; y++) {
      const v = Math.max(0, Math.min(1, e * (col[x] * 0.8 + 0.2 * rnd())));
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = v * 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class SkidMarks {
  constructor({ capacity = 1500, setup } = {}) {
    this.cap = capacity;
    this.head = 0;
    this.count = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(capacity * 12);
    this.col = new Float32Array(capacity * 16);
    this.uv = new Float32Array(capacity * 8);
    const nor = new Float32Array(capacity * 12);
    for (let i = 0; i < capacity * 4; i++) nor[i * 3 + 1] = 1;
    const idx = new Uint32Array(capacity * 6);
    for (let i = 0; i < capacity; i++) {
      const b = i * 4, k = i * 6;
      idx[k] = b; idx[k + 1] = b + 1; idx[k + 2] = b + 2; idx[k + 3] = b + 1; idx[k + 4] = b + 3; idx[k + 5] = b + 2;
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aUv = new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('color', this.aCol);
    g.setAttribute('uv', this.aUv);
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    this.geo = g;
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, map: streakTexture(), transparent: true, depthWrite: false,
      roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    setup?.(this.material);
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'fxSkidMarks';
    this.mesh.visible = false;
    this._lo = capacity; this._hi = -1;
    this._attrs = [[this.aPos, 12], [this.aCol, 16], [this.aUv, 8]];
  }

  // quad from edge (ax,az)-(bx,bz) [start, left/right] to (cx,cz)-(dx,dz) [end]; y per edge; world coords
  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, r, g, b, a0, a1, v0, v1) {
    const i = this.head;
    this.head = (i + 1) % this.cap;
    if (this.count < this.cap) this.count++;
    const o = this.mesh.position, p = this.pos, k = i * 12;
    p[k] = ax - o.x; p[k + 1] = ay - o.y; p[k + 2] = az - o.z;
    p[k + 3] = bx - o.x; p[k + 4] = by - o.y; p[k + 5] = bz - o.z;
    p[k + 6] = cx - o.x; p[k + 7] = cy - o.y; p[k + 8] = cz - o.z;
    p[k + 9] = dx - o.x; p[k + 10] = dy - o.y; p[k + 11] = dz - o.z;
    const c = this.col, j = i * 16;
    for (let q = 0; q < 4; q++) { c[j + q * 4] = r; c[j + q * 4 + 1] = g; c[j + q * 4 + 2] = b; c[j + q * 4 + 3] = q < 2 ? a0 : a1; }
    const u = this.uv, m = i * 8;
    u[m] = 0; u[m + 1] = v0; u[m + 2] = 1; u[m + 3] = v0; u[m + 4] = 0; u[m + 5] = v1; u[m + 6] = 1; u[m + 7] = v1;
    if (i < this._lo) this._lo = i;
    if (i > this._hi) this._hi = i;
    this.mesh.visible = true;
  }

  update() {
    if (this._hi < this._lo) return;
    const lo = this._lo, n = this._hi - lo + 1;
    for (const [at, s] of this._attrs) {
      at.clearUpdateRanges();
      at.addUpdateRange(lo * s, n * s);
      at.needsUpdate = true;
    }
    this._lo = this.cap; this._hi = -1;
  }

  rebase(dx, dy, dz) {
    const p = this.pos;
    for (let i = 0; i < p.length; i += 3) { p[i] -= dx; p[i + 1] -= dy; p[i + 2] -= dz; }
    this._lo = 0; this._hi = this.cap - 1;
  }

  clear() {
    this.pos.fill(0);
    this.col.fill(0);
    this.head = this.count = 0;
    this._lo = 0; this._hi = this.cap - 1;
    this.mesh.visible = false;
  }
}
