// Cirrus Vision SF50 cabin (assets/models/sf50_pit.glb, tools/gltf/pack_sf50pit.mjs): dash, pedestal, levers, switches and seats of
// the FlightGear Cirrus SR22T by Benedikt Wolf (D-ECHO) and contributors (GPL-2.0) with the labels of a jet, our own lining, two
// wide displays, three touch controllers and gear handle; live screens (sf50Displays.js), baked daylight (cabinLight.js).
// Pointer / guide / highlight contract: C172FGCockpit; the touch controllers are picked by screen position.
// pit frame: X right, Y up, Z aft; station frame of the exterior = pit + (0, DY, DS). The cabin stays visible from outside.
import * as THREE from 'three';
import { C172FGCockpit } from '../c172/c172FGCockpit.js';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { CabinLight } from '../cabinLight.js';
import { SR22_SURFACES } from '../sr22/sr22Cockpit.js';
import { SR22Displays } from '../sr22/sr22Displays.js';
import { SF50Displays } from './sf50Displays.js';
import { SF50Props } from './sf50Props.js';

const URL_PIT = new URL('../../../assets/models/sf50_pit.glb', import.meta.url).href;
export const SF50_LICENSE = 'Cirrus Vision SF50: own exterior model and cabin lining; dash, pedestal, controls and seats (GPL-2.0) from the FlightGear Cirrus SR22T by Benedikt Wolf (D-ECHO) and contributors, side yokes from the FlightGear Cirrus SR22 by Emmanuel Baranger';
const DEG = Math.PI / 180, DY = 1.43, DS = 3.86; // = tools/gltf/pack_sf50pit.mjs
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1);

