// Cirrus Vision SF50 checklist (single FJ33, sim/systems/jet/SingleJetSystems.js). Same item format as checklist.js:
// [name, state, done(ctx), hint, guide id]; actions keyed "name|state". Guide ids = sim/aircraft/sf50/sf50Cockpit.js.
const pct = (v) => Math.round((v || 0) * 100);
const run = (r) => !!r.engineRunning && (+r.n2?.[0] || 0) >= 45;
const down = (s) => s.gear?.handle !== 'UP';
const green = (r) => !!r.gear?.green?.every?.(Boolean);
const FL = ['UP', '%50', '%100'], fl = (fm) => FL[Math.round((fm.controls.flaps || 0) * 2)];

export function sf50Lists(v = {}) {
  const vr = v.vr ?? 90, vref = v.vref ?? 87;
  return [
    { name: 'Before Start', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya orta konsolun sağındaki PARK BRAKE düğmesi', 'Parking brake'],
      ['Battery', 'ON', ({ s }) => s.electrical.battery, 'Sol ekranın altındaki şalter sırası: BAT', 'Battery'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS şalteri: motor çalışana kadar kapalı', 'Avionics'],
      ['Thrust lever', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Orta konsoldaki gaz kolu: tamamen geri (F)', 'Thrust levers'],
      ['Gear lever', 'DOWN (3 green)', ({ s, r }) => down(s) && green(r), 'Tekerlek başlıklı kol (G): 3 yeşil ışık', 'Gear lever'],
      ['CAPS handle', 'STOWED', ({ s }) => !s.caps, 'Tavandaki kırmızı paraşüt kolu yerinde', 'CAPS'],
      ['Beacon', 'ON', ({ s }) => s.lights.beacon, 'BCN şalteri (şalter sırasının sağ altı)', 'Beacon'],
    ] },
    { name: 'Engine Start', items: [
      ['Engine start', 'PRESS', ({ r, mem }) => mem.e1start || run(r), 'Orta konsoldaki motor düğmesinin sağ yarısı: START', 'Engine 1 start'],
      ['Engine knob', 'RUN (at 10 % N2)', ({ s }) => !!s.engine1?.fuel, "Düğmenin sol yarısı: STOP → RUN (N2 %10'u geçince)", 'Fuel cutoff 1'],
      ['Engine', 'STABILIZED (N2 > 50 %)', ({ r }) => run(r) && +r.n2[0] > 50, 'N1 ~%31, ITT düşüyor, yağ basıncı yeşil'],
      ['Gen 1', 'ON', ({ s }) => !!s.electrical.gen1, 'GEN 1 şalteri', 'Gen 1'],
      ['Gen 2', 'ON', ({ s }) => !!s.electrical.gen2, 'GEN 2 şalteri (yedek alternatör)', 'Gen 2'],
      ['Avionics', 'ON', ({ s }) => s.electrical.avionics, 'AVIONICS şalteri: harita, telsiz, dokunmatik ekranlar', 'Avionics'],
    ] },
    { name: 'Before Taxi', items: [
      ['Pitot heat', 'ON', ({ s }) => s.pitotHeat, 'PROBE HEAT şalteri', 'Pitot heat'],
      ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'NAV şalteri', 'Nav lights'],
      ['Taxi light', 'ON', ({ s }) => s.lights.taxi, 'TAXI şalteri', 'Taxi light'],
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Soldaki dokunmatik ekranın yanındaki düğme', 'Altimeter setting'],
      ['Parking brake', 'RELEASE', ({ fm }) => !fm.controls.parkingBrake, 'V tuşu veya PARK BRAKE düğmesi', 'Parking brake'],
    ] },
    { name: 'Before Takeoff', items: [
      ['Flaps', '50 %', ({ fm }) => Math.abs((fm.controls.flaps || 0) - 0.5) < 0.1, 'Flap kolu veya ] tuşu: %50', 'Flaps'],
      ['Elevator trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > 0.15 && fm.controls.trim < 0.6, 'T burun yukarı, Y burun aşağı', 'Elevator trim'],
      ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'LAND şalteri (veya L)', 'Landing lights'],
      ['Strobes', 'ON', ({ s }) => s.lights.strobe, 'STROBE şalteri', 'Strobe'],
      ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', 'Soldaki dokunmatik ekran: Transponder → ALT'],
      ['Parking brake', 'RELEASED', ({ fm }) => !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
    ] },
    { name: 'Takeoff & Climb', items: [
      ['Thrust lever', 'TAKEOFF (full)', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'R tuşunu basılı tut', 'Thrust levers'],
      ['Rotate', `${vr} KIAS`, ({ mem }) => mem.airborne],
      ['Gear lever', 'UP (positive rate)', ({ s, mem }) => mem.airborne && !down(s), 'Pozitif tırmanışta G tuşu', 'Gear lever'],
      ['Flaps', 'UP (above 115 KIAS)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.01, '[ tuşu', 'Flaps'],
      ['Climb speed', `${v.vy ?? 160} KIAS`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - (v.vy ?? 160)) < 12],
    ] },
    { name: 'Approach', items: [
      ['Airspeed', 'below 190 KIAS', ({ r }) => r.ias < 190],
      ['Flaps', '50 %', ({ fm }) => fm.controls.flaps > 0.4, '] tuşu: %50 (190 kt altında)', 'Flaps'],
      ['Gear lever', 'DOWN', ({ s }) => down(s), 'G tuşu (210 kt altında)', 'Gear lever'],
      ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'LAND şalteri (veya L)', 'Landing lights'],
    ] },
    { name: 'Landing', items: [
      ['Gear', '3 GREEN', ({ s, r }) => down(s) && green(r), 'Üç yeşil ışık', 'Gear lever'],
      ['Flaps', '100 %', ({ fm }) => fm.controls.flaps > 0.95, '] tuşu: %100 (150 kt altında)', 'Flaps'],
      ['Autopilot', 'OFF', ({ r }) => !r.ap?.on, 'Yan kumandanın üstündeki düğme (AP DISC)', 'AP disconnect'],
      ['Airspeed', `Vref (${vref} KIAS)`, ({ r }) => Math.abs(r.ias - vref) < 8],
    ] },
    { name: 'Shutdown', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya PARK BRAKE düğmesi', 'Parking brake'],
      ['Thrust lever', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Gaz kolu tamamen geri (F)', 'Thrust levers'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS şalteri', 'Avionics'],
      ['Exterior lights', 'OFF', ({ s }) => !s.lights.landing && !s.lights.taxi && !s.lights.strobe],
      ['Engine knob', 'STOP', ({ s }) => !s.engine1?.fuel, 'Motor düğmesinin sol yarısı: STOP', 'Fuel cutoff 1'],
      ['Generators', 'OFF', ({ s }) => !s.electrical.gen1 && !s.electrical.gen2, 'GEN 1 ve GEN 2', 'Gen 1'],
      ['Battery', 'OFF', ({ s }) => !s.electrical.battery, 'BAT şalteri', 'Battery'],
    ] },
  ];
}

