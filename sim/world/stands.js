// Free parking stands of an airport as start positions (menus of flight.html and f22.html).
// big: 60 m+ of room (wide-bodies, bombers, large transports)
const DEG = Math.PI / 180;
const hdgOf = (x, z) => ((Math.atan2(x, -z) / DEG) + 360) % 360;
export const standName = (n) => String(n || '').replace(/\s*-?\s*\([A-F]\)$/, ''); // Gateway names carry the ICAO size class: "C1-(C)"

export function standStarts(world, a, big) {
  const starts = [];
  // Parking stands painted on the aprons: a lead-in line every 40 m, nose toward the stop bar.
  let n = 0;
  // earth world: real stands from OpenStreetMap (aeroway=parking_position), spaced for the aircraft size
  // (stands flagged start = 's' / 'b' by sim/world/earth/airports.js are kept free of static aircraft)
  const flagged = (a._stands || []).some((q) => q.start);
  for (const st of a._stands || []) {
    if (flagged && !(big ? st.start === 'b' || (st.start === 's' && !a._stands.some((q) => q.start === 'b')) : st.start === 's')) continue;
    if (n >= (big ? 3 : 8) || st.clear < (big ? 60 : 35)) continue;
    if (starts.some((q) => Math.hypot(q.pos[0] - st.x, q.pos[2] - st.z) < (big ? 140 : 70))) continue;
    n++;
    starts.push({ key: `${a.id}:ramp:${n}`, kind: 'ramp', a, title: `Park yeri ${standName(st.name) || n}`, sub: `${a.id} apron`, pos: [st.x, 0, st.z], heading: st.heading });
  }
  for (const p of (a._paved || []).filter((q) => q.kind === 'apron')) {
    const hl = p.length / 2, hw = p.width / 2, h = p.heading * DEG;
    const f = { dx: Math.sin(h), dz: -Math.cos(h), rx: Math.cos(h), rz: Math.sin(h) };
    const lane = hw > 60 ? hw - 62 : -hw * 0.25;
    if (hw - 9 - lane < 18) continue;
    const parked = (a._spec?.parked || []).map((pk) => a._toW(pk.u, pk.v));
    for (let u = -hl + (big ? 50 : 20); u < hl - (big ? 45 : 15) && n < (big ? 2 : 6); u += big ? 100 : 40) {
      if (u < -hl + 15) continue;
      const v = big ? hw - 30 : hw - 13.5;
      const x = p.cx + f.dx * u + f.rx * v, z = p.cz + f.dz * u + f.rz * v;
      if (parked.some(([px, pz]) => Math.hypot(px - x, pz - z) < (big ? 60 : 22))) continue;
      if (big && hw < 45) continue;
      if (!world.groundAt(x, z).paved) continue;
      n++;
      starts.push({ key: `${a.id}:ramp:${n}`, kind: 'ramp', a, title: `Park yeri ${n}`, sub: `${a.id} apron`, pos: [x, 0, z], heading: hdgOf(f.rx, f.rz) });
    }
  }
  return starts;
}
