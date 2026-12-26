// Interactive C172SP checklists (like X-Plane 12's): items tick themselves when the cockpit state matches,
// the next open item is highlighted, sections turn green when complete.
import { c402Lists, c402Actions, c402Track } from './checklistC402.js';
import { b58Lists, b58Actions } from './checklistB58.js';
import { b350Lists, b350Actions, b350Track } from './checklistB350.js';
import { sr22Lists, pa18Lists, singleActions, singleTrack } from './checklistSingle.js';
import { g115Lists, g115Actions } from './checklistG115.js';
import { cap10Lists, cap10Actions } from './checklistCAP10.js';
import { ea300Lists, ea300Actions } from './checklistEA300.js';
import { sf50Lists, sf50Actions } from './checklistSF50.js';
import { g120tpLists, g120tpActions, g120tpTrack } from './checklistG120TP.js';
const r1 = (x) => Math.round(x);

// Each item: [challenge, response, check(ctx) -> bool, optional hint]
// ctx = { s: sys.state, r: readouts, fm, sys, mem } (mem = remembered events, e.g. mags checked during run-up)
const LISTS = [
  {
    name: 'Before Start',
    items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya panelin sol altındaki kol', 'Parking brake'],
      ['Avionics master', 'OFF', ({ s }) => !s.electrical.avionics, 'Kontak anahtarının hemen sağındaki AVIONICS şalteri', 'Avionics BUS 1'],
      ['Fuel selector', 'BOTH', ({ s }) => s.fuel.selector === 'BOTH', 'Koltukların arasında, yerdeki döner seçici', 'Fuel selector'],
      ['Fuel shutoff valve', 'ON (in)', ({ s }) => s.fuel.shutoff, 'Yakıt seçicinin OFF konumu: seçicinin ön ucuna tıkla (açık/kapalı)', 'Fuel shutoff'],
      ['Master switch (BAT)', 'ON', ({ s }) => s.electrical.battery, 'Panelin en sol altı: kırmızı çift MASTER şalterinin SAĞ yarısı (BAT)', 'Master BAT'],
      ['Beacon', 'ON', ({ s }) => s.lights.beacon, 'Sol yoke\'un altındaki ışık şalterleri, alt sıra: NAV\'ın hemen sağı (BCN)', 'BEACON'],
    ],
  },
  {
    name: 'Engine Start',
    items: [
      ['Throttle', 'OPEN ¼ inch', ({ s }) => s.engine.throttle > 0.03 && s.engine.throttle < 0.25, 'Ortadaki siyah kol: biraz it (R tuşu veya sürükle), %5-20', 'Throttle'],
      ['Mixture', 'RICH', ({ s }) => s.engine.mixture > 0.9, 'Gazın sağındaki kırmızı kol: tam ileri (Shift+R veya sürükle)', 'Mixture'],
      ['Fuel pump', 'ON 3–5 s, then OFF', ({ s, mem }) => mem.primed && !s.engine.fuelPump, 'Primer: MASTER\'ın altındaki krom çekme düğmesi — çek, 3-5 sn sonra geri it (prime)', 'FUEL PUMP'],
      ['Propeller area', 'CLEAR', () => true],
      ['Ignition', 'START, release when running', ({ r }) => r.engineRunning, 'MASTER\'ın sağındaki kontak anahtarı (sol yoke\'un arkası): sağ yarısına tıklayarak BOTH\'a getir, sonra basılı tut = START, motor çalışınca bırak', 'Ignition'],
      ['Oil pressure', 'CHECK (green)', ({ r }) => r.engineRunning && (r.raw?.oilPress ?? r.oilPress) > 25, '30 sn içinde yeşile gelmeli'],
      ['Throttle', '1000 RPM', ({ r }) => r.engineRunning && r.rpm > 850 && r.rpm < 1250, 'Takometreye bak (sol alttaki büyük gösterge)', 'Throttle'],
      ['Alternator (ALT)', 'ON', ({ s }) => s.electrical.alternator, 'Kırmızı MASTER şalterinin SOL yarısı', 'Master ALT'],
      ['Avionics master', 'ON', ({ s }) => s.electrical.avionics, 'Kontak anahtarının sağındaki AVIONICS şalteri: telsizler açılır', 'Avionics BUS 1'],
    ],
  },
  {
    name: 'Before Taxi',
    items: [
      ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'Işık şalterleri alt sıra: PITOT\'un sağı', 'NAV O'],
      ['Taxi light', 'ON', ({ s }) => s.lights.taxi, 'Işık şalterleri üst sıra: LAND\'in solu', 'TAXI O'],
      ['Flaps', 'UP', ({ fm }) => fm.controls.flaps < 0.01, 'Panelin sağ altındaki flap kolu ([ ve ] tuşları)', 'Flaps'],
      ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Altimetrenin sol altındaki düğme: tekerle çevir', 'Altimeter setting'],
      ['Heading indicator', 'SET to compass', ({ r }) => Math.abs((((r.heading - (r.compass ?? r.trueHeading)) % 360) + 540) % 360 - 180) < 5, 'Pusula göstergesinin sol altındaki düğme: üstteki manyetik pusulaya eşitle', 'Heading indicator set'],
      ['Transponder', 'SBY', ({ s }) => s.xpdr.mode !== 'OFF', 'Telsiz yığınının en altındaki cihaz, mod düğmesi', 'Transponder mode'],
      ['Parking brake', 'RELEASE', ({ fm }) => !fm.controls.parkingBrake, 'V tuşu veya park freni kolu', 'Parking brake'],
    ],
  },
  {
    name: 'Run-up',
    items: [
      ['Parking brake', 'SET', ({ fm, mem }) => fm.controls.parkingBrake || mem.runupDone, 'V tuşu veya panelin sol altındaki kol', 'Parking brake'],
      ['Throttle', '1800 RPM', ({ r, mem }) => mem.runupDone || (r.rpm > 1700 && r.rpm < 1950)],
      ['Magnetos', 'CHECK L / R (drop < 150)', ({ mem }) => mem.magL && mem.magR, 'Anahtarı L ve R konumlarına alıp tekrar BOTH yap'],
      ['Magnetos', 'BOTH', ({ s }) => s.engine.magnetos === 3],
      ['Suction gauge', 'CHECK 4.5–5.4', ({ r }) => (r.suction ?? 5) > 4.4],
      ['Engine instruments', 'CHECK green', ({ r }) => r.engineRunning && (r.raw?.oilPress ?? 50) > 25],
      ['Throttle', 'IDLE, then 1000 RPM', ({ r, mem }) => mem.runupDone && r.rpm < 1250],
    ],
  },
  {
    name: 'Before Takeoff',
    items: [
      ['Flaps', '0°–10°', ({ fm }) => fm.controls.flaps < 0.4],
      ['Elevator trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.1 && fm.controls.trim < 0.35, 'Koltuklar arasındaki trim tekeri (T/G)', 'Elevator trim'],
      ['Mixture', 'RICH', ({ s }) => s.engine.mixture > 0.9, 'Gazın sağındaki kırmızı kol: tam ileri (Shift+R veya sürükle)', 'Mixture'],
      ['Fuel selector', 'BOTH', ({ s }) => s.fuel.selector === 'BOTH', 'Koltukların arasında, yerdeki döner seçici', 'Fuel selector'],
      ['Landing light', 'ON', ({ s }) => s.lights.landing, 'Işık şalterleri üst sıra: TAXI\'nin sağı (veya L tuşu)', 'LAND O'],
      ['Strobes', 'ON', ({ s }) => s.lights.strobe, 'Işık şalterleri alt sıra: en sağdaki (STROBE)', 'STROBE'],
      ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', 'Transponder mod düğmesini ALT\'a çevir', 'Transponder mode'],
      ['Parking brake', 'RELEASED', ({ fm }) => !fm.controls.parkingBrake],
    ],
  },
  {
    name: 'Takeoff & Climb',
    items: [
      ['Throttle', 'FULL', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne],
      ['Rotate', '55 KIAS', ({ mem }) => mem.airborne],
      ['Climb speed', '74 KIAS (Vy)', ({ r, mem }) => mem.airborne && Math.abs(r.ias - 74) < 8],
      ['Flaps', 'UP', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.01, 'Panelin sağ altındaki flap kolu ([ ve ] tuşları)', 'Flaps'],
      ['Landing light', 'OFF (above 1000 ft AGL)', ({ s, r }) => !s.lights.landing && r.agl > 1000], // r.agl is in ft
    ],
  },
  {
    name: 'Before Landing',
    items: [
      ['Fuel selector', 'BOTH', ({ s }) => s.fuel.selector === 'BOTH', 'Koltukların arasında, yerdeki döner seçici', 'Fuel selector'],
      ['Mixture', 'RICH', ({ s }) => s.engine.mixture > 0.9, 'Gazın sağındaki kırmızı kol: tam ileri (Shift+R veya sürükle)', 'Mixture'],
      ['Landing light', 'ON', ({ s }) => s.lights.landing, 'Işık şalterleri üst sıra: TAXI\'nin sağı (veya L tuşu)', 'LAND O'],
      ['Autopilot', 'OFF', ({ r }) => !r.ap?.on],
      ['Flaps', 'AS REQUIRED (30° final)', ({ fm }) => fm.controls.flaps > 0.6],
      ['Airspeed', '65 KIAS on final', ({ r }) => Math.abs(r.ias - 65) < 7],
    ],
  },
  {
    name: 'Shutdown',
    items: [
      ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya panelin sol altındaki kol', 'Parking brake'],
      ['Throttle', 'IDLE', ({ s }) => s.engine.throttle < 0.05],
      ['Avionics master', 'OFF', ({ s }) => !s.electrical.avionics, 'Kontak anahtarının hemen sağındaki AVIONICS şalteri', 'Avionics BUS 1'],
      ['Electrical equipment', 'OFF', ({ s }) => !s.lights.landing && !s.lights.taxi && !s.lights.strobe],
      ['Mixture', 'IDLE CUTOFF', ({ s }) => s.engine.mixture < 0.02, 'Kırmızı mixture kolunu tamamen geri çek', 'Mixture'],
      ['Ignition', 'OFF', ({ s, r }) => s.engine.magnetos === 0 && !r.engineRunning, 'Anahtarı OFF\'a çevir', 'Ignition'],
      ['Master switch', 'OFF', ({ s }) => !s.electrical.battery && !s.electrical.alternator, 'Kırmızı MASTER şalterinin iki yarısı da', 'Master BAT'],
    ],
  },
];


// Live "what to do now" text shown next to an unchecked item, e.g. "Çevir: 120° → 180° (+60°)".
const MAGS = ['OFF', 'R', 'L', 'BOTH', 'START'];
const pct = (v) => Math.round(v * 100);
const wrap = (a) => ((((a % 360) + 540) % 360) - 180);
const deg3 = (a) => String(((Math.round(a) % 360) + 360) % 360).padStart(3, '0') + '°';
const sw = (on, want = true) => (on === want ? '' : `Tıkla → ${want ? 'ON' : 'OFF'}`);
const ACTIONS = {
  'Parking brake|SET': ({ fm }) => (fm.controls.parkingBrake ? '' : 'Çek (V)'),
  'Parking brake|RELEASE': ({ fm }) => (fm.controls.parkingBrake ? 'Bırak (V)' : ''),
  'Parking brake|RELEASED': ({ fm }) => (fm.controls.parkingBrake ? 'Bırak (V)' : ''),
  'Avionics master|OFF': ({ s }) => sw(s.electrical.avionics, false),
  'Avionics master|ON': ({ s }) => sw(s.electrical.avionics, true),
  'Fuel selector|BOTH': ({ s }) => `Çevir: ${s.fuel.selector} → BOTH`,
  'Fuel shutoff valve|ON (in)': () => 'İçeri it (tıkla)',
  'Master switch (BAT)|ON': ({ s }) => sw(s.electrical.battery),
  'Beacon|ON': ({ s }) => sw(s.lights.beacon),
  'Throttle|OPEN ¼ inch': ({ s }) => `Gaz %${pct(s.engine.throttle)} → %10 ${s.engine.throttle < 0.03 ? '(biraz it, R)' : '(biraz çek, F)'}`,
  'Mixture|RICH': ({ s }) => `Mixture %${pct(s.engine.mixture)} → %100 (tam it)`,
  'Fuel pump|ON 3–5 s, then OFF': ({ s, mem }) => {
    if (mem.primed) return s.engine.fuelPump ? 'Şimdi kapat → OFF' : '';
    if (!s.engine.fuelPump) return s.engine.mixture < 0.5 ? 'Önce mixture RICH, sonra pompayı aç' : 'Aç → ON';
    return `Bekle… ${Math.min(3, mem.pumpT || 0).toFixed(1)} / 3 sn`;
  },
  'Ignition|START, release when running': ({ s }) => {
    const m = s.engine.magnetos;
    if (m < 3) return `Çevir: ${MAGS[m]} → BOTH (sağ yarıya tıkla)`;
    if (m === 3) return 'Sağ yarıya BASILI TUT → START';
    return 'Tut… motor çalışınca bırak';
  },
  'Oil pressure|CHECK (green)': ({ r }) => (r.engineRunning ? `Bekle… ${Math.round(r.raw?.oilPress ?? r.oilPress ?? 0)} psi (25+)` : 'Önce motoru çalıştır'),
  'Throttle|1000 RPM': ({ r }) => `${Math.round(r.rpm)} → 1000 RPM: gazı ${r.rpm < 1000 ? 'artır (R)' : 'azalt (F)'}`,
  'Alternator (ALT)|ON': ({ s }) => sw(s.electrical.alternator),
  'Nav lights|ON': ({ s }) => sw(s.lights.nav),
  'Taxi light|ON': ({ s }) => sw(s.lights.taxi),
  'Flaps|UP': ({ fm }) => `Flap ${Math.round(fm.controls.flaps * 30)}° → 0° ( [ )`,
  'Altimeter|SET': ({ r }) => {
    const d = Math.round(r.fieldElevFt - r.altitude);
    return `Çevir: ${Math.round(r.altitude)} → ${Math.round(r.fieldElevFt)} ft (teker ${d > 0 ? 'yukarı ↑' : 'aşağı ↓'})`;
  },
  'Heading indicator|SET to compass': ({ r }) => {
    const target = r.compass ?? r.trueHeading, d = Math.round(wrap(target - r.heading));
    return `Çevir: ${deg3(r.heading)} → ${deg3(target)} (${d > 0 ? '+' : ''}${d}°, teker ${d > 0 ? 'yukarı ↑' : 'aşağı ↓'}${Math.abs(d) >= 10 ? ', Shift = 10°' : ''})`;
  },
  'Transponder|SBY': ({ s }) => `Çevir: ${s.xpdr.mode} → SBY`,
  'Transponder|ALT': ({ s }) => `Çevir: ${s.xpdr.mode} → ALT`,
  'Throttle|1800 RPM': ({ r }) => `${Math.round(r.rpm)} → 1800 RPM: gazı ${r.rpm < 1800 ? 'artır (R)' : 'azalt (F)'}`,
  'Magnetos|CHECK L / R (drop < 150)': ({ s, mem }) => `Anahtar: L ${mem.magL ? '✓' : '…'} · R ${mem.magR ? '✓' : '…'} (şu an ${MAGS[s.engine.magnetos]})`,
  'Magnetos|BOTH': ({ s }) => `Çevir: ${MAGS[s.engine.magnetos]} → BOTH`,
  'Throttle|IDLE, then 1000 RPM': ({ r }) => `${Math.round(r.rpm)} → 1000 RPM (F)`,
  'Flaps|0°–10°': ({ fm }) => `Flap ${Math.round(fm.controls.flaps * 30)}° → 0-10° ( [ )`,
  'Elevator trim|TAKEOFF': ({ fm }) => `Trim ${fm.controls.trim < -0.1 ? 'burun yukarı (T)' : 'burun aşağı (G)'}`,
  'Mixture|RICH#2': ({ s }) => `Mixture %${pct(s.engine.mixture)} → %100`,
  'Landing light|ON': ({ s }) => sw(s.lights.landing),
  'Strobes|ON': ({ s }) => sw(s.lights.strobe),
  'Throttle|FULL': ({ s }) => `Gaz %${pct(s.engine.throttle)} → %100 (R basılı)`,
  'Rotate|55 KIAS': ({ r }) => `${Math.round(r.ias)} kt… 55'te lövyeyi hafif çek (S)`,
  'Climb speed|74 KIAS (Vy)': ({ r }) => `${Math.round(r.ias)} → 74 kt (${r.ias > 74 ? 'burnu kaldır' : 'burnu indir'})`,
  'Landing light|OFF (above 1000 ft AGL)': ({ s, r }) => (s.lights.landing ? (r.agl > 1000 ? 'Tıkla → OFF' : `${Math.round(r.agl)} ft AGL, 1000'i bekle`) : `${Math.round(r.agl)} / 1000 ft AGL`),
  'Autopilot|OFF': () => 'AP butonuna bas',
  'Flaps|AS REQUIRED (30° final)': ({ fm }) => `Flap ${Math.round(fm.controls.flaps * 30)}° → 30° ( ] )`,
  'Airspeed|65 KIAS on final': ({ r }) => `${Math.round(r.ias)} → 65 kt`,
  'Throttle|IDLE': ({ s }) => `Gaz %${pct(s.engine.throttle)} → %0 (F)`,
  'Electrical equipment|OFF': () => 'LAND, TAXI, STROBE → OFF',
  'Mixture|IDLE CUTOFF': ({ s }) => `Mixture %${pct(s.engine.mixture)} → %0 (tam çek)`,
  'Ignition|OFF': ({ s }) => `Çevir: ${MAGS[s.engine.magnetos]} → OFF`,
  'Master switch|OFF': () => 'İki yarısı da → OFF',
  'Fuel selector|BOTH#2': ({ s }) => `Çevir: ${s.fuel.selector} → BOTH`,
};

