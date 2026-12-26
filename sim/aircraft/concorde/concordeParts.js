// Concorde flight deck: replacement / re-dressed parts over the FlightGear pit (G-BOAD / G-BOAG photos,
// _dbg/concorderef). Runs once after ConcordeLook.restyle and before the FG animation rig, so every part stays on
// its FG node (yoke roll / pitch pivots, pedal travel, seat stow) and moves exactly like the original.
//   - yokes: the FG "Y" of grey tubes -> the real ram's-horn handwheel (gloss-black horns sweeping out and up from a
//     centre boss, dark textured grips, trim rocker + red A/P disconnect at the grip tops, metal Concorde badge plate)
//   - control columns: dark charcoal (texture kept), rubber boot at the floor
//   - rudder pedals: dark metal with the FG tread pattern, no more white
//   - crew seats: grey houndstooth fabric cushions with dark grey-green leather bolsters / sides
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const flat = (g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; };

function std(world, o) {
  const m = new THREE.MeshStandardMaterial(o);
  m.userData.noWorld = true;
  world?.setupMaterial?.(m);
  return m;
}

// grey houndstooth crew-seat cloth (tile ~3 cm)
function fabricTex() {
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  const img = x.createImageData(S, S);
  // classic houndstooth on an 8-px unit: checks + diagonal teeth
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = i % 8, v = j % 8, cu = (i >> 2) & 1, cv = (j >> 2) & 1;
    let dark = cu === cv ? cu : (u + v) % 4 < 2 ? 1 : 0;
    const n = (Math.random() - 0.5) * 18;
    const b = dark ? 88 : 138;
    const k = (j * S + i) * 4;
    img.data[k] = b + n; img.data[k + 1] = b + 2 + n; img.data[k + 2] = b - 2 + n; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// rudder pedal: dark metal with horizontal rubber ribs (tile 5 cm)
function treadTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#3a3c3f'; x.fillRect(0, 0, 32, 32);
  for (let j = 0; j < 32; j += 8) { x.fillStyle = '#141516'; x.fillRect(0, j, 32, 5); x.fillStyle = '#26282a'; x.fillRect(0, j + 5, 32, 1); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// grip rubber: fine knurl bump
function knurlTex() {
  const S = 32, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  const img = x.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const v = 128 + 90 * Math.sin((i / S) * Math.PI * 8) * Math.sin((j / S) * Math.PI * 8) + (Math.random() - 0.5) * 20;
    const k = (j * S + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Concorde badge plate (white delta silhouette on dark blue, like the yoke-boss plate)
function badgeTex() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#1b2433'; x.fillRect(0, 0, 128, 64);
  x.strokeStyle = '#9aa3ad'; x.lineWidth = 3; x.strokeRect(2, 2, 124, 60);
  x.fillStyle = '#d9dde2';
  x.beginPath(); // ogival delta seen from above, nose left
  x.moveTo(14, 32); x.quadraticCurveTo(60, 27, 80, 14); x.lineTo(100, 12); x.lineTo(104, 30); x.lineTo(116, 31);
  x.lineTo(116, 33); x.lineTo(104, 34); x.lineTo(100, 52); x.lineTo(80, 50); x.quadraticCurveTo(60, 37, 14, 32);
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// one yoke in the hub frame (x right, y up, z aft toward the pilot), metres
function yokeGeos() {
  const paint = [], grip = [], boss = [], metal = [], red = [], badge = [];
  for (const s of [-1, 1]) {
    const P = (x, y, z) => new THREE.Vector3(s * x, y, z);
    const arm = new THREE.CatmullRomCurve3([P(0.04, 0.0, 0.0), P(0.095, 0.004, 0.008), P(0.145, 0.026, 0.018), P(0.176, 0.072, 0.028), P(0.188, 0.128, 0.034), P(0.183, 0.182, 0.036)], false, 'centripetal');
    paint.push(new THREE.TubeGeometry(arm, 40, 0.0155, 14, false));
    // grip sleeve over the upper horn
    const pts = [];
    for (let k = 0; k <= 16; k++) pts.push(arm.getPoint(0.6 + (0.38 * k) / 16));
    const gc = new THREE.CatmullRomCurve3(pts);
    const gr = new THREE.TubeGeometry(gc, 24, 0.0205, 16, false);
    grip.push(gr);
    // grip end cap + the ferrule where the grip starts
    const tip = arm.getPoint(0.985), tan = arm.getTangent(0.985);
    const cap = new THREE.SphereGeometry(0.0205, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan)).translate(tip.x, tip.y, tip.z);
    grip.push(cap);
    const f0 = arm.getPoint(0.6), ft = arm.getTangent(0.6);
    const fer = new THREE.CylinderGeometry(0.0215, 0.0215, 0.008, 16);
    fer.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), ft)).translate(f0.x, f0.y, f0.z);
    metal.push(fer);
    // trim rocker on the grip top (inboard / aft face) and the red A/P disconnect on the outboard face
    const t2 = arm.getPoint(0.93);
    const rock = new RoundedBoxGeometry(0.014, 0.02, 0.012, 2, 0.003);
    rock.translate(t2.x - s * 0.012, t2.y, t2.z + 0.017);
    boss.push(rock);
    const ap = new THREE.CylinderGeometry(0.0065, 0.0065, 0.008, 14);
    ap.rotateZ(Math.PI / 2).translate(t2.x + s * 0.021, t2.y - 0.012, t2.z + 0.004);
    red.push(ap);
  }
  // centre boss (where the horns meet the column) + its rim
  const b = new RoundedBoxGeometry(0.115, 0.07, 0.062, 3, 0.014);
  b.translate(0, 0.004, 0.0);
  boss.push(b);
  const rim = new RoundedBoxGeometry(0.07, 0.038, 0.006, 2, 0.002);
  rim.translate(0, 0.006, 0.032);
  metal.push(rim);
  const pl = new THREE.PlaneGeometry(0.06, 0.03);
  pl.translate(0, 0.006, 0.0355);
  badge.push(pl);
  // hub collar onto the column
  const col = new THREE.CylinderGeometry(0.03, 0.034, 0.05, 20);
  col.translate(0, -0.05, -0.006);
  paint.push(col);
  const m = (a) => mergeGeometries(a.map(flat), false);
  return { paint: m(paint), grip: m(grip), boss: m(boss), metal: m(metal), red: m(red), badge: m(badge) };
}

