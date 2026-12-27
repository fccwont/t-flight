// Aircraft carrier (CVN-78 Gerald R. Ford class): model, flight deck physics, catapults, arresting gear, IFLOLS.
// The ship lies hove-to (stationary) heading into the wind; the wind over the deck comes from the weather setting.
//
// Carrier local frame (like the aircraft body frame): bow = -Z, starboard = +X, up = +Y, y 0 = waterline.
// The deck surface is not hand-modelled: at load the carrier model is rendered once from straight above with a
// height shader into a float texture (0.5 m cells) -> deck height map. Cells at flight-deck level are the deck
// (tires roll on it), taller cells (island, parked aircraft, antennas) are obstacles: touching them destroys the jet.
// Below deck level (hull sides, sponsons) a jet that is lower than the deck hits the ship.
//
// Catapults (EMALS): taxi the nose launch bar to a shuttle, Enter = hook up (holdback tensions the jet on the
// shuttle), run up to MIL / AB, Enter again = salute -> 2 s later the stroke (constant acceleration to the end
// speed over the stroke). Arresting gear (3 wires, Advanced Arresting Gear): hook down (K), the hook point
// crossing a wire near deck level engages it; the purchase cable stops the jet in ~95 m.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { restHidden } from '../world/gfx.js';

const DEG = Math.PI / 180, KT = 1.94384, G = 9.81;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Layout in the carrier frame, metres; tuned to the model (see _shots/carrier_top.png, ?deckdebug=1)
export const LAYOUT = {
  length: 333, // overall (model is scaled to this)
  modelRotY: Math.PI, // the Sketchfab model has its bow toward +Z
  draft: 11, // m of hull below the waterline (deck ~19.6 m above the sea)
  angle: 7.9, // angled deck, degrees to port (measured on the model's deck markings)
  ramp: [5.6, 158], // where the landing-area centreline meets the round-down (x, z)
  wires: [46, 58, 70], // along the landing centreline from the ramp
  targetWire: 2,
  glide: 3.5, // IFLOLS glide slope (deg)
  lens: [78, -31], // IFLOLS lens box on the port deck edge, along / lateral from the ramp (u, v)
  cats: [
    // shuttle start = launch bar position at the aft end of the track, direction (deg from the bow, + = starboard),
    // stroke (m); tracks measured on the model (_shots/deckmap.html)
    { name: 'CAT 1', start: [10.3, -67], dir: 0.0, stroke: 90 },
    { name: 'CAT 2', start: [-5.0, -67], dir: 0.0, stroke: 90 },
    { name: 'CAT 3', start: [-20.4, 34], dir: -4.3, stroke: 100 },
    { name: 'CAT 4', start: [-32.6, 50], dir: -0.3, stroke: 100 },
  ],
  catEndKt: 160, // shuttle end speed (ground)
  parking: [[15, 30, 0], [16, -100, 0], [-22, -115, 0]], // deck parking spots (x, z, heading rel. to the bow)
};