// ---------- Learjet 35A ----------
// Guide ids (5th item field) = hit-zone guide ids / label prefixes of the jet cockpit (sim/aircraft/jet/JetAircraft.js),
// documented in sim/CONTRACT.md. JetSystems state paths per the contract (engine1.fuel = true → lever out of cutoff).
export const JET_GUIDES = ['Battery', 'Gen 1', 'Gen 2', 'Avionics', 'Fuel cutoff 1', 'Fuel cutoff 2',
  'Engine 1 start', 'Engine 2 start', 'Thrust levers', 'Gear lever', 'Flaps', 'Speedbrake', 'Parking brake', 'Elevator trim',
  'Beacon', 'Nav lights', 'Strobe', 'Landing lights', 'Taxi light', 'Pitot heat', 'Crossfeed', 'Altimeter setting', 'Transponder mode'];
// Fallback ids tried after the generic one (the jet cockpit reuses the C172 panel switches and their ids). An item's
// guide becomes 'Battery|BAT': main.js asks the cockpit for each id in turn (C172 ids never contain '|').
export const JET_GUIDE_ALIASES = {
  Battery: ['BAT'], 'Gen 1': ['GEN'], 'Gen 2': ['GEN'], Avionics: ['Avionics BUS 1'], 'Fuel cutoff 1': ['Fuel cutoff'],
  'Fuel cutoff 2': ['Fuel cutoff'], 'Engine 1 start': ['Start 1'], 'Engine 2 start': ['Start 2'], 'Thrust levers': ['Throttle'],
  'Gear lever': ['Gear'], Beacon: ['BEACON'], 'Nav lights': ['NAV O'], Strobe: ['STROBE'], 'Landing lights': ['LAND O'],
  'Taxi light': ['TAXI O'], 'Pitot heat': ['PITOT'], 'Elevator trim': ['Trim'],
};
const withAliases = (lists) => {
  for (const l of lists) for (const it of l.items) if (it[4]) it[4] = [it[4], ...(JET_GUIDE_ALIASES[it[4]] || [])].join('|');
  return lists;
};
const jn = (r, k, i) => +(r[k]?.[i] ?? 0) || 0;
// per-engine "running": JetSystems may publish r.running[i]; otherwise N2 at/above idle
const engRun = (r, i) => (r.running?.[i] ?? r.engines?.[i]?.running ?? jn(r, 'n2', i) >= 45) && !!r.engineRunning;
const gearHandle = (s, fm) => s.gear?.handle ?? ((fm.controls.gear ?? 1) >= 0.5 ? 'DOWN' : 'UP');
const gearGreen = (r, fm) => (Array.isArray(r.gear?.green) ? r.gear.green.every(Boolean) : (fm.gearPos ?? 1) > 0.98);
const sbOut = (fm) => (fm.controls.speedbrake || 0) > 0.05;
const flapDeg = (fm) => Math.round((fm.controls.flaps || 0) * 40);

