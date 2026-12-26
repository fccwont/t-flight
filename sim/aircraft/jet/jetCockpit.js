// Learjet 35A cockpit: the C172 glTF instrument panel (ModelCockpit, panelOnly + 'jet' profile) installed in
// place of the Learjet's own dash, plus jet-only controls built here as 3D objects with hit zones:
// centre pedestal with two thrust levers, two thrust-reverser levers (outboard), speedbrake (spoiler) lever and
// fuel crossfeed switch, and a landing-gear handle with three green / one red light on the panel.
//
// Spaces: C172 model space (c: nose +Z, pilot's left +X) → Learjet model space (L: nose −X, left +Z, m):
//   L = RotY(−90°)·(K·c) + T  ⇔  L = (−K·c.z + T.x, K·c.y + T.y, K·c.x + T.z)
// The panel face (C172 z 0.78) sits at x −10.40, where the tapering nose is still ≥ 0.82 m wide between the side
// walls (further forward the board's corners sank into the walls and the wood glareshield ends), its top edge
// (C172 y 1.836) at y 2.42 just under the wood band, and K = 0.70 keeps the cropped board (|x| ≤ 0.57) inside the
// walls at every height. A dark glareshield hood (built below) closes the well between the panel top and the wood.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ModelCockpit } from '../modelCockpit.js';
import { JET_GAUGES } from './jetFaces.js';

export const PANEL = { K: 0.7, T: [-9.854, 1.1348, 0] };
const { K, T } = PANEL;
export const toLearjet = (c) => [-c[2] * K + T[0], c[1] * K + T[1], c[0] * K + T[2]];
export const toC172 = (L) => [(L[2] - T[2]) / K, (L[1] - T[1]) / K, -(L[0] - T[0]) / K];
// Learjet-space box extents (dx, dy, dz) → C172-space hit box size
const boxC172 = (d) => [d[2] / K, d[1] / K, d[0] / K];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const DEG = Math.PI / 180;

export function createJetCockpit({ ac, sys, fm, world, parent }) {
  const extras = new JetPedestal({ ac, sys, fm, world });
  const mc = new ModelCockpit({
    ac, sys, fm, world, panelOnly: true, profile: 'jet', parent,
    transform: { position: T, rotationY: -Math.PI / 2, scale: K },
    gauges: JET_GAUGES, extras,
  });
  extras.mc = mc;
  return mc;
}

// Pedestal + jet controls, authored in Learjet model space inside a group that undoes the panel transform
// (so it lives in the ModelCockpit model and is shown / hidden / picked together with the panel).
class JetPedestal {
  constructor({ ac, sys, fm, world }) {
    Object.assign(this, { ac, sys, fm, world });
  }

