// Interior from the Sketchfab "Cessna172" model (assets/models/c172_interior.glb, CC-BY KOG_THORNS),
// made usable: 3D instruments over the model's static gauges (modelGauges.js), a 3D KAP 140 (kap140.js), clickable zones on its switches,
// knobs and levers (wired to Systems / fm.controls), animated levers, key, yokes and radio displays.
// Same pointer()/guide() interface as the procedural cockpit, so main.js can swap between them.
//
// Model space: Y up, nose +Z, pilot (left seat) on +X. Mapped into the body frame (nose −Z) by a 180° turn
// about Y, a uniform scale and an offset that puts the model's pilot eye on ac.eye.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Kap140 } from './kap140.js';
import { buildModelGauges, SLOTS } from './modelGauges.js';
import { recolourInterior, bindEnv } from './c172Look.js';

const S = 0.873; // model is ~14.5 % larger than the real airplane (12.6 m span vs 11.0 m)
const EYE = new THREE.Vector3(0.3, 1.78, 0.05); // pilot eye in model space
const MAGS = ['OFF', 'R', 'L', 'BOTH', 'START'];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;

// Rectangular displays in the radio stack (model space): width/height in metres
const DISPLAYS = [
  { id: 'com1', x: -0.079, y: 1.636, z: 0.77, w: 0.092, h: 0.026 },
  { id: 'nav1', x: -0.176, y: 1.636, z: 0.77, w: 0.092, h: 0.026 },
  { id: 'com2', x: -0.079, y: 1.578, z: 0.77, w: 0.092, h: 0.026 },
  { id: 'nav2', x: -0.176, y: 1.578, z: 0.77, w: 0.092, h: 0.026 },
  { id: 'xpdr', x: -0.13, y: 1.529, z: 0.77, w: 0.1, h: 0.022 },
  { id: 'gps', x: -0.119, y: 1.696, z: 0.772, w: 0.07, h: 0.042 },
];
// KAP 140: in the empty top bay of the radio stack, directly above the PMA7000 audio panel
// (panel surface z ≈ 0.788 there; the stack units are 0.186 m wide in model scale).
const KAP_POS = { x: -0.115, y: 1.7975, z: 0.7885 };
// the model's white blobs at the lower-left of the altimeter, tachometer and VSI (replaced by real knobs)
const WHITE_KNOBS = [[0.19, 1.717, 0.778], [0.088, 1.718, 0.778], [0.09, 1.607, 0.771]];

export class ModelCockpit {
  // Optional (all default to the Cessna behaviour):
  //   panelOnly  keep only the instrument panel (board, lower switch strip, gauges, radios, KAP 140, knobs,
  //              levers, yokes): the cabin walls / glareshield / seats / floor / pedals / fuel selector are cut away
  //   profile    'c172' | 'jet' (Learjet 35A: JetSystems paths, see _buildJetControls)
  //   parent     Object3D the cockpit root is added to (default ac.root)
  //   transform  { position: [x, y, z], rotationY, scale } of the root in `parent` (default: from ac.eye)
  //   gauges     overrides for buildModelGauges (jet faces), extras { build(mc), update(dt, r, inside) }
  constructor({ ac, sys, fm, world, url = 'assets/models/c172_interior.glb', panelOnly = false, profile = 'c172', parent = null, transform = null, gauges = null, extras = null }) {
    Object.assign(this, { ac, sys, fm, world, url });
    Object.assign(this, { panelOnly, profile, parent, transform, gaugeOverrides: gauges, extras });
    this.hits = [];
    this.anim = {};
    this.displays = [];
    this.inside = false;
    this.drag = null;
    this.hover = null;
    this._t = 0;
    this.eye = ac.eye.clone();
  }

  async load(progress = () => {}) {
    const gltf = await new GLTFLoader().loadAsync(this.url, (e) => e.total && progress(e.loaded / e.total, 'Kokpit modeli yükleniyor…'));
    const model = (this.model = gltf.scene);
    model.updateMatrixWorld(true); // model has no parent yet → world = model space
    if (this.panelOnly) this._cropPanel();
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this._collapse(WHITE_KNOBS, 0.012);
    const glass = /glass/i, seen = new Set();
    model.traverse((o) => {
      if (!o.isMesh) return;
      // sunlight now falls through the windows (the integrator keeps a tight ±7 m shadow box in cockpit view)
      const mats = [].concat(o.material);
      const isGlass = mats.some((m) => glass.test(m.name));
      o.receiveShadow = !isGlass;
      o.castShadow = !isGlass && !/^(Static_TXT|Meter_01|Static_Display)/.test(o.name);
      for (const m of mats) {
        if (seen.has(m)) continue;
        seen.add(m);
        this._tuneMaterial(m, glass.test(m.name));
        this.world?.setupMaterial?.(m);
      }
    });
    const c172 = this.profile === 'c172';
    // Cessna: grey-beige trim, charcoal carpet, black glareshield instead of the atlas' brown leather (c172Look.js)
    if (c172) model.traverse((o) => { if (o.isMesh && o.material?.name === 'Interior_Body_MAT' && !o.material.userData.recol) o.material.userData.recol = recolourInterior(o.material); });
    // Cabin fill (daylight through the windows) and a warm flood under the glareshield for the panel at night
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 2.2, 1.5);
    this.cabinLight.position.set(0.15, 2.05, 0.1);
    this.panelLight = new THREE.SpotLight(0xffc98f, 0, 1.5, 1.2, 0.75, 1.2);
    this.panelLight.position.set(0.0, 1.9, 0.5);
    this.panelLight.target.position.set(0.0, 1.6, 0.8);
    if (c172) {
      // Cessna: flood tucked under the glareshield lip, aimed down at the panel (the old one from above lit the
      // glareshield top as a hot band and washed the black panel brown)
      // close to the panel at a grazing angle, so its glint in the gauge glass falls below the eye line
      this.panelLight.position.set(0.0, 1.81, 0.68);
      this.panelLight.target.position.set(0.0, 1.45, 0.8);
      this.panelLight.angle = 1.3;
      this.panelLight.penumbra = 0.5;
      this.panelLight.distance = 1.0;
      this.panelLight.decay = 1;
    }
    model.add(this.cabinLight, this.panelLight, this.panelLight.target);
    this._buildPivots();
    this._buildGauges();
    this._buildDisplays();
    this._buildKap();
    this._buildControls();
    this.extras?.build?.(this);
    if (c172) {
      // per-material env strengths (scene.environment overrides them) — anchor: the cabin shell, always in view
      let shell = null;
      model.traverse((o) => { if (!shell && o.isMesh && o.material?.name === 'Interior_Body_MAT') shell = o; });
      if (shell) bindEnv([model], shell, 0.85);
    }

