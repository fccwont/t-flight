// Live instruments for the Learjet 35A dash (lj35Cockpit.js): canvas faces + needle meshes laid over the model's
// own (static) instrument faces. Positions: lj35_dashmap.json index → face circle (centre, radius) measured on the
// model (the main dials share the panel plane n = (0.9555, 0.2949, 0); in-plane right = −Z, up = n × right).
// Face units follow faces.js: radius 100, angles clockwise from 12 o'clock.
import * as THREE from 'three';
import * as F from '../faces.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { drawJetASI, jetAsiAngle, drawJetVSI, jetVsiAngle, drawJetAIBall, drawJetAIRing, drawJetAIOverlay } from './jetFaces.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const ease = (v, t, dt, k) => v + (t - v) * Math.min(1, dt * k);
const N = new THREE.Vector3(0.9555, 0.2949, 0).normalize();
const RIGHT = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3().crossVectors(N, RIGHT); // (−0.2949, 0.9555, 0)

// measured face circles (model space): [x, y, z, R]
const DIALS = {
  asiC: [-10.495, 2.3421, 0.3227, 0.0274], adiC: [-10.5011, 2.3663, 0.2324, 0.0385], altC: [-10.5016, 2.3683, 0.1375, 0.031],
  vsiC: [-10.4806, 2.2949, 0.1382, 0.0274], hsiC: [-10.4737, 2.2762, 0.2326, 0.0262], rmiC: [-10.4752, 2.2781, 0.3225, 0.0276],
  clkC: [-10.4864, 2.3135, 0.3825, 0.0182],
  asiF: [-10.5054, 2.3759, -0.1425, 0.0274], adiF: [-10.5038, 2.3716, -0.2291, 0.0385], altF: [-10.4926, 2.3422, -0.3162, 0.031],
  vsiF: [-10.4717, 2.27, -0.3157, 0.0274], hsiF: [-10.4754, 2.2857, -0.2286, 0.0262], rmiF: [-10.4834, 2.3088, -0.1431, 0.0276],
  clkF: [-10.4758, 2.279, -0.381, 0.0182],
  mfd: [-10.4682, 2.2834, 0.0557, 0.0541], radio: [-10.4679, 2.2814, -0.0471, 0.0484],
};
// centre engine / systems stack (dashmap 52–68): face plane (most aft dial vertices) + circle, measured on the glb
const SMALL = {
  n1L: [-10.5303, 2.4555, 0.0801, 0.0124], n1R: [-10.5303, 2.4555, 0.049, 0.0125], ff: [-10.5303, 2.4555, 0.0171, 0.0125],
  ittL: [-10.5214, 2.4266, 0.0798, 0.0124], ittR: [-10.5214, 2.4266, 0.0488, 0.0125], oilP: [-10.521, 2.4253, 0.0169, 0.0125],
  n2L: [-10.5116, 2.3949, 0.0801, 0.0124], n2R: [-10.5116, 2.3949, 0.049, 0.0125], oilT: [-10.5116, 2.3949, 0.0171, 0.0125],
  fuelQ: [-10.5267, 2.4495, -0.0127, 0.0077], hyd: [-10.5222, 2.435, -0.0128, 0.0078], volt: [-10.5309, 2.4534, -0.0415, 0.0115],
  amp1: [-10.5309, 2.4533, -0.0625, 0.0121], amp2: [-10.5309, 2.4534, -0.0835, 0.0115], cabAlt: [-10.5249, 2.434, -0.0415, 0.0115],
  cabDp: [-10.5249, 2.434, -0.0625, 0.0121], o2: [-10.5249, 2.434, -0.0835, 0.0116],
};