// Flight-deck shader patch: sample the deck texture a little blurrier (16 cm texels magnified next to the jet) and add
// a 4 cm non-skid grain that fades out with distance (no shimmer). Chained after the world's own material extension.
function patchDeck(m) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec4 sampledDiffuseColor = texture2D( map, vMapUv, 0.5 );
        diffuseColor *= sampledDiffuseColor;
        vec2 gc = floor( vMapUv * 8192.0 );
        float gh = fract( sin( dot( gc, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
        float gfade = clamp( 1.0 - fwidth( vMapUv.x ) * 8192.0 * 0.5, 0.0, 1.0 );
        diffuseColor.rgb *= 1.0 + ( gh - 0.5 ) * 0.22 * gfade;
      #endif`);
  };
  m.customProgramCacheKey = () => 'deck-' + (prevKey ? prevKey() : '');
  m.needsUpdate = true;
}

export class Carrier {
  constructor({ scene, renderer, world, quality, url = 'assets/models/carrier_cvn78.glb' }) {
    Object.assign(this, { scene, renderer, world, quality, url });
    this.root = new THREE.Group();
    this.root.name = 'carrier'; restHidden(this.root);
    this.L = LAYOUT;
    this.heading = 0; // deg, ship's bow
    this.pos = [0, 0];
    this.deckY = 19.5;
    this.map = null;
    this.state = { cat: null, arrest: null, hookPos: 0 };
    this.events = [];
    this.lsoT = 0;
  }

  async load(progress = () => {}) {
    const gltf = await new GLTFLoader().loadAsync(this.url, (e) => e.total && progress(e.loaded / e.total, 'Uçak gemisi yükleniyor…'));
    const model = gltf.scene;
    // normalise: bow -Z, length LAYOUT.length, waterline y 0 (from the bounding box; the hull is below)
    model.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const longX = size.x > size.z;
    const wrap = new THREE.Group();
    wrap.add(model);
    wrap.rotation.y = (longX ? Math.PI / 2 : 0) + (this.L.modelRotY || 0);
    const s = this.L.length / Math.max(size.x, size.z);
    wrap.scale.setScalar(s * (this.modelFlip ? -1 : 1));
    wrap.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(wrap);
    const c = box.getCenter(new THREE.Vector3());
    wrap.position.set(-c.x, -box.min.y - (this.L.draft || 0), -c.z);
    this.model = wrap;
    this.root.add(wrap);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      for (const m of [].concat(o.material)) {
        if (!m) continue;
        // the flight deck is one 2048 px texture over 333 m with a fine non-skid grid baked in: sharp anisotropic
        // sampling turns that grid into moire stripes, so the deck gets soft filtering and a flatter normal map
        // (its normal and roughness maps carry a fine cross-hatch that aliases into a grid at any distance)
        const deck = m.name === 'ship';
        if (m.map) m.map.anisotropy = deck ? 4 : 8;
        if (deck) { m.normalMap = null; m.roughnessMap = null; m.metalnessMap = null; m.metalness = 0; m.roughness = 0.88; }
        this.world.setupMaterial?.(m);
        if (deck && m.map) patchDeck(m);
      }
    });
    this.rawBox = box;
    this._buildLens();
    this.scene.add(this.root);
  }

  // waterline: the hull's draft (Ford ~12 m) under y 0
  setDraft(d) { this.model.position.y -= d; this.draft = d; }

  place(x, z, heading) {
    this.pos = [x, z];
    this.heading = heading;
    this.root.position.set(x, 0, z);
    this.root.rotation.set(0, -heading * DEG, 0);
    this.root.updateMatrixWorld(true);
    this._c = Math.cos(heading * DEG);
    this._s = Math.sin(heading * DEG);
  }

  // world <-> local (2D + height)
  toLocal(x, z) {
    const dx = x - this.pos[0], dz = z - this.pos[1], c = this._c, s = this._s;
    // world = R(-h) local: local = R(h) world-offset (rotation about Y by -heading)
    return [dx * c + dz * s, -dx * s + dz * c];
  }
  toWorld(lx, lz) {
    const c = this._c, s = this._s;
    return [this.pos[0] + lx * c - lz * s, this.pos[1] + lx * s + lz * c];
  }
  dirWorld(lx, lz) { const c = this._c, s = this._s; return [lx * c - lz * s, lx * s + lz * c]; }

  // ---------- deck height map (top-down render of the model) ----------
  buildDeckMap() {
    const r = this.renderer, cell = 0.5;
    const save = { p: this.root.position.clone(), r: this.root.rotation.clone(), parent: this.root.parent };
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.model);
    const W = Math.ceil((box.max.x - box.min.x) / cell) + 4, H = Math.ceil((box.max.z - box.min.z) / cell) + 4;
    const x0 = box.min.x - cell * 2, z0 = box.min.z - cell * 2;
    const cam = new THREE.OrthographicCamera(x0, x0 + W * cell, -z0, -(z0 + H * cell), 0.1, 2000);
    cam.position.set(0, box.max.y + 50, 0);
    cam.up.set(0, 0, -1);
    cam.lookAt(0, 0, 0);
    // camera looks down: screen x = +X, screen up = -Z  -> left/right/top/bottom in camera space
    cam.left = x0; cam.right = x0 + W * cell; cam.top = -z0; cam.bottom = -(z0 + H * cell);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: true });
    const tmp = new THREE.Scene();
    tmp.add(this.root);
    tmp.overrideMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: 'varying float vY; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying float vY; void main() { gl_FragColor = vec4(vY, vY, vY, 1.0); }',
    });
    const prevRT = r.getRenderTarget(), prevTM = r.toneMapping, prevCS = r.outputColorSpace, prevSM = r.shadowMap.autoUpdate;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.autoUpdate = false;
    const prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha();
    r.setRenderTarget(rt);
    r.setClearColor(0x000000, 0); // alpha 0 = no ship in this cell
    r.clear();
    r.render(tmp, cam);
    r.setClearColor(prevClear, prevAlpha);
    const px = new Float32Array(W * H * 4);
    r.readRenderTargetPixels(rt, 0, 0, W, H, px);
    r.setRenderTarget(prevRT);
    r.toneMapping = prevTM;
    r.outputColorSpace = prevCS;
    r.shadowMap.autoUpdate = prevSM;
    rt.dispose();
    tmp.overrideMaterial.dispose();
    tmp.remove(this.root);
    (save.parent || this.scene).add(this.root);
    // rows: render-target row 0 = bottom of the image = cam.bottom = largest z
    const hm = new Float32Array(W * H);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const k = (j * W + i) * 4, a = px[k + 3];
        const zRow = H - 1 - j; // image row from the top (z0 side)
        hm[zRow * W + i] = a > 0.5 ? px[k] : -100;
      }
    }
    // flight deck height = the most common height well above the water
    const bins = new Map();
    for (const h of hm) if (h > 8) { const b = Math.round(h * 5); bins.set(b, (bins.get(b) || 0) + 1); }
    let best = 0, bh = 19;
    for (const [b, n] of bins) if (n > best) { best = n; bh = b / 5; }
    this.deckY = bh;
    this.map = { hm, W, H, x0, z0, cell };
    this.root.position.copy(save.p);
    this.root.rotation.copy(save.r);
    this.root.updateMatrixWorld(true);
    return this.map;
  }

  heightLocal(lx, lz) {
    const m = this.map;
    if (!m) return -100;
    const i = Math.floor((lx - m.x0) / m.cell), j = Math.floor((lz - m.z0) / m.cell);
    if (i < 0 || j < 0 || i >= m.W || j >= m.H) return -100;
    return m.hm[j * m.W + i];
  }

  // tire / hull ground for the flight model: the flight deck (and catwalks / sponsons just below it) when the jet
  // is up at deck level; null = not the ship (world ground / water)
  groundAt(x, z, fmY) {
    if (!this.map) return null;
    const [lx, lz] = this.toLocal(x, z);
    const h = this.heightLocal(lx, lz);
    if (h < 3) return null;
    if (fmY !== undefined && fmY < this.deckY - 3) return null; // below the deck: hull collisions are handled in update()
    const d = this.deckY;
    const top = h > d + 0.8 ? d : h; // tires never climb structures: those are obstacles (update())
    return { height: top, surface: 'concrete', water: false, grass: false, paved: true, deck: true };
  }

  // spawn points
  catStart(i, spec) {
    const cat = this.L.cats[i];
    const hdg = (this.heading + cat.dir + 360) % 360;
    const lb = spec.launchBar; // body point of the launch bar
    // CG = shuttle - R(hdg) * launchBar (horizontal)
    const h = hdg * DEG, fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
    const [sx, sz] = this.toWorld(cat.start[0], cat.start[1]);
    const x = sx - (rx * lb[0] + fx * -lb[2]), z = sz - (rz * lb[0] + fz * -lb[2]);
    return { pos: [x, this.deckY + spec.restHeight, z], heading: hdg };
  }
  parkStart(i, spec) {
    const p = this.L.parking[i % this.L.parking.length];
    const [x, z] = this.toWorld(p[0], p[1]);
    return { pos: [x, this.deckY + spec.restHeight, z], heading: (this.heading + p[2] + 360) % 360 };
  }
  // landing-area frame: ramp point, unit along (toward the bow end of the angled deck), unit right
  landingFrame() {
    const a = this.L.angle * DEG;
    const dl = [-Math.sin(a), -Math.cos(a)], rl = [Math.cos(a), -Math.sin(a)];
    return { ramp: this.L.ramp, dl, rl };
  }
  // world position at (u along, v right) of the landing area, + world heading of the landing centreline
  landingPoint(u, v = 0) {
    const f = this.landingFrame();
    const lx = f.ramp[0] + f.dl[0] * u + f.rl[0] * v, lz = f.ramp[1] + f.dl[1] * u + f.rl[1] * v;
    const [x, z] = this.toWorld(lx, lz);
    return { x, z, heading: (this.heading - this.L.angle + 360) % 360 };
  }
  // (u, v) of a world point in the landing frame
  landingUV(x, z) {
    const [lx, lz] = this.toLocal(x, z), f = this.landingFrame();
    const dx = lx - f.ramp[0], dz = lz - f.ramp[1];
    return [dx * f.dl[0] + dz * f.dl[1], dx * f.rl[0] + dz * f.rl[1]];
  }
  approachStart(distM, spec, speed) {
    const td = (this.L.wires[this.L.targetWire - 1]);
    const p = this.landingPoint(td - distM);
    const h = (distM * Math.tan(this.L.glide * DEG)) + this.deckY + 4;
    return { pos: [p.x, h, p.z], heading: p.heading, speed };
  }

  // ---------- IFLOLS lens (3D): 12 amber cells (red at the bottom), green datum bars, wave-off / cut lights ----------
  _buildLens() {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.4, 1.2), new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.7 }));
    g.add(box);
    this.lensCells = [];
    const cellGeo = new THREE.PlaneGeometry(0.42, 0.22);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.MeshBasicMaterial({ color: 0x000000 });
      const c = new THREE.Mesh(cellGeo, m);
      c.position.set(0, -1.45 + i * 0.265, 0.61);
      g.add(c);
      this.lensCells.push(c);
    }
    const datumMat = new THREE.MeshBasicMaterial({ color: 0x33ff55 });
    for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), datumMat);
      d.position.set(sx * (0.6 + k * 0.42), 0, 0.61);
      g.add(d);
    }
    this.waveoffMat = new THREE.MeshBasicMaterial({ color: 0x220000 });
    for (const sx of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.9), this.waveoffMat);
      w.position.set(sx * 0.5, 0, 0.62);
      g.add(w);
    }
    this.lens = g;
    this.root.add(g);
  }
  // night lighting: landing-area edge + centreline lights, stern drop lights, catapult track lights, red island
  // obstruction lights, and a soft flood over the deck from the island (only switched on at night)
  _buildNightLights() {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(c);
    const g = new THREE.Group();
    const add = (lx, ly, lz, color, size = 0.9) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.set(lx, ly, lz);
      s.scale.setScalar(size);
      g.add(s);
    };
    const f = this.landingFrame(), d = this.deckY + 0.15;
    const lp = (u, v) => [f.ramp[0] + f.dl[0] * u + f.rl[0] * v, f.ramp[1] + f.dl[1] * u + f.rl[1] * v];
    for (let u = 4; u <= 230; u += 12) {
      for (const v of [-11.5, 11.5]) { const [lx, lz] = lp(u, v); if (this.heightLocal(lx, lz) > d - 1) add(lx, d, lz, 0xfff2d8); }
      const [cx, cz] = lp(u + 6, 0); if (this.heightLocal(cx, cz) > d - 1) add(cx, d, cz, 0xffffff, 0.7);
    }
    // drop lights down the stern below the landing centreline
    const [sx, sz] = lp(-1.5, 0);
    for (let i = 1; i <= 7; i++) add(sx, this.deckY - i * 1.6, sz + 0.5, 0xffb040, 1.0);
    // catapult tracks
    for (const cat of this.L.cats) {
      const h = cat.dir * DEG;
      for (let s = 0; s <= cat.stroke; s += 10) add(cat.start[0] + Math.sin(h) * s, d, cat.start[1] - Math.cos(h) * s, 0x8fb4ff, 0.55);
    }
    // island obstruction lights (red), from the height map's tallest cells
    const m = this.map;
    let top = null;
    for (let j = 0; j < m.H; j++) for (let i = 0; i < m.W; i++) { const h = m.hm[j * m.W + i]; if (!top || h > top.h) top = { h, i, j }; }
    if (top) add(m.x0 + (top.i + 0.5) * m.cell, top.h + 0.5, m.z0 + (top.j + 0.5) * m.cell, 0xff2010, 1.6);
    // deck flood from the island
    const flood = new THREE.SpotLight(0xdde6ff, 0, 220, 0.85, 0.9, 1.6);
    flood.position.set(top ? m.x0 + top.i * m.cell : 25, this.deckY + 32, top ? m.z0 + top.j * m.cell : 90);
    flood.target.position.set(-8, this.deckY, 10);
    g.add(flood, flood.target);
    this.flood = flood;
    g.visible = false;
    this.nightLights = g;
    this.root.add(g);
  }
  setNight(on) {
    if (!this.nightLights && this.map) this._buildNightLights();
    if (!this.nightLights) return;
    this.nightLights.visible = on;
    this.flood.intensity = on ? 700 : 0;
  }

  _placeLens() {
    const [u, v] = this.L.lens, f = this.landingFrame();
    const lx = f.ramp[0] + f.dl[0] * u + f.rl[0] * v, lz = f.ramp[1] + f.dl[1] * u + f.rl[1] * v;
    this.lens.position.set(lx, this.deckY + 1.9, lz);
    // face aft along the landing centreline
    this.lens.rotation.set(0, Math.atan2(-f.dl[0], -f.dl[1]), 0);
    this.lens.scale.setScalar(1.6);
  }

  // ---------- per physics step: catapult + arresting forces (fm.ext) ----------
  preStep(h, fm, ctx) {
    const st = this.state, spec = fm.spec, m = spec.mass + (fm.massDelta || 0);
    const ext = [];
    const q = fm.q;
    const rot = (b) => {
      const [qx, qy, qz, qw] = q, [x, y, z] = b;
      const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
      return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx];
    };
    const pointVel = (r) => {
      const ww = rot(fm.w);
      return [fm.vel[0] + ww[1] * r[2] - ww[2] * r[1], fm.vel[1] + ww[2] * r[0] - ww[0] * r[2], fm.vel[2] + ww[0] * r[1] - ww[1] * r[0]];
    };
    // --- catapult ---
    const cat = st.cat;
    if (cat && !fm.crashed) {
      const lbR = rot(spec.launchBar), p = [fm.pos[0] + lbR[0], fm.pos[2] + lbR[2]], v = pointVel(lbR);
      const d = cat.dirW, r = [-d[1], d[0]]; // along, lateral (horizontal)
      const rel = [p[0] - cat.startW[0], p[1] - cat.startW[1]];
      const along = rel[0] * d[0] + rel[1] * d[1], lat = rel[0] * r[0] + rel[1] * r[1];
      const vAlong = v[0] * d[0] + v[2] * d[1], vLat = v[0] * r[0] + v[2] * r[1];
      let fA, fL = (-lat * 40 - vLat * 14) * m * 0.2;
      if (cat.phase === 'hold' || cat.phase === 'salute') {
        // holdback: spring to the shuttle, holds the jet against full afterburner
        fA = (-along * 60 - vAlong * 18) * m;
        if (cat.phase === 'salute') { cat.t += h; if (cat.t > 2.2) { cat.phase = 'stroke'; cat.t = 0; this.events.push({ type: 'catLaunch' }); } }
      } else {
        cat.t += h;
        const a = (cat.vEnd * cat.vEnd) / (2 * cat.stroke);
        const s = Math.min(cat.stroke, 0.5 * a * cat.t * cat.t), vs = Math.min(cat.vEnd, a * cat.t);
        fA = m * a + (s - along) * m * 60 + (vs - vAlong) * m * 16;
        fA = clamp(fA, 0, m * 6 * G);
        if (along >= cat.stroke - 0.2 || cat.t > 6) {
          st.cat = null;
          this.events.push({ type: 'catEnd', speed: vAlong });
          fm.ext = null;
          return;
        }
      }
      // the launch bar slopes down to the shuttle (~20 deg): part of the pull holds the nose strut down (kneel)
      ext.push({ f: [d[0] * fA + r[0] * fL, -0.38 * Math.abs(fA), d[1] * fA + r[1] * fL], p: spec.launchBar });
    }
    // --- arresting gear ---
    const hook = spec.hook;
    if (!hook) { fm.ext = ext.length ? ext : null; return; } // no tail hook (B-2)
    const tipB = this.hookTip(spec, st.hookPos);
    const tipR = rot(tipB), tip = [fm.pos[0] + tipR[0], fm.pos[1] + tipR[1], fm.pos[2] + tipR[2]];
    const [u, vv] = this.landingUV(tip[0], tip[2]);
    if (!st.arrest && st.hookPos > 0.9 && hook && !fm.crashed && st.prevU !== undefined) {
      const sp = Math.hypot(fm.vel[0], fm.vel[2]);
      for (let i = 0; i < this.L.wires.length; i++) {
        const wu = this.L.wires[i];
        if (st.prevU < wu && u >= wu && Math.abs(vv) < 16 && tip[1] < this.deckY + 0.45 && tip[1] > this.deckY - 1.5 && sp > 12) {
          const f = this.landingFrame();
          const lx = f.ramp[0] + f.dl[0] * wu, lz = f.ramp[1] + f.dl[1] * wu;
          const sA = this.toWorld(lx - f.rl[0] * 18, lz - f.rl[1] * 18), sB = this.toWorld(lx + f.rl[0] * 18, lz + f.rl[1] * 18);
          st.arrest = { wire: i + 1, sheaves: [sA, sB], u0: wu, v0: sp, runout: 0, t: 0, sink: fm.vel[1], lineup: vv, stopped: false };
          this.events.push({ type: 'trap', wire: i + 1, speed: sp, sink: fm.vel[1], lineup: vv });
          break;
        }
      }
    }
    st.prevU = u;
    const ar = st.arrest;
    if (ar) {
      ar.t += h;
      const dl = this.landingFrame().dl, dW = this.dirWorld(dl[0], dl[1]);
      const v = pointVel(tipR);
      const vAlong = v[0] * dW[0] + v[2] * dW[1];
      ar.runout = u - ar.u0;
      // purchase cable: decelerate to a stop in ~95 m of runout (+ a light pull back once stopped)
      const remain = Math.max(2, 95 - ar.runout);
      ar.maxRun = Math.max(ar.maxRun || 0, ar.runout);
      // after the stop the purchase cable pulls the jet back ~1.5 m, then goes slack
      let F = vAlong > 0.3 ? (m * vAlong * vAlong) / (2 * remain) + m * 0.8 : ar.runout > ar.maxRun - 1.5 ? m * 0.25 : 0;
      F = Math.min(F, m * 5.0 * G);
      if (st.hookPos < 0.5) { st.arrest = null; this.events.push({ type: 'wireRelease' }); }
      else {
        // direction: toward the deck sheaves (V of the pendant) -> centres the jet
        let fx = 0, fz = 0;
        for (const s of ar.sheaves) { const dx = s[0] - tip[0], dz = s[1] - tip[2], l = Math.hypot(dx, dz) || 1; fx += dx / l; fz += dz / l; }
        const l = Math.hypot(fx, fz) || 1;
        // the pull acts through the hook shank: its line of action passes between the hook point and the pivot,
        // much closer to the CG than the point itself (otherwise every trap would slam the nose gear through the deck)
        const hk = spec.hook, pB = [0, (hk.pivot[1] + tipB[1]) / 2, tipB[2]];
        ext.push({ f: [(fx / l) * F, -F * 0.05, (fz / l) * F], p: pB });
        if (!ar.stopped && Math.abs(vAlong) < 0.6 && ar.t > 1) { ar.stopped = true; this.events.push({ type: 'trapStop', runout: ar.runout }); }
      }
    }
    fm.ext = ext.length ? ext : null;
    void ctx;
  }

  hookTip(spec, pos) {
    const hk = spec.hook;
    // stowed tip tucked under the tail, deployed tip down/aft; rotate about the pivot
    const up = [hk.pivot[0], hk.pivot[1] - 0.12, hk.pivot[2] + hk.length];
    const t = clamp(pos, 0, 1);
    return [0, up[1] + (hk.down[1] - up[1]) * t, up[2] + (hk.down[2] - up[2]) * t];
  }

  // Enter: hook up to the nearest catapult / salute
  catKey(fm) {
    if (!fm.spec.launchBar) return { msg: 'Bu uçak katapulttan kalkamaz', bad: true };
    const st = this.state;
    if (st.cat) {
      if (st.cat.phase === 'hold') {
        if ((fm.controls.throttle || 0) < 0.7) return { msg: 'Önce gazı MIL veya AB\'ye ver, sonra Enter (selam)', bad: true };
        st.cat.phase = 'salute'; st.cat.t = 0;
        return { msg: 'Selam verildi — fırlatma 2 sn içinde, lövyeyi serbest bırak' };
      }
      if (st.cat.phase === 'salute') return { msg: 'Fırlatma sırası…' };
      return null;
    }
    if (!fm.onGround) return { msg: 'Katapult yalnızca güvertede', bad: true };
    const spec = fm.spec, q = fm.q;
    const lb = spec.launchBar;
    const [qx, qy, qz, qw] = q, [x, y, z] = lb;
    const tx = 2 * (qy * z - qz * y), tz = 2 * (qx * y - qy * x), ty = 2 * (qz * x - qx * z);
    const lbW = [fm.pos[0] + x + qw * tx + qy * tz - qz * ty, fm.pos[2] + z + qw * tz + qx * ty - qy * tx];
    let best = null;
    this.L.cats.forEach((c, i) => {
      const [sx, sz] = this.toWorld(c.start[0], c.start[1]);
      const d = Math.hypot(lbW[0] - sx, lbW[1] - sz);
      if (!best || d < best.d) best = { i, d, sx, sz };
    });
    if (!best || best.d > 12) return { msg: `En yakın katapulta ${best ? Math.round(best.d) : '?'} m — ön tekeri mekiğin üstüne getir`, bad: true };
    if (Math.hypot(fm.vel[0], fm.vel[2]) > 3) return { msg: 'Dur, sonra bağlan', bad: true };
    const c = this.L.cats[best.i];
    const hdg = (this.heading + c.dir) * DEG;
    const fh = fm.instruments({ wind: [0, 0, 0] }).heading;
    const dh = Math.abs(((fh - hdg / DEG + 540) % 360) - 180);
    if (dh > 20) return { msg: `Katapult yönüne hizalan (${Math.round(dh)}° fark)`, bad: true };
    this.state.cat = {
      i: best.i, phase: 'hold', t: 0, startW: [best.sx, best.sz], dirW: [Math.sin(hdg), -Math.cos(hdg)],
      stroke: c.stroke, vEnd: this.L.catEndKt / KT,
    };
    fm.controls.parkingBrake = false;
    return { msg: `${c.name} bağlandı — gazı MIL/AB'ye ver, Enter ile selam ver` };
  }

  // ---------- per frame: collisions, IFLOLS, ICLS, LSO ----------
  update(dt, fm, eyeWorld, camPos) {
    const out = { ball: null, icls: null, lineup: 0, dist: 0, brg: 0 };
    if (!this.map) return out;
    if (camPos) this.root.visible = Math.hypot(camPos.x - this.root.position.x, camPos.z - this.root.position.z) < 80000 + camPos.y * 3; // (from there on it is four pixels wide)
    if (!this._lensPlaced) { this._placeLens(); this._lensPlaced = true; }
    // ship collisions (structures above the deck, hull below it)
    if (!fm.crashed) {
      const q = fm.q;
      for (const hp of fm._hull || []) {
        const [x, y, z] = hp.pos, [qx, qy, qz, qw] = q;
        const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
        const wx = fm.pos[0] + x + qw * tx + qy * tz - qz * ty, wy = fm.pos[1] + y + qw * ty + qz * tx - qx * tz, wz = fm.pos[2] + z + qw * tz + qx * ty - qy * tx;
        const [lx, lz] = this.toLocal(wx, wz);
        const hh = this.heightLocal(lx, lz);
        if (hh < 3) continue;
        const structure = hh > this.deckY + 1.0 && wy < hh - 0.2 && wy > this.deckY - 0.5;
        const hull = wy < this.deckY - 1.2 && wy < hh - 0.5 && wy > 0.5;
        if (structure || hull) {
          const v = Math.hypot(...fm.vel);
          if (v > 6 || hull) {
            fm._destroy(structure ? 'Gemi üst yapısına çarptı' : 'Gemi gövdesine çarptı (rampa çarpması)');
            const k = hull ? 0.05 : 0.2;
            fm.vel = fm.vel.map((c) => c * k);
            this.events.push({ type: 'shipCrash', pos: [wx, wy, wz] });
            break;
          } else if (structure) {
            // taxiing into something slowly: stop
            fm.vel = fm.vel.map((c) => c * 0.5);
          }
        }
      }
    }
    // approach aids relative to the target touchdown point
    const td = this.L.wires[this.L.targetWire - 1] + 4;
    const [u, v] = this.landingUV(eyeWorld[0], eyeWorld[2]);
    const dist = td - u; // m to the touchdown point along the centreline
    const tdp = this.landingPoint(td);
    out.dist = Math.hypot(tdp.x - fm.pos[0], tdp.z - fm.pos[2]) / 1852;
    out.brg = ((Math.atan2(tdp.x - fm.pos[0], -(tdp.z - fm.pos[2])) / DEG) + 360) % 360;
    out.lineup = Math.atan2(v, Math.max(dist, 30)) / DEG; // + = right of centreline
    if (dist > 0 && dist < 10 * 1852) {
      const hEye = eyeWorld[1] - (this.deckY + 4.2); // hook-to-eye: the hook flies the 3.5 deg path
      const elev = Math.atan2(hEye, dist) / DEG;
      out.icls = { lat: -out.lineup / 3, gs: (elev - this.L.glide) / 0.7 };
      if (dist < 1.6 * 1852 && Math.abs(out.lineup) < 12) out.ball = clamp((elev - this.L.glide) / 0.75, -1.2, 1.2);
      out.elev = elev;
    }
    out.distTd = dist;
    // 3D lens: what a pilot at the camera sees
    if (this.lensCells) {
      let ballC = null;
      const [cu, cv] = camPos ? this.landingUV(camPos.x, camPos.z) : [u, v];
      const cd = td - cu;
      if (cd > 20 && cd < 3 * 1852 && Math.abs(Math.atan2(cv, cd)) < 0.35) {
        const e = Math.atan2((camPos ? camPos.y : eyeWorld[1]) - (this.deckY + 4.2), cd) / DEG;
        ballC = clamp(Math.round(5.5 + ((e - this.L.glide) / 0.75) * 5.5), 0, 11);
      }
      this.lensCells.forEach((c, i) => {
        const on = i === ballC;
        c.material.color.setHex(on ? (i < 2 ? 0xff2010 : 0xffaa20) : 0x0b0b0b);
      });
      const wave = this.waveoff && (performance.now() / 300) % 2 < 1;
      this.waveoffMat.color.setHex(wave ? 0xff1a10 : 0x220000);
    }
    return out;
  }
}
