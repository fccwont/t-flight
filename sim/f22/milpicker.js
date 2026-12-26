// Step 2 of the jets page (f22.html): the same region list + airport plan as flight.html (sim/ui/aptpicker.js), plus the
// missions and the carrier. One start = one key, kept in the page settings as start / base / rwy / stand / cvn:
//   <ICAO>:rwy:<end>  <ICAO>:ramp:<n>  <ICAO>:app:<end>  <ICAO>:cargo  <ICAO>:air  |  m:<mission>  |  sea:<station>:<start>
import { AptPicker, esc } from '../ui/aptpicker.js';
import { standStarts } from '../world/stands.js';
import { BASES, CARRIER_SITES, RANGES } from './earthSites.js';
import { FIGHTERS } from './roster.js';

const $ = (id) => document.getElementById(id);
const FT = 3.28084;
const BIG = { b2: 1, a400: 1, c17: 1 }; // 42 to 52 m span: wide-body stands
const MINRWY = { f22: 1500, b2: 2400, f117: 2300, sr71: 2700, a400: 1300, c17: 1500, ...Object.fromEntries(Object.entries(FIGHTERS).map(([k, f]) => [k, f.minRwy])) }; // m of paved runway
const sea = (ac) => ac === 'f22' || !!FIGHTERS[ac]?.navy; // flies from the carrier
const MISSIONS = {
  fight: ['Hava savaşı', '20.000 ft, düşman uçakları önünde. Silah yenilemek için gemiye in.'],
  strike: ['Bombardıman', '12.000 ft, hedefe 30 km. Hedefleri uçaksavarlar korur.'],
  recon: ['Keşif, Mach 3', 'FL780. Üç hedefin fotoğrafını çek, üsse dön.'],
  airdrop: ['Havadan ikmal', '1.500 ft, bölgeye 14 km. Paletleri ikmal bölgesine at.'],
  aar: ['Havada yakıt al', 'Tankerin 650 m arkasında başlarsın.'],
  tanker: ['Tanker görevi', "15.000 ft. F-22'lere yakıt ver."],
};
const SEA = [['cat', 'Katapultta, motor çalışıyor'], ['deck', 'Güvertede park, motor kapalı'], ['final3', 'Gemiye iniş, 3 NM'], ['final8', 'Gemiye iniş, 8 NM'], ['air', 'Havada, 15.000 ft, gemiye 20 NM']];
const NAVAL = ['cat', 'deck', 'final3', 'final8'];

// country photo for the menu: sea and missing tiles in one colour, less saturated land
function calm(img) {
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const D = g.getImageData(0, 0, c.width, c.height), d = D.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], q = d[i + 1], b = d[i + 2];
    if (b > r * 1.25 + 6 && b >= q * 0.98 && r < 70) { d[i] = 38; d[i + 1] = 58; d[i + 2] = 72; continue; }
    const l = 0.3 * r + 0.59 * q + 0.11 * b; d[i] = l + (r - l) * 0.6; d[i + 1] = l + (q - l) * 0.6; d[i + 2] = l + (b - l) * 0.6;
  }
  g.putImageData(D, 0, 0); return c;
}

export class MilPicker extends AptPicker {
  // opts: { world, page (settings of the page), starts (start kinds per aircraft), carrier, range(), cargoTo(a), best(a), onChange() }
  constructor(opts) {
    super();
    Object.assign(this, opts);
    const self = this, s = this.page;
    this.settings = { get startKey() { return self.key(); }, set startKey(k) { self.apply(k); }, get state() { return s.state; } };
    this._cache = {};
    this._bindPicker();
    $('fc-condbtn').onclick = () => this._cond($('fc-condwin').classList.contains('hidden'));
    $('fc-diagram').addEventListener('pointerdown', () => this._cond(false));
    this.refresh();
  }

  key() {
    const s = this.page, st = s.start;
    if (st === 'runway') return `${s.base}:rwy:${s.rwy}`;
    if (st === 'stand') return `${s.base}:ramp:${s.stand}`;
    if (st === 'rwyfinal') return `${s.base}:app:${s.rwy}`;
    if (NAVAL.includes(st) || (st === 'air' && sea(s.aircraft))) return `sea:${this._site()}:${st}`;
    if (MISSIONS[st]) return `m:${st}`;
    return `${s.base}:${st}`; // cargo, air
  }
  apply(key) {
    const s = this.page, [a, b, c] = key.split(':');
    if (a === 'm') s.start = b;
    else if (a === 'sea') { s.start = c; if (this.world.isEarth) s.cvn = b; }
    else {
      if (s.base !== a) { s.base = a; s.rwy = this.best(this.world.airports.find((x) => x.id === a)); }
      s.start = { rwy: 'runway', ramp: 'stand', app: 'rwyfinal' }[b] || b;
      if (b === 'rwy' || b === 'app') s.rwy = c;
      if (b === 'ramp') s.stand = +c;
    }
  }
  _site() { return this.world.isEarth ? this.page.cvn : 'cvn'; }
  _sites() { return this.world.isEarth ? CARRIER_SITES : [{ id: 'cvn', name: 'Tenby açıkları' }]; }
  usable(a, r) { return r.surface !== 'grass' && r.length >= MINRWY[this.page.aircraft]; }