function tex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class Lj35Instruments {
  constructor(parent) {
    this.group = new THREE.Group();
    this.group.name = 'lj35-instruments';
    parent.add(this.group);
    this.mats = [];
    this.updaters = [];
    this._t = 0;
    this._build();
  }

  // material that shows the face in cabin light and glows with the panel backlight
  _mat(map, { transparent = false, alphaTest = 0, color = 0xffffff } = {}) {
    const m = new THREE.MeshStandardMaterial({ map, color, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.55, metalness: 0, transparent, alphaTest, depthWrite: !transparent });
    this.mats.push(m);
    return m;
  }
  _frame([x, y, z], lift = 0.0012) {
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    const p = new THREE.Vector3(x, y, z).addScaledVector(N, lift);
    g.matrix.makeBasis(RIGHT, UP, N).setPosition(p);
    this.group.add(g);
    return g;
  }
  _disc(g, r, mat, z = 0) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 48), mat);
    m.position.z = z;
    g.add(m);
    return m;
  }
  // tapered needle pointing +Y from the pivot; returns setter(angleDeg clockwise)
  _needle(g, len, w, { tail = 0, z = 0.0006, color = 0xf4f4f4, hub = true } = {}) {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, -tail); s.lineTo(w / 2, -tail); s.lineTo(w * 0.28, len * 0.94); s.lineTo(0, len); s.lineTo(-w * 0.28, len * 0.94); s.closePath();
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.15, roughness: 0.4 });
    this.mats.push(mat);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(s), mat);
    m.position.z = z;
    g.add(m);
    if (hub) { const hb = new THREE.Mesh(new THREE.CircleGeometry(w * 1.1, 16), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4 })); hb.position.z = z + 0.0002; g.add(hb); }
    return (a) => { m.rotation.z = -a * DEG; };
  }
  _face(g, R, draw, size = 512) { return this._disc(g, R, this._mat(tex(F.face(size, draw)))); }

  _build() {
    for (const side of ['C', 'F']) {
      const nav = side === 'C' ? 'nav1' : 'nav2';
      this._asi(DIALS['asi' + side]);
      this._adi(DIALS['adi' + side]);
      this._alt(DIALS['alt' + side]);
      this._vsi(DIALS['vsi' + side]);
      this._hsi(DIALS['hsi' + side], nav);
      this._rmi(DIALS['rmi' + side], nav);
      this._clock(DIALS['clk' + side], side === 'F');
    }
    this._engines();
    this._mfd(DIALS.mfd);
    this._radio(DIALS.radio);
  }

  _asi(d) {
    const g = this._frame(d), R = d[3];
    this._face(g, R, drawJetASI);
    const set = this._needle(g, R * 0.88, R * 0.075, { tail: R * 0.18 });
    let v = 0;
    this.updaters.push((dt, r) => { v = ease(v, r.ias || 0, dt, 6); set(jetAsiAngle(v)); });
  }
  _adi(d) {
    const g = this._frame(d), R = d[3], LS = 512;
    const bc = F.canvas(LS / 2, LS * 1.5);
    drawJetAIBall(bc);
    const ballTex = tex(bc);
    ballTex.matrixAutoUpdate = false;
    this._disc(g, R * 0.8, this._mat(ballTex), 0.0001);
    const ring = this._disc(g, R, this._mat(tex(F.face(LS, drawJetAIRing, { clear: true })), { transparent: true }), 0.0004);
    this._disc(g, R, this._mat(tex(F.face(LS, drawJetAIOverlay, { clear: true })), { transparent: true }), 0.0008);
    let p = 0, b = 0;
    const k1 = 50 / 60, k2 = 50 / 180;
    this.updaters.push((dt, r) => {
      p = ease(p, clamp(r.pitch || 0, -40, 40), dt, 8);
      b = ease(b, r.bank || 0, dt, 8);
      ring.rotation.z = b * DEG;
      const th = -b * DEG, c = Math.cos(th), sn = Math.sin(th);
      ballTex.matrix.set(k1 * c, -k1 * sn, 0.5 - 0.5 * k1 * (c - sn), k2 * sn, k2 * c, 0.5 + p / 180 - 0.5 * k2 * (sn + c), 0, 0, 1);
    });
  }
  _alt(d) {
    const g = this._frame(d), R = d[3];
    const kc = F.canvas(256, 128);
    F.drawKollsman(kc, 29.92);
    const kt = tex(kc);
    const kw = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.42, R * 0.22), this._mat(kt));
    kw.position.set(R * 0.32, 0, -0.0003);
    g.add(kw);
    this._disc(g, R, this._mat(tex(F.face(512, F.drawALT)), { alphaTest: 0.5 }));
    const n10k = this._needle(g, R * 0.97, R * 0.03, { z: 0.0005, hub: false });
    const n1000 = this._needle(g, R * 0.58, R * 0.12, { tail: R * 0.1, z: 0.0007, hub: false });
    const n100 = this._needle(g, R * 0.92, R * 0.07, { tail: R * 0.2, z: 0.0009 });
    let alt = 0, shown = 0;
    this.updaters.push((dt, r, st) => {
      alt = ease(alt, r.altitude || 0, dt, 5);
      n100(((alt % 1000) / 1000) * 360);
      n1000(((alt % 10000) / 10000) * 360);
      n10k(((alt % 100000) / 100000) * 360);
      const baro = st.altimeter?.baro ?? 29.92;
      if (baro !== shown) { shown = baro; F.drawKollsman(kc, baro); kt.needsUpdate = true; }
    });
  }
  _vsi(d) {
    const g = this._frame(d), R = d[3];
    this._face(g, R, drawJetVSI);
    const set = this._needle(g, R * 0.88, R * 0.075, { tail: R * 0.18 });
    let v = 0;
    this.updaters.push((dt, r) => { v = ease(v, r.vsi || 0, dt, 3); set(jetVsiAngle(v)); });
  }
  // HSI: rotating compass card, heading bug, course arrow with deviation bar, GS pointer, NAV flag
  _hsi(d, nav) {
    const g = this._frame(d), R = d[3];
    const card = this._disc(g, R * 0.95, this._mat(tex(F.face(512, F.drawDGCard))));
    const bug = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.16, R * 0.08), new THREE.MeshStandardMaterial({ color: 0xff8a1a, emissive: 0xff8a1a, emissiveIntensity: 0.3 }));
    const bugPiv = new THREE.Group(); bugPiv.position.z = 0.0003; bug.position.y = R * 0.9; bugPiv.add(bug); g.add(bugPiv);
    const crs = new THREE.Group(); crs.position.z = 0.0005; g.add(crs);
    const yel = new THREE.MeshStandardMaterial({ color: 0xffd21a, emissive: 0xffd21a, emissiveIntensity: 0.3, roughness: 0.4 });
    const arrowS = new THREE.Shape();
    arrowS.moveTo(0, R * 0.82); arrowS.lineTo(R * 0.08, R * 0.66); arrowS.lineTo(R * 0.025, R * 0.66); arrowS.lineTo(R * 0.025, R * 0.3);
    arrowS.lineTo(-R * 0.025, R * 0.3); arrowS.lineTo(-R * 0.025, R * 0.66); arrowS.lineTo(-R * 0.08, R * 0.66); arrowS.closePath();
    crs.add(new THREE.Mesh(new THREE.ShapeGeometry(arrowS), yel));
    const tailM = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.05, R * 0.5), yel); tailM.position.y = -R * 0.55; crs.add(tailM);
    const dev = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.05, R * 0.56), yel); dev.position.z = 0.0001; crs.add(dev);
    for (const i of [-2, -1, 1, 2]) { const dot = new THREE.Mesh(new THREE.CircleGeometry(R * 0.03, 10), new THREE.MeshBasicMaterial({ color: 0xf2f2f2 })); dot.position.x = i * R * 0.17; crs.add(dot); }
    this._disc(g, R, this._mat(tex(F.face(512, F.drawDGOverlay, { clear: true })), { transparent: true }), 0.0009);
    const gsP = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.1, R * 0.06), new THREE.MeshStandardMaterial({ color: 0x40e060, emissive: 0x40e060, emissiveIntensity: 0.4 }));
    gsP.position.set(R * 0.72, 0, 0.001); g.add(gsP);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.28, R * 0.12), new THREE.MeshBasicMaterial({ color: 0xd42020 }));
    flag.position.set(-R * 0.42, R * 0.32, 0.0011); g.add(flag);
    let h = 0, cd = 0, gs = 0;
    this.updaters.push((dt, r, st) => {
      const hd = r.heading || 0;
      h += ((((hd - h) % 360) + 540) % 360 - 180) * Math.min(1, dt * 6);
      card.rotation.z = h * DEG;
      bugPiv.rotation.z = -((st.ap?.hdgBug ?? 0) - h) * DEG;
      const obs = st[nav]?.obs ?? 0, N1 = r[nav] || {};
      crs.rotation.z = -(obs - h) * DEG;
      cd = ease(cd, N1.valid ? clamp(N1.cdi || 0, -1, 1) : 0, dt, 4);
      dev.position.x = cd * R * 0.34;
      gs = ease(gs, N1.gsValid ? clamp(N1.gs || 0, -1, 1) : 0, dt, 4);
      gsP.position.y = gs * R * 0.4;
      gsP.visible = !!N1.gsValid;
      flag.visible = !N1.valid;
    });
  }
  // RMI: card + needle 1 (single bar, NAV) + needle 2 (double bar, ADF)
  _rmi(d, nav) {
    const g = this._frame(d), R = d[3];
    const card = this._disc(g, R * 0.95, this._mat(tex(F.face(512, F.drawDGCard))));
    this._disc(g, R, this._mat(tex(F.face(512, F.drawLubber, { clear: true })), { transparent: true }), 0.0003);
    const n1 = this._needle(g, R * 0.86, R * 0.07, { tail: R * 0.86, z: 0.0006, color: 0x5ad06a, hub: false });
    const n2 = this._needle(g, R * 0.8, R * 0.11, { tail: R * 0.8, z: 0.0008, color: 0xf2f2f2 });
    let h = 0, a1 = 90, a2 = 90;
    this.updaters.push((dt, r) => {
      const hd = r.heading || 0;
      h += ((((hd - h) % 360) + 540) % 360 - 180) * Math.min(1, dt * 6);
      card.rotation.z = h * DEG;
      const N1 = r[nav] || {};
      const t1 = N1.valid && N1.radial != null && !N1.isLoc ? wrap360(N1.radial + 180 - (r.trueHeading ?? hd)) : 90;
      const t2 = r.adf?.valid ? r.adf.bearing : 90;
      a1 += ((((t1 - a1) % 360) + 540) % 360 - 180) * Math.min(1, dt * 3);
      a2 += ((((t2 - a2) % 360) + 540) % 360 - 180) * Math.min(1, dt * 3);
      n1(a1); n2(a2);
    });
  }
  _clock(d, fo) {
    const g = this._frame(d), R = d[3];
    const c = F.canvas(256, 256), t = tex(c), gc = c.getContext('2d');
    this._disc(g, R, this._mat(t));
    let last = '';
    const draw = (txt, sub) => {
      gc.fillStyle = '#16181b'; gc.fillRect(0, 0, 256, 256);
      gc.fillStyle = '#0b1310'; gc.fillRect(40, 84, 176, 80);
      F.seg7(gc, txt, 48, 98, 52, '#8fe6ff', '#1a2a2e');
      gc.fillStyle = '#c8c8c8'; gc.font = 'bold 20px Arial'; gc.textAlign = 'center';
      gc.fillText(sub, 128, 196); gc.fillText(fo ? 'F/O' : 'CAPT', 128, 62);
    };
    this.updaters.push((dt, r) => {
      const dd = new Date(), el = r.clock?.elapsed || 0;
      const txt = r.clock?.running && !fo ? `${String(Math.floor(el / 60) % 100).padStart(2, '0')}:${String(Math.floor(el % 60)).padStart(2, '0')}`
        : `${String(dd.getUTCHours()).padStart(2, '0')}:${String(dd.getUTCMinutes()).padStart(2, '0')}`;
      if (txt !== last) { last = txt; draw(txt, r.clock?.running && !fo ? 'ET' : 'UTC'); t.needsUpdate = true; }
    });
  }

  // generic small round gauge: scale arc a0..a1 (deg), values v0..v1, coloured bands, one or two needles
  _small(d, o) {
    const g = this._frame(d, 0.0015), R = d[3];
    const ang = (v) => o.a0 + ((clamp(v, o.v0, o.v1) - o.v0) / (o.v1 - o.v0)) * (o.a1 - o.a0);
    this._face(g, R, (gg) => {
      for (const [b0, b1, col] of o.bands || []) F.band(gg, ang(b0), ang(b1), 80, 94, col);
      for (const v of o.marks) F.tick(gg, ang(v), 76, 96, 4);
      for (const [v, l] of o.labels || []) F.num(gg, l, ang(v), 56, 22);
      if (o.red != null) F.tick(gg, ang(o.red), 70, 99, 6, '#e1261c');
      F.text(gg, o.title, 0, o.dual ? 34 : 30, 19, '#e8e8e8', 'bold');
      if (o.unit) F.text(gg, o.unit, 0, 56, 14, '#bbb');
    }, 256);
    const s1 = this._needle(g, R * 0.85, R * 0.14, { tail: R * 0.15, color: o.dual ? 0xf4f4f4 : 0xf4f4f4 });
    const s2 = o.dual ? this._needle(g, R * 0.72, R * 0.12, { tail: R * 0.1, z: 0.0008, color: 0xffb020, hub: false }) : null;
    let a = o.v0, b = o.v0;
    this.updaters.push((dt, r, st) => {
      const v = o.get(r, st);
      a = ease(a, Array.isArray(v) ? v[0] : v, dt, 4); s1(ang(a));
      if (s2) { b = ease(b, v[1], dt, 4); s2(ang(b)); }
    });
  }
  _engines() {
    const pw = (r, v) => (r.powered ? v : 0);
    const S = SMALL, G = '#18a83a', Y = '#f2c40c', Rd = '#e1261c';
    const pct = { v0: 0, v1: 110, a0: -135, a1: 135, marks: [0, 20, 40, 60, 80, 100], labels: [[0, '0'], [50, '5'], [100, '10']], bands: [[20, 100, G]], red: 103 };
    this._small(S.n1L, { ...pct, title: 'N1', unit: '% 1', get: (r) => pw(r, r.n1?.[0] || 0) });
    this._small(S.n1R, { ...pct, title: 'N1', unit: '% 2', get: (r) => pw(r, r.n1?.[1] || 0) });
    this._small(S.n2L, { ...pct, title: 'N2', unit: '% 1', get: (r) => pw(r, r.n2?.[0] || 0) });
    this._small(S.n2R, { ...pct, title: 'N2', unit: '% 2', get: (r) => pw(r, r.n2?.[1] || 0) });
    const itt = { v0: 0, v1: 1000, a0: -135, a1: 135, marks: [0, 200, 400, 600, 800, 1000], labels: [[0, '0'], [500, '5'], [1000, '10']], bands: [[300, 860, G], [860, 907, Y]], red: 907 };
    this._small(S.ittL, { ...itt, title: 'ITT', unit: '°C 1', get: (r) => pw(r, r.itt?.[0] || 0) });
    this._small(S.ittR, { ...itt, title: 'ITT', unit: '°C 2', get: (r) => pw(r, r.itt?.[1] || 0) });
    this._small(S.ff, { v0: 0, v1: 1500, a0: -135, a1: 135, marks: [0, 300, 600, 900, 1200, 1500], labels: [[0, '0'], [600, '6'], [1200, '12']], title: 'FF', unit: 'PPH', dual: true,
      get: (r) => [pw(r, r.fuelFlowPph?.[0] || 0), pw(r, r.fuelFlowPph?.[1] || 0)] });
    this._small(S.oilP, { v0: 0, v1: 80, a0: -135, a1: 135, marks: [0, 20, 40, 60, 80], labels: [[0, '0'], [40, '40'], [80, '80']], bands: [[38, 46, G], [25, 38, Y]], title: 'OIL', unit: 'PSI', dual: true,
      get: (r) => { const o = r.oilPress; return Array.isArray(o) ? [o[0], o[1]] : [pw(r, o || 0), pw(r, o || 0)]; } });
    this._small(S.oilT, { v0: 0, v1: 150, a0: -135, a1: 135, marks: [0, 50, 100, 150], labels: [[0, '0'], [100, '100']], bands: [[30, 127, G]], red: 140, title: 'OIL', unit: '°C', dual: true,
      get: (r) => [pw(r, r.oilTempC?.[0] || 0), pw(r, r.oilTempC?.[1] || 0)] });
    this._small(S.fuelQ, { v0: 0, v1: 3000, a0: -120, a1: 120, marks: [0, 1000, 2000, 3000], labels: [[0, '0'], [3000, '3']], title: 'FUEL', dual: true,
      get: (r) => [pw(r, r.fuelLeftLbs || 0), pw(r, r.fuelRightLbs || 0)] });
    this._small(S.hyd, { v0: 0, v1: 2000, a0: -120, a1: 120, marks: [0, 1000, 2000], labels: [[0, '0'], [2000, '2']], bands: [[1350, 1600, G]], title: 'HYD', get: (r) => r.hydPress || 0 });
    this._small(S.volt, { v0: 0, v1: 32, a0: -120, a1: 120, marks: [0, 8, 16, 24, 32], labels: [[0, '0'], [32, '32']], bands: [[24, 29, G]], title: 'VOLT', get: (r) => r.volts || 0 });
    for (const [k, i] of [['amp1', 0], ['amp2', 1]]) {
      this._small(S[k], { v0: 0, v1: 400, a0: -120, a1: 120, marks: [0, 100, 200, 300, 400], labels: [[0, '0'], [400, '4']], title: `GEN ${i + 1}`, unit: 'AMP', get: (r) => Math.abs(r.genAmps?.[i] || 0) });
    }
    // pressurisation: cabin altitude follows the schedule (8000 ft max), ΔP from ambient
    const cab = (r) => Math.min(8000, Math.max(0, (r.altitude || 0) * 0.18));
    const dp = (r) => { const p = (h) => 14.7 * Math.pow(1 - 6.875e-6 * h, 5.256); return clamp(p(cab(r)) - p(r.altitude || 0), 0, 9); };
    this._small(S.cabAlt, { v0: 0, v1: 30000, a0: -120, a1: 120, marks: [0, 10000, 20000, 30000], labels: [[0, '0'], [10000, '10'], [30000, '30']], title: 'CAB ALT', get: (r) => cab(r) });
    this._small(S.cabDp, { v0: 0, v1: 10, a0: -120, a1: 120, marks: [0, 5, 10], labels: [[0, '0'], [10, '10']], bands: [[0, 8.9, G]], red: 9.4, title: 'ΔP', unit: 'PSI', get: (r) => dp(r) });
    this._small(S.o2, { v0: 0, v1: 2000, a0: -120, a1: 120, marks: [0, 1000, 2000], labels: [[0, '0'], [2000, '2']], bands: [[1500, 1850, G]], title: 'O2', get: () => 1780 });
  }

  // centre MFD (in place of the weather radar): heading-up nav map, range rings, airports, NAV1 course line
  _mfd(d) {
    const g = this._frame(d, 0.0016), R = d[3];
    const W = 512, c = F.canvas(W, W), t = tex(c), gc = c.getContext('2d');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.45, R * 1.45), this._mat(t));
    g.add(m);
    this.mfd = { c, t, gc, range: 20, acc: 0 };
  }
  drawMfd(r, st, world, fm) {
    const M = this.mfd, g = M.gc, W = M.c.width, cx = W / 2, cy = W * 0.78, px = (W * 0.62) / M.range; // px per NM
    g.fillStyle = '#000'; g.fillRect(0, 0, W, W);
    if (!r.avionicsPowered) { M.t.needsUpdate = true; return; }
    const hdg = r.heading || 0, th = (r.trueHeading ?? hdg) * DEG;
    g.save(); g.translate(cx, cy);
    g.strokeStyle = '#2f8f9f'; g.lineWidth = 2;
    for (const k of [0.5, 1]) { g.beginPath(); g.arc(0, 0, M.range * px * k, Math.PI * 1.05, Math.PI * 1.95); g.stroke(); }
    g.fillStyle = '#7fd8e6'; g.font = 'bold 22px Arial'; g.textAlign = 'center';
    g.fillText(String(M.range / 2), -M.range * px * 0.5 * 0.75, -M.range * px * 0.5 * 0.62);
    // compass arc ticks
    g.strokeStyle = '#f2f2f2'; g.lineWidth = 2;
    for (let a = 0; a < 360; a += 10) {
      const rel = (a - hdg) * DEG; if (Math.cos(rel) < 0.2) continue;
      const r0 = M.range * px, r1 = r0 + (a % 30 ? 10 : 18);
      g.beginPath(); g.moveTo(Math.sin(rel) * r0, -Math.cos(rel) * r0); g.lineTo(Math.sin(rel) * r1, -Math.cos(rel) * r1); g.stroke();
      if (a % 30 === 0) { g.fillStyle = '#f2f2f2'; g.font = 'bold 20px Arial'; g.fillText(String(a / 10), Math.sin(rel) * (r1 + 16), -Math.cos(rel) * (r1 + 16) + 7); }
    }
    // airports (world, true north) → heading-up
    const NM = 1852, x0 = fm.pos[0], z0 = fm.pos[2];
    for (const a of world?.airports || []) {
      const dx = (a.x - x0) / NM, dn = -(a.z - z0) / NM;
      const e = dx * Math.cos(th) - dn * Math.sin(th), nn = dx * Math.sin(th) + dn * Math.cos(th);
      const X = e * px, Y = -nn * px;
      if (Math.hypot(X, Y) > M.range * px * 1.05) continue;
      g.strokeStyle = '#41d4ff'; g.lineWidth = 3; g.beginPath(); g.arc(X, Y, 9, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#41d4ff'; g.font = 'bold 18px Arial'; g.fillText(a.id, X, Y - 14);
    }
    // own aircraft
    g.fillStyle = '#f2f2f2'; g.beginPath(); g.moveTo(0, -14); g.lineTo(9, 10); g.lineTo(-9, 10); g.closePath(); g.fill();
    g.restore();
    g.fillStyle = '#41ff7a'; g.font = 'bold 26px Arial'; g.textAlign = 'left';
    g.fillText(`HDG ${String(Math.round(wrap360(hdg))).padStart(3, '0')}`, 18, 36);
    g.textAlign = 'right'; g.fillText(`GS ${Math.round(r.gs || 0)}`, W - 18, 36);
    g.fillStyle = '#ff60ff'; g.textAlign = 'left';
    const n1 = r.nav1 || {};
    g.fillText(n1.valid ? `NAV1 ${n1.ident || ''} ${n1.dme != null ? n1.dme.toFixed(1) + ' NM' : ''}` : 'NAV1 ---', 18, W - 20);
    g.fillStyle = '#7fd8e6'; g.textAlign = 'right'; g.fillText(`RNG ${M.range}`, W - 18, W - 20);
    M.t.needsUpdate = true;
  }

  // centre radio head display: COM1 / NAV1 active + standby, XPDR code / mode
  _radio(d) {
    const g = this._frame(d, 0.0016), R = d[3];
    const W = 512, c = F.canvas(W, W * 0.8), t = tex(c), gc = c.getContext('2d');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.55, R * 1.24), this._mat(t));
    g.add(m);
    this.radio = { c, t, gc, last: '' };
  }
  drawRadio(r, st) {
    const D = this.radio, g = D.gc, W = D.c.width, H = D.c.height;
    const on = r.avionicsPowered;
    const key = on ? `${st.com1.active}${st.com1.standby}${st.nav1.active}${st.nav1.standby}${st.xpdr.code}${r.xpdr?.mode}${r.xpdr?.reply}` : 'off';
    if (key === D.last) return;
    D.last = key;
    g.fillStyle = '#050505'; g.fillRect(0, 0, W, H);
    if (on) {
      const row = (y, lab, a, s, dec) => {
        g.fillStyle = '#8a8a8a'; g.font = 'bold 26px Arial'; g.textAlign = 'left'; g.fillText(lab, 16, y);
        F.seg7(g, a.toFixed(dec), 90, y - 40, 46, '#ffb020', '#2a1a05');
        F.seg7(g, s.toFixed(dec), 300, y - 40, 46, '#c07a10', '#2a1a05');
      };
      row(80, 'COM', st.com1.active, st.com1.standby, 3);
      row(180, 'NAV', st.nav1.active, st.nav1.standby, 2);
      g.fillStyle = '#8a8a8a'; g.font = 'bold 26px Arial'; g.fillText('XPDR', 16, 290);
      F.seg7(g, String(st.xpdr.code).padStart(4, '0'), 120, 250, 46, '#ffb020', '#2a1a05');
      g.fillStyle = r.xpdr?.reply ? '#ffb020' : '#ffb02088'; g.fillText(r.xpdr?.mode || 'OFF', 330, 290);
      if (r.xpdr?.reply) { g.fillStyle = '#ffb020'; g.fillText('R', 460, 290); }
    }
    D.t.needsUpdate = true;
  }

  // display glass for lj35Look.js: ONE merged geometry (instruments group space) — a disc per dial, a rectangle per
  // screen, ~3 mm in front of the faces / needles
  glassGeometry() {
    const geos = [], m = new THREE.Matrix4(), p = new THREE.Vector3();
    const add = (d, geo, lift) => { p.set(d[0], d[1], d[2]).addScaledVector(N, lift); geos.push(geo.applyMatrix4(m.makeBasis(RIGHT, UP, N).setPosition(p))); };
    for (const [k, d] of Object.entries(DIALS)) {
      const R = d[3];
      add(d, k === 'mfd' ? new THREE.PlaneGeometry(R * 1.45, R * 1.45) : k === 'radio' ? new THREE.PlaneGeometry(R * 1.55, R * 1.24) : new THREE.CircleGeometry(R * 1.03, 40), 0.0032);
    }
    for (const d of Object.values(SMALL)) add(d, new THREE.CircleGeometry(d[3] * 1.05, 24), 0.0028);
    return mergeGeometries(geos.map((g) => g.toNonIndexed()));
  }

  update(dt, r, st, light, ctx) {
    if (!r) return;
    for (const u of this.updaters) u(dt, r, st);
    const glow = 0.08 + light * 0.6; // backlit markings, not glowing discs (0.9 bloomed the white faces to grey)
    for (const m of this.mats) m.emissiveIntensity = m.color.getHex() === 0xffffff ? glow : 0.1 + light * 0.4;
    this._t += dt;
    if (this._t > 0.2) {
      this._t = 0;
      this.drawMfd(r, st, ctx.world, ctx.fm);
      this.drawRadio(r, st);
    }
  }
}
