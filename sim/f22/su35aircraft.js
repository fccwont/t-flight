// Su-35S: outside model from the FlightGear Su-27SK (GPL-2.0), changed in tools/gltf/jets/su35_ext.mjs, on the common fighter
// base (fighter.js). Thrust vectoring: pitch comes from main.js (spec.tvc); roll and yaw are added here, each nozzle swings in
// its own plane, canted 32 degrees outwards. No air brake on the back: both rudders move apart.
import * as THREE from 'three';
import { FighterAircraft } from './fighter.js';

const DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const SU35CREDITS = 'Su-35S, dış model ve kokpit (GPL-2.0, T-Flight için Su-35S\'e çevrildi): FlightGear Su-27SK — Yanes Bechir, FGUK ekibi, Sidi Liang ve katılımcılar, https://github.com/yanes19/SU-27SK; ön panel, ekranlar ve iniş takımı T-Flight, fotoğraflardan';
const CANT = 32 * DEG, S = Math.sin(CANT), K = Math.cos(CANT), NOZ = 15, HZ = 19.0, LEN = 0.98, NX = [-1.277, 1.263], NY = -0.196; // nozzles: cant, limit (deg), hinge line, length behind it

// ---- vectoring in roll and yaw: both nozzles against each other. d (deg): left nozzle up and out, right one down and in = nose and roll to the left
export function vectoring(fm) {
  const st = (fm.su35 = { d: 0, dl: 0, dr: 0 }), step = fm.step.bind(fm), arm = fm.spec.tvc.arm, FS = window.FS;
  fm.step = (h, env) => {
    const T = fm.jetThrust || [], c = fm.controls, th = (T[0] || 0) + (T[1] || 0), y0 = c.yaw, r0 = c.roll; if (!(th > 8000) || fm.onGround) st.d += (0 - st.d) * Math.min(1, h * 6);
    else {
      const v = Math.hypot(...fm.vel), qb = 0.5 * FS.airDensity(fm.pos[1]) * v * v, k = 1 - 0.8 * smooth(9000, 30000, qb), a = smooth(17, 28, (fm.alpha || 0) / DEG);
      // slow and steep the nozzles follow the pilot's own stick and pedals: they ask for a yaw rate (pedals 29 deg/s, stick 20)
      const p = st.stick || c, hi = -((clamp(p.yaw || 0, -1, 1) * 0.5 + clamp(p.roll || 0, -1, 1) * 0.35 + fm.w[1]) * 30), lo = -(c.yaw || 0) * 13 - (c.roll || 0) * (5 + 5 * a), want = clamp(lo * (1 - a) + hi * a, -NOZ, NOZ) * k; st.d += clamp(want - st.d, -70 * h, 70 * h);
      // a pedal held down there turns the nose out of the flight path: the rudders go with it and no longer hold the sideslip at zero
      const b = a * smooth(0.15, 0.6, Math.abs(p.yaw || 0)); if (b > 0) { c.yaw = y0 * (1 - b * 0.8) + clamp(p.yaw, -1, 1) * b * 0.8; c.roll = r0 * (1 - b * 0.3) + clamp(p.yaw, -1, 1) * 0.2 * b; }
    }
    if (Math.abs(st.d) < 0.02 || th < 1) { step(h, env); c.yaw = y0; c.roll = r0; return; }
    // jet of the left nozzle up and out, of the right one down and in: forces on the aircraft the other way
    const s = Math.sin(st.d * DEG), q = fm.q, R = (v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
    const old = fm.ext; fm.ext = [...(old || []), { f: R([T[0] * s * S, -T[0] * s * K, 0]), p: [NX[0], 0, arm] }, { f: R([T[1] * s * S, T[1] * s * K, 0]), p: [NX[1], 0, arm] }]; step(h, env); fm.ext = old; c.yaw = y0; c.roll = r0;
  };
}

export const SU35 = {
  id: 'su35', name: 'Su-35S', url: 'assets/models/su35.glb', cg: [0, -0.05, 13.0],
  surf: { stabL: ['su35/stabL', /\|ELV_Elevon_Left$/], stabR: ['su35/stabR', /\|ELV_Elevon_Right$/], flapL: ['su35/flapL', /\|WNG_Left_Flaperon$/], flapR: ['su35/flapR', /\|WNG_Right_Flaperon$/], slatL: ['su35/slatL', /\|LEF_Left$/], slatR: ['su35/slatR', /\|LEF_Right$/], rudL: ['su35/rudL', /\|TF_Left_Rudder$/], rudR: ['su35/rudR', /\|TF_Right_Rudder$/] },
  law(set, sf, s, fm, ac) {
    const e = sf.elevator || 0, a = sf.aileron || 0, r = sf.rudder || 0, f = (s.flap || 0) * 32, d = a * 7; set('stabL', -e * 24 + d); set('stabR', -e * 24 - d); set('flapL', f + a * 20); set('flapR', f - a * 20);
    // leading-edge flaps: with the angle of attack, 30 deg with gear and flaps down
    const al = s.fcs?.alpha || 0, dr = s.n2 > 25 ? Math.max((s.flap || 0) * (s.onGround ? 22 : 26), s.onGround ? 0 : clamp((al - 3) * 1.6, 0, 30) * (1 - smooth(0.92, 1.15, fm.mach || 0))) : 0, le = ac.ease('lef', dr, 45); set('slatL', -le); set('slatR', -le); // (set counts trailing edge down as positive)
    const b = ac.ease('brk', s.sb || 0, 1.6) * 27; set('rudL', r * 25 - b); set('rudR', r * 25 + b); // air brake: trailing edges outwards
  },
  gear: [{ wheel: /\|UC_Nose_Tyres$/ }, { wheel: /\|UC_Main_Left_Tyre$/ }, { wheel: /\|UC_Main_Right_Tyre$/ }],
  props: ['su35/petal', 'su35/nozL', 'su35/nozR', 'su35/landlight', 'surface-positions/left-rudder-pos-norm'],
  values(v, s, fm, dt, ac) {
    if (fm.su35) fm.su35.stick = s.stick;
    v['surface-positions/left-rudder-pos-norm'] = s.onGround ? clamp((fm._steer || 0) / (53 * DEG), -1, 1) : 0; v['su35/petal'] = clamp(s.nozzle ?? 0, 0, 1); v['su35/landlight'] = s.landLight ? 1 : 0; // lamps on the nose leg
    // nozzles: + = down and in. At rest without hydraulics they hang down
    const tv = clamp((s.fcs?.tvc || 0) / DEG / K, -NOZ, NOZ), d = fm.su35?.d || 0, off = s.n2 > 25 ? 0 : 9, stick = s.onGround && s.n2 > 25 ? s.stick : null, chk = stick ? -(stick.pitch || 0) * 9 : 0, cd = stick ? -((stick.yaw || 0) * 8 + (stick.roll || 0) * 6) : 0;
    const L = ac.ease('nzL', clamp(-tv - d + off + chk - cd, -NOZ, NOZ), 60), R = ac.ease('nzR', clamp(-tv + d + off + chk + cd, -NOZ, NOZ), 60); v['su35/nozL'] = L; v['su35/nozR'] = R;
    ac.plumes?.forEach((p, i) => { const g = (i ? R : L) * DEG, sx = i ? 1 : -1, u = p.userData, dx = -sx * S * Math.sin(g), dy = -K * Math.sin(g); u.home.x = -dy; p.rotation.y = dx; p.position.copy(ac.at([NX[i] + dx * LEN, NY + dy * LEN, HZ + LEN])); u.disc.position.copy(ac.at([NX[i], NY, HZ - 0.15])); u.glow.position.copy(ac.at([NX[i] + dx * LEN, NY + dy * LEN, HZ + LEN + 0.2])); });
  },
  nozzles: [{ pos: [NX[0], NY, HZ + LEN], r: 0.42 }, { pos: [NX[1], NY, HZ + LEN], r: 0.42 }],
  nav: [[-7.5, 0.3, 15.6], [7.5, 0.3, 15.6], [0, 0.12, 21.9]], strobes: [[-2.2, 3.7, 18.3], [2.2, 3.7, 18.3]], strobeColor: 0xff3020, land: [0, -0.55, 7.6], noseZ: 0,
  vapor: { x: 1.1, y: 0.8, z: 8.2, dx: 0.5, dz: 0.75 }, tips: [7.65, 0.2, 17.0],
  glass: /su35_glass/, pilot: /^pilot\|/, pitDist: 18, tintOut: [0.6, 0.62, 0.6], glassColor: 0x0a0806,
  stores: { ir: [/^S7\|/, /^S6\|/, /^S5\|/, /^S4\|/], rdr: [/^S3\|/, /^S2\|/, /^S9\|/, /^S8\|/, /^S1\|/, /^S0\|/] }, gun: [1.05, 0.75, 7.2],
  paint(m, name) {
    if (/^Su-27_Flanker/.test(name)) { const C = (this.skinMats ||= {}), k = m.side === THREE.DoubleSide ? 'd' : 's'; if (!C[k]) C[k] = new THREE.MeshStandardMaterial({ name: 'su35_paint', map: m.map, side: m.side, roughness: 0.5, metalness: 0.12, alphaTest: m.alphaTest }); return C[k]; }
    if (/^su35_(metal|lens|black|aerial|gear)/.test(name)) return m; m.roughness = 0.55; m.metalness = 0.15; return m;
  },
};

export class Su35Aircraft extends FighterAircraft {
  constructor(o) { super(o, { ...SU35, pit: o.nopit ? null : (ac, prog) => import('./su35cockpit.js').then((M) => new M.Su35Cockpit({ fm: ac.fm, body: ac.body, eye: ac.eye, world: ac.world, cg: SU35.cg }).load(ac.renderer, prog)) }); if (o.fm.spec.tvc && !o.fm.su35) vectoring(o.fm); }
}
