// Cold & dark start checklists for the jets page (F-22A / B-2A / A400M), like the Cessna / Learjet ones in
// sim/ui/checklist.js: the items tick themselves when the aircraft state matches (and stay ticked), the next open
// item is highlighted with a hint where to find the control, finished sections turn green. Shift+C opens / closes.
// ctx = { eng (engine.js Engines), fm, st: { parking, canopy, lights, landLight, gearHandle, trim, bay } }

// h: where the controls are, for the fighters of roster.js: start: { park, batt, apu, eng: [left, right], canopy, lights }
const DECKS = {
  a400: { park: 'V tuşu veya orta konsoldaki PARK BRK kolu', batt: 'Tavan paneli, ELEC bölümü: BAT 1, BAT 2 ya da BAT ESS düğmesi', apu: 'Tavan paneli, ön sırada APU bölümü: MASTER SW düğmesi (~8 sn)', eng: [1, 2, 3, 4].map((i) => `Orta konsol, gaz kollarının altı: ENG MASTER ${i}`), lights: 'L tuşu veya tavan panelinin ön sırasındaki EXT LT düğmeleri' },
  c17: { park: 'V tuşu veya orta konsoldaki PARK BRAKE kolu', batt: 'Tavan paneli, ELECTRICAL bölümünün önü: BATT düğmesi', apu: 'Tavan paneli, arka sol: APU START şalteri (~8 sn)', eng: [1, 2, 3, 4].map((i) => `Tavan paneli, ön kenar: ENG START ${i} şalteri`), lights: 'L tuşu veya tavan panelinin ön kenarındaki EXT LT şalterleri' },
  sr71: { park: 'V tuşu', batt: 'Sağ yan panel: BAT şalteri', apu: 'Sağ konsol, INTER paneli: CALL düğmesi, yer ekibinin marş arabası (~8 sn)', eng: ['Sol gaz koluna tıkla', 'Sağ gaz koluna tıkla'], lights: 'L tuşu veya sol konsol EXTERIOR LIGHTS: ANTI COLLISION şalteri' },
  f117: { park: 'V tuşu', batt: 'Sağ konsolun önü, ELEC paneli: BATTERY şalteri', apu: 'Sol konsolun önü: JFS START şalteri (~8 sn)', eng: ['Sol konsolun önü, JFS START şalterinin yanı: L ENG şalteri, RUN', 'Sol konsolun önü, JFS START şalterinin yanı: R ENG şalteri, RUN'], canopy: 'O tuşu veya sağ yan duvar: CANOPY şalteri', lights: 'L tuşu veya sol yan duvar: NAV LTS şalteri' },
};
function lists(kind, eng, h) {
  const n = eng.n, apu = eng.apuName, ab = kind === 'f22' || !!h; h ||= DECKS[kind];
  const order = eng.order;
  const engItems = order.map((i) => [n === 2 ? (i === 0 ? 'Sol motor' : 'Sağ motor') : `Motor ${i + 1}`, 'START → rölanti',
    ({ eng: e }) => e.e[i].state === 'run',
    h ? `${h.eng[i]}. N2 %22'de ateşleme, %70'te rölanti` : kind === 'f22' ? `Sol ön ELECTRIC paneli: ${i === 1 ? 'ikinci' : 'birinci'} GEN şalteri. N2 %22'de ateşleme, %70'te rölanti` : kind === 'b2' ? `Orta konsol, açık gri ENGINES paneli: START ${i + 1} şalteri. N2 %22'de ateşleme, %70'te rölanti` : `ENGINE START paneli (koltukların arkası): ${i + 1}. şalter. N2 %22'de ateşleme, %70'te rölanti`]);
  const before = [
    ['Park freni', 'ÇEKİLİ', ({ st }) => st.parking, h?.park || 'V tuşu veya PARK BRAKE kolu'],
    ['Akü (BATT)', 'AÇIK', ({ eng: e }) => e.battery, h ? h.batt : kind === 'f22' ? 'Sağ ön panel: BATT şalteri, üstündeki yeşil BATT lambası yanar' : kind === 'b2' ? 'Orta konsol ENGINES paneli: sol üstteki BATT şalteri' : 'ENGINE START panelinin en solundaki BATT şalteri'],
    [apu, 'START → hazır', ({ eng: e }) => e.apu === 'on' || e.allRunning, h ? h.apu : kind === 'f22' ? 'Sol ön ELECTRIC paneli: en sağdaki APU şalteri (~8 sn)' : kind === 'b2' ? `Orta konsol ENGINES paneli: sağ üstteki ${apu} şalteri (~8 sn)` : `ENGINE START panelinin en sağındaki ${apu} şalteri (~8 sn)`],
  ];
  if (ab) before.splice(1, 0, ['Kanopi', 'AÇIK veya KAPALI', () => true]);
  const start = [
    ...engItems,
    ['Jeneratörler', 'ON LINE', ({ eng: e }) => e.allRunning && e.gen, 'Motorlar rölantiye gelince kendiliğinden devreye girer'],
    [apu, 'KAPALI', ({ eng: e }) => e.allRunning && e.apu === 'off', `${apu} şalterini kapat`],
  ];
  const taxi = [
    ...(ab || h?.canopy ? [['Kanopi', 'KAPALI, KİLİTLİ', ({ st }) => !st.canopy, h ? h.canopy || 'O tuşu' : 'O tuşu veya sağ konsol CANOPY şalteri']] : []),
    ...(kind === 'a400' || kind === 'c17' ? [['Kargo rampası', 'KAPALI', ({ st }) => !st.bay, 'M tuşu']] : []),
    ['Dış ışıklar', 'AÇIK', ({ st, eng: e }) => st.lights && e.power, h?.lights || 'L tuşu veya EXT LIGHTS şalteri'],
    ['Ekranlar / HUD', 'KONTROL', ({ eng: e }) => e.power && e.allRunning],
    ['Park freni', 'BIRAKILDI', ({ st }) => !st.parking, 'V tuşu'],
  ];
  const takeoff = [
    ['İniş takımı', 'AŞAĞI, 3 yeşil', ({ st, fm }) => st.gearHandle && fm.gearPos > 0.99],
    ['Trim', 'KALKIŞ', ({ st }) => Math.abs(st.trim) < 0.25, 'T / Y tuşları'],
    ['İniş farı', 'AÇIK', ({ st }) => st.landLight, 'Shift+L'],
    ['Gaz', ab ? 'MIL / AB' : 'TAM GÜÇ', ({ fm, mem }) => mem.airborne || fm.controls.throttle > 0.75],
  ];
  return [
    { name: 'Motor öncesi', items: before },
    { name: 'Motor marşı', items: start },
    { name: 'Taksi öncesi', items: taxi },
    { name: 'Kalkış öncesi', items: takeoff },
  ];
}

