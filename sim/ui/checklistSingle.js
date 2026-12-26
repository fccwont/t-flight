// Checklists of the light piston singles: Cirrus SR22 and Piper PA-18. Same item format as checklist.js: [challenge, response,
// done(ctx), hint, guide]. Guides are control ids of sr22Cockpit.js / pa18Cockpit.js. Condensed; not for real flight.
const N = (v) => Math.round(v);
const both = ({ s }) => s.engine.magnetos === 3;

export function sr22Lists(v) {
  const vr = v.vr ?? 70, vy = v.vy ?? 101, vref = v.vref ?? 78;
  return [
    { name: 'Before Start', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya konsolun önündeki PARK BRAKE düğmesi', 'Parking brake'],
      ['Battery 1 + 2', 'ON', ({ s }) => s.electrical.battery, 'Alt şalter sırasındaki BAT', 'Battery'],
      ['Avionics', 'OFF', ({ s, r }) => !s.electrical.avionics || r.engineRunning, 'AVIONICS şalteri motor çalışana kadar kapalı', 'Avionics'],
      ['Fuel selector', 'LEFT or RIGHT', ({ s }) => s.fuel.selector !== 'OFF', 'Konsoldaki seçici: daha dolu depo', 'Fuel selector'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı kol tam ileri (Shift+R)', 'Mixture'],
      ['Throttle', '1/4 INCH', ({ s, r }) => s.engine.throttle < 0.3 || r.engineRunning, 'Gaz kolu neredeyse kapalı', 'Throttle'],
      ['Strobes', 'ON', ({ s }) => s.lights.strobe, 'STROBE şalteri', 'STROBE'],
    ] },
    { name: 'Engine Start', items: [
      ['Fuel pump', 'ON (prime)', ({ s, r }) => s.engine.pump || r.engineRunning, 'Konsoldaki BOOST pompası: 2-3 sn basınç ver', 'Fuel pump'],
      ['Ignition', 'START', ({ r }) => r.engineRunning, "Anahtar BOTH'ta iken sağ yarısını basılı tut", 'Ignition'],
      ['Oil pressure', 'IN GREEN (30 s)', ({ r }) => r.engineRunning && r.oilPress > 25, "MFD'nin sol şeridi: OIL PSI yeşil olmalı"],
      ['Fuel pump', 'OFF', ({ s, r, mem }) => mem.airborne || (r.engineRunning && !s.engine.pump), 'Motor düzgün çalışınca pompayı kapat', 'Fuel pump'],
      ['Alternators', 'ON', ({ s }) => s.electrical.gen1 && s.electrical.gen2, 'ALT şalteri', 'Alternator'],
      ['Avionics', 'ON', ({ s }) => s.electrical.avionics, 'AVIONICS şalteri: telsizler, harita ve otopilot', 'Avionics'],
    ] },
    { name: 'Before Taxi', items: [
      ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'NAV şalteri', 'NAV'],
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'PFD sağındaki BARO halkası', 'Altimeter setting'],
      ['Transponder', 'SBY / ON', ({ s }) => s.xpdr.mode !== 'OFF', 'PFD altındaki XPDR tuşu', 'PFD XPDR'],
      ['Parking brake', 'RELEASE', ({ fm, mem }) => mem.airborne || !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
    ] },
    { name: 'Run-up', items: [
      ['Magneto check', '1700 rpm · R / L', ({ mem }) => mem.airborne || mem.magChk === 3, 'Fren çekili, 1700 dev/dk: anahtarı R, sonra L, sonra BOTH yap; düşüş en çok 150 dev/dk', 'Ignition'],
      ['Ignition', 'BOTH', both, 'Anahtar BOTH konumunda', 'Ignition'],
      ['CAPS handle', 'LOCATE', ({ mem, r }) => mem.capsSeen || mem.airborne || r.caps, 'Tavandaki kırmızı kol: fareyle üstüne gel. 133 kt ve altında, tercihen yerden 500 ft üstünde kullanılır', 'CAPS'],
    ] },
    { name: 'Before Takeoff', items: [
      ['Flaps', '50 %', ({ fm }) => Math.abs(fm.controls.flaps - 0.5) < 0.1, 'Flap kolu ([ ve ] tuşları)', 'Flaps'],
      ['Elevator trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.05 && fm.controls.trim < 0.4, 'T burun yukarı, Y burun aşağı', 'Elevator trim'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı kol tam ileri', 'Mixture'],
      ['Fuel pump', 'ON', ({ s, mem }) => mem.airborne || s.engine.pump, 'Kalkışta, tırmanışta ve inişte açık', 'Fuel pump'],
      ['Pitot heat', 'ON', ({ s }) => s.pitotHeat, 'ICE PROTECT / PITOT HEAT şalteri', 'Pitot heat'],
      ['Landing light', 'ON', ({ s, mem }) => mem.airborne || s.lights.landing, 'LAND şalteri (L tuşu)', 'LAND'],
      ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', 'PFD altındaki XPDR tuşu', 'PFD XPDR'],
    ] },
    { name: 'Takeoff & Climb', items: [
      ['Power', 'FULL · 2700 rpm', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'R tuşunu basılı tut; pervane sola çeker, sağ rudder ver', 'Throttle'],
      ['Rotate', `${vr} KIAS`, ({ mem }) => mem.airborne, 'Lövyeyi yumuşakça çek'],
      ['Flaps', 'UP (above 80 KIAS)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.02, '[ tuşu', 'Flaps'],
      ['Climb speed', `${vy} KIAS (Vy)`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vy) < 12],
    ] },
    { name: 'Cruise', items: [
      ['Power', '55 – 75 %', ({ r, mem }) => mem.airborne && r.pctPower < 82, 'Gazı geri al: % GÜÇ göstergesi PFD ve MFD solunda', 'Throttle'],
      ['Mixture', 'LEAN', ({ s, mem }) => mem.airborne && s.engine.mixture < 0.92, 'MFD ENGINE sayfası, LEAN tuşu: en yüksek EGT değerini bul (Shift+F fakirleştirir)', 'Mixture'],
      ['Fuel pump', 'OFF', ({ s, mem }) => mem.airborne && !s.engine.pump, 'Seyirde kapalı', 'Fuel pump'],
      ['Fuel balance', 'CHECK', ({ r, mem }) => mem.airborne && Math.abs(r.fuelLeft - r.fuelRight) < 10, 'Fark 10 galonu geçmesin: seçiciyi değiştir', 'Fuel selector'],
    ] },
    { name: 'Landing', items: [
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı kol ileri', 'Mixture'],
      ['Fuel pump', 'ON', ({ s }) => s.engine.pump, 'Konsoldaki BOOST pompası', 'Fuel pump'],
      ['Flaps', '100 % (below 104 KIAS)', ({ fm }) => fm.controls.flaps > 0.95, '119 kt altında %50, 104 kt altında %100', 'Flaps'],
      ['Autopilot', 'OFF', ({ r }) => !r.ap?.on, 'Z tuşu', 'AP AP'],
      ['Airspeed', `${vref} KIAS`, ({ r }) => Math.abs(r.ias - vref) < 7],
    ] },
    { name: 'CAPS', items: [
      ['Airspeed', '133 KIAS or less', ({ r }) => r.ias <= 135],
      ['Mixture', 'CUTOFF', ({ s }) => s.engine.mixture < 0.05, 'Zaman varsa', 'Mixture'],
      ['CAPS handle', 'PULL', ({ r }) => r.caps, 'Kırmızı kola iki kez tıkla: uçak yaklaşık 1700 ft/dk ile iner', 'CAPS'],
    ] },
    { name: 'Shutdown', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Throttle', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Gaz geride (F)', 'Throttle'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS şalteri', 'Avionics'],
      ['Mixture', 'CUTOFF', ({ s }) => s.engine.mixture < 0.05, 'Kırmızı kol en geride', 'Mixture'],
      ['Ignition', 'OFF', ({ s, r }) => s.engine.magnetos === 0 && !r.engineRunning, 'Anahtar OFF', 'Ignition'],
      ['Alternators', 'OFF', ({ s }) => !s.electrical.gen1, 'ALT şalteri', 'Alternator'],
      ['Battery 1 + 2', 'OFF', ({ s }) => !s.electrical.battery, 'BAT şalteri', 'Battery'],
    ] },
  ];
}

