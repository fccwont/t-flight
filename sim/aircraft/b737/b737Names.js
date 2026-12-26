// Boeing 737-800 flight deck: names and behaviour of the auto-detected controls (b737Auto.js).
// Entry: p (body metres; the nearest control within 2 cm takes it), name, optional type override
// ('toggle' | 'knob' | 'button' | 'skip'), positions (rotary detents), on / off texts, init,
// get(cp) / set(cp, v) / press(cp) bindings, or for an endless rotary step(cp, d) + text(cp).
// ZONES name the unnamed controls inside a box [x0, x1, y0, y1, z0, z1].
const st = (cp) => cp.sys.state;
const put = (cp, path, v) => { try { cp.sys.set(path, v); } catch (e) { void e; } };
// local switch state (systems the flight model does not simulate)
const loc = (key, init = false) => ({ init, get: (cp) => ((cp.ovh ??= {})[key] ?? init), set: (cp, v) => { (cp.ovh ??= {})[key] = v; } });
const RANGES = [5, 10, 20, 40, 80, 160, 320, 640];
const rangeKnob = (i) => ({
  positions: RANGES.map(String),
  get: (cp) => Math.max(0, RANGES.indexOf(cp.ndRange[i])),
  set: (cp, v) => { cp.ndRange[i] = RANGES[v]; },
});
const baro = { step: (cp, d) => put(cp, 'altimeter.baro', (st(cp).altimeter?.baro ?? 29.92) + d * 0.01), text: (cp) => `${(st(cp).altimeter?.baro ?? 29.92).toFixed(2)} inHg (${Math.round((st(cp).altimeter?.baro ?? 29.92) * 33.8639)} hPa)` };
const mins = (i) => ({ step: (cp, d) => { (cp.mins ??= [200, 200])[i] = Math.max(0, Math.min(2500, cp.mins[i] + d * 10)); }, text: (cp) => `${(cp.mins ??= [200, 200])[i]} ft` });

