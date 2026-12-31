// "Nereye?" — destination picker shared by the civil and the jets page: a searchable list (landmarks, cities, airports), a
// click on the map, and a banner under the heading tape that says in plain words where the place is (distance, course,
// turn left / right, time). On the ground it names the runway the aircraft stands on.
const NM = 1852, DEG = Math.PI / 180, pad = (h) => String(Math.round((h % 360 + 360) % 360) % 360).padStart(3, '0');
export const fold = (s) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ç/g, 'c').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/â/g, 'a');
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export class GoTo {
  // win: window element (.win with .body), banner: element, map: MapView, pos(): aircraft [x, z]
  constructor({ world, win, banner, map, pos, message }) {
    Object.assign(this, { world, win, banner, map, pos, message }); this.dest = null; this.items = [];
    const b = win.querySelector('.body');
    b.innerHTML = '<input type="text" class="gt-q" placeholder="Yer, şehir veya havalimanı ara…" spellcheck="false" /><div class="gt-list"></div><div class="gt-foot"><span>Haritada bir yere tıklayarak da seçebilirsin.</span><button class="btn gt-off">Hedefi kaldır</button></div>';
    this.q = b.querySelector('.gt-q'); this.list = b.querySelector('.gt-list');
    this.q.addEventListener('input', () => this.fill());
    this.q.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') this.list.querySelector('[data-i]')?.click(); if (e.key === 'Escape') { this.q.blur(); win.classList.add('hidden'); } });
    this.list.addEventListener('click', (e) => { const r = e.target.closest('[data-i]'); if (r) { this.set(this.items[+r.dataset.i]); win.classList.add('hidden'); this.q.blur(); } });
    b.querySelector('.gt-off').onclick = () => { this.set(null); win.classList.add('hidden'); };
    if (map) { map.dest = () => this.dest; map.onPick = (x, z, r) => this.pick(x, z, r); }
    this.ready = this.load();
  }

  async load() {
    const w = this.world, I = this.items;
    if (w.geo) try {
      const c = await (await fetch('scenery/earth/landmarks/catalog.json')).json();
      for (const l of c.landmarks || c) { const [x, z] = w.geo.toXZ(l.lat, l.lon); I.push({ name: l.name, kind: 'Yapı', x, z }); }
    } catch (e) { /* no landmark models installed */ }
    for (const t of w.towns || []) I.push({ name: t.name, kind: 'Şehir', x: t.x, z: t.z });
    for (const a of w.airports) I.push({ name: `${a.id} ${a.name}`, kind: 'Havalimanı', x: a.x, z: a.z, elev: a.elev });
  }

  open() { this.win.classList.remove('hidden'); this.q.value = ''; this.fill(); this.q.focus(); }
  toggle() { if (this.win.classList.contains('hidden')) this.open(); else { this.win.classList.add('hidden'); this.q.blur(); } }
  fill() {
    const f = fold(this.q.value.trim()), p = this.pos(), O = [];
    this.items.forEach((o, i) => { if (!f || fold(o.name).includes(f)) O.push({ o, i, d: Math.hypot(o.x - p[0], o.z - p[1]) }); });
    O.sort((a, b) => a.d - b.d); let h = '';
    for (const k of ['Yapı', 'Şehir', 'Havalimanı']) {
      const L = O.filter((e) => e.o.kind === k).slice(0, f ? 30 : 12); if (!L.length) continue;
      h += `<div class="gt-h">${{ Yapı: 'Ünlü yapılar', Şehir: 'Şehirler', Havalimanı: 'Havalimanları' }[k]}</div>` + L.map((e) => `<div class="gt-r${e.o === this.dest ? ' on' : ''}" data-i="${e.i}"><b>${esc(e.o.name)}</b><span>${Math.round(e.d / 1000)} km</span></div>`).join('');
    }
    this.list.innerHTML = h || '<div class="gt-h">Bulunamadı</div>';
  }

  set(o) { this.dest = o; if (o) this.message?.(`<b>Hedef: ${esc(o.name)}</b><small>Yön ve mesafe ekranın üstünde yazıyor</small>`, 4); }
  // map click: the nearest known place within r metres, else the clicked point itself
  pick(x, z, r) {
    let b = null, bd = r; for (const o of this.items) { const d = Math.hypot(o.x - x, o.z - z); if (d < bd) { bd = d; b = o; } }
    this.set(b || { name: 'Haritadaki nokta', kind: 'Nokta', x, z });
  }

  course(x, z) { const d = this.dest; return d ? { brg: (Math.atan2(d.x - x, -(d.z - z)) / DEG + 360) % 360, dist: Math.hypot(d.x - x, d.z - z) } : null; }

  // runway under the aircraft (lined up within 25°): { id, name } or null
  runway(x, z, hdg) {
    const a = this.world.nearestAirport(x, z)?.airport; if (!a) return null;
    for (const r of a._rw || a.runways) {
      const h = r.heading * DEG, dx = x - r.cx, dz = z - r.cz, al = dx * Math.sin(h) - dz * Math.cos(h), ac = dx * Math.cos(h) + dz * Math.sin(h);
      if (Math.abs(al) > r.length / 2 + 60 || Math.abs(ac) > (r.width || 45) / 2 + 5) continue;
      const e = Math.abs((hdg - r.heading + 540) % 360 - 180); if (e > 25 && e < 155) continue;
      const n = Math.round(((e < 90 ? r.heading : r.heading + 180) % 360) / 10) || 36; return { id: String(n).padStart(2, '0'), name: `${a.id} ${a.name}` };
    }
    return null;
  }

  // 10 Hz; r = instruments (heading, gs)
  update(r, x, z, onGround, visible = true) {
    let h = ''; const c = this.course(x, z), hdg = +r.heading || 0;
    if (onGround) { const w = this.runway(x, z, hdg); if (w) h += `<div class="gb-r">Pist <b>${w.id}</b> · ${esc(w.name)}</div>`; }
    if (c) {
      const t = (c.brg - hdg + 540) % 360 - 180, a = Math.abs(t), km = c.dist / 1000, gs = +r.gs || 0, min = gs > 40 ? c.dist / NM / gs * 60 : 0;
      const say = onGround && a >= 4 ? `Kalkınca ${Math.round(a)}° ${t > 0 ? 'sağa' : 'sola'} dön` : onGround ? 'Kalk, düz git' : km < 1.2 ? 'Vardın — aşağıya bak' : a < 4 ? 'Düz devam et' : a > 170 ? 'Arkanda — geri dön' : `${Math.round(a)}° ${t > 0 ? 'sağa' : 'sola'} dön`;
      h += `<div class="gb-d"><i style="transform:rotate(${t.toFixed(0)}deg)">↑</i><div><b>${esc(this.dest.name)}</b><span>${km < 20 ? km.toFixed(1).replace('.', ',') : Math.round(km)} km · yön ${pad(c.brg)}°${min ? ` · ${min < 1 ? '1 dk\'dan az' : Math.round(min) + ' dk'}` : ''}</span></div><em class="${a < 4 || km < 1.2 ? 'ok' : ''}">${say}</em></div>`;
    }
    if (h !== this._h) { this._h = h; this.banner.innerHTML = h; }
    this.banner.classList.toggle('hidden', !visible || !h);
  }
}
