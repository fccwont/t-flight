// Editor core helpers: shared state, events, DOM building, menus, colors and transform math.
(function () {
  const TE = window.TE;
  const ED = (TE.ED = TE.ED || {});
  const { mat4, vec3, quat } = TE;

  // mode: 'edit' | 'play'; tool: 'hand' | 'move' | 'rotate' | 'scale'; space: 'global' | 'local'
  ED.state = { engine: null, selected: null, tool: 'move', space: 'global', mode: 'edit', paused: false };

  // Tiny pub/sub between panels. Events: selection, hierarchy, scene, mode.
  const handlers = {};
  ED.on = (ev, fn) => (handlers[ev] || (handlers[ev] = [])).push(fn);
  ED.emit = (ev, arg) => {
    for (const fn of handlers[ev] || []) fn(arg);
  };

  ED.selectedRec = () => (ED.state.selected == null ? null : ED.world.byId(ED.state.selected) || null);
  ED.select = (id) => {
    ED.state.selected = id ?? null;
    ED.emit('selection');
  };

  ED.storage = {
    get(k) {
      try { return window.localStorage.getItem(k); } catch (e) { return null; }
    },
    set(k, v) {
      try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; }
    },
  };

  // True when keyboard events belong to a text field (shortcuts must not fire).
  ED.isTyping = (t) =>
    !!t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable === true ||
      (t.tagName === 'INPUT' && t.type !== 'checkbox' && t.type !== 'button'));

  // el('div.a.b', { textContent, onclick, ... }, ...children)
  ED.el = function (tag, props, ...kids) {
    const [name, ...classes] = tag.split('.');
    const n = document.createElement(name || 'div');
    if (classes.length) n.className = classes.join(' ');
    for (const k in props || {}) {
      const v = props[k];
      if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (k === 'style') Object.assign(n.style, v);
      else if (k in n) n[k] = v;
      else n.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
    return n;
  };

  // ---------- Menus ----------
  // items: [{ label, action, shortcut, disabled } | { sep: true }]
  ED.contextMenu = function (x, y, items) {
    ED.closeMenus();
    const m = document.getElementById('ctx-menu');
    m.innerHTML = '';
    for (const it of items) {
      if (it.sep) { m.append(ED.el('div.ctx-sep')); continue; }
      const row = ED.el('div.ctx-item' + (it.disabled ? '.disabled' : ''), {},
        ED.el('span', { textContent: it.label }), ED.el('span.ctx-key', { textContent: it.shortcut || '' }));
      if (!it.disabled) {
        row.addEventListener('mousedown', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          ED.closeMenus();
          it.action();
        });
      }
      m.append(row);
    }
    m.classList.remove('hidden');
    m.style.left = Math.max(0, Math.min(x, window.innerWidth - m.offsetWidth - 4)) + 'px';
    m.style.top = Math.max(0, Math.min(y, window.innerHeight - m.offsetHeight - 4)) + 'px';
  };

  ED.closeMenus = function () {
    const m = document.getElementById('ctx-menu');
    if (m) m.classList.add('hidden');
    for (const d of document.querySelectorAll('.menu.open')) d.classList.remove('open');
  };

  document.addEventListener('mousedown', (e) => {
    const t = e.target;
    if (!t || !t.closest || !t.closest('#ctx-menu, .menu')) ED.closeMenus();
  });

  // ---------- Colors ([r,g,b] 0..1 <-> #rrggbb) ----------
  ED.hex = (c) =>
    '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
  ED.rgb = (h) => [1, 3, 5].map((i) => Math.round((parseInt(h.slice(i, i + 2), 16) / 255) * 1000) / 1000);

  // ---------- Transform math ----------
  ED.transformPoint = (m, p) => [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
  ED.transformDir = (m, d) => [
    m[0] * d[0] + m[4] * d[1] + m[8] * d[2],
    m[1] * d[0] + m[5] * d[1] + m[9] * d[2],
    m[2] * d[0] + m[6] * d[1] + m[10] * d[2],
  ];

  // Euler (mat4.fromTRS order: R = Rz * Ry * Rx) from a matrix with unit-length columns.
  ED.matToEuler = function (m) {
    const sy = Math.max(-1, Math.min(1, -m[2]));
    if (Math.abs(sy) < 0.99999) return [Math.atan2(m[6], m[10]), Math.asin(sy), Math.atan2(m[1], m[0])];
    return [Math.atan2(m[4] * sy, m[5]), (Math.sign(sy) * Math.PI) / 2, 0]; // gimbal lock: z = 0
  };

  ED.axisAngleMat = (axis, angle) => mat4.fromQTS([0, 0, 0], quat.fromAxisAngle(axis, angle), [1, 1, 1]);

  const round = (v) => Math.round(v * 1e5) / 1e5;

  // Split an affine matrix into position / euler rotation / scale (shear is lost).
  ED.decompose = function (m) {
    const s = [0, 1, 2].map((i) => Math.hypot(m[i * 4], m[i * 4 + 1], m[i * 4 + 2]) || 1e-9);
    const r = new Float32Array(16);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) r[i * 4 + k] = m[i * 4 + k] / s[i];
    r[15] = 1;
    return { position: [m[12], m[13], m[14]].map(round), rotation: ED.matToEuler(r).map(round), scale: s.map(round) };
  };

  // World point -> [x, y, w] in CSS pixels of a w*h view (null when behind the camera).
  ED.project = function (vp, p, w, h) {
    const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
    const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
    const cw = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
    if (cw <= 1e-5) return null;
    return [((x / cw) * 0.5 + 0.5) * w, (1 - ((y / cw) * 0.5 + 0.5)) * h, cw];
  };

  // Mouse ray through pixel (x, y).
  ED.ray = function (vp, x, y, w, h) {
    const inv = mat4.invert(vp);
    const nx = (x / w) * 2 - 1, ny = 1 - (y / h) * 2;
    const un = (z) => {
      const v = [nx, ny, z];
      const p = ED.transformPoint(inv, v);
      const pw = inv[3] * nx + inv[7] * ny + inv[11] * z + inv[15];
      return [p[0] / pw, p[1] / pw, p[2] / pw];
    };
    const a = un(-1), b = un(1);
    return { origin: a, dir: vec3.normalize(vec3.sub(b, a)) };
  };

  // Ray vs the unit box [-0.5, 0.5]^3. Returns the hit parameter t or null.
  ED.rayBox = function (o, d) {
    let tmin = -Infinity, tmax = Infinity;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-12) {
        if (o[k] < -0.5 || o[k] > 0.5) return null;
        continue;
      }
      let t1 = (-0.5 - o[k]) / d[k], t2 = (0.5 - o[k]) / d[k];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
    if (tmax < 0) return null;
    return tmin >= 0 ? tmin : 0;
  };

  // Distance from point (x, y) to screen segment a-b.
  ED.segDist = function (x, y, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0;
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
  };
})();