export const NAMES = [
  // ---------------- overhead
  { p: [-0.249, 1.332, -15.789], name: 'ALTERNATE FLAPS', on: 'ARM', ...loc('altFlaps') },
  { p: [-0.356, 1.31, -15.827], name: 'FLT CONTROL A', type: 'toggle', on: 'ON', off: 'STBY RUD', ...loc('fltA', true) },
  { p: [-0.328, 1.31, -15.827], name: 'FLT CONTROL B', type: 'toggle', on: 'ON', off: 'STBY RUD', ...loc('fltB', true) },
  { p: [-0.341, 1.282, -15.888], name: 'YAW DAMPER', ...loc('yawDamper', true) },
  { p: [-0.346, 1.253, -15.945], name: 'VHF NAV', on: 'BOTH ON 1', off: 'NORMAL', ...loc('vhfNav') },
  { p: [-0.264, 1.253, -15.945], name: 'IRS', on: 'BOTH ON L', off: 'NORMAL', ...loc('irsSel') },
  { p: [-0.264, 1.228, -15.996], name: 'FMC', on: 'BOTH ON L', off: 'NORMAL', ...loc('fmcSel') },
  { p: [-0.264, 1.201, -16.049], name: 'DISPLAYS CONTROL PANEL', on: 'BOTH ON 1', off: 'NORMAL', ...loc('dispCp') },
  { p: [-0.306, 1.176, -16.094], type: 'skip' }, // fuel temperature gauge
  { p: [0.302, 1.248, -15.955], type: 'skip' }, // duct pressure gauge
  { p: [0.103, 1.134, -16.177], type: 'skip' }, // cabin altitude gauge
  { p: [0.103, 1.085, -16.282], type: 'skip' }, // cabin climb gauge
  { p: [0.103, 1.103, -16.252], type: 'skip' },
  { p: [-0.017, 0.996, -16.418], type: 'skip' }, // standby compass
  { p: [-0.182, 1.264, -15.876], name: 'DC METERS', positions: ['STBY PWR', 'BAT BUS', 'BAT', 'AUX BAT', 'TR1', 'TR2', 'TR3', 'TEST'], ...loc('dcMeters', 2) },
  { p: [-0.08, 1.274, -15.886], name: 'AC METERS', positions: ['STBY PWR', 'GRD PWR', 'GEN 1', 'APU GEN', 'GEN 2', 'INV', 'TEST'], ...loc('acMeters', 2) },
  { p: [-0.005, 1.313, -15.809], name: 'CIRCUIT BREAKER ışığı', positions: ['OFF', '1', '2', '3', 'BRIGHT'], ...loc('cbLt', 0) },
  { p: [-0.006, 1.283, -15.869], name: 'PANEL ışığı', positions: ['OFF', '1', '2', '3', 'BRIGHT'],
    get: (cp) => Math.round((st(cp).lights?.panel ?? 0) * 4), set: (cp, v) => { put(cp, 'lights.panel', v / 4); cp.panelLt = v > 0; } },
  { p: [-0.177, 1.252, -15.933], name: 'BATTERY', type: 'toggle', guide: 'Battery', get: (cp) => !!st(cp).electrical?.battery, set: (cp, v) => put(cp, 'electrical.battery', v) },
  { p: [-0.131, 1.232, -15.986], name: 'STANDBY POWER', type: 'toggle', on: 'AUTO', off: 'BAT', ...loc('stbyPwr', true) },
  { p: [-0.18, 1.197, -16.037], name: 'GEN 1 DRIVE DISCONNECT kapağı', ...loc('drv1Guard') },
  { p: [-0.08, 1.197, -16.037], name: 'GEN 2 DRIVE DISCONNECT kapağı', ...loc('drv2Guard') },
  { p: [-0.131, 1.173, -16.102], name: 'GRD POWER', ...loc('grdPwr') },
  { p: [0.004, 1.197, -16.055], name: 'EMERGENCY EXIT LIGHTS', on: 'ARMED', off: 'OFF', ...loc('emerExit', true) },
  { p: [-0.02, 1.237, -15.975], name: 'EQUIP COOLING SUPPLY', on: 'ALTN', off: 'NORM', ...loc('eqSup') },
  { p: [0.017, 1.236, -15.976], name: 'EQUIP COOLING EXHAUST', on: 'ALTN', off: 'NORM', ...loc('eqExh') },
  { p: [-0.022, 1.163, -16.122], name: 'NO SMOKING', on: 'ON', off: 'AUTO', ...loc('noSmoke', true) },
  { p: [0.016, 1.163, -16.122], name: 'FASTEN BELTS', on: 'ON', off: 'OFF', guide: 'Seat belts', ...loc('belts') },
  { p: [0.087, 1.172, -16.113], name: 'CVR TEST', type: 'button' },
  { p: [0.17, 1.168, -16.119], name: 'GRD CALL', type: 'button' },
  { p: [0.172, 1.138, -16.173], name: 'ALT HORN CUTOFF', type: 'button' },
  { p: [0.172, 1.125, -16.201], name: 'ATTEND CALL', type: 'button' },
  { p: [-0.003, 1.074, -16.284], name: 'WIPER', positions: ['PARK', 'INT', 'LOW', 'HIGH'], ...loc('wiper', 0) },
  { p: [0.088, 1.275, -15.899], name: 'WING ANTI-ICE', ...loc('wingAI') },
  { p: [0.143, 1.266, -15.915], name: 'ENG 1 ANTI-ICE', ...loc('eng1AI') },
  { p: [0.176, 1.266, -15.915], name: 'ENG 2 ANTI-ICE', ...loc('eng2AI') },
  { p: [0.057, 1.351, -15.75], name: 'PROBE HEAT A', guide: 'Probe heat', get: (cp) => !!st(cp).pitotHeat, set: (cp, v) => put(cp, 'pitotHeat', v) },
  { p: [0.11, 1.344, -15.764], name: 'PROBE HEAT B', get: (cp) => !!st(cp).pitotHeat, set: (cp, v) => put(cp, 'pitotHeat', v) },
  { p: [0.153, 1.351, -15.75], name: 'WINDOW HEAT L FWD', ...loc('winL', true) },
  { p: [0.183, 1.351, -15.75], name: 'WINDOW HEAT R FWD', ...loc('winR', true) },
  { p: [0.068, 1.22, -16.009], name: 'HYD PUMP ENG 1', ...loc('hydE1', true) },
  { p: [0.103, 1.23, -15.989], name: 'HYD PUMP ELEC 2', guide: 'Hyd pumps', get: (cp) => !!st(cp).hydraulics?.auxPump, set: (cp, v) => put(cp, 'hydraulics.auxPump', v) },
  { p: [0.164, 1.23, -15.989], name: 'HYD PUMP ELEC 1', get: (cp) => !!st(cp).hydraulics?.auxPump, set: (cp, v) => put(cp, 'hydraulics.auxPump', v) },
  { p: [0.18, 1.22, -16.009], name: 'HYD PUMP ENG 2', ...loc('hydE2', true) },
  { p: [0.298, 1.325, -15.811], name: 'TRIM AIR', ...loc('trimAir', true) },
  { p: [0.299, 1.369, -15.712], name: 'AIR TEMP SOURCE', on: 'SUPPLY DUCT', off: 'PASS CAB', ...loc('airTemp') },
  { p: [0.34, 1.335, -15.765], name: 'AIR TEMP SOURCE seçici', positions: ['CONT CAB', 'FWD SUPPLY', 'FWD PASS', 'AFT SUPPLY', 'AFT PASS', 'PACK L', 'PACK R'], ...loc('airTempSel', 0) },
  { p: [0.244, 1.279, -15.844], name: 'CONT CAB sıcaklık', positions: ['OFF', 'C', 'AUTO', 'W'], ...loc('tCont', 2) },
  { p: [0.296, 1.279, -15.844], name: 'FWD CAB sıcaklık', positions: ['OFF', 'C', 'AUTO', 'W'], ...loc('tFwd', 2) },
  { p: [0.347, 1.279, -15.844], name: 'AFT CAB sıcaklık', positions: ['OFF', 'C', 'AUTO', 'W'], ...loc('tAft', 2) },
  { p: [0.266, 1.266, -15.915], name: 'L RECIRC FAN', on: 'AUTO', ...loc('recL', true) },
  { p: [0.348, 1.266, -15.915], name: 'R RECIRC FAN', on: 'AUTO', ...loc('recR', true) },
  { p: [0.242, 1.225, -16.002], name: 'L PACK', on: 'AUTO', ...loc('packL', true) },
  { p: [0.3, 1.217, -16.015], name: 'ISOLATION VALVE', on: 'AUTO', off: 'CLOSE', ...loc('isoV', true) },
  { p: [0.358, 1.225, -16.002], name: 'R PACK', on: 'AUTO', ...loc('packR', true) },
  { p: [0.242, 1.182, -16.084], name: 'ENG 1 BLEED', ...loc('bleed1', true) },
  { p: [0.287, 1.182, -16.085], name: 'APU BLEED', ...loc('apuBleed') },
  { p: [0.357, 1.182, -16.085], name: 'ENG 2 BLEED', ...loc('bleed2', true) },
  { p: [0.343, 1.134, -16.178], name: 'OUTFLOW VALVE', on: 'OPEN', off: 'CLOSE', ...loc('outflow') },
  { p: [0.332, 1.088, -16.224], name: 'PRESSURIZATION MODE', positions: ['AUTO', 'ALTN', 'MAN'], ...loc('pressMode', 0) },
  { p: [0.267, 1.128, -16.173], name: 'FLT ALT', step: (cp, d) => { cp.fltAlt = Math.max(0, Math.min(42000, (cp.fltAlt ?? 35000) + d * 500)); }, text: (cp) => `${cp.fltAlt ?? 35000} ft` },
  { p: [0.267, 1.098, -16.234], name: 'LAND ALT', step: (cp, d) => { cp.landAlt = Math.max(-1000, Math.min(14000, (cp.landAlt ?? 50) + d * 10)); }, text: (cp) => `${cp.landAlt ?? 50} ft` },
  { p: [-0.095, 1.05, -16.351], name: 'APU', on: 'ON', off: 'OFF', guide: 'APU', ...loc('apu') },
  // ---------------- glareshield: EFIS control panels + MCP buttons
  { p: [-0.368, 0.688, -16.552], name: 'MINS (kaptan)', ...mins(0) },
  { p: [-0.284, 0.687, -16.552], name: 'BARO (kaptan)', guide: 'Baro', ...baro },
  { p: [-0.338, 0.698, -16.558], name: 'ND MODE (kaptan)', positions: ['APP', 'VOR', 'MAP', 'PLN'], ...loc('ndModeL', 2) },
  { p: [-0.314, 0.698, -16.558], name: 'ND RANGE (kaptan)', guide: 'ND range', ...rangeKnob(0) },
  { p: [-0.378, 0.66, -16.559], name: 'VOR/ADF 1 (kaptan)', positions: ['ADF', 'OFF', 'VOR'], ...loc('va1L', 2) },
  { p: [-0.276, 0.66, -16.559], name: 'VOR/ADF 2 (kaptan)', positions: ['ADF', 'OFF', 'VOR'], ...loc('va2L', 1) },
  { p: [0.255, 0.688, -16.552], name: 'MINS (yardımcı)', ...mins(1) },
  { p: [0.34, 0.687, -16.552], name: 'BARO (yardımcı)', ...baro },
  { p: [0.285, 0.698, -16.558], name: 'ND MODE (yardımcı)', positions: ['APP', 'VOR', 'MAP', 'PLN'], ...loc('ndModeR', 2) },
  { p: [0.309, 0.698, -16.558], name: 'ND RANGE (yardımcı)', ...rangeKnob(1) },
  { p: [0.245, 0.66, -16.559], name: 'VOR/ADF 1 (yardımcı)', positions: ['ADF', 'OFF', 'VOR'], ...loc('va1R', 2) },
  { p: [0.347, 0.66, -16.559], name: 'VOR/ADF 2 (yardımcı)', positions: ['ADF', 'OFF', 'VOR'], ...loc('va2R', 1) },
  { p: [-0.376, 0.638, -16.558], name: 'EFIS: WXR / STA / WPT', type: 'button' },
  { p: [-0.281, 0.638, -16.558], name: 'EFIS: ARPT / DATA / POS / TERR', type: 'button' },
  { p: [0.247, 0.638, -16.558], name: 'EFIS: WXR / STA / WPT', type: 'button' },
  { p: [0.342, 0.638, -16.558], name: 'EFIS: ARPT / DATA / POS / TERR', type: 'button' },
  { p: [-0.153, 0.678, -16.555], name: 'C/O (IAS ↔ MACH)', type: 'button', press: (cp) => { cp.mcp.mach = !cp.mcp.mach; } },
  { p: [-0.103, 0.678, -16.555], name: 'SPD INTV', type: 'button' },
  { p: [0.045, 0.677, -16.555], name: 'ALT INTV', type: 'button' },
  { p: [-0.51, 0.675, -16.543], name: 'FIRE WARN (kaptan)', type: 'button' },
  { p: [0.476, 0.675, -16.543], name: 'FIRE WARN (yardımcı)', type: 'button' },
  { p: [0.445, 0.675, -16.543], name: 'MASTER CAUTION (yardımcı)', type: 'button', press: (cp) => { cp.cautionAck = true; } },
  // ---------------- main panel
  { p: [-0.514, 0.514, -16.595], name: 'MAIN PANEL DUs (kaptan)', positions: ['OUTBD PFD', 'NORM', 'INBD ENG PRI', 'INBD PFD', 'INBD MFD'], ...loc('mpduL', 1) },
  { p: [-0.451, 0.514, -16.595], name: 'LOWER DU (kaptan)', positions: ['ENG PRI', 'NORM', 'ND'], ...loc('lduL', 1) },
  { p: [0.375, 0.514, -16.595], name: 'LOWER DU (yardımcı)', positions: ['ENG PRI', 'NORM', 'ND'], ...loc('lduR', 1) },
  { p: [0.438, 0.514, -16.595], name: 'MAIN PANEL DUs (yardımcı)', positions: ['OUTBD PFD', 'NORM', 'INBD ENG PRI', 'INBD PFD', 'INBD MFD'], ...loc('mpduR', 1) },
  { p: [0.067, 0.543, -16.605], name: 'AUTO BRAKE', guide: 'Autobrake', positions: ['RTO', 'OFF', '1', '2', '3', 'MAX'], get: (cp) => cp.autobrake + 1, set: (cp, v) => { cp.autobrake = v - 1; } },
  { p: [0.204, 0.536, -16.607], type: 'skip' }, // brake pressure gauge
  { p: [-0.099, 0.552, -16.599], name: 'N1 SET', positions: ['2', '1', 'AUTO', 'BOTH'], ...loc('n1set', 2) },
  { p: [-0.051, 0.552, -16.599], name: 'SPD REF', positions: ['V2', 'VREF', 'WT', 'AUTO', 'SET'], ...loc('spdref', 3) },
  { p: [-0.097, 0.513, -16.605], name: 'FUEL FLOW', positions: ['RESET', 'RATE', 'USED'], ...loc('ffSel', 1) },
  { p: [0.137, 0.544, -16.606], name: 'ANTISKID / gear lights test', type: 'button' },
  { p: [0.007, 0.566, -16.608], name: 'EICAS: ENG', type: 'button' },
  { p: [0.006, 0.501, -16.608], name: 'EICAS: SYS', type: 'button' },
  { p: [-0.052, 0.513, -16.604], name: 'AUTO BRAKE DISARM ışığı', type: 'button' },
  { p: [-0.303, 0.503, -16.62], name: 'A/P · A/T · FMC uyarı reset (kaptan)', type: 'button' },
  { p: [-0.333, 0.501, -16.62], name: 'A/P · A/T · FMC uyarı reset', type: 'button' },
  // moving parts the hand-made levers / yokes already animate
  { p: [0.469, 0.451, -16.208], type: 'skip' }, { p: [0.478, 0.457, -16.208], type: 'skip' }, { p: [0.476, 0.462, -16.208], type: 'skip' },
  { p: [0.483, 0.468, -16.208], type: 'skip' }, { p: [-0.56, 0.451, -16.208], type: 'skip' }, { p: [-0.546, 0.468, -16.208], type: 'skip' },
  { p: [0.055, 0.174, -16.064], type: 'skip' }, { p: [-0.022, 0.237, -16.133], type: 'skip' }, { p: [-0.113, 0.214, -16.21], type: 'skip' },
  { p: [-0.092, 0.141, -16.051], type: 'skip' }, { p: [-0.021, 0.274, -16.24], type: 'skip' }, { p: [0.271, 0.567, -16.266], type: 'skip' },
  { p: [-0.758, 0.567, -16.266], type: 'skip' }, { p: [0.139, 0.35, -16.603], type: 'skip' }, { p: [0.068, 0.216, -16.252], type: 'skip' },
  // ---------------- pedestal: fire panel
  { p: [-0.096, 0.153, -15.986], name: 'ENG 1 FIRE kolu', type: 'button', on: 'ÇEKİLDİ', off: 'NORMAL', ...loc('fire1') },
  { p: [-0.012, 0.153, -15.986], name: 'APU FIRE kolu', type: 'button', on: 'ÇEKİLDİ', off: 'NORMAL', ...loc('fireApu') },
  { p: [0.075, 0.153, -15.986], name: 'ENG 2 FIRE kolu', type: 'button', on: 'ÇEKİLDİ', off: 'NORMAL', ...loc('fire2') },
  { p: [-0.135, 0.111, -16.02], name: 'OVHT DET ENG 1', positions: ['A', 'NORMAL', 'B'], ...loc('ovht1', 1) },
  { p: [0.037, 0.113, -16.019], name: 'OVHT DET ENG 2', positions: ['A', 'NORMAL', 'B'], ...loc('ovht2', 1) },
  { p: [-0.132, 0.11, -15.975], name: 'FIRE / OVHT TEST', positions: ['FAULT/INOP', 'OFF', 'OVHT/FIRE'], ...loc('fireTest', 1) },
];

