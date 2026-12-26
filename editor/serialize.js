// Scene model: editor object records wrapping engine entities, hierarchy ops, and JSON (de)serialization.
// A record: { id, name, parent (id|null), active, mesh (type|null), material, rigidbody|null, camera|null, scripts[], entity }
(function () {
  const TE = window.TE, ED = TE.ED;
  const { mat4, geometry } = TE;

  const MESH_TYPES = (ED.MESH_TYPES = ['box', 'sphere', 'cylinder', 'cone', 'torus']);
  const ICON_MAT = { color: [0, 0, 0], emissive: [0.7, 0.72, 0.78], checker: 0, shininess: 2000 };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  const W = (ED.world = { objects: [], nextId: 1, settings: null, meshes: null, engine: null });

  W.defaultSettings = () => ({
    light: { azimuth: 56, elevation: 56, color: [1, 0.95, 0.85], ambient: [0.35, 0.4, 0.5] },
    fog: { color: [0.62, 0.78, 0.95], density: 0.012 },
    sky: { enabled: true, zenith: [0.22, 0.42, 0.78], horizon: [0.62, 0.78, 0.95] },
  });
  W.defaultMaterial = () => ({ color: [0.8, 0.8, 0.8], emissive: [0, 0, 0], checker: 0, shininess: 32, castShadow: true });
  W.defaultRigidbody = () => ({ enabled: true, static: false, restitution: 0, friction: 4, size: [1, 1, 1] });

  // Meshes are created once per type and shared by all objects.
  W.init = function (engine) {
    W.engine = engine;
    const r = engine.renderer;
    W.meshes = {
      box: r.createMesh(geometry.box()),
      sphere: r.createMesh(geometry.sphere(0.5, 20, 32)),
      cylinder: r.createMesh(geometry.cylinder(0.5, 1, 24)),
      cone: r.createMesh(geometry.cone(0.5, 1, 24)),
      torus: r.createMesh(geometry.torus(0.4, 0.1, 48, 16)),
      // Editor-only camera icon: a body plus a lens cone facing -Z.
      camera: r.createMesh(geometry.merge([
        { geo: geometry.box(), matrix: mat4.fromTRS([0, 0, 0.15], [0, 0, 0], [0.35, 0.45, 0.6]) },
        { geo: geometry.cone(0.25, 0.35, 12), matrix: mat4.fromTRS([0, 0, -0.32], [Math.PI / 2, 0, 0], [1, 1, 1]) },
      ])),
    };
    W.settings = W.defaultSettings();
  };

  // ---------- Queries ----------
  W.byId = (id) => W.objects.find((r) => r.id === id) || null;
  W.children = (id) => W.objects.filter((r) => r.parent === id);
  W.kind = (r) => (r.mesh ? 'mesh' : r.camera ? 'camera' : 'empty');
  W.activeInHierarchy = function (r) {
    for (let n = r, i = 0; n && i < 1000; n = W.byId(n.parent), i++) if (!n.active) return false;
    return true;
  };
  W.isDescendant = function (r, ancestor) {
    for (let n = W.byId(r.parent), i = 0; n && i < 1000; n = W.byId(n.parent), i++) if (n === ancestor) return true;
    return false;
  };
  // The record plus all descendants, in array order.
  W.subtree = function (rec) {
    const set = new Set([rec.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const r of W.objects) {
        if (r.parent != null && set.has(r.parent) && !set.has(r.id)) { set.add(r.id); grew = true; }
      }
    }
    return W.objects.filter((r) => set.has(r.id));
  };

  // ---------- Mutation ----------
  // d: serialized object data (any field may be missing).
  W.create = function (d = {}) {
    const t = d.transform || {};
    const e = new TE.Entity({ position: t.position, rotation: t.rotation, scale: t.scale });
    let id = Number.isInteger(d.id) ? d.id : W.nextId;
    if (W.byId(id)) id = W.nextId;
    const wantsMesh = d.kind === 'mesh' || (d.kind == null && d.mesh);
    const rec = {
      id,
      name: d.name != null ? String(d.name) : 'GameObject',
      parent: d.parent ?? null,
      active: d.active ?? true,
      mesh: wantsMesh ? (MESH_TYPES.includes(d.mesh) ? d.mesh : 'box') : null,
      material: Object.assign(W.defaultMaterial(), clone(d.material || {})),
      rigidbody: d.rigidbody ? Object.assign(W.defaultRigidbody(), clone(d.rigidbody)) : null,
      camera: d.camera ? Object.assign({ fov: 60 }, clone(d.camera)) : d.kind === 'camera' ? { fov: 60 } : null,
      scripts: (d.scripts || []).map(String),
      entity: e,
    };
    W.nextId = Math.max(W.nextId, id + 1);
    e._rec = rec;
    W.engine.scene.add(e);
    W.objects.push(rec);
    W.sync(rec);
    return rec;
  };

  // Push record state (mesh, material, icon) onto its entity.
  W.sync = function (rec) {
    const e = rec.entity;
    const edit = ED.state.mode !== 'play';
    e.name = rec.name;
    if (rec.mesh) {
      e.mesh = W.meshes[rec.mesh];
      e.material = rec.material;
      e.castShadow = rec.material.castShadow !== false;
    } else if (rec.camera && edit) {
      e.mesh = W.meshes.camera;
      e.material = ICON_MAT;
      e.castShadow = false;
    } else {
      e.mesh = null;
    }
  };
  W.syncAll = () => W.objects.forEach(W.sync);

  // Resolve parent ids to entity parents (breaking cycles / dangling ids) and apply active flags.
  W.link = function () {
    const ids = new Map(W.objects.map((r) => [r.id, r]));
    for (const r of W.objects) {
      if (r.parent != null && !ids.has(r.parent)) r.parent = null;
      for (let n = ids.get(r.parent), i = 0; n; n = ids.get(n.parent), i++) {
        if (n === r || i > W.objects.length) { r.parent = null; break; }
      }
    }
    for (const r of W.objects) {
      r.entity.parent = r.parent != null ? ids.get(r.parent).entity : null;
      r.entity.visible = r.active;
    }
  };

  W.remove = function (rec) {
    for (const r of W.subtree(rec)) {
      W.engine.destroy(r.entity); // also drops its physics body
      W.objects.splice(W.objects.indexOf(r), 1);
      r.removed = true;
    }
  };

  const nextName = (name) => {
    const m = /^(.*) \((\d+)\)$/.exec(name);
    return m ? `${m[1]} (${+m[2] + 1})` : name + ' (1)';
  };

  // Copy a record with its children; the copy is placed right after the original subtree.
  W.duplicate = function (rec) {
    const sub = W.subtree(rec);
    const at = W.objects.indexOf(sub[sub.length - 1]) + 1;
    const ids = new Map(sub.map((r) => [r.id, W.nextId++]));
    const made = sub.map((r) => {
      const d = W.serializeObject(r);
      d.id = ids.get(r.id);
      d.parent = ids.has(r.parent) ? ids.get(r.parent) : r.parent;
      return W.create(d);
    });
    W.objects.splice(W.objects.length - made.length, made.length);
    W.objects.splice(at, 0, ...made);
    made[0].name = nextName(rec.name);
    W.sync(made[0]);
    W.link();
    return made[0];
  };

  // Reparent keeping the world transform. The subtree becomes the parent's last child.
  W.setParent = function (rec, parentId) {
    const parent = parentId != null ? W.byId(parentId) : null;
    if (parent && (parent === rec || W.isDescendant(parent, rec))) return false;
    const world = rec.entity.matrix;
    rec.parent = parent ? parent.id : null;
    W.link();
    const local = parent ? mat4.multiply(mat4.invert(parent.entity.matrix), world) : world;
    const t = ED.decompose(local);
    rec.entity.position = t.position;
    rec.entity.rotation = t.rotation;
    rec.entity.scale = t.scale;
    const sub = W.subtree(rec);
    W.objects = W.objects.filter((r) => !sub.includes(r)).concat(sub);
    return true;
  };

  // ---------- Settings ----------
  W.applySettings = function () {
    const s = W.settings, sc = W.engine.scene, R = Math.PI / 180;
    const az = s.light.azimuth * R, el = s.light.elevation * R;
    sc.light.direction = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
    sc.light.color = [...s.light.color];
    sc.light.ambient = [...s.light.ambient];
    sc.fog.color = [...s.fog.color];
    sc.fog.density = s.fog.density;
    sc.sky = s.sky.enabled ? { zenith: [...s.sky.zenith], horizon: [...s.sky.horizon] } : null;
  };

  // ---------- Serialization ----------
  W.serializeObject = (r) => ({
    id: r.id,
    name: r.name,
    parent: r.parent,
    active: r.active,
    kind: W.kind(r),
    mesh: r.mesh,
    transform: { position: [...r.entity.position], rotation: [...r.entity.rotation], scale: [...r.entity.scale] },
    material: clone(r.material),
    rigidbody: r.rigidbody ? clone(r.rigidbody) : null,
    camera: r.camera ? clone(r.camera) : null,
    scripts: [...r.scripts],
  });

  W.serialize = () => ({ version: 1, settings: clone(W.settings), objects: W.objects.map(W.serializeObject) });
  W.toJSON = () => JSON.stringify(W.serialize());

  W.clear = function () {
    for (const r of W.objects) {
      W.engine.scene.remove(r.entity);
      r.removed = true;
    }
    W.engine.physics.bodies = [];
    W.objects = [];
    W.nextId = 1;
  };

  W.load = function (data) {
    if (!data || !Array.isArray(data.objects)) throw new Error('Not a T-Engine scene (missing "objects" array)');
    W.clear();
    const def = W.defaultSettings(), s = data.settings || {};
    W.settings = {
      light: Object.assign(def.light, s.light),
      fog: Object.assign(def.fog, s.fog),
      sky: Object.assign(def.sky, s.sky),
    };
    for (const d of data.objects) W.create(d);
    W.link();
    W.applySettings();
  };
})();