function jetLists(v) {
  const vr = v.vr ?? 120, vapp = (v.vref ?? 125) + 5;
  const eng = (i) => {
    const k = `engine${i + 1}`, n = i + 1, side = i ? 'Sağ' : 'Sol';
    // TFE731 start: START engages the starter-generator (igniters armed automatically), fuel is introduced above
    // 10 % N2 once the lever is out of cutoff, light-off, the starter drops out at 50 % N2, idle ≈ 56 % N2.
    return [
      [`Engine ${n} start`, 'PRESS', ({ r, mem }) => mem[`e${n}start`] || engRun(r, i), `${side} motor START butonuna bas: marş N2'yi döndürür, ateşleme otomatik`, `Engine ${n} start`],
      [`Engine ${n} fuel`, 'IDLE (at 10 % N2)', ({ s }) => !!s[k]?.fuel, `${side} gaz kolunun yakıt kesme mandalı: CUTOFF → IDLE (N2 %10'u geçince)`, `Fuel cutoff ${n}`],
      [`Engine ${n}`, 'STABILIZED (N2 > 50 %)', ({ r }) => engRun(r, i), 'N2 ~%50, N1 ~%25, ITT düşüyor, yağ basıncı yeşil'],
      [`Gen ${n}`, 'ON', ({ s }) => !!s.electrical[`gen${n}`], `GEN ${n} şalteri`, `Gen ${n}`],
    ];
  };
  return [
    {
      name: 'Before Start',
      items: [
        ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya orta konsoldaki park freni kolu', 'Parking brake'],
        ['Battery', 'ON', ({ s }) => s.electrical.battery, 'Elektrik panelindeki BAT şalteri', 'Battery'],
        ['Avionics master', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS şalteri: motorlar çalışana kadar kapalı', 'Avionics'],
        ['Thrust levers', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Orta konsoldaki iki gaz kolu: tamamen geri (F)', 'Thrust levers'],
        ['Fuel crossfeed', 'OFF', ({ s }) => !s.fuel?.crossfeed, 'Yakıt panelindeki CROSSFEED şalteri', 'Crossfeed'],
        ['Gear lever', 'DOWN (3 green)', ({ s, r, fm }) => gearHandle(s, fm) === 'DOWN' && gearGreen(r, fm), 'Ön paneldeki tekerlek başlıklı kol (G) — 3 yeşil ışık', 'Gear lever'],
        ['Beacon', 'ON', ({ s }) => s.lights.beacon, 'Işık şalterleri: BEACON', 'Beacon'],
      ],
    },
    { name: 'Engine Start', items: [...eng(0), ...eng(1),
      ['Avionics master', 'ON', ({ s }) => s.electrical.avionics, 'AVIONICS şalteri: telsizler ve otopilot açılır', 'Avionics']] },
    {
      name: 'Before Taxi',
      items: [
        ['Pitot heat', 'ON', ({ s }) => s.pitotHeat, 'PITOT HEAT şalteri', 'Pitot heat'],
        ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'Işık şalterleri: NAV', 'Nav lights'],
        ['Taxi light', 'ON', ({ s }) => s.lights.taxi, 'Işık şalterleri: TAXI', 'Taxi light'],
        ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Altimetre ayar düğmesi: tekerle çevir', 'Altimeter setting'],
        ['Transponder', 'SBY', ({ s }) => s.xpdr.mode !== 'OFF', 'Transponder mod düğmesi', 'Transponder mode'],
        ['Parking brake', 'RELEASE', ({ fm }) => !fm.controls.parkingBrake, 'V tuşu veya park freni kolu', 'Parking brake'],
      ],
    },
    {
      name: 'Before Takeoff',
      items: [
        ['Flaps', '8° or 20° (takeoff)', ({ fm }) => fm.controls.flaps > 0.1 && fm.controls.flaps < 0.6, 'Flap kolu ([ ve ] tuşları): 8° veya 20°', 'Flaps'],
        ['Elevator trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.15 && fm.controls.trim < 0.4, 'Trim: T burun yukarı, Y burun aşağı', 'Elevator trim'],
        ['Speedbrake', 'RETRACTED', ({ fm }) => !sbOut(fm), 'Spoiler kolu tamamen ileri (N)', 'Speedbrake'],
        ['Gear lever', 'DOWN (3 green)', ({ s, r, fm }) => gearHandle(s, fm) === 'DOWN' && gearGreen(r, fm), 'İniş takımı kolu aşağıda, 3 yeşil', 'Gear lever'],
        ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'Işık şalterleri: LANDING (veya L tuşu)', 'Landing lights'],
        ['Strobes', 'ON', ({ s }) => s.lights.strobe, 'Işık şalterleri: STROBE', 'Strobe'],
        ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', 'Transponder mod düğmesini ALT\'a çevir', 'Transponder mode'],
        ['Parking brake', 'RELEASED', ({ fm }) => !fm.controls.parkingBrake, 'V tuşu', 'Parking brake'],
      ],
    },
    {
      name: 'Takeoff & Climb',
      items: [
        ['Thrust levers', 'TAKEOFF (full)', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'R tuşunu basılı tut: iki kol tam ileri', 'Thrust levers'],
        ['Rotate', `${vr} KIAS (Vr)`, ({ mem }) => mem.airborne],
        ['Gear lever', 'UP (positive rate)', ({ s, fm, mem }) => mem.airborne && gearHandle(s, fm) === 'UP', 'Pozitif tırmanış görünce G tuşu', 'Gear lever'],
        ['Flaps', 'UP (above 150 KIAS)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.01, '[ tuşu ile kademe kademe', 'Flaps'],
        ['Climb speed', '250 KIAS', ({ r, mem }) => mem.airborne && Math.abs(r.ias - 250) < 15],
        ['Landing lights', 'OFF (above 10,000 ft)', ({ s, r }) => !s.lights.landing && r.altitude > 10000, 'Işık şalterleri: LANDING (veya L tuşu)', 'Landing lights'],
      ],
    },
    {
      name: 'Approach',
      items: [
        ['Speedbrake', 'RETRACTED', ({ fm }) => !sbOut(fm), 'Spoiler kolu ileri (N)', 'Speedbrake'],
        ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'Işık şalterleri: LANDING (veya L tuşu)', 'Landing lights'],
        ['Airspeed', '160 → 140 KIAS', ({ r }) => r.ias < 170],
        ['Flaps', '8° → 20°', ({ fm }) => fm.controls.flaps > 0.19, '] tuşu ile 8°, sonra 20°', 'Flaps'],
        ['Gear lever', 'DOWN (glidepath)', ({ s, fm }) => gearHandle(s, fm) === 'DOWN', 'Süzülüş yolu yakalanınca G tuşu', 'Gear lever'],
      ],
    },
    {
      name: 'Landing',
      items: [
        ['Gear lever', 'DOWN (3 green)', ({ s, r, fm }) => gearHandle(s, fm) === 'DOWN' && gearGreen(r, fm), 'İniş takımı kolu aşağı (G), 3 yeşil ışık', 'Gear lever'],
        ['Flaps', '40° (full)', ({ fm }) => fm.controls.flaps > 0.95, '] tuşu ile 40°', 'Flaps'],
        ['Speedbrake', 'RETRACTED', ({ fm }) => !sbOut(fm), 'Spoiler kolu ileri (N)', 'Speedbrake'],
        ['Autopilot', 'OFF', ({ r }) => !r.ap?.on],
        ['Airspeed', `Vref+5 (${vapp} KIAS)`, ({ r }) => Math.abs(r.ias - vapp) < 8],
      ],
    },
    {
      name: 'Shutdown',
      items: [
        ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'V tuşu veya park freni kolu', 'Parking brake'],
        ['Thrust levers', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Gaz kolları tamamen geri (F)', 'Thrust levers'],
        ['Avionics master', 'OFF', ({ s }) => !s.electrical.avionics, 'AVIONICS şalteri', 'Avionics'],
        ['Exterior lights', 'OFF', ({ s }) => !s.lights.landing && !s.lights.taxi && !s.lights.strobe],
        ['Engine 1 fuel', 'CUTOFF', ({ s }) => !s.engine1?.fuel, 'Sol gaz kolunun yakıt kesme mandalı: CUTOFF', 'Fuel cutoff 1'],
        ['Engine 2 fuel', 'CUTOFF', ({ s }) => !s.engine2?.fuel, 'Sağ gaz kolunun yakıt kesme mandalı: CUTOFF', 'Fuel cutoff 2'],
        ['Engines', 'STOPPED', ({ r }) => !r.engineRunning],
        ['Generators', 'OFF', ({ s }) => !s.electrical.gen1 && !s.electrical.gen2, 'GEN 1 ve GEN 2 şalterleri', 'Gen 1'],
        ['Battery', 'OFF', ({ s }) => !s.electrical.battery, 'BAT şalteri', 'Battery'],
      ],
    },
  ];
}

function jetActions(v) {
  const vr = v.vr ?? 120, vapp = (v.vref ?? 125) + 5;
  const A = {
    'Parking brake|SET': ACTIONS['Parking brake|SET'],
    'Parking brake|RELEASE': ACTIONS['Parking brake|RELEASE'],
    'Parking brake|RELEASED': ACTIONS['Parking brake|RELEASED'],
    'Battery|ON': ({ s }) => sw(s.electrical.battery),
    'Battery|OFF': ({ s }) => sw(s.electrical.battery, false),
    'Avionics master|OFF': ({ s }) => sw(s.electrical.avionics, false),
    'Avionics master|ON': ({ s }) => sw(s.electrical.avionics, true),
    'Thrust levers|IDLE': ({ s }) => `Gaz %${pct(s.engine.throttle)} → %0 (F)`,
    'Thrust levers|TAKEOFF (full)': ({ s }) => `Gaz %${pct(s.engine.throttle)} → %100 (R basılı)`,
    'Fuel crossfeed|OFF': ({ s }) => sw(!!s.fuel?.crossfeed, false),
    'Gear lever|DOWN (3 green)': ({ s, r, fm }) => (gearHandle(s, fm) !== 'DOWN' ? 'Kolu indir (G)' : gearGreen(r, fm) ? '' : r.powered === false ? 'Batarya ON → 3 yeşil ışık' : 'Bekle… takım iniyor'),
    'Gear lever|DOWN (glidepath)': ({ s, fm }) => (gearHandle(s, fm) !== 'DOWN' ? 'Kolu indir (G)' : ''),
    'Gear lever|UP (positive rate)': ({ r, fm }) => (fm.onGround ? 'Önce kalkış' : r.vsi > 100 ? 'Kolu kaldır (G)' : 'Pozitif tırmanışı bekle'),
    'Beacon|ON': ({ s }) => sw(s.lights.beacon),
    'Pitot heat|ON': ({ s }) => sw(s.pitotHeat),
    'Nav lights|ON': ({ s }) => sw(s.lights.nav),
    'Taxi light|ON': ({ s }) => sw(s.lights.taxi),
    'Landing lights|ON': ({ s }) => sw(s.lights.landing),
    'Strobes|ON': ({ s }) => sw(s.lights.strobe),
    'Altimeter|SET': ACTIONS['Altimeter|SET'],
    'Transponder|SBY': ACTIONS['Transponder|SBY'],
    'Transponder|ALT': ACTIONS['Transponder|ALT'],
    'Flaps|8° or 20° (takeoff)': ({ fm }) => `Flap ${flapDeg(fm)}° → 8° veya 20° ( ${fm.controls.flaps < 0.1 ? ']' : '['} )`,
    'Elevator trim|TAKEOFF': ({ fm }) => `Trim ${fm.controls.trim < -0.15 ? 'burun yukarı (T)' : 'burun aşağı (Y)'}`,
    'Speedbrake|RETRACTED': () => 'Spoiler kapat (N)',
    [`Rotate|${vr} KIAS (Vr)`]: ({ r }) => `${Math.round(r.ias)} kt… ${vr}'te lövyeyi çek (S), ~10° burun yukarı`,
    'Flaps|UP (above 150 KIAS)': ({ fm, r }) => (r.ias < 150 ? `${Math.round(r.ias)} kt — 150'yi bekle` : `Flap ${flapDeg(fm)}° → 0° ( [ )`),
    'Climb speed|250 KIAS': ({ r }) => `${Math.round(r.ias)} → 250 kt (${r.ias > 250 ? 'burnu kaldır' : 'burnu indir'})`,
    'Landing lights|OFF (above 10,000 ft)': ({ s, r }) => (s.lights.landing ? (r.altitude > 10000 ? 'Tıkla → OFF' : `${Math.round(r.altitude)} ft, 10.000'i bekle`) : `${Math.round(r.altitude)} / 10.000 ft`),
    'Airspeed|160 → 140 KIAS': ({ r }) => `${Math.round(r.ias)} → 160 kt (gazı azalt, gerekirse spoiler)`,
    'Flaps|8° → 20°': ({ fm }) => `Flap ${flapDeg(fm)}° → 20° ( ] )`,
    'Flaps|40° (full)': ({ fm }) => `Flap ${flapDeg(fm)}° → 40° ( ] )`,
    'Autopilot|OFF': () => 'AP butonuna bas',
    [`Airspeed|Vref+5 (${vapp} KIAS)`]: ({ r }) => `${Math.round(r.ias)} → ${vapp} kt`,
    'Exterior lights|OFF': () => 'LANDING, TAXI, STROBE → OFF',
    'Engines|STOPPED': ({ r }) => `N2 %${Math.round(jn(r, 'n2', 0))} / %${Math.round(jn(r, 'n2', 1))} — yakıtı kes`,
    'Generators|OFF': ({ s }) => `GEN 1 ${s.electrical.gen1 ? '→ OFF' : '✓'} · GEN 2 ${s.electrical.gen2 ? '→ OFF' : '✓'}`,
  };
  for (const i of [0, 1]) {
    const n = i + 1;
    A[`Engine ${n} start|PRESS`] = ({ s, r }) => (!s.electrical.battery ? 'Önce batarya ON' : r.engines?.[i]?.startFail === 'power' ? 'Marş için güç yok (batarya / GEN)' : `START ${n}'e bas`);
    A[`Engine ${n} fuel|IDLE (at 10 % N2)`] = ({ r }) => (jn(r, 'n2', i) < 10 ? `N2 %${Math.round(jn(r, 'n2', i))} — %10'u geçince → IDLE` : 'Şimdi → IDLE (tıkla)');
    A[`Engine ${n}|STABILIZED (N2 > 50 %)`] = ({ r }) => `Bekle… N2 %${Math.round(jn(r, 'n2', i))} · N1 %${Math.round(jn(r, 'n1', i))} · ITT ${Math.round(jn(r, 'itt', i))}°C`;
    A[`Gen ${n}|ON`] = ({ s }) => sw(!!s.electrical[`gen${n}`]);
    A[`Engine ${n} fuel|CUTOFF`] = () => 'Kes → CUTOFF (tıkla)';
  }
  return A;
}


// ---------- Boeing 777-9 ----------
// Guide ids = hit-zone guide ids of sim/aircraft/b779/b779Deck.js (FG 777X deck). sys.b779 = the deck: s.apu (0..1
// spool), s.apuSel, s.pump[3][2], s.startSel, s.ledp / redp / lacmp..., abStep (-2 RTO .. 5 MAX), cas(r).
const b7 = (sys) => sys.b779 || { s: { apu: 0, apuSel: 0, pump: [[0, 0], [0, 0], [0, 0]], startSel: [0, 0], wh: [0, 0, 0, 0], abStep: -1, seatbelt: 0, ledp: 0, redp: 0, lacmp: 0, racmp: 0, c1adp: 0, c2adp: 0, bleedApu: 0 }, hydPress: () => [0, 0, 0], cp: null };
const b7flapName = (fm) => { const N = fm.spec.flapNotches || [0], f = fm.controls.flaps || 0; const i = N.reduce((b, n, k) => (Math.abs(n - f) < Math.abs(N[b] - f) ? k : b), 0); return fm.spec.flapNames?.[i] ?? ''; };
const b7tips = (sys) => sys.b779?.cp?.ac?.tip ?? 1;
export function b779Lists(v) {
  const vr = v.vr ?? 155, vref = v.vref ?? 150;
  const eng = (i) => {
    const n = i + 1, side = i ? 'R' : 'L';
    return [
      [`Engine ${side} START selector`, 'START', ({ sys, r }) => (b7(sys).s.startSel[i] === 1) || jn(r, 'n2', i) > 20 || engRun(r, i), `Tavan paneli, motor bölümü: ${side} START seçicisi → START (APU havası gerekir)`, `Engine ${n} start`],
      [`FUEL CONTROL ${side}`, 'RUN (N2 > 20 %)', ({ s }) => !!s[`engine${n}`]?.fuel, `Orta konsol, gaz kollarının arkası: FUEL CONTROL ${side} → RUN (N2 %20'yi geçince)`, `Fuel cutoff ${n}`],
      [`Engine ${side}`, 'STABILIZED', ({ r }) => engRun(r, i), 'N2 ~%60, EGT düşüyor, seçici NORM\'a döner'],
    ];
  };
  return [
    {
      name: 'Preflight (cold & dark)',
      items: [
        ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'Orta konsol solunda park freni kolu (V)', 'Parking brake'],
        ['FUEL CONTROL switches', 'CUTOFF', ({ s }) => !s.engine1?.fuel && !s.engine2?.fuel, 'Orta konsol: iki FUEL CONTROL şalteri aşağı', 'Fuel cutoff 1'],
        ['Gear lever', 'DOWN', ({ s, fm }) => gearHandle(s, fm) === 'DOWN', 'Ana panel sağda: tekerlek başlıklı kol', 'Gear lever'],
        ['BATTERY', 'ON', ({ s }) => s.electrical.battery, 'Tavan paneli, elektrik bölümü: BATTERY butonu (OFF ışığı söner)', 'Battery'],
        ['APU selector', 'START → ON', ({ sys }) => b7(sys).s.apuSel > 0 && (b7(sys).s.apu > 0 || b7(sys).s.apuStart), 'Tavan paneli: APU düğmesi sağa START, ON\'a geri döner', 'APU'],
        ['APU', 'RUNNING', ({ sys }) => b7(sys).s.apu >= 1, 'EICAS: APU RUNNING (~45 s)'],
        ['APU GEN / APU BLEED', 'ON', ({ sys }) => !!b7(sys).s.apuGenSw && !!b7(sys).s.bleedApu, 'APU GEN butonu (elektrik) + APU BLEED (hava paneli)', 'APU gen'],
        ['Hydraulic pumps', 'L/R ENG ON · ELEC AUTO', ({ sys }) => { const s = b7(sys).s; return s.ledp && s.redp && s.lacmp >= 1 && s.racmp >= 1; }, 'Tavan paneli, hidrolik: L/R ENG butonları, L/R ELEC düğmeleri AUTO', 'Hyd pumps'],
        ['Fuel pumps', 'ON (L + R)', ({ sys }) => { const p = b7(sys).s.pump; return p[0][0] && p[0][1] && p[2][0] && p[2][1]; }, 'Tavan paneli, yakıt: L FWD / AFT ve R FWD / AFT pompaları', 'Fuel pumps'],
        ['Window heat', 'ON', ({ sys }) => b7(sys).s.wh.every(Boolean), 'Tavan paneli: dört WINDOW HEAT butonu', 'Window heat'],
        ['Seat belts', 'ON / AUTO', ({ sys }) => b7(sys).s.seatbelt >= 1, 'Tavan paneli: SEAT BELTS düğmesi', 'Seat belts'],
        ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'EFIS paneli: BARO düğmesi', 'Altimeter setting'],
        ['MCP', 'A/T ARM · F/D ON · speed / heading / altitude', ({ sys }) => { const cp = b7(sys).cp; return !!cp && cp.at.arm && cp.fd[0] && cp.mcp.alt >= 3000; }, 'Glareshield: A/T ARM şalterleri, F/D, IAS, HDG, ALT pencereleri', 'A/T arm'],
      ],
    },
    {
      name: 'Engine Start',
      items: [
        ['Beacon', 'ON', ({ s }) => s.lights.beacon, 'Tavan paneli, ışıklar: BEACON', 'Beacon'],
        ['Packs', 'OFF (start: more bleed)', ({ sys }) => !b7(sys).s.lpack && !b7(sys).s.rpack, 'Hava paneli: PACK L / R', 'Packs'],
        ...eng(1), ...eng(0),
        ['Packs', 'AUTO', ({ sys }) => b7(sys).s.lpack && b7(sys).s.rpack, 'Hava paneli: PACK L / R tekrar açık', 'Packs'],
        ['APU selector', 'OFF', ({ sys }) => b7(sys).s.apuSel === 0, 'Motorlar çalışınca APU kapatılır', 'APU'],
      ],
    },
    {
      name: 'Before Taxi',
      items: [
        ['Generators', 'L / R GEN CTRL ON', ({ s, r }) => !!s.electrical.gen1 && !!s.electrical.gen2 && !!r.genOnline?.[0], 'Tavan paneli: L ve R GEN CTRL', 'Gen 1'],
        ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'Işık paneli: NAV', 'Nav lights'],
        ['Taxi light', 'ON', ({ s }) => s.lights.taxi, 'Işık paneli: TAXI', 'Taxi light'],
        ['Autobrake', 'RTO', ({ sys }) => b7(sys).s.abStep === -2, 'Ana panel, iniş takımı kolunun solu: AUTOBRAKE düğmesi RTO', 'Autobrake'],
        ['Transponder', 'XPNDR / TA-RA', ({ s }) => s.xpdr.mode === 'ON' || s.xpdr.mode === 'ALT', 'Orta konsol: transponder mod düğmesi', 'Transponder mode'],
        ['Parking brake', 'RELEASE', ({ fm }) => !fm.controls.parkingBrake, 'Park freni kolu (V)', 'Parking brake'],
      ],
    },
    {
      name: 'Before Takeoff',
      items: [
        ['Flaps', '15 or 20', ({ fm }) => { const f = b7flapName(fm); return f === '15' || f === '20'; }, 'Orta konsol: flap kolu (tık: bir kademe aşağı)', 'Flaps'],
        ['Wingtips', 'EXTENDED', ({ sys }) => b7tips(sys) > 0.99, 'Tavan paneli: WINGTIP düğmesi (yerde, ~20 s) — U tuşu', 'Wingtips'],
        ['Stab trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.3 && fm.controls.trim < 0.5, 'Orta konsol trim / T ve Y tuşları', 'Elevator trim'],
        ['Speedbrake', 'DOWN', ({ fm }) => !sbOut(fm), 'Orta konsol sol: speedbrake kolu ileri', 'Speedbrake'],
        ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'Işık paneli: LANDING L / NOSE / R', 'Landing lights'],
        ['Strobe', 'ON', ({ s }) => s.lights.strobe, 'Işık paneli: STROBE', 'Strobe'],
        ['Transponder', 'TA/RA (ALT)', ({ s }) => s.xpdr.mode === 'ALT', 'Transponder mod düğmesi ALT', 'Transponder mode'],
        ['EICAS', 'no CONFIG warning', ({ sys, r }) => !(sys.b779?.cas?.(r) || []).some((m) => /^CONFIG/.test(m[0]))],
      ],
    },
    {
      name: 'Takeoff & Climb',
      items: [
        ['TO/GA (A/T THR REF)', 'PUSH', ({ sys, s, mem }) => (b7(sys).cp?.at.on && b7(sys).cp?.at.mode === 'N1') || s.engine.throttle > 0.9 || mem.airborne, 'Gaz kollarına Shift+tık (A/T ARM açık) ya da kolları ileri it', 'TO/GA'],
        ['Rotate', `${vr} KIAS (Vr)`, ({ mem }) => mem.airborne],
        ['Gear', 'UP (positive rate)', ({ s, fm, mem }) => mem.airborne && gearHandle(s, fm) === 'UP', 'İniş takımı kolu yukarı', 'Gear lever'],
        ['A/P', 'ENGAGE (above 200 ft)', ({ r }) => !!r.ap?.on, 'Glareshield: A/P butonu', 'A/P'],
        ['LNAV / FLCH', 'SELECT', ({ sys }) => { const cp = b7(sys).cp; return !!cp && (cp.lnav || cp.flch || cp.vsMode); }, 'Glareshield: LNAV (varış havalimanı) ve FLCH SPD', 'LNAV'],
        ['Flaps', 'UP (flap speeds)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.01, 'Flap kolu: Shift+tık ile kademe kademe yukarı', 'Flaps'],
        ['Autobrake', 'OFF', ({ sys, mem }) => mem.airborne && b7(sys).s.abStep === -1, 'AUTOBRAKE düğmesi OFF', 'Autobrake'],
        ['Landing lights', 'OFF (above 10,000 ft)', ({ s, r }) => !s.lights.landing && r.altitude > 10000, 'Işık paneli: LANDING', 'Landing lights'],
      ],
    },
    {
      name: 'Approach & Landing',
      items: [
        ['Autobrake', '2 / 3', ({ sys }) => b7(sys).s.abStep >= 2 && b7(sys).s.abStep <= 3, 'AUTOBRAKE düğmesi', 'Autobrake'],
        ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'Işık paneli: LANDING', 'Landing lights'],
        ['APP', 'ARM (ILS)', ({ r }) => r.ap?.lateral === 'APR' || !!r.ap?.armLat, 'Glareshield: APP', 'APP'],
        ['Speedbrake', 'ARMED', ({ sys, fm }) => !!b7(sys).cp?.sbArmed || sbOut(fm), 'Speedbrake kolu: tık → ARMED', 'Speedbrake'],
        ['Gear', 'DOWN', ({ s, r, fm }) => gearHandle(s, fm) === 'DOWN' && gearGreen(r, fm), 'İniş takımı kolu aşağı', 'Gear lever'],
        ['Flaps', '30', ({ fm }) => b7flapName(fm) === '30', 'Flap kolu 25 → 30', 'Flaps'],
        ['Airspeed', `Vref30 + 5 (${vref + 5} KIAS)`, ({ r }) => Math.abs(r.ias - vref - 5) < 10],
      ],
    },
    {
      name: 'Shutdown',
      items: [
        ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'Park freni kolu', 'Parking brake'],
        ['FUEL CONTROL switches', 'CUTOFF', ({ s }) => !s.engine1?.fuel && !s.engine2?.fuel, 'Orta konsol: FUEL CONTROL L / R aşağı', 'Fuel cutoff 1'],
        ['Wingtips', 'FOLDED', ({ sys }) => b7tips(sys) < 0.01, 'WINGTIP düğmesi (U)', 'Wingtips'],
        ['Fuel pumps', 'OFF', ({ sys }) => b7(sys).s.pump.flat().every((p) => !p), 'Yakıt paneli: tüm pompalar', 'Fuel pumps'],
        ['Beacon', 'OFF', ({ s, r }) => !s.lights.beacon && !r.engineRunning, 'Motorlar durunca BEACON', 'Beacon'],
        ['BATTERY', 'OFF', ({ s }) => !s.electrical.battery, 'Tavan paneli: BATTERY', 'Battery'],
      ],
    },
  ];
}
// ---------- Boeing 747-400 ----------
// Guide ids = hit-zone guide ids of sim/aircraft/b744/b744Deck.js (FG 747-400 deck). sys.b744 = the deck: s (bat,
// apuSel, apu 0..1, apuGen[2], ext[2], genCtl[4], start[4], fuelRun[4], pump[4][2], xfeed[4], edp[4], dem[4], pack[3],
// apuBleed, wh[2], irs[3], seatbelt, abStep), eng[4] (run, f), cas(r), hydPress(), n2(i), genOn(i), acPower().
const b4 = (sys) => sys.b744 || { s: { bat: false, stby: 0, apuSel: 0, apu: 0, apuGen: [0, 0], ext: [0, 0], genCtl: [0, 0, 0, 0], start: [0, 0, 0, 0], fuelRun: [0, 0, 0, 0], pump: [[0, 0], [0, 0], [0, 0], [0, 0]], xfeed: [0, 0, 0, 0], edp: [0, 0, 0, 0], dem: [0, 0, 0, 0], pack: [0, 0, 0], apuBleed: 0, wh: [0, 0], irs: [0, 0, 0], yd: [0, 0], seatbelt: 0, abStep: -1 }, eng: [{}, {}, {}, {}], hydPress: () => [0, 0, 0, 0], acPower: () => false, n2: () => 0, n1: () => 0, egt: () => 0, genOn: () => false, cp: null };
export function b744Lists(v) {
  const vr = v.vr ?? 160, vref = v.vref ?? 152;
  const eng = (i) => {
    const n = i + 1;
    return [
      [`ENGINE START ${n}`, 'PULL', ({ sys }) => !!b4(sys).s.start[i] || b4(sys).n2(i) > 20 || !!b4(sys).eng[i].run, `Tavan paneli, motor bölümü: START ${n} düğmesini çek (bleed havası: APU BLEED)`, `Engine ${n} start`],
      [`FUEL CONTROL ${n}`, 'RUN (N2 > 20 %)', ({ sys }) => !!b4(sys).s.fuelRun[i], `Orta konsol, gaz kollarının arkası: FUEL CONTROL ${n} → RUN (N2 %20'yi geçince)`, `Fuel cutoff ${n}`],
      [`Engine ${n}`, 'STABILIZED', ({ sys }) => !!b4(sys).eng[i].run, 'N2 ~%65, EGT düşüyor, START düğmesi kendiliğinden içeri girer'],
    ];
  };
  return [
    {
      name: 'Preflight (cold & dark)',
      items: [
        ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'Orta konsolun solunda kırmızı park freni kolu', 'Parking brake'],
        ['FUEL CONTROL switches', 'CUTOFF', ({ sys }) => b4(sys).s.fuelRun.every((x) => !x), 'Orta konsol: dört FUEL CONTROL şalteri CUTOFF', 'Fuel cutoff 1'],
        ['Gear lever', 'DOWN', ({ s, fm }) => gearHandle(s, fm) === 'DOWN', 'Ana panel, orta sağ: tekerlek başlıklı kol', 'Gear lever'],
        ['BATTERY', 'ON', ({ sys }) => !!b4(sys).s.bat, 'Tavan paneli, elektrik bölümü: BATTERY butonu (OFF yazısı söner)', 'Battery'],
        ['STANDBY POWER', 'AUTO', ({ sys }) => b4(sys).s.stby === 1, 'Tavan paneli: STANDBY POWER düğmesi AUTO', 'Standby power'],
        ['IRS (L / C / R)', 'NAV', ({ sys }) => b4(sys).s.irs.every((m) => m >= 1), 'Tavan paneli, arka: üç IRS seçicisi NAV (hizalama ~30 s)', 'IRS'],
        ['APU selector', 'START → ON', ({ sys }) => b4(sys).s.apuSel > 0 && (b4(sys).s.apu > 0 || b4(sys).s.apuStart), 'Tavan paneli: APU düğmesi START, ON konumuna geri yaylanır', 'APU'],
        ['APU', 'RUNNING', ({ sys }) => b4(sys).s.apu >= 1, 'EICAS: APU RUNNING (~50 s)'],
        ['APU GEN 1 / 2 (or EXT PWR)', 'ON', ({ sys }) => b4(sys).acPower(), 'Tavan paneli, elektrik: APU GEN 1 ve 2 (AVAIL → ON) ya da EXT PWR 1', 'APU gen'],
        ['Hydraulic pumps', 'ENG ON · DEMAND AUTO', ({ sys }) => b4(sys).s.dem.every((d) => d >= 1) && b4(sys).s.edp.every(Boolean), 'Tavan paneli, hidrolik: dört DEMAND PUMP düğmesi AUTO, ENGINE PUMP butonları ON', 'Demand pumps'],
        ['Fuel pumps', 'MAIN 1-4 FWD / AFT ON', ({ sys }) => b4(sys).s.pump.every((p) => p[0] && p[1]), 'Tavan paneli, yakıt: MAIN 1-4 FWD ve AFT pompaları', 'Fuel pumps'],
        ['Window heat · yaw dampers', 'ON', ({ sys }) => b4(sys).s.wh.every(Boolean) && b4(sys).s.yd.every(Boolean), 'Tavan paneli: WINDOW HEAT L / R, YAW DAMPER UPR / LWR', 'Window heat'],
        ['Seat belts', 'ON / AUTO', ({ sys }) => b4(sys).s.seatbelt >= 1, 'Orta konsol arka: SEAT BELTS düğmesi', 'Seat belts'],
        ['MCP', 'A/T ARM · F/D ON · speed / heading / altitude', ({ sys }) => { const cp = b4(sys).cp; return !!cp && cp.at.arm && cp.fd[0] && cp.mcp.alt >= 3000; }, 'Glareshield: A/T ARM, F/D, IAS, HDG, ALT pencereleri', 'A/T arm'],
      ],
    },
    {
      name: 'Engine Start',
      items: [
        ['Beacon', 'ON', ({ s }) => s.lights.beacon, 'Tavan paneli, ışıklar: BEACON', 'Beacon'],
        ['Packs', 'OFF (start: more bleed)', ({ sys }) => b4(sys).s.pack.every((p) => !p), 'Tavan paneli, hava: PACK 1 / 2 / 3 düğmeleri OFF', 'Packs'],
        ['APU BLEED', 'ON', ({ sys }) => !!b4(sys).s.apuBleed, 'Tavan paneli, hava: APU BLEED butonu', 'APU bleed'],
        ...eng(3), ...eng(2), ...eng(1), ...eng(0),
        ['Packs', 'NORM', ({ sys }) => b4(sys).s.pack.every((p) => p >= 1), 'PACK 1 / 2 / 3 → NORM', 'Packs'],
      ],
    },
    {
      name: 'Before Taxi',
      items: [
        ['Generators', 'GEN CONT 1-4 ON (online)', ({ sys }) => [0, 1, 2, 3].every((i) => b4(sys).genOn(i)), 'Tavan paneli: GEN CONT 1-4 (OFF yazısı söner)', 'Gen 1'],
        ['APU selector', 'OFF', ({ sys }) => b4(sys).s.apuSel === 0, 'Motorlar çalışınca APU kapatılır', 'APU'],
        ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'Işık paneli: NAV', 'Nav lights'],
        ['Taxi lights', 'ON', ({ s }) => s.lights.taxi, 'Işık paneli: RUNWAY TURNOFF (taksi ışığı ile)', 'Taxi light'],
        ['Autobrake', 'RTO', ({ sys }) => b4(sys).s.abStep === -2, 'Ana panel, orta: AUTOBRAKES düğmesi RTO', 'Autobrake'],
        ['Transponder', 'XPNDR / TA-RA', ({ s }) => s.xpdr.mode === 'ON' || s.xpdr.mode === 'ALT', 'Orta konsol: transponder mod düğmesi', 'Transponder mode'],
        ['Parking brake', 'RELEASE', ({ fm }) => !fm.controls.parkingBrake, 'Park freni kolu', 'Parking brake'],
      ],
    },
    {
      name: 'Before Takeoff',
      items: [
        ['Flaps', '10 or 20', ({ fm }) => { const f = b7flapName(fm); return f === '10' || f === '20'; }, 'Orta konsol: flap kolu (tık: bir kademe aşağı)', 'Flaps'],
        ['Stab trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.3 && fm.controls.trim < 0.5, 'T / Y tuşları (stab trim)'],
        ['Speedbrake', 'DOWN', ({ fm }) => !sbOut(fm), 'Orta konsol sol: speedbrake kolu ileri', 'Speedbrake'],
        ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'Işık paneli: LANDING INBD / OUTBD', 'Landing lights'],
        ['Strobe', 'ON', ({ s }) => s.lights.strobe, 'Işık paneli: STROBE', 'Strobe'],
        ['Transponder', 'TA/RA (ALT)', ({ s }) => s.xpdr.mode === 'ALT', 'Transponder mod düğmesi ALT', 'Transponder mode'],
        ['EICAS', 'no CONFIG warning', ({ sys, r }) => !(sys.b744?.cas?.(r) || []).some((m) => /^CONFIG/.test(m[0]))],
      ],
    },
    {
      name: 'Takeoff & Climb',
      items: [
        ['TO/GA (A/T THR REF)', 'PUSH', ({ sys, s, mem }) => (b4(sys).cp?.at.on && b4(sys).cp?.at.mode === 'N1') || s.engine.throttle > 0.9 || mem.airborne, 'Gaz kollarına Shift+tık (A/T ARM açık) ya da kolları ileri it', 'TO/GA'],
        ['Rotate', `${vr} KIAS (Vr)`, ({ mem }) => mem.airborne],
        ['Gear', 'UP (positive rate)', ({ s, fm, mem }) => mem.airborne && gearHandle(s, fm) === 'UP', 'İniş takımı kolu yukarı', 'Gear lever'],
        ['A/P', 'CMD (above 250 ft)', ({ r }) => !!r.ap?.on, 'Glareshield: A/P CMD L', 'A/P'],
        ['LNAV / VNAV', 'SELECT', ({ sys }) => { const cp = b4(sys).cp; return !!cp && (cp.lnav || cp.flch || cp.vsMode); }, 'Glareshield: LNAV (varış havalimanı) ve VNAV / FLCH', 'LNAV'],
        ['Flaps', 'UP (flap speeds)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.01, 'Flap kolu: Shift+tık ile kademe kademe yukarı', 'Flaps'],
        ['Autobrake', 'OFF', ({ sys, mem }) => mem.airborne && b4(sys).s.abStep === -1, 'AUTOBRAKES düğmesi OFF', 'Autobrake'],
        ['Landing lights', 'OFF (above 10,000 ft)', ({ s, r }) => !s.lights.landing && r.altitude > 10000, 'Işık paneli: LANDING', 'Landing lights'],
      ],
    },
    {
      name: 'Approach & Landing',
      items: [
        ['Autobrake', '2 / 3', ({ sys }) => b4(sys).s.abStep >= 2 && b4(sys).s.abStep <= 3, 'AUTOBRAKES düğmesi', 'Autobrake'],
        ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'Işık paneli: LANDING', 'Landing lights'],
        ['APP', 'ARM (ILS)', ({ r }) => r.ap?.lateral === 'APR' || !!r.ap?.armLat, 'Glareshield: APP', 'APP'],
        ['Speedbrake', 'ARMED', ({ sys, fm }) => !!b4(sys).cp?.sbArmed || sbOut(fm), 'Speedbrake kolu: tık → ARMED', 'Speedbrake'],
        ['Gear', 'DOWN', ({ s, r, fm }) => gearHandle(s, fm) === 'DOWN' && gearGreen(r, fm), 'İniş takımı kolu aşağı', 'Gear lever'],
        ['Flaps', '25 / 30', ({ fm }) => { const f = b7flapName(fm); return f === '25' || f === '30'; }, 'Flap kolu 25 / 30', 'Flaps'],
        ['Airspeed', `Vref30 + 5 (${vref + 5} KIAS)`, ({ r }) => Math.abs(r.ias - vref - 5) < 10],
      ],
    },
    {
      name: 'Shutdown',
      items: [
        ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'Park freni kolu', 'Parking brake'],
        ['APU / EXT power', 'ON', ({ sys }) => (b4(sys).s.apu >= 1 && b4(sys).s.apuGen.some(Boolean)) || b4(sys).s.ext.some(Boolean), 'APU START → APU GEN ya da EXT PWR (motorlar kapanmadan önce)', 'APU'],
        ['FUEL CONTROL switches', 'CUTOFF', ({ sys }) => b4(sys).s.fuelRun.every((x) => !x), 'Orta konsol: dört FUEL CONTROL → CUTOFF', 'Fuel cutoff 1'],
        ['Fuel pumps', 'OFF', ({ sys }) => b4(sys).s.pump.flat().every((p) => !p), 'Yakıt paneli: tüm pompalar', 'Fuel pumps'],
        ['Beacon', 'OFF', ({ s, sys }) => !s.lights.beacon && !b4(sys).eng.some((e) => e.run), 'Motorlar durunca BEACON', 'Beacon'],
        ['APU selector', 'OFF', ({ sys }) => b4(sys).s.apuSel === 0, 'APU düğmesi OFF', 'APU'],
        ['IRS', 'OFF', ({ sys }) => b4(sys).s.irs.every((m) => m === 0), 'Üç IRS seçicisi OFF', 'IRS'],
        ['BATTERY', 'OFF', ({ sys }) => !b4(sys).s.bat, 'Tavan paneli: BATTERY', 'Battery'],
      ],
    },
  ];
}
function b744Actions(v) {
  const A = jetActions(v);
  A['BATTERY|ON'] = ({ sys }) => sw(!!b4(sys).s.bat);
  A['BATTERY|OFF'] = ({ sys }) => sw(!!b4(sys).s.bat, false);
  A['APU|RUNNING'] = ({ sys }) => `%${Math.round((b4(sys).s.apu || 0) * 100)}`;
  A['APU selector|START → ON'] = ({ sys }) => (!b4(sys).s.bat ? 'Önce BATTERY' : 'Düğmeyi START konumuna çevir');
  A['IRS (L / C / R)|NAV'] = ({ sys }) => b4(sys).s.irs.map((m) => ['OFF', 'ALIGN', 'NAV', 'ATT'][m]).join(' / ');
  for (let i = 0; i < 4; i++) {
    const n = i + 1;
    A[`ENGINE START ${n}|PULL`] = ({ sys }) => (b4(sys).s.apu < 1 && !b4(sys).eng.some((e) => e.run) && !b4(sys).s.ext.some(Boolean) ? 'Önce APU + APU BLEED (veya çalışan motor)' : `START ${n} → çek`);
    A[`FUEL CONTROL ${n}|RUN (N2 > 20 %)`] = ({ sys }) => (b4(sys).n2(i) < 20 ? `N2 %${Math.round(b4(sys).n2(i))} — %20'yi bekle` : 'Şimdi → RUN (tıkla)');
    A[`Engine ${n}|STABILIZED`] = ({ sys }) => `Bekle… N2 %${Math.round(b4(sys).n2(i))} · N1 %${Math.round(b4(sys).n1(i))} · EGT ${Math.round(b4(sys).egt(i))}`;
  }
  A['Autobrake|RTO'] = ({ sys }) => sys.b744?.abName?.() ?? '';
  A['Autobrake|2 / 3'] = ({ sys }) => sys.b744?.abName?.() ?? '';
  A['Flaps|10 or 20'] = ({ fm }) => `Flap ${b7flapName(fm)} → 10 / 20`;
  A['Flaps|25 / 30'] = ({ fm }) => `Flap ${b7flapName(fm)} → 25 / 30`;
  A['EICAS|no CONFIG warning'] = ({ sys, r }) => (sys.b744?.cas?.(r) || []).filter((m) => /^CONFIG/.test(m[0])).map((m) => m[0]).join(', ');
  return A;
}
function b779Actions(v) {
  const A = jetActions(v);
  A['BATTERY|ON'] = ({ s }) => sw(s.electrical.battery);
  A['BATTERY|OFF'] = ({ s }) => sw(s.electrical.battery, false);
  A['APU|RUNNING'] = ({ sys }) => `%${Math.round((b7(sys).s.apu || 0) * 100)}`;
  A['APU selector|START → ON'] = ({ s }) => (!s.electrical.battery ? 'Önce BATTERY' : 'Düğmeyi sağa çevir (START)');
  for (const [i, side] of [[0, 'L'], [1, 'R']]) {
    A[`Engine ${side} START selector|START`] = ({ sys }) => (b7(sys).s.apu < 1 ? 'Önce APU + APU BLEED (veya çalışan motor)' : `${side} START → START`);
    A[`FUEL CONTROL ${side}|RUN (N2 > 20 %)`] = ({ r }) => (jn(r, 'n2', i) < 20 ? `N2 %${Math.round(jn(r, 'n2', i))} — %20'yi bekle` : 'Şimdi → RUN (tıkla)');
    A[`Engine ${side}|STABILIZED`] = ({ r }) => `Bekle… N2 %${Math.round(jn(r, 'n2', i))} · N1 %${Math.round(jn(r, 'n1', i))} · EGT ${Math.round(jn(r, 'itt', i))}`;
  }
  A['Autobrake|RTO'] = ({ sys }) => sys.b779?.abName?.() ?? '';
  A['Autobrake|2 / 3'] = ({ sys }) => sys.b779?.abName?.() ?? '';
  A['Wingtips|EXTENDED'] = ({ sys }) => `%${Math.round(b7tips(sys) * 100)} — U tuşu veya WINGTIP düğmesi`;
  A['Wingtips|FOLDED'] = ({ sys }) => `%${Math.round((1 - b7tips(sys)) * 100)}`;
  A['Flaps|15 or 20'] = ({ fm }) => `Flap ${b7flapName(fm)} → 15 / 20`;
  A['Flaps|30'] = ({ fm }) => `Flap ${b7flapName(fm)} → 30`;
  A['EICAS|no CONFIG warning'] = ({ sys, r }) => (sys.b779?.cas?.(r) || []).filter((m) => /^CONFIG/.test(m[0])).map((m) => m[0]).join(', ');
  return A;
}

