// Names of targets, drop zones and recon sites over the outside world: three of them in one direction used to be written on top of
// each other. rows = [] at the start of every picture; each name takes the next free row below (dir -1: above). top: y is the upper edge.
export function tag(g, rows, text, x, y, u, top = false, dir = 1) {
  const h = 14 * u, w = g.measureText(text).width / 2 + 3 * u; let c = top ? y + h / 2 : y;
  x = Math.max(w + 3 * u, Math.min(g.canvas.width - w - 3 * u, x)); // (a target at the edge of the picture: its name stays readable)
  for (let n = 0; n < 8; n++) { const q = rows.find((b) => Math.abs(b[0] - x) < b[2] + w && Math.abs(b[1] - c) < h - 0.5); if (!q) break; c = q[1] + dir * h; }
  rows.push([x, c, w]); g.fillText(text, x, top ? c - h / 2 : c);
}
// The name of something out of the picture, beside its arrow at (x, y) that points along angle a: on the inner side, clear of the arrow.
export function tagAt(g, rows, text, x, y, a, u) {
  const w = g.measureText(text).width / 2 + 16 * u, c = Math.max(-1, Math.min(1, Math.cos(a) * 1.6)), s = Math.sin(a);
  tag(g, rows, text, x - c * w, y - s * 22 * u, u, false, s > 0.3 ? -1 : 1);
}
