// Boeing 737 landing course: a step-by-step ILS approach and hand-flown landing from 12 NM / 3000 ft.
// The aircraft starts level on the localizer course with CMD A (HDG SEL + ALT HOLD) and A/T SPEED 210; the student
// arms APP, sets autobrake, slows down, configures (gear, flaps 15 → 30, speedbrake armed), disconnects the
// autopilot by 500 ft and lands by hand. Each step names the control (yellow frame in the cockpit, "Göster" turns
// the head to it) and the keyboard shortcut; the course ends with a scored landing report.
const KT = 1.943844, FT = 3.28084, NM = 1852, DEG = Math.PI / 180;

export class Lesson737 {
  constructor({ fm, sys, ac, el, locate, sound }) {
    Object.assign(this, { fm, sys, ac, el, locate, sound });
    this.active = false;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-l]');
      if (!b) return;
      this.sound?.click?.();
      if (b.dataset.l === 'show') this.locate?.(this.step?.guide);
      if (b.dataset.l === 'next') this._next(true);
      if (b.dataset.l === 'close') this.end();
      if (b.dataset.l === 'again') this.onRestart?.();
    });
  }

  get cp() { return this.ac.cockpit; }
  get ap() { return this.sys.ap; }

  // ---------------------------------------------------------------------------------------- setup
  begin(start) {
    this.active = true;
    this.ils = start.n;
    this.th = this.ils.threshold || [this.ils.x, this.ils.elev, this.ils.z];
    this.crs = this.ils.course;
    this.vref = this.fm.spec.vSpeeds?.vref ?? 140;
    this.i = 0;
    this.t = 0;
    this.log = { stable: null, apOffFt: null, maxBank: 0 };
    this.result = null;
    this.td = null;
    this.steps = this._steps();
    // autopilot: CMD A, HDG SEL on the course, ALT HOLD; A/T SPEED 210; F/D on
    const cp = this.cp, ap = this.ap, press = (b) => this.sys.press('ap.' + b);
    this.sys.set('nav1.active', this.ils.freq);
    this.sys.set('nav1.obs', Math.round(this.crs));
    this.sys.set('ap.hdgBug', Math.round(this.crs));
    if (!ap.on) press('AP');
    if (ap.lateral !== 'HDG') press('HDG');
    if (ap.vertical !== 'ALT') press('ALT');
    this.sys.set('ap.altTarget', Math.round(this.fm.pos[1] * FT / 100) * 100);
    if (cp) {
      cp.cmd = 'A';
      cp.fd = [true, true];
      cp.mcp.spd = 210;
      Object.assign(cp.at, { arm: true, on: true, mode: 'SPD', i: 0 });
      cp.autobrake = 0;
      cp.sbArmed = false;
      cp.lnav = false; cp.flch = false; cp.vsMode = false;
    }
    this.el.classList.remove('hidden');
    this._render();
  }

  end() {
    this.active = false;
    this.el.classList.add('hidden');
  }

  // ---------------------------------------------------------------------------------------- steps
  _steps() {
    const cp = this.cp, ap = this.ap, fm = this.fm, c = fm.controls;
    const flapIs = (deg) => c.flaps >= deg / 40 - 0.001;
    const gearDown = () => (c.gear ?? 1) >= 0.5;
    return [
      { title: '737 İniş Kursu', text: `Pist ${this.ils.runway ?? ''} ILS yaklaşması: ${Math.round(this.dist() / NM)} NM, yerden ${Math.round((this.fm.pos[1] - this.th[1]) * FT / 100) * 100} ft. Otopilot (CMD A) ve otomatik gaz açık, uçak düz uçuyor.<br>Her adımda yapacağın işi, kokpitteki yerini (sarı çerçeve) ve klavye kısayolunu göreceksin. <b>Göster</b> başını o düğmeye çevirir.`,
        done: () => false, next: 'Başla' },
      { title: 'Yaklaşmayı kur: APP', text: 'MCP\'de <b>APP</b> düğmesine bas. Otopilot önce pist eksenini (LOC), sonra süzülme yolunu (G/S) yakalayacak.', guide: 'APP',
        done: () => ap.lateral === 'APR' || ap.armLat === 'APR' },
      { title: 'Otofren 2', text: 'Ön paneldeki <b>AUTO BRAKE</b> seçicisini <b>2</b>\'ye çevir (tıkla: sağ yarı +1). Teker koyunca uçağı kendisi frenler.', guide: 'Autobrake',
        done: () => cp.autobrake >= 2 },
      { title: 'Yavaşla: 180 kt', text: 'MCP\'deki <b>IAS/MACH</b> tekerleğini <b>180</b>\'e çevir (fare tekerleği; Shift ile 10\'ar). Otomatik gaz hızı düşürür.', guide: 'MCP speed',
        done: () => cp.mcp.spd <= 182 },
      { title: 'LOC yakalanıyor', text: 'Bekle: PFD\'nin üstünde <b>VOR/LOC</b> yeşil yazınca uçak pist eksenine döner. Burnun pistin ortasına bakmalı.',
        done: () => ap.lateral === 'APR' },
      { title: 'Süzülme yolu geliyor: takımlar + Flap 15', text: 'G/S çubuğu PFD\'nin sağında aşağı iniyor. Şimdi <b>iniş takımlarını indir</b> (kol veya <kbd>G</kbd>) ve <b>Flap 15</b>\'e kadar aç (flap kolu veya <kbd>]</kbd>).', guide: 'Gear lever',
        done: () => gearDown() && flapIs(15) },
      { title: 'Hız 160 kt', text: 'MCP hızını <b>160</b>\'a indir.', guide: 'MCP speed', done: () => cp.mcp.spd <= 162 },
      { title: 'Speedbrake ARM', text: '<b>Speedbrake</b> kolunu bir kez tıklayıp <b>ARMED</b> konumuna al (veya <kbd>N</kbd> yerine kola tıkla). Teker koyunca spoiler\'lar kendiliğinden açılır.', guide: 'Speedbrake',
        done: () => cp.sbArmed || c.speedbrake > 0.9 },
      { title: 'İniş konfigürasyonu: Flap 30, Vref+5', text: `G/S yakalanınca (<b>G/S</b> yeşil) <b>Flap 30</b> ver ve hızı <b>${this.vref + 5} kt</b> yap (Vref ${this.vref} + 5).`, guide: 'Flaps',
        done: () => flapIs(30) && cp.mcp.spd <= this.vref + 7 && (ap.vertical === 'GS' || !ap.on || this.agl() < 1500) },
      { title: 'İniş kontrol listesi', text: 'Takımlar DOWN, 3 yeşil · Flap 30 · Speedbrake ARMED · Autobrake 2 · Hız Vref+5. <b>Tamam.</b> 1000 ft\'e kadar otopilot uçuruyor; PFD\'yi izle.',
        done: () => this.agl() < 1000 },
      { title: '1000 ft: stabil mi?', text: () => `${this._stableText()}<br>500 ft\'e kadar <b>otopilotu kapatmaya</b> hazırlan.`,
        enter: () => { this.log.stable = this._stable(); }, done: () => this.agl() < 700 },
      { title: 'Otopilotu kapat, elle uç', text: 'MCP\'de <b>A/P DISENGAGE</b> çubuğuna tıkla. Sonra <kbd>W</kbd>/<kbd>S</kbd> ve <kbd>A</kbd>/<kbd>D</kbd> ile (veya <kbd>Boşluk</kbd>: fare yoke) PFD\'deki FD çubuklarını ortada tut. Pistin ucundaki beyaz bloklara (1000 ft işaretleri) nişan al. Otomatik gaz hızı tutmaya devam ediyor.', guide: 'A/P DISENGAGE',
        done: () => !ap.on, onFail: () => this.agl() < 150 },
      { title: 'Flare', text: '<b>30 ft</b>\'te gaz rölantiye çekilir (A/T RETARD; elle: <kbd>F</kbd>). <b>20 ft</b>\'te burnu çok hafif kaldır (<kbd>S</kbd>\'ye kısa bas) — alçalmayı yavaşlat, uçağı tutma, otursun.',
        done: () => fm.onGround },
      { title: 'Yerde: reverse', text: 'Burun tekerini indir (<kbd>W</kbd> hafif). <b>Reverse</b>: <kbd>Shift</kbd>+<kbd>F</kbd> basılı tut. Spoiler\'lar açıldı, otofren frenliyor. <kbd>A</kbd>/<kbd>D</kbd> değil, <kbd>Q</kbd>/<kbd>E</kbd> (dümen) ile eksende kal.',
        done: () => this.gs() < 60 },
      { title: '60 kt: reverse bırak', text: '<kbd>Shift</kbd>+<kbd>F</kbd>\'yi bırak. <kbd>B</kbd> ile frenle ve dur. Otofren elle frenlemeye başlayınca kapanır.',
        done: () => this.gs() < 4 },
    ];
  }

  get step() { return this.steps?.[this.i]; }

  _next(manual = false) {
    if (!this.steps) return;
    if (!manual && this.step?.next) return;
    this.i++;
    this.t = 0;
    this.step?.enter?.();
    if (this.i >= this.steps.length) this._finish();
    this.sound?.click?.();
    this._render();
  }

  // ---------------------------------------------------------------------------------------- geometry
  _rel() {
    const c = this.crs * DEG, dir = [Math.sin(c), -Math.cos(c)], p = this.fm.pos;
    const dx = p[0] - this.th[0], dz = p[2] - this.th[2];
    return { along: dx * dir[0] + dz * dir[1], cross: dx * dir[1] * -1 + dz * dir[0] };
  }
  dist() { return Math.max(0, -this._rel().along); }
  agl() { return this.r?.agl ?? (this.fm.pos[1] - this.th[1]) * FT; }
  altFt() { return Math.round(this.fm.pos[1] * FT / 100) * 100; }
  gs() { return this.r?.gs ?? Math.hypot(this.fm.vel[0], this.fm.vel[2]) * KT; }

  _stable() {
    const r = this.r || {};
    const spd = (r.ias || 0) - (this.vref + 5), gsDots = Math.abs(r.nav1?.gs || 0), vs = r.vsi || 0;
    const c = this.fm.controls;
    return { spd, gsDots, vs, gear: (c.gear ?? 1) >= 0.5, flaps: c.flaps >= 30 / 40 - 0.001,
      ok: Math.abs(spd) <= 10 && gsDots < 1 && vs > -1100 && (c.gear ?? 1) >= 0.5 && c.flaps >= 30 / 40 - 0.001 };
  }
  _stableText() {
    const s = this.log.stable || this._stable();
    const row = (ok, t) => `<span class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'}</span> ${t}`;
    return [row(Math.abs(s.spd) <= 10, `Hız Vref+5 ${s.spd >= 0 ? '+' : ''}${Math.round(s.spd)} kt`), row(s.gsDots < 1, `Süzülme yolu ${s.gsDots.toFixed(1)} nokta`),
      row(s.vs > -1100, `Alçalma ${Math.round(-s.vs)} ft/dk`), row(s.gear && s.flaps, 'Takımlar + Flap 30')].join('<br>') +
      `<br><b>${s.ok ? 'Stabilize — devam.' : 'Stabil değil: gerçekte pas geçilirdi (go-around). Bu kursta devam ediyoruz.'}</b>`;
  }

  // ---------------------------------------------------------------------------------------- per frame
  update(dt, r) {
    if (!this.active) return;
    this.r = r;
    this.steps ??= this._steps();
    this.t += dt;
    const fm = this.fm, cp = this.cp, ap = this.ap;
    if (!fm.onGround) this.log.maxBank = Math.max(this.log.maxBank, this.agl() < 1000 ? Math.abs(r.bank || 0) : 0);
    if (ap.on === false && this.log.apOffFt == null && !fm.onGround) this.log.apOffFt = Math.round(this.agl());
    // A/T RETARD at 27 ft (the 737 does it in SPD mode on the flare)
    if (cp?.at.on && !fm.onGround && this.agl() < 27 && this.i >= 11) { cp.at.mode = 'RETARD'; cp.at.on = false; this.sys.set('engine.throttle', 0); }
    // safety net: the autopilot still flying at 150 ft → disconnect for the student and tell them
    if (ap.on && this.agl() < 150 && this.i >= 9 && !fm.onGround) { this.sys.press('ap.DISC'); this.flash = 'Otopilot 150 ft\'te kapatıldı — şimdi sen uçuyorsun!'; }
    if (fm.crashed && !this.result) { this.result = { crashed: true }; this.i = this.steps.length; this._render(); return; }
    // touchdown: score
    if (fm.onGround && fm.touchdown && !this.td) {
      const rel = this._rel();
      this.td = { fpm: Math.round(fm.touchdown.vs * 196.85), along: rel.along, cross: rel.cross, ias: r.ias, bank: Math.abs(r.bank || 0), pitch: r.pitch || 0 };
    }
    // advance (a few steps may complete together, e.g. configuring early)
    let guard = 0;
    while (this.step && !this.step.next && this.step.done() && guard++ < 3) this._next();
    if (this.i >= this.steps.length && !this.result) this._finish();
    if ((this._rt = (this._rt || 0) + dt) > 0.25) { this._rt = 0; this._render(); }
  }

  guide() { return this.active && this.step?.guide && !this.result ? this.step.guide : null; }

  _finish() {
    if (this.result) return;
    const td = this.td;
    if (!td) { this.result = { crashed: !!this.fm.crashed }; return; }
    const items = [];
    const sc = (v, good, ok) => (v <= good ? 2 : v <= ok ? 1 : 0);
    const fpm = -td.fpm;
    items.push(['Teker koyma', `${td.fpm} ft/dk`, sc(fpm, 240, 480), fpm < 60 ? 'çok yumuşak (dikkat: uzun süzülme pisti yer)' : fpm <= 240 ? 'iyi' : fpm <= 480 ? 'sert' : 'çok sert — iniş takımı kontrolü gerekir']);
    const aim = td.along; // metres past the threshold; touchdown zone ≈ 300–600 m
    items.push(['Teker koyma noktası', `eşikten ${Math.round(aim)} m`, aim < 0 ? 0 : aim >= 250 && aim <= 650 ? 2 : aim <= 900 ? 1 : 0, aim < 0 ? 'pistten önce!' : aim < 250 ? 'kısa' : aim <= 650 ? 'teker koyma bölgesinde' : 'uzun']);
    const cross = Math.abs(td.cross);
    items.push(['Eksen sapması', `${cross.toFixed(1)} m`, sc(cross, 3, 8), cross <= 3 ? 'eksende' : cross <= 8 ? 'eksenden kaçık' : 'pist kenarına yakın']);
    const dv = (td.ias || 0) - this.vref;
    items.push(['Hız (teker koyarken)', `Vref ${dv >= 0 ? '+' : ''}${Math.round(dv)} kt`, Math.abs(dv) <= 8 ? 2 : Math.abs(dv) <= 15 ? 1 : 0, dv > 15 ? 'hızlı' : dv < -8 ? 'yavaş' : 'iyi']);
    items.push(['1000 ft stabil', this.log.stable?.ok ? 'evet' : 'hayır', this.log.stable?.ok ? 2 : 0, '']);
    const apOff = this.log.apOffFt;
    items.push(['Otopilot kapatma', apOff != null ? `${apOff} ft` : '—', apOff != null && apOff >= 200 ? 2 : apOff != null ? 1 : 0, apOff != null && apOff >= 200 ? 'elle iniş' : 'geç']);
    const total = items.reduce((s, x) => s + x[2], 0), max = items.length * 2, pct = total / max;
    this.result = { items, total, max, grade: pct >= 0.9 ? 'A' : pct >= 0.75 ? 'B' : pct >= 0.55 ? 'C' : pct >= 0.35 ? 'D' : 'E' };
  }

  // ---------------------------------------------------------------------------------------- UI
  _render() {
    if (!this.active) return;
    const body = this.el.querySelector('.body');
    const head = this.el.querySelector('.lt');
    if (this.result) {
      head.textContent = '737 İniş Kursu · Sonuç';
      if (this.result.crashed && !this.result.items) {
        body.innerHTML = '<p>Uçak hasar gördü. Yaklaşmayı yeniden dene: kurs her adımda ne yapılacağını gösterir.</p><div class="lbtns"><button data-l="again" class="btn primary">Tekrar dene</button><button data-l="close" class="btn">Kapat</button></div>';
        return;
      }
      const R = this.result;
      body.innerHTML = `<div class="lgrade">${R.grade}<small>${R.total} / ${R.max}</small></div><table class="lres">${R.items.map(([a, b, s, n]) =>
        `<tr><td>${a}</td><td>${b}</td><td class="${s === 2 ? 'ok' : s === 1 ? 'mid' : 'bad'}">${'●'.repeat(s)}${'○'.repeat(2 - s)}</td></tr>${n ? `<tr class="ln"><td colspan="3">${n}</td></tr>` : ''}`).join('')}</table>
        <div class="lbtns"><button data-l="again" class="btn primary">Tekrar uç</button><button data-l="close" class="btn">Kapat</button></div>`;
      return;
    }
    const s = this.step;
    if (!s) return;
    head.textContent = `737 İniş Kursu · ${this.i === 0 ? 'Giriş' : `Adım ${this.i} / ${this.steps.length - 1}`}`;
    const r = this.r || {};
    const text = typeof s.text === 'function' ? s.text() : s.text;
    const late = s.onFail?.() ? '<p class="warn">Geç kaldın — hemen yap!</p>' : '';
    const flash = this.flash ? `<p class="warn">${this.flash}</p>` : '';
    this.flash = '';
    const tele = this.i > 0 ? `<div class="ltele"><span>${Math.round(this.dist() / NM * 10) / 10} NM</span><span>${Math.round(this.agl())} ft</span><span>${Math.round(r.ias || 0)} kt</span><span>${Math.round(r.vsi || 0)} fpm</span></div>` : '';
    body.innerHTML = `<h3>${s.title}</h3><p>${text}</p>${late}${flash}${tele}<div class="lbtns">${s.next ? `<button data-l="next" class="btn primary">${s.next}</button>` : ''}${s.guide ? '<button data-l="show" class="btn">Göster</button>' : ''}<button data-l="close" class="btn">Kursu kapat</button></div>`;
  }
}
