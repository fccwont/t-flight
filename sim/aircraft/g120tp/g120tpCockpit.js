// Grob G 120TP cabin: assets/models/g120tp_pit.glb (own model, tools/gltf/make_g120tppit.mjs), live displays
// (g120tpDisplays.js), moving levers and clickable zones. Pointer / guide / highlight contract: C172FGCockpit.
// Both seats have sticks, pedals and a PFD. The cabin stays visible through the canopy from outside.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { C172FGCockpit } from '../c172/c172FGCockpit.js';
import { microSurface } from '../pitLook.js';
import { G120TPDisplays, RADIOS } from './g120tpDisplays.js';

const URL_PIT = new URL('../../../assets/models/g120tp_pit.glb', import.meta.url).href;
export const G120TP_LICENSE = 'Grob G 120TP: own exterior and cockpit model';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1);
const wrap360 = (a) => ((a % 360) + 360) % 360, d3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), _q = new THREE.Quaternion(), _p = new THREE.Quaternion();
const PX = 0.000344; // m per placard pixel on the console tray
const lev = (mid, d) => (py) => -Math.atan(((mid - py) * PX) / d); // lever angle that brings its top to placard row py
const THR = lev(430, 0.13), COND = lev(300, 0.1), FLAP = lev(360, 0.09);

