// Learjet 35A cockpit detail pack: hand-built geometry and scanned PBR materials layered on the model's own cockpit
// (model space: Y up, nose −X, captain side +Z, metres — same as lj35_dashmap.json). Everything is placed against the
// real cockpit shell by raycasting, so it hugs the curved side walls / headliner instead of floating.
//   · window surrounds: moulded trim + rubber gasket swept along the boundary of the cockpit glass, centre-post cover
//   · smoked sun visors on rails, standby-compass bracket
//   · circuit-breaker panels on both side walls (instanced breakers, engraved face plates)
//   · padded arm rests with stitching, map pockets with charts, oxygen-mask boxes, fire extinguisher
//   · overhead console with eyeball vents, dome / reading lights; headsets hanging on hooks behind the seats
//   · checklist clipboard on the captain's yoke
// Interface: build() once after the cockpit is loaded; update(dt, { inside, near, panelLight, dusk }).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TEX = 'assets/mmo/textures/';

// ---------------------------------------------------------------- materials
function pbrSet(loader, name, repeat = 1, srgbOnly = false) {
  const t = (s, srgb) => {
    const tx = loader.load(`${TEX}${name}_${s}.jpg`);
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(repeat, repeat); tx.anisotropy = 8;
    if (srgb) tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  };
  return srgbOnly ? { map: t('diff', true) } : { map: t('diff', true), normalMap: t('nor'), roughnessMap: t('arm') };
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Circuit-breaker face plate: dark grey, white engraved group labels, ruled rows.
function cbPlateTexture(side) {
  const groups = side > 0
    ? [['PITOT HT', 'L PITOT', 'R PITOT', 'STALL'], ['LIGHTS', 'NAV', 'BCN', 'STROBE', 'LDG L', 'LDG R'], ['ENGINE', 'L IGN', 'L START', 'L FUEL', 'L N1'], ['ANTI-ICE', 'WSHLD', 'L NAC', 'WING']]
    : [['AVIONICS', 'NAV 1', 'COM 1', 'ADF', 'XPDR', 'DME'], ['FLIGHT', 'AP', 'YAW D', 'TRIM', 'FD'], ['ENGINE', 'R IGN', 'R START', 'R FUEL', 'R N1'], ['ELEC', 'L GEN', 'R GEN', 'BUS TIE', 'INV']];
  return canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#2b2d30'; g.fillRect(0, 0, w, h);
    const grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, 'rgba(255,255,255,0.05)'); grad.addColorStop(1, 'rgba(0,0,0,0.15)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(230,230,225,0.55)'; g.lineWidth = 2; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#e6e4de'; g.font = '600 22px Arial'; g.textAlign = 'center';
    const rows = 4, cols = 12;
    for (let r = 0; r < rows; r++) {
      const y0 = 30 + r * (h - 40) / rows;
      const grp = groups[r], name = grp[0], items = grp.slice(1);
      g.font = '700 20px Arial'; g.fillText(name, w / 2, y0 + 18);
      g.beginPath(); g.moveTo(40, y0 + 26); g.lineTo(w / 2 - 70, y0 + 26); g.moveTo(w / 2 + 70, y0 + 26); g.lineTo(w - 40, y0 + 26); g.stroke();
      g.font = '500 15px Arial';
      for (let c = 0; c < cols; c++) g.fillText(items[c % items.length], 55 + c * (w - 110) / (cols - 1), y0 + 100);
      g.font = '500 13px Arial';
      for (let c = 0; c < cols; c++) g.fillText(String([5, 7.5, 10, 15, 20, 5][(c + r) % 6]), 55 + c * (w - 110) / (cols - 1), y0 + 42);
    }
  });
}

function placardTexture(text, sub, bg = '#1d1e20', fg = '#e8e6e0') {
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = fg; g.textAlign = 'center'; g.font = '800 46px Arial'; g.fillText(text, w / 2, sub ? 62 : 80);
    if (sub) { g.font = '600 20px Arial'; g.fillText(sub, w / 2, 100); }
  });
}

function checklistTexture() {
  return canvasTex(512, 720, (g, w, h) => {
    g.fillStyle = '#f2f0e8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b4f8c'; g.fillRect(0, 0, w, 70);
    g.fillStyle = '#fff'; g.font = '800 30px Arial'; g.textAlign = 'center'; g.fillText('LEARJET 35A', w / 2, 32); g.font = '600 20px Arial'; g.fillText('NORMAL PROCEDURES', w / 2, 58);
    const items = [['BEFORE START', ''], ['Parking brake', 'SET'], ['Battery switches', 'ON'], ['Inverters', 'ON'], ['Fuel quantity', 'CHECK'], ['Beacon', 'ON'],
      ['ENGINE START', ''], ['Start switch', 'ON'], ['N2 12%', 'THROTTLE IDLE'], ['ITT', 'MONITOR'], ['Generator', 'ON'],
      ['BEFORE TAKEOFF', ''], ['Flaps', '8° / 20°'], ['Trim', 'SET'], ['Spoilers', 'RETRACT'], ['Pitot heat', 'ON'], ['Transponder', 'ALT']];
    g.textAlign = 'left';
    let y = 110;
    for (const [a, b] of items) {
      if (!b) { g.fillStyle = '#1b4f8c'; g.font = '800 22px Arial'; g.fillText(a, 24, y); y += 34; continue; }
      g.fillStyle = '#222'; g.font = '500 20px Arial'; g.fillText(a, 34, y);
      g.textAlign = 'right'; g.fillText(b, w - 24, y); g.textAlign = 'left';
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.setLineDash([2, 5]); g.beginPath(); g.moveTo(40 + g.measureText(a).width, y - 6); g.lineTo(w - 30 - g.measureText(b).width, y - 6); g.stroke(); g.setLineDash([]);
      y += 33;
    }
  });
}

function chartTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#f4f1e6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(40,90,160,0.55)'; g.lineWidth = 1;
    for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(w / 2, h / 2, 20 + i * 18, 0, 6.283); g.stroke(); }
    g.strokeStyle = 'rgba(120,40,120,0.6)'; g.lineWidth = 3;
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(Math.random() * w, Math.random() * h); g.lineTo(Math.random() * w, Math.random() * h); g.stroke(); }
    g.fillStyle = '#1b3f6c'; g.font = '700 26px Arial'; g.fillText('ENROUTE L-14', 20, 40);
  });
}

