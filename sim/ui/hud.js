// In-flight HUD (outside views, or in the cockpit with I): heading tape at the top, warning chips and a flight-data
// strip at the bottom (speed, altitude + vertical speed, heading + nearest airport, engines, configuration, fuel,
// autopilot). Built once; update() only touches text / widths / classes (10 Hz from main.js).

const fmt = (n) => Math.round(+n || 0).toLocaleString('tr-TR');
const hdg3 = (h) => String(Math.round(((+h || 0) % 360 + 360) % 360)).padStart(3, '0');
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class FlightHud {
  constructor(el, { jet, engLabel = 'N1' }) {
    this.el = el;
    this.jet = jet;
    el.innerHTML = `
      <div class="hud-tape"><div class="tape-strip"></div><div class="tape-mark"></div></div><div class="tape-read"><b class="h-hdg">000</b></div>
      <div class="hud-warn"></div>
      <div class="hud-strip">
        <div class="tile t-spd"><label>IAS</label><div class="big"><b class="h-ias">0</b><u>kt</u></div>
          <div class="sub">GS <b class="h-gs">0</b>${jet ? ' · M <b class="h-mach">.00</b>' : ' · TAS <b class="h-tas">0</b>'}</div></div>
        <div class="tile t-alt"><label>ALT</label><div class="big"><b class="h-alt">0</b><u>ft</u></div>
          <div class="sub">AGL <b class="h-agl">0</b></div></div>
        <div class="tile t-vs"><label>V/S</label><div class="big"><span class="h-vsa"></span><b class="h-vs">0</b><u>fpm</u></div></div>
        <div class="tile t-hdg"><label>HDG</label><div class="big"><b class="h-hdg2">000</b><u>°</u></div>
          <div class="sub h-near">—</div></div>
        <div class="tile t-eng"><label>${jet ? engLabel : 'RPM'}</label>
          <div class="bars">${jet ? '<div class="hrow"><em>1</em><div class="bar wide"><i class="h-n1a"></i></div></div><div class="hrow"><em>2</em><div class="bar wide"><i class="h-n1b"></i></div></div>' : '<div class="hrow"><div class="bar wide"><i class="h-rpm"></i></div></div>'}</div>
          <div class="sub h-engtxt">—</div></div>
        <div class="tile t-cfg"><label>Takım · flap</label>
          <div class="cfg-row"><span class="gl h-g0"></span><span class="gl h-g1"></span><span class="gl h-g2"></span>
            <div class="flapbar"><i class="h-flap"></i></div></div>
          <div class="sub"><span class="h-gear">TAKIM</span> · <span class="h-flapl">Flap</span> <b class="h-flapt">0°</b></div></div>
        <div class="tile t-fuel"><label>Yakıt</label><div class="big"><b class="h-fuel">0</b><u>${jet ? 'lb' : 'gal'}</u></div>
          <div class="fuelbar"><i class="h-fuelb"></i></div></div>
        <div class="tile t-ap off"><label>AP</label><div class="big ap"><b class="h-ap">OFF</b></div><div class="sub h-ap2">—</div></div>
      </div>`;
    const $ = (c) => el.querySelector('.' + c);
    this.q = new Proxy({}, { get: (o, k) => (o[k] ||= $(k)) });
    // heading tape: 5° ticks, labels every 30°, three turns wide so it can scroll without wrapping
    const strip = el.querySelector('.tape-strip'), PX = 6; // px per degree
    let html = '';
    for (let d = -360; d <= 720; d += 5) {
      const a = ((d % 360) + 360) % 360, big = a % 30 === 0;
      const lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] ?? (big ? String(a / 10) : '');
      html += `<i class="${big ? 'big' : a % 10 === 0 ? 'mid' : ''}" style="left:${(d + 360) * PX}px">${lab ? `<span class="${'NESW'.includes(lab) ? 'card' : ''}">${lab}</span>` : ''}</i>`;
    }
    strip.innerHTML = html;
    this.strip = strip;
    this.PX = PX;
  }

  // four or six engines: a row for each wing, a bar for each engine
  _engines(v) {
    const h = v.length >> 1;
    if (this._ne !== v.length) {
      this._ne = v.length;
      [...this.el.querySelectorAll('.t-eng .hrow')].forEach((row, w) => { row.innerHTML = `<em style="min-width:20px">${w ? h + 1 : 1}-${w ? v.length : h}</em>` + '<div class="bar wide"><i></i></div>'.repeat(h); });
      this._eb = [...this.el.querySelectorAll('.t-eng .bar i')];
    }
    v.forEach((n, i) => { if (this._eb[i]) this._eb[i].style.width = clamp(n, 0, 105) / 1.05 + '%'; });
  }

  update(r, x) {
    const q = this.q, c = x.c;
    const set = (k, v) => { const e = q[k]; if (e && e.textContent !== v) e.textContent = v; };
    // tape
    const hdg = ((+r.heading || 0) % 360 + 360) % 360;
    this.strip.style.transform = `translateX(${-(hdg + 360) * this.PX}px)`;
    set('h-hdg', hdg3(hdg)); set('h-hdg2', hdg3(hdg));
    // speed / altitude
    set('h-ias', fmt(r.ias)); set('h-gs', fmt(r.gs));
    if (this.jet) set('h-mach', (+r.mach || 0).toFixed(2).replace(/^0/, '')); else set('h-tas', fmt(r.tas));
    set('h-alt', fmt(r.altitude));
    let vs = +r.vsi || 0;
    if (Math.abs(vs) < 50) vs = 0;
    set('h-vs', (vs > 0 ? '+' : '') + fmt(vs));
    set('h-vsa', vs > 150 ? '↑' : vs < -150 ? '↓' : '');
    q['h-vsa'].className = 'h-vsa ' + (vs > 150 ? 'up' : vs < -150 ? 'dn' : '');
    set('h-agl', fmt(Math.max(0, +r.agl || 0)));
    set('h-near', x.near ? `${x.near.id} ${x.near.dist.toFixed(1)} nm · ${hdg3(x.near.brg)}°` : '—');
    // engines
    if (this.jet) {
      const n1 = r.twinTurboprop ? r.torqueEach : r.turboprop ? [r.torque || 0, 0] : r.n1 || [0, 0]; // turboprop: torque bar
      const all = x.n1?.length > 2 ? x.n1 : r.engines?.length > 2 ? r.engines.map((e) => e.n1) : null; // (x.n1: civil page, one value per engine)
      if (all) this._engines([...all].map((v) => +v || 0));
      else { q['h-n1a'].style.width = clamp(n1[0], 0, 105) / 1.05 + '%'; q['h-n1b'].style.width = clamp(n1[1], 0, 105) / 1.05 + '%'; }
      if (r.singleEngine) q['h-n1b'].closest('.hrow').style.display = 'none';
      set('h-engtxt', `${r.singleEngine ? fmt(n1[0]) : `${fmt(n1[0])} / ${fmt(n1[1])}`} %${r.twinTurboprop ? ` · ${fmt(r.np)} rpm` : ''} · GAZ ${Math.round((c.throttle || 0) * 100)}%${x.rev ? ' · REV' : ''}`);
    } else {
      q['h-rpm'].style.width = clamp((r.rpm || 0) / 2700, 0, 1.1) * 90 + '%';
      set('h-engtxt', `${fmt(r.rpm)} rpm · GAZ ${Math.round((c.throttle || 0) * 100)}% · MIX ${Math.round((x.mixture ?? 1) * 100)}%`);
    }
    // configuration: gear lights (green down & locked, amber in transit, dark up), flap bar
    const gp = x.gearPos ?? 1, each = r.gear?.posEach || [gp, gp, gp];
    for (let i = 0; i < 3; i++) {
      const p = each[i] ?? gp;
      q['h-g' + i].className = 'gl ' + (!x.retract || p > 0.98 ? 'dn' : p < 0.02 ? 'up' : 'tr');
    }
    set('h-gear', !x.retract ? 'Sabit' : gp > 0.98 ? 'Aşağı' : gp < 0.02 ? 'Yukarı' : 'Hareket');
    q['h-flap'].style.width = clamp(x.flapFrac, 0, 1) * 100 + '%';
    if (x.flapLabel) { set('h-flapl', x.flapLabel[0]); set('h-flapt', x.flapLabel[1]); }
    else set('h-flapt', `${Math.round(x.flapDeg)}°${x.sb > 0.02 ? ' · SPLR' : ''}`);
    // fuel
    const fuel = this.jet ? r.fuelTotalLbs ?? 0 : (+(r.raw?.fuelLeft ?? r.fuelLeft) || 0) + (+(r.raw?.fuelRight ?? r.fuelRight) || 0);
    set('h-fuel', this.jet ? fmt(fuel) : fuel.toFixed(1));
    q['h-fuelb'].style.width = clamp(fuel / (x.fuelCap || 1), 0, 1) * 100 + '%';
    q['h-fuelb'].className = 'h-fuelb' + (fuel / (x.fuelCap || 1) < 0.15 ? ' low' : '');
    // autopilot
    const ap = r.ap || {};
    q['t-ap'].classList.toggle('off', !ap.on);
    set('h-ap', ap.on ? `${ap.lateral || 'ROL'} ${ap.vertical || ''}`.trim() : 'OFF');
    set('h-ap2', ap.on ? (ap.armed ? `ARM ${ap.armed}` : 'bağlı') : x.apHint || 'Shift+A / O');
    // warning / status chips
    const chips = [];
    const add = (t, k) => chips.push(`<span class="chip ${k}">${t}</span>`);
    if (r.stallWarning) add('STALL', 'red blink');
    if (x.overspeed) add('OVERSPEED', 'red blink');
    if (x.gearWarn) add('TAKIM AÇILMADI', 'red blink');
    if (x.rev) add('TERS İTKİ', 'amber');
    if (x.sb > 0.02) add(`SPOILER ${Math.round(x.sb * 100)}%`, 'amber');
    if (c.parkingBrake) add('PARK FRENİ', 'amber');
    if (!r.engineRunning) add(this.jet && !r.singleEngine ? 'MOTORLAR KAPALI' : 'MOTOR KAPALI', 'amber');
    if (x.paused) add('DURAKLATILDI', 'blue');
    const html = chips.join('');
    if (html !== this._chips) { this._chips = html; this.el.querySelector('.hud-warn').innerHTML = html; }
  }
}
