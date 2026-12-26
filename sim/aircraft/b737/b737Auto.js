// Boeing 737 flight deck: every remaining switch, knob and key of the model becomes clickable.
// The small parts the hand-made controls (b737Cockpit._build) did not take are clustered (touching boxes), typed
// (chrome bat → toggle, red guard → guard, Cylinder → rotary, lens → lamp / press-to-test, else push button) and
// moved into one BatchedMesh per material, so the ~400 movable controls cost a handful of draw calls; each control
// animates by rewriting its instances' matrices. Names / behaviour come from NAMES (body-metre positions, nearest
// within 2 cm), the rest get a panel-area label and keep a local state.
import * as THREE from 'three';
import { NAMES, ZONES } from './b737Names.js';

const AREA = (c) =>
  c[1] > 0.95 && c[2] > -16.42 ? 'overhead'
    : c[1] < 0.46 && c[2] > -16.52 && Math.abs(c[0]) < 0.3 ? 'pedestal'
    : c[1] > 0.62 && c[2] < -16.5 ? 'glareshield'
    : c[2] < -16.45 ? 'panel'
    : 'side';
const AREA_TR = { overhead: 'Üst panel', pedestal: 'Orta konsol', glareshield: 'Glareshield / EFIS', panel: 'Ön panel', side: 'Yan konsol' };
// panel normals (towards the pilots), body frame
const NORMAL = {
  overhead: new THREE.Vector3(0, -0.89, 0.455).normalize(),
  pedestal: new THREE.Vector3(0, 0.9, 0.44).normalize(),
  glareshield: new THREE.Vector3(0, 0, 1),
  panel: new THREE.Vector3(0, 0, 1),
  side: new THREE.Vector3(0, 1, 0),
};
// CDU keypads (captain / first officer), body metres
const inCdu = (c) => Math.abs(Math.abs(c.x + 0.017) - 0.197) < 0.085 && c.y > 0.09 && c.y < 0.215 && c.z > -16.53 && c.z < -16.33;
const MOVABLE = new Set(['chrome', 'knob', 'black', 'lens', 'redGuard', undefined]);

