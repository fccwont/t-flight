// Cirrus SR22 cabin: the FlightGear Cirrus SR22T cockpit of Benedikt Wolf (D-ECHO) and contributors (assets/models/sr22_pit.glb,
// GPL-2.0, tools/gltf/pack_sr22.mjs) with live "Perspective" screens and standby display (sr22Displays.js), baked daylight and
// surfaces (cabinLight.js) and our own CAPS handle, parking-brake knob and trim zone. Pointer / guide / highlight contract:
// C172FGCockpit. pit frame: X right, Y up, Z aft (FG y, z, x); body = pit + (0, -CGZ, -CGX). The cabin stays visible from outside.
import * as THREE from 'three';
import { C172FGCockpit } from '../c172/c172FGCockpit.js';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { CabinLight } from '../cabinLight.js';
import { SR22Props } from './sr22Props.js';
import { SR22Displays } from './sr22Displays.js';

const URL_PIT = new URL('../../../assets/models/sr22_pit.glb', import.meta.url).href;
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1);
const MAGS = ['OFF', 'R', 'L', 'BOTH', 'START'], SELPOS = { OFF: 0, LEFT: 1, RIGHT: 2 }, SELNAME = { OFF: 'OFF', LEFT: 'SOL', RIGHT: 'SAĞ' };

// surfaces: cabin_tf.png = lining, headliner, carpet and seats on one sheet (rectangles in picture coordinates)
export const SR22_SURFACES = [
  [/cabin_tf/, { base: 'leather', rects: [[0, 0.39, 0.45, 0.56, 'headliner'], [0, 0.22, 0.41, 0.385, 'carpet'], [0.57, 0, 0.74, 0.18, 'carpet'], [0.45, 0.39, 0.99, 0.7, 'leather', { rough: 0.5, bump: 0.9 }], [0, 0.56, 0.41, 0.84, 'leather', { rough: 0.5, bump: 0.9 }]] }, { rough: 0.68, bump: 0.45 }],
  [/^panel\b(?!_)/, 'crinkle', { rough: 0.72 }], [/panel_parts|yoke/, 'plastic', { rough: 0.5 }], [/^interior/, 'plastic', { rough: 0.42 }],
];

