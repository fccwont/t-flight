// Cessna 402C checklists (piston twin). Same item format as checklist.js: [challenge, response, done(ctx), hint, guide].
// Guides are the control ids of sim/aircraft/c402/c402Cockpit.js. Condensed from the usual 402C flow; not for real flight.
const run = (r, i) => (r.rpmEach?.[i] || 0) > 500 && !!(r.running?.[i] ?? r.engineRunning);
const gearDown = (s, fm) => (s.gear?.handle ?? 'DOWN') === 'DOWN' && (fm.gearPos ?? 1) > 0.98;
const both = (s, k) => [s.engine1?.[k] ?? 0, s.engine2?.[k] ?? 0];
const mags = (s, i) => { const e = s['engine' + i] || {}; return !!(e.magL && e.magR); };
const N = (v) => Math.round(v);

export function c402Lists(v) {
  const vr = v.vr ?? 85, vy = v.vy ?? 109, vref = v.vref ?? 95;
  const eng = (i) => {
    const n = i + 1, E = i ? 'R' : 'L', S = i ? 'Sağ' : 'Sol';
    return [
      [`${E} magnetos`, 'BOTH ON', ({ s }) => mags(s, n), `${S} motorun iki manyeto şalteri (panelin sol altı)`, `Mag ${E} L`],
      [`${E} boost pump`, 'ON (prime)', ({ s, r }) => !!s['engine' + n]?.pump || run(r, i), `${S} yakıt pompası: 2-3 sn basınç ver`, `Boost pump ${E}`],
      [`${E} engine start`, 'PRESS', ({ r }) => run(r, i), `${S} marş butonu: pervane döner, motor yakalar`, `Start ${E}`],
      [`${E} oil pressure`, 'IN GREEN (30 s)', ({ r }) => run(r, i) && (r.oilPressEach?.[i] || 0) > 25, 'Yağ basıncı 30 sn içinde yeşile gelmeli, yoksa motoru durdur'],
    ];
  };
  return [
    { name: 'Before Start', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya panelin altındaki park freni kolu', 'Parking brake'],
      ['Battery', 'ON', ({ s }) => s.electrical.battery, 'Panelin sol altındaki BATTERY şalteri', 'Battery'],
      ['Avionics', 'OFF', ({ s, r }) => !s.electrical.avionics || r.engineRunning, 'AVIONICS şalteri: motorlar çalışana kadar kapalı', 'Avionics'],
      ['Gear handle', 'DOWN (3 green)', ({ s, fm }) => gearDown(s, fm), 'Tekerlek başlıklı kol (G): 3 yeşil ışık', 'Gear'],
      ['Fuel selectors', 'L MAIN · R MAIN', ({ s }) => !!s.engine1?.fuel && !!s.engine2?.fuel && !s.fuel.crossfeed, 'Konsoldaki iki yakıt seçici: her motor kendi deposunda', 'Fuel selector L'],
      ['Mixtures', 'FULL RICH', ({ s }) => Math.min(...both(s, 'mixture')) > 0.9, 'Kırmızı kollar tam ileri (Shift+R)', 'Mixture L'],
      ['Propellers', 'FULL FORWARD', ({ s }) => Math.min(...both(s, 'prop')) > 0.95, 'Mavi kollar tam ileri (Shift+PageUp)', 'Prop L'],
      ['Throttles', 'IDLE', ({ s, r }) => s.engine.throttle < 0.2 || r.engineRunning, 'Gaz kolları geride (F)', 'Throttle L'],
      ['Beacon', 'ON', ({ s }) => s.lights.beacon, 'Işık şalterleri: BEACON', 'BEACON'],
    ] },
    { name: 'Engine Start', items: [...eng(0), ...eng(1),
      ['Boost pumps', 'OFF', ({ s, r }) => run(r, 0) && run(r, 1) && !s.engine1.pump && !s.engine2.pump, 'İki motor çalışınca pompaları kapat', 'Boost pump L'],
      ['Alternators', 'BOTH ON', ({ s }) => !!s.electrical.gen1 && !!s.electrical.gen2, 'İki alternatör şalteri', 'Alternator L'],
      ['Avionics', 'ON', ({ s }) => s.electrical.avionics, 'AVIONICS şalteri: telsizler ve otopilot açılır', 'Avionics'],
    ] },
    { name: 'Before Taxi', items: [
      ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'Işık şalterleri: NAV', 'NAV'],
      ['Taxi light', 'ON', ({ s }) => s.lights.taxi, 'Işık şalterleri: TAXI', 'TAXI'],
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Altimetre ayar düğmesi: tekerle çevir', 'Altimeter setting'],
      ['Transponder', 'SBY', ({ s }) => s.xpdr.mode !== 'OFF', 'Transponder mod düğmesi', 'Transponder mode'],
      ['Parking brake', 'RELEASE', ({ fm, mem }) => mem.airborne || !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
    ] },
    { name: 'Run-up', items: [
      ['Magneto check', '1700 rpm · L / R ayrı', ({ mem }) => mem.airborne || (mem.magChk?.[0] === 3 && mem.magChk?.[1] === 3), 'Fren çekili, ~1700 dev/dk: her motorda önce bir, sonra öteki manyetoyu kapat-aç; düşüş en çok 150 dev/dk', 'Mag L L'],
      ['Propellers', 'EXERCISE (feather)', ({ mem }) => mem.airborne || (mem.feather?.[0] && mem.feather?.[1]), 'Mavi kolu kısa süre en geriye çek, devir düşünce tam ileri al', 'Prop L'],
      ['Magnetos', 'ALL ON', ({ s }) => mags(s, 1) && mags(s, 2), 'Dört manyeto şalteri açık', 'Mag L L'],
      ['Suction', '4.5 – 5.5 inHg', ({ r }) => (r.suction || 0) > 4.4, 'Vakum göstergesi yeşil bölgede'],
    ] },
    { name: 'Before Takeoff', items: [
      ['Flaps', 'UP (15° short field)', ({ fm }) => fm.controls.flaps < 0.4, 'Flap kolu ([ ve ] tuşları)', 'Flaps'],
      ['Elevator trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.1 && fm.controls.trim < 0.35, 'Trim tekeri: T burun yukarı, Y burun aşağı', 'Elevator trim'],
      ['Mixtures', 'FULL RICH', ({ s }) => Math.min(...both(s, 'mixture')) > 0.9, 'Kırmızı kollar tam ileri', 'Mixture L'],
      ['Propellers', 'FULL FORWARD', ({ s }) => Math.min(...both(s, 'prop')) > 0.95, 'Mavi kollar tam ileri', 'Prop L'],
      ['Boost pumps', 'ON', ({ s, mem }) => mem.airborne || (!!s.engine1.pump && !!s.engine2.pump), 'Kalkış ve inişte iki pompa açık', 'Boost pump L'],
      ['Pitot heat', 'ON', ({ s }) => s.pitotHeat, 'PITOT HEAT şalteri', 'Pitot heat'],
      ['Landing lights', 'ON', ({ s, mem }) => mem.airborne || s.lights.landing, 'Işık şalterleri: LAND (L tuşu)', 'LAND'],
      ['Strobes', 'ON', ({ s }) => s.lights.strobe, 'Işık şalterleri: STROBE', 'STROBE'],
      ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', "Mod düğmesini ALT'a çevir", 'Transponder mode'],
    ] },
    { name: 'Takeoff & Climb', items: [
      ['Throttles', 'FULL · 39 inHg, 2700 rpm', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'R tuşunu basılı tut: iki gaz kolu tam ileri', 'Throttle L'],
      ['Rotate', `${vr} KIAS`, ({ mem }) => mem.airborne, "Lövyeyi yumuşakça çek; Vmca 80 kt'nin altında havalanma"],
      ['Gear', 'UP (positive rate)', ({ s, mem }) => mem.airborne && s.gear?.handle === 'UP', 'Pozitif tırmanışta G tuşu', 'Gear'],
      ['Climb speed', `${vy} KIAS (Vy)`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vy) < 12],
      ['Climb power', '31 inHg · 2450 rpm', ({ r, mem }) => mem.airborne && (r.map || 99) < 33 && (r.rpm || 0) < 2550, 'Gazı 31 inHg, mavi kolları 2450 dev/dk yap (Shift+PageDown)', 'Prop L'],
      ['Boost pumps', 'OFF', ({ s, mem }) => mem.airborne && !s.engine1.pump && !s.engine2.pump, 'İki yakıt pompası', 'Boost pump L'],
    ] },
    { name: 'Cruise', items: [
      ['Power', '29 inHg · 2400 rpm', ({ r, mem }) => mem.airborne && (r.map || 99) < 32 && (r.rpm || 0) < 2500, 'Yaklaşık %70 güç: 185-200 kt gerçek hız', 'Throttle L'],
      ['Mixtures', 'LEAN', ({ s, mem }) => mem.airborne && Math.max(...both(s, 'mixture')) < 0.9, 'Shift+F ile fakirleştir: toplam ~32 gal/saat', 'Mixture L'],
      ['Fuel balance', 'CHECK', ({ r, mem }) => mem.airborne && Math.abs((r.fuelLeft || 0) - (r.fuelRight || 0)) < 20],
    ] },
    { name: 'Approach', items: [
      ['Mixtures', 'RICH', ({ s }) => Math.min(...both(s, 'mixture')) > 0.9, 'Kırmızı kollar ileri', 'Mixture L'],
      ['Boost pumps', 'ON', ({ s }) => !!s.engine1.pump && !!s.engine2.pump, 'İki yakıt pompası', 'Boost pump L'],
      ['Airspeed', 'below 180 KIAS', ({ r }) => r.ias < 180],
      ['Flaps', '15°', ({ fm }) => fm.controls.flaps > 0.3, '] tuşu: 180 kt altında 15°, 149 kt altında 30-45°', 'Flaps'],
      ['Gear', 'DOWN (3 green)', ({ s, fm }) => gearDown(s, fm), 'G tuşu', 'Gear'],
    ] },
    { name: 'Landing', items: [
      ['Gear', 'DOWN (3 green)', ({ s, fm }) => gearDown(s, fm), '3 yeşil ışık', 'Gear'],
      ['Propellers', 'FULL FORWARD', ({ s }) => Math.min(...both(s, 'prop')) > 0.95, 'Pas geçmeye hazır: mavi kollar ileri', 'Prop L'],
      ['Flaps', '45°', ({ fm }) => fm.controls.flaps > 0.95, '] tuşu ile 45°', 'Flaps'],
      ['Autopilot', 'OFF', ({ r }) => !r.ap?.on],
      ['Airspeed', `${vref} KIAS`, ({ r }) => Math.abs(r.ias - vref) < 8],
    ] },
    { name: 'Engine Out', items: [
      ['Airspeed', `${v.vyse ?? 104} KIAS (Vyse, blue line)`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - (v.vyse ?? 104)) < 10, 'Yönü rudder ile tut, 80 kt altına inme'],
      ['Dead engine propeller', 'FEATHER', ({ r }) => (r.feather || []).some((f) => f > 0.9), 'Duran motorun mavi kolu en geriye', 'Prop L'],
      ['Dead engine mixture', 'CUT-OFF', ({ s }) => Math.min(...both(s, 'mixture')) < 0.05, 'Duran motorun kırmızı kolu en geriye', 'Mixture L'],
      ['Gear · flaps', 'UP', ({ s, fm }) => s.gear?.handle === 'UP' && fm.controls.flaps < 0.02, 'G ve [ tuşları', 'Gear'],
    ] },
    { name: 'Shutdown', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Throttles', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Gaz kolları geride (F)', 'Throttle L'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS şalteri', 'Avionics'],
      ['Mixtures', 'CUT-OFF', ({ s }) => Math.max(...both(s, 'mixture')) < 0.05, 'Kırmızı kollar en geride', 'Mixture L'],
      ['Engines', 'STOPPED', ({ r }) => !r.engineRunning],
      ['Magnetos', 'ALL OFF', ({ s }) => !['engine1', 'engine2'].some((k) => s[k]?.magL || s[k]?.magR), 'Dört manyeto şalteri', 'Mag L L'],
      ['Alternators', 'OFF', ({ s }) => !s.electrical.gen1 && !s.electrical.gen2, 'İki alternatör şalteri', 'Alternator L'],
      ['Battery', 'OFF', ({ s }) => !s.electrical.battery, 'BATTERY şalteri', 'Battery'],
    ] },
  ];
}