    // place in the body frame: body = T + RotY(180°)·S·model, with the model eye landing on ac.eye
    const root = (this.root = new THREE.Group());
    if (this.transform) {
      const t = this.transform;
      root.rotation.y = t.rotationY ?? 0;
      root.scale.setScalar(t.scale ?? 1);
      root.position.set(...(t.position || [0, 0, 0]));
    } else {
      root.rotation.y = Math.PI;
      root.scale.setScalar(S);
      root.position.set(this.eye.x + EYE.x * S, this.eye.y - EYE.y * S, this.eye.z + EYE.z * S);
    }
    root.add(model);
    root.visible = false;
    (this.parent || this.ac.root).add(root);

    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0x7fd8ff, transparent: true, depthTest: false }));
    this.guideBox = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, depthTest: false }));
    this.highlight.renderOrder = this.guideBox.renderOrder = 30;
    this.highlight.visible = this.guideBox.visible = false;
    model.add(this.highlight, this.guideBox);
    progress(1, 'Kokpit hazır');
  }

  // Material pass: crisp textures at grazing angles, believable gloss per surface type.
  _tuneMaterial(m, isGlass) {
    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
      const t = m[k];
      if (t && t.anisotropy !== this.aniso) { t.anisotropy = this.aniso; t.needsUpdate = true; }
    }
    if (m.envMapIntensity !== undefined) m.envMapIntensity = 1.0;
    if (isGlass) {
      // seen from inside the glass should be almost invisible
      Object.assign(m, { transparent: true, opacity: 0.06, depthWrite: false, envMapIntensity: 0.3 });
      return;
    }
    const set = (o) => { for (const k in o) if (m[k] !== undefined) m[k] = o[k]; };
    switch (m.name) {
      case 'Interior_Body_MAT': // panel, glareshield, side walls: satin plastic / vinyl
        set({ specularIntensity: 0.55, roughness: 0.9, envMapIntensity: 0.7 });
        break;
      case 'Meter_01_MAT':
        set({ specularIntensity: 0.4, envMapIntensity: 0.6 });
        break;
      case 'ButtonPlate_MAT': // gauge bezels, plates: black anodised
        m.color?.setRGB(0.018, 0.018, 0.02);
        set({ roughness: 0.45, metalness: 0.4 });
        break;
      case 'Buttons_MAT': // overhead buttons
        m.color?.setRGB(0.55, 0.55, 0.56);
        set({ roughness: 0.4 });
        break;
      case 'New_Mat': // switches, knobs, levers: metal and hard plastic
        set({ specularIntensity: 0.8, envMapIntensity: 1.0 });
        break;
      case 'New_Mat_01': // radio faces: their baked emissive (pink screens, fake digits) is replaced by live displays
        m.emissive?.setScalar(0);
        set({ specularIntensity: 0.8, envMapIntensity: 1.0 });
        break;
      case 'Steering_MAT': // yokes: semi-gloss plastic
        set({ envMapIntensity: 0.9 });
        break;
      case 'Seats_MAT': case 'SeatBelt_MAT': case 'SeatGear_MAT': // fabric / leather: no sharp reflections
        set({ envMapIntensity: 0.45, specularIntensity: 0.35 });
        if (m.roughnessMap == null && m.roughness !== undefined) m.roughness = Math.max(m.roughness, 0.85);
        break;
      case 'Paddle_MAT': // rudder pedals: the texture is a pale blue-grey that glowed in the dark footwell
        if (this.profile === 'c172') { m.color?.setRGB(0.55, 0.55, 0.56); set({ roughness: 0.55, metalness: 0.3 }); }
        break;
      default:
        break;
    }
    m.needsUpdate = true;
  }

  // panelOnly: drop the cabin (seats, belts, pedals, overhead glass, fuel selector handle) and cut the shared
  // meshes (shell / plates / buttons / switch base / placards) down to the instrument panel: triangles whose
  // centroid lies in the model-space box below survive. The glareshield shelf (y > 1.836) goes too.
  _cropPanel() {
    const model = this.model, drop = [];
    // jet: the C172 door posts at |x| > 0.57 would show as white slivers against the Learjet side walls
    const jet = this.profile === 'jet', xe = jet ? 0.57 : 0.63;
    const BOX = { x0: -xe, x1: xe, y0: 1.33, y1: 1.836, z0: 0.6, z1: 0.95 };
    const cabin = /^(Seats_MAT|SeatGear_MAT|SeatBelt_MAT|Paddle_MAT|MI_Glass1)$/;
    const cut = /^(Interior_Body_MAT|ButtonPlate_MAT|Buttons_MAT)$/;
    const v = new THREE.Vector3(), w = new THREE.Vector3();
    model.traverse((o) => {
      if (/^Dynamic_Switch_008/.test(o.name)) { drop.push(o); return; }
      if (!o.isMesh) return;
      const names = [].concat(o.material).map((m) => m.name);
      if (names.some((n) => cabin.test(n))) { drop.push(o); return; }
      let p = o, isBase = false;
      for (; p && p !== model; p = p.parent) if (/^Static_(Base|TXT)/.test(p.name)) isBase = true;
      if (!isBase && !names.some((n) => cut.test(n))) return;
      const shell = names.includes('Interior_Body_MAT');
      const g = o.geometry, pos = g.attributes.position, idx = g.index ? g.index.array : null;
      const n = idx ? idx.length : pos.count, keep = [];
      for (let t = 0; t + 2 < n; t += 3) {
        const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, c = idx ? idx[t + 2] : t + 2;
        v.set((pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3)
          .applyMatrix4(o.matrixWorld);
        if (!(v.x >= BOX.x0 && v.x <= BOX.x1 && v.y >= BOX.y0 && v.y <= BOX.y1 && v.z >= BOX.z0 && v.z <= BOX.z1)) continue;
        // jet: the shell's lips curling aft along the top and outer edges (the jet has its own hood / surround)
        if (jet && shell && v.z < 0.75 && v.y > 1.45 && (Math.abs(v.x) > 0.47 || v.y > 1.8)) continue;
        // big shell triangles with their centroid in the box can still reach far out (stray slivers beside the
        // panel): every corner must lie within the box (grown by 4 cm vertically / fore-aft)
        if ([a, b, c].every((i) => {
          w.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          return w.x > BOX.x0 - 0.005 && w.x < BOX.x1 + 0.005 && w.y > BOX.y0 - 0.04 && w.y < BOX.y1 + 0.04 && w.z > BOX.z0 - 0.04 && w.z < BOX.z1 + 0.04;
        })) keep.push(a, b, c);
      }
      if (!keep.length) { drop.push(o); return; }
      g.setIndex(keep);
      g.computeBoundingBox();
      g.computeBoundingSphere();
    });
    for (const o of drop) o.parent?.remove(o);
    model.updateMatrixWorld(true);
  }

  // Hit zone for controls added outside _buildControls (jet profile, extras): model-space box, not rendered
  addControl(spec) {
    this._hitGeo ||= new THREE.BoxGeometry(1, 1, 1);
    this._hitMat ||= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const m = new THREE.Mesh(this._hitGeo, this._hitMat);
    m.position.set(...spec.pos);
    m.scale.set(...spec.size);
    m.userData.ctl = spec;
    m.visible = false; // raycasting ignores visibility; saves the empty draw calls
    this.model.add(m);
    this.hits.push(m);
    return m;
  }

  // Squash parts of the model we replace (vertices inside a model-space box collapse to its centre)
  _collapse(centres, half) {
    const v = new THREE.Vector3(), inv = new THREE.Matrix4();
    this.model.traverse((o) => {
      if (!o.isMesh || ![].concat(o.material).some((m) => m.name === 'Buttons_MAT')) return;
      const pos = o.geometry.attributes.position;
      inv.copy(o.matrixWorld).invert();
      const local = centres.map((c) => new THREE.Vector3(...c).applyMatrix4(inv));
      let n = 0;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        const k = centres.findIndex((c) => Math.abs(v.x - c[0]) < half && Math.abs(v.y - c[1]) < half && Math.abs(v.z - c[2]) < half);
        if (k >= 0) { pos.setXYZ(i, local[k].x, local[k].y, local[k].z); n++; }
      }
      if (n) { pos.needsUpdate = true; o.geometry.computeBoundingSphere(); o.geometry.computeBoundingBox(); }
    });
  }

  // ---------- moving parts: re-pivot them about their own centre (model axes) ----------
  _buildPivots() {
    const model = this.model, v = new THREE.Vector3();
    const find = (re) => {
      let hit = null;
      model.traverse((o) => { if (!hit && re.test(o.name) && (o.isMesh || o.children.length)) hit = o; });
      return hit;
    };
    const pivot = (node) => {
      if (!node) return null;
      const c = new THREE.Box3().setFromObject(node).getCenter(v);
      const p = new THREE.Group();
      p.position.copy(c);
      model.add(p);
      p.updateMatrixWorld(true);
      p.attach(node);
      p.userData.base = p.position.clone();
      return p;
    };
    this.anim.master = pivot(find(/^Dynamic_Switch_001$/));
    this.anim.primer = pivot(find(/^Dynamic_Switch_002$/));
    this.anim.key = pivot(find(/^Dynamic_Switch_003$/));
    this.anim.avionics = pivot(find(/^Dynamic_Switch_004$/));
    this.anim.throttle = pivot(find(/^Dynamic_Switch_005$/));
    this.anim.mixture = pivot(find(/^Dynamic_Switch_006$/));
    this.anim.flaps = pivot(find(/^Dynamic_Switch_007$/));
    this.anim.selector = pivot(find(/^Dynamic_Switch_008$/));
    const yokes = [];
    model.traverse((o) => { if (o.isMesh && /Steering/i.test(o.name)) yokes.push(o); });
    this.anim.yokes = yokes.map(pivot);
  }

  // ---------- 3D gauges (modelGauges.js) and the KAP 140 (kap140.js) ----------
  _buildGauges() {
    this.gauges = buildModelGauges({
      parent: this.model, setup: (m) => this.world?.setupMaterial?.(m), aniso: this.aniso,
      sys: this.sys, fm: this.fm, world: this.world, hiRes: this.world?.quality === 'high',
      overrides: this.gaugeOverrides,
    });
  }

  _buildKap() {
    this.kap = new Kap140({ sys: this.sys, setup: (m) => this.world?.setupMaterial?.(m), anisotropy: this.aniso });
    this.kap.build(this.model, KAP_POS);
  }

  // ---------- radio / GPS / transponder displays ----------
  _buildDisplays() {
    for (const dd of DISPLAYS) {
      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = Math.round((512 * dd.h) / dd.w);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(dd.w, dd.h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      m.position.set(dd.x, dd.y, dd.z - 0.004);
      m.rotation.y = Math.PI;
      this.model.add(m);
      this.displays.push({ ...dd, cv, g: cv.getContext('2d'), tex, key: '' });
    }
  }

  _drawDisplay(dsp, r) {
    const st = this.sys.state, on = this.sys.avionicsPowered ?? st.electrical.avionics;
    let lines;
    if (!on) lines = null;
    else if (dsp.id.startsWith('com') || dsp.id.startsWith('nav')) {
      const s = st[dsp.id], dec = dsp.id.startsWith('com') ? 3 : 2;
      lines = [[s.active.toFixed(dec), s.standby.toFixed(dec)]];
    } else if (dsp.id === 'xpdr') {
      lines = [[`${st.xpdr.mode}`, `${st.xpdr.code}`]];
    } else {
      const gp = r.gps || {};
      lines = gp.dist != null ? [[`${gp.id || ''}`, `${gp.dist.toFixed(1)}NM`], [`BRG ${String(Math.round(gp.brg)).padStart(3, '0')}`, `GS ${Math.round(r.gs)}`]] : [['GPS', '----']];
    }
    const key = JSON.stringify(lines);
    if (key === dsp.key) return;
    dsp.key = key;
    const g = dsp.g, W = dsp.cv.width, H = dsp.cv.height;
    g.fillStyle = '#050505';
    g.fillRect(0, 0, W, H);
    if (!lines) { dsp.tex.needsUpdate = true; return; }
    const gps = dsp.id === 'gps';
    g.fillStyle = gps ? '#5dff7a' : '#ff6a1f';
    g.textBaseline = 'middle';
    const chars = Math.max(...lines.map(([a, b]) => a.length + b.length)) + 2;
    const fs = Math.min(gps ? H * 0.32 : H * 0.6, (W * 0.92) / (chars * 0.58)); // monospace ≈ 0.58 em wide
    g.font = `bold ${Math.round(fs)}px Consolas, monospace`;
    lines.forEach(([a, b], i) => {
      const y = gps ? H * (0.3 + i * 0.42) : H * 0.52;
      g.textAlign = 'left';
      g.fillText(a, W * 0.04, y);
      g.textAlign = 'right';
      g.globalAlpha = gps ? 1 : 0.75;
      g.fillText(b, W * 0.96, y);
      g.globalAlpha = 1;
    });
    dsp.tex.needsUpdate = true;
  }

  // ---------- clickable zones ----------
  _buildControls() {
    if (this.profile === 'jet') { this._buildJetControls(); return; }
    const sys = this.sys, fm = this.fm, st = () => sys.state;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const add = (spec) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...spec.pos);
      m.scale.set(...spec.size);
      m.userData.ctl = spec;
      this.model.add(m);
      this.hits.push(m);
    };
    const onOff = (v) => (v ? 'ON' : 'OFF');
    const toggle = (path, guide, label, pos, size = [0.018, 0.03, 0.03]) => add({
      pos, size, guide, cursor: 'pointer',
      label: () => `${label} ${onOff(path.split('.').reduce((o, k) => o?.[k], st()))}`,
      click: () => sys.toggle(path),
    });
    // Master: split rocker (pilot's left half = ALT, right half = BAT); model +X is the pilot's left
    toggle('electrical.alternator', 'Master ALT', 'Master ALT', [0.459, 1.441, 0.77], [0.012, 0.045, 0.03]);
    toggle('electrical.battery', 'Master BAT', 'Master BAT', [0.447, 1.441, 0.77], [0.012, 0.045, 0.03]);
    toggle('electrical.avionics', 'Avionics BUS 1', 'Avionics master', [0.311, 1.393, 0.77], [0.022, 0.03, 0.03]);
    toggle('lights.taxi', 'TAXI O', 'TAXI', [0.111, 1.448, 0.77]);
    toggle('lights.landing', 'LAND O', 'LAND', [0.092, 1.448, 0.77]);
    toggle('lights.strobe', 'STROBE', 'STROBE', [0.0715, 1.448, 0.77]);
    toggle('pitotHeat', 'PITOT', 'PITOT HEAT', [0.133, 1.393, 0.77]);
    toggle('lights.nav', 'NAV O', 'NAV', [0.114, 1.393, 0.77]);
    toggle('lights.beacon', 'BEACON', 'BEACON', [0.095, 1.393, 0.77]);
    add({ // strobe also on the lower row (model labels it STROBE LT)
      pos: [0.075, 1.393, 0.77], size: [0.018, 0.03, 0.03], guide: 'STROBE2', cursor: 'pointer',
      label: () => `STROBE ${onOff(st().lights.strobe)}`, click: () => sys.toggle('lights.strobe'),
    });
    toggle('engine.fuelPump', 'FUEL PUMP', 'FUEL PUMP (primer)', [0.496, 1.384, 0.765], [0.035, 0.035, 0.05]);
    // Ignition key: click right/left half, wheel; START held while the button is down
    add({
      pos: [0.398, 1.386, 0.765], size: [0.04, 0.04, 0.05], guide: 'Ignition', cursor: 'ew-resize', key: true,
      label: () => `Ignition ${MAGS[st().engine.magnetos] ?? '?'} (sağ yarı = ileri, BOTH'ta basılı tut = START)`,
    });
    const lever = (path, guide, name, pos, getV, setV, axisLabel) => add({
      pos, size: [0.045, 0.045, 0.14], guide, cursor: 'ns-resize', drag: (dy) => setV(clamp(getV() - dy / 200, 0, 1)),
      wheel: (s) => setV(clamp(getV() + s * 0.05, 0, 1)), click: (loc) => setV(clamp(getV() + (loc.y > 0 ? 0.1 : -0.1), 0, 1)),
      label: () => `${name} ${Math.round(getV() * 100)}%${axisLabel || ''}`,
    });
    lever('engine.throttle', 'Throttle', 'Throttle', [-0.003, 1.417, 0.72], () => fm.controls.throttle, (v) => { fm.controls.throttle = v; sys.set('engine.throttle', v); });
    lever('engine.mixture', 'Mixture', 'Mixture', [-0.069, 1.417, 0.72], () => st().engine.mixture, (v) => sys.set('engine.mixture', v));
    const NOTCH = [0, 1 / 3, 2 / 3, 1];
    const flapIdx = () => NOTCH.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(NOTCH[b] - fm.controls.flaps) ? i : b), 0);
    add({
      pos: [-0.204, 1.427, 0.76], size: [0.035, 0.07, 0.06], guide: 'Flaps', cursor: 'ns-resize',
      label: () => `Flaps ${['UP', '10°', '20°', 'FULL'][flapIdx()]} (gerçek ${Math.round((fm.flap || 0) * 30)}°)`,
      click: (loc) => (fm.controls.flaps = NOTCH[clamp(flapIdx() + (loc.y > 0 ? -1 : 1), 0, 3)]),
      wheel: (s) => (fm.controls.flaps = NOTCH[clamp(flapIdx() - s, 0, 3)]),
      drag: (dy, acc) => { if (Math.abs(acc.y) > 25) { fm.controls.flaps = NOTCH[clamp(flapIdx() + Math.sign(acc.y), 0, 3)]; acc.y = 0; } },
    });
    add({
      pos: [-0.313, 1.445, 0.76], size: [0.05, 0.035, 0.05], guide: 'Parking brake', cursor: 'pointer',
      label: () => `Parking brake ${fm.controls.parkingBrake ? 'SET' : 'released'}`,
      click: () => (fm.controls.parkingBrake = !fm.controls.parkingBrake),
    });
    add({ // panel light dimmer (the round knob right of the PITOT rocker)
      pos: [0.159, 1.394, 0.77], size: [0.02, 0.025, 0.03], guide: 'Panel lights', cursor: 'ew-resize',
      label: () => `Panel lights ${Math.round((st().lights.panel || 0) * 100)}% (tıkla/teker)`,
      click: (loc) => sys.set('lights.panel', clamp(Math.round(((st().lights.panel || 0) + (loc.x > 0 ? 0.25 : -0.25)) * 4) / 4, 0, 1)),
      wheel: (s) => sys.set('lights.panel', clamp((st().lights.panel || 0) + s * 0.1, 0, 1)),
    });
    const SEL = ['LEFT', 'BOTH', 'RIGHT'];
    add({
      pos: [0.011, 0.954, 0.607], size: [0.1, 0.04, 0.06], guide: 'Fuel selector', cursor: 'ew-resize',
      label: () => `Fuel selector ${st().fuel.selector}`,
      click: (loc) => sys.set('fuel.selector', SEL[clamp(SEL.indexOf(st().fuel.selector) + (loc.x < 0 ? 1 : -1), 0, 2)]),
      wheel: (s) => sys.set('fuel.selector', SEL[clamp(SEL.indexOf(st().fuel.selector) + s, 0, 2)]),
    });
    add({
      pos: [0.364, 1.448, 0.77], size: [0.025, 0.035, 0.03], guide: 'Autopilot', cursor: 'pointer',
      label: () => `Autopilot ${this._r?.ap?.on ? `${this._r.ap.lateral} ${this._r.ap.vertical}` : 'OFF'} (tıkla: AP · Shift+tıkla: HDG modu)`,
      click: (loc, e) => sys.press(e?.shiftKey ? 'ap.HDG' : 'ap.AP'),
    });
    // gauge knobs (bottom corners of the faces; pilot's left = +X), on the 3D knobs of modelGauges.js
    const knob = (gid, dx, guide, label, step) => {
      const gd = SLOTS.find((q) => q.id === gid);
      add({
        pos: [gd.x + dx * gd.r, gd.y - gd.r * 0.8, gd.z - 0.012], size: [0.02, 0.02, 0.026], guide, cursor: 'ew-resize', label,
        click: (loc, e) => step(loc.x < 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey),
      });
    };
    const deg3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');
    knob('alt', 0.8, 'Altimeter setting', () => `Altimeter setting ${st().altimeter.baro.toFixed(2)} inHg`,
      (s, fast) => sys.set('altimeter.baro', Math.round(clamp(st().altimeter.baro + s * (fast ? 0.1 : 0.01), 28.1, 31) * 100) / 100));
    knob('dg', 0.8, 'Heading indicator set', () => `Heading indicator set (DG) ${deg3(this._r?.heading ?? 0)}°`,
      (s, fast) => sys.set('dg.offset', st().dg.offset + s * (fast ? 10 : 1)));
    knob('dg', -0.8, 'Heading bug', () => `Heading bug ${deg3(st().ap.hdgBug)}°`,
      (s, fast) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (fast ? 10 : 1))));
    knob('vor', 0.8, 'NAV1 OBS', () => `NAV1 OBS ${deg3(st().nav1.obs)}°`,
      (s, fast) => sys.set('nav1.obs', wrap360(st().nav1.obs + s * (fast ? 10 : 1))));
    knob('vor2', 0.8, 'NAV2 OBS', () => `NAV2 OBS ${deg3(st().nav2.obs)}°`,
      (s, fast) => sys.set('nav2.obs', wrap360(st().nav2.obs + s * (fast ? 10 : 1))));
    knob('adf', 0.8, 'ADF card', () => `ADF card ${deg3(st().adf.card)}°`,
      (s, fast) => sys.set('adf.card', wrap360(st().adf.card + s * (fast ? 10 : 1))));
    // KAP 140 buttons and altitude-select knob (3D unit, kap140.js)
    for (const spec of this.kap.controls()) add(spec);
    // radio displays: click = swap active/standby, wheel = tune standby (Shift = MHz)
    for (const dd of DISPLAYS) {
      if (dd.id === 'gps') continue;
      if (dd.id === 'xpdr') {
        const MODES = ['OFF', 'SBY', 'ON', 'ALT'];
        add({
          pos: [dd.x, dd.y, dd.z - 0.006], size: [dd.w, dd.h + 0.006, 0.02], guide: 'Transponder mode', cursor: 'ew-resize',
          label: () => `Transponder mode ${st().xpdr.mode} · kod ${st().xpdr.code} (tıkla/teker: mod)`,
          click: (loc) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(st().xpdr.mode) + (loc.x < 0 ? 1 : -1), 0, 3)]),
          wheel: (s) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(st().xpdr.mode) + s, 0, 3)]),
        });
        continue;
      }
      const isCom = dd.id.startsWith('com');
      add({
        pos: [dd.x, dd.y, dd.z - 0.006], size: [dd.w, dd.h + 0.006, 0.02], guide: dd.id.toUpperCase(), cursor: 'pointer',
        label: () => `${dd.id.toUpperCase()} ${st()[dd.id].active.toFixed(isCom ? 3 : 2)} ⇄ ${st()[dd.id].standby.toFixed(isCom ? 3 : 2)} (tıkla: değiştir · teker: standby, Shift: MHz)`,
        click: () => sys.press(`${dd.id}.swap`),
        wheel: (s, e) => sys.adjust(`${dd.id}.standby`, e?.shiftKey ? s : s * (isCom ? 0.025 : 0.05)),
      });
    }
  }

  // ---------- jet profile (Learjet 35A, JetSystems state paths: sim/CONTRACT.md) ----------
  // Same panel, remapped: master rocker = GEN 1+2 (pilot's left half) / BATTERY, fuel-pump button = ignition,
  // key = engine start (left half engine 1, right half engine 2), throttle knob = both thrust levers,
  // mixture knob = both fuel cutoff levers, flap lever = 0/8/20/40 notches (spec.flapNotches).
  _buildJetControls() {
    const sys = this.sys, fm = this.fm, st = () => sys.state;
    const add = (spec) => this.addControl(spec);
    const onOff = (v) => (v ? 'ON' : 'OFF');
    const get = (path) => path.split('.').reduce((o, k) => o?.[k], st());
    const both = (a, b) => !!get(a) && !!get(b);
    const setBoth = (a, b, v) => { sys.set(a, v); sys.set(b, v); };
    const toggle = (path, guide, label, pos, size = [0.018, 0.03, 0.03]) => add({
      pos, size, guide, cursor: 'pointer', label: () => `${label} ${onOff(get(path))}`, click: () => sys.toggle(path),
    });
    const pct = (v) => Math.round(v ?? 0);
    add({
      pos: [0.459, 1.441, 0.77], size: [0.012, 0.045, 0.03], guide: 'GEN', cursor: 'pointer',
      label: () => `Jeneratörler GEN 1 ${onOff(get('electrical.gen1'))} · GEN 2 ${onOff(get('electrical.gen2'))}`,
      click: () => setBoth('electrical.gen1', 'electrical.gen2', !both('electrical.gen1', 'electrical.gen2')),
    });
    toggle('electrical.battery', 'BAT', 'Akü (BATTERY)', [0.447, 1.441, 0.77], [0.012, 0.045, 0.03]);
    toggle('electrical.avionics', 'Avionics BUS 1', 'Avionics master', [0.311, 1.393, 0.77], [0.022, 0.03, 0.03]);
    toggle('lights.taxi', 'TAXI O', 'TAXI / tanımlama ışıkları', [0.111, 1.448, 0.77]);
    toggle('lights.landing', 'LAND O', 'İniş ışıkları (LAND)', [0.092, 1.448, 0.77]);
    toggle('lights.strobe', 'STROBE', 'STROBE', [0.0715, 1.448, 0.77]);
    toggle('pitotHeat', 'PITOT', 'PITOT HEAT', [0.133, 1.393, 0.77]);
    toggle('lights.nav', 'NAV O', 'NAV', [0.114, 1.393, 0.77]);
    toggle('lights.beacon', 'BEACON', 'BEACON', [0.095, 1.393, 0.77]);
    add({
      pos: [0.075, 1.393, 0.77], size: [0.018, 0.03, 0.03], guide: 'STROBE2', cursor: 'pointer',
      label: () => `STROBE ${onOff(st().lights.strobe)}`, click: () => sys.toggle('lights.strobe'),
    });
    add({
      pos: [0.496, 1.384, 0.765], size: [0.035, 0.035, 0.05], guide: 'Ignition', cursor: 'pointer',
      label: () => `Ateşleme (IGNITION) 1 ${onOff(get('engine1.ign'))} · 2 ${onOff(get('engine2.ign'))}`,
      click: () => setBoth('engine1.ign', 'engine2.ign', !both('engine1.ign', 'engine2.ign')),
    });
    // engine start: the key, split in two halves (pilot's left = engine 1)
    for (const [n, dx] of [[1, 0.01], [2, -0.01]]) {
      add({
        pos: [0.398 + dx, 1.386, 0.765], size: [0.02, 0.04, 0.05], guide: `Start ${n}`, cursor: 'pointer',
        label: () => `MOTOR ${n} START (otomatik marş) · N2 ${pct(this._r?.n2?.[n - 1])}% · N1 ${pct(this._r?.n1?.[n - 1])}%`,
        click: () => { sys.press(`engine${n}.start`); this._startT = 0.6; },
      });
    }
    const lever = (guide, name, pos, getV, setV) => add({
      pos, size: [0.045, 0.045, 0.14], guide, cursor: 'ns-resize', drag: (dy) => setV(clamp(getV() - dy / 200, 0, 1)),
      wheel: (s) => setV(clamp(getV() + s * 0.05, 0, 1)), click: (loc) => setV(clamp(getV() + (loc.y > 0 ? 0.1 : -0.1), 0, 1)),
      label: () => `${name} ${Math.round(getV() * 100)}% · N1 ${pct(this._r?.n1?.[0])} / ${pct(this._r?.n1?.[1])}%`,
    });
    lever('Throttle', 'Gaz kolları (iki motor)', [-0.003, 1.417, 0.72], () => fm.controls.throttle, (v) => { fm.controls.throttle = v; sys.set('engine.throttle', v); });
    // fuel cutoff (mixture knob), split in two halves like the key: pilot's left = engine 1
    for (const [n, dx] of [[1, 0.0113], [2, -0.0113]]) {
      const path = `engine${n}.fuel`;
      add({
        pos: [-0.069 + dx, 1.417, 0.72], size: [0.0225, 0.045, 0.14], guide: `Fuel cutoff ${n}`, cursor: 'pointer',
        label: () => `Yakıt kesme ${n}: ${get(path) ? 'RUN (IDLE)' : 'CUTOFF'} (tıkla) · diğer motor ${get(`engine${3 - n}.fuel`) ? 'RUN' : 'CUTOFF'}`,
        click: () => sys.set(path, !get(path)),
        drag: (dy, acc) => { if (Math.abs(acc.y) > 25) { sys.set(path, acc.y < 0); acc.y = 0; } },
      });
    }
    const NOTCH = fm.spec?.flapNotches || [0, 0.2, 0.5, 1], FMAX = fm.spec?.flapMaxDeg || 40;
    const NAMES = NOTCH.map((n) => (n ? `${Math.round(n * FMAX)}°` : 'UP'));
    const last = NOTCH.length - 1;
    const flapIdx = () => NOTCH.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(NOTCH[b] - fm.controls.flaps) ? i : b), 0);
    add({
      pos: [-0.204, 1.427, 0.76], size: [0.035, 0.07, 0.06], guide: 'Flaps', cursor: 'ns-resize',
      label: () => `Flaps ${NAMES[flapIdx()]} (gerçek ${Math.round((fm.flap || 0) * FMAX)}°)`,
      click: (loc) => (fm.controls.flaps = NOTCH[clamp(flapIdx() + (loc.y > 0 ? -1 : 1), 0, last)]),
      wheel: (s) => (fm.controls.flaps = NOTCH[clamp(flapIdx() - s, 0, last)]),
      drag: (dy, acc) => { if (Math.abs(acc.y) > 25) { fm.controls.flaps = NOTCH[clamp(flapIdx() + Math.sign(acc.y), 0, last)]; acc.y = 0; } },
    });
    add({
      pos: [-0.313, 1.445, 0.76], size: [0.05, 0.035, 0.05], guide: 'Parking brake', cursor: 'pointer',
      label: () => `Parking brake ${fm.controls.parkingBrake ? 'SET' : 'released'}`,
      click: () => (fm.controls.parkingBrake = !fm.controls.parkingBrake),
    });
    add({
      pos: [0.159, 1.394, 0.77], size: [0.02, 0.025, 0.03], guide: 'Panel lights', cursor: 'ew-resize',
      label: () => `Panel lights ${Math.round((st().lights.panel || 0) * 100)}% (tıkla/teker)`,
      click: (loc) => sys.set('lights.panel', clamp(Math.round(((st().lights.panel || 0) + (loc.x > 0 ? 0.25 : -0.25)) * 4) / 4, 0, 1)),
      wheel: (s) => sys.set('lights.panel', clamp((st().lights.panel || 0) + s * 0.1, 0, 1)),
    });
    add({
      pos: [0.364, 1.448, 0.77], size: [0.025, 0.035, 0.03], guide: 'Autopilot', cursor: 'pointer',
      label: () => `Autopilot ${this._r?.ap?.on ? `${this._r.ap.lateral} ${this._r.ap.vertical}` : 'OFF'} (tıkla: AP · Shift+tıkla: HDG modu)`,
      click: (loc, e) => sys.press(e?.shiftKey ? 'ap.HDG' : 'ap.AP'),
    });
    const knob = (gid, dx, guide, label, step) => {
      const gd = SLOTS.find((q) => q.id === gid);
      add({
        pos: [gd.x + dx * gd.r, gd.y - gd.r * 0.8, gd.z - 0.012], size: [0.02, 0.02, 0.026], guide, cursor: 'ew-resize', label,
        click: (loc, e) => step(loc.x < 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey),
      });
    };
    const deg3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');
    knob('alt', 0.8, 'Altimeter setting', () => `Altimeter setting ${st().altimeter.baro.toFixed(2)} inHg`,
      (s, fast) => sys.set('altimeter.baro', Math.round(clamp(st().altimeter.baro + s * (fast ? 0.1 : 0.01), 28.1, 31) * 100) / 100));
    knob('dg', 0.8, 'Heading indicator set', () => `Heading indicator set (DG) ${deg3(this._r?.heading ?? 0)}°`,
      (s, fast) => sys.set('dg.offset', st().dg.offset + s * (fast ? 10 : 1)));
    knob('dg', -0.8, 'Heading bug', () => `Heading bug ${deg3(st().ap.hdgBug)}°`,
      (s, fast) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (fast ? 10 : 1))));
    knob('vor', 0.8, 'NAV1 OBS', () => `NAV1 OBS ${deg3(st().nav1.obs)}°`,
      (s, fast) => sys.set('nav1.obs', wrap360(st().nav1.obs + s * (fast ? 10 : 1))));
    knob('vor2', 0.8, 'NAV2 OBS', () => `NAV2 OBS ${deg3(st().nav2.obs)}°`,
      (s, fast) => sys.set('nav2.obs', wrap360(st().nav2.obs + s * (fast ? 10 : 1))));
    knob('adf', 0.8, 'ADF card', () => `ADF card ${deg3(st().adf.card)}°`,
      (s, fast) => sys.set('adf.card', wrap360(st().adf.card + s * (fast ? 10 : 1))));
    for (const spec of this.kap.controls()) add(spec);
    for (const dd of DISPLAYS) {
      if (dd.id === 'gps') continue;
      if (dd.id === 'xpdr') {
        const MODES = ['OFF', 'SBY', 'ON', 'ALT'];
        add({
          pos: [dd.x, dd.y, dd.z - 0.006], size: [dd.w, dd.h + 0.006, 0.02], guide: 'Transponder mode', cursor: 'ew-resize',
          label: () => `Transponder mode ${st().xpdr.mode} · kod ${st().xpdr.code} (tıkla/teker: mod)`,
          click: (loc) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(st().xpdr.mode) + (loc.x < 0 ? 1 : -1), 0, 3)]),
          wheel: (s) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(st().xpdr.mode) + s, 0, 3)]),
        });
        continue;
      }
      const isCom = dd.id.startsWith('com');
      add({
        pos: [dd.x, dd.y, dd.z - 0.006], size: [dd.w, dd.h + 0.006, 0.02], guide: dd.id.toUpperCase(), cursor: 'pointer',
        label: () => `${dd.id.toUpperCase()} ${st()[dd.id].active.toFixed(isCom ? 3 : 2)} ⇄ ${st()[dd.id].standby.toFixed(isCom ? 3 : 2)} (tıkla: değiştir · teker: standby, Shift: MHz)`,
        click: () => sys.press(`${dd.id}.swap`),
        wheel: (s, e) => sys.adjust(`${dd.id}.standby`, e?.shiftKey ? s : s * (isCom ? 0.025 : 0.05)),
      });
    }
  }

  // jet profile: knob / lever / switch positions from the JetSystems state
  _animateJet(dt, st, c, A) {
    const on = (p) => !!p.split('.').reduce((o, k) => o?.[k], st);
    if (A.throttle) A.throttle.position.z = A.throttle.userData.base.z - (1 - c.throttle) * 0.06;
    if (A.mixture) A.mixture.position.z = A.mixture.userData.base.z - (on('engine1.fuel') && on('engine2.fuel') ? 0 : 0.06);
    if (A.flaps) A.flaps.position.y = A.flaps.userData.base.y - c.flaps * 0.05;
    this._startT = Math.max(0, (this._startT || 0) - dt);
    if (A.key) A.key.rotation.z += ((this._startT > 0 || this._r?.starterEngaged ? -1.0 : on('electrical.battery') ? -0.5 : 0.5) - A.key.rotation.z) * Math.min(1, dt * 12);
    if (A.master) A.master.rotation.x = st.electrical?.battery ? -0.3 : 0.3;
    if (A.avionics) A.avionics.rotation.x = st.electrical?.avionics ? -0.4 : 0.4;
    if (A.primer) A.primer.position.z = A.primer.userData.base.z - (on('engine1.ign') || on('engine2.ign') ? 0.02 : 0);
    for (const y of A.yokes) {
      if (!y) continue;
      y.rotation.z = (c.roll || 0) * 0.7;
      y.position.z = y.userData.base.z - (c.pitch || 0) * 0.07;
    }
  }

  // ---------- per frame ----------
  update(dt, r, inside) {
    this._r = r;
    this.inside = inside;
    if (!this.root) return;
    this.root.visible = inside;
    if (this.ac.interior) this.ac.interior.visible = !inside; // procedural cabin only from outside
    if (!inside) return;
    const st = this.sys.state, c = this.fm.controls, A = this.anim;
    if (this.profile === 'jet') this._animateJet(dt, st, c, A);
    else {
      // levers & switches
      if (A.throttle) A.throttle.position.z = A.throttle.userData.base.z - (1 - c.throttle) * 0.06;
      if (A.mixture) A.mixture.position.z = A.mixture.userData.base.z - (1 - st.engine.mixture) * 0.06;
      if (A.flaps) A.flaps.position.y = A.flaps.userData.base.y - c.flaps * 0.05;
      if (A.key) A.key.rotation.z = -(st.engine.magnetos - 1.5) * 0.5;
      if (A.master) A.master.rotation.x = st.electrical.battery ? -0.3 : 0.3;
      if (A.avionics) A.avionics.rotation.x = st.electrical.avionics ? -0.4 : 0.4;
      if (A.primer) A.primer.position.z = A.primer.userData.base.z - (st.engine.fuelPump ? 0.02 : 0);
      if (A.selector) A.selector.rotation.y = ({ LEFT: 0.8, BOTH: 0, RIGHT: -0.8 })[st.fuel.selector] ?? 0;
      for (const y of A.yokes) {
        if (!y) continue;
        y.rotation.z = (c.roll || 0) * 0.7;
        y.position.z = y.userData.base.z - (c.pitch || 0) * 0.07;
      }
    }
    this.extras?.update?.(dt, r, inside);
    // lighting: daylight fill scales with the sun; panel flood + instrument backlight follow the dimmer (bus power)
    const night = !!this.world?.isNight;
    const dusk = clamp(this.world?.sky?.night ?? (night ? 1 : 0), 0, 1);
    const powered = this.sys.powered ?? st.electrical.battery;
    const panel = powered ? st.lights.panel || 0 : 0;
    if (this.profile === 'c172') {
      // daylight: weak bounce fill only — the sun through the windows + roof / glareshield shadows do the lighting
      this.cabinLight.intensity = 0.4 * (1 - dusk) + 0.03 + panel * 0.16 * dusk;
      this.panelLight.intensity = panel * (0.25 + 1.6 * dusk);
    } else {
      this.cabinLight.intensity = 1.4 * (1 - dusk) + 0.04 + panel * 0.12 * dusk;
      this.panelLight.intensity = panel * (0.3 + 1.8 * dusk);
    }
    const light = panel * (0.15 + 0.85 * dusk); // backlight is invisible in daylight, glows at night
    this.gauges.update(dt, r, light);
    this.kap.update(dt, r, { light, night });
    // radio displays: redrawn only when their text changes (checked ~12 Hz)
    if ((this._t += dt) >= 0.08) {
      this._t = 0;
      for (const dsp of this.displays) this._drawDisplay(dsp, r);
    }
  }

  // ---------- pointer (same contract as Aircraft.pointer) ----------
  _pick(ray) {
    const h = ray.intersectObjects(this.hits, false)[0];
    if (!h) return null;
    return { mesh: h.object, ctl: h.object.userData.ctl, local: h.object.worldToLocal(h.point.clone()) };
  }

  pointer(type, raycaster, e = {}) {
    const none = { consumed: false, cursor: '', label: '' };
    if (!this.inside || !this.root) return none;
    const lbl = (ctl) => (typeof ctl.label === 'function' ? ctl.label() : ctl.label || '');
    const res = (ctl) => ({ consumed: true, cursor: ctl.cursor || 'pointer', label: lbl(ctl) });
    // the model's +X is the pilot's left: flip so loc.x > 0 means "right half" as the pilot sees it
    const loc = (h) => ({ x: -h.local.x, y: h.local.y });
    if (type === 'move') {
      if (this.drag) {
        const dy = (e.clientY ?? 0) - this.drag.y;
        this.drag.y = e.clientY ?? 0;
        this.drag.acc.y += dy;
        if (this.drag.ctl.drag) this.drag.ctl.drag(dy, this.drag.acc);
        return res(this.drag.ctl);
      }
      const h = this._pick(raycaster);
      this._setBox(this.highlight, h?.mesh);
      this._hover(h?.ctl);
      return h ? res(h.ctl) : none;
    }
    if (type === 'down') {
      const h = this._pick(raycaster);
      if (!h) return none;
      const ctl = h.ctl, l = loc(h);
      if (ctl.key) {
        const m = this.sys.state.engine.magnetos;
        if (l.x > 0) {
          if (m === 3) { this.sys.set('engine.magnetos', 4); this.starting = true; }
          else if (m < 3) this.sys.set('engine.magnetos', m + 1);
        } else if (m > 0) this.sys.set('engine.magnetos', Math.min(m, 3) - 1);
      } else if (ctl.click) ctl.click(l, e);
      this.drag = { ctl, y: e.clientY ?? 0, acc: { y: 0 } };
      return res(ctl);
    }
    if (type === 'up') {
      if (this.starting) {
        this.starting = false;
        if (this.sys.release) this.sys.release('engine.magnetos');
        else this.sys.set('engine.magnetos', 3);
      }
      const ctl = this.drag?.ctl;
      this.drag = null;
      ctl?.up?.(e);
      return ctl ? res(ctl) : none;
    }
    if (type === 'wheel') {
      const h = this._pick(raycaster);
      if (!h) return none;
      const d = e.deltaY || e.deltaX || 0;
      if (d && h.ctl.key) {
        const m = this.sys.state.engine.magnetos;
        this.sys.set('engine.magnetos', clamp(m + (d < 0 ? 1 : -1), 0, 3));
      } else if (d && h.ctl.wheel) h.ctl.wheel(d < 0 ? 1 : -1, e);
      return res(h.ctl);
    }
    return none;
  }

  _hover(ctl) {
    if (ctl === this.hover) return;
    this.hover?.hover?.(false);
    this.hover = ctl || null;
    this.hover?.hover?.(true);
  }

  _setBox(box, mesh, k = 1.15) {
    if (!mesh) { box.visible = false; return; }
    box.visible = true;
    box.position.copy(mesh.position);
    box.quaternion.copy(mesh.quaternion);
    box.scale.copy(mesh.scale).multiplyScalar(k);
  }

  // Checklist guide: pulse a frame around the control whose guide id / label starts with `prefix`.
  guide(prefix) {
    if (!this.guideBox) return null;
    if (!prefix || !this.inside) { this.guideBox.visible = false; return null; }
    const m = this.hits.find((h) => {
      const c = h.userData.ctl;
      return c.guide === prefix || (typeof c.label === 'function' ? c.label() : '').startsWith(prefix);
    });
    if (!m) { this.guideBox.visible = false; return null; }
    const t = performance.now() / 160;
    this._setBox(this.guideBox, m, 1.3 + 0.2 * Math.sin(t));
    this.guideBox.material.opacity = 0.65 + 0.35 * Math.sin(t);
    return m.getWorldPosition(new THREE.Vector3());
  }
}
