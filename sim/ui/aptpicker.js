// Start picker shared by flight.html (menus.js) and f22.html (sim/f22/milpicker.js): regions with their airports on the
// left, the airport plan on the right (click a runway end or a parking stand), start list below.
// The page has the elements #fc-search, #fc-apts, #fc-diagram, .fc-zoom, #fc-startsel, #fc-locname, #fc-locsub, #fc-hint.
// The subclass gives: world, settings { startKey, state }, list() (starts: key, kind, a, title, sub, ri / end, pos,
// heading), sync(), _cond(on), selApt; optional _drawMap(g, W, H, canvas) + _about(start) (starts without an airport:
// they carry g = id of their list entry), _extra(query) (html below the regions), _firstKey(id), _rank(airport).
const $ = (id) => document.getElementById(id);
const FT = 3.28084, DEG = Math.PI / 180;
const START_GROUPS = [['Pistler', ['runway']], ['Park yerleri', ['ramp']], ['Yaklaşma', ['ils', 'final']], ['Havada', ['cruise']], ['Görev', ['mission']], ['Uçak gemisi', ['sea']]];
const REGIONS = [
  ['Marmara', 'İstanbul,Kocaeli,Bursa,Balıkesir,Çanakkale,Tekirdağ,Yalova,Edirne,Kırklareli,Sakarya,Bilecik'],
  ['Ege', 'İzmir,Aydın,Muğla,Denizli,Manisa,Uşak,Kütahya,Afyonkarahisar'],
  ['Akdeniz', 'Antalya,Adana,Mersin,Hatay,Isparta,Burdur,Kahramanmaraş,Osmaniye'],
  ['İç Anadolu', 'Ankara,Konya,Kayseri,Eskişehir,Sivas,Nevşehir,Aksaray,Niğde,Karaman,Kırşehir,Kırıkkale,Yozgat,Çankırı'],
  ['Karadeniz', 'Trabzon,Samsun,Ordu,Rize,Sinop,Kastamonu,Zonguldak,Amasya,Tokat,Çorum,Giresun,Artvin,Bolu,Düzce,Bartın,Karabük,Gümüşhane,Bayburt'],
  ['Doğu Anadolu', 'Erzurum,Van,Malatya,Elazığ,Erzincan,Kars,Ağrı,Iğdır,Muş,Bingöl,Hakkari,Bitlis,Tunceli,Ardahan'],
  ['Güneydoğu Anadolu', 'Gaziantep,Diyarbakır,Şanlıurfa,Mardin,Batman,Adıyaman,Siirt,Şırnak,Kilis'],
  ['Yunanistan', 'Attika,Batı Makedonya,Batı Yunanistan,Doğu Makedonya ve Trakya,Epir,Mora,Orta Makedonya,Orta Yunanistan,Teselya'],
  ['Yunan Adaları', 'Kuzey Ege,Güney Ege,İyon Adaları,Girit,LGKC,LGSK,LGSY'],
].map(([n, c]) => [n, new Set(c.split(','))]); // provinces; an airport's own code goes before its province
const regionOf = (a) => (REGIONS.find((r) => r[1].has(a.id)) || REGIONS.find((r) => r[1].has(a.city)))?.[0] || 'Diğer';
export const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

