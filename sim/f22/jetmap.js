// Moving map for the jets page: the Cessna / Learjet map (sim/ui/map.js: shaded-relief chart, airports, runways, navaids,
// track) plus a tactical layer: the carrier (with its landing area heading), enemy bases + their flak sites, bandits,
// drop zones, the tanker (and its racetrack phase), the current steering target with bearing / distance.
// Ctrl+M or F9 toggles it; wheel = zoom, drag = pan, double-click = back on the aircraft.
import { MapView } from '../ui/map.js';

const NM = 1852;

export class JetMap extends MapView {
  draw(fm, r, t = {}) {
    this._tac = t || {};
    super.draw(fm, r, null);
    // target readout
    const g = this.g, pos = [fm.pos[0], fm.pos[2]];
    t = this._tac;
    if (t.target && this.canvas.clientWidth) {
      const dx = t.target.x - pos[0], dz = t.target.z - pos[1];
      const brg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360, dist = Math.hypot(dx, dz) / NM;
      g.fillStyle = 'rgba(255,255,255,0.88)'; g.fillRect(8, 8, 270, 26);
      g.font = '12px Consolas, "Courier New", monospace'; g.fillStyle = '#8a1670';
      g.fillText(`→ ${t.target.label}  ${dist.toFixed(1)} nm  ${String(Math.round(brg)).padStart(3, '0')}°`, 16, 26);
    }
  }

  // tactical layer, drawn by MapView.draw over the chart and under the labels / own aircraft
  overlay(g, P, W, H, pos, s) {
    const t = this._tac || {};
    const on = (x, y) => x > -40 && y > -40 && x < W + 40 && y < H + 40;
    const F = '"Segoe UI", system-ui, sans-serif';
    const label = (txt, x, y, col, bold = false) => {
      const f = `${bold ? '600 ' : ''}11.5px ${F}`;
      this._lab(10, [[txt, f, col]], [[x, y, 'left'], [x - 28, y, 'right'], [x - 14, y + 22, 'center'], [x - 14, y - 18, 'center']]);
    };
    // steering line to the target
    if (t.target) {
      const [ax, ay] = P(pos[0], pos[1]), [tx, ty] = P(t.target.x, t.target.z);
      g.setLineDash([8, 6]); g.strokeStyle = 'rgba(190,30,150,0.85)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(tx, ty); g.stroke(); g.setLineDash([]);
    }
    // carrier
    if (t.carrier) {
      const [x, y] = P(t.carrier.x, t.carrier.z);
      if (on(x, y)) {
        const L = Math.max(10, 330 * s), B = Math.max(4, 77 * s);
        g.save(); g.translate(x, y); g.rotate((t.carrier.heading * Math.PI) / 180);
        g.fillStyle = '#5d6b78'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(0, -L / 2); g.lineTo(B / 2, -L / 2 + B); g.lineTo(B / 2, L / 2); g.lineTo(-B / 2, L / 2); g.lineTo(-B / 2, -L / 2 + B); g.closePath(); g.fill(); g.stroke();
        // final approach course (angled deck): a 10 nm feather
        if (t.carrier.finalHdg != null) {
          g.rotate(((t.carrier.finalHdg - t.carrier.heading) * Math.PI) / 180);
          g.strokeStyle = 'rgba(20,110,50,0.85)'; g.setLineDash([4, 5]);
          g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 10 * NM * s); g.stroke(); g.setLineDash([]);
        }
        g.restore();
        label('CVN-78', x + 14, y - 10, '#1f2d3a', true);
      }
    }
    // enemy bases (B-2 / F-117 strike) and flak
    for (const b of t.bases || []) {
      const [x, y] = P(b.x, b.z);
      if (!on(x, y)) continue;
      g.strokeStyle = b.alive ? '#c62818' : '#777'; g.lineWidth = 2.5;
      g.strokeRect(x - 9, y - 9, 18, 18);
      if (!b.alive) { g.beginPath(); g.moveTo(x - 9, y - 9); g.lineTo(x + 9, y + 9); g.moveTo(x + 9, y - 9); g.lineTo(x - 9, y + 9); g.stroke(); }
      this._reserve(x, y, 10);
      label(`${b.name}${b.left != null ? ` · ${b.left} hedef` : ''}`, x + 14, y + 4, b.alive ? '#b02010' : '#666', true);
    }
    for (const a of t.flak || []) {
      const [x, y] = P(a.x, a.z);
      if (!on(x, y)) continue;
      g.fillStyle = a.alive ? '#c62818' : '#777';
      g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 5, y + 4); g.lineTo(x - 5, y + 4); g.closePath(); g.fill();
      if (a.alive && a.range) { g.strokeStyle = 'rgba(198,40,24,0.35)'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, a.range * s, 0, Math.PI * 2); g.stroke(); }
    }
    // drop zones (A400M)
    for (const d of t.dzs || []) {
      const [x, y] = P(d.x, d.z);
      if (!on(x, y)) continue;
      g.strokeStyle = d.done ? '#6a8a6a' : '#1d8a34'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(x, y, Math.max(7, 150 * s), 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x + 6, y); g.moveTo(x, y - 6); g.lineTo(x, y + 6); g.stroke();
      this._reserve(x, y, 8);
      label(`${d.name} ${d.done ? 'TAMAM' : `${d.got}/2`}`, x + 14, y + 4, '#17702a', true);
    }
    // bandits
    for (const b of t.bandits || []) {
      const [x, y] = P(b.x, b.z);
      if (!on(x, y)) continue;
      g.save(); g.translate(x, y); g.rotate(b.hdg || 0);
      g.fillStyle = '#d42a1e'; g.strokeStyle = '#fff'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 6); g.lineTo(0, 3); g.lineTo(-6, 6); g.closePath(); g.fill(); g.stroke();
      g.restore();
      this._reserve(x, y, 8);
      label(b.name || 'Haydut', x + 10, y - 6, '#b02010', !!b.player);
    }
    // tanker
    if (t.tanker) {
      const [x, y] = P(t.tanker.x, t.tanker.z);
      if (on(x, y)) {
        g.save(); g.translate(x, y); g.rotate(t.tanker.hdg || 0);
        g.fillStyle = '#1b86b8'; g.strokeStyle = '#fff'; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(0, -11); g.lineTo(2, -2); g.lineTo(12, 1); g.lineTo(2, 3); g.lineTo(1.5, 8); g.lineTo(4, 10); g.lineTo(-4, 10); g.lineTo(-1.5, 8); g.lineTo(-2, 3); g.lineTo(-12, 1); g.lineTo(-2, -2); g.closePath(); g.fill(); g.stroke();
        g.restore();
        this._reserve(x, y, 11);
        label(`TANKER${t.tanker.status ? ' · ' + t.tanker.status : ''}`, x + 14, y - 8, '#0f6690', true);
      }
    }
  }
}
