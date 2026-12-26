// F-22A office from the FlightGear F-22A Raptor (GPL-2.0, assets/models/f22_pit.glb, tools/gltf/pack_f22pit.mjs): tub, panel,
// consoles, ACES II seat, HOTAS and switches are the FlightGear parts; the displays are our live pages (mfd.js) on the FG
// screen faces. Same interface as cockpit.js (update / pointer / ctl callbacks); ?pit=proc gives the procedural office.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Cockpit } from './cockpit.js';
import { buildPanel, cutPanel } from './f22panel.js';
import { canopyFrame } from './f22parts.js';
import { microSurface } from '../aircraft/pitLook.js';
import { pitPx } from '../world/gfx.js';

const EYE = [0, 0.3, -5.1]; // FG pilot eye in the glb frame
const DEG = Math.PI / 180;
const PX = { pmfd: [2048, 2048], smfdL: [1536, 1536], smfdR: [1536, 1536], smfdC: [1536, 1536], ufdL: [1536, 768], ufdR: [1536, 768] }; // display canvases

export class F22FGCockpit extends Cockpit {
  async load() {
    const gltf = await new GLTFLoader().loadAsync(new URL('../../assets/models/f22_pit.glb', import.meta.url).href);
    this.state.model = gltf.scene; Object.defineProperty(this, 'model', { get: () => this.state.model });
    this.info = gltf.scene.userData.screens ? gltf.scene.userData : gltf.userData;
    return this;
  }
  _dummy() { const o = new THREE.Object3D(); this.group.add(o); return o; }
  // turning part: the node hangs on a group at its hinge point (glb frame)
  _pivot(name, at) {
    const n = this.model.getObjectByName(name);
    if (!n) return this._dummy();
    const b = new THREE.Box3().setFromObject(n), g = new THREE.Group(), c = b.getCenter(new THREE.Vector3());
    if (at) g.position.set(...at); else g.position.set(c.x, b.min.y, c.z);
    n.parent.add(g); g.attach(n);
    g.userData.box = b;
    return g;
  }
  _zone(label, box, o) { // invisible hit box (at least 2 cm) around a control
    const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const m = new THREE.Mesh(new THREE.BoxGeometry(...s.toArray().map((v) => Math.max(0.019, v + 0.004))), this._hitMat ||= new THREE.MeshBasicMaterial());
    m.position.copy(c); m.visible = false; this.root.add(m);
    this.clickables.push({ obj: m, label, ...o });
  }