  build(mc) {
    this.mc = mc;
    const setup = (m) => this.world?.setupMaterial?.(m);
    const std = (o) => { const m = new THREE.MeshStandardMaterial(o); setup(m); return m; };
    const M = (this.M = {
      body: std({ color: 0x1b1c1f, roughness: 0.72, metalness: 0.15 }),
      plate: std({ color: 0x101113, roughness: 0.5, metalness: 0.3 }),
      metal: std({ color: 0xb8bcc2, roughness: 0.18, metalness: 1.0 }),
      knob: std({ color: 0xd9dadc, roughness: 0.4, metalness: 0.1 }),
      knobDark: std({ color: 0x2a2b2e, roughness: 0.45, metalness: 0.1 }),
      red: std({ color: 0xb01818, roughness: 0.45, metalness: 0.05 }),
      grip: std({ color: 0x0d0d0e, roughness: 0.35, metalness: 0.05 }),
      on: { green: new THREE.MeshBasicMaterial({ color: 0x46ff5a, toneMapped: false }), red: new THREE.MeshBasicMaterial({ color: 0xff3a2a, toneMapped: false }) },
      off: { green: new THREE.MeshBasicMaterial({ color: 0x0c240f }), red: new THREE.MeshBasicMaterial({ color: 0x2a0806 }) },
    });
    // group whose local space = Learjet model space
    const space = (this.space = new THREE.Group());
    space.scale.setScalar(1 / K);
    space.rotation.y = Math.PI / 2;
    space.position.set(-T[2] / K, -T[1] / K, T[0] / K);
    mc.model.add(space);
    const mesh = (geo, mat, x, y, z, parent = space) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // ---- glareshield hood: covers the well between the panel top (y 2.42, face x −10.40) and the wood band, with a
    // rounded lip overhanging the instruments; outline (x, z) follows the tapering nose (parts past the walls are hidden)
    {
      const hood = new THREE.Shape();
      const pts = [[-10.36, 0.39], [-10.50, 0.40], [-10.62, 0.30], [-10.84, 0.17], [-10.84, -0.17], [-10.62, -0.30], [-10.50, -0.40], [-10.36, -0.39]];
      hood.moveTo(...pts[0]);
      for (const p of pts.slice(1)) hood.lineTo(...p);
      hood.closePath();
      const hg = new THREE.ExtrudeGeometry(hood, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
      hg.rotateX(Math.PI / 2); // shape (x, z) horizontal, extruded downward from y = top
      const shroud = std({ color: 0x141416, roughness: 0.82, metalness: 0.05 });
      mesh(hg, shroud, 0, 2.444, 0);
      mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.78, 20).rotateX(Math.PI / 2), shroud, -10.365, 2.433, 0);
      // panel surround: a plate just aft of the face from the board outline out to (and into) the side walls, so
      // the wood band ends / C172 shell remnants beside the board are hidden
      const [bx, by0] = [0.57 * K - 0.004, toLearjet([0, 1.33, 0])[1] + 0.004], by1 = toLearjet([0, 1.836, 0])[1];
      const sur = new THREE.Shape();
      sur.moveTo(-0.56, 1.96); sur.lineTo(0.56, 1.96); sur.lineTo(0.56, 2.43); sur.lineTo(-0.56, 2.43); sur.closePath();
      const hole = new THREE.Path();
      // board outline (shape u = −z): the copilot side of the C172 board ends ~6 cm short, top corners chamfered
      const br = bx - 0.06, c = 0.04;
      hole.moveTo(-bx, by0); hole.lineTo(-bx, by1 - c); hole.lineTo(-bx + c, by1); hole.lineTo(br - c, by1); hole.lineTo(br, by1 - c); hole.lineTo(br, by0); hole.closePath();
      sur.holes.push(hole);
      const sg = new THREE.ExtrudeGeometry(sur, { depth: 0.012, bevelEnabled: false });
      sg.rotateY(Math.PI / 2); // shape (z, y) → plate in the y-z plane, extruded aft (+x)
      mesh(sg, shroud, -10.392, 0, 0);
    }

