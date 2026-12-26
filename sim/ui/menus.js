// Home screen, flight configuration (airport list + diagram + start positions + weather/time), settings window,
// draggable windows. Pure DOM; talks to main.js through callbacks.
import { icon } from './icons.js';
import { AcViewer } from './acviewer.js';
import { AptPicker } from './aptpicker.js';
import { playerLiveries } from '../aircraft/liveries.js';
const $ = (id) => document.getElementById(id);
const FT = 3.28084, DEG = Math.PI / 180;

export function fmtTime(h) {
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
  return `${String((hh + (mm === 60 ? 1 : 0)) % 24).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`;
}
const timeIcon = (t) => icon(t < 5.5 || t > 20.5 ? 'moon' : t < 7.5 || t > 18 ? 'sunrise' : 'sun');
const CLOUD_NAMES = { clear: 'Açık', few: 'Az bulutlu', scattered: 'Parçalı bulutlu', broken: 'Çok bulutlu', overcast: 'Kapalı / yağmurlu' };
const TURB = ['yok', 'hafif', 'hafif', 'orta', 'orta', 'orta', 'kuvvetli', 'kuvvetli', 'şiddetli', 'şiddetli', 'aşırı'];
const AC_NAMES = { c172: 'Cessna 172SP', sr22: 'Cirrus SR22', pa18: 'Piper Super Cub', g115: 'Grob G 115E Tutor', cap10: 'CAP 10C', ea300: 'Extra 300L', c402: 'Cessna 402C', b58: 'Beechcraft Baron 58', b350: 'Beechcraft King Air 350', sf50: 'Cirrus Vision Jet', g120tp: 'Grob G 120TP', lj35: 'Learjet 35A', b737: 'Boeing 737-800', an225: 'Antonov An-225 Mriya', concorde: 'Concorde', b779: 'Boeing 777-9', b77f: 'Boeing 777F', b744: 'Boeing 747-400', a380: 'Airbus A380-800', a320: 'Airbus A320-200' };
const AC_SPECS = { c172: 'Lycoming IO-360 · 180 hp · 124 kt', sr22: 'Continental IO-550-N · 310 hp · 183 kt · CAPS', pa18: 'Lycoming O-320 · 150 hp · 100 kt · kuyruk tekerlekli', g115: 'Lycoming AEIO-360 · 180 hp · 124 kt · +6 / −3 g', cap10: 'Lycoming AEIO-360 · 180 hp · 146 kt · +6 / −4,5 g', ea300: 'Lycoming AEIO-540 · 300 hp · 185 kt · ±10 g', c402: '2× Continental TSIO-520-VB · 325 hp · 195 kt', b58: '2× Continental IO-550-C · 300 hp · 200 kt', b350: '2× PT6A-60A · 1.050 shp · 312 kt · FL350', sf50: 'Williams FJ33-5A · 8,2 kN · 300 kt · FL310', g120tp: 'Rolls-Royce M250-B17F · 450 shp · +6 / −4 g · 226 kt', lj35: '2× Garrett TFE731 · 450 kt · FL410', b737: '2× CFM56-7B · 189 yolcu · M0.79', an225: '6× D-18T · MTOW 640 t · M0.75', concorde: '4× Olympus 593 · Mach 2,02 · FL600', b779: '2× GE9X · MTOW 351,5 t · M0.85', b77f: '2× GE90-110B1 · MTOW 347,8 t · 102 t kargo · M0.84', b744: '4× CF6-80C2 · MTOW 396,9 t · M0.85', a380: '4× Trent 970 · MTOW 575 t · M0.85', a320: '2× CFM56-5B · MTOW 78 t · M0.78' };
// motor, azami kalkış ağırlığı, seyir, en kısa pist (starts list of main.js)
const SPEC = {
  c172: ['Lycoming IO-360, 180 hp', '1.157 kg', '124 kt', 'Her pist'], sr22: ['IO-550-N, 310 hp', '1.542 kg', '183 kt, 8.000 ft', '500 m asfalt'], pa18: ['Lycoming O-320, 150 hp', '794 kg', '100 kt', '250 m, çim olur'], g115: ['Lycoming AEIO-360, 180 hp', '990 kg', '124 kt', '450 m'], cap10: ['Lycoming AEIO-360, 180 hp', '830 kg', '146 kt', '450 m, çim olur'], ea300: ['Lycoming AEIO-540, 300 hp', '950 kg', '185 kt', '500 m, çim olur'], c402: ['2× TSIO-520-VB, 325 hp', '3.107 kg', '195 kt', '700 m asfalt'], b58: ['2× IO-550-C, 300 hp', '2.495 kg', '200 kt', '600 m asfalt'], b350: ['2× PT6A-60A, 1.050 shp', '6.804 kg', '312 kt, FL240', '900 m asfalt'], sf50: ['Williams FJ33-5A, 8,2 kN', '2.722 kg', '300 kt, FL310', '1000 m asfalt'], g120tp: ['M250-B17F, 450 shp', '1.440 kg (akrobasi)', '226 kt, FL100', '600 m asfalt'], lj35: ['2× Garrett TFE731', '8,3 t', '450 kt, FL410', '1500 m asfalt'],
  b737: ['2× CFM56-7B', '79 t', 'Mach 0,79', '1800 m asfalt'], a320: ['2× CFM56-5B', '78 t', 'Mach 0,78', '1800 m asfalt'],
  an225: ['6× D-18T', '640 t', 'Mach 0,75', '2400 m asfalt'], concorde: ['4× Olympus 593', '185 t', 'Mach 2,02, FL600', '2400 m asfalt'],
  b779: ['2× GE9X', '351,5 t', 'Mach 0,85', '2400 m asfalt'], b77f: ['2× GE90-110B1', '347,8 t', 'Mach 0,84', '2400 m asfalt'],
  b744: ['4× CF6-80C2', '396,9 t', 'Mach 0,85', '2400 m asfalt'], a380: ['4× Trent 970', '575 t', 'Mach 0,85', '2400 m asfalt'],
};
const CLOUDS = ['clear', 'few', 'scattered', 'broken', 'overcast'];
const PAGE = 10; // aircraft per page (2 rows of 5)
const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

