// B-2A Spirit crew station, rebuilt from the public record + photos (docs/B2_COCKPIT.md; user reference
// _dbg/b2ref/user_ref_cockpit.png). Two ACES II seats side by side (pilot left, mission commander right) under the four
// windows of the hump; the Sketchfab model is a closed shell, so the whole office is built here in body coordinates
// (pilot eye (-0.55, 0.95, -5.55), windows from y 0.6 / z -8.15 up to y 1.27 / z -5.27: the panel top stays at
// y <= 0.79 so the window view is untouched).
//   glareshield: thin brow along the panel top (no deep hood), flat dark deck to the windscreen, floodlight strips
//     under the brow, 4 amber status lamps + red master-warning repeaters, standby compass
//   main panel: per crew member 4 colour MFDs in a T (inboard EICAS | PFD | outboard FCS, HSD below) with bezel keys,
//     master WARN / CAUTION, display-select keys; centre stack: standby ASI / ADI / ALT column, caution annunciator
//     matrix, orange engine readouts, gear / bay / drag-rudder position strip, FIRE lights, gear handle, autopilot
//     (A/P, A/T, ALT / HDG / SPD selectors), exterior lights, weapons (guarded master arm, bay doors, store select,
//     release: reachable from both seats); outboard columns: audio / DMS keys + status lamps; MC wing: interior lights
//   centre console: DEP (digital entry panel: green screen + keypad, sets autopilot targets), engine start column
//     (BATT, APU, ENG 1-4), the mission commander's four throttles, park brake, comm, checklist binder
//   left console: the pilot's four throttles + drag-rudder switch, exterior lights, fuel / CG, comm;
//   right console: defensive / EMCON, APQ-181 radar, GPS / INS, ECS / oxygen; wall panels (ICS, radio display)
//   centre sticks, rudder pedals, ACES II seats (yellow / black handles), floor hatch, overhead console
// Shares the interaction / hover / display machinery with the F-22 cockpit (cockpit.js); display pages: b2mfd.js.
import * as THREE from 'three';
import { pitPx } from '../world/gfx.js';
import { Cockpit } from './cockpit.js';
import { hasF16, f16Part, f16Throttle, f16Zones, retire } from './f16parts.js';
import { microSurface } from '../aircraft/pitLook.js';
import { panelTextures, panelMaterial, panelMesh, mats as baseMats, toggleSwitch, knob, pushButton, rbox, guard, wallTextures, crinkleNormal } from './cockpitParts.js';
import { acesSeat, pedal } from './f22parts.js';
import { keyGrid, lampGrid, lever, stick, roundBezel, b2Mats } from './b2pitParts.js';
import { batchStatic } from './lod.js';

const PANEL = { y: 0.4, z: -6.36, tilt: 0.18, H: 0.74, edge: 0.28, wingW: 0.82, centreW: 0.56, toe: 0.32 };
const SLOT = [0.18, 0.34, 0.5, 0.66, 0.82];
const MFD = { aw: 0.152, ah: 0.152, bw: 0.206, bh: 0.214, px: 768 };
// crew MFDs: [name, side (-1 pilot / +1 MC), inboard offset v, y, pages]
const MFDS = [
  ['pO', -1, -0.218, 0.17, ['FCS', 'FUEL', 'SYS', 'WPN']], ['pC', -1, 0, 0.17, ['PFD', 'HSD']], ['pI', -1, 0.218, 0.17, ['EICAS', 'FUEL', 'SYS']], ['pH', -1, 0, -0.06, ['HSD', 'WPN', 'FUEL', 'EICAS']],
  ['mI', 1, 0.218, 0.17, ['EICAS', 'SYS', 'FUEL']], ['mC', 1, 0, 0.17, ['PFD', 'HSD']], ['mO', 1, -0.218, 0.17, ['WPN', 'FCS', 'SYS', 'FUEL']], ['mH', 1, 0, -0.06, ['HSD', 'WPN', 'FUEL', 'EICAS']],
];
const ALL_PAGES = ['EICAS', 'PFD', 'FCS', 'HSD', 'FUEL', 'WPN', 'SYS'];
const ANN = ['ENG 1 FIRE', 'ENG 2 FIRE', 'ENG 3 FIRE', 'ENG 4 FIRE', 'APU FIRE', 'BAY FIRE', 'GEN 1', 'GEN 2', 'GEN 3', 'GEN 4', 'BATT', 'APU',
  'HYD 1', 'HYD 2', 'HYD 3', 'HYD 4', 'FCS', 'AIR DATA', 'FUEL LOW', 'BINGO', 'CG', 'OIL', 'ANTI-ICE', 'BLEED', 'GEAR', 'BAY OPEN', 'PARK BRK', 'DRAG RUD', 'STALL', 'PULL UP'];
const RED = '#ff3a2a', AMB = '#ffae2a', WHT = '#f4efe2', GRN = '#6dff8a';

let LM = null;
function mats() {
  if (LM) return LM;
  const B = baseMats(), X = b2Mats();
  LM = { ...B, ...X, dark: B.dark.clone(), black: B.black.clone(), grip: B.grip.clone(), rubber: B.rubber.clone(), key: B.key.clone() };
  LM.dark.color.setHex(0x1a1c1e); LM.dark.roughness = 0.75;
  LM.black.color.setHex(0x101112);
  LM.grip.color.setHex(0x121315); LM.grip.roughness = 0.85;
  LM.rubber.color.setHex(0x0c0c0d);
  LM.key.color.setHex(0x2c2e30); LM.key.roughness = 0.6; // dark grey bezel keys (photos)
  microSurface(LM.dark, 0.35, 0); microSurface(LM.black, 0.3, 0); microSurface(LM.grip, 0.3, 0.6); microSurface(LM.rubber, 0.2, 0.8);
  return LM;
}

export class B2Cockpit extends Cockpit {
  constructor(opts) {
    super(opts);
    this.reach = 2.4; // the commander's displays are 1.9 m from the pilot's eye
    this.skyLevel = 5; // enclosed hump: much less skylight than a bubble canopy
    this.state.masterArm = true; // ARM at start (J works out of the box); SAFE blocks the release (main.js releaseKey)
    this.dep = { buf: '' };
  }

