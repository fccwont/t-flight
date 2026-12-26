// F-117A cockpit, rebuilt from photographs of the real office (USAF 061006-F-1234S-009 / -014 and the NMUSAF
// 85-0806 panel / left / right console photos, public domain; copies in _dbg/f117ref/). The model's own simple
// interior is hidden while this one is shown (it stays for the far exterior view).
//   - main panel: the faceted "house" panel in matte black: left / right monochrome MFDs, the large IRADS display in
//     the centre (a real render of the world from the turret, white-hot / black-hot), standby attitude below it;
//     steam gauges left (AIRSPEED, AOA, BETA) and right (VSI, ALT), the lit-caption keypad, the L / R ENGINE counter
//     panel (CORE RPM, EGT, FF, FAN RPM), MASTER ARM / bay doors, L / R ENG FIRE + APU FIRE buttons, clock, HYD
//     and brake gauges, cabin altitude, checklist placards; HUD combiner on the glareshield
//   - left knee panel: gear handle + lights, drag chute T-handle; right knee panel: caution light panel (24 lights)
//   - left console: exterior lights, throttle quadrant with two throttles, ENGINE START (BATT / JFS / L / R ENG),
//     canopy, fuel panel, safety-pin stowage; right console: avionics power / anti-ice, data-entry computer with its
//     keypad and display, UHF comm, interior lights (INST / CONSOLE / FLOOD), emergency manual chute handle
//   - centre stick, rudder pedals, ACES II seat with harness, tub walls, grey canopy sills, aft bulkhead
//   - night: red-white floodlights, backlit legends, dimmable displays
// Interface used by main.js / f117aircraft.js: group, ctl, state, build(), update(dt, s), pointer(), dragMove(),
// dragEnd(); dynamic parts are referenced from this object so main's batchStatic() keeps them separate.
import * as THREE from 'three';
import { pitPx, PIT } from '../world/gfx.js';
import { panelTextures, panelMaterial, panelMesh, mats, toggleSwitch, knob, rbox, guard, wallTextures, crinkleNormal, fitUV, FONT } from './cockpitParts.js';
import { Cockpit } from './cockpit.js';
import { hasF16, f16Part, f16Throttle, f16Zones, retire } from './f16parts.js';
import { microSurface } from '../aircraft/pitLook.js';
import { gauge, enginePanel, captionKeypad, cautionPanel, litButton, displayBezel, hwMats, canvasTex } from './f117pit.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// equipment plates on the main panel (NMUSAF photo): each instrument group sits on its own bolted plate with a seam,
// a worn light edge and quarter-turn fasteners; rubbed paint along the lower edge where gloves and kneeboards hit
const PLATES = [[-0.425, 0.066, 0.13, 0.062], [-0.415, -0.012, 0.112, 0.112], [-0.235, 0.027, 0.222, 0.222], [0.235, 0.027, 0.222, 0.222], [0.418, 0.077, 0.082, 0.082], [0.415, -0.03, 0.104, 0.104],
  [-0.235, -0.19, 0.236, 0.13], [0.187, -0.135, 0.14, 0.062], [0.187, -0.225, 0.14, 0.062], [0.31, -0.224, 0.112, 0.068], [0, -0.153, 0.158, 0.15], [0.21, 0.157, 0.118, 0.04], [-0.255, 0.157, 0.13, 0.044]];
const subPlates = ({ g, hg, rg, X, Y, px, W, H }) => {
  let s = 77; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const [x, y, w, h] of PLATES) {
    const x0 = X(x - w / 2), y0 = Y(y + 0.0475 + h / 2), pw = w * px, ph = h * px, v = 38 + R() * 12;
    g.fillStyle = `rgb(${v},${v + 1},${v + 3})`; g.fillRect(x0, y0, pw, ph);
    g.strokeStyle = '#050506'; g.lineWidth = 4; g.strokeRect(x0, y0, pw, ph); hg.strokeStyle = '#202020'; hg.lineWidth = 5; hg.strokeRect(x0, y0, pw, ph);
    g.strokeStyle = 'rgba(190,196,200,0.30)'; g.lineWidth = 1.6; g.setLineDash([30 + R() * 50, 8 + R() * 30, 12, 20 + R() * 40]); g.strokeRect(x0 + 5, y0 + 5, pw - 10, ph - 10); g.setLineDash([]);
    for (const [cx, cy] of [[11, 11], [pw - 11, 11], [11, ph - 11], [pw - 11, ph - 11]]) {
      const r = 6.2, a = R() * 3; g.fillStyle = '#8b9094'; g.beginPath(); g.arc(x0 + cx, y0 + cy, r, 0, 7); g.fill(); g.strokeStyle = '#1b1c1e'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0 + cx - r * Math.cos(a), y0 + cy - r * Math.sin(a)); g.lineTo(x0 + cx + r * Math.cos(a), y0 + cy + r * Math.sin(a)); g.stroke();
      hg.fillStyle = '#c0c0c0'; hg.beginPath(); hg.arc(x0 + cx, y0 + cy, r, 0, 7); hg.fill(); rg.fillStyle = '#707070'; rg.beginPath(); rg.arc(x0 + cx, y0 + cy, r, 0, 7); rg.fill(); }
  }
  for (let i = 0; i < 260; i++) { const y = H * (1 - R() * R() * 0.3), x = R() * W, l = 6 + R() * 46; g.strokeStyle = `rgba(150,154,158,${0.05 + R() * 0.16})`; g.lineWidth = 0.7 + R() * 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (R() - 0.5) * 12); g.stroke(); }
};
// handling marks / smudges on the worn black panels (roughness breakup only: bump on smooth paint reads as sand)
const worn = (mt, r = 0.3) => { microSurface(mt, r, 0); return mt; };
const TILT = -Math.atan2(0.31, 0.95); // the panel leans back
const PANEL_O = [0, 0.58, -5.43]; // panel frame origin (body m)
// [name, panel-local x, y, w, h, px w, px h]
const SCREENS = [
  ['mfdL', -0.235, 0.027, 0.17, 0.169, 1024, 1024],
  ['irads', 0, 0.047, 0.19, 0.19, 1024, 1024],
  ['mfdR', 0.235, 0.027, 0.17, 0.169, 1024, 1024],
  ['ufd', 0, -0.153, 0.12, 0.115, 512, 512],
];
const PAGES = { mfdL: ['TSD', 'FUEL', 'ENG'], mfdR: ['ENG', 'SMS', 'ADI'], ufd: ['ISFD'] };
const MONO = { mfdL: true, mfdR: true }; // the F-117's MFDs are monochrome green

// IRADS look: luminance -> white-hot (or black-hot), contrast, sensor noise, scan lines
const IR_FS = /* glsl */ `
  uniform sampler2D tMap; uniform float uTime, uBlack, uOn;
  varying vec2 vUv;
  #include <logdepthbuf_pars_fragment>
  float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 3.7) * 43758.5453); }
  void main() {
    #include <logdepthbuf_fragment>
    vec3 c = texture2D(tMap, vUv).rgb;
    float l = dot(c, vec3(0.3, 0.55, 0.15));
    l = pow(clamp(l * 1.25, 0.0, 1.0), 0.8);
    if (uBlack > 0.5) l = 1.0 - l;
    l = mix(0.5, l, 1.35) + (h(floor(vUv * 420.0)) - 0.5) * 0.05 - 0.03 * step(0.5, fract(vUv.y * 240.0));
    vec2 d = vUv - 0.5; l *= 1.0 - dot(d, d) * 0.6;
    gl_FragColor = vec4(vec3(clamp(l, 0.0, 1.0)) * uOn, 1.0);
  }`;
const IR_VS = /* glsl */ `
  varying vec2 vUv;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }`;

export class F117Cockpit {
  constructor({ fm, body, eye, world, renderer, scene }) {
    Object.assign(this, { fm, body, eye, world, renderer, scene });
    this.group = new THREE.Group();
    this.group.name = 'cockpit';
    this.dressOpts = { wear: 1.5, dust: 0.35 };
    this.screens = {};
    this.clickables = [];
    this.switches = [];
    this.gauges = [];
    this.litPanels = []; // panel materials with backlit legends
    this.t = 0; this.k = 0; this.gk = 0;
    this.ctl = {};
    this.state = { masterArm: false, panelLights: 0.6, pages: {} };
    this.reach = 1.4;
    this.irT = 0;
    this.irBlack = 0;
  }