// ---------- Antonov An-225 Mriya ----------
// Guide ids = hit-zone guide ids of sim/aircraft/an225/an225Cockpit.js. Six engines, crew stations: pilots (glareshield
// САУ, pedestal), senior flight engineer (J: engine start, fuel, hydraulics, APU), electrical engineer (batteries,
// generators, ПНК). sys.an225 = the cockpit (per-engine stop-cock / start / spool state).
const KMHc = (kt) => Math.round(kt * 1.852);
const e6 = (sys, k) => sys.an225?.eng6?.[k] || { cock: false, spool: 0, started: false };
const AN225_START_ORDER = [2, 3, 1, 4, 0, 5]; // inboard first (3, 4, 2, 5, 1, 6) [inferred]
function an225Lists(v) {
  const vr = v.vr ?? 140, vapp = (v.vref ?? 130) + 5;
  const engItems = AN225_START_ORDER.flatMap((k) => {
    const n = k + 1;
    return [
      [`Stop-cock ${n} (СТОП-КРАН)`, 'OPEN', ({ sys }) => e6(sys, k).cock, `Mühendis üst paneli, yakıt şemasında motor ${n} vanası (J: mühendis koltuğu)`, `Fuel cock ${n}`],
      [`Engine ${n} (ЗАПУСК ${n})`, 'START', ({ sys }) => e6(sys, k).started || e6(sys, k).spool > 0.5, `Mühendis üst paneli sağ: ЗАПУСК ${n} — APU havası (ВСУ + ОТБОР) veya çalışan motor gerekir`, `Engine ${n} start`],
      [`Engine ${n}`, 'STABILIZED (n ВД > 55 %)', ({ sys }) => e6(sys, k).spool > 0.9, 'БАСК / УТП: n2 ~%55-60, Т газ düşüyor, Р масла yeşil'],
    ];
  });
  return [
    {
      name: 'Before Start',
      items: [
        ['Parking brake (СТОЯНОЧНЫЙ ТОРМОЗ)', 'SET', ({ fm }) => fm.controls.parkingBrake, 'Orta konsolun arkasındaki sarı T kolu (veya V)', 'Parking brake'],
        ['Batteries (АККУМУЛЯТОРЫ)', 'ON', ({ s }) => s.electrical.battery, 'Elektrik mühendisi paneli (J ile koltuk değiştir): kapaklı АККУМ. şalteri', 'Battery'],
        ['Thrust levers (РУД 1-6)', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Orta konsoldaki altı sarı topuzlu kol: tamamen geri (F)', 'Thrust levers'],
        ['Gear lever (ШАССИ)', 'DOWN', ({ s, fm }) => gearHandle(s, fm) === 'DOWN', 'Orta paneldeki kırmızı topuzlu kol', 'Gear lever'],
        ['Beacon (МАЯК)', 'ON', ({ s }) => s.lights.beacon, 'Tavan paneli: МАЯК', 'Beacon'],
        ['APU master (ВСУ)', 'ON', ({ sys }) => !!sys.an225?.apu.master, 'Mühendis üst paneli sağ: ВСУ şalteri', 'APU'],
        ['APU (ЗАПУСК ВСУ)', 'RUNNING', ({ sys }) => (sys.an225?.apu.run || 0) > 0.99, 'ЗАПУСК ВСУ butonu, ~25 s; "ВСУ РАБОТАЕТ" yeşil yanar', 'APU start'],
        ['APU bleed (ОТБОР ВОЗДУХА)', 'ON', ({ sys }) => !!sys.an225?.apu.bleed, 'ОТБОР şalteri: motor marşı için hava', 'APU bleed'],
        ['Avionics (ПНК)', 'ON', ({ s }) => s.electrical.avionics, 'Elektrik mühendisi paneli: ПНК', 'Avionics'],
        ['Fuel pumps (НАСОСЫ 1-4)', 'ON', ({ sys }) => !!sys.an225 && sys.an225.pumps.every(Boolean), 'Mühendis üst paneli, yakıt şeması: dört pompa şalteri', 'Fuel pumps 1'],
        ['Fuel crossfeed (КОЛЬЦЕВАНИЕ)', 'CLOSED', ({ s }) => !s.fuel?.crossfeed, 'Yakıt şemasının ortasındaki şalter', 'Crossfeed'],
      ],
    },
    { name: 'Engine Start', items: [...engItems,
      ['Generators 1-6 (ГЕН)', 'ON', ({ sys }) => !!sys.an225 && sys.an225.gens.every(Boolean), 'Elektrik mühendisi paneli: altı ГЕН şalteri', 'Gen 1'],
      ['APU bleed', 'OFF', ({ sys }) => !sys.an225?.apu.bleed, 'ОТБОР şalteri kapat', 'APU bleed'],
      ['APU master', 'OFF', ({ sys }) => !sys.an225?.apu.master, 'ВСУ şalteri kapat', 'APU']] },
    {
      name: 'Before Taxi',
      items: [
        ['Pitot heat (ОБОГРЕВ ПВД)', 'ON', ({ s }) => s.pitotHeat, 'Tavan paneli: ОБОГР.ПВД', 'Pitot heat'],
        ['Nav lights (АНО)', 'ON', ({ s }) => s.lights.nav, 'Tavan paneli: АНО', 'Nav lights'],
        ['Taxi lights (РУЛЁЖНЫЕ)', 'ON', ({ s }) => s.lights.taxi, 'Tavan paneli: РУЛЁЖ', 'Taxi light'],
        ['Altimeter (Р0)', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Altimetrenin sağ altındaki düğme (mm Hg)', 'Altimeter setting'],
        ['Transponder (ОТВЕТЧИК)', 'SBY', ({ s }) => s.xpdr.mode !== 'OFF', 'Tavan paneli: transponder mod düğmesi', 'Transponder mode'],
        ['Flaps (ЗАКРЫЛКИ)', '20°–30° (takeoff)', ({ fm }) => fm.controls.flaps > 0.4 && fm.controls.flaps < 0.8, 'Orta konsol sağındaki beyaz toplu kol ([ ve ])', 'Flaps'],
        ['Parking brake', 'RELEASE', ({ fm }) => !fm.controls.parkingBrake, 'Sarı T kolu (V)', 'Parking brake'],
      ],
    },
    {
      name: 'Before Takeoff',
      items: [
        ['Stab trim (ТРИМ СТАБ)', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.15 && fm.controls.trim < 0.4, 'Orta konsol arkasındaki kırmızı yakalı düğme (T / Y)', 'Elevator trim'],
        ['Spoilers (ИНТЕРЦЕПТОРЫ)', 'RETRACTED', ({ fm }) => !sbOut(fm), 'Orta konsol solundaki gri T kolu (N)', 'Speedbrake'],
        ['Landing lights (ФАРЫ)', 'ON', ({ s }) => s.lights.landing, 'Tavan paneli: ФАРЫ (L)', 'Landing lights'],
        ['Strobes (ИМПУЛЬСНЫЕ)', 'ON', ({ s }) => s.lights.strobe, 'Tavan paneli: ИМП.', 'Strobe'],
        ['Transponder', 'ALT', ({ s }) => s.xpdr.mode === 'ALT', 'Mod düğmesini ALT konumuna çevir', 'Transponder mode'],
        ['Speed selector (ПЗС Vпр)', 'SET V2 + 20', ({ sys }) => (sys.an225?.absu.spd || 0) >= KMHc(v.v2 ?? 150), 'Glareshield en solu: Vпр düğmesi', 'Speed knob'],
      ],
    },
    {
      name: 'Takeoff & Climb',
      items: [
        ['Thrust levers', 'TAKEOFF (115–120°)', ({ s, mem }) => s.engine.throttle > 0.95 || mem.airborne, 'R basılı tut: altı kol tam ileri (УПРТ 115-120°)', 'Thrust levers'],
        ['Rotate', `${vr} KIAS (${KMHc(vr)} km/h)`, ({ mem }) => mem.airborne],
        ['Gear lever', 'UP (positive rate)', ({ s, fm, mem }) => mem.airborne && gearHandle(s, fm) === 'UP', 'Pozitif tırmanışta G', 'Gear lever'],
        ['Flaps', 'UP (above 190 KIAS / 350 km/h)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.01, '[ tuşu ile kademe kademe', 'Flaps'],
        ['Autopilot (АП)', 'ON', ({ r }) => !!r.ap?.on, 'Glareshield: САУ panelinde АП', 'AP'],
        ['Landing lights', 'OFF (above 3000 m)', ({ s, r }) => !s.lights.landing && r.altitude > 9800, 'Tavan paneli: ФАРЫ', 'Landing lights'],
      ],
    },
    {
      name: 'Approach',
      items: [
        ['Spoilers', 'RETRACTED', ({ fm }) => !sbOut(fm), 'Spoiler kolu ileri (N)', 'Speedbrake'],
        ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'Tavan paneli: ФАРЫ', 'Landing lights'],
        ['САУ mode selector', 'ЗАХОД (ILS)', ({ r }) => r.ap?.lateral === 'APR' || (r.ap?.armed || []).includes('APR'), 'САУ panelindeki döner seçici: ЗАХОД', 'APP'],
        ['Flaps', '30°', ({ fm }) => fm.controls.flaps > 0.7, '] tuşu', 'Flaps'],
        ['Gear lever', 'DOWN', ({ s, fm }) => gearHandle(s, fm) === 'DOWN', 'G tuşu veya orta paneldeki kol', 'Gear lever'],
      ],
    },
    {
      name: 'Landing',
      items: [
        ['Gear', 'DOWN (all green)', ({ s, r, fm }) => gearHandle(s, fm) === 'DOWN' && gearGreen(r, fm), 'ПЕР / ЛЕВ / ПРАВ yeşil', 'Gear lever'],
        ['Flaps', '40° (full)', ({ fm }) => fm.controls.flaps > 0.95, '] tuşu ile 40°', 'Flaps'],
        ['Autopilot', 'OFF', ({ r }) => !r.ap?.on, 'АП / ОТКЛ', 'AP'],
        ['Airspeed', `Vref+5 (${vapp} kt / ${KMHc(vapp)} km/h)`, ({ r }) => Math.abs(r.ias - vapp) < 8],
        ['Reverse (engines 2-5)', 'AFTER TOUCHDOWN', ({ r, mem }) => (r.reverse || 0) > 0.05 || (mem.airborne && r.gs < 30), 'Yere değince: dört sarı ters itki kolu (Shift+F)', 'Reverse'],
      ],
    },
    {
      name: 'Shutdown',
      items: [
        ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'Sarı T kolu (V)', 'Parking brake'],
        ['Thrust levers', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Gaz kolları tamamen geri (F)', 'Thrust levers'],
        ['Exterior lights', 'OFF', ({ s }) => !s.lights.landing && !s.lights.taxi && !s.lights.strobe],
        ['Stop-cocks 1-6', 'CLOSED', ({ sys }) => !!sys.an225 && sys.an225.eng6.every((e) => !e.cock), 'Mühendis üst paneli: altı СТОП-КРАН şalteri', 'Fuel cock 1'],
        ['Engines', 'STOPPED', ({ r }) => !r.engineRunning],
        ['Generators', 'OFF', ({ sys }) => !!sys.an225 && sys.an225.gens.every((g) => !g), 'Elektrik mühendisi: ГЕН 1-6', 'Gen 1'],
        ['Avionics (ПНК)', 'OFF', ({ s }) => !s.electrical.avionics, 'ПНК şalteri', 'Avionics'],
        ['Batteries', 'OFF', ({ s }) => !s.electrical.battery, 'АККУМ. şalteri', 'Battery'],
      ],
    },
  ];
}
function an225Actions(v) {
  const A = jetActions(v);
  const vr = v.vr ?? 140;
  A['Parking brake (СТОЯНОЧНЫЙ ТОРМОЗ)|SET'] = A['Parking brake|SET'];
  A['Batteries (АККУМУЛЯТОРЫ)|ON'] = ({ s }) => sw(s.electrical.battery);
  A['Thrust levers (РУД 1-6)|IDLE'] = A['Thrust levers|IDLE'];
  A['APU (ЗАПУСК ВСУ)|RUNNING'] = ({ sys, s }) => (!s.electrical.battery ? 'Önce akü' : !sys.an225?.apu.master ? 'Önce ВСУ şalteri' : sys.an225.apu.starting ? `Bekle… %${Math.round(sys.an225.apu.run * 100)}` : 'ЗАПУСК ВСУ butonuna bas');
  A['Thrust levers|TAKEOFF (115–120°)'] = A['Thrust levers|TAKEOFF (full)'];
  A[`Rotate|${vr} KIAS (${KMHc(vr)} km/h)`] = ({ r }) => `${Math.round(r.ias)} kt… ${vr} kt'ta lövyeyi çek, ~8° burun yukarı`;
  for (const k of AN225_START_ORDER) {
    const n = k + 1;
    A[`Engine ${n} (ЗАПУСК ${n})|START`] = ({ sys, s }) => (!s.electrical.battery ? 'Önce akü' : !(sys.an225?.apu.run > 0.99 && sys.an225?.apu.bleed) && !sys.an225?.eng6.some((e) => e.spool > 0.9) ? 'Marş havası yok: ВСУ + ОТБОР' : `ЗАПУСК ${n} butonuna bas`);
    A[`Engine ${n}|STABILIZED (n ВД > 55 %)`] = ({ sys }) => `Bekle… %${Math.round(e6(sys, k).spool * 100)}`;
    A[`Stop-cock ${n} (СТОП-КРАН)|OPEN`] = () => 'Tıkla → ОТКР';
  }
  return A;
}

// ---------- Concorde ----------
// Guide ids = hit-zone guide ids of sim/aircraft/concorde/concordeCockpit.js (FG flight deck + engineer 2D panels).
// sys.concorde = the deck systems (sim/aircraft/concorde/concordeDeck.js): eng[0..3] { hp, starter, run, reheat },
// bat, csd, pumps, lpValve, cg, transferring, afcs, intake.
const cd = (sys) => sys.concorde || { eng: [{}, {}, {}, {}], pumps: [], lpValve: [], csd: [], intake: { auto: [] }, afcs: { at: [], fd: [], ap: [] }, cg: 53.5 };
const noseIdx = (fm) => { const N = fm.spec.flapNotches || [0, 1 / 3, 2 / 3, 1], f = fm.controls.flaps || 0; return N.reduce((b, n, k) => (Math.abs(n - f) < Math.abs(N[b] - f) ? k : b), 0); };
const CONC_START = [2, 3, 1, 0]; // engines 3, 4, 2, 1
function concordeLists(v) {
  const vr = v.vr ?? 195, vref = v.vref ?? 160;
  const engItems = CONC_START.flatMap((i) => {
    const n = i + 1;
    return [
      [`Engine ${n} START`, 'ON', ({ sys }) => !!cd(sys).eng[i].starter || !!cd(sys).eng[i].starting || !!cd(sys).eng[i].run, `Mühendis paneli (J: mühendis koltuğu), ENGINE paneli: START ${n} şalteri`, `Engine start ${n}`],
      [`HP valve ${n}`, 'OPEN', ({ sys }) => !!cd(sys).eng[i].hp, `Tavan paneli, motor kapatma bölümü: HP VALVE ${n} (N2 dönmeye başlayınca)`, `HP valve ${n}`],
      [`Engine ${n}`, 'STABILIZED', ({ sys }) => !!cd(sys).eng[i].run, 'N2 ~%60, N1 dönüyor, EGT düşüyor; START şalteri kendiliğinden kapanır'],
    ];
  });
  return [
    {
      name: 'Cold & Dark',
      items: [
        ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'Orta konsol arkasındaki park freni kolu (V)', 'Parking brake'],
        ['Batteries', 'ON', ({ s }) => !!s.electrical.battery, 'Mühendis paneli, ELECTRIC: BATTERY şalterleri (J ile mühendis koltuğu)', 'Battery'],
        ['Thrust levers', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'Dört gaz kolu tamamen geri (F)', 'Thrust levers'],
        ['Fuel pumps 1-4', 'ON', ({ sys }) => cd(sys).pumps.every(Boolean), 'Mühendis paneli, FUEL: besleme tankları 1-4 pompa şalterleri', 'Fuel pump 1'],
        ['LP valves 1-4', 'OPEN', ({ sys }) => cd(sys).lpValve.every(Boolean), 'Mühendis paneli, FUEL: LP valfleri', 'LP valve 1'],
        ['Gear lever', 'DOWN', ({ s, fm }) => gearHandle(s, fm) === 'DOWN', 'Ön panel ortasındaki iniş takımı kolu (G)', 'Gear lever'],
        ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'Tavan paneli: NAV lights', 'Nav lights'],
        ['Anti-collision', 'ON', ({ s }) => s.lights.strobe, 'Tavan paneli: ANTI-COLLISION / strobe', 'Strobe'],
      ],
    },
    { name: 'Engine Start', items: [...engItems,
      ['CSD 1-4 (generators)', 'CONNECTED', ({ sys, r }) => cd(sys).csd.every(Boolean) && !!r.genOnline?.[0] && !!r.genOnline?.[1], 'Mühendis paneli, ELECTRIC: dört CSD şalteri; jeneratörler motorla gelir', 'CSD 1']] },
    {
      name: 'Before Taxi',
      items: [
        ['Pitot / mast heaters', 'ON', ({ s }) => s.pitotHeat, 'Tavan paneli: MAST heater şalterleri', 'Pitot heat'],
        ['Flight directors', 'ON', ({ sys }) => cd(sys).afcs.fd.some(Boolean), 'Glareshield AFCS paneli: FD 1 / FD 2', 'AFCS FD1'],
        ['Altimeter', 'SET', ({ r, mem }) => mem.altSet || Math.abs(r.altitude - r.fieldElevFt) < 60, 'Kaptan altimetresi ayar düğmesi (tekerlek)', 'Altimeter setting'],
        ['Nose / visor', 'NOSE 5°', ({ fm }) => noseIdx(fm) === 2, 'Burun / vizör kolu (glareshield sağı): iki kademe aşağı ( ] )', 'Nose lever'],
        ['Taxi lights', 'ON', ({ s }) => s.lights.taxi, 'Tavan paneli: TAXI lights', 'Taxi light'],
        ['Parking brake', 'RELEASE', ({ fm }) => !fm.controls.parkingBrake, 'Park freni kolu (V)', 'Parking brake'],
      ],
    },
    {
      name: 'Before Takeoff',
      items: [
        ['Reheat 1-4', 'ARMED', ({ sys }) => cd(sys).eng.every((e) => e.reheat), 'Gaz kollarının önündeki dört REHEAT şalteri (Shift+R)', 'Reheat 1'],
        ['CG', '≤ 54 % (take-off)', ({ sys }) => cd(sys).cg <= 54.2, 'Mühendis: CG göstergesi; gerekirse yakıtı ileri trim tanklarına (9, 10) aktar', 'Trim pumps 11'],
        ['Landing lights', 'EXTEND + ON', ({ s }) => s.lights.landing, 'Tavan paneli: LANDING light EXTEND ve ON (L)', 'Landing lights'],
        ['Elevon trim', 'TAKEOFF', ({ fm }) => fm.controls.trim > -0.15 && fm.controls.trim < 0.4, 'Trim (T / Y)', 'Elevator trim'],
        ['Autothrottle', 'ARMED', ({ sys }) => cd(sys).afcs.at.some(Boolean), 'AFCS paneli: A/T 1', 'AFCS AT1'],
      ],
    },
    {
      name: 'Takeoff & Climb',
      items: [
        ['Thrust levers', 'FULL (reheat lit)', ({ s, r, mem }) => (s.engine.throttle > 0.95 && (r.reheat?.[0] || 0) > 0.5) || mem.airborne, 'R basılı tut: dört kol tam ileri; reheat yanar', 'Thrust levers'],
        ['Rotate', `${vr} KIAS`, ({ mem }) => mem.airborne],
        ['Gear lever', 'UP (positive rate)', ({ s, fm, mem }) => mem.airborne && gearHandle(s, fm) === 'UP', 'Pozitif tırmanışta G', 'Gear lever'],
        ['Reheat', 'OFF (noise abatement)', ({ sys, mem }) => mem.airborne && cd(sys).eng.every((e) => !e.reheat), 'Dört REHEAT şalteri kapalı (Shift+R)', 'Reheat 1'],
        ['Nose / visor', 'UP (above 250 KIAS)', ({ fm, mem }) => mem.airborne && noseIdx(fm) === 0, 'Burun kolu tamamen yukarı ( [ ): vizör kalkar', 'Nose lever'],
        ['Autopilot', 'AP 1 ON', ({ r }) => !!r.ap?.on, 'AFCS paneli: AP 1', 'AFCS AP1'],
        ['Landing lights', 'OFF + RETRACT', ({ s, r }) => !s.lights.landing && r.altitude > 10000, 'Tavan paneli: LANDING lights', 'Landing lights'],
      ],
    },
    {
      name: 'Supersonic',
      items: [
        ['Fuel trim transfer', 'AFT (tanks 9, 10 → 11)', ({ sys }) => cd(sys).transferring === 'aft' || cd(sys).cg >= 57, 'Mühendis paneli, FUEL: tank 9 / 10 pompaları + tank 11 giriş valfi (CG kıça)', 'Trim pumps 9'],
        ['Reheat', 'ON (M0.95 → M1.7)', ({ sys, r, mem }) => mem.transonic || ((r.mach || 0) > 0.93 && cd(sys).eng.every((e) => e.reheat)), 'Transonik ivmelenme: dört REHEAT şalteri', 'Reheat 1'],
        ['Mach 1.7', 'REHEAT OFF', ({ sys, r }) => (r.mach || 0) > 1.65 && cd(sys).eng.every((e) => !e.reheat), 'M1.7: reheat kapat, kuru itki ile M2', 'Reheat 1'],
        ['Intakes', 'AUTO (ramps scheduling)', ({ sys }) => cd(sys).intake.auto.every(Boolean), 'Mühendis paneli, INTAKE: AUTO; rampalar M1.3 üstünde kapanır', 'Intake auto 1'],
        ['CG', '58–59 % at M2', ({ sys, r }) => (r.mach || 0) > 1.9 && cd(sys).cg > 57.5, 'Aktarım sürerken CG göstergesini izle'],
        ['Cruise', 'M2.0 · FL550–600 (MACH HOLD)', ({ sys, r }) => (r.mach || 0) > 1.95 && cd(sys).afcs.speed === 'mach-with-throttle', 'AFCS paneli: MH (Mach hold, oto-gaz) + AH / MP', 'AFCS MH'],
      ],
    },
    {
      name: 'Approach',
      items: [
        ['Fuel trim transfer', 'FORWARD (tank 11 → 9, 10)', ({ sys, r }) => cd(sys).transferring === 'fwd' || (cd(sys).cg < 55 && (r.mach || 0) < 1), 'Mühendis paneli: tank 11 pompaları + tank 9 giriş valfi (CG öne)', 'Trim pumps 11'],
        ['Nose / visor', 'VISOR DOWN → NOSE 5°', ({ fm }) => noseIdx(fm) >= 2, 'Burun kolu ( ] ) — 250 KIAS altında', 'Nose lever'],
        ['ILS', 'GL (glide) / LA armed', ({ r }) => r.ap?.lateral === 'APR' || r.ap?.armLat === 'APR', 'AFCS paneli: GL (veya LA otomatik iniş)', 'AFCS GL'],
        ['Autothrottle', 'IAS ACQUIRE', ({ sys }) => cd(sys).afcs.speed === 'speed-with-throttle', 'AFCS paneli: IA, hız seçiciyi 190 → 160 kt', 'AFCS IA'],
        ['Gear lever', 'DOWN', ({ s, fm }) => gearHandle(s, fm) === 'DOWN', 'G', 'Gear lever'],
        ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'L', 'Landing lights'],
      ],
    },
    {
      name: 'Landing',
      items: [
        ['Gear', 'DOWN (4 green)', ({ s, r, fm }) => gearHandle(s, fm) === 'DOWN' && gearGreen(r, fm), 'Takım ışıkları yeşil', 'Gear lever'],
        ['Nose', '12.5°', ({ fm }) => noseIdx(fm) === 3, 'Burun kolu en alt ( ] )', 'Nose lever'],
        ['Speed', `Vref ${vref} KIAS (~11° pitch)`, ({ r }) => Math.abs(r.ias - vref) < 10],
        ['Autopilot', 'OFF (or LA)', ({ r, sys }) => !r.ap?.on || cd(sys).afcs.vertical === 'autoland', 'AP 1 / AP 2'],
        ['Reverse', 'AFTER TOUCHDOWN', ({ r, mem }) => (r.reverse || 0) > 0.05 || (mem.airborne && r.gs < 30), 'İç motorlar: ters itki (Shift+F)'],
      ],
    },
    {
      name: 'Shutdown',
      items: [
        ['Parking brake', 'SET', ({ fm }) => fm.controls.parkingBrake, 'Park freni (V)', 'Parking brake'],
        ['Thrust levers', 'IDLE', ({ s }) => s.engine.throttle < 0.05, 'F', 'Thrust levers'],
        ['Nose / visor', 'NOSE 5° (parked)', ({ fm }) => noseIdx(fm) === 2, '[ / ]', 'Nose lever'],
        ['HP valves 1-4', 'SHUT', ({ sys }) => cd(sys).eng.every((e) => !e.hp), 'Tavan paneli: dört HP VALVE', 'HP valve 1'],
        ['Engines', 'STOPPED', ({ r }) => !r.engineRunning],
        ['Exterior lights', 'OFF', ({ s }) => !s.lights.landing && !s.lights.taxi && !s.lights.strobe],
        ['Batteries', 'OFF', ({ s }) => !s.electrical.battery, 'Mühendis paneli: BATTERY', 'Battery'],
      ],
    },
  ];
}
function concordeActions(v) {
  const A = jetActions(v);
  const vr = v.vr ?? 195;
  A['Batteries|ON'] = ({ s }) => sw(s.electrical.battery);
  A['Fuel pumps 1-4|ON'] = ({ sys }) => `${cd(sys).pumps.filter(Boolean).length}/4 açık`;
  A['LP valves 1-4|OPEN'] = ({ sys }) => `${cd(sys).lpValve.filter(Boolean).length}/4 açık`;
  for (const i of CONC_START) {
    const n = i + 1;
    A[`Engine ${n} START|ON`] = ({ s }) => (!s.electrical.battery ? 'Önce batarya' : `START ${n} → ON`);
    A[`HP valve ${n}|OPEN`] = ({ r }) => `N2 %${Math.round(jn(r, 'n2', i < 2 ? 0 : 1))} — HP ${n} → OPEN`;
    A[`Engine ${n}|STABILIZED`] = ({ sys }) => `Bekle… %${Math.round((cd(sys).eng[i].f || 0) * 100)}`;
  }
  A['Nose / visor|NOSE 5°'] = ({ fm }) => `${fm.spec.flapNames?.[noseIdx(fm)] ?? ''} → BURUN 5°`;
  A['Reheat 1-4|ARMED'] = ({ sys }) => `${cd(sys).eng.filter((e) => e.reheat).length}/4`;
  A['CG|≤ 54 % (take-off)'] = ({ sys }) => `CG %${cd(sys).cg.toFixed(1)}`;
  A[`Rotate|${vr} KIAS`] = ({ r }) => `${Math.round(r.ias)} kt… ${vr}'te ~13° burun yukarı`;
  A['Fuel trim transfer|AFT (tanks 9, 10 → 11)'] = ({ sys }) => `CG %${cd(sys).cg.toFixed(1)} → %58`;
  A['Fuel trim transfer|FORWARD (tank 11 → 9, 10)'] = ({ sys }) => `CG %${cd(sys).cg.toFixed(1)} → %54`;
  A['CG|58–59 % at M2'] = ({ sys, r }) => `M${(r.mach || 0).toFixed(2)} · CG %${cd(sys).cg.toFixed(1)}`;
  A['Mach 1.7|REHEAT OFF'] = ({ r }) => `M${(r.mach || 0).toFixed(2)}`;
  A['HP valves 1-4|SHUT'] = ({ sys }) => `${cd(sys).eng.filter((e) => e.hp).length} açık`;
  return A;
}

