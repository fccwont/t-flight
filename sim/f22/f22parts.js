// F-22A cockpit hardware modelled from photographs (NMUSAF F-22A cockpit, USAF Cope Taufan / Fini-flight photos,
// see _dbg/f22ref/): ACES II ejection seat with headbox, harness and side ejection handles, the F-22 side stick on
// its right-console mount, the two HOTAS throttle grips, rudder pedals with toe brakes, the canopy frame (lower
// frame rails with the row of lightening holes, grab handles, aft bow) and the HUD combiner bracket.
// Units metres. Builders return groups in their own frame; cockpit.js places them.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FONT } from './cockpitParts.js';

const rbox = (w, h, d, r, mat, seg = 2) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2)), mat);
const canvasTex = (w, h, draw, srgb = true) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
};
// extruded side profile: shape drawn in (z, y) (z forward = -), extruded across x by `width`, centred on x = 0
function sideExtrude(pts, width, bevel = 0.004, curve = 12, smooth = false) {
  const s = new THREE.Shape();
  if (smooth) { // closed spline through the points (organic grips)
    const c = new THREE.SplineCurve([...pts, pts[0]].map(([z, y]) => new THREE.Vector2(z, y)));
    c.getPoints(pts.length * 6).forEach((p, i) => (i ? s.lineTo(p.x, p.y) : s.moveTo(p.x, p.y)));
  } else pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: width - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: curve });
  geo.translate(0, 0, -(width - 2 * bevel) / 2);
  geo.rotateY(-Math.PI / 2); // shape x -> body z, extrusion -> across x
  geo.computeVertexNormals();
  return geo;
}
// flat ribbon (harness webbing) along a polyline; `up` = surface normal hint the strap lies on
function ribbon(points, width, up = new THREE.Vector3(0, 0, -1), thick = 0.004) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const n = 40, pos = [], idx = [], uv = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = curve.getPointAt(t), tg = curve.getTangentAt(t);
    const side = new THREE.Vector3().crossVectors(tg, up).normalize().multiplyScalar(width / 2);
    const nrm = new THREE.Vector3().crossVectors(side, tg).normalize().multiplyScalar(thick / 2);
    for (const [a, b] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      const v = p.clone().addScaledVector(side, a).addScaledVector(nrm, b);
      pos.push(v.x, v.y, v.z);
      uv.push((a + 1) / 2, t * curve.getLength() / width);
    }
    if (i < n) for (let k = 0; k < 4; k++) {
      const a0 = i * 4 + k, a1 = i * 4 + ((k + 1) % 4), b0 = a0 + 4, b1 = a1 + 4;
      idx.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

let MT = null;
export function partMats() {
  if (MT) return MT;
  const env = (m, k) => { m.envMapIntensity = k; return m; };
  // seat structure: dark grey anodised aluminium
  const seatGrey = env(new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.55, metalness: 0.55 }), 0.5);
  // cushions: sage-green flame-resistant fabric, quilted
  const quilt = canvasTex(256, 384, (x, w, h) => {
    x.fillStyle = '#3d4234'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? 0 : 255},${Math.random() < 0.5 ? 0 : 255},0,0.035)`; x.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
    x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 3;
    for (let px = 42; px < w; px += 86) { x.beginPath(); x.moveTo(px, 0); x.lineTo(px, h); x.stroke(); }
    for (let py = 64; py < h; py += 128) { x.beginPath(); x.moveTo(0, py); x.lineTo(w, py); x.stroke(); }
  });
  const cushion = env(new THREE.MeshStandardMaterial({ map: quilt, roughness: 0.97 }), 0.3);
  // harness webbing: woven sage with a stitched edge
  const webTex = canvasTex(64, 256, (x, w, h) => {
    x.fillStyle = '#545a45'; x.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) { x.fillStyle = `rgba(0,0,0,${0.08 + (y % 6 ? 0 : 0.06)})`; x.fillRect(0, y, w, 1); }
    x.strokeStyle = 'rgba(20,22,16,0.7)'; x.setLineDash([5, 4]); x.lineWidth = 2;
    for (const px of [6, w - 6]) { x.beginPath(); x.moveTo(px, 0); x.lineTo(px, h); x.stroke(); }
  });
  webTex.wrapS = webTex.wrapT = THREE.RepeatWrapping;
  const web = env(new THREE.MeshStandardMaterial({ map: webTex, roughness: 0.95, side: THREE.DoubleSide }), 0.3);
  const fitting = env(new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.25, metalness: 1 }), 0.8);
  const yellow = env(new THREE.MeshStandardMaterial({ color: 0xdcb01a, roughness: 0.45 }), 0.4);
  const black = env(new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.6, metalness: 0.2 }), 0.35);
  const grip = env(new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.78, metalness: 0.05 }), 0.35);
  const rubber = env(new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.95 }), 0.25);
  const steel = env(new THREE.MeshStandardMaterial({ color: 0x8d9196, roughness: 0.35, metalness: 0.95 }), 0.7);
  const worn = env(new THREE.MeshStandardMaterial({ color: 0x5d6064, roughness: 0.45, metalness: 0.85 }), 0.6);
  const green = env(new THREE.MeshStandardMaterial({ color: 0x2f7a2c, roughness: 0.4, metalness: 0.2 }), 0.5); // emergency oxygen bottle
  const red = env(new THREE.MeshStandardMaterial({ color: 0x8e1712, roughness: 0.45 }), 0.4);
  const btn = env(new THREE.MeshStandardMaterial({ color: 0x2a2c2f, roughness: 0.5, metalness: 0.2 }), 0.4);
  // canopy frame: black, with a row of round lightening holes (photo: Cope Taufan 081)
  const holeTex = canvasTex(2048, 64, (x, w, h) => {
    x.fillStyle = '#16181a'; x.fillRect(0, 0, w, h);
    for (let i = 24; i < w; i += 56) {
      const gr = x.createRadialGradient(i, 34, 4, i, 32, 15); gr.addColorStop(0, '#000'); gr.addColorStop(0.8, '#050505'); gr.addColorStop(1, '#2a2c2e');
      x.fillStyle = gr; x.beginPath(); x.arc(i, 32, 14, 0, Math.PI * 2); x.fill();
    }
  });
  const frameHoles = env(new THREE.MeshStandardMaterial({ map: holeTex, roughness: 0.7, metalness: 0.3 }), 0.35);
  const frame = env(new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.7, metalness: 0.3 }), 0.35);
  MT = { seatGrey, cushion, web, fitting, yellow, black, grip, rubber, steel, worn, green, red, btn, frameHoles, frame };
  return MT;
}

// yellow / black striped U handle in the y-z plane (radius r, tube t)
function stripedLoop(r, t, M, arc = Math.PI) {
  const g = new THREE.Group();
  const loop = new THREE.Mesh(new THREE.TorusGeometry(r, t, 10, 32, arc), M.yellow); g.add(loop);
  for (let i = 0; i < 6; i++) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(r, t * 1.05, 10, 3, arc / 16), M.black);
    band.rotation.z = (i + 0.5) * arc / 6.3; g.add(band);
  }
  return g;
}

// ---------------- ACES II ejection seat (seat frame: origin = seat pan centre bottom, faces -z, back leans +z) ----------------
export function acesSeat() {
  const M = partMats(), s = new THREE.Group();
  const BACK = -0.18; // back recline (rad)
  // bucket side plates: tall at the rear, cut down toward the front, with the handle guard at the front
  const sideGeo = sideExtrude([[0.2, 0.0], [-0.3, 0.0], [-0.32, 0.12], [-0.24, 0.2], [-0.05, 0.23], [0.12, 0.34], [0.22, 0.45], [0.22, 0.0]], 0.014, 0.003);
  for (const sx of [-1, 1]) {
    const sp = new THREE.Mesh(sideGeo, M.seatGrey); sp.position.x = sx * 0.215; s.add(sp);
    // lightening holes on the plates: dark discs
    for (const [z, y] of [[0.0, 0.12], [0.12, 0.2]]) { const h = new THREE.Mesh(new THREE.CircleGeometry(0.025, 20), M.black); h.position.set(sx * 0.2235, y, z); h.rotation.y = sx * Math.PI / 2; s.add(h); }
  }
  // survival kit / seat pan
  const kit = rbox(0.41, 0.11, 0.46, 0.02, M.seatGrey); kit.position.set(0, 0.055, -0.06); s.add(kit);
  const cush = rbox(0.38, 0.06, 0.42, 0.025, M.cushion, 3); cush.position.set(0, 0.135, -0.07); s.add(cush);
  // front edge of the pan: sloped thigh support
  const front = rbox(0.38, 0.05, 0.08, 0.02, M.cushion, 3); front.position.set(0, 0.15, -0.27); front.rotation.x = 0.25; s.add(front);
  // seat back structure + cushion (leaning back)
  const back = new THREE.Group(); back.position.set(0, 0.12, 0.17); back.rotation.x = BACK; s.add(back);
  const bframe = rbox(0.42, 0.82, 0.08, 0.02, M.seatGrey); bframe.position.set(0, 0.41, 0.05); back.add(bframe);
  const bcush = rbox(0.35, 0.62, 0.06, 0.025, M.cushion, 3); bcush.position.set(0, 0.36, -0.015); back.add(bcush);
  // lumbar pad + side bolsters
  const lumb = rbox(0.33, 0.12, 0.04, 0.018, M.cushion, 3); lumb.position.set(0, 0.12, -0.05); back.add(lumb);
  for (const sx of [-1, 1]) { const bol = rbox(0.04, 0.55, 0.07, 0.015, M.seatGrey); bol.position.set(sx * 0.195, 0.4, -0.01); back.add(bol); }
  // catapult guide rails behind the back + the rocket catapult tube
  for (const sx of [-1, 1]) { const rail = rbox(0.03, 1.05, 0.035, 0.006, M.worn); rail.position.set(sx * 0.15, 0.5, 0.11); back.add(rail); }
  const cat = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 18), M.steel); cat.position.set(0, 0.45, 0.13); back.add(cat);
  // headbox (parachute container): rounded top, slightly narrower than the back, headrest pad in front
  const hb = new THREE.Shape();
  hb.moveTo(-0.17, 0); hb.lineTo(0.17, 0); hb.lineTo(0.165, 0.2); hb.quadraticCurveTo(0.16, 0.3, 0.07, 0.31); hb.lineTo(-0.07, 0.31); hb.quadraticCurveTo(-0.16, 0.3, -0.165, 0.2); hb.closePath();
  const hbGeo = new THREE.ExtrudeGeometry(hb, { depth: 0.2, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 14 });
  hbGeo.translate(0, 0, -0.1);
  const head = new THREE.Mesh(hbGeo, M.seatGrey); head.position.set(0, 0.83, 0.03); back.add(head);
  const pad = rbox(0.2, 0.13, 0.05, 0.022, M.cushion, 3); pad.position.set(0, 0.9, -0.085); back.add(pad);
  // DANGER placards on the headbox front corners + the parachute riser covers (green webbing) over the shoulders
  const plac = canvasTex(256, 160, (x, w, h) => {
    x.fillStyle = '#e9e8e2'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#c3221a'; x.beginPath(); x.moveTo(w / 2, 12); x.lineTo(w - 22, h - 46); x.lineTo(22, h - 46); x.closePath(); x.fill();
    x.fillStyle = '#fff'; x.font = `700 30px ${FONT}`; x.textAlign = 'center'; x.fillText('DANGER', w / 2, h - 66);
    x.fillStyle = '#111'; x.font = `700 24px ${FONT}`; x.fillText('EJECTION SEAT', w / 2, h - 16);
  });
  const pm = new THREE.MeshStandardMaterial({ map: plac, roughness: 0.6 });
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.047), pm); p.position.set(sx * 0.11, 1.0, -0.1135); p.rotation.y = Math.PI; back.add(p);
    const riser = rbox(0.05, 0.2, 0.03, 0.01, M.web); riser.position.set(sx * 0.085, 0.76, -0.06); back.add(riser);
  }
  // emergency oxygen bottle (green) on the left of the back, with its hose
  const bottle = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.2, 6, 14), M.green); bottle.position.set(-0.245, 0.62, 0.06); bottle.rotation.z = 0.12; back.add(bottle);
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 10), M.steel); valve.position.set(-0.258, 0.76, 0.06); back.add(valve);
  // harness: shoulder straps from the inertia reel (headbox bottom) down the back cushion, lap belts, koch fittings
  const reel = rbox(0.12, 0.04, 0.05, 0.01, M.black); reel.position.set(0, 0.8, -0.04); back.add(reel);
  const fwd = new THREE.Vector3(0, 0, -1);
  for (const sx of [-1, 1]) {
    const sh = new THREE.Mesh(ribbon([[sx * 0.05, 0.78, -0.05], [sx * 0.07, 0.6, -0.055], [sx * 0.09, 0.35, -0.055], [sx * 0.1, 0.12, -0.06], [sx * 0.1, 0.0, -0.09]], 0.044, fwd), M.web);
    back.add(sh);
    // lap belt from the side of the pan to the buckle at the front
    const lap = new THREE.Mesh(ribbon([[sx * 0.2, 0.17, 0.08], [sx * 0.17, 0.175, -0.02], [sx * 0.1, 0.18, -0.12], [sx * 0.04, 0.185, -0.17]], 0.044, new THREE.Vector3(0, 1, 0)), M.web);
    s.add(lap);
    const koch = rbox(0.04, 0.012, 0.03, 0.005, M.fitting); koch.position.set(sx * 0.085, 0.19, -0.115); s.add(koch);
    // side ejection handles at the front of the pan (photo: yellow / black "PULL TO EJECT")
    const h = stripedLoop(0.04, 0.008, M, Math.PI); h.rotation.y = Math.PI / 2; h.position.set(sx * 0.2, 0.19, -0.24); s.add(h);
    // leg restraint garter snubbers at the front corners
    const snub = rbox(0.03, 0.04, 0.025, 0.006, M.black); snub.position.set(sx * 0.17, 0.08, -0.31); s.add(snub);
  }
  // negative-g strap and the quick-release buckle
  const ng = new THREE.Mesh(ribbon([[0, 0.12, -0.3], [0, 0.17, -0.25], [0, 0.185, -0.19]], 0.04, new THREE.Vector3(0, 0.6, -0.8).normalize()), M.web); s.add(ng);
  const buckle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 24), M.fitting); buckle.position.set(0, 0.195, -0.17); s.add(buckle);
  const bface = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.004, 20), M.black); bface.position.set(0, 0.203, -0.17); s.add(bface);
  // seat adjust switch + the manual override handle on the right side of the pan
  const ovr = rbox(0.018, 0.05, 0.03, 0.006, M.red); ovr.position.set(0.232, 0.08, 0.1); s.add(ovr);
  return s;
}

// ---------------- side stick (mount on the right console deck; returns { mount, stick }) ----------------
export function sideStick() {
  const M = partMats(), mount = new THREE.Group();
  const plate = rbox(0.09, 0.006, 0.11, 0.004, M.black); plate.position.y = 0.003; mount.add(plate);
  for (const [x, z] of [[-0.037, -0.047], [0.037, -0.047], [-0.037, 0.047], [0.037, 0.047]]) {
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.002, 12), M.worn); sc.position.set(x, 0.007, z); mount.add(sc);
  }
  // corrugated rubber gaiter
  const prof = [];
  for (let i = 0; i <= 10; i++) { const y = i * 0.0028; prof.push(new THREE.Vector2(0.028 - i * 0.0011 + (i % 2 ? 0.0025 : 0), y)); }
  prof.push(new THREE.Vector2(0.0, 0.028));
  const boot = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), M.rubber); boot.position.y = 0.006; mount.add(boot);
  const stick = new THREE.Group(); stick.position.y = 0.02; mount.add(stick);
  // grip: ergonomic side profile (finger grooves at the front, palm swell at the back) extruded + bevelled
  const gp = [[0.026, 0.0], [-0.018, 0.0], [-0.022, 0.018], [-0.027, 0.028], [-0.022, 0.038], [-0.028, 0.05], [-0.023, 0.061], [-0.029, 0.074], [-0.026, 0.092],
    [-0.031, 0.11], [-0.028, 0.124], [-0.012, 0.13], [0.012, 0.128], [0.026, 0.118], [0.034, 0.095], [0.036, 0.06], [0.031, 0.03]];
  const gGeo = sideExtrude(gp, 0.04, 0.009, 10, true);
  const g = new THREE.Mesh(gGeo, M.grip); g.rotation.x = -0.12; stick.add(g);
  // head: hats + buttons (trim hat on top, weapon release (red) top-left, castle switch on the thumb side, trigger, paddle)
  const head = new THREE.Group(); head.position.set(0, 0.125, 0.0); head.rotation.x = -0.12; stick.add(head);
  const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0065, 0.009, 12), M.worn); trim.position.set(0.004, 0.009, 0.004); head.add(trim);
  const pickle = rbox(0.012, 0.007, 0.012, 0.003, M.red); pickle.position.set(-0.012, 0.007, -0.006); head.add(pickle);
  const castle = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.008, 10), M.btn); castle.rotation.z = Math.PI / 2; castle.position.set(-0.024, -0.012, 0.004); head.add(castle);
  const nws = rbox(0.009, 0.009, 0.006, 0.002, M.btn); nws.position.set(-0.023, -0.03, 0.012); head.add(nws);
  const trig = sideExtrude([[0.0, 0.0], [-0.012, -0.004], [-0.014, -0.022], [-0.006, -0.03], [0.0, -0.02]], 0.014, 0.002, 6);
  const tr = new THREE.Mesh(trig, M.btn); tr.position.set(0, -0.02, -0.028); head.add(tr);
  const paddle = rbox(0.012, 0.004, 0.026, 0.0015, M.worn); paddle.position.set(0.0, -0.105, -0.024); paddle.rotation.x = 0.3; head.add(paddle);
  return { mount, stick };
}

// ---------------- throttle grip (inboard = the right grip with most of the HOTAS switches) ----------------
export function throttleGrip(inboard) {
  const M = partMats(), t = new THREE.Group();
  // lever arm out of the quadrant slot
  const arm = rbox(0.01, 0.055, 0.016, 0.003, M.worn); arm.position.y = 0.024; t.add(arm);
  // grip: boxy F-22 throttle head, thumb shelf on the inboard side
  const prof = [[0.028, 0.0], [-0.02, 0.0], [-0.034, 0.03], [-0.04, 0.062], [-0.032, 0.088], [-0.012, 0.102], [0.016, 0.1], [0.034, 0.084], [0.038, 0.05], [0.034, 0.02]];
  const geo = sideExtrude(prof, 0.036, 0.007, 10, true);
  const head = new THREE.Mesh(geo, M.grip); head.position.y = 0.045; t.add(head);
  const sx = inboard ? 1 : -1; // inboard face (toward the pilot's centre line) = +x for the left-console grips
  const face = new THREE.Group(); face.position.set(sx * 0.021, 0.045, 0); t.add(face);
  const B = (w, h, d, mat, x, y, z) => { const b = rbox(w, h, d, Math.min(w, h, d) * 0.3, mat); b.position.set(x, y, z); face.add(b); return b; };
  if (inboard) {
    B(0.006, 0.014, 0.016, M.btn, 0.001, 0.07, -0.012); // speedbrake slide
    const slew = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.005, 14), M.rubber); slew.rotation.z = Math.PI / 2; slew.position.set(0.002, 0.052, 0.006); face.add(slew); // cursor slew
    B(0.006, 0.01, 0.01, M.btn, 0.0, 0.085, 0.012); // mic switch
    B(0.006, 0.008, 0.012, M.red, 0.0, 0.034, -0.02); // chaff / flare
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.007, 10), M.worn); hat.position.set(-sx * 0.012, 0.103, -0.008); t.add(hat);
  } else {
    B(0.006, 0.01, 0.014, M.btn, 0.0, 0.07, -0.008); // radar mode
    B(0.006, 0.008, 0.008, M.btn, 0.0, 0.05, 0.012); // uncage
  }
  // finger lift (AB / cutoff) at the front
  const lift = rbox(0.022, 0.006, 0.01, 0.002, M.worn); lift.position.set(0, 0.06, -0.044); t.add(lift);
  return t;
}

// quadrant cover with two slots and IDLE / MIL / AB detent marks (length along z)
export function throttleQuadrant(len) {
  const M = partMats(), q = new THREE.Group();
  const lab = canvasTex(256, 1024, (x, w, h) => {
    x.fillStyle = '#141618'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#050505'; for (const cx of [86, 170]) x.fillRect(cx - 10, 40, 20, h - 80);
    x.font = `600 34px ${FONT}`; x.textAlign = 'left'; x.fillStyle = '#e3e6e0';
    const mark = (y, t, c = '#e3e6e0') => { x.fillStyle = c; x.fillRect(60, y - 2, 140, 4); x.fillText(t, 204, y + 12); };
    mark(h * 0.82, 'IDLE'); mark(h * 0.38, 'MIL'); mark(h * 0.14, 'AB', '#ffcf4a');
    x.fillStyle = '#e3e6e0'; x.font = `600 26px ${FONT}`; x.fillText('OFF', 18, h * 0.95);
  });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(0.06, len), new THREE.MeshStandardMaterial({ map: lab, roughness: 0.8, metalness: 0.1 }));
  top.rotation.x = -Math.PI / 2; top.position.y = 0.0015; q.add(top);
  const rimL = rbox(0.006, 0.012, len, 0.002, M.black); rimL.position.set(-0.033, 0.004, 0); q.add(rimL);
  const rimR = rimL.clone(); rimR.position.x = 0.033; q.add(rimR);
  return q;
}

// ---------------- rudder pedal with toe brake (pivot at the top of the arm) ----------------
export function pedal() {
  const M = partMats(), g = new THREE.Group();
  const arm = rbox(0.018, 0.17, 0.02, 0.006, M.worn); arm.position.set(0, -0.085, 0); g.add(arm);
  const pad = new THREE.Group(); pad.position.set(0, -0.17, -0.02); pad.rotation.x = -0.5; g.add(pad);
  const plate = rbox(0.1, 0.16, 0.02, 0.008, M.black); pad.add(plate);
  for (let i = 0; i < 6; i++) { const r = rbox(0.086, 0.006, 0.006, 0.002, M.rubber); r.position.set(0, -0.06 + i * 0.022, -0.012); pad.add(r); }
  const toe = rbox(0.1, 0.045, 0.024, 0.008, M.worn); toe.position.set(0, 0.095, -0.004); pad.add(toe);
  const heel = rbox(0.06, 0.025, 0.03, 0.008, M.black); heel.position.set(0, -0.09, -0.015); pad.add(heel);
  return g;
}

// ---------------- canopy frame (in the cockpit frame: eye at the origin; attached to the canopy hinge by aircraft.js) ----------------
export function canopyFrame() {
  const M = partMats(), g = new THREE.Group();
  g.name = 'canopy-frame';
  // lower frame rails along both sides (the dark strip with the row of holes under the transparency)
  for (const sx of [-1, 1]) {
    const len = 1.55;
    const rail = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.045), M.frameHoles);
    rail.rotation.y = sx * Math.PI / 2; rail.position.set(sx * 0.425, -0.33, 0.07);
    if (sx < 0) rail.scale.x = -1;
    g.add(rail);
    const lip = rbox(0.022, 0.012, len, 0.004, M.frame); lip.position.set(sx * 0.432, -0.36, 0.07); g.add(lip);
    const top = rbox(0.016, 0.008, len, 0.003, M.frame); top.position.set(sx * 0.43, -0.306, 0.07); g.add(top);
    // grab handles (D-shaped) on the frame beside the HUD and behind the pilot (photo: Fini-flight 216)
    for (const z of [-0.45, 0.42]) {
      const hgrp = new THREE.Group(); hgrp.position.set(sx * 0.405, -0.27, z); g.add(hgrp);
      const bar = rbox(0.012, 0.012, 0.11, 0.005, M.black); bar.position.x = -sx * 0.025; hgrp.add(bar);
      for (const dz of [-0.05, 0.05]) { const leg = rbox(0.03, 0.012, 0.012, 0.004, M.black); leg.position.set(-sx * 0.012, 0, dz); hgrp.add(leg); }
    }
  }
  // aft bow: the frame arch behind the headbox where the transparency meets the canopy aft section
  const pts = [];
  for (let i = 0; i <= 24; i++) { const a = Math.PI * (i / 24); pts.push(new THREE.Vector3(Math.cos(a) * 0.4, -0.34 + Math.sin(a) * 0.47, 0.9)); }
  const arch = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.018, 8), M.frame);
  arch.scale.set(1, 1, 1); g.add(arch);
  // canopy position / lock indicator block on the bow
  const lock = rbox(0.05, 0.025, 0.03, 0.006, M.black); lock.position.set(0, 0.11, 0.88); g.add(lock);
  return g;
}

// ---------------- HUD combiner bracket (in the HUD unit frame of cockpit.js _glareshield) ----------------
export function hudBracket(w, h, tilt) {
  const M = partMats(), g = new THREE.Group();
  // two machined side posts with lightening slots, pivot knuckles at the combiner base
  for (const sx of [-1, 1]) {
    const post = new THREE.Shape();
    post.moveTo(-0.012, 0); post.lineTo(0.012, 0); post.lineTo(0.009, 0.075); post.quadraticCurveTo(0, 0.085, -0.009, 0.075); post.closePath();
    post.holes.push(new THREE.Path(new THREE.Shape().absarc(0, 0.045, 0.0045, 0, Math.PI * 2, true).getPoints(16)));
    const pg = new THREE.ExtrudeGeometry(post, { depth: 0.008, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 2 });
    pg.rotateY(Math.PI / 2);
    const p = new THREE.Mesh(pg, M.black); p.position.set(sx * (w / 2 + 0.008), 0.03, 0.05); g.add(p);
    const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.016, 16), M.worn); knuckle.rotation.z = Math.PI / 2; knuckle.position.set(sx * (w / 2 + 0.006), 0.105, 0.058); g.add(knuckle);
  }
  // heavy base bar + light top edge of the combiner frame (the glass frame itself stays in cockpit.js)
  const base = rbox(w + 0.03, 0.016, 0.018, 0.005, M.black); base.position.set(0, 0.052, 0.055); g.add(base);
  void h; void tilt;
  return g;
}
