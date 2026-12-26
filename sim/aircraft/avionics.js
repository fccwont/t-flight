// Avionics stack: KMA-26 audio panel, 2× KX-155 NAV/COM, KAP-140 autopilot, KR-87 ADF, KT-76C transponder.
// Faceplates are canvas textures; displays are separate canvases redrawn only when their content changes.
import * as THREE from 'three';
import { clamp, merge } from './geom.js';
import * as F from './faces.js';
import { PZ } from './instruments.js';

export const STACK = { x: 0.08, w: 0.158 };
const UNITS = [
  ['audio', 0.395, 0.027],
  ['nc1', 0.366, 0.044],
  ['nc2', 0.32, 0.044],
  ['ap', 0.274, 0.03],
  ['adf', 0.242, 0.038],
  ['xpdr', 0.202, 0.038],
];
const AMBER = '#ffa024', GHOST = 'rgba(255,150,40,0.06)';
const mm = (v) => v / 1000;

export function buildAvionics(K) {
  const hi = K.Q.level !== 'low';
  const PXM = hi ? 6400 : 3600; // faceplate px per metre
  const M = K.mats;
  const updaters = [];
  const W = STACK.w;
  // rack recess behind the units
  const top = UNITS[0][1], bottom = UNITS[UNITS.length - 1][1] - UNITS[UNITS.length - 1][2];
  const rack = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.006, top - bottom + 0.006), M.bezel);
  rack.userData.static = true;
  rack.position.set(STACK.x, (top + bottom) / 2, PZ + 0.0004);
  K.panel.add(rack);

  const unit = (name) => {
    const [, yTop, h] = UNITS.find((u) => u[0] === name);
    const g = new THREE.Group();
    g.position.set(STACK.x, yTop - h / 2, PZ + 0.0016);
    K.panel.add(g);
    const s = PXM / 1000; // px per mm
    const PH = Math.round(h * PXM); // plate pixels; a 5 mm strip below holds the button-cap graphics
    const cv = F.canvas(Math.round(W * PXM), PH + Math.round(5 * s));
    const ctx = cv.getContext('2d');
    let capX = s;
    // faceplate base
    const grd = ctx.createLinearGradient(0, 0, 0, cv.height);
    grd.addColorStop(0, '#3a3c40'); grd.addColorStop(0.08, '#2c2e31'); grd.addColorStop(0.92, '#26282b'); grd.addColorStop(1, '#16171a');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = '#4a4c50'; ctx.lineWidth = s * 0.6; ctx.strokeRect(s * 0.4, s * 0.4, cv.width - s * 0.8, PH - s * 0.8);
    // helpers in mm relative to unit centre (x right, y up)
    const X = (x) => (x + W * 500) * s, Y = (y) => (h * 500 - y) * s;
    const btnGeos = [];
    const api = {
      g, h, ctx, s, X, Y,
      label(t, x, y, size = 2.2, col = '#e6e6e6', align = 'center', weight = 'bold') { F.text(ctx, t, X(x), Y(y), size * s, col, weight, F.NARROW, align); },
      window(x0, y0, x1, y1) { ctx.fillStyle = '#050505'; ctx.fillRect(X(x0), Y(y1), (x1 - x0) * s, (y1 - y0) * s); ctx.strokeStyle = '#111'; ctx.lineWidth = s * 0.5; ctx.strokeRect(X(x0), Y(y1), (x1 - x0) * s, (y1 - y0) * s); },
      finish() {
        const t = new THREE.CanvasTexture(cv);
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
        const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0, roughness: 0.55, metalness: 0.2 });
        K.setup(m); K.backlit.push(m);
        const pg = new THREE.PlaneGeometry(W, h);
        const puv = pg.attributes.uv;
        for (let i = 0; i < puv.count; i++) puv.setY(i, 1 - (1 - puv.getY(i)) * (PH / cv.height));
        const plate = new THREE.Mesh(merge([pg, ...btnGeos]), m);
        g.add(plate);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(W, h, 0.003).translate(0, 0, -0.0016), M.bezel);
        edge.userData.static = true;
        g.add(edge);
      },
      // display: returns {draw(fn)} ; content drawn into a canvas mapped onto x0..x1, y0..y1 (mm)
      display(x0, y0, x1, y1, res = hi ? 10 : 6) {
        api.window(x0 - 0.6, y0 - 0.6, x1 + 0.6, y1 + 0.6);
        const c = F.canvas(Math.round((x1 - x0) * res), Math.round((y1 - y0) * res));
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        const m = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
        const p = new THREE.Mesh(new THREE.PlaneGeometry(mm(x1 - x0), mm(y1 - y0)), m);
        p.position.set(mm((x0 + x1) / 2), mm((y0 + y1) / 2), 0.0004);
        g.add(p);
        let key = null;
        return {
          c, ctx: c.getContext('2d'), res, mat: m,
          set(k, fn) {
            if (k === key) return;
            key = k;
            const cx = c.getContext('2d');
            cx.fillStyle = '#030303'; cx.fillRect(0, 0, c.width, c.height);
            if (fn) fn(cx, c.width, c.height);
            t.needsUpdate = true;
          },
        };
      },
      // concentric dual knob at (x, y) mm
      knob(x, y, rO = 5.2, rI = 3.4, { single = false } = {}) {
        const kg = new THREE.Group();
        kg.position.set(mm(x), mm(y), 0);
        const o = new THREE.Mesh(new THREE.CylinderGeometry(mm(rO), mm(rO * 1.03), 0.007, hi ? 24 : 14).rotateX(Math.PI / 2).translate(0, 0, 0.0035), M.knob);
        kg.add(o);
        let i = null;
        if (!single) {
          i = new THREE.Mesh(new THREE.CylinderGeometry(mm(rI), mm(rI), 0.006, hi ? 20 : 12).rotateX(Math.PI / 2).translate(0, 0, 0.01), M.knob);
          kg.add(i);
        }
        g.add(kg);
        return { kg, outer: o, inner: i };
      },
      button(x, y, w = 6, hh = 3.4, text = '', mat = null, cap = '') {
        // cap graphic painted into the faceplate canvas; the box's UVs all map onto it
        const pw = w * s, ph = hh * s, x0 = capX, y0 = PH + 0.3 * s;
        capX += pw + s;
        const gr = ctx.createLinearGradient(0, y0, 0, y0 + ph);
        gr.addColorStop(0, '#55575b'); gr.addColorStop(0.25, '#3c3e42'); gr.addColorStop(1, '#2a2b2e');
        ctx.fillStyle = gr; ctx.fillRect(x0, y0, pw, ph);
        ctx.strokeStyle = '#151618'; ctx.lineWidth = s * 0.35; ctx.strokeRect(x0, y0, pw, ph);
        if (cap) F.text(ctx, cap, x0 + pw / 2, y0 + ph / 2 + s * 0.15, Math.min(ph * 0.62, (pw / Math.max(2, cap.length)) * 1.5), '#f0f0ee', 'bold', F.NARROW);
        const bg = new THREE.BoxGeometry(mm(w), mm(hh), 0.003).translate(mm(x), mm(y), 0.0015);
        const uv = bg.attributes.uv, CW = cv.width, CH = cv.height;
        for (let i = 0; i < uv.count; i++) {
          if (i >= 16 && i < 20) uv.setXY(i, (x0 + uv.getX(i) * pw) / CW, 1 - (y0 + (1 - uv.getY(i)) * ph) / CH); // front face: cap graphic
          else uv.setXY(i, (x0 + pw * 0.5) / CW, 1 - (y0 + ph * 0.85) / CH); // sides: plain cap colour
        }
        btnGeos.push(bg);
        if (text) api.label(text, x, y + hh / 2 + 1.6, 1.8);
        return null;
      },
      // world-ish position (cockpit frame) of a unit-local mm point
      at(x, y, z = 0.004) { return [STACK.x + mm(x), g.position.y + mm(y), PZ + 0.0016 + z]; },
    };
    return api;
  };
  const btnCtl = (u, b, x, y, w, h, label, fn) => K.addControl({ pos: u.at(x, y), size: [mm(w + 1.5), mm(h + 1.5), 0.01], label, cursor: 'pointer', click: fn });

  // ---------------- frequency helpers ----------------
  const stepFreq = (f, lo, hiF, outer, innerStep, s) => {
    let mhz = Math.floor(f + 1e-6), khz = Math.round((f - mhz) * 1000);
    if (outer) { mhz += s; if (mhz > hiF) mhz = lo; if (mhz < lo) mhz = hiF; }
    else { khz += s * innerStep; while (khz >= 1000) khz -= 1000; while (khz < 0) khz += 1000; }
    return Math.round((mhz + khz / 1000) * 1000) / 1000;
  };
  const fmtCom = (f) => { const s = (+f || 0).toFixed(3); return s.endsWith('0') ? s.slice(0, -1) : s; };
  const fmtNav = (f) => (+f || 0).toFixed(2);
  const sevenRight = (cx, str, xr, y, h, col = AMBER) => {
    // right-align: measure by drawing offscreen width estimate
    const wch = h * 0.55 + h * 0.22;
    const n = str.replace('.', '').length;
    F.seg7(cx, str, xr - n * wch, y, h, col, GHOST);
  };

  const NONE = {};
  // ---------------- KMA-26 audio panel ----------------
  {
    const on = [false, false, false];
    const u = unit('audio');
    u.label('KMA 26', -72, 9.5, 2, '#bbb', 'left');
    const names = ['COM1', 'COM2', 'BOTH', 'NAV1', 'NAV2', 'ADF', 'DME', 'MKR', 'SPKR'];
    const state = { COM1: true, NAV1: true, MKR: true, SPKR: true };
    names.forEach((n, i) => {
      const x = -44 + i * 11.2;
      const b = u.button(x, -5, 8, 4.4, '', null, n);
      btnCtl(u, b, x, -4, 8, 4.4, () => `Audio ${n} ${state[n] ? 'ON' : 'OFF'}`, () => (state[n] = !state[n]));
    });
    ['O', 'M', 'I'].forEach((t, i) => u.label(t, -71 + i * 6.2, -9.5, 1.8, '#ccc'));
    // indicator lights (button LEDs + marker lamps) on one transparent overlay canvas
    const oc = F.canvas(512, 96), ot = new THREE.CanvasTexture(oc);
    ot.colorSpace = THREE.SRGBColorSpace;
    const ov = new THREE.Mesh(new THREE.PlaneGeometry(W, u.h), new THREE.MeshBasicMaterial({ map: ot, transparent: true, toneMapped: false, depthWrite: false }));
    ov.position.z = 0.0034;
    u.g.add(ov);
    const OX = (x) => ((x + W * 500) / (W * 1000)) * 512, OY = (y) => ((u.h * 500 - y) / (u.h * 1000)) * 96;
    let okey = -1;
    const kn = u.knob(72, -2, 3.6, 2.4, { single: true });
    void kn;
    u.finish();
    updaters.push((dt, r) => {
      const pw = K.avPowered;
      const mkr = r.markers || NONE;
      on[0] = mkr.outer; on[1] = mkr.middle; on[2] = mkr.inner;
      let k = pw ? 1 : 0;
      for (let i = 0; i < names.length; i++) if (state[names[i]]) k |= 2 << i;
      for (let i = 0; i < 3; i++) if (on[i]) k |= 1024 << i;
      if (k === okey) return;
      okey = k;
      const x = oc.getContext('2d');
      x.clearRect(0, 0, 512, 96);
      names.forEach((n, i) => {
        x.fillStyle = pw && state[n] ? '#7dff5a' : 'rgba(20,24,18,0.9)';
        x.fillRect(OX(-44 + i * 11.2) - 6, OY(-0.6) - 2.5, 12, 5);
      });
      ['#3a6bff', '#ffa020', '#ffffff'].forEach((c, i) => {
        x.fillStyle = pw && on[i] ? c : '#161616';
        x.beginPath(); x.arc(OX(-71 + i * 6.2), OY(-3.5), 7, 0, Math.PI * 2); x.fill();
      });
      ot.needsUpdate = true;
    });
  }

  // ---------------- KX-155 NAV/COM × 2 ----------------
  for (const [name, idx] of [['nc1', 1], ['nc2', 2]]) {
    const u = unit(name);
    const com = 'com' + idx, nav = 'nav' + idx;
    u.label('COM', -60, 18.6, 2, '#ddd', 'left');
    u.label('USE', -55, -6.2, 1.7, '#bbb'); u.label('STBY', -26, -6.2, 1.7, '#bbb');
    u.label('NAV', 10, 18.6, 2, '#ddd', 'left');
    u.label('USE', 15, -6.2, 1.7, '#bbb'); u.label('STBY', 44, -6.2, 1.7, '#bbb');
    u.label('KX 155', 74, 18.6, 1.8, '#bbb', 'right');
    const dCom = u.display(-63, 0, -14, 14);
    const dNav = u.display(5, 0, 54, 14);
    const bCom = u.button(-40, -12, 7, 3.6, '', M.button, '⇆');
    const bNav = u.button(30, -12, 7, 3.6, '', M.button, '⇆');
    const vol = u.knob(-72, -12, 3.2, 2, { single: true });
    void vol;
    u.label('PULL', -72, -5.5, 1.5, '#aaa');
    const kc = u.knob(-4.5, -8, 5.4, 3.4);
    const kv = u.knob(66, -8, 5.4, 3.4);
    u.label('PULL ID', 66, 2.5, 1.5, '#aaa');
    u.finish();
    btnCtl(u, bCom, -40, -12, 7, 3.6, () => `${com.toUpperCase()} flip-flop (${fmtCom(K.get(com + '.active'))} ⇆ ${fmtCom(K.get(com + '.standby'))})`, () => K.press(com + '.swap'));
    btnCtl(u, bNav, 30, -12, 7, 3.6, () => `${nav.toUpperCase()} flip-flop (${fmtNav(K.get(nav + '.active'))} ⇆ ${fmtNav(K.get(nav + '.standby'))})`, () => K.press(nav + '.swap'));
    K.dualKnob(u.at(-4.5, -8, 0.006), mm(5.4), 3.4 / 5.4, {
      label: (inner) => `${com.toUpperCase()} standby ${fmtCom(K.get(com + '.standby'))} — ${inner ? 'inner knob: kHz' : 'outer knob: MHz'}`,
      step: (inner, s) => { K.set(com + '.standby', stepFreq(K.get(com + '.standby', 118), 118, 136, !inner, 25, s)); (inner ? kc.inner : kc.outer).rotation.z -= s * 0.3; },
    });
    K.dualKnob(u.at(66, -8, 0.006), mm(5.4), 3.4 / 5.4, {
      label: (inner) => `${nav.toUpperCase()} standby ${fmtNav(K.get(nav + '.standby'))} — ${inner ? 'inner knob: kHz' : 'outer knob: MHz'}`,
      step: (inner, s) => { K.set(nav + '.standby', stepFreq(K.get(nav + '.standby', 108), 108, 117, !inner, 50, s)); (inner ? kv.inner : kv.outer).rotation.z -= s * 0.3; },
    });
    updaters.push(() => {
      const pw = K.avPowered;
      const ca = fmtCom(K.get(com + '.active')), cs = fmtCom(K.get(com + '.standby'));
      const na = fmtNav(K.get(nav + '.active')), ns = fmtNav(K.get(nav + '.standby'));
      dCom.set(pw ? ca + cs : 'off', pw ? (cx, w, h) => { sevenRight(cx, ca, w * 0.47, h * 0.28, h * 0.44); sevenRight(cx, cs, w * 0.97, h * 0.28, h * 0.44); } : null);
      dNav.set(pw ? na + ns : 'off', pw ? (cx, w, h) => { sevenRight(cx, na, w * 0.47, h * 0.28, h * 0.44); sevenRight(cx, ns, w * 0.97, h * 0.28, h * 0.44); } : null);
    });
  }

  // ---------------- KAP-140 autopilot ----------------
  {
    const u = unit('ap');
    u.label('KAP 140', -72, 12, 1.8, '#bbb', 'left');
    const d = u.display(-60, -1.5, 40, 11);
    const btns = [['AP', 'ap.AP'], ['HDG', 'ap.HDG'], ['NAV', 'ap.NAV'], ['APR', 'ap.APR'], ['REV', 'ap.REV'], ['ALT', 'ap.ALT']];
    btns.forEach(([t, cmd], i) => {
      const x = -55 + i * 13.5;
      const b = u.button(x, -9.5, 9, 3.6, '', M.button, t);
      btnCtl(u, b, x, -9.5, 9, 3.6, () => `Autopilot ${t}`, () => K.press(cmd));
    });
    const bu = u.button(46, 5, 5, 4, '', M.button, 'UP');
    const bd = u.button(46, -3, 5, 4, '', M.button, 'DN');
    btnCtl(u, bu, 46, 5, 5, 4, () => `Autopilot UP (VS ${K.get('ap.vsTarget', 0)} fpm)`, () => K.press('ap.UP'));
    btnCtl(u, bd, 46, -3, 5, 4, () => `Autopilot DN (VS ${K.get('ap.vsTarget', 0)} fpm)`, () => K.press('ap.DN'));
    const ba = u.button(56, 6, 6, 3.4, '', M.button, 'ARM');
    const bb = u.button(56, -1, 6, 3.4, '', M.button, 'BARO');
    btnCtl(u, ba, 56, 6, 6, 3.4, () => 'Autopilot ARM (altitude)', () => K.press('ap.ARM'));
    btnCtl(u, bb, 56, -1, 6, 3.4, () => 'Autopilot BARO', () => K.press('ap.BARO'));
    const kn = u.knob(70, -3, 5.4, 3.4);
    u.finish();
    K.dualKnob(u.at(70, -3, 0.006), mm(5.4), 3.4 / 5.4, {
      label: (inner) => `Selected altitude ${K.get('ap.altTarget', 0)} ft — ${inner ? 'inner: 100 ft' : 'outer: 1000 ft'}`,
      step: (inner, s) => { K.set('ap.altTarget', clamp(Math.round(K.get('ap.altTarget', 0) / 100) * 100 + s * (inner ? 100 : 1000), 0, 20000)); (inner ? kn.inner : kn.outer).rotation.z -= s * 0.3; },
    });
    updaters.push((dt, r) => {
      const pw = K.avPowered;
      const ap = r.ap || {};
      const alt = K.get('ap.altTarget', 0), vs = ap.vsTarget ?? K.get('ap.vsTarget', 0);
      const armed = (ap.armed || []).join(',');
      const key = pw ? `${ap.on}|${ap.lateral}|${ap.vertical}|${armed}|${alt}|${vs}` : 'off';
      d.set(key, pw ? (cx, w, h) => {
        cx.fillStyle = AMBER;
        cx.font = `bold ${h * 0.38}px ${F.NARROW}`; cx.textBaseline = 'middle'; cx.textAlign = 'left';
        if (ap.on) cx.fillText('AP', w * 0.01, h * 0.28);
        if (ap.on || ap.lateral) cx.fillText(ap.on ? ap.lateral || 'ROL' : '', w * 0.08, h * 0.3);
        if (ap.on) cx.fillText(ap.vertical || 'VS', w * 0.3, h * 0.3);
        cx.font = `${h * 0.28}px ${F.NARROW}`;
        const arm = (ap.armed || []).filter((a) => a !== 'ALT');
        if (arm.length) cx.fillText(arm.join(' ') + ' ARM', w * 0.08, h * 0.75);
        if ((ap.armed || []).includes('ALT')) cx.fillText('ALT ARM', w * 0.3, h * 0.75);
        const big = ap.on && ap.vertical === 'VS' ? (vs >= 0 ? '+' : '-') + String(Math.abs(vs)) : String(alt);
        sevenRight(cx, big.replace('+', ' '), w * 0.88, h * 0.18, h * 0.62);
        cx.font = `bold ${h * 0.24}px ${F.NARROW}`;
        cx.fillText(ap.on && ap.vertical === 'VS' ? 'FPM' : 'FT', w * 0.895, h * 0.75);
      } : null);
    });
  }

  // ---------------- KR-87 ADF ----------------
  {
    const u = unit('adf');
    u.label('KR 87  ADF', -72, 16, 1.8, '#bbb', 'left');
    const d = u.display(-58, -1, 26, 12);
    const local = { mode: 'ADF', flt: false, et: 0 };
    const names = [['ADF', () => (local.mode = local.mode === 'ADF' ? 'ANT' : 'ADF')], ['BFO', () => {}], ['FRQ', () => K.press('adf.swap')], ['FLT/ET', () => (local.flt = !local.flt)], ['SET/RST', () => (local.et = 0)]];
    names.forEach(([t, fn], i) => {
      const x = -52 + i * 16;
      const b = u.button(x, -12, 9, 3.6, '');
      u.label(t, x, -7.4, 1.6, '#ddd');
      btnCtl(u, b, x, -12, 9, 3.6, () => (t === 'FRQ' ? `ADF flip-flop (${K.get('adf.active')} ⇆ ${K.get('adf.standby')})` : `ADF ${t}`), fn);
    });
    const vol = u.knob(-72, -10, 3.2, 2, { single: true });
    void vol;
    const kn = u.knob(64, -6, 5.4, 3.4);
    u.finish();
    K.dualKnob(u.at(64, -6, 0.006), mm(5.4), 3.4 / 5.4, {
      label: (inner) => `ADF standby ${K.get('adf.standby', 0)} kHz — ${inner ? 'inner: 1 kHz' : 'outer: 100 kHz'}`,
      step: (inner, s) => {
        let v = Math.round(K.get('adf.standby', 200)) + s * (inner ? 1 : 100);
        if (v > 1799) v = 190 + (v - 1800);
        if (v < 190) v = 1799 - (189 - v);
        K.set('adf.standby', v);
        (inner ? kn.inner : kn.outer).rotation.z -= s * 0.3;
      },
    });
    updaters.push((dt) => {
      local.et += dt;
      const pw = K.avPowered;
      const a = Math.round(K.get('adf.active', 0)), sb = Math.round(K.get('adf.standby', 0));
      const t = Math.floor(local.et);
      const right = local.flt ? `${Math.floor(t / 60) % 100}.${String(t % 60).padStart(2, '0')}` : String(sb);
      d.set(pw ? `${local.mode}${a}|${right}` : 'off', pw ? (cx, w, h) => {
        cx.fillStyle = AMBER; cx.font = `bold ${h * 0.28}px ${F.NARROW}`; cx.textAlign = 'left'; cx.textBaseline = 'middle';
        cx.fillText(local.mode, w * 0.02, h * 0.3);
        sevenRight(cx, String(a), w * 0.46, h * 0.2, h * 0.6);
        cx.font = `bold ${h * 0.24}px ${F.NARROW}`;
        cx.fillText(local.flt ? 'FLT' : 'FRQ', w * 0.52, h * 0.3);
        sevenRight(cx, right, w * 0.98, h * 0.2, h * 0.6);
      } : null);
    });
  }

  // ---------------- KT-76C transponder ----------------
  {
    const u = unit('xpdr');
    u.label('KT 76C  TRANSPONDER', -72, 16, 1.7, '#bbb', 'left');
    const d = u.display(-40, 1, 34, 13);
    const modes = ['OFF', 'SBY', 'ON', 'ALT'];
    let pending = '';
    const setDigit = (dig) => {
      pending += dig;
      if (pending.length === 4) { K.set('xpdr.code', pending); pending = ''; }
    };
    for (let i = 0; i < 8; i++) {
      const x = -36 + i * 9.4;
      const b = u.button(x, -11, 6.4, 3.6, '', M.button, String(i));
      btnCtl(u, b, x, -11, 6.4, 3.6, () => `Transponder digit ${i}  (code ${pending ? pending.padEnd(4, '-') : K.get('xpdr.code', '1200')})`, () => setDigit(String(i)));
    }
    const bI = u.button(45, 9, 7, 3.6, '', M.button, 'IDT');
    const bV = u.button(45, 1, 7, 3.6, '', M.button, 'VFR');
    const bC = u.button(45, -7, 7, 3.6, '', M.button, 'CLR');
    btnCtl(u, bI, 45, 9, 7, 3.6, () => 'Transponder IDENT', () => K.press('xpdr.ident'));
    btnCtl(u, bV, 45, 1, 7, 3.6, () => 'Transponder VFR (1200)', () => { pending = ''; K.set('xpdr.code', '1200'); });
    btnCtl(u, bC, 45, -7, 7, 3.6, () => 'Transponder CLR', () => { pending = pending.slice(0, -1); });
    const mk = u.knob(-63, -4, 5, 3, { single: true });
    ['OFF', 'SBY', 'ON', 'ALT'].forEach((t, i) => { const a = (-60 + i * 40) * Math.PI / 180; u.label(t, -63 + Math.sin(a) * 9.5, -4 + Math.cos(a) * 9.5, 1.5, '#ccc'); });
    u.label('R', 57, 10, 1.6, '#aaa');
    const reply = new THREE.Mesh(new THREE.CircleGeometry(mm(1.4), 10), new THREE.MeshBasicMaterial({ color: 0x111111, toneMapped: false }));
    reply.position.set(mm(57), mm(6), 0.0005);
    u.g.add(reply);
    u.finish();
    K.addControl({
      pos: u.at(-63, -4, 0.004), size: [mm(11), mm(11), 0.012], cursor: 'ew-resize',
      label: () => `Transponder mode ${K.get('xpdr.mode', 'OFF')}`,
      ...K.stepper((s) => { const i = clamp(modes.indexOf(K.get('xpdr.mode', 'OFF')) + s, 0, 3); K.set('xpdr.mode', modes[i]); }),
    });
    let blink = 0;
    updaters.push((dt, r) => {
      const pw = K.avPowered;
      const mode = K.get('xpdr.mode', 'OFF');
      mk.kg.rotation.z = -(-60 + modes.indexOf(mode) * 40) * Math.PI / 180;
      const on = pw && mode !== 'OFF';
      const code = pending ? pending.padEnd(4, '-') : String(K.get('xpdr.code', '1200'));
      const fl = String(Math.max(0, Math.round((r.altitude || 0) / 100))).padStart(3, '0');
      d.set(on ? `${mode}|${code}|${fl}` : 'off', on ? (cx, w, h) => {
        cx.fillStyle = AMBER; cx.font = `bold ${h * 0.28}px ${F.NARROW}`; cx.textAlign = 'left'; cx.textBaseline = 'middle';
        cx.fillText(mode === 'ALT' ? 'ALT' : mode, w * 0.02, h * 0.3);
        if (mode === 'ALT') { cx.fillText('FL', w * 0.02, h * 0.72); F.seg7(cx, fl, w * 0.13, h * 0.2, h * 0.55, AMBER, GHOST); }
        sevenRight(cx, code, w * 0.98, h * 0.2, h * 0.6);
      } : null);
      blink += dt;
      reply.material.color.setHex(on && (mode === 'ON' || mode === 'ALT') && blink % 1.3 < 0.15 ? 0xffa020 : 0x111111);
    });
  }

  // displays are refreshed at 10 Hz (content-keyed canvases; avoids per-frame string work)
  let acc = 0.1;
  return {
    update(dt, r) {
      acc += dt;
      if (acc < 0.1) return;
      const d = acc;
      acc = 0;
      for (const u of updaters) u(d, r);
    },
  };
}
