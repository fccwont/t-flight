// Pushback for the Learjet (Shift+P): a towbarless tug backs up to the aircraft, takes the nose wheel into its rear
// cradle and clamps it, the pilot releases the parking brake, the tug pushes the aircraft back while Q/E (rudder input)
// swing the tail left / right (the tug's heading turns the nose wheel), Shift+P again stops it; once the parking brake is
// set the clamps open and the tug drives away.
// Physics: fm.tow = { steer, speed } (flight/fdm.js _tires): nose wheel angle + the tug's force at the nose axle.
// Visual: the Sketchfab towbarless tug (glb), placed from the nose wheel contact point every frame; if it cannot be
// loaded, a procedural towbar tug + towbar is used instead.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Towbarless tug: Sketchfab "Towing Tractor" by Swissport Academy, CC-BY-4.0 (assets/models/tug_towbarless-LICENSE.txt),
// packed by tools/pack_glb.py (textures ≤ 2K, yellow body stripes repainted white). Model space: metres, +Z = cab end,
// the nose wheel cradle (between the two clamps) at x −0.5, z −3.32. The procedural towbar tug below is the fallback.
const TUG_URL = new URL('../../../assets/models/tug_towbarless.glb', import.meta.url).href;
const CRADLE = { x: -0.5, z: -3.32 };

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const ease = (t) => t * t * (3 - 2 * t);
const BAR = 3.6; // towbar length (nose axle → tug hitch), m: keeps the tug's cab clear of the radome
const HALF = 2.46; // tug centre → front hitch (tow jaw), m
const SPEED = 1.3; // push speed, m/s (≈ 2.5 kt, walking pace)
const STEER_MAX = 60 * DEG; // towbar / nose wheel angle at full rudder input
const SHEAR = 2.2; // forward speed (m/s) that shears the towbar shear pin

export class Pushback {
  constructor({ scene, fm, world, message }) {
    Object.assign(this, { scene, fm, world, message });
    this.state = 'idle';
    this.t = 0;
    this.steer = 0;
    this.speed = 0;
    this.roll = 0; // wheel spin angle
    this._prev = new THREE.Vector3();
    this._build();
    this.towbarless = false;
    this._loadModel();
  }

  get active() { return this.state !== 'idle'; }

  reset() {
    this.state = 'idle';
    this.fm.tow = null;
    this.tug.visible = this.bar.visible = false;
  }

