// F-22A cockpit interior. The Sketchfab model's cockpit is an empty shell (no tub, no panel), so the whole office is
// built here in the body frame around the pilot's eye, fitted inside the measured fuselage (inner half-width ~0.24 m at
// eye level by the panel, ~0.47 m 0.45 m below it; see _shots/pitview.html):
//   glareshield + wide-angle HUD (housing, combiner, frame), integrated control panel (ICP keypad) between the two
//   up-front displays (UFD), primary MFD (8") between two secondary MFDs (6.25"), a third SMFD low centre, the
//   standby display (ISFD), knee panels (gear handle, hook, park brake / master arm, bays, jettison), side consoles
//   with lit legend panels, switches and knobs (lights, engines + JFS, fuel, comm / ECS, oxygen, canopy), HOTAS
//   throttles and side stick, ACES II seat, floor, rudder pedals, canopy rails.
// Displays are live canvases drawn by sim/f22/mfd.js (MfdRenderer); OSB clicks cycle pages. Many controls are
// clickable (pointer()): they call back into the sim (ctl.gear(), ctl.hook(), ...).
import * as THREE from 'three';
import { panelTextures, panelMaterial, panelMesh, mats as baseMats, toggleSwitch, knob, pushButton, rbox, guard, roundRectShape, wallTextures, crinkleNormal, FONT } from './cockpitParts.js';
import { microSurface } from '../aircraft/pitLook.js';
import { pitPx, fitDisplay, coarse } from '../world/gfx.js';
import { acesSeat, sideStick, throttleGrip, pedal, canopyFrame, hudBracket } from './f22parts.js';

