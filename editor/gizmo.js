// Editor-only scene helpers: ground grid, selection outline, and the move / rotate / scale gizmos.
// Gizmo handles are overlay entities (drawn on top after a depth clear) with a hand-set matrix.
(function () {
  const TE = window.TE, ED = TE.ED;
  const { vec3, mat4, geometry, Entity } = TE;

  const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const COLORS = [[0.95, 0.22, 0.2], [0.45, 0.9, 0.2], [0.2, 0.5, 1]];
  const HOT = [1, 0.85, 0.1];
  const SNAP = { move: 0.5, rotate: Math.PI / 12, scale: 0.1 };
  const st = ED.state;

  const G = (ED.gizmo = { handles: [], helpers: [], edges: [], hover: null, drag: null, engine: null });

  // Entity whose matrix is set directly (e._m) instead of from position/rotation/scale.
  function fixed(opts) {
    const e = new Entity(Object.assign({ castShadow: false }, opts));
    e._m = mat4.identity();
    Object.defineProperty(e, 'matrix', { get: () => e._m });
    return e;
  }

  G.init = function (engine) {
    G.engine = engine;
    const r = engine.renderer, scene = engine.scene;
    const part = (geo, t, rot = [0, 0, 0], s = [1, 1, 1]) => ({ geo, matrix: mat4.fromTRS(t, rot, s) });

    // Ground grid: thin boxes merged into one mesh, major line every 10 units, colored X/Z axes.
    const lines = [];
    const N = 50;
    for (let i = -N; i <= N; i++) {
      const major = i % 10 === 0;
      const c = major ? [0.55, 0.55, 0.55] : [0.38, 0.38, 0.38];
      const w = major ? 0.03 : 0.015;
      lines.push(part(geometry.box(), [0, 0, i], [0, 0, 0], [N * 2, 0.01, w]));
      lines[lines.length - 1].color = i === 0 ? [0.9, 0.25, 0.25] : c; // X axis line (along X at z = 0)
      lines.push(part(geometry.box(), [i, 0, 0], [0, 0, 0], [w, 0.01, N * 2]));
      lines[lines.length - 1].color = i === 0 ? [0.25, 0.45, 0.95] : c; // Z axis line
    }
    const grid = scene.add(new Entity({ name: '__grid', mesh: r.createMesh(geometry.merge(lines)), castShadow: false, shininess: 2000 }));
    G.helpers.push(grid);

    // Selection outline: 12 thin edge boxes.
    for (let i = 0; i < 12; i++) {
      const e = scene.add(fixed({ name: '__edge', mesh: null, color: [0, 0, 0], emissive: [1, 0.55, 0.1], shininess: 2000 }));
      e.mesh = null;
      G.edges.push(e);
    }
    G.boxMesh = r.createMesh(geometry.box());

    // Handle meshes, all pointing along +Y (rings: torus around +X).
    const arrow = r.createMesh(geometry.merge([
      part(geometry.cylinder(0.022, 0.8, 8), [0, 0.4, 0]),
      part(geometry.cone(0.075, 0.24, 14), [0, 0.88, 0]),
    ]));
    const scaleArrow = r.createMesh(geometry.merge([
      part(geometry.cylinder(0.022, 0.86, 8), [0, 0.43, 0]),
      part(geometry.box(), [0, 0.93, 0], [0, 0, 0], [0.14, 0.14, 0.14]),
    ]));
    const ring = r.createMesh(geometry.torus(1, 0.022, 64, 6));
    const alignY = [[0, 0, -Math.PI / 2], [0, 0, 0], [Math.PI / 2, 0, 0]];
    const alignX = [[0, 0, 0], [0, 0, Math.PI / 2], [0, -Math.PI / 2, 0]];

    const add = (tool, axis, mesh, align, color) => {
      const e = scene.add(fixed({ name: '__gizmo', mesh, color: [0, 0, 0], emissive: color, shininess: 4000, overlay: true }));
      e.visible = false;
      G.handles.push({ tool, axis, entity: e, color, align });
    };
    for (let a = 0; a < 3; a++) {
      add('move', a, arrow, mat4.fromTRS([0, 0, 0], alignY[a], [1, 1, 1]), COLORS[a]);
      add('rotate', a, ring, mat4.fromTRS([0, 0, 0], alignX[a], [1, 1, 1]), COLORS[a]);
      add('scale', a, scaleArrow, mat4.fromTRS([0, 0, 0], alignY[a], [1, 1, 1]), COLORS[a]);
    }
    add('scale', -1, G.boxMesh, mat4.fromTRS([0, 0, 0], [0, 0, 0], [0.17, 0.17, 0.17]), [0.85, 0.85, 0.85]); // uniform
  };

  // Gizmo frame for a record: world origin, unit axes, and a size that stays constant on screen.
  function frameFor(rec, tool) {
    const m = rec.entity.matrix;
    const origin = [m[12], m[13], m[14]];
    const local = tool === 'scale' || st.space === 'local';
    const axes = local
      ? [0, 1, 2].map((i) => { const a = vec3.normalize([m[i * 4], m[i * 4 + 1], m[i * 4 + 2]]); return a[0] || a[1] || a[2] ? a : AXES[i]; })
      : AXES;
    const cam = G.engine.camera;
    const size = Math.max(0.01, vec3.distance(cam.position, origin) * Math.tan(cam.fov / 2) * 0.24);
    return { origin, axes, size };
  }

  function projector() {
    const c = G.engine.renderer.canvas;
    const vp = G.engine.camera.viewProjection(c.width / c.height || 1);
    return (p) => ED.project(vp, p, c.clientWidth, c.clientHeight);
  }

  const gizmoTool = () => (st.mode === 'edit' && ['move', 'rotate', 'scale'].includes(st.tool) ? st.tool : null);

  // Point on the rotate ring of axis k at angle t; u x v = axis so increasing t is a positive rotation.
  const ringPoint = (f, k, t) => {
    const u = f.axes[(k + 1) % 3], v = f.axes[(k + 2) % 3];
    return vec3.add(f.origin, vec3.scale(vec3.add(vec3.scale(u, Math.cos(t)), vec3.scale(v, Math.sin(t))), f.size));
  };
  const RING_N = 48;

  // Closest ring sample to the mouse: { d, t }.
  function ringHit(f, k, P, x, y) {
    let best = { d: Infinity, t: 0 };
    let prev = P(ringPoint(f, k, 0));
    for (let i = 1; i <= RING_N; i++) {
      const t = (i / RING_N) * Math.PI * 2, p = P(ringPoint(f, k, t));
      if (p && prev) {
        const d = ED.segDist(x, y, prev, p);
        if (d < best.d) best = { d, t: t - Math.PI / RING_N };
      }
      prev = p;
    }
    return best;
  }

  G.hitTest = function (x, y) {
    const tool = gizmoTool(), rec = ED.selectedRec();
    if (!tool || !rec) return null;
    const f = frameFor(rec, tool), P = projector(), o = P(f.origin);
    if (!o) return null;
    let best = null, bestD = 8;
    for (const h of G.handles) {
      if (h.tool !== tool) continue;
      let d;
      if (h.axis < 0) d = Math.hypot(x - o[0], y - o[1]) - 5;
      else if (tool === 'rotate') d = ringHit(f, h.axis, P, x, y).d;
      else {
        const p1 = P(vec3.add(f.origin, vec3.scale(f.axes[h.axis], f.size)));
        if (!p1) continue;
        d = ED.segDist(x, y, o, p1);
      }
      if (d < bestD) { bestD = d; best = h; }
    }
    return best;
  };

  G.begin = function (h, x, y) {
    const rec = ED.selectedRec();
    if (!rec) return;
    const e = rec.entity, f = frameFor(rec, h.tool), P = projector(), o = P(f.origin) || [x, y];
    const d = { handle: h, rec, x, y, f, pos: [...e.position], rot: [...e.rotation], scl: [...e.scale] };
    d.parentInv = e.parent ? mat4.invert(e.parent.matrix) : null;
    if (h.tool === 'rotate') {
      const { t } = ringHit(f, h.axis, P, x, y);
      const a = P(ringPoint(f, h.axis, t - 0.05)), b = P(ringPoint(f, h.axis, t + 0.05)), c = P(ringPoint(f, h.axis, t));
      d.tangent = a && b ? (() => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; })() : [1, 0];
      d.radius = c ? Math.max(30, Math.hypot(c[0] - o[0], c[1] - o[1])) : 60;
    } else if (h.axis >= 0) {
      const p1 = P(vec3.add(f.origin, vec3.scale(f.axes[h.axis], f.size))) || [o[0] + 60, o[1]];
      d.screenAxis = [p1[0] - o[0], p1[1] - o[1]];
    }
    G.drag = d;
  };

  G.move = function (x, y, snap) {
    const d = G.drag;
    if (!d || d.rec.removed) return;
    const e = d.rec.entity, h = d.handle, dx = x - d.x, dy = y - d.y;
    const along = () => {
      const s = d.screenAxis, l2 = s[0] * s[0] + s[1] * s[1];
      return l2 < 16 ? 0 : (dx * s[0] + dy * s[1]) / l2; // in gizmo-size units
    };
    if (h.tool === 'move') {
      let amt = along() * d.f.size;
      if (snap) amt = Math.round(amt / SNAP.move) * SNAP.move;
      let wd = vec3.scale(d.f.axes[h.axis], amt);
      if (d.parentInv) wd = ED.transformDir(d.parentInv, wd);
      e.position = vec3.add(d.pos, wd);
    } else if (h.tool === 'rotate') {
      let ang = (dx * d.tangent[0] + dy * d.tangent[1]) / d.radius;
      if (snap) ang = Math.round(ang / SNAP.rotate) * SNAP.rotate;
      let axis = d.f.axes[h.axis];
      if (d.parentInv) axis = vec3.normalize(ED.transformDir(d.parentInv, axis));
      const r0 = mat4.fromTRS([0, 0, 0], d.rot, [1, 1, 1]);
      e.rotation = ED.matToEuler(mat4.multiply(ED.axisAngleMat(axis, ang), r0));
    } else {
      const factor = h.axis < 0 ? 1 + (dx - dy) / 120 : 1 + along();
      e.scale = d.scl.map((v, k) => {
        if (h.axis >= 0 && k !== h.axis) return v;
        const s = v * factor;
        return snap ? Math.round(s / SNAP.scale) * SNAP.scale : s;
      });
    }
  };

  G.end = function () {
    const had = !!G.drag;
    G.drag = null;
    if (had) ED.commit();
  };

  // Called every frame: place handles, colors, selection outline, helper visibility.
  G.update = function () {
    const edit = st.mode === 'edit';
    for (const h of G.helpers) h.visible = edit;
    const rec = ED.selectedRec();
    const tool = gizmoTool();
    const f = rec && tool ? frameFor(rec, tool) : null;
    for (const h of G.handles) {
      const on = !!f && h.tool === tool;
      h.entity.visible = on;
      if (!on) continue;
      const s = f.size, a = f.axes, o = f.origin;
      const frame = new Float32Array([
        a[0][0] * s, a[0][1] * s, a[0][2] * s, 0,
        a[1][0] * s, a[1][1] * s, a[1][2] * s, 0,
        a[2][0] * s, a[2][1] * s, a[2][2] * s, 0,
        o[0], o[1], o[2], 1,
      ]);
      h.entity._m = mat4.multiply(frame, h.align);
      const hot = G.drag ? G.drag.handle === h : G.hover === h;
      h.entity.material.emissive = hot ? HOT : h.color;
    }

    // Selection outline around the unit box of the selected mesh.
    const show = edit && rec && rec.entity.mesh && ED.world.activeInHierarchy(rec);
    if (!show) {
      for (const e of G.edges) e.mesh = null;
      return;
    }
    const m = rec.entity.matrix;
    const corners = [];
    for (let i = 0; i < 8; i++) corners.push(ED.transformPoint(m, [i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5]));
    const w = Math.max(0.004, vec3.distance(G.engine.camera.position, [m[12], m[13], m[14]]) * 0.0025);
    let n = 0;
    for (let b = 0; b < 3; b++) {
      for (let i = 0; i < 8; i++) {
        if (i & (1 << b)) continue;
        const e = G.edges[n++];
        e.mesh = G.boxMesh;
        e._m = mat4.segment(corners[i], corners[i | (1 << b)], w);
      }
    }
  };
})();
