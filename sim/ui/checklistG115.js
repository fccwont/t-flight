// Checklists of the Grob G 115E Tutor. Same item format as checklist.js: [challenge, response, done(ctx), hint, guide]. Guides are
// control ids of sim/aircraft/g115/g115Cockpit.js. Condensed; not for real flight.
import { singleActions } from './checklistSingle.js';
const N = (v) => Math.round(v);
const both = ({ s }) => s.engine.magnetos === 3;

export function g115Lists(v = {}) {
  const vr = v.vr ?? 58, vy = v.vy ?? 80, vref = v.vref ?? 68;
  return [
    { name: 'Before Start', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya panelin sağ altındaki kol', 'Parking brake'],
      ['Canopy', 'CLOSED', ({ sys }) => !sys.canopyOpen, 'U tuşu'],
      ['Fuel cock', 'OPEN', ({ s }) => s.fuel.cock, 'Koltukların arasındaki kırmızı musluk', 'Fuel cock'],
      ['Fuel selector', 'BOTH', ({ s }) => s.fuel.selector === 'BOTH', 'Orta konsoldaki seçici', 'Fuel selector'],
      ['Alternate air', 'CLOSED', ({ s }) => !s.engine.carbHeat, 'Flap göstergesinin solundaki düğme içeride', 'Alternate air'],
      ['Propeller', 'MAX RPM', ({ s }) => (s.engine.prop ?? 1) > 0.95, 'Orta kol tam ileri (Shift+PgUp)', 'Propeller'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı kol tam ileri (Shift+R)', 'Mixture'],
      ['Throttle', '1/4 INCH', ({ s, r }) => s.engine.throttle < 0.3 || r.engineRunning, 'Gaz kolu neredeyse kapalı', 'Throttle'],
      ['Circuit breakers', 'ALL IN', ({ s }) => !Object.values(s.cb || {}).includes(false), 'Sol paneldeki ve şalter sırasındaki sigortalar takılı olmalı'],
    ] },
    { name: 'Engine Start', items: [
      ['Battery', 'ON', ({ s }) => s.electrical.battery, 'Panelin altındaki şalter sırası, sağda BATTERY', 'Battery'],
      ['Anti-collision', 'RED', ({ s, mem }) => s.strobeSel === -1 || mem.airborne || s.strobeSel === 1, 'STROBE şalteri alt konum', 'Strobes'],
      ['Magnetos', 'BOTH', both, 'Dört konumlu anahtar: sağ yarısına üç kez tıkla', 'Magnetos'],
      ['Fuel pump', 'ON (prime)', ({ s, r }) => s.engine.pump || r.engineRunning, 'FUEL PUMP: 2-3 sn basınç ver', 'Fuel pump'],
      ['Starter', 'PRESS', ({ r }) => r.engineRunning, 'Anahtarın sağındaki düğme; motor tutana dek çevirir', 'Starter'],
      ['Oil pressure', 'IN GREEN (30 s)', ({ r }) => r.engineRunning && r.oilPress > 25, 'Sol panelde OIL göstergesi'],
      ['Generator', 'ON', ({ s }) => s.electrical.gen1, 'BATTERY yanındaki GENERATOR', 'Generator'],
      ['Fuel pump', 'OFF', ({ s, r, mem }) => mem.airborne || (r.engineRunning && !s.engine.pump), 'Motor düzgün çalışınca pompayı kapat', 'Fuel pump'],
      ['Avionics', 'ON', ({ s }) => s.electrical.avionics, 'AVIONIC MASTER', 'Avionics'],
    ] },
    { name: 'Before Taxi', items: [
      ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'NAV LIGHTS şalteri', 'Nav lights'],
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Altimetrenin altındaki düğme', 'Altimeter setting'],
      ['Transponder', 'SBY / ON', ({ s }) => s.xpdr.mode !== 'OFF', 'KT 76A mod düğmesi', 'XPDR mode'],
      ['Flaps', 'UP', ({ fm, mem }) => mem.airborne || fm.controls.flaps < 0.02, '[ tuşu', 'Flaps'],
      ['Parking brake', 'RELEASE', ({ fm, mem }) => mem.airborne || !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
    ] },
    { name: 'Run-up', items: [
      ['Magneto check', '1700 rpm · R / L', ({ mem }) => mem.airborne || mem.magChk === 3, 'Fren çekili, 1700 dev/dk: anahtarı R, sonra L, sonra BOTH yap', 'Magnetos'],
      ['Magnetos', 'BOTH', both, 'Anahtar BOTH konumunda', 'Magnetos'],
      ['G meter', 'RESET', ({ r, mem }) => mem.airborne || (r.gMax ?? 1) < 1.3, 'İvmeölçerin sol altındaki düğme', 'G meter reset'],
    ] },
    { name: 'Before Takeoff', items: [
      ['Flaps', 'T/O', ({ fm, mem }) => mem.airborne || Math.abs(fm.controls.flaps - 0.375) < 0.1, '] tuşu, flap şalteri', 'Flaps'],
      ['Elevator trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.1 && fm.controls.trim < 0.35, 'T burun yukarı, Y burun aşağı', 'Elevator trim'],
      ['Propeller', 'MAX RPM', ({ s }) => (s.engine.prop ?? 1) > 0.95, 'Orta kol tam ileri', 'Propeller'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı kol tam ileri', 'Mixture'],
      ['Fuel pump', 'ON', ({ s, mem }) => mem.airborne || s.engine.pump, 'Kalkışta ve inişte açık', 'Fuel pump'],
      ['Pitot heat', 'ON', ({ s }) => s.pitotHeat, 'PITOT HEAT şalteri', 'Pitot heat'],
      ['Landing light', 'ON', ({ s, mem }) => mem.airborne || s.lights.landing, 'LANDING LIGHT şalteri (L tuşu)', 'Landing light'],
      ['Strobes', 'WHITE', ({ s }) => s.strobeSel === 1, 'STROBE şalteri üst konum', 'Strobes'],
      ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', 'KT 76A mod düğmesi', 'XPDR mode'],
    ] },
    { name: 'Takeoff & Climb', items: [
      ['Power', 'FULL · 2700 rpm', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'R tuşunu basılı tut; pervane sola çeker, sağ rudder ver', 'Throttle'],
      ['Rotate', `${vr} KIAS`, ({ mem }) => mem.airborne, 'Lövyeyi yumuşakça çek'],
      ['Flaps', 'UP', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.02, '300 ft üstünde, [ tuşu', 'Flaps'],
      ['Climb speed', `${vy} KIAS (Vy)`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vy) < 10],
      ['Fuel pump', 'OFF', ({ s, mem }) => mem.airborne && !s.engine.pump, 'Tırmanış oturunca kapat', 'Fuel pump'],
    ] },
    { name: 'Aerobatics', items: [
      ['Height', '3000 ft AGL', ({ r, mem }) => mem.airborne && r.agl > 3000, 'Bütün hareketler yerden 3.000 ft üstünde bitsin'],
      ['Flaps', 'UP', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.02, 'Flap açıkken akrobasi yok', 'Flaps'],
      ['Fuel pump', 'ON', ({ s, mem }) => mem.airborne && s.engine.pump, 'Ters uçuşta basınç düşmesin', 'Fuel pump'],
      ['Entry speed', '125 KIAS (loop)', ({ r, mem }) => mem.airborne && r.ias > 118, 'Yunuslayarak hızlan; looping 3,5-4 g ile başlar. Tono: 110 kt'],
      ['G limits', '+6 / −3 g', ({ r, mem }) => mem.airborne && (r.gMax ?? 1) < 6 && (r.gMin ?? 1) > -3, 'Panelin ortasındaki ivmeölçer'],
    ] },
    { name: 'Approach & Landing', items: [
      ['Fuel selector', 'BOTH', ({ s }) => s.fuel.selector === 'BOTH', 'Orta konsoldaki seçici', 'Fuel selector'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı kol ileri', 'Mixture'],
      ['Propeller', 'MAX RPM', ({ s }) => (s.engine.prop ?? 1) > 0.95, 'Finalde orta kol tam ileri', 'Propeller'],
      ['Fuel pump', 'ON', ({ s }) => s.engine.pump, 'FUEL PUMP', 'Fuel pump'],
      ['Flaps', 'LDG (below 110 KIAS)', ({ fm }) => fm.controls.flaps > 0.95, '] tuşu', 'Flaps'],
      ['Final speed', `${vref} KIAS`, ({ r, mem }) => mem.airborne && Math.abs(r.ias - vref) < 8, 'Eşikte 65 kt'],
    ] },
    { name: 'Shutdown', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.onGround && fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONIC MASTER', 'Avionics'],
      ['Mixture gate', 'OPEN', ({ r }) => !r.engineRunning, 'Karışım kolunun yanındaki kilide tıkla', 'Mixture gate'],
      ['Mixture', 'CUT OFF', ({ s }) => s.engine.mixture < 0.05, 'Kırmızı kol en geri', 'Mixture'],
      ['Magnetos', 'OFF', ({ s }) => s.engine.magnetos === 0, 'Motor durunca', 'Magnetos'],
      ['Generator', 'OFF', ({ s }) => !s.electrical.gen1, 'GENERATOR', 'Generator'],
      ['Battery', 'OFF', ({ s }) => !s.electrical.battery, 'BATTERY', 'Battery'],
      ['Fuel cock', 'CLOSED', ({ s }) => !s.fuel.cock, 'Koltukların arasındaki kırmızı musluk', 'Fuel cock'],
    ] },
  ];
}

export function g115Actions(v = {}) {
  const A = singleActions(v), pct = ({ s }) => `%${N(s.engine.mixture * 100)}`;
  A['Starter|PRESS'] = ({ s, r }) => (!s.electrical.battery ? 'Önce batarya' : !s.fuel.cock ? 'Önce yakıt musluğu' : !(s.engine.mixture > 0.5) ? 'Önce karışım' : s.engine.magnetos !== 3 && !s.engine.magnetos ? 'Önce manyetolar' : `Marş · ${N(r.rpm || 0)} rpm`);
  A['Mixture|CUT OFF'] = pct; A['Magnetos|BOTH'] = A['Magnetos|OFF'] = ({ s }) => ['OFF', 'R', 'L', 'BOTH', 'START'][s.engine.magnetos] ?? '?';
  A['Propeller|MAX RPM'] = ({ s, r }) => `%${N((s.engine.prop ?? 1) * 100)} · ${N(r.rpm || 0)} rpm`;
  A['G limits|+6 / −3 g'] = ({ r }) => `${(r.gMin ?? 1).toFixed(1)} … ${(r.gMax ?? 1).toFixed(1)} g`; A['Height|3000 ft AGL'] = ({ r }) => `${N(r.agl || 0)} ft`;
  for (const k of ['UP', 'T/O', 'LDG (below 110 KIAS)']) A['Flaps|' + k] = ({ fm }) => `Şu an ${N((fm.flap || 0) * 40)}°`;
  return A;
}
