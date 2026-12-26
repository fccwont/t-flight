// Scene view: Unity-style editor camera (RMB look + WASD/QE fly, MMB pan, wheel dolly, Alt+LMB orbit,
// F focus), click picking, gizmo mouse routing, asset drops, and the corner axes indicator.
(function () {
  const TE = window.TE, ED = TE.ED;
  const { vec3, mat4 } = TE;
  const st = ED.state;
  const FOV = (60 * Math.PI) / 180;

  const V = (ED.view = {
    cam: { position: [10, 7, 12], yaw: 0, pitch: 0, dist: 10 }, // dist = distance to the orbit pivot
    speed: 8, look: false, pan: false, orbit: false, click: null, anim: null, last: null, lastHit: null,
  });

  const clampPitch = (p) => Math.max(-1.55, Math.min(1.55, p));
  const fwd = (c) => {
    const cp = Math.cos(c.pitch);
    return [-Math.sin(c.yaw) * cp, Math.sin(c.pitch), -Math.cos(c.yaw) * cp];
  };
  const right = (c) => [Math.cos(c.yaw), 0, -Math.sin(c.yaw)];
  const up = (c) => vec3.cross(right(c), fwd(c));
  V.forward = () => fwd(V.cam);
  V.pivot = () => vec3.add(V.cam.position, vec3.scale(fwd(V.cam), V.cam.dist));

  V.lookAt = function (pos, target) {
    const d = vec3.sub(target, pos), n = vec3.normalize(d);
    V.cam.position = [...pos];
    V.cam.yaw = Math.atan2(-n[0], -n[2]);
    V.cam.pitch = clampPitch(Math.asin(n[1]));
    V.cam.dist = Math.max(0.5, vec3.length(d));
  };
  V.lookAt([10, 7, 12], [0, 0, 0]);

  // Where new objects appear: the pivot, snapped to half units, at least resting on the ground.
  V.spawnPoint = () => V.pivot().map((v, i) => (i === 1 ? Math.max(0.5, Math.round(v * 2) / 2) : Math.round(v * 2) / 2));

  V.init = function (canvas, axes) {
    V.canvas = canvas;
    V.axes = axes;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('mouseleave', () => { if (!G().drag) G().hover = null; });
    canvas.addEventListener('dragover', (e) => e.preventDefault());
    canvas.addEventListener('drop', onDrop);
    window.addEventListener('blur', () => { V.look = V.pan = V.orbit = false; });
  };

  const G = () => ED.gizmo;
  const local = (e) => {
    const r = V.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  function onDown(e) {
    const [x, y] = local(e);
    V.last = [e.clientX, e.clientY];
    V.anim = null;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // commit inspector edits
    if (e.button === 2) { V.look = true; return; }
    if (e.button === 1) { V.pan = true; e.preventDefault(); return; }
    if (e.button !== 0) return;
    if (e.altKey) { V.orbit = true; return; }
    if (st.mode === 'play') {
      if (!st.paused && V.canvas.requestPointerLock && document.pointerLockElement !== V.canvas) V.canvas.requestPointerLock();
      return;
    }
    if (st.tool === 'hand') { V.pan = true; return; }
    const h = G().hitTest(x, y);
    if (h) { G().begin(h, x, y); return; }
    V.click = [x, y];
  }

  function onMove(e) {
    const last = V.last || [e.clientX, e.clientY];
    const dx = e.clientX - last[0], dy = e.clientY - last[1];
    V.last = [e.clientX, e.clientY];
    const c = V.cam;
    if (V.look) {
      c.yaw -= dx * 0.004;
      c.pitch = clampPitch(c.pitch - dy * 0.004);
    } else if (V.orbit) {
      const p = V.pivot();
      c.yaw -= dx * 0.006;
      c.pitch = clampPitch(c.pitch - dy * 0.006);
      c.position = vec3.sub(p, vec3.scale(fwd(c), c.dist));
    } else if (V.pan) {
      const k = (2 * c.dist * Math.tan(FOV / 2)) / (V.canvas.clientHeight || 600); // world units per pixel at the pivot
      c.position = vec3.add(c.position, vec3.add(vec3.scale(right(c), -dx * k), vec3.scale(up(c), dy * k)));
    } else if (G().drag) {
      const [x, y] = local(e);
      G().move(x, y, e.ctrlKey || e.metaKey);
    } else if (e.target === V.canvas && st.mode === 'edit') {
      const [x, y] = local(e);
      G().hover = G().hitTest(x, y);
    }
  }

  function onUp(e) {
    if (e.button === 2) V.look = false;
    if (e.button === 1 || e.button === 0) V.pan = false;
    if (e.button !== 0) return;
    V.orbit = false;
    if (G().drag) G().end();
    else if (V.click) {
      const [x, y] = local(e);
      if (Math.hypot(x - V.click[0], y - V.click[1]) < 5) {
        const rec = V.pick(x, y);
        ED.select(rec ? rec.id : null);
      }
    }
    V.click = null;
  }

  function onWheel(e) {
    e.preventDefault();
    const c = V.cam;
    if (V.look) { // like Unity: wheel while flying changes fly speed
      V.speed = Math.max(0.5, Math.min(200, V.speed * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
      return;
    }
    const amt = -Math.sign(e.deltaY) * Math.max(c.dist * 0.12, 0.15);
    c.position = vec3.add(c.position, vec3.scale(fwd(c), amt));
    c.dist = Math.max(0.3, c.dist - amt);
  }

  function onDrop(e) {
    e.preventDefault();
    const data = (e.dataTransfer && e.dataTransfer.getData('text/plain')) || '';
    const [type, key] = data.split(':');
    const [x, y] = local(e);
    const rec = V.pick(x, y);
    if (type === 'script') {
      if (rec) ED.addScript(rec, key);
      else ED.console.warn('Drop scripts onto an object', 'Editor');
    } else if (type === 'asset') {
      let p = V.lastHit;
      if (!p) {
        const r = V.ray(x, y);
        p = r.dir[1] < -1e-3 ? vec3.add(r.origin, vec3.scale(r.dir, -r.origin[1] / r.dir[1])) : V.spawnPoint();
      }
      ED.createFromAsset(key, { position: [p[0], p[1] + 0.5, p[2]].map((v) => Math.round(v * 100) / 100) });
    }
  }

  // Per frame: focus animation and RMB fly.
  V.update = function (dt) {
    const c = V.cam;
    if (V.anim) {
      const a = V.anim;
      a.t = Math.min(1, a.t + dt / 0.25);
      const k = 1 - Math.pow(1 - a.t, 3);
      c.position = a.from.map((v, i) => v + (a.to[i] - v) * k);
      c.dist = a.fromDist + (a.toDist - a.fromDist) * k;
      if (a.t >= 1) V.anim = null;
    }
    if (!V.look || document.pointerLockElement) return;
    const inp = st.engine.input;
    const mz = inp.isDown('KeyW') - inp.isDown('KeyS');
    const mx = inp.isDown('KeyD') - inp.isDown('KeyA');
    const my = inp.isDown('KeyE') - inp.isDown('KeyQ');
    const sp = V.speed * (inp.isDown('ShiftLeft', 'ShiftRight') ? 3 : 1) * dt;
    const move = vec3.add(vec3.add(vec3.scale(fwd(c), mz * sp), vec3.scale(right(c), mx * sp)), [0, my * sp, 0]);
    c.position = vec3.add(c.position, move);
  };

  V.applyCamera = function () {
    const cam = st.engine.camera, c = V.cam;
    cam.position = [...c.position];
    cam.yaw = c.yaw;
    cam.pitch = c.pitch;
    cam.orientation = null;
    cam.fov = FOV;
  };

  V.focus = function (rec) {
    if (!rec) return;
    const m = rec.entity.matrix, center = [m[12], m[13], m[14]];
    const r = Math.max(...[0, 1, 2].map((i) => Math.hypot(m[i * 4], m[i * 4 + 1], m[i * 4 + 2])));
    const dist = Math.min(200, Math.max(1.5, r * 1.6 + 1));
    const c = V.cam;
    V.anim = { t: 0, from: [...c.position], to: vec3.sub(center, vec3.scale(fwd(c), dist)), fromDist: c.dist, toDist: dist };
  };

  V.viewProj = () => st.engine.camera.viewProjection(V.canvas.width / V.canvas.height || 1);
  V.ray = (x, y) => ED.ray(V.viewProj(), x, y, V.canvas.clientWidth || 1, V.canvas.clientHeight || 1);

  // Closest active mesh under the pixel (ray vs each entity's local unit box).
  V.pick = function (x, y) {
    const ray = V.ray(x, y);
    let best = null, bestT = Infinity;
    for (const rec of ED.world.objects) {
      const e = rec.entity;
      if (!e.mesh || !ED.world.activeInHierarchy(rec)) continue;
      const inv = mat4.invert(e.matrix);
      const t = ED.rayBox(ED.transformPoint(inv, ray.origin), ED.transformDir(inv, ray.dir));
      if (t !== null && t < bestT) { bestT = t; best = rec; }
    }
    V.lastHit = best ? vec3.add(ray.origin, vec3.scale(ray.dir, bestT)) : null;
    return best;
  };

  // Small XYZ axes indicator in the corner of the view.
  V.drawAxes = function () {
    const cv = V.axes;
    const g = cv && cv.getContext('2d');
    if (!g) return;
    const cam = st.engine.camera;
    const f = cam.forward(), r = cam.right(), u = vec3.cross(r, f);
    const w = cv.width, h = cv.height, cx = w / 2, cy = h / 2, L = w * 0.3;
    g.clearRect(0, 0, w, h);
    const items = [];
    const defs = [['X', '#e8453c'], ['Y', '#86d13f'], ['Z', '#3f82f0']];
    defs.forEach(([n, col], i) => {
      for (const s of [1, -1]) {
        const a = [0, 0, 0];
        a[i] = s;
        items.push({ x: vec3.dot(a, r), y: -vec3.dot(a, u), z: vec3.dot(a, f), col: s > 0 ? col : '#9a9a9a', n: s > 0 ? n : '' });
      }
    });
    items.sort((a, b) => b.z - a.z); // farthest first
    for (const it of items) {
      const px = cx + it.x * L, py = cy + it.y * L;
      if (it.n) {
        g.strokeStyle = it.col;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(px, py);
        g.stroke();
      }
      g.fillStyle = it.col;
      g.beginPath();
      g.arc(px, py, it.n ? 7 : 4, 0, Math.PI * 2);
      g.fill();
      if (it.n) {
        g.fillStyle = '#1a1a1a';
        g.font = 'bold 9px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(it.n, px, py + 0.5);
      }
    }
  };

  V.saveState = () => JSON.stringify({ cam: V.cam, speed: V.speed });
  V.loadState = function (s) {
    const d = JSON.parse(s);
    if (d && d.cam && Array.isArray(d.cam.position)) Object.assign(V.cam, d.cam);
    if (d && d.speed) V.speed = d.speed;
  };
})();
