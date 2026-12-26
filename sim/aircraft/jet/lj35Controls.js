// Learjet 35A dash controls (lj35Cockpit.js): hit zones for every mapped switch / button / knob / lever of
// lj35_dashmap.json, individual toggle switches (the model's switch clusters are single meshes and get hidden),
// animated levers (thrust + reversers, flaps, spoilers, gear handle, yokes) and the lit annunciators
// (glareshield 2×17 panel, master warning / caution, gear greens, reverser and start lamps, AP strips).
// Model space (Y up, nose −X, captain +Z); panel frame: right = −Z, up = n × right, n = (0.9555, 0.2949, 0).
import * as THREE from 'three';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const N = new THREE.Vector3(0.9555, 0.2949, 0).normalize();
const RIGHT = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3().crossVectors(N, RIGHT);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const onOff = (v) => (v ? 'ON' : 'OFF');
const deg3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');

export class Lj35Controls {
  constructor({ root, model, map, sys, fm, cockpit }) {
    Object.assign(this, { root, model, map, sys, fm, cockpit });
    this.hits = [];
    this.local = {}; // switches without a systems path (visual state only)
    this.anim = [];
    this.lamps = [];
    this._hitGeo = new THREE.BoxGeometry(1, 1, 1);
    this._hitMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this._build();
  }

  // ---------- helpers ----------
  get st() { return this.sys.state; }
  _get(path) { return path.split('.').reduce((o, k) => o?.[k], this.st); }
  _byId(i) { return this.map[i]; }
  // hit zone: box in the panel frame (or a custom basis) around a model-space centre
  _hit(center, size, spec, basis = [RIGHT, UP, N]) {
    const m = new THREE.Mesh(this._hitGeo, this._hitMat);
    m.matrixAutoUpdate = false;
    const s = new THREE.Vector3(Math.max(size[0], 0.008), Math.max(size[1], 0.008), Math.max(size[2], 0.008));
    m.matrix.makeBasis(...basis).scale(s).setPosition(new THREE.Vector3(...center));
    m.userData.ctl = spec;
    m.visible = false;
    this.root.add(m);
    this.hits.push(m);
    return m;
  }
  _ctl(i, spec, pad = 1.3) {
    const e = this._byId(i);
    if (!e) return null;
    const sz = e.size.slice().sort((a, b) => b - a); // panel-frame extents: the two largest are in-plane
    return this._hit(e.center, [sz[0] * pad, sz[1] * pad, sz[2] * pad + 0.006], spec);
  }
  _node(name) {
    let hit = null;
    this.model.traverse((o) => { if (!hit && (o.name === name || o.userData?.name === name)) hit = o; });
    if (!hit) {
      const san = name.replace(/[\s.()+]/g, '_');
      this.model.traverse((o) => { if (!hit && o.name.replace(/[\s.()+]/g, '_') === san) hit = o; });
    }
    return hit;
  }
  // re-parent a node under a pivot group at `pivot` (model space) so it can rotate / slide about that point
  _pivot(name, pivot) {
    const n = this._node(name);
    if (!n) return null;
    this.model.updateMatrixWorld(true);
    const g = new THREE.Group();
    const p = new THREE.Vector3(...pivot);
    this.model.localToWorld(p);
    n.parent.add(g);
    n.parent.updateMatrixWorld(true);
    g.position.copy(n.parent.worldToLocal(p));
    g.updateMatrixWorld(true);
    g.attach(n);
    g.userData.base = g.position.clone();
    // model-space axes / metres expressed in the pivot's parent frame (the glTF root above the dash is rotated and
    // scaled, so rotation.x/y/z of the pivot are NOT model X/Y/Z): ax = unit rotation axes, mv = 1 m displacements
    const inv = new THREE.Matrix4().copy(g.parent.matrixWorld).invert();
    const toLocal = (v) => this.model.localToWorld(v.clone()).applyMatrix4(inv);
    const o = toLocal(new THREE.Vector3(...pivot));
    g.userData.mv = {};
    g.userData.ax = {};
    for (const [k, d] of [['X', [1, 0, 0]], ['Y', [0, 1, 0]], ['Z', [0, 0, 1]]]) {
      const v = toLocal(new THREE.Vector3(...pivot).add(new THREE.Vector3(...d))).sub(o);
      g.userData.mv[k] = v;
      g.userData.ax[k] = v.clone().normalize();
    }
    return g;
  }