export function singleActions(v) {
  const A = {}, key = ({ s }) => `Anahtar ${['OFF', 'R', 'L', 'BOTH', 'START'][s.engine.magnetos] ?? '?'}`;
  A['Ignition|START'] = ({ s, r }) => (!s.electrical.battery ? 'Önce batarya' : s.fuel.selector === 'OFF' ? 'Önce yakıt seçici' : !(s.engine.mixture > 0.5) ? 'Önce karışım' : `Marş · ${N(r.rpm || 0)} rpm`);
  A['Ignition|BOTH'] = A['Ignition|OFF'] = key;
  for (const k of ['Oil pressure|IN GREEN (30 s)']) A[k] = ({ r }) => `${N(r.oilPress || 0)} psi`;
  for (const k of ['FULL RICH', 'LEAN', 'CUTOFF']) A['Mixture|' + k] = ({ s }) => `%${N(s.engine.mixture * 100)}`;
  A['Magneto check|1700 rpm · R / L'] = ({ r, mem }) => `${N(r.rpm || 0)} rpm · R ${(mem.magChk || 0) & 1 ? 'tamam' : '—'}, L ${(mem.magChk || 0) & 2 ? 'tamam' : '—'}`;
  A['Power|55 – 75 %'] = ({ r }) => `%${N(r.pctPower || 0)} · ${N(r.rpm || 0)} rpm · ${(r.fuelFlow || 0).toFixed(1)} gph`;
  A['Master switch|ON'] = A['Master switch|OFF'] = ({ s }) => (s.electrical.battery ? 'ON' : 'OFF');
  A['Power|2300 – 2500 rpm'] = A['Power|FULL'] = ({ r }) => `${N(r.rpm || 0)} rpm`;
  A['Tail|LET IT RISE'] = ({ r }) => `${N(r.ias)} kt · burun ${N(r.truePitch)}°`;
  A[`Rotate|${v.vr ?? 70} KIAS`] = ({ r }) => `${N(r.ias)} kt`;
  for (const k of ['50 %', '100 % (below 104 KIAS)', 'UP (above 80 KIAS)']) A['Flaps|' + k] = ({ fm }) => `Şu an %${N((fm.flap || 0) * 100)}`;
  return A;
}

