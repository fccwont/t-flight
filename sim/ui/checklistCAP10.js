// Checklists of the CAP 10 C (after the CAP 10 B flight manual, same airframe and engine). Same item format as checklist.js:
// [challenge, response, done(ctx), hint, guide]. Guides are control ids of sim/aircraft/cap10/cap10Cockpit.js. Condensed; not for real flight.
import { singleActions } from './checklistSingle.js';
const N = (v) => Math.round(v), K = (kt) => N(kt * 1.852), KH = (kt) => `${N(K(kt) / 5) * 5} km/h (${N(kt)} kt)`;
const both = ({ s }) => s.engine.magnetos === 3;

export function cap10Lists(v = {}) {
  const vr = v.vr ?? 59, vy = v.vy ?? 86, vref = v.vref ?? 62;
  return [
    { name: 'Before Start', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya panelin sol altındaki sarı kol', 'Parking brake'],
      ['Canopy', 'CLOSED', ({ sys }) => !sys.canopyOpen, 'U tuşu veya kanopinin önündeki kol', 'Canopy'],
      ['Circuit breakers', 'ALL IN', ({ s }) => !Object.values(s.cb || {}).includes(false), 'Panelin sağ altındaki iki sıra sigorta takılı olmalı'],
      ['Fuel selector', 'AVANT (front)', ({ s }) => s.fuel.selector === 'LEFT', 'Panelin altındaki seçici: akrobasi yalnız ön depoyla', 'Fuel selector'],
      ['Trim / flaps motors', 'ON', ({ s }) => !s.acro, 'TRIM / FLAPS ON şalteri yukarıda', 'Aerobatics'],
    ] },
    { name: 'Engine Start', items: [
      ['Master switch', 'ON', ({ s }) => s.electrical.battery, 'Sol alttaki büyük kırmızı şalter', 'Battery'],
      ['Alternator', 'ON', ({ s }) => s.electrical.gen1, 'Yanındaki küçük kırmızı şalter', 'Alternator'],
      ['Prime', 'PUMP 5 s · RICH', ({ sys, r, mem }) => r.engineRunning || mem.airborne || (sys.main?.prime || 0) > 0.5, 'Karışım tam ileri, ELECTRIC PUMP 5-10 sn açık', 'Fuel pump'],
      ['Fuel pump', 'OFF', ({ s, r, mem }) => mem.airborne || r.engineRunning || !s.engine.pump, 'Yakıt verince pompayı kapat', 'Fuel pump'],
      ['Mixture', 'CUT OFF', ({ s, r }) => r.engineRunning || s.engine.mixture < 0.05, 'Kırmızı kolu tam geri çek: motor böyle ateşler', 'Mixture'],
      ['Throttle', '1 CM', ({ s, r }) => s.engine.throttle < 0.25 || r.engineRunning, 'Gaz kolu neredeyse kapalı', 'Throttle'],
      ['Magnetos', '1+2', both, 'Panelin altındaki anahtar: sağ yarısına üç kez tıkla', 'Magnetos'],
      ['Starter', 'PRESS', ({ r }) => r.engineRunning, 'Anahtarın altındaki DÉMARREUR düğmesi', 'Starter'],
      ['Mixture', 'FULL RICH', ({ s, r }) => r.engineRunning && s.engine.mixture > 0.9, 'Motor tutar tutmaz tam ileri: 3 saniyen var', 'Mixture'],
      ['Oil pressure', 'IN GREEN (30 s)', ({ r }) => r.engineRunning && r.oilPress > 25, 'Sağdaki alt gösterge, OIL'],
    ] },
    { name: 'Before Taxi', items: [
      ['Avionics', 'ON', ({ s }) => s.electrical.avionics, 'AVIONIC şalteri', 'Avionics'],
      ['Horizon', 'ON', ({ s }) => s.horizon, 'HORIZON şalteri: ufuk 14 sn içinde doğrulur', 'Horizon'],
      ['Directional', 'ON', ({ s }) => s.dirGyro, 'DIRECTIONAL şalteri', 'Directional'],
      ['Directional gyro', 'SET TO COMPASS', ({ sys, mem }) => mem.airborne || Math.abs(sys.dgErr ?? 0) < 3, 'Cayronun sol altındaki düğme: üstteki pusulanın değerine getir (Shift: 10°)', 'Directional gyro'],
      ['Turn & bank', 'ON', ({ s }) => s.turnBank, 'TURN & BANK şalteri', 'Turn and bank'],
      ['Position lights', 'ON', ({ s }) => s.lights.nav, 'POSITION LIGHTS şalteri', 'Nav lights'],
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Altimetrenin sol altındaki düğme', 'Altimeter setting'],
      ['Transponder', 'SBY / ON', ({ s }) => s.xpdr.mode !== 'OFF', 'GTX 320A mod düğmesi', 'XPDR mode'],
      ['Parking brake', 'RELEASE', ({ fm, mem }) => mem.airborne || !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
    ] },
    { name: 'Run-up', items: [
      ['Magneto check', '1800 rpm · 1 / 2', ({ mem }) => mem.airborne || mem.magChk === 3, 'Fren çekili, 1800 dev/dk: anahtarı 1, sonra 2, sonra 1+2 yap; düşüş en çok 125 dev/dk', 'Magnetos'],
      ['Magnetos', '1+2', both, 'Anahtar 1+2 konumunda', 'Magnetos'],
      ['G meter', 'RESET', ({ r, mem }) => mem.airborne || (r.gMax ?? 1) < 1.3, 'Sağdaki ivmeölçerin sol altındaki düğme', 'G meter reset'],
    ] },
    { name: 'Before Takeoff', items: [
      ['Flaps', 'T/O', ({ fm, mem }) => mem.airborne || Math.abs(fm.controls.flaps - 0.375) < 0.1, '] tuşu veya FLAPS şalteri', 'Flaps'],
      ['Elevator trim', 'NEUTRAL', ({ fm, mem }) => mem.airborne || Math.abs(fm.controls.trim) < 0.12, 'Sarı lamba yanınca trim nötrdür (T / Y tuşları)', 'Elevator trim'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı kol tam ileri', 'Mixture'],
      ['Landing light', 'ON', ({ s, mem }) => mem.airborne || s.lights.landing, 'LANDING LIGHT şalteri (L tuşu)', 'Landing light'],
      ['Strobes', 'ON', ({ s, mem }) => mem.airborne || s.lights.strobe, 'STROBE LIGHTS şalteri', 'Strobes'],
      ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', 'GTX 320A mod düğmesi', 'XPDR mode'],
      ['Canopy', 'LOCKED', ({ sys }) => !sys.canopyOpen, 'Kol geride', 'Canopy'],
    ] },
    { name: 'Takeoff & Climb', items: [
      ['Power', 'FULL', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'Gazı yavaşça aç; uçak sola çeker, sağ pedal ver', 'Throttle'],
      ['Tail', 'UP', ({ r, mem }) => mem.airborne || r.ias > 40, '70 km/h civarında lövyeyi hafif ileri it, kuyruk kalksın'],
      ['Lift off', KH(vr), ({ mem }) => mem.airborne, 'Lövyeyi yumuşakça çek'],
      ['Climb speed', KH(vy), ({ r, mem }) => mem.airborne && Math.abs(r.ias - vy) < 8],
      ['Flaps', 'UP', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.02, '300 ft üstünde, [ tuşu', 'Flaps'],
    ] },
    { name: 'Aerobatics', items: [
      ['Height', '3000 ft AGL', ({ r, mem }) => mem.airborne && r.agl > 3000, 'Bütün hareketler yerden 1.500 ft üstünde bitsin'],
      ['Fuel selector', 'AVANT · 10 L +', ({ s, r }) => s.fuel.selector === 'LEFT' && (r.fuelFrontL ?? 99) >= 10, 'Ters uçuşta yalnız ön depo besler', 'Fuel selector'],
      ['Flaps', 'UP', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.02, 'Flap açıkken akrobasi yok', 'Flaps'],
      ['Trim / flaps motors', 'AEROBATICS', ({ s, mem }) => mem.airborne && s.acro, 'Şalter aşağıda: trim yanlışlıkla oynamaz', 'Aerobatics'],
      ['Entry speed', '220 km/h (120 kt) loop', ({ r, mem }) => mem.airborne && r.ias > 116, 'Looping ve tono 220-230, dönüşlü çıkış 200, ters looping 250 km/h'],
      ['G limits', '+6 / −4.5 g', ({ r, mem }) => mem.airborne && (r.gMax ?? 1) < 6 && (r.gMin ?? 1) > -4.5, 'Beyaz ve siyah ivmeölçer'],
    ] },
    { name: 'Approach & Landing', items: [
      ['Trim / flaps motors', 'ON', ({ s }) => !s.acro, 'TRIM / FLAPS ON şalteri yukarıda', 'Aerobatics'],
      ['Fuel selector', 'FULLER TANK', ({ s }) => s.fuel.selector !== 'OFF', 'Panelin altındaki seçici', 'Fuel selector'],
      ['Mixture', 'FULL RICH', ({ s }) => s.engine.mixture > 0.9, 'Kırmızı kol ileri', 'Mixture'],
      ['Fuel pump', 'ON', ({ s }) => s.engine.pump, 'ELECTRIC PUMP', 'Fuel pump'],
      ['Flaps', 'LDG (below 160 km/h)', ({ fm }) => fm.controls.flaps > 0.95, '] tuşu', 'Flaps'],
      ['Final speed', KH(vref), ({ r, mem }) => mem.airborne && Math.abs(r.ias - vref) < 7, 'Üç nokta için lövyeyi sonuna kadar çek, yönü pedalla tut'],
    ] },
    { name: 'Shutdown', items: [
      ['Parking brake', 'SET', ({ fm }) => fm.onGround && fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ['Avionics', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONIC şalteri', 'Avionics'],
      ['Mixture', 'CUT OFF', ({ s, r }) => !r.engineRunning && s.engine.mixture < 0.05, 'Kırmızı kol tam geri', 'Mixture'],
      ['Magnetos', '0', ({ s }) => s.engine.magnetos === 0, 'Motor durunca', 'Magnetos'],
      ['Alternator', 'OFF', ({ s }) => !s.electrical.gen1, 'Küçük kırmızı şalter', 'Alternator'],
      ['Master switch', 'OFF', ({ s }) => !s.electrical.battery, 'Büyük kırmızı şalter', 'Battery'],
      ['Fuel selector', 'FERMÉ', ({ s }) => s.fuel.selector === 'OFF', 'Seçici yukarıda (FERMÉ)', 'Fuel selector'],
      ['Canopy', 'OPEN', ({ sys }) => !!sys.canopyOpen, 'U tuşu', 'Canopy'],
    ] },
  ];
}

export function cap10Actions(v = {}) {
  const A = singleActions(v), mag = ({ s }) => ['0', '1', '2', '1+2', '1+2'][s.engine.magnetos] ?? '?', pct = ({ s }) => `%${N(s.engine.mixture * 100)}`, sel = ({ s, r }) => `${{ LEFT: 'AVANT', RIGHT: 'ARRIÈRE', OFF: 'FERMÉ' }[s.fuel.selector]} · ön ${N(r.fuelFrontL || 0)} L, arka ${N(r.fuelRearL || 0)} L`;
  A['Starter|PRESS'] = ({ s, r }) => (!s.electrical.battery ? 'Önce ana şalter' : s.fuel.selector === 'OFF' ? 'Önce yakıt seçici' : !s.engine.magnetos ? 'Önce manyetolar' : `Marş · ${N(r.rpm || 0)} rpm`);
  A['Prime|PUMP 5 s · RICH'] = ({ s, sys }) => (s.engine.mixture < 0.5 ? 'Önce karışım tam ileri' : !s.engine.pump ? 'Pompayı aç' : `Yakıt veriliyor · %${N(Math.min(1, (sys.main?.prime || 0) * 2) * 100)}`);
  A['Mixture|CUT OFF'] = A['Mixture|FULL RICH'] = pct; A['Magnetos|1+2'] = A['Magnetos|0'] = mag; A['Magneto check|1800 rpm · 1 / 2'] = (c) => `${mag(c)} · ${N(c.r.rpm || 0)} rpm`;
  A['Fuel selector|AVANT (front)'] = A['Fuel selector|AVANT · 10 L +'] = A['Fuel selector|FULLER TANK'] = A['Fuel selector|FERMÉ'] = sel;
  A['G limits|+6 / −4.5 g'] = ({ r }) => `${(r.gMin ?? 1).toFixed(1)} … ${(r.gMax ?? 1).toFixed(1)} g`; A['Height|3000 ft AGL'] = ({ r }) => `${N(r.agl || 0)} ft`; A['Entry speed|220 km/h (120 kt) loop'] = ({ r }) => `${K(r.ias || 0)} km/h`;
  A['Elevator trim|NEUTRAL'] = ({ fm }) => `%${N((fm.controls.trim || 0) * 100)}`; for (const k of ['UP', 'T/O', 'LDG (below 160 km/h)']) A['Flaps|' + k] = ({ fm }) => `Şu an ${N((fm.flap || 0) * 40)}°`;
  return A;
}