// Make every .win draggable by its title bar.
export function makeDraggable() {
  for (const w of document.querySelectorAll('.win')) {
    const t = w.querySelector('.title');
    if (!t) continue;
    t.addEventListener('mousedown', (e) => {
      if (e.target.classList.contains('x')) return;
      const r = w.getBoundingClientRect();
      w.style.transform = 'none';
      w.style.left = r.left + 'px';
      w.style.top = r.top + 'px';
      w.style.right = 'auto';
      const ox = e.clientX - r.left, oy = e.clientY - r.top;
      const move = (ev) => {
        w.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - ox)) + 'px';
        w.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - oy)) + 'px';
      };
      const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
      addEventListener('mousemove', move);
      addEventListener('mouseup', up);
      e.preventDefault();
    });
  }
}

export class Menus extends AptPicker {
  // opts: { world, settings, starts, onFly(), onResume(), onEnv(), onSave(), prefs, onPrefs(),
  //         aircraft (loaded: 'c172' | 'lj35'), startsFor(kind) (start list per aircraft), acError (fallback notice) }
  // The flight configuration's aircraft choice is `acSel`; main reloads the page when it differs from `aircraft`.
  constructor(opts) {
    super();
    Object.assign(this, opts);
    this.aircraft = this.aircraft || 'c172';
    this.acSel = this.aircraft;
    this.loadedQuality = this.settings.quality;
    this.selApt = null;
    this._buildFlightConfig();
    this._buildSettings();
    $('home').addEventListener('click', (e) => {
      const b = e.target.closest('[data-home]');
      if (b) this.onHome(b.dataset.home);
    });
  }

  get blocking() {
    return !$('home').classList.contains('hidden') || !$('flightcfg').classList.contains('hidden');
  }

  // start positions for the aircraft selected in the flight configuration
  list() {
    return this.startsFor ? this.startsFor(this.acSel) : this.starts;
  }
  get needsReload() {
    return this.acSel !== this.aircraft || this.settings.quality !== this.loadedQuality;
  }