export class G120TPCockpit extends C172FGCockpit {
  constructor(o) { super(o); this.viewPitch = this.ac.viewPitch; this.bright = [1, 1, 1, 1]; this.knobA = {}; }

  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(URL_PIT);
    const root = (this.root = new THREE.Group()), pit = (this.model = new THREE.Group());
    root.name = 'g120tp-cockpit'; root.position.copy(this.ac.off); root.add(pit); pit.add(gltf.scene); this.ac.root.add(root);
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    const N = (this.N = {}), seen = new Set();
    gltf.scene.traverse((o) => {
      if (o.name) { N[o.name] ??= o; o.userData.q0 = o.quaternion.clone(); o.userData.p0 = o.position.clone(); if (o.userData.axis) o.userData.ax = new THREE.Vector3(...o.userData.axis).normalize(); }
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      const m = o.material; if (seen.has(m)) return; seen.add(m); this._mat(m);
    });
    const D = (this.disp = new G120TPDisplays({ sys: this.sys, fm: this.fm, world: this.world, aniso: this.aniso })); D.ac = this.ac; this.scr = [];
    [['scr0', D.pfd], ['scr1', D.mfd[0]], ['scr2', D.mfd[1]], ['scr3', D.pfd], ['scrS', D.stby], ['clock', D.clock], ['compass', D.comp]].forEach(([n, s], i) => {
      const o = this._mesh(n); if (!o) return;
      const lit = i < 5, m = (o.material = new THREE.MeshStandardMaterial({ name: n, color: lit ? 0x050607 : 0xffffff, map: lit ? null : s.tex, roughness: lit ? 0.16 : 0.5, metalness: 0, emissive: 0xffffff, emissiveMap: s.tex, emissiveIntensity: lit ? 1 : 0.05, envMapIntensity: 0.22 }));
      m.userData.noWorld = true; o.castShadow = false; this.scr.push(m);
    });
    this.mats = [...seen, ...this.scr].filter((m) => m.isMeshStandardMaterial); this._env = null;
    const led = (n) => { const o = this._mesh(n); if (o) o.material = o.material.clone(); return o?.material; };
    this.leds = [0, 1, 2].map((i) => led('gearLt' + i)); this.warn = led('gearWarn');
    // light: sky light through the canopy, small panel flood at night
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 3.0, 1.2); this.cabinLight.position.set(0, 1.86, 2.95);
    this.panelLight = new THREE.PointLight(0xffd2a0, 0, 1.6, 1.4); this.panelLight.position.set(0, 1.60, 2.72);
    pit.add(this.cabinLight, this.panelLight);
    pit.updateMatrixWorld(true);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0x7fd8ff, transparent: true, depthTest: false }));
    this.guideBox = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, depthTest: false }));
    this.highlight.renderOrder = this.guideBox.renderOrder = 30; this.highlight.visible = this.guideBox.visible = false; pit.add(this.highlight, this.guideBox);
    progress(1, 'Kokpit hazır');
    return this;
  }

  _mesh(n) { const o = this.N[n]; if (!o) { console.warn('G120TP cockpit: no node', n); return null; } return o.isMesh ? o : o.children.find((c) => c.isMesh); }

  _mat(m) {
    const n = m.name; if (m.map) m.map.anisotropy = this.aniso;
    m.envMapIntensity = { chrome: 1, metalK: 0.9, metalD: 0.85, bezel: 0.7, screen: 0.2, carbon: 0.8, hood: 0.45 }[n] ?? 0.62; // open to the sky under the canopy: brighter than a closed cabin
    if (/^carpet/.test(n)) microSurface(m, 0.3, 1); else if (n === 'hood') microSurface(m, 0.25, 0.8); else if (/^(leather|cloth|belt)$/.test(n)) microSurface(m, 0.3, 0.45); else if (/^(dash|sidewall|lining|frameG)$/.test(n)) microSurface(m, 0.25, 0.25); else this.world?.setupMaterial?.(m);
    if (n === 'rubber') m.side = THREE.DoubleSide;
  }

  _zone(name, pad = 0.004, min = 0.016) { const o = this.N[name]; if (!o) return null; const b = new THREE.Box3().setFromObject(o), inv = this._inv || (this._inv = new THREE.Matrix4().copy(this.model.matrixWorld).invert()); b.applyMatrix4(inv); const s = b.getSize(new THREE.Vector3()); return { pos: b.getCenter(new THREE.Vector3()).toArray(), size: [s.x, s.y, s.z].map((v) => Math.max(min, v + pad)) }; }

  _buildControls() {
    const sys = this.sys, fm = this.fm, st = () => sys.state, on = (v) => (v ? 'ON' : 'OFF'), D = this.disp;
    const at = (n, spec, pad, min) => { const z = this._zone(n, pad, min); if (!z) { console.warn('G120TP cockpit: no zone', n); return; } this.addControl({ cursor: 'pointer', ...z, ...spec }); };
    const get = (path) => path.split('.').reduce((o, k) => o?.[k], st());
    // ---- toggles (lever up = on)
    this.tog = [];
    const T = (n, path, guide, name) => { this.tog.push([n, () => !!get(path)]); at(n, { guide, label: () => `${name} ${on(get(path))}`, click: () => sys.toggle(path), wheel: (s) => { if (!!get(path) !== s > 0) sys.toggle(path); } }, 0.008, 0.02); };
    this.tog.push(['swR0', () => sys.main.starter]);
    at('swR0', { guide: 'Engine 1 start', label: () => `IGN & START ${sys.main.starter ? '(marş dönüyor)' : sys.main.running ? '(motor çalışıyor)' : '(tıkla: marş)'}`, click: () => sys.press('engine1.start') }, 0.008, 0.02);
    T('swR1', 'engine1.ign', 'Ignition', 'CONT IGN (sürekli ateşleme)'); T('swR2', 'engine.propTest', 'Prop test', 'PROP GOV testi'); T('swR3', 'electrical.avionics', 'Avionics', 'AVIONICS MASTER');
    T('swR4', 'electrical.ext', 'External power', 'EXTERNAL POWER (yalnız park hâlinde)'); T('swR5', 'fuel.pump', 'Fuel pump', 'FUEL PUMP'); T('swR6', 'electrical.gen1', 'Gen 1', 'GENERATOR'); T('swR7', 'electrical.battery', 'Battery', 'BATARYA');
    T('swL0', 'lights.beacon', 'Beacon', 'BEACON'); T('swL1', 'lights.nav', 'Nav lights', 'NAV'); T('swL2', 'lights.strobe', 'Strobe', 'STROBE'); T('swL3', 'lights.landing', 'Landing lights', 'LANDING'); T('swL4', 'lights.taxi', 'Taxi light', 'TAXI'); T('swL5', 'pitotHeat', 'Pitot heat', 'PITOT HEAT');
    this.elt = false; this.tog.push(['swL6', () => this.elt]); at('swL6', { guide: 'ELT', label: () => `ELT ${this.elt ? 'ON' : 'ARM'}`, click: () => { this.elt = !this.elt; } }, 0.008, 0.02);
    // ---- engine controls
    const setT = (v) => { fm.controls.throttle = clamp(v, 0, 1); sys.set('engine.throttle', clamp(v, 0, 1)); }, thr = () => fm.controls.throttle || 0;
    const slot = (n, h, len) => { const z = this._zone(n, 0.012); return z && { pos: [z.pos[0], z.pos[1] + z.size[1] * (0.5 - h / 2), z.pos[2]], size: [z.size[0], z.size[1] * h, len] }; }, C = (z, s) => z && this.addControl({ ...z, ...s });
    C(slot('thrLever', 0.5, 0.2), { cursor: 'ns-resize', guide: 'Thrust levers', label: () => `Güç kolu %${Math.round(thr() * 100)} · tork %${Math.round(this._r?.torque || 0)} (sürükle / teker)`, drag: (dy) => setT(thr() - dy / 220), wheel: (s) => setT(thr() + s * 0.05) });
    C(slot('condLever', 0.55, 0.09), { guide: 'Fuel cutoff 1', label: () => `CONDITION ${st().engine1.fuel ? 'RUN' : 'CUTOFF'} (tıkla)`, click: () => sys.toggle('engine1.fuel'), wheel: (s) => sys.set('engine1.fuel', s > 0) });
    const F = fm.spec.flapNotches, FN = ['UP', 'T/O', 'LDG'], fi = () => F.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(F[b] - fm.controls.flaps) ? i : b), 0);
    C(slot('flapLever', 0.7, 0.09), { cursor: 'ns-resize', guide: 'Flaps', label: () => `Flap ${FN[fi()]} (tıkla / teker)`, click: () => { this._fd = fi() === 2 ? -1 : fi() === 0 ? 1 : this._fd || 1; fm.controls.flaps = F[clamp(fi() + this._fd, 0, 2)]; }, wheel: (s) => { fm.controls.flaps = F[clamp(fi() - s, 0, 2)]; } });
    const tz = this._zone('trimPtr', 0.01), trim = (d) => { fm.controls.trim = clamp((fm.controls.trim || 0) + d, -1, 1); };
    if (tz) for (const q of [-1, 1]) this.addControl({ pos: [tz.pos[0], tz.pos[1], tz.pos[2] + q * 0.042], size: [0.022, 0.024, 0.084], cursor: 'ns-resize', guide: 'Elevator trim', label: () => `Trim %${Math.round((fm.controls.trim || 0) * 100)} (tıkla: burun ${q < 0 ? 'aşağı' : 'yukarı'}; teker)`, click: () => trim(q * 0.03), wheel: (k) => trim(-k * 0.02) });
    at('gearLever', { guide: 'Gear lever', cursor: 'ns-resize', label: () => `İniş takımı kolu ${st().gear.handle === 'UP' ? 'YUKARI' : 'AŞAĞI'}`, click: () => sys.toggle('gear.handle'), wheel: (s) => sys.set('gear.handle', s > 0 ? 'UP' : 'DOWN') }, 0.022);
    at('mute', { guide: 'Horn mute', label: () => 'İniş takımı kornası sustur', click: () => sys.press('gear.hornMute') }, 0.004, 0.012);
    at('parkBrake', { guide: 'Parking brake', label: () => `Park freni ${fm.controls.parkingBrake ? 'ÇEKİLİ' : 'bırakıldı'}`, click: () => { fm.controls.parkingBrake = !fm.controls.parkingBrake; } }, 0.012, 0.03);
    at('canopyLever', { guide: 'Canopy', label: () => `Kanopi ${this.ac.canopyCmd ? 'açık' : 'kapalı ve kilitli'} (tıkla veya U)`, click: () => { this.note = this.ac.toggleCargoDoor(); } }, 0.02);
    at('dimmer', { guide: 'Panel lights', cursor: 'ew-resize', label: () => `Panel ışığı %${Math.round((st().lights.panel || 0) * 100)}`, click: () => sys.set('lights.panel', (st().lights.panel || 0) >= 0.99 ? 0 : (st().lights.panel || 0) + 0.25), wheel: (s) => sys.set('lights.panel', clamp((st().lights.panel || 0) + s * 0.1, 0, 1)) }, 0.006);
    // ---- displays: soft keys and knobs
    for (let i = 0; i < 4; i++) {
      for (const side of ['L', 'R']) for (let k = 0; k < 8; k++) at(`key${i}${side}${k}`, { label: () => D.key(i, side, k)?.name || '', click: () => D.key(i, side, k)?.act() }, 0.002, 0.012);
      const pfd = i === 0 || i === 3, knob = (k, guide, label, step) => at(`knb${i}${k}`, { guide: i === 0 || (i === 1 && k === 1) ? guide : undefined, cursor: 'ew-resize', label, click: (l, e) => { this._turnKnob(i, k, l.x > 0 ? 1 : -1); step(l.x > 0 ? 1 : -1, e?.shiftKey); }, wheel: (s, e) => { this._turnKnob(i, k, s); step(s, e?.shiftKey); } }, 0.006);
      knob(0, 'Brightness', () => `Ekran parlaklığı %${Math.round(this.bright[i] * 100)}`, (s) => { this.bright[i] = clamp(this.bright[i] + s * 0.1, 0.1, 1); });
      if (pfd) knob(1, 'Altitude select', () => `ALT SEL ${st().ap.altTarget} ft`, (s, q) => sys.set('ap.altTarget', clamp(st().ap.altTarget + s * (q ? 1000 : 100), 0, 25000)));
      else knob(1, 'Map range', () => (D.page[i - 1] === 'RAD' ? `${RADIOS[D.radio][0].toUpperCase()} yedek frekans ${st()[RADIOS[D.radio][0]].standby.toFixed(RADIOS[D.radio][1])}` : 'Harita menzili'), (s, q) => { if (D.page[i - 1] === 'RAD') sys.adjust(RADIOS[D.radio][0] + '.standby', q ? s : s * RADIOS[D.radio][2]); else D.range[i - 1] = clamp(D.range[i - 1] + s, 0, 5); D.dirty(); });
      knob(2, 'Heading bug', () => `Heading bug ${d3(st().ap.hdgBug)}°`, (s, q) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (q ? 10 : 1))));
      knob(3, 'Altimeter setting', () => `Altimetre ${Math.round(st().altimeter.baro * 33.8639)} hPa / ${st().altimeter.baro.toFixed(2)} in`, (s, q) => sys.set('altimeter.baro', Math.round(clamp(st().altimeter.baro + s * (q ? 0.1 : 0.01), 28.1, 31) * 100) / 100));
    }
    at('stbyKnob', { cursor: 'ew-resize', label: () => `Yedek gösterge ${Math.round(st().altimeter.baro * 33.8639)} hPa`, wheel: (s) => sys.set('altimeter.baro', Math.round(clamp(st().altimeter.baro + s * 0.01, 28.1, 31) * 100) / 100), click: () => sys.press('altimeter.std') }, 0.006);
    at('clock', { label: () => 'Kronometre (tıkla: başlat / durdur)', click: () => { D.timing = !D.timing; } }, 0.006);
    // ---- autopilot
    for (const [b, t] of [['HDG', 'Baş modu'], ['NAV', 'NAV modu'], ['AP', 'Otopilot'], ['ALT', 'İrtifa tutma'], ['VS', 'Dikey hız modu'], ['APR', 'Yaklaşma modu'], ['DN', 'Dikey hız azalt'], ['UP', 'Dikey hız artır']]) at('ap_' + b, { guide: 'AP ' + b, label: () => `${t} (${b})${b === 'AP' ? ' ' + on(sys.ap.on) : /^(VS|UP|DN)$/.test(b) ? ` ${st().ap.vsTarget} fpm` : ''}`, click: () => sys.press('ap.' + b) }, 0.002, 0.012);
  }

  _turnKnob(i, k, s) { const n = `knb${i}${k}`; this._turn(n, (this.knobA[n] = (this.knobA[n] || 0) - s * 0.35)); }

  _bindEnv() { // the sky probe lights every surface as if the cabin were open: bind it per material, at a cabin's share
    const sc = this.ac.scene, e = sc?.environment, k = sc?.environmentIntensity ?? 1; if (!e || (e === this._env && k === this._envK)) return;
    const first = !this._env; this._env = e; this._envK = k;
    for (const m of [...this.mats, ...this.leds, this.warn]) { if (!m) continue; m.userData.env0 ??= m.envMapIntensity; m.envMap = e; m.envMapIntensity = m.userData.env0 * k; if (first) m.needsUpdate = true; }
  }

  _turn(n, a) { const o = this.N[n]; if (o?.userData.ax) o.quaternion.copy(o.userData.q0).multiply(_q.setFromAxisAngle(o.userData.ax, a)); }

  update(dt, r, inside) {
    this._r = r; this.inside = inside; if (!this.root) return;
    this._bindEnv();
    const cam = this.world?.camera; // not drawn from far outside
    this.root.visible = inside || !cam || cam.position.distanceToSquared(this.ac.root.position) < 4900;
    if (!this.root.visible) { if (this.highlight) this.highlight.visible = false; return; }
    const st = this.sys.state, c = this.fm.controls, A = this.anim, N = this.N, D = dt || 0;
    A.pitch = ease(A.pitch, c.pitch || 0, D, 12); A.roll = ease(A.roll, c.roll || 0, D, 12); A.yaw = ease(A.yaw, c.yaw || 0, D, 12);
    _q.setFromAxisAngle(X, A.pitch * 0.24).multiply(_p.setFromAxisAngle(Z, -A.roll * 0.3)); for (const y of ['stickL', 'stickR']) if (N[y]) N[y].quaternion.copy(N[y].userData.q0).multiply(_q);
    for (const [n, s] of [['pedalLl', -1], ['pedalLr', 1], ['pedalRl', -1], ['pedalRr', 1]]) if (N[n]) { N[n].position.copy(N[n].userData.p0); N[n].position.z -= s * A.yaw * 0.055; }
    const rev = st.engine.reverse || 0; A.thr = ease(A.thr ?? 0, rev > 0 ? 470 + 250 * rev : 460 - 380 * (c.throttle || 0), D, 14); this._turn('thrLever', THR(A.thr));
    A.cond = ease(A.cond ?? 0, st.engine1.fuel ? 150 : 460, D, 9); this._turn('condLever', COND(A.cond));
    A.flap = ease(A.flap ?? 0, 150 + 420 * (c.flaps || 0), D, 8); this._turn('flapLever', FLAP(A.flap));
    if (N.trimPtr) { A.trim = ease(A.trim ?? 0, c.trim || 0, D, 8); N.trimPtr.position.copy(N.trimPtr.userData.p0); N.trimPtr.position.z += A.trim * 225 * PX * 0.992; N.trimPtr.position.y -= A.trim * 225 * PX * 0.126; }
    A.gear = ease(A.gear ?? 0, st.gear.handle === 'UP' ? 0 : 1, D, 8); this._turn('gearLever', A.gear * 0.61);
    A.pb = ease(A.pb ?? 0, c.parkingBrake ? 1 : 0, D, 8); this._turn('parkBrake', A.pb * 0.75);
    this._turn('canopyLever', (A.can = ease(A.can ?? 0, this.ac.canopyCmd ? 1 : 0, D, 6)) * 0.9);
    for (const [n, f] of this.tog) { const k = 't' + n; A[k] = ease(A[k] ?? 0, f() ? 1 : 0, D, 16); this._turn(n, 0.42 - A[k] * 0.84); }
    this._turn('dimmer', -(st.lights.panel || 0) * 4);
    const pow = !!(r?.powered ?? st.electrical.battery), night = clamp(this.world?.sky?.night ?? (this.world?.isNight ? 1 : 0), 0, 1), dim = pow ? st.lights.panel || 0 : 0;
    this.scr.forEach((m, i) => { m.emissiveIntensity = i < 4 ? (pow ? (1.05 - 0.6 * night) * this.bright[i] : 0) : i === 4 ? (pow ? 1 - 0.55 * night : 0) : 0.02 + 0.25 * dim; });
    const g = r?.gear?.green || [], lamp = (m, on, red) => { if (!m) return; m.emissive.setRGB(...(red ? [1, 0.06, 0.03] : [0.05, 1, 0.2])); m.color.setRGB(...(red ? [0.1, 0.02, 0.015] : [0.02, 0.07, 0.03])); m.emissiveIntensity = on ? 1.4 - 0.7 * night : 0; };
    this.leds.forEach((m, i) => lamp(m, g[i], false)); lamp(this.warn, pow && r?.gear?.unsafe, true);
    this.cabinLight.intensity = 0.35 * (1 - night) + 0.004; this.panelLight.intensity = 0.002 + dim * (0.01 + night * 0.06);
    if (inside && r) this.disp.update(dt, r); else if (r && (this._n = (this._n || 0) + 1) % 6 === 0) this.disp.update(dt * 6, r);
  }
}