export class StartChecklist {
  constructor({ el, eng, fm, kind, title, hints }) {
    Object.assign(this, { el, eng, fm, kind, title });
    this.lists = lists(kind, eng, hints);
    this.reset();
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab]');
      if (t) { this.tab = +t.dataset.tab; this.pinned = true; this.key = ''; }
      if (e.target.closest('[data-close]')) this.show(false);
    });
  }

  reset() {
    this.done = this.lists.map((l) => l.items.map(() => false));
    this.mem = { airborne: false };
    this.tab = 0;
    this.pinned = false;
    this.key = '';
  }

  show(on = !this.visible) { this.visible = on; this.el.classList.toggle('hidden', !on); this.key = ''; }

  update(st) {
    const ctx = { eng: this.eng, fm: this.fm, st, mem: this.mem };
    if (!this.fm.onGround) this.mem.airborne = true;
    this.lists.forEach((l, li) => l.items.forEach((it, ii) => { if (!this.done[li][ii]) { try { if (it[2](ctx)) this.done[li][ii] = true; } catch (e) { /* state not there yet */ } } }));
    const complete = this.done.map((d) => d.every(Boolean));
    if (!this.pinned) { const f = complete.indexOf(false); this.tab = f < 0 ? this.lists.length - 1 : f; }
    if (!this.visible) return;
    // redraw only when something changed
    const key = this.tab + '|' + this.done.map((d) => d.map((x) => (x ? 1 : 0)).join('')).join('/');
    if (key === this.key) return;
    this.key = key;
    const l = this.lists[this.tab], d = this.done[this.tab], next = d.indexOf(false);
    const tabs = this.lists.map((x, i) => `<span data-tab="${i}" class="${i === this.tab ? 'cur' : complete[i] ? 'done' : ''}">${x.name}</span>`).join('');
    const rows = l.items.map((it, i) => {
      const cls = d[i] ? 'ok' : i === next ? 'next' : '';
      const hint = i === next && it[3] ? `<div class="ck-hint">${it[3]}</div>` : '';
      return `<div class="ck-row ${cls}"><span class="ck-c">${d[i] ? '✓' : ''}</span><span class="ck-t">${it[0]}</span><span class="ck-dots"></span><span class="ck-r">${it[1]}</span></div>${hint}`;
    }).join('');
    const all = complete.every(Boolean);
    this.el.innerHTML = `<div class="ck-h"><b>${this.title}</b><span>kontrol listesi · Shift+C</span><i data-close>×</i></div><div class="ck-tabs">${tabs}</div><div class="ck-body">${rows}</div>` +
      `<div class="ck-foot">${all ? 'Hepsi tamam — iyi uçuşlar' : complete[this.tab] ? 'Bölüm tamam ✓' : 'Ctrl+E: otomatik marş (hepsini sırayla yapar)'}</div>`;
  }
}