  build() {
    const g = this.group;
    this.body.add(g);
    this.levers = []; this.sticks = []; this.pedals = [];
    this._shell();
    this._glareshield();
    this._mainPanel();
    this._centreConsole();
    this._sideConsoles();
    this._seats();
    for (const sw of this.switches) batchStatic(sw.pivot);
    // lit push buttons: 6 material groups (one per box side) -> 3 draw calls (sides before / face / sides after)
    for (const b of [...this.masters.map((x) => x.b), this.relBtn, ...this.buttons]) {
      const gr = b?.mesh.geometry.groups; if (!gr || gr.length !== 6) continue;
      const g0 = gr[0].start, g4 = gr[4], g5 = gr[5];
      b.mesh.geometry.clearGroups(); b.mesh.geometry.addGroup(g0, g4.start - g0, 0); b.mesh.geometry.addGroup(g4.start, g4.count, 4); b.mesh.geometry.addGroup(g5.start, g5.count, 5);
    } // bat + tip -> one mesh (moves with the pivot)
    const seen = new Set();
    g.traverse((o) => { if (o.isMesh) for (const mt of [].concat(o.material)) if (mt && !seen.has(mt) && mt.envMapIntensity !== undefined && !mt.transparent) { seen.add(mt); mt.envMapIntensity *= 0.95; } });
    this.envScale = 1;
    const anchor = this.screens.pC.mesh; anchor.frustumCulled = false; // always drawn while inside
    this._bindSceneEnv(anchor);
    // B-2 panel legends are backlit warm white (photos), not the F-22's NVIS green
    g.traverse((o) => { if (o.isMesh && o.material?.userData?.panelLit && o.material.emissiveMap) o.material.emissive.setHex(0xffe6bf); });
    this.floodLevel = 0.7;
    const bb = new THREE.Box3(), sz = new THREE.Vector3();
    g.updateMatrixWorld(true);
    g.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = o.visible && bb.setFromObject(o).getSize(sz).length() > 0.12; } });
    this.floods = [[-0.6, 0.72, -6.05], [0.6, 0.72, -6.05], [0, 1.25, -5.3]].map((p) => { const l = new THREE.PointLight(0xffe2c0, 0, 2.0, 2); l.position.set(...p); g.add(l); return l; });
    this.sky = new THREE.PointLight(0xe8f0ff, 0, 3.0, 1.5);
    this.sky.position.set(0, 1.45, -5.7);
    g.add(this.sky);
    // displays: attitude pages more often than the rest
    const slow = Object.keys(this.screens).filter((n) => !['pC', 'mC', 'stby2'].includes(n));
    this.drawOrder = [];
    slow.forEach((n, i) => { this.drawOrder.push(n); if (i % 2 === 1) this.drawOrder.push(['pC', 'mC', 'stby2'][(i >> 1) % 3]); });
    this.drawDt = 1 / 45;
    import('./b2mfd.js').then(({ B2Mfd }) => {
      this.mfd = new B2Mfd(this.world);
      this.PAGES = Object.fromEntries(Object.entries(this.scrPages));
      for (const [n, list] of Object.entries(this.scrPages)) this.state.pages[n] = list[0];
      this.redrawAll = true;
    }).catch((e) => console.warn('MFD pages unavailable:', e));
  }

  // ---------------- interior skin ----------------
  _shell() {
    const m = mats(), g = this.group;
    const wt = wallTextures(2.6, 1.0, { px: 600 });
    const wm = new THREE.MeshStandardMaterial({ map: wt.map, normalMap: wt.normalMap, roughnessMap: wt.roughnessMap, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide });
    wm.envMapIntensity = 0.5; microSurface(wm, 0.3, 0);
    const floor = rbox(2.3, 0.03, 2.4, 0.01, m.dark); floor.position.set(0, -0.2, -5.5); g.add(floor);
    // footwell back wall under the panel
    const fw = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.3), wm); fw.position.set(0, -0.06, -6.5); g.add(fw);
    for (const sx of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.85), wm);
      wall.position.set(sx * 1.2, 0.2, -5.4); wall.rotation.y = -sx * Math.PI / 2; g.add(wall);
      const sill = rbox(0.08, 0.04, 2.4, 0.012, m.dark); sill.position.set(sx * 1.18, 0.63, -5.4); g.add(sill);
      const hdl = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.009, 10, 24, Math.PI), m.dark); hdl.position.set(sx * 1.15, 0.7, -5.0); hdl.rotation.y = Math.PI / 2; g.add(hdl);
    }
    // overhead strip under the roof between the seats (circuit breakers, lighting, intercom) - r0 photo
    const oh = new THREE.Group(); oh.position.set(0, 1.55, -5.2); oh.rotation.x = Math.PI / 2 - 0.1; g.add(oh);
    const ohLeg = [], ohAo = [];
    const cbG = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) { const x = -0.105 + c * 0.03, y = 0.2 - r * 0.035; const k = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.01, 8), m.black); k.rotation.x = Math.PI / 2; k.position.set(x, y, 0.005); oh.add(k); ohAo.push({ x, y, d: 0.01, r: 0.004, k: 0.8 }); }
    ohLeg.push({ t: 'CIRCUIT BREAKERS', x: 0, y: 0.25, s: 0.008 }, { t: 'INTERIOR LTS', x: -0.07, y: 0.02, s: 0.006 }, { t: 'ICS', x: 0.07, y: 0.02, s: 0.006 }, { t: 'EMER EXIT LTS', x: 0, y: -0.2, s: 0.006 });
    for (const [x, y] of [[-0.1, -0.05], [-0.04, -0.05], [0.04, -0.05], [0.1, -0.05]]) { const k = knob(0.01, 0.011); k.group.position.set(x, y, 0); oh.add(k.group); ohAo.push({ x, y, d: 0.02, r: 0.006, k: 0.8 }); }
    for (let i = 0; i < 4; i++) { const sw = toggleSwitch([-0.5, 0.5], i % 2); sw.group.position.set(-0.09 + i * 0.06, -0.13, 0); oh.add(sw.group); ohAo.push({ x: -0.09 + i * 0.06, y: -0.13, d: 0.013, r: 0.006, k: 0.8 }); }
    oh.add(panelMesh(0.3, 0.55, 0.05, panelMaterial(panelTextures({ w: 0.3, h: 0.55, legends: ohLeg, ao: ohAo, color: '#1d2023', screws: true, px: 1400 })), { r: 0.02, bevel: 0.003, sideMat: m.dark }));
    // aft bulkhead: racks + the crew entry hatch in the floor (yellow handle) and its ladder well
    const bt = panelTextures({ w: 2.3, h: 1.4, color: '#1e2123', screws: true, px: 700, legends: [
      { t: 'CREW ENTRY', x: 0, y: -0.35, s: 0.03 }, { t: 'OXYGEN', x: -0.7, y: 0.25, s: 0.022 }, { t: 'AVIONICS BAY', x: 0.7, y: 0.25, s: 0.022 }, { t: 'THIRD SEAT PROVISION', x: 0, y: 0.45, s: 0.018 },
    ] });
    const bulk = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.4), panelMaterial(bt)); bulk.position.set(0, 0.5, -3.95); bulk.rotation.y = Math.PI; g.add(bulk);
    for (const x of [-0.75, 0.75]) {
      const rack = rbox(0.45, 0.55, 0.25, 0.01, m.black); rack.position.set(x, 0.35, -4.1); g.add(rack);
      for (let i = 0; i < 4; i++) { const box = rbox(0.41, 0.1, 0.03, 0.004, m.dark); box.position.set(x, 0.17 + i * 0.13, -4.24); g.add(box); }
    }
    const hatch = rbox(0.6, 0.02, 0.6, 0.02, m.dark); hatch.position.set(0, -0.185, -4.45); g.add(hatch);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 8, 20, Math.PI), m.yellow); handle.rotation.x = -Math.PI / 2; handle.position.set(0, -0.17, -4.6); g.add(handle);
  }

  // ---------------- glareshield: thin brow + deck ----------------
  _glareshield() {
    const m = mats(), g = this.group;
    const hm = new THREE.MeshStandardMaterial({ color: 0x0f1011, roughness: 0.95, metalness: 0, normalMap: crinkleNormal(30) });
    hm.normalScale.setScalar(0.7); hm.envMapIntensity = 0.25; microSurface(hm, 0.15, 0);
    this._browMat = hm;
    // flat deck from the brow to the windscreen (top view polygon; follows the toed-in wings)
    const zb = PANEL.z - 0.13, ow = PANEL.edge + PANEL.wingW * Math.cos(PANEL.toe), oz = zb + PANEL.wingW * Math.sin(PANEL.toe);
    const s = new THREE.Shape();
    s.moveTo(-1.16, -oz + 0.02); s.lineTo(-ow, -oz); s.lineTo(-PANEL.edge, -zb); s.lineTo(PANEL.edge, -zb); s.lineTo(ow, -oz); s.lineTo(1.16, -oz + 0.02); s.lineTo(1.16, 7.2); s.lineTo(-1.16, 7.2); s.closePath();
    const dg = new THREE.ShapeGeometry(s); dg.rotateX(-Math.PI / 2); // shape y -> -z
    const deck = new THREE.Mesh(dg, hm); deck.position.y = 0.775; g.add(deck);
    // standby compass + light sensor either side of the centre window post (r0 photo)
    const cp = rbox(0.07, 0.055, 0.06, 0.008, m.black); cp.position.set(-0.13, 0.805, -6.7); g.add(cp);
    const cw = new THREE.Mesh(new THREE.PlaneGeometry(0.045, 0.025), new THREE.MeshStandardMaterial({ color: 0x8a8370, roughness: 0.3 })); cw.position.set(-0.13, 0.81, -6.669); g.add(cw);
    const ls = rbox(0.05, 0.04, 0.05, 0.008, m.black); ls.position.set(0.13, 0.797, -6.7); g.add(ls);
  }

  // ---------------- main instrument panel ----------------
  _mainPanel() {
    const m = mats(), g = this.group, X = b2Mats();
    const { H, tilt } = PANEL;
    const glass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.07, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    glass.envMapIntensity = 0.6; glass.userData.noWorld = true;
    this._dispGlass = glass;
    this.masters = []; this.scrPages = {}; this.bezels = [];
    const segs = [{ side: -1, w: PANEL.wingW, rotY: PANEL.toe }, { side: 0, w: PANEL.centreW, rotY: 0 }, { side: 1, w: PANEL.wingW, rotY: -PANEL.toe }];
    for (const sg of segs) {
      const P = new THREE.Group();
      const side = sg.side, off = side * sg.w / 2;
      P.position.set(side * PANEL.edge, PANEL.y, PANEL.z);
      P.rotation.order = 'YXZ'; P.rotation.set(-tilt, sg.rotY, 0);
      g.add(P);
      const holes = [], ao = [], legends = [], marks = [];
      const build = []; // deferred hardware (needs the face first)
      const X0 = (v) => off - side * (v + 0.05); // inboard offset -> group x (wings: the display T sits 5 cm inboard of the face centre)
      if (side) {
        for (const [name, sd, v, y, pages] of MFDS) if (sd === side) {
          const x = X0(v);
          holes.push({ x: x - off, y, w: MFD.bw - 0.004, h: MFD.bh - 0.004, r: 0.006 });
          ao.push({ x: x - off, y: y - 0.004, w: MFD.bw + 0.006, h: MFD.bh + 0.006, r: 0.012, k: 0.85 });
          build.push(() => this._display(P, name, x, y, pages));
        }
        legends.push({ t: side < 0 ? 'PILOT' : 'MISSION COMMANDER', x: 0, y: H / 2 - 0.022, s: 0.0075 });
        // outboard-lower block: master WARN / CAUTION + status lamps; inboard-lower: display select keys
        const ox = X0(-0.245) - off, ix = X0(0.248) - off;
        legends.push({ t: 'MASTER', x: ox, y: 0.02, s: 0.0045 }, { t: 'DISPLAY SELECT', x: ix, y: 0.03, s: 0.0045 });
        marks.push({ type: 'box', x: ox, y: -0.06, w: 0.12, h: 0.17 }, { type: 'box', x: ix, y: -0.07, w: 0.12, h: 0.15 });
        build.push(() => {
          [['MASTER\nWARN', -0.028, '#ff3a2e', 'warn'], ['MASTER\nCAUTION', 0.028, '#ffb21e', 'caut']].forEach(([t, dx, col, kind]) => {
            const b = pushButton(t, 0.048, 0.03, { color: '#3a3a3a', lit: col, font: 0.3 });
            b.group.position.set(off + ox + dx, -0.015, 0); P.add(b.group);
            this.clickables.push({ obj: b.mesh, label: kind === 'warn' ? 'MASTER WARNING (tıkla: sustur)' : 'MASTER CAUTION (tıkla: sustur)', act: () => { this.ack = new Set(this.lastWarn || []); } });
            this.masters.push({ b, kind });
          });
          const st = lampGrid({ cols: 2, rows: 3, labels: ['L GEN', 'R GEN', 'HYD', 'OXY LO', 'FUEL LO', 'CABIN'], w: 0.1, h: 0.075 });
          st.mesh.position.set(off + ox, -0.085, 0.0045); P.add(st.mesh);
          (this.statusLamps ||= []).push(st);
          const ks = keyGrid({ cols: 3, rows: 3, labels: ['EICAS', 'PFD', 'FCS', 'HSD', 'FUEL', 'WPN', 'SYS', 'RNG+', 'RNG-'], w: 0.105, h: 0.1, light: false, font: 0.3 });
          ks.mesh.position.set(off + ix, -0.075, 0.0028); P.add(ks.mesh); this.litMats.push(ks.mat);
          const tgt = side < 0 ? 'pH' : 'mH';
          this.clickables.push({ obj: ks.mesh, label: 'Ekran seçici — alt MFD sayfası', grid: ks, onKey: (i) => {
            const lab = ks.labels[i];
            if (lab === 'RNG+' || lab === 'RNG-') this.mfd?.key('HSD', 'L', lab === 'RNG+' ? 0 : 2);
            else { this.state.pages[tgt] = lab; }
            this.redraw = tgt;
          } });
        });
        // outboard column (photo: red-lit key block far left / defensive keys far right) + status lamps
        const cx = X0(-0.39) - off;
        legends.push({ t: side < 0 ? 'AUDIO' : 'DMS', x: cx, y: 0.28, s: 0.0045 }, { t: 'STATUS', x: cx, y: -0.02, s: 0.0045 });
        build.push(() => {
          const kg = keyGrid({ cols: 2, rows: 6, labels: side < 0 ? ['VOL', 'MIC', 'UHF1', 'UHF2', 'HF', 'SAT', 'ICS', 'HOT', 'L16', 'IFF', 'TACN', 'ILS'] : ['DMS', 'EMCON', 'LPI', 'TF', 'RDR', 'STBY', 'GPS', 'INS', 'ALGN', 'MAP', 'MRK', 'TEST'], w: 0.1, h: 0.2, light: false, lit: side < 0 ? '#ff6a4a' : '#ffe2b8', font: 0.3 });
          kg.mesh.position.set(off + cx, 0.155, 0.0028); P.add(kg.mesh); this.litMats.push(kg.mat);
          const sl = lampGrid({ cols: 2, rows: 3, labels: side < 0 ? ['OXY', 'ECS', 'CABIN PRESS', 'HATCH', 'SEAT ARMED', 'ESC HATCH'] : ['DMS', 'TF FAIL', 'GPS', 'INS', 'L16', 'SATCOM'], w: 0.1, h: 0.075 });
          sl.mesh.position.set(off + cx, -0.07, 0.0045); P.add(sl.mesh);
        });
        // lower strip
        if (side < 0) {
          legends.push({ t: 'BRAKES', x: X0(0.05) - off, y: -0.2, s: 0.0048 }, { t: 'ANTI-SKID', x: X0(0.0) - off, y: -0.225, s: 0.0036 }, { t: 'NWS', x: X0(0.1) - off, y: -0.225, s: 0.0036 },
            { t: 'PARK BRAKE', x: X0(0.25) - off, y: -0.2, s: 0.0048 }, { t: 'CLOCK', x: X0(-0.22) - off, y: -0.2, s: 0.0045 });
          build.push(() => {
            for (const v of [0.0, 0.1]) { const sw = toggleSwitch([-0.5, 0.5], 1); sw.group.position.set(X0(v), -0.26, 0); P.add(sw.group); }
            const pb = new THREE.Group(); pb.position.set(X0(0.25), -0.265, 0); P.add(pb);
            const pbs = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 8), m.chrome); pbs.rotation.x = Math.PI / 2; pbs.position.z = 0.015; pb.add(pbs);
            const pbh = rbox(0.05, 0.016, 0.014, 0.005, m.red); pbh.position.z = 0.032; pb.add(pbh);
            this.parkHandle = pb;
            this.clickables.push({ obj: pbh, label: 'Park freni (V)', act: () => this.ctl.parking?.() });
            this._clock(P, X0(-0.22), -0.27);
          });
        } else {
          legends.push({ t: 'INTERIOR LIGHTS', x: X0(0.19) - off, y: -0.19, s: 0.0055 }, { t: 'PANEL', x: X0(0.08) - off, y: -0.215, s: 0.0036 }, { t: 'FLOOD', x: X0(0.19) - off, y: -0.215, s: 0.0036 }, { t: 'CONSOLE', x: X0(0.3) - off, y: -0.215, s: 0.0036 },
            { t: 'DEFENSIVE', x: X0(-0.2) - off, y: -0.2, s: 0.0045 });
          marks.push({ type: 'box', x: X0(0.19) - off, y: -0.255, w: 0.32, h: 0.12 });
          build.push(() => {
            for (const v of [0.08, 0.19, 0.3]) { const k = knob(0.011, 0.012); k.group.position.set(X0(v), -0.265, 0); k.set(1.2 + v * 4); P.add(k.group); this.clickables.push({ obj: k.group, label: 'Panel ışıkları (tıkla: parlaklık)', act: () => this._cyclePanelLights() }); }
            for (const v of [-0.26, -0.2, -0.14]) { const sw = toggleSwitch([-0.5, 0.5], 1); sw.group.position.set(X0(v), -0.265, 0); P.add(sw.group); }
          });
        }
      } else {
        // centre stack
        legends.push({ t: 'STBY', x: -0.205, y: H / 2 - 0.02, s: 0.005 }, { t: 'CAUTION / WARNING', x: -0.02, y: H / 2 - 0.02, s: 0.005 }, { t: 'POSITION', x: 0.195, y: H / 2 - 0.02, s: 0.005 },
          { t: 'N2 %', x: -0.145, y: 0.135, s: 0.0035 }, { t: 'EGT °C', x: -0.145, y: 0.095, s: 0.0035 }, { t: 'ENGINE FIRE', x: 0.195, y: 0.12, s: 0.0042 },
          { t: 'LANDING GEAR', x: -0.19, y: -0.035, s: 0.0045 }, { t: 'UP', x: -0.228, y: -0.06, s: 0.0035 }, { t: 'DN', x: -0.228, y: -0.15, s: 0.0035 },
          { t: 'AUTOPILOT', x: 0.05, y: -0.035, s: 0.0055 }, { t: 'ALT', x: 0.035, y: -0.06, s: 0.0035 }, { t: 'HDG', x: 0.1, y: -0.06, s: 0.0035 }, { t: 'SPD', x: 0.165, y: -0.06, s: 0.0035 },
          { t: 'EXT LIGHTS', x: -0.14, y: -0.2, s: 0.0045 }, { t: 'NAV', x: -0.205, y: -0.22, s: 0.0034 }, { t: 'A-COLL', x: -0.15, y: -0.22, s: 0.0034 }, { t: 'LDG/TAXI', x: -0.08, y: -0.22, s: 0.0034 },
          { t: 'WEAPONS', x: 0.105, y: -0.2, s: 0.0045 }, { t: 'MASTER ARM', x: -0.005, y: -0.22, s: 0.0032 }, { t: 'BAY DOORS', x: 0.08, y: -0.22, s: 0.0032 }, { t: 'STORE', x: 0.135, y: -0.22, s: 0.0032 }, { t: 'REL', x: 0.195, y: -0.22, s: 0.0032 },
          { t: 'ARM', x: 0.011, y: -0.248, s: 0.0028 }, { t: 'SAFE', x: 0.012, y: -0.29, s: 0.0028 }, { t: 'OPEN', x: 0.097, y: -0.248, s: 0.0028 }, { t: 'CLOSE', x: 0.098, y: -0.29, s: 0.0028 });
        marks.push({ type: 'box', x: -0.19, y: -0.1, w: 0.1, h: 0.13 }, { type: 'box', x: 0.07, y: -0.1, w: 0.27, h: 0.13 }, { type: 'box', x: -0.14, y: -0.26, w: 0.17, h: 0.11 }, { type: 'box', x: 0.1, y: -0.26, w: 0.22, h: 0.11 });
        for (const y of [0.25, 0.135, 0.02]) ao.push({ x: -0.205, y, w: 0.095, h: 0.095, r: 0.01, k: 0.85 });
        build.push(() => this._centreStack(P));
      }
      const tex = panelTextures({ w: sg.w, h: H, legends, marks, ao, color: '#1c1f22', screws: true, px: 1500, shade: { top: 0.25, amount: 0.6 } });
      const face = panelMesh(sg.w, H, 0.04, panelMaterial(tex), { r: 0.012, bevel: 0.003, holes, sideMat: m.dark });
      face.position.set(off, 0, 0); P.add(face);
      for (const f of build) f();
      // brow over this face + floodlight strip under it
      const brow = rbox(sg.w + 0.012, 0.024, 0.14, 0.008, this._browMat); brow.position.set(off, H / 2 + 0.012, -0.045); P.add(brow);
      const strip = rbox(sg.w * (side ? 0.6 : 0.48), 0.008, 0.01, 0.003, X.flood); strip.position.set(off, H / 2 - 0.013, 0.022); // under the hood lip P.add(strip);
      const hood = rbox(sg.w * (side ? 0.66 : 0.54), 0.02, 0.03, 0.004, m.black); hood.position.set(off, H / 2 + 0.003, 0.014); P.add(hood);
      if (side) { // red master-warning repeater at the outboard end of the brow
        const rl = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8), X.redLamp); rl.position.set(off + side * (sg.w / 2 - 0.03), H / 2 + 0.012, 0.028); P.add(rl);
      } else { // 4 amber status lamps along the centre brow (photo; captions not documented: AP / A-T / BAY / ARM here)
        this.amber = [0, 1, 2, 3].map((i) => { const mt = X.amber.clone(); const l = new THREE.Mesh(new THREE.SphereGeometry(0.007, 12, 8), mt); l.position.set(-0.075 + i * 0.05, H / 2 + 0.012, 0.028); P.add(l); return mt; });
      }
    }
    this.hookHandle = new THREE.Group(); // no tail hook on the B-2
  }

  // one 6" MFD: bezel with 15 keys (5 left / 5 right / 5 bottom), live canvas screen, additive cover glass,
  // invisible hit plane over the bezel for the keys (keeps the keys batched into one draw call)
  _display(P, name, x, y, pages) {
    const m = mats(), { aw, ah, bw, bh } = MFD;
    let { px } = MFD;
    const bz = new THREE.Group(); bz.position.set(x, y, 0.004); P.add(bz);
    const bmat = this._bezelMat ||= panelMaterial(panelTextures({ w: bw, h: bh, color: '#16181a', screws: false, border: true, px: 1500, wear: 0.25 }), { roughness: 0.6 });
    const bezel = panelMesh(bw, bh, 0.016, bmat, { r: 0.006, bevel: 0.002, holes: [{ x: 0, y: 0.008, w: aw + 0.003, h: ah + 0.003, r: 0.002 }], sideMat: m.black });
    bz.add(bezel); // (multi-material: never batched anyway, so it doubles as the hit target for the bezel keys)
    const back = new THREE.Mesh(new THREE.PlaneGeometry(aw + 0.006, ah + 0.006), m.black); back.position.set(0, 0.008, -0.013); bz.add(back);
    px = pitPx(px);
    const cv = document.createElement('canvas'); cv.width = px; cv.height = px;
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, px, px);
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(aw, ah), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, color: new THREE.Color(0.9, 0.9, 0.9) }));
    scr.position.set(0, 0.008, -0.012); bz.add(scr);
    const cover = new THREE.Mesh(new THREE.PlaneGeometry(aw + 0.004, ah + 0.004), this._dispGlass); cover.position.set(0, 0.008, -0.009); cover.renderOrder = 3; bz.add(cover);
    this.screens[name] = { cv, ctx, tex: tx, w: px, h: px, mesh: scr };
    this.scrPages[name] = pages;
    this.clickables.push({ obj: scr, label: 'MFD — tıkla: sonraki sayfa · çerçeve tuşları: sayfa seç', screen: name });
    const keys = [];
    for (let i = 0; i < 5; i++) {
      const ky = 0.008 + ah / 2 - SLOT[i] * ah;
      keys.push(['L', i, -bw / 2 + 0.011, ky], ['R', i, bw / 2 - 0.011, ky], ['B', i, -aw / 2 + SLOT[i] * aw, -bh / 2 + 0.01]);
    }
    for (const [, , kx, ky] of keys) { const b = rbox(0.0125, 0.0095, 0.0045, 0.0012, m.key); b.position.set(kx, ky, 0.0035); bz.add(b); }
    this.clickables.push({ obj: bezel, label: 'MFD çerçeve tuşu', bezel: { name, keys } });
  }

  _clock(P, x, y) {
    const m = mats();
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const k = c.getContext('2d'); k.fillStyle = '#0b0b0b'; k.beginPath(); k.arc(64, 64, 62, 0, 7); k.fill();
    k.strokeStyle = '#ddd'; k.lineWidth = 3; for (let i = 0; i < 12; i++) { const q = i * Math.PI / 6; k.beginPath(); k.moveTo(64 + Math.cos(q) * 52, 64 + Math.sin(q) * 52); k.lineTo(64 + Math.cos(q) * 60, 64 + Math.sin(q) * 60); k.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.026, 24), new THREE.MeshStandardMaterial({ map: t, roughness: 0.4 })); face.position.set(x, y, 0.0035); P.add(face);
    const bz = roundBezel(0.026, m); bz.position.set(x, y, 0); P.add(bz);
    const hand = rbox(0.002, 0.02, 0.001, 0.0005, m.white); hand.geometry.translate(0, 0.009, 0); hand.position.set(x, y, 0.005); P.add(hand); this.clockHand = hand;
  }

  // ---------------- centre stack ----------------
  _centreStack(C) {
    const m = mats(), X = b2Mats();
    const small = (name, x, y, w, h, pw, ph, glassOn = true) => {
      pw = pitPx(pw); ph = pitPx(ph);
      const cv = document.createElement('canvas'); cv.width = pw; cv.height = ph;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, pw, ph);
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, color: new THREE.Color(0.9, 0.9, 0.9) }));
      scr.position.set(x, y, 0.0058); C.add(scr);
      if (glassOn) { const cover = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this._dispGlass); cover.position.set(x, y, 0.0075); cover.renderOrder = 3; C.add(cover); }
      const fr = rbox(w + 0.014, h + 0.014, 0.008, 0.003, m.black); fr.position.set(x, y, 0.0); C.add(fr);
      this.screens[name] = { cv, ctx, tex: tx, w: pw, h: ph, mesh: scr };
      return scr;
    };
    // standby ASI / ADI / ALT
    [['stby1', 0.25, 'STBY1'], ['stby2', 0.135, 'STBY2'], ['stby3', 0.02, 'STBY3']].forEach(([n, y, page]) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 256;
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.036, 32), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, color: new THREE.Color(0.8, 0.8, 0.8) }));
      face.position.set(-0.205, y, 0.0035); C.add(face);
      const bz = roundBezel(0.036, m); bz.position.set(-0.205, y, 0.002); C.add(bz);
      const cover = new THREE.Mesh(new THREE.CircleGeometry(0.036, 32), this._dispGlass); cover.position.set(-0.205, y, 0.0065); cover.renderOrder = 3; C.add(cover);
      this.screens[n] = { cv, ctx: cv.getContext('2d'), tex: tx, w: 256, h: 256, mesh: face };
      this.scrPages[n] = [page];
    });
    // caution / warning annunciator matrix
    const ann = lampGrid({ cols: 6, rows: 5, labels: ANN, w: 0.215, h: 0.13 });
    ann.mesh.position.set(-0.02, 0.24, 0.0055); C.add(ann.mesh); this.ann = ann;
    const af = rbox(0.229, 0.144, 0.008, 0.003, m.black); af.position.set(-0.02, 0.24, 0); C.add(af);
    this.clickables.push({ obj: ann.mesh, label: 'İkaz paneli (CAUTION / WARNING) — tıkla: lamba testi', act: () => { this.lampTest = 2; } });
    // orange engine readouts + position strip
    small('eng7', -0.02, 0.115, 0.215, 0.075, 768, 268, true); this.scrPages.eng7 = ['ENG7'];
    small('pos', 0.195, 0.21, 0.07, 0.15, 224, 480, true); this.scrPages.pos = ['POS'];
    // engine fire lights (lit by the sim's engine fire damage) - push = shut that engine down
    const fire = lampGrid({ cols: 2, rows: 2, labels: ['FIRE\n1', 'FIRE\n2', 'FIRE\n3', 'FIRE\n4'], w: 0.07, h: 0.06 });
    fire.mesh.position.set(0.195, 0.075, 0.0055); C.add(fire.mesh); this.fireLamps = fire;
    const ff = rbox(0.08, 0.07, 0.008, 0.003, m.black); ff.position.set(0.195, 0.075, 0); C.add(ff);
    this.clickables.push({ obj: fire.mesh, label: 'ENGINE FIRE ışıkları (motor yangınında yanar)', act: () => {} });
    // landing gear handle + 3 lights
    const gearG = new THREE.Group(); gearG.position.set(-0.205, -0.105, 0); C.add(gearG);
    const slot = rbox(0.012, 0.11, 0.006, 0.003, m.black); slot.position.z = -0.001; gearG.add(slot);
    const gl = new THREE.Group(); gearG.add(gl);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 10), m.chrome); rod.rotation.x = Math.PI / 2; rod.position.z = 0.025; gl.add(rod);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.006, 12, 28), m.white); wheel.position.z = 0.052; gl.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.009, 20), new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff2010, emissiveIntensity: 0, roughness: 0.3 }));
    hub.rotation.x = Math.PI / 2; hub.position.z = 0.052; gl.add(hub);
    this.gearLever = gl; this.gearLight = hub.material;
    this.clickables.push({ obj: wheel, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() }, { obj: hub, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() });
    this.gearLamps = [[-0.163, -0.075], [-0.175, -0.1], [-0.151, -0.1]].map(([x, y]) => {
      const lm = new THREE.MeshStandardMaterial({ color: 0x0a1a0c, emissive: 0x30ff50, emissiveIntensity: 0, roughness: 0.25 });
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.006, 16), lm); lamp.rotation.x = Math.PI / 2; lamp.position.set(x, y, 0.003); C.add(lamp);
      return lm;
    });
    // autopilot: A/P + A/T keys (lit when engaged), ALT / HDG / SPD selectors (left half -, right half +)
    const apk = keyGrid({ cols: 2, rows: 1, labels: ['A/P', 'A/T'], w: 0.07, h: 0.03, light: false, lit: '#7dff9a', font: 0.42 });
    apk.mesh.position.set(-0.035, -0.09, 0.0028); C.add(apk.mesh); this.apKeys = apk;
    this.clickables.push({ obj: apk.mesh, label: 'Otopilot: A/P (Shift+A) · A/T otomatik gaz', grid: apk, onKey: (i) => (i ? this.ctl.apAT?.() : this.ctl.ap?.()) });
    const apl = lampGrid({ cols: 2, rows: 1, labels: ['AP ENGD', 'A/T ENGD'], w: 0.07, h: 0.018 });
    apl.mesh.position.set(-0.035, -0.125, 0.0045); C.add(apl.mesh); this.apLamps = apl;
    [['ALT', 0.035, 'apAlt', 500, 'ALT seçici — sol yarı −500 ft · sağ yarı +500 ft'], ['HDG', 0.1, 'apHdg', 10, 'HDG seçici — sol yarı −10° · sağ yarı +10°'], ['SPD', 0.165, 'apSpd', 5, 'SPD seçici — sol yarı −5 kt · sağ yarı +5 kt']].forEach(([, x, fn, step, label]) => {
      const k = knob(0.012, 0.013); k.group.position.set(x, -0.1, 0); C.add(k.group);
      let a = 0;
      this.clickables.push({ obj: k.group, label, zone: (dir) => { a += dir * 0.5; k.set(a); this.ctl[fn]?.(dir * step); } });
    });
    // exterior / interior lights
    const nav = toggleSwitch([-0.5, 0.5], 1); nav.group.position.set(-0.205, -0.265, 0); C.add(nav.group); this.switches.push(nav); this.navSw = nav;
    const ac = toggleSwitch([-0.5, 0.5], 1); ac.group.position.set(-0.15, -0.265, 0); C.add(ac.group); this.switches.push(ac); this.acSw = ac;
    const ldg = toggleSwitch([-0.5, 0.5], 0); ldg.group.position.set(-0.08, -0.265, 0); C.add(ldg.group); this.switches.push(ldg); this.ldgSw = ldg;
    this.clickables.push({ obj: nav.group, label: 'Dış ışıklar (L)', act: () => this.ctl.lights?.() }, { obj: ac.group, label: 'Dış ışıklar (L)', act: () => this.ctl.lights?.() }, { obj: ldg.group, label: 'İniş farı (Shift+L)', act: () => this.ctl.landLight?.() });
    // weapons (reachable from both seats): guarded MASTER ARM, bay doors, store select, release
    const ma = toggleSwitch([-0.5, 0.5], 1); ma.group.position.set(-0.005, -0.268, 0); C.add(ma.group); this.switches.push(ma); this.masterArm = ma;
    this.clickables.push({ obj: ma.group, label: 'MASTER ARM', act: () => { this.state.masterArm = !this.state.masterArm; this.ctl.masterArm?.(this.state.masterArm); } });
    const gd = guard(); gd.position.set(-0.005, -0.268, 0); C.add(gd);
    const bays = toggleSwitch([-0.5, 0.5], 0); bays.group.position.set(0.08, -0.268, 0); C.add(bays.group); this.switches.push(bays); this.baySwitch = bays;
    this.clickables.push({ obj: bays.group, label: 'Bomba yuvaları (M)', act: () => this.ctl.bay?.() });
    const ws = knob(0.011, 0.012); ws.group.position.set(0.135, -0.266, 0); C.add(ws.group);
    this.clickables.push({ obj: ws.group, label: 'Mühimmat seçimi (Tab)', act: () => this.ctl.weaponSel?.() });
    const rel = pushButton('REL', 0.026, 0.026, { color: '#f0e8e0', lit: '#ff5040', cap: '#7a1410', font: 0.42 });
    rel.group.position.set(0.195, -0.266, 0); C.add(rel.group); this.relBtn = rel;
    this.clickables.push({ obj: rel.mesh, label: 'Bomba bırak (J)', act: () => { rel.press = 0.15; this.ctl.release?.(); } });
  }

  // ---------------- centre console (pedestal) ----------------
  _centreConsole() {
    const m = mats(), g = this.group, X = b2Mats();
    // body: side profile (z, y) extruded across x
    const s = new THREE.Shape();
    const P = [[6.27, -0.2], [6.27, 0.25], [6.2, 0.25], [5.66, 0.21], [4.75, 0.205], [4.75, -0.2]];
    P.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.44, bevelEnabled: false });
    geo.rotateY(Math.PI / 2); // shape x -> -z ... (x' = z_ext, z' = -x_shape)
    geo.translate(-0.22, 0, 0);
    const sideTex = panelTextures({ w: 1.5, h: 0.6, color: '#1d2022', screws: false, border: false, wear: 0.05, px: 400 });
    const body = new THREE.Mesh(geo, panelMaterial(sideTex, { roughness: 0.85 })); g.add(body);
    // sloped forward deck: three columns
    const a = Math.atan2(0.04, 0.54), L = 0.55;
    const deck = new THREE.Group(); deck.position.set(0, 0.232, -5.93); deck.rotation.x = -Math.PI / 2 + a; g.add(deck); // faces the crew g.add(deck);
    const col = (x, w, legends, color, build, marks = []) => {
      const pg = new THREE.Group(); pg.position.set(x, 0, 0.004); deck.add(pg);
      build?.(pg);
      const ao = pg.children.map((c) => ({ x: c.position.x, y: c.position.y, d: 0.014, r: 0.007, k: 0.85 }));
      pg.add(panelMesh(w, L, 0.006, panelMaterial(panelTextures({ w, h: L, legends, marks, ao, color, screws: true, px: 1600 })), { r: 0.004, bevel: 0.0015, sideMat: m.dark }));
      return pg;
    };
    // DEP: digital entry panel (green text screen + light-grey keypad)
    col(-0.143, 0.136, [{ t: 'DIGITAL ENTRY PANEL', x: 0, y: 0.26, s: 0.0045 }, { t: 'DEP', x: 0, y: -0.235, s: 0.006 }], '#1c1f21', (pg) => {
      const cv = document.createElement('canvas'); cv.width = 640; cv.height = 360;
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.062), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, color: new THREE.Color(0.85, 0.85, 0.85) }));
      scr.position.set(0, 0.2, 0.0058); pg.add(scr);
      const fr = rbox(0.122, 0.074, 0.008, 0.003, m.black); fr.position.set(0, 0.2, 0); pg.add(fr);
      this.screens.dep = { cv, ctx: cv.getContext('2d'), tex: tx, w: 640, h: 360, mesh: scr }; this.scrPages.dep = ['DEP'];
      const kp = keyGrid({ cols: 5, rows: 6, labels: ['ALT', 'HDG', 'SPD', 'NAV', 'MRK', '1', '2', '3', 'CLR', 'BKSP', '4', '5', '6', 'ENT', '', '7', '8', '9', '0', '', 'COM1', 'COM2', 'HF', 'L16', 'IFF', 'DIM', 'BRT', 'TEST', 'ACK', ''], w: 0.122, h: 0.2, light: true, font: 0.34 });
      kp.mesh.position.set(0, 0.0, 0.0028); pg.add(kp.mesh); this.litMats.push(kp.mat); this.depKeys = kp;
      this.clickables.push({ obj: kp.mesh, label: 'DEP tuş takımı — rakam yaz, sonra ALT / HDG / SPD: otopilot hedefi', grid: kp, onKey: (i) => this._depKey(kp.labels[i]) });
    });
    // engine / APU start column (light grey panel, photo)
    col(0, 0.13, [{ t: 'ENGINES', x: 0, y: 0.255, s: 0.0055, c: '#141414' }, { t: 'BATT', x: -0.035, y: 0.225, s: 0.004, c: '#141414' }, { t: 'APU', x: 0.035, y: 0.225, s: 0.004, c: '#141414' },
      { t: 'START', x: 0, y: 0.13, s: 0.0045, c: '#141414' }, { t: '1', x: -0.045, y: 0.105, s: 0.004, c: '#141414' }, { t: '2', x: -0.015, y: 0.105, s: 0.004, c: '#141414' }, { t: '3', x: 0.015, y: 0.105, s: 0.004, c: '#141414' }, { t: '4', x: 0.045, y: 0.105, s: 0.004, c: '#141414' },
      { t: 'FUEL BOOST', x: 0, y: -0.02, s: 0.0045, c: '#141414' }, { t: 'IGNITION', x: 0, y: -0.15, s: 0.0045, c: '#141414' }, { t: 'NORM', x: -0.03, y: -0.17, s: 0.0032, c: '#141414' }, { t: 'CONT', x: 0.03, y: -0.17, s: 0.0032, c: '#141414' }], '#8e9193', (pg) => {
      const mk = (x, y, init) => { const sw = toggleSwitch([-0.5, 0.5], init); sw.group.position.set(x, y, 0); pg.add(sw.group); this.switches.push(sw); return sw; };
      this.battSw = mk(-0.035, 0.19, 1); this.jfsSw = mk(0.035, 0.19, 0);
      this.clickables.push({ obj: this.battSw.group, label: 'BATT (akü): aç / kapa', act: () => this.ctl.battery?.() }, { obj: this.jfsSw.group, label: 'APU: çalıştır / kapat', act: () => this.ctl.apu?.() });
      this.engSw = [-0.045, -0.015, 0.015, 0.045].map((x, i) => { const sw = mk(x, 0.075, 1); this.clickables.push({ obj: sw.group, label: `Motor ${i + 1}: marş / kapat (otomatik: Ctrl+E)`, act: () => this.ctl.engineSw?.(i) }); return sw; });
      for (const x of [-0.045, -0.015, 0.015, 0.045]) { const sw = toggleSwitch([-0.5, 0.5], 1); sw.group.position.set(x, -0.05, 0); pg.add(sw.group); }
      const k = knob(0.013, 0.014); k.group.position.set(0, -0.2, 0); k.set(-0.5); pg.add(k.group);
    });
    // mission commander's throttle quadrant (his left hand)
    col(0.143, 0.136, [{ t: 'THROTTLES', x: 0, y: 0.255, s: 0.005 }, { t: '1', x: -0.039, y: 0.225, s: 0.004 }, { t: '2', x: -0.013, y: 0.225, s: 0.004 }, { t: '3', x: 0.013, y: 0.225, s: 0.004 }, { t: '4', x: 0.039, y: 0.225, s: 0.004 },
      { t: 'MAX', x: 0.058, y: 0.15, s: 0.0032 }, { t: 'IDLE', x: 0.058, y: -0.07, s: 0.0032 }, { t: 'SYNC', x: -0.035, y: -0.16, s: 0.0035 }, { t: 'DRAG RUD', x: 0.03, y: -0.16, s: 0.0035 }], '#1c1f21', (pg) => {
      for (const x of [-0.039, -0.013, 0.013, 0.039]) { const sl = rbox(0.008, 0.22, 0.003, 0.002, m.black); sl.position.set(x, 0.04, 0.0005); pg.add(sl); }
      this._throttleSet(pg, [-0.039, -0.013, 0.013, 0.039], 0.04, 'MC');
      const sync = pushButton('SYNC', 0.022, 0.014, { font: 0.4 }); sync.group.position.set(-0.035, -0.19, 0); pg.add(sync.group); this.litMats.push(sync.mat);
      this.clickables.push({ obj: sync.mesh, label: 'Gaz kollarını eşitle (tek motor ayarını sıfırla)', act: () => { sync.press = 0.12; this.ctl.syncLevers?.(); } });
      this.buttons.push(sync);
      const dr = toggleSwitch([-0.5, 0.5], 0); dr.group.position.set(0.03, -0.19, 0); pg.add(dr.group); this.switches.push(dr); this.dragSws = [dr];
      this.clickables.push({ obj: dr.group, label: 'Drag rudder / hava freni (N)', act: () => this.ctl.speedbrake?.() });
    });
    // flat aft deck
    const aft = new THREE.Group(); aft.position.set(0, 0.209, -5.2); aft.rotation.x = -Math.PI / 2; g.add(aft);
    const lay = (y, h, legends, build) => {
      const pg = new THREE.Group(); pg.position.set(0, y, 0.002); aft.add(pg);
      build?.(pg);
      const ao = pg.children.map((c) => ({ x: c.position.x, y: c.position.y, d: 0.014, r: 0.007, k: 0.85 }));
      pg.add(panelMesh(0.42, h, 0.006, panelMaterial(panelTextures({ w: 0.42, h, legends, ao, screws: true, px: 1500 })), { r: 0.004, bevel: 0.0015, sideMat: m.dark }));
      return pg;
    };
    lay(0.33, 0.18, [{ t: 'TRIM', x: -0.13, y: 0.07, s: 0.005 }, { t: 'PITCH', x: -0.16, y: 0.045, s: 0.0035 }, { t: 'YAW', x: -0.1, y: 0.045, s: 0.0035 }, { t: 'ICS / AUDIO', x: 0.09, y: 0.07, s: 0.005 },
      { t: 'UHF1', x: 0.03, y: 0.045, s: 0.0032 }, { t: 'UHF2', x: 0.07, y: 0.045, s: 0.0032 }, { t: 'HF', x: 0.11, y: 0.045, s: 0.0032 }, { t: 'SAT', x: 0.15, y: 0.045, s: 0.0032 }, { t: 'NWS', x: -0.035, y: 0.07, s: 0.0045 }], (pg) => {
      for (const x of [-0.16, -0.1]) { const k = knob(0.009, 0.01); k.group.position.set(x, 0.0, 0); pg.add(k.group); }
      for (const x of [0.03, 0.07, 0.11, 0.15]) { const k = knob(0.008, 0.009); k.group.position.set(x, 0.005, 0); k.set(x * 20); pg.add(k.group); }
      const sw = toggleSwitch([-0.5, 0.5], 1); sw.group.position.set(-0.035, 0.02, 0); pg.add(sw.group);
    });
    lay(0.08, 0.3, [{ t: 'COMM', x: -0.1, y: 0.13, s: 0.005 }, { t: 'IFF', x: 0.1, y: 0.13, s: 0.005 }, { t: 'NAV AIDS', x: -0.1, y: -0.04, s: 0.005 }, { t: 'LINK 16', x: 0.1, y: -0.04, s: 0.005 }], (pg) => {
      for (const [x, y] of [[-0.15, 0.08], [-0.1, 0.08], [-0.05, 0.08], [0.06, 0.08], [0.1, 0.08], [0.14, 0.08], [-0.15, -0.09], [-0.1, -0.09], [-0.05, -0.09]]) { const k = knob(0.008, 0.009); k.group.position.set(x, y, 0); k.set(x * 13 + y * 7); pg.add(k.group); }
      for (const x of [0.06, 0.1, 0.14]) { const sw = toggleSwitch([-0.5, 0.5], x > 0.09 ? 1 : 0); sw.group.position.set(x, -0.09, 0); pg.add(sw.group); }
    });
    // yellow checklist binder on the aft deck (r0 photo)
    const bd = rbox(0.17, 0.022, 0.23, 0.006, X.binder); bd.position.set(0.02, 0.226, -4.97); bd.rotation.y = 0.12; g.add(bd);
    const pages = rbox(0.16, 0.012, 0.22, 0.003, new THREE.MeshStandardMaterial({ color: 0xe8e2cc, roughness: 0.9 })); pages.position.set(0.024, 0.24, -4.97); pages.rotation.y = 0.12; g.add(pages);
  }

  // four throttle levers in a quadrant panel group (panel coords: x across, y forward along the slots)
  _throttleSet(pg, xs, y0, who) {
    const m = mats();
    const q = new THREE.Group(); q.position.set(0, y0, 0); q.rotation.x = Math.PI / 2; pg.add(q); // lever +y -> out of the panel
    xs.forEach((x, i) => {
      const lv = lever(m); batchStatic(lv.arm); lv.group.position.set(x, 0, 0); q.add(lv.group); // arm parts merged per material
      lv.set(0);
      this.levers.push({ lv, i });
      this.clickables.push({ obj: lv.arm, label: `Gaz kolu ${i + 1} (${who}) — sürükle: dördü birlikte · Shift+sürükle: yalnız bu motor (R / F)`, drag: 'throttle', eng: i });
    });
  }

  // ---------------- side consoles + wall panels ----------------
  _sideConsoles() {
    const m = mats(), g = this.group, old = []; // panels the FlightGear consoles replace
    const sideTex = panelTextures({ w: 0.3, h: 0.9, color: '#1f2224', screws: false, border: false, wear: 0.03, px: 500 });
    for (const sx of [-1, 1]) {
      const deck = new THREE.Group(); deck.position.set(sx * 1.0, 0.36, -5.4); deck.rotation.z = -sx * 0.06; g.add(deck);
      const body = rbox(0.3, 0.56, 1.25, 0.012, panelMaterial(sideTex, { roughness: 0.85 })); body.position.y = -0.28; deck.add(body);
      const lay = (z, len, legends, build, marks = []) => {
        const pg = new THREE.Group(); pg.rotation.x = -Math.PI / 2; pg.position.set(0, 0.002, z);
        build?.(pg);
        const ao = pg.children.map((c) => ({ x: c.position.x, y: c.position.y, d: 0.013, r: 0.007, k: 0.85 }));
        pg.add(panelMesh(0.28, len, 0.006, panelMaterial(panelTextures({ w: 0.28, h: len, legends, marks, ao, screws: true, px: 1500 })), { r: 0.004, bevel: 0.0015, sideMat: m.dark }));
        if (z > -0.3) old.push(pg);
        deck.add(pg); return pg;
      };
      const sws = (pg, xs, y, init = 1) => xs.forEach((x) => { const s = toggleSwitch([-0.5, 0.5], init); s.group.position.set(x, y, 0); pg.add(s.group); });
      const kns = (pg, xs, y) => xs.forEach((x, i) => { const k = knob(0.009, 0.011); k.group.position.set(x, y, 0); k.set(i * 1.3 + 0.4); pg.add(k.group); });
      if (sx < 0) {
        // pilot's throttle quadrant (left hand)
        lay(-0.44, 0.28, [{ t: 'THROTTLES', x: 0, y: 0.125, s: 0.0055 }, { t: '1', x: -0.06, y: 0.1, s: 0.0045 }, { t: '2', x: -0.03, y: 0.1, s: 0.0045 }, { t: '3', x: 0.0, y: 0.1, s: 0.0045 }, { t: '4', x: 0.03, y: 0.1, s: 0.0045 },
          { t: 'MAX', x: 0.065, y: 0.07, s: 0.0036 }, { t: 'IDLE', x: 0.065, y: -0.08, s: 0.0036 }, { t: 'DRAG RUD', x: 0.1, y: 0.1, s: 0.0036 }, { t: 'SYNC', x: 0.1, y: -0.07, s: 0.0036 }], (pg) => {
          for (const x of [-0.06, -0.03, 0, 0.03]) { const sl = rbox(0.008, 0.17, 0.003, 0.002, m.black); sl.position.set(x, 0, 0.0005); pg.add(sl); }
          this._throttleSet(pg, [-0.06, -0.03, 0, 0.03], 0, 'pilot');
          const dr = toggleSwitch([-0.5, 0.5], 0); dr.group.position.set(0.1, 0.065, 0); pg.add(dr.group); this.switches.push(dr); this.dragSws.push(dr);
          this.clickables.push({ obj: dr.group, label: 'Drag rudder / hava freni (N)', act: () => this.ctl.speedbrake?.() });
          const sync = pushButton('SYNC', 0.024, 0.015, { font: 0.4 }); sync.group.position.set(0.1, -0.1, 0); pg.add(sync.group); this.litMats.push(sync.mat); this.buttons.push(sync);
          this.clickables.push({ obj: sync.mesh, label: 'Gaz kollarını eşitle (tek motor ayarını sıfırla)', act: () => { sync.press = 0.12; this.ctl.syncLevers?.(); } });
        });
        lay(-0.17, 0.22, [{ t: 'FUEL / CG', x: 0, y: 0.095, s: 0.006 }, { t: 'CG AUTO', x: -0.08, y: 0.07 }, { t: 'XFEED', x: 0, y: 0.07 }, { t: 'DUMP', x: 0.08, y: 0.07 }, { t: 'FWD', x: -0.04, y: -0.035 }, { t: 'AFT', x: 0.04, y: -0.035 }], (pg) => {
          sws(pg, [-0.08, 0], 0.03); const d = toggleSwitch([-0.5, 0.5], 0); d.group.position.set(0.08, 0.03, 0); pg.add(d.group); const gd = guard(); gd.position.set(0.08, 0.03, 0); pg.add(gd); kns(pg, [-0.04, 0.04], -0.065);
        });
        lay(0.07, 0.22, [{ t: 'ANTI-ICE', x: -0.07, y: 0.09 }, { t: 'PITOT HT', x: 0.0, y: 0.09 }, { t: 'WSHLD', x: 0.07, y: 0.09 }, { t: 'OXYGEN', x: 0, y: -0.025, s: 0.006 }, { t: 'SUPPLY', x: -0.05, y: -0.045 }, { t: '100%', x: 0.05, y: -0.045 }], (pg) => { sws(pg, [-0.07, 0, 0.07], 0.05); sws(pg, [-0.05, 0.05], -0.08); });
        lay(0.31, 0.24, [{ t: 'COMM', x: 0, y: 0.1, s: 0.006 }, { t: 'UHF', x: -0.08, y: 0.07 }, { t: 'VHF', x: 0, y: 0.07 }, { t: 'SATCOM', x: 0.08, y: 0.07 }, { t: 'ICS', x: -0.08, y: -0.03 }, { t: 'TACAN', x: 0.0, y: -0.03 }, { t: 'HF', x: 0.08, y: -0.03 }], (pg) => { kns(pg, [-0.08, 0, 0.08], 0.03); kns(pg, [-0.08, 0, 0.08], -0.07); });
      } else {
        lay(-0.44, 0.24, [{ t: 'DEFENSIVE', x: 0, y: 0.1, s: 0.006 }, { t: 'DMS', x: -0.08, y: 0.07 }, { t: 'EMCON', x: 0, y: 0.07 }, { t: 'LPI', x: 0.08, y: 0.07 }, { t: 'MODE', x: 0, y: -0.04 }], (pg) => { sws(pg, [-0.08, 0, 0.08], 0.03); kns(pg, [0], -0.075); });
        lay(-0.17, 0.24, [{ t: 'AN/APQ-181 RADAR', x: 0, y: 0.1, s: 0.0055 }, { t: 'MODE', x: -0.07, y: 0.07 }, { t: 'GAIN', x: 0.07, y: 0.07 }, { t: 'TF', x: -0.07, y: -0.03 }, { t: 'STBY', x: 0, y: -0.03 }, { t: 'XMT', x: 0.07, y: -0.03 }], (pg) => { kns(pg, [-0.07, 0.07], 0.035); sws(pg, [-0.07, 0, 0.07], -0.065, 0); });
        lay(0.07, 0.22, [{ t: 'NAV', x: 0, y: 0.09, s: 0.006 }, { t: 'GPS', x: -0.07, y: 0.065 }, { t: 'INS', x: 0, y: 0.065 }, { t: 'ASTRO', x: 0.07, y: 0.065 }, { t: 'ALIGN', x: 0, y: -0.04 }], (pg) => { sws(pg, [-0.07, 0, 0.07], 0.025); kns(pg, [0], -0.07); });
        lay(0.31, 0.24, [{ t: 'ECS', x: 0, y: 0.1, s: 0.006 }, { t: 'TEMP', x: -0.07, y: 0.07 }, { t: 'FLOW', x: 0.07, y: 0.07 }, { t: 'PRESS', x: -0.07, y: -0.03 }, { t: 'RAM AIR', x: 0.07, y: -0.03 }], (pg) => { kns(pg, [-0.07, 0.07], 0.035); sws(pg, [-0.07, 0.07], -0.065); });
      }
      // wall panel ahead of the console (photo: red-lit block far left, green radio text display far right)
      const wp = new THREE.Group(); wp.position.set(sx * 1.185, 0.5, -5.95); wp.rotation.y = -sx * Math.PI / 2 + sx * 0.25; g.add(wp);
      const legends = sx < 0 ? [{ t: 'AUDIO / ICS', x: 0, y: 0.11, s: 0.006 }] : [{ t: 'RADIO', x: 0, y: 0.11, s: 0.006 }];
      wp.add(panelMesh(0.18, 0.26, 0.02, panelMaterial(panelTextures({ w: 0.18, h: 0.26, legends, color: '#1c1f22', screws: true, px: 1500 })), { r: 0.006, bevel: 0.002, sideMat: m.dark }));
      if (sx < 0) {
        const kg = keyGrid({ cols: 3, rows: 4, labels: ['UHF1', 'UHF2', 'HF', 'VHF', 'SAT', 'L16', 'ICS', 'HOT', 'CALL', 'TCN', 'ILS', 'MRK'], w: 0.14, h: 0.17, light: false, lit: '#ff7a5a', font: 0.3 });
        kg.mesh.position.set(0, -0.015, 0.0028); wp.add(kg.mesh); this.litMats.push(kg.mat);
      } else {
        const cv = document.createElement('canvas'); cv.width = 640; cv.height = 512;
        const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.112), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, color: new THREE.Color(0.85, 0.85, 0.85) }));
        scr.position.set(0, 0.025, 0.0058); wp.add(scr);
        const fr = rbox(0.152, 0.124, 0.008, 0.003, m.black); fr.position.set(0, 0.025, 0); wp.add(fr);
        this.screens.comm = { cv, ctx: cv.getContext('2d'), tex: tx, w: 640, h: 512, mesh: scr }; this.scrPages.comm = ['COMM'];
        const kg = keyGrid({ cols: 5, rows: 1, labels: ['COM1', 'COM2', 'HF', 'HQ', 'L16'], w: 0.14, h: 0.025, light: true, font: 0.38 });
        kg.mesh.position.set(0, -0.075, 0.0028); wp.add(kg.mesh); this.litMats.push(kg.mat);
      }
    }
    if (!hasF16()) return;
    retire(this, old);
    const L = [-0.565, 0.265, -1.17], R = [0.585, 0.27, -1.2];
    f16Part(this, 'conL', L, { lit: 0xffe6bf }); f16Part(this, 'conR', R, { lit: 0xffe6bf });
    f16Zones(this, L, { SW_POS_LIGHTS_50: ['Dış ışıklar (L)', () => this.ctl.lights?.()], SW_ANTI_COLLISION_50: ['Dış ışıklar (L)', () => this.ctl.lights?.()], SW_MASTER_50: ['İniş farı (Shift+L)', () => this.ctl.landLight?.()] });
  }

  // ---------------- seats, sticks, pedals ----------------
  _seats() {
    const m = mats(), g = this.group;
    for (const sx of [-0.55, 0.55]) {
      const seat = new THREE.Group(); seat.position.set(sx, 0.09, -5.39); g.add(seat);
      seat.add(acesSeat()); // ACES II with the yellow / black side ejection handles (sim/f22/f22parts.js)
      const ped = rbox(0.12, 0.1, 0.12, 0.01, m.dark); ped.position.set(sx, -0.15, -5.86); g.add(ped);
      const st = stick(m); batchStatic(st.stick); st.mount.position.set(sx, -0.1, -5.86); g.add(st.mount);
      this.sticks.push(st.stick);
      for (const px of [-1, 1]) { const pd = pedal(); batchStatic(pd); pd.position.set(sx + px * 0.13, 0.07, -6.3); g.add(pd); this.pedals.push({ g: pd, sx: px, z0: pd.position.z }); }
    }
    this.stick = this.sticks[0];
  }

  // DEP keypad: digits into a buffer, ALT / HDG / SPD send it to the autopilot (main.js ctl.apSet)
  _depKey(k) {
    const d = this.dep;
    if (/^\d$/.test(k)) { if (d.buf.length < 5) d.buf += k; }
    else if (k === 'CLR') d.buf = '';
    else if (k === 'BKSP') d.buf = d.buf.slice(0, -1);
    else if (['ALT', 'HDG', 'SPD'].includes(k)) { if (d.buf) this.ctl.apSet?.(k.toLowerCase(), +d.buf); d.buf = ''; d.page = k; }
    else if (k === 'ENT') { if (d.buf) this.ctl.apSet?.((d.page || 'ALT').toLowerCase(), +d.buf); d.buf = ''; }
    else d.page = k;
    this.redraw = 'dep';
  }

  // pointer: base behaviour + key grids (uv -> key), selector knobs (left / right half), MFD bezel keys
  pointer(type, raycaster) {
    if (!this.group.visible) return { consumed: false };
    const hit = raycaster.intersectObjects(this.clickables.map((c) => c.obj), true)[0];
    if (!hit || hit.distance > this.reach) { this._hover(null); return { consumed: false }; }
    const c = this.clickables.find((k) => { let o = hit.object; while (o) { if (o === k.obj) return true; o = o.parent; } return false; });
    if (!c || !(c.grid || c.zone || c.bezel || c.eng !== undefined)) return super.pointer(type, raycaster);
    this._hover(c.bezel ? null : c);
    let label = c.label;
    if (c.grid && hit.uv) label = `${c.label} · [${c.grid.labels[c.grid.keyAt(hit.uv)] || '—'}]`;
    if (c.bezel) {
      const p = hit.object.worldToLocal(hit.point.clone()), k = this._nearKey(c.bezel.keys, p);
      const page = this.state.pages[c.bezel.name];
      label = k ? `MFD tuşu ${k[0]}${k[1] + 1}${k[0] === 'B' ? ' — ' + (k[1] === 4 ? 'sonraki sayfa' : ['EICAS', 'PFD', 'FCS', 'HSD'][k[1]]) : page === 'HSD' && k[0] === 'L' ? ' — menzil / sadeleştir' : ''}` : c.label;
    }
    if (type === 'down') {
      if (c.grid && hit.uv) { c.onKey(c.grid.keyAt(hit.uv)); this._press(c.grid); }
      else if (c.zone) { const p = c.obj.worldToLocal(hit.point.clone()); c.zone(p.x < 0 ? -1 : 1); }
      else if (c.eng !== undefined) { this.dragging = 'eng'; this.dragEng = c.eng; }
      else if (c.bezel) {
        const p = hit.object.worldToLocal(hit.point.clone()), k = this._nearKey(c.bezel.keys, p), n = c.bezel.name;
        if (k && this.mfd) {
          const act = this.mfd.key(this.state.pages[n], k[0], k[1]);
          if (act?.startsWith('page:')) this.state.pages[n] = act.slice(5);
          else if (act === 'more') { const list = this.PAGES?.[n] || ALL_PAGES; this.state.pages[n] = list[(list.indexOf(this.state.pages[n]) + 1) % list.length]; }
          this.redraw = n;
        }
      }
    }
    return { consumed: true, cursor: 'pointer', label };
  }
  _nearKey(keys, p) { let best = null, bd = 0.012; for (const k of keys) { const d = Math.hypot(k[2] - p.x, k[3] - p.y); if (d < bd) { bd = d; best = k; } } return best; }
  _press(grid) { grid.mesh.position.z -= 0.0012; setTimeout(() => { grid.mesh.position.z += 0.0012; }, 120); }

  dragMove(dx, dy) {
    if (this.dragging === 'eng') { this.ctl.throttleEng ? this.ctl.throttleEng(this.dragEng, -dy * 0.004) : this.ctl.throttle?.(-dy * 0.004); return true; }
    return super.dragMove(dx, dy);
  }

  update(dt, s) {
    const cs = s.ctlState || {};
    // base: stick (first), throttles (none: levers below), gear, masters, switches, lighting, displays
    this.throttles = [];
    if (s.cockpit?.b2) { s.cockpit.b2.depBuf = this.dep.buf; s.cockpit.b2.depPage = this.dep.page || 'NAV'; }
    super.update(dt, s);
    const fm = this.fm;
    for (const st of this.sticks) st.rotation.set(-fm.controls.pitch * 0.25, 0, -fm.controls.roll * 0.25);
    const thr = s.throttle ?? fm.controls.throttle, lv = cs.levers;
    for (const { lv: l, i } of this.levers) l.set(lv ? lv[i] : thr);
    this.masterArm?.set(this.state.masterArm ? 1 : 0);
    for (const d of this.dragSws || []) d.set(cs.sbHandle ? 1 : 0);
    if (this.clockHand) this.clockHand.rotation.z = -((s.cockpit?.time ?? 12) % 12) / 12 * Math.PI * 2;
    if (this.relBtn) { this.relBtn.mesh.position.z = this.relBtn.press > 0 ? 0.0013 : 0.0025; this.relBtn.press -= dt; }
    const pwr = s.power !== false, night = !!s.night, ap = cs.ap || {};
    // floods under the brow / amber lamps / red repeaters
    const X = b2Mats();
    X.flood.emissiveIntensity = pwr ? (night ? 0.9 * this.state.panelLights : 2.2) : 0;
    const flash = ((s.simTime ?? 0) * 2.5) % 1 < 0.6;
    const warnOn = this.masters.some(({ b, kind }) => kind === 'warn' && b.mat.emissiveIntensity > 0);
    X.redLamp.emissiveIntensity = pwr && (warnOn || this.lampTest > 0) ? 2 : 0;
    const d = s.cockpit || {};
    if (this.amber) [ap.on, ap.at, (d.bayPos ?? (cs.bay ? 1 : 0)) > 0.05, this.state.masterArm].forEach((on, i) => { this.amber[i].emissiveIntensity = pwr && (on || this.lampTest > 0) ? (night ? 1.2 : 2.2) : 0; });
    if (this.apKeys) this.apKeys.mat.emissiveIntensity = pwr ? (night ? 1.5 : 1.0) * this.state.panelLights + 0.2 : 0;
    if (this.lampTest > 0) this.lampTest -= dt;
    // annunciators (driven by the sim; lamp test lights all)
    if (this.ann && d.eng) {
      const e = d.eng, es = e.e || [], lit = {}, warn = (d.warn || []).join(' ');
      if (!pwr) { this.ann.set({}); this.fireLamps.set({}); this.apLamps.set({}); for (const st of this.statusLamps) st.set({}); return; }
      if (this.lampTest > 0) { ANN.forEach((_, i) => { lit[i] = i < 6 || i >= 28 ? RED : AMB; }); this.ann.set(lit); this.fireLamps.set({ 0: RED, 1: RED, 2: RED, 3: RED }); this.apLamps.set({ 0: GRN, 1: GRN }); for (const st of this.statusLamps) st.set({ 0: AMB, 1: AMB, 2: AMB, 3: AMB, 4: AMB, 5: AMB }); return; }
      const fire = fm.damage?.engine === 'fire';
      const fl = {};
      es.forEach((en, i) => {
        if (fire) { lit[i] = RED; fl[i] = RED; }
        if (!(en.state === 'run' && en.n2 > 60)) { lit[6 + i] = AMB; lit[12 + i] = AMB; }
      });
      if (e.battery && !es.some((x) => x.state === 'run')) lit[10] = AMB;
      if (e.apu && e.apu !== 'off') lit[11] = e.apu === 'on' ? WHT : AMB;
      if (num(e.fuel) < 3000) lit[18] = AMB; if (num(e.fuel) < 6000) lit[19] = AMB;
      if (es.some((x) => x.state === 'run') && num(e.oil) < 20) lit[21] = AMB;
      const gp = num(d.gear); if (gp > 0.01 && gp < 0.99) lit[24] = RED;
      if (num(d.bayPos) > 0.05) lit[25] = WHT; if (d.parking) lit[26] = WHT; if (num(d.sb) > 0.1) lit[27] = WHT;
      if (/AOA|STALL/.test(warn)) lit[28] = flash ? RED : '#000';
      if (/PULL UP/.test(warn)) lit[29] = flash ? RED : '#000';
      for (const k of Object.keys(lit)) if (lit[k] === '#000') delete lit[k];
      const k = night ? 0.7 : 1;
      this.ann.set(lit, k); this.fireLamps.set(fl, k);
      this.apLamps.set({ ...(ap.on ? { 0: GRN } : {}), ...(ap.at ? { 1: GRN } : {}) }, k);
      const sl = {};
      if (!es.some((x) => x.state === 'run' && x.n2 > 60)) { sl[0] = AMB; sl[1] = AMB; sl[2] = AMB; }
      if (num(e.fuel) < 3000) sl[4] = AMB;
      for (const st of this.statusLamps) st.set(sl, k);
      for (const L of [this.ann, this.fireLamps, this.apLamps, ...this.statusLamps]) L.mat.emissiveIntensity = night ? 0.8 : 1.4;
    }
  }
}
const num = (v, def = 0) => (typeof v === 'number' && isFinite(v) ? v : def);
