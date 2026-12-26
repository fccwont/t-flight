// 2D instrument panel (classic six-pack + engine/flap/trim/GPS), drawn on a canvas overlay every frame.
(function () {
  const FS = window.FS;
  const TAU = Math.PI * 2, DEG = Math.PI / 180;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  class Panel {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.visible = true;
    }

    // Height in CSS pixels of the panel strip at the bottom of the screen.
    get height() {
      return this.visible ? Math.round(Math.min(window.innerHeight * 0.36, window.innerWidth * 0.2)) : 0;
    }

    draw(d) {
      const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = window.innerWidth, H = this.height;
      c.style.height = H + 'px';
      c.style.display = H ? 'block' : 'none';
      if (!H) return;
      if (c.width !== Math.floor(W * dpr) || c.height !== Math.floor(H * dpr)) {
        c.width = Math.floor(W * dpr);
        c.height = Math.floor(H * dpr);
      }
      const g = this.ctx;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Panel background with a glare shield
      const bg = g.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#1b1c1f');
      bg.addColorStop(0.06, '#3a3c40');
      bg.addColorStop(1, '#2a2b2e');
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#111';
      g.fillRect(0, 0, W, H * 0.04);

      const r = H * 0.215; // gauge radius
      const gap = r * 2.3;
      const cx0 = W / 2 - gap, row1 = H * 0.29, row2 = H * 0.75;
      const six = [
        [this.asi, cx0, row1], [this.attitude, cx0 + gap, row1], [this.altimeter, cx0 + gap * 2, row1],
        [this.turnCoordinator, cx0, row2], [this.heading, cx0 + gap, row2], [this.vsi, cx0 + gap * 2, row2],
      ];
      for (const [fn, x, y] of six) {
        this._bezel(g, x, y, r);
        g.save();
        g.translate(x, y);
        fn.call(this, g, r, d);
        g.restore();
      }
      // Right side: tachometer, flaps, trim, throttle
      const rx = cx0 + gap * 3.1;
      this._bezel(g, rx, row1, r * 0.85);
      g.save(); g.translate(rx, row1); this.tach(g, r * 0.85, d); g.restore();
      this.levers(g, rx - r * 0.85, row2 - r * 0.9, r * 1.7, r * 1.8, d);
      // Left side: GPS + annunciators
      this.gps(g, cx0 - gap * 2.15, H * 0.1, gap * 1.45, H * 0.52, d);
      this.annunciators(g, cx0 - gap * 2.15, H * 0.68, gap * 1.45, H * 0.26, d);
    }

    _bezel(g, x, y, r) {
      g.beginPath();
      g.arc(x, y, r * 1.08, 0, TAU);
      g.fillStyle = '#0c0c0d';
      g.fill();
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fillStyle = '#18191b';
      g.fill();
    }

    // ---------- helpers ----------
    _ticks(g, r, from, to, step, major, a0, a1, label) {
      g.strokeStyle = '#eee';
      g.fillStyle = '#eee';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `bold ${Math.round(r * 0.17)}px sans-serif`;
      for (let v = from; v <= to + 1e-6; v += step) {
        const a = a0 + ((v - from) / (to - from)) * (a1 - a0);
        const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
        const r0 = isMajor ? r * 0.78 : r * 0.86;
        g.lineWidth = isMajor ? r * 0.035 : r * 0.02;
        g.beginPath();
        g.moveTo(Math.sin(a) * r0, -Math.cos(a) * r0);
        g.lineTo(Math.sin(a) * r * 0.95, -Math.cos(a) * r * 0.95);
        g.stroke();
        if (isMajor && label) {
          const t = label(v);
          if (t !== null) g.fillText(t, Math.sin(a) * r * 0.6, -Math.cos(a) * r * 0.6);
        }
      }
    }

    _needle(g, r, a, len = 0.85, w = 0.05, color = '#f4f4f4') {
      g.save();
      g.rotate(a);
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(-r * w, r * 0.12);
      g.lineTo(0, -r * len);
      g.lineTo(r * w, r * 0.12);
      g.closePath();
      g.fill();
      g.restore();
      g.beginPath();
      g.arc(0, 0, r * 0.08, 0, TAU);
      g.fillStyle = '#333';
      g.fill();
    }

    _arc(g, r, a0, a1, color, rr = 0.93, w = 0.08) {
      g.strokeStyle = color;
      g.lineWidth = r * w;
      g.beginPath();
      g.arc(0, 0, r * rr, a0 - Math.PI / 2, a1 - Math.PI / 2);
      g.stroke();
    }

    _label(g, r, text, y, size = 0.13) {
      g.fillStyle = '#ccc';
      g.font = `${Math.round(r * size)}px sans-serif`;
      g.textAlign = 'center';
      g.fillText(text, 0, r * y);
    }

    // ---------- instruments ----------
    asi(g, r, d) {
      // 0..200 kt over 330 degrees, non-linear below 40 kt like the real dial
      const map = (v) => {
        v = clamp(v, 0, 200);
        const t = v < 40 ? (v / 40) * 0.12 : 0.12 + ((v - 40) / 160) * 0.88;
        return (t * 330 + 10) * DEG;
      };
      const vs = d.vSpeeds;
      this._arc(g, r, map(vs.vs0 - 7), map(vs.vfe), '#e8e8e8', 0.8, 0.05);
      this._arc(g, r, map(vs.vs), map(vs.vno), '#1db31d');
      this._arc(g, r, map(vs.vno), map(vs.vne), '#e8d81a');
      this._arc(g, r, map(vs.vne), map(vs.vne + 2), '#e02020', 0.93, 0.14);
      g.strokeStyle = '#eee';
      g.fillStyle = '#eee';
      g.font = `bold ${Math.round(r * 0.16)}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let v = 40; v <= 200; v += 10) {
        const a = map(v), major = v % 20 === 0;
        g.lineWidth = r * (major ? 0.035 : 0.02);
        g.beginPath();
        g.moveTo(Math.sin(a) * r * (major ? 0.76 : 0.84), -Math.cos(a) * r * (major ? 0.76 : 0.84));
        g.lineTo(Math.sin(a) * r * 0.95, -Math.cos(a) * r * 0.95);
        g.stroke();
        if (major) g.fillText(v, Math.sin(a) * r * 0.58, -Math.cos(a) * r * 0.58);
      }
      this._label(g, r, 'AIRSPEED', -0.25, 0.11);
      this._label(g, r, 'KNOTS', 0.3, 0.11);
      this._needle(g, r, map(d.ias));
    }

    attitude(g, r, d) {
      g.save();
      g.beginPath();
      g.arc(0, 0, r * 0.95, 0, TAU);
      g.clip();
      g.rotate(-d.bank * DEG);
      const ppd = r / 25; // pixels per degree of pitch
      const off = clamp(d.pitch, -40, 40) * ppd;
      g.fillStyle = '#2b7bd4';
      g.fillRect(-r * 2, -r * 3 + off, r * 4, r * 3);
      g.fillStyle = '#7a4d23';
      g.fillRect(-r * 2, off, r * 4, r * 3);
      g.strokeStyle = '#fff';
      g.lineWidth = r * 0.025;
      g.beginPath(); g.moveTo(-r * 2, off); g.lineTo(r * 2, off); g.stroke();
      g.font = `${Math.round(r * 0.12)}px sans-serif`;
      g.fillStyle = '#fff';
      g.textBaseline = 'middle';
      for (let p = -30; p <= 30; p += 5) {
        if (!p) continue;
        const y = off - p * ppd, w = p % 10 === 0 ? r * 0.3 : r * 0.14;
        g.beginPath(); g.moveTo(-w, y); g.lineTo(w, y); g.stroke();
        if (p % 10 === 0) { g.textAlign = 'right'; g.fillText(Math.abs(p), -w - r * 0.04, y); }
      }
      g.restore();
      // Bank scale (fixed) and pointer (rotates)
      g.save();
      g.strokeStyle = '#fff';
      for (const b of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
        const a = b * DEG, big = Math.abs(b) === 30 || Math.abs(b) === 60;
        g.lineWidth = r * (big ? 0.04 : 0.025);
        g.beginPath();
        g.moveTo(Math.sin(a) * r * (big ? 0.78 : 0.84), -Math.cos(a) * r * (big ? 0.78 : 0.84));
        g.lineTo(Math.sin(a) * r * 0.94, -Math.cos(a) * r * 0.94);
        g.stroke();
      }
      g.fillStyle = '#fff';
      g.beginPath(); g.moveTo(0, -r * 0.8); g.lineTo(-r * 0.07, -r * 0.94); g.lineTo(r * 0.07, -r * 0.94); g.fill();
      g.rotate(-d.bank * DEG);
      g.fillStyle = '#ff8c1a';
      g.beginPath(); g.moveTo(0, -r * 0.8); g.lineTo(-r * 0.06, -r * 0.68); g.lineTo(r * 0.06, -r * 0.68); g.fill();
      g.restore();
      // Miniature airplane
      g.strokeStyle = '#ff8c1a';
      g.lineWidth = r * 0.06;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(-r * 0.55, 0); g.lineTo(-r * 0.18, 0); g.lineTo(0, r * 0.1); g.lineTo(r * 0.18, 0); g.lineTo(r * 0.55, 0);
      g.stroke();
      g.lineCap = 'butt';
      g.fillStyle = '#ff8c1a';
      g.beginPath(); g.arc(0, 0, r * 0.04, 0, TAU); g.fill();
    }

    altimeter(g, r, d) {
      const ft = d.altitude;
      this._ticks(g, r, 0, 1000, 20, 100, 0, TAU - TAU / 50, (v) => (v < 1000 ? v / 100 : null));
      // Kollsman window
      g.fillStyle = '#000';
      g.fillRect(r * 0.3, -r * 0.08, r * 0.42, r * 0.17);
      g.fillStyle = '#fff';
      g.font = `${Math.round(r * 0.12)}px monospace`;
      g.textAlign = 'center';
      g.fillText('29.92', r * 0.51, r * 0.01);
      this._label(g, r, 'ALT', -0.3, 0.12);
      this._label(g, r, (Math.round(ft / 10) * 10).toLocaleString() + ' ft', 0.42, 0.12);
      this._needle(g, r, ((ft / 10000) % 1) * TAU, 0.45, 0.02, '#ddd'); // 10,000s
      this._needle(g, r, ((ft / 1000) % 1) * TAU, 0.55, 0.07); // 1,000s
      this._needle(g, r, ((ft / 100) % 10) / 10 * TAU, 0.88, 0.04); // 100s
    }

    turnCoordinator(g, r, d) {
      this._label(g, r, 'TURN COORDINATOR', -0.55, 0.1);
      g.fillStyle = '#eee';
      g.font = `bold ${Math.round(r * 0.15)}px sans-serif`;
      g.fillText('L', -r * 0.72, r * 0.42);
      g.fillText('R', r * 0.72, r * 0.42);
      g.strokeStyle = '#eee';
      g.lineWidth = r * 0.05;
      for (const a of [-20, 0, 20]) {
        const t = (a + 90) * DEG;
        g.beginPath();
        g.moveTo(-Math.cos(t) * r * 0.8, Math.sin(t) * r * 0.25);
        g.lineTo(-Math.cos(t) * r * 0.94, Math.sin(t) * r * 0.29);
        g.stroke();
      }
      // Ball (inclinometer)
      g.fillStyle = '#e8e2c8';
      g.beginPath();
      g.ellipse(0, r * 0.52, r * 0.5, r * 0.11, 0, 0, TAU);
      g.fill();
      g.strokeStyle = '#000';
      g.lineWidth = r * 0.02;
      for (const x of [-0.1, 0.1]) { g.beginPath(); g.moveTo(r * x, r * 0.41); g.lineTo(r * x, r * 0.63); g.stroke(); }
      this.ball = this.ball ?? 0;
      this.ball += (clamp(-d.slip * 2.2, -1, 1) - this.ball) * 0.15;
      g.fillStyle = '#000';
      g.beginPath();
      g.arc(this.ball * r * 0.38, r * 0.52, r * 0.085, 0, TAU);
      g.fill();
      // Airplane symbol banks with turn rate (standard rate 3 deg/s = 20 degrees)
      g.save();
      g.rotate(clamp(d.turnRate / 3, -1.6, 1.6) * 20 * DEG);
      g.fillStyle = '#fff';
      g.fillRect(-r * 0.72, -r * 0.04, r * 1.44, r * 0.08);
      g.beginPath(); g.arc(0, 0, r * 0.11, 0, TAU); g.fill();
      g.fillRect(-r * 0.03, -r * 0.24, r * 0.06, r * 0.18);
      g.restore();
      this._label(g, r, '2 MIN', 0.82, 0.09);
    }

    heading(g, r, d) {
      g.save();
      g.rotate(-d.heading * DEG);
      g.strokeStyle = '#eee';
      g.fillStyle = '#eee';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let h = 0; h < 360; h += 5) {
        const a = h * DEG, major = h % 10 === 0;
        g.lineWidth = r * (major ? 0.03 : 0.018);
        g.beginPath();
        g.moveTo(Math.sin(a) * r * (major ? 0.78 : 0.85), -Math.cos(a) * r * (major ? 0.78 : 0.85));
        g.lineTo(Math.sin(a) * r * 0.94, -Math.cos(a) * r * 0.94);
        g.stroke();
        if (h % 30 === 0) {
          const lbl = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[h] ?? String(h / 10);
          g.save();
          g.translate(Math.sin(a) * r * 0.62, -Math.cos(a) * r * 0.62);
          g.rotate(a);
          g.font = `bold ${Math.round(r * (lbl.length === 1 && isNaN(lbl) ? 0.2 : 0.15))}px sans-serif`;
          g.fillStyle = h === 0 ? '#ff9a3c' : '#eee';
          g.fillText(lbl, 0, 0);
          g.restore();
        }
      }
      g.restore();
      // Fixed airplane & lubber line
      g.fillStyle = '#ff8c1a';
      g.beginPath(); g.moveTo(0, -r * 0.98); g.lineTo(-r * 0.06, -r * 0.84); g.lineTo(r * 0.06, -r * 0.84); g.fill();
      g.strokeStyle = '#ff8c1a';
      g.lineWidth = r * 0.05;
      g.beginPath();
      g.moveTo(0, -r * 0.35); g.lineTo(0, r * 0.3);
      g.moveTo(-r * 0.25, -r * 0.05); g.lineTo(r * 0.25, -r * 0.05);
      g.moveTo(-r * 0.1, r * 0.25); g.lineTo(r * 0.1, r * 0.25);
      g.stroke();
    }

    vsi(g, r, d) {
      // +/- 2000 fpm; zero at 9 o'clock
      const map = (v) => -Math.PI / 2 + (clamp(v, -2000, 2000) / 2000) * 170 * DEG;
      g.strokeStyle = '#eee';
      g.fillStyle = '#eee';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `bold ${Math.round(r * 0.16)}px sans-serif`;
      for (let v = -2000; v <= 2000; v += 100) {
        const a = map(v), major = v % 500 === 0;
        g.lineWidth = r * (major ? 0.035 : 0.018);
        g.beginPath();
        g.moveTo(Math.sin(a) * r * (major ? 0.76 : 0.86), -Math.cos(a) * r * (major ? 0.76 : 0.86));
        g.lineTo(Math.sin(a) * r * 0.95, -Math.cos(a) * r * 0.95);
        g.stroke();
        if (v % 500 === 0) g.fillText(Math.abs(v / 100), Math.sin(a) * r * 0.6, -Math.cos(a) * r * 0.6);
      }
      this._label(g, r, 'UP', -0.3, 0.11);
      this._label(g, r, 'DOWN', 0.38, 0.11);
      this._label(g, r, 'VERTICAL SPEED', 0.05, 0.08);
      this._label(g, r, '100 FT/MIN', 0.17, 0.07);
      this._needle(g, r, map(d.vsi));
    }

    tach(g, r, d) {
      const map = (v) => (-130 + (clamp(v, 0, 3500) / 3500) * 260) * DEG;
      this._arc(g, r, map(2100), map(2700), '#1db31d');
      this._arc(g, r, map(2700), map(2760), '#e02020', 0.93, 0.14);
      this._ticks(g, r, 0, 3500, 100, 500, map(0), map(3500), (v) => v / 100);
      this._label(g, r, 'RPM', -0.3, 0.13);
      this._label(g, r, Math.round(d.rpm).toString(), 0.4, 0.15);
      this._needle(g, r, map(d.rpm));
    }

    levers(g, x, y, w, h, d) {
      g.fillStyle = '#1e1f22';
      g.fillRect(x, y, w, h);
      g.font = `${Math.round(h * 0.075)}px sans-serif`;
      g.textAlign = 'center';
      const col = (i, label, value, color, marks) => {
        const cx = x + (w / 3) * (i + 0.5), top = y + h * 0.12, bot = y + h * 0.82;
        g.fillStyle = '#000';
        g.fillRect(cx - 3, top, 6, bot - top);
        g.fillStyle = '#aaa';
        for (const [t, lbl] of marks) {
          const yy = top + (bot - top) * t;
          g.fillRect(cx - 9, yy - 0.5, 18, 1);
          if (lbl) { g.textAlign = 'left'; g.fillText(lbl, cx + 11, yy + 4); g.textAlign = 'center'; }
        }
        const yy = top + (bot - top) * value;
        g.fillStyle = color;
        g.fillRect(cx - w * 0.1, yy - h * 0.035, w * 0.2, h * 0.07);
        g.fillStyle = '#ddd';
        g.fillText(label, cx, y + h * 0.95);
      };
      col(0, 'THR', 1 - d.throttle, '#111', [[0, 'FULL'], [1, 'IDLE']]);
      g.fillStyle = '#111';
      col(1, 'FLAPS', d.flap, '#eee', [[0, '0'], [1 / 3, '10'], [2 / 3, '20'], [1, '30']]);
      col(2, 'TRIM', 0.5 - d.trim * 0.5, '#555', [[0, 'DN'], [0.5, ''], [1, 'UP']]);
    }

    gps(g, x, y, w, h, d) {
      g.fillStyle = '#0a0d0a';
      g.fillRect(x, y, w, h);
      g.strokeStyle = '#555';
      g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      const fs = Math.round(h * 0.11);
      g.font = `${fs}px monospace`;
      g.textAlign = 'left';
      g.fillStyle = '#4dff6a';
      const lines = [
        `GPS  ${d.gps.id} ${d.gps.name}`,
        `DIS ${d.gps.dist.toFixed(1).padStart(5)} NM  BRG ${String(Math.round(d.gps.brg)).padStart(3, '0')}°`,
        `GS  ${Math.round(d.gs).toString().padStart(4)} KT  TRK ${String(Math.round(d.track)).padStart(3, '0')}°`,
        `ELEV ${Math.round(d.gps.elev * 3.281)} FT   AGL ${Math.max(0, Math.round(d.agl * 3.281))}`,
        `WIND ${String(Math.round(d.windDir)).padStart(3, '0')}°/${Math.round(d.windKt)}KT`,
      ];
      lines.forEach((l, i) => g.fillText(l, x + w * 0.04, y + fs * (1.3 + i * 1.5)));
    }

    annunciators(g, x, y, w, h, d) {
      const items = [
        ['STALL', d.stallWarning, '#ff3030'],
        ['BRAKE', d.brake > 0 || d.parkingBrake, '#ffb020'],
        ['PARK', d.parkingBrake, '#ffb020'],
        ['PAUSE', d.paused, '#30a0ff'],
        ['YOKE', d.mouseYoke, '#40e060'],
        ['GND', d.onGround, '#40e060'],
      ];
      const cw = w / 3, ch = h / 2;
      g.font = `bold ${Math.round(ch * 0.4)}px sans-serif`;
      g.textAlign = 'center';
      items.forEach(([t, on, color], i) => {
        const cx = x + (i % 3) * cw, cy = y + Math.floor(i / 3) * ch;
        g.fillStyle = on ? color : '#202124';
        g.fillRect(cx + 2, cy + 2, cw - 4, ch - 4);
        g.fillStyle = on ? '#000' : '#555';
        g.fillText(t, cx + cw / 2, cy + ch * 0.64);
      });
    }
  }

  FS.Panel = Panel;
})();