  // every start of the selected aircraft
  list() {
    const ac = this.page.aircraft, kinds = this.starts[ac], L = this._cache[ac];
    if (L) return L;
    const out = [], best = {};
    for (const a of this.world.airports) {
      const ok = a.runways.map((r, ri) => ri).filter((ri) => this.usable(a, a.runways[ri]));
      if (!ok.length) continue;
      const each = (f) => ok.forEach((ri) => a.runways[ri].ends.forEach((name, end) => f(name, ri, end)));
      each((name, ri, end) => out.push({ key: `${a.id}:rwy:${name}`, kind: 'runway', a, ri, end, title: `Pist ${name}` }));
      out.push(...standStarts(this.world, a, !!BIG[ac]));
      each((name) => out.push({ key: `${a.id}:app:${name}`, kind: 'final', a, title: `Pist ${name}, inişe hazır` }));
      if (kinds.includes('air') && !sea(ac)) out.push({ key: `${a.id}:air`, kind: 'cruise', a, title: FIGHTERS[ac] ? 'Havada, 15.000 ft, meydana 25 NM' : BIG[ac] && ac !== 'b2' ? 'Havada, 8.000 ft, meydana 20 NM' : 'Havada, FL250, meydana 25 NM' });
      const to = kinds.includes('cargo') && this.cargoTo(a);
      if (to) out.push({ key: `${a.id}:cargo`, kind: 'mission', a, title: `Kargo uçuşu: ${to.name}` });
    }
    for (const k of Object.keys(MISSIONS)) if (kinds.includes(k)) out.push({ key: `m:${k}`, kind: 'mission', g: `m:${k}`, title: MISSIONS[k][0], sub: k === 'fight' && !sea(ac) ? '20.000 ft, düşman uçakları önünde. Silah yenilemek için piste in.' : MISSIONS[k][1] });
    if (kinds.includes('cat')) for (const c of this._sites()) for (const [k, t] of SEA) out.push({ key: `sea:${c.id}:${k}`, kind: 'sea', g: `sea:${c.id}`, title: t, sub: `CVN-78, ${c.name}` });
    return (this._cache[ac] = out);
  }
  current() { const k = this.key(); return this.list().find((x) => x.key === k); }

  // after another aircraft was picked, or the page was opened: a valid start, its region open
  refresh() {
    const s = this.page, L = this.list();
    if (!this.current()) {
      const same = L.find((x) => x.a?.id === s.base && x.kind === 'runway');
      const def = s.fallback?.(s.aircraft);
      const st = L.find((x) => x.key === def) || (same && L.find((x) => x.key === `${s.base}:rwy:${this.best(same.a)}`)) || same || L.find((x) => x.kind === 'runway') || L[0];
      if (st) this.apply(st.key);
    }
    this._select();
    this._renderAirports();
    this._renderStarts();
    this.sync();
  }
  _select() {
    const st = this.current();
    this.selApt = this._idOf(st);
    this._open = st?.a ? this._region(st.a) : st?.kind === 'sea' ? 'Uçak gemisi' : 'Görevler';
  }
  _pickStart(key) {
    if (!key) return;
    const was = this.selApt;
    this.apply(key);
    this.selApt = this._idOf(this.current());
    if (was !== this.selApt) this._renderAirports();
    this._renderStarts();
    this.sync();
  }
  _firstKey(id) { // a click on an airport: its best runway end (cold start: a parking stand)
    const mine = this.list().filter((x) => x.a?.id === id);
    if (!mine.length) return null;
    if (this.page.state === 'cold') { const p = mine.find((x) => x.kind === 'ramp'); if (p) return p.key; }
    const k = `${id}:rwy:${this.best(mine[0].a)}`;
    return mine.some((x) => x.key === k) ? k : null;
  }
  _rank(a) { return a.military || BASES.some((b) => b.id === a.id) ? 0 : a.type === 'large_airport' ? 1 : 2; } // air bases first

  // below the regions: the carrier and the missions
  _extra(q) {
    if (q) return '';
    const L = this.list(), grp = (name, items) => {
      if (!items.length) return '';
      return `<button class="apt-reg" data-r="${name}">${name}<em>${items.length}</em></button>` + (this._open === name ? items.map(([id, t]) => `<div class="apt ${id === this.selApt ? 'on' : ''}" data-id="${esc(id)}"><span>${esc(t)}</span></div>`).join('') : '');
    };
    return grp('Uçak gemisi', L.some((x) => x.kind === 'sea') ? this._sites().map((c) => [`sea:${c.id}`, c.name]) : []) + grp('Görevler', L.filter((x) => x.g?.startsWith('m:')).map((x) => [x.g, x.title]));
  }

  // the info line of a start without an airport
  _about(cur) {
    if (cur?.kind === 'sea') return ['USS Gerald R. Ford, CVN-78', this._sites().find((c) => c.id === this._site())?.name || '', this._sites().length > 1 ? 'Gemiye tıkla: başka konum' : ''];
    const b = this.world.airports.find((x) => x.id === this.page.base);
    return [cur?.title || '', cur?.sub || '', b && !['fight'].includes(this.page.start) ? `Dönüş meydanı: ${b.name}` : ''];
  }

