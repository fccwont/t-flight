// King Air 350 flight deck and cabin: the ready-made cockpit of the FlightGear "KingAir-350" (C-FWES, GPL; assets/models/
// b350_pit.glb, tools/gltf/pack_b350pit.mjs), lit by the daylight baked into it (cabinLight.js). Drawn here because the model
// leaves it to FlightGear: the EFIS tubes, GPS page and radio digits (b350Screens.js), the colour map in the free bay
// (b350Mfd.js), and two switches the type has but the model does not (propeller sync, cabin pressure dump).
// Built on the C172 FG cockpit (same pointer / guide / highlight contract).
// pit frame: X right, Y up, Z aft (FG y, z, x); body = pit + (0, -CGZ, -CGX). The cabin stays visible from outside.
import * as THREE from 'three';
import { C172FGCockpit } from '../c172/c172FGCockpit.js';
import { SR71FGPit } from '../../f22/sr71fgpit.js';
import { CabinLight } from '../cabinLight.js';
import { B350Props, leverPos } from './b350Props.js';
import { B350Mfd } from './b350Mfd.js';
import { B350Screens } from './b350Screens.js';

const URL_PIT = new URL('../../../assets/models/b350_pit.glb', import.meta.url).href;
const DEG = Math.PI / 180;
const GAIN = 2.4; // how far the eye opens up for this deep cabin with its small windows (cabinLight.js)
const REV = 0.33; // how far a power lever has to be dragged below idle for full reverse
const LEVER = { Throttle0: 65, Throttle1: 65, PropP0: 55, PropP1: 55, Cond0: 55, Cond1: 55 }; // travel, deg about -X
// legends and lamps that carry their own light while they show
const LIT = /^(adv\.\w+|(LFP|RFP|LOP|ROP)-lo|C(ALT|DIFF)-hi|C(BN|RG)-door|[LR](ENV|AIR)-fail|[LR]AC-bus|AP(trim)?-fail|ARMlites|Mstr\.(Ctn|Warning)|(Nosegear|LHgear|RHgear)\.lamp|altalert\.light|FD\.\w+|AP\.\w+|Pullup\.test|GPWS\.(gscancel|inop|flapOVRD|stpapr|inhibit-on)|GS\.cancld|TERR\.(fail|inhibit-on))$/;
// what the areas of the texture sheets are made of (cabinLight.js)
const PANEL = ['crinkle', { rough: 0.62, bump: 0.3 }];
const SURFACES = [
  [/^lit-|^instruments|^caution/, null],
  [/^interior(\||$)/, { base: 'plastic', rects: [[0, 0, 0.6, 0.47, 'headliner', { rough: 0.9 }], [0.22, 0.125, 0.372, 0.395, 'carpet'], [0.602, 0, 1, 0.39, ...PANEL], [0, 0.49, 0.453, 0.685, ...PANEL], [0, 0.695, 0.617, 1, ...PANEL], [0.455, 0.415, 1, 1, ...PANEL]] }],
  [/^veneer/, 'plastic', { rough: 0.3, bump: 0.05 }], [/^interior2/, { base: 'leather', rects: [[0, 0, 0.59, 1, 'carpet'], [0.74, 0, 0.93, 0.5, 'headliner'], [0.59, 0.5, 0.74, 1, 'cloth'], [0.59, 0, 0.665, 0.13, 'headliner'], [0.59, 0.13, 0.665, 0.27, 'carpet'], [0.665, 0.13, 0.74, 0.27, 'plastic']] }],
  [/^cabin/, { base: 'plastic', rects: [[0.22, 0.19, 0.465, 0.39, 'carpet'], [0.57, 0.2, 1, 0.53, 'leather'], [0, 0.54, 1, 1, ...PANEL]] }],
  [/^seat/, 'leather'], [/^crewseat/, { base: 'plastic', rects: [[0, 0, 0.465, 0.478, 'leather'], [0.465, 0, 1, 0.372, 'leather'], [0.6, 0.37, 1, 0.735, 'leather']] }],
];
// white lettering of the panels, lit from behind at night: areas of the sheets
const LETTERS = { interior: [[0, 0.49, 0.453, 0.685], [0, 0.695, 0.617, 1], [0.455, 0.415, 1, 1]], cabin: [[0, 0.54, 1, 1]] };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const ease = (v, t, dt, k) => v + (t - v) * (dt ? Math.min(1, dt * k) : 1);
const idOf = (s) => s.replace(/\.(off|sw|dimmer|dimme)$/, '').replace(/\W/g, '_'); // as in the pack script
const flapTravel = (v) => (v <= 0.4 ? (v / 0.4) * 0.5 : 0.5 + ((v - 0.4) / 0.6) * 0.5); // (the APPROACH notch is in the middle of the slot)

export class B350Cockpit extends C172FGCockpit {
  constructor(o) {
    super(o);
    this.viewPitch = -0.24;
    this.off = new THREE.Vector3(0, -this.ac.CGZ, -this.ac.CGX);
    Object.assign(this.anim, { gear: 1, flap: 0, flapLev: 0, flapPos: 0, lev: { thr: [0, 0], prop: [0, 0], cond: [0, 0] }, sw: {}, kn: {}, press: {}, rmi: [[0, 0], [0, 0]], dh: 200, test: false, pb: 0, pbIn: 1, yaw: 0, gpsDim: 1 });
    this.sw = {}; // drawn switches: id -> function giving the wanted position 0..1
    this.kn = {}; // knobs: id -> wanted angle or function giving it
    this.levers = [];
    this.glow = [];
  }