const DEG = Math.PI / 180;
// the F-22 office is near-black (photos: NMUSAF F-22A cockpit): darker copies of the shared hardware materials
let LM = null;
function mats() {
  if (LM) return LM;
  const B = baseMats();
  LM = { ...B, dark: B.dark.clone(), black: B.black.clone(), grip: B.grip.clone(), rubber: B.rubber.clone() };
  LM.dark.color.setHex(0x111315); LM.dark.roughness = 0.8;
  LM.black.color.setHex(0x0d0e10);
  LM.grip.color.setHex(0x0e0f11); LM.grip.roughness = 0.85;
  LM.rubber.color.setHex(0x0b0b0c);
  for (const k of ['dark', 'black', 'grip', 'rubber']) LM[k].envMapIntensity = 0.35;
  // handling marks / smudges: roughness breakup on the bare hardware (no bump: smooth paint would read as sand)
  microSurface(LM.dark, 0.35, 0); microSurface(LM.black, 0.3, 0); microSurface(LM.grip, 0.3, 0.6);
  return LM;
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// displays: [name, x, y (panel plane), active w, h, canvas px w, h, bezel w, h, osb per side]
const DISPLAYS = [
  ['pmfd', 0, 0.0, 0.203, 0.203, 2048, 2048, 0.262, 0.262, 5],
  ['smfdL', -0.238, 0.0, 0.159, 0.159, 1536, 1536, 0.205, 0.205, 4],
  ['smfdR', 0.238, 0.0, 0.159, 0.159, 1536, 1536, 0.205, 0.205, 4],
  ['smfdC', 0, -0.225, 0.159, 0.159, 1536, 1536, 0.205, 0.198, 4],
  ['isfd', -0.205, -0.185, 0.068, 0.068, 768, 768, 0.088, 0.088, 0],
  ['ufdL', -0.165, 0.178, 0.102, 0.051, 1536, 768, 0.126, 0.074, 0],
  ['ufdR', 0.165, 0.178, 0.102, 0.051, 1536, 768, 0.126, 0.074, 0],
];

export class Cockpit {
  constructor({ fm, body, eye, world }) {
    Object.assign(this, { fm, body, eye, world });
    this.group = new THREE.Group();
    this.group.name = 'cockpit';
    this.screens = {};
    this.clickables = [];
    this.switches = [];
    this.litMats = [];
    this.buttons = [];
    this.t = 0;
    this.k = 0;
    this.ctl = {}; // callbacks set by main: gear, hook, canopy, parking, bay, lights, landLight, engine, jfs, masterArm, panelLights
    this.state = { masterArm: false, panelLights: 0.6, pages: {} };
  }

  build() {
    const g = this.group;
    g.position.copy(this.eye);
    this.body.add(g);
    this._panel();
    this._glareshield();
    this._consoles();
    this._seatAndFloor();
    this._stickThrottle();
    // only the big shapes cast sun shadows (switches / knobs / buttons would just add shadow-pass draw calls)
    const bb = new THREE.Box3(), sz = new THREE.Vector3();
    g.updateMatrixWorld(true);
    g.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = bb.setFromObject(o).getSize(sz).length() > 0.08; } });
    this._bindSceneEnv(this.screens.pmfd.mesh); // the PMFD is never batched / hidden while in the cockpit
    // night: canopy-rail floodlights (warm, dim) that light the consoles and panel like a real cockpit at night
    // (rails only: the old centre lamp above the eye put hot spots on the display glass and lit everything evenly ->
    // flat grey-green night; the main panel is read by its own backlighting + the displays, as in the real jet)
    this.floodLevel ??= 0.34;
    this.floods = [[-0.3, -0.14, -0.3], [0.3, -0.14, -0.3]].map((p) => {
      const l = new THREE.PointLight(0xdcebd6, 0, 0.9, 2);
      l.position.set(...p);
      g.add(l);
      return l;
    });
    // day: skylight through the bubble canopy (soft fill from above, short range so the world is untouched)
    // (high above the eye so it falls off evenly; the low old position washed the black glareshield out to grey)
    this.skyLevel ??= 2.6;
    this.sky = new THREE.PointLight(0xe8f0ff, 0, 3.0, 1.2);
    this.sky.position.set(0, 0.8, -0.25);
    g.add(this.sky);
    // live displays
    (this.loadPages ? this.loadPages() : import('./mfd.js').then(({ MfdRenderer, PAGES }) => [new MfdRenderer(this.world), PAGES])).then(([mfd, PAGES]) => {
      this.mfd = mfd;
      this.PAGES = PAGES;
      for (const n of Object.keys(this.screens)) this.state.pages[n] = PAGES[n]?.[0] ?? null;
      this.redrawAll = true;
    }).catch((e) => console.warn('MFD pages unavailable:', e));
  }

  // per-material env strength: three.js ignores material.envMapIntensity whenever the env comes from scene.environment
  // (it uses scene.environmentIntensity for all), which washed the black office out to mid grey. Bind the scene env
  // to every cockpit material explicitly so the authored (low, satin-black) values apply, scaled by the scene's.
  // anchor: a mesh that is always drawn while in the cockpit (its onBeforeRender does the (cheap, cached) check).
  _bindSceneEnv(anchor) {
    this._envMats = [];
    const envSeen = new Set();
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      for (const mt of [].concat(o.material)) {
        if (!mt || envSeen.has(mt) || mt.envMapIntensity === undefined || mt.envMap) continue;
        envSeen.add(mt);
        this._envMats.push([mt, mt.envMapIntensity]);
      }
    });
    this.envScale ??= 1; const prev = anchor.onBeforeRender;
    anchor.onBeforeRender = (r, scene, ...a) => {
      prev.call(anchor, r, scene, ...a); // (a display notes there that it was seen)
      const env = scene.environment, k = scene.environmentIntensity * this.envScale;
      if (env === this._envTex && k === this._envK) return;
      const swap = env !== this._envTex;
      this._envTex = env; this._envK = k;
      for (const [mt, base] of this._envMats) {
        mt.envMap = env; mt.envMapIntensity = base * k;
        if (swap) mt.needsUpdate = true;
      }
    };
  }

  // ---------------- main instrument panel ----------------
  _panel() {
    const m = mats();
    const P = new THREE.Group();
    // panel plane: centre 0.4 m below / 0.71 m ahead of the eye, leaning back 22 deg (face points up at the pilot)
    P.position.set(0, -0.455, -0.74);
    P.rotation.x = -0.33;
    this.group.add(P);
    this.panelGroup = P;
    const W = 0.72, H = 0.6, cy = -0.035; // panel face outline (panel coords), centre offset
    const holes = DISPLAYS.map(([, x, y, , , , , bw, bh]) => ({ x, y: y - cy, w: bw - 0.004, h: bh - 0.004, r: 0.006 }));
    holes.push({ x: 0.006, y: 0.178 - cy, w: 0.172, h: 0.084, r: 0.004 }); // ICP opening (keys + LED column)
    const legends = [{ t: 'ISFD', x: -0.205, y: -0.24, s: 0.0036 }, { t: 'F-22A', x: 0.205, y: -0.24, s: 0.0036 }].map((l) => ({ ...l, y: l.y - cy }));
    const marks = [];
    // contact shadow around every raised bezel (the bezels stand 16 mm proud of the panel)
    const ao = DISPLAYS.map(([, x, y, , , , , bw, bh]) => ({ x, y: y - cy - 0.004, w: bw + 0.004, h: bh + 0.004, r: 0.012, k: 0.85 }));
    ao.push({ x: 0.006, y: 0.178 - cy, w: 0.182, h: 0.094, r: 0.01, k: 0.8 });
    const tex = panelTextures({ w: W + 0.006, h: H + 0.006, color: '#121416', legends, marks, ao, screws: true, px: 1700, shade: { top: 0.3, left: 0.08, right: 0.08, amount: 0.6 } });
    const face = panelMesh(W, H, 0.035, panelMaterial(tex, { env: 0.3 }), { r: 0.025, bevel: 0.003, holes, sideMat: m.dark });
    face.position.y = cy;
    P.add(face);
    // display bezels, screens, cover glass, OSBs
    // cover glass: black + additive, so it adds only the sky / sun reflection over the live screen (never greys it)
    const glass = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.07, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    glass.envMapIntensity = 0.25;
    glass.userData.noWorld = true;
    this._dispGlass = glass;
    for (const [name, x, y, aw, ah, pw0, ph0, bw, bh, nOsb] of DISPLAYS) {
      const pw = pitPx(pw0), ph = pitPx(ph0);
      const bz = new THREE.Group();
      bz.position.set(x, y, 0.004);
      P.add(bz);
      // bezel textures are shared per size (no legends: the OSB labels are on the screens)
      const key = bw.toFixed(3) + 'x' + bh.toFixed(3);
      const bmat = (this._bezelMats ||= {})[key] ||= panelMaterial(panelTextures({ w: bw, h: bh, color: '#121315', screws: false, border: true, px: 1500, wear: 0.2 }), { roughness: 0.7 });
      const bezel = panelMesh(bw, bh, 0.016, bmat, { r: 0.008, bevel: 0.002, holes: [{ x: 0, y: 0, w: aw + 0.004, h: ah + 0.004, r: 0.002 }], sideMat: m.black });
      bz.add(bezel);
      // screen (recessed) + black surround behind
      const back = new THREE.Mesh(new THREE.PlaneGeometry(aw + 0.006, ah + 0.006), m.black);
      back.position.z = -0.013;
      const cv = document.createElement('canvas'); cv.width = pw; cv.height = ph;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, pw, ph);
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; tx.generateMipmaps = true; tx.minFilter = THREE.LinearMipmapLinearFilter;
      const smat = new THREE.MeshBasicMaterial({ map: tx, toneMapped: false, color: new THREE.Color(0.9, 0.9, 0.9) });
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(aw, ah), smat);
      scr.position.z = -0.012;
      const cover = new THREE.Mesh(new THREE.PlaneGeometry(aw + 0.004, ah + 0.004), glass);
      cover.position.z = -0.009;
      cover.renderOrder = 3;
      bz.add(back, scr, cover);
      this.screens[name] = { cv, ctx, tex: tx, w: pw, h: ph, mesh: scr, aw, ah };
      this.clickables.push({ obj: scr, label: name.startsWith('ufd') || name === 'isfd' ? '' : 'MFD — OSB: sayfa değiştir', screen: name });
      // OSB buttons around the MFDs (F-22 style: rows of small square keys on the bezel)
      if (nOsb) {
        for (let i = 0; i < nOsb; i++) {
          const f = (i + 0.5) / nOsb - 0.5;
          for (const [px, py] of [[f * aw, bh / 2 - 0.011], [f * aw, -bh / 2 + 0.011], [-bw / 2 + 0.011, f * ah], [bw / 2 - 0.011, f * ah]]) {
            if (name === 'smfdC' && py > 0) continue;
            const b = rbox(0.0125, 0.0095, 0.0045, 0.0012, m.key);
            b.position.set(px, py, 0.0035);
            bz.add(b);
            const gap = rbox(0.0145, 0.0115, 0.002, 0.001, m.black); // key well
            gap.position.set(px, py, 0.001);
            bz.add(gap);
          }
        }
      }
    }
    // MASTER WARNING (red) / MASTER CAUTION (amber) lights on the top corners: flash with the ICAWS, click = acknowledge
    this.masters = [['MASTER\nWARN', -0.29, '#ff3a2e', 'warn'], ['MASTER\nCAUTION', 0.29, '#ffb21e', 'caut']].map(([t, x, col, kind]) => {
      const b = pushButton(t, 0.042, 0.03, { color: '#3a3a3a', lit: col, font: 0.3 });
      b.group.position.set(x, 0.135, 0);
      P.add(b.group);
      this.clickables.push({ obj: b.mesh, label: kind === 'warn' ? 'MASTER WARNING (tıkla: sustur)' : 'MASTER CAUTION (tıkla: sustur)', act: () => { this.ack = new Set(this.lastWarn || []); } });
      return { b, kind };
    });
    // ICP keypad (backlit keys)
    const icp = new THREE.Group();
    icp.position.set(0, 0.178, -0.002);
    P.add(icp);
    const icpBack = rbox(0.174, 0.086, 0.01, 0.003, m.black); icpBack.position.set(0.006, 0, -0.006); icp.add(icpBack);
    const keys = [['COM1', 'COM2', 'NAV', 'STPT', 'IFF'], ['1', '2', '3', 'ALT', 'A/P'], ['4', '5', '6', 'HDG', 'MRK'], ['7', '8', '9', '0', 'ENT']];
    keys.forEach((row, j) => row.forEach((k, i) => {
      const b = pushButton(k, 0.024, 0.016, { font: k.length > 2 ? 0.36 : 0.55, cap: '#dadcd6', color: '#121212', lit: '#7dff9a' });
      b.group.position.set(-0.062 + i * 0.029, 0.03 - j * 0.0205, -0.001);
      icp.add(b.group);
      this.litMats.push(b.mat);
      this.buttons.push(b);
      this.clickables.push({ obj: b.mesh, label: 'ICP ' + k, btn: b });
    }));
    // status LED column right of the keypad (green bars: CNI / NAV / IFF / DL) and the two red stand-by digit windows
    this.icpLeds = [];
    for (let j = 0; j < 4; j++) {
      const lm = new THREE.MeshStandardMaterial({ color: 0x0a1a0c, emissive: 0x3dff5a, emissiveIntensity: 0, roughness: 0.3 });
      const led = rbox(0.016, 0.006, 0.003, 0.001, lm); led.position.set(0.082, 0.03 - j * 0.0205, 0.0005); icp.add(led);
      this.icpLeds.push(lm);
    }
    const ledTex = (txt) => { const c = document.createElement('canvas'); c.width = 192; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#140404'; x.fillRect(0, 0, 192, 64); x.font = `700 44px ${FONT}`; x.fillStyle = '#ff3a2a'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 96, 34); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
    this.icpRed = [];
    [[-0.108, '29.92'], [0.118, 'STBY']].forEach(([x, txt]) => {
      const t = ledTex(txt);
      const rm = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color(0xff3a2a), emissiveIntensity: 0, roughness: 0.35 });
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.01), rm); win.position.set(x, 0.04, 0.0); icp.add(win);
      const fr = rbox(0.034, 0.014, 0.004, 0.001, m.black); fr.position.set(x, 0.04, -0.002); icp.add(fr);
      this.icpRed.push(rm);
    });
    // ---- side (cheek) panels between the main panel and the walls, angled at the pilot ----
    const cheek = (sx, legends, marks, ao = []) => {
      const t = panelTextures({ w: 0.15, h: 0.4, color: '#141618', legends, marks, ao, screws: true, px: 2400, shade: { top: 0.35, amount: 0.55 } });
      const c = panelMesh(0.15, 0.4, 0.02, panelMaterial(t, { env: 0.3 }), { r: 0.01, bevel: 0.002, sideMat: m.dark });
      const cg = new THREE.Group(); cg.position.set(sx * 0.37, -0.075, -0.01); cg.rotation.y = -sx * 0.6; cg.add(c); P.add(cg);
      return cg;
    };
    // left: landing gear handle (wheel knob, red transit light), arresting hook T-handle
    const LC = cheek(-1, [
      { t: 'LANDING GEAR', x: 0, y: 0.17, s: 0.0048 }, { t: 'UP', x: -0.045, y: 0.115, s: 0.0036 }, { t: 'DN', x: -0.045, y: 0.005, s: 0.0036 },
      { t: 'HOOK', x: 0, y: -0.085, s: 0.0046 }, { t: 'UP', x: -0.045, y: -0.11, s: 0.0034 }, { t: 'DN', x: -0.045, y: -0.16, s: 0.0034 },
    ], [{ type: 'stripes', x: 0, y: -0.185, w: 0.09, h: 0.007 }, { type: 'box', x: 0, y: 0.06, w: 0.02, h: 0.13 }],
    [{ x: 0, y: 0.06, w: 0.014, h: 0.12, r: 0.006, k: 0.9 }, { x: 0, y: -0.12, d: 0.012, r: 0.008, k: 0.9 }]);
    const gearG = new THREE.Group(); gearG.position.set(0, 0.06, 0); LC.add(gearG);
    const slot = rbox(0.012, 0.12, 0.006, 0.003, m.black); slot.position.z = -0.001; gearG.add(slot);
    const gl = new THREE.Group(); gearG.add(gl);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 10), m.chrome); rod.rotation.x = Math.PI / 2; rod.position.z = 0.025; gl.add(rod);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.006, 12, 28), m.white); wheel.position.z = 0.052; gl.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.009, 20), new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff2010, emissiveIntensity: 0, roughness: 0.3 }));
    hub.rotation.x = Math.PI / 2; hub.position.z = 0.052; gl.add(hub);
    this.gearLever = gl; this.gearLight = hub.material;
    // gear position lights (nose, left, right): green = down & locked, red = in transit
    this.gearLamps = [[0.045, 0.1], [0.035, 0.065], [0.055, 0.065]].map(([x, y]) => {
      const lm = new THREE.MeshStandardMaterial({ color: 0x0a1a0c, emissive: 0x30ff50, emissiveIntensity: 0, roughness: 0.25 });
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.006, 16), lm);
      lamp.rotation.x = Math.PI / 2; lamp.position.set(x, y, 0.003); LC.add(lamp);
      return lm;
    });
    this.clickables.push({ obj: wheel, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() }, { obj: hub, label: 'İniş takımı kolu (G)', act: () => this.ctl.gear?.() });
    const hookG = new THREE.Group(); hookG.position.set(0, -0.12, 0); LC.add(hookG);
    const hshaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.03, 8), m.chrome); hshaft.rotation.x = Math.PI / 2; hshaft.position.z = 0.015; hookG.add(hshaft);
    const hbar = rbox(0.04, 0.01, 0.01, 0.003, m.yellow); hbar.position.z = 0.032; hookG.add(hbar);
    this.hookHandle = hookG;
    this.clickables.push({ obj: hbar, label: 'Kanca kolu (K)', act: () => this.ctl.hook?.() });
    // right: master arm, weapon bays, guarded emergency jettison, parking brake handle
    const RC = cheek(1, [
      { t: 'MASTER ARM', x: -0.035, y: 0.17, s: 0.0040 }, { t: 'ARM', x: -0.035, y: 0.145, s: 0.0032 }, { t: 'SAFE', x: -0.035, y: 0.07, s: 0.0032 },
      { t: 'BAYS', x: 0.04, y: 0.17, s: 0.0040 }, { t: 'OPEN', x: 0.04, y: 0.145, s: 0.0032 }, { t: 'AUTO', x: 0.04, y: 0.07, s: 0.0032 },
      { t: 'EMER JETT', x: 0, y: 0.035, s: 0.0040 }, { t: 'PARK BRAKE', x: 0, y: -0.1, s: 0.0042 },
    ], [{ type: 'box', x: -0.035, y: 0.107, w: 0.055, h: 0.1 }, { type: 'box', x: 0.04, y: 0.107, w: 0.055, h: 0.1 }],
    [{ x: -0.035, y: 0.107, d: 0.012, r: 0.006 }, { x: 0.04, y: 0.107, d: 0.012, r: 0.006 }, { x: 0, y: 0, w: 0.03, h: 0.026, r: 0.006 }, { x: 0, y: -0.14, d: 0.01, r: 0.006 }]);
    const ma = toggleSwitch([-0.5, 0.5], 0); ma.group.position.set(-0.035, 0.107, 0); RC.add(ma.group); this.switches.push(ma); this.masterArm = ma;
    this.clickables.push({ obj: ma.group, label: 'MASTER ARM', act: () => { this.state.masterArm = !this.state.masterArm; ma.set(this.state.masterArm ? 1 : 0); this.ctl.masterArm?.(this.state.masterArm); } });
    const bays = toggleSwitch([-0.5, 0.5], 0); bays.group.position.set(0.04, 0.107, 0); RC.add(bays.group); this.switches.push(bays); this.baySwitch = bays;
    this.clickables.push({ obj: bays.group, label: 'Silah yuvaları (M)', act: () => this.ctl.bay?.() });
    const jet = pushButton('EMER\nJETT', 0.024, 0.02, { color: '#ffd23a', font: 0.32 }); jet.group.position.set(0, 0.0, 0); RC.add(jet.group); this.litMats.push(jet.mat);
    const gd = guard(); gd.position.set(0, 0.0, 0); gd.scale.set(1.7, 1.1, 1); RC.add(gd);
    const pb = new THREE.Group(); pb.position.set(0, -0.14, 0); RC.add(pb);
    const pbs = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.022, 8), m.chrome); pbs.rotation.x = Math.PI / 2; pbs.position.z = 0.011; pb.add(pbs);
    const pbh = rbox(0.034, 0.012, 0.01, 0.003, m.black); pbh.position.z = 0.024; pb.add(pbh);
    this.parkHandle = pb;
    this.clickables.push({ obj: pbh, label: 'Park freni (V)', act: () => this.ctl.parking?.() });
    // canopy jettison: yellow T-handle with black stripes in a recessed well (right side, knee level)
    const cj = new THREE.Group(); cj.position.set(0.045, -0.165, 0); RC.add(cj);
    const well = rbox(0.045, 0.03, 0.012, 0.003, m.black); well.position.z = -0.004; cj.add(well);
    const cjs = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 10), m.chrome); cjs.rotation.x = Math.PI / 2; cjs.position.z = 0.015; cj.add(cjs);
    const cjh = rbox(0.04, 0.012, 0.012, 0.004, m.yellow); cjh.position.z = 0.03; cj.add(cjh);
    for (const x of [-0.012, 0, 0.012]) { const st = rbox(0.004, 0.0125, 0.0125, 0.001, m.black); st.position.set(x, 0, 0.03); cj.add(st); }
    this.clickables.push({ obj: cjh, label: 'CANOPY JETTISON (kanopi O)', act: () => this.ctl.canopy?.() });
  }

  // ---------------- glareshield + HUD ----------------
  _glareshield() {
    const m = mats();
    const g = this.group;
    // hood: top-view outline extruded 2 cm, then the crown is arched and the front droops toward the windscreen
    const s = new THREE.Shape();
    s.moveTo(-0.40, 0); s.lineTo(0.40, 0); s.bezierCurveTo(0.37, -0.15, 0.26, -0.42, 0.13, -0.56); s.lineTo(-0.13, -0.56); s.bezierCurveTo(-0.26, -0.42, -0.37, -0.15, -0.40, 0);
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 4, curveSegments: 16 });
    geo.rotateX(Math.PI / 2); // shape y -> -z (forward), extrusion -> -y
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      p.setY(i, p.getY(i) - 0.32 * x * x - 0.09 * Math.max(0, -z - 0.05) ** 1.4); // crown + droop forward
    }
    geo.computeVertexNormals();
    const shroudMat = new THREE.MeshStandardMaterial({ color: 0x0a0b0c, roughness: 0.94, metalness: 0, normalMap: crinkleNormal(40) });
    shroudMat.normalScale.setScalar(0.6);
    shroudMat.envMapIntensity = 0.35;
    microSurface(shroudMat, 0.25, 0);
    const hood = new THREE.Mesh(geo, shroudMat);
    hood.position.set(0, -0.142, -0.645);
    g.add(hood);
    // padded lip along the rear edge
    const lipCurve = new THREE.CatmullRomCurve3([-0.39, -0.3, -0.15, 0, 0.15, 0.3, 0.39].map((x) => new THREE.Vector3(x, -0.151 - 0.32 * x * x, -0.642)));
    const lip = new THREE.Mesh(new THREE.TubeGeometry(lipCurve, 40, 0.008, 10), m.rubber);
    g.add(lip);
    // HUD housing on top of the glareshield + combiner glass on a frame
    const hud = new THREE.Group();
    hud.position.set(0, -0.14, -0.68);
    g.add(hud);
    const hs = new THREE.Shape(); hs.moveTo(-0.15, 0.07); hs.lineTo(0.15, 0.07); hs.lineTo(0.12, -0.09); hs.lineTo(-0.12, -0.09); hs.closePath();
    const hgeo = new THREE.ExtrudeGeometry(hs, { depth: 0.035, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3 });
    hgeo.rotateX(Math.PI / 2);
    const hudMat = new THREE.MeshStandardMaterial({ color: 0x0a0b0c, roughness: 0.85, metalness: 0.05, normalMap: crinkleNormal(12) });
    hudMat.envMapIntensity = 0.35;
    microSurface(hudMat, 0.3, 0);
    const body = new THREE.Mesh(hgeo, hudMat); body.position.set(0, 0.03, -0.01); hud.add(body);
    // HUD details: ambient light sensor, camera lens, brightness knob
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.01, 20), new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.05, metalness: 0.6 }));
    lens.position.set(0.09, 0.045, 0.05); hud.add(lens);
    const sens = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x20262c, roughness: 0.1, metalness: 0.2 }));
    sens.position.set(-0.09, 0.041, 0.05); hud.add(sens);
    const ap = rbox(0.2, 0.003, 0.1, 0.002, new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.15, metalness: 0.4 })); ap.position.set(0, 0.04, 0.0); hud.add(ap);
    // combiner: a faint green-grey filter (multiply) so it never glows under the cockpit lights at night
    const comb = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.96, 0.92), transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide });
    // combiner: one large glass in a frame (thin sides, heavier base, light top edge)
    const cg = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.22), comb);
    cg.position.set(0, 0.155, 0.06); cg.rotation.x = 0.16; cg.renderOrder = 7; hud.add(cg);
    const frame = new THREE.Shape(roundRectShape(0.326, 0.236, 0.012).getPoints(24));
    frame.holes.push(new THREE.Path(roundRectShape(0.31, 0.22, 0.008).getPoints(24).reverse()));
    const fgeo = new THREE.ExtrudeGeometry(frame, { depth: 0.008, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2 });
    const fr = new THREE.Mesh(fgeo, m.black); fr.position.set(0, 0.155, 0.056); fr.rotation.x = 0.16; hud.add(fr);
    hud.add(hudBracket(0.326, 0.236, 0.16));
    this.hudGlass = cg;
  }

  // ---------------- side consoles, sills, canopy rails ----------------
  _consoles() {
    const m = mats(), g = this.group;
    const sideTex = panelTextures({ w: 0.3, h: 0.9, color: '#15171a', screws: false, border: false, wear: 0.03, px: 600 });
    const sideMat = panelMaterial(sideTex, { roughness: 0.85 });
    for (const sx of [-1, 1]) {
      // console body: sloped top deck (inboard edge lower) from the panel back past the seat
      const deck = new THREE.Group();
      deck.position.set(sx * 0.315, -0.535, -0.17);
      deck.rotation.z = -sx * 0.1;
      g.add(deck);
      const box = rbox(0.17, 0.12, 0.98, 0.01, sideMat); box.position.y = -0.06; deck.add(box);
      // canopy sill / rail with a grab handle
      const rail = rbox(0.045, 0.035, 1.2, 0.01, m.dark); rail.position.set(sx * 0.41, -0.41, 0.0); g.add(rail);
      const railTop = rbox(0.012, 0.008, 1.16, 0.003, m.black); railTop.position.set(sx * 0.392, -0.391, 0.0); g.add(railTop);
      const rvTex = (this._rivetTex ||= (() => { const c = document.createElement('canvas'); c.width = 2048; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#2a2c2f'; x.fillRect(0, 0, 2048, 64); for (let i = 20; i < 2048; i += 44) { const gr = x.createRadialGradient(i - 3, 29, 2, i, 32, 11); gr.addColorStop(0, '#9a9ea3'); gr.addColorStop(0.7, '#4a4d51'); gr.addColorStop(1, '#2a2c2f'); x.fillStyle = gr; x.beginPath(); x.arc(i, 32, 11, 0, Math.PI * 2); x.fill(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })());
      const rv = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.022), new THREE.MeshStandardMaterial({ map: rvTex, color: 0x6a6d70, roughness: 0.7, metalness: 0.3 }));
      rv.rotation.set(-Math.PI / 2, 0, Math.PI / 2); rv.position.set(sx * 0.41, -0.392, 0.0); g.add(rv);
      const bead = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.16, 8), m.rubber); bead.rotation.x = Math.PI / 2; bead.position.set(sx * 0.432, -0.395, 0); g.add(bead);
      // side walls below the sills, down to the floor: ribbed skin facing inboard
      const wt = (this._wallTex ||= wallTextures(1.5, 0.45, { px: 700, color: '#141618' }));
      const wm = new THREE.MeshStandardMaterial({ map: wt.map, normalMap: wt.normalMap, roughnessMap: wt.roughnessMap, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide });
      wm.envMapIntensity = 0.55;
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.45), wm);
      wall.position.set(sx * 0.425, -0.62, -0.05); wall.rotation.y = -sx * Math.PI / 2;
      if (sx > 0) wall.scale.x = -1;
      g.add(wall);
      // forward corner: an angled plate following the fuselage taper from the wall to the glareshield / panel side
      const ax = sx * 0.425, az = -0.55, bx = sx * 0.23, bz = -1.25;
      const fwW = Math.hypot(bx - ax, bz - az) + 0.02;
      const fwTex = (this._fwTex ||= {})[sx] ||= panelTextures({ w: fwW, h: 0.62, color: '#141619', screws: true, px: 1100, wear: 0.25,
        legends: [{ t: 'DANGER', x: sx * 0.2, y: 0.22, s: 0.012, c: '#e24b3a' }, { t: 'EJECTION SEAT', x: sx * 0.2, y: 0.205, s: 0.007 }, { t: sx < 0 ? 'OBOGS  CHECK' : 'FLCS  BIT', x: -sx * 0.12, y: -0.14, s: 0.007 }, { t: 'NO STEP', x: 0, y: -0.26, s: 0.01, c: '#d9b21e' }],
        marks: [{ type: 'box', x: sx * 0.2, y: 0.21, w: 0.13, h: 0.05 }, { type: 'line', x0: -fwW / 2 + 0.02, y0: 0.0, x1: fwW / 2 - 0.02, y1: 0.0 }], shade: { bottom: 0.3, amount: 0.5 } });
      const fwMat = panelMaterial(fwTex, { roughness: 0.85, env: 0.4 });
      const fw = new THREE.Mesh(new THREE.PlaneGeometry(fwW, 0.62), fwMat);
      fw.position.set((ax + bx) / 2, -0.71, (az + bz) / 2);
      fw.rotation.y = Math.atan2(bx - ax, bz - az) + Math.PI / 2 * (sx > 0 ? 1 : -1) + (sx > 0 ? Math.PI : 0);
      g.add(fw);
      // avionics box + relay panel bolted to the plate (the knee well is full of equipment on the real jet)
      const boxG = new THREE.Group(); boxG.position.copy(fw.position); boxG.rotation.copy(fw.rotation); g.add(boxG);
      const eqA = rbox(0.14, 0.09, 0.05, 0.006, m.panel); eqA.position.set(-sx * 0.14, -0.05, 0.03); boxG.add(eqA);
      const eqB = rbox(0.08, 0.05, 0.03, 0.004, m.black); eqB.position.set(sx * 0.02, -0.12, 0.02); boxG.add(eqB);
      for (let i = 0; i < 4; i++) { const fin = rbox(0.12, 0.002, 0.012, 0.0005, m.metal); fin.position.set(-sx * 0.14, -0.08 + i * 0.012, 0.06); boxG.add(fin); }
      if (sx > 0) { // forward bulkhead behind the instrument panel (closes the knee well toward the nose)
        const bh = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.55), wm);
        bh.position.set(0, -0.74, -1.05);
        g.add(bh);
      }
      // vertical equipment panels on the walls above the consoles
      const vp = (z, y, w, h, legends, build) => {
        const t = panelTextures({ w, h, color: '#141618', legends, screws: true, px: 2400, shade: { bottom: 0.25, amount: 0.35 } });
        const pm = panelMesh(w, h, 0.012, panelMaterial(t, { env: 0.3 }), { r: 0.004, bevel: 0.002, sideMat: m.dark });
        const pg = new THREE.Group(); pg.position.set(sx * 0.412, y, z); pg.rotation.y = -sx * Math.PI / 2; pg.add(pm); g.add(pg);
        build?.(pg);
        return pg;
      };
      if (sx < 0) {
        // map / checklist pocket on the left wall
        const pocket = rbox(0.03, 0.12, 0.26, 0.01, new THREE.MeshStandardMaterial({ color: 0x2a2c24, roughness: 0.95 }));
        pocket.position.set(-0.405, -0.47, 0.32); g.add(pocket);
        const cards = rbox(0.008, 0.05, 0.22, 0.002, new THREE.MeshStandardMaterial({ color: 0x8e8b80, roughness: 0.9 })); // dog-eared checklist cards (not a white bar) cards.position.set(-0.398, -0.4, 0.32); g.add(cards);
        vp(-0.33, -0.47, 0.2, 0.1, [{ t: 'ANTI-ICE', x: -0.06, y: 0.035 }, { t: 'PITOT HT', x: 0.02, y: 0.035 }, { t: 'WSHLD', x: 0.075, y: 0.035 }], (pg) => {
          for (const x of [-0.06, 0.02, 0.075]) { const sw = toggleSwitch([-0.5, 0.5], 1); sw.group.position.set(x, -0.01, 0); pg.add(sw.group); this.switches.push(sw); }
        });
        vp(0.05, -0.47, 0.26, 0.09, [{ t: 'TRIM', x: -0.08, y: 0.03 }, { t: 'ROLL', x: -0.08, y: -0.03, s: 0.0034 }, { t: 'YAW', x: 0, y: -0.03, s: 0.0034 }, { t: 'T/O TRIM', x: 0.08, y: 0.03 }], (pg) => {
          for (const x of [-0.08, 0]) { const k = knob(0.007, 0.008); k.group.position.set(x, 0.0, 0); pg.add(k.group); }
          const b = pushButton('T/O', 0.016, 0.012); b.group.position.set(0.08, -0.005, 0); pg.add(b.group); this.litMats.push(b.mat);
        });
      } else {
        vp(-0.3, -0.47, 0.22, 0.1, [{ t: 'AVIONICS', x: 0, y: 0.038, s: 0.005 }, { t: 'ICNIA', x: -0.07, y: 0.012 }, { t: 'IEWS', x: 0, y: 0.012 }, { t: 'RADAR', x: 0.07, y: 0.012 }], (pg) => {
          for (const x of [-0.07, 0, 0.07]) { const b = pushButton('ON', 0.016, 0.012); b.group.position.set(x, -0.022, 0); pg.add(b.group); this.litMats.push(b.mat); }
        });
        vp(0.08, -0.47, 0.2, 0.1, [{ t: 'OXYGEN REG', x: 0, y: 0.042, s: 0.005 }, { t: 'PRESS', x: -0.05, y: 0.018, s: 0.0035 }], (pg) => {
          const gauge = new THREE.Mesh(new THREE.CircleGeometry(0.018, 32), new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.3 }));
          gauge.position.set(-0.05, -0.012, 0.002); pg.add(gauge);
          const needle = rbox(0.0015, 0.014, 0.001, 0.0005, mats().white); needle.position.set(-0.05, -0.008, 0.004); needle.rotation.z = -0.6; pg.add(needle);
          const k = knob(0.01, 0.012); k.group.position.set(0.04, -0.01, 0); pg.add(k.group);
        });
      }
      this.consoleDecks = this.consoleDecks || [];
      this.consoleDecks.push(deck);
    }
    const [L, R] = this.consoleDecks;
    // panels laid on the console decks: [deck, z centre, length, title, builder]
    const lay = (deck, z, len, legends, build) => {
      const pg = new THREE.Group();
      pg.rotation.x = -Math.PI / 2; // face up, panel +y -> -z (forward)
      pg.position.set(0, 0.002, z);
      build?.(pg);
      // baked contact shadow under every switch / knob / button the builder placed
      const ao = pg.children.map((c) => ({ x: c.position.x, y: c.position.y, d: 0.013, r: 0.007, k: 0.85 }));
      const tex = panelTextures({ w: 0.15, h: len, color: '#141618', legends, ao, screws: true, px: 2400 });
      const pm = panelMesh(0.15, len, 0.006, panelMaterial(tex, { env: 0.3 }), { r: 0.004, bevel: 0.0015, sideMat: m.dark });
      pg.add(pm);
      deck.add(pg);
      return pg;
    };
    // --- front panels on both consoles: fuel (left), display brightness / HUD (right) ---
    lay(L, -0.5, 0.15, [
      { t: 'FUEL', x: 0, y: 0.062, s: 0.0055 }, { t: 'BOOST', x: -0.045, y: 0.035 }, { t: 'XFEED', x: 0.0, y: 0.035 }, { t: 'TANK', x: 0.045, y: 0.035 },
      { t: 'NORM', x: 0.045, y: -0.05, s: 0.0034 }, { t: 'EXT', x: 0.07, y: -0.025, s: 0.0034 },
    ], (pg) => {
      for (const x of [-0.045, 0]) { const sw = toggleSwitch([-0.5, 0.5], 1); sw.group.position.set(x, 0.005, 0); pg.add(sw.group); this.switches.push(sw); }
      const k = knob(0.009, 0.011); k.group.position.set(0.045, -0.015, 0); k.set(-0.6); pg.add(k.group);
    });
    lay(R, -0.5, 0.15, [
      { t: 'DISPLAYS', x: 0, y: 0.062, s: 0.0055 }, { t: 'HUD', x: -0.045, y: 0.035 }, { t: 'MFD', x: 0.0, y: 0.035 }, { t: 'NVG', x: 0.045, y: 0.035 },
      { t: 'DAY', x: -0.045, y: -0.045, s: 0.0034 }, { t: 'BRT', x: 0.0, y: -0.045, s: 0.0034 }, { t: 'OFF', x: 0.045, y: -0.045, s: 0.0034 },
    ], (pg) => {
      for (const [x, a] of [[-0.045, 0.8], [0, 1.6], [0.045, -1.2]]) { const k = knob(0.0085, 0.01); k.group.position.set(x, -0.008, 0); k.set(a); pg.add(k.group); }
    });
    // --- LEFT: exterior lights (clickable), JFS / engine start, throttle quadrant slot, fuel, comm ---
    lay(L, -0.33, 0.16, [
      { t: 'EXT LIGHTS', x: 0, y: 0.068, s: 0.0055 }, { t: 'NAV', x: -0.045, y: 0.038 }, { t: 'ANTI-COLL', x: 0.0, y: 0.038 }, { t: 'LDG/TAXI', x: 0.045, y: 0.038 },
      { t: 'CONSOLE', x: -0.04, y: -0.03 }, { t: 'INST', x: 0.04, y: -0.03 },
    ], (pg) => {
      const nav = toggleSwitch([-0.5, 0.5], 1); nav.group.position.set(-0.045, 0.012, 0); pg.add(nav.group); this.switches.push(nav); this.navSw = nav;
      this.clickables.push({ obj: nav.group, label: 'Dış ışıklar (L)', act: () => this.ctl.lights?.() });
      const ac = toggleSwitch([-0.5, 0.5], 1); ac.group.position.set(0, 0.012, 0); pg.add(ac.group); this.switches.push(ac); this.acSw = ac;
      this.clickables.push({ obj: ac.group, label: 'Dış ışıklar (L)', act: () => this.ctl.lights?.() });
      const ldg = toggleSwitch([-0.5, 0.5], 0); ldg.group.position.set(0.045, 0.012, 0); pg.add(ldg.group); this.switches.push(ldg); this.ldgSw = ldg;
      this.clickables.push({ obj: ldg.group, label: 'İniş farı (Shift+L)', act: () => this.ctl.landLight?.() });
      const k1 = knob(0.009, 0.01); k1.group.position.set(-0.04, -0.055, 0); pg.add(k1.group); this.consoleKnob = k1;
      this.clickables.push({ obj: k1.group, label: 'Panel ışıkları (tıkla: parlaklık)', act: () => this._cyclePanelLights() });
      const k2 = knob(0.009, 0.01); k2.group.position.set(0.04, -0.055, 0); pg.add(k2.group); this.instKnob = k2;
      this.clickables.push({ obj: k2.group, label: 'Panel ışıkları (tıkla: parlaklık)', act: () => this._cyclePanelLights() });
    });
    lay(L, -0.15, 0.17, [
      { t: 'ENGINE / JFS', x: 0, y: 0.072, s: 0.0055 }, { t: 'L ENG', x: -0.045, y: 0.042 }, { t: 'R ENG', x: 0.0, y: 0.042 }, { t: 'JFS', x: 0.045, y: 0.042 },
      { t: 'OFF', x: -0.045, y: -0.02, s: 0.0034 }, { t: 'OFF', x: 0.0, y: -0.02, s: 0.0034 }, { t: 'START', x: 0.045, y: -0.02, s: 0.0034 },
      { t: 'POWER', x: 0, y: -0.045, s: 0.005 }, { t: 'BATT', x: -0.035, y: -0.062 }, { t: 'FUEL BOOST', x: 0.035, y: -0.062 },
    ], (pg) => {
      const mk = (x, init) => { const sw = toggleSwitch([-0.5, 0.5], init); sw.group.position.set(x, 0.013, 0); pg.add(sw.group); this.switches.push(sw); return sw; };
      this.engSw = [mk(-0.045, 1), mk(0, 1)];
      this.jfsSw = mk(0.045, 0);
      this.engSw.forEach((sw, i) => this.clickables.push({ obj: sw.group, label: `${i ? 'R' : 'L'} ENG: marş / kapat (otomatik: Ctrl+E)`, act: () => this.ctl.engineSw?.(i) }));
      this.clickables.push({ obj: this.jfsSw.group, label: 'JFS (jet fuel starter): çalıştır / kapat', act: () => this.ctl.apu?.() });
      const gd = guard(); gd.position.set(0.045, 0.013, 0); pg.add(gd);
      const b1 = pushButton('ON', 0.014, 0.01); b1.group.position.set(-0.035, -0.08, 0); pg.add(b1.group);
      this.battBtn = b1;
      this.clickables.push({ obj: b1.group, label: 'BATT (akü): aç / kapa', act: () => this.ctl.battery?.() });
      const b2 = pushButton('ON', 0.014, 0.01); b2.group.position.set(0.035, -0.08, 0); pg.add(b2.group); this.litMats.push(b2.mat);
    });
    // throttle quadrant: slotted deck section
    lay(L, 0.04, 0.2, [{ t: 'IDLE', x: 0.06, y: 0.08, s: 0.0036 }, { t: 'MIL', x: 0.06, y: -0.02, s: 0.0036 }, { t: 'AB', x: 0.06, y: -0.07, s: 0.0036, c: '#ffcf4a' }], (pg) => {
      for (const x of [-0.03, 0.01]) { const sl = rbox(0.008, 0.18, 0.004, 0.003, m.black); sl.position.set(x, 0, 0.0); pg.add(sl); }
    });
    lay(L, 0.22, 0.16, [
      { t: 'COMM', x: 0, y: 0.068, s: 0.0055 }, { t: 'UHF', x: -0.04, y: 0.04 }, { t: 'VHF', x: 0.04, y: 0.04 }, { t: 'TCN', x: -0.04, y: -0.022 }, { t: 'ICS', x: 0.04, y: -0.022 },
    ], (pg) => { for (const [x, y] of [[-0.04, 0.015], [0.04, 0.015], [-0.04, -0.047], [0.04, -0.047]]) { const k = knob(0.0075, 0.009); k.group.position.set(x, y, 0); k.set(Math.random() * 3); pg.add(k.group); } });
    // --- RIGHT: canopy, side-stick deck, ECS, oxygen, sensor ---
    lay(R, -0.33, 0.16, [
      { t: 'SENSOR', x: 0, y: 0.068, s: 0.0055 }, { t: 'RADAR', x: -0.045, y: 0.04 }, { t: 'EW', x: 0, y: 0.04 }, { t: 'CNI', x: 0.045, y: 0.04 },
      { t: 'STBY', x: -0.045, y: -0.02, s: 0.0034 }, { t: 'STBY', x: 0, y: -0.02, s: 0.0034 }, { t: 'NORM', x: 0.045, y: -0.02, s: 0.0034 },
    ], (pg) => { for (const x of [-0.045, 0, 0.045]) { const sw = toggleSwitch([-0.5, 0.5], 1); sw.group.position.set(x, 0.012, 0); pg.add(sw.group); this.switches.push(sw); } });
    lay(R, -0.12, 0.22, [], () => {}); // side-stick deck (stick added in _stickThrottle)
    lay(R, 0.09, 0.16, [
      { t: 'ECS', x: 0, y: 0.068, s: 0.0055 }, { t: 'TEMP', x: -0.04, y: 0.04 }, { t: 'FLOW', x: 0.04, y: 0.04 },
      { t: 'OXYGEN', x: 0, y: -0.02, s: 0.0055 }, { t: 'OBOGS', x: -0.04, y: -0.045 }, { t: '100%', x: 0.04, y: -0.045 },
    ], (pg) => {
      for (const x of [-0.04, 0.04]) { const k = knob(0.0085, 0.01); k.group.position.set(x, 0.015, 0); k.set(1 + x * 20); pg.add(k.group); }
      for (const x of [-0.04, 0.04]) { const sw = toggleSwitch([-0.5, 0.5], 1); sw.group.position.set(x, -0.065, 0); pg.add(sw.group); this.switches.push(sw); }
    });
    lay(R, 0.25, 0.13, [
      { t: 'CANOPY', x: 0, y: 0.052, s: 0.0055 }, { t: 'OPEN', x: 0, y: 0.03, s: 0.0036 }, { t: 'CLOSE', x: 0, y: -0.045, s: 0.0036 },
    ], (pg) => {
      const sw = toggleSwitch([-0.55, 0.55], 0); sw.group.position.set(0, -0.008, 0); pg.add(sw.group); this.switches.push(sw); this.canopySw = sw;
      this.clickables.push({ obj: sw.group, label: 'Kanopi (O)', act: () => this.ctl.canopy?.() });
    });
  }

  // ---------------- seat, floor, pedals ----------------
  _seatAndFloor() {
    const m = mats(), g = this.group;
    const floor = rbox(0.62, 0.02, 1.45, 0.01, m.dark); floor.position.set(0, -1.0, -0.25); g.add(floor);
    const tunnel = rbox(0.2, 0.22, 0.55, 0.03, m.dark); tunnel.position.set(0, -0.9, -0.72); g.add(tunnel);
    // rudder pedals
    this.pedals = [-1, 1].map((sx) => {
      const pd = pedal(); pd.position.set(sx * 0.13, -0.68, -0.83); g.add(pd);
      return { g: pd, sx, z0: pd.position.z };
    });
    // ACES II seat: bucket, back cushion, headrest with the warning stripes, side rails, ejection handle
    const seat = new THREE.Group(); seat.position.set(0, -0.86, 0.16); g.add(seat);
    seat.add(acesSeat()); // modelled from the photos: sim/f22/f22parts.js
    // aft deck behind the seat: curved turtle-deck under the rear canopy (profile in y-z, extruded across)
    const prof = new THREE.Shape();
    prof.moveTo(0.3, -0.45); prof.lineTo(0.3, -0.2); prof.bezierCurveTo(0.55, -0.12, 0.9, -0.02, 1.3, 0.03); prof.lineTo(1.3, -0.45); prof.closePath();
    const deckGeo = new THREE.ExtrudeGeometry(prof, { depth: 0.8, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3, curveSegments: 16 });
    deckGeo.rotateY(Math.PI / 2); // shape x -> -z ... fix below so +x of the shape goes aft (+z)
    deckGeo.scale(1, 1, -1);
    deckGeo.translate(-0.4, 0, 0);
    deckGeo.computeVertexNormals();
    const deckTex = (this._wallTex ||= wallTextures(1.5, 0.62, { px: 700 }));
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x9a9da0, map: deckTex.map, normalMap: deckTex.normalMap, roughness: 0.85, metalness: 0.1 });
    deckMat.envMapIntensity = 0.5;
    const aft = new THREE.Mesh(deckGeo, deckMat);
    aft.position.set(0, 0.86, -0.16); // back into the cockpit group frame (seat group origin offset)
    seat.add(aft);
    // equipment boxes + oxygen bottle on the aft deck, canopy actuator
    const eq1 = rbox(0.22, 0.09, 0.16, 0.01, m.dark); eq1.position.set(-0.2, 0.74, 0.75); seat.add(eq1);
    const eq2 = rbox(0.16, 0.07, 0.2, 0.01, m.black); eq2.position.set(0.22, 0.78, 0.9); seat.add(eq2);
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 16), new THREE.MeshStandardMaterial({ color: 0x2f5a2a, roughness: 0.5 }));
    bottle.rotation.x = Math.PI / 2; bottle.position.set(0.05, 0.72, 0.62); seat.add(bottle);
    const act = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 12), m.metal); act.rotation.x = -1.2; act.position.set(0, 0.84, 0.95); seat.add(act);
    // oxygen hose (seat -> right console) and anti-g suit hose (seat -> left console): corrugated tubes
    const hose = (pts, r, color) => {
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
      const geo = new THREE.TubeGeometry(curve, 48, r, 10);
      const pos = geo.attributes.position, nrm = geo.attributes.normal;
      for (let i = 0; i < pos.count; i++) { // corrugation: ripple the radius along the tube
        const ring = Math.floor(i / 11), k = Math.sin(ring * 1.6) * r * 0.12;
        pos.setXYZ(i, pos.getX(i) + nrm.getX(i) * k, pos.getY(i) + nrm.getY(i) * k, pos.getZ(i) + nrm.getZ(i) * k);
      }
      geo.computeVertexNormals();
      const mt = new THREE.MeshStandardMaterial({ color, roughness: 0.8 }); mt.envMapIntensity = 0.4;
      seat.add(new THREE.Mesh(geo, mt));
    };
    hose([[0.12, 0.2, -0.05], [0.2, 0.16, -0.12], [0.27, 0.24, -0.2], [0.3, 0.33, -0.12], [0.31, 0.33, 0.0]], 0.012, 0x23301f);
    hose([[-0.14, 0.12, 0.0], [-0.22, 0.1, -0.05], [-0.28, 0.26, -0.02], [-0.3, 0.33, 0.06]], 0.01, 0x2c2e30);
  }

  // ---------------- HOTAS ----------------
  _stickThrottle() {
    const m = mats(), [L, R] = this.consoleDecks;
    // side stick on its right-console mount (photo-modelled grip: sim/f22/f22parts.js)
    const ss = sideStick(); ss.mount.position.set(0, 0.002, -0.12); R.add(ss.mount);
    this.stick = ss.stick;
    // throttles: two HOTAS grips; the inboard (right) one carries speedbrake, cursor slew, mic and countermeasures
    this.throttles = [-0.03, 0.012].map((x, i) => {
      const t = throttleGrip(i === 1); t.position.set(x, 0.0, 0.04); L.add(t);
      this.clickables.push({ obj: t.children[1], label: 'Gaz kolları — sürükle (R / F)', drag: 'throttle' });
      return t;
    });
    // canopy frame: built in the cockpit frame, moved onto the canopy hinge by the aircraft (attachCanopy)
    this.canopyFrame = canopyFrame();
    this.group.add(this.canopyFrame);
  }

  // aircraft.js: re-parent the canopy frame to the opening canopy (keeps its current world pose)
  attachCanopy(hinge) {
    if (!this.canopyFrame || !hinge) return;
    this.group.updateMatrixWorld(true); hinge.updateMatrixWorld(true);
    hinge.attach(this.canopyFrame);
  }

  _cyclePanelLights() {
    const v = [0, 0.35, 0.7, 1];
    this.state.panelLights = v[(v.findIndex((x) => x >= this.state.panelLights - 0.01) + 1) % v.length];
    this.ctl.panelLights?.(this.state.panelLights);
  }

  // MSFS-style hover highlight: a soft glow around the control under the mouse
  _hover(c) {
    if (!this.glow) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 6, 32, 32, 32);
      gr.addColorStop(0, 'rgba(160,210,255,0.0)'); gr.addColorStop(0.55, 'rgba(160,210,255,0.55)'); gr.addColorStop(1, 'rgba(160,210,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.glow.renderOrder = 20;
      this.group.add(this.glow);
    }
    if (!c || c.screen) { this.glow.visible = false; return; }
    const box = new THREE.Box3().setFromObject(c.obj), ctr = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    this.glow.position.copy(this.group.worldToLocal(ctr));
    this.glow.scale.setScalar(Math.min(0.12, Math.max(0.03, Math.max(size.x, size.y, size.z) * 1.6)));
    this.glow.visible = true;
  }

  // pointer from the sim: type 'move' | 'down', raycaster from the camera; returns { consumed, cursor, label }
  pointer(type, raycaster) {
    if (!this.group.visible) return { consumed: false };
    const objs = this.clickables.map((c) => c.obj);
    const hit = raycaster.intersectObjects(objs, true)[0];
    if (!hit || hit.distance > (this.reach ?? 1.6)) { this._hover(null); return { consumed: false }; }
    const c = this.clickables.find((k) => { let o = hit.object; while (o) { if (o === k.obj) return true; o = o.parent; } return false; });
    this._hover(c);
    if (!c) return { consumed: false };
    if (type === 'down') {
      if (c.screen) {
        const page = this.state.pages[c.screen];
        const act = this.mfd?.osbHit?.(page, hit.uv.x, this.uvDown ? hit.uv.y : 1 - hit.uv.y);
        if (act === 'next' || !act) {
          const list = this.PAGES?.[c.screen] || [];
          if (list.length > 1) { this.state.pages[c.screen] = list[(list.indexOf(page) + 1) % list.length]; this.picked?.add(c.screen); }
        } else this.state.osbAct = { screen: c.screen, act };
        this.redraw = c.screen;
      } else if (c.btn) { c.btn.press = 0.12; }
      else if (c.drag) this.dragging = c.drag;
      else c.act?.();
    }
    return { consumed: true, cursor: 'pointer', label: c.label || '' };
  }

  // mouse drag on a grabbed control (dy px, + = mouse moved down); returns true while dragging
  dragMove(dx, dy) {
    if (this.dragging === 'throttle') { this.ctl.throttle?.(-dy * 0.004); return true; }
    return false;
  }
  dragEnd() { this.dragging = null; }

  // s: aircraft state from main (+ s.cockpit display data, s.ctlState: { gearHandle, hookHandle, lights, landLight, canopyOpen, parking, bay, engRunning, jfs })
  update(dt, s) {
    const fm = this.fm, cs = s.ctlState || {};
    // controls follow the pilot / sim
    this.stick.rotation.set(-fm.controls.pitch * 0.2, 0, -fm.controls.roll * 0.2);
    if (this.pedals) for (const pd of this.pedals) pd.g.position.z = pd.z0 + (fm.controls.yaw || 0) * pd.sx * 0.035;
    const thr = s.throttle ?? fm.controls.throttle;
    for (const t of this.throttles) t.position.z = 0.04 - (thr - 0.5) * 0.12;
    this.gearLever.position.z = 0; this.gearLever.position.y = (cs.gearHandle ?? 1) ? -0.04 : 0.04;
    this.gearLight.emissiveIntensity = fm.gearPos > 0.01 && fm.gearPos < 0.99 ? 3 : 0;
    const transit = fm.gearPos > 0.01 && fm.gearPos < 0.99, down = fm.gearPos >= 0.99;
    for (const lm of this.gearLamps) {
      lm.emissive.setHex(transit ? 0xff2a1a : 0x30ff50);
      lm.emissiveIntensity = transit ? 2.2 : down ? 1.6 : 0;
      lm.color.setHex(transit ? 0x2a0a08 : 0x0a1a0c);
    }
    // master warning / caution: flash until acknowledged (a new message re-arms them)
    const warn = s.cockpit?.warn || s.warn || [];
    this.lastWarn = warn;
    const red = /PULL UP|FIRE|ENGINE|OVERSPEED/;
    const fresh = warn.filter((w) => !(this.ack && this.ack.has(w)));
    if (this.ack && warn.length === 0) this.ack = null;
    const on = ((s.simTime ?? 0) * 2.5) % 1 < 0.6;
    for (const { b, kind } of this.masters) {
      const active = fresh.some((w) => (kind === 'warn') === red.test(w));
      b.mat.emissiveIntensity = active && on ? 2.5 : 0;
    }
    this.hookHandle.position.y = cs.hookHandle ? -0.14 : -0.12; this.hookHandle.position.z = cs.hookHandle ? 0.012 : 0;
    this.parkHandle.position.z = cs.parking ? 0.018 : 0;
    this.baySwitch.set(cs.bay ? 1 : 0);
    this.navSw?.set(cs.lights ? 1 : 0); this.acSw?.set(cs.lights ? 1 : 0); this.ldgSw?.set(cs.landLight ? 1 : 0);
    this.canopySw?.set(cs.canopyOpen ? 1 : 0);
    if (this.engSw) {
      const es = cs.engStates || [];
      this.engSw.forEach((sw, i) => sw.set(es[i] ? (es[i] !== 'off' ? 1 : 0) : cs.engRunning ? 1 : 0));
      this.jfsSw.set((cs.apu ?? (cs.jfs ? 'on' : 'off')) !== 'off' ? 1 : 0);
      this.battSw?.set(cs.battery ? 1 : 0);
    }
    for (const sw of this.switches) sw.update(dt);
    for (const b of this.buttons) { if (b.press > 0) { b.press -= dt; b.mesh.position.z = 0.0013; } else b.mesh.position.z = 0.0025; }
    // panel lighting (legends + key backlight), brighter at night
    const pl = this.state.panelLights * (s.night ? 1 : 0.15);
    for (const mt of this.litMats) mt.emissiveIntensity = s.power === false ? 0 : pl * (s.night ? 2.5 : 1.2);
    if (this.battBtn) this.battBtn.mat.emissiveIntensity = cs.battery ? (s.night ? 2.5 : 1.6) : 0;
    const pwr = s.power !== false;
    if (this.icpLeds) this.icpLeds.forEach((lm, i) => { lm.emissiveIntensity = pwr && (i < 2 || cs.engRunning) ? (s.night ? 0.6 : 1.1) : 0; });
    if (this.icpRed) for (const rm of this.icpRed) rm.emissiveIntensity = pwr ? (s.night ? 0.45 : 0.9) : 0;
    const dim = s.night ? 0.35 + 0.65 * this.state.panelLights : 0.9;
    if (this._scrDim !== dim) { this._scrDim = dim; for (const sc of Object.values(this.screens)) sc.mesh.material.color.setScalar(dim); }
    if (!this._litPanels) { this._litPanels = []; this.group.traverse((o) => { if (o.isMesh && o.material?.userData?.panelLit) this._litPanels.push(o.material); }); }
    for (const mt of this._litPanels) mt.emissiveIntensity = s.power === false ? 0 : pl * (s.night ? 3 : 1);
    for (const l of this.floods) l.intensity = s.night ? this.state.panelLights * (this.floodLevel ?? 1.1) : 0;
    // hooded floods never show as a hot spot in the display glass: spread their specular out at night
    if (this._dispGlass) this._dispGlass.roughness = s.night ? 0.3 : 0.07;
    this.sky.intensity = s.night ? 0 : (this.skyLevel ?? 5) * clamp((this.world.sunDirection?.y ?? 0.5) * 2, 0.25, 1);
    // displays: ~8 Hz each, round robin; everything on the first frame
    const d = s.cockpit;
    if (!d || !this.mfd) return;
    // no electrical power (cold & dark): all displays black until the battery / a generator is on
    if (s.power === false) {
      if (!this._dark) {
        for (const sc of Object.values(this.screens)) { sc.ctx.fillStyle = '#020303'; sc.ctx.fillRect(0, 0, sc.w, sc.h); sc.tex.needsUpdate = true; }
        this._dark = true;
      }
      return;
    }
    if (this._dark) { this._dark = false; this.redrawAll = true; }
    this.t += dt;
    const names = Object.keys(this.screens);
    if (this.redrawAll) { for (const n of names) this._draw(n, d); this.redrawAll = false; return; }
    if (this.redraw) { this._draw(this.redraw, d); this.redraw = null; }
    if (this.t < (this.drawDt ?? 1 / 30)) return; // 2x-resolution pages: one screen every ~33 ms (each still ~4 Hz)
    this.t = 0;
    for (const n of names) if (this.screens[n].watch && coarse(this.screens[n])) return void this._draw(n, d); // (the pilot zooms in)
    const order = this.drawOrder || names; // subclasses may list fast screens (attitude) more than once
    this._draw(order[this.k++ % order.length], d);
  }

  _draw(name, d) {
    const sc = this.screens[name];
    const page = this.state.pages[name];
    if (!page) return;
    if (sc.watch) { if (sc.seen && performance.now() - sc.seen > 400 && !this.redrawAll) return; fitDisplay(sc); } // out of sight: nothing to draw
    if (this.state.osbAct?.screen === name) { d = { ...d, osb: this.state.osbAct.act }; this.state.osbAct = null; }
    try { this.mfd.draw(sc.ctx, sc.w, sc.h, page, d); } catch (e) { if (!this._mfdErr) console.error('MFD', name, page, (this._mfdErr = e)); }
    sc.tex.needsUpdate = true;
  }
}