    // ---- pedestal body: side profile (x, y) extruded across z ----
    const prof = new THREE.Shape();
    prof.moveTo(-10.53, 1.70);
    prof.lineTo(-9.60, 1.70);
    prof.lineTo(-9.60, 1.975);
    prof.quadraticCurveTo(-9.60, 1.995, -9.62, 1.995);
    prof.lineTo(-10.27, 2.0);
    prof.lineTo(-10.53, 2.035);
    prof.closePath();
    const pg = new THREE.ExtrudeGeometry(prof, { depth: 0.17, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 4 });
    pg.translate(0, 0, -0.085);
    // side faces (extrude caps, UV = shape x, y in metres): panel texture with screws / seams / vents
    const sideTex = pedestalSideTexture();
    sideTex.repeat.set(1 / 0.93, 1 / 0.335);
    sideTex.offset.set(10.53 / 0.93, -1.70 / 0.335);
    const sideMat = std({ map: sideTex, roughness: 0.62, metalness: 0.2 });
    mesh(pg, [sideMat, M.body], 0, 0, 0);
    // top plate: labelled throttle quadrant (THRUST 1 / 2 slots, T/O … IDLE detents), trim placards, screws
    {
      const X0 = -10.275, X1 = -9.625, Zw = 0.168;
      const top = std({ map: pedestalTopTexture(), roughness: 0.48, metalness: 0.25 });
      mesh(new THREE.BoxGeometry(X1 - X0, 0.006, Zw), [M.plate, M.plate, top, M.plate, M.plate, M.plate], (X0 + X1) / 2, 2.003, 0);
      // slot brushes (raised dark strips with a gap) along the lever slots
      for (const z of [0.028, -0.028]) for (const dz of [-0.0055, 0.0055]) mesh(new THREE.BoxGeometry(0.25, 0.003, 0.004), M.body, -10.10, 2.0075, z + dz);
      // rudder / aileron trim knobs and two guarded test switches on the aft section
      for (const [x, z] of [[-9.72, 0.045], [-9.72, -0.045]]) {
        mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.016, 24), M.knobDark, x, 2.014, z);
        mesh(new THREE.BoxGeometry(0.004, 0.003, 0.03), M.knob, x, 2.0235, z);
      }
      for (const z of [0.02, -0.02]) {
        mesh(new THREE.BoxGeometry(0.018, 0.012, 0.014), M.red, -9.80, 2.012, z); // guard
        mesh(new THREE.CylinderGeometry(0.002, 0.0025, 0.016, 8).translate(0, 0.008, 0), M.metal, -9.80, 2.018, z).rotation.z = 0.35;
      }
    }

    // ---- thrust levers (pivot under the quadrant; idle = tilted aft, full = forward): chrome arm bent aft at
    // the top, black grip with the engine number, finger-lift cut-off trigger in front ----
    this.levers = [];
    const arm = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.13, 0), new THREE.Vector3(0.022, 0.17, 0)), 16, 0.0045, 8);
    [0.028, -0.028].forEach((z, i) => {
      const piv = new THREE.Group();
      piv.position.set(-10.10, 1.93, z);
      space.add(piv);
      mesh(arm, M.metal, 0, 0, 0, piv);
      const grip = new RoundedBoxGeometry(0.04, 0.03, 0.034, 3, 0.009);
      mesh(grip, [M.grip, M.grip, numberMat(i + 1), M.grip, M.grip, M.grip], 0.03, 0.178, z > 0 ? 0.006 : -0.006, piv);
      mesh(new THREE.BoxGeometry(0.006, 0.02, 0.012).translate(0, -0.01, 0), M.metal, 0.008, 0.162, z > 0 ? 0.006 : -0.006, piv).rotation.z = 0.5;
      this.levers.push({ piv });
    });
    // ---- thrust reverser levers, outboard of the thrust levers: flat forward = stowed, up = deployed ----
    this.revLevers = [];
    for (const z of [0.072, -0.072]) {
      const piv = new THREE.Group();
      piv.position.set(-10.10, 2.008, z);
      space.add(piv);
      mesh(new THREE.CylinderGeometry(0.003, 0.0035, 0.06, 8).translate(0, 0.03, 0), M.metal, 0, 0, 0, piv);
      mesh(new RoundedBoxGeometry(0.024, 0.016, 0.018, 2, 0.005), M.red, 0, 0.064, 0, piv);
      this.revLevers.push(piv);
    }
    // ---- speedbrake (spoiler) lever, front left of the pedestal: forward = retracted, aft = extended ----
    {
      mesh(new THREE.BoxGeometry(0.09, 0.004, 0.02), M.plate, -10.30, 2.014, 0.068);
      const piv = (this.sbPiv = new THREE.Group());
      piv.position.set(-10.30, 2.012, 0.068);
      space.add(piv);
      mesh(new THREE.BoxGeometry(0.008, 0.07, 0.008).translate(0, 0.035, 0), M.metal, 0, 0, 0, piv);
      mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 16).rotateX(Math.PI / 2), M.red, 0, 0.073, 0, piv);
    }
    // ---- elevator trim wheel on the pilot side of the pedestal (rotates about the lateral axis) ----
    {
      const piv = (this.trimPiv = new THREE.Group());
      piv.position.set(-9.90, 1.955, 0.093);
      space.add(piv);
      const wheel = new THREE.CylinderGeometry(0.05, 0.05, 0.014, 28).rotateX(Math.PI / 2);
      mesh(wheel, M.knobDark, 0, 0, 0, piv);
      for (let i = 0; i < 6; i++) { // grip ridges so the rotation is visible
        const a = (i / 6) * Math.PI * 2;
        mesh(new THREE.BoxGeometry(0.012, 0.004, 0.016), M.metal, Math.cos(a) * 0.046, Math.sin(a) * 0.046, 0, piv).rotation.z = a;
      }
    }
    // ---- fuel crossfeed toggle, front right of the pedestal ----
    {
      mesh(new THREE.BoxGeometry(0.05, 0.004, 0.04), M.plate, -10.30, 2.014, -0.068);
      const piv = (this.xfPiv = new THREE.Group());
      piv.position.set(-10.30, 2.015, -0.068);
      space.add(piv);
      mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.028, 10).translate(0, 0.014, 0), M.metal, 0, 0, 0, piv);
    }
    // ---- landing-gear panel on the C172 board (copilot side, under the engine cluster: clear of the parking
    // brake handle in the pilot's line of sight) ----
    const gp = toLearjet([-0.42, 1.55, 0.765]); // plate centre
    {
      const W = 0.084, H = 0.105;
      const cv = document.createElement('canvas');
      cv.width = 256; cv.height = Math.round((256 * H) / W);
      const g = cv.getContext('2d');
      g.fillStyle = '#151618'; g.fillRect(0, 0, cv.width, cv.height);
      g.fillStyle = '#e6e6e6'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'bold 26px Arial, Helvetica, sans-serif';
      g.fillText('GEAR', 66, 22);
      g.font = 'bold 20px Arial, Helvetica, sans-serif';
      g.fillText('UP', 66, 62); g.fillText('DN', 66, cv.height - 30);
      g.font = 'bold 15px Arial, Helvetica, sans-serif';
      g.fillText('NOSE', 192, 26); g.fillText('L', 156, 128); g.fillText('R', 228, 128);
      g.font = 'bold 13px Arial, Helvetica, sans-serif';
      g.fillText('UNSAFE', 192, cv.height - 16);
      g.strokeStyle = '#555'; g.lineWidth = 3; g.strokeRect(4, 4, cv.width - 8, cv.height - 8);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const face = std({ map: tex, roughness: 0.6, metalness: 0.1 });
      // plate in Learjet space, from the board (x −10.545) to its face 3 cm proud; the face (+x, BoxGeometry
      // material group 0) looks at the pilot
      const faceX = gp[0] + 0.014, D = faceX + 10.545;
      const plate = mesh(new THREE.BoxGeometry(D, H, W), [face, M.plate, M.plate, M.plate, M.plate, M.plate], faceX - D / 2, gp[1], gp[2]);
      plate.castShadow = false;
      // handle: pivots at the plate's left third; knob is a small white wheel
      const piv = (this.gearPiv = new THREE.Group());
      piv.position.set(faceX, gp[1], gp[2] + W * 0.24);
      space.add(piv);
      mesh(new THREE.BoxGeometry(0.05, 0.008, 0.008).translate(0.025, 0, 0), M.metal, 0, 0, 0, piv);
      mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 20).rotateZ(Math.PI / 2), M.knob, 0.052, 0, 0, piv);
      // lights: nose (top), left / right, red unsafe (bottom)
      const lamp = (dy, dz) => mesh(new THREE.BoxGeometry(0.004, 0.014, 0.014), M.off.green, faceX + 0.0015, gp[1] + dy, gp[2] + dz);
      this.gearLamps = [lamp(0.03, -W * 0.25), lamp(-0.002, -W * 0.11), lamp(-0.002, -W * 0.39)];
      this.unsafeLamp = lamp(-0.032, -W * 0.25);
      this.unsafeLamp.material = M.off.red;
    }

    // ---- hit zones (Learjet coordinates → C172 model space) ----
    const add = (centre, ext, spec) => mc.addControl({ ...spec, pos: toC172(centre), size: boxC172(ext) });
    const sys = this.sys, fm = this.fm;
    const thr = () => fm.controls.throttle || 0;
    const setThr = (v) => { fm.controls.throttle = v; sys.set('engine.throttle', v); };
    const rev = () => (sys.state.engine?.reverse ?? fm.controls.reverse ?? 0) > 0.5;
    const setRev = (on) => {
      if (on && thr() > 0.08) return; // reversers only from idle
      sys.set('engine.reverse', on ? 1 : 0);
    };
    const n1 = (i) => Math.round(this._r?.n1?.[i] ?? 0);
    add([-10.09, 2.072, 0], [0.2, 0.085, 0.09], { // the knobs over their travel (idle x −10.015 … full −10.167)
      guide: 'Thrust levers', cursor: 'ns-resize',
      label: () => `Gaz kolları ${Math.round(thr() * 100)}% · N1 ${n1(0)} / ${n1(1)}% (sürükle / teker)${rev() ? ' · REVERSE' : ''}`,
      drag: (dy) => setThr(clamp(thr() - dy / 200, 0, 1)),
      wheel: (s) => setThr(clamp(thr() + s * 0.05, 0, 1)),
      click: (loc) => setThr(clamp(thr() + (loc.y > 0 ? 0.1 : -0.1), 0, 1)),
    });
    // one zone on the pilot-side reverser lever (the right one is hidden behind the thrust levers from the left seat)
    add([-10.12, 2.035, 0.072], [0.1, 0.07, 0.03], {
      guide: 'Reversers', cursor: 'pointer',
      label: () => `Thrust reverser ${rev() ? 'AÇIK (deploy)' : 'KAPALI'} — tıkla (yalnız rölantide)`,
      click: () => setRev(!rev()),
    });
    add([-10.30, 2.05, 0.068], [0.08, 0.08, 0.035], {
      guide: 'Speedbrake', cursor: 'pointer',
      label: () => `Spoiler / hava freni ${Math.round((fm.controls.speedbrake || 0) * 100)}% (tıkla: aç/kapa · teker)`,
      click: () => (fm.controls.speedbrake = (fm.controls.speedbrake || 0) > 0.5 ? 0 : 1),
      wheel: (s) => (fm.controls.speedbrake = clamp((fm.controls.speedbrake || 0) + s * 0.25, 0, 1)),
      drag: (dy) => (fm.controls.speedbrake = clamp((fm.controls.speedbrake || 0) + dy / 150, 0, 1)),
    });
    const trim = () => fm.controls.trim || 0;
    const setTrim = (v) => (fm.controls.trim = clamp(Math.round(v * 100) / 100, -1, 1));
    add([-9.90, 1.97, 0.096], [0.11, 0.08, 0.03], {
      guide: 'Elevator trim', cursor: 'ns-resize',
      label: () => `Elevator trim ${trim() >= 0 ? '+' : ''}${trim().toFixed(2)} (${trim() > 0.02 ? 'burun yukarı' : trim() < -0.02 ? 'burun aşağı' : 'nötr'}) — teker / sürükle`,
      wheel: (s) => setTrim(trim() + s * 0.02),
      drag: (dy) => setTrim(trim() - dy / 400),
      click: (loc) => setTrim(trim() + (loc.y > 0 ? 0.05 : -0.05)),
    });
    add([-10.30, 2.035, -0.068], [0.05, 0.05, 0.04], {
      guide: 'Crossfeed', cursor: 'pointer',
      label: () => `Yakıt crossfeed ${sys.state.fuel?.crossfeed ? 'AÇIK' : 'KAPALI'}`,
      click: () => sys.toggle('fuel.crossfeed'),
    });
    const handleDown = () => (sys.state.gear?.handle ?? (fm.controls.gear === 0 ? 'UP' : 'DOWN')) !== 'UP';
    add([gp[0] + 0.035, gp[1], gp[2] + 0.02], [0.07, 0.1, 0.06], {
      guide: 'Gear', cursor: 'pointer',
      label: () => `İniş takımı kolu ${handleDown() ? 'DOWN' : 'UP'} (tıkla) · ${this._gearText()}`,
      click: () => {
        const v = handleDown() ? 'UP' : 'DOWN';
        if (sys.state.gear) sys.set('gear.handle', v);
        else fm.controls.gear = v === 'DOWN' ? 1 : 0;
      },
    });
  }

  _gearText() {
    const g = this._gear;
    if (!g) return '';
    if (g.unsafe) return 'kırmızı: geçişte / emniyetsiz';
    return g.green.every(Boolean) ? '3 yeşil: aşağıda kilitli' : 'yukarıda';
  }

  // gear indication: readouts.gear if JetSystems provides it, else from fm.gearPos / handle
  _gearState(r) {
    const fm = this.fm, st = this.sys.state;
    const powered = this.sys.powered ?? st.electrical?.battery ?? true;
    if (r?.gear && Array.isArray(r.gear.green)) return { green: r.gear.green.map((v) => !!v && powered), unsafe: !!r.gear.unsafe && powered };
    const pos = fm.gearPos ?? 1, down = (st.gear?.handle ?? (fm.controls.gear === 0 ? 'UP' : 'DOWN')) !== 'UP';
    const locked = pos > 0.98;
    return { green: [0, 1, 2].map(() => powered && locked), unsafe: powered && ((pos > 0.02 && pos < 0.98) || (down !== locked && !(pos <= 0.02 && !down))) };
  }

  update(dt, r) {
    this._r = r;
    const fm = this.fm, st = this.sys.state, c = fm.controls;
    // thrust levers: −28° (idle, aft) … +22° (full)
    const thr = clamp(c.throttle || 0, 0, 1);
    const rev = (st.engine?.reverse ?? c.reverse ?? 0) > 0.5 ? 1 : 0;
    if (this._rev === undefined) this._rev = rev;
    this._rev += (rev - this._rev) * Math.min(1, dt * 8);
    for (const L of this.levers) L.piv.rotation.z = (-28 + thr * 50) * DEG;
    for (const p of this.revLevers) p.rotation.z = (75 - this._rev * 90) * DEG; // stowed: flat, pointing forward
    const sb = clamp(c.speedbrake ?? fm.speedbrakePos ?? 0, 0, 1);
    this.sbPiv.rotation.z = (20 - sb * 60) * DEG;
    this.xfPiv.rotation.x = st.fuel?.crossfeed ? -0.5 : 0.5;
    this.trimPiv.rotation.z = -(c.trim || 0) * 6; // nose-up trim rolls the top of the wheel aft
    const down = (st.gear?.handle ?? (c.gear === 0 ? 'UP' : 'DOWN')) !== 'UP';
    const tgt = down ? -1 : 1;
    if (this._gh === undefined) this._gh = tgt;
    this._gh += (tgt - this._gh) * Math.min(1, dt * 10);
    this.gearPiv.rotation.z = this._gh * 0.45;
    const g = (this._gear = this._gearState(r));
    for (let i = 0; i < 3; i++) this.gearLamps[i].material = g.green[i] ? this.M.on.green : this.M.off.green;
    this.unsafeLamp.material = g.unsafe ? this.M.on.red : this.M.off.red;
  }
}