export class AptPicker {
  _bindPicker() {
    // airport plan: click a runway end or a parking stand; wheel = zoom at the pointer, drag = move
    {
      const c = $('fc-diagram');
      new ResizeObserver(() => this._drawSoon()).observe(c); // also the first draw when the page opens straight on step 2 (menu still hidden then)
      this._v = { k: 1, x: 0, y: 0 };
      const pos = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      let drag = null;
      c.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, vx: this._v.x, vy: this._v.y, moved: false }; c.setPointerCapture(e.pointerId); });
      c.addEventListener('pointermove', (e) => {
        if (drag) {
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (!drag.moved && Math.hypot(dx, dy) < 5) return;
          drag.moved = true; this._v.x = drag.vx + dx; this._v.y = drag.vy + dy; this._clampView(); c.style.cursor = 'grabbing'; this._drawSoon();
          return;
        }
        const h = this._hitDiagram(c, ...pos(e)), k = h?.key || null;
        c.style.cursor = h ? 'pointer' : 'grab';
        if (k !== this._hover) { this._hover = k; this._drawSoon(); }
      });
      const up = (e) => { const d = drag; drag = null; if (d && !d.moved && e.type === 'pointerup') { const h = this._hitDiagram(c, ...pos(e)); if (h) this._pickStart(h.key); } };
      c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
      c.addEventListener('pointerleave', () => { if (this._hover) { this._hover = null; this._drawSoon(); } });
      c.addEventListener('wheel', (e) => { e.preventDefault(); this._zoomAt(Math.exp(-e.deltaY * 0.0015), ...pos(e)); }, { passive: false });
      document.querySelector('.fc-zoom').addEventListener('click', (e) => {
        const z = e.target.closest('button')?.dataset.z;
        if (z === '0') { this._v = { k: 1, x: 0, y: 0 }; this._drawSoon(); } else if (z) this._zoomAt(z > 0 ? 1.6 : 1 / 1.6, c.clientWidth / 2, c.clientHeight / 2);
      });
    }
    addEventListener('resize', () => this._drawSoon());
    $('fc-search').addEventListener('input', () => this._renderAirports());
    $('fc-startsel').addEventListener('change', () => this._pickStart($('fc-startsel').value));
    $('fc-apts').addEventListener('click', (e) => {
      const h = e.target.closest('.apt-reg[data-r]');
      if (h) { const r = h.dataset.r; this._open = this._open === r ? null : r; this._renderAirports(); return; }
      const el = e.target.closest('.apt');
      if (!el) return;
      this.selApt = el.dataset.id;
      this._v = { k: 1, x: 0, y: 0 };
      const L = this.list();
      const first = L.find((x) => this._idOf(x) === this.selApt && x.kind === (this.settings.state === 'cold' ? 'ramp' : 'runway')) ||
        L.find((x) => this._idOf(x) === this.selApt);
      const key = this._firstKey?.(this.selApt) || first?.key;
      if (key) this.settings.startKey = key;
      this._renderAirports();
      this._renderStarts();
      this.sync();
    });
  }

  _pickStart(key) {
    if (!key) return;
    this.settings.startKey = key;
    this._renderStarts();
    this.sync();
  }

  _idOf(st) { return st?.a?.id ?? st?.g ?? '—'; }
  _rank(a) { return a.type === 'large_airport' ? 0 : 1; }
  _region(a) { return this.world.isEarth ? regionOf(a) : 'Tenby Takımadaları'; }

  // regions (one open at a time) with their airports; only airports the selected aircraft can start from
  _renderAirports() {
    this._renderWorld?.();
    const q = $('fc-search').value.trim().toLocaleLowerCase('tr'), L = this.list(), ids = new Set(L.map((x) => this._idOf(x)));
    const groups = new Map((this.world.isEarth ? REGIONS.map((r) => r[0]) : []).map((r) => [r, []]));
    const add = (r, it) => { if (!groups.has(r)) groups.set(r, []); groups.get(r).push(it); };
    for (const a of this.world.airports) if (ids.has(a.id) && (!q || [a.id, a.name, a.city, a.town].some((t) => String(t || '').toLocaleLowerCase('tr').includes(q)))) add(this._region(a), a);
    let html = '';
    for (const [r, as] of groups) {
      if (!as.length) continue;
      const open = q || this._open === r;
      html += `<button class="apt-reg" data-r="${esc(r)}">${esc(r)}<em>${as.length}</em></button>`;
      if (open) html += as.sort((p, n) => this._rank(p) - this._rank(n) || p.name.localeCompare(n.name, 'tr')).map((a) => `<div class="apt ${a.id === this.selApt ? 'on' : ''}" data-id="${a.id}"><span>${esc(a.name)}</span><b>${a.id}</b></div>`).join('');
    }
    if (!q && ids.has('—')) html += `<div class="apt apt-reg ${this.selApt === '—' ? 'on' : ''}" data-id="—" style="display:flex">Havada başla</div>`;
    html += this._extra?.(q) || '';
    $('fc-apts').innerHTML = html || '<div class="apt-none">Sonuç yok</div>';
  }

  _renderStarts() {
    const s = this.settings, mine = this.list().filter((x) => this._idOf(x) === this.selApt), a = this.world.airports.find((x) => x.id === this.selApt);
    $('fc-startsel').innerHTML = START_GROUPS.map(([t, ks]) => { const g = mine.filter((x) => ks.includes(x.kind)); return g.length ? `<optgroup label="${t}">${g.map((x) => `<option value="${esc(x.key)}">${esc(x.title)}</option>`).join('')}</optgroup>` : ''; }).join('');
    $('fc-startsel').value = s.startKey;
    const cur = mine.find((x) => x.key === s.startKey);
    const [name, sub, hint] = a ? [] : this._about?.(cur) || ['Havada başla', cur?.sub ?? '', 'Uçuş havada başlar'];
    $('fc-locname').textContent = a ? a.name : name;
    $('fc-locsub').textContent = a ? `${a.id}${a.city ? ' · ' + a.city : ''} · ${Math.round(a.elev * FT)} ft` : sub;
    $('fc-st-loc').textContent = cur ? `${a ? a.id + ' · ' : ''}${cur.title}` : '';
    $('fc-hint').textContent = a ? 'Piste veya park yerine tıkla' : hint;
    $('fc-hint').classList.toggle('hidden', !$('fc-hint').textContent);
    document.querySelector('.fc-zoom').classList.toggle('hidden', !a);
    this._mine = mine;
    this._drawDiagrams();
  }

  _drawDiagrams() {
    const c = $('fc-diagram');
    if (c.clientWidth > 0) this._drawDiagram(this._mine || [], c);
  }
  _drawSoon() { this._raf ||= requestAnimationFrame(() => { this._raf = 0; this._drawDiagrams(); }); }
  _clampView() {
    const c = $('fc-diagram'), v = this._v, mx = c.clientWidth * (v.k * 0.55 - 0.1), my = c.clientHeight * (v.k * 0.55 - 0.1);
    v.x = Math.max(-mx, Math.min(mx, v.x)); v.y = Math.max(-my, Math.min(my, v.y));
  }
  _zoomAt(f, x, y) {
    const c = $('fc-diagram'), v = this._v, k = Math.max(1, Math.min(14, v.k * f)), q = k / v.k, cx = x - c.clientWidth / 2, cy = y - c.clientHeight / 2;
    v.x = cx - (cx - v.x) * q; v.y = cy - (cy - v.y) * q; v.k = k;
    if (k === 1) v.x = v.y = 0;
    this._clampView(); this._drawSoon();
  }
  // Sentinel-2 photo behind the plan (scenery/earth/<tile>/photo, 16x16 sub-tiles of 512 px incl. a 1 px border)
  _photo(name, r, c) {
    const k = `${name}/${r}_${c}`, M = (this._ph ||= new Map());
    let im = M.get(k);
    if (!im) {
      if (M.size > 220) M.delete(M.keys().next().value);
      im = new Image(); im.onload = () => { im.ok = true; this._drawSoon(); };
      const t = this.world.tileSet?.tiles.get(name), m = t?.meta?.photo;
      if (m) im.src = `${t.base}${m.dir}d_${r}_${c}.jpg`;
      M.set(k, im);
    }
    return im.ok ? im : null;
  }

  // start under the pointer: the clicked half of a runway = its nearer end, or a parking stand
  _hitDiagram(c, x, y) {
    let best = null, bd = 1e9;
    for (const h of c._hits || []) {
      let d;
      if (h.b) { // runway half: segment a (threshold) .. b (middle)
        const vx = h.b[0] - h.a[0], vy = h.b[1] - h.a[1], t = Math.max(-0.12, Math.min(1, ((x - h.a[0]) * vx + (y - h.a[1]) * vy) / (vx * vx + vy * vy || 1)));
        d = Math.hypot(x - h.a[0] - vx * t, y - h.a[1] - vy * t) - h.w;
        if (d > 9) continue;
      } else { d = Math.hypot(x - h.a[0], y - h.a[1]) - 4; if (d > 7) continue; }
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  // Top-down airport diagram: runways, taxiways, aprons, start positions.
  _drawDiagram(mine, c) {
    const v = this._v, dpr = Math.min(2, window.devicePixelRatio || 1);
    c._hits = [];
    // draw at the displayed size (crisp lines, fixed-size labels at any window size)
    const W = c.clientWidth, H = c.clientHeight, pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#1a2226';
    g.fillRect(0, 0, W, H);
    const a = this.world.airports.find((x) => x.id === this.selApt);
    if (!a && this._drawMap) { this._drawMap(g, W, H, c); return; }
    if (!a) {
      if (this.world.mapCanvas) { const m = this.world.mapCanvas(), k = Math.max(W / m.width, H / m.height); g.drawImage(m, (W - m.width * k) / 2, (H - m.height * k) / 2, m.width * k, m.height * k); }
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.fillRect(0, H - 30, W, 30);
      g.fillStyle = '#fff';
      g.font = '13px Segoe UI';
      g.fillText('Havada başlangıç', 12, H - 10);
      return;
    }
    const paved = a._paved || a.runways.map((r) => ({ kind: 'runway', cx: r.cx, cz: r.cz, heading: r.heading, length: r.length, width: r.width, surface: r.surface }));
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of paved) {
      const R = Math.hypot(p.length, p.width) / 2;
      minX = Math.min(minX, p.cx - R); maxX = Math.max(maxX, p.cx + R);
      minZ = Math.min(minZ, p.cz - R); maxZ = Math.max(maxZ, p.cz + R);
    }
    // earth airports: the Gateway pavement / stands reach beyond the runway rectangles
    if (this.world.geo && a._xp) for (const pv of a._xp.pavements) for (const r of pv.rings) for (let i = 0; i + 1 < r.length; i += 8) { const [x, z] = this.world.geo.toXZ(r[i], r[i + 1]); minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    const sc = Math.min((W - 90) / (maxX - minX), (H - 116) / (maxZ - minZ)) * v.k;
    const mx0 = (minX + maxX) / 2, mz0 = (minZ + maxZ) / 2 + (14 / sc) * v.k, P = (x, z) => [W / 2 + v.x + (x - mx0) * sc, H / 2 + v.y + (z - mz0) * sc];
    if (this.world.geo && this.world.tileSet) {
      const G = this.world.geo, [la1, lo0] = G.toLatLon(mx0 - (W / 2 + v.x) / sc, mz0 - (H / 2 + v.y) / sc), [la0, lo1] = G.toLatLon(mx0 + (W / 2 - v.x) / sc, mz0 + (H / 2 - v.y) / sc);
      g.imageSmoothingQuality = 'high';
      for (let i = Math.floor((90 - la1) * 16); i <= Math.floor((90 - la0) * 16); i++) for (let j = Math.floor(lo0 * 16); j <= Math.floor(lo1 * 16); j++) {
        const lat = 89 - Math.floor(i / 16), lon = Math.floor(j / 16), im = this._photo(`N${String(lat).padStart(2, '0')}E${String(lon).padStart(3, '0')}`, i % 16, j - lon * 16);
        if (!im) continue;
        const [x0, y0] = P(...G.toXZ(90 - i / 16, j / 16)), [x1, y1] = P(...G.toXZ(90 - (i + 1) / 16, (j + 1) / 16));
        g.drawImage(im, 1, 1, 510, 510, x0, y0, x1 - x0 + 0.6, y1 - y0 + 0.6);
      }
      g.fillStyle = 'rgba(18, 24, 28, 0.38)'; g.fillRect(0, 0, W, H);
    }
    const rect = (p, fill) => {
      const h = p.heading * DEG, dx = Math.sin(h), dz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
      const L = p.length / 2, Wd = p.width / 2;
      g.fillStyle = fill;
      g.beginPath();
      [[-L, -Wd], [L, -Wd], [L, Wd], [-L, Wd]].forEach(([u, v], i) => {
        const [x, y] = P(p.cx + dx * u + rx * v, p.cz + dz * u + rz * v);
        g[i ? 'lineTo' : 'moveTo'](x, y);
      });
      g.fill();
    };
    if (!this.world.geo) for (const p of paved) if (p.kind === 'runway') rect({ ...p, length: p.length + 120, width: p.width + 120 }, '#26312c');
    // earth airports: the real taxiways / aprons (X-Plane Gateway pavement polygons, else OSM)
    const geo = this.world.geo;
    if (geo && a._xp) {
      g.fillStyle = '#737a80';
      for (const pv of a._xp.pavements) {
        if (pv.s === 3) continue;
        g.beginPath();
        for (const r of pv.rings) { for (let i = 0; i + 1 < r.length; i += 2) { const [px, py] = P(...geo.toXZ(r[i], r[i + 1])); g[i ? 'lineTo' : 'moveTo'](px, py); } g.closePath(); }
        g.fill('evenodd');
      }
    } else if (a._osm) {
      g.fillStyle = '#838a90';
      for (const ap of a._osm.aprons) { g.beginPath(); ap.pts.forEach(([x, z], i) => { const [px, py] = P(x, z); g[i ? 'lineTo' : 'moveTo'](px, py); }); g.fill(); }
      g.strokeStyle = '#737a80'; g.lineCap = 'round';
      for (const t of a._osm.taxi) { g.lineWidth = Math.max(1, t.w * sc); g.beginPath(); t.pts.forEach(([x, z], i) => { const [px, py] = P(x, z); g[i ? 'lineTo' : 'moveTo'](px, py); }); g.stroke(); }
    }
    for (const p of paved) if (p.kind === 'apron') rect(p, '#838a90');
    for (const p of paved) if (p.kind === 'taxiway') rect(p, '#737a80');
    for (const p of paved) if (p.kind === 'runway') rect({ ...p, width: Math.max(p.width, 4 / sc) }, p.surface === 'grass' ? '#7fa862' : '#15191c');
    // usable runway halves: click targets; the chosen / hovered end is drawn in colour with its take-off direction
    for (const st of mine) {
      if (st.kind !== 'runway') continue;
      const r = st.a.runways[st.ri], hd = r.heading * DEG, sg = st.end === 0 ? -1 : 1, dx = Math.sin(hd) * sg, dz = -Math.cos(hd) * sg, L = r.length / 2;
      const ea = P(r.cx + dx * L, r.cz + dz * L), eb = P(r.cx, r.cz), w = Math.max(3, r.width * sc);
      c._hits.push({ key: st.key, a: ea, b: eb, w: w / 2 });
      const sel = st.key === this.settings.startKey, hov = st.key === this._hover;
      if (!sel && !hov) continue;
      g.strokeStyle = g.fillStyle = sel ? '#3f9fe6' : 'rgba(190, 220, 240, 0.8)';
      g.lineWidth = w + 2; g.lineCap = 'butt';
      // arrow along the take-off direction
      const ux = eb[0] - ea[0], uy = eb[1] - ea[1], ul = Math.hypot(ux, uy) || 1, nx = ux / ul, ny = uy / ul, aw = Math.max(9, w * 0.9);
      g.beginPath(); g.moveTo(...ea); g.lineTo(eb[0] - nx * aw, eb[1] - ny * aw); g.stroke();
      g.beginPath(); g.moveTo(eb[0] + nx * aw, eb[1] + ny * aw); g.lineTo(eb[0] - nx * aw - ny * aw, eb[1] - ny * aw + nx * aw); g.lineTo(eb[0] - nx * aw + ny * aw, eb[1] - ny * aw - nx * aw); g.closePath(); g.fill();
    }
    // parking stands: dots when far out, aircraft symbols when zoomed in
    const label = [];
    for (const st of mine) {
      const sel = st.key === this.settings.startKey, hov = st.key === this._hover;
      if (!st.pos || st.kind !== 'ramp') continue;
      const [x, y] = P(st.pos[0], st.pos[2]);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      if (st.kind === 'ramp') c._hits.push({ key: st.key, a: [x, y] });
      if (sel || hov) { label.push([st.title, x, y - 16, sel]); }
      g.save(); g.translate(x, y); g.rotate(st.heading * DEG);
      g.fillStyle = sel ? '#3f9fe6' : hov ? '#fff' : '#f0d27a';
      g.strokeStyle = sel ? '#fff' : 'rgba(0, 0, 0, 0.55)'; g.lineWidth = sel ? 1.5 : 1;
      const k = sel || hov ? 1.35 : Math.max(0.5, Math.min(1.1, sc * 5));
      g.beginPath(); g.moveTo(0, -8 * k); g.lineTo(6 * k, 5 * k); g.lineTo(0, 2 * k); g.lineTo(-6 * k, 5 * k); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
    // runway designators: small plates just outside the runway ends
    g.font = '600 13px Bahnschrift, Segoe UI';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const plate = (t, x, y, bg, fg) => { const w = g.measureText(t).width + 10; g.fillStyle = bg; g.fillRect(x - w / 2, y - 9, w, 18); g.fillStyle = fg; g.fillText(t, x, y + 0.5); };
    for (const r of a.runways) {
      const h = r.heading * DEG, dx = Math.sin(h), dz = -Math.cos(h);
      r.ends.forEach((n, e) => {
        const sgn = e === 0 ? -1 : 1, L = r.length / 2 + 20 / sc;
        // close parallel runways: L / R designators step sideways (left / right as seen on approach)
        const sd = (/L$/.test(n) ? -1 : /R$/.test(n) ? 1 : 0) * -sgn * (sc * 200 < 40 ? 15 : 0) / sc;
        const [x, y] = P(r.cx + dx * sgn * L - dz * sd, r.cz + dz * sgn * L + dx * sd);
        const st = mine.find((q) => q.kind === 'runway' && q.ri === a.runways.indexOf(r) && q.end === e), sel = st && st.key === this.settings.startKey, hov = st && st.key === this._hover;
        plate(n, x, y, sel ? '#2f86cb' : hov ? '#fff' : 'rgba(15, 18, 20, 0.78)', !st ? 'rgba(255,255,255,0.45)' : hov && !sel ? '#111' : '#fff');
        if (st) c._hits.push({ key: st.key, a: [x, y] });
      });
    }
    for (const [t, x, y, sel] of label) plate(t, Math.max(60, Math.min(W - 60, x)), Math.max(12, y), sel ? '#2f86cb' : '#fff', sel ? '#fff' : '#111');
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  }
}
