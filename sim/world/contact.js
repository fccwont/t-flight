// Soft contact shadow (ambient occlusion blob) under the player aircraft on the ground: the shadow map only
// shows the sun's shadow, which at midday is a thin sliver; a real aircraft always darkens the pavement under it.
// Fades out within about half a span above the ground.
import * as THREE from 'three';

export class ContactShadow {
  constructor(scene) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,1)');
    gr.addColorStop(0.45, 'rgba(0,0,0,0.75)');
    gr.addColorStop(0.8, 'rgba(0,0,0,0.2)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    this.mat = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, depthWrite: false, opacity: 0, fog: false });
    // the airport pavement is drawn with a log-depth bias toward the camera; pull the blob a bit further still
    this.mat.userData.uG = { value: 0 };
    this.mat.onBeforeCompile = (sh) => {
      sh.uniforms.uG = this.mat.userData.uG;
      sh.fragmentShader = 'uniform float uG;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.a *= mix(1.0, uG * 0.6 / max(opacity, 1e-3), vColor.b);
        diffuseColor.rgb = vec3(0.0);`);
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_REVERSED_DEPTH_BUFFER
        mvPosition.xyz *= 0.993; gl_Position = projectionMatrix * mvPosition;
      #endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <logdepthbuf_fragment>', `#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
        gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( 1.0 + (vFragDepth - 1.0) * 0.993 ) * logDepthBufFC * 0.5;
      #endif`);
    };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.mat);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.size = null;
  }

  _measure(root) {
    const q = root.quaternion.clone(), p = root.position.clone();
    root.quaternion.identity(); root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    // union of the aircraft's visible meshes (light cones / effects / far-away helpers are skipped)
    const b = new THREE.Box3(), mb = new THREE.Box3(), sz = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry || o.material?.transparent) return;
      let vis = true; for (let a = o; a && a !== root; a = a.parent) if (!a.visible) { vis = false; break; }
      if (!vis) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      mb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
      if (mb.isEmpty() || mb.getSize(sz).length() > 120) return;
      b.union(mb);
    });
    root.quaternion.copy(q); root.position.copy(p);
    root.updateMatrixWorld(true);
    if (b.isEmpty()) return null;
    const s = b.getSize(new THREE.Vector3());
    if (s.x > 200 || s.z > 200) return null; // something unrelated attached (effects): skip
    return { x: s.x, z: s.z, c: b.getCenter(new THREE.Vector3()) };
  }

  // one merged mesh: the wide blob (span x length), a denser one under the fuselage and a small dark one under each
  // wheel set (vertex alpha) -> pavement contact shading at the cost of a single transparent draw
  _build(S, gear) {
    const quads = [[0, 0, S.x * 0.62, S.z * 0.8, 1]];
    if (S.x > 6) quads.push([0, 0, Math.max(1.6, Math.min(S.x * 0.16, 7)), S.z * 0.9, 0.55]);
    const restH = gear?.length ? -Math.min(...gear.map((g) => g.pos[1])) : 0;
    if (S.x > 6) for (const g of gear || []) { const r = Math.max(0.9, (g.radius || 0.4) * 2.6); quads.push([g.pos[0], g.pos[2], r * 1.3, r * 1.6, 0.8, 1]); }
    const P = [], C = [], U = [], I = [];
    for (const [x, z, w, l, a, isGear] of quads) {
      const b = P.length / 3;
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        P.push(x + (u - 0.5) * w, 0, z + (v - 0.5) * l);
        U.push(u, v);
        C.push(1, 1, isGear ? 1 : 0, a);
      }
      I.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4));
    g.setIndex(I);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.mesh.scale.set(1, 1, 1);
    this.mat.vertexColors = true;
    this.mat.needsUpdate = true;
    this.restH = restH;
    this._built = S;
  }

  // root: aircraft root group; pos: [x,y,z] (CG); fwd: [x,y,z] unit forward; night: 0..1; gear: fm.spec.gear (optional)
  update(root, world, pos, fwd, night = 0, gear = null) {
    if (!root) return;
    if (!this.size || this._tries++ % 120 === 0) this.size = this._measure(root) || this.size;
    this._tries = this._tries || 1;
    const S = this.size;
    if (!S) { this.mesh.visible = false; return; }
    const gnd = world.groundAt(pos[0], pos[2]);
    const span = Math.max(S.x, S.z);
    const agl = pos[1] - gnd.height;
    const k = 1 - THREE.MathUtils.smoothstep(agl, span * 0.12 + 2, span * 0.55 + 4);
    this.mesh.visible = k > 0.01 && !gnd.water;
    if (!this.mesh.visible) return;
    const yaw = Math.atan2(-fwd[0], -fwd[2]);
    this.mesh.position.set(pos[0], gnd.height + 0.06, pos[2]);
    this.mesh.rotation.set(0, yaw, 0);
    if (this._built !== S) this._build(S, gear);
    // wheel blobs only while the wheels are near the ground (vertex alpha in the blue channel flag -> shader)
    const kg = this.restH ? 1 - THREE.MathUtils.smoothstep(agl - this.restH, 0.4, 3) : 0;
    this.mat.userData.uG.value = kg;
    this.mat.opacity = 0.5 * k * (1 - 0.5 * night);
  }
}
