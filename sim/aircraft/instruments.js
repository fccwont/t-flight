// Steam gauges for the C172SP panel: static canvas faces + real 3D needles/cards that move every frame.
import * as THREE from 'three';
import { DEG, clamp } from './geom.js';
import * as F from './faces.js';

export const PZ = -0.98; // panel surface z (body frame); panel faces +Z (toward the pilot)
const R = 0.0375; // 3 1/8" instrument face radius
export const LAYOUT = {
  asi: [-0.375, 0.305], ai: [-0.28, 0.305], alt: [-0.185, 0.305],
  tc: [-0.375, 0.205], dg: [-0.28, 0.205], vsi: [-0.185, 0.205],
  vor1: [-0.085, 0.305], vor2: [-0.085, 0.205], adf: [-0.085, 0.105], tach: [-0.375, 0.105], blank: [-0.185, 0.105],
  clock: [-0.47, 0.348], cluster: [-0.505, 0.075, -0.435, 0.31], ann: [-0.28, 0.376, 0.17, 0.019],
};
export const GAUGE_R = R;
export const CLOCK_R = 0.026;

const ease = (cur, target, dt, k) => cur + (target - cur) * (1 - Math.exp(-dt * k));
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

export function buildInstruments(K) {
  const hi = K.Q.level !== 'low';
  const S = K.Q.level === 'high' ? 512 : K.Q.level === 'medium' ? 384 : 256;
  const updaters = [];
  const tex = (cv, alpha = false) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    void alpha;
    return t;
  };
  // face material: lit + emissive markings for night backlight
  const faceMat = (cv, { transparent = false, alphaTest = 0 } = {}) => {
    const t = tex(cv);
    const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0x000000, roughness: 0.8, metalness: 0, transparent, alphaTest, envMapIntensity: 0.5 });
    K.setup(m);
    K.backlit.push(m);
    return m;
  };
  const M = K.mats;
  const stat = (m) => { m.userData.static = true; return m; };
  const circle = (r, seg = hi ? 48 : 28) => new THREE.CircleGeometry(r, seg);

  // generic dial (recessed face behind the panel hole, bezel ring, glass)
  function dial(x, y, r, faceCv, { glass = true } = {}) {
    const g = new THREE.Group();
    g.position.set(x, y, PZ);
    K.panel.add(g);
    const wall = new THREE.CylinderGeometry(r + 0.0022, r + 0.0022, 0.0135, hi ? 40 : 24, 1, true);
    wall.rotateX(Math.PI / 2);
    wall.translate(0, 0, -0.0066);
    g.add(stat(new THREE.Mesh(wall, M.gaugeWall)));
    let fm = null;
    if (faceCv) {
      fm = new THREE.Mesh(circle(r + 0.0022), faceMat(faceCv));
      fm.position.z = -0.0128;
      g.add(fm);
    }
    const ring = stat(new THREE.Mesh(new THREE.RingGeometry(r + 0.0018, r + 0.0062, hi ? 48 : 28), M.bezel));
    ring.position.z = 0.0006;
    g.add(ring);
    if (glass) {
      const gl = stat(new THREE.Mesh(circle(r + 0.002), M.gaugeGlass));
      gl.position.z = -0.0016;
      gl.renderOrder = 4;
      g.add(gl);
    }
    return { g, face: fm };
  }
  // needle (pointing +Y), lit white + backlight
  function needle(len, w, tail = 0.15, mat = M.needle, z = -0.0105) {
    const sh = new THREE.Shape();
    sh.moveTo(-w * 0.5, -tail);
    sh.lineTo(w * 0.5, -tail);
    sh.lineTo(w * 0.32, len * 0.86);
    sh.lineTo(0, len);
    sh.lineTo(-w * 0.32, len * 0.86);
    sh.closePath();
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat);
    m.position.z = z;
    return m;
  }
  const hub = (r, z = -0.0095) => {
    const h = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.003, 16).rotateX(Math.PI / 2), M.needleHub);
    h.position.z = z;
    return stat(h);
  };
  // layer quad with its own canvas (cards, overlays)
  function layer(cv, r, z, { alphaTest = 0.4 } = {}) {
    const m = new THREE.Mesh(circle(r), faceMat(cv, { alphaTest }));
    m.position.z = z;
    return m;
  }
  // knob on the bezel corner
  function knob(parent, lx, ly, r = 0.0072, len = 0.013, mat = M.knob) {
    const k = new THREE.Group();
    k.position.set(lx, ly, 0);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.04, len, hi ? 20 : 12).rotateX(Math.PI / 2).translate(0, 0, len / 2), mat);
    k.add(body);
    parent.add(k);
    return k;
  }

  // ---------------- ASI ----------------
  {
    const [x, y] = LAYOUT.asi;
    const d = dial(x, y, R, F.face(S, F.drawASI));
    const n = needle(R * 0.9, 0.0028, 0.008);
    d.g.add(n, hub(0.004));
    let v = 0;
    updaters.push((dt, r) => { v = ease(v, r.ias || 0, dt, 6); n.rotation.z = -F.asiAngle(v) * DEG; });
  }
  // ---------------- Attitude indicator ----------------
  {
    const [x, y] = LAYOUT.ai;
    const d = dial(x, y, R, null);
    const bc = F.canvas(S / 2, S * 1.5);
    F.drawAIBall(bc);
    const ballTex = tex(bc);
    ballTex.matrixAutoUpdate = false;
    const ballMat = new THREE.MeshStandardMaterial({ map: ballTex, emissiveMap: ballTex, emissive: 0, roughness: 0.6, envMapIntensity: 0.5 });
    K.setup(ballMat); K.backlit.push(ballMat);
    const ball = new THREE.Mesh(circle(R * 0.78), ballMat);
    ball.position.z = -0.0128;
    const ring = layer(F.face(S, F.drawAIRing, { clear: true }), R + 0.002, -0.0118);
    const over = layer(F.face(S, F.drawAIOverlay, { clear: true }), R + 0.002, -0.006);
    d.g.add(ball, ring, over);
    const k = knob(d.g, 0, -R - 0.002, 0.0055, 0.01); // cage knob
    void k;
    let p = 0, b = 0;
    const k1 = 50 / 60 * 0.78 / 0.78, k2 = 50 / 180;
    updaters.push((dt, r) => {
      p = ease(p, clamp(r.pitch || 0, -40, 40), dt, 8);
      b = ease(b, r.bank || 0, dt, 8);
      ring.rotation.z = b * DEG;
      const th = -b * DEG, c = Math.cos(th), s = Math.sin(th);
      ballTex.matrix.set(k1 * c, -k1 * s, 0.5 - 0.5 * k1 * (c - s), k2 * s, k2 * c, 0.5 + p / 180 - 0.5 * k2 * (s + c), 0, 0, 1);
    });
  }
  // ---------------- Altimeter ----------------
  {
    const [x, y] = LAYOUT.alt;
    const fc = F.face(S, F.drawALT);
    const d = dial(x, y, R, null);
    const faceM = new THREE.Mesh(circle(R + 0.0022), faceMat(fc, { alphaTest: 0.5 }));
    faceM.position.z = -0.0128;
    d.g.add(faceM);
    const kc = F.canvas(128, 64);
    F.drawKollsman(kc, 29.92);
    const kt = tex(kc);
    const kMat = new THREE.MeshStandardMaterial({ map: kt, emissiveMap: kt, emissive: 0, roughness: 0.7 });
    K.setup(kMat); K.backlit.push(kMat);
    const kw = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.42, R * 0.2), kMat);
    kw.position.set(R * 0.32, 0, -0.0133);
    d.g.add(kw);
    const n100 = needle(R * 0.92, 0.0024, 0.008);
    const n1000 = needle(R * 0.58, 0.0042, 0.006, M.needle, -0.0108);
    const n10k = needle(R * 0.98, 0.0012, 0.0, M.needle, -0.0112);
    const tri = new THREE.Mesh(new THREE.ConeGeometry(0.0028, 0.005, 3).translate(0, R * 0.9, 0), M.needle);
    tri.position.z = -0.0112;
    n10k.add(tri);
    tri.position.z = 0;
    d.g.add(n10k, n1000, n100, hub(0.0042, -0.0098));
    const kb = knob(d.g, -0.032, -0.032);
    let baroShown = 0, alt = 0;
    updaters.push((dt, r) => {
      alt = ease(alt, r.altitude || 0, dt, 5);
      n100.rotation.z = -((alt % 1000) / 1000) * Math.PI * 2;
      n1000.rotation.z = -((alt % 10000) / 10000) * Math.PI * 2;
      n10k.rotation.z = -((alt % 100000) / 100000) * Math.PI * 2;
      const baro = K.get('altimeter.baro', 29.92);
      if (baro !== baroShown) { baroShown = baro; F.drawKollsman(kc, baro); kt.needsUpdate = true; kb.rotation.z = -baro * 40; }
    });
    K.knobControl(d.g, -0.032, -0.032, 0.0085, {
      label: () => `Altimeter setting ${K.get('altimeter.baro', 29.92).toFixed(2)} inHg`,
      step: (s, fast) => K.set('altimeter.baro', Math.round(clamp(K.get('altimeter.baro', 29.92) + s * (fast ? 0.1 : 0.01), 28.1, 31.0) * 100) / 100),
    });
  }
  // ---------------- Turn coordinator ----------------
  {
    const [x, y] = LAYOUT.tc;
    const d = dial(x, y, R, F.face(S, F.drawTC));
    const plane = layer(F.face(S / 2, F.drawTCPlane, { clear: true }), R * 0.98, -0.0095, { alphaTest: 0.5 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 12, 8), M.ball);
    ball.position.z = -0.0118;
    d.g.add(plane, ball);
    let tr = 0, sl = 0;
    updaters.push((dt, r) => {
      tr = ease(tr, clamp((r.turnRate || 0) / 3, -1.6, 1.6), dt, 5);
      sl = ease(sl, clamp(-(r.slip || 0) * 4.5, -1, 1), dt, 4);
      plane.rotation.z = -tr * 20 * DEG;
      const phi = sl * 10.5 * DEG;
      ball.position.x = (245 * Math.sin(phi) * R) / 100;
      ball.position.y = -((-190 + 245 * Math.cos(phi)) * R) / 100;
    });
  }
  // ---------------- Heading indicator ----------------
  {
    const [x, y] = LAYOUT.dg;
    const d = dial(x, y, R, null);
    const card = layer(F.face(S, F.drawDGCard, { clear: true }), R + 0.001, -0.0126, { alphaTest: 0 });
    const bug = new THREE.Mesh(new THREE.ShapeGeometry(bugShape()), M.bug);
    bug.position.z = -0.0118;
    const bugPivot = new THREE.Group();
    bugPivot.add(bug);
    bug.position.y = R * 0.9;
    const over = layer(F.face(S, F.drawDGOverlay, { clear: true }), R + 0.002, -0.0075);
    d.g.add(card, bugPivot, over);
    const kL = knob(d.g, -0.032, -0.032), kR = knob(d.g, 0.032, -0.032, 0.0072, 0.013, M.knobOrange);
    let h = 0;
    updaters.push((dt, r) => {
      const target = r.heading ?? 0;
      h += wrap180(target - h) * (1 - Math.exp(-dt * 6));
      card.rotation.z = h * DEG;
      bugPivot.rotation.z = (h - K.get('ap.hdgBug', 0)) * DEG;
      kL.rotation.z = -K.get('dg.offset', 0) * 0.3;
      kR.rotation.z = -K.get('ap.hdgBug', 0) * 0.3;
    });
    const norm = (a) => ((Math.round(a) % 360) + 360) % 360;
    K.knobControl(d.g, -0.032, -0.032, 0.0085, {
      label: () => `Heading indicator set (DG) ${Math.round(((K.readouts.heading ?? 0) + 360) % 360)}°`,
      step: (s, fast) => K.set('dg.offset', ((K.get('dg.offset', 0) + s * (fast ? 10 : 1)) % 360 + 360) % 360),
    });
    K.knobControl(d.g, 0.032, -0.032, 0.0085, {
      label: () => `Heading bug ${String(norm(K.get('ap.hdgBug', 0))).padStart(3, '0')}°`,
      step: (s, fast) => K.set('ap.hdgBug', norm(K.get('ap.hdgBug', 0) + s * (fast ? 10 : 1))),
    });
  }
  // ---------------- VSI ----------------
  {
    const [x, y] = LAYOUT.vsi;
    const d = dial(x, y, R, F.face(S, F.drawVSI));
    const n = needle(R * 0.9, 0.0028, 0.008);
    d.g.add(n, hub(0.004));
    let v = 0;
    updaters.push((dt, r) => { v = ease(v, r.vsi || 0, dt, 3); n.rotation.z = -F.vsiAngle(v) * DEG; });
  }
  // ---------------- VOR heads ----------------
  for (const [key, gs] of [['vor1', true], ['vor2', false]]) {
    const nav = key === 'vor1' ? 'nav1' : 'nav2';
    const [x, y] = LAYOUT[key];
    const d = dial(x, y, R, F.face(S, (g) => F.drawVORFace(g, gs)));
    const ring = layer(F.face(S, F.drawOBSRing, { clear: true }), R + 0.0015, -0.0122, { alphaTest: 0.5 });
    const lub = new THREE.Mesh(new THREE.ConeGeometry(0.0028, 0.006, 3).rotateZ(Math.PI).translate(0, R * 0.98, -0.009), M.lubber);
    // CDI needle hinged above the face (long vertical bar)
    const cdiPivot = new THREE.Group();
    cdiPivot.position.set(0, R * 1.35, -0.0098);
    const cdi = new THREE.Mesh(new THREE.BoxGeometry(0.0016, R * 2.0, 0.0006).translate(0, -R * 1.25, 0), M.needle);
    cdiPivot.add(cdi);
    d.g.add(ring, lub, cdiPivot);
    let gsPivot = null;
    if (gs) {
      gsPivot = new THREE.Group();
      gsPivot.position.set(-R * 1.35, 0, -0.0094);
      gsPivot.add(new THREE.Mesh(new THREE.BoxGeometry(R * 2.0, 0.0016, 0.0006).translate(R * 1.25, 0, 0), M.needle));
      d.g.add(gsPivot);
    }
    // flags
    const fc = F.canvas(64, 24);
    const ft = tex(fc);
    const fMat = new THREE.MeshStandardMaterial({ map: ft, emissiveMap: ft, emissive: 0, roughness: 0.7 });
    K.setup(fMat); K.backlit.push(fMat);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.4, R * 0.14), fMat);
    flag.position.set(0, -R * 0.25, -0.0124);
    d.g.add(flag);
    const navFlag = (() => {
      const c = F.canvas(64, 24); F.drawFlag(c, 'NAV');
      const m = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.42, R * 0.18), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.6 }));
      K.setup(m.material);
      m.position.set(-R * 0.42, R * 0.32, -0.0112);
      m.rotation.z = 0.25;
      d.g.add(m);
      return m;
    })();
    let gsFlag = null;
    if (gs) {
      const c = F.canvas(48, 24); F.drawFlag(c, 'GS');
      gsFlag = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.3, R * 0.16), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.6 }));
      K.setup(gsFlag.material);
      gsFlag.position.set(R * 0.6, R * 0.25, -0.0112);
      d.g.add(gsFlag);
    }
    const kb = knob(d.g, -0.032, -0.032);
    let cd = 0, gv = 0, shown = '';
    updaters.push((dt, r) => {
      const n = r[nav] || {};
      const valid = !!n.valid;
      cd = ease(cd, valid ? clamp(n.cdi || 0, -1, 1) : 0, dt, 4);
      cdiPivot.rotation.z = cd * 15 * DEG;
      if (gsPivot) {
        gv = ease(gv, n.gsValid ? clamp(n.gs || 0, -1, 1) : 0, dt, 4);
        gsPivot.rotation.z = gv * 15 * DEG;
        gsFlag.visible = !n.gsValid;
      }
      const obs = K.get(nav + '.obs', 0);
      ring.rotation.z = obs * DEG;
      kb.rotation.z = -obs * DEG * 2;
      navFlag.visible = !valid;
      const tf = valid ? n.toFrom : 'OFF';
      if (tf !== shown) { shown = tf; F.drawFlag(fc, 'tofr', tf); ft.needsUpdate = true; }
    });
    K.knobControl(d.g, -0.032, -0.032, 0.0085, {
      label: () => `${nav.toUpperCase()} OBS ${String(Math.round(K.get(nav + '.obs', 0)) % 360).padStart(3, '0')}°`,
      step: (s, fast) => K.set(nav + '.obs', (((Math.round(K.get(nav + '.obs', 0)) + s * (fast ? 10 : 1)) % 360) + 360) % 360),
    });
  }
  // ---------------- ADF indicator ----------------
  {
    const [x, y] = LAYOUT.adf;
    const d = dial(x, y, R, F.face(S, F.drawLubber));
    const card = layer(F.face(S, F.drawADFCard, { clear: true }), R * 0.97, -0.0122, { alphaTest: 0 });
    const lub = layer(F.face(S, F.drawLubber, { clear: true }), R + 0.002, -0.0075);
    const n = needle(R * 0.88, 0.003, R * 0.75, M.needleYellow);
    d.g.add(card, lub, n, hub(0.0042, -0.0095));
    const kb = knob(d.g, -0.032, -0.032);
    let b = 0;
    updaters.push((dt, r) => {
      const a = r.adf || {};
      const target = a.valid ? a.bearing || 0 : 90;
      b += wrap180(target - b) * (1 - Math.exp(-dt * 2.5));
      n.rotation.z = -b * DEG;
      const c = K.get('adf.card', 0);
      card.rotation.z = c * DEG;
      kb.rotation.z = -c * DEG * 2;
    });
    K.knobControl(d.g, -0.032, -0.032, 0.0085, {
      label: () => `ADF card ${String(Math.round(K.get('adf.card', 0))).padStart(3, '0')}°`,
      step: (s, fast) => K.set('adf.card', (((Math.round(K.get('adf.card', 0)) + s * (fast ? 10 : 1)) % 360) + 360) % 360),
    });
  }
  // ---------------- Tachometer ----------------
  {
    const [x, y] = LAYOUT.tach;
    const d = dial(x, y, R, F.face(S, F.drawTach));
    const n = needle(R * 0.9, 0.0028, 0.008);
    d.g.add(n, hub(0.004));
    let v = 0;
    updaters.push((dt, r) => { v = ease(v, r.rpm || 0, dt, 5); n.rotation.z = -F.tachAngle(v) * DEG; });
  }
  // ---------------- blank cover (row 3 left) ----------------
  {
    const [x, y] = LAYOUT.blank;
    const d = dial(x, y, R, F.face(S / 2, (g) => {
      // cover plate with the Hobbs hour meter
      g.fillStyle = '#232427'; g.fillRect(-100, -100, 200, 200);
      g.fillStyle = '#050505'; g.fillRect(-46, -14, 92, 28);
      F.seg7(g, '01527', -40, -10, 20, '#e8e8e8');
      F.text(g, 'HOURS', 0, 28, 10, '#bbb', 'bold');
      F.text(g, 'HOBBS', 0, -30, 10, '#bbb', 'bold');
    }), { glass: false });
    void d;
  }
  // ---------------- Engine cluster ----------------
  {
    const [x0, y0, x1, y1] = LAYOUT.cluster;
    const w = x1 - x0, h = y1 - y0;
    const cc = F.canvas(S / 2, Math.round((S / 2) * (h / w)));
    F.drawCluster(cc);
    const g = new THREE.Group();
    g.position.set((x0 + x1) / 2, (y0 + y1) / 2, PZ);
    K.panel.add(g);
    const faceM = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat(cc));
    faceM.position.z = -0.008;
    const box = new THREE.BoxGeometry(w + 0.004, h + 0.004, 0.009, 1, 1, 1);
    box.translate(0, 0, -0.0045);
    const glassM = stat(new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.gaugeGlass));
    glassM.position.z = -0.0012;
    g.add(faceM, glassM);
    const frame = stat(new THREE.Mesh(new THREE.PlaneGeometry(w + 0.008, h + 0.008), M.bezel));
    frame.position.z = -0.0085;
    g.add(frame);
    const rows = F.CLUSTER_ROWS.length, rh = h / rows;
    const ns = [];
    for (let i = 0; i < rows; i++) {
      for (const side of [-1, 1]) {
        const px = side < 0 ? -w / 2 + w * 0.09 : w / 2 - w * 0.09;
        const py = h / 2 - i * rh - rh * 0.8;
        const n = needle(w * 0.34, 0.0018, 0.003);
        n.position.set(px, py, -0.0065);
        const piv = stat(new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.002, 10).rotateX(Math.PI / 2), M.needleHub));
        piv.position.set(px, py, -0.006);
        g.add(n, piv);
        ns.push({ n, side, v: 0 });
      }
    }
    const fr = (v, a, b) => clamp((v - a) / (b - a), 0, 1);
    const vals = new Float32Array(8);
    updaters.push((dt, r) => {
      vals[0] = fr(r.fuelLeft ?? 0, 0, 26); vals[1] = fr(r.fuelRight ?? 0, 0, 26);
      vals[2] = fr(r.egt ?? 0, 1000, 1700); vals[3] = fr(r.fuelFlow ?? 0, 0, 19);
      vals[4] = fr(r.oilTemp ?? 0, 75, 250); vals[5] = fr(r.oilPress ?? 0, 0, 115);
      vals[6] = fr(r.suction ?? 0, 3, 7); vals[7] = fr(r.amps ?? 0, -60, 60);
      ns.forEach((o, i) => {
        o.v = ease(o.v, vals[i], dt, 3);
        // needle points +Y: rotate to horizontal-inward at f=0, vertical at f=1
        o.n.rotation.z = o.side < 0 ? -(1 - o.v) * Math.PI / 2 : (1 - o.v) * Math.PI / 2;
      });
    });
  }
  // ---------------- Annunciator panel ----------------
  {
    const [x, y, w, h] = LAYOUT.ann;
    const ac = F.canvas(512, 56);
    const at = tex(ac);
    const m = new THREE.MeshBasicMaterial({ map: at, toneMapped: true });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.position.set(x, y, PZ + 0.0008);
    K.panel.add(mesh);
    let key = -1;
    let test = false;
    const NONE = {};
    updaters.push((dt, r) => {
      const a = r.annunciators || NONE;
      const pw = K.powered;
      let k = (pw ? 1 : 0) | (test ? 2 : 0);
      for (let i = 0; i < F.ANN.length; i++) if (a[F.ANN[i][0]]) k |= 4 << i;
      if (k !== key) {
        key = k;
        const st = test ? Object.fromEntries(F.ANN.map(([n]) => [n, true])) : a;
        F.drawAnnunciator(ac, st, pw);
        at.needsUpdate = true;
      }
    });
    // test switch
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, 0.006).translate(0, 0, 0.003), M.toggle);
    sw.position.set(x + w / 2 + 0.014, y, PZ);
    K.panel.add(sw);
    K.addControl({
      pos: [x + w / 2 + 0.014, y, PZ + 0.004], size: [0.016, 0.02, 0.012],
      label: () => 'Annunciator TEST (hold)', cursor: 'pointer',
      down: () => { test = true; sw.rotation.x = -0.3; }, up: () => { test = false; sw.rotation.x = 0; },
    });
  }
  // ---------------- Digital clock / OAT / volts (Davtron-style) ----------------
  {
    const [x, y] = LAYOUT.clock;
    const r0 = CLOCK_R;
    const d = dial(x, y, r0, F.face(S / 2, (g) => { F.text(g, 'OAT  VOLTS', 0, -64, 11, '#ccc', 'bold'); F.text(g, 'SEL     CTL', 0, 66, 11, '#ccc', 'bold'); }));
    const lc = F.canvas(256, 128);
    const lt = tex(lc);
    const lm = new THREE.MeshBasicMaterial({ map: lt });
    const lcd = new THREE.Mesh(new THREE.PlaneGeometry(r0 * 1.5, r0 * 0.75), lm);
    lcd.position.z = -0.012;
    d.g.add(lcd);
    let mode = 0, last = '', et = 0, etRun = false;
    const btn = (lx, ly, name, act) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.004, 10).rotateX(Math.PI / 2).translate(0, 0, -0.008), M.button);
      b.position.set(lx, ly, 0);
      d.g.add(b);
      K.addControl({ pos: [x + lx, y + ly, PZ - 0.004], size: [0.009, 0.009, 0.012], label: () => name, cursor: 'pointer', click: act });
    };
    btn(-r0 * 0.55, r0 * 0.62, 'Clock: OAT / VOLTS', () => (mode = (mode + 1) % 2));
    btn(-r0 * 0.35, -r0 * 0.66, 'Clock: SELECT (elapsed timer)', () => { etRun = !etRun; });
    btn(r0 * 0.35, -r0 * 0.66, 'Clock: CONTROL (reset timer)', () => { et = 0; etRun = false; });
    let acc = 1;
    updaters.push((dt, r) => {
      if (etRun) et += dt;
      acc += dt;
      if (acc < 0.5) return; // the LCD only needs refreshing twice a second
      acc = 0;
      const pw = (r.volts ?? 0) > 8 || K.get('electrical.battery', false);
      const now = new Date();
      const top = mode === 0 ? `${(r.volts ?? 0).toFixed(1)}E` : `${Math.round(r.oat ?? 15)}C`;
      const bot = etRun || et > 0 ? `${String(Math.floor(et / 60) % 60).padStart(2, '0')}.${String(Math.floor(et) % 60).padStart(2, '0')}` : `${String(now.getHours()).padStart(2, '0')}.${String(now.getMinutes()).padStart(2, '0')}`;
      const k = pw ? top + '|' + bot : 'off';
      if (k !== last) {
        last = k;
        const g = lc.getContext('2d');
        g.fillStyle = '#5c6a55'; g.fillRect(0, 0, 256, 128);
        if (pw) {
          F.seg7(g, top.padStart(5, ' '), 40, 10, 46, '#121810', 'rgba(0,0,0,0.05)');
          F.seg7(g, bot, 52, 68, 48, '#121810', 'rgba(0,0,0,0.05)');
          g.fillStyle = '#121810'; g.font = `bold 13px ${F.FONT}`; g.fillText(mode === 0 ? 'VOLTS' : 'OAT', 8, 20);
          g.fillText(etRun || et > 0 ? 'ET' : 'LT', 8, 100);
        }
        lt.needsUpdate = true;
      }
      lm.color.setScalar(pw ? 0.9 + 0.6 * K.panelLight : 0.35);
    });
  }

  return {
    update(dt, r) { for (const u of updaters) u(dt, r); },
  };
}

function bugShape() {
  const s = new THREE.Shape();
  const w = 0.0045, h = 0.0045;
  s.moveTo(-w, 0); s.lineTo(-w, h); s.lineTo(-w * 0.35, h); s.lineTo(0, h * 0.45); s.lineTo(w * 0.35, h); s.lineTo(w, h); s.lineTo(w, 0); s.closePath();
  return s;
}