  async load(progress = () => {}) {
    progress(0.1, 'Kokpit yükleniyor…');
    const root = (this.root = new THREE.Group());
    root.name = 'b350-cockpit';
    root.position.copy(this.off);
    const pitG = (this.model = new THREE.Group());
    root.add(pitG);
    this.ac.root.add(root);
    root.updateMatrixWorld(true);
    this.props = new B350Props({ sys: this.sys, fm: this.fm, world: this.world, anim: this.anim, ac: this.ac });
    this.pit = new SR71FGPit({
      parent: pitG, get: this.props.get, world: this.world, url: URL_PIT, offset: [0, 0, 0], name: 'b350-cabin', knob: true, castShadow: true, envIntensity: 0.55, prep: (m) => this._prep(m),
      dialMat: (m) => /^instruments|^caution/.test(m.name || ''), dialGlow: [0.72, 0.63, 0.49],
    });
    await this.pit.load();
    this.aniso = this.world?.renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    this._look();
    this.mfd = new B350Mfd({ parent: pitG, world: this.world, sys: this.sys, fm: this.fm, rect: MAP });
    this.anim.mfd = this.mfd;
    this.screens = new B350Screens({ parent: pitG, world: this.world, sys: this.sys, fm: this.fm, anim: this.anim, ...TUBES });
    const before = new Set(pitG.children); this._ownParts(pitG);
    this.cab?.adopt(this.pit.model, [...this.screens.list, pitG.getObjectByName('b350-mfd'), ...pitG.children.filter((o) => !before.has(o))]);
    // night: a faint cabin lamp and a warm flood from the glare shield on the panel
    this.cabinLight = new THREE.PointLight(0xfff4e6, 0, 3.4, 1.2); this.cabinLight.position.set(0, 0.24, -3.75);
    this.cabinLight2 = new THREE.PointLight(0xfff0dc, 0, 5.5, 1.1); this.cabinLight2.position.set(0, 0.3, -1.2);
    this.panelLight = new THREE.SpotLight(0xffd2a2, 0, 1.6, 1.0, 0.8, 1); this.panelLight.position.set(0, 0.12, -4.1); this.panelLight.target.position.set(0, -0.4, -4.62);
    pitG.add(this.cabinLight, this.cabinLight2, this.panelLight, this.panelLight.target);
    this._buildControls();
    const hg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0x7fd8ff, transparent: true, depthTest: false }));
    this.guideBox = new THREE.LineSegments(hg, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, depthTest: false }));
    this.highlight.renderOrder = this.guideBox.renderOrder = 30;
    this.highlight.visible = this.guideBox.visible = false;
    pitG.add(this.highlight, this.guideBox);
    progress(1, 'Kokpit hazır');
    return this;
  }

  // before the batching: own materials for the lamps, lever grips measured
  _prep(model) {
    const lit = new Map(), v = new THREE.Vector3(); this.grip = {}; model.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.model.matrixWorld).invert(), M4 = new THREE.Matrix4(), W = (o) => M4.multiplyMatrices(inv, o.matrixWorld);
    model.traverse((n) => {
      const ud = n.userData; if (ud.inst == null) return;
      if (LIT.test(ud.obj)) n.traverse((o) => { if (!o.isMesh) return; if (!lit.has(o.material)) { const m = o.material.clone(); m.name = 'lit-' + m.name; lit.set(o.material, m); } o.material = lit.get(o.material); });
      if (LEVER[ud.obj]) {
        const c = new THREE.Vector3(...ud.fg.find((a) => a.t === 'rotate').c), pts = [];
        n.traverse((o) => { if (o.isMesh) for (let p = o.geometry.attributes.position, i = 0; i < p.count; i++) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(W(o)).clone()); });
        const R = (p) => Math.hypot(p.y - c.y, p.z - c.z), far = Math.max(...pts.map(R)), b = new THREE.Box3().setFromPoints(pts.filter((p) => R(p) > far * 0.86));
        this.grip[ud.obj] = { c, p: b.getCenter(new THREE.Vector3()), w: b.max.x - b.min.x };
      }
    });
    // the unlit fields of the warning panel are painted in dull red and amber, in sunlight they look lit: nearly black while they are off
    const off = new Set(); model.traverse((o) => { if (o.isMesh && /^caution-panel/.test(o.material.name)) off.add(o.material); });
    for (const m of off) {
      const f = m.onBeforeCompile, k = m.customProgramCacheKey?.() || '';
      m.onBeforeCompile = (s, r) => { f?.call(m, s, r); s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  { float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)); diffuseColor.rgb *= mix(1.0, 0.24, smoothstep(0.35, 0.65, (mx - mn) / max(mx, 1e-3))); }`); };
      m.customProgramCacheKey = () => k + '|unlit';
    }
    this.lit = [...lit.values()];
  }

  _look() {
    for (const m of this.lit) { m.emissiveMap = m.map; m.emissive = new THREE.Color(0, 0, 0); m.roughness = 0.4; }
    const letters = new Set(); this.root.traverse((o) => { for (const m of o.isMesh || o.isBatchedMesh ? [].concat(o.material) : []) if (LETTERS[m.name] && m.map) letters.add(m); }); for (const m of letters) this._letters(m, LETTERS[m.name]);
    const seen = new Set(), cab = (this.cab = CabinLight.of(this.root, { gain: GAIN, soft: 0.42 })), done = cab?.dress(this.root, SURFACES); // baked daylight + real surfaces
    this.root.traverse((o) => {
      if (!(o.isMesh || o.isBatchedMesh)) return;
      if (o.isBatchedMesh && !o.material.transparent) o.castShadow = true;
      for (const m of [].concat(o.material)) {
        if (seen.has(m)) continue;
        seen.add(m);
        if (m.map && m.map.anisotropy !== this.aniso) { m.map.anisotropy = this.aniso; m.map.needsUpdate = true; }
        if (m.blending === THREE.AdditiveBlending) { m.roughness = 0.03; m.envMapIntensity = 0.3; continue; }
        if (cab && !cab.mats.has(m)) { m.roughness = Math.min(m.roughness, 0.5); cab.light(m); } // dials, lamps
        else if (!done?.has(m)) { m.roughness = Math.min(m.roughness, 0.55); m.envMapIntensity = 0.5; m.needsUpdate = true; }
      }
    });
  }

  // only the white print in the given parts of the sheet glows
  _letters(m, R) {
    m.emissiveMap = m.map; m.emissive = new THREE.Color(0, 0, 0); this.glow.push(m); m.userData.floor = 0.032;
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m), f = (v) => v.toFixed(3), box = R.map(([a, b, c, d]) => `(eU.x > ${f(a)} && eU.y > ${f(b)} && eU.x < ${f(c)} && eU.y < ${f(d)})`).join(' || ');
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
        vec2 eU = vEmissiveMapUv; vec3 emC = texture2D( emissiveMap, eU ).rgb; float eH = max( emC.r, max( emC.g, emC.b ) ), eL = min( emC.r, min( emC.g, emC.b ) );
        totalEmissiveRadiance *= emC * ( ${box} ? smoothstep( 0.3, 0.75, eH ) * step( eH - eL, 0.25 ) : 0.0 );
      #endif`);
    };
    m.customProgramCacheKey = () => (key ? key() : '') + '|b350letters' + R.length; m.needsUpdate = true;
  }

  _mat(o) { const m = new THREE.MeshStandardMaterial(o); this.world?.setupMaterial?.(m); return m; }

  // engraved label on a face with normal (0, sin a, cos a)
  _label(g, t, x, y, z, w, a) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 40; const k = cv.getContext('2d'); k.fillStyle = '#16181a'; k.fillRect(0, 0, 256, 40); k.fillStyle = '#eceae2'; k.font = '600 30px "Arial Narrow", Arial, sans-serif'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText(t, 128, 22, 250);
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; const m = this._mat({ map: tx, emissiveMap: tx, emissive: 0x000000, roughness: 0.62 }); (this.labels ||= []).push(m);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.156), m); p.position.set(x, y, z); p.rotation.x = -a; g.add(p); return p;
  }

  _ownParts(g) {
    const steel = this._mat({ color: 0xb9bcc0, roughness: 0.3, metalness: 0.85 }), black = this._mat({ color: 0x17181a, roughness: 0.6 }), mesh = (geo, m, p, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    // two bat-handle toggles like those of the model
    this.toggles = {};
    for (const [k, s] of Object.entries(OWNSW)) {
      const h = new THREE.Group(); h.position.set(...s.at); h.rotation.x = -s.a; g.add(h);
      const nut = new THREE.CylinderGeometry(0.0042, 0.0046, 0.0022, 6); nut.rotateX(Math.PI / 2); mesh(nut, steel, h, 0, 0, 0.001);
      const bat = new THREE.CylinderGeometry(0.0024, 0.0014, 0.0135, 12); bat.rotateX(Math.PI / 2); bat.translate(0, 0, 0.0085); const tip = new THREE.SphereGeometry(0.0024, 12, 8); tip.translate(0, 0, 0.0152);
      const lev = new THREE.Group(); h.add(lev); mesh(bat, steel, lev, 0, 0, 0); mesh(tip, steel, lev, 0, 0, 0); this.toggles[k] = lev;
      if (s.label) { const u = new THREE.Vector3(0, Math.cos(s.a), -Math.sin(s.a)).multiplyScalar(0.0125), n = new THREE.Vector3(0, Math.sin(s.a), Math.cos(s.a)).multiplyScalar(0.0006); this._label(g, s.label, s.at[0], s.at[1] + u.y + n.y, s.at[2] + u.z + n.z, 0.026, s.a); }
    }
    // frame of the colour map
    const { x, y, z, w, h } = MAP, b = 0.0068, r = 0.004, sh = new THREE.Shape(), rr = (q, X, Y, c) => { q.moveTo(-X + c, -Y); q.lineTo(X - c, -Y); q.quadraticCurveTo(X, -Y, X, -Y + c); q.lineTo(X, Y - c); q.quadraticCurveTo(X, Y, X - c, Y); q.lineTo(-X + c, Y); q.quadraticCurveTo(-X, Y, -X, Y - c); q.lineTo(-X, -Y + c); q.quadraticCurveTo(-X, -Y, -X + c, -Y); };
    rr(sh, w / 2 + b, h / 2 + b, r); const hole = new THREE.Path(); rr(hole, w / 2 + 0.0012, h / 2 + 0.0012, 0.0022); sh.holes.push(hole);
    mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.0028, bevelEnabled: true, bevelSize: 0.0009, bevelThickness: 0.0009, bevelSegments: 2, curveSegments: 6 }), black, g, x, y, z - 0.0015);
  }

  _buildControls() {
    const sys = this.sys, fm = this.fm, A = this.anim, st = () => sys.state;
    const on = (v) => (v ? 'AÇIK' : 'KAPALI');
    const get = (p) => p.split('.').reduce((o, k) => o?.[k], st());
    const at = (obj, spec, pad = 0.004, min = 0.012) => {
      const b = this._sbox(obj, pad, min);
      if (!b) { console.warn('B350 cockpit: no object', obj); return null; }
      return this.addControl({ cursor: 'pointer', ...b, ...spec });
    };
    const loc = (k, d = false) => { this.loc ||= {}; this.loc[k] ??= d; return [() => this.loc[k], () => (this.loc[k] = !this.loc[k])]; };
    // toggle switch: object, guide, Turkish name, state path or [get, set]; off = drawn position of OFF (0.5: springs / rests in the middle)
    const SW = (obj, guide, name, what, off = 0) => {
      const f = Array.isArray(what) ? what[0] : () => !!get(what), go = Array.isArray(what) ? what[1] : () => sys.set(what, !get(what));
      this.sw[idOf(obj)] = () => (f() ? 1 : off);
      return at(obj, { guide, label: () => `${name}: ${on(f())}`, click: go }, 0.006, 0.0165);
    };
    // --- left sub-panel: electrics, ignition, engine and ice protection
    SW('Batt.off', 'Battery', 'BATARYA', 'electrical.battery'); SW('LGen.off', 'Generator L', 'Sol JENERATÖR', 'electrical.gen1'); SW('RGen.off', 'Generator R', 'Sağ JENERATÖR', 'electrical.gen2');
    SW('AV.off', 'Avionics', 'AVIONICS MASTER', 'electrical.avionics'); SW('ExtPwr', 'Ext power', 'Yer gücü (EXT PWR, yalnız yerde)', 'electrical.ext');
    SW('LAC.off', 'AC bus L', 'Sol AC BUS', loc('acL', true)); SW('RAC.off', 'AC bus R', 'Sağ AC BUS', loc('acR', true)); SW('BUS.sw', 'Bus sense', 'BUS SENSE', loc('bus'), 0.5);
    SW('GENtie.sw', 'Gen ties', 'GEN TIES elle kapalı (MAN CLOSE)', [() => !!A.manTie, () => (A.manTie = !A.manTie)]);
    SW('Lign.off', 'Auto ignition L', 'Sol OTOMATİK ATEŞLEME', 'engine1.autoIgn'); SW('Rign.off', 'Auto ignition R', 'Sağ OTOMATİK ATEŞLEME', 'engine2.autoIgn');
    for (const i of [1, 2]) {
      const E = i === 1 ? 'L' : 'R', S = i === 1 ? 'Sol' : 'Sağ', e = () => sys.eng[i - 1], n = E + 'starter.off';
      this.sw[idOf(n)] = () => (e().starter || get(`engine${i}.ign`) ? 1 : 0);
      at(n, { guide: `Start ${E}`, label: () => `${S} IGNITION & ENGINE START: ${e().starter ? 'marş dönüyor (tıkla: kes)' : e().running ? 'motor çalışıyor' : 'tıkla: marş'}`, click: () => sys.press(e().starter ? `engine${i}.abort` : `engine${i}.start`) }, 0.006, 0.0165);
    }
    SW('LENGice.sw', 'Ice vane L', 'Sol buz kanadı (ENG ANTI-ICE)', 'ice.vaneL'); SW('RENGice.sw', 'Ice vane R', 'Sağ buz kanadı (ENG ANTI-ICE)', 'ice.vaneR');
    SW('LACT.sw', 'Vane actuator L', 'Sol buz kanadı motoru STANDBY', loc('a1')); SW('RACT.sw', 'Vane actuator R', 'Sağ buz kanadı motoru STANDBY', loc('a2'));
    SW('AUTOfthr.sw', 'Autofeather', 'AUTOFEATHER', 'engine.autofeather', 0.5);
    { // spring-loaded test switch: upper half OVERSPEED, lower half LOW PITCH, three seconds each
      const b = this._sbox('PROPtest.sw', 0.006, 0.0165), n = FACE.sub; this.sw.PROPtest = () => (this.gov > 0 ? (this.govUp ? 1 : 0) : 0.5);
      for (const [s, E, t] of [[1, 'L', 'OVERSPEED'], [-1, 'R', 'LOW PITCH']]) this.addControl({ pos: [b.pos[0], b.pos[1] + s * 0.0045 * n[2], b.pos[2] - s * 0.0045 * n[1]], size: [b.size[0], 0.0088, 0.022], guide: `Prop gov test ${E}`, cursor: 'pointer', label: () => `Pervane governor testi ${t}${this.gov > 0 && this.govUp === s > 0 ? ' (sürüyor)' : ''}`, click: () => { this.gov = 3; this.govUp = s > 0; } }).rotation.x = -Math.atan2(n[1], n[2]); // (boxes square to the panel, or the upper one covers the lower)
    }
    const own = (k, guide, name, what) => { const s = OWNSW[k], f = Array.isArray(what) ? what[0] : () => !!get(what), go = Array.isArray(what) ? what[1] : () => sys.set(what, !get(what)); s.f = f; this.addControl({ pos: [s.at[0], s.at[1] + 0.007 * Math.sin(s.a), s.at[2] + 0.007 * Math.cos(s.a)], size: [0.0165, 0.0165, 0.018], guide, cursor: 'pointer', label: () => `${name}: ${on(f())}`, click: go }); };
    own('sync', 'Prop sync', 'PERVANE SENKRONU (PROP SYNC)', 'engine.propSync'); own('dump', 'Cabin dump', 'KABİN BASINCINI BOŞALT (DUMP)', 'env.dump');
    SW('WSHDheat1.sw', 'Windshield heat L', 'Kaptan ön cam ısıtma', 'ice.wshldL', 0.5); SW('WSHDheat2.sw', 'Windshield heat R', 'Yardımcı ön cam ısıtma', 'ice.wshldR', 0.5); SW('BRKdeice.sw', 'Brake deice', 'Fren buz çözme', 'ice.brake');
    SW('PROPheatA.sw', 'Prop heat', 'Pervane buz çözme AUTO', 'ice.prop'); SW('PROPheatM.sw', 'Prop heat manual', 'Pervane buz çözme MANUAL', loc('pm'));
    SW('LFvent.sw', 'Fuel vent L', 'Sol yakıt havalık ısıtma', 'ice.ventL'); SW('RFvent.sw', 'Fuel vent R', 'Sağ yakıt havalık ısıtma', 'ice.ventR');
    SW('DEICE.sw', 'Surface deice', 'Kanat / kuyruk buz çözme (bir çevrim)', 'ice.surface', 0.5); SW('STALLwrn.sw', 'Stall heat', 'Stall ikaz ısıtma', 'ice.stall'); SW('ALTstatic.sw', 'Alternate static', 'Yedek statik hava (ALT STATIC)', loc('as'));
    SW('Lpitot.sw', 'Pitot heat', 'Sol PİTOT ısıtma', 'ice.pitotL'); SW('Rpitot.sw', 'Pitot heat R', 'Sağ PİTOT ısıtma', 'ice.pitotR');
    // --- overhead: lights and dimmers
    SW('Lland.off', 'LAND', 'Sol LANDING ışığı', 'lights.landingL'); SW('Rland.off', 'LAND R', 'Sağ LANDING ışığı', 'lights.landingR'); SW('Taxi.off', 'TAXI', 'TAXI ışığı', 'lights.taxi');
    SW('Extlights.003', 'Ice light', 'Kanat buz kontrol ışığı (ICE)', 'lights.ice'); SW('NavL.off', 'NAV', 'NAV ışığı', 'lights.nav'); SW('Rcg.off', 'RECOG', 'RECOG ışığı', 'lights.recog');
    SW('BcnL.off', 'BEACON', 'BEACON ışığı', 'lights.beacon'); SW('StrbL.off', 'STROBE', 'STROBE ışığı', 'lights.strobe'); SW('Logo.off', 'Tail flood', 'Kuyruk ışığı (TAIL FLOOD)', 'lights.tail');
    SW('Extlights.009', 'Cabin lights', 'Kabin ışıkları', loc('cab')); SW('Extlights.010', 'Reading lights', 'Okuma ışıkları', loc('read')); SW('Extlights.011', 'Cabin sign', 'KEMER BAĞLA / SİGARA İÇİLMEZ', loc('sign'));
    SW('Extlights.012', 'Emergency exit', 'Acil çıkış ışıkları', loc('ex1')); SW('Extlights.013', 'Emergency exit 2', 'Acil çıkış ışıkları TEST', loc('ex2'));
    const dim = (obj, guide, name, path, min = 0.018, max = 270) => {
      this.vol ||= {}; const n = guide, g = path === 'gps' ? () => A.gpsDim : path ? () => get(path) || 0 : () => (this.vol[n] ??= 0.6), s = (v) => { v = clamp(v, 0, 1); if (path === 'gps') A.gpsDim = v; else if (path) sys.set(path, v); else this.vol[n] = v; };
      const spec = { guide, cursor: 'ew-resize', label: () => `${name} %${Math.round(g() * 100)}`, click: (l) => s(g() + (l.x > 0 ? 0.25 : -0.25)), wheel: (d) => s(g() + d * 0.1) };
      if (typeof obj === 'string') { this.kn[idOf(obj)] = () => g() * max; return at(obj, spec, 0.005, min); }
      return this.addControl({ pos: obj, size: [min, min, 0.012], ...spec });
    };
    [['Engine.dimmer', 'Panel lights', 'Motor göstergeleri'], ['Pilot.dimmer', 'Panel lights 2', 'Kaptan göstergeleri'], ['Avn.dimmer', 'Panel lights 3', 'Aviyonik panel'], ['Copilot.dimmer', 'Panel lights 4', 'Yardımcı göstergeleri'], ['OHflood.dimme', 'Panel lights 5', 'Tavan ışığı'], ['Console.dimmer', 'Panel lights 7', 'Konsol'], ['edgelight.dimmer', 'Panel lights 8', 'Alt paneller']].forEach(([o, n, t]) => dim(o, n, `Panel ışıkları (${t})`, 'lights.panel', 0.022));
    dim([-0.5632, -0.4185, -4.642], 'Panel lights 9', 'Kaptan ekranları (EADI / EHSI DIM)', 'lights.panel', 0.017); dim([0.5224, -0.4185, -4.642], 'Panel lights 11', 'Yardımcı ekranları (EADI / EHSI DIM)', 'lights.panel', 0.017);
    dim('KLN90B.pwr', 'Panel lights 10', 'GPS ekran parlaklığı', 'gps', 0.013); dim('Instr-indirect.dimmer', 'Indirect lights', 'Dolaylı gösterge ışığı', null, 0.022);
    SW('Masterpanel.off', 'Master panel lights', 'MASTER PANEL LIGHTS', [() => (st().lights.panel || 0) > 0.02, () => sys.set('lights.panel', (st().lights.panel || 0) > 0.02 ? 0 : 0.7)]);
    // --- right sub-panel: bleed air, cabin air, tests
    SW('inop.sw.001', 'Bleed air L', 'Sol BLEED AIR (kabin basıncı)', 'env.bleedL'); SW('inop.sw', 'Bleed air R', 'Sağ BLEED AIR (kabin basıncı)', 'env.bleedR');
    SW('inop.sw.003', 'Cabin air 3', 'Kabin sıcaklığı elle (MAN TEMP)', loc('mt')); SW('inop.sw.002', 'Cabin air 5', 'Vantilatör (BLOWERS)', loc('bl', true));
    const MODES5 = ['OFF', 'AUTO', 'ELLE ISIT', 'ELLE SOĞUT', 'VANTİLATÖR']; let cm = 1; const cmode = (s) => (cm = clamp(cm + s, 0, 4)); this.kn.Cylinder_013 = () => cm * 40 - 80;
    at('Cylinder.013', { guide: 'Cabin air 1', cursor: 'ew-resize', label: () => `Kabin iklim MODU: ${MODES5[cm]}`, click: (l) => cmode(l.x > 0 ? 1 : -1), wheel: (s) => cmode(s) }, 0.004, 0.024);
    dim('Cylinder.014', 'Cabin air 2', 'Kabin sıcaklığı (CABIN TEMP)', null, 0.022);
    const pull = (o, guide, name, d = false) => { const [f, go] = loc(o, d); this.sw[idOf(o)] = () => (f() ? 1 : 0); at(o, { guide, label: () => `${name}: ${f() ? 'çekili' : 'itili'}`, click: go }, 0.004, 0.018); };
    pull('Cylinder.011', 'Cabin air 4', 'Kabin havası (CABIN AIR)'); pull('Cylinder.002', 'Cabin air 6', 'Kaptan havası (PILOT AIR)'); pull('Cylinder.012', 'Cabin air 7', 'Yardımcı pilot havası (COPILOT AIR)');
    pull('Cylinder.001', 'Cabin air 8', 'Ön cam havası (DEFROST AIR)'); pull('Cylinder.015', 'Cabin air 9', 'Havalandırma (VENT AIR)'); pull('Cylinder.016', 'Cabin air 10', 'Kabin oksijeni'); pull('Cylinder.017', 'Oxygen', 'Mürettebat oksijeni');
    const test = (o, guide, name, go) => { if (o !== 'Warn-test') this.sw[idOf(o)] = () => (this.stallT > 0 && this.testKey === o ? 1 : 0.5); return at(o, { guide, label: () => name, click: () => { this.stallT = 3; this.testKey = o; go?.(); this._push(o); } }, 0.006, 0.0165); };
    test('Warn-test', 'Warning test', 'İkaz lambaları testi (tıkla)'); test('inop.sw.004', 'Stall warning test', 'Aşırı sürat / stall ikaz testi');
    [['005', 'EXT', 'sol'], ['006', 'EXT', 'sağ'], ['007', 'LOOP', 'sol'], ['008', 'LOOP', 'sağ']].forEach(([n, k, s], i) => test('inop.sw.' + n, `Fire test ${i + 1}`, `Motor yangın testi ${k} (${s})`));
    // --- fuel panel on the left wall
    SW('Fswitch.5', 'Boost pump L', 'Sol STANDBY yakıt pompası', 'engine1.pump'); SW('Fswitch.1', 'Boost pump R', 'Sağ STANDBY yakıt pompası', 'engine2.pump');
    for (const [o, k, S, E] of [['Laux.off', 'auxL', 'Sol', 'L'], ['Raux.off', 'auxR', 'Sağ', 'R']]) { this.sw[idOf(o)] = () => +!!get('fuel.' + k); at(o, { guide: `Aux transfer ${E}`, label: () => `${S} yardımcı depo aktarımı: ${get('fuel.' + k) ? 'AUTO' : 'KAPALI'}`, click: () => sys.toggle('fuel.' + k) }, 0.006, 0.0165); }
    SW('Ftransfer.off', 'Crossfeed', 'ÇAPRAZ BESLEME (CROSSFEED)', 'fuel.crossfeed');
    this.sw.FQaux = () => +!!this.qty; at('FQaux.off', { guide: 'Fuel quantity', label: () => `Yakıt göstergeleri: ${this.qty ? 'YARDIMCI' : 'ANA'} depolar`, click: () => (this.qty = !this.qty) }, 0.006, 0.0165);
    // --- audio panels
    const AUD = ['COMM 1', 'COMM 2', 'NAV 1', 'NAV 2', 'MKR 1', 'MKR 2', 'DME 1', 'DME 2', 'ADF'], au = (n) => 'Audioswitch' + (n ? '.' + String(n).padStart(3, '0') : ''), small = (m) => m?.scale.set(0.0118, 0.016, Math.max(0.014, m.scale.z));
    AUD.forEach((a, i) => { small(SW(au(i), `Audio ${a}`, `Ses paneli (kaptan) ${a}`, loc('p' + i, i === 0))); small(SW(au(19 + i), `Audio 2 ${a}`, `Ses paneli (yardımcı) ${a}`, loc('q' + i, i === 0))); });
    [[9, 1, 'Ses / marker birlikte (VOICE)'], [10, 2, 'Hoparlör (AUDIO SPKR)'], [11, 3, 'Sürekli interkom (HOT INTPH)'], [12, 4, 'Yükseklik kodlayıcı (ENCD ALTM)'], [13, 5, 'Transponder seçimi (XPNDR)'], [15, 6, 'Ses / marker birlikte (yardımcı)'], [16, 7, 'Hoparlör (yardımcı)'], [14, 8, 'Marker hassasiyeti HI']].forEach(([o, n, t]) => small(SW(au(o), `Audio sw ${n}`, t, loc('au' + o))));
    small(SW(au(17), 'Horn silence', 'Takım ikazını sustur', loc('au17'))); small(SW(au(18), 'Stby instr power', 'Yedek göstergeler gücü (STBY INSTR PWR)', loc('au18', true)));
    [0, 3, 1, 2, 6, 7].forEach((o, i) => dim('Audioknob.' + o, `Volume ${i + 1}`, 'Ses düzeyi', null, 0.016));
    const TX = ['COMM 1', 'COMM 2', 'ANONS (PA)']; this.tx = [0, 0]; [[8, 'Audio AUTO COMM', 'kaptan'], [10, 'Audio 2 AUTO COMM', 'yardımcı']].forEach(([o, guide, t], i) => { const f = (d) => (this.tx[i] = clamp(this.tx[i] + d, 0, 2)); this.kn['Audioknob_' + o] = () => this.tx[i] * 45; at('Audioknob.' + o, { guide, cursor: 'ew-resize', label: () => `Verici seçimi (${t}): ${TX[this.tx[i]]}`, click: (l) => f(l.x > 0 ? 1 : -1), wheel: f }, 0.004, 0.02); });

    // --- gear, flaps, brake
    const gb = this._sbox('Gearlever.dn', 0.004, 0.03);
    this.addControl({ ...gb, guide: 'Gear', cursor: 'ns-resize', label: () => `İniş takımı kolu ${st().gear.handle === 'UP' ? 'YUKARI' : 'AŞAĞI'}`, click: () => sys.toggle('gear.handle'), wheel: (s) => sys.set('gear.handle', s > 0 ? 'UP' : 'DOWN') });
    const N = fm.spec.flapNotches, idx = () => N.reduce((b, n, i) => (Math.abs(n - fm.controls.flaps) < Math.abs(N[b] - fm.controls.flaps) ? i : b), 0), fset = (d) => (fm.controls.flaps = N[clamp(idx() + d, 0, 2)]);
    const fb = this._sbox('FlapLever', 0.006, 0.026); fb.size[1] += 0.02; fb.size[2] += 0.03;
    this.addControl({ ...fb, guide: 'Flaps', cursor: 'ns-resize', label: () => `Flap ${['UP', 'APPROACH 14°', 'DOWN 35°'][idx()]} (gerçek ${Math.round((fm.flap || 0) * 35)}°)`, click: (l) => fset(l.y > 0 ? -1 : 1), wheel: (s) => fset(-s), drag: (dy, a) => { if (Math.abs(a.y) > 25) { fset(Math.sign(a.y)); a.y = 0; } } });
    at('Pbrake.on', { guide: 'Parking brake', label: () => `Park freni ${fm.controls.parkingBrake ? 'ÇEKİLİ' : 'bırakıldı'}`, click: () => (fm.controls.parkingBrake = !fm.controls.parkingBrake) }, 0.006, 0.022);
    // --- trims
    const tw = (key, obj, guide, name) => {
      const f = (d) => (fm.controls[key] = clamp((fm.controls[key] || 0) + d, -1, 1)), b = this._sbox(obj, 0.004, 0.03);
      if (obj === 'Etrim') { b.size[1] = 0.12; b.pos[1] += 0.07; } // (only the upper rim shows)
      this.addControl({ ...b, guide, cursor: 'ns-resize', label: () => `${name} ${Math.round((fm.controls[key] || 0) * 100)}% (teker / sürükle)`, wheel: (s) => f(s * 0.03), click: (l) => f(l.y > 0 ? 0.05 : -0.05), drag: (dy) => f(dy / 300) });
    };
    tw('trim', 'Etrim', 'Elevator trim', 'Elevator trim'); tw('aileronTrim', 'Atrim', 'Aileron trim', 'Kanatçık trimi'); tw('rudderTrim', 'Rtrim', 'Rudder trim', 'Dümen trimi');
    // --- quadrant: each lever moves its own engine, Shift = both
    const lever = (obj, guide, name, i, getV, setV, pos, extra = '') => {
      const G = this.grip[obj], go = (d, e) => { const v = getV(i) + d; setV(i, v); if (e?.shiftKey) setV(1 - i, v); };
      const hit = this.addControl({ pos: [G.p.x, G.p.y, G.p.z], size: [clamp(G.w, 0.02, 0.034), 0.034, 0.034], guide, cursor: 'ns-resize', label: () => `${name}: ${pos(i)} (sürükle / teker · Shift: iki motor${extra})`, drag: (dy) => go(-dy / 220, this._shift), wheel: (s, e) => go(s * 0.05, e), click: (l, e) => { this._shift = e; } });
      this.levers.push({ hit, ...G, deg: LEVER[obj], v: () => A.lev[/^Thr/.test(obj) ? 'thr' : /^Prop/.test(obj) ? 'prop' : 'cond'][i] });
    };
    const eng = (n) => `engine${n + 1}`, pct = (v) => `%${Math.round(v * 100)}`;
    [['L', 0, 'Sol'], ['R', 1, 'Sağ']].forEach(([E, i, S]) => {
      // below the idle stop on the ground: ground fine / reverse (both propellers)
      lever('Throttle' + i, `Throttle ${E}`, `${S} güç kolu`, i, (n) => sys.throttleOf(n) - REV * (st().engine.reverse || 0), (n, v) => { if (v < 0 || st().engine.reverse > 0) { if (fm.onGround) sys.set('engine.reverse', clamp(-v / REV, 0, 1)); } sys.set(eng(n) + '.throttle', clamp(v, 0, 1)); },
        (n) => (st().engine.reverse > 0 ? `REVERSE ${pct(st().engine.reverse)}` : pct(sys.throttleOf(n))), ' · yerde geri: REVERSE');
      lever('PropP' + i, `Prop ${E}`, `${S} pervane kolu`, i, (n) => get(eng(n) + '.prop') ?? 1, (n, v) => sys.set(eng(n) + '.prop', clamp(v, 0, 1)), (n) => { const v = get(eng(n) + '.prop'); return v <= 0.12 ? 'FEATHER' : `${Math.round(sys.eng[n].propRpmFor(v))} dev/dk`; });
      lever('Cond' + i, `Condition ${E}`, `${S} CONDITION kolu`, i, (n) => get(eng(n) + '.cond') ?? 0, (n, v) => sys.set(eng(n) + '.cond', clamp(v, 0, 1)), (n) => { const v = get(eng(n) + '.cond'); return v <= 0.12 ? 'FUEL CUT-OFF' : v < 0.65 ? 'LOW IDLE' : 'HIGH IDLE'; });
    });

    // --- radios and instrument knobs; the knob turns with every step
    const push = (o) => this._push(o);
    const knob = (obj, guide, label, step, { pad = 0.003, min = 0.016, deg = 15, also = [] } = {}) => { const ids = [obj, ...also].map(idOf), go = (s, e) => { step(s, e?.shiftKey); for (const k of ids) if (typeof this.kn[k] !== 'function') this.kn[k] = (this.kn[k] || 0) + s * deg; }; return at(obj, { guide, cursor: 'ew-resize', label, click: (l, e) => go(l.x > 0 ? 1 : -1, e), wheel: go }, pad, min); };
    const btn = (obj, guide, label, click, pad = 0.004, min = 0.012) => at(obj, { guide, label, click: () => { push(obj); click(); } }, pad, min);
    const deg3 = (v) => String(Math.round(wrap360(v))).padStart(3, '0');
    for (const [o, id] of [['COMM1', 'com1'], ['COMM2', 'com2'], ['NAV1', 'nav1'], ['NAV2', 'nav2']]) {
      const U = id.toUpperCase(), com = id[0] === 'c', dec = com ? 3 : 2, q = () => `${st()[id].active.toFixed(dec)} ⇄ ${st()[id].standby.toFixed(dec)}`;
      btn(`${o}.flipflop`, U, () => `${U} ${q()} (tıkla: değiştir)`, () => sys.press(`${id}.swap`));
      knob(`${o}.frq-high`, `${U} tune`, () => `${U} ${q()} (teker: kHz · Shift: MHz)`, (s, f) => sys.adjust(`${id}.standby`, s * (f ? 1 : com ? 0.025 : 0.05)), { also: [`${o}.frq-low`], min: 0.018 });
      dim(`${o}.knob2`, `${U} volume`, `${U} ses`, null, 0.016);
    }
    btn('ADF1.flipflop', 'ADF FRQ', () => `ADF ${st().adf.active} ⇄ ${st().adf.standby} kHz (tıkla: değiştir)`, () => sys.press('adf.swap'));
    knob('ADF1.frq-high', 'ADF tune', () => `ADF standby ${st().adf.standby} kHz (teker: 1 · Shift: 10)`, (s, f) => sys.adjust('adf.standby', s * (f ? 10 : 1)), { also: ['ADF1.frq-low'], min: 0.018 }); dim('ADF1.knob2', 'ADF volume', 'ADF ses', null, 0.016);
    const MODES = ['OFF', 'SBY', 'ON', 'ALT']; this.kn.XPDR_knob2 = () => MODES.indexOf(st().xpdr.mode) * 30;
    knob('XPDR.knob2', 'Transponder mode', () => `Transponder ${st().xpdr.mode} · ${st().xpdr.code}`, (s) => sys.set('xpdr.mode', MODES[clamp(MODES.indexOf(st().xpdr.mode) + s, 0, 3)]), { min: 0.018 });
    knob('XPDR.frq-high', 'Squawk', () => `Transponder kodu ${st().xpdr.code} (teker: 1 · Shift: 100)`, (s, f) => sys.adjust('xpdr.code', s * (f ? 100 : 1)), { also: ['XPDR.frq-low'], min: 0.018 });
    btn('ATC.flipflop', 'IDENT', () => 'Transponder IDENT', () => sys.press('xpdr.ident'));
    const baro = (obj, guide) => knob(obj, guide, () => `Altimetre ayarı ${st().altimeter.baro.toFixed(2)} inHg · ${Math.round(st().altimeter.baro * 33.8639)} hPa`, (s, f) => sys.set('altimeter.baro', st().altimeter.baro + s * (f ? 0.1 : 0.01)), { min: 0.018 });
    baro('BaroKnob', 'Altimeter setting'); baro('BaroKnob.001', 'Altimeter 2 setting');
    const alt = (d) => { A.alertOff = false; sys.set('ap.altTarget', clamp((st().ap.altTarget || 0) + d, 0, 35000)); }, altT = () => `Otopilot irtifası ${Math.round(st().ap.altTarget || 0)} ft (teker: 100 · Shift: 1000)`;
    knob('altalert.knob', 'KAP ALT knob', altT, (s, f) => alt(s * (f ? 1000 : 100)), { min: 0.015 });
    { const b = this._sbox('alerter.d1', 0.004, 0.012); this.addControl({ ...b, size: [0.03, 0.014, 0.012], guide: 'Altitude select', cursor: 'ew-resize', label: () => `Seçili irtifa ${Math.round(st().ap.altTarget || 0)} ft (teker: 1000)`, click: (l) => alt(l.x > 0 ? 1000 : -1000), wheel: (s) => alt(s * 1000) }); }
    const hdg = (o, guide) => knob(o, guide, () => `HDG bug ${deg3(st().ap.hdgBug)}°`, (s, f) => sys.set('ap.hdgBug', wrap360(st().ap.hdgBug + s * (f ? 10 : 1))), { min: 0.02 }), crs = (o, guide) => knob(o, guide, () => `NAV1 kurs ${deg3(st().nav1.obs)}°`, (s, f) => sys.set('nav1.obs', wrap360(st().nav1.obs + s * (f ? 10 : 1))), { min: 0.02 });
    hdg('HDGset.knob1.L', 'Heading bug'); hdg('HDGset.knob1.R', 'Heading bug 2'); crs('CRSset1.knob1', 'NAV1 OBS'); crs('CRSset2.knob1', 'NAV1 OBS 2');
    // painted keys of the EFIS and radar units on the pedestal
    const key = (p, guide, label, spec, s = 0.013) => this.addControl({ pos: [p[0], p[1] + 0.003, p[2]], size: [s, 0.008, s], guide, cursor: 'pointer', label, ...spec });
    for (const [p, T] of [[SPOT.dh1, ''], [SPOT.dh2, ' 2']]) key(p, 'DH' + T, () => `Karar yüksekliği (DH) ${A.dh} ft (teker: 10 · Shift: 100)`, { cursor: 'ew-resize', click: (l, e) => (A.dh = clamp(A.dh + (l.x > 0 ? 10 : -10) * (e?.shiftKey ? 10 : 1), 0, 2500)), wheel: (s, e) => (A.dh = clamp(A.dh + s * (e?.shiftKey ? 100 : 10), 0, 2500)) }, 0.02);
    // --- bearing pointer sources of the two RMIs (DME follows NAV1)
    [['11', 0, 0, 'DME NAV1'], ['12', 0, 1, 'DME NAV2'], ['21', 1, 0, 'DME NAV1 2'], ['22', 1, 1, 'DME NAV2 2']].forEach(([o, s, n, guide]) => btn('BrgPtr' + o, guide, () => `${s ? 'Yardımcı' : 'Kaptan'} RMI ${n ? 'çift' : 'tek'} ibre: ${A.rmi[s][n] ? 'ADF' : `VOR ${n + 1}`} (tıkla: değiştir)`, () => (A.rmi[s][n] ^= 1), 0.003, 0.011));
    for (const [o, s, n, E] of [['RMI.btn1', 0, 0, ''], ['RMI.btn2', 0, 1, ' 2'], ['RMI.btn1.002', 1, 0, ' 3'], ['RMI.btn2.002', 1, 1, ' 4']]) btn(o, 'RMI needle' + (E || ' 1'), () => `RMI ${n ? 'çift' : 'tek'} ibre: ${A.rmi[s][n] ? 'ADF' : `VOR ${n + 1}`}`, () => (A.rmi[s][n] ^= 1), 0.002, 0.011);
    for (const [o, T] of [['CrsSel.L', ''], ['CrsSel.R', ' 2']]) btn(o, 'DME mode' + T, () => `Kurs doğrudan istasyona (${deg3(st().nav1.obs)}°)`, () => { const n = this._r?.nav1; if (n?.valid && n.radial != null && !n.isLoc) sys.set('nav1.obs', wrap360(Math.round(n.radial + 180))); }, 0.003, 0.011);
    // --- colour map
    const M = this.mfd, mk = (p, k, guide, t) => key(p, guide, () => `Harita: ${t} ${on(M.key[k])}`, { click: () => M.toggle(k) });
    mk(SPOT.tgt, 'arpt', 'Map airports', 'havaalanları'); mk(SPOT.hld, 'nd-centered', 'Map centre', 'uçak ortada'); mk(SPOT.stb, 'sta', 'Map stations', 'VOR / NDB');
    this.kn.Navdata1_knob_003 = () => M.mode * 40; this.kn.Navdata1_knob_004 = () => M.ri * 30;
    knob('Navdata1.knob.003', 'Map mode', () => `Harita modu: ${['ND', 'MAP (kuzey yukarı)', 'RDR'][M.mode]}`, (s) => M.setMode(s), { min: 0.02 }); knob('Navdata1.knob.004', 'Map range', () => `Harita menzili ${M.rangeNm} NM`, (s) => M.range(s), { min: 0.02 });
    // --- autopilot: the mode selectors of both pilots and the controller on the pedestal
    const HINT = { AP: 'aç / kapa', HDG: "heading bug'ı izle", NAV: 'VOR / LOC izle', APR: 'ILS yaklaşma', REV: 'back course', ALT: 'irtifayı tut', ARM: 'hedef irtifada yakala', UP: 'VS +100 / irtifa +', DN: 'VS −100 / irtifa −', BARO: 'irtifa ikazını sil, baro ayarını göster' };
    const ap = (o, b, E = '', pad = 0.003, min = 0.012) => btn(o, `KAP ${b}${E}`, () => `Otopilot ${b} — ${HINT[b]}`, () => { if (b === 'BARO') A.alertOff = true; sys.press('ap.' + b); }, pad, min);
    ap('AP-toggle', 'AP', '', 0.003, 0.014); for (const [S, E] of [['L', ''], ['R', ' 2']]) for (const [o, b] of [['HDG', 'HDG'], ['NAV', 'NAV'], ['APPR', 'APR'], ['BC', 'REV'], ['ALT', 'ALT'], ['ALTS', 'ARM']]) ap(`${o}.btn.${S}`, b, E, 0.001, 0.01);
    ap('Pitch.up', 'UP'); ap('Pitch.dn', 'DN'); ap('altalert.cancel', 'BARO');
    for (const [o, k, t] of [['Mstr.Warningoff', 'warn', 'MASTER WARNING'], ['Mstr.Ctnoff', 'caut', 'MASTER CAUTION']]) for (const s of [-1, 1]) { const b = this._sbox(o, 0.004, 0.02, s); if (b) this.addControl({ ...b, guide: t.replace(/\w+/g, (w) => w[0] + w.slice(1).toLowerCase()) + (s > 0 ? ' 2' : ''), cursor: 'pointer', label: () => `${t} (tıkla: sustur)`, click: () => (this.props.alerts[k] = 0) }); }
  }

  _push(o) { this.anim.press[idOf(o)] = 1; }

  // hit box of an object of the model (exact name); side -1 / 1: only the triangles left / right of the middle
  _sbox(obj, pad, min, side = 0) {
    const b = new THREE.Box3();
    for (const x of this.pit.boxes) if (x.obj === obj) b.union(x.b);
    if (b.isEmpty()) return null;
    if (side) { const w = 0.021; if (side < 0) b.max.x = b.min.x + w; else b.min.x = b.max.x - w; } // (one object with a part in front of each pilot)
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    return { pos: c.toArray(), size: [Math.max(min, s.x + pad), Math.max(min, s.y + pad), Math.max(min, s.z + pad)] };
  }

  update(dt, r, inside) {
    this._r = r;
    this.inside = inside;
    if (!this.root) return;
    // from outside the cabin is only seen through the windows: every 4th frame is enough
    if (!inside) { this._acc = (this._acc || 0) + dt; if ((this._n = (this._n || 0) + 1) % 4 && dt) return; dt = this._acc; this._acc = 0; }
    const st = this.sys.state, c = this.fm.controls, A = this.anim;
    A.pitch = ease(A.pitch, c.pitch || 0, dt, 12); A.roll = ease(A.roll, c.roll || 0, dt, 12); A.yaw = ease(A.yaw, c.yaw || 0, dt, 12);
    A.trimP = ease(A.trimP || 0, c.trim || 0, dt, 8); A.trimR = ease(A.trimR || 0, c.aileronTrim || 0, dt, 8); A.trimY = ease(A.trimY || 0, c.rudderTrim || 0, dt, 8);
    A.gear = ease(A.gear, st.gear.handle === 'UP' ? 0 : 1, dt, 9); A.flap = ease(A.flap, c.flaps || 0, dt, 9); A.pb = ease(A.pb, c.parkingBrake ? 1 : 0, dt, 8);
    A.flapLev = flapTravel(A.flap); A.flapPos = flapTravel(this.fm.flap || 0); A.pbIn = 1 - A.pb;
    const rev = st.engine.reverse || 0;
    for (const i of [0, 1]) { const e = st['engine' + (i + 1)] || {}; for (const [k, v] of [['thr', rev > 0 ? -rev : this.sys.throttleOf(i)], ['prop', e.prop ?? 1], ['cond', e.cond ?? 0]]) A.lev[k][i] = ease(A.lev[k][i], leverPos(k, v), dt, 14); }
    for (const k in this.sw) A.sw[k] = ease(A.sw[k] ?? 0, +this.sw[k]() || 0, dt, 22);
    for (const k in this.kn) { const t = this.kn[k]; A.kn[k] = ease(A.kn[k] ?? 0, typeof t === 'function' ? t() || 0 : t, dt, 16); }
    for (const k in A.press) if (A.press[k]) A.press[k] = Math.max(0, A.press[k] - dt * 5);
    this.stallT = Math.max(0, (this.stallT || 0) - dt); this.gov = Math.max(0, (this.gov || 0) - dt); A.test = this.stallT > 0;
    for (const k in OWNSW) { const s = OWNSW[k]; s.v = ease(s.v ?? 0, s.f?.() ? 1 : 0, dt, 22); this.toggles[k].rotation.x = (0.5 - s.v) * 0.66; }
    this.props.update(r, dt);
    for (const l of this.levers) {
      const a = -l.v() * l.deg * DEG, y = l.p.y - l.c.y, z = l.p.z - l.c.z;
      l.hit.position.set(l.p.x, l.c.y + y * Math.cos(a) - z * Math.sin(a), l.c.z + y * Math.sin(a) + z * Math.cos(a)); l.hit.updateMatrixWorld();
    }
    const night = !!this.world?.isNight, dusk = clamp(this.world?.sky?.night ?? (night ? 1 : 0), 0, 1);
    const panel = this.sys.powered ? st.lights.panel || 0 : 0, light = panel * (0.1 + 0.9 * dusk), glow = light * (0.3 + 0.7 * dusk), day = this.cab ? 0 : 1 - dusk;
    this.cab?.update(this.ac.root, this.world, GAIN * (1 - 0.5 * dusk)); // (at night the walls stay dark beside the lit panel)
    this.cabinLight.intensity = 0.42 * day + 0.012 + panel * 0.03 * dusk;
    this.cabinLight2.intensity = 0.7 * day + 0.02 + (this.loc?.cab && this.sys.powered ? 0.5 : 0);
    this.panelLight.intensity = panel * 0.35 * dusk;
    const k = this.sys.powered ? 0.95 - 0.5 * dusk : 0; for (const m of this.lit) m.emissive.setScalar(k);
    for (const m of this.glow) m.emissive.setRGB(0.34 * glow, 0.3 * glow, 0.23 * glow);
    for (const m of this.labels || []) m.emissive.setRGB(0.34 * glow, 0.3 * glow, 0.23 * glow);
    this.pit.update(dt, glow);
    this.screens.update(dt, r, dusk);
    this.mfd.update(dt, r, dusk);
  }

  setVisible() {} // (always there: seen through the windows from outside)
}