  // ---------- build ----------
  _build() {
    this._switches();
    this._buttonsKnobs();
    this._levers();
    this._annunciators();
  }

  // individual toggle switches replacing the merged clusters
  _switches() {
    for (const k of ['Switches Cluster 1_107', 'Switches Cluster 2_108', 'Switches Cluster 3_110', 'Switches Cluster 4_111', 'Switches Cluster 5_112']) {
      const n = this._node(k);
      if (n) n.visible = false;
    }
    const nutM = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.85 });
    const batM = new THREE.MeshStandardMaterial({ color: 0xd8dbe0, roughness: 0.2, metalness: 0.9 });
    const plateM = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
    const nutG = new THREE.CylinderGeometry(0.0034, 0.0034, 0.0022, 6).rotateX(Math.PI / 2);
    const batG = new THREE.CylinderGeometry(0.0009, 0.0013, 0.011, 10).translate(0, 0.0055, 0).rotateX(Math.PI / 2);
    const tipG = new THREE.SphereGeometry(0.0016, 10, 8);
    const S = this.st;
    // [map index, label, getter, setter, guide]
    const sw = (path) => [() => !!this._get(path), (v) => this.sys.set(path, v)];
    const loc = (key, def = false) => { if (!(key in this.local)) this.local[key] = def; return [() => this.local[key], (v) => (this.local[key] = v)]; };
    const LIST = [
      [97, 'NAV lights', ...sw('lights.nav'), 'Nav lights'],
      [98, 'BEACON', ...sw('lights.beacon'), 'Beacon'],
      [99, 'STROBE', ...sw('lights.strobe'), 'Strobe'],
      [100, 'RECOG lights', ...loc('recog')],
      [101, 'LANDING L', ...sw('lights.landing'), 'Landing lights'],
      [102, 'LANDING R', ...sw('lights.landing')],
      [103, 'TAXI light', ...sw('lights.taxi'), 'Taxi light'],
      [104, 'WING INSP light', ...loc('wingInsp')],
      [105, 'BATTERY', ...sw('electrical.battery'), 'Battery'],
      [106, 'GEN 1', ...sw('electrical.gen1'), 'Gen 1'],
      [107, 'GEN 2', ...sw('electrical.gen2'), 'Gen 2'],
      [108, 'AVIONICS master', ...sw('electrical.avionics'), 'Avionics'],
      [109, 'INVERTER 1', ...loc('inv1', true)],
      [110, 'INVERTER 2', ...loc('inv2', true)],
      [111, 'STBY GYRO PWR', ...loc('stbyGyro', true)],
      [112, 'EMER BUS', ...loc('emerBus')],
      [117, 'IGNITION 1', ...sw('engine1.ign')],
      [118, 'IGNITION 2', ...sw('engine2.ign')],
      [119, 'PITOT HEAT', ...sw('pitotHeat'), 'Pitot heat'],
      [120, 'WINDSHIELD HEAT', ...loc('wshld')],
      [121, 'NACELLE HEAT 1', ...loc('nac1')],
      [122, 'NACELLE HEAT 2', ...loc('nac2')],
      [125, 'JET PUMP 1', ...loc('jet1', true)],
      [126, 'FUEL CROSSFEED', ...sw('fuel.crossfeed'), 'Crossfeed'],
      [127, 'JET PUMP 2', ...loc('jet2', true)],
      [128, 'STBY PUMP 1', ...loc('stby1')],
      [129, 'HYD AUX PUMP', () => !!S.hydraulics?.auxPump, (v) => this.sys.set('hydraulics.auxPump', v)],
      [130, 'STBY PUMP 2', ...loc('stby2')],
      [131, 'WING HEAT', ...loc('wingHeat')], [132, 'STAB HEAT', ...loc('stabHeat')], [133, 'WSHLD DEFOG', ...loc('defog')],
      [134, 'RAM AIR', ...loc('ramAir')], [135, 'CABIN AIR', ...loc('cabAir', true)], [136, 'PRESS AUTO', ...loc('pressAuto', true)],
      [137, 'EMER PRESS', ...loc('emerPress')], [138, 'RECIRC FAN', ...loc('recirc', true)],
    ];
    this.toggles = [];
    for (const [i, label, get, set, guide] of LIST) {
      const e = this._byId(i);
      if (!e) continue;
      const g = new THREE.Group();
      g.matrixAutoUpdate = false;
      g.matrix.makeBasis(RIGHT, UP, N).setPosition(new THREE.Vector3(...e.center).addScaledVector(N, 0.004));
      this.root.add(g);
      const plate = new THREE.Mesh(new THREE.CircleGeometry(0.0048, 12), plateM);
      plate.position.z = -0.0012;
      g.add(plate);
      g.add(new THREE.Mesh(nutG, nutM));
      const bat = new THREE.Group();
      bat.add(new THREE.Mesh(batG, batM));
      const tip = new THREE.Mesh(tipG, batM);
      tip.position.z = 0.011;
      bat.add(tip);
      g.add(bat);
      this.toggles.push({ bat, get, k: get() ? 1 : 0 });
      this._hit(new THREE.Vector3(...e.center).addScaledVector(N, 0.006).toArray(), [0.011, 0.013, 0.02], {
        guide, cursor: 'pointer', label: () => `${label} ${onOff(get())}`, click: () => set(!get()),
      });
    }
  }

  _buttonsKnobs() {
    const sys = this.sys, fm = this.fm;
    const press = (i, label, fn, guide) => this._ctl(i, { guide, cursor: 'pointer', label, click: fn });
    const knob = (i, label, step, guide) => this._ctl(i, {
      guide, cursor: 'ew-resize', label, click: (l, e) => step(l.x > 0 ? 1 : -1, e?.shiftKey), wheel: (s, e) => step(s, e?.shiftKey),
    }, 1.8);
    const S = () => this.st;
    // engine start panel
    press(113, () => `MOTOR 1 START · N2 ${Math.round(this.cockpit._r?.n2?.[0] || 0)}%`, () => sys.press('engine1.start'), 'Engine 1 start');
    press(114, () => `MOTOR 2 START · N2 ${Math.round(this.cockpit._r?.n2?.[1] || 0)}%`, () => sys.press('engine2.start'), 'Engine 2 start');
    press(115, 'STARTER DISENGAGE (marşı kes)', () => { sys.press('engine1.abort'); sys.press('engine2.abort'); });
    press(116, 'IGNITION TEST', () => {});
    for (const i of [123, 44]) this._ctl(i, { cursor: 'pointer', label: 'ANNUNCIATOR TEST (basılı tut)', click: () => (this.lampTest = true), up: () => (this.lampTest = false) });
    for (const i of [124, 45]) press(i, 'MASTER WARN / CAUTION RESET · gear horn sustur', () => { sys.press('gear.hornMute'); this.mwReset = true; });
    press(87, 'Gear warning horn SILENCE', () => sys.press('gear.hornMute'));
    press(88, 'Gear light TEST', () => {});
    // autopilot / flight director mode select (glareshield)
    const ap = (b) => () => sys.press('ap.' + b);
    const apLbl = (b) => () => `AP ${b} · ${this.cockpit._r?.ap?.on ? `${this.cockpit._r.ap.lateral || ''} ${this.cockpit._r.ap.vertical || ''}` : 'OFF'}`;
    for (const [i, b] of [[183, 'AP'], [184, 'HDG'], [185, 'NAV'], [186, 'APR'], [187, 'REV'], [188, 'ALT'], [189, 'UP'], [190, 'DN'], [191, 'ARM'], [192, 'BARO']]) {
      press(i, apLbl(b), ap(b), b === 'AP' ? 'Autopilot' : undefined);
    }
    press(193, 'AP DISCONNECT', ap('DISC'));
    press(199, () => `AP master · ${this.cockpit._r?.ap?.on ? 'ON' : 'OFF'}`, ap('AP'));
    for (const i of [227, 231]) press(i, 'Yoke: AP / TRIM DISCONNECT', ap('DISC'));
    knob(194, () => `Heading bug ${deg3(S().ap.hdgBug)}°`, (s, f) => sys.set('ap.hdgBug', wrap360(S().ap.hdgBug + s * (f ? 10 : 1))), 'Heading bug');
    knob(195, () => `ALT preselect ${Math.round(S().ap.altTarget)} ft`, (s, f) => sys.set('ap.altTarget', clamp(S().ap.altTarget + s * (f ? 1000 : 100), 0, 45000)));
    knob(198, () => `VS hedef ${Math.round(S().ap.vsTarget)} fpm`, (s) => sys.press(s > 0 ? 'ap.UP' : 'ap.DN'));
    // captain / F/O instrument knobs
    for (const i of [20, 27]) knob(i, () => `Altimeter setting ${S().altimeter.baro.toFixed(2)} inHg`,
      (s, f) => sys.set('altimeter.baro', Math.round(clamp(S().altimeter.baro + s * (f ? 0.1 : 0.01), 28.1, 31) * 100) / 100), i === 20 ? 'Altimeter setting' : undefined);
    for (const i of [21, 28]) knob(i, () => `ALT preselect ${Math.round(S().ap.altTarget)} ft`, (s, f) => sys.set('ap.altTarget', clamp(S().ap.altTarget + s * (f ? 1000 : 100), 0, 45000)));
    knob(22, () => `NAV1 CRS ${deg3(S().nav1.obs)}°`, (s, f) => sys.set('nav1.obs', wrap360(S().nav1.obs + s * (f ? 10 : 1))), 'NAV1 OBS');
    knob(29, () => `NAV2 CRS ${deg3(S().nav2.obs)}°`, (s, f) => sys.set('nav2.obs', wrap360(S().nav2.obs + s * (f ? 10 : 1))), 'NAV2 OBS');
    for (const i of [23, 30]) knob(i, () => `Heading bug ${deg3(S().ap.hdgBug)}°`, (s, f) => sys.set('ap.hdgBug', wrap360(S().ap.hdgBug + s * (f ? 10 : 1))));
    for (const i of [24, 25, 31, 32]) knob(i, 'RMI needle source VOR / ADF', () => {});
    for (const i of [19, 26]) knob(i, () => `Vref bug ${this.cockpit._r?.vSpeeds?.vref ?? 125} kt`, () => {});
    knob(94, () => `Panel lights ${Math.round((S().lights.panel || 0) * 100)}%`, (s) => sys.set('lights.panel', clamp((S().lights.panel || 0) + s * 0.1, 0, 1)), 'Panel lights');
    knob(95, 'Flood lights', () => {});
    knob(96, () => `MFD range ${this.cockpit.instruments?.mfd?.range ?? 20} NM`, (s) => {
      const R = [5, 10, 20, 40, 80], m = this.cockpit.instruments?.mfd;
      if (m) m.range = R[clamp(R.indexOf(m.range) + s, 0, R.length - 1)];
    });
    // radio head: top row = COM1 / NAV1 swap, bottom row = transponder mode
    this._ctl(71, {
      guide: 'COM1', cursor: 'pointer', label: () => `COM1 ${S().com1.active.toFixed(3)} ⇄ ${S().com1.standby.toFixed(3)} · NAV1 ${S().nav1.active.toFixed(2)} ⇄ ${S().nav1.standby.toFixed(2)} (sol: COM ⇄ · sağ: NAV ⇄)`,
      click: (l) => sys.press(l.x > 0 ? 'nav1.swap' : 'com1.swap'),
      wheel: (s, e) => sys.set(e?.shiftKey ? 'nav1.standby' : 'com1.standby', (e?.shiftKey ? S().nav1.standby : S().com1.standby) + s * (e?.shiftKey ? 0.05 : 0.025)),
    });
    const MODES = ['OFF', 'SBY', 'ON', 'ALT'];
    this._ctl(72, {
      guide: 'Transponder mode', cursor: 'ew-resize', label: () => `Transponder ${S().xpdr.mode} · ${S().xpdr.code}`,
      click: (l) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(S().xpdr.mode) + (l.x > 0 ? 1 : -1), 0, 3)]),
      wheel: (s) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(S().xpdr.mode) + s, 0, 3)]),
    });
    // pedestal: elevator trim wheel, fuel cutoff levers, parking brake
    this._ctl(209, {
      guide: 'Elevator trim', cursor: 'ns-resize', label: () => `Elevator trim ${((fm.controls.trim || 0) * 100).toFixed(0)}%`,
      wheel: (s) => (fm.controls.trim = clamp((fm.controls.trim || 0) + s * 0.02, -1, 1)),
      click: (l) => (fm.controls.trim = clamp((fm.controls.trim || 0) + (l.y > 0 ? 0.02 : -0.02), -1, 1)),
      drag: (dy) => (fm.controls.trim = clamp((fm.controls.trim || 0) - dy * 0.002, -1, 1)),
    }, 1.6);
    for (const [n, z] of [[1, 0.011], [2, -0.013]]) {
      const path = `engine${n}.fuel`;
      this._hit([-10.285, 2.064, z], [0.012, 0.022, 0.03], {
        guide: `Fuel cutoff ${n}`, cursor: 'pointer', label: () => `Yakıt kesme ${n}: ${this._get(path) ? 'RUN (IDLE)' : 'CUTOFF'}`,
        click: () => sys.set(path, !this._get(path)),
      }, [X, Y, new THREE.Vector3(0, 0, 1)]);
    }
    const pb = this.map.findIndex((e) => /PARKING BRAKE/.test(e.identity));
    if (pb >= 0) this._ctl(pb, { guide: 'Parking brake', cursor: 'pointer', label: () => `Parking brake ${fm.controls.parkingBrake ? 'SET' : 'released'}`, click: () => (fm.controls.parkingBrake = !fm.controls.parkingBrake) }, 2);
  }

  _levers() {
    const sys = this.sys, fm = this.fm;
    // thrust levers (one node for both) + piggyback reversers: rotate about the quadrant pivot below the slot
    this.thr = this._pivot('Main Throttle Handles_40', [-10.315, 2.03, 0]);
    this.rev = this._pivot('Reversers Handles_38', [-10.33, 2.205, 0]);
    this.revArm = this._pivot('Reversers Arm_37', [-10.33, 2.19, 0]);
    this.flap = this._pivot('Console Detail 4_44', [-10.382, 2.135, -0.072]);
    this.spoil = this._pivot('Console Detail 15.001_157', [-10.368, 2.11, 0.069]);
    this.gearKnob = this._pivot('Dash Dial 4.018_204', [-10.463, 2.246, -0.154]);
    this.column = this._pivot('Yolk Shaft_370', [-10.2, 1.69, 0]);
    this.wheelC = this._pivot('Yolk_362', [-10.07, 2.24, 0.287]);
    this.wheelF = this._pivot('Yolk.001_366', [-10.07, 2.24, -0.287]);
    const lever = (center, size, guide, name, getV, setV) => this._hit(center, size, {
      guide, cursor: 'ns-resize', label: () => `${name} ${Math.round(getV() * 100)}% · N1 ${Math.round(this.cockpit._r?.n1?.[0] || 0)} / ${Math.round(this.cockpit._r?.n1?.[1] || 0)}%`,
      drag: (dy) => setV(clamp(getV() - dy / 200, 0, 1)), wheel: (s) => setV(clamp(getV() + s * 0.05, 0, 1)),
      click: (l) => setV(clamp(getV() + (l.y > 0 ? 0.1 : -0.1), 0, 1)),
    }, [X, Y, new THREE.Vector3(0, 0, 1)]);
    lever([-10.315, 2.2, 0], [0.07, 0.08, 0.08], 'Thrust levers', 'Gaz kolları (iki motor)', () => fm.controls.throttle, (v) => { fm.controls.throttle = v; sys.set('engine.throttle', v); });
    const NOTCH = fm.spec?.flapNotches || [0, 0.2, 0.5, 1], FMAX = fm.spec?.flapMaxDeg || 40, last = NOTCH.length - 1;
    const NAMES = NOTCH.map((n) => (n ? `${Math.round(n * FMAX)}°` : 'UP'));
    const fi = () => NOTCH.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(NOTCH[b] - fm.controls.flaps) ? i : b), 0);
    this._hit([-10.382, 2.137, -0.08], [0.05, 0.03, 0.05], {
      guide: 'Flaps', cursor: 'ns-resize', label: () => `Flaps ${NAMES[fi()]} (gerçek ${Math.round((fm.flap || 0) * FMAX)}°)`,
      click: (l) => (fm.controls.flaps = NOTCH[clamp(fi() + (l.y > 0 ? -1 : 1), 0, last)]),
      wheel: (s) => (fm.controls.flaps = NOTCH[clamp(fi() - s, 0, last)]),
      drag: (dy, acc) => { if (Math.abs(acc.y) > 25) { fm.controls.flaps = NOTCH[clamp(fi() + Math.sign(acc.y), 0, last)]; acc.y = 0; } },
    }, [X, Y, new THREE.Vector3(0, 0, 1)]);
    this._hit([-10.368, 2.112, 0.069], [0.05, 0.03, 0.03], {
      guide: 'Speedbrake', cursor: 'pointer', label: () => `Spoiler / speedbrake ${(fm.controls.speedbrake || 0) > 0.5 ? 'EXTEND' : 'RETRACT'}`,
      click: () => (fm.controls.speedbrake = (fm.controls.speedbrake || 0) > 0.5 ? 0 : 1),
    }, [X, Y, new THREE.Vector3(0, 0, 1)]);
    this._hit([-10.463, 2.246, -0.154], [0.022, 0.03, 0.03], {
      guide: 'Gear lever', cursor: 'pointer', label: () => `İniş takımı kolu ${this.st.gear?.handle || ''}${this.cockpit._r?.gear?.locked ? ' (yerde kilitli)' : ''}`,
      click: () => {
        const down = this.st.gear?.handle !== 'UP';
        if (down && fm.onGround) return;
        fm.controls.gear = down ? 0 : 1;
        sys.set('gear.handle', down ? 'UP' : 'DOWN');
      },
    });
  }

  // ---------- annunciators ----------
  _lampTex(text, col) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 80;
    const g = c.getContext('2d');
    g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, 128, 80);
    g.fillStyle = col; g.font = 'bold 26px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const words = text.split(' ');
    if (words.length > 1 && text.length > 7) { g.fillText(words.slice(0, Math.ceil(words.length / 2)).join(' '), 64, 26); g.fillText(words.slice(Math.ceil(words.length / 2)).join(' '), 64, 56); }
    else g.fillText(text, 64, 41);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  _lamp(center, w, h, basis, text, col, cond, lift = 0.0008) {
    const map = this._lampTex(text, col);
    const m = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.3, toneMapped: true });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.matrixAutoUpdate = false;
    const nrm = basis[2];
    mesh.matrix.makeBasis(...basis).setPosition(new THREE.Vector3(...center).addScaledVector(nrm, lift));
    this.root.add(mesh);
    this.lamps.push({ m, cond, base: 0.04 });
    return mesh;
  }
  _annunciators() {
    const A = (k) => (r) => !!r.annunciators?.[k];
    const RED = '#ff3b2f', AMB = '#ffb020', GRN = '#3dff6a', WHT = '#f2f2f2', BLU = '#5ac8ff';
    // glareshield panel: cells face aft (+X), text runs to the pilot's right (−Z)
    const GB = [new THREE.Vector3(0, 0, -1), Y, X];
    const GS = {
      147: ['MSTR WARN', RED, A('masterWarning')], 148: ['L GEN', AMB, A('gen1')], 149: ['L OIL PRESS', RED, A('oilPress1')],
      150: ['L FUEL LO', AMB, A('lowFuelL')], 151: ['L START', WHT, A('start1')], 152: ['L IGN', WHT, A('ign1')],
      153: ['L REV UNLK', AMB, A('rev1')], 154: ['SPOILER', BLU, A('spoilers')], 155: ['GEAR UNSAFE', RED, A('gearUnsafe')],
      156: ['STALL', RED, A('stall')], 157: ['R REV UNLK', AMB, A('rev2')], 158: ['R IGN', WHT, A('ign2')],
      159: ['R START', WHT, A('start2')], 160: ['R FUEL LO', AMB, A('lowFuelR')], 161: ['R OIL PRESS', RED, A('oilPress2')],
      162: ['R GEN', AMB, A('gen2')], 163: ['MSTR CAUT', AMB, A('masterCaution')],
      164: ['LOW VOLTS', AMB, A('lowVolts')], 165: ['BATT OFF', AMB, (r) => r.powered && !this.st.electrical.battery],
      166: ['HYD PRESS', AMB, A('hydPress')], 167: ['FUEL IMBAL', AMB, A('fuelImbalance')], 168: ['XFEED', BLU, A('crossfeed')],
      169: ['PITOT HT', GRN, A('pitotHeat')], 170: ['L REV DEPLOY', GRN, A('rev1Deployed')], 171: ['OVERSPEED', RED, A('overspeed')],
      172: ['AP', GRN, (r) => r.powered && !!r.ap?.on], 173: ['GEAR HORN', RED, A('gearHorn')], 174: ['R REV DEPLOY', GRN, A('rev2Deployed')],
      175: ['FLAP OVSP', AMB, (r) => r.powered && !!r.flapOverspeed], 176: ['GEAR OVSP', AMB, (r) => r.powered && !!r.gearOverspeed],
      177: ['PITOT ICE', AMB, (r) => r.powered && !!r.pitotIce], 178: ['AVIONICS OFF', AMB, (r) => r.powered && !r.avionicsPowered],
      179: ['L START FAIL', RED, (r) => r.powered && !!r.engines?.[0]?.startFail], 180: ['R START FAIL', RED, (r) => r.powered && !!r.engines?.[1]?.startFail],
    };
    for (const [i, [t, col, cond]] of Object.entries(GS)) {
      const e = this._byId(+i);
      if (!e) continue;
      this._lamp([e.center[0] + e.size[0] / 2, e.center[1], e.center[2]], e.size[2] * 0.92, e.size[1] * 0.9, GB, t, col, cond, 0.0006);
    }
    // panel-mounted lamps (panel frame)
    const PB = [RIGHT, UP, N];
    const P = (i, t, col, cond, w, h) => {
      const e = this._byId(i);
      if (e) this._lamp(e.center, w ?? Math.min(e.size[2], 0.016), h ?? Math.min(e.size[1], 0.012), PB, t, col, cond, 0.004);
    };
    P(35, 'WARN', RED, A('masterWarning'), 0.007, 0.006); P(36, 'CAUT', AMB, A('masterCaution'), 0.007, 0.006);
    P(37, 'O', BLU, (r) => !!r.markers?.outer, 0.006, 0.006); P(38, 'M', AMB, (r) => !!r.markers?.middle, 0.006, 0.006); P(39, 'I', WHT, (r) => !!r.markers?.inner, 0.006, 0.006);
    P(40, 'MSTR WARN', RED, A('masterWarning')); P(41, 'MSTR CAUT', AMB, A('masterCaution'));
    P(42, 'MKR', BLU, (r) => !!(r.markers?.outer || r.markers?.middle || r.markers?.inner)); P(43, 'STALL', RED, A('stall'));
    P(46, 'SPOILERS', BLU, A('spoilers')); P(47, 'XFEED', BLU, A('crossfeed')); P(48, 'GEAR UNSAFE', RED, A('gearUnsafe')); P(49, 'OVSPD', RED, A('overspeed'));
    P(74, 'UNLK', AMB, A('rev1'), 0.009, 0.006); P(75, 'DEPL', GRN, A('rev1Deployed'), 0.009, 0.006); P(76, 'ARM', WHT, (r) => r.powered && (r.reverse || 0) > 0, 0.009, 0.006);
    P(77, 'UNLK', AMB, A('rev2'), 0.009, 0.006); P(78, 'DEPL', GRN, A('rev2Deployed'), 0.009, 0.006); P(79, 'ARM', WHT, (r) => r.powered && (r.reverse || 0) > 0, 0.009, 0.006);
    P(89, 'IGN', AMB, A('ign1'), 0.005, 0.005); P(90, 'ST', AMB, A('start1'), 0.005, 0.005); P(91, 'ST', AMB, A('start2'), 0.005, 0.005); P(92, 'IGN', AMB, A('ign2'), 0.005, 0.005);
    // gear: three greens (round dots) + the red unsafe cap
    [83, 84, 85].forEach((i, k) => {
      const e = this._byId(i);
      if (!e) return;
      const m = new THREE.MeshStandardMaterial({ color: 0x0b2a10, emissive: 0x3dff6a, emissiveIntensity: 0, roughness: 0.3 });
      const d = new THREE.Mesh(new THREE.CircleGeometry(0.0022, 16), m);
      d.matrixAutoUpdate = false;
      d.matrix.makeBasis(RIGHT, UP, N).setPosition(new THREE.Vector3(...e.center).addScaledVector(N, 0.0012));
      this.root.add(d);
      this.lamps.push({ m, cond: (r) => !!r.gear?.green?.[k], base: 0 });
    });
    // AP mode strips above both ADIs: lateral / vertical mode text
    for (const i of [33, 34]) {
      const e = this._byId(i);
      if (!e) continue;
      const c = document.createElement('canvas'); c.width = 512; c.height = 96;
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 1, roughness: 0.3 });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.042, 0.0085), m);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.makeBasis(RIGHT, UP, N).setPosition(new THREE.Vector3(...e.center).addScaledVector(N, 0.0045));
      this.root.add(mesh);
      (this.apStrips ||= []).push({ c, t, last: '' });
    }
  }

  // ---------- per frame ----------
  update(dt, r, light) {
    const st = this.st, c = this.fm.controls;
    for (const s of this.toggles) {
      s.k += ((s.get() ? 1 : 0) - s.k) * Math.min(1, dt * 18);
      s.bat.rotation.x = (-0.45 + 0.9 * s.k) * -1; // up = ON
    }
    // rotations about model axes (+Z rotation tips a lever's top forward, −X; +X is the fore-aft axis), slides in metres
    const rot = (g, axis, a) => g && g.quaternion.setFromAxisAngle(g.userData.ax[axis], a);
    const slide = (g, axis, d) => g && g.position.copy(g.userData.base).addScaledVector(g.userData.mv[axis], d);
    rot(this.thr, 'Z', -0.15 + (c.throttle || 0) * 0.5); // idle aft … full forward
    rot(this.rev, 'Z', -(r?.reverse || 0) * 0.9); // reverser handles lift up / back
    rot(this.revArm, 'Z', -(r?.reverse || 0) * 0.5);
    slide(this.flap, 'X', (c.flaps || 0) * 0.03); // flap lever: UP forward, 40° aft
    slide(this.spoil, 'X', ((this.fm.speedbrakePos ?? c.speedbrake) || 0) * 0.022);
    slide(this.gearKnob, 'Y', st.gear?.handle === 'UP' ? 0.012 : 0);
    rot(this.column, 'Z', -(c.pitch || 0) * 0.12); // S / pull (+pitch): column top comes aft, toward the pilot
    for (const w of [this.wheelC, this.wheelF]) rot(w, 'X', -(c.roll || 0) * 0.8); // D / right roll: wheel turns clockwise
    // lamps: on = bright, test = all on, off = faint (lens visible)
    const pw = !!r?.powered;
    for (const L of this.lamps) {
      const on = r && ((this.lampTest && pw) || L.cond(r));
      L.m.emissiveIntensity = on ? 1.6 : L.base;
    }
    if (this.apStrips && r) {
      const a = r.ap || {};
      const txt = pw && a.on ? `AP  ${a.lateral || ''}  ${a.vertical || ''}  ${a.armed || ''}` : pw ? 'FD' : '';
      for (const s of this.apStrips) {
        if (txt === s.last) continue;
        s.last = txt;
        const g = s.c.getContext('2d');
        g.fillStyle = '#050605'; g.fillRect(0, 0, 512, 96);
        g.fillStyle = '#3dff6a'; g.font = 'bold 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(txt, 256, 50);
        s.t.needsUpdate = true;
      }
    }
  }
}
