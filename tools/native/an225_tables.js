// Runs inside the browser game (an225_tables.sh): writes down the needles, bars, toggles, knobs, lamps and number windows of the An-225's
// flight deck, in the order in which the shaders draw them. an225_tables.mjs makes the file of the native game from it.
(async () => {
  for (let i = 0; i < 500 && !(window.sim && sim.ac && sim.ac.cockpit && sim.ac.cockpit.G && sim.ac.cockpit.G.needleSets && sim.ac.cockpit.kn.im); i++) await new Promise((r) => setTimeout(r, 200));
  const c = sim.ac.cockpit, G = c.G, V = (m) => Array.from(m.elements).map((x) => +x.toFixed(5));
  const src = (f) => String(f).replace(/\s+/g, ' ').slice(0, 260);
  const out = {
    sets: G.needleSets.map((s) => ({ n: s.im.count, list: s.list.map((x) => ({ name: x.G.name, r: x.G.r, i: x.i, len: x.n.len, w: x.n.w, wrap: !!x.n.wrap, fast: !!x.n.fast, z: x.n.z, a: x.n.a, m: V(x.G.M), get: src(x.n.get) })) })),
    bars: (G.bars || []).map((x) => ({ m: V(x.G.M), x: x.b.x, y0: x.b.y0, y1: x.b.y1, w: x.b.w, get: src(x.b.get), color: x.b.color })),
    cards: G.cards.map((x) => ({ r: x.r, get: src(x.get) })), extras: G.extras.map(src),
    windows: G.windows.map((w) => ({ px: w.px, w: w.w, h: w.h, r: w.gauge.r, color: w.color, bg: w.bg, size: w.size, weight: w.weight, font: w.font, drum: !!w.drum, last: w.last, get: src(w.get) })),
    win: [G.winCanvas.width, G.winCanvas.height],
    lamps: c.lamps.items.map((l) => ({ px: l.px, text: l.text, kind: l.kind, button: l.button, get: src(l.get) })), lampsize: [c.lamps.base.width, c.lamps.base.height],
    sw: c.sw.items.map((s) => ({ m: V(s.M), a: s.a, p: s.positions, axis: s.axis, get: src(s.get) })), swn: c.sw.im.count,
    kn: c.kn.items.map((s) => ({ m: V(s.M), r: s.r, big: s.big, get: src(s.get), v: s.get() })), knn: c.kn.im.count,
    state: { hits: c.hits.length, screens: c.screens.length, anims: c.anims.map(src) },
    levers: { thr: c.thrLevers.map((l) => l.piv.position.toArray()), rev: (c.revLevers || []).map((l) => l.position.toArray()) },
  };
  await fetch('/put/an225_tables.json', { method: 'PUT', body: JSON.stringify(out) });
  return JSON.stringify({ sets: out.sets.map((s) => [s.n, s.list.length]), bars: out.bars.length, cards: out.cards.length, windows: out.windows.length, lamps: out.lamps.length, sw: out.sw.length, kn: out.kn.length, state: out.state, levers: out.levers }).slice(0, 5000);
})()
