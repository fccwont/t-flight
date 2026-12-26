// A400M flight deck display pages (Airbus-style glass cockpit, 2-D canvas). Same interface as mfd.js:
// draw(ctx, w, h, page, d) paints one page; osbHit(page, u, v) maps a click ('next' = cycle the page).
//   PFD  primary flight display: FMA, attitude + pitch ladder + bank scale, speed / altitude tapes, VSI, heading
//   ND   navigation display, ARC mode: compass arc, range rings, airports, mission waypoints, wind, GS / TAS
//   FMS  flight plan list (mission waypoints: bearing, distance, ETA) + performance block
//   EWD  engine / warning display: 4 engines (N1 dial, ITT, NP, FF), FOB, flaps, warnings and memos
//   SD   system display pages: ELEC, FUEL, WHEEL, DOOR (cargo ramp / door), with the permanent data line
//   ISIS integrated standby instrument
// d = s.cockpit from main.js (r readouts, cas, eng, fcs, flap, sb, throttle, gear, gearHandle, bayPos, doorPos, parking,
// own {x,z,heading}, warn, wpts [{name,x,z}], gw, time, simTime, wind).

const FONT = '"Bahnschrift SemiCondensed", "Arial Narrow", Arial, sans-serif';
const C = { w: '#eef2f2', g: '#3cf05a', c: '#3fd8f0', y: '#ffe23a', a: '#ffa21e', r: '#ff3a30', m: '#ff5cf0', sky: '#2a74c6', gnd: '#8a5428', gray: '#5d6a70', dim: '#3b464b' };
const D2R = Math.PI / 180;
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => ((a % 360) + 360) % 360;
const p3 = (v) => String(Math.round(wrap(v)) % 360).padStart(3, '0');
const RANGES = [10, 20, 40, 80, 160];
export const A400PAGES = { pfdL: ['PFD'], ndL: ['ND', 'FMS'], mfdL: ['FMS', 'ND', 'SD'], ewd: ['EWD'], sd: ['SD'], mfdR: ['FMS', 'SD', 'ND'], ndR: ['ND', 'FMS'], pfdR: ['PFD'], isis: ['ISIS'] };
const SD_PAGES = ['ELEC', 'FUEL', 'WHEEL', 'DOOR'];

export class A400Mfd {
  constructor(world) {
    this.world = world || {};
    this.range = 2;
    this.sd = 0;
  }

  // top strip of the ND = range, SD = next system page; elsewhere: next page
  osbHit(page, u, v) {
    if (page === 'ND' && v < 0.5) { this.range = (this.range + 1) % RANGES.length; return 'range'; }
    if (page === 'SD' && v < 0.8) { this.sd = (this.sd + 1) % SD_PAGES.length; return 'sd'; }
    return 'next';
  }

  draw(g, w, h, page, d) {
    g.save();
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    const s = w / 768; // pages laid out on 768 x 1024
    g.scale(s, s);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const W = 768, H = h / s;
    try { (this['_' + page] || this._blank).call(this, g, W, H, d || {}); } catch (e) { /* missing data: keep the frame */ }
    g.restore();
  }

  _t(g, t, x, y, size, col, align = 'center', weight = 500) {
    g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = col; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(t, x, y);
  }
  _blank(g, W, H) { this._t(g, 'INOP', W / 2, H / 2, 40, C.a); }