  // ---------- Home ----------
  showHome(canResume, info) {
    $('home').classList.remove('hidden');
    $('home-resume').classList.toggle('hidden', !canResume);
    const s = this.settings;
    const st = this.starts.find((x) => x.key === s.startKey) || this.starts[0];
    const ac = this.aircraft;
    const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    $('home-card').innerHTML =
      `<div class="hc-img ${ac}"></div><div class="hc-body">` +
      `<div class="hc-kicker">${canResume ? 'Mevcut uçuş' : 'Son ayarlar'}</div>` +
      `<div class="hc-name">${AC_NAMES[ac]}</div><div class="hc-spec">${AC_SPECS[ac] || ''}</div>` +
      `<dl class="hc-list">` +
      row('Konum', `${esc(st.title)}<small>${esc(st.sub)}</small>`) +
      row('Saat', fmtTime(s.time)) +
      row('Hava', CLOUD_NAMES[s.clouds]) +
      row('Rüzgâr', `${String(s.windDir).padStart(3, '0')}° / ${s.windKt} kt`) +
      row('Motorlar', s.state === 'cold' ? 'Cold &amp; Dark' : 'Çalışıyor') +
      `</dl>${info ? `<div class="hc-info">${info}</div>` : ''}` +
      (this.acError ? `<div class="ac-err">${esc(this.acError)}</div>` : '') +
      `<button class="btn primary hc-go" data-home="${canResume ? 'resume' : 'newflight'}">${canResume ? 'Uçuşa devam et' : 'Uçuşu ayarla'}</button></div>`;
  }
  hideHome() {
    $('home').classList.add('hidden');
  }

