// Inspector panel: components of the selected object, or scene / lighting settings when nothing is selected.
// Inputs apply live; ED.commit() (undo + autosave) runs when an edit is finished (change event / scrub end).
(function () {
  const TE = window.TE, ED = TE.ED;
  const el = ED.el;
  const DEG = 180 / Math.PI;

  const I = (ED.inspector = { root: null, refreshers: [] });
  let onEdit = () => {}; // re-applies record state to the engine after a live edit

  I.mount = function (root) {
    I.root = root;
    for (const ev of ['selection', 'scene', 'mode']) ED.on(ev, I.render);
  };

  // Keep displayed values in sync with the engine (gizmos, scripts) without clobbering focused fields.
  I.refresh = function () {
    for (const fn of I.refreshers) fn();
  };

  const fmt = (v) => {
    const r = Math.round(v * 10000) / 10000;
    return String(Object.is(r, -0) ? 0 : r);
  };
  const focused = (n) => document.activeElement === n;
  const watch = (fn) => { I.refreshers.push(fn); fn(); };

  // ---------- Field builders ----------
  function numInput(get, set, opts = {}) {
    const inp = el('input.num', { type: 'text', spellcheck: false });
    const clamp = (v) => Math.max(opts.min ?? -Infinity, Math.min(opts.max ?? Infinity, v));
    const apply = () => {
      const v = parseFloat(inp.value);
      if (Number.isFinite(v)) { set(clamp(v)); onEdit(); }
    };
    inp.addEventListener('input', apply);
    inp.addEventListener('change', () => { apply(); inp.value = fmt(get()); ED.commit(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    watch(() => {
      if (focused(inp)) return;
      const s = fmt(get());
      if (inp.value !== s) inp.value = s;
    });
    return inp;
  }

  // Drag horizontally on a label to change a number (Shift = x10, Alt = x0.1), like Unity.
  function scrub(label, get, set, step, opts = {}) {
    label.classList.add('scrub');
    label.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      const x0 = e.clientX, v0 = get();
      const mv = (ev) => {
        const k = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
        let v = v0 + (ev.clientX - x0) * step * k;
        v = Math.max(opts.min ?? -Infinity, Math.min(opts.max ?? Infinity, v));
        set(Math.round(v / (step * 0.1)) * (step * 0.1));
        onEdit();
      };
      const up = () => {
        window.removeEventListener('mousemove', mv);
        window.removeEventListener('mouseup', up);
        ED.commit();
      };
      window.addEventListener('mousemove', mv);
      window.addEventListener('mouseup', up);
    });
  }

  const row = (label, ...controls) => el('div.row', {}, el('label.lbl', { textContent: label }), el('div.ctl', {}, ...controls));

  function numRow(label, get, set, step = 0.1, opts = {}) {
    const r = row(label, numInput(get, set, opts));
    scrub(r.firstChild, get, set, step, opts);
    return r;
  }

  // arr() returns the live array (entities may swap arrays); k = display multiplier (degrees).
  function vec3Row(label, arr, step = 0.05, k = 1) {
    const parts = ['X', 'Y', 'Z'].map((ax, i) => {
      const get = () => arr()[i] * k;
      const set = (v) => { arr()[i] = v / k; };
      const lab = el('span.axis.ax' + i, { textContent: ax });
      scrub(lab, get, set, step);
      return el('div.vfield', {}, lab, numInput(get, set));
    });
    return row(label, el('div.vec3', {}, ...parts));
  }

  function colorRow(label, get, set) {
    const inp = el('input.color', { type: 'color' });
    inp.addEventListener('input', () => { set(ED.rgb(inp.value)); onEdit(); });
    inp.addEventListener('change', () => ED.commit());
    watch(() => {
      const h = ED.hex(get());
      if (!focused(inp) && inp.value !== h) inp.value = h;
    });
    return row(label, inp);
  }

  function checkRow(label, get, set, after) {
    const inp = el('input', { type: 'checkbox' });
    inp.addEventListener('change', () => { set(inp.checked); onEdit(); if (after) after(); ED.commit(); });
    watch(() => { if (inp.checked !== !!get()) inp.checked = !!get(); });
    return row(label, inp);
  }

  function selectRow(label, options, get, set, after) {
    const sel = el('select', {}, ...options.map(([v, text]) => el('option', { value: v, textContent: text })));
    sel.addEventListener('change', () => { set(sel.value); onEdit(); if (after) after(); ED.commit(); });
    watch(() => { if (!focused(sel) && sel.value !== String(get())) sel.value = String(get()); });
    return row(label, sel);
  }

  function component(title, onRemove, ...body) {
    const bodyEl = el('div.comp-body', {}, ...body);
    const caret = el('span.caret', { textContent: '▾' });
    const head = el('div.comp-head', {}, caret, el('span.comp-title', { textContent: title }));
    if (onRemove) {
      head.append(el('button.comp-x', {
        title: 'Remove component', textContent: '×',
        onclick: (e) => { e.stopPropagation(); onRemove(); I.render(); ED.emit('hierarchy'); ED.commit(); },
      }));
    }
    head.addEventListener('click', () => {
      const hide = !bodyEl.classList.contains('hidden');
      bodyEl.classList.toggle('hidden', hide);
      caret.textContent = hide ? '▸' : '▾';
    });
    return el('div.comp', {}, head, bodyEl);
  }

  const scriptTitle = (code) => {
    const m = /^\s*\/\/\s*([^:\n]+)/.exec(code);
    return m ? m[1].trim() : 'Script';
  };

  function codeArea(get, set) {
    const ta = el('textarea.code', { spellcheck: false, rows: 14, wrap: 'off' });
    ta.value = get();
    ta.addEventListener('input', () => set(ta.value));
    ta.addEventListener('change', () => ED.commit());
    ta.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      e.preventDefault();
      if (ta.setRangeText) ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
      set(ta.value);
    });
    return ta;
  }

  // ---------- Panels ----------
  I.render = function () {
    I.refreshers = [];
    if (!I.root) return;
    I.root.innerHTML = '';
    const rec = ED.selectedRec();
    if (!rec) return renderSettings(I.root);
    const W = ED.world, e = rec.entity;
    onEdit = () => W.sync(rec);
    const root = I.root;

    // Header: active + name
    const active = el('input', { type: 'checkbox', title: 'Active' });
    active.checked = rec.active;
    active.addEventListener('change', () => {
      rec.active = active.checked;
      W.link();
      ED.emit('hierarchy');
      ED.commit();
    });
    const name = el('input.name', { type: 'text', spellcheck: false, value: rec.name });
    name.addEventListener('input', () => {
      rec.name = name.value;
      e.name = name.value;
      ED.emit('hierarchy');
    });
    name.addEventListener('change', () => ED.commit());
    name.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') name.blur(); });
    watch(() => { if (!focused(name) && name.value !== rec.name) name.value = rec.name; });
    root.append(el('div.insp-head', {}, active, name, el('span.insp-kind', { textContent: W.kind(rec) })));
    if (ED.state.mode === 'play') root.append(el('div.insp-note', { textContent: 'Play mode: changes are reverted on Stop.' }));

    root.append(component('Transform', null,
      vec3Row('Position', () => e.position, 0.05),
      vec3Row('Rotation', () => e.rotation, 0.5, DEG),
      vec3Row('Scale', () => e.scale, 0.02)));

    if (rec.mesh) {
      const m = rec.material;
      root.append(component('Mesh Renderer', () => { rec.mesh = null; W.sync(rec); },
        selectRow('Mesh', ED.MESH_TYPES.map((t) => [t, t[0].toUpperCase() + t.slice(1)]), () => rec.mesh, (v) => { rec.mesh = v; }),
        colorRow('Color', () => m.color, (v) => { m.color = v; }),
        colorRow('Emissive', () => m.emissive, (v) => { m.emissive = v; }),
        numRow('Checker Tiles', () => m.checker, (v) => { m.checker = v; }, 0.05, { min: 0 }),
        numRow('Shininess', () => m.shininess, (v) => { m.shininess = v; }, 0.5, { min: 1, max: 4096 }),
        checkRow('Cast Shadows', () => m.castShadow, (v) => { m.castShadow = v; })));
    }

    if (rec.camera) {
      const c = rec.camera;
      root.append(component('Camera', () => { rec.camera = null; W.sync(rec); },
        numRow('Field of View', () => c.fov, (v) => { c.fov = v; }, 0.5, { min: 10, max: 170 }),
        el('div.insp-note', { textContent: 'The first active Camera renders the game in Play mode.' })));
    }

    if (rec.rigidbody) {
      const rb = rec.rigidbody;
      root.append(component('Rigidbody', () => { rec.rigidbody = null; },
        checkRow('Enabled', () => rb.enabled, (v) => { rb.enabled = v; }),
        selectRow('Body Type', [['dynamic', 'Dynamic'], ['static', 'Static']], () => (rb.static ? 'static' : 'dynamic'), (v) => { rb.static = v === 'static'; }),
        numRow('Restitution', () => rb.restitution, (v) => { rb.restitution = v; }, 0.01, { min: 0, max: 1 }),
        numRow('Friction', () => rb.friction, (v) => { rb.friction = v; }, 0.05, { min: 0 }),
        vec3Row('Collider Size', () => rb.size, 0.01),
        el('div.insp-note', { textContent: 'Axis-aligned box collider = scale × size. Root objects only.' })));
    }

    rec.scripts.forEach((code, i) => {
      root.append(component('Script: ' + scriptTitle(code), () => { rec.scripts.splice(i, 1); },
        codeArea(() => rec.scripts[i], (v) => { rec.scripts[i] = v; })));
    });

    const add = el('button.add-comp', { textContent: 'Add Component' });
    add.addEventListener('click', () => {
      const r = add.getBoundingClientRect();
      ED.contextMenu(r.left, r.bottom + 2, addMenu(rec));
    });
    root.append(el('div.add-wrap', {}, add));
  };

  function addMenu(rec) {
    const W = ED.world;
    const done = () => { W.sync(rec); I.render(); ED.emit('hierarchy'); ED.commit(); };
    return [
      { label: 'Mesh Renderer', disabled: !!rec.mesh, action: () => { rec.mesh = 'box'; done(); } },
      { label: 'Rigidbody', disabled: !!rec.rigidbody, action: () => { rec.rigidbody = W.defaultRigidbody(); done(); } },
      { label: 'Camera', disabled: !!rec.camera, action: () => { rec.camera = { fov: 60 }; done(); } },
      { sep: true },
      ...ED.scriptTemplates.map((t) => ({ label: 'Script: ' + t.label, action: () => ED.addScript(rec, t.key) })),
    ];
  }

  function renderSettings(root) {
    const W = ED.world, s = W.settings;
    onEdit = () => W.applySettings();
    root.append(el('div.insp-head', {}, el('span.insp-title', { textContent: 'Scene Settings' })));
    root.append(el('div.insp-note', { textContent: 'Nothing selected. Click an object in the Scene or Hierarchy to inspect it.' }));
    root.append(component('Lighting', null,
      numRow('Sun Azimuth', () => s.light.azimuth, (v) => { s.light.azimuth = v; }, 0.5),
      numRow('Sun Elevation', () => s.light.elevation, (v) => { s.light.elevation = v; }, 0.5, { min: -90, max: 90 }),
      colorRow('Sun Color', () => s.light.color, (v) => { s.light.color = v; }),
      colorRow('Ambient Color', () => s.light.ambient, (v) => { s.light.ambient = v; })));
    root.append(component('Fog', null,
      colorRow('Fog Color', () => s.fog.color, (v) => { s.fog.color = v; }),
      numRow('Density', () => s.fog.density, (v) => { s.fog.density = v; }, 0.0005, { min: 0, max: 1 })));
    root.append(component('Sky', null,
      checkRow('Gradient Sky', () => s.sky.enabled, (v) => { s.sky.enabled = v; }),
      colorRow('Zenith Color', () => s.sky.zenith, (v) => { s.sky.zenith = v; }),
      colorRow('Horizon Color', () => s.sky.horizon, (v) => { s.sky.horizon = v; })));
  }
})();
