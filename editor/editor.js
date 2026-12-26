// Editor entry point: creates the engine, wires toolbar / menus / project panel / shortcuts,
// and owns undo-redo (JSON snapshots) plus localStorage autosave.
(function () {
  const TE = window.TE, ED = TE.ED;
  const el = ED.el;
  const st = ED.state;
  const $ = (id) => document.getElementById(id);
  const KEY = 'tengine.editor.scene', VIEW_KEY = 'tengine.editor.view';

  // ---------- Undo / redo ----------
  // `baseline` is the last committed scene JSON; a commit pushes it when the scene changed.
  const U = { undo: [], redo: [], baseline: null, max: 100 };

  ED.commit = function () {
    if (st.mode === 'play') return; // play-mode changes are thrown away on Stop
    const now = ED.world.toJSON();
    if (now === U.baseline) return;
    if (U.baseline != null) {
      U.undo.push(U.baseline);
      if (U.undo.length > U.max) U.undo.shift();
    }
    U.redo = [];
    U.baseline = now;
    ED.storage.set(KEY, now);
    updateMenus();
  };

  ED.resetHistory = function () {
    U.undo = [];
    U.redo = [];
    U.baseline = ED.world.toJSON();
    updateMenus();
  };

  function restore(json) {
    const sel = st.selected;
    ED.world.load(JSON.parse(json));
    st.selected = ED.world.byId(sel) ? sel : null;
    ED.storage.set(KEY, json);
    ED.emit('scene');
    ED.emit('selection');
    updateMenus();
  }

  ED.undo = function () {
    if (st.mode === 'play' || !U.undo.length) return;
    U.redo.push(U.baseline);
    U.baseline = U.undo.pop();
    restore(U.baseline);
  };

  ED.redo = function () {
    if (st.mode === 'play' || !U.redo.length) return;
    U.undo.push(U.baseline);
    U.baseline = U.redo.pop();
    restore(U.baseline);
  };

  // ---------- Object commands ----------
  ED.createFromAsset = function (key, opts = {}) {
    const a = ED.assets.find((x) => x.key === key);
    if (!a) return null;
    const d = a.make();
    d.parent = opts.parent ?? null;
    d.transform = Object.assign({ position: opts.position || (d.parent != null ? [0, 0, 0] : ED.view.spawnPoint()) }, d.transform);
    const rec = ED.world.create(d);
    ED.world.link();
    ED.emit('hierarchy');
    ED.select(rec.id);
    ED.commit();
    return rec;
  };

  ED.addScript = function (rec, key) {
    const t = ED.scriptTemplates.find((x) => x.key === key) || ED.scriptTemplates[ED.scriptTemplates.length - 1];
    rec.scripts.push(t.code);
    if (t.rigidbody && !rec.rigidbody) rec.rigidbody = Object.assign(ED.world.defaultRigidbody(), t.rigidbody);
    ED.emit('hierarchy');
    ED.select(rec.id);
    ED.commit();
  };

  ED.deleteSelected = function () {
    const rec = ED.selectedRec();
    if (!rec) return;
    if (st.mode === 'play') ED.play.destroy(rec);
    else ED.world.remove(rec);
    ED.select(null);
    ED.emit('hierarchy');
    ED.commit();
  };

  ED.duplicateSelected = function () {
    const rec = ED.selectedRec();
    if (!rec) return;
    const copy = ED.world.duplicate(rec);
    ED.emit('hierarchy');
    ED.select(copy.id);
    ED.commit();
  };

  // ---------- File commands ----------
  function loadScene(data, label) {
    if (st.mode === 'play') ED.play.stop();
    ED.world.load(data);
    st.selected = null;
    ED.emit('scene');
    ED.emit('selection');
    ED.commit();
    if (label) ED.console.log(label, 'Editor');
  }

  const File = {
    new: () => loadScene(ED.newScene(), 'New scene'),
    example: () => loadScene(ED.exampleScene(), 'Loaded example scene'),
    save() {
      if (st.mode === 'play') return ED.console.warn('Stop Play mode before saving', 'Editor');
      const ok = ED.storage.set(KEY, ED.world.toJSON()) && ED.storage.set(VIEW_KEY, ED.view.saveState());
      if (ok) ED.console.log('Scene saved to browser storage', 'Editor');
      else ED.console.error('Could not save: localStorage is unavailable', 'Editor');
    },
    export() {
      const json = JSON.stringify(st.mode === 'play' ? JSON.parse(ED.play.snapshot) : ED.world.serialize(), null, 2);
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = el('a', { href: url, download: 'scene.json' });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    import: () => $('import-file').click(),
  };

  function onImportFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        loadScene(JSON.parse(reader.result), 'Imported ' + file.name);
      } catch (err) {
        ED.console.error('Import failed: ' + err.message, 'Editor');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  // ---------- Toolbar ----------
  ED.setTool = function (t) {
    st.tool = t;
    ED.gizmo.hover = null;
    for (const b of document.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
  };

  function menu(id, items) {
    const root = $(id), list = root.querySelector('.menu-list');
    list.innerHTML = '';
    for (const it of items) {
      if (it.sep) { list.append(el('div.ctx-sep')); continue; }
      const row = el('div.ctx-item', {}, el('span', { textContent: it.label }), el('span.ctx-key', { textContent: it.shortcut || '' }));
      if (it.id) row.id = it.id;
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (row.classList.contains('disabled')) return;
        ED.closeMenus();
        it.action();
      });
      list.append(row);
    }
    root.querySelector('.menu-btn').addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const open = root.classList.contains('open');
      ED.closeMenus();
      if (!open) root.classList.add('open');
    });
  }

  function updateMenus() {
    const set = (id, on) => { const n = $(id); if (n) n.classList.toggle('disabled', !on); };
    const edit = st.mode === 'edit';
    set('mi-undo', edit && U.undo.length > 0);
    set('mi-redo', edit && U.redo.length > 0);
  }

  function buildToolbar() {
    menu('file-menu', [
      { label: 'New Scene', action: File.new },
      { label: 'Load Example Scene', action: File.example },
      { sep: true },
      { label: 'Save', shortcut: 'Ctrl+S', action: File.save },
      { label: 'Export JSON…', action: File.export },
      { label: 'Import JSON…', action: File.import },
    ]);
    menu('edit-menu', [
      { label: 'Undo', shortcut: 'Ctrl+Z', id: 'mi-undo', action: ED.undo },
      { label: 'Redo', shortcut: 'Ctrl+Y', id: 'mi-redo', action: ED.redo },
      { sep: true },
      { label: 'Duplicate', shortcut: 'Ctrl+D', action: ED.duplicateSelected },
      { label: 'Delete', shortcut: 'Del', action: ED.deleteSelected },
      { label: 'Frame Selected', shortcut: 'F', action: () => ED.view.focus(ED.selectedRec()) },
      { sep: true },
      { label: 'Clear Console on Play', action: () => {
        ED.console.clearOnPlay = !ED.console.clearOnPlay;
        ED.console.log('Clear on Play: ' + (ED.console.clearOnPlay ? 'on' : 'off'), 'Editor');
      } },
    ]);
    menu('go-menu', ED.assets.map((a) => ({ label: a.label, action: () => ED.createFromAsset(a.key) })));

    for (const b of document.querySelectorAll('[data-tool]')) b.addEventListener('click', () => ED.setTool(b.dataset.tool));
    $('space-btn').addEventListener('click', () => {
      st.space = st.space === 'global' ? 'local' : 'global';
      $('space-btn').textContent = st.space === 'global' ? 'Global' : 'Local';
    });
    $('btn-play').addEventListener('click', () => ED.play.toggle());
    $('btn-pause').addEventListener('click', () => ED.play.pause());
    $('btn-stop').addEventListener('click', () => ED.play.stop());
    $('import-file').addEventListener('change', onImportFile);
    $('h-create').addEventListener('click', (e) => {
      e.stopPropagation();
      const r = $('h-create').getBoundingClientRect();
      ED.contextMenu(r.left, r.bottom + 2, ED.hierarchy.createItems(null));
    });
    ED.setTool(st.tool);
  }

  function updateModeUI() {
    const play = st.mode === 'play';
    document.body.classList.toggle('playing', play);
    $('btn-play').classList.toggle('on', play);
    $('btn-pause').classList.toggle('on', st.paused);
    $('btn-pause').disabled = !play;
    $('btn-stop').disabled = !play;
    $('view-hint').textContent = !play ? '' : st.paused ? 'Paused' : 'Click the view to capture the mouse · Esc releases it';
    updateMenus();
  }

  // ---------- Project / Console panels ----------
  function tile(kind, item, onClick) {
    const t = el('div.tile', { draggable: true, title: kind === 'script' ? 'Click: add to selection · drag onto an object' : 'Click: create · drag into Scene or Hierarchy' },
      el('div.tile-icon' + (kind === 'script' ? '.script' : ''), { textContent: item.icon }),
      el('div.tile-label', { textContent: item.label }));
    t.addEventListener('click', onClick);
    t.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', kind + ':' + item.key);
      e.dataTransfer.effectAllowed = 'copy';
    });
    return t;
  }

  function buildProject() {
    const p = $('project');
    p.append(el('div.proj-section', { textContent: 'Assets / Primitives' }));
    p.append(el('div.tiles', {}, ...ED.assets.map((a) => tile('asset', a, () => ED.createFromAsset(a.key)))));
    p.append(el('div.proj-section', { textContent: 'Assets / Scripts' }));
    p.append(el('div.tiles', {}, ...ED.scriptTemplates.map((s) => tile('script', s, () => {
      let rec = ED.selectedRec();
      if (!rec) {
        rec = ED.createFromAsset(s.key === 'fps' ? 'camera' : 'empty');
        rec.name = s.key === 'fps' ? 'Player' : s.label;
        rec.entity.name = rec.name;
      }
      ED.addScript(rec, s.key);
    }))));
  }

  function buildTabs() {
    for (const t of document.querySelectorAll('.tab')) {
      t.addEventListener('click', () => {
        for (const o of document.querySelectorAll('.tab')) o.classList.toggle('active', o === t);
        for (const b of document.querySelectorAll('.tab-body')) b.classList.toggle('hidden', b.id !== t.dataset.tab);
        $('console-tools').classList.toggle('hidden', t.dataset.tab !== 'console');
      });
    }
    $('console-clear').addEventListener('click', () => ED.console.clear());
  }

  // ---------- Keyboard ----------
  function bindKeys() {
    // Stop keys typed into fields from reaching TE.Input (it preventDefaults Space / arrows on window).
    document.addEventListener('keydown', (e) => { if (ED.isTyping(e.target)) e.stopPropagation(); });
    window.addEventListener('keydown', (e) => {
      if (ED.isTyping(e.target)) return;
      const ctrl = e.ctrlKey || e.metaKey, k = e.code;
      if (ctrl) {
        const act = {
          KeyZ: () => (e.shiftKey ? ED.redo() : ED.undo()),
          KeyY: ED.redo,
          KeyD: ED.duplicateSelected,
          KeyS: File.save,
          KeyP: ED.play.toggle,
        }[k];
        if (act) { e.preventDefault(); act(); }
        return;
      }
      if (st.mode === 'play' || ED.view.look || e.altKey) return; // keys belong to the game / fly camera
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); ED.deleteSelected(); }
      else if (k === 'KeyF') ED.view.focus(ED.selectedRec());
      else if (k === 'F2' && ED.selectedRec()) ED.hierarchy.rename(ED.selectedRec());
      else if (k === 'Escape') ED.select(null);
      else {
        const tool = { KeyQ: 'hand', KeyW: 'move', KeyE: 'rotate', KeyR: 'scale' }[k];
        if (tool) ED.setTool(tool);
      }
    });
  }

  // ---------- Boot ----------
  function loadInitial() {
    let ok = false;
    const saved = ED.storage.get(KEY);
    if (saved) {
      try {
        ED.world.load(JSON.parse(saved));
        ok = true;
        ED.console.log('Restored autosaved scene', 'Editor');
      } catch (err) {
        ED.console.warn('Could not restore autosave: ' + err.message, 'Editor');
      }
    }
    if (!ok) ED.world.load(ED.exampleScene());
    const view = ED.storage.get(VIEW_KEY);
    if (view) try { ED.view.loadState(view); } catch (err) { /* ignore a bad view state */ }
    ED.resetHistory();
    ED.storage.set(KEY, U.baseline);
    ED.emit('scene');
    ED.emit('selection');
  }

  let statusTimer = 0;
  function frame(dt) {
    ED.view.update(dt);
    if (st.mode === 'play') ED.play.lateUpdate(dt);
    else ED.view.applyCamera();
    ED.gizmo.update();
    ED.inspector.refresh();
    ED.view.drawAxes();
    statusTimer += dt;
    if (statusTimer > 0.5) {
      statusTimer = 0;
      const n = ED.world.objects.length;
      $('status').textContent = `${n} object${n === 1 ? '' : 's'} · ${st.engine.fps} FPS`;
    }
  }

  ED.init = function () {
    const canvas = $('canvas');
    let engine;
    try {
      engine = new TE.Engine(canvas, { pointerLock: false });
    } catch (err) {
      $('view-hint').textContent = 'Could not start: ' + err.message;
      throw err;
    }
    engine.simulate = false;
    st.engine = engine;
    ED.console.mount($('console'), $('console-badge'));
    ED.world.init(engine);
    ED.gizmo.init(engine);
    ED.view.init(canvas, $('axes'));
    ED.hierarchy.mount($('h-list'));
    ED.inspector.mount($('insp'));
    ED.play.init(engine);
    buildToolbar();
    buildProject();
    buildTabs();
    bindKeys();
    ED.on('mode', updateModeUI);
    loadInitial();
    updateModeUI();
    window.addEventListener('beforeunload', () => {
      if (st.mode === 'edit') ED.storage.set(KEY, ED.world.toJSON());
      ED.storage.set(VIEW_KEY, ED.view.saveState());
    });
    engine.on('lateUpdate', frame);
    engine.start();
    ED.console.log('T-Engine Editor ready. Press Play (Ctrl+P) to try the scene.', 'Editor');
  };

  ED.init();
})();
