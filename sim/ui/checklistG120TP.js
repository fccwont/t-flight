// Grob G 120TP checklist (one M250-B17F, sim/systems/jet/TurbopropSystems.js). Same item format as checklist.js:
// [name, state, done(ctx), hint, guide id]; actions keyed "name|state". Guide ids = sim/aircraft/g120tp/g120tpCockpit.js.
// Speeds from the type certificate data sheet and the published flight test; not for real flight.
const pct = (v) => Math.round((v || 0) * 100);
const ng = (r) => +r.ng || +r.n1?.[0] || 0;
const run = (r) => !!r.engineRunning && ng(r) >= 50;
const down = (s) => s.gear?.handle !== 'UP';
const green = (r) => !!r.gear?.green?.every?.(Boolean);
const FL = ['UP', 'T/O', 'LDG'], fl = (fm) => FL[Math.round((fm.controls.flaps || 0) * 2)];
const inv = (r) => Math.abs(r.trueBank ?? r.bank) > 150;

export function g120tpLists(v = {}) {
  const vr = v.vr ?? 75, vref = v.vref ?? 80, vy = v.vy ?? 110;
  return [
    { name: 'Before Start', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya orta konsoldaki kırmızı kol', 'Parking brake'],
      ['Canopy', 'CLOSED', ({ sys }) => !(sys.canopyOpen?.() ?? false), 'U tuşu veya soldaki kırmızı kol', 'Canopy'],
      ['Battery', 'ON', ({ s }) => s.electrical.battery, 'Sağ alt paneldeki BAT şalteri', 'Battery'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS MASTER: motor çalışana kadar kapalı', 'Avionics'],
      ['Power lever', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'THROTTLE kolu tamamen geri (F)', 'Thrust levers'],
      ['Condition lever', 'CUTOFF', ({ s, r }) => !s.engine1?.fuel || run(r), 'Kırmızı CONDITION kolu geride', 'Fuel cutoff 1'],
      ['Gear lever', 'DOWN (3 green)', ({ s, r }) => down(s) && green(r), 'Tekerlek başlıklı kol (G): 3 yeşil ışık', 'Gear lever'],
      ['Fuel pump', 'ON', ({ s }) => s.fuel.pump, 'FUEL PUMP şalteri', 'Fuel pump'],
      ['Beacon', 'ON', ({ s }) => s.lights.beacon, 'Sol alt paneldeki BEACON şalteri', 'Beacon'],
    ] },
    { name: 'Engine Start', items: [
      ['Starter', 'PRESS', ({ r, mem }) => mem.e1start || run(r), 'IGN & START şalteri', 'Engine 1 start'],
      ['Condition lever', 'RUN (at 15 % Ng)', ({ s }) => !!s.engine1?.fuel, "Ng %15'i geçince CONDITION kolunu ileri", 'Fuel cutoff 1'],
      ['Engine', 'STABILIZED (Ng > 60 %)', ({ r }) => run(r) && ng(r) > 60, 'TOT tepe yapıp düşer, yağ basıncı yeşil (~30 sn)'],
      ['Generator', 'ON', ({ s }) => !!s.electrical.gen1, 'GEN şalteri', 'Gen 1'],
      ['Avionics', 'ON', ({ s }) => s.electrical.avionics, 'AVIONICS MASTER: harita, telsiz, otopilot', 'Avionics'],
    ] },
    { name: 'Before Taxi', items: [
      ['Pitot heat', 'ON', ({ s }) => s.pitotHeat, 'PITOT HEAT şalteri', 'Pitot heat'],
      ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'NAV şalteri', 'Nav lights'],
      ['Taxi light', 'ON', ({ s }) => s.lights.taxi, 'TAXI şalteri', 'Taxi light'],
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Sol ekranın altındaki BARO düğmesi', 'Altimeter setting'],
      ['Parking brake', 'RELEASE', ({ fm }) => !fm.controls.parkingBrake, 'V tuşu veya kırmızı kol', 'Parking brake'],
    ] },
    { name: 'Before Takeoff', items: [
      ['Flaps', 'T/O', ({ fm }) => Math.abs((fm.controls.flaps || 0) - 0.5) < 0.1, 'FLAPS kolu veya ] tuşu', 'Flaps'],
      ['Elevator trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.02 && fm.controls.trim < 0.25, 'Yeşil bölge: T burun yukarı, Y burun aşağı', 'Elevator trim'],
      ['Landing light', 'ON', ({ s }) => s.lights.landing, 'LANDING şalteri (veya L)', 'Landing lights'],
      ['Strobes', 'ON', ({ s }) => s.lights.strobe, 'STROBE şalteri', 'Strobe'],
      ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', 'Orta ekran: RAD sayfası → XPDR tuşu'],
      ['Parking brake', 'RELEASED', ({ fm }) => !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
    ] },
    { name: 'Takeoff & Climb', items: [
      ['Power lever', 'TAKEOFF (full)', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'R tuşunu basılı tut; burun sola çeker, sağ pedal (E)', 'Thrust levers'],
      ['Rotate', `${vr} KIAS`, ({ mem }) => mem.airborne],
      ['Gear lever', 'UP (below 135 KIAS)', ({ s, mem }) => mem.airborne && !down(s), 'Pozitif tırmanışta G tuşu', 'Gear lever'],
      ['Flaps', 'UP (above 90 KIAS)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.01, '[ tuşu', 'Flaps'],
      ['Torque', '84 % (max continuous)', ({ r, mem }) => mem.airborne && r.torque < 86, 'Tam güç en çok 5 dakika', 'Thrust levers'],
      ['Climb speed', `${vy} KIAS`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vy) < 10],
    ] },
    { name: 'Aerobatics', items: [
      ['Altitude', 'above 5000 ft AGL', ({ r }) => r.agl * 3.28084 > 5000, 'Viril 3 tur ~3300 ft kaybettirir'],
      ['Flaps', 'UP', ({ fm }) => fm.controls.flaps < 0.01, '+6 / −4 g yalnız flap yukarıda', 'Flaps'],
      ['Gear', 'UP', ({ s }) => !down(s), 'G tuşu', 'Gear lever'],
      ['Loop', '160-180 KIAS, 4 g', ({ mem }) => mem.loop, 'Düz uçuştan tekerleği sabit çek (S), tepede hafif gevşet'],
      ['Roll', '160 KIAS, nose +10°', ({ mem }) => mem.roll, 'Burun 10° yukarı, tam aileron (A / D)'],
      ['Inverted', '10 s', ({ mem }) => mem.invT > 10, 'Yarım tonodan sonra burnu W ile ufukta tut'],
      ['Spin', '80 KIAS, idle, full aft, full rudder', ({ mem }) => mem.spin, 'Gaz rölanti, S sonuna kadar + tam Q veya E'],
      ['Spin recovery', 'opposite rudder, stick forward', ({ mem, r }) => mem.spin && Math.abs(r.turnRate || 0) < 5 && r.ias > 90, 'Ters pedal, W ile orta-ileri, sonra yumuşak çıkış'],
    ] },
    { name: 'Approach & Landing', items: [
      ['Gear lever', 'DOWN (below 180 KIAS)', ({ s, r }) => down(s) && green(r), 'G tuşu, üç yeşil', 'Gear lever'],
      ['Flaps', 'T/O (120 KIAS)', ({ fm }) => fm.controls.flaps > 0.4, '] tuşu (150 kt altında)', 'Flaps'],
      ['Base', '100 KIAS', ({ r }) => r.ias < 106],
      ['Flaps', 'LDG', ({ fm }) => fm.controls.flaps > 0.95, '] tuşu (113 kt altında)', 'Flaps'],
      ['Airspeed', `Vref (${vref} KIAS)`, ({ r }) => Math.abs(r.ias - vref) < 7],
    ] },
    { name: 'Shutdown', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya kırmızı kol', 'Parking brake'],
      ['Power lever', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'THROTTLE tamamen geri (F)', 'Thrust levers'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS MASTER', 'Avionics'],
      ['Exterior lights', 'OFF', ({ s }) => !s.lights.landing && !s.lights.taxi && !s.lights.strobe],
      ['Condition lever', 'CUTOFF', ({ s }) => !s.engine1?.fuel, 'Kırmızı kol geri', 'Fuel cutoff 1'],
      ['Generator', 'OFF', ({ s }) => !s.electrical.gen1, 'GEN şalteri', 'Gen 1'],
      ['Battery', 'OFF', ({ s }) => !s.electrical.battery, 'BAT şalteri', 'Battery'],
    ] },
  ];
}

export function g120tpActions(v = {}) {
  const vr = v.vr ?? 75, vref = v.vref ?? 80, vy = v.vy ?? 110, on = 'Tıkla → ON', off = 'Tıkla → OFF', kt = (r) => Math.round(r.ias);
  const A = { 'Parking brake|SET': () => 'V → çek', 'Parking brake|RELEASE': () => 'V → bırak', 'Parking brake|RELEASED': () => 'V → bırak', 'Avionics|OFF': () => off, 'Battery|OFF': () => off, 'Generator|OFF': () => off };
  for (const k of ['Battery', 'Beacon', 'Generator', 'Nav lights', 'Taxi light', 'Landing light', 'Strobes', 'Fuel pump', 'Pitot heat', 'Avionics']) A[k + '|ON'] = () => on;
  return Object.assign(A, {
    'Canopy|CLOSED': () => 'U → kapat', 'Power lever|IDLE': ({ s }) => `Güç %${pct(s.engine.throttle)} → %0 (F)`, 'Power lever|TAKEOFF (full)': ({ s }) => `Güç %${pct(s.engine.throttle)} → %100 (R basılı)`,
    'Condition lever|CUTOFF': () => 'Tıkla → CUTOFF', 'Condition lever|RUN (at 15 % Ng)': ({ r }) => (ng(r) < 15 ? `Ng %${Math.round(ng(r))}: %15'i geçince → RUN` : 'Şimdi → RUN (tıkla)'),
    'Starter|PRESS': ({ s, r }) => (!s.electrical.battery ? 'Önce batarya ON' : r.engines?.[0]?.startFail === 'power' ? 'Marş için güç yok (batarya)' : 'IGN & START → tıkla'),
    'Engine|STABILIZED (Ng > 60 %)': ({ r }) => `Bekle… Ng %${Math.round(ng(r))} · TOT ${Math.round(+r.tot || 0)}°C`,
    'Gear lever|DOWN (3 green)': ({ s, r }) => (!down(s) ? 'Kolu indir (G)' : r.powered === false ? 'Batarya ON → 3 yeşil' : 'Bekle… takım iniyor'), 'Gear lever|DOWN (below 180 KIAS)': ({ r, s }) => (r.ias > 180 ? `${kt(r)} → 180 kt` : down(s) ? 'Bekle… takım iniyor' : 'Kolu indir (G)'),
    'Gear lever|UP (below 135 KIAS)': ({ r, fm }) => (fm.onGround ? 'Önce kalkış' : r.vsi > 100 ? 'Kolu kaldır (G)' : 'Pozitif tırmanışı bekle'), 'Gear|UP': () => 'Kolu kaldır (G)',
    'Altimeter|SET': ({ r }) => `${Math.round(r.altitude)} → ${Math.round(r.fieldElevFt || 0)} ft`, 'Transponder|ALT': ({ s }) => `${s.xpdr.mode} → ALT`,
    'Flaps|T/O': ({ fm }) => `Flap ${fl(fm)} → T/O ( ] )`, 'Flaps|T/O (120 KIAS)': ({ fm, r }) => (r.ias > 150 ? `${kt(r)} → 150 kt` : `Flap ${fl(fm)} → T/O ( ] )`), 'Flaps|LDG': ({ fm, r }) => (r.ias > 113 ? `${kt(r)} → 113 kt` : `Flap ${fl(fm)} → LDG ( ] )`), 'Flaps|UP': () => 'Flap → UP ( [ )', 'Flaps|UP (above 90 KIAS)': ({ r }) => (r.ias < 90 ? `${kt(r)} kt: 90'ı bekle` : 'Flap → UP ( [ )'),
    'Elevator trim|TAKEOFF': ({ fm }) => `Trim ${pct(fm.controls.trim)} → 10 (${fm.controls.trim < 0.1 ? 'T' : 'Y'})`, 'Torque|84 % (max continuous)': ({ r }) => `Tork %${Math.round(r.torque || 0)} → %84 (F)`,
    [`Rotate|${vr} KIAS`]: ({ r }) => `${kt(r)} kt… ${vr}'te burnu yavaşça kaldır (S)`, [`Climb speed|${vy} KIAS`]: ({ r }) => `${kt(r)} → ${vy} kt`, 'Base|100 KIAS': ({ r }) => `${kt(r)} → 100 kt`, [`Airspeed|Vref (${vref} KIAS)`]: ({ r }) => `${kt(r)} → ${vref} kt`,
    'Altitude|above 5000 ft AGL': ({ r }) => `${Math.round((r.agl * 3.28084) / 100) * 100} → 5000 ft AGL`, 'Loop|160-180 KIAS, 4 g': ({ r }) => `${kt(r)} kt · ${(r.gload || 1).toFixed(1)} g`, 'Roll|160 KIAS, nose +10°': ({ r }) => `${kt(r)} kt · burun ${Math.round(r.truePitch || 0)}°`, 'Inverted|10 s': ({ mem }) => `${Math.floor(mem.invT || 0)} / 10 sn`,
    'Spin|80 KIAS, idle, full aft, full rudder': ({ r }) => `${kt(r)} → 80 kt, gaz rölanti, S + Q / E`, 'Spin recovery|opposite rudder, stick forward': () => 'Ters pedal + W; dönüş durunca ortala, yumuşak çek', 'Exterior lights|OFF': () => 'LANDING, TAXI, STROBE → OFF',
  });
}

// aerobatic figures flown (remembered for the Aerobatics page)
export function g120tpTrack(m, r, fm, dt = 1 / 60) {
  if (fm.onGround) { m.fig = null; return; }
  const F = (m.fig ||= { a: 0, b: 0, y: 0 }), k = dt * 57.3, fade = Math.exp(-dt / 12);
  F.a = Math.abs(fm.w[0]) > 0.12 && Math.abs(fm.w[2]) < 0.6 ? F.a + fm.w[0] * k : F.a * Math.exp(-dt / 2); if (F.a > 330) m.loop = true;
  F.b = Math.abs(fm.w[2]) > 0.4 && Math.abs(fm.w[1]) < 0.8 ? F.b + fm.w[2] * k : F.b * Math.exp(-dt / 2); if (Math.abs(F.b) > 330) m.roll = true;
  if (inv(r)) m.invT = (m.invT || 0) + dt;
  const sp = fm.extMoment ? Math.hypot(...fm.w) : 0; F.y = sp > 1.2 ? F.y + sp * k : F.y * fade; if (F.y > 400) m.spin = true;
}