// ---------- pedestal canvas textures ----------
const FONT = 'Arial, Helvetica, sans-serif';
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function screw(g, x, y, r) {
  const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  gr.addColorStop(0, '#9a9da2'); gr.addColorStop(1, '#3a3c40');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#1a1a1c'; g.lineWidth = Math.max(1, r * 0.25);
  g.beginPath(); g.moveTo(x - r * 0.6, y); g.lineTo(x + r * 0.6, y); g.moveTo(x, y - r * 0.6); g.lineTo(x, y + r * 0.6); g.stroke();
}
function grain(g, w, h, a = 10) {
  const d = g.getImageData(0, 0, w, h), p = d.data;
  for (let i = 0; i < p.length; i += 4) { const n = (Math.random() - 0.5) * a; p[i] += n; p[i + 1] += n; p[i + 2] += n; }
  g.putImageData(d, 0, 0);
}
// top plate (BoxGeometry +y face): u → +x (aft), v → +z with the canvas top at −z (copilot side). Placards are
// drawn rotated so the pilot reads them left → right (canvas up = pilot's right, canvas left = forward).
function pedestalTopTexture() {
  return canvasTexture(1536, 400, (g, w, h) => {
    const X0 = -10.275, L = 0.65, Zw = 0.168;
    const px = (x) => ((x - X0) / L) * w, pz = (z) => ((z + Zw / 2) / Zw) * h;
    const lab = (t, x, z, size, col = '#e8e8e8', weight = 'bold') => {
      g.save(); g.translate(px(x), pz(z)); g.rotate(-Math.PI / 2);
      g.fillStyle = col; g.font = `${weight} ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(t, 0, 0); g.restore();
    };
    g.fillStyle = '#17181b'; g.fillRect(0, 0, w, h);
    grain(g, w, h, 8);
    // panel seams: quadrant | aft trim section
    const seam = px(-9.93);
    g.strokeStyle = '#050506'; g.lineWidth = 4;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.beginPath(); g.moveTo(seam, 6); g.lineTo(seam, h - 6); g.stroke();
    g.strokeStyle = '#2c2e33'; g.lineWidth = 2;
    g.strokeRect(10, 10, w - 20, h - 20);
    for (const [x, y] of [[24, 24], [w - 24, 24], [24, h - 24], [w - 24, h - 24], [seam - 22, 24], [seam - 22, h - 24], [seam + 22, 24], [seam + 22, h - 24]]) screw(g, x, y, 10);
    // lever slots + detent ticks on their outer sides
    g.fillStyle = '#020203';
    for (const z of [0.028, -0.028]) g.fillRect(px(-10.225), pz(z) - 9, px(-9.975) - px(-10.225), 18);
    g.fillStyle = '#e8e8e8';
    for (const x of [-10.215, -10.17, -10.12, -10.005]) for (const z of [0.044, -0.044]) g.fillRect(px(x) - 2, pz(z) - 11, 4, 22);
    lab('THRUST', -10.252, 0, 26);
    for (const [x, t] of [[-10.215, 'T/O'], [-10.17, 'CLB'], [-10.12, 'CRZ'], [-10.005, 'IDLE']]) lab(t, x, 0, 19);
    lab('CUT OFF', -9.958, 0, 18, '#ff5a4a');
    lab('REV', -10.04, 0.072, 16); lab('REV', -10.04, -0.072, 16);
    lab('SPD BRK', -10.255, 0.064, 14); lab('X-FEED', -10.255, -0.064, 14);
    // aft section: trim / test placards
    lab('RUD TRIM', -9.68, 0.045, 17); lab('AIL TRIM', -9.68, -0.045, 17);
    lab('L      R', -9.72, 0.045, 15, '#bdbdbd'); lab('L      R', -9.72, -0.045, 15, '#bdbdbd');
    lab('STALL WARN TEST', -9.776, 0, 15);
    lab('ELEV TRIM', -9.88, 0.058, 17);
    lab('NOSE DN', -9.918, 0.058, 13, '#bdbdbd', 'normal'); lab('NOSE UP', -9.842, 0.058, 13, '#bdbdbd', 'normal');
  });
}
function pedestalSideTexture() {
  const t = canvasTexture(1024, 384, (g, w, h) => {
    g.fillStyle = '#1e1f23'; g.fillRect(0, 0, w, h);
    grain(g, w, h, 10);
    g.strokeStyle = '#0b0b0d'; g.lineWidth = 3;
    for (const x of [w * 0.28, w * 0.7]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.beginPath(); g.moveTo(0, h * 0.82); g.lineTo(w, h * 0.82); g.stroke();
    for (let x = 30; x < w; x += 120) { screw(g, x, h * 0.91, 7); screw(g, x, 20, 7); }
    // vent slots low on the side (canvas y grows down = model y down: v = 0 at the bottom after flipY)
    g.fillStyle = '#08080a';
    for (let i = 0; i < 9; i++) g.fillRect(w * 0.36 + i * 26, h * 0.5, 12, h * 0.22);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
const numCache = {};
function numberMat(n) {
  if (numCache[n]) return numCache[n];
  const map = canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#0d0d0e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f2f2f2'; g.font = `bold 84px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(n), w / 2, h / 2 + 4);
  });
  return (numCache[n] = new THREE.MeshStandardMaterial({ map, roughness: 0.35, metalness: 0.05 }));
}
