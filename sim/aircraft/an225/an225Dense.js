// An-225 flight deck, second pass: the "busy" layer that makes the deck read like the photos (docs/AN225_COCKPIT.md,
// _dbg/an225ref/an225_01..06): secondary round gauges, annunciator rows, small switch / knob clusters, louvred lamp
// hoods, Cyrillic placards, red-tagged guarded handles, breaker rows. Everything goes through the cockpit's banks
// (GaugeSet atlas + instanced needles, LampBank atlas, SwitchBank / KnobBank instancing) or is merged by batchStatic,
// so the density costs almost no draw calls. Static items read live values where cheap (needles), otherwise rest.
import * as THREE from 'three';
import { rbox } from '../../f22/cockpitParts.js';
import { D, INK, DIM, RED_, GRN_ } from './an225Gauges.js';
import { mergeSimple } from './an225PitParts.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// generic Soviet dial face: scale lo..hi over 270 deg, label + unit
const dialFace = (label, unit, lo, hi, step, { red, grn, nums } = {}) => (g) => {
  const f = D.lin(lo, hi, -135 * DEG, 135 * DEG);
  D.bg(g);
  D.ticks(g, f, lo, hi, step / 2, 0.86, 0.93, 0.02); D.ticks(g, f, lo, hi, step, 0.77, 0.93, 0.04);
  D.nums(g, f, nums || [lo, (lo + hi) / 2, hi], 0.56, 0.2, INK, (v) => String(Math.round(v * 10) / 10));
  if (red != null) D.arc(g, f, red, hi, 0.89, 0.07, RED_);
  if (grn) D.arc(g, f, grn[0], grn[1], 0.89, 0.07, GRN_);
  D.text(g, label, 0, 0.36, 0.15); if (unit) D.text(g, unit, 0, -0.32, 0.12, DIM);
};
const DIALS = [
  ['ТОРМ', 'кгс/см²', 0, 250, 50, { red: 220 }], ['Р КАБ', 'мм', 0, 800, 200], ['ΔР', 'кгс/см²', 0, 0.8, 0.2, { red: 0.65 }], ['Т НВ', '°C', -60, 60, 20],
  ['ТРИМ', '', -10, 10, 5], ['ДИСС', 'W', 0, 1000, 200], ['АРК', '', 0, 360, 90], ['U', 'В', 0, 30, 10, { grn: [26, 29] }],
  ['КИСЛ', 'кгс/см²', 0, 150, 50, { grn: [30, 150] }], ['ВАР', 'м/с', -30, 30, 10], ['ЧАСЫ', '', 0, 60, 10], ['Т ВОЗД', '°C', -50, 150, 50],
  ['Р ГИДР', 'кгс/см²', 0, 300, 100, { grn: [190, 230] }], ['n НД', '%', 0, 110, 20, { red: 102 }], ['Т МАСЛА', '°C', -50, 150, 50, { red: 125 }], ['ВИБР', 'мм/с', 0, 60, 20, { red: 45 }],
];

export class Dense {
  constructor(cp) { this.cp = cp; this.M = cp.M; }

  // static or live round gauge with bezel (kind: index into DIALS or a face fn), optional live needle getter (0..1)
  gauge(a, x, y, r, kind = 0, live) {
    const d = DIALS[kind % DIALS.length], f = D.lin(0, 1, -135 * DEG, 135 * DEG);
    const rest = 0.08 + rnd() * 0.5;
    return this.cp._gauge(a, x, y, r, { name: 'dense', face: dialFace(...d), needles: [{ get: (R) => f(live ? clamp(live(R), 0, 1) : rest), len: 0.84, w: 0.11, wide: r > 0.03 }] });
  }

  // row of annunciator lamps (табло): n lamps from x0, pitch dx
  lamps(a, x0, y, n, dx, w, h, texts, kind = 'amber', get) {
    for (let i = 0; i < n; i++) this.cp.lamps.add(a, x0 + i * dx, y, w, h, texts[i % texts.length], Array.isArray(kind) ? kind[i % kind.length] : kind, get ? () => get(i) : () => false);
  }

  // static toggle row (random-ish set positions), optional guards / red tags
  switches(a, x0, y, n, dx, { guard = false, tags = false, legend, label, pos } = {}) {
    for (let i = 0; i < n; i++) {
      const x = x0 + i * dx, st = pos ? pos[i % pos.length] : rnd() < 0.35;
      this.cp.sw.add(a, x, y, () => st);
      if (guard && (guard === true || guard(i))) this.cp._guard(a, x, y);
      if (tags && (tags === true || tags(i))) this.tag(a, x, y);
      if (legend) legend.push({ t: label ? label(i) : String(i + 1), x, y: y + 0.021, s: 0.0052 });
    }
  }

  knobs(a, x0, y, n, dx, r = 0.009) { for (let i = 0; i < n; i++) { const v = rnd() * 3; this.cp.kn.add(a, x0 + i * dx, y, r, () => v); } }

  // red cloth "remove before" tag hanging from a handle (photo an225_03, upper right)
  tag(a, x, y) {
    const t = rbox(0.012, 0.03, 0.002, 0.001, this.M.red); t.position.set(x + 0.004, y - 0.022, 0.016); t.rotation.z = 0.15; a.add(t);
  }

  // black louvred lamp hood / grille
  grille(a, x, y, w, h) { this.cp._grille(a, x, y, w, h); }

  // merged breaker field (АЗС): rows x cols black caps + white collars
  breakers(a, x0, y0, rows, cols, dx, dy, r = 0.0055) {
    const caps = [], rings = [];
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const c = new THREE.CylinderGeometry(r, r, 0.012, 8); c.rotateX(Math.PI / 2); c.translate(x0 + j * dx, y0 - i * dy, 0.006); caps.push(c);
      if ((i + j) % 3 === 0) { const w = new THREE.CylinderGeometry(r * 1.25, r * 1.25, 0.003, 8); w.rotateX(Math.PI / 2); w.translate(x0 + j * dx, y0 - i * dy, 0.002); rings.push(w); }
    }
    a.add(new THREE.Mesh(mergeSimple(caps), this.M.black));
    if (rings.length) a.add(new THREE.Mesh(mergeSimple(rings), this.M.ivory));
  }
}

export const LAMP_TXT = {
  pilot: ['ОТКАЗ\nАГ', 'ПЕРЕГР.\nСТЁКОЛ', 'ВКЛЮЧИ\nПВД', 'АП\nОТКЛ', 'ТРИМ\nСТАБ', 'КРЕН\nВЕЛИК', 'ОПАСН.\nВЫСОТА', 'ОТКАЗ\nСВС', 'РЕЗЕРВ\nПИТ.', 'ГОТОВ\nК ВЗЛ.'],
  centre: ['ПОМПАЖ', 'Р МАСЛА', 'СТРУЖКА', 'ВИБР.', 'ОБЛЕД.', 'ПОС ДВ', 'РЕВЕРС', 'ОТБОР'],
  eng: ['ПОМПАЖ', 'ПОЖАР', 'НАСОС', 'ОТКАЗ\nГЕН', 'ФИЛЬТР', 'Р ТОПЛ', 'КЛАПАН', 'ДАВЛ.'],
  oh: ['ОБОГРЕВ', 'ОТКАЗ', 'ВКЛ', 'АВАРИЯ', 'РЕЗЕРВ', 'ПРОВЕРЬ'],
};