// ---------------------------------------------------------------------------------- places in the pit frame, measured on the model
const FACE = { sub: [0, 0.585, 0.811] };
const MAP = { x: 0.0125, y: -0.3885, z: -4.6492, w: 0.0845, h: 0.0621 }, BARO = (x) => [[x, -0.2607, x + 0.0187, -0.2537, 0.0037], [x + 0.8374, -0.2607, x + 0.8561, -0.2537, 0.0037]];
const RAD = (x) => [x, -0.265, x + 0.0861, -0.2229], LOW = (x) => [x, -0.4, x + 0.0837, -0.3612];
const TUBES = {
  adi: [[-0.4203, -0.2519], [0.4164, -0.2519]], hsi: [[-0.4203, -0.3677], [0.4164, -0.3677]], w: 0.109, h: 0.0924, z: -4.6447, gps: [0.1183, -0.3445, 0.1916, -0.3117, -0.0032],
  win: { com1: RAD(-0.1289), nav1: RAD(-0.0568), nav2: RAD(0.0953), com2: RAD(0.1682), adf: LOW(-0.1256), atc: LOW(0.161), baroMb: BARO(-0.3337), baroIn: BARO(-0.31) },
};
const SPOT = { dh1: [-0.0576, -0.784, -4.0418], dh2: [0.1057, -0.784, -4.0418], tgt: [0.0646, -0.784, -3.9871], hld: [0.0834, -0.784, -3.9871], stb: [0.1022, -0.784, -3.9871] };
const OWNSW = { sync: { at: [-0.4075, -0.5474, -4.5672], a: Math.atan2(0.585, 0.811), label: 'PROP SYNC' }, dump: { at: [0.0572, -0.784, -3.9247], a: Math.PI / 2 } };