// kept in the checklist memory: airborne, altimeter set, magneto check (bit 1 = R, 2 = L), CAPS handle looked at
export function singleTrack(m, r, s, fm) {
  if (!fm.onGround && r.agl > 10) m.airborne = true;
  if (Math.abs((s.altimeter?.baro ?? 29.92) - 29.92) > 0.005) m.altSet = true;
  if (r.engineRunning && r.rpm > 1300) { if (s.engine.magnetos === 1) m.magChk = (m.magChk || 0) | 1; if (s.engine.magnetos === 2) m.magChk = (m.magChk || 0) | 2; }
  if ((fm.controls.pitch || 0) > 0.4) m.stickBack = true;
  if (s.engine.carbHeat && r.engineRunning) m.carbChk = true;
  if (r.engineRunning || fm.primeSeen) m.primed = true;
  if (/CAPS/.test(document.getElementById('tip')?.textContent || '')) m.capsSeen = true;
}

export function pa18Lists(v) {
  const vr = v.vr ?? 38, vy = v.vy ?? 65, vref = v.vref ?? 52, back = 'Kuyruk tekerlekli uçak: yerde ve frende lövye hep geride';
  return [
    { name: 'Before Start', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya panelin altındaki el freni kolu', 'Parking brake'],
      ['Fuel selector', 'LEFT or RIGHT', ({ s }) => s.fuel.selector !== 'OFF', 'Sol duvardaki kırmızı ibre: daha dolu depo', 'Fuel selector'],
      ['Fuel gauges', 'CHECK', ({ r }) => r.fuelTotalGal > 3, 'Kanat köklerindeki iki cam tüp'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı MIXTURE düğmesi tam içeri (Shift+R)', 'Mixture'],
      ['Carb heat', 'COLD', ({ s }) => !s.engine.carbHeat, 'CARB HEAT düğmesi içeride', 'Carb heat'],
      ['Throttle', '1/4 INCH', ({ s, r }) => s.engine.throttle < 0.3 || r.engineRunning, 'Sol duvardaki kol neredeyse kapalı', 'Throttle'],
    ] },
    { name: 'Engine Start', items: [
      ['Master switch', 'ON', ({ s }) => s.electrical.battery, 'Panelin sağındaki şalter sırası: MASTER', 'Master'],
      ['Primer', '3 – 4 STROKES', ({ r, mem }) => r.engineRunning || mem.primed, 'PRIMER düğmesine 3-4 kez tıkla; sıcak motorda gerekmez', 'Primer'],
      ['Ignition', 'START', ({ r }) => r.engineRunning, "Anahtar BOTH'ta iken sağ yarısını basılı tut", 'Ignition'],
      ['Oil pressure', 'IN GREEN (30 s)', ({ r }) => r.engineRunning && r.oilPress > 25, 'Paneldeki birleşik yağ göstergesi'],
      ['Avionics', 'ON', ({ s }) => s.electrical.avionics, 'MASTER yanındaki AVION şalteri: telsizler açılır', 'Avionics'],
    ] },
    { name: 'Taxi', items: [
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Altimetrenin sol altındaki düğme', 'Altimeter setting'],
      ['Transponder', 'SBY / ON', ({ s }) => s.xpdr.mode !== 'OFF', 'KT 76A mod düğmesi', 'XPDR mode'],
      ['Parking brake', 'RELEASE', ({ fm, mem }) => mem.airborne || !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Stick', 'HOLD BACK', ({ fm, mem }) => mem.airborne || mem.stickBack || (fm.controls.pitch || 0) > 0.4, back],
    ] },
    { name: 'Run-up', items: [
      ['Magneto check', '1700 rpm · R / L', ({ mem }) => mem.airborne || mem.magChk === 3, 'Fren çekili, 1700 dev/dk: anahtarı R, sonra L, sonra BOTH yap', 'Ignition'],
      ['Ignition', 'BOTH', both, 'Anahtar BOTH konumunda', 'Ignition'],
      ['Carb heat', 'CHECK, then COLD', ({ s, mem }) => mem.airborne || (mem.carbChk && !s.engine.carbHeat), 'Çek: devir 100 kadar düşer. Sonra geri it', 'Carb heat'],
    ] },
    { name: 'Before Takeoff', items: [
      ['Flaps', '0 – 36°', ({ fm, mem }) => mem.airborne || fm.controls.flaps < 0.8, 'Kısa pistte 36° ( ] tuşu iki kez)', 'Flaps'],
      ['Elevator trim', 'NEUTRAL', ({ fm }) => Math.abs(fm.controls.trim || 0) < 0.25, 'Sol duvardaki trim kolu (T / Y)', 'Elevator trim'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Düğme tam içeri', 'Mixture'],
      ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', 'KT 76A mod düğmesi', 'XPDR mode'],
    ] },
    { name: 'Takeoff & Climb', items: [
      ['Power', 'FULL', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'R tuşunu basılı tut; burun sola kaçar, sağ rudder ver', 'Throttle'],
      ['Tail', 'LET IT RISE', ({ r, mem }) => mem.airborne || (r.ias > 20 && r.truePitch < 9), 'Lövyeyi biraz bırak: kuyruk 25-30 kt civarında kalkar'],
      ['Lift off', `${vr} KIAS`, ({ mem }) => mem.airborne, 'Lövyeyi yumuşakça çek'],
      ['Flaps', 'UP (above 55 KIAS)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.02, '[ tuşu', 'Flaps'],
      ['Climb speed', `${vy} KIAS (Vy)`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vy) < 9],
    ] },
    { name: 'Cruise', items: [
      ['Power', '2300 – 2500 rpm', ({ r, mem }) => mem.airborne && r.rpm > 2200 && r.rpm < 2560, 'Gazı geri al: devir saati üst sıranın sağ ucunda', 'Throttle'],
      ['Mixture', 'LEAN', ({ s, r, mem }) => mem.airborne && (s.engine.mixture < 0.95 || r.altitude < 3000), '3000 ft üstünde devir en yüksek olana dek fakirleştir (Shift+F)', 'Mixture'],
      ['Fuel balance', 'CHECK', ({ r, mem }) => mem.airborne && Math.abs(r.fuelLeft - r.fuelRight) < 6, 'Yarım saatte bir depo değiştir', 'Fuel selector'],
    ] },
    { name: 'Landing', items: [
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Düğme içeri', 'Mixture'],
      ['Carb heat', 'AS REQUIRED', ({ mem }) => mem.airborne, 'Uzun süreli kısık gazda çek', 'Carb heat'],
      ['Flaps', '36 – 50° (below 74 KIAS)', ({ fm }) => fm.controls.flaps > 0.6, '] tuşu', 'Flaps'],
      ['Airspeed', `${vref} KIAS`, ({ r }) => Math.abs(r.ias - vref) < 6],
      ['Touchdown', 'THREE POINT', ({ fm, mem }) => mem.airborne && fm.onGround, 'Pistin hemen üstünde lövyeyi sonuna kadar çek: üç tekerlek birlikte değsin. Sonra lövye geride, yön rudder ile'],
    ] },
    { name: 'Shutdown', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Throttle', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Gaz geride (F)', 'Throttle'],
      ['Mixture', 'CUTOFF', ({ s }) => s.engine.mixture < 0.05, 'Düğme tam dışarı', 'Mixture'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVION şalteri', 'Avionics'],
      ['Ignition', 'OFF', ({ s, r }) => s.engine.magnetos === 0 && !r.engineRunning, 'Anahtar OFF', 'Ignition'],
      ['Master switch', 'OFF', ({ s }) => !s.electrical.battery, 'MASTER şalteri', 'Master'],
      ['Fuel selector', 'OFF', ({ s }) => s.fuel.selector === 'OFF', 'Sol duvardaki ibre', 'Fuel selector'],
    ] },
  ];
}
