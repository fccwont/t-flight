// Learjet 35A cockpit on the model's own dash (assets/models/learjet35a_opt.glb, group "LJ35_Dash", built by
// build/build_lj35.mjs with lj35_dash.txt): live instruments overlaid on the model's instrument faces, clickable
// switches / knobs / levers and lit annunciators, all placed from lj35_dashmap.json (model space: Y up, nose −X,
// captain side +Z, metres). Same interface as ModelCockpit: load(progress), update(dt, readouts, inside),
// pointer(type, raycaster, e), guide(prefix). Replaces the C172-console cockpit (jetCockpit.js), kept as the fallback.
import * as THREE from 'three';
import { Lj35Instruments } from './lj35Instruments.js';
import { Lj35Controls } from './lj35Controls.js';

const MAP_URL = new URL('./lj35_dashmap.json', import.meta.url).href;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class Lj35Cockpit {
  constructor({ ac, sys, fm, world, model }) {
    Object.assign(this, { ac, sys, fm, world, model });
    this.dash = model.getObjectByName('LJ35_Dash');
    this.hits = [];
    this.inside = false;
    this.root = new THREE.Group(); // overlays + hit zones, in model space
    this.root.name = 'lj35-cockpit';
    model.add(this.root);
  }

  async load(progress = () => {}) {
    progress(0.1, 'Learjet paneli hazırlanıyor…');
    this.map = await (await fetch(MAP_URL)).json();
    this.instruments = new Lj35Instruments(this.root);
    this.controls = new Lj35Controls({ root: this.root, model: this.model, map: this.map, sys: this.sys, fm: this.fm, cockpit: this });
    this.hits = this.controls.hits;
    // hover / checklist-guide frames (unit boxes, scaled to the hit zone)
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.9, depthTest: false }));
    this.guideBox = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthTest: false }));
    for (const b of [this.highlight, this.guideBox]) { b.matrixAutoUpdate = false; b.visible = false; b.renderOrder = 10; this.root.add(b); }
    progress(1, 'Learjet paneli hazır');
    return this;
  }

  update(dt, r, inside) {
    this._r = r;
    this.inside = inside;
    this.root.visible = inside;
    if (!inside || !r) return;
    const st = this.sys.state;
    const dusk = clamp(this.world?.sky?.night ?? (this.world?.isNight ? 1 : 0), 0, 1);
    const panel = (this.sys.powered ?? st.electrical?.battery) ? st.lights?.panel || 0 : 0;
    const light = panel * (0.15 + 0.85 * dusk);
    this.instruments.update(dt, r, st, light, { world: this.world, fm: this.fm });
    this.controls.update(dt, r, light);
  }

  // ---------- pointer (same contract as ModelCockpit / Aircraft.pointer) ----------
  _pick(ray) {
    const h = ray.intersectObjects(this.hits, false)[0];
    if (!h) return null;
    // hit zones are unit boxes scaled by their matrix: local coords in −0.5…0.5, x = pilot's right, y = up
    return { mesh: h.object, ctl: h.object.userData.ctl, local: h.object.worldToLocal(h.point.clone()) };
  }

  pointer(type, raycaster, e = {}) {
    const none = { consumed: false, cursor: '', label: '' };
    if (!this.inside || !this.hits) return none;
    const lbl = (ctl) => (typeof ctl.label === 'function' ? ctl.label() : ctl.label || '');
    const res = (ctl) => ({ consumed: true, cursor: ctl.cursor || 'pointer', label: lbl(ctl) });
    if (type === 'move') {
      if (this.drag) {
        const dy = (e.clientY ?? 0) - this.drag.y;
        this.drag.y = e.clientY ?? 0;
        this.drag.acc.y += dy;
        this.drag.ctl.drag?.(dy, this.drag.acc);
        return res(this.drag.ctl);
      }
      const h = this._pick(raycaster);
      this._box(this.highlight, h?.mesh);
      return h ? res(h.ctl) : none;
    }
    if (type === 'down') {
      const h = this._pick(raycaster);
      if (!h) return none;
      h.ctl.click?.({ x: h.local.x, y: h.local.y }, e);
      this.drag = { ctl: h.ctl, y: e.clientY ?? 0, acc: { y: 0 } };
      return res(h.ctl);
    }
    if (type === 'up') {
      const ctl = this.drag?.ctl;
      this.drag = null;
      ctl?.up?.(e);
      return ctl ? res(ctl) : none;
    }
    if (type === 'wheel') {
      const h = this._pick(raycaster);
      if (!h) return none;
      const d = e.deltaY || e.deltaX || 0;
      if (d) h.ctl.wheel?.(d < 0 ? 1 : -1, e);
      return res(h.ctl);
    }
    return none;
  }

  _box(box, mesh, k = 1.15) {
    if (!mesh) { box.visible = false; return; }
    box.visible = true;
    box.matrix.copy(mesh.matrix).multiply(new THREE.Matrix4().makeScale(k, k, k));
  }

  // checklist guide: pulse a frame around the control whose guide id / label starts with `prefix`
  guide(prefix) {
    if (!this.guideBox) return null;
    if (!prefix || !this.inside) { this.guideBox.visible = false; return null; }
    const m = this.hits.find((h) => {
      const c = h.userData.ctl;
      return c.guide === prefix || (typeof c.label === 'function' ? c.label() : c.label || '').startsWith(prefix);
    });
    if (!m) { this.guideBox.visible = false; return null; }
    const t = performance.now() / 160;
    this._box(this.guideBox, m, 1.3 + 0.2 * Math.sin(t));
    this.guideBox.material.opacity = 0.65 + 0.35 * Math.sin(t);
    return new THREE.Vector3().setFromMatrixPosition(m.matrix).applyMatrix4(this.root.matrixWorld);
  }
}
