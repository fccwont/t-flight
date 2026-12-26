// Play mode: snapshot the scene, create physics bodies, compile and run object scripts, drive the game
// camera, and restore the snapshot exactly on Stop.
(function () {
  const TE = window.TE, ED = TE.ED;
  const st = ED.state;

  const P = (ED.play = { scripts: [], snapshot: null, engine: null });
  const API = ['entity', 'object', 'engine', 'input', 'TE', 'log', 'warn', 'error', 'spawn', 'destroy', 'find'];
  const HEADER_LINES = 3; // "function anonymous(...\n) {\n" + "use strict" line

  P.init = function (engine) {
    P.engine = engine;
    engine.on('update', (dt) => P.update(dt)); // only fires while engine.simulate is true
  };

  const scriptName = (rec, i) => {
    const m = /^\s*\/\/\s*([^:\n]+)/.exec(rec.scripts[i] || '');
    return `${rec.name} › ${m ? m[1].trim() : 'Script ' + (i + 1)}`;
  };

  function report(inst, err, phase) {
    inst.dead = true;
    let where = '';
    const m = err && err.stack && /<anonymous>:(\d+):(\d+)/.exec(err.stack);
    if (m) where = ` (line ${Math.max(1, +m[1] - HEADER_LINES)})`;
    const msg = err && err.message !== undefined ? `${err.name || 'Error'}: ${err.message}` : String(err);
    ED.console.error(`${msg}${where} in ${phase}() — script stopped`, inst.name);
  }

  function compile(rec, i) {
    const inst = { rec, index: i, name: scriptName(rec, i), dead: false, started: false, fns: null };
    const out = (type) => (...a) => ED.console.add(type, ED.console.format(a), inst.name);
    try {
      const factory = new Function(...API, '"use strict";\n' + rec.scripts[i] +
        '\n;return { start: typeof start === "function" ? start : null, update: typeof update === "function" ? update : null,' +
        ' lateUpdate: typeof lateUpdate === "function" ? lateUpdate : null };');
      inst.fns = factory(rec.entity, rec, P.engine, P.engine.input, TE, out('log'), out('warn'), out('error'), P.spawn, P.destroy, P.find);
    } catch (err) {
      report(inst, err, err instanceof SyntaxError ? 'compile' : 'top-level');
    }
    P.scripts.push(inst);
    return inst;
  }

  function call(inst, fn, dt) {
    if (inst.dead || !inst.fns || !inst.fns[fn]) return;
    try {
      inst.fns[fn](dt);
    } catch (err) {
      report(inst, err, fn);
    }
  }

  // Bodies + scripts for one record (on Play, or when spawned at runtime).
  function activate(rec) {
    const rb = rec.rigidbody;
    if (rb && rb.enabled) {
      if (rec.parent != null) {
        ED.console.warn('Rigidbody ignored: only root objects can have physics (AABB uses world position)', rec.name);
      } else {
        const e = rec.entity;
        P.engine.physics.addBody(e, {
          static: !!rb.static,
          restitution: rb.restitution,
          friction: rb.friction,
          half: e.scale.map((s, k) => Math.abs(s * (rb.size ? rb.size[k] : 1)) / 2),
        });
      }
    }
    return rec.scripts.map((_, i) => compile(rec, i));
  }

  P.start = function () {
    if (st.mode === 'play') return;
    const W = ED.world, engine = P.engine;
    if (ED.gizmo.drag) ED.gizmo.end();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    ED.commit();
    P.snapshot = W.toJSON();
    if (ED.console.clearOnPlay) ED.console.clear();
    st.mode = 'play';
    st.paused = false;
    engine.physics.bodies = [];
    P.scripts = [];
    W.syncAll(); // hides editor-only icons
    for (const rec of [...W.objects]) if (W.activeInHierarchy(rec)) activate(rec);
    for (const inst of [...P.scripts]) {
      inst.started = true;
      call(inst, 'start');
    }
    if (!P.gameCamera()) ED.console.warn('No active Camera in the scene: showing the editor camera', 'Play');
    engine.simulate = true;
    ED.emit('mode');
  };

  P.pause = function () {
    if (st.mode !== 'play') return;
    st.paused = !st.paused;
    P.engine.simulate = !st.paused;
    if (st.paused && document.exitPointerLock && document.pointerLockElement) document.exitPointerLock();
    ED.emit('mode');
  };

  P.stop = function () {
    if (st.mode !== 'play') return;
    const engine = P.engine, sel = st.selected;
    engine.simulate = false;
    if (document.exitPointerLock && document.pointerLockElement) document.exitPointerLock();
    st.mode = 'edit';
    st.paused = false;
    P.scripts = [];
    ED.world.load(JSON.parse(P.snapshot));
    engine.camera.orientation = null;
    st.selected = ED.world.byId(sel) ? sel : null;
    ED.emit('mode');
    ED.emit('scene');
    ED.emit('selection');
  };

  P.toggle = () => (st.mode === 'play' ? P.stop() : P.start());

  P.update = function (dt) {
    if (st.mode !== 'play') return;
    for (const inst of [...P.scripts]) {
      if (inst.dead || inst.rec.removed || !ED.world.activeInHierarchy(inst.rec)) continue;
      if (!inst.started) {
        inst.started = true;
        call(inst, 'start');
      }
      call(inst, 'update', dt);
    }
    // Runtime objects with a lifetime.
    for (const rec of [...ED.world.objects]) {
      if (rec.lifetime == null) continue;
      rec.lifetime -= dt;
      if (rec.lifetime <= 0) P.destroy(rec);
    }
    P.scripts = P.scripts.filter((s) => !s.rec.removed);
  };

  // First active object with a Camera component.
  P.gameCamera = () => ED.world.objects.find((r) => r.camera && ED.world.activeInHierarchy(r)) || null;

  // After physics: game camera from the Camera object (then script lateUpdate may override it).
  P.lateUpdate = function (dt) {
    const rec = P.gameCamera();
    if (rec) {
      const cam = P.engine.camera, m = rec.entity.matrix;
      const f = TE.vec3.normalize([-m[8], -m[9], -m[10]]);
      cam.position = [m[12], m[13], m[14]];
      cam.yaw = Math.atan2(-f[0], -f[2]);
      cam.pitch = Math.asin(Math.max(-1, Math.min(1, f[1])));
      cam.fov = (rec.camera.fov * Math.PI) / 180;
    } else {
      ED.view.applyCamera();
    }
    if (st.paused) return;
    for (const inst of [...P.scripts]) {
      if (!inst.dead && inst.started && !inst.rec.removed && ED.world.activeInHierarchy(inst.rec)) call(inst, 'lateUpdate', dt);
    }
  };

  // ---------- Script API ----------
  // spawn('sphere', { name, position, rotation, scale, color, emissive, checker, rigidbody: {...}|true, scripts, lifetime })
  P.spawn = function (mesh = 'box', o = {}) {
    const W = ED.world;
    const rec = W.create({
      name: o.name || (mesh ? mesh[0].toUpperCase() + mesh.slice(1) : 'GameObject'),
      kind: mesh ? 'mesh' : 'empty',
      mesh,
      parent: o.parent && o.parent._rec ? o.parent._rec.id : null,
      transform: { position: o.position, rotation: o.rotation, scale: o.scale },
      material: Object.assign({}, o.color && { color: o.color }, o.emissive && { emissive: o.emissive }, o.checker != null && { checker: o.checker }),
      rigidbody: o.rigidbody ? Object.assign({}, o.rigidbody === true ? {} : o.rigidbody) : null,
      scripts: o.scripts || [],
    });
    rec.runtime = true;
    if (o.lifetime) rec.lifetime = o.lifetime;
    W.link();
    if (st.mode === 'play') activate(rec);
    ED.emit('hierarchy');
    return rec.entity;
  };

  P.destroy = function (target) {
    const rec = target && (target._rec || (target.entity && target));
    if (!rec || rec.removed) return;
    ED.world.remove(rec);
    if (ED.state.selected != null && !ED.world.byId(ED.state.selected)) ED.select(null);
    ED.emit('hierarchy');
  };

  P.find = function (name) {
    const rec = ED.world.objects.find((r) => r.name === name);
    return rec ? rec.entity : null;
  };
})();