export const ZONES = [
  // parts riding on the yokes / control columns (animated by the hand-made yoke pivots): not separate controls
  [[-0.78, -0.33, 0.36, 0.8, -16.32, -16.12], 'skip'],
  [[0.26, 0.7, 0.36, 0.8, -16.32, -16.12], 'skip'],
  [[-0.25, 0.25, 0.09, 0.13, -16.06, -15.96], 'Yangın paneli tuşu'],
  [[-0.25, -0.08, 0.12, 0.17, -15.97, -15.69], 'NAV 1 / ADF telsiz'],
  [[0.08, 0.25, 0.12, 0.17, -15.97, -15.69], 'NAV 2 / ADF telsiz'],
  [[-0.08, 0.08, 0.12, 0.17, -15.97, -15.69], 'Transponder (ATC)'],
  [[-0.25, 0.25, 0.12, 0.17, -15.69, -15.6], 'Ses kontrol paneli (mikrofon seçici)'],
  [[-0.25, 0.25, 0.12, 0.17, -15.6, -15.4], 'VHF COMM / trim paneli'],
  [[-0.95, -0.7, 0.2, 0.3, -16.5, -16.0], 'Sol konsol (tiller / oksijen)'],
  [[0.7, 0.95, 0.2, 0.3, -16.5, -16.0], 'Sağ konsol (tiller / oksijen)'],
  [[-0.85, -0.6, 0.3, 0.5, -16.65, -16.55], 'Saat (CHR / ET)'],
  [[0.6, 0.8, 0.3, 0.5, -16.65, -16.55], 'Saat (CHR / ET)'],
  [[-0.65, 0.55, 0.1, 0.2, -16.7, -16.64], 'Diz paneli'],
];
