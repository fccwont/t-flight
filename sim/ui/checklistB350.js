// Beechcraft King Air 350 checklists (two PT6A-60A turboprops). Same item format as checklist.js: [challenge, response, done(ctx),
// hint, guide]. Guides are the control ids of sim/aircraft/b350/b350Cockpit.js. Condensed from the usual King Air 350 flow; not
// for real flight.
const N = (v) => Math.round(+v || 0);
const ng = (r, i) => +r.ng?.[i] || 0;
const run = (r, i) => !!r.engines?.[i]?.running && ng(r, i) > 50;
const both = (s, k) => [s.engine1?.[k] ?? 0, s.engine2?.[k] ?? 0];
const gearDown = (s, fm) => (s.gear?.handle ?? 'DOWN') === 'DOWN' && (fm.gearPos ?? 1) > 0.98;

export function b350Lists(v) {
  const vr = v.vr ?? 107, vy = v.vy ?? 140, vref = v.vref ?? 109, vyse = v.vyse ?? 125;
  const eng = (i) => {
    const n = i + 1, E = i ? 'R' : 'L', S = i ? 'Sağ' : 'Sol';
    return [
      [`${E} ignition & start`, 'ON', ({ sys, r }) => !!sys.eng[i].starter || run(r, i), `${S} IGNITION AND ENGINE START şalteri (sol alt panel)`, `Start ${E}`],
      [`${E} condition lever`, 'LOW IDLE (at 12 % N1)', ({ s }) => (s['engine' + n]?.cond ?? 0) > 0.12, `N1 %12'yi geçince ${S.toLowerCase()} CONDITION kolunu LOW IDLE'a al: yakıt açılır`, `Condition ${E}`],
      [`${E} engine`, 'STABILIZED (N1 62 %)', ({ r }) => run(r, i) && ng(r, i) > 58, 'ITT tepe yapıp düşer (sınır 1000 °C); marş kendiliğinden bırakır'],
    ];
  };
  return [
    { name: 'Before Start', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya orta konsolun sağ arkasındaki park freni kolu', 'Parking brake'],
      ['Cabin door', 'CLOSED', ({ r, sys }) => !sys.doorOpen, 'U tuşu; CABIN DOOR ışığı sönmeli'],
      ['Battery', 'ON', ({ s }) => s.electrical.battery, 'Sol alt paneldeki BAT şalteri', 'Battery'],
      ['Avionics', 'OFF', ({ s, r }) => !s.electrical.avionics || r.engineRunning, 'AVIONICS MASTER: motorlar çalışana kadar kapalı', 'Avionics'],
      ['Gear handle', 'DOWN (3 green)', ({ s, fm }) => gearDown(s, fm), 'İniş takımı kolu (G): 3 yeşil ışık', 'Gear'],
      ['Power levers', 'IDLE', ({ s, r }) => s.engine.throttle < 0.05 || r.engineRunning, 'Güç kolları geride (F)', 'Throttle L'],
      ['Prop levers', 'FULL FORWARD', ({ s }) => Math.min(...both(s, 'prop')) > 0.95, 'Pervane kolları tam ileri (Shift+PageUp)', 'Prop L'],
      ['Condition levers', 'FUEL CUT-OFF', ({ s, r }) => r.engineRunning || Math.max(...both(s, 'cond')) < 0.12, 'CONDITION kolları en geride', 'Condition L'],
      ['Beacon', 'ON', ({ s }) => s.lights.beacon, 'BEACON şalteri', 'BEACON'],
    ] },
    { name: 'Engine Start', items: [...eng(1), ['R generator', 'ON', ({ s }) => !!s.electrical.gen2, 'Sağ jeneratör şalteri: ikinci marşa yardım eder', 'Generator R'], ...eng(0),
      ['L generator', 'ON', ({ s }) => !!s.electrical.gen1, 'Sol jeneratör şalteri', 'Generator L'],
      ['Avionics', 'ON', ({ s }) => s.electrical.avionics, 'AVIONICS MASTER: ekranlar, telsizler ve otopilot açılır', 'Avionics'],
    ] },
    { name: 'Before Taxi', items: [
      ['Bleed air', 'BOTH ON', ({ s }) => s.env.bleedL && s.env.bleedR, 'Sağ alt paneldeki iki BLEED AIR şalteri: kabin basıncı', 'Bleed air L'],
      ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'NAV şalteri', 'NAV'],
      ['Taxi light', 'ON', ({ s }) => s.lights.taxi, 'TAXI şalteri', 'TAXI'],
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Altimetre ayar düğmesi: tekerle çevir', 'Altimeter setting'],
      ['Transponder', 'SBY', ({ s }) => s.xpdr.mode !== 'OFF', 'ATC ünitesinin sol düğmesi', 'Transponder mode'],
      ['Parking brake', 'RELEASE', ({ fm, mem }) => mem.airborne || !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
    ] },
    { name: 'Run-up', items: [
      ['Propellers', 'FEATHER CHECK', ({ mem }) => mem.airborne || (mem.fth?.[0] && mem.fth?.[1]), 'Fren çekili, rölantide: pervane kolunu en geriye al, devir düşünce tam ileri it (iki motor)', 'Prop L'],
      ['Prop levers', 'FULL FORWARD', ({ s }) => Math.min(...both(s, 'prop')) > 0.95, 'Pervane kolları tam ileri', 'Prop L'],
      ['Autofeather', 'ARM', ({ s, mem }) => mem.airborne || s.engine.autofeather, 'AUTOFEATHER şalteri: motor durursa pervaneyi kendisi feather yapar', 'Autofeather'],
      ['Ice protection', 'AS REQUIRED', ({ r, s }) => (r.oat ?? 15) > 5 || (s.ice.vaneL && s.ice.vaneR), "5 °C altında nemli havada iki ICE VANE şalteri açık", 'Ice vane L'],
    ] },
    { name: 'Before Takeoff', items: [
      ['Flaps', 'UP or APPROACH', ({ fm }) => fm.controls.flaps < 0.5, 'Flap kolu ([ ve ] tuşları)', 'Flaps'],
      ['Elevator trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.1 && fm.controls.trim < 0.35, 'Trim tekeri: T burun yukarı, Y burun aşağı', 'Elevator trim'],
      ['Auto ignition', 'ARM', ({ s }) => s.engine1.autoIgn && s.engine2.autoIgn, 'İki ENGINE AUTO IGNITION şalteri', 'Auto ignition L'],
      ['Pitot heat', 'ON', ({ s }) => s.pitotHeat, 'PITOT şalterleri', 'Pitot heat'],
      ['Landing lights', 'ON', ({ s, mem }) => mem.airborne || s.lights.landing, 'LANDING şalterleri (L tuşu)', 'LAND'],
      ['Strobes', 'ON', ({ s }) => s.lights.strobe, 'STROBE şalteri', 'STROBE'],
      ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', "Mod düğmesini ALT'a çevir", 'Transponder mode'],
    ] },
    { name: 'Takeoff & Climb', items: [
      ['Power levers', 'TAKEOFF · 100 % torque', ({ s, mem }) => s.engine.throttle > 0.9 || mem.airborne, 'R tuşunu basılı tut; iki L/R AUTOFEATHER ışığı yanmalı', 'Throttle L'],
      ['Rotate', `${vr} KIAS`, ({ mem }) => mem.airborne, "Lövyeyi yumuşakça çek; Vmca 94 kt'nin altında havalanma"],
      ['Gear', 'UP (positive rate)', ({ s, mem }) => mem.airborne && s.gear?.handle === 'UP', 'Pozitif tırmanışta G tuşu', 'Gear'],
      ['Climb speed', `${vy} KIAS (Vy)`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vy) < 15],
      ['Prop levers', '1600 rpm', ({ r, mem }) => mem.airborne && N(r.np) < 1650, 'Pervane kolları: Shift+PageDown ile 1600 dev/dk', 'Prop L'],
      ['Landing lights', 'OFF', ({ s, mem }) => mem.airborne && !s.lights.landing, 'LANDING şalterleri (L tuşu)', 'LAND'],
    ] },
    { name: 'Cruise', items: [
      ['Prop levers', '1500 rpm', ({ r, mem }) => mem.airborne && N(r.np) < 1550, 'Shift+PageDown', 'Prop L'],
      ['ITT', 'below 785 °C', ({ r, mem }) => mem.airborne && Math.max(...(r.itt || [0])) < 785, 'Yüksekte sınır tork değil ITT: gerekirse gücü azalt', 'Throttle L'],
      ['Airspeed', `below ${v.vmo ?? 263} KIAS / M 0.58`, ({ r, mem }) => mem.airborne && r.ias < (v.vmo ?? 263) && (r.mach || 0) < 0.58],
      ['Cabin altitude', 'CHECK', ({ r, mem }) => mem.airborne && (r.cabinAlt || 0) < 10000, 'Orta alt göstergeler: basınç farkı en çok 6,5 psi'],
      ['Fuel balance', 'CHECK', ({ r, mem }) => mem.airborne && !r.annunciators?.fuelImbalance],
    ] },
    { name: 'Approach', items: [
      ['Autofeather', 'ARM', ({ s }) => s.engine.autofeather, 'AUTOFEATHER şalteri', 'Autofeather'],
      ['Flaps', 'APPROACH (below 202 KIAS)', ({ fm }) => fm.controls.flaps > 0.35, '] tuşu', 'Flaps'],
      ['Gear', 'DOWN (below 184 KIAS)', ({ s, fm }) => gearDown(s, fm), 'G tuşu, 3 yeşil', 'Gear'],
      ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'L tuşu (ışıklar burun takımında: takım aşağıdayken yanar)', 'LAND'],
    ] },
    { name: 'Landing', items: [
      ['Gear', 'DOWN (3 green)', ({ s, fm }) => gearDown(s, fm), '3 yeşil ışık', 'Gear'],
      ['Flaps', 'DOWN (below 158 KIAS)', ({ fm }) => fm.controls.flaps > 0.95, '] tuşu ile 35°', 'Flaps'],
      ['Prop levers', 'FULL FORWARD', ({ s }) => Math.min(...both(s, 'prop')) > 0.95, 'Shift+PageUp; pervane kolları tam ileri', 'Prop L'],
      ['Autopilot', 'OFF', ({ r }) => !r.ap?.on],
      ['Airspeed', `${vref} KIAS (Vref)`, ({ r }) => Math.abs(r.ias - vref) < 9],
      ['Reverse', 'AS REQUIRED', ({ s, mem, fm }) => !!mem.rev || (fm.onGround && s.engine.reverse > 0), "Tekerler yerdeyken Shift+F'yi basılı tut"],
    ] },
    { name: 'Engine Out', items: [
      ['Airspeed', `${vyse} KIAS (Vyse)`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vyse) < 10, 'Yönü rudder ile tut, 94 kt altına inme'],
      ['Dead engine propeller', 'FEATHER', ({ r }) => (r.feather || []).some((f) => f > 0.9), 'Autofeather yaptıysa kontrol et, yapmadıysa duran motorun pervane kolu en geriye', 'Prop L'],
      ['Dead engine condition', 'FUEL CUT-OFF', ({ s }) => Math.min(...both(s, 'cond')) < 0.12, 'Duran motorun CONDITION kolu en geriye', 'Condition L'],
      ['Gear · flaps', 'UP', ({ s, fm }) => s.gear?.handle === 'UP' && fm.controls.flaps < 0.02, 'G ve [ tuşları', 'Gear'],
    ] },
    { name: 'Shutdown', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Power levers', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Güç kolları geride (F)', 'Throttle L'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS MASTER', 'Avionics'],
      ['Prop levers', 'FEATHER', ({ s }) => Math.max(...both(s, 'prop')) < 0.13, 'Pervane kolları en geriye (Shift+PageDown)', 'Prop L'],
      ['Condition levers', 'FUEL CUT-OFF', ({ s }) => Math.max(...both(s, 'cond')) < 0.12, 'CONDITION kolları en geriye', 'Condition L'],
      ['Generators', 'OFF', ({ s }) => !s.electrical.gen1 && !s.electrical.gen2, 'İki jeneratör şalteri', 'Generator L'],
      ['Battery', 'OFF', ({ s }) => !s.electrical.battery, 'BAT şalteri', 'Battery'],
    ] },
  ];
}