const SURFACES = [
  [/^headliner/, 'headliner'], [/^carpet/, 'carpet'], [/^dashTop/, 'crinkle', { rough: 0.85 }], [/^(sidewall|pad)/, 'leather', { rough: 0.55, bump: 0.7 }], [/^trim/, 'plastic', { rough: 0.7 }],
  [/^gloss/, 'plastic', { rough: 0.18, bump: 0.05 }], [/^(bezel|key|knob)/, 'plastic', { rough: 0.45 }], [/^metalK/, 'metal'], [/^screen/, null], ...SR22_SURFACES,
];
class Screens extends SF50Displays { // the standby instrument is the two-screen unit of the SR22T
  constructor(o) {
    super(o); this.stby.tex.dispose();
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 194; const tex = new THREE.CanvasTexture(cv);
    Object.assign(tex, { colorSpace: THREE.SRGBColorSpace, flipY: false, anisotropy: o.aniso || 8, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.stby = { cv, g: cv.getContext('2d'), tex, W: 512, H: 194, last: -9, buttons: [] };
  }
  drawSTBY(r) { SR22Displays.prototype.drawSTBY.call(this, r); }
}

export class SF50Cockpit extends C172FGCockpit {
  constructor(o) { super(o); this.viewPitch = this.ac.viewPitch; this.lamp = 0; this.capsArm = 0; }

  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const root = (this.root = new THREE.Group()), pitG = (this.model = new THREE.Group());
    root.name = 'sf50-cockpit'; root.position.copy(this.ac.off).add(new THREE.Vector3(0, DY, DS)); root.add(pitG); this.ac.root.add(root); root.updateMatrixWorld(true);
    Object.assign(this.anim, { bat: 0, gen1: 0, gen2: 0, fuel: 0, avi: 0, ice: 0, nav: 0, strobe: 0, land: 0, taxi: 0, beacon: 0, horn: 0, gear: 0, ign: 0, eng: 0, thr: 0, flap: 0 });
    this.props = new SF50Props({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim });
    let scr = null; // the glass of the screens and the gear lights get their own materials: out of the batches
    this.pit = new SR71FGPit({ parent: pitG, get: this.props.get, world: this.world, url: URL_PIT, offset: [0, 0, 0], name: 'sf50-cabin', knob: true, castShadow: true, envIntensity: 0.5, dialMat: (m) => /^atlas0/i.test(m.name || ''), dialGlow: [0.5, 0.48, 0.42], prep: (m) => { scr = m.getObjectByName('jet-screens'); scr?.removeFromParent(); } });
    await this.pit.load();
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    const cab = (this.cab = CabinLight.of(this.root, { gain: 2.2, floor: 0.02 })); cab?.dress(this.root, SURFACES); this._look();
    // screens
    this.disp = new Screens({ sys: this.sys, fm: this.fm, world: this.world, aniso: this.aniso });
    const D = this.disp, mesh = (n) => { const o = scr?.getObjectByName(n); return o?.isMesh ? o : o?.children.find((c) => c.isMesh); };
    const glass = (tex) => { const m = new THREE.MeshStandardMaterial({ name: 'screen', color: 0x050607, roughness: 0.16, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1, envMapIntensity: 0.22 }); m.userData.noWorld = true; return m; };
    pitG.add(scr); this.scr = [];
    for (const [n, s] of [['scrPFD', D.pfd], ['scrMFD', D.mfd], ['scrGTC1', D.gtc[0]], ['scrGTC2', D.gtc[1]], ['scrGTC3', D.gtc[2]]]) { const o = mesh(n); if (!o) { console.warn('SF50 cockpit: no screen', n); continue; } o.material = glass(s.tex); o.castShadow = false; this.scr.push(o.material); }
    this.touch = [1, 2, 3].map((i) => mesh('scrGTC' + i)); this.touch.forEach((o, i) => { if (o) o.userData.gtc = i; });
    this.leds = [0, 1, 2].map((i) => { const o = mesh('gearLt' + i); if (!o) return null; o.castShadow = false; return (o.material = new THREE.MeshStandardMaterial({ color: 0x04180a, roughness: 0.3, emissive: 0x10ff40, emissiveIntensity: 0, envMapIntensity: 0.2 })); });
    const sb = new THREE.Group(); sb.position.set(0.36, -0.035, -1.884); sb.rotation.set(-3 * DEG, -8 * DEG, 0, 'YXZ'); pitG.add(sb);
    for (const q of [-1, 1]) {
      const g = new THREE.PlaneGeometry(0.0495, 0.0375), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5 + (q > 0 ? 0.5 : 0), 1 - uv.getY(i));
      const o = new THREE.Mesh(g, glass(D.stby.tex)); o.position.set(q * 0.032, 0, 0.0016); sb.add(o); this.scr.push(o.material);
    }
    const before = new Set(pitG.children); this._own(pitG); cab?.adopt(this.pit.model, pitG.children.filter((o) => !before.has(o)));
    this.mats = []; const seen = new Set(); root.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && !seen.has(m) && !cab?.mats.has(m)) { seen.add(m); this.mats.push(m); } });
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 3.2, 1.2); this.cabinLight.position.set(0, 0.6, -0.9);
    this.cabinLight2 = new THREE.PointLight(0xfff4e6, 0, 3.4, 1.2); this.cabinLight2.position.set(0, 0.52, 0.25);
    this.panelLight = new THREE.SpotLight(0xffe2bd, 0, 1.4, 1.1, 0.7, 1); this.panelLight.position.set(-0.1, 0.5, -1.4); this.panelLight.target.position.set(-0.1, 0.02, -1.95);
    pitG.add(this.cabinLight, this.cabinLight2, this.panelLight, this.panelLight.target); pitG.updateMatrixWorld(true);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), hl = (c) => { const l = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: c, transparent: true, depthTest: false })); l.renderOrder = 30; l.visible = false; pitG.add(l); return l; };
    this.highlight = hl(0x7fd8ff); this.guideBox = hl(0xffd23f);
    progress(1, 'Kokpit hazır');
    return this;
  }

  _look() {
    const seen = new Set();
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return; if (o.isBatchedMesh && !o.material.transparent) o.castShadow = true;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue; seen.add(m);
        for (const t of [m.map, m.emissiveMap]) if (t && t.anisotropy !== this.aniso) { t.anisotropy = this.aniso; t.needsUpdate = true; }
        if (m.blending === THREE.AdditiveBlending) { m.roughness = 0.03; m.envMapIntensity = 0.3; }
        if (m.name === 'lamp') { this.lampMat = m; m.emissive = new THREE.Color(1, 0.9, 0.75); m.emissiveIntensity = 0; }
        m.needsUpdate = true;
      }
    });
  }

  // CAPS handle in the headliner between the front seats, parking brake knob right of the pedestal
  _own(G) {
    const mat = (o) => { const m = new THREE.MeshStandardMaterial({ roughness: 0.5, envMapIntensity: 0.45, ...o }); this.world?.setupMaterial?.(m); return m; };
    const black = mat({ color: 0x1b1c1e, roughness: 0.65 }), red = mat({ color: 0xa81410, roughness: 0.42 }), add = (p, g, m, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    const text = (rows, w, h, px, bg, fg) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `600 ${px}px "Roboto Condensed",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; rows.forEach((t, i) => g.fillText(t, w / 2, (h * (i + 0.5)) / rows.length + 2)); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.aniso; return t; };
    G.updateMatrixWorld(true);
    const z = -1.12, ray = new THREE.Raycaster(new THREE.Vector3(0, 0.3, z).applyMatrix4(G.matrixWorld), new THREE.Vector3(0, 1, 0).transformDirection(G.matrixWorld), 0, 1), solid = []; G.traverse((o) => { if (o.isMesh && !o.isBatchedMesh && !o.material.transparent) solid.push(o); });
    const hit = ray.intersectObjects(solid, false)[0]; this.capsY = hit ? 0.3 + hit.distance : 0.74; this.capsZ = z;
    const caps = (this.capsG = new THREE.Group()); caps.position.set(0, this.capsY, z); G.add(caps);
    add(caps, new THREE.BoxGeometry(0.115, 0.018, 0.13), black, 0, -0.008, 0);
    add(caps, new THREE.PlaneGeometry(0.1, 0.035), mat({ map: text(['CAPS', 'ÇEK / PULL'], 256, 90, 40, '#a81410', '#ffffff'), roughness: 0.5 }), 0, -0.0176, -0.041, Math.PI / 2, 0).castShadow = false;
    const h = (this.capsHandle = new THREE.Group()); caps.add(h);
    add(h, new THREE.CapsuleGeometry(0.0105, 0.068, 6, 14), red, 0, -0.043, 0.016, 0, Math.PI / 2); add(h, new THREE.CylinderGeometry(0.007, 0.009, 0.034, 14), red, 0, -0.026, 0.016);
    const pb = (this.pbKnob = new THREE.Group()), P = [0.142, -0.07, -1.873]; pb.position.set(...P); this.pbZ = P[2]; G.add(pb);
    add(G, new THREE.BoxGeometry(0.05, 0.044, 0.01), black, P[0], P[1] + 0.006, P[2] - 0.013); add(pb, new THREE.CylinderGeometry(0.0045, 0.0045, 0.03, 12), black, 0, 0, -0.008, Math.PI / 2); add(pb, new THREE.CapsuleGeometry(0.006, 0.02, 4, 12), black, 0, 0, 0.01, 0, Math.PI / 2);
    add(G, new THREE.PlaneGeometry(0.044, 0.011), mat({ map: text(['PARK BRAKE'], 256, 64, 44, '#1b1c1e', '#e8e8e8'), roughness: 0.6 }), P[0], P[1] + 0.019, P[2] - 0.0076).castShadow = false;
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, st = () => sys.state, on = (v) => (v ? 'ON' : 'OFF'), D = this.disp, IN = 'interior', d3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');
    const at = (inst, obj, spec, pad = 0.003, min = 0.01) => { const b = this._box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`), pad, min); if (!b) { console.warn('SF50 cockpit: no object', inst, obj); return null; } return this.addControl({ cursor: 'pointer', ...b, ...spec }); };
    const knob = (inst, obj, guide, label, step, pad, min) => at(inst, obj, { guide, cursor: 'ew-resize', label, click: (l, e) => step(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey) }, pad, min);
    // ---- rocker switches
    const val = (p) => !!p.split('.').reduce((a, k) => a?.[k], st());
    for (const [o, p, g, n] of [['battery2', 'electrical.battery', 'Battery', 'BATARYA'], ['battery1', 'electrical.gen1', 'Gen 1', 'GEN 1'], ['alt1', 'electrical.gen2', 'Gen 2', 'GEN 2'], ['alt2', 'engine1.fuel', 'Fuel valve', 'YAKIT VANASI'], ['avionics', 'electrical.avionics', 'Avionics', 'AVIONICS'],
      ['pitotheat_switch', 'pitotHeat', 'Pitot heat', 'PROBE HEAT'], ['nav_switch', 'lights.nav', 'Nav lights', 'NAV'], ['strobe_switch', 'lights.strobe', 'Strobe', 'STROBE'], ['land_switch', 'lights.landing', 'Landing lights', 'LANDING'], ['ice_switch', 'lights.taxi', 'Taxi light', 'TAXI'], ['iceprotect', 'lights.beacon', 'Beacon', 'BEACON']])
      at(IN, o, { guide: g, label: () => `${n} ${on(val(p))}`, click: () => sys.toggle(p) });
    at(IN, 'iceprotect_lvl', { guide: 'Horn mute', label: () => 'İniş takımı kornası sustur', click: () => { this.hornT = 0.5; sys.press('gear.hornMute'); } });
    at(IN, 'fuel_pump', { guide: 'Ignition', label: () => `ATEŞLEME (sürekli) ${on(val('engine1.ign'))}`, click: () => sys.toggle('engine1.ign') }, 0.004, 0.018);
    const dim = (s) => sys.set('lights.panel', clamp((st().lights.panel || 0) + s, 0, 1));
    this.addControl({ pos: [-0.195, 0.05, -1.93], size: [0.02, 0.02, 0.018], guide: 'Panel lights', cursor: 'ew-resize', label: () => `Panel ışığı %${Math.round((st().lights.panel || 0) * 100)}`, click: (l) => dim((st().lights.panel || 0) >= 0.99 ? -1 : l.x > 0 ? 0.25 : -0.25), wheel: (s) => dim(s * 0.1) });
    this.addControl({ pos: [-0.195, 0.06, -1.954], size: [0.02, 0.02, 0.02], guide: 'Cabin lights', cursor: 'pointer', label: () => `Kabin ışığı ${on(this.lamp)}`, click: () => { this.lamp = this.lamp ? 0 : 1; } });
    // ---- pedestal: ENGINE knob (left half = STOP / RUN, right half = START), thrust lever, flaps
    const k = this._box(/^interior$/, /^fuel_selector$/, 0.004, 0.03), run = () => !!st().engine1.fuel;
    if (k) {
      const w = k.size[0] / 2;
      this.addControl({ pos: [k.pos[0] - w / 2, k.pos[1], k.pos[2]], size: [w, k.size[1], k.size[2]], cursor: 'pointer', guide: 'Fuel cutoff 1', label: () => `ENGINE ${run() ? 'RUN' : 'STOP'} (tıkla: yakıt ${run() ? 'kes' : 'aç'})`, click: () => sys.toggle('engine1.fuel') });
      this.addControl({ pos: [k.pos[0] + w / 2, k.pos[1], k.pos[2]], size: [w, k.size[1], k.size[2]], cursor: 'pointer', guide: 'Engine 1 start', label: () => `ENGINE START ${sys.main.starter ? '(marş dönüyor)' : sys.main.running ? '(motor çalışıyor)' : '(tıkla)'}`, click: () => { sys.press('engine1.start'); this.startT = 1.2; } });
    }
    const thr = () => fm.controls.throttle || 0, setT = (v) => { fm.controls.throttle = clamp(v, 0, 1); sys.set('engine.throttle', clamp(v, 0, 1)); };
    { const m = this.addControl({ pos: [0.015, -0.135, -1.5], size: [0.095, 0.045, 0.05], cursor: 'ns-resize', guide: 'Thrust levers', label: () => `Gaz kolu %${Math.round(thr() * 100)} (sürükle / teker)`, drag: (dy) => setT(thr() - dy / 220), wheel: (s) => setT(thr() + s * 0.05), click: (l) => setT(thr() + (l.y > 0 ? 0.05 : -0.05)) }); this.lever = { m, pz: -1.5572, py: -0.2678, L: m.position.y + 0.2678, z0: m.position.z + 1.5572, f: 46 }; }
    const F = fm.spec.flapNotches, fi = () => F.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(F[b] - fm.controls.flaps) ? i : b), 0);
    at(IN, 'flaps_lever', { guide: 'Flaps', cursor: 'ns-resize', label: () => `Flap %${Math.round(F[fi()] * 100)} (gerçek %${Math.round((fm.flap || 0) * 100)}; tıkla / teker)`, click: () => { this._fd = fi() === 2 ? -1 : fi() === 0 ? 1 : this._fd || 1; fm.controls.flaps = F[clamp(fi() + this._fd, 0, 2)]; }, wheel: (s) => { fm.controls.flaps = F[clamp(fi() - s, 0, 2)]; } }, 0.008, 0.03);
    // ---- right of the pedestal: gear handle, parking brake; overhead: CAPS
    at('jet', 'gearLever', { guide: 'Gear lever', cursor: 'ns-resize', label: () => `İniş takımı kolu ${st().gear.handle === 'UP' ? 'YUKARI' : 'AŞAĞI'}`, click: () => sys.toggle('gear.handle'), wheel: (s) => sys.set('gear.handle', s > 0 ? 'UP' : 'DOWN') }, 0.016, 0.03);
    { const q = this.pbKnob.position; this.addControl({ pos: [q.x, q.y + 0.002, q.z], size: [0.05, 0.036, 0.05], cursor: 'pointer', guide: 'Parking brake', label: () => `Park freni ${fm.controls.parkingBrake ? 'ÇEKİLİ' : 'bırakıldı'}`, click: () => { fm.controls.parkingBrake = !fm.controls.parkingBrake; } }); }
    this.addControl({ pos: [0, this.capsY - 0.04, this.capsZ + 0.015], size: [0.12, 0.05, 0.06], cursor: 'pointer', guide: 'CAPS', label: () => (st().caps ? 'CAPS paraşütü AÇILDI' : this.capsArm > 0 ? 'CAPS: paraşütü açmak için TEKRAR tıkla' : 'CAPS paraşüt kolu (iki kez tıkla)'), click: () => { if (st().caps) return; if (this.capsArm > 0) { st().caps = true; sys.capsT = 0; } else this.capsArm = 4; } });
    // ---- side yoke: trim switch (upper / lower half), autopilot disconnect
    const y = this.pit.boxes.find((q) => q.inst === 'yoke' && q.b.min.x < 0), trim = (d) => (fm.controls.trim = clamp((fm.controls.trim || 0) + d, -1, 1)), pc = () => `%${Math.round((fm.controls.trim || 0) * 100)}`;
    if (y) {
      const c = y.b.getCenter(new THREE.Vector3()), Y = y.b.max.y - 0.012, Z = y.b.max.z - 0.03, T = { cursor: 'ns-resize', wheel: (s) => trim(s * 0.02), drag: (dy) => trim(dy / 300) };
      this.addControl({ pos: [c.x, Y + 0.009, Z], size: [0.036, 0.018, 0.05], guide: 'Elevator trim', label: () => `Trim burun yukarı (${pc()})`, click: () => trim(0.04), ...T });
      this.addControl({ pos: [c.x, Y - 0.009, Z], size: [0.036, 0.018, 0.05], guide: 'Trim down', label: () => `Trim burun aşağı (${pc()})`, click: () => trim(-0.04), ...T });
      this.addControl({ pos: [c.x + 0.032, Y - 0.004, Z], size: [0.026, 0.026, 0.05], cursor: 'pointer', guide: 'AP disconnect', label: () => 'Otopilot kapat (AP DISC)', click: () => sys.press('ap.DISC') });
    }
    // ---- autopilot controller
    for (const [o, b, n] of [['APbtn', 'AP', 'Otopilot'], ['HDGbtn', 'HDG', 'Baş modu'], ['NAVbtn', 'NAV', 'NAV modu'], ['APRbtn', 'APR', 'Yaklaşma modu'], ['ALTbtn', 'ALT', 'İrtifa tutma']]) at(IN, o, { guide: 'AP ' + b, label: () => `${n} (${b})${b === 'AP' ? ` ${on(sys.ap.on)}` : ''}`, click: () => sys.press('ap.' + b) }, 0.002, 0.009);
    at(IN, 'VSbtn', { guide: 'AP VS btn', label: () => 'Dikey hız modu (VS)', click: () => { if (sys.ap.on && sys.ap.vertical === 'ALT') sys.press('ap.ALT'); } }, 0.002, 0.009);
    at(IN, 'LVLbtn', { guide: 'AP LVL', label: () => 'LVL: kanatları düzle, irtifayı tut', click: () => { if (!sys.ap.on) sys.press('ap.AP'); if (sys.ap.lateral !== 'ROL') { if (sys.ap.lateral === 'HDG') sys.press('ap.HDG'); else sys.ap.lateral = 'ROL'; } if (sys.ap.vertical !== 'ALT') sys.press('ap.ALT'); } }, 0.002, 0.009);
    knob(IN, 'HDG', 'Heading bug', () => `HDG bug ${d3(st().ap.hdgBug)}° (Shift: 10°)`, (s, q) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (q ? 10 : 1))), 0.003, 0.014);
    at(IN, 'VScylinder', { guide: 'AP VS', cursor: 'ns-resize', label: () => `Dikey hız ${st().ap.vsTarget} fpm (teker)`, click: (l) => sys.press(l.y > 0 ? 'ap.UP' : 'ap.DN'), wheel: (s) => sys.press(s > 0 ? 'ap.UP' : 'ap.DN') }, 0.004, 0.012);
    // ---- knobs of the touch controllers and of the standby display
    const baro = (s, q) => sys.set('altimeter.baro', Math.round(clamp(st().altimeter.baro + s * (q ? 0.1 : 0.01), 28.1, 31) * 100) / 100), bl = () => `${st().altimeter.baro.toFixed(2)} inHg · ${Math.round(st().altimeter.baro * 33.8639)} hPa`;
    knob('jet', 'gtcKnob1', 'Altimeter setting', () => `Altimetre ayarı ${bl()}`, baro, 0.006, 0.018);
    knob('jet', 'gtcKnob2', 'Map range', () => `Harita menzili ${[2.5, 5, 10, 20, 40, 80, 160][D.range]} NM`, (s) => { D.range = clamp(D.range + s, 0, 6); }, 0.006, 0.018);
    knob('jet', 'gtcKnob3', 'NAV1 OBS', () => `NAV1 OBS ${d3(st().nav1.obs)}° (Shift: 10°)`, (s, q) => sys.set('nav1.obs', wrap360(st().nav1.obs + s * (q ? 10 : 1))), 0.006, 0.018);
    knob('MD302', 'knob', 'Standby baro', () => `Yedek altimetre ayarı ${bl()}`, baro, 0.004, 0.014);
  }

  // nearest of: control zones, touch-controller buttons (by position on the glass)
  _pick(ray) {
    const h = super._pick(ray), t = ray.intersectObjects(this.touch.filter(Boolean), false)[0];
    if (!t?.uv || (h && ray.ray.origin.distanceTo(h.mesh.getWorldPosition(new THREE.Vector3())) < t.distance - 0.05)) return h;
    const i = t.object.userData.gtc, b = this.disp.button(i, t.uv.x, t.uv.y); if (!b) return h;
    const p = (this._tp ||= new THREE.Object3D()), a = t.object.geometry.attributes.position, V = (n) => this.model.worldToLocal(t.object.localToWorld(new THREE.Vector3().fromBufferAttribute(a, n))), A = V(0), U = V(1).sub(A), W = V(3).sub(A);
    p.position.copy(A).addScaledVector(U, b.x + b.w / 2).addScaledVector(W, 1 - b.y - b.h / 2); p.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), U.clone().cross(W).normalize()); p.scale.set(U.length() * b.w, W.length() * b.h, 0.002);
    return { mesh: p, ctl: { cursor: 'pointer', label: b.name, click: () => { b.act(); this.disp.touch(i); } }, local: new THREE.Vector3() };
  }

  // the sky probe lights every surface as if the cabin were open: bind it per material, at the share a cabin receives
  _bindEnv() {
    const sc = this.ac.scene, e = sc?.environment, k = sc?.environmentIntensity ?? 1; if (!e || (e === this._env && k === this._envK)) return;
    const first = !this._env; this._env = e; this._envK = k;
    for (const m of this.mats) { m.userData.env0 ??= m.envMapIntensity; m.envMap = e; m.envMapIntensity = m.userData.env0 * k; if (first) m.needsUpdate = true; }
  }

  update(dt, r, inside) {
    this._r = r; this.inside = inside; if (!this.root) return;
    if (this.capsArm > 0) this.capsArm -= dt || 0;
    this._bindEnv();
    const cam = this.world?.camera; this.root.visible = inside || !cam || cam.position.distanceToSquared(this.ac.root.position) < 3600; // small cabin: not drawn from far outside
    if (!this.root.visible) return;
    if (!inside) { this._acc = (this._acc || 0) + (dt || 0); if ((this._n = (this._n || 0) + 1) % 4 && dt) return; dt = this._acc; this._acc = 0; }
    const st = this.sys.state, c = this.fm.controls, A = this.anim, D = dt || 0, E = (k, v, q = 12) => { A[k] = ease(A[k] ?? v, v, D, q); };
    if (this.startT > 0) this.startT -= D; if (this.hornT > 0) this.hornT -= D;
    E('pitch', c.pitch || 0); E('roll', c.roll || 0); E('yaw', c.yaw || 0);
    E('bat', +!!st.electrical.battery, 16); E('gen1', +!!st.electrical.gen1, 16); E('gen2', +!!st.electrical.gen2, 16); E('fuel', +!!st.engine1.fuel, 16); E('avi', +!!st.electrical.avionics, 16); E('ice', +!!st.pitotHeat, 16);
    for (const [k, l] of [['nav', 'nav'], ['strobe', 'strobe'], ['land', 'landing'], ['taxi', 'taxi'], ['beacon', 'beacon']]) E(k, +!!st.lights[l], 16);
    E('horn', this.hornT > 0 ? 1 : 0, 18); E('ign', +!!st.engine1.ign, 14); E('eng', this.startT > 0 ? 2 : st.engine1.fuel ? 1 : 0, 9); E('thr', c.throttle || 0, 14); E('flap', c.flaps || 0, 9); E('gear', st.gear.handle === 'UP' ? 1 : 0, 8);
    this.props.update(r, D);
    if (inside) { const l = this.lever, a = A.thr * l.f * DEG; l.m.position.y = l.py + l.L * Math.cos(-a) - l.z0 * Math.sin(-a); l.m.position.z = l.pz + l.L * Math.sin(-a) + l.z0 * Math.cos(-a); l.m.updateMatrixWorld(); }
    A.caps = ease(A.caps ?? 0, st.caps ? 1 : this.capsArm > 0 ? 0.2 : 0, D, 6); this.capsHandle.position.y = -A.caps * 0.11;
    A.pb = ease(A.pb ?? 0, c.parkingBrake ? 1 : 0, D, 8); this.pbKnob.position.z = this.pbZ + A.pb * 0.022;
    const pow = !!(r?.powered ?? st.electrical.battery), night = clamp(this.world?.sky?.night ?? (this.world?.isNight ? 1 : 0), 0, 1), dim = pow ? st.lights.panel || 0 : 0, lamp = this.lamp && pow ? 1 : 0;
    for (const m of this.scr) m.emissiveIntensity = pow ? 1.05 - 0.6 * night : 0;
    const g = r?.gear?.green || []; this.leds.forEach((m, i) => { if (m) m.emissiveIntensity = pow && g[i] ? 1.6 - 0.8 * night : 0; });
    this.cab?.update(this.ac.root, this.world); const day = this.cab ? 0 : 0.07 * (1 - night);
    this.cabinLight.intensity = day + (0.008 + dim * 0.02) * night + lamp * 0.22; this.cabinLight2.intensity = day + 0.006 * night + lamp * 0.22; this.panelLight.intensity = dim * night * 0.5;
    if (this.lampMat) this.lampMat.emissiveIntensity = lamp * 2;
    this.pit.update(D, dim * (0.05 + 0.6 * night));
    if (inside && r) this.disp.update(D, r); else if (r && (this._m = (this._m || 0) + 1) % 3 === 0) this.disp.update(D * 3, r);
  }

  setVisible() {} // (always there: seen through the windows from outside)
}