  // ---------------- PFD ----------------
  _PFD(g, W, H, d) {
    const r = d.r || {}, cas = num(d.cas, num(r.ias)), alt = num(r.altitude), vs = num(r.vsi), pitch = num(r.pitch), bank = num(r.bank), hdg = num(r.heading);
    // FMA
    g.strokeStyle = C.gray; g.lineWidth = 2;
    for (const x of [154, 308, 462, 616]) { g.beginPath(); g.moveTo(x, 8); g.lineTo(x, 92); g.stroke(); }
    const thr = num(d.throttle);
    this._t(g, thr > 0.95 ? 'TOGA' : 'SPEED', 77, 30, 26, C.g); this._t(g, d.flap > 0.5 ? 'CONF FULL' : '', 77, 66, 20, C.c);
    this._t(g, Math.abs(vs) < 300 ? 'ALT' : vs > 0 ? 'OP CLB' : 'OP DES', 231, 30, 26, C.g);
    this._t(g, 'HDG', 385, 30, 26, C.g); this._t(g, d.gearHandle ? 'LOC' : 'NAV', 385, 66, 20, C.c);
    this._t(g, 'AP1', 692, 22, 24, C.w); this._t(g, '1FD2', 692, 50, 22, C.w); this._t(g, 'A/THR', 692, 78, 22, C.c);
    // attitude
    const cx = 384, cy = 420, R = 190, ppd = 8.5;
    g.save();
    g.beginPath(); g.rect(cx - R, cy - R - 10, 2 * R, 2 * R + 20); g.clip();
    g.translate(cx, cy); g.rotate(-bank * D2R); g.translate(0, pitch * ppd);
    g.fillStyle = C.sky; g.fillRect(-600, -1600, 1200, 1600);
    g.fillStyle = C.gnd; g.fillRect(-600, 0, 1200, 1600);
    g.strokeStyle = C.w; g.lineWidth = 3; g.beginPath(); g.moveTo(-600, 0); g.lineTo(600, 0); g.stroke();
    g.lineWidth = 2.5;
    for (let p = -30; p <= 30; p += 2.5) {
      if (!p) continue;
      const y = -p * ppd, big = p % 10 === 0, mid = p % 5 === 0, L = big ? 80 : mid ? 45 : 20;
      g.beginPath(); g.moveTo(-L, y); g.lineTo(L, y); g.stroke();
      if (big) { this._t(g, String(Math.abs(p)), -L - 26, y, 22, C.w); this._t(g, String(Math.abs(p)), L + 26, y, 22, C.w); }
    }
    g.restore();
    // bank scale + pointer
    g.strokeStyle = C.w; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, R - 12, (-90 - 45) * D2R, (-90 + 45) * D2R); g.stroke();
    for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) {
      const t = (-90 + a) * D2R, l = a % 30 === 0 ? 22 : 13;
      g.beginPath(); g.moveTo(cx + Math.cos(t) * (R - 12), cy + Math.sin(t) * (R - 12)); g.lineTo(cx + Math.cos(t) * (R - 12 - l), cy + Math.sin(t) * (R - 12 - l)); g.stroke();
    }
    g.save(); g.translate(cx, cy); g.rotate(-bank * D2R);
    g.fillStyle = C.y; g.beginPath(); g.moveTo(0, -R + 14); g.lineTo(-12, -R + 34); g.lineTo(12, -R + 34); g.closePath(); g.fill();
    g.restore();
    // aircraft symbol
    g.fillStyle = '#000'; g.strokeStyle = C.y; g.lineWidth = 5;
    for (const sx of [-1, 1]) { g.fillRect(cx + sx * 150 - (sx > 0 ? 0 : 70), cy - 6, 70, 12); g.strokeRect(cx + sx * 150 - (sx > 0 ? 0 : 70), cy - 6, 70, 12); }
    g.fillRect(cx - 7, cy - 7, 14, 14); g.strokeRect(cx - 7, cy - 7, 14, 14);
    // speed tape
    const sx0 = 22, sw = 118, ty0 = cy - 230, ty1 = cy + 230, kpx = 4.6;
    g.fillStyle = '#26303a'; g.fillRect(sx0, ty0, sw, ty1 - ty0);
    g.save(); g.beginPath(); g.rect(sx0, ty0, sw, ty1 - ty0); g.clip();
    g.strokeStyle = C.w; g.lineWidth = 3;
    for (let v = Math.floor((cas - 60) / 10) * 10; v < cas + 60; v += 10) {
      if (v < 30) continue;
      const y = cy - (v - cas) * kpx;
      g.beginPath(); g.moveTo(sx0 + sw - 22, y); g.lineTo(sx0 + sw, y); g.stroke();
      if (v % 20 === 0) this._t(g, String(v), sx0 + sw - 30, y, 26, C.w, 'right');
    }
    // stall / max speed bands
    const vls = 105, vmo = 300;
    g.fillStyle = C.a; g.fillRect(sx0 + sw - 8, cy - (vls - cas) * kpx, 8, 600);
    g.fillStyle = C.r; for (let y = cy - (vmo - cas) * kpx; y > ty0 - 20; y -= 20) g.fillRect(sx0 + sw - 8, y - 10, 8, 10);
    g.restore();
    g.strokeStyle = C.y; g.lineWidth = 4; g.beginPath(); g.moveTo(sx0, cy); g.lineTo(sx0 + sw + 18, cy); g.stroke();
    this._t(g, Math.round(cas).toString(), sx0 + 60, cy - 26, 30, C.g, 'center', 700);
    this._t(g, `M .${String(Math.round(num(r.mach) * 100)).padStart(2, '0')}`, sx0 + 58, ty1 + 34, 26, C.g);
    // altitude tape
    const ax0 = 590, aw = 120, apx = 0.42;
    g.fillStyle = '#26303a'; g.fillRect(ax0, ty0, aw, ty1 - ty0);
    g.save(); g.beginPath(); g.rect(ax0, ty0, aw, ty1 - ty0); g.clip();
    g.strokeStyle = C.w; g.lineWidth = 3;
    for (let a = Math.floor((alt - 700) / 100) * 100; a < alt + 700; a += 100) {
      const y = cy - (a - alt) * apx;
      g.beginPath(); g.moveTo(ax0, y); g.lineTo(ax0 + 18, y); g.stroke();
      if (a % 500 === 0) this._t(g, String(Math.round(a / 100)).padStart(3, '0'), ax0 + 26, y, 26, C.w, 'left');
    }
    g.restore();
    g.fillStyle = '#000'; g.strokeStyle = C.y; g.lineWidth = 3;
    g.fillRect(ax0 - 4, cy - 26, aw + 10, 52); g.strokeRect(ax0 - 4, cy - 26, aw + 10, 52);
    this._t(g, String(Math.floor(alt / 100)), ax0 + 62, cy, 34, C.g, 'right', 700);
    this._t(g, String(Math.round((alt % 100) / 20) * 20).padStart(2, '0'), ax0 + 66, cy, 24, C.g, 'left', 700);
    this._t(g, 'QNH 1013', ax0 + 60, ty1 + 34, 24, C.c);
    // VSI
    const vx = 730;
    g.fillStyle = '#26303a'; g.fillRect(vx, cy - 200, 34, 400);
    const vy = cy - clamp(Math.sign(vs) * Math.sqrt(Math.abs(vs) / 6000) * 190, -190, 190);
    g.strokeStyle = Math.abs(vs) > 6000 ? C.a : C.g; g.lineWidth = 4; g.beginPath(); g.moveTo(vx + 40, cy); g.lineTo(vx + 4, vy); g.stroke();
    if (Math.abs(vs) > 200) this._t(g, String(Math.round(Math.abs(vs) / 100)), vx + 18, vy + (vs > 0 ? -18 : 18), 20, C.g);
    // radio altitude
    const gr = this.world.groundAt?.(d.own?.x ?? 0, d.own?.z ?? 0);
    const agl = alt - Math.max(0, gr?.height ?? 0) * 3.28084 - 12;
    if (agl < 2500) this._t(g, String(Math.max(0, Math.round(agl / (agl > 50 ? 10 : 1)) * (agl > 50 ? 10 : 1))), cx, cy + 160, 32, agl < 400 ? C.a : C.g, 'center', 700);
    // heading tape
    const hy = 760;
    g.fillStyle = '#26303a'; g.fillRect(150, hy, 468, 70);
    g.save(); g.beginPath(); g.rect(150, hy, 468, 70); g.clip();
    g.strokeStyle = C.w; g.lineWidth = 3;
    for (let a = Math.floor(hdg / 5) * 5 - 30; a <= hdg + 30; a += 5) {
      const x = cx + (a - hdg) * 7.5;
      g.beginPath(); g.moveTo(x, hy); g.lineTo(x, hy + (a % 10 === 0 ? 20 : 12)); g.stroke();
      if (a % 10 === 0) this._t(g, String(Math.round(wrap(a) / 10) % 36), x, hy + 42, 24, C.w);
    }
    g.restore();
    g.strokeStyle = C.y; g.lineWidth = 4; g.beginPath(); g.moveTo(cx, hy - 14); g.lineTo(cx, hy + 26); g.stroke();
    // gear / spoiler / flap memo at the bottom
    this._t(g, d.gear > 0.99 ? 'LDG GEAR DN' : d.gear > 0.01 ? 'GEAR TRANSIT' : '', 150, 880, 24, d.gear > 0.99 ? C.g : C.a, 'left');
    this._t(g, d.sb > 0.05 ? 'SPD BRK' : '', 618, 880, 24, C.a, 'right');
    if (num(r.alpha) > 13 && !d.onGround) this._t(g, 'STALL', cx, 260, 36, C.r, 'center', 700);
  }

  // ---------------- ND (ARC) ----------------
  _ND(g, W, H, d) {
    const r = d.r || {}, own = d.own || { x: 0, z: 0, heading: 0 }, hdg = num(r.heading, num(own.heading));
    const rng = RANGES[this.range], cx = 384, cy = 830, R = 640, ppm = R / rng; // px per nm
    this._t(g, `GS ${Math.round(num(r.gs))}`, 20, 30, 28, C.w, 'left'); this._t(g, `TAS ${Math.round(num(r.tas))}`, 170, 30, 28, C.w, 'left');
    const wind = String(d.wind || '000/0');
    this._t(g, wind, 20, 64, 26, C.g, 'left');
    // compass arc
    g.save(); g.beginPath(); g.rect(0, 90, W, H - 90); g.clip();
    g.strokeStyle = C.w; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, R, (-90 - 50) * D2R, (-90 + 50) * D2R); g.stroke();
    for (let a = Math.ceil((hdg - 50) / 5) * 5; a <= hdg + 50; a += 5) {
      const t = (-90 + (a - hdg)) * D2R, l = a % 10 === 0 ? 26 : 14;
      g.beginPath(); g.moveTo(cx + Math.cos(t) * R, cy + Math.sin(t) * R); g.lineTo(cx + Math.cos(t) * (R - l), cy + Math.sin(t) * (R - l)); g.stroke();
      if (a % 30 === 0) this._t(g, String(Math.round(wrap(a) / 10) % 36), cx + Math.cos(t) * (R - 50), cy + Math.sin(t) * (R - 50), 30, C.w);
    }
    // range rings
    g.setLineDash([10, 12]); g.lineWidth = 2;
    for (const f of [0.25, 0.5, 0.75]) { g.beginPath(); g.arc(cx, cy, R * f, (-90 - 50) * D2R, (-90 + 50) * D2R); g.stroke(); }
    g.setLineDash([]);
    this._t(g, String(rng / 2), cx - R * 0.5 * Math.sin(40 * D2R) - 24, cy - R * 0.5 * Math.cos(40 * D2R), 22, C.c);
    // map objects, nose up
    const toS = (x, z) => {
      const dx = (x - own.x) / 1852, dz = (z - own.z) / 1852; // east, south (nm)
      const brg = Math.atan2(dx, -dz) - hdg * D2R, dist = Math.hypot(dx, dz);
      return [cx + Math.sin(brg) * dist * ppm, cy - Math.cos(brg) * dist * ppm, dist];
    };
    for (const a of this.world.airports || []) {
      const [x, y, dist] = toS(a.x, a.z);
      if (dist > rng * 1.05 || y < 90) continue;
      g.strokeStyle = C.m; g.lineWidth = 3;
      for (const rw of a.runways || []) {
        const L = Math.max(10, (rw.length / 1852) * ppm), t = (rw.heading - hdg) * D2R;
        g.beginPath(); g.moveTo(x - Math.sin(t) * L / 2, y + Math.cos(t) * L / 2); g.lineTo(x + Math.sin(t) * L / 2, y - Math.cos(t) * L / 2); g.stroke();
      }
      this._t(g, a.id, x + 16, y - 16, 22, C.m, 'left');
    }
    const wp = d.wpts || [];
    wp.forEach((p, i) => {
      const [x, y, dist] = toS(p.x, p.z);
      if (dist > rng * 1.05 || y < 90) return;
      const col = i === 0 ? C.m : C.g;
      g.strokeStyle = col; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 12, y); g.lineTo(x, y + 12); g.lineTo(x - 12, y); g.closePath(); g.stroke();
      this._t(g, p.name, x + 18, y + 4, 24, col, 'left');
      if (i === 0) { g.setLineDash([4, 10]); g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke(); g.setLineDash([]); }
    });
    g.restore();
    // active waypoint data (top right)
    if (wp[0]) {
      const dx = wp[0].x - own.x, dz = wp[0].z - own.z, dist = Math.hypot(dx, dz) / 1852, brg = wrap(Math.atan2(dx, -dz) / D2R);
      this._t(g, wp[0].name, 748, 26, 28, C.m, 'right'); this._t(g, `${p3(brg)}°`, 748, 58, 26, C.g, 'right');
      this._t(g, `${dist.toFixed(dist < 10 ? 1 : 0)} NM`, 748, 88, 26, C.g, 'right');
    }
    // heading pointer + aircraft
    g.fillStyle = C.y; g.beginPath(); g.moveTo(cx, cy - R + 2); g.lineTo(cx - 12, cy - R - 26); g.lineTo(cx + 12, cy - R - 26); g.closePath(); g.fill();
    g.strokeStyle = C.y; g.lineWidth = 6;
    g.beginPath(); g.moveTo(cx, cy - 40); g.lineTo(cx, cy + 46); g.moveTo(cx - 44, cy - 6); g.lineTo(cx + 44, cy - 6); g.moveTo(cx - 18, cy + 36); g.lineTo(cx + 18, cy + 36); g.stroke();
    this._t(g, `${p3(hdg)}`, cx, 118, 26, C.y);
    this._t(g, `ARC ${rng}`, 20, H - 30, 24, C.c, 'left');
  }

  // ---------------- FMS ----------------
  _FMS(g, W, H, d) {
    const r = d.r || {}, own = d.own || { x: 0, z: 0 }, gs = Math.max(60, num(r.gs));
    this._t(g, 'FMS · F-PLN', 384, 34, 30, C.w, 'center', 700);
    g.strokeStyle = C.gray; g.lineWidth = 2; g.beginPath(); g.moveTo(20, 64); g.lineTo(748, 64); g.stroke();
    this._t(g, 'WPT', 30, 92, 22, C.gray, 'left'); this._t(g, 'BRG', 360, 92, 22, C.gray, 'right'); this._t(g, 'DIST', 520, 92, 22, C.gray, 'right'); this._t(g, 'ETA', 740, 92, 22, C.gray, 'right');
    const t0 = num(d.time, 12);
    (d.wpts || []).slice(0, 9).forEach((p, i) => {
      const dx = p.x - own.x, dz = p.z - own.z, dist = Math.hypot(dx, dz) / 1852, brg = wrap(Math.atan2(dx, -dz) / D2R);
      const eta = t0 + dist / gs + num(d.simTime) / 3600, hh = Math.floor(eta) % 24, mm = Math.floor((eta % 1) * 60);
      const y = 140 + i * 62, col = i === 0 ? C.m : C.g;
      this._t(g, p.name, 30, y, 30, col, 'left', 600);
      this._t(g, `${p3(brg)}°`, 360, y, 28, col, 'right'); this._t(g, `${dist.toFixed(1)}`, 520, y, 28, col, 'right');
      this._t(g, `${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}`, 740, y, 28, col, 'right');
    });
    const y0 = H - 250;
    g.strokeStyle = C.gray; g.beginPath(); g.moveTo(20, y0); g.lineTo(748, y0); g.stroke();
    this._t(g, 'PERF', 30, y0 + 30, 24, C.w, 'left', 700);
    this._t(g, `GW ${(num(d.gw) / 1000).toFixed(1)} T`, 30, y0 + 74, 28, C.c, 'left');
    this._t(g, `FOB ${(num(d.eng?.fuel) / 1000).toFixed(1)} T`, 30, y0 + 116, 28, C.c, 'left');
    this._t(g, `CRZ FL ${Math.round(num(r.altitude) / 100)}`, 740, y0 + 74, 28, C.c, 'right');
    this._t(g, `GS ${Math.round(gs)} KT`, 740, y0 + 116, 28, C.c, 'right');
    if (d.mission) this._t(g, d.mission, 384, y0 + 180, 26, C.g);
  }

  // ---------------- EWD ----------------
  _EWD(g, W, H, d) {
    const e = d.eng || {}, es = e.e || [];
    const xs = [96, 288, 480, 672];
    es.slice(0, 4).forEach((en, i) => {
      const x = xs[i], y = 170, R = 74, n1 = num(en.n2), lit = en.state === 'run' || en.state === 'light';
      g.strokeStyle = C.w; g.lineWidth = 4;
      g.beginPath(); g.arc(x, y, R, 140 * D2R, 400 * D2R); g.stroke();
      g.strokeStyle = C.r; g.lineWidth = 6; g.beginPath(); g.arc(x, y, R, 385 * D2R, 400 * D2R); g.stroke();
      const a = (140 + clamp(n1 / 105, 0, 1) * 260) * D2R;
      g.strokeStyle = lit ? C.g : C.a; g.lineWidth = 6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * (R - 6), y + Math.sin(a) * (R - 6)); g.stroke();
      g.fillStyle = '#000'; g.strokeStyle = C.gray; g.lineWidth = 2; g.fillRect(x - 6, y + 22, 76, 38); g.strokeRect(x - 6, y + 22, 76, 38);
      this._t(g, n1.toFixed(1), x + 66, y + 42, 30, lit ? C.g : C.a, 'right', 700);
      this._t(g, `${i + 1}`, x - 40, y + 44, 24, C.w);
      if (en.state === 'crank') this._t(g, 'START', x, y - 104, 22, C.g);
      else if (en.state === 'light') this._t(g, 'IGN', x, y - 104, 22, C.g);
      else if (en.state === 'off') this._t(g, 'OFF', x, y - 104, 22, C.a);
      // ITT / NP / FF rows
      const itt = lit ? 480 + (n1 - 70) * 7 : 20 + n1 * 4, np = lit ? 70 + (n1 - 70) * 0.9 : n1 * 0.4, ff = lit ? 200 + Math.max(0, n1 - 70) * 60 : 0;
      this._t(g, String(Math.round(itt)), x, 330, 30, C.g); this._t(g, String(Math.round(np)), x, 380, 30, C.g); this._t(g, String(Math.round(ff / 10) * 10), x, 430, 30, C.g);
    });
    this._t(g, 'N1 %', 384, 70, 22, C.w); this._t(g, 'ITT °C', 384, 304, 20, C.c); this._t(g, 'NP %', 384, 356, 20, C.c); this._t(g, 'FF KG/H', 384, 406, 20, C.c);
    // FOB + flaps
    this._t(g, 'FOB :', 40, 490, 28, C.w, 'left'); this._t(g, `${Math.round(num(e.fuel) / 10) * 10} KG`, 150, 490, 30, C.g, 'left', 700);
    const fl = num(d.flap);
    this._t(g, 'FLAP', 600, 476, 22, C.w);
    g.strokeStyle = C.w; g.lineWidth = 3; g.beginPath(); g.moveTo(520, 500); g.lineTo(690, 520); g.stroke();
    g.fillStyle = C.g; g.beginPath(); g.arc(520 + fl * 170, 500 + fl * 20, 9, 0, 7); g.fill();
    this._t(g, fl < 0.05 ? '0' : fl > 0.95 ? 'FULL' : String(Math.round(fl * 3)), 600, 548, 26, C.g);
    // warnings / memos
    g.strokeStyle = C.gray; g.lineWidth = 2; g.beginPath(); g.moveTo(20, 590); g.lineTo(748, 590); g.moveTo(400, 600); g.lineTo(400, H - 20); g.stroke();
    let y = 630;
    for (const w of d.warn || []) { const red = /PULL UP|FIRE|ENGINE|OVERSPEED/.test(w); this._t(g, w, 30, y, 28, red ? C.r : C.a, 'left', 700); y += 40; }
    const memo = [];
    if (d.parking) memo.push(['PARK BRK', C.g]);
    if (num(d.bayPos) > 0.02) memo.push([num(d.bayPos) > 0.97 ? 'RAMP OPEN' : 'RAMP IN TRANSIT', C.a]);
    if (d.gear > 0.99 && !d.onGround) memo.push(['LDG GEAR DN', C.g]);
    if (e.apu === 'on') memo.push(['APU AVAIL', C.g]); else if (e.apu === 'start') memo.push(['APU START', C.g]);
    if (d.sb > 0.05) memo.push(['SPEED BRK', C.g]);
    if (d.hose) memo.push(['REFUEL HOSES OUT', C.c]);
    if (!memo.length && !(d.warn || []).length) memo.push(['NORMAL', C.g]);
    memo.forEach(([t, c], i) => this._t(g, t, 420, 630 + i * 40, 28, c, 'left'));
  }

  // ---------------- SD ----------------
  _SD(g, W, H, d) {
    const page = SD_PAGES[this.sd];
    this._t(g, page, 384, 34, 32, C.w, 'center', 700);
    g.strokeStyle = C.w; g.lineWidth = 2; g.beginPath(); g.moveTo(300, 58); g.lineTo(468, 58); g.stroke();
    this['_sd' + page](g, W, H, d);
    // permanent data line
    const y = H - 60;
    g.strokeStyle = C.gray; g.beginPath(); g.moveTo(20, y - 30); g.lineTo(748, y - 30); g.stroke();
    const alt = num(d.r?.altitude), sat = Math.round(15 - alt * 0.00198), t = num(d.time, 12) + num(d.simTime) / 3600;
    this._t(g, `SAT ${sat >= 0 ? '+' : ''}${sat} °C`, 30, y, 24, C.g, 'left');
    this._t(g, `${String(Math.floor(t) % 24).padStart(2, '0')} H ${String(Math.floor((t % 1) * 60)).padStart(2, '0')}`, 384, y, 26, C.g);
    this._t(g, `GW ${Math.round(num(d.gw) / 100) * 100} KG`, 740, y, 24, C.g, 'right');
  }
  _box(g, x, y, w, h, on, label, col) {
    g.strokeStyle = on ? C.g : C.a; g.lineWidth = 3; g.strokeRect(x - w / 2, y - h / 2, w, h);
    this._t(g, label, x, y, 24, col || (on ? C.g : C.a));
  }
  _sdELEC(g, W, H, d) {
    const e = d.eng || {}, es = e.e || [];
    this._box(g, 150, 160, 130, 56, !!e.battery, 'BAT 1'); this._box(g, 618, 160, 130, 56, !!e.battery, 'BAT 2');
    this._t(g, e.battery ? '28 V' : '0 V', 150, 210, 24, e.battery ? C.g : C.a); this._t(g, e.battery ? '28 V' : '0 V', 618, 210, 24, e.battery ? C.g : C.a);
    es.slice(0, 4).forEach((en, i) => { const on = en.state === 'run' && en.n2 > 60; this._box(g, 96 + i * 192, 420, 150, 70, on, `GEN ${i + 1}`); this._t(g, on ? '115 V  400 HZ' : 'OFF', 96 + i * 192, 476, 20, on ? C.g : C.a); });
    this._box(g, 384, 300, 150, 64, e.apu === 'on', 'APU GEN');
    const ac = es.some((en) => en.state === 'run') || e.apu === 'on';
    this._box(g, 230, 620, 200, 64, ac, 'AC BUS 1'); this._box(g, 538, 620, 200, 64, ac, 'AC BUS 2');
    this._box(g, 230, 740, 200, 64, !!e.battery || ac, 'DC BUS 1'); this._box(g, 538, 740, 200, 64, !!e.battery || ac, 'DC BUS 2');
    g.strokeStyle = ac ? C.g : C.dim; g.lineWidth = 4;
    g.beginPath(); for (let i = 0; i < 4; i++) { g.moveTo(96 + i * 192, 455); g.lineTo(96 + i * 192, 540); } g.moveTo(96, 540); g.lineTo(672, 540); g.moveTo(230, 540); g.lineTo(230, 588); g.moveTo(538, 540); g.lineTo(538, 588); g.stroke();
  }
  _sdFUEL(g, W, H, d) {
    const f = num(d.eng?.fuel), share = [0.11, 0.17, 0.17, 0.11], center = 0.1, tot = 0.11 * 2 + 0.17 * 2 + center;
    const xs = [110, 270, 498, 658];
    // wing outline
    g.strokeStyle = C.w; g.lineWidth = 3;
    g.beginPath(); g.moveTo(30, 360); g.lineTo(330, 300); g.lineTo(438, 300); g.lineTo(738, 360); g.lineTo(738, 400); g.lineTo(438, 420); g.lineTo(330, 420); g.lineTo(30, 400); g.closePath(); g.stroke();
    share.forEach((sh, i) => this._t(g, String(Math.round((f * sh) / tot / 10) * 10), xs[i], 380, 30, C.g, 'center', 700));
    this._t(g, String(Math.round((f * center) / tot / 10) * 10), 384, 470, 30, C.g, 'center', 700);
    this._t(g, 'CTR', 384, 510, 22, C.w);
    (d.eng?.e || []).slice(0, 4).forEach((en, i) => { const on = en.state !== 'off'; g.strokeStyle = on ? C.g : C.a; g.lineWidth = 4; g.beginPath(); g.moveTo(xs[i], 290); g.lineTo(xs[i], 220); g.stroke(); this._t(g, `${i + 1}`, xs[i], 196, 26, C.w); });
    this._t(g, 'FOB', 300, 640, 30, C.w, 'right'); this._t(g, `${Math.round(f / 10) * 10} KG`, 320, 640, 34, C.g, 'left', 700);
    this._t(g, 'F.FLOW', 300, 700, 26, C.w, 'right'); this._t(g, `${Math.round(num(d.eng?.fuelFlow) * 3600 / 10) * 10} KG/H`, 320, 700, 30, C.g, 'left');
  }
  _sdWHEEL(g, W, H, d) {
    const gp = num(d.gear), down = gp > 0.99, tr = gp > 0.01 && gp < 0.99;
    const tri = (x, y) => {
      g.fillStyle = down ? C.g : tr ? C.r : '#000'; g.strokeStyle = down ? C.g : tr ? C.r : C.dim; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x, y + 30); g.lineTo(x - 34, y - 24); g.lineTo(x + 34, y - 24); g.closePath(); if (down || tr) g.fill(); g.stroke();
    };
    tri(384, 200); tri(200, 470); tri(568, 470);
    this._t(g, down ? 'DN LOCKED' : tr ? 'TRANSIT' : 'UP LOCKED', 384, 120, 26, down ? C.g : tr ? C.r : C.w);
    for (const [x0, side] of [[200, 'L'], [568, 'R']]) for (let k = 0; k < 6; k++) {
      const x = x0 - 75 + (k % 2) * 150, y = 560 + Math.floor(k / 2) * 70, t = 60 + num(d.brake) * 120 + (d.onGround ? 20 : 0);
      g.strokeStyle = C.w; g.lineWidth = 2; g.strokeRect(x - 40, y - 22, 80, 44); this._t(g, String(Math.round(t / 5) * 5), x, y, 24, C.g);
      void side;
    }
    this._t(g, d.parking ? 'PARK BRK ON' : 'AUTO BRK OFF', 384, 820, 26, d.parking ? C.a : C.c);
    this._t(g, 'N/W STEERING', 384, 300, 22, C.g);
  }
  _sdDOOR(g, W, H, d) {
    // fuselage top view with the crew door, para doors, ramp + cargo door
    g.strokeStyle = C.w; g.lineWidth = 3;
    g.beginPath(); g.moveTo(384, 110); g.quadraticCurveTo(470, 140, 470, 260); g.lineTo(470, 700); g.lineTo(420, 860); g.lineTo(348, 860); g.lineTo(298, 700); g.lineTo(298, 260); g.quadraticCurveTo(298, 140, 384, 110); g.stroke();
    const b = num(d.bayPos), dr = num(d.doorPos, b);
    const cl = (v) => (v < 0.02 ? C.g : C.a);
    g.fillStyle = cl(b); g.fillRect(328, 700, 112, 90 * (0.3 + 0.7 * (1 - b)) + 0);
    this._t(g, 'RAMP', 520, 745, 26, cl(b), 'left'); this._t(g, b < 0.02 ? 'CLOSED' : b > 0.97 ? 'OPEN' : 'MOVING', 520, 780, 24, cl(b), 'left');
    g.fillStyle = cl(dr); g.fillRect(348, 800, 72, 44);
    this._t(g, 'CARGO DOOR', 520, 830, 24, cl(dr), 'left');
    for (const [x, y, t] of [[298, 240, 'CREW'], [298, 600, 'PARA L'], [470, 600, 'PARA R'], [470, 240, 'EMER']]) { g.fillStyle = C.g; g.fillRect(x - 10, y - 24, 20, 48); this._t(g, t, x < 384 ? x - 22 : x + 22, y, 22, C.g, x < 384 ? 'right' : 'left'); }
  }

  // ---------------- ISIS ----------------
  _ISIS(g, W, H, d) {
    const r = d.r || {}, pitch = num(r.pitch), bank = num(r.bank);
    g.save(); g.translate(W / 2, H / 2); g.rotate(-bank * D2R); g.translate(0, pitch * 7);
    g.fillStyle = C.sky; g.fillRect(-900, -1200, 1800, 1200); g.fillStyle = C.gnd; g.fillRect(-900, 0, 1800, 1200);
    g.strokeStyle = C.w; g.lineWidth = 4; g.beginPath(); g.moveTo(-900, 0); g.lineTo(900, 0); g.stroke();
    for (const p of [-20, -10, 10, 20]) { g.beginPath(); g.moveTo(-70, -p * 7); g.lineTo(70, -p * 7); g.stroke(); }
    g.restore();
    g.strokeStyle = C.y; g.lineWidth = 8; g.beginPath(); g.moveTo(W / 2 - 160, H / 2); g.lineTo(W / 2 - 60, H / 2); g.moveTo(W / 2 + 60, H / 2); g.lineTo(W / 2 + 160, H / 2); g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, 200, H); g.fillRect(W - 200, 0, 200, H);
    this._t(g, String(Math.round(num(d.cas, num(r.ias)))), 100, H / 2, 64, C.w, 'center', 700);
    this._t(g, String(Math.round(num(r.altitude) / 10) * 10), W - 100, H / 2, 56, C.w, 'center', 700);
    this._t(g, 'ISIS', W / 2, 60, 40, C.w);
  }
}