export function b350Actions(v) {
  const vr = v.vr ?? 107, A = {}, pc = (s, k) => both(s, k).map((x) => `%${N(x * 100)}`).join(' / ');
  for (const [i, E] of [[0, 'L'], [1, 'R']]) {
    A[`${E} ignition & start|ON`] = ({ s, r }) => (!s.electrical.battery ? 'Önce BAT' : r.engines?.[i]?.startFail === 'power' ? 'Marş için güç yok' : `Şalteri aç · N1 %${N(ng(r, i))}`);
    A[`${E} condition lever|LOW IDLE (at 12 % N1)`] = ({ r }) => (ng(r, i) < 12 ? `N1 %${N(ng(r, i))}: %12'yi bekle` : 'Şimdi → LOW IDLE');
    A[`${E} engine|STABILIZED (N1 62 %)`] = ({ r }) => `Bekle… N1 %${N(ng(r, i))} · ITT ${N(r.itt?.[i])} °C`;
  }
  A['Prop levers|1600 rpm'] = A['Prop levers|1500 rpm'] = ({ r }) => `Şu an ${N(r.np)} dev/dk`;
  A['Prop levers|FULL FORWARD'] = A['Prop levers|FEATHER'] = ({ s }) => pc(s, 'prop');
  A['Condition levers|FUEL CUT-OFF'] = ({ s }) => pc(s, 'cond');
  A['Propellers|FEATHER CHECK'] = ({ r, mem }) => `${(r.rpmEach || []).map(N).join(' / ')} rpm · sol ${mem.fth?.[0] ? 'tamam' : '–'}, sağ ${mem.fth?.[1] ? 'tamam' : '–'}`;
  A['Power levers|TAKEOFF · 100 % torque'] = ({ r }) => `Tork %${(r.torqueEach || []).map(N).join(' / ')}`;
  A['ITT|below 785 °C'] = ({ r }) => `${(r.itt || []).map(N).join(' / ')} °C`;
  A['Cabin altitude|CHECK'] = ({ r }) => `Kabin ${N(r.cabinAlt / 100) * 100} ft · ${(r.cabinDiff || 0).toFixed(1)} psi`;
  A['Rotate|' + `${vr} KIAS`] = ({ r }) => `${N(r.ias)} kt`;
  A['Flaps|DOWN (below 158 KIAS)'] = A['Flaps|APPROACH (below 202 KIAS)'] = ({ fm }) => `Şu an ${N((fm.flap || 0) * 35)}°`;
  return A;
}

// remembered for the pages above: feather check of each propeller, reverse used
export function b350Track(m, r, fm) {
  m.fth ||= [false, false];
  if (fm.onGround) for (let i = 0; i < 2; i++) if (run(r, i) && (r.feather?.[i] || 0) > 0.5) m.fth[i] = true;
  if (fm.onGround && (r.reverse || 0) > 0.1) m.rev = true; else if (!fm.onGround) m.rev = false;
}