export function sf50Actions(v = {}) {
  const vr = v.vr ?? 90, vref = v.vref ?? 87, vy = v.vy ?? 160, on = 'Tıkla → ON', off = 'Tıkla → OFF', n2 = (r) => Math.round(+r.n2?.[0] || 0);
  const A = { 'Parking brake|SET': () => 'V → çek', 'Parking brake|RELEASE': () => 'V → bırak', 'Parking brake|RELEASED': () => 'V → bırak', 'Avionics|OFF': () => off, 'Battery|OFF': () => off, 'Pitot heat|ON': () => on, 'Avionics|ON': () => on };
  for (const k of ['Battery', 'Beacon', 'Gen 1', 'Gen 2', 'Nav lights', 'Taxi light', 'Landing lights', 'Strobes']) A[k + '|ON'] = () => on;
  return Object.assign(A, {
    'Thrust lever|IDLE': ({ s }) => `Gaz %${pct(s.engine.throttle)} → %0 (F)`, 'Thrust lever|TAKEOFF (full)': ({ s }) => `Gaz %${pct(s.engine.throttle)} → %100 (R basılı)`,
    'Gear lever|DOWN (3 green)': ({ s, r }) => (!down(s) ? 'Kolu indir (G)' : r.powered === false ? 'Batarya ON → 3 yeşil' : 'Bekle… takım iniyor'), 'Gear lever|DOWN': () => 'Kolu indir (G)', 'Gear lever|UP (positive rate)': ({ r, fm }) => (fm.onGround ? 'Önce kalkış' : r.vsi > 100 ? 'Kolu kaldır (G)' : 'Pozitif tırmanışı bekle'),
    'Engine start|PRESS': ({ s, r }) => (!s.electrical.battery ? 'Önce batarya ON' : r.engines?.[0]?.startFail === 'power' ? 'Marş için güç yok (batarya)' : "START'a bas"),
    'Engine knob|RUN (at 10 % N2)': ({ r }) => (n2(r) < 10 ? `N2 %${n2(r)}: %10'u geçince → RUN` : 'Şimdi → RUN (tıkla)'), 'Engine|STABILIZED (N2 > 50 %)': ({ r }) => `Bekle… N2 %${n2(r)} · ITT ${Math.round(+r.itt?.[0] || 0)}°C`, 'Engine knob|STOP': () => 'Tıkla → STOP',
    'Altimeter|SET': ({ r }) => `${Math.round(r.altitude)} → ${Math.round(r.fieldElevFt || 0)} ft`, 'Transponder|ALT': ({ s }) => `${s.xpdr.mode} → ALT`,
    'Flaps|50 %': ({ fm }) => `Flap ${fl(fm)} → %50 ( ] )`, 'Flaps|100 %': ({ fm }) => `Flap ${fl(fm)} → %100 ( ] )`, 'Flaps|UP (above 115 KIAS)': ({ r }) => (r.ias < 115 ? `${Math.round(r.ias)} kt: 115'i bekle` : 'Flap → UP ( [ )'),
    'Elevator trim|TAKEOFF': ({ fm }) => `Trim ${pct(fm.controls.trim)} → 40 (${fm.controls.trim < 0.4 ? 'T' : 'Y'})`,
    [`Rotate|${vr} KIAS`]: ({ r }) => `${Math.round(r.ias)} kt… ${vr}'da burnu yavaşça kaldır (S)`, [`Climb speed|${vy} KIAS`]: ({ r }) => `${Math.round(r.ias)} → ${vy} kt`, 'Airspeed|below 190 KIAS': ({ r }) => `${Math.round(r.ias)} → 190 kt`, [`Airspeed|Vref (${vref} KIAS)`]: ({ r }) => `${Math.round(r.ias)} → ${vref} kt`,
    'CAPS handle|STOWED': () => 'Paraşüt açılmış: uçuşu yeniden başlat', 'Gear|3 GREEN': ({ s }) => (down(s) ? 'Bekle… takım iniyor' : 'Kolu indir (G)'),
    'Autopilot|OFF': () => 'AP DISC düğmesi veya Shift+A', 'Exterior lights|OFF': () => 'LAND, TAXI, STROBE → OFF', 'Generators|OFF': () => 'GEN 1, GEN 2 → OFF',
  });
}