  // no airport chosen: the country (or the islands) with the ship, the targets and the airfield to return to
  _drawMap(g, W, H, c) {
    const w = this.world, geo = w.geo, cur = this.current(), pts = [];
    const place = (x, z, o) => pts.push({ x, z, ...o });
    if (geo) for (const s of cur?.kind === 'sea' ? CARRIER_SITES : this.page.start === 'fight' ? CARRIER_SITES.filter((q) => q.id === this.page.cvn) : []) { const [x, z] = geo.toXZ(s.lat, s.lon); place(x, z, { t: s.name, ship: true, key: `sea:${s.id}:${cur.kind === 'sea' ? this.page.start : 'cat'}`, on: s.id === this.page.cvn }); }
    else if (cur?.kind === 'sea' || this.page.start === 'fight') place(this.carrier.pos[0], this.carrier.pos[1], { t: 'CVN-78', ship: true, on: true });
    if (['strike', 'recon', 'airdrop'].includes(this.page.start)) {
      if (geo) for (const p of RANGES[this.range()] || []) place(...geo.toXZ(p[0], p[1]), { target: true });
      else for (const b of this.targets?.() || []) place(b.x, b.z, { target: true });
    }
    const base = w.airports.find((x) => x.id === this.page.base);
    if (base && cur?.kind !== 'sea' && this.page.start !== 'fight') place(base.x, base.z, { t: base.name });
    // photo of the whole country, else the island map
    let im, x0, z0, x1, z1;
    if (geo && w.overview) {
      const o = w.overview;
      if (!this._far) { this._far = new Image(); this._far.onload = () => { this._farC = calm(this._far); this._drawSoon(); }; this._far.src = 'scenery/earth/far.jpg'; }
      im = this._farC || null;
      [x0, z0] = geo.toXZ(o.la1, o.lo0); [x1, z1] = geo.toXZ(o.la0, o.lo1);
    } else { im = w.mapCanvas(); ({ minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = w.bounds); }
    let ax = Infinity, bx = -Infinity, az = Infinity, bz = -Infinity;
    for (const p of pts) { ax = Math.min(ax, p.x); bx = Math.max(bx, p.x); az = Math.min(az, p.z); bz = Math.max(bz, p.z); }
    const min = geo ? 700000 : (x1 - x0) * 0.8;
    const fit = Math.min(W / Math.max(min, (bx - ax) * 1.5 || 0), H / Math.max(min * 0.62, (bz - az) * 1.6 || 0)), sc = Math.max(fit, W / (x1 - x0), H / (z1 - z0));
    const cl = (v, a, b, half) => Math.max(a + half, Math.min(b - half, v)), mx = cl((ax + bx) / 2 || 0, x0, x1, W / 2 / sc), mz = cl((az + bz) / 2 || 0, z0, z1, H / 2 / sc);
    const P = (x, z) => [W / 2 + (x - mx) * sc, H / 2 + (z - mz) * sc];
    if (im) { g.imageSmoothingQuality = 'high'; const [a, b] = P(x0, z0); g.drawImage(im, a, b, (x1 - x0) * sc, (z1 - z0) * sc); g.fillStyle = 'rgba(18, 24, 28, 0.3)'; g.fillRect(0, 0, W, H); }
    g.font = '600 13px Bahnschrift, Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const p of pts) {
      const [x, y] = P(p.x, p.z), hov = p.key && p.key === this._hover;
      if (p.target) { g.strokeStyle = '#ff7a5c'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6, 0, 7); g.moveTo(x - 10, y); g.lineTo(x + 10, y); g.moveTo(x, y - 10); g.lineTo(x, y + 10); g.stroke(); continue; }
      g.fillStyle = p.on ? '#3f9fe6' : hov ? '#fff' : '#f0d27a'; g.strokeStyle = 'rgba(0, 0, 0, 0.6)'; g.lineWidth = 1;
      g.beginPath();
      if (p.ship) { g.moveTo(x - 15, y - 4); g.lineTo(x + 11, y - 4); g.lineTo(x + 17, y); g.lineTo(x + 11, y + 4); g.lineTo(x - 15, y + 4); g.closePath(); } else g.arc(x, y, 5, 0, 7);
      g.fill(); g.stroke();
      const tw = g.measureText(p.t).width + 12;
      g.fillStyle = p.on ? '#2f86cb' : 'rgba(15, 18, 20, 0.78)'; g.fillRect(x - tw / 2, y + 11, tw, 19); g.fillStyle = '#fff'; g.fillText(p.t, x, y + 21);
      if (p.key) c._hits.push({ key: p.key, a: [x, y] }, { key: p.key, a: [x, y + 20] });
    }
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  }

  _cond(on) { $('fc-condwin').classList.toggle('hidden', !on); $('fc-condbtn').classList.toggle('on', on); }
  sync() { this.onChange?.(); }
}
