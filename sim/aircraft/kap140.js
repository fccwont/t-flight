// Bendix/King KAP 140 (two-axis, altitude preselect) as a real 3D unit for the model cockpit:
// extruded bezel with rounded edges, recessed LCD behind glass, individual push buttons that travel when
// pressed, knurled dual concentric altitude-select knob, corner screws and silkscreen.
// Local frame (as the pilot sees it): x right, y up, z out of the panel toward the pilot; z = 0 is the
// panel surface. The owner places `group` in model space (model faces −Z, so the group is turned π about Y).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seg7, FONT, NARROW } from './faces.js';

const IN = 0.0254 / 0.873; // model metres per real inch (the model is ~14.5 % oversize)
const FW = 6.25, FH = 1.3; // KAP 140 face, inches
const DEPTH = 0.0048, BEV = 0.0007;
const F = DEPTH + 2 * BEV; // front surface of the bezel (local z)
const LCD = { x: 0.3, y: 0.15, w: 3.62, h: 0.56 };
const STEP = (LCD.w - 0.52) / 5;
export const KAP_BUTTONS = [
  ...['AP', 'HDG', 'NAV', 'APR', 'REV', 'ALT'].map((b, i) => ({ b, x: LCD.x + i * STEP, y: 0.83, w: 0.52, h: 0.34 })),
  { b: 'UP', x: 4.08, y: 0.17, w: 0.48, h: 0.44 }, { b: 'DN', x: 4.08, y: 0.73, w: 0.48, h: 0.44 },
  { b: 'ARM', x: 4.67, y: 0.17, w: 0.5, h: 0.44 }, { b: 'BARO', x: 4.67, y: 0.73, w: 0.5, h: 0.44 },
];
const KNOB = { x: 5.7, y: 0.66, ro: 0.4, ri: 0.245 };
const HINT = {
  AP: ' — aç/kapa', HDG: ' — heading bug\'ı izle', NAV: ' — VOR/LOC izle', APR: ' — ILS yaklaşma', REV: ' — back course',
  ALT: ' — irtifayı tut', UP: ' — VS +100 / irtifa +', DN: ' — VS −100 / irtifa −', ARM: ' — hedef irtifada yakala', BARO: ' — baro ayarını göster',
};
const lx = (xin) => (xin - FW / 2) * IN;
const ly = (yin) => (FH / 2 - yin) * IN;