  // ---------- tug model: conventional towbar tug (KLM / TLD style) in white. Front = −Z (faces the aircraft),
  // origin on the ground under the centre. Body = side profile with real wheel-arch cut-outs, extruded across the
  // width with rounded edges; offset cab with tinted glass at the front; black bumpers, skirts, machinery deck. ----------
  _build() {
    const setup = (m) => (this.world?.setupMaterial?.(m), m);
    const std = (o) => setup(new THREE.MeshStandardMaterial(o));
    const paint = setup(new THREE.MeshPhysicalMaterial({ color: 0xf4f5f6, roughness: 0.32, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.12 }));
    const black = std({ color: 0x141518, roughness: 0.7, metalness: 0.1 });
    const rubber = std({ color: 0x0c0c0d, roughness: 0.95 });
    const linerMat = std({ color: 0x101113, roughness: 0.9, side: THREE.DoubleSide });
    const steel = std({ color: 0xa9adb3, roughness: 0.3, metalness: 0.9 });
    const rim = std({ color: 0x5a5e64, roughness: 0.45, metalness: 0.7 });
    const glass = setup(new THREE.MeshPhysicalMaterial({ color: 0x0a1016, roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.4, clearcoat: 1 }));
    const tex = (w, h, draw) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    };
    const chevrons = std({ roughness: 0.6, map: tex(512, 64, (g, w, h) => {
      g.fillStyle = '#f2c200'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#111';
      for (let x = -64; x < w + 64; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 64, 0); g.lineTo(x + 32, 0); g.fill(); }
    }) });
    const grille = std({ roughness: 0.6, metalness: 0.3, map: tex(256, 128, (g, w, h) => {
      g.fillStyle = '#1b1c1f'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#050505';
      for (let y = 8; y < h - 8; y += 12) g.fillRect(8, y, w - 16, 6);
    }) });
    const decal = new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      map: tex(1024, 256, (g, w, h) => {
        g.fillStyle = '#1f2a36'; g.fillRect(0, h * 0.70, w, 10);
        g.fillStyle = '#c8102e'; g.fillRect(0, h * 0.70 + 14, w, 5);
        g.fillStyle = '#1f2a36'; g.font = 'bold 92px Arial, Helvetica, sans-serif'; g.textBaseline = 'middle';
        g.fillText('TG 07', 40, h * 0.36);
        g.font = 'bold 34px Arial, Helvetica, sans-serif'; g.fillStyle = '#56606b';
        g.fillText('XTEN GROUND SERVICES', 380, h * 0.40);
      }) });
    setup(decal);
    this.beaconMat = new THREE.MeshStandardMaterial({ color: 0x5a2a00, emissive: 0xff8a00, emissiveIntensity: 0, roughness: 0.25, transparent: true, opacity: 0.9 });
    const head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 2.2, roughness: 0.1 });
    const tail = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a10, emissiveIntensity: 1.2, roughness: 0.2 });

    const tug = (this.tug = new THREE.Group());
    const add = (geo, mat, x, y, z, parent = tug) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    // side profile (u = z, v = y) extruded across x: shape x → z, extrude → x (centred)
    const across = (shape, width, bevel = 0.05) => {
      const g = new THREE.ExtrudeGeometry(shape, { depth: width - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 20 });
      g.rotateY(-Math.PI / 2);
      g.translate(width / 2 - bevel, 0, 0);
      return g;
    };
    const W = 2.1, AR = 0.58, AY = 0.3, AZ = 1.32; // width, wheel-arch radius / centre height / centre ±z
    // main body with the two wheel arches cut out of the lower edge
    const body = new THREE.Shape();
    body.moveTo(2.12, 0.3);
    body.lineTo(2.22, 0.45);
    body.lineTo(2.22, 0.98);
    body.quadraticCurveTo(2.22, 1.1, 2.08, 1.1);
    body.lineTo(-0.9, 1.1);
    body.quadraticCurveTo(-1.5, 1.08, -1.95, 0.98);
    body.quadraticCurveTo(-2.22, 0.92, -2.22, 0.78);
    body.lineTo(-2.22, 0.45);
    body.lineTo(-2.12, 0.3);
    body.lineTo(-AZ - AR, AY);
    body.absarc(-AZ, AY, AR, Math.PI, 0, true);
    body.lineTo(AZ - AR, AY);
    body.absarc(AZ, AY, AR, Math.PI, 0, true);
    body.closePath();
    // flanks (extrude caps, UV = metres along z / y): paint with road grime building up towards the sills
    const grime = tex(512, 256, (g, w, h) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      const gr = g.createLinearGradient(0, h * 0.45, 0, h);
      gr.addColorStop(0, 'rgba(120,110,95,0)'); gr.addColorStop(1, 'rgba(105,98,85,0.55)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2500; i++) {
        const y = h * (0.5 + 0.5 * Math.random() ** 0.6);
        g.fillStyle = `rgba(90,82,70,${0.04 + Math.random() * 0.1})`;
        g.fillRect(Math.random() * w, y, 1 + Math.random() * 3, 1 + Math.random() * 6);
      }
    });
    grime.wrapS = THREE.RepeatWrapping;
    grime.repeat.set(1 / 4.6, 1 / 1.12);
    grime.offset.set(0.5, 0);
    const flank = paint.clone();
    flank.map = grime;
    setup(flank);
    add(across(body, W, 0.06), [flank, paint], 0, 0, 0);
    // black fender flares around both arches on both flanks, panel seams, fuel cap
    for (const z of [-AZ, AZ]) for (const s of [-1, 1]) {
      const f = add(new THREE.TorusGeometry(AR + 0.035, 0.045, 10, 28, Math.PI), black, s * (W / 2 - 0.01), AY, z);
      f.rotation.y = Math.PI / 2;
      f.scale.set(1, 1, 0.7);
    }
    const seam = (x, y, z, sy, sz) => add(new THREE.BoxGeometry(0.006, sy, sz), black, x, y, z).castShadow = false;
    for (const s of [-1, 1]) {
      const x = s * (W / 2 + 0.001);
      seam(x, 0.78, 1.92, 0.5, 0.008);
    }
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 20).rotateZ(Math.PI / 2), steel, W / 2 + 0.006, 0.88, 0.92); // fuel cap
    add(new THREE.BoxGeometry(1.5, 0.006, 0.006), black, 0.25, 1.103, -1.0); // hood seam
    // black wheel wells (inner liners between the tyres) and lower skirts along the sides
    for (const z of [-AZ, AZ]) {
      add(new THREE.CylinderGeometry(AR - 0.01, AR - 0.01, W - 0.04, 28, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), linerMat, 0, AY, z); // arch liner (upper half)
      add(new THREE.BoxGeometry(W - 0.6, 0.22, 0.8), black, 0, AY - 0.02, z); // axle housing
    }
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.03, 0.14, 1.3), black, s * (W / 2 + 0.005), 0.42, 0);
      add(new THREE.BoxGeometry(0.03, 0.14, 0.45), black, s * (W / 2 + 0.005), 0.42, 2.0);
      add(new THREE.BoxGeometry(0.03, 0.14, 0.4), black, s * (W / 2 + 0.005), 0.42, -1.98);
    }
    // bumpers: thick black rubber blocks with chevron faces; hitch jaw + pin at the front
    const bumper = (z, dir) => {
      add(new RoundedBoxGeometry(W + 0.12, 0.42, 0.22, 3, 0.05), rubber, 0, 0.56, z);
      const face = add(new THREE.PlaneGeometry(W - 0.2, 0.16), chevrons, 0, 0.6, z + dir * 0.112);
      if (dir > 0) face.rotation.y = Math.PI;
      for (const x of [-0.8, 0.8]) add(new RoundedBoxGeometry(0.28, 0.3, 0.1, 2, 0.03), rubber, x, 0.56, z + dir * 0.14);
    };
    bumper(-2.32, -1);
    bumper(2.32, 1);
    add(new THREE.BoxGeometry(0.34, 0.12, 0.3), steel, 0, 0.5, -2.52); // tow jaw
    add(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 12), steel, 0, 0.5, -2.58); // hitch pin
    // front: headlights + amber indicators in the sloped nose, grille below
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 20).rotateX(Math.PI / 2), head, s * 0.72, 0.84, -2.285);
      add(new THREE.BoxGeometry(0.12, 0.06, 0.03), new THREE.MeshStandardMaterial({ color: 0x663300, emissive: 0xff8800, emissiveIntensity: 0.4 }), s * 0.9, 0.84, -2.29);
      add(new THREE.BoxGeometry(0.16, 0.1, 0.03), tail, s * 0.8, 0.86, 2.29);
    }
    add(new THREE.PlaneGeometry(0.9, 0.2), grille, 0, 0.66, -2.284).rotation.y = Math.PI;
    // rear machinery deck: engine cover, radiator grille, exhaust stack, ballast plates
    add(new RoundedBoxGeometry(1.7, 0.32, 1.5, 3, 0.05), black, 0, 1.25, 1.35);
    add(new THREE.PlaneGeometry(1.2, 0.2), grille, 0, 1.26, 2.105);
    for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(1.6, 0.03, 0.04), black, 0, 1.43, 0.75 + i * 0.36);
    add(new THREE.CylinderGeometry(0.055, 0.055, 0.85, 14), steel, 0.85, 1.55, 0.55);
    add(new THREE.CylinderGeometry(0.07, 0.055, 0.08, 14), black, 0.85, 1.99, 0.55);
    // cab: offset to the left at the front, sloped windscreen; white frame + tinted glass
    const CX = -0.48, CW = 1.12; // cab centre x, width
    const cab = new THREE.Shape();
    cab.moveTo(-0.85, 1.08);
    cab.lineTo(-0.85, 2.12);
    cab.quadraticCurveTo(-0.85, 2.26, -1.0, 2.26);
    cab.lineTo(-1.62, 2.26);
    cab.quadraticCurveTo(-1.74, 2.26, -1.78, 2.15);
    cab.lineTo(-2.0, 1.5);
    cab.lineTo(-2.0, 1.08);
    cab.closePath();
    const cabG = across(cab, CW, 0.045);
    cabG.translate(CX, 0, 0);
    add(cabG, paint, 0, 0, 0);
    // driver in a hi-vis vest, seen through the glass
    {
      const skin = std({ color: 0xc89a7a, roughness: 0.7 }), vest = std({ color: 0xd8ff1e, roughness: 0.6, emissive: 0x2a3300 });
      const drv = new THREE.Group();
      drv.position.set(CX, 1.15, -1.25);
      add(new THREE.CapsuleGeometry(0.17, 0.3, 4, 12), vest, 0, 0.45, 0, drv);
      add(new THREE.SphereGeometry(0.11, 16, 12), skin, 0, 0.86, -0.02, drv);
      add(new THREE.SphereGeometry(0.115, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), std({ color: 0x15161a, roughness: 0.8 }), 0, 0.89, -0.01, drv); // cap
      for (const s of [-1, 1]) add(new THREE.CapsuleGeometry(0.045, 0.3, 4, 8), vest, s * 0.17, 0.48, -0.16, drv).rotation.x = -1.0;
      add(new THREE.TorusGeometry(0.15, 0.015, 8, 24), black, 0, 0.38, -0.42, drv).rotation.x = -1.1; // steering wheel
      add(new RoundedBoxGeometry(0.5, 0.5, 0.12, 2, 0.04), black, 0, 0.45, 0.2, drv); // seat back
      tug.add(drv);
    }
    // glass: side windows (inset outline extruded thin, proud of both cab sides), windscreen, rear window
    const win = new THREE.Shape();
    win.moveTo(-0.95, 1.42);
    win.lineTo(-0.95, 2.12);
    win.lineTo(-1.62, 2.16);
    win.lineTo(-1.88, 1.52);
    win.lineTo(-1.88, 1.42);
    win.closePath();
    const winG = new THREE.ExtrudeGeometry(win, { depth: CW + 0.012, bevelEnabled: false });
    winG.rotateY(-Math.PI / 2);
    winG.translate(CX + (CW + 0.012) / 2, 0, 0);
    add(winG, glass, 0, 0, 0).castShadow = false;
    const ws = add(new THREE.PlaneGeometry(CW - 0.14, 0.62), glass, CX, 1.845, -1.95);
    ws.rotation.set(Math.atan2(0.22, 0.65), Math.PI, 0); // leaning back along the 1.5 → 2.15 m slope
    add(new THREE.PlaneGeometry(CW - 0.16, 0.6), glass, CX, 1.78, -0.8);
    // door seam + handle, steps and a grab rail on the cab's outer side
    add(new THREE.BoxGeometry(0.012, 0.95, 0.012), black, CX - CW / 2 - 0.002, 1.6, -0.92);
    add(new THREE.BoxGeometry(0.02, 0.03, 0.12), steel, CX - CW / 2 - 0.01, 1.62, -1.05);
    for (const y of [0.55, 0.85]) add(new THREE.BoxGeometry(0.26, 0.035, 0.32), black, -W / 2 - 0.1, y, -1.35);
    const rail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.06, 0.05, 0), new THREE.Vector3(-0.06, 0.75, 0), new THREE.Vector3(0, 0.8, 0)]), 16, 0.016, 8);
    add(rail, steel, CX - CW / 2, 1.25, -0.9);
    // mirrors on arms
    for (const s of [-1, 1]) {
      const x = s < 0 ? CX - CW / 2 - 0.22 : CX + CW / 2 + 0.22;
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 6).rotateZ(Math.PI / 2), black, (x + (s < 0 ? CX - CW / 2 : CX + CW / 2)) / 2, 1.95, -1.6);
      add(new RoundedBoxGeometry(0.05, 0.22, 0.13, 2, 0.02), black, x, 1.92, -1.6);
    }
    // windscreen wiper, roof light bar
    add(new THREE.BoxGeometry(0.012, 0.012, 0.42), black, CX + 0.1, 1.62, -1.99).rotation.set(0.33, 0, 0.9);
    add(new RoundedBoxGeometry(0.8, 0.07, 0.16, 2, 0.03), black, CX, 2.3, -1.5);
    for (const x of [-0.25, 0, 0.25]) add(new THREE.BoxGeometry(0.14, 0.045, 0.02), head, CX + x, 2.3, -1.585);
    // roof: two amber beacons and a work light
    for (const x of [CX - 0.38, CX + 0.38]) {
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 14), black, x, 2.29, -1.2);
      add(new THREE.CylinderGeometry(0.055, 0.06, 0.12, 16), this.beaconMat, x, 2.37, -1.2);
    }
    add(new RoundedBoxGeometry(0.3, 0.08, 0.1, 2, 0.02), head, CX, 2.31, -1.72);
    // side decals (number + operator, pinstripe) on both flanks
    for (const s of [-1, 1]) {
      const d = add(new THREE.PlaneGeometry(1.4, 0.35), decal, s * (W / 2 + 0.003), 0.8, 0);
      d.rotation.y = s * Math.PI / 2;
      d.castShadow = false;
    }
    // wheels: lathed tyres with rounded shoulders, steel rims with lug nuts and hub caps
    this.wheels = [];
    const tyreG = new THREE.LatheGeometry([
      new THREE.Vector2(0.27, -0.19), new THREE.Vector2(0.4, -0.19), new THREE.Vector2(0.45, -0.15), new THREE.Vector2(0.47, -0.08),
      new THREE.Vector2(0.47, 0.08), new THREE.Vector2(0.45, 0.15), new THREE.Vector2(0.4, 0.19), new THREE.Vector2(0.27, 0.19),
    ], 40).rotateZ(Math.PI / 2);
    const rimG = new THREE.CylinderGeometry(0.27, 0.27, 0.34, 28).rotateZ(Math.PI / 2);
    const capG = new THREE.CylinderGeometry(0.1, 0.12, 0.06, 18).rotateZ(Math.PI / 2);
    const nutG = new THREE.CylinderGeometry(0.018, 0.018, 0.04, 6).rotateZ(Math.PI / 2);
    for (const [x, z] of [[-0.8, -AZ], [0.8, -AZ], [-0.8, AZ], [0.8, AZ]]) {
      const w = new THREE.Group();
      w.position.set(x, 0.47, z);
      add(tyreG, rubber, 0, 0, 0, w);
      add(rimG, rim, 0, 0, 0, w);
      const out = Math.sign(x);
      add(capG, steel, out * 0.19, 0, 0, w);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        add(nutG, steel, out * 0.185, Math.cos(a) * 0.17, Math.sin(a) * 0.17, w);
      }
      tug.add(w);
      this.wheels.push(w);
    }
    // towbar: yellow tube along +Z from the hitch (scaled to the current length), black head fork at the nose axle
    const bar = (this.bar = new THREE.Group());
    const barMat = std({ color: 0xf0b400, roughness: 0.45, metalness: 0.2 });
    add(new THREE.CylinderGeometry(0.055, 0.055, 1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.5), barMat, 0, 0, 0, bar);
    this.barHead = add(new THREE.BoxGeometry(0.44, 0.1, 0.18), black, 0, 0, 1, bar);
    tug.visible = bar.visible = false;
    this.scene.add(tug, bar);
  }

  // ---------- towbarless tug glb: replaces the procedural tug once loaded ----------
  async _loadModel() {
    try {
      const gltf = await new GLTFLoader().loadAsync(TUG_URL);
      // swap the visuals only while no pushback is running (a running one keeps the procedural tug)
      if (this.state !== 'idle') { this._pending = () => this._useModel(gltf); return; }
      this._useModel(gltf);
    } catch (e) {
      console.warn('Pushback: towbarless tug model not loaded, using the procedural towbar tug', e);
    }
  }

  _useModel(gltf) {
    {
      const model = gltf.scene, tug = this.tug;
      model.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = !/Glass/i.test([].concat(o.material)[0]?.name || '');
        for (const m of [].concat(o.material)) this.world?.setupMaterial?.(m);
      });
      tug.clear();
      tug.add(model);
      tug.updateMatrixWorld(true);
      // re-pivot wheels (spin about their axle) and the two cradle clamps (slide in onto the nose wheel)
      const pivot = (node) => {
        const c = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
        tug.worldToLocal(c);
        const g = new THREE.Group();
        g.position.copy(c);
        tug.add(g);
        tug.updateMatrixWorld(true);
        g.attach(node);
        return g;
      };
      const wheels = [], clamps = [];
      model.traverse((o) => {
        if (/Wheel/i.test(o.name) && !o.isMesh && o.children.length) wheels.push(o);
        else if (/Clamp/i.test(o.name) && !o.isMesh) clamps.push(o);
      });
      // wheel = steer group (rotation.y, front axle only) → spin group (rotation.x) → model node
      this.wheels = wheels.map((n) => {
        const steer = pivot(n), spin = new THREE.Group();
        steer.add(spin);
        spin.attach(n);
        return { steer, spin, front: steer.position.z > 0 };
      });
      const zs = this.wheels.map((w) => w.steer.position.z);
      this.wheelbase = Math.max(2, Math.max(...zs) - Math.min(...zs));
      this.clamps = clamps.map((n) => {
        const g = pivot(n);
        return { g, x0: g.position.x, dir: Math.sign(CRADLE.x - g.position.x) };
      });
      // amber beacon on the cab roof (the model has none that can blink)
      const glassBox = new THREE.Box3();
      model.traverse((o) => { if (o.isMesh && /Glass/i.test([].concat(o.material)[0]?.name || '')) glassBox.expandByObject(o); });
      tug.worldToLocal(glassBox.min); tug.worldToLocal(glassBox.max);
      const top = glassBox.isEmpty() ? new THREE.Vector3(-0.5, 1.6, 2.4) : new THREE.Vector3((glassBox.min.x + glassBox.max.x) / 2, glassBox.max.y, (glassBox.min.z + glassBox.max.z) / 2);
      const bm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.13, 16), this.beaconMat);
      bm.position.set(top.x, top.y + 0.08, top.z);
      tug.add(bm);
      this.towbarless = true;
      this.bar.visible = false;
      this._parkT = 0;
    }
  }

  // tug pose for the current nose wheel: towbarless = wheel in the rear cradle, cab pointing along the wheel heading h;
  // towbar = tug ahead of the wheel at the end of the bar, front (−Z) facing the aircraft. Both: local +Z → h.
  _dock(P, h) {
    const yaw = Math.atan2(h.x, h.z);
    if (!this.towbarless) return { pos: P.clone().addScaledVector(h, BAR + HALF), yaw };
    const right = new THREE.Vector3(h.z, 0, -h.x); // tug local +X
    return { pos: P.clone().addScaledVector(right, -CRADLE.x).addScaledVector(h, -CRADLE.z), yaw };
  }

  _clamp(k) {
    for (const c of this.clamps || []) c.g.position.x = c.x0 + c.dir * 0.12 * k;
  }

  // ---------- garage (GSE building at the nearest airport, sim/world/gse.js) and driving routes ----------
  // A route is a list of segments for the tug's cradle point Q (rear, near the rear axle): forward splines and
  // reversing Béziers; the tug's heading follows the path tangent (reversed when backing up).
  _garage(near) {
    let best = null, bd = 3500;
    for (const a of this.world.airports || []) {
      if (!a.gse) continue;
      const d = Math.hypot(a.gse.door[0] - near.x, a.gse.door[1] - near.z);
      if (d < bd) { bd = d; best = a.gse; }
    }
    if (!best) {
      // no GSE garage (the real-world airports): the tug waits in view on the apron beside the stand (services.js)
      const s = this.spot?.();
      if (!s) return null;
      const out = s.dir.clone();
      return { door: s.pos.clone().addScaledVector(out, 7.6), out, along: new THREE.Vector3(out.z, 0, -out.x), home: s.pos.clone(), homeYaw: Math.atan2(out.x, out.z), apron: s, road: this.road?.() || null };
    }
    const door = new THREE.Vector3(best.door[0], 0, best.door[1]);
    const out = new THREE.Vector3(best.out[0], 0, best.out[1]).normalize();
    const along = new THREE.Vector3(best.along[0], 0, best.along[1]).normalize();
    // parked: whole tug inside the open bay, cab towards the door
    const home = door.clone().addScaledVector(out, -(this.towbarless ? 7.6 : 4));
    return { door, out, along, home, homeYaw: Math.atan2(out.x, out.z) };
  }

  _seg(points, reverse, vmax) {
    const curve = points.length === 4 && points.bezier ? new THREE.CubicBezierCurve3(...points) : new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const len = curve.getLength();
    const pts = curve.getSpacedPoints(Math.max(8, Math.ceil(len / 0.4)));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    return { pts, cum, len: cum[cum.length - 1], reverse, vmax };
  }
  _bezier(a, ha, b, hb, k1, k2) {
    // reversing from a (heading ha) to b (heading hb): leaves a moving −ha, arrives at b moving −hb
    const pts = [a, a.clone().addScaledVector(ha, -k1), b.clone().addScaledVector(hb, k2), b];
    pts.bezier = true;
    return pts;
  }
  _endTangent(seg) {
    const n = seg.pts.length;
    return seg.pts[n - 1].clone().sub(seg.pts[n - 3]).setY(0).normalize();
  }

  // garage → beside the aircraft → in front of it → back into the nose wheel (cradle on the wheel, cab along h)
  _approachRoute(D, h, G) {
    D = D.clone().setY(0); // (routes are flat; with the field elevation left in, the tug "drove" 950 m at Ankara)
    const sv = new THREE.Vector3(h.z, 0, -h.x);
    const ref = G ? G.door : D.clone().addScaledVector(h, 50).addScaledVector(sv, 30);
    const side = Math.sign(ref.clone().sub(D).dot(sv)) || 1;
    const S = sv.clone().multiplyScalar(side);
    if (G?.apron) { // from the waiting place on the apron: round the front of the nose, then back in
      const E = D.clone().addScaledVector(h, 13.5).addScaledVector(S, -1), way = [], al = G.home.clone().sub(D).dot(h);
      if (al < 12) way.push(D.clone().addScaledVector(h, 12).addScaledVector(S, 15));
      way.push(D.clone().addScaledVector(h, 15).addScaledVector(S, 7), E);
      const segs = G.road ? G.road.to.map((g) => this._seg(g.pts, g.reverse, g.vmax)) : [], d1 = way[0].clone().sub(G.home).normalize(); // (first from the garage, depot.js)
      let from = G.home.clone();
      if (G.out.dot(d1) < 0.5) { const b = from.clone().addScaledVector(d1, -5).addScaledVector(G.out, -3); segs.push(this._seg(this._bezier(from, G.out, b, d1, 4, 4), true, 1.6)); from = b; }
      const fwd = this._seg([from, ...way], false, 6);
      segs.push(fwd, this._seg(this._bezier(E, this._endTangent(fwd), D.clone(), h, 5, 7), true, 1.4));
      return segs;
    }
    const pts = [];
    if (G) pts.push(G.home.clone(), G.door.clone().addScaledVector(G.out, 4), G.door.clone().addScaledVector(G.out, 15));
    else pts.push(D.clone().addScaledVector(h, 55).addScaledVector(S, 28), D.clone().addScaledVector(h, 40).addScaledVector(S, 22));
    const last = pts[pts.length - 1];
    if (last.clone().sub(D).dot(h) < -5) pts.push(D.clone().addScaledVector(h, -28).addScaledVector(S, 19));
    pts.push(D.clone().addScaledVector(h, -2).addScaledVector(S, 16), D.clone().addScaledVector(h, 11).addScaledVector(S, 12),
      D.clone().addScaledVector(h, 13.5).addScaledVector(S, -1));
    const fwd = this._seg(pts, false, 9);
    const hS = this._endTangent(fwd);
    const rev = this._seg(this._bezier(pts[pts.length - 1], hS, D.clone(), h, 5, 7), true, 1.4);
    return [fwd, rev];
  }

  // nose wheel → pull forward, swing round the aircraft → past the garage lane → reverse into the open bay
  _returnRoute(D, h, G) {
    D = D.clone().setY(0);
    const sv = new THREE.Vector3(h.z, 0, -h.x);
    const ref = G ? G.door : D.clone().addScaledVector(h, 50).addScaledVector(sv, 30);
    const side = Math.sign(ref.clone().sub(D).dot(sv)) || 1;
    const S = sv.clone().multiplyScalar(side);
    if (G?.apron) {
      const w = this._seg([D.clone(), D.clone().addScaledVector(h, 9), D.clone().addScaledVector(h, 15).addScaledVector(S, 7), G.home.clone()], false, 6), y = G.road;
      if (!y) return [w];
      const r = this._seg(y.ret, false, 10);
      return [w, r, this._seg(this._bezier(y.ret[y.ret.length - 1].clone(), this._endTangent(r), y.home.clone(), y.dir, 6, 9), true, 1.6)];
    }
    const pts = [D.clone(), D.clone().addScaledVector(h, 9), D.clone().addScaledVector(h, 16).addScaledVector(S, 9), D.clone().addScaledVector(h, 4).addScaledVector(S, 17)];
    if (!G) {
      pts.push(D.clone().addScaledVector(h, 40).addScaledVector(S, 22), D.clone().addScaledVector(h, 55).addScaledVector(S, 28));
      return [this._seg(pts, false, 9)];
    }
    const outside = G.door.clone().addScaledVector(G.out, 15);
    if (outside.clone().sub(D).dot(h) < -5) pts.push(D.clone().addScaledVector(h, -28).addScaledVector(S, 19));
    // drive past the bay lane, stop on the far side, then back in
    const sigma = Math.sign(pts[pts.length - 1].clone().sub(G.door).dot(G.along)) || 1;
    pts.push(G.door.clone().addScaledVector(G.out, 22).addScaledVector(G.along, sigma * 6), G.door.clone().addScaledVector(G.out, 13).addScaledVector(G.along, -sigma * 8));
    const fwd = this._seg(pts, false, 9);
    const hR = this._endTangent(fwd);
    const rev = this._seg(this._bezier(pts[pts.length - 1], hR, G.home.clone(), G.out, 6, 9), true, 1.6);
    return [fwd, rev];
  }

  _startRoute(segs, done) {
    this.route = { segs, i: 0, s: 0, v: 0, pause: 0.6, k: 0, done };
  }

  // advance along the route; places the tug (cradle point Q + heading) and turns / spins the wheels
  _drive(dt) {
    const r = this.route;
    if (!r) return true;
    if (r.pause > 0) { r.pause -= dt; this._spin(dt, 0); return false; }
    const seg = r.segs[r.i];
    const rem = seg.len - r.s;
    const vT = Math.min(seg.vmax, Math.sqrt(2 * 0.9 * Math.max(rem, 0)) + 0.2);
    r.v = approach(r.v, vT, (r.v < vT ? 1.2 : 2.5) * dt);
    r.s = Math.min(seg.len, r.s + r.v * dt);
    while (r.k < seg.cum.length - 2 && seg.cum[r.k + 1] < r.s) r.k++;
    const a = seg.pts[r.k], b = seg.pts[r.k + 1], t = clamp((r.s - seg.cum[r.k]) / Math.max(1e-6, seg.cum[r.k + 1] - seg.cum[r.k]), 0, 1);
    const Q = a.clone().lerp(b, t);
    const tan = b.clone().sub(a).setY(0).normalize();
    const fwd = seg.reverse ? tan.negate() : tan;
    this._placeQ(Q, fwd, dt);
    this._spin(dt, seg.reverse ? -r.v : r.v);
    if (r.s >= seg.len - 1e-3) {
      r.i++; r.s = 0; r.v = 0; r.k = 0; r.pause = 0.7;
      if (r.i >= r.segs.length) { this.route = null; return true; }
    }
    return false;
  }

  // tug pose from its cradle point Q and heading (local +Z → fwd)
  _placeQ(Q, fwd, dt) {
    const d = this._dock(Q, fwd);
    this._place(d.pos, d.yaw);
    this._steerWheels(dt, d.pos, d.yaw);
  }

  // idle: the tug waits inside the open bay of the nearest airport's GSE garage (hidden when there is none near)
  _parkAtHome(dt) {
    this._parkT = (this._parkT || 0) - dt;
    if (this._parkT > 0) return;
    this._parkT = 2;
    const fm = this.fm, here = new THREE.Vector3(fm.pos[0], 0, fm.pos[2]);
    const G = this.towbarless ? this._garage(here) : null;
    if (!G || G.door.distanceTo(here) > 3000) { this.tug.visible = false; return; }
    const d = G.road ? this._dock(G.road.home, G.road.dir) : this._dock(G.home, G.out);
    this._place(d.pos, d.yaw);
    this._lastPose = null;
    this._clamp(0);
    this.tug.visible = true;
  }

  // ---------- control ----------
  toggle() {
    const fm = this.fm, c = fm.controls;
    if (this.state === 'idle') {
      const gs = Math.hypot(fm.vel[0], fm.vel[2]);
      if (!fm.onGround || fm.crashed) return this.message('Pushback sadece yerde yapılabilir', 2, 'bad');
      if (gs > 0.5) return this.message('Pushback için önce dur', 2, 'bad');
      if (fm.damage?.noseGear && fm.damage.noseGear !== 'ok') return this.message('Burun iniş takımı hasarlı — pushback yok', 2.5, 'bad');
      this.state = 'approach';
      this.t = 0;
      this.steer = this.speed = 0;
      const { P, h } = this._hitch();
      const d = this._dock(P, h);
      this._from = { p: d.pos.clone().addScaledVector(h, 14).add(new THREE.Vector3(h.z, 0, -h.x).multiplyScalar(6)), yaw: d.yaw + 0.6 };
      this._clamp(0);
      this.tug.visible = true;
      const brake = c.parkingBrake ? '' : ' (bağlanırken park freni çekili olmalı: V)';
      if (this.towbarless) {
        const G = this._garage(P);
        this._startRoute(this._approachRoute(P, h, G));
        this._lastPose = null;
        const eta = Math.round(this.route.segs.reduce((t, sg) => t + sg.len / (sg.vmax * 0.8) + 1, 0));
        this.message((G ? `Pushback tug'ı ${G.apron && !G.road ? 'yola çıktı' : 'GSE garajından çıktı'}, ~${eta} sn` : 'Pushback tug\'ı geliyor…') + brake, 4);
      } else this.message('Pushback tug\'ı geliyor…' + brake, 3);
    } else if (this.state === 'push' || this.state === 'connected') {
      this.state = 'stop';
      this.message('Pushback duruyor…', 1.5);
    } else if (this.state === 'approach') {
      this._leave('Pushback iptal edildi, tug yerine dönüyor');
    }
  }

  _leave(msg) {
    const wasApproach = this.state === 'approach';
    this.fm.tow = null;
    this.state = 'leave';
    this.t = 0;
    this.bar.visible = false;
    if (this.towbarless) {
      // back to the garage from where the tug is now (cradle point + heading of its current pose)
      const yaw = this.tug.rotation.y, fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const right = new THREE.Vector3(fwd.z, 0, -fwd.x);
      const Q = this.tug.position.clone().addScaledVector(right, CRADLE.x).addScaledVector(fwd, CRADLE.z).setY(0);
      const G = this._garage(Q);
      this._startRoute(this._returnRoute(Q, fwd, G));
      this.route.pause = wasApproach ? 0.3 : 1.3; // clamps open first
      this._homeG = G;
    }
    if (msg) this.message(msg, 3);
  }

  // nose wheel contact point P and the wheel heading h (unit, horizontal; the towbar extends along h)
  _hitch() {
    const fm = this.fm, g = fm.spec.gear.find((x) => x.steer) || fm.spec.gear[0];
    const q = new THREE.Quaternion(fm.q[0], fm.q[1], fm.q[2], fm.q[3]);
    const P = new THREE.Vector3(...g.pos).applyQuaternion(q).add(new THREE.Vector3(...fm.pos));
    const s = fm.gearState?.[fm.spec.gear.indexOf(g)]?.steer ?? 0;
    const h = new THREE.Vector3(Math.sin(s), 0, -Math.cos(s)).applyQuaternion(q);
    h.y = 0;
    h.normalize();
    P.y = this.world.groundAt(P.x, P.z).height;
    return { P, h, radius: g.radius || 0.2 };
  }

  _place(pos, yaw) {
    this.tug.position.set(pos.x, this.world.groundAt(pos.x, pos.z).height, pos.z);
    this.tug.rotation.set(0, yaw, 0);
  }

  update(dt, yawIn) {
    if (this.state === 'idle') {
      if (this._pending) { this._pending(); this._pending = null; }
      if (this.towbarless) this._parkAtHome(dt);
      return;
    }
    const fm = this.fm, c = fm.controls;
    this.t += dt;
    this.beaconMat.emissiveIntensity = (this.t * 1.6) % 1 < 0.5 ? 3 : 0.1;
    if ((fm.crashed || !fm.onGround) && this.state !== 'leave') return this._leave(null);

    const { P, h, radius } = this._hitch();
    const dock = this._dock(P, h), hitchCentre = dock.pos, hitchYaw = dock.yaw;

    if (this.state === 'approach' && this.towbarless) {
      if (this._drive(dt)) {
        this.state = 'connected';
        this._clampT = 0;
        fm.tow = { steer: 0, speed: 0 };
        this.message(c.parkingBrake ? 'Tug bağlandı. Park frenini bırak (V), pushback başlasın<br><small>Q / E: kuyruğu sola / sağa · Shift+P: dur</small>'
          : 'Tug bağlandı, pushback başlıyor<br><small>Q / E: kuyruğu sola / sağa · Shift+P: dur</small>', 5, 'big');
      }
      return;
    } else if (this.state === 'leave' && this.towbarless) {
      this._clamp(clamp(1 - this.t / 1, 0, 1));
      if (this._drive(dt)) {
        this.state = 'idle';
        this._parkT = 0;
        if (this._homeG?.apron) { const y = this.tug.rotation.y; this._homeG.apron.dir.set(Math.sin(y), 0, Math.cos(y)); } // stays as it stopped
        if (!this._homeG) this.tug.visible = false;
      }
      return;
    } else if (this.state === 'approach') {
      const k = ease(clamp(this.t / 6, 0, 1));
      const p = this._from.p.clone().lerp(hitchCentre, k);
      this._place(p, this._from.yaw + (hitchYaw - this._from.yaw) * k);
      this._spin(dt, 1.2 * (1 - k));
      if (k >= 1) {
        this.state = 'connected';
        this._clampT = 0;
        fm.tow = { steer: 0, speed: 0 };
        this.message(c.parkingBrake ? 'Tug bağlandı. Park frenini bırak (V), pushback başlasın<br><small>Q / E: kuyruğu sola / sağa · Shift+P: dur</small>'
          : 'Tug bağlandı, pushback başlıyor<br><small>Q / E: kuyruğu sola / sağa · Shift+P: dur</small>', 5, 'big');
      }
    } else if (this.state === 'leave') {
      // unhook, back away from the nose, then turn off to the side and vanish
      const k = clamp(this.t / 7, 0, 1);
      const back = h.clone().multiplyScalar(4 * ease(clamp(this.t / 3, 0, 1)) + 10 * ease(clamp((this.t - 3) / 4, 0, 1)));
      const side = new THREE.Vector3(h.z, 0, -h.x).multiplyScalar(8 * ease(clamp((this.t - 2.5) / 4.5, 0, 1)));
      this._place(hitchCentre.clone().add(back).add(side), hitchYaw + 1.2 * ease(clamp((this.t - 2.5) / 3, 0, 1)));
      this._spin(dt, 2);
      this._clamp(clamp(1 - this.t / 1, 0, 1));
      if (k >= 1) { this.tug.visible = false; this.state = 'idle'; }
      return;
    }

    if (this.state === 'connected' || this.state === 'push' || this.state === 'stop') {
      // towbar shear pin: thrust pulling the aircraft forward breaks the link
      const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(...fm.q));
      const vFwd = fm.vel[0] * nose.x + fm.vel[2] * nose.z;
      if (vFwd > SHEAR) return this._leave(this.towbarless ? 'Tug kelepçesi açıldı! Pushback sırasında gaz verme' : 'Towbar shear pin koptu! Pushback sırasında gaz verme');

      if (this.state === 'connected' && !c.parkingBrake) { this.state = 'push'; this.message('Pushback başladı', 1.5); }
      let target = 0;
      if (this.state === 'push') target = c.parkingBrake ? 0 : SPEED;
      this.speed = approach(this.speed, target, dt * 0.45);
      const want = this.state === 'push' ? clamp(yawIn || 0, -1, 1) * STEER_MAX : 0;
      this.steer = approach(this.steer, want, dt * 22 * DEG);
      fm.tow = { steer: this.steer, speed: this.speed };
      if (this.state === 'stop') {
        const gs = Math.hypot(fm.vel[0], fm.vel[2]);
        if (gs < 0.05 && this.speed < 0.01) {
          if (c.parkingBrake) this._leave('Pushback tamam, tug ayrılıyor. Motorları çalıştırıp taksiye başlayabilirsin');
          else if (!this._askedBrake) { this._askedBrake = true; this.message('Pushback durdu. Park frenini çek (V), tug ayrılsın', 4, 'big'); }
        }
      } else this._askedBrake = false;
      this._place(hitchCentre, hitchYaw);
      const pv = this._lastPose, ds = pv ? (hitchCentre.x - pv.x) * Math.sin(hitchYaw) + (hitchCentre.z - pv.z) * Math.cos(hitchYaw) : 0;
      this._steerWheels(dt, hitchCentre, hitchYaw);
      this._spin(dt, dt > 0 ? ds / dt : 0);
      this._clampT = Math.min(1, (this._clampT || 0) + dt);
      this._clamp(ease(this._clampT));
      if (this.towbarless) return;
      // towbar: hitch (tug front) → nose axle
      const hitch = hitchCentre.clone().addScaledVector(h, -HALF - 0.1);
      hitch.y = this.tug.position.y + 0.5;
      const axle = P.clone();
      axle.y += radius;
      this.bar.visible = true;
      this.bar.position.copy(hitch);
      this.bar.lookAt(axle);
      const len = hitch.distanceTo(axle);
      this.bar.children[0].scale.set(1, 1, len);
      this.barHead.position.z = len;
    }
  }

  _spin(dt, v) {
    this.roll += (v * dt) / (this.towbarless ? 0.455 : 0.47);
    for (const w of this.wheels) (w.spin || w).rotation.x = this.roll;
  }

  // front-axle steering from the tug's own motion (kinematic bicycle about the rear axle): δ = atan(L · dψ / ds)
  _steerWheels(dt, pos, yaw) {
    const prev = this._lastPose;
    this._lastPose = { x: pos.x, z: pos.z, yaw };
    if (!prev || !this.wheels.length || !this.wheels[0].steer) return;
    const fx = Math.sin(prev.yaw), fz = Math.cos(prev.yaw);
    const ds = (pos.x - prev.x) * fx + (pos.z - prev.z) * fz;
    let dyaw = yaw - prev.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    if (Math.abs(ds) > 1e-4) this._wheelTarget = clamp(Math.atan((this.wheelbase || 4) * dyaw / ds), -0.7, 0.7);
    this._wheelAngle = (this._wheelAngle || 0) + ((this._wheelTarget || 0) - (this._wheelAngle || 0)) * Math.min(1, dt * 5);
    for (const w of this.wheels) if (w.front) w.steer.rotation.y = this._wheelAngle;
  }
}