  // ------------------------------------------------------------------------------------------------ build
  build() {
    const g = this.group;
    this.body.add(g);
    this._tub();
    this._panel();
    this._kneePanels();
    this._consoles();
    this._stickPedals();
    this._seat();
    this._hud();
    // only the big shapes cast sun shadows
    const bb = new THREE.Box3(), sz = new THREE.Vector3();
    g.updateMatrixWorld(true);
    g.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = bb.setFromObject(o).getSize(sz).length() > 0.25; } });
    // the scene env ignores envMapIntensity unless bound per material (Cockpit._bindSceneEnv): without this the black
    // office read mid grey. Anchor: the IRADS screen (never batched, always drawn while inside).
    // deep tub under a narrow faceted canopy: materials left at the default env strength (1) lit the walls / floor
    // like an open deck -> 0.4; the whole office then takes 0.7 of the scene env (sky occluded by sills + frames)
    const seen = new Set();
    g.traverse((o) => { if (o.isMesh) for (const mt of [].concat(o.material)) if (mt && !seen.has(mt) && mt.envMapIntensity === 1 && !mt.transparent) { seen.add(mt); mt.envMapIntensity = 0.4; } });
    this.envScale = 0.7;
    this.irMesh.frustumCulled = false;
    Cockpit.prototype._bindSceneEnv.call(this, this.irMesh);
    // night floods (canopy-rail lamps, red-white) and day skylight
    this.floods = [[-0.5, 0.95, -5.0, 0xffb7a6], [0.5, 0.95, -5.0, 0xffb7a6], [0, 0.98, -4.55, 0xffd8c8]].map(([x, y, z, c]) => {
      const l = new THREE.PointLight(c, 0, 1.6, 2); l.position.set(x, y, z); g.add(l); return l;
    });
    this.sky = new THREE.PointLight(0xe8f0ff, 0, 2.2, 1.5); this.sky.position.set(0, 1.25, -4.9); g.add(this.sky);
    import('./mfd.js').then(({ MfdRenderer }) => {
      this.mfd = new MfdRenderer(this.world);
      this.PAGES = PAGES;
      for (const n of Object.keys(PAGES)) this.state.pages[n] = PAGES[n][0];
      this.redrawAll = true;
    }).catch((e) => console.warn('MFD pages unavailable:', e));
    this._hideModelOffice();
  }

  // the model's own interior is hidden whenever this cockpit is shown (decided one frame late via the canopy glass)
  _hideModelOffice() {
    this.modelOffice = this.body.getObjectByName('cockpit_int_5');
    if (!this.modelOffice) return;
    const hook = this.body.getObjectByName('canopy_glass_4') || this.body.getObjectByName('canopy_3');
    const flip = () => { this.modelOffice.visible = !this.group.visible; };
    hook?.traverse((o) => { if (o.isMesh) o.onBeforeRender = flip; });
  }

  // panel frame: x right, y up the panel, z out of the panel toward the pilot
  _pf() {
    const P = new THREE.Group();
    P.position.set(...PANEL_O);
    P.rotation.x = TILT;
    this.group.add(P);
    return P;
  }

  _lit(mat) { if (mat.userData?.panelLit || mat.emissiveMap) this.litPanels.push(mat); return mat; }

  // ------------------------------------------------------------------------------------------------ tub
  _tub() {
    const g = this.group, m = mats(), H = hwMats();
    const wt = wallTextures(1.9, 0.8, { color: '#1e2022', px: 600, frames: 0.2 });
    const wallMat = new THREE.MeshStandardMaterial({ map: wt.map, normalMap: wt.normalMap, roughnessMap: wt.roughnessMap, color: 0x8e9196, roughness: 0.85, metalness: 0.1 });
    wallMat.envMapIntensity = 0.4;
    // floor with anti-slip texture
    const { ctx, tex } = canvasTex(512, 512);
    // diamond tread plate, black paint worn off the ridges where the heels rest
    ctx.fillStyle = '#0d0e0f'; ctx.fillRect(0, 0, 512, 512);
    ctx.lineCap = 'round';
    for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const x = i * 32 + 16, y = j * 32 + 16, s = (i + j) % 2 ? 1 : -1; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(x - 8, y - 8 * s + 2); ctx.lineTo(x + 8, y + 8 * s + 2); ctx.stroke(); const v = 34 + Math.random() * 34; ctx.strokeStyle = `rgb(${v},${v + 1},${v + 2})`; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x - 8, y - 8 * s); ctx.lineTo(x + 8, y + 8 * s); ctx.stroke(); }
    for (let i = 0; i < 2600; i++) { const v = 18 + Math.random() * 22; ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3, 4);
    const floorMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0.05 });
    const floor = rbox(1.3, 0.025, 1.9, 0.01, floorMat); floor.position.set(0, -0.135, -5.02); g.add(floor);
    // side walls (frames, rivets) from the floor up to the canopy sill
    for (const sx of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.8), wallMat);
      w.position.set(sx * 0.645, 0.27, -5.02); w.rotation.y = -sx * Math.PI / 2; g.add(w);
      // canopy sill: the big grey padded rail with the defog vent grille (as in the photos)
      const sill = rbox(0.13, 0.1, 1.95, 0.035, H.sill); sill.position.set(sx * 0.6, 0.705, -5.0); g.add(sill);
      const vent = rbox(0.012, 0.024, 1.2, 0.004, m.black); vent.position.set(sx * 0.534, 0.72, -5.15); g.add(vent);
      for (const z of [-5.75, -4.3]) { const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.012, 18), H.worn); lamp.position.set(sx * 0.6, 0.76, z); g.add(lamp); }
    }
    // front bulkhead under the panel (pedal well) and aft bulkhead behind the seat
        const ab = rbox(1.3, 1.15, 0.04, 0.01, wallMat); ab.position.set(0, 0.44, -4.05); g.add(ab);
    // turtle deck under the aft canopy
    const td = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.95), m.dark);
    td.position.set(0, 0.92, -3.62); td.rotation.x = -Math.PI / 2 + 0.33; g.add(td);
    const box1 = rbox(0.3, 0.12, 0.22, 0.012, m.dark); box1.position.set(-0.22, 1.05, -3.85); g.add(box1);
    const box2 = rbox(0.22, 0.09, 0.18, 0.012, m.black); box2.position.set(0.24, 1.04, -3.8); g.add(box2);
    // pedal well: the nose skin pokes into the well under the panel (at y ~0.12) and read as a sunlit white floor;
    // a dark ribbed liner covers it (the pedals stand on it)
    const well = rbox(1.0, 0.02, 0.7, 0.008, floorMat); well.position.set(0, 0.125, -5.64); g.add(well);
    const riser = rbox(1.0, 0.26, 0.02, 0.006, wallMat); riser.position.set(0, -0.005, -5.29); g.add(riser);
    const kick = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.2), H.recess); kick.position.set(0, 0.23, -5.98); g.add(kick);
    // under-panel closure: the well between the panel's lower edge and the floor is dark
    const up = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.62), H.recess); up.position.set(0, 0.32, -5.9); g.add(up);
    // glareshield coaming forward of the panel up to the windscreen (hides the inside of the nose skin)
    const coam = rbox(1.0, 0.03, 0.75, 0.01, m.black); coam.position.set(0, 0.745, -5.92);
    coam.material = new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.9, metalness: 0.05, normalMap: crinkleNormal(5) }); g.add(coam);
  }

  // ------------------------------------------------------------------------------------------------ main panel
  _panel() {
    const P = this._pf(), m = mats(), H = hwMats();
    this.panelFrame = P;
    // faceted outline (the "house" of the real panel), display openings cut out
    const shape = new THREE.Shape();
    shape.moveTo(-0.5, -0.3); shape.lineTo(0.5, -0.3); shape.lineTo(0.5, 0.1); shape.lineTo(0.22, 0.205); shape.lineTo(-0.22, 0.205); shape.lineTo(-0.5, 0.1); shape.closePath();
    for (const [, x, y, w, h] of SCREENS) {
      const hp = new THREE.Path(), hw = w / 2 + 0.002, hh = h / 2 + 0.002;
      hp.moveTo(x - hw, y - hh); hp.lineTo(x - hw, y + hh); hp.lineTo(x + hw, y + hh); hp.lineTo(x + hw, y - hh); hp.closePath();
      shape.holes.push(hp);
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 4 });
    geo.translate(0, 0, -0.025);
    fitUV(geo, 1.006, 0.511, 0, -0.0475);
    const L = (t, x, y, s = 0.0075, extra = {}) => ({ t, x, y: y + 0.0475, s, ...extra });
    const legends = [
      L('LDG CHECK LIST', -0.42, -0.067, 0.0055, { a: 'center' }),
      L('MASTER ARM', -0.29, -0.14, 0.0065), L('ARM', -0.29, -0.158, 0.005), L('SAFE', -0.29, -0.235, 0.005),
      L('WPN BAY', -0.235, -0.14, 0.0065), L('OPEN', -0.235, -0.158, 0.005), L('CLOSE', -0.235, -0.235, 0.005),
      L('LAUNCHER', -0.16, -0.14, 0.0065), L('JETTISON', -0.16, -0.152, 0.0065),
      L('PUSH TO TEST', -0.235, -0.115, 0.0055),
      L('DIMMER', -0.32, -0.26, 0.0055),
      L('T/O CHECK LIST', 0.31, -0.205, 0.0055), L('CANOPY · SEAT', 0.31, -0.219, 0.005), L('FCS RESET · TRIM', 0.31, -0.231, 0.005), L('PITOT HEAT · LIGHTS', 0.31, -0.243, 0.005),
      L('FCS', -0.215, 0.168, 0.006), L('CAUTION', -0.3, 0.188, 0.006),
      L('TRIM', 0, -0.262, 0.006),
    ];
    const marks = [
      { type: 'box', x: -0.42, y: -0.067 + 0.0475, w: 0.11, h: 0.016 },
      { type: 'box', x: 0.31, y: -0.224 + 0.0475, w: 0.1, h: 0.055 },
      { type: 'box', x: -0.235, y: -0.19 + 0.0475, w: 0.2, h: 0.11 },
    ];
    const tx = panelTextures({ w: 1.006, h: 0.511, color: '#26282a', legends, marks, screws: true, wear: 2.2, px: 2000, paint: subPlates });
    const pm = this._lit(worn(panelMaterial(tx, { roughness: 0.82, env: 0.35 })));
    const panel = new THREE.Mesh(geo, [pm, m.black]);
    P.add(panel);
    this.panelMat = pm;
    // ---- displays ----
    for (let [name, x, y, w, h, pw, ph] of SCREENS) {
      pw = pitPx(pw); ph = pitPx(ph);
      const holder = new THREE.Group(); holder.position.set(x, y, 0); P.add(holder);
      holder.add(displayBezel(w, h, name === 'ufd' ? 0 : 5, { frame: name === 'irads' ? 0.016 : 0.02 }));
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), H.glass); glass.position.z = -0.0015; glass.renderOrder = 3; holder.add(glass);
      let mesh;
      if (name === 'irads') {
        this.irRT = new THREE.WebGLRenderTarget(pitPx(768), pitPx(768), { type: THREE.UnsignedByteType });
        this.irRT.texture.colorSpace = THREE.SRGBColorSpace;
        this.irMat = new THREE.ShaderMaterial({ uniforms: { tMap: { value: this.irRT.texture }, uTime: { value: 0 }, uBlack: { value: 0 }, uOn: { value: 1 } }, vertexShader: IR_VS, fragmentShader: IR_FS, toneMapped: false });
        mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.irMat);
        mesh.position.z = -0.004;
        holder.add(mesh);
        this.irMesh = mesh;
        const { cv, ctx, tex } = canvasTex(pw, ph);
        const sym = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false }));
        sym.position.z = -0.0032; sym.renderOrder = 4; holder.add(sym);
        this.irSym = { cv, ctx, tex, mat: sym.material };
        this.irCam = new THREE.PerspectiveCamera(6, 1, 5, 60000);
        this.clickables.push({ obj: mesh, label: 'IRADS kızılötesi hedefleme — tıkla: beyaz-sıcak / siyah-sıcak', act: () => { this.irBlack = 1 - this.irBlack; } });
      } else {
        const { cv, ctx, tex } = canvasTex(pw, ph);
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, pw, ph);
        mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(0.92, 0.92, 0.92) }));
        mesh.position.z = -0.004;
        holder.add(mesh);
        const off = MONO[name] ? canvasTex(pw, ph) : null;
        this.screens[name] = { cv, ctx, tex, w: pw, h: ph, mesh, off };
        if (name !== 'ufd') this.clickables.push({ obj: mesh, label: 'MFD — tıkla: sayfa değiştir (kenar tuşları: sayfa seçenekleri)', screen: name });
      }
    }
    // ---- steam gauges ----
    const gauge2 = (kind, x, y, r, px) => { const gg = gauge(kind, r, px); gg.group.position.set(x, y, 0); P.add(gg.group); this.gauges.push(gg); return gg; };
    this.gIas = gauge2('ias', -0.415, -0.012, 0.047, 512);
    this.gAoa = gauge2('aoa', -0.392, 0.083, 0.027);
    this.gBeta = gauge2('beta', -0.462, 0.058, 0.022, 256);
    this.gVsi = gauge2('vsi', 0.418, 0.077, 0.034);
    this.gAlt = gauge2('alt', 0.415, -0.03, 0.044, 512);
    this.gClock = gauge2('clock', 0.15, -0.135, 0.027, 256);
    this.gHyd1 = gauge2('hyd', 0.225, -0.135, 0.022, 256);
    this.gHyd2 = gauge2('hyd', 0.287, -0.135, 0.022, 256);
    this.gCabin = gauge2('cabin', 0.15, -0.225, 0.024, 256);
    this.gBrake = gauge2('brake', 0.225, -0.225, 0.022, 256);
    // ---- L / R ENGINE counters ----
    this.engPanel = enginePanel(0.13, 0.19);
    this.engPanel.group.position.set(0.42, -0.19, 0); P.add(this.engPanel.group);
    // ---- caption keypad (telemetry / recording / bay cameras ...) ----
    const KEYS = [['TELEMETRY', 'ON'], ['WPN BAY', 'AUTO  MAN'], ['MAX TW PWR', 'OPEN AUTO'], ['RECORD', ''],
      ['TRACKING', 'BEACON'], ['BAY', 'CAMERAS'], ['VOICE RCDR', 'MAN'], ['STOP', ''],
      ['SCAN', 'VALVE'], ['EXT', 'CAMERAS'], ['RATE OF', 'SINK'], ['PASS 1', ''],
      ['INSTR PKG', 'TEMP'], ['TGL', 'CAMERA'], ['PILOT', 'EVENT'], ['PASS 2', ''],
      ['LAMP', 'TEST'], ['IRADS', 'BORESIGHT'], ['DLIR', 'STOW'], ['CALIB', '']];
    const kp = captionKeypad(0.128, 0.165, KEYS, { cols: 4, colors: KEYS.map((k, i) => (i % 4 === 3 ? '#ffd79a' : '#cfe8cf')) });
    kp.group.position.set(-0.42, -0.19, 0); P.add(kp.group);
    this.keypadMat = this._lit(kp.mat);
    // ---- fire buttons, master caution, FCS lamp ----
    const lb = (t, x, y, s, col, off) => { const b = litButton(t, s, col, off); b.group.position.set(x, y, 0); P.add(b.group); return b; };
    this.fireL = lb('L-ENG\nFIRE', 0.175, 0.157, 0.024, 0xff2010, '#3a120e');
    this.fireR = lb('R-ENG\nFIRE', 0.21, 0.157, 0.024, 0xff2010, '#3a120e');
    this.fireA = lb('APU\nFIRE', 0.245, 0.157, 0.024, 0xff2010, '#3a120e');
    this.mcBtn = lb('MASTER\nCAUTION', -0.3, 0.157, 0.03, 0xffa818, '#3a2a10');
    this.fcsLamp = lb('FCS', -0.215, 0.148, 0.02, 0xffa818, '#3a2a10');
    for (const b of [this.fireL, this.fireR, this.fireA]) this.clickables.push({ obj: b.mesh, label: 'Yangın söndürme düğmesi (test)', act: () => { this.lampTest = 1.5; } });
    this.clickables.push({ obj: this.mcBtn.mesh, label: 'MASTER CAUTION (tıkla: sustur)', act: () => { this.ack = new Set(this.lastCaut || []); } });
    // ---- master arm / weapons bay / launcher jettison ----
    const sw = (x, y, init, label, act) => {
      const s = toggleSwitch([-0.5, 0.5], init); s.group.position.set(x, y, 0); s.group.scale.setScalar(1.2); P.add(s.group);
      this.switches.push(s); this.clickables.push({ obj: s.group, label, act }); return s;
    };
    this.masterArmSw = sw(-0.29, -0.198, 0, 'MASTER ARM: ARM / SAFE', () => { this.state.masterArm = !this.state.masterArm; this.ctl.masterArm?.(this.state.masterArm); });
    const gd = guard(); gd.position.set(-0.29, -0.198, 0); gd.scale.setScalar(1.25); P.add(gd);
    this.baySwitch = sw(-0.235, -0.198, 0, 'Silah yuvası kapakları (M)', () => this.ctl.bay?.());
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.012, 24), H.redCap); jet.rotation.x = Math.PI / 2; jet.position.set(-0.16, -0.2, 0.006); P.add(jet);
    const jring = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.002, 8, 24), H.worn); jring.position.set(-0.16, -0.2, 0.003); P.add(jring);
    this.clickables.push({ obj: jet, label: 'LAUNCHER JETTISON (korumalı — devre dışı)', act: () => {} });
    // dimmer knob + battery-inop switch (left of the keypad, as in the photo)
    const dk = knob(0.008, 0.01); dk.group.position.set(-0.32, -0.245, 0); P.add(dk.group); this.dimKnob = dk;
    this.clickables.push({ obj: dk.group, label: 'Panel ışıkları (tıkla: parlaklık)', act: () => this._cyclePanelLights() });
    // trim indicator strip under the standby display
    const ti = canvasTex(512, 96); this.trimTex = ti;
    const trimMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.02), new THREE.MeshStandardMaterial({ map: ti.tex, emissiveMap: ti.tex, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 }));
    trimMesh.position.set(0, -0.245, 0.003); P.add(trimMesh); this.trimMat = this._lit(trimMesh.material);
    // screws along the facet edges (photo: big Dzus fasteners on the frame)
    const sg = new THREE.CylinderGeometry(0.0035, 0.0035, 0.002, 12);
    for (const [x, y] of [[-0.48, -0.28], [0.48, -0.28], [-0.48, 0.08], [0.48, 0.08], [-0.2, 0.19], [0.2, 0.19], [0, -0.285], [-0.34, 0.13], [0.34, 0.13]]) {
      const s = new THREE.Mesh(sg, H.screw); s.rotation.x = Math.PI / 2; s.position.set(x, y, 0.001); P.add(s);
    }
  }

  // ------------------------------------------------------------------------------------------------ knee panels
  _kneePanels() {
    const g = this.group, m = mats(), H = hwMats();
    const knee = (x, yaw, w, h, legends) => {
      const K = new THREE.Group(); K.position.set(x, 0.47, -5.27); K.rotation.set(-0.28, yaw, 0, 'YXZ'); g.add(K);
      const tx = panelTextures({ w, h, color: '#26282a', legends, screws: true, px: 1800, wear: 2 });
      K.add(panelMesh(w, h, 0.012, this._lit(worn(panelMaterial(tx))), { r: 0.004, sideMat: m.black }));
      return K;
    };
    // LEFT: gear handle (wheel knob, red lamp in the knob), three green "down" lamps, DRAG CHUTE T-handle
    const KL = knee(-0.545, 0.62, 0.15, 0.22, [
      { t: 'LANDING GEAR', x: 0, y: 0.098, s: 0.0068 }, { t: 'UP', x: 0.04, y: 0.07, s: 0.0055 }, { t: 'DN', x: 0.04, y: -0.005, s: 0.0055 },
      { t: 'DRAG', x: -0.04, y: -0.055, s: 0.0055 }, { t: 'CHUTE', x: -0.04, y: -0.066, s: 0.0055 },
      { t: 'NOSE  LEFT  RIGHT', x: 0.025, y: -0.096, s: 0.0045 },
    ]);
    const gl = new THREE.Group(); gl.position.set(0.0, 0.03, 0); KL.add(gl);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 12), H.worn); rod.rotation.x = Math.PI / 2; rod.position.z = 0.025; gl.add(rod);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0045, 12, 28), m.white); wheel.position.z = 0.052; gl.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.009, 18), new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff2010, emissiveIntensity: 0, roughness: 0.3 }));
    hub.rotation.x = Math.PI / 2; hub.position.z = 0.052; gl.add(hub);
    const slot = rbox(0.012, 0.09, 0.004, 0.003, m.black); slot.position.set(0, 0.035, 0.002); KL.add(slot);
    this.gearHandle = gl; this.gearLight = hub.material;
    this.clickables.push({ obj: wheel, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() }, { obj: hub, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() });
    this.gearLamps = [-0.03, 0.0, 0.03].map((x) => {
      const mt = new THREE.MeshStandardMaterial({ color: 0x0a1a0c, emissive: 0x30ff50, emissiveIntensity: 0, roughness: 0.35 });
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 16), mt); l.rotation.x = Math.PI / 2; l.position.set(x + 0.025, -0.083, 0.004); KL.add(l);
      return mt;
    });
    // drag chute T-handle
    const tg = new THREE.Group(); tg.position.set(-0.04, -0.03, 0); KL.add(tg);
    const ts = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.025, 10), H.worn); ts.rotation.x = Math.PI / 2; ts.position.z = 0.012; tg.add(ts);
    const tb = rbox(0.045, 0.012, 0.012, 0.004, H.worn); tb.position.z = 0.027; tg.add(tb);
    this.clickables.push({ obj: tb, label: 'DRAG CHUTE (F-117 sürükleme paraşütü — inişte otomatik değil, süs)', act: () => {} });
    // RIGHT: caution light panel
    const KR = knee(0.545, -0.62, 0.15, 0.22, [{ t: 'CAUTION LIGHTS', x: 0, y: 0.098, s: 0.0068 }, { t: 'TEST', x: 0.05, y: -0.096, s: 0.005 }]);
    this.caution = cautionPanel(0.13, 0.15);
    this.caution.group.position.set(0, 0.01, 0); KR.add(this.caution.group);
    const tst = litButton('TEST', 0.016, 0xffffff, '#2a2a2a'); tst.group.position.set(0.05, -0.08, 0); KR.add(tst.group);
    this.clickables.push({ obj: tst.mesh, label: 'Uyarı ışıkları testi', act: () => { this.lampTest = 1.5; } });
  }

  // ------------------------------------------------------------------------------------------------ consoles
  _consoles() {
    const g = this.group, m = mats(), H = hwMats();
    const Y = 0.46, Z0 = -5.15, Z1 = -4.12;
    const wt = wallTextures(1.03, 0.6, { color: '#191a1c', px: 500, frames: 0.25 });
    const sideMat = new THREE.MeshStandardMaterial({ map: wt.map, normalMap: wt.normalMap, color: 0x9a9da2, roughness: 0.85, metalness: 0.1 });
    for (const sx of [-1, 1]) {
      // console body: inner wall + front face
      const body = rbox(0.28, Y + 0.12, Z1 - Z0, 0.012, sideMat); body.position.set(sx * 0.505, (Y - 0.12) / 2 - 0.005, (Z0 + Z1) / 2); g.add(body);
    }
    // a console panel lying flat: (side, centre z, length, legends, fill(group)); local y = forward
    const old = []; // panels the FlightGear consoles replace
    const lay = (sx, zc, len, legends, fill, color = '#17181a') => {
      const pg = new THREE.Group(); pg.position.set(sx * 0.505, Y + 0.006, zc); pg.rotation.x = -Math.PI / 2; g.add(pg);
      const tx = panelTextures({ w: 0.262, h: len - 0.004, color, legends, screws: true, px: 1900, wear: 0.9 });
      pg.add(panelMesh(0.262, len - 0.004, 0.006, this._lit(worn(panelMaterial(tx, { roughness: 0.8 }))), { r: 0.003, bevel: 0.0015, sideMat: m.black }));
      fill?.(pg);
      if (sx < 0 ? zc > -5 : zc > -4.7) old.push(pg);
      return pg;
    };
    const sw = (pg, x, y, init, label, act, sc = 1.15) => {
      const s = toggleSwitch([-0.5, 0.5], init); s.group.position.set(x, y, 0); s.group.scale.setScalar(sc); pg.add(s.group); this.switches.push(s);
      if (label) this.clickables.push({ obj: s.group, label, act });
      return s;
    };
    const kn = (pg, x, y, r = 0.0085, a = Math.random() * 4) => { const k = knob(r, r * 1.1); k.group.position.set(x, y, 0); k.set(a); pg.add(k.group); return k; };
    const redLever = (pg, x, y) => { // red lever-lock switch caps (fuel panel)
      const b = rbox(0.012, 0.022, 0.012, 0.002, H.redCap); b.position.set(x, y, 0.008); b.rotation.x = 0.35; pg.add(b);
      const n = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.004, 6), m.metal); n.rotation.x = Math.PI / 2; n.position.set(x, y - 0.004, 0.002); pg.add(n);
    };
    // ---------------- LEFT ----------------
    lay(-1, -5.08, 0.14, [
      { t: 'EXT LIGHTS', x: 0, y: 0.058, s: 0.0068 }, { t: 'NAV', x: -0.08, y: 0.034 }, { t: 'ANTI COLL', x: -0.025, y: 0.034 }, { t: 'LDG/TAXI', x: 0.035, y: 0.034 }, { t: hasF16() ? 'CANOPY' : 'FORM', x: 0.09, y: 0.034 },
      { t: 'OFF', x: -0.08, y: -0.032, s: 0.0045 }, { t: 'OFF', x: -0.025, y: -0.032, s: 0.0045 }, { t: 'OFF', x: 0.035, y: -0.032, s: 0.0045 },
    ], (pg) => {
      this.navSw = sw(pg, -0.08, 0.002, 1, 'Dış ışıklar (L)', () => this.ctl.lights?.());
      this.acSw = sw(pg, -0.025, 0.002, 1, 'Dış ışıklar (L)', () => this.ctl.lights?.());
      this.ldgSw = sw(pg, 0.035, 0.002, 0, 'İniş farı (Shift+L)', () => this.ctl.landLight?.());
      if (hasF16()) this._canopySw2 = sw(pg, 0.09, 0.002, 0, 'Kanopi (O)', () => this.ctl.canopy?.()); else kn(pg, 0.09, 0.0, 0.009);
    });
    // throttle quadrant: raised housing inboard, friction / speed brake outboard
    lay(-1, -4.875, 0.27, [
      { t: 'THROTTLE', x: 0.06, y: 0.118, s: 0.0062 }, { t: 'OFF', x: 0.115, y: -0.1, s: 0.0048 }, { t: 'IDLE', x: 0.115, y: -0.07, s: 0.0048 }, { t: 'MIL', x: 0.115, y: 0.08, s: 0.0048 },
      { t: 'FRICTION', x: -0.075, y: 0.085, s: 0.0055 }, { t: 'SPD BRK', x: -0.075, y: -0.02, s: 0.0055 }, { t: 'RET', x: -0.075, y: -0.04, s: 0.0045 },
    ], (pg) => {
      const housing = rbox(0.11, 0.24, 0.045, 0.01, m.black); housing.position.set(0.055, 0, 0.022); pg.add(housing);
      for (const x of [0.036, 0.074]) { const sl = rbox(0.008, 0.2, 0.004, 0.003, H.recess); sl.position.set(x, 0, 0.046); pg.add(sl); }
      kn(pg, -0.075, 0.06, 0.011);
      sw(pg, -0.075, -0.06, 0, null, null);
      // the two throttles: worn levers with black F/A-18 style grips; move along the slots
      const tprof = new THREE.Shape();
      tprof.moveTo(0.02, 0); tprof.lineTo(-0.02, 0); tprof.bezierCurveTo(-0.032, 0.03, -0.04, 0.06, -0.032, 0.085);
      tprof.bezierCurveTo(-0.022, 0.1, 0.002, 0.105, 0.022, 0.095); tprof.bezierCurveTo(0.036, 0.086, 0.036, 0.055, 0.03, 0.032); tprof.lineTo(0.02, 0);
      const gripGeo = new THREE.ExtrudeGeometry(tprof, { depth: 0.017, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 4, curveSegments: 14 });
      gripGeo.rotateY(-Math.PI / 2); gripGeo.translate(0.0085, 0, 0);
      this.throttles = [0.036, 0.074].map((x, i) => {
        // lever in the slot: local z = up out of the console; the grip stands up (+z), shaped in the y-z plane
        const t = new THREE.Group(); t.position.set(x, 0, 0.046); pg.add(t);
        const lev = rbox(0.007, 0.012, 0.06, 0.002, H.worn); lev.position.z = 0.03; t.add(lev);
        const head = new THREE.Mesh(gripGeo, H.grip); head.rotation.x = Math.PI / 2; head.position.z = 0.055; t.add(head);
        const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0045, 0.007, 10), m.metal); hat.position.set(i ? 0.006 : -0.006, -0.01, 0.148); hat.rotation.x = Math.PI / 2; t.add(hat);
        this.clickables.push({ obj: head, label: 'Gaz kolları — sürükle (R / F)', drag: 'throttle' });
        return t;
      });
    });
    // ENGINE START
    lay(-1, -4.635, 0.21, [
      { t: 'ENGINE START', x: 0, y: 0.088, s: 0.0068 }, { t: 'BATT', x: -0.09, y: 0.062 }, { t: 'JFS', x: -0.03, y: 0.062 }, { t: 'L ENG', x: 0.03, y: 0.062 }, { t: 'R ENG', x: 0.09, y: 0.062 },
      { t: 'OFF', x: -0.09, y: 0.002, s: 0.0045 }, { t: 'OFF', x: -0.03, y: 0.002, s: 0.0045 }, { t: 'OFF', x: 0.03, y: 0.002, s: 0.0045 }, { t: 'OFF', x: 0.09, y: 0.002, s: 0.0045 },
      { t: 'CANOPY', x: -0.06, y: -0.035, s: 0.0062 }, { t: 'OPEN', x: -0.06, y: -0.05, s: 0.0045 }, { t: 'CLOSE', x: -0.06, y: -0.094, s: 0.0045 },
      { t: 'INLET HEAT', x: 0.06, y: -0.035, s: 0.0062 },
    ], (pg) => {
      this.battSw = sw(pg, -0.09, 0.033, 1, 'BATT (akü): aç / kapa', () => this.ctl.battery?.(), 1.3);
      this.jfsSw = sw(pg, -0.03, 0.033, 0, 'JFS (jet fuel starter): çalıştır / kapat', () => this.ctl.apu?.(), 1.3);
      const gd = guard(); gd.position.set(-0.03, 0.033, 0); gd.scale.setScalar(1.3); pg.add(gd);
      this.engSw = [0.03, 0.09].map((x, i) => sw(pg, x, 0.033, 1, `${i ? 'R' : 'L'} ENG: marş / kapat (otomatik: Ctrl+E)`, () => this.ctl.engineSw?.(i), 1.3));
      this.canopySw = sw(pg, -0.06, -0.072, 0, 'Kanopi (O)', () => this.ctl.canopy?.(), 1.3);
      sw(pg, 0.06, -0.072, 0, null, null);
    });
    // FUEL
    lay(-1, -4.425, 0.21, [
      { t: 'FUEL', x: 0, y: 0.088, s: 0.0068 },
      { t: 'L BOOST', x: -0.09, y: 0.065, s: 0.0045 }, { t: 'R BOOST', x: -0.03, y: 0.065, s: 0.0045 }, { t: 'XFEED', x: 0.03, y: 0.065, s: 0.0045 }, { t: 'AR DOOR', x: 0.09, y: 0.065, s: 0.0045 },
      { t: 'DUMP', x: -0.09, y: -0.022, s: 0.0045 }, { t: 'TRANS', x: -0.03, y: -0.022, s: 0.0045 }, { t: 'EXT TK', x: 0.03, y: -0.022, s: 0.0045 }, { t: 'GAUGE', x: 0.09, y: -0.022, s: 0.0045 },
    ], (pg) => {
      for (const x of [-0.09, -0.03, 0.03, 0.09]) { redLever(pg, x, 0.035); redLever(pg, x, -0.05); }
    });
    // safety pin stowage + seat adjust + shoulder harness lever
    lay(-1, -4.22, 0.19, [
      { t: 'SAFETY', x: 0.02, y: 0.06, s: 0.0075 }, { t: 'PIN', x: 0.02, y: 0.046, s: 0.0075 }, { t: 'STOW', x: 0.02, y: 0.032, s: 0.0075 },
      { t: 'SEAT ADJUST', x: -0.08, y: 0.06, s: 0.0045 }, { t: 'SHOULDER HARNESS', x: 0.0, y: -0.07, s: 0.0045 }, { t: 'LOCKED', x: 0.09, y: -0.07, s: 0.0045 },
    ], (pg) => {
      const box = rbox(0.06, 0.05, 0.025, 0.004, H.worn); box.position.set(0.02, -0.01, 0.012); pg.add(box);
      sw(pg, -0.08, 0.03, 1, null, null);
      const hl = rbox(0.06, 0.012, 0.014, 0.004, m.black); hl.position.set(0.06, -0.05, 0.01); pg.add(hl);
    });
    // anti-g hose from the left console (olive corrugated tube)
    this._hose([[-0.42, 0.47, -4.3], [-0.36, 0.35, -4.4], [-0.25, 0.22, -4.48], [-0.16, 0.2, -4.52]], 0.013, 0x46523a);
    // ---------------- RIGHT ----------------
    lay(1, -5.08, 0.14, [
      { t: 'AVIONICS', x: -0.08, y: 0.055, s: 0.0048 }, { t: 'GND PWR', x: -0.08, y: 0.044, s: 0.0048 }, { t: 'ENG ANTI-ICE', x: -0.015, y: 0.05, s: 0.0048 },
      { t: 'ENG INLET WIPER', x: 0.06, y: 0.05, s: 0.0048 }, { t: 'PITOT/STATIC HT', x: 0.02, y: -0.045, s: 0.0045 }, { t: 'WSHLD HT', x: -0.08, y: -0.045, s: 0.0045 },
    ], (pg) => { for (const [x, y] of [[-0.08, 0.012], [-0.015, 0.012], [0.06, 0.012], [-0.08, -0.025], [0.02, -0.025], [0.09, -0.025]]) sw(pg, x, y, 1, null, null); });
    // COMPUTER / data entry: keypad + 2-line display
    lay(1, -4.875, 0.27, [
      { t: 'COMPUTER', x: 0, y: 0.122, s: 0.0068 }, { t: 'DATA ENTRY', x: -0.05, y: -0.118, s: 0.0048 }, { t: 'MODE', x: 0.085, y: 0.04, s: 0.0045 },
    ], (pg) => {
      const dl = canvasTex(512, 128); this.dataDisp = dl;
      const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.042), new THREE.MeshBasicMaterial({ map: dl.tex, toneMapped: false }));
      disp.position.set(-0.025, 0.08, 0.007); pg.add(disp);
      const dfr = rbox(0.18, 0.052, 0.006, 0.003, H.bezel); dfr.position.set(-0.025, 0.08, 0.003); pg.add(dfr);
      const keys = []; for (const r of ['123A', '456B', '789C', 'C0EN']) for (const c of r) keys.push([c, '']);
      const kp = captionKeypad(0.12, 0.12, keys, { cols: 4 });
      kp.group.position.set(-0.04, -0.035, 0); pg.add(kp.group); this.dataKeysMat = this._lit(kp.mat);
      kn(pg, 0.085, 0.01, 0.01); kn(pg, 0.085, -0.06, 0.008);
    });
    // UHF COMM
    lay(1, -4.635, 0.21, [
      { t: 'UHF', x: 0, y: 0.088, s: 0.0068 }, { t: 'CHAN', x: -0.075, y: -0.07, s: 0.0045 }, { t: 'VOL', x: 0.075, y: -0.07, s: 0.0045 }, { t: 'FUNCTION', x: 0, y: -0.07, s: 0.0045 },
    ], (pg) => {
      const fl = canvasTex(384, 96); this.uhfDisp = fl;
      fl.ctx.fillStyle = '#050505'; fl.ctx.fillRect(0, 0, 384, 96); fl.ctx.fillStyle = '#ff9d2e'; fl.ctx.font = '700 66px Consolas, monospace'; fl.ctx.textAlign = 'center'; fl.ctx.textBaseline = 'middle';
      fl.ctx.fillText('251.000', 192, 52); fl.tex.needsUpdate = true;
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.028), new THREE.MeshBasicMaterial({ map: fl.tex, toneMapped: false })); d.position.set(0, 0.045, 0.006); pg.add(d);
      this.uhfMat = d.material;
      const fr = rbox(0.12, 0.038, 0.005, 0.003, H.bezel); fr.position.set(0, 0.045, 0.0025); pg.add(fr);
      kn(pg, -0.075, -0.03, 0.011); kn(pg, 0, -0.03, 0.011); kn(pg, 0.075, -0.03, 0.009);
    });
    // INTERIOR LIGHTS + OXYGEN
    lay(1, -4.425, 0.21, [
      { t: 'INTERIOR LIGHTS', x: 0, y: 0.088, s: 0.0068 }, { t: 'INST', x: -0.08, y: 0.06, s: 0.005 }, { t: 'CONSOLE', x: -0.025, y: 0.06, s: 0.005 }, { t: 'FLOOD', x: 0.03, y: 0.06, s: 0.005 }, { t: 'STORM', x: 0.085, y: 0.06, s: 0.005 },
      { t: 'OXYGEN', x: 0, y: -0.035, s: 0.0068 }, { t: 'ON', x: -0.06, y: -0.055, s: 0.0045 }, { t: '100%', x: 0.06, y: -0.055, s: 0.0045 },
    ], (pg) => {
      this.instKnob = kn(pg, -0.08, 0.03, 0.01); this.consoleKnob = kn(pg, -0.025, 0.03, 0.01); this.floodKnob = kn(pg, 0.03, 0.03, 0.01);
      for (const k of [this.instKnob, this.consoleKnob, this.floodKnob]) this.clickables.push({ obj: k.group, label: 'Kokpit ışıkları (tıkla: parlaklık)', act: () => this._cyclePanelLights() });
      sw(pg, 0.085, 0.03, 0, null, null);
      sw(pg, -0.06, -0.08, 1, null, null); sw(pg, 0.06, -0.08, 0, null, null);
    });
    // emergency manual chute (yellow handle) + IFF
    lay(1, -4.22, 0.19, [
      { t: 'IFF', x: 0.07, y: 0.06, s: 0.0068 }, { t: 'MODE 4', x: 0.07, y: 0.04, s: 0.0045 },
      { t: 'EMERGENCY MANUAL CHUTE', x: -0.035, y: -0.075, s: 0.0045 },
    ], (pg) => {
      const yh = rbox(0.085, 0.022, 0.018, 0.006, H.yellow); yh.position.set(-0.035, -0.045, 0.012); pg.add(yh);
      const yt = canvasTex(256, 64); yt.ctx.fillStyle = '#d6b21a'; yt.ctx.fillRect(0, 0, 256, 64); yt.ctx.fillStyle = '#111'; yt.ctx.font = `700 30px ${FONT}`; yt.ctx.textAlign = 'center'; yt.ctx.textBaseline = 'middle'; yt.ctx.fillText('EMERGENCY', 128, 34); yt.tex.needsUpdate = true;
      const yl = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.018), new THREE.MeshStandardMaterial({ map: yt.tex, roughness: 0.5 })); yl.position.set(-0.035, -0.045, 0.0215); pg.add(yl);
      kn(pg, 0.04, 0.01, 0.009); kn(pg, 0.095, 0.01, 0.009);
      sw(pg, -0.07, 0.03, 0, null, null);
    });
    // oxygen hose (seat -> right console)
    this._hose([[0.42, 0.47, -4.3], [0.36, 0.34, -4.38], [0.24, 0.28, -4.45], [0.14, 0.32, -4.47]], 0.016, 0x3e4a33);
    if (!hasF16()) return;
    // FlightGear F-16 consoles (the F-117A was built from F-16 / F/A-18 cockpit hardware): left aft of the light panel, right aft of the keypad
    retire(this, old);
    const L = [-0.095, 0.36, -0.5], R = [0.085, 0.365, -0.27], LIT = 0xffc8a0;
    f16Part(this, 'conL', L, { lit: LIT }); f16Part(this, 'conR', R, { lit: LIT });
    this.fgThr = f16Throttle(this, L, 'Gaz kolları — sürükle (R / F)');
    f16Zones(this, L, {
      SW_MAIN_POWER: ['MAIN PWR (akü): aç / kapa', () => this.ctl.battery?.()], SW_JET_FUEL: ['JFS (jet fuel starter): çalıştır / kapat', () => this.ctl.apu?.()],
      SW_STARTING_FUEL: ['L ENG: marş / kapat (otomatik: Ctrl+E)', () => this.ctl.engineSw?.(0)], 'eec-switch': ['R ENG: marş / kapat (otomatik: Ctrl+E)', () => this.ctl.engineSw?.(1)],
      SW_POS_LIGHTS_50: ['Dış ışıklar (L)', () => this.ctl.lights?.()], SW_ANTI_COLLISION_50: ['Dış ışıklar (L)', () => this.ctl.lights?.()], SW_MASTER_50: ['İniş farı (Shift+L)', () => this.ctl.landLight?.()],
    });
    f16Zones(this, R, Object.fromEntries(['console-flood-knob', 'console-primary-knob', 'inst-pnl-flood-knob', 'inst-pnl-primary-knob'].map((k) => [k, ['Kokpit ışıkları (tıkla: parlaklık)', () => this._cyclePanelLights()]])));
    this.group.traverse((o) => { if (o.isMesh && o.material.userData?.panelLit && !this.litPanels.includes(o.material)) this.litPanels.push(o.material); });
  }

  _hose(pts, r, color) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const geo = new THREE.TubeGeometry(curve, 48, r, 10);
    const pos = geo.attributes.position, nrm = geo.attributes.normal;
    for (let i = 0; i < pos.count; i++) { const k = Math.sin(Math.floor(i / 11) * 1.6) * r * 0.12; pos.setXYZ(i, pos.getX(i) + nrm.getX(i) * k, pos.getY(i) + nrm.getY(i) * k, pos.getZ(i) + nrm.getZ(i) * k); }
    geo.computeVertexNormals();
    const mt = new THREE.MeshStandardMaterial({ color, roughness: 0.85 }); mt.envMapIntensity = 0.35;
    this.group.add(new THREE.Mesh(geo, mt));
  }

  // ------------------------------------------------------------------------------------------------ stick + pedals
  _stickPedals() {
    const g = this.group, m = mats(), H = hwMats();
    // centre stick on the floor between the knees: boot, worn tube, F/A-18 style grip with trigger and hat switches
    const base = new THREE.Group(); base.position.set(0, -0.11, -5.0); g.add(base);
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.09, 20, 4), m.rubber); boot.position.y = 0.045; base.add(boot);
    for (let i = 0; i < 4; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.052 - i * 0.006, 0.005, 8, 20), m.rubber); r.rotation.x = Math.PI / 2; r.position.y = 0.012 + i * 0.022; base.add(r); }
    const stick = new THREE.Group(); stick.position.y = 0.06; base.add(stick);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.4, 14), H.worn); tube.position.y = 0.2; tube.rotation.x = 0.12; stick.add(tube);
    const prof = [[0, 0], [0.016, 0], [0.02, 0.02], [0.023, 0.05], [0.024, 0.08], [0.021, 0.1], [0.014, 0.112], [0, 0.114]].map(([x, y]) => new THREE.Vector2(x, y));
    const grip = new THREE.Mesh(new THREE.LatheGeometry(prof, 24), H.grip); grip.scale.set(1, 1, 1.25); grip.position.set(0, 0.39, 0.025); grip.rotation.x = 0.05; stick.add(grip);
    const head = rbox(0.042, 0.032, 0.055, 0.013, H.grip); head.position.set(0, 0.51, 0.02); stick.add(head);
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.008, 10), m.metal); hat.position.set(0, 0.53, 0.012); stick.add(hat);
    const pick = rbox(0.009, 0.012, 0.01, 0.003, H.redCap); pick.position.set(-0.012, 0.525, 0.03); stick.add(pick);
    const trig = rbox(0.014, 0.028, 0.009, 0.003, m.black); trig.position.set(0, 0.47, -0.02); stick.add(trig);
    this.stick = stick;
    // rudder pedals with toe-brake pads
    this.pedals = [-1, 1].map((sx) => {
      const p = new THREE.Group(); p.position.set(sx * 0.17, 0.135, -5.68); g.add(p);
      const arm = rbox(0.022, 0.26, 0.022, 0.006, H.worn); arm.position.set(0, 0.05, 0.02); arm.rotation.x = -0.3; p.add(arm);
      const pad = rbox(0.1, 0.17, 0.022, 0.01, m.rubber); pad.position.set(0, 0.07, 0.06); pad.rotation.x = -0.6; p.add(pad);
      for (let i = 0; i < 5; i++) { const rib = rbox(0.09, 0.006, 0.006, 0.002, m.black); rib.position.set(0, 0.02 + i * 0.026, 0.044 + i * 0.016); rib.rotation.x = -0.6; p.add(rib); }
      return p;
    });
  }

  // ------------------------------------------------------------------------------------------------ ACES II seat
  _seat() {
    const g = this.group, m = mats(), H = hwMats();
    if (hasF16()) { f16Part(this, 'chair', [this.eye[0] ?? this.eye.x, (this.eye[1] ?? this.eye.y) - 0.83, (this.eye[2] ?? this.eye.z) + 4.12], { tint: 0x6a6d70, cushion: 0x8f7f86 }); return; }
    const S = new THREE.Group(); S.position.set(0, 0.0, -4.55); g.add(S);
    const { ctx, tex } = canvasTex(256, 384);
    ctx.fillStyle = '#3d3f33'; ctx.fillRect(0, 0, 256, 384);
    for (let i = 0; i < 3000; i++) { const v = Math.random() * 18 - 9; ctx.fillStyle = `rgba(${60 + v},${62 + v},${50 + v},0.7)`; ctx.fillRect(Math.random() * 256, Math.random() * 384, 2, 2); }
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 3;
    for (let x = 42; x < 256; x += 86) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 384); ctx.stroke(); }
    for (let y = 64; y < 384; y += 128) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
    const cush = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96 }); cush.envMapIntensity = 0.3;
    // bucket + survival kit, cushion
    const kit = rbox(0.42, 0.2, 0.46, 0.025, m.dark); kit.position.set(0, 0.0, -0.22); S.add(kit);
    const pan = rbox(0.38, 0.05, 0.42, 0.02, cush); pan.position.set(0, 0.12, -0.22); S.add(pan);
    // back: frame + cushion leaning back ~13 deg
    const back = rbox(0.44, 0.82, 0.12, 0.03, m.dark); back.position.set(0, 0.5, 0.06); back.rotation.x = 0.22; S.add(back);
    const bc = rbox(0.36, 0.66, 0.05, 0.02, cush); bc.position.set(0, 0.5, -0.0); bc.rotation.x = 0.22; S.add(bc);
    // headbox with the drogue gun / canopy breakers and the DANGER placard
    const hb = rbox(0.34, 0.26, 0.2, 0.05, m.dark); hb.position.set(0, 1.0, 0.2); hb.rotation.x = 0.22; S.add(hb);
    const htex = panelTextures({ w: 0.26, h: 0.16, color: '#26282a', screws: false, legends: [{ t: 'DANGER', x: 0, y: 0.04, s: 0.02, c: '#e2e2e2' }, { t: 'EJECTION SEAT', x: 0, y: 0.008, s: 0.013 }], marks: [{ type: 'stripes', x: 0, y: -0.05, w: 0.24, h: 0.03 }], px: 1200 });
    const hp = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.16), panelMaterial(htex)); hp.position.set(0, 1.0, 0.093); hp.rotation.x = 0.22; S.add(hp);
    // side rails + the two ACES II ejection handles (yellow / black striped loops on the seat sides)
    for (const sx of [-1, 1]) {
      const rail = rbox(0.035, 1.0, 0.06, 0.01, m.black); rail.position.set(sx * 0.24, 0.5, 0.1); rail.rotation.x = 0.22; S.add(rail);
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 10, 24, Math.PI), H.yellow); h.position.set(sx * 0.225, 0.16, -0.3); h.rotation.set(0, sx * Math.PI / 2, Math.PI / 2); S.add(h);
      for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.0085, 10, 3, Math.PI / 12), m.black); b.position.copy(h.position); b.rotation.set(0, sx * Math.PI / 2, Math.PI / 2 + (i + 0.4) * Math.PI / 4.5); S.add(b); }
    }
    // harness: shoulder straps, lap belt, koch fittings
    const web = new THREE.MeshStandardMaterial({ color: 0x54574a, roughness: 0.95 }); web.envMapIntensity = 0.3;
    for (const sx of [-1, 1]) {
      const st = rbox(0.045, 0.62, 0.008, 0.003, web); st.position.set(sx * 0.08, 0.5, -0.05); st.rotation.set(0.22, 0, sx * 0.08); S.add(st);
      const lap = rbox(0.045, 0.008, 0.26, 0.003, web); lap.position.set(sx * 0.13, 0.16, -0.2); lap.rotation.y = sx * 0.3; S.add(lap);
      const koch = rbox(0.035, 0.012, 0.03, 0.004, H.worn); koch.position.set(sx * 0.07, 0.17, -0.33); S.add(koch);
    }
    const cg = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 20, Math.PI), H.yellow); cg.position.set(0, 0.07, -0.45); cg.rotation.x = -0.5; S.add(cg);
  }

  // ------------------------------------------------------------------------------------------------ HUD
  _hud() {
    const g = this.group, m = mats();
    const H = new THREE.Group(); H.position.set(0, 0.765, -5.58); g.add(H);
    const box = rbox(0.15, 0.07, 0.16, 0.012, new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.85, normalMap: crinkleNormal(3) })); box.position.set(0, 0.03, -0.02); H.add(box);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.04, 24), new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.08, metalness: 0.6 })); lens.rotation.x = -Math.PI / 2; lens.position.set(0, 0.066, 0.02); H.add(lens);
    for (const sx of [-1, 1]) { const post = rbox(0.008, 0.1, 0.01, 0.002, m.black); post.position.set(sx * 0.058, 0.11, 0.03); post.rotation.x = -0.3; H.add(post); }
    const comb = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.085), new THREE.MeshStandardMaterial({ color: 0x86a89a, roughness: 0.1, metalness: 0.05, transparent: true, opacity: 0.12, depthWrite: false }));
    comb.material.envMapIntensity = 0.5; comb.position.set(0, 0.12, 0.035); comb.rotation.x = -0.3; comb.renderOrder = 5; H.add(comb);
  }

  // ------------------------------------------------------------------------------------------------ interaction
  _cyclePanelLights() {
    const v = [0, 0.35, 0.7, 1];
    this.state.panelLights = v[(v.findIndex((x) => x >= this.state.panelLights - 0.01) + 1) % v.length];
    this.ctl.panelLights?.(this.state.panelLights);
  }

  _hover(c) {
    if (!this.glow) {
      const { ctx, tex } = canvasTex(64, 64);
      const gr = ctx.createRadialGradient(32, 32, 6, 32, 32, 32);
      gr.addColorStop(0, 'rgba(160,210,255,0.0)'); gr.addColorStop(0.55, 'rgba(160,210,255,0.55)'); gr.addColorStop(1, 'rgba(160,210,255,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, 64, 64); tex.needsUpdate = true;
      this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.glow.renderOrder = 20;
      this.group.add(this.glow);
    }
    if (!c || c.screen) { this.glow.visible = false; return; }
    const box = new THREE.Box3().setFromObject(c.obj), ctr = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    this.glow.position.copy(this.group.worldToLocal(ctr));
    this.glow.scale.setScalar(Math.min(0.12, Math.max(0.03, Math.max(size.x, size.y, size.z) * 1.6)));
    this.glow.visible = true;
  }

  pointer(type, raycaster) {
    if (!this.group.visible) return { consumed: false };
    const objs = this.clickables.map((c) => c.obj);
    const hit = raycaster.intersectObjects(objs, true)[0];
    if (!hit || hit.distance > this.reach) { this._hover(null); return { consumed: false }; }
    const c = this.clickables.find((k) => { let o = hit.object; while (o) { if (o === k.obj) return true; o = o.parent; } return false; });
    this._hover(c);
    if (!c) return { consumed: false };
    if (type === 'down') {
      if (c.screen) {
        const page = this.state.pages[c.screen];
        const act = this.mfd?.osbHit?.(page, hit.uv.x, 1 - hit.uv.y);
        if (act === 'next' || !act) {
          const list = this.PAGES?.[c.screen] || [];
          if (list.length > 1) this.state.pages[c.screen] = list[(list.indexOf(page) + 1) % list.length];
        } else this.state.osbAct = { screen: c.screen, act };
        this.redraw = c.screen;
      } else if (c.drag) this.dragging = c.drag;
      else c.act?.();
    }
    return { consumed: true, cursor: 'pointer', label: c.label || '' };
  }

  dragMove(dx, dy) {
    if (this.dragging === 'throttle') { this.ctl.throttle?.(-dy * 0.004); return true; }
    return false;
  }
  dragEnd() { this.dragging = null; }

  // ------------------------------------------------------------------------------------------------ per frame
  // s: aircraft state from main (s.cockpit display data, s.ctlState: { gearHandle, lights, landLight, canopyOpen, parking, bay, engStates, apu, battery })
  update(dt, s) {
    const fm = this.fm, cs = s.ctlState || {}, c = fm.controls, power = s.power !== false;
    if (this.modelOffice) this.modelOffice.visible = false;
    // controls follow the pilot
    this.stick.rotation.set((c.pitch || 0) * 0.22, 0, -(c.roll || 0) * 0.22);
    const thr = s.throttle ?? c.throttle;
    for (const t of this.throttles) t.position.y = -0.07 + clamp(thr, 0, 1) * 0.15;
    this.pedals.forEach((p, i) => { p.position.z = -5.68 + (i ? -1 : 1) * (c.yaw || 0) * 0.04; });
    // gear handle + lamps
    this.gearHandle.position.y = (cs.gearHandle ?? 1) ? -0.0 : 0.06;
    const transit = fm.gearPos > 0.01 && fm.gearPos < 0.99, down = fm.gearPos >= 0.99;
    this.gearLight.emissiveIntensity = power && transit ? 3 : 0;
    for (const lm of this.gearLamps) lm.emissiveIntensity = power && down ? (s.night ? 0.6 : 1.4) : 0;
    // switches mirror the systems
    this.baySwitch.set(cs.bay ? 1 : 0);
    this.masterArmSw.set(this.state.masterArm ? 1 : 0);
    this.navSw.set(cs.lights ? 1 : 0); this.acSw.set(cs.lights ? 1 : 0); this.ldgSw.set(cs.landLight ? 1 : 0);
    this.canopySw.set(cs.canopyOpen ? 1 : 0); this._canopySw2?.set(cs.canopyOpen ? 1 : 0); this.fgThr?.userData.set(clamp(thr, 0, 1));
    const es = cs.engStates || [];
    this.engSw.forEach((sw, i) => sw.set(es[i] ? (es[i] !== 'off' ? 1 : 0) : cs.engRunning ? 1 : 0));
    this.jfsSw.set((cs.apu ?? (cs.jfs ? 'on' : 'off')) !== 'off' ? 1 : 0);
    this.battSw.set(cs.battery ? 1 : 0);
    for (const sw of this.switches) sw.update(dt);
    // cautions (state driven) + master caution
    const d = s.cockpit || {}, eng = d.eng;
    if (this.lampTest > 0) this.lampTest -= dt;
    const test = this.lampTest > 0;
    const caut = new Set();
    if (power) {
      const run = (i) => (es[i] ?? (cs.engRunning ? 'run' : 'off')) === 'run';
      if (!run(0)) { caut.add('L GEN'); caut.add('L HYD'); caut.add('L FUEL PRESS'); }
      if (!run(1)) { caut.add('R GEN'); caut.add('R HYD'); caut.add('R FUEL PRESS'); }
      if (eng && eng.fuel < 1500) { caut.add('L FUEL LOW'); caut.add('R FUEL LOW'); }
      if (cs.canopyOpen || (s.canopy ?? 0) > 0.02) caut.add('CANOPY');
      if ((d.bayPos ?? (cs.bay ? 1 : 0)) > 0.05) caut.add('BAY DOOR');
      if ((s.sb ?? 0) > 0.05) caut.add('SPD BRK');
      if (cs.parking) caut.add('PARK BRK');
      if ((cs.apu ?? 'off') !== 'off') caut.add('JFS RUN');
      if (cs.battery && !run(0) && !run(1)) caut.add('BATT ONLY');
      if (s.onGround && Math.hypot(fm.vel[0], fm.vel[2]) < 15) caut.add('NWS');
    }
    this.caution.set(caut, power, test);
    const amber = [...caut].filter((x) => x !== 'JFS RUN' && x !== 'NWS' && x !== 'PARK BRK');
    this.lastCaut = amber;
    const fresh = amber.filter((x) => !(this.ack && this.ack.has(x)));
    if (this.ack && !amber.length) this.ack = null;
    const blink = ((s.simTime ?? 0) * 2.5) % 1 < 0.6;
    const warnFire = (d.warn || []).some((w) => /FIRE/.test(w));
    this.mcBtn.mat.emissiveIntensity = power && (test || (fresh.length && blink)) ? 2.6 : 0;
    this.fcsLamp.mat.emissiveIntensity = power && test ? 2.2 : 0;
    for (const b of [this.fireL, this.fireR, this.fireA]) b.mat.emissiveIntensity = power && (test || warnFire) ? 2.6 : 0;
    // lighting: backlit legends, gauge flood, displays dimmed at night
    const night = !!s.night, pl = this.state.panelLights;
    const leg = power ? pl * (night ? 2.4 : 0.35) : 0;
    for (const mt of this.litPanels) mt.emissiveIntensity = leg;
    for (const gg of this.gauges) gg.mat.emissiveIntensity = power ? pl * (night ? 0.55 : 0.05) : 0;
    this.engPanel.mat.emissiveIntensity = power ? (night ? 0.35 + pl * 0.4 : 0.15) : 0;
    this.caution.mat.emissiveIntensity = night ? 0.7 : 1.2;
    for (const l of this.floods) l.intensity = night && power ? pl * 0.22 : 0;
    // the floods never show as a hot spot in the (additive) display / gauge glass: spread the specular at night
    hwMats().glass.roughness = night ? 0.35 : 0.06;
    this.sky.intensity = night ? 0 : 0.5 * clamp((this.world.sunDirection?.y ?? 0.5) * 2, 0.25, 1);
    const dim = night ? 0.3 + 0.7 * pl : 1;
    for (const sc of Object.values(this.screens)) sc.mesh.material.color.setScalar(0.92 * dim);
    if (this.irSym) this.irSym.mat.color.setScalar(dim);
    if (this.uhfMat) this.uhfMat.color.setScalar(power ? dim : 0.05);
    // gauges: two per frame
    const r = d.r || {};
    const vals = {
      gIas: { ias: Math.round(d.cas ?? r.ias ?? 0), mach: +(r.mach || 0).toFixed(2) },
      gAoa: { aoa: +((d.fcs?.alpha ?? 0)).toFixed(1) },
      gBeta: { beta: +((d.fcs?.beta ?? 0)).toFixed(1) },
      gVsi: { vsi: Math.round((r.vsi || 0) / 20) * 20 },
      gAlt: { alt: Math.round(r.altitude || 0) },
      gClock: { time: +((d.time ?? 10.5) + (s.simTime || 0) / 3600).toFixed(3) },
      gHyd1: { psi: es[0] === 'run' ? 3000 : 0, sys: 'SYS 1' },
      gHyd2: { psi: es[1] === 'run' ? 3000 : 0, sys: 'SYS 2' },
      gCabin: { cabin: Math.round(Math.min(r.altitude || 0, 8000 + (r.altitude || 0) * 0.2) / 100) * 100 },
      gBrake: { psi: power ? 3000 : 0 },
    };
    if (d.r) {
      const keys = Object.keys(vals);
      for (let i = 0; i < 2; i++) { const k = keys[this.gk++ % keys.length]; this[k].draw(vals[k]); }
      if (eng?.e && this.gk % 4 === 0) {
        const n2 = eng.e.map((e) => e.n2), avg = (n2[0] + n2[1]) / 2 || 1, ffT = (eng.fuelFlow || 0) * 7936.6;
        this.engPanel.draw({
          on: power, core: n2.map((v) => +v.toFixed(1)), fan: n2.map((v) => +(v > 15 ? v * 0.93 : v * 0.6).toFixed(1)),
          egt: n2.map((v) => Math.round(v > 10 ? (eng.ftit || 0) * (v / avg) : 20)), ff: n2.map((v) => Math.round(v > 40 ? (ffT * v) / (2 * avg) : 0)),
        });
      }
      if (this.gk % 6 === 0) this._smallDisplays(d, power);
    }
    // IRADS ~8 Hz
    this.irT -= dt;
    if (this.irT <= 0 && this.renderer && this.group.visible) { this.irT = PIT.screenScale < 1 ? 0.25 : 0.12; this._irads(s); } // (a whole extra scene render: slower on the cheaper presets)
    // MFDs
    if (!d || !this.mfd) return;
    if (!power) {
      if (!this._dark) { for (const sc of Object.values(this.screens)) { sc.ctx.fillStyle = '#020303'; sc.ctx.fillRect(0, 0, sc.w, sc.h); sc.tex.needsUpdate = true; } this._dark = true; }
      return;
    }
    if (this._dark) { this._dark = false; this.redrawAll = true; }
    this.t += dt;
    const names = Object.keys(this.screens);
    if (this.redrawAll) { for (const n of names) this._draw(n, d); this.redrawAll = false; return; }
    if (this.redraw) { this._draw(this.redraw, d); this.redraw = null; }
    if (this.t < 1 / 24) return;
    this.t = 0;
    this._draw(names[this.k++ % names.length], d);
  }

  _smallDisplays(d, power) {
    // trim strip
    const T = this.trimTex.ctx, W = 512, H = 96;
    T.fillStyle = '#0d0e0f'; T.fillRect(0, 0, W, H);
    T.strokeStyle = '#e6e6df'; T.lineWidth = 3;
    T.beginPath(); T.moveTo(40, 60); T.lineTo(W - 40, 60); T.stroke();
    for (let i = 0; i <= 8; i++) { const x = 40 + (i * (W - 80)) / 8; T.beginPath(); T.moveTo(x, 60); T.lineTo(x, i % 4 ? 48 : 40); T.stroke(); }
    const tr = clamp(this.fm.controls.trim || 0, -1, 1);
    T.fillStyle = '#f2f2ea'; T.beginPath(); const tx = W / 2 + tr * (W / 2 - 40); T.moveTo(tx, 62); T.lineTo(tx - 12, 88); T.lineTo(tx + 12, 88); T.closePath(); T.fill();
    this.trimTex.tex.needsUpdate = true;
    // computer display: heading / steerpoint / fuel
    const D = this.dataDisp.ctx;
    D.fillStyle = '#030403'; D.fillRect(0, 0, 512, 128);
    if (power && d.r) {
      D.fillStyle = '#9dff9d'; D.font = '700 44px Consolas, monospace'; D.textAlign = 'left'; D.textBaseline = 'middle';
      D.fillText(`HDG ${String(Math.round(d.r.heading || 0)).padStart(3, '0')}  ALT ${String(Math.round((d.r.altitude || 0) / 10) * 10).padStart(5, ' ')}`, 14, 38);
      D.fillText(`FUEL ${String(Math.round(d.eng?.fuel || 0)).padStart(5, ' ')}  GW ${((d.gw || 0) / 1000).toFixed(1)}`, 14, 94);
    }
    this.dataDisp.tex.needsUpdate = true;
  }

  _draw(name, d) {
    const sc = this.screens[name];
    const page = this.state.pages[name];
    if (!page) return;
    if (this.state.osbAct?.screen === name) { d = { ...d, osb: this.state.osbAct.act }; this.state.osbAct = null; }
    try {
      if (sc.off) {
        // monochrome: page in colour off-screen -> grey -> green phosphor, light scan lines
        this.mfd.draw(sc.off.ctx, sc.w, sc.h, page, d);
        const g = sc.ctx;
        g.save();
        g.globalCompositeOperation = 'source-over';
        g.filter = 'grayscale(1) contrast(1.35) brightness(1.5)';
        g.drawImage(sc.off.cv, 0, 0);
        g.filter = 'none';
        g.globalCompositeOperation = 'multiply';
        g.fillStyle = '#62ff8c'; g.fillRect(0, 0, sc.w, sc.h);
        g.globalCompositeOperation = 'source-over';
        g.fillStyle = 'rgba(0,0,0,0.12)';
        for (let y = 0; y < sc.h; y += 4) g.fillRect(0, y, sc.w, 1);
        g.restore();
      } else this.mfd.draw(sc.ctx, sc.w, sc.h, page, d);
    } catch (e) { if (!this._mfdErr) console.error('MFD', name, page, (this._mfdErr = e)); }
    sc.tex.needsUpdate = true;
  }

  // infrared picture: a narrow camera under the nose looking at the bomb impact point (bays open) or 25 deg down
  _irads(s) {
    const d = s.cockpit || {}, power = s.power !== false;
    this.irMat.uniforms.uOn.value = power ? 1 : 0;
    this.irMat.uniforms.uBlack.value = this.irBlack;
    this.irMat.uniforms.uTime.value = (s.simTime || 0) % 100;
    const g = this.irSym.ctx, W = this.irSym.cv.width;
    g.clearRect(0, 0, W, W);
    if (!power) { this.irSym.tex.needsUpdate = true; return; }
    const body = this.body;
    body.updateMatrixWorld(true);
    const P = new THREE.Vector3(0, -0.8, -6.8).applyMatrix4(body.matrixWorld); // turret under the nose
    let T = d.ccip ? new THREE.Vector3(...d.ccip) : null;
    if (!T) T = new THREE.Vector3(0, -0.42, -1).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(body.matrixWorld)).multiplyScalar(4000).add(P);
    const cam = this.irCam;
    cam.position.copy(P); cam.up.set(0, 1, 0); cam.lookAt(T);
    const range = P.distanceTo(T);
    cam.fov = clamp(2 * Math.atan(160 / Math.max(range, 200)) / (Math.PI / 180), 1.5, 14);
    cam.updateProjectionMatrix();
    const r = this.renderer, prevRT = r.getRenderTarget(), prevAuto = r.shadowMap.autoUpdate;
    const wasVisible = this.group.visible;
    r.shadowMap.autoUpdate = false;
    this.group.visible = false;
    r.setRenderTarget(this.irRT);
    r.render(this.scene, cam);
    r.setRenderTarget(prevRT);
    r.shadowMap.autoUpdate = prevAuto;
    this.group.visible = wasVisible;
    // symbology: tracking gate, range / azimuth scales, mode legends
    const c = this.irBlack ? '#101010' : '#f4f4f4', m = W / 2, u = W / 640;
    g.strokeStyle = c; g.fillStyle = c; g.lineWidth = 3 * u;
    g.beginPath();
    g.moveTo(m - 90 * u, m); g.lineTo(m - 22 * u, m); g.moveTo(m + 22 * u, m); g.lineTo(m + 90 * u, m);
    g.moveTo(m, m - 90 * u); g.lineTo(m, m - 22 * u); g.moveTo(m, m + 22 * u); g.lineTo(m, m + 90 * u);
    g.stroke();
    const gate = 34 * u;
    g.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.moveTo(m + sx * gate, m + sy * (gate - 12 * u)); g.lineTo(m + sx * gate, m + sy * gate); g.lineTo(m + sx * (gate - 12 * u), m + sy * gate); }
    g.stroke();
    // azimuth / elevation scales
    g.lineWidth = 2 * u;
    for (let i = -4; i <= 4; i++) { g.beginPath(); g.moveTo(m + i * 40 * u, W - 70 * u); g.lineTo(m + i * 40 * u, W - (i % 2 ? 62 : 54) * u); g.stroke(); }
    for (let i = -4; i <= 4; i++) { g.beginPath(); g.moveTo(54 * u, m + i * 40 * u); g.lineTo((i % 2 ? 62 : 70) * u, m + i * 40 * u); g.stroke(); }
    g.font = `700 ${28 * u}px Consolas, monospace`; g.textBaseline = 'top';
    g.textAlign = 'left'; g.fillText(this.irBlack ? 'BHOT' : 'WHOT', 20 * u, 16 * u);
    g.fillText(cam.fov < 4 ? 'NFOV' : 'WFOV', 20 * u, 48 * u);
    g.textAlign = 'right'; g.fillText(d.ccip ? 'CCIP' : 'FLIR FWD', W - 20 * u, 16 * u);
    g.fillText(d.bayPos > 0.5 ? 'BAY OPEN' : 'BAY CLSD', W - 20 * u, 48 * u);
    g.textBaseline = 'bottom'; g.textAlign = 'left'; g.fillText(`R ${(range / 1852).toFixed(1)}NM`, 20 * u, W - 16 * u);
    g.textAlign = 'right'; g.fillText(`FOV ${cam.fov.toFixed(1)}`, W - 20 * u, W - 16 * u);
    g.textAlign = 'center'; g.fillText('IRADS', m, W - 16 * u);
    this.irSym.tex.needsUpdate = true;
  }
}