function roundRect(s, x, y, w, h, r) {
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
// toothed (knurled) knob outline
function knurl(r, teeth, depth) {
  const s = new THREE.Shape();
  const n = teeth * 4;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, k = i % 4;
    const rr = k === 0 || k === 1 ? r : r - depth;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  return s;
}

export class Kap140 {
  constructor({ sys, setup = () => {}, anisotropy = 4 }) {
    this.sys = sys;
    this.setup = setup;
    this.aniso = anisotropy;
    this.btn = {};
    this.lcdKey = '';
    this.light = -1;
  }

  _tex(cv) {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = this.aniso;
    return t;
  }
  _std(o) { const m = new THREE.MeshStandardMaterial(o); this.setup(m); return m; }

  // Build the unit. pos = model-space centre of the face on the panel surface.
  build(parent, pos) {
    this.pos = pos;
    const g = (this.group = new THREE.Group());
    g.position.set(pos.x, pos.y, pos.z);
    g.rotation.y = Math.PI;
    parent.add(g);
    const W = FW * IN, H = FH * IN;

    // ---- bezel: rounded slab with the LCD window cut through, bevelled edges ----
    const outline = roundRect(new THREE.Shape(), -W / 2, -H / 2, W, H, 0.09 * IN);
    const hole = roundRect(new THREE.Path(), lx(LCD.x), ly(LCD.y + LCD.h), LCD.w * IN, LCD.h * IN, 0.03 * IN);
    outline.holes.push(hole);
    const bez = new THREE.ExtrudeGeometry(outline, { depth: DEPTH, bevelEnabled: true, bevelThickness: BEV, bevelSize: BEV * 0.9, bevelSegments: 3, curveSegments: 6 });
    bez.translate(0, 0, BEV);
    const silk = this._tex(this._drawSilk());
    silk.repeat.set(1 / W, 1 / H);
    silk.offset.set(0.5, 0.5);
    this.mats = {
      face: this._std({ map: silk, emissiveMap: silk, emissive: 0x000000, color: 0xffffff, roughness: 0.62, metalness: 0.05 }),
      side: this._std({ color: 0x141416, roughness: 0.5, metalness: 0.1 }),
      btn: this._std({ color: 0x2a2b2f, roughness: 0.48, metalness: 0.05 }),
      screw: this._std({ color: 0x55585e, roughness: 0.35, metalness: 0.9 }),
      slot: this._std({ color: 0x0a0a0a, roughness: 0.8 }),
      knob: this._std({ color: 0x1c1d20, roughness: 0.42, metalness: 0.15 }),
      knobFace: this._std({ color: 0x2c2d31, roughness: 0.35, metalness: 0.2 }),
      glass: (() => {
        const m = new THREE.MeshPhysicalMaterial({ color: 0xc8d8cc, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.4 });
        this.setup(m);
        return m;
      })(),
    };
    const bezMesh = new THREE.Mesh(bez, [this.mats.face, this.mats.side]);
    bezMesh.receiveShadow = true;
    bezMesh.castShadow = true;
    g.add(bezMesh);
    // back plate inside the window (the LCD module housing walls are the extrusion's hole sides)
    // ---- LCD ----
    const lc = document.createElement('canvas');
    lc.width = 1024;
    lc.height = Math.round((1024 * LCD.h) / LCD.w);
    this.lcd = { cv: lc, g: lc.getContext('2d'), tex: this._tex(lc) };
    this.lcd.tex.generateMipmaps = true;
    this.lcdMat = new THREE.MeshBasicMaterial({ map: this.lcd.tex, toneMapped: false });
    const lcdMesh = new THREE.Mesh(new THREE.PlaneGeometry(LCD.w * IN + 0.002, LCD.h * IN + 0.002), this.lcdMat);
    const lcx = lx(LCD.x + LCD.w / 2), lcy = ly(LCD.y + LCD.h / 2);
    lcdMesh.position.set(lcx, lcy, BEV + 0.0018);
    // the plane is slightly larger than the window; scale UVs so the texture fills exactly the visible window
    {
      const uv = lcdMesh.geometry.attributes.uv, sx = (LCD.w * IN + 0.002) / (LCD.w * IN), sy = (LCD.h * IN + 0.002) / (LCD.h * IN);
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * sx, 0.5 + (uv.getY(i) - 0.5) * sy);
    }
    g.add(lcdMesh);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(LCD.w * IN, LCD.h * IN), this.mats.glass);
    glass.position.set(lcx, lcy, F - 0.0011);
    glass.renderOrder = 5;
    g.add(glass);

    // ---- push buttons ----
    const boxCache = {};
    for (const b of KAP_BUTTONS) {
      const w = b.w * IN - 0.0012, h = b.h * IN - 0.0012, d = 0.0045;
      const key = `${w.toFixed(5)}x${h.toFixed(5)}`;
      const geo = (boxCache[key] ||= new RoundedBoxGeometry(w, h, d, 3, 0.0009));
      const mat = this.mats.btn.clone();
      this.setup(mat);
      const body = new THREE.Mesh(geo, mat);
      body.receiveShadow = true;
      const lab = this._label(b.b, w, h);
      lab.position.z = d / 2 + 0.00012;
      const piv = new THREE.Group();
      const z0 = F + d / 2 - 0.0013;
      piv.position.set(lx(b.x + b.w / 2), ly(b.y + b.h / 2), z0);
      piv.add(body, lab);
      g.add(piv);
      this.btn[b.b] = { piv, mat, lab: lab.material, z0, t: 0, hover: false, spec: b };
    }

    // ---- dual concentric altitude-select knob ----
    const kx = lx(KNOB.x), ky = ly(KNOB.y);
    const ro = KNOB.ro * IN, ri = KNOB.ri * IN;
    const mkKnob = (r, teeth, depth, len) => {
      const geo = new THREE.ExtrudeGeometry(knurl(r, teeth, depth), { depth: len, bevelEnabled: true, bevelThickness: 0.0004, bevelSize: 0.0003, bevelSegments: 2, curveSegments: 1 });
      return geo;
    };
    this.outer = new THREE.Group();
    this.outer.position.set(kx, ky, F - 0.0008);
    const og = new THREE.Mesh(mkKnob(ro, 36, 0.00045, 0.0068), [this.mats.knobFace, this.mats.knob]);
    // a white index line on the outer knob skirt so rotation is visible
    const idx = new THREE.Mesh(new THREE.BoxGeometry(0.0006, ro * 0.32, 0.0003), this._std({ color: 0xdddddd, roughness: 0.5 }));
    idx.position.set(0, ro * 0.8, 0.0068 + 0.0005);
    this.outer.add(og, idx);
    this.inner = new THREE.Group();
    this.inner.position.set(kx, ky, F - 0.0008 + 0.0068 + 0.0004);
    const ig = new THREE.Mesh(mkKnob(ri, 24, 0.00035, 0.0062), [this.mats.knobFace, this.mats.knob]);
    const idx2 = idx.clone();
    idx2.scale.set(1, (ri * 0.5) / (ro * 0.32), 1);
    idx2.position.set(0, ri * 0.62, 0.0062 + 0.0005);
    this.inner.add(ig, idx2);
    og.castShadow = ig.castShadow = true;
    og.receiveShadow = ig.receiveShadow = true;
    g.add(this.outer, this.inner);

    // ---- corner screws (merged) ----
    const heads = [], slots = [];
    for (const [sx, sy] of [[0.12, 0.13], [0.12, 1.17], [FW - 0.12, 0.13], [FW - 0.12, 1.17]]) {
      const r = 0.05 * IN;
      const hgeo = new THREE.CylinderGeometry(r, r * 1.05, 0.0007, 14).rotateX(Math.PI / 2).translate(lx(sx), ly(sy), F + 0.00035);
      heads.push(hgeo);
      for (const rot of [0.6, 0.6 + Math.PI / 2]) {
        slots.push(new THREE.BoxGeometry(r * 1.6, r * 0.28, 0.0003).rotateZ(rot).translate(lx(sx), ly(sy), F + 0.00072));
      }
    }
    g.add(new THREE.Mesh(mergeGeometries(heads), this.mats.screw), new THREE.Mesh(mergeGeometries(slots), this.mats.slot));
    return g;
  }

  // silkscreen on the bezel front (2048 px across 6.25")
  _drawSilk() {
    const cv = document.createElement('canvas');
    cv.width = 2048;
    cv.height = Math.round((2048 * FH) / FW);
    const g = cv.getContext('2d'), P = cv.width / FW;
    const grd = g.createLinearGradient(0, 0, 0, cv.height);
    grd.addColorStop(0, '#202124');
    grd.addColorStop(1, '#17181a');
    g.fillStyle = grd;
    g.fillRect(0, 0, cv.width, cv.height);
    // fine paint grain
    const img = g.getImageData(0, 0, cv.width, cv.height), d = img.data;
    let seed = 1234567;
    for (let i = 0; i < d.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const n = ((seed & 255) - 128) * 0.035;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
    g.textBaseline = 'middle';
    g.fillStyle = '#d6d8dc';
    g.font = `bold ${Math.round(0.072 * P)}px ${FONT}`;
    g.textAlign = 'left';
    g.fillText('BENDIX/KING', LCD.x * P, 0.08 * P);
    g.textAlign = 'right';
    g.font = `bold ${Math.round(0.08 * P)}px ${FONT}`;
    g.fillText('KAP 140', (LCD.x + LCD.w) * P, 0.08 * P);
    // knob legend
    g.textAlign = 'center';
    g.font = `bold ${Math.round(0.06 * P)}px ${NARROW}`;
    g.fillStyle = '#c4c6ca';
    g.fillText('ALT SEL', KNOB.x * P, 0.12 * P);
    g.fillText('PULL', KNOB.x * P, (KNOB.y + KNOB.ro + 0.11) * P);
    // thin engraved frame around the LCD window
    g.strokeStyle = 'rgba(0,0,0,0.6)';
    g.lineWidth = 0.02 * P;
    g.strokeRect((LCD.x - 0.03) * P, (LCD.y - 0.03) * P, (LCD.w + 0.06) * P, (LCD.h + 0.06) * P);
    return cv;
  }

  // engraved white legend on a button cap
  _label(text, w, h) {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = Math.max(64, Math.round((256 * h) / w));
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    const fs = Math.round(Math.min(cv.height * 0.4, (cv.width * 0.8) / (text.length * 0.66)));
    g.font = `bold ${fs}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const cx = cv.width / 2, cy = cv.height / 2 + 2;
    g.fillStyle = 'rgba(0,0,0,0.9)';
    g.fillText(text, cx, cy - 2); // engraving shadow (top edge)
    g.fillStyle = '#f2f2f2';
    g.fillText(text, cx, cy);
    if (text === 'UP' || text === 'DN') {
      const up = text === 'UP', y = up ? cv.height * 0.16 : cv.height * 0.84, s = cv.height * 0.09;
      g.beginPath();
      g.moveTo(cx - s, up ? y + s * 0.6 : y - s * 0.6); g.lineTo(cx + s, up ? y + s * 0.6 : y - s * 0.6); g.lineTo(cx, up ? y - s * 0.6 : y + s * 0.6);
      g.fill();
    }
    const t = this._tex(cv);
    const m = this._std({ map: t, emissiveMap: t, emissive: 0x000000, transparent: true, alphaTest: 0.2, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    return new THREE.Mesh(new THREE.PlaneGeometry(w * 0.86, h * 0.8), m);
  }

  // Hit zones in model space for ModelCockpit.add()
  controls() {
    const { x, y, z } = this.pos, sys = this.sys, st = () => sys.state;
    const toModel = (lxv, lyv, lzv) => [x - lxv, y + lyv, z - lzv];
    const out = [];
    for (const b of KAP_BUTTONS) {
      out.push({
        pos: toModel(lx(b.x + b.w / 2), ly(b.y + b.h / 2), F + 0.003), size: [b.w * IN, b.h * IN, 0.009],
        guide: 'KAP ' + b.b, cursor: 'pointer', label: () => `Otopilot ${b.b}${HINT[b.b] || ''}`,
        click: () => { sys.press('ap.' + b.b); this.btn[b.b].t = 0.16; },
        hover: (on) => { this.btn[b.b].hover = on; },
      });
    }
    out.push({
      pos: toModel(lx(KNOB.x), ly(KNOB.y), F + 0.008), size: [KNOB.ro * 2 * IN + 0.002, KNOB.ro * 2 * IN + 0.002, 0.018],
      guide: 'KAP ALT knob', cursor: 'ew-resize',
      label: () => `Otopilot irtifa seçimi ${st().ap.altTarget} ft (teker: 100 ft · Shift: 1000 ft)`,
      click: (loc, e) => sys.set('ap.altTarget', st().ap.altTarget + (loc.x > 0 ? 1 : -1) * (e?.shiftKey ? 1000 : 100)),
      wheel: (s, e) => sys.set('ap.altTarget', st().ap.altTarget + s * (e?.shiftKey ? 1000 : 100)),
      hover: (on) => { this.knobHover = on; },
    });
    return out;
  }

  // light: 0..1 panel backlight (already 0 when unpowered); night: bool
  update(dt, r, { light = 0, night = false } = {}) {
    // button travel & hover
    for (const k in this.btn) {
      const b = this.btn[k];
      if (b.t > 0) b.t = Math.max(0, b.t - dt);
      const target = b.z0 - (b.t > 0 ? 0.0016 : 0);
      b.piv.position.z += (target - b.piv.position.z) * Math.min(1, dt * 40);
      const hv = b.hover ? 1 : 0;
      if (b._hv !== hv) {
        b._hv = hv;
        b.mat.emissive.setRGB(0.05, 0.09, 0.13).multiplyScalar(hv);
      }
    }
    // knob shows the selected altitude: inner = hundreds, outer = thousands
    const alt = this.sys.state.ap?.altTarget ?? 0;
    this.inner.rotation.z += (-(alt / 100) * 0.42 - this.inner.rotation.z) * Math.min(1, dt * 14);
    this.outer.rotation.z += (-Math.floor(alt / 1000) * 0.6 - this.outer.rotation.z) * Math.min(1, dt * 10);
    // backlight (button legends + silkscreen glow warm-white at night)
    if (Math.abs(light - this.light) > 0.004) {
      this.light = light;
      const k = light * (night ? 0.9 : 0.25);
      this.mats.face.emissive.setRGB(1, 0.9, 0.75).multiplyScalar(k * 0.8);
      for (const n in this.btn) this.btn[n].lab.emissive.setRGB(1, 0.92, 0.8).multiplyScalar(k);
    }
    if ((this._lcdT = (this._lcdT || 0) + dt) >= 0.1) { this._lcdT = 0; this._drawLcd(r); }
    const ap = r.ap || {};
    const lit = ap.powered !== false && (this.sys.avionicsPowered ?? this.sys.state.electrical?.avionics);
    this.lcdMat.color.setScalar(!lit ? 0.6 : night ? 0.55 + 0.35 * light : 1);
  }

  _drawLcd(r) {
    const ap = r.ap || {}, st = this.sys.state;
    const powered = ap.powered !== false && !!(this.sys.avionicsPowered ?? st.electrical?.avionics);
    const lcd = ap.lcd || {};
    const armed = ap.armed || [];
    const flashAP = !ap.on && lcd.left === 'AP';
    const lat = ap.on ? ap.lateral || '' : '';
    const ver = ap.on ? ap.vertical || '' : '';
    const armLat = ap.on ? armed.find((a) => a !== 'GS' && a !== 'ALT') || '' : '';
    const armVer = ap.on ? (armed.includes('GS') ? 'GS' : '') : '';
    const armAlt = armed.includes('ALT');
    const right = powered ? lcd.right || `${st.ap?.altTarget ?? 0} FT` : '';
    const key = powered ? `${ap.on}|${flashAP}|${lat}|${ver}|${armLat}|${armVer}|${armAlt}|${right}` : 'off';
    if (key === this.lcdKey) return;
    this.lcdKey = key;
    const { cv, g, tex } = this.lcd, W = cv.width, H = cv.height;
    // background: dark LCD glass, slightly lighter in the middle (backlight spread)
    const bg = g.createLinearGradient(0, 0, 0, H);
    if (powered) { bg.addColorStop(0, '#07140a'); bg.addColorStop(0.5, '#0c2211'); bg.addColorStop(1, '#06120a'); }
    else { bg.addColorStop(0, '#0d100e'); bg.addColorStop(1, '#090b0a'); }
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    if (!powered) { tex.needsUpdate = true; return; }
    const ON = '#a6ff8f', GHOST = 'rgba(120,255,120,0.055)';
    const segH = H * 0.5, segY = H * 0.13;
    const seg = (str, x, h = segH, y = segY) => { g.shadowColor = 'rgba(140,255,140,0.55)'; g.shadowBlur = 10; seg7(g, str, x, y, h, ON, null); g.shadowBlur = 0; };
    const ghost = (n, x, h = segH, y = segY) => seg7(g, '8'.repeat(n), x, y, h, GHOST, null);
    const small = (t, x, y, size = H * 0.2, align = 'left') => {
      g.font = `bold ${Math.round(size)}px ${NARROW}`;
      g.textAlign = align;
      g.textBaseline = 'middle';
      g.fillStyle = ON;
      g.shadowColor = 'rgba(140,255,140,0.5)';
      g.shadowBlur = 6;
      g.fillText(t, x, y);
      g.shadowBlur = 0;
    };
    const fix = (s) => s.replace(/D/g, 'd').padEnd(3, ' ').slice(0, 3);
    // ghost segments (unlit pattern visible through a powered LCD)
    ghost(3, W * 0.075); ghost(3, W * 0.315); ghost(5, W * 0.585);
    if (ap.on || flashAP) small('AP', W * 0.012, H * 0.3, H * 0.24);
    if (lat) seg(fix(lat), W * 0.075);
    if (ver) seg(fix(ver), W * 0.315);
    if (armLat) { small(armLat, W * 0.09, H * 0.83); small('ARM', W * 0.2, H * 0.83, H * 0.16); }
    if (armVer) { small(armVer, W * 0.33, H * 0.83); small('ARM', W * 0.41, H * 0.83, H * 0.16); }
    // right block: altitude preselect / VS / baro
    const m = /^([+-]?)([\d.]+)\s*(\S*)$/.exec(right.trim());
    if (m) {
      const [, sign, num, unit] = m;
      const digits = num.replace('.', '').length;
      const pad = ' '.repeat(Math.max(0, 5 - digits));
      seg(pad + num, W * 0.585);
      if (sign === '+' || sign === '-') {
        g.fillStyle = ON;
        const cx = W * 0.565, cy = segY + segH * 0.5, s = segH * 0.16, t = segH * 0.05;
        g.fillRect(cx - s, cy - t, 2 * s, 2 * t);
        if (sign === '+') g.fillRect(cx - t, cy - s, 2 * t, 2 * s);
      }
      small(unit === 'IN' ? 'IN HG' : unit, W * 0.985, H * 0.5, H * 0.2, 'right');
      if (unit === 'FT') small('ALT', W * 0.6, H * 0.85, H * 0.17);
      if (unit === 'FPM') small('VS', W * 0.6, H * 0.85, H * 0.17);
    }
    if (armAlt) small('ARM', W * 0.7, H * 0.85, H * 0.17);
    tex.needsUpdate = true;
  }
}
