// The landing gear of the FGUK F/A-18C only appears and disappears: here it gets its movement.
//  nose: the leg swings forward into its bay, the brace behind it follows, its upper end slides along the ceiling of the bay
//  mains: the leg swings aft and up, the trailing arm turns against it, so that the wheel comes to lie flat between the doors
// The doors (records of the source) are open when the position has passed 0.3; the legs move after that.
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b) => a.map((v, i) => v + b[i]), mul = (a, k) => a.map((v) => v * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), unit = (a) => mul(a, 1 / len(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], DEG = Math.PI / 180;
// rotation as a list of columns
const cols = (u, v, w) => [u, v, w], apply = (M, p) => add(add(mul(M[0], p[0]), mul(M[1], p[1])), mul(M[2], p[2])), transpose = (M) => [0, 1, 2].map((i) => [M[0][i], M[1][i], M[2][i]]), times = (A, B) => B.map((c) => apply(A, c));
const axisOf = (M) => { const t = M[0][0] + M[1][1] + M[2][2], a = Math.acos(Math.max(-1, Math.min(1, (t - 1) / 2))); return { a: unit([M[1][2] - M[2][1], M[2][0] - M[0][2], M[0][1] - M[1][0]]), v: a / DEG }; };
export const turn = (axis, deg) => { const [x, y, z] = unit(axis), c = Math.cos(deg * DEG), s = Math.sin(deg * DEG), k = 1 - c; return cols([c + x * x * k, y * x * k + z * s, z * x * k - y * s], [x * y * k - z * s, c + y * y * k, z * y * k + x * s], [x * z * k + y * s, y * z * k - x * s, c + z * z * k]); };
// frame of two directions (the second one only as far as it stands across the first)
const frame = (a, b) => { const u = unit(a), v = unit(sub(b, mul(u, dot(b, u)))); return cols(u, v, cross(u, v)); };
const round = (a) => a.map((v) => +v.toFixed(5));

export const MAIN = { P: [-0.935, -0.488, 1.533], K: [-1.095, -1.295, 1.539], C: [-1.645, -1.374, 2.308], flat: [-0.63, -0.5], leg: /\|(LeftUpperArm\d?|Arm5|Shock3A?|LiftArm3|LeftShock[12])$/, arm: /\|(LeftLowerArm|LeftShock[12]A|Hydraulic2|LeftRearWheel)$/ };
export function mains() { // { leg, arm }: axis and angle of the two turns (left side)
  const { P, K, C, flat } = MAIN, d0 = sub(K, P), e0 = sub(C, K), L = len(d0), E = len(e0), up = -e0[0]; // the hub lies as far below the knee as it stands outside of it now
  const h = Math.sqrt(L * L - (flat[1] + up - P[1]) ** 2), g = Math.sqrt(E * E - up * up), dx = flat[0] - P[0], dz = Math.sqrt((h + g) ** 2 - dx * dx), way = [dx / (h + g), dz / (h + g)];
  const K1 = [P[0] + way[0] * h, flat[1] + up, P[2] + way[1] * h], C1 = [flat[0], flat[1], P[2] + dz], d1 = sub(K1, P), e1 = sub(C1, K1);
  const a = unit(cross(d0, d1)), v = Math.acos(dot(unit(d0), unit(d1))) / DEG, R1 = turn(a, v), R2 = times(frame([0, 1, 0], e1), transpose(frame([1, 0, 0], e0))), rel = axisOf(times(transpose(R1), R2));
  return { leg: { a, v }, arm: rel, K1, C1 };
}
const mirror = (r) => ({ a: [r.a[0], -r.a[1], -r.a[2]], v: r.v }); // the same turn on the other side
export const NOSE = { P: [0.004, -0.3, -3.05], v: 96, brace: { U: [0, -0.4, -1.86], Q: [0.003, -1.03, -2.95] }, leg: /\|(FrontGear|FrontWheels|FrontGearRearSupp1|FrontAxleBar)$/ };
export function brace(v) { // the brace while the leg has turned by v degrees: { angle, longer }
  const { P, brace: { U, Q } } = NOSE, q = add(P, apply(turn([1, 0, 0], v), sub(Q, P))), a = sub(Q, U), b = sub(q, U), an = Math.atan2(b[2], b[1]) - Math.atan2(a[2], a[1]);
  return { angle: an / DEG, longer: len(b) - len(a) };
}
export function gear(doc) {
  const anim = doc.getRoot().listNodes().find((n) => n.getName() === 'animated'), M = mains(), Rl = M, Rr = { leg: mirror(M.leg), arm: mirror(M.arm) }, flip = (p) => [-p[0], p[1], p[2]], N = 'gear/gear[0]/position-norm', ease = [[0, 1], [0.3, 1], [0.42, 0.94], [0.55, 0.76], [0.7, 0.47], [0.85, 0.17], [0.95, 0.02], [1, 0]];
  const path = (v, p) => ({ t: 'rotate', p, interp: ease.map(([x, y]) => [x, +(v * y).toFixed(3)]) }), hide = (p) => ({ t: 'select', cond: { t: 'condition', k: [{ t: 'greater-than', k: [{ t: 'property', v: p }, { t: 'value', v: '0.015' }] }] } });
  // the tyres roll, the struts give way (nose straight up, the trailing arms about the knee), the nose wheels steer
  const roll = (i, c, r) => ({ t: 'spin', p: `gear/gear[${i}]/rollspeed-ms`, f: +(60 / (2 * Math.PI * r)).toFixed(3), c, a: [-1, 0, 0] });
  for (const n of anim.listChildren()) {
    const e = n.getExtras(), key = `${e.inst}|${e.obj}`, left = key.replace('Right', 'Left').replace('Arm4', 'Arm5').replace('Shock4', 'Shock3').replace('Shock3A1', 'Shock3A').replace('Hydraulic3', 'Hydraulic2').replace('LiftArm4', 'LiftArm3').replace('UpperArm11', 'UpperArm2'), isRight = left !== key;
    const keep = (e.fg || []).filter((a) => a.t !== 'select'), p = `gear/gear[${isRight ? 2 : 1}]/position-norm`, S = isRight ? Rr : Rl, at = (c) => round(isRight ? flip(c) : c);
    const swing = { ...path(S.leg.v, p), c: at(MAIN.P), a: round(S.leg.a) }, arm = { ...path(S.arm.v, p), c: at(MAIN.K), a: round(S.arm.a) }, give = { t: 'rotate', p: `gear/gear[${isRight ? 2 : 1}]/compression-norm`, f: 11, c: at(MAIN.K), a: [-1, 0, 0] };
    if (NOSE.leg.test(key)) {
      const lower = /\|(FrontWheels|FrontAxleBar)$/.test(key), own = lower ? [{ t: 'translate', p: 'gear/gear[0]/compression-norm', f: 0.1, a: [0, 1, 0] }, { t: 'rotate', p: 'controls/flight/NWS', f: 75, c: [0.004, 0, -3.12], a: [0, 1, 0] }] : [];
      n.setExtras({ ...e, fg: [...(/FrontWheels/.test(key) ? [roll(0, [0.006, -1.477, -3.135], 0.294)] : []), ...keep, ...own, { ...path(NOSE.v, N), c: NOSE.P, a: [1, 0, 0] }, hide(N)] });
    } else if (/\|FrontGearRearSupp_0$/.test(key)) n.setExtras({ ...e, fg: [...keep, { t: 'translate', p: N, interp: ease.map(([x, y]) => [x, +brace(NOSE.v * y).longer.toFixed(4)]), a: round(unit(sub(NOSE.brace.Q, NOSE.brace.U))) }, { t: 'rotate', p: N, interp: ease.map(([x, y]) => [x, +brace(NOSE.v * y).angle.toFixed(3)]), c: NOSE.brace.U, a: [1, 0, 0] }, hide(N)] });
    else if (MAIN.arm.test(left)) n.setExtras({ ...e, fg: [...(/RearWheel$/.test(key) ? [roll(isRight ? 2 : 1, at(MAIN.C), 0.405)] : []), ...keep, give, arm, swing, hide(p)] });
    else if (MAIN.leg.test(left)) n.setExtras({ ...e, fg: [...keep, swing, hide(p)] });
  }
  return M;
}

// The wheels are black all over: their rims get the white of the legs (the same picture, another place on it).
export function rims(doc) {
  const nodes = doc.getRoot().listNodes(), leg = nodes.find((n) => n.getExtras().obj === 'FrontGear'), first = leg.getMesh().listPrimitives()[0], white = Object.fromEntries(['TEXCOORD_0', 'COLOR_0'].filter((k) => first.getAttribute(k)).map((k) => [k, first.getAttribute(k).getElement(0, [])]));
  for (const n of nodes) {
    const nose = n.getExtras().obj === 'FrontWheels'; if (!nose && !/^(Left|Right)RearWheel$/.test(n.getExtras().obj || '')) continue; const R = nose ? 0.165 : 0.222;
    for (const q of n.getMesh().listPrimitives()) {
      const P = q.getAttribute('POSITION'), x = q.getIndices(), c = P.getCount(), lo = P.getMinNormalized([]), hi = P.getMaxNormalized([]), y = (lo[1] + hi[1]) / 2, z = (lo[2] + hi[2]) / 2, v = [], inner = (i) => { P.getElement(i, v); return Math.hypot(v[1] - y, v[2] - z) < R; }, twin = new Map(), I = [...x.getArray()];
      for (let t = 0; t < I.length; t += 3) if (inner(I[t]) && inner(I[t + 1]) && inner(I[t + 2])) for (let k = 0; k < 3; k++) { if (!twin.has(I[t + k])) twin.set(I[t + k], c + twin.size); I[t + k] = twin.get(I[t + k]); }
      for (const s of q.listSemantics()) { const a = q.getAttribute(s), w = a.getElementSize(), old = a.getArray(), o = new old.constructor((c + twin.size) * w); o.set(old); for (const [i, k] of twin) for (let e = 0; e < w; e++) o[k * w + e] = old[i * w + e]; const b = a.clone().setArray(o); if (white[s]) for (const k of twin.values()) b.setElement(k, white[s]); q.setAttribute(s, b); }
      q.setIndices(x.clone().setArray(new Uint32Array(I)));
    }
  }
}
