// Hierarchy panel: nested object list with selection, rename, drag-to-parent, and context menu.
(function () {
  const TE = window.TE, ED = TE.ED;
  const el = ED.el;
  const ICON = { mesh: '■', camera: '▣', empty: '◌' };

  const H = (ED.hierarchy = { collapsed: new Set(), list: null, rows: new Map() });

  H.mount = function (list) {
    H.list = list;
    for (const ev of ['hierarchy', 'scene', 'mode']) ED.on(ev, H.render);
    ED.on('selection', H.updateSelection);
    list.addEventListener('dragover', (e) => e.preventDefault());
    list.addEventListener('drop', (e) => {
      e.preventDefault();
      onDrop(e, null);
    });
    list.addEventListener('mousedown', (e) => {
      if (e.target === list && e.button === 0) ED.select(null);
    });
    list.addEventListener('contextmenu', (e) => {
      if (e.target !== list) return;
      e.preventDefault();
      ED.contextMenu(e.clientX, e.clientY, H.createItems(null));
    });
  };

  H.render = function () {
    const W = ED.world, list = H.list;
    if (!list) return;
    list.innerHTML = '';
    H.rows = new Map();
    const walk = (parentId, depth) => {
      for (const rec of W.children(parentId)) {
        list.append(item(rec, depth));
        if (!H.collapsed.has(rec.id)) walk(rec.id, depth + 1);
      }
    };
    walk(null, 0);
  };

  // Selection changes only toggle classes (re-rendering would break dblclick / drag on the row).
  H.updateSelection = function () {
    const rec = ED.selectedRec();
    if (rec) {
      let expand = false;
      for (let p = ED.world.byId(rec.parent); p; p = ED.world.byId(p.parent)) {
        if (H.collapsed.delete(p.id)) expand = true;
      }
      if (expand) H.render();
    }
    for (const [id, row] of H.rows) row.classList.toggle('selected', id === ED.state.selected);
    const row = rec && H.rows.get(rec.id);
    if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
  };

  function item(rec, depth) {
    const W = ED.world;
    const hasKids = W.children(rec.id).length > 0;
    const row = el('div.h-item', { draggable: true });
    if (rec.id === ED.state.selected) row.classList.add('selected');
    if (!W.activeInHierarchy(rec)) row.classList.add('inactive');
    row.style.paddingLeft = 4 + depth * 14 + 'px';
    const arrow = el('span.h-arrow', { textContent: hasKids ? (H.collapsed.has(rec.id) ? '▸' : '▾') : '' });
    arrow.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (!hasKids) return;
      if (!H.collapsed.delete(rec.id)) H.collapsed.add(rec.id);
      H.render();
    });
    const kind = W.kind(rec);
    const name = el('span.h-name', { textContent: rec.name || '(unnamed)' });
    row.append(arrow, el('span.h-icon.k-' + kind, { textContent: ICON[kind] }), name);
    if (rec.scripts.length) row.append(el('span.h-tag', { textContent: '#', title: rec.scripts.length + ' script(s)' }));

    row.addEventListener('mousedown', (e) => {
      if (e.button === 0 || e.button === 2) ED.select(rec.id);
    });
    row.addEventListener('dblclick', () => H.rename(rec));
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      ED.contextMenu(e.clientX, e.clientY, H.itemMenu(rec));
    });
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', 'obj:' + rec.id);
      e.dataTransfer.effectAllowed = 'copyMove';
    });
    row.addEventListener('dragover', (e) => {
      e.preventDefault();
      row.classList.add('drop');
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      row.classList.remove('drop');
      onDrop(e, rec);
    });
    H.rows.set(rec.id, row);
    return row;
  }

  // Drops: objects (reparent), assets (create as child), scripts (attach).
  function onDrop(e, target) {
    const W = ED.world;
    const data = (e.dataTransfer && e.dataTransfer.getData('text/plain')) || '';
    const [type, key] = data.split(':');
    if (type === 'obj') {
      const rec = W.byId(+key);
      if (!rec || rec === target || (target && target.id === rec.parent)) return;
      if (!W.setParent(rec, target ? target.id : null)) {
        ED.console.warn(`Can't parent "${rec.name}" to its own child`, 'Hierarchy');
        return;
      }
      if (target) H.collapsed.delete(target.id);
      ED.emit('hierarchy');
      ED.commit();
    } else if (type === 'asset') {
      ED.createFromAsset(key, { parent: target ? target.id : null });
    } else if (type === 'script' && target) {
      ED.addScript(target, key);
    }
  }

  H.rename = function (rec) {
    const row = H.rows.get(rec.id);
    const span = row && row.querySelector('.h-name');
    if (!span) return;
    const inp = el('input.h-rename', { type: 'text', value: rec.name, spellcheck: false });
    span.replaceWith(inp);
    inp.focus();
    inp.select();
    row.draggable = false;
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      const v = inp.value.trim();
      if (ok && v && v !== rec.name) {
        rec.name = v;
        rec.entity.name = v;
        ED.commit();
      }
      H.render();
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
  };

  H.createItems = (parentId) =>
    ED.assets.map((a) => ({ label: 'Create ' + a.label, action: () => ED.createFromAsset(a.key, { parent: parentId }) }));

  H.itemMenu = (rec) => [
    { label: 'Create Empty Child', action: () => ED.createFromAsset('empty', { parent: rec.id }) },
    { label: 'Create Cube Child', action: () => ED.createFromAsset('cube', { parent: rec.id }) },
    { label: 'Create Sphere Child', action: () => ED.createFromAsset('sphere', { parent: rec.id }) },
    { sep: true },
    { label: 'Rename', shortcut: 'F2', action: () => H.rename(rec) },
    { label: 'Duplicate', shortcut: 'Ctrl+D', action: () => ED.duplicateSelected() },
    { label: 'Delete', shortcut: 'Del', action: () => ED.deleteSelected() },
    { sep: true },
    { label: 'Frame Selected', shortcut: 'F', action: () => ED.view.focus(rec) },
    { label: 'Unparent', disabled: rec.parent == null, action: () => {
      ED.world.setParent(rec, null);
      ED.emit('hierarchy');
      ED.commit();
    } },
  ];
})();