export class SR22Cockpit extends C172FGCockpit {
  constructor(o) { super(o); this.viewPitch = this.ac.viewPitch; this.capsArm = 0; this.off = new THREE.Vector3(0, -this.ac.CGZ, -this.ac.CGX); this.pad = null; }

  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const root = (this.root = new THREE.Group()), pitG = (this.model = new THREE.Group());
    root.name = 'sr22-cockpit'; root.position.copy(this.off); root.add(pitG); this.ac.root.add(root); root.updateMatrixWorld(true);
    Object.assign(this.anim, { bat: 0, alt: 0, avi: 0, ice: 0, nav: 0, strobe: 0, land: 0, pump: 0, sel: 0, thr: 0, mix: 0, flap: 0 });
    this.props = new SR22Props({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim });
    this.pit = new SR71FGPit({ parent: pitG, get: this.props.get, world: this.world, url: URL_PIT, offset: [0, 0, 0], name: 'sr22-cabin', knob: true, castShadow: true, envIntensity: 0.5, dialMat: (m) => /^atlas0/i.test(m.name || ''), dialGlow: [0.5, 0.48, 0.42] });
    await this.pit.load();
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this._look();
    // screens
    this.disp = new SR22Displays({ sys: this.sys, fm: this.fm, world: this.world, aniso: this.aniso });
    const quad = (w, h, tex, x, y, z, ry) => {
      const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      const m = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.16, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1, envMapIntensity: 0.22 }); m.userData.noWorld = true;
      const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.y = ry * DEG; o.name = 'screen'; pitG.add(o); return o;
    };
    this.scr = [quad(0.249, 0.188, this.disp.pfd.tex, -0.2995, 0.194, -1.9744, 0), quad(0.249, 0.188, this.disp.mfd.tex, 0.0305, 0.194, -1.9592, -6)].map((o) => o.material);
    // standby display (Mid-Continent MD302): two small screens, one picture
    const sb = [-1, 1].map((q) => { const o = quad(0.0495, 0.0375, this.disp.stby.tex, -0.316 + q * 0.032, -0.0289, -1.8834, 0), uv = o.geometry.attributes.uv; o.rotation.x = -3 * DEG; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + (q > 0 ? 0.5 : 0)); return o.material; });
    this.scr.push(...sb);
    const before = new Set(pitG.children); this._own(pitG); this.cab?.adopt(this.pit.model, pitG.children.filter((o) => !before.has(o)));
    this.mats = []; const seen = new Set(); root.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && !seen.has(m) && !this.cab?.mats.has(m)) { seen.add(m); this.mats.push(m); } });
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 3.2, 1.2); this.cabinLight.position.set(0, 0.48, -1.35);
    this.cabinLight2 = new THREE.PointLight(0xfff4e6, 0, 3.2, 1.2); this.cabinLight2.position.set(0, 0.45, -0.3);
    this.panelLight = new THREE.SpotLight(0xffe2bd, 0, 1.4, 1.1, 0.7, 1); this.panelLight.position.set(-0.1, 0.42, -1.45); this.panelLight.target.position.set(-0.12, 0.02, -1.95);
    pitG.add(this.cabinLight, this.cabinLight2, this.panelLight, this.panelLight.target);
    pitG.updateMatrixWorld(true);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), hl = (c) => { const l = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: c, transparent: true, depthTest: false })); l.renderOrder = 30; l.visible = false; pitG.add(l); return l; };
    this.highlight = hl(0x7fd8ff); this.guideBox = hl(0xffd23f);
    progress(1, 'Kokpit hazır');
    return this;
  }

  _look() {
    const seen = new Set(), cab = (this.cab = CabinLight.of(this.root, { gain: 2.2 })); cab?.dress(this.root, SR22_SURFACES);
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return;
      if (o.isBatchedMesh && !o.material.transparent) o.castShadow = true;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue; seen.add(m);
        for (const t of [m.map, m.emissiveMap]) if (t && t.anisotropy !== this.aniso) { t.anisotropy = this.aniso; t.needsUpdate = true; }
        if (m.blending === THREE.AdditiveBlending) { m.roughness = 0.03; m.envMapIntensity = 0.3; m.userData.glass = true; } else if (!cab) { m.roughness = 0.6; m.envMapIntensity = 0.45; }
        m.needsUpdate = true;
      }
    });
  }

  // parts the source has no object for
  _own(G) {
    const mat = (o) => { const m = new THREE.MeshStandardMaterial({ roughness: 0.5, envMapIntensity: 0.45, ...o }); this.world?.setupMaterial?.(m); return m; };
    const black = mat({ color: 0x1b1c1e, roughness: 0.65 }), red = mat({ color: 0xa81410, roughness: 0.42 }), add = (p, g, m, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    const text = (rows, w, h, px, bg, fg) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `600 ${px}px "Roboto Condensed",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; rows.forEach((t, i) => g.fillText(t, w / 2, (h * (i + 0.5)) / rows.length + 2)); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.aniso; return t; };
    // CAPS: red T-handle in its recess in the headliner between the front seats
    G.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 0.3, -1.02).applyMatrix4(G.matrixWorld), new THREE.Vector3(0, 1, 0), 0, 1); ray.firstHitOnly = false;
    const solid = []; G.traverse((o) => { if (o.isMesh && !o.isBatchedMesh && !o.material.transparent) solid.push(o); });
    const hit = ray.intersectObjects(solid, false)[0], yTop = hit ? 0.3 + hit.distance : 0.62; this.capsY = yTop;
    const caps = (this.capsG = new THREE.Group()); caps.position.set(0, yTop, -1.02); G.add(caps);
    add(caps, new THREE.BoxGeometry(0.115, 0.018, 0.13), black, 0, -0.008, 0);
    const lab = mat({ map: text(['CAPS', 'ÇEK / PULL'], 256, 90, 40, '#a81410', '#ffffff'), roughness: 0.5 }), pl = add(caps, new THREE.PlaneGeometry(0.1, 0.035), lab, 0, -0.0176, -0.041, Math.PI / 2, 0); pl.castShadow = false;
    const h = (this.capsHandle = new THREE.Group()); caps.add(h);
    add(h, new THREE.CapsuleGeometry(0.0105, 0.068, 6, 14), red, 0, -0.043, 0.016, 0, Math.PI / 2); add(h, new THREE.CylinderGeometry(0.007, 0.009, 0.034, 14), red, 0, -0.026, 0.016);
    // parking brake: small T knob on the lower edge of the dash, left of the pedestal
    const pb = (this.pbKnob = new THREE.Group()); pb.position.set(-0.2, -0.084, -1.873); this.pbZ = -1.873; G.add(pb);
    add(G, new THREE.BoxGeometry(0.05, 0.036, 0.008), black, -0.2, -0.079, -1.887); add(pb, new THREE.CylinderGeometry(0.0045, 0.0045, 0.03, 12), black, 0, 0, -0.008, Math.PI / 2); add(pb, new THREE.CapsuleGeometry(0.006, 0.02, 4, 12), black, 0, 0, 0.01, 0, Math.PI / 2);
    const pt = add(G, new THREE.PlaneGeometry(0.044, 0.011), mat({ map: text(['PARK BRAKE'], 256, 64, 44, '#1b1c1e', '#e8e8e8'), roughness: 0.6 }), -0.2, -0.068, -1.8826); pt.castShadow = false;
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, st = () => sys.state, on = (v) => (v ? 'ON' : 'OFF'), D = this.disp, d3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');
    const LOST = { KeyBKSP: [0.0625, 0.004, -1.8485], KeyCLR: [0.0625, -0.0095, -1.84], IDENTKey: [0.044, 0.0385, -1.8705] }; // keys the source does not animate: no object of their own in the glb
    const at = (inst, obj, spec, pad = 0.003, min = 0.01) => { const b = LOST[obj] ? { pos: LOST[obj], size: [0.014, 0.011, 0.012] } : this._box(new RegExp(`^${inst}$`), new RegExp(`^${obj}$`), pad, min); if (!b) { console.warn('SR22 cockpit: no object', inst, obj); return null; } return this.addControl({ cursor: 'pointer', ...b, ...spec }); };
    const knob = (inst, obj, guide, label, step, pad, min) => at(inst, obj, { guide, cursor: 'ew-resize', label, click: (l, e) => step(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey) }, pad, min);
    // ---- rocker switches (each pair works as one)
    const IN = 'interior', pair = (a, b) => () => { const v = !st().electrical[a]; sys.set('electrical.' + a, v); sys.set('electrical.' + b, v); };
    at(IN, 'battery[12]', { guide: 'Battery', label: () => `BAT 1 + 2 ${on(st().electrical.battery)}`, click: pair('battery', 'bat2') });
    at(IN, 'alt[12]', { guide: 'Alternator', label: () => `ALT 1 + 2 (alternatörler) ${on(st().electrical.gen1)}`, click: pair('gen1', 'gen2') });
    for (const [o, p, g, n] of [['avionics', 'electrical.avionics', 'Avionics', 'AVIONICS'], ['pitotheat_switch', 'pitotHeat', 'Pitot heat', 'PITOT HEAT'], ['nav_switch', 'lights.nav', 'NAV', 'NAV ışıkları'], ['strobe_switch', 'lights.strobe', 'STROBE', 'STROBE'], ['land_switch', 'lights.landing', 'LAND', 'LAND ışığı']]) at(IN, o, { guide: g, label: () => `${n} ${on(p.split('.').reduce((a, k) => a?.[k], st()))}`, click: () => sys.toggle(p) });
    const dim = (s) => sys.set('lights.panel', clamp((st().lights.panel || 0) + s, 0, 1));
    this.addControl({ pos: [-0.195, 0.056, -1.945], size: [0.02, 0.022, 0.042], guide: 'Panel lights', cursor: 'ew-resize', label: () => `Panel ışığı %${Math.round((st().lights.panel || 0) * 100)}`, click: (l) => dim(l.x > 0 ? 0.25 : -0.25), wheel: (s) => dim(s * 0.1) });
    at(IN, '(ignition_bg|ignition_key|ignition_turn|start)', { guide: 'Ignition', cursor: 'ew-resize', key: true, label: () => `Kontak ${MAGS[st().engine.magnetos] ?? '?'} (sağ yarı = ileri; BOTH'ta basılı tut = START)` }, 0.004, 0.03);
    // ---- pedestal
    const lever = (obj, guide, name, pos, size, py, f, get, set) => { const m = this.addControl({ pos, size, guide, cursor: 'ns-resize', label: () => `${name} %${Math.round(get() * 100)} (sürükle / teker)`, drag: (dy) => set(clamp(get() - dy / 220, 0, 1)), wheel: (s) => set(clamp(get() + s * 0.05, 0, 1)), click: (l) => set(clamp(get() + (l.y > 0 ? 0.05 : -0.05), 0, 1)) }); (this.levers ||= []).push({ m, get, pz: -1.5572, py, L: m.position.y - py, f }); };
    lever('throttle', 'Throttle', 'Gaz kolu', [0.015, -0.135, -1.5], [0.095, 0.045, 0.05], -0.2678, 46, () => fm.controls.throttle || 0, (v) => { fm.controls.throttle = v; sys.set('engine.throttle', v); });
    lever('mixture', 'Mixture', 'Karışım (geri = CUTOFF)', [0.035, -0.168, -1.505], [0.03, 0.05, 0.04], -0.2583, 54, () => st().engine.mixture ?? 0, (v) => sys.set('engine.mixture', v));
    at(IN, 'fuel_pump', { guide: 'Fuel pump', label: () => `Yakıt pompası (BOOST) ${on(st().engine.pump)}`, click: () => sys.toggle('engine.pump') }, 0.004, 0.018);
    const SEL = ['OFF', 'LEFT', 'RIGHT'], sel = (d) => sys.set('fuel.selector', SEL[clamp(SEL.indexOf(st().fuel.selector) + d, 0, 2)]);
    at(IN, 'fuel_selector', { guide: 'Fuel selector', cursor: 'ew-resize', label: () => `Yakıt seçici ${SELNAME[st().fuel.selector]} (sol yarı / sağ yarı, teker)`, click: (l) => sel(l.x > 0 ? 1 : -1), wheel: sel }, 0.004, 0.02);
    const F = fm.spec.flapNotches, fi = () => F.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(F[b] - fm.controls.flaps) ? i : b), 0);
    at(IN, 'flaps_lever', { guide: 'Flaps', cursor: 'ns-resize', label: () => `Flap %${Math.round(F[fi()] * 100)} (gerçek %${Math.round((fm.flap || 0) * 100)})`, click: () => { this._fd = fi() === 2 ? -1 : fi() === 0 ? 1 : this._fd || 1; fm.controls.flaps = F[clamp(fi() + this._fd, 0, 2)]; }, wheel: (s) => { fm.controls.flaps = F[clamp(fi() - s, 0, 2)]; } }, 0.008, 0.03);
    { const q = this.pbKnob.position; this.addControl({ pos: [q.x, q.y + 0.002, q.z], size: [0.05, 0.036, 0.05], cursor: 'pointer', guide: 'Parking brake', label: () => `Park freni ${fm.controls.parkingBrake ? 'ÇEKİLİ' : 'bırakıldı'}`, click: () => { fm.controls.parkingBrake = !fm.controls.parkingBrake; } }); }
    this.addControl({ pos: [0, this.capsY - 0.04, -1.005], size: [0.12, 0.05, 0.06], cursor: 'pointer', guide: 'CAPS', label: () => (st().caps ? 'CAPS paraşütü AÇILDI' : this.capsArm > 0 ? 'CAPS: paraşütü açmak için TEKRAR tıkla' : 'CAPS paraşüt kolu (iki kez tıkla)'), click: () => { if (st().caps) return; if (this.capsArm > 0) { st().caps = true; sys.capsT = 0; } else this.capsArm = 4; } });
    // trim switch on top of the side yoke
    const y = this.pit.boxes.find((q) => q.inst === 'yoke' && q.b.min.x < 0), trim = (d) => (fm.controls.trim = clamp((fm.controls.trim || 0) + d, -1, 1));
    if (y) { const c = y.b.getCenter(new THREE.Vector3()); this.addControl({ pos: [c.x, y.b.max.y - 0.012, y.b.max.z - 0.03], size: [0.04, 0.036, 0.05], guide: 'Elevator trim', cursor: 'ns-resize', label: () => `Elektrikli trim %${Math.round((fm.controls.trim || 0) * 100)} (teker / üst yarı = burun yukarı)`, click: (l) => trim(l.y > 0 ? 0.04 : -0.04), wheel: (s) => trim(s * 0.02), drag: (dy) => trim(dy / 300) }); }
    // ---- autopilot controller
    for (const [o, b, n] of [['APbtn', 'AP', 'Otopilot'], ['HDGbtn', 'HDG', 'Baş modu'], ['NAVbtn', 'NAV', 'NAV modu'], ['APRbtn', 'APR', 'Yaklaşma modu'], ['ALTbtn', 'ALT', 'İrtifa tutma']]) at(IN, o, { guide: 'AP ' + b, label: () => `${n} (${b})${b === 'AP' ? ` ${on(sys.ap.on)}` : ''}`, click: () => sys.press('ap.' + b) }, 0.002, 0.009);
    at(IN, 'VSbtn', { guide: 'AP VS btn', label: () => 'Dikey hız modu (VS)', click: () => { if (sys.ap.on && sys.ap.vertical === 'ALT') sys.press('ap.ALT'); } }, 0.002, 0.009);
    at(IN, 'LVLbtn', { guide: 'AP LVL', label: () => 'LVL: kanatları düzle, irtifayı tut', click: () => { if (!sys.ap.on) sys.press('ap.AP'); if (sys.ap.lateral !== 'ROL') { if (sys.ap.lateral === 'HDG') sys.press('ap.HDG'); else sys.ap.lateral = 'ROL'; } if (sys.ap.vertical !== 'ALT') sys.press('ap.ALT'); } }, 0.002, 0.009);
    const hdg = (s, q) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (q ? 10 : 1)));
    knob(IN, 'HDG', 'Heading bug', () => `HDG bug ${d3(st().ap.hdgBug)}° (Shift: 10°)`, hdg, 0.003, 0.014);
    at(IN, 'VScylinder', { guide: 'AP UP/DN', cursor: 'ns-resize', label: () => `Dikey hız ${st().ap.vsTarget} fpm (teker)`, click: (l) => sys.press(l.y > 0 ? 'ap.UP' : 'ap.DN'), wheel: (s) => sys.press(s > 0 ? 'ap.UP' : 'ap.DN') }, 0.004, 0.012);
    // ---- PFD (COM side) and MFD (NAV side) bezels
    const alt = (n) => (s) => sys.set('ap.altTarget', st().ap.altTarget + s * n), baro = (s, q) => sys.set('altimeter.baro', st().altimeter.baro + s * (q ? 0.1 : 0.01)), crs = (s, q) => sys.set('nav1.obs', wrap360(st().nav1.obs + s * (q ? 10 : 1)));
    const f3 = (k, d) => `${st()[k].active.toFixed(d)} ⇄ ${st()[k].standby.toFixed(d)}`, rng = (s) => { D.range = clamp(D.range + s, 0, 6); };
    const rings = (inst, outer, inner, mk) => { const B = (o, min) => this._box(new RegExp(`^${inst}$`), new RegExp(`^${o}$`), min > 0.015 ? 0.002 : 0, min), big = B(outer, 0.02), sm = B(inner, 0.011); if (big) mk(big, 0); if (sm) { sm.pos[2] += 0.005; sm.size[0] = Math.min(sm.size[0], 0.012); sm.size[1] = Math.min(sm.size[1], 0.012); mk(sm, 1); } };
    const P = 'GDU-1240\\.1', M = 'GDU-1240\\.2', tune = (k, dec, small) => (b, i) => { const U = k.toUpperCase(), t = i ? 'kHz' : 'MHz', d = i ? small : 1; this.addControl({ ...b, guide: `${U} ${t}`, cursor: 'ew-resize', label: () => `${U} ${f3(k, dec)} (${t})`, click: (l) => sys.adjust(k + '.standby', l.x > 0 ? d : -d), wheel: (s) => sys.adjust(k + '.standby', s * d) }); };
    rings(P, 'ComOuter', 'ComInner', tune('com1', 3, 0.025)); rings(M, 'NavOuter', 'NavInner', tune('nav1', 2, 0.05));
    at(P, 'AsSwitchCOM', { guide: 'COM1', label: () => `COM1 ${f3('com1', 3)} (tıkla: değiştir)`, click: () => sys.press('com1.swap') }, 0.002, 0.01);
    at(M, 'AsSwitchNav', { guide: 'NAV1', label: () => `NAV1 ${f3('nav1', 2)} (tıkla: değiştir)`, click: () => sys.press('nav1.swap') }, 0.002, 0.01);
    const altKnob = (b, i) => { const s = alt(i ? 100 : 1000); this.addControl({ ...b, guide: i ? 'ALT 100' : 'ALT 1000', cursor: 'ew-resize', label: () => `İrtifa seçici ${st().ap.altTarget} ft (${i ? '100' : '1000'})`, click: (l) => s(l.x > 0 ? 1 : -1), wheel: s }); };
    rings(P, 'FmsOuter', 'FmsInner', altKnob);
    // the BARO knob: lower half = altimeter setting, upper half = course
    { const b = this._box(new RegExp(`^${P}$`), /^BARO$/, 0.003, 0.018); if (b) { const h = b.size[1] / 2, half = (up, o) => this.addControl({ ...b, pos: [b.pos[0], b.pos[1] + (up ? h / 2 : -h / 2), b.pos[2]], size: [b.size[0], h, b.size[2]], cursor: 'ew-resize', ...o });
      half(0, { guide: 'Altimeter setting', label: () => `BARO ${st().altimeter.baro.toFixed(2)} inHg · ${Math.round(st().altimeter.baro * 33.8639)} hPa`, click: (l, e) => baro(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => baro(s, e?.shiftKey) });
      half(1, { guide: 'NAV1 OBS', label: () => `CRS (NAV1 OBS) ${d3(st().nav1.obs)}° (Shift: 10°)`, click: (l, e) => crs(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => crs(s, e?.shiftKey) }); } }
    at(P, 'PAN', { guide: 'Map range', cursor: 'ew-resize', label: () => `Harita menzili ${[2.5, 5, 10, 20, 40, 80, 160][D.range]} NM`, click: (l) => rng(l.x > 0 ? 1 : -1), wheel: rng }, 0.003, 0.014);
    [P, M].forEach((S, si) => D.keys[si].forEach((k, i) => { if (k.t) at(S, `SoftKey\\.${String(i).padStart(3, '0')}`, { guide: `${si ? 'MFD' : 'PFD'} ${k.t}`, label: () => `${k.t}${k.on ? ' ' + on(k.on()) : ''}`, click: () => D.key(si, i) }, 0.003, 0.012); }));
    // ---- standby display
    knob('MD302', 'knob', 'Standby baro', () => `Yedek altimetre ayarı ${st().altimeter.baro.toFixed(2)} inHg`, baro, 0.004, 0.014);
    // ---- keyboard (pedestal front): COM / NAV / XPDR, digits, ENT
    const pad = (this.pad = { mode: 'COM', buf: '' }), PN = { COM: 'COM1 beklemede', NAV: 'NAV1 beklemede', NAV2: 'NAV2 beklemede', XPDR: 'Transponder kodu' };
    const enter = () => { if (!pad.buf) { if (pad.mode !== 'XPDR') sys.press({ COM: 'com1', NAV: 'nav1', NAV2: 'nav2' }[pad.mode] + '.swap'); return; } if (pad.mode === 'XPDR') sys.set('xpdr.code', pad.buf); else { const s = pad.buf.includes('.') ? pad.buf : pad.buf.length > 3 ? pad.buf.slice(0, 3) + '.' + pad.buf.slice(3) : pad.buf, v = +s, lim = pad.mode === 'COM' ? [118, 136.975] : [108, 117.95]; if (v >= lim[0] && v <= lim[1]) sys.set(({ COM: 'com1', NAV: 'nav1', NAV2: 'nav2' })[pad.mode] + '.standby', v); } pad.buf = ''; };
    const K = (obj, guide, name, act) => at(IN, obj, { guide, label: () => `${name} — ${PN[pad.mode]}: ${pad.buf || '…'}`, click: act }, 0.001, 0.008);
    for (let i = 0; i < 10; i++) K('Key' + i, 'Tuş ' + i, String(i), () => { if (pad.mode !== 'XPDR' || i < 8) pad.buf = (pad.buf + i).slice(0, pad.mode === 'XPDR' ? 4 : 7); });
    K('KeyDot', 'Tuş .', '.', () => { if (pad.mode !== 'XPDR' && !pad.buf.includes('.')) pad.buf += '.'; }); K('KeyBKSP', 'Tuş BKSP', 'BKSP', () => { pad.buf = pad.buf.slice(0, -1); });
    for (const o of ['KeyENT', 'ENT']) K(o, 'Tuş ' + o, 'ENT', enter); for (const o of ['KeyCLR', 'CLR']) K(o, 'Tuş ' + o, 'CLR', () => { pad.buf = ''; });
    for (const [o, m] of [['COMKey', 'COM'], ['NAVKey', 'NAV'], ['XPDRKey', 'XPDR']]) K(o, 'Tuş ' + m, m, () => { pad.mode = m === 'NAV' && pad.mode === 'NAV' ? 'NAV2' : m; pad.buf = ''; });
    at(IN, 'IDENTKey', { guide: 'IDENT', label: () => 'Transponder IDENT', click: () => sys.press('xpdr.ident') }, 0.001, 0.008);
    knob(IN, 'Range', 'Tuş takımı menzil', () => `Harita menzili ${[2.5, 5, 10, 20, 40, 80, 160][D.range]} NM`, rng, 0.002, 0.012); knob(IN, 'CRS', 'Tuş takımı CRS', () => `CRS (NAV1 OBS) ${d3(st().nav1.obs)}°`, crs, 0.002, 0.012);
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
    const cam = this.world?.camera; this.root.visible = inside || !cam || cam.position.distanceToSquared(this.ac.root.position) < 3600;
    if (!this.root.visible) return;
    if (!inside) { this._acc = (this._acc || 0) + (dt || 0); if ((this._n = (this._n || 0) + 1) % 4 && dt) return; dt = this._acc; this._acc = 0; }
    const st = this.sys.state, c = this.fm.controls, A = this.anim, D = dt || 0, E = (k, v, q = 12) => { A[k] = ease(A[k] ?? v, v, D, q); };
    E('pitch', c.pitch || 0); E('roll', c.roll || 0); E('yaw', c.yaw || 0); A.door = this.ac.door || 0;
    E('bat', +!!st.electrical.battery, 16); E('alt', +!!st.electrical.gen1, 16); E('avi', +!!st.electrical.avionics, 16); E('ice', +!!st.pitotHeat, 16); E('nav', +!!st.lights.nav, 16); E('strobe', +!!st.lights.strobe, 16); E('land', +!!st.lights.landing, 16);
    E('pump', st.engine.pump ? 1 : 0, 14); E('sel', SELPOS[st.fuel.selector] ?? 0, 7); E('thr', c.throttle || 0, 14); E('mix', st.engine.mixture ?? 0, 14); E('flap', c.flaps || 0, 9);
    this.props.update(r, D);
    if (inside) for (const l of this.levers || []) { const a = l.get() * l.f * DEG, dy = l.L, dz = l.z0 ?? (l.z0 = l.m.position.z - l.pz); l.m.position.y = l.py + dy * Math.cos(-a) - dz * Math.sin(-a); l.m.position.z = l.pz + dy * Math.sin(-a) + dz * Math.cos(-a); l.m.updateMatrixWorld(); }
    A.caps = ease(A.caps ?? 0, st.caps ? 1 : this.capsArm > 0 ? 0.2 : 0, D, 6); this.capsHandle.position.y = -A.caps * 0.11;
    A.pb = ease(A.pb ?? 0, c.parkingBrake ? 1 : 0, D, 8); this.pbKnob.position.z = this.pbZ + A.pb * 0.022;
    const pow = !!(r?.powered ?? st.electrical.battery), night = clamp(this.world?.sky?.night ?? (this.world?.isNight ? 1 : 0), 0, 1), dim = pow ? st.lights.panel || 0 : 0;
    for (const m of this.scr) m.emissiveIntensity = pow ? 1.05 - 0.6 * night : 0;
    this.cab?.update(this.ac.root, this.world); const day = this.cab ? 0 : 0.09 * (1 - night);
    this.cabinLight.intensity = day + (0.008 + dim * 0.02) * night; this.cabinLight2.intensity = day + 0.006 * night; this.panelLight.intensity = dim * night * 0.5;
    this.pit.update(D, dim * (0.05 + 0.6 * night));
    if (inside && r) this.disp.update(D, r); else if (r && (this._m = (this._m || 0) + 1) % 3 === 0) this.disp.update(D * 3, r);
  }

  setVisible() {} // (always there: seen through the windows from outside)
}