// ---------------------------------------------------------------- geometry helpers
// Sweep a 2D profile [[u, v], ...] along a polyline; frame per point: T tangent, U (u axis), Vv (v axis).
function sweep(points, frames, profile, closed = false) {
  const pos = [], idx = [], np = profile.length, n = points.length;
  for (let i = 0; i < n; i++) {
    const { u, v } = frames[i];
    for (const [a, b] of profile) { const p = points[i].clone().addScaledVector(u, a).addScaledVector(v, b); pos.push(p.x, p.y, p.z); }
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const i2 = (i + 1) % n;
    for (let k = 0; k < np - 1; k++) {
      const a = i * np + k, b = i2 * np + k, c = i2 * np + k + 1, d = i * np + k + 1;
      idx.push(a, b, c, a, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // u along the length (metres) for tiling textures
  const uv = new Float32Array(n * np * 2); let acc = 0;
  for (let i = 0; i < n; i++) { if (i) acc += points[i].distanceTo(points[i - 1]); for (let k = 0; k < np; k++) { uv[(i * np + k) * 2] = acc * 6; uv[(i * np + k) * 2 + 1] = k / (np - 1); } }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

function tubeAlong(pts, r, seg = 8, closed = false) {
  const curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
  return new THREE.TubeGeometry(curve, Math.max(8, pts.length * 4), r, seg, closed);
}

// orient a mesh so its local +Z is `normal` and local +Y is as close as possible to `up`
function orient(obj, p, normal, up = V(0, 1, 0)) {
  const z = normal.clone().normalize(), x = up.clone().cross(z).normalize(), y = z.clone().cross(x);
  obj.matrix.makeBasis(x, y, z).setPosition(p);
  obj.matrix.decompose(obj.position, obj.quaternion, obj.scale);
  return obj;
}

// ---------------------------------------------------------------- the detail pack
export class Lj35Interior {
  constructor({ model, cockpit, renderer, world }) {
    this.model = model; this.cockpit = cockpit; this.renderer = renderer; this.world = world;
    this.root = new THREE.Group(); this.root.name = 'lj35-interior';
    model.add(this.root);
    this.lamps = [];
  }

  build() {
    const model = this.model; model.updateMatrixWorld(true);
    this.inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const loader = new THREE.TextureLoader();
    const L = pbrSet(loader, 'leather_black', 6), S = pbrSet(loader, 'steel_dark', 2), W = pbrSet(loader, 'wool', 5);
    this.M = {
      trim: new THREE.MeshPhysicalMaterial({ ...L, color: 0x3a3b3e, roughness: 0.62, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x404044), envMapIntensity: 0.35 }),
      leather: new THREE.MeshPhysicalMaterial({ ...L, color: 0x2a2b2e, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x3a3a3c), envMapIntensity: 0.4 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x0e0e0f, roughness: 0.85, envMapIntensity: 0.2 }),
      plastic: new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.55, metalness: 0, envMapIntensity: 0.45 }),
      plasticGrey: new THREE.MeshStandardMaterial({ color: 0x4a4c50, roughness: 0.5, envMapIntensity: 0.45 }),
      metal: new THREE.MeshStandardMaterial({ ...S, color: 0xb8bcc2, metalness: 0.85, roughness: 0.38, envMapIntensity: 0.7 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 1, roughness: 0.16, envMapIntensity: 0.9 }),
      cloth: new THREE.MeshStandardMaterial({ ...W, color: 0x55575c, roughness: 1, envMapIntensity: 0.25 }),
      stitch: new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 0.8 }),
      red: new THREE.MeshPhysicalMaterial({ color: 0xa3150f, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.15, envMapIntensity: 0.6 }),
      visor: new THREE.MeshPhysicalMaterial({ color: 0x24302a, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 0.6 }),
      paper: new THREE.MeshStandardMaterial({ map: checklistTexture(), roughness: 0.9, envMapIntensity: 0.3 }),
      chart: new THREE.MeshStandardMaterial({ map: chartTexture(), roughness: 0.92, envMapIntensity: 0.3 }),
      lampOff: new THREE.MeshStandardMaterial({ color: 0xd8d6cc, emissive: 0xfff1d6, emissiveIntensity: 0, roughness: 0.3 }),
    };
    this._collectShell();
    const parts = [
      ['window trims', () => this._windowTrims()],
      ['sun visors', () => this._visors()],
      ['breaker panels', () => { this._breakers(1); this._breakers(-1); }],
      ['arm rests', () => { this._armRest(1); this._armRest(-1); }],
      ['side pockets', () => { this._pocket(1); this._pocket(-1); }],
      ['overhead', () => this._overhead()],
      ['headsets', () => { this._headset(1); this._headset(-1); }],
      ['oxygen boxes', () => { this._oxygen(1); this._oxygen(-1); }],
      ['extinguisher', () => this._extinguisher()],
      ['clipboard', () => this._clipboard()],
      ['harness', () => { this._harness(1); this._harness(-1); }],
      ['floor mats', () => { this._floorMat(1); this._floorMat(-1); }],
      ['audio panels', () => { this._audioPanel(1); this._audioPanel(-1); }],
      ['cup', () => this._cup()],
      ['headliner', () => this._headliner()],
    ];
    for (const [name, fn] of parts) { try { fn(); } catch (e) { console.warn('lj35Interior:', name, e); } }
    const seen = new Set();
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.material !== this.M.visor; o.receiveShadow = true;
      for (const m of [].concat(o.material)) if (!seen.has(m)) { seen.add(m); this.world?.setupMaterial?.(m); } // same fog / sky lighting as the model
    });
    return this;
  }

  // ---- shell raycasts (model space in / out)
  _collectShell() {
    this.shell = [];
    this.model.traverse((o) => { if (o.isMesh && /^Merged_pit_(FabricFleece|Cockpit_Metal|Leather_Black|Black_Plastic)|^Object_58$/.test(o.name)) this.shell.push(o); });
    this.rc = new THREE.Raycaster(); this.rc.far = 3;
  }
  _cast(origin, dir) {
    const mw = this.model.matrixWorld;
    this.rc.set(origin.clone().applyMatrix4(mw), dir.clone().transformDirection(mw).normalize());
    const h = this.rc.intersectObjects(this.shell, false)[0];
    if (!h) return null;
    const p = h.point.clone().applyMatrix4(this.inv);
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld).transformDirection(this.inv).normalize();
    if (n.dot(dir) > 0) n.negate(); // face the ray's origin (cockpit side)
    return { p, n, obj: h.object };
  }
  _wall(x, y, side) { return this._cast(V(x, y, 0), V(0, 0, side)); }
  // stable names (creation order) so the baked AO (lj35_ao.json) finds every piece again
  _add(geo, mat, parent = this.root) { const m = new THREE.Mesh(geo, mat); m.name = 'lj35int_' + (this._n = (this._n || 0) + 1); parent.add(m); return m; }

  // ---- window surrounds from the glass outline
  _windowTrims() {
    let glass = null;
    this.model.traverse((o) => { if (o.isMesh && o.name === 'Object_797') glass = o; });
    if (!glass) return;
    const g = glass.geometry, pos = g.attributes.position, idx = g.index.array;
    const mw = new THREE.Matrix4().multiplyMatrices(this.inv, glass.matrixWorld);
    const kid = new Map(), id = [], P = [];
    for (let i = 0; i < pos.count; i++) {
      const v = V().fromBufferAttribute(pos, i), k = v.x.toFixed(4) + ',' + v.y.toFixed(4) + ',' + v.z.toFixed(4);
      if (!kid.has(k)) { kid.set(k, P.length); P.push(v.applyMatrix4(mw)); }
      id.push(kid.get(k));
    }
    const ec = new Map();
    for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = id[idx[t + e]], b = id[idx[t + (e + 1) % 3]], k = a < b ? a + '_' + b : b + '_' + a;
      ec.set(k, (ec.get(k) || 0) + 1);
    }
    const adj = new Map();
    for (const [k, c] of ec) if (c === 1) { const [a, b] = k.split('_').map(Number); (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
    const seen = new Set(), loops = [];
    for (const s of adj.keys()) {
      if (seen.has(s)) continue;
      const loop = [s]; seen.add(s); let prev = -1, cur = s;
      for (;;) { const nx = adj.get(cur).find((v) => v !== prev && !seen.has(v)); if (nx === undefined) break; loop.push(nx); seen.add(nx); prev = cur; cur = nx; }
      if (loop.length > 8) loops.push(loop.map((v) => P[v]));
    }
    const centre = V(-9.9, 2.6, 0);
    for (const raw of loops) {
      // resample evenly (smooth sweep) — 1.5 cm steps along the closed outline
      const curve = new THREE.CatmullRomCurve3(raw, true, 'centripetal', 0.5);
      const pts = curve.getSpacedPoints(Math.ceil(curve.getLength() / 0.015));
      pts.pop();
      const cen = pts.reduce((a, p) => a.add(p), V()).multiplyScalar(1 / pts.length);
      const frames = pts.map((p, i) => {
        const t = pts[(i + 1) % pts.length].clone().sub(pts[(i - 1 + pts.length) % pts.length]).normalize();
        const inward = centre.clone().sub(p); inward.y *= 0.6; inward.normalize();              // towards the cabin
        const n = inward.clone().sub(t.clone().multiplyScalar(inward.dot(t))).normalize();     // ⟂ tangent, into the cockpit
        let u = t.clone().cross(n).normalize();                                                 // in the glass plane
        if (u.dot(p.clone().sub(cen)) < 0) u.negate();                                          // away from the pane centre (onto the frame)
        return { u, v: n };
      });
      // moulded surround: flat band on the frame with a rolled lip at the glass edge
      const prof = [[-0.006, 0.016], [-0.004, 0.028], [0.004, 0.034], [0.02, 0.036], [0.05, 0.032], [0.07, 0.02], [0.08, 0.0]];
      this._add(sweep(pts, frames, prof, true), this.M.trim);
      // rubber gasket where the glass meets the frame
      this._add(sweep(pts, frames, [[-0.012, 0.012], [-0.012, 0.02], [-0.002, 0.022], [0.004, 0.016]], true), this.M.rubber);
    }
    this._centrePost();
  }

  // ---- centre windshield post: padded leatherette cover over the bare frame + a proper standby compass on top
  _centrePost() {
    const a = V(-10.49, 2.6, 0), b = V(-10.2, 2.92, 0);
    const t = b.clone().sub(a).normalize(), n = V(1, 0, 0).sub(t.clone().multiplyScalar(t.x)).normalize(); // n: towards the pilots
    const pts = [], frames = [];
    for (let i = 0; i <= 12; i++) { pts.push(a.clone().lerp(b, i / 12).addScaledVector(n, 0.012)); frames.push({ u: V(0, 0, 1), v: n }); }
    // rounded-rectangle section, 9 cm wide, 3 cm proud of the post
    const prof = [];
    for (let k = 0; k <= 10; k++) { const ang = Math.PI * (k / 10); prof.push([-Math.cos(ang) * 0.047, Math.sin(ang) * 0.03]); }
    this._add(sweep(pts, frames, prof), this.M.trim);
    // seam bead down the middle
    this._add(sweep(pts, frames, [[-0.002, 0.0305], [0, 0.0325], [0.002, 0.0305]]), this.M.stitch);
    // hide the model's plain compass can and build a whiskey compass on a bracket
    this.model.traverse((o) => { if (o.isMesh && (o.name === 'Merged_pit_Fuselage2' || o.name === 'Object_258')) { o.visible = false; o.userData.lj35Hidden = true; o.layers.disable(0); } });
    const g = new THREE.Group(); this.root.add(g);
    const c = a.clone().lerp(b, 0.86).addScaledVector(n, 0.075);
    orient(g, c, n, t);
    this._add(new RoundedBoxGeometry(0.085, 0.07, 0.075, 4, 0.016), this.M.plastic, g);
    const bez = this._add(new THREE.TorusGeometry(0.028, 0.004, 10, 32), this.M.plasticGrey, g); bez.position.z = 0.038;
    const win = this._add(new THREE.CircleGeometry(0.027, 32), new THREE.MeshStandardMaterial({ map: compassTexture(), roughness: 0.35, emissive: 0xffffff, emissiveIntensity: 0, emissiveMap: null }), g);
    win.position.z = 0.0372;
    const glass = this._add(new THREE.SphereGeometry(0.028, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.35), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transparent: true, opacity: 0.18, depthWrite: false, envMapIntensity: 1 }), g);
    glass.rotation.x = Math.PI / 2; glass.position.z = 0.03;
    const lub = this._add(new THREE.BoxGeometry(0.0016, 0.05, 0.002), new THREE.MeshStandardMaterial({ color: 0xff6a2a, emissive: 0x401000 }), g); lub.position.z = 0.0395;
    const card = this._add(new THREE.PlaneGeometry(0.06, 0.022), new THREE.MeshStandardMaterial({ map: placardTexture('FOR 0 30 60', 'STEER 0 31 62', '#f0eee6', '#222'), roughness: 0.7 }), g);
    card.position.set(0, -0.052, 0.02); card.rotation.x = -0.2;
    const arm = this._add(new THREE.BoxGeometry(0.03, 0.016, 0.06), this.M.metal, g); arm.position.set(0, 0, -0.065);
    this._compass = win;
  }

  // ---- smoked sun visors on a chrome rail along the top of each windshield pane
  _visors() {
    for (const side of [1, -1]) {
      const z = 0.3 * side;
      const top = this._cast(V(-10.0, 2.7, z), V(-0.55, 1, 0).normalize());
      if (!top) continue;
      const p = top.p.clone().add(V(0.05, -0.05, 0));
      const down = V(-0.75, -0.66, 0).normalize(), along = V(0, 0, 1);
      const normal = along.clone().cross(down).normalize(); if (normal.x < 0) normal.negate();
      const g = new THREE.Group(); this.root.add(g);
      orient(g, p.clone().addScaledVector(down, 0.12).addScaledVector(normal, 0.02), normal, down.clone().negate());
      const panel = this._add(new RoundedBoxGeometry(0.36, 0.17, 0.004, 2, 0.002), this.M.visor, g);
      panel.renderOrder = 2;
      const edge = this._add(new THREE.BoxGeometry(0.36, 0.012, 0.008), this.M.plastic, g); edge.position.y = 0.085;
      const rail = this._add(new THREE.CylinderGeometry(0.005, 0.005, 0.46, 10).rotateZ(Math.PI / 2), this.M.chrome, g); rail.position.set(0, 0.1, 0.004);
      for (const s of [-1, 1]) { const clip = this._add(new RoundedBoxGeometry(0.02, 0.025, 0.018, 2, 0.004), this.M.plastic, g); clip.position.set(s * 0.21, 0.1, 0.004); }
    }
  }

  // ---- circuit-breaker panels on the side walls (below the side windows, beside each pilot)
  _breakers(side) {
    const c = this._wall(-9.82, 2.27, side);
    if (!c) return;
    const n = c.n.clone(); n.x *= 0.3; n.normalize();
    const g = new THREE.Group(); this.root.add(g);
    orient(g, c.p.clone().addScaledVector(n, 0.012), n, V(0, 1, 0));
    const W = 0.42, H = 0.19;
    const plateMat = new THREE.MeshStandardMaterial({ map: cbPlateTexture(side), roughness: 0.55, metalness: 0.2, envMapIntensity: 0.4 });
    const bezel = this._add(new RoundedBoxGeometry(W + 0.02, H + 0.02, 0.016, 3, 0.005), this.M.plastic, g); bezel.position.z = -0.006;
    const plate = this._add(new THREE.PlaneGeometry(W, H), plateMat, g); plate.position.z = 0.0025;
    // breakers: black push-pull caps with a white collar, 4 rows x 12
    const rows = 4, cols = 12, count = rows * cols;
    const capG = new THREE.CylinderGeometry(0.0055, 0.006, 0.011, 14).rotateX(Math.PI / 2).translate(0, 0, 0.0055);
    const ringG = new THREE.CylinderGeometry(0.0078, 0.0078, 0.003, 18).rotateX(Math.PI / 2).translate(0, 0, 0.0015);
    const caps = new THREE.InstancedMesh(capG, this.M.plastic, count), rings = new THREE.InstancedMesh(ringG, new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.45 }), count);
    const m4 = new THREE.Matrix4();
    let k = 0;
    for (let r = 0; r < rows; r++) for (let cc = 0; cc < cols; cc++) {
      const x = -W / 2 + 0.027 + cc * (W - 0.054) / (cols - 1), y = H / 2 - 0.038 - r * (H - 0.03) / rows;
      const popped = ((r * 7 + cc * 3 + (side > 0 ? 1 : 0)) % 23) === 0 ? 0.006 : 0; // one or two pulled breakers
      m4.makeTranslation(x, y, 0.0025 + popped); caps.setMatrixAt(k, m4);
      m4.makeTranslation(x, y, 0.0025); rings.setMatrixAt(k++, m4);
    }
    g.add(caps, rings);
    // screws in the corners
    const screwG = new THREE.CylinderGeometry(0.003, 0.003, 0.002, 10).rotateX(Math.PI / 2);
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const s = this._add(screwG, this.M.metal, g); s.position.set(sx * (W / 2 + 0.003), sy * (H / 2 + 0.003), 0.004); }
  }

  // ---- padded arm rest with double stitching, hugging the side wall
  _armRest(side) {
    const c = this._wall(-9.62, 2.12, side);
    if (!c) return;
    const n = c.n.clone(); n.x = 0; n.y = 0; n.normalize();
    const g = new THREE.Group(); this.root.add(g);
    orient(g, c.p.clone().addScaledVector(n, 0.045), n, V(0, 1, 0));
    const L = 0.5;
    const pad = this._add(new RoundedBoxGeometry(L, 0.07, 0.09, 4, 0.025), this.M.leather, g);
    // stitch lines (thin raised threads along the top edges)
    for (const zz of [-0.03, 0.03]) { const s = this._add(new THREE.BoxGeometry(L - 0.06, 0.0015, 0.0015), this.M.stitch, g); s.position.set(0, 0.0352, zz); }
    const base = this._add(new RoundedBoxGeometry(L - 0.04, 0.03, 0.05, 2, 0.01), this.M.plastic, g); base.position.set(0, -0.045, -0.02);
  }

  // ---- map pocket below the arm rest with a folded chart and a flashlight
  _pocket(side) {
    const c = this._wall(-9.6, 1.98, side);
    if (!c) return;
    const n = c.n.clone(); n.x = 0; n.normalize();
    const g = new THREE.Group(); this.root.add(g);
    orient(g, c.p.clone().addScaledVector(n, 0.02), n, V(0, 1, 0));
    const pk = this._add(new RoundedBoxGeometry(0.34, 0.12, 0.035, 3, 0.008), this.M.cloth, g); pk.position.z = 0.0175;
    const lip = this._add(new THREE.BoxGeometry(0.34, 0.01, 0.038), this.M.trim, g); lip.position.set(0, 0.06, 0.018);
    const chart = this._add(new THREE.BoxGeometry(0.22, 0.16, 0.006), this.M.chart, g); chart.position.set(-0.04, 0.08, 0.014); chart.rotation.z = 0.06 * side;
    if (side > 0) { // flashlight clipped at the front of the captain's pocket
      const fl = new THREE.Group(); g.add(fl); fl.position.set(0.13, 0.07, 0.03);
      this._add(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 16), this.M.metal, fl);
      const head = this._add(new THREE.CylinderGeometry(0.017, 0.013, 0.03, 16), this.M.metal, fl); head.position.y = 0.075;
      const lens = this._add(new THREE.CylinderGeometry(0.014, 0.014, 0.002, 16), new THREE.MeshStandardMaterial({ color: 0xeaeef0, roughness: 0.05, metalness: 0.4 }), fl); lens.position.y = 0.091;
    }
  }

  // ---- overhead console: switch panel between the pilots, eyeball vents and reading lights
  _overhead() {
    const top = this._cast(V(-9.75, 2.6, 0), V(0, 1, 0));
    if (!top) return;
    const g = new THREE.Group(); this.root.add(g);
    orient(g, top.p.clone().add(V(0, -0.025, 0)), V(0, -1, 0), V(1, 0, 0)); // text reads with the head tilted back (top = aft)
    const W = 0.2, Lh = 0.42;
    g.scale.setScalar(0.78);
    this._add(new RoundedBoxGeometry(W, Lh, 0.05, 3, 0.012), this.M.plastic, g);
    const face = this._add(new THREE.PlaneGeometry(W - 0.03, Lh - 0.04), new THREE.MeshStandardMaterial({ map: overheadTexture(), roughness: 0.55, metalness: 0.15 }), g); face.position.z = 0.0255;
    // toggle switches
    const batG = new THREE.CylinderGeometry(0.0022, 0.0032, 0.016, 10).rotateX(Math.PI / 2).translate(0, 0, 0.008);
    const nutG = new THREE.CylinderGeometry(0.005, 0.005, 0.003, 6).rotateX(Math.PI / 2);
    for (let r = 0; r < 3; r++) for (let cc = 0; cc < 4; cc++) {
      const x = -0.06 + cc * 0.04, y = 0.12 - r * 0.115;
      const nut = this._add(nutG, this.M.metal, g); nut.position.set(x, y, 0.027);
      const bat = this._add(batG, this.M.chrome, g); bat.position.set(x, y, 0.027); bat.rotation.x = (r + cc) % 2 ? 0.35 : -0.35;
    }
    // eyeball vents + reading lights above each pilot
    for (const side of [1, -1]) {
      const c = this._cast(V(-9.85, 2.6, 0.34 * side), V(0, 1, 0.25 * side).normalize());
      if (!c) continue;
      const pod = new THREE.Group(); this.root.add(pod);
      orient(pod, c.p.clone().addScaledVector(c.n, 0.012), c.n, V(-1, 0, 0));
      this._add(new RoundedBoxGeometry(0.2, 0.09, 0.024, 3, 0.008), this.M.plasticGrey, pod);
      for (const dx of [-0.055, 0.055]) {
        const ring = this._add(new THREE.TorusGeometry(0.021, 0.005, 10, 24), this.M.chrome, pod); ring.position.set(dx, 0, 0.012);
        const ball = this._add(new THREE.SphereGeometry(0.018, 18, 12), this.M.plastic, pod); ball.position.set(dx, 0, 0.008); ball.scale.z = 0.6;
        const hole = this._add(new THREE.CircleGeometry(0.008, 16), this.M.rubber, pod); hole.position.set(dx + 0.002, 0.002, 0.0195);
      }
      const lampMat = this.M.lampOff.clone();
      const lens = this._add(new THREE.CircleGeometry(0.016, 20), lampMat, pod); lens.position.set(0, 0, 0.0125);
      const rim = this._add(new THREE.TorusGeometry(0.017, 0.003, 8, 24), this.M.chrome, pod); rim.position.set(0, 0, 0.0125);
      const light = new THREE.SpotLight(0xffe9c8, 0, 1.6, 0.55, 0.6, 1.4);
      light.position.set(0, 0, 0.02); pod.add(light);
      const tgt = new THREE.Object3D(); tgt.position.set(0.05, 0, 1); pod.add(tgt); light.target = tgt;
      this.lamps.push({ mat: lampMat, light });
    }
  }

  // ---- headset hanging on a hook on the side wall behind each seat
  _headset(side) {
    const c = this._wall(-9.22, 2.62, side);
    if (!c) return;
    const n = c.n.clone(); n.x = 0; n.normalize();
    const g = new THREE.Group(); this.root.add(g);
    orient(g, c.p.clone().addScaledVector(n, 0.006), n, V(0, 1, 0));
    const hook = this._add(tubeAlong([V(0, 0, 0), V(0, 0, 0.03), V(0, 0.015, 0.045)], 0.004, 8), this.M.chrome, g);
    void hook;
    const hs = new THREE.Group(); g.add(hs); hs.position.set(0, -0.005, 0.045); hs.rotation.y = 0.15 * side;
    // headband: padded arc
    const band = this._add(new THREE.TorusGeometry(0.085, 0.011, 10, 32, Math.PI), this.M.plastic, hs);
    band.rotation.z = Math.PI; band.position.y = 0;
    const pad = this._add(new THREE.TorusGeometry(0.078, 0.009, 10, 24, Math.PI * 0.5), this.M.leather, hs);
    pad.rotation.z = Math.PI * 1.25;
    for (const sx of [-1, 1]) {
      const cup = new THREE.Group(); hs.add(cup); cup.position.set(sx * 0.085, -0.085, 0); cup.rotation.y = sx * Math.PI / 2;
      this._add(new THREE.CylinderGeometry(0.048, 0.044, 0.04, 28).rotateX(Math.PI / 2), this.M.plastic, cup);
      const cush = this._add(new THREE.TorusGeometry(0.036, 0.013, 10, 28), this.M.leather, cup); cush.position.z = 0.022;
      const yoke = this._add(new THREE.TorusGeometry(0.052, 0.004, 6, 20, Math.PI), this.M.metal, cup); yoke.rotation.z = 0;
      void yoke;
    }
    // boom microphone from the left cup
    this._add(tubeAlong([V(-0.09, -0.085, 0.02), V(-0.075, -0.13, 0.06), V(-0.03, -0.16, 0.07), V(0.0, -0.165, 0.06)], 0.0035, 8), this.M.plastic, hs);
    const mic = this._add(new THREE.SphereGeometry(0.011, 14, 10), this.M.cloth, hs); mic.position.set(0.004, -0.166, 0.058); mic.scale.set(1.3, 1, 1);
    // cable running down to the jack panel
    const cab = [V(-0.09, -0.12, 0), V(-0.08, -0.25, 0.01), V(-0.03, -0.38, 0.02), V(-0.05, -0.5, 0.005)];
    this._add(tubeAlong(cab, 0.003, 6), this.M.rubber, hs);
  }

  // ---- oxygen mask stowage box (Learjet quick-donning masks) on the wall behind each seat
  _oxygen(side) {
    const c = this._wall(-9.18, 2.3, side);
    if (!c) return;
    const n = c.n.clone(); n.x = 0; n.normalize();
    const g = new THREE.Group(); this.root.add(g);
    orient(g, c.p.clone().addScaledVector(n, 0.04), n, V(0, 1, 0));
    this._add(new RoundedBoxGeometry(0.14, 0.13, 0.08, 3, 0.012), this.M.plasticGrey, g);
    const lbl = this._add(new THREE.PlaneGeometry(0.1, 0.05), new THREE.MeshStandardMaterial({ map: placardTexture('O₂', 'PULL TO DON', '#f2c31b', '#111'), roughness: 0.6 }), g);
    lbl.position.set(0, 0.02, 0.0405);
    const tab = this._add(new RoundedBoxGeometry(0.05, 0.02, 0.012, 2, 0.004), this.M.red, g); tab.position.set(0, -0.045, 0.045);
  }

  // ---- fire extinguisher in a bracket on the floor behind the first officer's seat
  _extinguisher() {
    const c = this._wall(-9.25, 1.9, -1);
    if (!c) return;
    const g = new THREE.Group(); this.root.add(g);
    g.position.copy(c.p).add(V(0, 0.02, 0.09));
    g.rotation.z = -0.15;
    const body = this._add(new THREE.CylinderGeometry(0.038, 0.038, 0.26, 24), this.M.red, g); body.position.y = 0.13;
    const dome = this._add(new THREE.SphereGeometry(0.038, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), this.M.red, g); dome.position.y = 0.26;
    const valve = this._add(new THREE.CylinderGeometry(0.012, 0.016, 0.04, 12), this.M.chrome, g); valve.position.y = 0.3;
    const lever = this._add(new THREE.BoxGeometry(0.07, 0.008, 0.016), this.M.metal, g); lever.position.set(0.02, 0.325, 0); lever.rotation.z = 0.25;
    const gauge = this._add(new THREE.CylinderGeometry(0.01, 0.01, 0.006, 16).rotateZ(Math.PI / 2), this.M.chrome, g); gauge.position.set(0.016, 0.3, 0);
    this._add(tubeAlong([V(-0.01, 0.31, 0), V(-0.04, 0.3, 0.02), V(-0.045, 0.2, 0.04)], 0.005, 8), this.M.rubber, g);
    for (const y of [0.07, 0.19]) { const strap = this._add(new THREE.TorusGeometry(0.041, 0.005, 8, 28), this.M.metal, g); strap.position.y = y; strap.rotation.x = Math.PI / 2; }
    const lbl = this._add(new THREE.PlaneGeometry(0.05, 0.07), new THREE.MeshStandardMaterial({ map: placardTexture('HALON', '1211', '#f4f1e8', '#a3150f'), roughness: 0.6 }), g);
    lbl.position.set(0, 0.14, 0.0385);
  }

  // ---- checklist clipboard on the captain's yoke (moves with the wheel)
  _clipboard() {
    const yoke = this.cockpit?.controls?.wheelC;
    const parent = yoke || this.root;
    const g = new THREE.Group(); parent.add(g);
    const p = V(-10.05, 2.31, 0.287);
    if (yoke) { yoke.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(yoke.matrixWorld).invert().multiply(this.model.matrixWorld); p.applyMatrix4(inv); }
    g.position.copy(p);
    // the wheel faces the pilot (+X): clipboard leans back on the hub
    g.rotation.set(0, Math.PI / 2, 0); g.rotateX(-0.35);
    const board = this._add(new RoundedBoxGeometry(0.105, 0.15, 0.004, 2, 0.003), this.M.plastic, g);
    void board;
    const sheet = this._add(new THREE.PlaneGeometry(0.098, 0.138), this.M.paper, g); sheet.position.z = 0.0022;
    const clip = this._add(new RoundedBoxGeometry(0.05, 0.016, 0.008, 2, 0.003), this.M.chrome, g); clip.position.set(0, 0.07, 0.005);
  }

  // ---- 5-point harness lying on each pilot seat (shoulder straps over the back, lap belts, rotary buckle)
  _harness(side) {
    const zc = 0.27 * side, g = new THREE.Group(); this.root.add(g);
    const web = new THREE.MeshStandardMaterial({ map: webbingTexture(), color: 0x3c3e42, roughness: 0.85, envMapIntensity: 0.3 });
    const strap = (pts, w = 0.044) => { // flat webbing ribbon following pts, lying face-up on the seat
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      const P = curve.getSpacedPoints(Math.max(8, Math.ceil(curve.getLength() / 0.02)));
      const frames = P.map((p, i) => {
        const t = P[Math.min(P.length - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize();
        const up = Math.abs(t.y) > 0.8 ? V(1, 0, 0) : V(0, 1, 0);
        const u = t.clone().cross(up).normalize(), v = u.clone().cross(t).normalize();
        return { u, v };
      });
      return this._add(sweep(P, frames, [[-w / 2, 0], [-w / 2, 0.003], [w / 2, 0.003], [w / 2, 0]]), web, g);
    };
    const buckle = V(-9.8, 2.048, zc);
    for (const dz of [-0.075, 0.075]) strap([V(-9.47, 2.54, zc + dz * 1.1), V(-9.5, 2.47, zc + dz), V(-9.53, 2.36, zc + dz * 0.9), V(-9.57, 2.2, zc + dz * 0.7), V(-9.66, 2.06, zc + dz * 0.5), buckle.clone().add(V(0.02, 0.004, dz * 0.25))]);
    for (const dz of [-0.17, 0.17]) strap([V(-9.62, 2.06, zc + dz), V(-9.7, 2.05, zc + dz * 0.7), buckle.clone().add(V(0, 0.004, dz * 0.2))], 0.05);
    strap([V(-9.98, 2.0, zc), V(-9.9, 2.035, zc), buckle.clone().add(V(-0.02, 0.004, 0))], 0.04);
    const bk = new THREE.Group(); g.add(bk); bk.position.copy(buckle).add(V(0, 0.012, 0));
    this._add(new THREE.CylinderGeometry(0.038, 0.04, 0.014, 32), this.M.chrome, bk);
    const knob = this._add(new THREE.CylinderGeometry(0.022, 0.024, 0.008, 6), this.M.metal, bk); knob.position.y = 0.01;
    const latch = this._add(new RoundedBoxGeometry(0.03, 0.006, 0.018, 2, 0.002), this.M.red, bk); latch.position.set(0, 0.016, 0);
  }

  // ---- moulded rubber floor mats in the footwells
  _floorMat(side) {
    const mat = new THREE.MeshStandardMaterial({ map: floorMatTexture(), color: 0xffffff, roughness: 0.92, envMapIntensity: 0.25 });
    const m = this._add(new THREE.BoxGeometry(0.34, 0.008, 0.3), [this.M.rubber, this.M.rubber, mat, this.M.rubber, this.M.rubber, this.M.rubber]);
    m.position.set(-10.06, 1.694, 0.22 * side);
  }

  // ---- audio control panel on each side console (volume knobs, mic selector, jacks)
  _audioPanel(side) {
    const top = this._cast(V(-9.78, 2.6, 0.57 * side), V(0, -1, 0));
    if (!top || top.p.y > 2.35 || top.p.y < 1.8) return;
    const n = top.n.clone(); if (n.y < 0.5) n.set(0, 1, 0);
    const g = new THREE.Group(); this.root.add(g);
    orient(g, top.p.clone().addScaledVector(n, 0.006), n, V(-1, 0, 0));
    const W = 0.11, L = 0.2;
    this._add(new RoundedBoxGeometry(W, L, 0.016, 2, 0.004), this.M.plastic, g);
    const face = this._add(new THREE.PlaneGeometry(W - 0.01, L - 0.01), new THREE.MeshStandardMaterial({ map: audioTexture(), roughness: 0.55, metalness: 0.1 }), g); face.position.z = 0.0085;
    const knobG = new THREE.CylinderGeometry(0.0075, 0.0085, 0.014, 20).rotateX(Math.PI / 2).translate(0, 0, 0.007);
    const capG = new THREE.CylinderGeometry(0.0045, 0.0045, 0.002, 16).rotateX(Math.PI / 2);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) {
      const k = this._add(knobG, this.M.plastic, g); k.position.set(-0.024 + c * 0.048, 0.07 - r * 0.042, 0.009);
      const cap = this._add(capG, this.M.metal, g); cap.position.set(-0.024 + c * 0.048, 0.07 - r * 0.042, 0.0235);
    }
    const sel = this._add(new RoundedBoxGeometry(0.03, 0.012, 0.014, 2, 0.003), this.M.plasticGrey, g); sel.position.set(0, -0.088, 0.015);
  }

  // ---- coffee cup in a holder on the captain's side console
  _cup() {
    const top = this._cast(V(-9.5, 2.6, 0.57), V(0, -1, 0));
    if (!top || top.p.y > 2.35 || top.p.y < 1.8) return;
    const g = new THREE.Group(); this.root.add(g); g.position.copy(top.p);
    this._add(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 28, 1, true), this.M.plastic, g).position.y = 0.015;
    const ring = this._add(new THREE.TorusGeometry(0.045, 0.004, 8, 28), this.M.plastic, g); ring.rotation.x = Math.PI / 2; ring.position.y = 0.03;
    const cupM = new THREE.MeshPhysicalMaterial({ color: 0xf3f1ec, roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    const cup = this._add(new THREE.CylinderGeometry(0.037, 0.03, 0.1, 28), cupM, g); cup.position.y = 0.05;
    const sleeve = this._add(new THREE.CylinderGeometry(0.0375, 0.0345, 0.04, 28, 1, true), new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.95 }), g); sleeve.position.y = 0.055;
    const lid = this._add(new THREE.CylinderGeometry(0.039, 0.039, 0.01, 28), this.M.plastic, g); lid.position.y = 0.104;
    const sip = this._add(new THREE.BoxGeometry(0.012, 0.004, 0.006), this.M.rubber, g); sip.position.set(0.028, 0.11, 0);
  }

  // ---- headliner: centre trim rail with a dome light and a speaker grille, panel seams
  _headliner() {
    const pts = [], frames = [];
    for (let x = -10.15; x <= -9.1; x += 0.05) {
      const c = this._cast(V(x, 2.6, 0), V(0, 1, 0));
      if (!c) continue;
      pts.push(c.p.clone().addScaledVector(c.n, 0.003)); frames.push({ u: V(0, 0, 1), v: c.n.clone() });
    }
    if (pts.length < 4) return;
    this._add(sweep(pts, frames, [[-0.05, 0], [-0.048, 0.008], [-0.04, 0.012], [0.04, 0.012], [0.048, 0.008], [0.05, 0]]), this.M.trim);
    // seams across the headliner either side of the rail
    for (const x of [-9.55, -9.25]) for (const side of [1, -1]) {
      const sp = [], sf = [];
      for (let z = 0.06; z <= 0.5; z += 0.04) {
        const c = this._cast(V(x, 2.6, z * side), V(0, 1, z * side * 1.6).normalize());
        if (c) { sp.push(c.p.clone().addScaledVector(c.n, 0.0015)); sf.push({ u: V(1, 0, 0), v: c.n.clone() }); }
      }
      if (sp.length > 2) this._add(sweep(sp, sf, [[-0.002, 0], [0, -0.0015], [0.002, 0]]), this.M.rubber);
    }
    const mid = pts[Math.floor(pts.length * 0.55)], n = frames[Math.floor(pts.length * 0.55)].v;
    const g = new THREE.Group(); this.root.add(g); orient(g, mid.clone().addScaledVector(n, 0.012), n, V(-1, 0, 0));
    const domeM = this.M.lampOff.clone();
    this._add(new THREE.CylinderGeometry(0.035, 0.04, 0.008, 28).rotateX(Math.PI / 2), domeM, g);
    const rim = this._add(new THREE.TorusGeometry(0.04, 0.004, 8, 28), this.M.chrome, g); rim.position.z = 0.002;
    const grille = this._add(new THREE.CircleGeometry(0.03, 32), new THREE.MeshStandardMaterial({ map: grilleTexture(), roughness: 0.6, metalness: 0.4 }), g); grille.position.set(0.12, 0, 0.004);
    const dome = new THREE.PointLight(0xffefd6, 0, 2.2, 1.6); dome.position.z = 0.05; g.add(dome);
    this.lamps.push({ mat: domeM, light: dome, k: 0.6 });
  }

  // ---- baked ambient occlusion (tools/lj35_aobake.js → lj35_ao.json): per-vertex aAO darkens indirect light (and a
  // little of the direct) in corners, under the glareshield, between switches, where seat meets floor…
  async applyAO() {
    let data;
    try { data = await (await fetch(new URL('./lj35_ao.json', import.meta.url).href)).json(); } catch (e) { console.warn('lj35Interior: no baked AO', e); return 0; }
    const users = new Map(), baked = new Set();
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) (users.get(m) || users.set(m, []).get(m)).push(o);
      const b64 = data[o.name + '#' + o.geometry.attributes.position.count];
      if (!b64) return;
      const bin = atob(b64), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      o.geometry.setAttribute('aAO', new THREE.BufferAttribute(arr, 1, true));
      baked.add(o);
    });
    // patch every material that a baked mesh uses; all other users of that material get a constant 1
    const ones = new Map();
    for (const o of baked) for (const m of [].concat(o.material)) {
      if (m.userData.aoPatched || !m.isMeshStandardMaterial) continue;
      m.userData.aoPatched = true;
      for (const u of users.get(m) || []) if (!u.geometry.attributes.aAO) {
        const n = u.geometry.attributes.position.count;
        if (!ones.has(n)) ones.set(n, new Uint8Array(n).fill(255));
        u.geometry.setAttribute('aAO', new THREE.BufferAttribute(ones.get(n), 1, true));
      }
      const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey ? m.customProgramCacheKey() : (prev ? prev.toString() : '');
      m.onBeforeCompile = function (sh, r) {
        if (prev) prev.call(this, sh, r);
        sh.vertexShader = 'attribute float aAO;\nvarying float vAO;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvAO = aAO;');
        sh.fragmentShader = 'varying float vAO;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
\t{ float ao = vAO * vAO * (3.0 - 2.0 * vAO);
\t  reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao;
\t  reflectedLight.directDiffuse *= mix(1.0, ao, 0.45); reflectedLight.directSpecular *= ao; }`);
      };
      m.customProgramCacheKey = () => 'lj35ao|' + prevKey;
      m.needsUpdate = true;
    }
    return baked.size;
  }

  update(dt, { inside = false, near = false, panelLight = 0, dusk = 0 } = {}) {
    this.root.visible = inside || near;
    // reading / dome lights follow the panel-light knob at night
    const on = panelLight * dusk;
    for (const l of this.lamps) { l.mat.emissiveIntensity = on * 2.5; l.light.intensity = on * 1.2 * (l.k ?? 1); }
  }
}

function webbingTexture() {
  const t = canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#5a5c60'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) { g.fillStyle = y % 6 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.06)'; g.fillRect(0, y, w, 1); }
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1);
  return t;
}

function floorMatTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#1a1b1c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2a2b2d'; g.lineWidth = 6;
    for (let x = -h; x < w; x += 22) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.stroke(); }
    g.fillStyle = '#111'; g.fillRect(40, 40, w - 80, h - 80);
    g.strokeStyle = '#6d6f73'; g.lineWidth = 3; g.strokeRect(46, 46, w - 92, h - 92);
    g.fillStyle = '#9a9ca0'; g.font = 'italic 800 64px Arial'; g.textAlign = 'center'; g.fillText('LEARJET', w / 2, h / 2 + 22);
  });
}

function audioTexture() {
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#25272a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e6e4de'; g.textAlign = 'center'; g.font = '700 11px Arial';
    ['COM 1', 'COM 2', 'NAV', 'ADF'].forEach((t, r) => { g.fillText(t, 32, 22 + r * 54); g.fillText(['NAV 2', 'MKR', 'DME', 'SPKR'][r], 96, 22 + r * 54); });
    g.font = '800 12px Arial'; g.fillText('MIC', w / 2, h - 30); g.fillText('1   2   INT', w / 2, h - 14);
  });
}

function grilleTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#2a2c2f'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#0c0c0d';
    for (let y = 6; y < h; y += 9) for (let x = 6 + (y / 9 % 2) * 4; x < w; x += 9) { g.beginPath(); g.arc(x, y, 2.6, 0, 6.283); g.fill(); }
  });
}

function compassTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#121212'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f2f0e8'; g.textAlign = 'center'; g.textBaseline = 'middle';
    // a horizontal strip of the card seen through the window: ticks + headings around 330..030
    for (let d = -60; d <= 60; d += 5) {
      const x = w / 2 + d * 2.1, big = d % 30 === 0;
      g.fillRect(x - 1, 70, 2, big ? 40 : 22);
      if (big) { const hdg = (360 + d) % 360; g.font = '700 38px Arial'; g.fillText(hdg === 0 ? 'N' : hdg === 90 ? 'E' : String(hdg / 10), x, 150); }
    }
  });
}

function overheadTexture() {
  return canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#26282b'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(230,230,225,0.5)'; g.lineWidth = 2; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#e6e4de'; g.textAlign = 'center';
    const labels = [['DOME', 'MAP', 'FLOOD', 'STBY'], ['FAN L', 'FAN R', 'DEFOG', 'RECIRC'], ['NO SMK', 'BELTS', 'CABIN', 'EMER']];
    labels.forEach((row, r) => {
      g.font = '700 16px Arial';
      row.forEach((t, c) => g.fillText(t, 32 + c * 64, 70 + r * 160));
      g.font = '500 12px Arial';
      row.forEach((t, c) => { g.fillText('ON', 32 + c * 64, 92 + r * 160); g.fillText('OFF', 32 + c * 64, 150 + r * 160); });
    });
  });
}