// triangles of a mesh (pit frame) -> leather sides vs fabric faces, box-projected UVs (1 tile = 3 cm)
function splitSeat(geo, toM) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const P = g.attributes.position, n = P.count;
  const uv = new Float32Array(n * 2), side = new Uint8Array(n / 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), N = new THREE.Vector3();
  const w = [a, b, c];
  for (let t = 0; t < n / 3; t++) {
    for (let k = 0; k < 3; k++) w[k].fromBufferAttribute(P, 3 * t + k).applyMatrix4(toM);
    N.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize();
    const ax = Math.abs(N.x), ay = Math.abs(N.y), az = Math.abs(N.z);
    side[t] = ax > 0.62 ? 1 : 0;
    for (let k = 0; k < 3; k++) {
      const v = w[k], i = 3 * t + k;
      const [u, vv] = ax >= ay && ax >= az ? [v.z, v.y] : ay >= az ? [v.x, v.z] : [v.x, v.y];
      uv[2 * i] = u / 0.018; uv[2 * i + 1] = vv / 0.018;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const pick = (want) => {
    const out = new THREE.BufferGeometry();
    for (const [k, at] of Object.entries(g.attributes)) {
      const sz = at.itemSize, src = at.array, dst = [];
      for (let t = 0; t < side.length; t++) if (side[t] === want) for (let q = 0; q < 3 * sz; q++) dst.push(src[(3 * t) * sz + q]);
      out.setAttribute(k, new THREE.BufferAttribute(new Float32Array(dst), sz));
    }
    return out.attributes.position.count ? out : null;
  };
  return { fabric: pick(0), leather: pick(1) };
}

export function dressDeck(m, { world, look } = {}) {
  m.updateMatrixWorld(true);
  const toPit = new THREE.Matrix4().copy(m.matrixWorld).invert();
  const knurl = knurlTex();
  const M = {
    paint: std(world, { color: 0x0c0d0f, roughness: 0.3, metalness: 0.2, name: 'yoke-paint' }),
    grip: std(world, { color: 0x151617, roughness: 0.82, metalness: 0, bumpMap: knurl, bumpScale: 0.6, name: 'yoke-grip' }),
    boss: std(world, { color: 0x24272b, roughness: 0.5, metalness: 0.3, name: 'yoke-boss' }),
    metal: std(world, { color: 0x50555b, roughness: 0.38, metalness: 0.8, name: 'yoke-metal' }),
    red: std(world, { color: 0x8c1712, roughness: 0.45, metalness: 0, name: 'yoke-red' }),
    badge: std(world, { map: badgeTex(), roughness: 0.4, metalness: 0.3, name: 'yoke-badge' }),
    boot: std(world, { color: 0x161718, roughness: 0.92, metalness: 0, name: 'column-boot' }),
    fabric: std(world, { map: fabricTex(), color: 0x9a9c96, roughness: 0.95, metalness: 0, name: 'seat-fabric' }),
    pedal: std(world, { map: treadTex(), color: 0x6a6d72, roughness: 0.7, metalness: 0.35, side: THREE.DoubleSide, name: 'pedal' }),
    leather: std(world, { color: 0x3b3f3a, roughness: 0.58, metalness: 0, name: 'seat-leather' }),
  };
  knurl.repeat.set(1, 1);
  const Y = yokeGeos();
  // FG atlas material clones (keep the texture detail, retinted)
  const tint = new Map();
  const retint = (mat, key, f) => {
    const k = mat.uuid + key;
    if (tint.has(k)) return tint.get(k);
    const c = mat.clone();
    f(c);
    if (c.emissive) c.emissive.setRGB(0, 0, 0); // FG emission made the pedals glow white in daylight
    c.emissiveMap = null;
    look?._patch?.(c, false);
    c.userData.role = key;
    world?.setupMaterial?.(c);
    tint.set(k, c);
    return c;
  };
  const jobs = [];
  m.traverse((o) => {
    if (!o.isMesh) return;
    const ud = o.userData || {}, pu = o.parent?.userData || {};
    jobs.push({ o, inst: ud.inst || pu.inst || '', obj: ud.obj || pu.obj || '' });
  });
  const local = (o) => new THREE.Matrix4().multiplyMatrices(toPit, o.matrixWorld);
  let nY = 0, nS = 0;
  for (const { o, inst, obj } of jobs) {
    const toM = local(o), back = toM.clone().invert();
    if (/^(Captain|Copilot) Yoke$/.test(inst) && obj === 'Yoke') {
      // hub on the FG roll axis (captain x -0.446 / F-O 0.458, y 0.941), just aft of the column top
      const xc = /Captain/.test(inst) ? -0.4465 : 0.4575;
      const at = new THREE.Matrix4().makeTranslation(xc, 0.962, -23.40);
      const tr = new THREE.Matrix4().multiplyMatrices(back, at);
      o.geometry = Y.paint.clone().applyMatrix4(tr);
      o.material = M.paint;
      for (const k of ['grip', 'boss', 'metal', 'red', 'badge']) {
        const c = new THREE.Mesh(Y[k].clone().applyMatrix4(tr), M[k]);
        c.name = 'yoke-' + k;
        c.userData = { inst, obj: 'Yoke' };
        o.add(c);
      }
      nY++;
    } else if (/^(Captain|Copilot) Yoke$/.test(inst) && obj === 'Pillar') {
      o.material = retint(o.material, 'column', (c) => { c.color.multiplyScalar(0.2); c.roughness = 0.55; c.metalness = 0.25; });
    } else if (/^(Captain|Copilot) Yoke$/.test(inst) && obj === 'Bellows') {
      o.material = M.boot;
    } else if (inst === 'Pedals') {
      // the FG atlas patch is a white grille: dark painted metal with ribbed rubber treads instead (box-projected)
      const g = o.geometry = o.geometry.clone();
      const P = g.attributes.position, uv = new Float32Array(P.count * 2), v = new THREE.Vector3();
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(toM); uv[2 * i] = v.x / 0.05; uv[2 * i + 1] = (v.y + v.z * 0.3) / 0.05; }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      o.material = M.pedal;
    } else if (/Seat$/.test(inst) && /^Seat/.test(obj)) {
      const sp = splitSeat(o.geometry, toM);
      if (!sp.fabric && !sp.leather) continue;
      o.geometry = sp.fabric || sp.leather;
      o.material = sp.fabric ? M.fabric : M.leather;
      if (sp.fabric && sp.leather) {
        const c = new THREE.Mesh(sp.leather, M.leather);
        c.name = 'seat-leather';
        c.userData = { inst, obj };
        o.add(c);
      }
      nS++;
    } else if (inst === 'Trim Cylinder' && obj !== 'PitchTrimIndex') {
      // pale FG trim wheels / drum -> the pedestal's dark slate (photos)
      o.material = retint(o.material, 'trim', (c) => { c.color.multiplyScalar(0.16); c.roughness = 0.6; });
    } else if (inst === 'Throttle Cylinder' && obj === 'ThrottleBase') {
      o.material = retint(o.material, 'thrbase', (c) => { c.color.multiplyScalar(0.35); });
    } else if (!inst && o.material?.name === 'atlas1' && o.geometry.attributes.color) {
      // static shell: the rudder pedal boxes in both footwells were white (vertex colours) -> mid grey
      const g = o.geometry, P = g.attributes.position, C = g.attributes.color, v = new THREE.Vector3();
      let hit = 0;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(toM);
        if (Math.abs(v.x) < 0.18 || Math.abs(v.x) > 0.75 || v.y < 0.2 || v.y > 0.8 || v.z < -24.0 || v.z > -23.55) continue;
        if (!hit++) o.geometry = g; // (in place: the shell mesh is unique)
        C.setXYZ(i, C.getX(i) * 0.3, C.getY(i) * 0.31, C.getZ(i) * 0.33);
      }
      if (hit) C.needsUpdate = true;
    } else if (/Seat$/.test(inst) && /^(Armrest|Boggie)/.test(obj)) {
      o.material = retint(o.material, 'seatframe', (c) => { c.color.setRGB(0.3, 0.32, 0.31); c.vertexColors = false; c.roughness = 0.6; });
    }
  }
  return { yokes: nY, seats: nS };
}