export function autoControls(cp) {
  const box = new THREE.Box3();
  const ginv = new THREE.Matrix4().copy(cp.group.matrixWorld).invert();
  // candidates: small, untaken, inside the flight deck, movable-looking
  const cand = [];
  for (const m of cp.meshes) {
    if (m.taken || !m.o.visible || !m.o.parent) continue;
    const role = m.o.material?.userData?.role;
    const cdu = inCdu(m.c);
    if (!MOVABLE.has(role) && !(cdu && role === 'legend')) continue;
    const big = Math.max(m.s.x, m.s.y, m.s.z);
    if (big > 0.05 || big < 0.003) continue;
    const c = m.c;
    if (Math.abs(c.x) > 0.95 || c.y < 0.05 || c.y > 1.6 || c.z < -16.75 || c.z > -15.2) continue;
    box.setFromCenterAndSize(c, m.s).expandByScalar(cdu ? 0 : 0.0012);
    if (cdu && role === 'legend') box.expandByScalar(-0.001); // key legends join their key, never bridge two keys
    cand.push({ m, role, box: box.clone() });
  }
  // union-find on touching boxes (grid bucketed)
  const par = cand.map((_, i) => i);
  const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  const cell = 0.05, grid = new Map();
  cand.forEach((k, i) => {
    const key = [Math.floor(k.m.c.x / cell), Math.floor(k.m.c.y / cell), Math.floor(k.m.c.z / cell)];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const l = grid.get(`${key[0] + dx},${key[1] + dy},${key[2] + dz}`);
      if (l) for (const j of l) if (cand[j].box.intersectsBox(k.box)) par[find(i)] = find(j);
    }
    const id = key.join(',');
    (grid.get(id) || grid.set(id, []).get(id)).push(i);
  });
  const groups = new Map();
  cand.forEach((k, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(k); });
  // typed controls
  const ctls = [];
  for (const list of groups.values()) {
    const b = new THREE.Box3();
    for (const k of list) b.union(k.box);
    const size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const big = Math.max(size.x, size.y, size.z);
    if (big > 0.075 || big < 0.006) continue;
    const roles = new Set(list.map((k) => k.role));
    const cyl = list.some((k) => /^Cylinder/.test(k.m.o.name));
    const area = AREA(c.toArray());
    if (inCdu(c)) { if (roles.size === 1 && roles.has('legend')) continue; ctls.push({ list, c, size, type: 'button', area, n: NORMAL.pedestal, cdu: true }); continue; }
    let type = roles.has('chrome') ? 'toggle' : roles.has('redGuard') ? 'guard' : roles.size === 1 && roles.has('lens') ? 'lamp' : cyl && big > 0.012 ? 'knob' : 'button';
    ctls.push({ list, c, size, type, area, n: NORMAL[area] });
  }
  // drop clusters sitting on a hand-made control (their leftover parts), then name the rest
  // a bat next to a hand-made toggle (whose own grab missed it) follows that toggle's state, without a hit zone
  for (let i = ctls.length - 1; i >= 0; i--) {
    const k = ctls[i];
    let near = null, nd = 0.035;
    for (const h of cp.hits) { const d = h.position.distanceTo(k.c); if (d < nd) { nd = d; near = h; } }
    if (!near) continue;
    if (k.type === 'toggle' && near.userData.ctl.get) k.follow = near.userData.ctl.get;
    else if (nd < 0.022) ctls.splice(i, 1);
  }
  for (const k of ctls) {
    let best = null, bd = 0.02;
    for (const nm of NAMES) {
      const d = Math.hypot(nm.p[0] - k.c.x, nm.p[1] - k.c.y, nm.p[2] - k.c.z);
      if (d < bd) { bd = d; best = nm; }
    }
    k.def = best;
    if (best?.type) k.type = best.type;
  }
  const inZone = (c, b) => c.x > b[0] && c.x < b[1] && c.y > b[2] && c.y < b[3] && c.z > b[4] && c.z < b[5];
  for (let i = ctls.length - 1; i >= 0; i--) if (ctls[i].type === 'skip' || ZONES.some(([b, n]) => n === 'skip' && inZone(ctls[i].c, b))) ctls.splice(i, 1);
  // BatchedMesh per material: geometry baked in control-local space (origin = pivot)
  const byMat = new Map();
  for (const k of ctls) {
    // pivot: toggles / guards hinge at the panel surface, rotaries and keys about their centre
    k.pivot = k.type === 'toggle' || k.type === 'guard' ? k.c.clone().addScaledVector(k.n, -Math.max(k.size.x, k.size.y, k.size.z) * 0.45) : k.c.clone();
    const pm = new THREE.Matrix4().makeTranslation(-k.pivot.x, -k.pivot.y, -k.pivot.z);
    k.parts = [];
    for (const { m } of k.list) {
      const o = m.o;
      o.updateWorldMatrix(true, false);
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal' && a !== '_occ') g.deleteAttribute(a);
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(pm, new THREE.Matrix4().multiplyMatrices(ginv, o.matrixWorld)));
      const mat = o.material;
      const e = byMat.get(mat) || byMat.set(mat, { mat, geos: [] }).get(mat);
      e.geos.push({ g, k });
      o.parent.remove(o);
      m.taken = true;
    }
  }
  for (const { mat, geos } of byMat.values()) {
    const nv = geos.reduce((s, x) => s + x.g.attributes.position.count, 0);
    const bm = new THREE.BatchedMesh(geos.length, nv, 0, mat);
    bm.castShadow = false;
    bm.receiveShadow = true;
    bm.perObjectFrustumCulled = false;
    bm.sortObjects = false;
    for (const { g, k } of geos) {
      const gid = bm.addGeometry(g);
      const id = bm.addInstance(gid);
      k.parts.push({ bm, id });
      g.dispose();
    }
    cp.group.add(bm);
  }
  // behaviour
  const q = new THREE.Quaternion(), M = new THREE.Matrix4(), X = new THREE.Vector3(1, 0, 0), one = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
  const pose = (k, quat, push = 0) => {
    P.copy(k.pivot).addScaledVector(k.n, -push);
    M.compose(P, quat, one);
    for (const { bm, id } of k.parts) bm.setMatrixAt(id, M);
  };
  const counts = {};
  for (const k of ctls) {
    const d = k.def || {};
    const area = AREA_TR[k.area];
    counts[k.type] = (counts[k.type] || 0) + 1;
    const st = (k.state = { on: d.init ?? false, pos: d.init ?? 0, press: 0 });
    const positions = d.positions || null;
    const zone = !d.name && ZONES.find(([b]) => inZone(k.c, b));
    if (k.follow) {
      k.anim = () => { q.setFromAxisAngle(X, k.follow() ? -0.32 : 0.32); pose(k, q); };
      k.anim(0);
      continue;
    }
    const name = d.name || (k.cdu && `CDU ${k.c.x < 0 ? '(kaptan)' : '(yardımcı)'} tuşu`) || (zone && `${zone[1]} ${{ knob: 'düğmesi', toggle: 'şalteri', lamp: 'lambası' }[k.type] || 'tuşu'}`) || ({ toggle: `${area} şalteri`, guard: `${area} koruma kapağı`, knob: `${area} seçici`, button: `${area} tuşu`, lamp: `${area} ikaz lambası` })[k.type];
    const sync = () => {
      if (d.get) { const v = d.get(cp); if (k.type === 'knob') st.pos = v; else st.on = !!v; }
    };
    const apply = () => d.set?.(cp, k.type === 'knob' ? st.pos : st.on);
    let ctl;
    if (k.type === 'toggle' || k.type === 'guard') {
      ctl = { label: () => { sync(); return `${name}: ${st.on ? (d.on || (k.type === 'guard' ? 'AÇIK' : 'ON')) : (d.off || (k.type === 'guard' ? 'KAPALI' : 'OFF'))}`; },
        click: () => { sync(); st.on = !st.on; apply(); cp._click(); } };
      const flip = k.type === 'guard' ? [0, -1.6] : [0.32, -0.32];
      k.anim = () => { sync(); q.setFromAxisAngle(X, st.on ? flip[1] : flip[0]); pose(k, q); };
    } else if (k.type === 'knob' && d.step) {
      // endless rotary (baro, minimums, altitude wheels)
      let ang = 0;
      const step = (s) => { d.step(cp, s); ang += s * 0.25; };
      ctl = { cursor: 'ew-resize', label: () => `${name}: ${d.text(cp)} (tekerlek / tıkla sağ-sol)`, click: (p) => { step(p.x > 0 ? 1 : -1); cp._click(); }, wheel: (s, e) => step(s * (e?.shiftKey ? 10 : 1)), drag: (s) => step(s) };
      k.anim = () => { q.setFromAxisAngle(k.n, -ang); pose(k, q); };
    } else if (k.type === 'knob') {
      const n = positions ? positions.length : 8;
      const step = (s) => { sync(); st.pos = positions ? Math.max(0, Math.min(n - 1, st.pos + s)) : (st.pos + s + n) % n; apply(); };
      ctl = { cursor: 'ew-resize', label: () => { sync(); return `${name}: ${positions ? positions[st.pos] : `konum ${st.pos + 1}`} (tıkla sağ/sol, tekerlek)`; },
        click: (p) => { step(p.x > 0 ? 1 : -1); cp._click(); }, wheel: (s) => step(s), drag: (s) => step(s) };
      k.anim = () => { sync(); q.setFromAxisAngle(k.n, -(st.pos - (positions ? (n - 1) / 2 : 0)) * (positions ? 0.6 : Math.PI / 4)); pose(k, q); };
    } else {
      // push button / lamp: momentary 2.5 mm press; lamps light while pressed (press-to-test)
      ctl = { label: () => (d.get ? `${name}: ${d.get(cp) ? (d.on || 'ON') : (d.off || 'OFF')}` : k.type === 'lamp' ? `${name} (test için bas)` : name),
        click: () => { st.press = 0.18; if (d.set) d.set(cp, !(d.get?.(cp))); d.press?.(cp); cp._click(); } };
      k.anim = (dt) => { st.press = Math.max(0, st.press - (dt || 0.016)); q.identity(); pose(k, q, st.press > 0 ? 0.0025 : 0); };
    }
    ctl.guide = d.guide;
    const hb = new THREE.Box3();
    for (const { m } of k.list) hb.union(new THREE.Box3().setFromCenterAndSize(m.c, m.s));
    const hs = hb.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.012, 0.012, 0.012)).multiplyScalar(1.15);
    cp._hit(hb.getCenter(new THREE.Vector3()).toArray(), hs.toArray(), ctl);
    k.anim(0);
  }
  cp.autoCtls = ctls;
  cp.autoAnim = (dt) => {
    for (const k of ctls) k.anim(dt);
  };
  return counts;
}