  // ---------- Flight configuration ----------
  _buildFlightConfig() {
    const s = this.settings;
    const segs = { 'fc-state': 'state', 'fc-quality': 'quality', 'fc-clouds': 'clouds' };
    for (const [id, key] of Object.entries(segs)) {
      $(id).addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        s[key] = b.dataset.v;
        this.sync();
        if (key === 'clouds') this.onEnv();
      });
    }
    this.sliders = { 'fc-time': 'time', 'fc-base': 'cloudBase', 'fc-vis': 'visibility', 'fc-wdir': 'windDir', 'fc-wkt': 'windKt', 'fc-turb': 'turbulence' };
    for (const [id, key] of Object.entries(this.sliders)) {
      $(id).addEventListener('input', () => { s[key] = +$(id).value; this.sync(); this.onEnv(); });
    }
    // steps
    $('flightcfg').addEventListener('click', (e) => { const b = e.target.closest('.fc-steps [data-step]'); if (b) this.step(b.dataset.step); });
    $('fc-next').onclick = () => this.step('loc');
    $('fc-prev').onclick = () => this.step('ac');
    $('fc-set').onclick = () => this.onHome('settings');
    $('fc-help').onclick = () => this.onHome('help');
    this.cards = [...document.querySelectorAll('#fc-aircraft .acard')];
    this._pg = 0;
    $('fc-pgl').onclick = () => this._page(this._pg - 1);
    $('fc-pgr').onclick = () => this._page(this._pg + 1);
    $('fc-livs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      (s.liveries ||= {})[this.acSel] = b.dataset.v;
      this.onSave?.();
      this._renderSkins();
    });
    $('fc-condbtn').onclick = () => this._cond($('fc-condwin').classList.contains('hidden'));
    $('fc-diagram').addEventListener('pointerdown', () => this._cond(false));
    this._bindPicker();
    // world: Türkiye (real-world scenery) / island — a reload with ?world=…, remembered for the next start
    $('fc-world')?.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const want = b.dataset.v, cur = this.world.isEarth ? 'earth' : 'island';
      if (want === cur) return;
      try { localStorage.setItem('tflight.world', want); this.onSave?.(); } catch (err) { /* private mode */ }
      const u = new URL(location.href);
      u.searchParams.set('world', want);
      u.searchParams.delete('start');
      location.href = u.href;
    });
    $('fc-aircraft').addEventListener('click', (e) => {
      const mil = e.target.closest('.acard[data-href]'); // F-22 / carrier …: their own page, opened with "Devam"
      if (mil) { this.milSel = mil; this._renderAircraft(); this.sync(); return; }
      const el = e.target.closest('.acard[data-ac]');
      if (!el) return;
      const wasMil = this.milSel; this.milSel = null;
      if (el.dataset.ac === this.acSel) { if (wasMil) { this._renderAircraft(); this.sync(); } return; }
      this.acSel = el.dataset.ac;
      // keep the chosen start if this aircraft can use it, otherwise the same kind of start nearby
      const L = this.list();
      if (!L.some((x) => x.key === s.startKey)) {
        const st = L.find((x) => (x.a?.id ?? '—') === this.selApt && x.kind === (s.state === 'cold' ? 'ramp' : 'runway')) ||
          L.find((x) => (x.a?.id ?? '—') === this.selApt) || L.find((x) => x.kind === 'ramp') || L[0];
        s.startKey = st.key;
        this.selApt = st.a?.id ?? '—';
      }
      this._renderAircraft();
      this._renderAirports();
      this._renderStarts();
      this.sync();
    });
    $('fc-aircraft').addEventListener('dblclick', (e) => { if (e.target.closest('.acard')) this.step('loc'); });
    $('fc-start').onclick = () => { this.hideFlightConfig(); this.onFly(); };
    $('fc-close').onclick = () => {
      // the aircraft choice is only applied with "Uçuşa Başla"; never leave a start the loaded aircraft cannot use
      this.acSel = this.aircraft;
      if (!this.starts.some((x) => x.key === s.startKey)) s.startKey = this._keyAtOpen;
      this.hideFlightConfig();
      this.onCancel();
    };
  }

  // step 'ac' (aircraft) | 'loc' (airport, runway / stand, time, weather)
  step(id) {
    if (id === 'loc' && this.milSel) { // military page: same world as here (Türkiye / Tenby)
      const u = new URL(this.milSel.dataset.href, location.href);
      u.searchParams.set('world', this.world.isEarth ? 'earth' : 'island');
      location.href = u.href; return;
    }
    $('flightcfg').dataset.step = id;
    for (const b of document.querySelectorAll('.fc-steps button')) b.classList.toggle('on', b.dataset.step === id);
    this._cond(false);
    if (id === 'loc') { this._drawDiagrams(); document.querySelector('#fc-apts .apt.on')?.scrollIntoView({ block: 'center' }); } else this.viewer?.draw();
  }

  _cond(on) { $('fc-condwin').classList.toggle('hidden', !on); $('fc-condbtn').classList.toggle('on', on); }

  // two rows of aircraft, ‹ › turn the page
  _page(n) {
    const civil = document.body.classList.contains('mp-civil'), C = this.cards.filter((c) => !(civil && c.dataset.href)); // civil multiplayer room: no military aircraft
    const last = Math.ceil(C.length / PAGE) - 1;
    this._pg = n = Math.max(0, Math.min(last, n));
    for (const c of this.cards) { const i = C.indexOf(c); c.classList.toggle('hidden', i < 0 || Math.floor(i / PAGE) !== n); }
    $('fc-pgl').disabled = n === 0; $('fc-pgr').disabled = n === last;
  }

  showFlightConfig() {
    this.milSel = null; this._v = { k: 1, x: 0, y: 0 };
    this.acSel = this.aircraft;
    this._page(Math.floor(Math.max(0, this.cards.findIndex((c) => c.dataset.ac === this.acSel)) / PAGE));
    this._keyAtOpen = this.settings.startKey;
    const st = this.starts.find((x) => x.key === this.settings.startKey) || this.starts[0];
    this.selApt = st.a?.id ?? '—';
    this._open = st.a ? this._region(st.a) : 'Havada';
    $('flightcfg').classList.remove('hidden');
    this.hideHome();
    this._renderAircraft();
    this._renderAirports();
    this._renderStarts();
    this.sync();
    this.step('ac');
  }
  hideFlightConfig() {
    $('flightcfg').classList.add('hidden');
  }

  _renderAircraft() {
    const mil = this.milSel;
    for (const el of document.querySelectorAll('#fc-aircraft .acard')) el.classList.toggle('on', mil ? el === mil : el.dataset.ac === this.acSel);
    const card = mil || document.querySelector(`#fc-aircraft .acard[data-ac="${this.acSel}"]`);
    const id = [...(card?.querySelector('.aimg').classList || [])].find((x) => x !== 'aimg') || this.acSel;
    const name = card?.querySelector('b').textContent || AC_NAMES[this.acSel], sp = mil ? null : SPEC[this.acSel];
    $('fc-custname').textContent = name;
    $('fc-st-ac').textContent = name;
    $('fc-acsub').textContent = card ? `${card.dataset.maker} · ${card.querySelector(':scope > span').textContent}` : '';
    $('fc-spec').innerHTML = sp ? ['Motor', 'Azami kalkış', 'Seyir', 'En kısa pist'].map((k, i) => `<div><dt>${k}</dt><dd>${sp[i]}</dd></div>`).join('') : '';
    $('fc-spec').classList.toggle('hidden', !sp);
    this._renderSkins(id);
    const note = $('fc-acnote');
    if (!note) return;
    const msgs = [];
    if (mil) { note.textContent = 'Kendi sayfasında açılır; başlangıç yerini orada seçersin.'; return; }
    if (this.acError) msgs.push(`<span class="bad">${esc(this.acError)}</span>`);
    if (this.acSel === 'c402') msgs.push('Shift+R / F: karışım, Shift+PgUp / PgDn: pervane. U: kabin kapısı (yerde).');
    if (this.acSel === 'b58') msgs.push('Shift+R / F: karışım, Shift+PgUp / PgDn: pervane.');
    if (this.acSel === 'b350') msgs.push('Shift+PgUp / PgDn: pervane, Shift+F: ters itki (yerde). U: merdivenli kapı (yerde).');
    if (this.acSel === 'pa18') msgs.push('Kuyruk tekerlekli: kalkışta ve inişte yönü rudder ile tut (Q / E). Yerde ve frende lövyeyi geri çek, frene yumuşak bas.');
    if (this.acSel === 'sr22') msgs.push('Shift+R / F: karışım. CAPS paraşütü: tavandaki kırmızı kola iki kez tıkla (133 kt altında). U: kapılar (yerde).');
    if (this.acSel === 'sf50') msgs.push('CAPS paraşütü: tavandaki kırmızı kola iki kez tıkla (140 kt altında).');
    if (this.acSel === 'g115') msgs.push('Akrobatik (+6 / −3 g). Pilot sağda oturur, gaz sol elde. Shift+R / F: karışım, Shift+PgUp / PgDn: pervane. U: kanopi (yerde).');
    if (this.acSel === 'cap10') msgs.push('Akrobatik (+6 / −4,5 g), kuyruk tekerlekli: kalkışta ve inişte yönü rudder ile tut (Q / E). Shift+R / F: karışım. U: kanopi (yerde).');
    if (this.acSel === 'ea300') msgs.push('Gösteri uçağı (±10 g), kuyruk tekerlekli. Pilot arka koltukta oturur. Shift+R / F: karışım, Shift+PgUp / PgDn: pervane. U: kanopi (yerde).');
    if (this.acSel === 'g120tp') msgs.push('Tam akrobatik (+6 / −4 g), çift kumanda. U: kanopi (yerde). Shift+F: ters itki (yerde).');
    if (this.acSel === 'an225') msgs.push('U: burun kargo kapağı (yerde).');
    if (this.acSel === 'concorde') msgs.push('[ ]: burun / vizör (vizör yukarı · vizör aşağı · burun 5° · burun 12,5°), Shift+R: reheat.');
    if (this.acSel === 'b779') msgs.push('U: katlanır kanat uçları (yerde; kalkış gücünde kendiliğinden iner, inişten sonra 50 kt altında kalkar).');
    if (this.acSel === 'b77f') msgs.push('265 t (70 t kargo) ile uçar. U: ana güverte kargo kapısı (yerde, dururken). Boya: Turkish Cargo, FedEx, DHL, Emirates SkyCargo, Boeing.');
    if (this.acSel === 'b744') msgs.push('U: ön kargo kapağı (yerde, dururken).');
    if (this.acSel === 'a380') msgs.push('410 t tipik yükle uçar (575 t MTOW ~3000 m ister).');
    if (this.acSel === 'a320') msgs.push('U: yolcu kapısı L1 + kargo kapıları (yerde, dururken).');
    note.innerHTML = msgs.join('<br>');
  }

  // airline skins of the aircraft; the 3D model wears the chosen one
  _renderSkins(id = this._showId) {
    this._showId = id;
    const list = this.milSel ? [] : playerLiveries(this.acSel), s = this.settings, cur = s.liveries?.[this.acSel] || 'auto', short = (n) => n.replace(/\s*\((?!kurgusal)[^)]*\)/g, '');
    const auto = list.some((l) => l.carrier) && list.length > 1;
    $('fc-livs').innerHTML = list.length > 1 ? (auto ? `<button data-v="auto" class="${cur === 'auto' ? 'on' : ''}" title="Havalimanına göre seçilir">Otomatik</button>` : '') + list.map((l) => `<button data-v="${l.id}" class="${l.id === cur || (!auto && cur === 'auto' && l.id === 'default') ? 'on' : ''}" title="${esc(l.name)}">${esc(short(l.name))}</button>`).join('') : '<em>Bu uçağın tek kaplaması var</em>';
    const liv = cur === 'auto' ? this.liveryFor?.(this.acSel) || 'default' : cur;
    if ($('flightcfg').classList.contains('hidden')) return;
    try { this.viewer ||= new AcViewer($('fc-view3d')); } catch (e) { console.warn('3D preview', e); return; }
    const k = (this._vk = id + '|' + liv);
    $('fc-wait').textContent = 'Yükleniyor…'; $('fc-wait').classList.remove('hidden');
    this.viewer.show(id, liv).then(() => { if (k === this._vk) $('fc-wait').classList.add('hidden'); }, (e) => { console.warn('3D preview', id, e); if (k === this._vk) $('fc-wait').textContent = 'Bu uçağın 3D görünümü yok'; });
  }

  _renderWorld() {
    const el = $('fc-world');
    if (!el) return;
    const cur = this.world.isEarth ? 'earth' : 'island';
    for (const b of el.children) { b.classList.toggle('on', b.dataset.v === cur); b.disabled = !!(b.dataset.v === 'earth' && window.__earthMissing); }
  }

  sync() {
    const s = this.settings;
    for (const [id, key] of Object.entries({ 'fc-state': 'state', 'fc-quality': 'quality', 'fc-clouds': 'clouds' })) {
      for (const b of $(id).children) b.classList.toggle('on', b.dataset.v === s[key]);
    }
    for (const [id, key] of Object.entries(this.sliders)) $(id).value = s[key];
    $('fc-time-l').textContent = fmtTime(s.time);
    $('fc-time-icon').innerHTML = timeIcon(s.time);
    $('fc-utc').textContent = this.world.isEarth ? `${fmtTime((s.time + 21) % 24)} UTC` : '';
    $('fc-wx-l').textContent = CLOUD_NAMES[s.clouds];
    $('fc-base-l').textContent = `${Math.round((s.cloudBase * FT) / 100) * 100} ft`;
    $('fc-vis-l').textContent = s.visibility >= 80000 ? 'sınırsız' : `${(s.visibility / 1000).toFixed(1)} km`;
    $('fc-wdir-l').textContent = `${String(s.windDir).padStart(3, '0')}°`;
    $('fc-wkt-l').textContent = `${s.windKt} kt`;
    $('fc-turb-l').textContent = TURB[s.turbulence];
    const L = this.list();
    const st = L.find((x) => x.key === s.startKey) || L[0];
    const air = st.kind !== 'ramp' && st.kind !== 'runway';
    $('fc-state').style.opacity = air ? 0.4 : 1;
    $('fc-condbtn').textContent = `Hava ve saat: ${fmtTime(s.time)}, ${CLOUD_NAMES[s.clouds].toLocaleLowerCase('tr')}`;
    $('fc-start').textContent = this.needsReload ? 'Yükle ve başla' : 'Uçuşa başla';
    $('fc-start').title = this.needsReload ? 'Sayfa yeniden yüklenir, uçuş kendiliğinden başlar' : '';
    $('fc-next').textContent = 'Devam';
  }

  // ---------- Settings window ----------
  _buildSettings() {
    const p = this.prefs;
    const rows = [
      ['volume', 'Genel ses', 0, 1, 0.05, (v) => Math.round(v * 100) + '%'],
      ['fov', 'Kokpit görüş açısı', 45, 95, 1, (v) => v + '°'],
      ['lookSens', 'Bakış hassasiyeti', 0.3, 2, 0.1, (v) => v.toFixed(1) + '×'],
      ['yokeSens', 'Fare yoke hassasiyeti', 0.4, 2, 0.1, (v) => v.toFixed(1) + '×'],
      ['exposure', 'Parlaklık', 0.6, 1.6, 0.05, (v) => v.toFixed(2)],
      ['headMove', 'Kafa hareketi', 0, 1.5, 0.25, (v) => (v ? '%' + Math.round(v * 100) : 'Kapalı')],
    ];
    const slider = (k) => { const [, label, min, max, step] = rows.find((r) => r[0] === k);
      return `<div class="set-row"><span>${label}</span><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${p[k]}"><em data-l="${k}"></em></div>`; };
    const seg = (t, label, opts) => `<div class="set-row"><span>${label}</span><div class="seg small" data-t="${t}">${opts.map(([v, n]) => `<button data-v="${v}">${n}</button>`).join('')}</div><em></em></div>`;
    const onOff = [['1', 'Açık'], ['0', 'Kapalı']];
    let html = '<h4>Grafik</h4>' +
      seg('quality', 'Kalite', [['auto', 'Otomatik'], ['low', 'Düşük'], ['medium', 'Orta'], ['high', 'Yüksek'], ['ultra', 'Ultra']]) +
      seg('rscale', 'Çözünürlük', [['auto', 'Otomatik'], ['1', '%100'], ['0.85', '%85'], ['0.7', '%70'], ['0.5', '%50']]) +
      slider('exposure') + seg('fpsShow', 'FPS sayacı', onOff) +
      `<p class="set-note">Otomatik: ayarı ekran kartına göre seçer, çözünürlüğü kare hızına göre %60–100 arasında tutar. Kalite değişince sayfa yeniden yüklenir. F3: ayrıntılı performans.${this.gfxInfo ? '<br>' + this.gfxInfo : ''}</p>` +
      '<h4>Görünüm</h4>' + slider('fov') + seg('hud', 'Uçuş verisi (I)', onOff) + seg('traffic', 'Havadaki uçaklar', [['0', 'Yok'], ['0.5', 'Az'], ['1', 'Normal']]) + seg('discord', 'Discord\'da göster', onOff) +
      '<h4>Kontroller</h4>' + slider('lookSens') + slider('yokeSens') + seg('autoRudder', 'Yerde otomatik rudder', onOff) + slider('headMove') +
      '<h4>Ses</h4>' + slider('volume');
    $('setbody').innerHTML = html;
    const fmt = Object.fromEntries(rows.map((r) => [r[0], r[5]]));
    const refresh = () => {
      for (const el of $('setbody').querySelectorAll('[data-l]')) el.textContent = fmt[el.dataset.l](p[el.dataset.l]);
      for (const b of $('setbody').querySelectorAll('[data-t="hud"] button')) b.classList.toggle('on', +b.dataset.v === (p.hud ? 1 : 0));
      for (const b of $('setbody').querySelectorAll('[data-t="quality"] button')) b.classList.toggle('on', b.dataset.v === (this.settings.quality || 'auto'));
      for (const b of $('setbody').querySelectorAll('[data-t="rscale"] button')) b.classList.toggle('on', b.dataset.v === String(this.settings.renderScale ?? 'auto'));
      for (const b of $('setbody').querySelectorAll('[data-t="fpsShow"] button')) b.classList.toggle('on', +b.dataset.v === (this.settings.fpsShow !== false ? 1 : 0));
      for (const b of $('setbody').querySelectorAll('[data-t="traffic"] button')) b.classList.toggle('on', +b.dataset.v === (p.traffic ?? 1));
      for (const b of $('setbody').querySelectorAll('[data-t="discord"] button')) b.classList.toggle('on', b.dataset.v === (localStorage.getItem('tflight.discord') ?? '1'));
      for (const b of $('setbody').querySelectorAll('[data-t="autoRudder"] button')) b.classList.toggle('on', +b.dataset.v === (p.autoRudder !== false ? 1 : 0));
    };
    $('setbody').addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (k) { p[k] = +e.target.value; refresh(); this.onPrefs(); }
    });
    $('setbody').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const t = b.parentElement.dataset.t;
      if (t === 'hud') p.hud = b.dataset.v === '1';
      if (t === 'traffic') p.traffic = +b.dataset.v;
      if (t === 'discord') localStorage.setItem('tflight.discord', b.dataset.v); // sim/ui/presence.js
      if (t === 'autoRudder') p.autoRudder = b.dataset.v === '1';
      if (t === 'quality') { this.settings.quality = b.dataset.v; this.onSave(); location.reload(); }
      if (t === 'rscale') { this.settings.renderScale = b.dataset.v === 'auto' ? 'auto' : +b.dataset.v; this.onSave(); this.onRenderScale?.(this.settings.renderScale); }
      if (t === 'fpsShow') { this.settings.fpsShow = b.dataset.v === '1'; this.onSave(); }
      refresh();
      this.onPrefs();
    });
    refresh();
  }
}
