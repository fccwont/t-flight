// Learjet 35A flight deck look (same approach as b737/b737Look.js): the model's dash (group LJ35_Dash) ships glossy
// black / metallic flat colours that mirror the sky as a grey slate wash. Restyle by material role (satin black panel
// paint, black crinkle glareshield, satin knobs, chrome toggles, off-white throttle knobs, clear annunciator lenses),
// with a procedural micro-surface (pitLook.js), glossy additive glass over the live instruments, a warm night panel
// flood, and the scene environment bound to every cockpit material so the authored envMapIntensity values apply
// (three.js ignores them with scene.environment), scaled down for the enclosed cabin.
// Usage: restyle() after the cockpit + interior are built and BEFORE applyAO (AO chains onto these materials);
// bindEnv(anchor) after applyAO; night(k) every frame.
import * as THREE from 'three';
import { microSurface as micro } from '../pitLook.js';

// [colour (sRGB), roughness, metalness, micro: [roughness noise, bump]]
const STYLE = {
  panel: ['#1f2123', 0.58, 0.0, [0.24, 0]], // instrument panel face: satin black paint
  glare: ['#121314', 0.94, 0.0, [0.08, 0.9]], // glareshield: black crinkle
  bezel: ['#151618', 0.45, 0.25, [0.22, 0]], // instrument bezels, small black metal parts
  knob: ['#18191b', 0.46, 0.0, [0.22, 0]],
  console: ['#2a2d30', 0.62, 0.1, [0.22, 0]], // pedestal / lower panel: dark grey paint
  trim: ['#303337', 0.5, 0.35, [0.2, 0]],
  chrome: ['#c8cacd', 0.26, 1.0, [0.14, 0]], // toggle bats, small bright metal
  throttle: ['#d6d4cd', 0.36, 0.0, [0.16, 0]], // power lever knobs: off-white plastic
};
const ROLE = {
  Glossy_Black: 'panel', Gray: 'glare', Black_Metal: 'bezel', Darker_Metal: 'bezel', Black_Plastic: 'knob', Black_Plastic_Dash: 'knob',
  Gray_Plastic: 'console', Cockpit_Metal: 'console', Dark_Metal: 'trim', Antenna_Metal: 'chrome', Antenna_Metal_Glossy: 'chrome',
  Throttle_White: 'throttle', Clear_Glass: 'lens',
};
// night flood strength per role (glareshield-edge lamps light the panel face; the pedestal only gets spill)
const FLOOD = { panel: 1, bezel: 0.8, knob: 0.8, console: 0.45, trim: 0.5 };

export class Lj35Look {
  constructor({ model, roots = [] }) {
    this.model = model;
    this.roots = roots; // extra cockpit groups (instruments / controls / interior) for the env binding
    this.mats = {};
    this.flood = [];
    this.k = -1;
    this.envScale = 0.6; // enclosed cabin: the sky only reaches it through the windows
  }

  _mat(role) {
    if (this.mats[role]) return this.mats[role];
    if (role === 'lens') {
      // annunciator lenses were grey 60 % opaque plastic: clear additive glass (reflection only, lamps show through)
      return (this.mats.lens = this._glassMat(0.5));
    }
    const [col, rough, metal, mic] = STYLE[role];
    const m = new THREE.MeshStandardMaterial({ name: `lj35:${role}`, color: new THREE.Color(col), roughness: rough, metalness: metal });
    if (mic[0] || mic[1]) micro(m, mic[0], mic[1]);
    m.userData.role = role;
    return (this.mats[role] = m);
  }

  _glassMat(env) {
    const m = new THREE.MeshStandardMaterial({ name: 'lj35:glass', color: 0x000000, roughness: 0.06, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: env });
    m.userData.noWorld = true;
    return m;
  }

  restyle() {
    const dash = this.model.getObjectByName('LJ35_Dash');
    if (!dash) return this;
    const box = new THREE.Box3(), size = new THREE.Vector3();
    dash.updateMatrixWorld(true);
    dash.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material)) return;
      let role = ROLE[o.material?.name];
      if (!role) return;
      if (role === 'chrome' || role === 'bezel') {
        // long metal rods / rails / big brackets are not toggle bats: dark trim
        box.setFromObject(o).getSize(size);
        if (Math.max(size.x, size.y, size.z) > 0.2) role = 'trim';
      }
      o.material = this._mat(role);
      if (role === 'lens') { o.castShadow = false; o.renderOrder = 2; }
    });
    for (const [r, k] of Object.entries(FLOOD)) {
      const m = this.mats[r];
      if (!m) continue;
      m.emissive = new THREE.Color(0xffe2bc).multiplyScalar(k);
      m.emissiveIntensity = 0;
      this.flood.push(m);
    }
    return this;
  }

  // glossy glass over the live instruments (one merged mesh, one draw call)
  glass(instruments) {
    if (!instruments?.glassGeometry) return;
    const g = new THREE.Mesh(instruments.glassGeometry(), this._glassMat(0.55));
    g.name = 'lj35-instrument-glass';
    g.renderOrder = 3;
    g.castShadow = g.receiveShadow = false;
    instruments.group.add(g);
  }

  // per-material env strength (three.js uses scene.environmentIntensity for every material when the env comes from
  // scene.environment — the cockpit was washed out grey). anchor: a mesh drawn whenever the cockpit is.
  bindEnv(anchor, skip = []) { // skip: materials that see the sky through baked light (lj35Cabin.js)
    const list = [], seen = new Set(skip);
    // materials shared with the exterior (untinted pit materials keep the glb instance) keep the scene default
    this.model.traverse((o) => { if (o.isMesh && /^Merged_ext_/.test(o.name)) for (const m of [].concat(o.material)) seen.add(m); });
    const take = (o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        if (!m || seen.has(m) || m.envMapIntensity === undefined || m.envMap) continue;
        seen.add(m);
        list.push([m, m.envMapIntensity]);
      }
    };
    this.model.traverse((o) => { if (/^Merged_pit_/.test(o.name)) take(o); });
    this.model.getObjectByName('LJ35_Dash')?.traverse(take);
    for (const r of this.roots) r?.traverse(take);
    this._env = list;
    const prev = anchor.onBeforeRender;
    anchor.onBeforeRender = (r, scene, cam, geo, mat, grp) => {
      prev?.call(anchor, r, scene, cam, geo, mat, grp);
      const env = scene.environment, k = scene.environmentIntensity * this.envScale;
      if (env === this._envTex && k === this._envK) return;
      const swap = env !== this._envTex;
      this._envTex = env; this._envK = k;
      for (const [m, base] of list) {
        m.envMap = env; m.envMapIntensity = base * k;
        if (swap) m.needsUpdate = true;
      }
    };
  }

  // k: 0 day .. 1 dark, scaled by the panel-light knob (0..1)
  night(v) {
    if (Math.abs(v - this.k) < 0.01) return;
    this.k = v;
    for (const m of this.flood) m.emissiveIntensity = 0.03 * v; // dim warm wash: panel reads dark grey, legends / dials stay the brightest
  }
}