  _panel() {
    const root = new THREE.Group(); this.state.root = root; Object.defineProperty(this, 'root', { get: () => root });
    root.position.set(-EYE[0], -EYE[1], -EYE[2]);
    this.group.add(root); root.add(this.model);
    this.dressOpts = { skin: /flood\.png$|^lconsole/, plate: 0.24 };
    root.updateMatrixWorld(true);
    // work in the glb frame: boxes below are taken with the model at the origin
    root.remove(this.model); this.model.updateMatrixWorld(true);
    const seen = new Set();
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      const mt = o.material, col = o.geometry.attributes.color;
      if (col && !mt.map && !o.geometry.userData.toned) { // FG paints the display keys pure white: moulded grey instead
        o.geometry.userData.toned = true;
        for (let i = 0; i < col.count; i++) if (Math.min(col.getX(i), col.getY(i), col.getZ(i)) > 0.55) col.setXYZ(i, 0.3, 0.3, 0.29);
      }
      if (seen.has(mt)) return;
      seen.add(mt);
      mt.envMapIntensity = 0.4;
      mt.roughness = /cushion/.test(mt.name) ? 0.95 : 0.78;
      if (mt.map) mt.map.anisotropy = 8;
      if (!mt.map) microSurface(mt, 0.3, 0);
      // console legends: white print lit from behind at night
      else if (/console|eng\.|elec|fuel|extlt|intlt|flcs|gearplate|buttons|oxy|comm|ldg|air/i.test(mt.name)) {
        mt.emissiveMap = mt.map; mt.emissive = new THREE.Color(0x9dffb0); mt.emissiveIntensity = 0; mt.userData.panelLit = true;
        mt.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#ifdef USE_EMISSIVEMAP\n totalEmissiveRadiance *= diffuseColor.rgb * smoothstep( 0.35, 0.8, dot( diffuseColor.rgb, vec3( 0.333 ) ) );\n#endif'); };
        mt.customProgramCacheKey = () => 'f22fg-lit';
      }
    });
    // the FlightGear instrument panel, ICP, pedestal display and engine lights make room for f22panel.js
    console.log('F-22 panel: triangles replaced', cutPanel(this.model, (c, o) => !/^(hud|ped|stick|thr|gear|hook|pbrake|jett)/.test(o.name || o.parent?.name || '') && !/cushion|texture\.png|gearplate|bri\.|dark\.|lconsole|ldg\.|eng-master|pixal/.test(o.material.name)
      && (/flood/.test(o.material.name) ? Math.abs(c.x) < 0.115 && c.y < -0.2 && c.y > -0.5 && c.z < -5.42 && c.z > -5.8 : (c.y > -0.222 && c.z < -5.55 && Math.abs(c.x) < 0.36) || (Math.abs(c.x) < 0.125 && c.y > -0.43 && c.y <= -0.2 && c.z < -5.42))));
    // the FG combiner is narrower than our symbology: widen it about its centre line
    const hud = this.model.getObjectByName('hud');
    if (hud) { const b = new THREE.Box3().setFromObject(hud), c = b.getCenter(new THREE.Vector3()); hud.scale.set(1.5, 1.12, 1); hud.position.x += c.x * -0.5; hud.position.y += b.min.y * -0.12; this.hudBox = new THREE.Box3().setFromObject(hud.updateMatrixWorld(true) || hud); }
    const T = (this.fg = {});
    for (const n of ['hook', 'pbrake', 'marm', 'bayL', 'bayR', 'ldg', 'taxi', 'nav', 'beacon', 'pnl', 'batt', 'jfsL', 'jfsR', 'apu', 'cutL', 'cutR', 'jett', 'eject', 'pedL', 'pedR']) T[n] = this._pivot(n);
    T.stick = this._pivot('stick', [0.265, -0.24, -5.32]);
    T.thr = [this._pivot('throtL', [-0.28, -0.27, -5.41]), this._pivot('throtR', [-0.28, -0.27, -5.41])];
    T.gear = this._pivot('gear', [-0.28, -0.26, -5.64]);
    root.add(this.model);

    // ---- live displays on the FG faces
    const glass = (this._dispGlass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.07, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glass.envMapIntensity = 0.25; glass.userData.noWorld = true;
    const back = new THREE.MeshBasicMaterial({ color: 0x020303 });
    const panel = (this.panel = buildPanel(root, (name, parent, x, y, aw, ah) => {
      const g = new THREE.Group(); g.position.set(x, y, 0); parent.add(g);
      const pw = pitPx(PX[name][0]), ph = pitPx(PX[name][1]), cv = document.createElement('canvas'); cv.width = pw; cv.height = ph;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, pw, ph);
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; tx.minFilter = THREE.LinearMipmapLinearFilter;
      const bk = new THREE.Mesh(new THREE.PlaneGeometry(aw + 0.006, ah + 0.006), back); bk.position.z = -0.0065;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(aw * 0.985, ah * 0.985), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false })); scr.position.z = -0.005;
      const cover = new THREE.Mesh(new THREE.PlaneGeometry(aw, ah), glass); cover.position.z = -0.0035; cover.renderOrder = 3;
      g.add(bk, scr, cover);
      this.screens[name] = { cv, ctx, tex: tx, w: pw, h: ph, mesh: scr, aw, ah };
      this.clickables.push({ obj: scr, label: name.startsWith('ufd') ? '' : 'MFD — OSB: sayfa değiştir', screen: name });
      if (name.startsWith('ufd')) return;
      const z = new THREE.Mesh(new THREE.PlaneGeometry(aw + 0.046, ah + 0.048), this._hitMat ||= new THREE.MeshBasicMaterial()); // the keys around the display: next page
      z.position.z = -0.008; z.visible = false; g.add(z);
      this.clickables.push({ obj: z, label: 'MFD tuşu: sonraki sayfa', act: () => { const l = this.PAGES?.[name] || [], p = this.state.pages; if (l.length > 1) { p[name] = l[(l.indexOf(p[name]) + 1) % l.length]; this.redraw = name; } } });
    }, this.model));
    // ---- warning lights, gear lamps on the FG gear plate
    this.masters = panel.masters;
    for (const { b, kind } of this.masters) this.clickables.push({ obj: b.mesh, label: kind === 'warn' ? 'MASTER WARNING (tıkla: sustur)' : 'MASTER CAUTION (tıkla: sustur)', act: () => { this.ack = new Set(this.lastWarn || []); } });
    this.gearLamps = [[-0.29, -0.219, -5.658], [-0.302, -0.228, -5.647], [-0.278, -0.228, -5.647]].map((p) => {
      const lm = new THREE.MeshStandardMaterial({ color: 0x0a1a0c, emissive: 0x30ff50, emissiveIntensity: 0, roughness: 0.25 });
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.007, 0.008), lm); l.position.set(...p); l.rotation.x = 0.9; root.add(l);
      return lm;
    });
    this.gearLight = { emissiveIntensity: 0 };

    // ---- controls
    const Z = (n, label, o) => this._zone(label, n.userData.box || new THREE.Box3().setFromObject(n), o), C = () => this.ctl;
    Z(T.gear, 'İniş takımı kolu (G)', { act: () => C().gear?.() });
    Z(T.hook, 'Kanca (K)', { act: () => C().hook?.() });
    Z(T.pbrake, 'Park freni (V)', { act: () => C().parking?.() });
    Z(T.marm, 'MASTER ARM', { act: () => { this.state.masterArm = !this.state.masterArm; C().masterArm?.(this.state.masterArm); } });
    for (const n of [T.bayL, T.bayR]) Z(n, 'Silah yuvaları (M)', { act: () => C().bay?.() });
    for (const n of [T.nav, T.beacon]) Z(n, 'Dış ışıklar (L)', { act: () => C().lights?.() });
    for (const n of [T.ldg, T.taxi]) Z(n, 'İniş farı (Shift+L)', { act: () => C().landLight?.() });
    Z(T.pnl, 'Panel ışıkları (tıkla: parlaklık)', { act: () => this._cyclePanelLights() });
    Z(T.batt, 'BATT (akü): aç / kapa', { act: () => C().battery?.() });
    Z(T.apu, 'JFS / APU: çalıştır / kapat', { act: () => C().apu?.() });
    [[T.jfsL, 0], [T.jfsR, 1], [T.cutL, 0], [T.cutR, 1]].forEach(([n, i]) => Z(n, `${i ? 'R' : 'L'} ENG: marş / kapat (otomatik: Ctrl+E)`, { act: () => C().engineSw?.(i) }));
    Z(T.jett, 'Kanopi (O)', { act: () => C().canopy?.() });
    for (const t of T.thr) Z(t, 'Gaz kolları — sürükle (R / F)', { drag: 'throttle' });
    // what the shared update() moves on the procedural office
    this.throttles = []; this.pedals = null;
    this.stick = this._dummy(); this.gearLever = this._dummy(); this.hookHandle = this._dummy(); this.parkHandle = this._dummy();
    this.baySwitch = { set: (v) => { this._bay = v; }, update() {} };
  }
  _glareshield() { // combiner: a faint filter in the FG HUD frame
    const comb = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.96, 0.92), transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide });
    const cg = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.26), comb); cg.position.set(-0.004, 0.25, -5.833); cg.renderOrder = 7; this.root.add(cg);
    this.hudGlass = cg;
  }
  _consoles() {}
  _seatAndFloor() {}
  _stickThrottle() { this.canopyFrame = canopyFrame(); this.group.add(this.canopyFrame); }

  update(dt, s) {
    super.update(dt, s);
    const T = this.fg, fm = this.fm, cs = s.ctlState || {}, k = 1 - Math.exp(-dt * 14);
    T.stick.rotation.set(-fm.controls.pitch * 0.2, 0, -fm.controls.roll * 0.2);
    const d = s.cockpit;
    if (d) { const n = (v, w = 0) => (Number.isFinite(v) ? String(Math.round(v)).padStart(w, '0') : '---');
      this.panel.icp(s.power === false ? [['', ''], ['', ''], ['', ''], ['', ''], ['', '']] : [['COM1', '305.000'], ['COM2', '127.500'], ['HDG', n(d.r?.heading, 3)], ['ALT', n(Math.round((d.r?.altitude ?? d.r?.alt ?? NaN) / 10) * 10)], ['SPD', n(d.cas)]]);
      this.panel.icpMat.color.setScalar(s.night ? 0.3 + 0.5 * this.state.panelLights : 0.85); }
    const yaw = fm.controls.yaw || 0; T.pedL.rotation.x = yaw * 0.12; T.pedR.rotation.x = -yaw * 0.12;
    const thr = s.throttle ?? fm.controls.throttle;
    for (const t of T.thr) t.rotation.x = -(-27 + 62 * thr) * DEG;
    const to = (g, a) => { g.rotation.x += (a - g.rotation.x) * k; }, on = (g, v, a = 0.35) => to(g, v ? -a : a), es = cs.engStates || [];
    to(T.gear, (cs.gearHandle ?? 1) ? 0.25 : -0.35);
    on(T.hook, !cs.hookHandle); on(T.pbrake, cs.parking); on(T.marm, this.state.masterArm); on(T.bayL, cs.bay); on(T.bayR, cs.bay);
    on(T.nav, cs.lights); on(T.beacon, cs.lights); on(T.ldg, cs.landLight); on(T.taxi, cs.landLight); on(T.pnl, this.state.panelLights > 0.1); on(T.batt, cs.battery);
    on(T.apu, (cs.apu ?? (cs.jfs ? 'on' : 'off')) !== 'off');
    [[T.jfsL, 0], [T.jfsR, 1], [T.cutL, 0], [T.cutR, 1]].forEach(([g, i]) => on(g, es[i] ? es[i] !== 'off' : cs.engRunning));
  }
}
