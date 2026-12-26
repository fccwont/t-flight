// Checklists of the Extra 300L after its Pilot's Operating Handbook, sections 2 and 4. Same item format as checklist.js:
// [challenge, response, done(ctx), hint, guide]. Guides are control ids of sim/aircraft/ea300/ea300Cockpit.js. Condensed; not
// for real flight.
import { singleActions } from './checklistSingle.js';
const N = (v) => Math.round(v);
const both = ({ s }) => s.engine.magnetos === 3;

export function ea300Lists(v = {}) {
  const vr = v.vr ?? 60, vy = v.vy ?? 96, vapp = v.vapp ?? 80, vref = v.vref ?? 74;
  return [
    { name: 'Before Start', items: [
      ['Brakes', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Master switch', 'ON', ({ s }) => s.electrical.battery, 'Şalter sırasının solundaki turuncu MASTER', 'MASTER'],
      ['Avionics', 'OFF', ({ s, r }) => !s.electrical.avionics || r.engineRunning, 'AVIONICS motor çalışana kadar kapalı', 'AVIONICS'],
      ['Alternator', 'ON', ({ s }) => s.electrical.gen1, 'İkinci turuncu şalter', 'ALTERNATOR'],
      ['Position / strobe lights', 'ON', ({ s }) => s.lights.nav, 'POS / STROBE şalteri', 'POS / STROBE'],
      ['Circuit breakers', 'ALL IN', ({ s }) => !Object.values(s.cb || {}).includes(false), 'Panelin altındaki 13 sigorta takılı olmalı'],
      ['Fuel selector', 'ACRO & CENTER', ({ s, mem }) => mem.airborne || s.fuel.selector === 'ACRO', 'Sağ dizinin yanındaki kırmızı kol', 'Fuel selector'],
      ['Canopy', 'CLOSED, LOCKED', ({ sys }) => !sys.canopyOpen, 'U tuşu veya soldaki kırmızı kol', 'Canopy'],
    ] },
    { name: 'Engine Start', items: [
      ['Propeller', 'HIGH RPM', ({ s }) => (s.engine.prop ?? 1) > 0.95, 'Mavi düğme tam içeri (Shift+PgUp)', 'Propeller'],
      ['Throttle', '1/4 INCH', ({ s, r }) => (s.engine.throttle > 0.01 && s.engine.throttle < 0.35) || r.engineRunning, 'Sol eldeki kol çok az ileri', 'Throttle'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı düğme tam içeri (Shift+R)', 'Mixture'],
      ['Boost pump', 'ON (prime 3 – 5 s)', ({ s, r }) => s.engine.pump || r.engineRunning, 'BOOST PUMP: 3-5 sn basınç ver', 'BOOST PUMP'],
      ['Ignition', 'START', ({ r }) => r.engineRunning, "Anahtar BOTH'ta iken sağ yarısını basılı tut", 'Ignition'],
      ['Oil pressure', 'IN GREEN (30 s)', ({ r }) => r.engineRunning && r.oilPress > 25, 'OIL göstergesinin sol yarısı'],
      ['Boost pump', 'OFF', ({ s, r, mem }) => mem.airborne || (r.engineRunning && !s.engine.pump), 'Motor düzgün çalışınca kapat', 'BOOST PUMP'],
      ['Avionics', 'ON', ({ s }) => s.electrical.avionics, 'AVIONICS şalteri: telsiz açılır', 'AVIONICS'],
    ] },
    { name: 'Taxi', items: [
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Altimetrenin sol altındaki düğme', 'Altimeter setting'],
      ['Brakes', 'RELEASE', ({ fm, mem }) => mem.airborne || !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Stick', 'HOLD BACK', ({ fm, mem }) => mem.airborne || mem.stickBack || (fm.controls.pitch || 0) > 0.4, 'Kuyruk tekerlekli uçak: yerde lövye geride. Burun önü kapatır, S çizerek taksi yap'],
    ] },
    { name: 'Before Takeoff', items: [
      ['Magneto check', '1800 rpm · R / L', ({ mem }) => mem.airborne || mem.magChk === 3, 'Fren tutulu, 1800 dev/dk: anahtarı R, sonra L, sonra BOTH yap; düşüş en çok 175', 'Ignition'],
      ['Ignition', 'BOTH', both, 'Anahtar BOTH konumunda', 'Ignition'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı düğme tam içeri', 'Mixture'],
      ['Propeller', 'HIGH RPM', ({ s }) => (s.engine.prop ?? 1) > 0.95, 'Mavi düğme tam içeri', 'Propeller'],
      ['Elevator trim', 'NEUTRAL', ({ fm }) => Math.abs(fm.controls.trim || 0) < 0.2, 'Sağdaki siyah topuzlu kol (T / Y)', 'Elevator trim'],
      ['Boost pump', 'ON', ({ s, mem }) => mem.airborne || s.engine.pump, 'Kalkışta ve inişte açık', 'BOOST PUMP'],
      ['G meter', 'RESET', ({ r, mem }) => mem.airborne || (r.gMax ?? 1) < 1.4, 'İvmeölçerin sol altındaki düğme', 'G meter reset'],
    ] },
    { name: 'Takeoff & Climb', items: [
      ['Power', 'FULL · 2700 rpm', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'R tuşunu basılı tut; burun sola kaçar, sağ rudder ver', 'Throttle'],
      ['Tail', 'UP', ({ r, mem }) => mem.airborne || (r.ias > 30 && r.truePitch < 6), 'Lövyeyi biraz bırak: kuyruk kalkar, önünü görürsün'],
      ['Lift off', `${vr} – 65 KIAS`, ({ mem }) => mem.airborne, 'Lövyeyi yumuşakça çek'],
      ['Climb speed', `${vy} KIAS (Vy)`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vy) < 12, 'Dakikada 2300 ft tırmanır'],
      ['Climb power', '24 inHg · 2400 rpm', ({ r, mem }) => mem.airborne && r.rpm < 2480 && r.map < 25.5, '100 kt üstünde gazı ve mavi düğmeyi azalt', 'Propeller'],
      ['Boost pump', 'OFF', ({ s, mem }) => mem.airborne && !s.engine.pump, 'Tırmanış oturunca kapat', 'BOOST PUMP'],
    ] },
    { name: 'Aerobatics', items: [
      ['Wing tanks', 'EMPTY', ({ r, mem }) => mem.airborne && (r.fuelWingL ?? 0) < 2, 'Kanat deposu dolu iken ±6 / −3 g ve akrobasi yok: yakıtı kanattan harca', 'Fuel selector'],
      ['Height', '3000 ft AGL', ({ r, mem }) => mem.airborne && r.agl > 3000, 'Yeni öğrenirken bütün hareketler yerden 1.500 ft üstünde bitsin'],
      ['Fuel selector', 'ACRO & CENTER', ({ s, mem }) => mem.airborne && s.fuel.selector === 'ACRO', 'Ters uçuşta yalnız bu depo besler', 'Fuel selector'],
      ['Mixture, propeller', 'RICH, HIGH RPM', ({ s, mem }) => mem.airborne && s.engine.mixture > 0.9 && (s.engine.prop ?? 1) > 0.95, 'İki düğme de içeri', 'Mixture'],
      ['Entry speed', 'LOOP 100 – 190 KIAS', ({ r, mem }) => mem.airborne && r.ias > 120 && r.ias < 195, 'Tono 80-158, hızlı (snap) tono 80-140, bıçak sırtı 150 kt üstü'],
      ['G limits', '±10 g (solo)', ({ r, mem }) => mem.airborne && (r.gMax ?? 1) < 10.2 && (r.gMin ?? 1) > -10.2, '158 kt üstünde lövyeyi sonuna kadar çekme', 'G meter reset'],
      ['Hammerhead', 'RUDDER AT 45 KIAS', ({ r, mem }) => mem.airborne && !!r.flown?.hammer, 'S ile dikine çek ve bırak. Hız 45 kt olunca Q tuşunu burun aşağı bakana kadar basılı tut, sonra S ile çek'],
    ] },
    { name: 'Spin', items: [
      ['Height', '4000 ft AGL', ({ r, mem }) => mem.airborne && r.agl > 4000, 'Altı tur ve çıkış 2.000 ft yer'],
      ['Entry', 'IDLE · STICK BACK · RUDDER', ({ r, mem }) => mem.airborne && !!r.flown?.spin, 'Gaz kapalı, hız 60 kt altına inince lövye tam geri, bir tarafa tam rudder (Q / E)'],
      ['Recovery', 'OPPOSITE RUDDER · STICK NEUTRAL', ({ r, mem }) => mem.airborne && !!r.flown?.spin && !r.spinning, 'Ters rudder, lövyeyi bırak: yarım turda durur. Sonra yumuşakça çek'],
    ] },
    { name: 'Approach & Landing', items: [
      ['Fuel selector', 'ACRO & CENTER', ({ s }) => s.fuel.selector === 'ACRO', 'Sağdaki kırmızı kol', 'Fuel selector'],
      ['Boost pump', 'ON', ({ s }) => s.engine.pump, 'BOOST PUMP', 'BOOST PUMP'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı düğme içeri', 'Mixture'],
      ['Propeller', 'HIGH RPM', ({ s }) => (s.engine.prop ?? 1) > 0.95, 'Mavi düğme içeri', 'Propeller'],
      ['Approach speed', `${vapp} KIAS`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vapp) < 9, 'Flap yok: süzülüş dik. Önü görmek için hafif yan kay (rudder)'],
      ['Final speed', `${vref} KIAS`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vref) < 7],
      ['Touchdown', 'THREE POINT', ({ fm, mem }) => mem.airborne && fm.onGround, 'Pistin hemen üstünde lövyeyi çekmeye devam et: üç tekerlek birlikte değsin. Sonra lövye geride, yön rudder ile'],
    ] },
    { name: 'Shutdown', items: [
      ['Brakes', 'SET', ({ fm }) => fm.onGround && fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Boost pump', 'OFF', ({ s }) => !s.engine.pump, 'BOOST PUMP', 'BOOST PUMP'],
      ['Throttle', '1000 rpm (1 min)', ({ r }) => r.rpm < 1100, 'Motor soğusun', 'Throttle'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS', 'AVIONICS'],
      ['Mixture', 'CUTOFF', ({ s }) => s.engine.mixture < 0.05, 'Kırmızı düğme tam dışarı', 'Mixture'],
      ['Ignition', 'OFF', ({ s, r }) => s.engine.magnetos === 0 && !r.engineRunning, 'Motor durunca anahtar OFF', 'Ignition'],
      ['Alternator, lights', 'OFF', ({ s }) => !s.electrical.gen1 && !s.lights.nav, 'ALTERNATOR ve POS / STROBE', 'ALTERNATOR'],
      ['Master switch', 'OFF', ({ s }) => !s.electrical.battery, 'MASTER', 'MASTER'],
      ['Fuel selector', 'OFF', ({ s }) => s.fuel.selector === 'OFF', 'Kırmızı kol aşağı', 'Fuel selector'],
    ] },
  ];
}

export function ea300Actions(v = {}) {
  const A = singleActions(v), prop = ({ s, r }) => `%${N((s.engine.prop ?? 1) * 100)} · ${N(r.rpm || 0)} rpm`, tank = ({ s, r }) => `${{ OFF: 'KAPALI', ACRO: 'ACRO', WING: 'KANAT' }[s.fuel.selector]} · ${N(r.fuelAcroL || 0)} / ${N(r.fuelWingL || 0)} L`;
  A['Ignition|START'] = ({ s, r }) => (!s.electrical.battery ? 'Önce MASTER' : s.fuel.selector === 'OFF' ? 'Önce yakıt seçici' : !(s.engine.mixture > 0.5) ? 'Önce karışım' : s.engine.magnetos < 3 ? "Anahtarı BOTH'a getir" : `Marş · ${N(r.rpm || 0)} rpm`);
  A['Ignition|BOTH'] = A['Ignition|OFF'] = ({ s }) => ['OFF', 'R', 'L', 'BOTH', 'START'][s.engine.magnetos] ?? '?';
  A['Mixture|CUTOFF'] = A['Mixture|FULL RICH'] = ({ s }) => `%${N(s.engine.mixture * 100)}`; A['Propeller|HIGH RPM'] = prop; A['Climb power|24 inHg · 2400 rpm'] = ({ r }) => `${(r.map || 0).toFixed(1)} inHg · ${N(r.rpm || 0)} rpm`;
  A['Magneto check|1800 rpm · R / L'] = A['Magneto check|1700 rpm · R / L']; A['Tail|UP'] = A['Tail|LET IT RISE']; A[`Lift off|${v.vr ?? 60} – 65 KIAS`] = ({ r }) => `${N(r.ias)} kt`;
  A['Fuel selector|ACRO & CENTER'] = A['Fuel selector|OFF'] = A['Wing tanks|EMPTY'] = tank;
  A['G limits|±10 g (solo)'] = ({ r }) => `${(r.gMin ?? 1).toFixed(1)} … ${(r.gMax ?? 1).toFixed(1)} g`; A['Height|3000 ft AGL'] = A['Height|4000 ft AGL'] = ({ r }) => `${N(r.agl || 0)} ft`; A['Throttle|1000 rpm (1 min)'] = ({ r }) => `${N(r.rpm || 0)} rpm`;
  return A;
}