export function c402Actions(v) {
  const vr = v.vr ?? 85, A = {};
  const pc = (s, k) => both(s, k).map((x) => `%${N(x * 100)}`).join(' / ');
  for (const [i, E] of [[0, 'L'], [1, 'R']]) {
    A[`${E} engine start|PRESS`] = ({ s, r }) => (!s.electrical.battery ? 'Önce BATTERY' : !(s['engine' + (i + 1)].mixture > 0.5) ? 'Önce karışımı zenginleştir' : !mags(s, i + 1) ? 'Önce manyetolar' : `START butonuna bas · ${N(r.rpmEach?.[i] || 0)} rpm`);
    A[`${E} oil pressure|IN GREEN (30 s)`] = ({ r }) => `${N(r.oilPressEach?.[i] || 0)} psi`;
  }
  A['Mixtures|FULL RICH'] = A['Mixtures|RICH'] = A['Mixtures|LEAN'] = A['Mixtures|CUT-OFF'] = ({ s }) => pc(s, 'mixture');
  A['Propellers|FULL FORWARD'] = ({ s }) => pc(s, 'prop');
  A['Magneto check|1700 rpm · L / R ayrı'] = ({ r, mem }) => `${(r.rpmEach || []).map(N).join(' / ')} rpm · ${[0, 1].map((i) => `${i ? 'sağ' : 'sol'} ${[0, 1].filter((b) => (mem.magChk?.[i] || 0) & (1 << b)).length}/2`).join(', ')}`;
  A['Climb power|31 inHg · 2450 rpm'] = A['Power|29 inHg · 2400 rpm'] = ({ r }) => `${(r.map || 0).toFixed(0)} inHg · ${N(r.rpm || 0)} rpm`;
  A['Rotate|' + `${vr} KIAS`] = ({ r }) => `${N(r.ias)} kt`;
  A['Flaps|45°'] = A['Flaps|15°'] = ({ fm }) => `Şu an ${N((fm.flap || 0) * 45)}°`;
  return A;
}

// things that happened (kept in the checklist memory): airborne, altimeter set, magneto + feather checks
export function c402Track(m, r, s, fm) {
  if (!fm.onGround && r.agl > 15) m.airborne = true;
  if (Math.abs((s.altimeter?.baro ?? 29.92) - 29.92) > 0.005) m.altSet = true;
  m.magChk ||= [0, 0]; m.feather ||= [false, false];
  for (const i of [0, 1]) {
    const e = s['engine' + (i + 1)];
    if (!run(r, i) || !e) continue;
    if (r.rpmEach[i] > 1300) { if (e.magL && !e.magR) m.magChk[i] |= 1; if (e.magR && !e.magL) m.magChk[i] |= 2; }
    if ((e.prop ?? 1) < 0.1) m.feather[i] = true;
  }
}