// ---------- Airbus A380-800 ----------
// Guide ids = hit-zone guide ids of sim/aircraft/a380/a380Deck.js (FG A380-omega deck). sys.a380 = the deck: s (el
// {batt_1, batt_2, ess_bat, external_n, engine_n, apu_gen-a/b ...}, apuMaster, apu 0..1, apuStart, master[4], ign
// -1..1, feed[4], hyd[4][2], bleed[4], apuBleed, pack[2], lt {...}, seatbelt, abSet, rto, tla, irs[3], fcu {...}),
// eng[4] (run, f), cas(r), hydPress(), n1(i), n2(i), egt(i), genOn(i), acPower(), bat(), thrLimit(), abName().
const a3 = (sys) => sys.a380 || { s: { el: {}, apuMaster: false, apu: 0, apuStart: false, master: [0, 0, 0, 0], ign: 0, feed: [0, 0, 0, 0], hyd: [[0, 0], [0, 0], [0, 0], [0, 0]], bleed: [0, 0, 0, 0], apuBleed: 0, pack: [0, 0], lt: {}, seatbelt: 0, abSet: 0, rto: false, tla: 0, irs: [0, 0, 0], irsT: [0, 0, 0], fcu: {}, efis: [{}, {}] }, eng: [{}, {}, {}, {}], hydPress: () => [0, 0], acPower: () => false, bat: () => false, n2: () => 0, n1: () => 0, egt: () => 0, genOn: () => false, thrLimit: () => 'IDLE', abName: () => '', extOn: () => false, cp: null };
const a3flap = (fm) => { const N = fm.spec.flapNotches || [], f = fm.controls.flaps || 0; let b = 0; N.forEach((n, i) => { if (Math.abs(n - f) < Math.abs(N[b] - f)) b = i; }); return fm.spec.flapNames?.[b] ?? ''; };
export function a380Lists(v) {
  const vr = v.vr ?? 150, vapp = v.vapp ?? 145;
  const eng = (i) => {
    const n = i + 1;
    return [
      [`ENG ${n} MASTER`, 'ON', ({ sys }) => !!a3(sys).s.master[i], `Orta konsol, gaz kollarının arkası: ENG ${n} MASTER → ON (FADEC: marş valfi, %22 N2'de yakıt + ateşleme)`, `Engine ${n} master`],
      [`Engine ${n}`, 'AVAIL (stabilized)', ({ sys }) => !!a3(sys).eng[i].run, 'SD ENGINE sayfası: N2 ~%60, EGT düşer, START VLV kapanır'],
    ];
  };
  return [
    {
      name: 'Cockpit Preparation (cold & dark)',
      items: [
        ['Parking brake', 'ON', ({ fm }) => fm.controls.parkingBrake, 'Orta konsol: PARK BRK düğmesi (ON)', 'Parking brake'],
        ['ENG MASTER 1-4', 'OFF', ({ sys }) => a3(sys).s.master.every((x) => !x), 'Orta konsol: dört ENG MASTER şalteri OFF', 'Engine 1 master'],
        ['Gear lever', 'DOWN', ({ s, fm }) => gearHandle(s, fm) === 'DOWN', 'Ana panel, orta: iniş takımı kolu', 'Gear lever'],
        ['BAT 1 · BAT 2 · ESS BAT', 'AUTO (ON)', ({ sys }) => !!a3(sys).s.el.batt_1 && !!a3(sys).s.el.batt_2 && !!a3(sys).s.el.ess_bat, 'Tavan paneli, ELEC: BAT 1, ESS BAT, APU BAT, BAT 2 butonları (OFF yazısı söner)', 'Battery'],
        ['EXT PWR (if available)', 'ON', ({ sys }) => a3(sys).extOn() || a3(sys).s.apu >= 1, 'Tavan paneli, ELEC: EXT PWR 1 (AVAIL → ON) — ya da APU', 'Ext power'],
        ['ADIRS', 'NAV (align ~30 s)', ({ sys }) => a3(sys).s.irs.every((m) => m === 2), 'Bataryalar açılınca ADIRS hizalanır (PFD: ATT bayrağı kalkar)'],
        ['APU MASTER SW', 'ON', ({ sys }) => !!a3(sys).s.apuMaster, 'Tavan paneli, APU: MASTER SW', 'APU master'],
        ['APU START', 'ON → AVAIL', ({ sys }) => a3(sys).s.apu >= 1, 'APU START butonu (~60 s, SD APU sayfası: AVAIL)', 'APU start'],
        ['APU GEN A / B', 'ON', ({ sys }) => a3(sys).acPower(), 'Tavan paneli, ELEC: APU GEN A ve B', 'APU gen'],
        ['APU BLEED', 'ON', ({ sys }) => !!a3(sys).s.apuBleed, 'Tavan paneli, AIR: APU BLEED', 'APU bleed'],
        ['Fuel pumps', 'FEED TK 1-4 MAIN ON', ({ sys }) => a3(sys).s.feed.every(Boolean), 'Tavan paneli, FUEL: FEED TK 1-4 MAIN pompaları', 'Fuel pumps'],
        ['Hyd pumps', 'ENG 1-4 A / B AUTO', ({ sys }) => a3(sys).s.hyd.every((p) => p[0] && p[1]), 'Tavan paneli, HYD: ENG 1-4 PUMP A / B', 'Hyd pumps'],
        ['Seat belts', 'ON', ({ sys }) => !!a3(sys).s.seatbelt, 'Tavan paneli, SIGNS: SEAT BELTS', 'Seat belts'],
        ['FCU', 'A/THR ARM · FD ON · ALT set', ({ sys }) => { const cp = a3(sys).cp; return !!cp && cp.at.arm && cp.fd[0] && cp.mcp.alt >= 3000; }, 'Glareshield FCU: A/THR, FD, ALT knob (tekerlek)', 'A/THR'],
        ['Autobrake', 'RTO', ({ sys }) => !!a3(sys).s.rto, 'Ana panel, orta: RTO butonu', 'RTO'],
      ],
    },
    {
      name: 'Engine Start',
      items: [
        ['Beacon', 'ON', ({ s }) => s.lights.beacon, 'Tavan paneli, ışıklar: BEACON', 'Beacon'],
        ['Packs', 'OFF', ({ sys }) => a3(sys).s.pack.every((p) => !p), 'Tavan paneli, AIR: PACK 1 / 2 OFF (marş için bleed)', 'Packs'],
        ['ENG START selector', 'IGN / START', ({ sys }) => a3(sys).s.ign === 1 || a3(sys).eng.every((e) => e.run), 'ENG START seçici → IGN START (tavan paneli ön kenarı; düşük kalitede MASTER şalterlerinin yanı). SD ENGINE açılır', 'Engine start selector'],
        ...eng(3), ...eng(2), ...eng(1), ...eng(0),
        ['ENG START selector', 'NORM', ({ sys }) => a3(sys).s.ign === 0 && a3(sys).eng.every((e) => e.run), 'Dört motor çalışınca ENG START → NORM', 'Engine start selector'],
        ['Packs', 'ON', ({ sys }) => a3(sys).s.pack.every(Boolean), 'PACK 1 / 2 ON', 'Packs'],
      ],
    },
    {
      name: 'Before Taxi',
      items: [
        ['Generators', 'ENG 1-4 GEN ON (online)', ({ sys }) => [0, 1, 2, 3].every((i) => a3(sys).genOn(i)), 'Tavan paneli, ELEC: ENG 1-4 GEN', 'Gen 1'],
        ['APU MASTER SW', 'OFF', ({ sys }) => !a3(sys).s.apuMaster, 'Motorlar çalışınca APU MASTER SW OFF', 'APU master'],
        ['Nav lights', 'ON', ({ s }) => s.lights.nav, 'Tavan paneli: NAV & LOGO', 'Nav lights'],
        ['Taxi light (NOSE)', 'TAXI', ({ s }) => s.lights.taxi, 'Tavan paneli: NOSE', 'Taxi light'],
        ['Flaps', 'CONF 1+F / 2', ({ fm }) => { const f = a3flap(fm); return f === '1+F' || f === '2'; }, 'Orta konsol: flap kolu (tık: bir kademe aşağı)', 'Flaps'],
        ['Speedbrake', 'ARMED (ground spoilers)', ({ sys }) => !!a3(sys).cp?.sbArmed, 'Orta konsol sol: speedbrake kolu tık → ARMED', 'Speedbrake'],
        ['Parking brake', 'OFF', ({ fm }) => !fm.controls.parkingBrake, 'PARK BRK düğmesi', 'Parking brake'],
      ],
    },
    {
      name: 'Before Takeoff',
      items: [
        ['T.O CONFIG', 'TEST (no red ECAM)', ({ sys, r }) => !(sys.a380?.cas?.(r) || []).some((m) => /^CONFIG/.test(m[0])), 'Orta konsol, ECAM paneli: T.O CONFIG', 'ECP: T.O CONFIG'],
        ['Landing lights · strobe', 'ON', ({ s }) => s.lights.landing && s.lights.strobe, 'Tavan paneli: LAND, STROBE', 'Landing lights'],
        ['Transponder', 'TA/RA (ALT)', ({ s }) => s.xpdr.mode === 'ALT' || s.xpdr.mode === 'ON', 'Orta konsol: XPDR', 'Transponder mode'],
        ['Thrust levers', 'FLX / TOGA', ({ sys, mem }) => /FLX|TOGA/.test(a3(sys).thrLimit()) || mem.airborne, 'Gaz kolları: tık → bir kademe ileri (CL → FLX/MCT → TOGA); FMA: MAN FLX / TOGA, SRS, RWY', 'TOGA'],
      ],
    },
    {
      name: 'Takeoff & Climb',
      items: [
        ['Rotate', `${vr} KIAS (VR)`, ({ mem }) => mem.airborne],
        ['Gear', 'UP (positive climb)', ({ s, fm, mem }) => mem.airborne && gearHandle(s, fm) === 'UP', 'İniş takımı kolu yukarı', 'Gear lever'],
        ['Thrust levers', 'CL (THR RED ALT · LVR CLB)', ({ sys, mem }) => mem.airborne && a3(sys).thrLimit() === 'CL', 'Gaz kolları: Shift+tık → CL kademesi (A/THR ACTIVE, FMA THR CLB / SPEED)', 'Thrust CL'],
        ['AP 1', 'ON', ({ r }) => !!r.ap?.on, 'FCU: AP 1', 'A/P'],
        ['Managed NAV / CLB', 'HDG knob push · ALT knob pull', ({ sys }) => { const cp = a3(sys).cp; return !!cp && (cp.lnav || cp.flch || cp.vsMode); }, 'FCU: HDG knob Shift+tık (NAV), ALT knob tık (OP CLB)', 'FCU heading'],
        ['Flaps', '0 (S / F speeds)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.01, 'Flap kolu: Shift+tık ile kademe kademe yukarı', 'Flaps'],
        ['Landing lights', 'OFF (above FL100)', ({ s, r }) => !s.lights.landing && r.altitude > 10000, 'Tavan paneli: LAND', 'Landing lights'],
      ],
    },
    {
      name: 'Approach & Landing',
      items: [
        ['Autobrake', 'L2 / L3', ({ sys }) => a3(sys).s.abSet >= 3 && a3(sys).s.abSet <= 4, 'AUTO BRK düğmesi', 'Autobrake'],
        ['LS', 'ON', ({ sys }) => !!a3(sys).s.efis?.[0]?.ls, 'FCU EFIS paneli: LS (PFD ILS skalaları)', 'LS'],
        ['APPR', 'ARM (ILS)', ({ r }) => r.ap?.lateral === 'APR' || !!r.ap?.armLat, 'FCU: APPR', 'APPR'],
        ['Landing lights', 'ON', ({ s }) => s.lights.landing, 'Tavan paneli: LAND', 'Landing lights'],
        ['Gear', 'DOWN', ({ s, r, fm }) => gearHandle(s, fm) === 'DOWN' && gearGreen(r, fm), 'İniş takımı kolu aşağı', 'Gear lever'],
        ['Speedbrake', 'ARMED', ({ sys, fm }) => !!a3(sys).cp?.sbArmed || sbOut(fm), 'Speedbrake kolu: tık → ARMED', 'Speedbrake'],
        ['Flaps', 'FULL', ({ fm }) => a3flap(fm) === 'FULL', 'Flap kolu FULL', 'Flaps'],
        ['Airspeed', `VAPP (${vapp} KIAS)`, ({ r }) => Math.abs(r.ias - vapp) < 10],
      ],
    },
    {
      name: 'Shutdown',
      items: [
        ['Parking brake', 'ON', ({ fm }) => fm.controls.parkingBrake, 'PARK BRK', 'Parking brake'],
        ['APU / EXT PWR', 'AVAIL / ON', ({ sys }) => a3(sys).s.apu >= 1 || a3(sys).extOn(), 'APU MASTER + START ya da EXT PWR (motorlar kapanmadan önce)', 'APU master'],
        ['ENG MASTER 1-4', 'OFF', ({ sys }) => a3(sys).s.master.every((x) => !x), 'Orta konsol: dört ENG MASTER → OFF', 'Engine 1 master'],
        ['Fuel pumps', 'OFF', ({ sys }) => a3(sys).s.feed.every((x) => !x), 'Tavan paneli, FUEL: FEED TK 1-4', 'Fuel pumps'],
        ['Beacon', 'OFF', ({ s, sys }) => !s.lights.beacon && !a3(sys).eng.some((e) => e.run), 'Motorlar durunca BEACON', 'Beacon'],
        ['APU MASTER SW', 'OFF', ({ sys }) => !a3(sys).s.apuMaster, 'APU MASTER SW', 'APU master'],
        ['BAT 1 · BAT 2 · ESS BAT', 'OFF', ({ sys }) => !a3(sys).bat(), 'Tavan paneli, ELEC: bataryalar', 'Battery'],
      ],
    },
  ];
}
function a380Actions(v) {
  const A = jetActions(v);
  A['APU START|ON → AVAIL'] = ({ sys }) => (!a3(sys).bat() ? 'Önce BAT 1 / 2' : !a3(sys).s.apuMaster ? 'Önce APU MASTER SW' : `%${Math.round((a3(sys).s.apu || 0) * 100)}`);
  A['ADIRS|NAV (align ~30 s)'] = ({ sys }) => (a3(sys).s.irs.every((m) => m === 2) ? 'NAV' : `ALIGN ${Math.max(0, Math.round(30 - (a3(sys).s.irsT?.[0] || 0)))} s`);
  for (let i = 0; i < 4; i++) {
    const n = i + 1;
    A[`ENG ${n} MASTER|ON`] = ({ sys }) => (a3(sys).s.ign !== 1 ? 'Önce ENG START → IGN START' : a3(sys).s.apu < 1 && !a3(sys).eng.some((e) => e.run) && !a3(sys).extOn() ? 'Önce APU + APU BLEED' : `MASTER ${n} → ON`);
    A[`Engine ${n}|AVAIL (stabilized)`] = ({ sys }) => `Bekle… N2 %${Math.round(a3(sys).n2(i))} · N1 %${Math.round(a3(sys).n1(i))} · EGT ${Math.round(a3(sys).egt(i))}`;
  }
  A['Autobrake|RTO'] = ({ sys }) => a3(sys).abName();
  A['Autobrake|L2 / L3'] = ({ sys }) => a3(sys).abName();
  A['Flaps|CONF 1+F / 2'] = ({ fm }) => `CONF ${a3flap(fm)} → 1+F / 2`;
  A['Flaps|FULL'] = ({ fm }) => `CONF ${a3flap(fm)} → FULL`;
  A['Thrust levers|FLX / TOGA'] = ({ sys }) => a3(sys).thrLimit();
  A['Thrust levers|CL (THR RED ALT · LVR CLB)'] = ({ sys }) => a3(sys).thrLimit();
  A['T.O CONFIG|TEST (no red ECAM)'] = ({ sys, r }) => (sys.a380?.cas?.(r) || []).filter((m) => /^CONFIG/.test(m[0])).map((m) => m[0]).join(', ');
  return A;
}

// ---------- Airbus A320 ----------
// Guide ids = hit-zone guide ids of sim/aircraft/a320/a320Deck.js (FG A320 deck). sys.a320 = the deck: s (bat[2], ext,
// gen[2], apuMaster, apuStart, apu 0..1, apuGen, apuBleed, bleed[2], pack[2], pump {l1 l2 c1 c2 r1 r2}, ir[3] / irT[3],
// master[2], engMode, beacon, strobe, nav, nose, land[2], seatbelt, ab, lever[2]), cp (fcu, athr, fd, sbArmed), running(i), n1 / n2(i).
const a32 = (sys) => sys.a320 || { s: { bat: [0, 0], ext: 0, gen: [0, 0], apuMaster: 0, apuStart: 0, apu: 0, apuGen: 0, apuBleed: 0, bleed: [0, 0], pack: [0, 0], pump: {}, ir: [0, 0, 0], irT: [0, 0, 0], master: [0, 0], engMode: 1, beacon: 0, strobe: 0, nav: 0, nose: 0, land: [1, 1], seatbelt: 0, ab: 0, lever: [0, 0] }, cp: null, running: () => false, n1: () => 0, n2: () => 0, acPower: () => false, apuGenOn: () => false, extOn: () => false, extAvail: () => false, warnings: () => [] };
export function a320Lists(v) {
  const vr = v.vr ?? 143, vapp = v.vapp ?? 138;
  const eng = (i) => {
    const n = i + 1;
    return [
      [`ENG ${n} MASTER`, 'ON', ({ sys }) => !!a32(sys).s.master[i], `Orta konsol, gaz kollarının arkası: ENG ${n} MASTER şalteri ON (FADEC otomatik çalıştırır)`, `Engine master ${n}`],
      [`Engine ${n}`, 'AVAIL (N2 > 58 %)', ({ sys }) => a32(sys).running(i), 'E/WD: N2 ~%60, EGT tepe yapıp düşer; SD ENGINE sayfası'],
    ];
  };
  return [
    {
      name: 'Cockpit Preparation (cold & dark)',
      items: [
        ['ENG MASTER 1 / 2', 'OFF', ({ sys }) => a32(sys).s.master.every((x) => !x), 'Orta konsol: iki ENG MASTER şalteri OFF', 'Engine master 1'],
        ['ENG MODE', 'NORM', ({ sys }) => a32(sys).s.engMode === 1, 'Orta konsol: ENG MODE seçici NORM', 'Engine mode'],
        ['Parking brake', 'ON', ({ fm }) => fm.controls.parkingBrake, 'Orta konsol: PARK BRK düğmesi', 'Parking brake'],
        ['Gear lever', 'DOWN', ({ s, fm }) => gearHandle(s, fm) === 'DOWN', 'Ana panel, orta sağ: tekerlek başlıklı kol', 'Gear lever'],
        ['BAT 1 + BAT 2', 'AUTO (ON)', ({ sys }) => a32(sys).s.bat.every(Boolean), 'Tavan paneli, ELEC: BAT 1 ve BAT 2 butonları (OFF yazısı söner)', 'Battery'],
        ['EXT PWR', 'ON (if AVAIL)', ({ sys }) => !!a32(sys).s.ext || a32(sys).s.apu > 0 || !a32(sys).extAvail(), 'Tavan paneli, ELEC: EXT PWR (yeşil AVAIL) ya da doğrudan APU', 'EXT PWR'],
        ['ADIRS IR 1 / 2 / 3', 'NAV', ({ sys }) => a32(sys).s.ir.every((m) => m === 1), 'Tavan paneli, ADIRS: üç IR seçicisi NAV (hizalama ~90 s)', 'IRS'],
        ['APU MASTER SW', 'ON', ({ sys }) => !!a32(sys).s.apuMaster, 'Tavan paneli, APU: MASTER SW (ON yanar, giriş kapağı açılır)', 'APU master'],
        ['APU START', 'ON → AVAIL', ({ sys }) => a32(sys).s.apu >= 1, 'APU START butonu; ~40 s sonra yeşil AVAIL', 'APU start'],
        ['APU BLEED', 'ON', ({ sys }) => !!a32(sys).s.apuBleed, 'Tavan paneli, AIR COND: APU BLEED', 'APU bleed'],
        ['Fuel pumps', 'ON (6)', ({ sys }) => Object.values(a32(sys).s.pump).length === 6 && Object.values(a32(sys).s.pump).every(Boolean), 'Tavan paneli, FUEL: L / CTR / R tank pompaları (OFF yazıları söner)', 'Fuel pumps'],
        ['NAV & LOGO · SEAT BELTS', 'ON', ({ sys }) => a32(sys).s.nav > 0 && !!a32(sys).s.seatbelt, 'Tavan paneli: NAV & LOGO, SIGNS: SEAT BELTS', 'Nav lights'],
        ['FCU', 'FD ON · ALT 5000', ({ sys }) => { const cp = a32(sys).cp; return !!cp && cp.fd[0] && cp.fcu.alt >= 3000; }, 'Glareshield: FD butonları (EFIS), ALT düğmesi (tekerlek) 5000', 'FD'],
      ],
    },
    {
      name: 'Before Start',
      items: [
        ['Beacon', 'ON', ({ sys }) => !!a32(sys).s.beacon, 'Tavan paneli, EXT LT: BEACON', 'Beacon'],
        ['Packs', 'OFF (start: more bleed)', ({ sys }) => a32(sys).s.pack.every((p) => !p), 'Tavan paneli, AIR COND: PACK 1 / 2 OFF', 'Packs'],
        ['Thrust levers', 'IDLE', ({ sys }) => a32(sys).s.lever.every((l) => l < 0.02), 'Gaz kolları IDLE (Shift+tık: geri kademeler)', 'Thrust levers'],
      ],
    },
    {
      name: 'Engine Start',
      items: [
        ['ENG MODE', 'IGN / START', ({ sys }) => a32(sys).s.engMode === 2 || [0, 1].every((i) => a32(sys).running(i)), 'Orta konsol: ENG MODE seçici IGN/START (sağa)', 'Engine mode'],
        ...eng(1), ...eng(0),
        ['ENG MODE ', 'NORM', ({ sys }) => a32(sys).s.engMode === 1, 'İki motor AVAIL olunca ENG MODE → NORM', 'Engine mode'],
        ['APU BLEED · packs', 'OFF · ON', ({ sys }) => !a32(sys).s.apuBleed && a32(sys).s.pack.every(Boolean), 'APU BLEED OFF, PACK 1 / 2 ON', 'APU bleed'],
        ['APU MASTER SW', 'OFF', ({ sys }) => !a32(sys).s.apuMaster, 'APU MASTER SW OFF (jeneratörler motorlardan)', 'APU master'],
      ],
    },
    {
      name: 'Before Taxi / Takeoff',
      items: [
        ['Flaps', 'CONF 1+F (1 / 2 / 3)', ({ fm }) => { const f = b7flapName(fm); return f === '1+F' || f === '2' || f === '3'; }, 'Orta konsol: FLAPS kolu (tık: bir kademe aşağı)', 'Flaps'],
        ['Ground spoilers', 'ARM', ({ sys }) => !!a32(sys).cp?.sbArmed, 'SPEED BRAKE kolu: RET konumunda Shift+tık → ARM', 'Speedbrake'],
        ['Auto brake', 'MAX', ({ sys }) => a32(sys).s.ab === 3, 'Ana panel: AUTO BRK MAX', 'Autobrake MAX'],
        ['Nose light', 'TAXI', ({ sys }) => a32(sys).s.nose >= 1, 'Tavan paneli: NOSE TAXI', 'Taxi light'],
        ['Transponder', 'TA/RA (ALT)', ({ s }) => s.xpdr.mode === 'ALT' || s.xpdr.mode === 'ON', 'Orta konsol: ATC / TCAS paneli', 'Transponder mode'],
        ['Parking brake', 'OFF', ({ fm }) => !fm.controls.parkingBrake, 'PARK BRK OFF', 'Parking brake'],
        ['Strobe · LAND · NOSE', 'ON · ON · T.O', ({ sys }) => a32(sys).s.strobe >= 1 && a32(sys).s.land.every((x) => x === 2) && a32(sys).s.nose === 2, 'Tavan paneli, EXT LT: STROBE ON, LAND L / R ON, NOSE T.O', 'Landing lights'],
        ['E/WD', 'T.O CONFIG NORMAL', ({ sys }) => !a32(sys).warnings().length],
      ],
    },
    {
      name: 'Takeoff & Climb',
      items: [
        ['Thrust levers', 'FLX/MCT or TOGA', ({ sys, mem }) => a32(sys).s.lever.every((l) => l > 0.75) || mem.airborne, 'Gaz kollarına tık: CL → FLX/MCT → TOGA (FMA: MAN FLX / MAN TOGA, SRS, RWY)', 'TOGA'],
        ['Rotate', `${vr} KIAS (VR)`, ({ mem }) => mem.airborne],
        ['Gear', 'UP (positive climb)', ({ s, fm, mem }) => mem.airborne && gearHandle(s, fm) === 'UP', 'İniş takımı kolu yukarı', 'Gear lever'],
        ['Thrust levers ', 'CL (LVR CLB)', ({ sys, mem }) => mem.airborne && a32(sys).s.lever.every((l) => Math.abs(l - 25 / 45) < 0.02), 'Gaz kollarına Shift+tık: CL kademesi (A/THR aktif: SPEED / THR CLB)', 'CL detent'],
        ['AP 1', 'ON', ({ r }) => !!r.ap?.on, 'Glareshield FCU: AP1', 'AP1'],
        ['Flaps', '0 (F / S speeds)', ({ fm, mem }) => mem.airborne && fm.controls.flaps < 0.01, 'FLAPS kolu: Shift+tık ile kademe kademe 0', 'Flaps'],
        ['Ground spoilers', 'DISARM', ({ sys, mem }) => mem.airborne && !a32(sys).cp?.sbArmed, 'SPEED BRAKE kolu RET', 'Speedbrake'],
        ['LAND · NOSE lights', 'OFF (above FL100)', ({ sys, r }) => r.altitude > 10000 && a32(sys).s.land.every((x) => x < 2), 'Tavan paneli: LAND L / R RETRACT, NOSE OFF', 'Landing lights'],
      ],
    },
    {
      name: 'Approach & Landing',
      items: [
        ['Auto brake', 'LO / MED', ({ sys }) => a32(sys).s.ab === 1 || a32(sys).s.ab === 2, 'Ana panel: AUTO BRK LO ya da MED', 'Autobrake LO'],
        ['LAND lights', 'ON', ({ sys }) => a32(sys).s.land.some((x) => x === 2), 'Tavan paneli: LAND L / R ON', 'Landing lights'],
        ['APPR', 'ON (ILS: LOC + G/S)', ({ r }) => r.ap?.lateral === 'APR' || !!r.ap?.armLat, 'Glareshield FCU: APPR', 'APP'],
        ['Gear', 'DOWN', ({ s, r, fm }) => gearHandle(s, fm) === 'DOWN' && gearGreen(r, fm), 'İniş takımı kolu aşağı (3 yeşil)', 'Gear lever'],
        ['Ground spoilers', 'ARM', ({ sys, fm }) => !!a32(sys).cp?.sbArmed || sbOut(fm), 'SPEED BRAKE kolu: Shift+tık → ARM', 'Speedbrake'],
        ['Flaps', 'FULL (or 3)', ({ fm }) => { const f = b7flapName(fm); return f === 'FULL' || f === '3'; }, 'FLAPS kolu FULL', 'Flaps'],
        ['Airspeed', `VAPP (${vapp} KIAS)`, ({ r }) => Math.abs(r.ias - vapp) < 10],
        ['Thrust levers', 'IDLE at 20 ft (RETARD)', ({ sys, fm }) => fm.onGround && a32(sys).s.lever.every((l) => l < 0.02), 'Teker koyarken gaz kolları IDLE, sonra REV (tık)', 'Thrust levers'],
      ],
    },
    {
      name: 'Parking / Securing',
      items: [
        ['Parking brake', 'ON', ({ fm }) => fm.controls.parkingBrake, 'PARK BRK', 'Parking brake'],
        ['APU / EXT PWR', 'ON', ({ sys }) => a32(sys).apuGenOn() || a32(sys).extOn(), 'APU MASTER + START (ya da EXT PWR), motorlar kapanmadan önce', 'APU master'],
        ['ENG MASTER 1 / 2', 'OFF', ({ sys }) => a32(sys).s.master.every((x) => !x), 'Orta konsol: iki ENG MASTER OFF', 'Engine master 1'],
        ['Beacon', 'OFF', ({ sys }) => !a32(sys).s.beacon && ![0, 1].some((i) => a32(sys).running(i)), 'Motorlar durunca BEACON OFF', 'Beacon'],
        ['Fuel pumps', 'OFF', ({ sys }) => Object.values(a32(sys).s.pump).every((p) => !p), 'FUEL: altı pompa OFF', 'Fuel pumps'],
        ['ADIRS', 'OFF', ({ sys }) => a32(sys).s.ir.every((m) => m === 0), 'Üç IR seçicisi OFF', 'IRS'],
        ['APU · EXT PWR · BAT 1 / 2', 'OFF', ({ sys }) => !a32(sys).s.apuMaster && !a32(sys).s.ext && a32(sys).s.bat.every((b) => !b), 'APU MASTER OFF, EXT PWR OFF, BAT 1 + 2 OFF', 'Battery'],
      ],
    },
  ];
}
function a320Actions(v) {
  const A = jetActions(v);
  A['BAT 1 + BAT 2|AUTO (ON)'] = ({ sys }) => a32(sys).s.bat.map((b, i) => `BAT ${i + 1} ${b ? 'ON' : 'OFF'}`).join(' · ');
  A['APU START|ON → AVAIL'] = ({ sys }) => (!a32(sys).s.apuMaster ? 'Önce APU MASTER SW' : a32(sys).s.apuStart ? `%${Math.round(a32(sys).s.apu * 100)}` : 'START butonuna bas');
  A['ADIRS IR 1 / 2 / 3|NAV'] = ({ sys }) => a32(sys).s.ir.map((m, i) => ['OFF', 'NAV', 'ATT'][m] + (m && a32(sys).s.irT[i] > 0 ? ` ${Math.ceil(a32(sys).s.irT[i])}s` : '')).join(' / ');
  for (let i = 0; i < 2; i++) {
    const n = i + 1;
    A[`ENG ${n} MASTER|ON`] = ({ sys }) => (a32(sys).s.engMode !== 2 ? 'Önce ENG MODE IGN/START' : a32(sys).s.apu < 1 && !a32(sys).running(1 - i) ? 'Bleed: APU + APU BLEED' : `MASTER ${n} → ON`);
    A[`Engine ${n}|AVAIL (N2 > 58 %)`] = ({ sys }) => `Bekle… N2 %${Math.round(a32(sys).n2(i))} · N1 %${Math.round(a32(sys).n1(i))}`;
  }
  A['Flaps|CONF 1+F (1 / 2 / 3)'] = ({ fm }) => `CONF ${b7flapName(fm)}`;
  A['Flaps|FULL (or 3)'] = ({ fm }) => `CONF ${b7flapName(fm)}`;
  A['E/WD|T.O CONFIG NORMAL'] = ({ sys }) => a32(sys).warnings().join(', ');
  return A;
}

export class Checklist {
  // aircraft: 'c172' (default) | 'lj35'; spec: flight-model spec (for the jet's V-speeds)
  constructor({ tabs, body, sys, fm, aircraft = 'c172', spec = null }) {
    this.tabs = tabs;
    this.body = body;
    this.sys = sys;
    this.fm = fm;
    this.jet = aircraft !== 'c172';
    const v = (spec || fm.spec)?.vSpeeds || {};
    const an = aircraft === 'an225';
    const conc = aircraft === 'concorde';
    const b779 = aircraft === 'b779' || aircraft === 'b77f', b744 = aircraft === 'b744', a380 = aircraft === 'a380', a320 = aircraft === 'a320';
    this.single = aircraft === 'sr22' || aircraft === 'pa18' || aircraft === 'g115' || aircraft === 'cap10' || aircraft === 'ea300'; this.twin = aircraft === 'c402' || aircraft === 'b58';
    this.lists = aircraft === 'sr22' ? sr22Lists(v) : aircraft === 'pa18' ? pa18Lists(v) : aircraft === 'g115' ? g115Lists(v) : aircraft === 'cap10' ? cap10Lists(v) : aircraft === 'ea300' ? ea300Lists(v) : aircraft === 'g120tp' ? g120tpLists(v) : aircraft === 'sf50' ? sf50Lists(v) : aircraft === 'b58' ? b58Lists(v) : aircraft === 'b350' ? b350Lists(v) : this.twin ? c402Lists(v) : a320 ? a320Lists(v) : a380 ? a380Lists(v) : b744 ? b744Lists(v) : b779 ? b779Lists(v) : conc ? concordeLists(v) : an ? an225Lists(v) : this.jet ? withAliases(jetLists(v)) : LISTS;
    this.actions = aircraft === 'g115' ? g115Actions(v) : aircraft === 'cap10' ? cap10Actions(v) : aircraft === 'ea300' ? ea300Actions(v) : this.single ? singleActions(v) : aircraft === 'g120tp' ? g120tpActions(v) : aircraft === 'sf50' ? sf50Actions(v) : aircraft === 'b58' ? b58Actions(v) : aircraft === 'b350' ? b350Actions(v) : this.twin ? c402Actions(v) : a320 ? a320Actions(v) : a380 ? a380Actions(v) : b744 ? b744Actions(v) : b779 ? b779Actions(v) : conc ? concordeActions(v) : an ? an225Actions(v) : this.jet ? jetActions(v) : ACTIONS;
    this.active = 0;
    this.mem = {};
    this._lastHtml = '';
    this._t = 0;
    this.guide = null; // label prefix of the cockpit control for the next open item
    this.onLocate = null; // (guidePrefix) => void, set by main: turn the head toward a control
    tabs.addEventListener('click', (e) => {
      const i = e.target.dataset.i;
      if (i !== undefined) { this.active = +i; this._lastHtml = ''; this._t = 1; }
    });
    body.addEventListener('click', (e) => {
      const g = e.target.closest('[data-g]')?.dataset.g;
      if (g && this.onLocate) this.onLocate(g);
    });
  }

  reset() {
    this.mem = {};
    this.active = 0;
    this._lastHtml = '';
    this._t = 1;
  }

  // Remember things that happened (priming, mag checks, airborne) so items stay ticked.
  track(r, dt = 1 / 60) {
    const s = this.sys.state, m = this.mem;
    if (this.single) return singleTrack(m, r, s, this.fm);
    if (this.twin) return c402Track(m, r, s, this.fm);
    if (this.jet) {
      // a start counts as pressed once the starter turns the spool (or the engine already runs)
      for (const i of [0, 1]) if (jn(r, 'n2', i) > 5 || engRun(r, i)) m[`e${i + 1}start`] = true;
      if (!this.fm.onGround && r.agl > 15) m.airborne = true;
      if (Math.abs((s.altimeter?.baro ?? 29.92) - 29.92) > 0.005) m.altSet = true;
      if (this.sys.twinTurboprop) b350Track(m, r, this.fm);
      if (this.sys.turboprop) g120tpTrack(m, r, this.fm, dt);
      if ((r.mach || 0) > 1.2) m.transonic = true;
      return;
    }
    if (this.sys.engine?.prime > 0.3 || (s.engine.fuelPump && s.engine.mixture > 0.5 && (m.pumpT = (m.pumpT || 0) + dt) > 3)) m.primed = true;
    if (r.engineRunning) m.primed = true;
    if (r.engineRunning && r.rpm > 1500) {
      if (s.engine.magnetos === 1) m.magR = true;
      if (s.engine.magnetos === 2) m.magL = true;
      if (m.magL && m.magR && s.engine.magnetos === 3) m.runupDone = true;
    }
    if (!this.fm.onGround && r.agl > 15) m.airborne = true;
    if (Math.abs(s.altimeter.baro - 29.92) > 0.005) m.altSet = true;
  }

  // Call every frame; re-renders the visible list at ~5 Hz when it changed.
  update(r, visible, dt) {
    this.track(r, dt);
    if (!visible) { this._t = 1; return; }
    if ((this._t += dt) < 0.2) return;
    this._t = 0;
    const ctx = { s: this.sys.state, r, fm: this.fm, sys: this.sys, mem: this.mem };
    const LISTS = this.lists, ACTIONS = this.actions;
    const status = LISTS.map((l) => l.items.map((it) => { try { return !!it[2](ctx); } catch { return false; } }));
    let tabs = '';
    LISTS.forEach((l, i) => {
      const done = status[i].every(Boolean);
      tabs += `<button data-i="${i}" class="${i === this.active ? 'on' : ''} ${done ? 'done' : ''}">${done ? '✓ ' : ''}${l.name}</button>`;
    });
    const list = LISTS[this.active], st = status[this.active];
    const next = st.indexOf(false);
    this.guide = next >= 0 ? list.items[next][4] || null : null;
    let html = '';
    list.items.forEach((it, i) => {
      const ok = st[i];
      let act = '';
      if (!ok) {
        const fn = ACTIONS[`${it[0]}|${it[1]}`];
        try { act = fn ? fn(ctx) : ''; } catch { act = ''; }
      }
      html += `<div class="ci ${ok ? 'ok' : ''} ${i === next ? 'next' : ''}"${it[4] ? ` data-g="${it[4]}" title="Tıkla: kokpitte göster"` : ''}><div class="box">${ok ? '✓' : ''}</div>` +
        `<div class="what">${it[0]}${i === next && it[3] ? `<span class="hint">${it[3]}</span>` : ''}</div><div class="val"><span>${it[1]}${it[4] ? '<span class="loc" title="Kokpitte göster"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="4.5"/><path d="M8 1v3M8 12v3M1 8h3M12 8h3"/></svg></span>' : ''}</span>${act ? `<span class="do">${act}</span>` : ''}</div></div>`;
    });
    const n = st.filter(Boolean).length;
    html += `<div class="ck-foot">${n}/${st.length} tamam${next < 0 && this.active < LISTS.length - 1 ? ' — sıradaki liste için üstteki sekmeye tıkla' : ''}</div>`;
    if (tabs + html !== this._lastHtml) {
      this._lastHtml = tabs + html;
      this.tabs.innerHTML = tabs;
      this.body.innerHTML = html;
    }
    // auto-advance once a list is complete
    if (next < 0 && this.active < LISTS.length - 1 && !this._advT) this._advT = setTimeout(() => { this.active++; this._advT = null; }, 1500);
  }
}
