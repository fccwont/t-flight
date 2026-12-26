// FlightGear 737-800YV deck -> our 737 systems: every hit zone of the FG deck (b737FgCockpit.js).
// FG_BIND(cp): runs before the FG animation rig. Finds the FG parts by instance / object name (boxes in the cockpit
// group frame = body metres), registers the FG properties their animations read (so the bats / knobs / lit buttons /
// digit drums follow our state) and creates the hit zones with B737Cockpit's helpers and logic (MCP, A/T, levers)
// plus the b737Names.js bindings (overhead, EFIS, panel). FG picks left over keep their FG meaning (CDU keys, radios,
// annunciator recall, seats) with a local state.
// fgScreens(cp): the B737Displays layout on the FG DU faces.
import * as THREE from 'three';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((Math.round(a) % 360) + 360) % 360;

// NAMES entry (b737Names.js) -> FG object (overhead / efis / flightdesk instance), FG property its animation reads
// (value = our state), and for the switches the FG deck only paints: a pit-frame position near the FG lamp / legend
const OVH = 'overhead';
export const NAME_MAP = [
  // ---- electrical / fuel / APU (forward overhead)
  ['BATTERY', OVH, 'thumbler long.070', 'controls/electric/battery-switch'],
  ['GEN 1', OVH, 'thumbler long.046', 'controls/electrical/eng/Lsw'],
  ['GEN 2', OVH, 'thumbler long.049', 'controls/electrical/eng/Rsw'],
  ['APU GEN 1', OVH, 'thumbler long.047', 'controls/electrical/apu/Lsw'],
  ['APU GEN 2', OVH, 'thumbler long.048', 'controls/electrical/apu/Rsw'],
  ['GRD POWER', OVH, 'thumbler long.045', 'controls/electrical/ext/sw'],
  ['APU', OVH, 'thumbler long.068', 'controls/APU/master'],
  ['NO SMOKING', OVH, 'thumbler long.004', 'controls/switches/no-smoking-sign'],
  ['FASTEN BELTS', OVH, 'thumbler long.003', 'controls/switches/seatbelt-sign'],
  ['WING ANTI-ICE', OVH, 'thumbler long.008', 'controls/deice/wing-heat'],
  ['ENG 1 ANTI-ICE', OVH, 'thumbler long.009', 'controls/deice/lengine'],
  ['ENG 2 ANTI-ICE', OVH, 'thumbler long.010', 'controls/deice/rengine'],
  ['WINDOW HEAT L SIDE', OVH, 'thumbler long.014', null],
  ['WINDOW HEAT L FWD', OVH, 'thumbler long.013', null],
  ['WINDOW HEAT TEST', OVH, 'thumbler long.001', 'controls/deice/windowprobeheatctr'],
  ['PROBE HEAT A', OVH, [0.105, 1.606, 1.097]],
  ['PROBE HEAT B', OVH, [0.131, 1.606, 1.097]],
  ['WINDOW HEAT R FWD', OVH, 'thumbler long.015', null],
  ['WINDOW HEAT R SIDE', OVH, 'thumbler long.016', null],
  ['HYD PUMP ENG 1', OVH, 'thumbler long.030', 'controls/hydraulic/a-eng1-pump'],
  ['HYD PUMP ELEC 2', OVH, 'thumbler long.031', 'controls/hydraulic/a-elec2-pump'],
  ['HYD PUMP ELEC 1', OVH, 'thumbler long.032', 'controls/hydraulic/b-elec1-pump'],
  ['HYD PUMP ENG 2', OVH, 'thumbler long.033', 'controls/hydraulic/b-eng2-pump'],
  ['WIPER', OVH, /^thumbler big\.(002|027)$/, 'controls/electrical/WiperL'],
  ['WIPER (sağ)', OVH, /^thumbler big\.(001|028)$/, 'controls/electrical/WiperR'],
  ['DC METERS', OVH, /^thumbler big\.(006|016)$/, 'controls/electrical/DC'],
  ['AC METERS', OVH, /^thumbler big\.(005|017)$/, 'controls/electrical/AC'],
  ['CIRCUIT BREAKER ışığı', OVH, /^thumbler big\.(007|019)$/, 'controls/electrical/CircuitBreakerLight'],
  ['PANEL ışığı', OVH, /^thumbler big\.(008|018)$/, 'controls/electrical/PanelLight'],
  ['CONT CAB sıcaklık', OVH, /^thumbler big\.(009|023)$/, 'controls/airco/TempL'],
  ['FWD CAB sıcaklık', OVH, /^thumbler big\.(010|022)$/, 'controls/airco/TempC'],
  ['AFT CAB sıcaklık', OVH, /^thumbler big\.(011|021)$/, 'controls/airco/TempR'],
  ['AIR TEMP SOURCE seçici', OVH, /^thumbler big\.(012|020)$/, 'controls/airco/TempSupplyDuct'],
  ['PRESSURIZATION MODE', OVH, /^thumbler big\.(003|026)$/, 'controls/airco/Pressure'],
  ['DISPLAYS SOURCE', OVH, /^thumbler big\.(004|029)$/, 'controls/navigation/NavSource'],
  ['VHF NAV', OVH, [-0.279, 1.549, 0.964]],
  ['SPOILER A', OVH, [-0.284, 1.593, 1.067]],
  ['SPOILER B', OVH, [-0.258, 1.593, 1.067]],
  ['FLT ALT', OVH, 'ovrhd alt base.baked.001', 'controls/airco/FltAltDial'],
  ['LAND ALT', OVH, 'ovrhd alt base 2.baked.001', 'controls/airco/LandAltDial'],
  ['CROSSFEED', OVH, /^thumbler crossfeed\.00[12]$/, 'controls/fuel/Crossfeed'],
  ['FUEL PUMP 1 AFT', OVH, 'thumbler long.041', 'controls/fuel/tank[0]/pump-aft'],
  ['FUEL PUMP 1 FWD', OVH, 'thumbler long.040', 'controls/fuel/tank[0]/pump-fwd'],
  ['FUEL PUMP 2 FWD', OVH, 'thumbler long.043', 'controls/fuel/tank[1]/pump-fwd'],
  ['FUEL PUMP 2 AFT', OVH, 'thumbler long.042', 'controls/fuel/tank[1]/pump-aft'],
  ['CTR FUEL PUMP L', OVH, 'thumbler long.039', 'controls/fuel/tank[2]/pump-left'],
  ['CTR FUEL PUMP R', OVH, 'thumbler long.037', 'controls/fuel/tank[2]/pump-right'],
  // painted / unanimated FG switches: pit position (below their FG annunciator / legend)
  ['STANDBY POWER', OVH, [-0.068, 1.522, 0.917]],
  ['GEN 1 DRIVE DISCONNECT kapağı', OVH, [-0.144, 1.521, 0.902]],
  ['GEN 2 DRIVE DISCONNECT kapağı', OVH, [-0.061, 1.521, 0.902]],
  ['EMERGENCY EXIT LIGHTS', OVH, [0.015, 1.500, 0.852]],
  ['YAW DAMPER', OVH, [-0.280, 1.562, 0.995]],
  ['FLT CONTROL A', OVH, [-0.284, 1.626, 1.142]],
  ['FLT CONTROL B', OVH, [-0.258, 1.626, 1.142]],
  ['ALTERNATE FLAPS', OVH, [-0.225, 1.605, 1.090]],
  ['IRS', OVH, [-0.211, 1.549, 0.964]],
  ['FMC', OVH, [-0.211, 1.530, 0.922]],
  ['DISPLAYS CONTROL PANEL', OVH, [-0.211, 1.508, 0.870]],
  ['EQUIP COOLING SUPPLY', OVH, [-0.009, 1.532, 0.927]],
  ['EQUIP COOLING EXHAUST', OVH, [0.022, 1.532, 0.927]],
  ['TRIM AIR', OVH, [0.255, 1.598, 1.078]],
  ['AIR TEMP SOURCE', OVH, [0.211, 1.601, 1.086]],
  ['L RECIRC FAN', OVH, [0.211, 1.555, 0.978]],
  ['R RECIRC FAN', OVH, [0.312, 1.555, 0.978]],
  ['L PACK', OVH, [0.215, 1.522, 0.905]],
  ['ISOLATION VALVE', OVH, [0.258, 1.522, 0.905]],
  ['R PACK', OVH, [0.300, 1.522, 0.905]],
  ['ENG 1 BLEED', OVH, [0.215, 1.498, 0.852]],
  ['APU BLEED', OVH, [0.258, 1.498, 0.852]],
  ['ENG 2 BLEED', OVH, [0.300, 1.498, 0.852]],
  ['OUTFLOW VALVE', OVH, [0.312, 1.449, 0.734]],
  ['CVR TEST', OVH, [0.075, 1.470, 0.805]],
  ['GRD CALL', OVH, [0.025, 1.451, 0.739]],
  ['ALT HORN CUTOFF', OVH, [0.167, 1.447, 0.730]],
  ['ATTEND CALL', OVH, [-0.006, 1.451, 0.739]],
  // ---- glareshield EFIS control panels (FG picks) + MCP extras
  ['BARO (kaptan)', 'efis-control-panel-left', /^BARO\.knob2$|^inhg\.reset$/, null],
  ['ND MODE (kaptan)', 'efis-control-panel-left', /^MODE\.knob$|^ND\.center$/, 'instrumentation/efis[0]/mfd/mode-num'],
  ['ND RANGE (kaptan)', 'efis-control-panel-left', 'Range.knob', 'instrumentation/efis[0]/inputs/range-knob'],
  ['VOR/ADF 1 (kaptan)', 'efis-control-panel-left', /^Lvor\./, 'instrumentation/efis/inputs/lh-vor-adf'],
  ['VOR/ADF 2 (kaptan)', 'efis-control-panel-left', /^Rvor\./, 'instrumentation/efis/inputs/rh-vor-adf'],
  ['BARO (yardımcı)', 'efis-control-panel-right', /^BARO\.knob2$|^inhg\.reset$/, null],
  ['ND MODE (yardımcı)', 'efis-control-panel-right', /^MODE\.knob$|^ND\.center$/, 'instrumentation/efis[1]/mfd/mode-num'],
  ['ND RANGE (yardımcı)', 'efis-control-panel-right', 'Range.knob', 'instrumentation/efis[1]/inputs/range-knob'],
  ['VOR/ADF 1 (yardımcı)', 'efis-control-panel-right', /^Lvor\./, 'instrumentation/efis[1]/inputs/lh-vor-adf'],
  ['VOR/ADF 2 (yardımcı)', 'efis-control-panel-right', /^Rvor\./, 'instrumentation/efis[1]/inputs/rh-vor-adf'],
  ['MINS (kaptan)', 'efis-control-panel-left', [-0.366, 1.138, 0.556]],
  ['MINS (yardımcı)', 'efis-control-panel-right', [0.267, 1.138, 0.556]],
  ['C/O (IAS ↔ MACH)', 'AUTOPILOT', 'mach-ias', null],
  ['SPD INTV', 'AUTOPILOT', [-0.098, 1.126, 0.545]],
  ['ALT INTV', 'AUTOPILOT', [0.047, 1.126, 0.545]],
  ['FIRE WARN (kaptan)', 'WARNINGS', /^LeftFireWarn/, null],
  ['FIRE WARN (yardımcı)', 'WARNINGS', /^RightFireWarn/, null],
  ['MASTER CAUTION (yardımcı)', 'WARNINGS', /^RightCtn/, null],
  // ---- main panel
  ['AUTO BRAKE', 'flightdesk', 'autobrake', null],
  ['N1 SET', 'flightdesk', [-0.073, 0.993, 0.410]],
  ['SPD REF', 'flightdesk', /^Circle\.2(29|30)$/, null],
  ['MAIN PANEL DUs (kaptan)', 'flightdesk', [-0.464, 0.954, 0.410]],
  ['LOWER DU (kaptan)', 'flightdesk', [-0.402, 0.954, 0.410]],
  ['LOWER DU (yardımcı)', 'flightdesk', [0.358, 0.954, 0.410]],
  ['MAIN PANEL DUs (yardımcı)', 'flightdesk', [0.420, 0.954, 0.410]],
  ['FUEL FLOW', 'flightdesk', [-0.075, 0.952, 0.405]],
  ['ANTISKID / gear lights test', 'flightdesk', [0.12, 0.945, 0.405]],
  ['EICAS: ENG', 'flightdesk', [-0.03, 0.948, 0.405]],
  ['EICAS: SYS', 'flightdesk', [0.0, 0.948, 0.405]],
  ['AUTO BRAKE DISARM ışığı', 'flightdesk', [0.025, 1.005, 0.392]],
  ['A/P · A/T · FMC uyarı reset (kaptan)', 'flightdesk', [-0.304, 0.942, 0.410]],
  ['A/P · A/T · FMC uyarı reset', 'flightdesk', [0.287, 0.942, 0.410]],
  // ---- pedestal (FG paints / models these without FG picks): fire panel, radios, transponder, audio
  ['ENG 1 FIRE kolu', 'pedestal', [-0.094, 0.585, 0.981]],
  ['APU FIRE kolu', 'pedestal', [-0.018, 0.585, 0.981]],
  ['ENG 2 FIRE kolu', 'pedestal', [0.054, 0.585, 0.981]],
  ['OVHT DET ENG 1', 'pedestal', [-0.124, 0.585, 0.968]],
  ['OVHT DET ENG 2', 'pedestal', [0.088, 0.585, 0.968]],
  ['FIRE / OVHT TEST', 'pedestal', [-0.124, 0.585, 1.002]],
  ['NAV 1 / VHF 1 telsiz', 'pedestal', [-0.227, 0.565, 1.060]],
  ['NAV 1 / VHF 1 telsiz (2)', 'pedestal', [-0.131, 0.565, 1.060]],
  ['NAV 2 / VHF 2 telsiz', 'pedestal', [0.077, 0.565, 1.060]],
  ['NAV 2 / VHF 2 telsiz (2)', 'pedestal', [0.184, 0.565, 1.060]],
  ['Hava radarı paneli', 'pedestal', [-0.029, 0.565, 1.113]],
  ['Kargo yangın paneli', 'pedestal', [0.017, 0.575, 1.056]],
  ['Transponder (ATC) paneli', 'pedestal', [0.021, 0.560, 1.208]],
  ['Ses kontrol paneli (kaptan)', 'pedestal', [-0.178, 0.560, 1.168]],
  ['Ses kontrol paneli (yardımcı)', 'pedestal', [0.123, 0.560, 1.168]],
];

// extra guide ids (checklists: sim/ui/checklist.js JET_GUIDES) for NAMES controls
const GUIDE_ALIAS = { 'PROBE HEAT A': ['Pitot heat'], 'BARO (kaptan)': ['Altimeter setting'] };

export function FG_BIND(cp) {
  const P = cp.props, sys = cp.sys, fm = cp.fm, c = fm.controls;
  const S = () => sys.state;
  const set = (p, v) => { try { sys.set(p, v); } catch (e) { void e; } };
  const press = (p) => { try { sys.press(p); } catch (e) { void e; } };
  const ap = () => sys.ap;
  const mcp = cp.mcp;
  cp.meshes = []; // B737Cockpit._grab: no hakai meshes to pick up
  // the FG DU "power off" covers: our live canvases go black without power themselves
  for (const n of cp.fgNodes) if (/^(PFD|ND|EICAS|CDU)/.test(n.userData.inst) && n.userData.obj === 'Off') n.parent?.remove(n);
  const used = new Set();
  // FG parts (group frame boxes, computed before the rig moves them)
  const box = (inst, obj, { mark = true } = {}) => {
    const b = new THREE.Box3();
    for (const n of cp.fgNodes) {
      const u = n.userData;
      if (u.inst !== inst) continue;
      if (obj instanceof RegExp ? !obj.test(u.obj) : u.obj !== obj) continue;
      if (cp.fgBoxes.get(n)) b.union(cp.fgBoxes.get(n));
      if (mark) used.add(n);
    }
    return b.isEmpty() ? null : b;
  };
  const pit2b = (p) => new THREE.Vector3(p[0] + cp.PIT.ox, p[1] + cp.PIT.oy, p[2] + cp.PIT.oz);
  const hitOn = (b, ctl, opt) => (b ? cp._hitBox(b, ctl, opt) : null);
  const btn = (inst, obj, label, click, { guide, cursor } = {}) => hitOn(box(inst, obj), { label, guide, cursor, click: (p, e) => { click(p, e); cp._click(); } });
  const knob = (inst, obj, label, step, { guide, click } = {}) => hitOn(box(inst, obj), {
    label, guide, cursor: 'ew-resize',
    wheel: (d, e) => step(d * (e?.shiftKey ? 10 : 1)),
    click: (p, e) => { if (click) click(p, e); else step(p.x > 0 ? 1 : -1); cp._click(); },
    drag: (dy) => { if (dy) step(dy < 0 ? 1 : -1); },
  });
  const toggle = (inst, obj, label, get, setV, { guide, on = 'ON', off = 'OFF' } = {}) => hitOn(box(inst, obj), { label: () => `${label}: ${get() ? on : off}`, guide, get, click: () => { setV(!get()); cp._click(); } });
  const A = 'AUTOPILOT';

  // ---------------------------------------------------------------------------------------------- MCP
  knob(A, /^CPT-COURSE_[01]$/, 'COURSE 1 (sol)', (d) => set('nav1.obs', wrap360((S().nav1?.obs || 0) + d)), { guide: 'Course 1' });
  knob(A, /^F\/O-COURSE\.00[13]$/, 'COURSE 2 (sağ)', (d) => set('nav2.obs', wrap360((S().nav2?.obs || 0) + d)));
  toggle(A, 'cap-fd', 'F/D (kaptan)', () => cp.fd[0], (v) => { cp.fd[0] = v; });
  toggle(A, 'fo-fd', 'F/D (yardımcı)', () => cp.fd[1], (v) => { cp.fd[1] = v; });
  toggle(A, 'at-arm', 'A/T ARM', () => cp.at.arm, (v) => { cp.at.arm = v; if (!v) cp.at.on = false; }, { guide: 'A/T arm', on: 'ARM', off: 'OFF' });
  btn(A, /^N1(-2)?$/, 'N1 (A/T tırmanış gücü)', () => cp._atMode('N1'));
  btn(A, /^SPEED(-2)?$/, 'SPEED (A/T hız)', () => cp._atMode('SPD'), { guide: 'A/T speed' });
  knob(A, /^(IAS|MACH)knb$/, 'IAS/MACH (tekerlek: ±1 kt, Shift ±10)', (d) => { mcp.spd = clamp(mcp.spd + d, 100, 340); }, { guide: 'MCP speed' });
  hitOn(new THREE.Box3().setFromCenterAndSize(pit2b([-0.085, 1.141, 0.529]), new THREE.Vector3(0.022, 0.014, 0.02)), { label: 'VNAV (LVL CHG gibi)', click: () => { cp._flch(); cp._click(); } });
  btn(A, /^LVL-CHG/, 'LVL CHG (seçili irtifaya tırman / alçal)', () => cp._flch(), { guide: 'LVL CHG' });
  knob(A, /^HDG-SEL_[01]$/, 'HEADING (tekerlek: ±1°, Shift ±10)', (d) => { mcp.hdg = wrap360(mcp.hdg + d); set('ap.hdgBug', mcp.hdg); }, { guide: 'MCP heading' });
  {
    const lim = [10, 15, 20, 25, 30];
    cp.bankSw ??= 2;
    P.addRW('it-autoflight/input/bank-limit-sw', () => 2 + cp.bankSw);
    const bb = box(A, 'BANK');
    if (bb) bb.max.y = bb.min.y + 0.009; // the bank selector ring under the heading knob
    hitOn(bb, { label: () => `BANK ANGLE: ${lim[cp.bankSw]}°`, cursor: 'ew-resize', click: (p) => { cp.bankSw = clamp(cp.bankSw + (p.x > 0 ? 1 : -1), 0, 4); cp._click(); }, wheel: (d) => { cp.bankSw = clamp(cp.bankSw + d, 0, 4); } });
  }
  btn(A, /^HDG-HLD2?$/, 'HDG SEL', () => { if (!ap().on) press('ap.AP'); if (ap().lateral !== 'HDG') press('ap.HDG'); }, { guide: 'HDG SEL' });
  btn(A, /^L-NAV2?$/, 'LNAV (rota: varış havalimanı)', () => cp._lnav());
  btn(A, /^VOR-LOC2?$/, 'VOR LOC', () => { cp.lnav = false; press('ap.NAV'); });
  btn(A, /^APP2?$/, 'APP (ILS: LOC + G/S)', () => { cp.lnav = false; press('ap.APR'); }, { guide: 'APP' });
  knob(A, /^ALT-SEL_[01]$/, 'ALTITUDE (tekerlek: ±100 ft, Shift ±1000)', (d) => { mcp.alt = clamp(mcp.alt + d * 100, 0, 41000); set('ap.altTarget', mcp.alt); }, { guide: 'MCP altitude' });
  btn(A, /^ALT-HLD2?$/, 'ALT HLD', () => { if (!ap().on) return; cp.flch = false; cp.vsMode = false; if (ap().vertical !== 'ALT') press('ap.ALT'); });
  btn(A, /^V\/S2?$/, 'V/S', () => cp._vsMode());
  knob(A, 'vswheel', 'V/S tekerleği (±100 fpm)', (d) => { if (!cp.vsMode) cp._vsMode(); mcp.vs = clamp(mcp.vs + d * 100, -1500, 1500); set('ap.vsTarget', mcp.vs); });
  const cmd = (b) => () => { if (ap().on) press('ap.DISC'); else { press('ap.AP'); cp.cmd = b; } };
  btn(A, /^CMD-A2?$/, 'CMD A (otopilot)', cmd('A'), { guide: 'CMD A' });
  btn(A, /^CMD-B2?$/, 'CMD B (otopilot)', cmd('B'));
  btn(A, /^CWS-A2?$/, 'CWS A', cmd('A'));
  btn(A, /^CWS-B2?$/, 'CWS B', cmd('B'));
  btn(A, 'DISENGAGE', 'A/P DISENGAGE', () => press('ap.DISC'), { guide: 'A/P DISENGAGE' });
  // FG MCP: lit button overlays ("…2" objects) follow our modes
  P.addRW('it-autoflight/output/lat', () => (ap().on ? ({ HDG: cp.lnav ? 1 : 0, NAV: 2, APR: 2 }[ap().lateral] ?? 0) : -1));
  // TO/GA (both thrust lever buttons): A/T N1 for takeoff / go-around
  for (const b of cp.fgNodes.filter((n) => n.userData.inst === A && n.userData.obj === 'togabtn')) {
    const bb = cp.fgBoxes.get(b);
    used.add(b);
    if (bb) cp._hitBox(bb, { label: 'TO/GA (A/T N1)', click: () => { if (cp.at.arm) { cp.at.on = true; cp.at.mode = 'N1'; } cp._click(); } });
  }
  btn('WARNINGS', /^LeftCtn/, 'MASTER CAUTION (sıfırla)', () => { cp.cautionAck = true; });
  // six-pack annunciators (press = RECALL), one zone per side
  btn('WARNINGS', /^(LeftRecall|APU|ELEC|FLTCONT|FUEL|IRS|OVHT)/, 'Uyarı özeti (RECALL, kaptan)', () => { cp.recall = performance.now(); });
  btn('WARNINGS', /^(RightRecall|ACOND|ANTI-ICE|DOOR|ENG|HYD|OVHD)/, 'Uyarı özeti (RECALL, yardımcı)', () => { cp.recall = performance.now(); });

  // ---------------------------------------------------------------------------------------------- panel / levers
  {
    // landing gear lever (FG lghandle: 0 DOWN, 1 UP, 2 OFF)
    const down = () => (c.gear ?? 1) >= 0.5;
    hitOn(box('flightdesk', 'lghandle'), { label: () => `İniş takımı kolu: ${down() ? 'DOWN' : 'UP'}`, guide: 'Gear lever', click: () => {
      if (fm.onGround && down()) return; // squat switch lock
      const v = !down(); c.gear = v ? 1 : 0; set('gear.handle', v ? 'DOWN' : 'UP'); cp._click();
    } }, { pad: 0.03 });
  }
  // pedestal levers: FG geometry is static -> pivots of our own (body frame) around the quadrant axis
  const lever = (objs, axisPt, label, guide, get, setV, range, opts = {}) => {
    const b = box('pedestal', objs);
    if (!b) return;
    const piv = cp._fgPivot(objs, axisPt);
    const ctl = { label, guide, cursor: 'ns-resize', drag: (dy) => setV(get() - dy * 0.006), wheel: (d) => setV(get() + d * (opts.step || 0.05)), click: opts.click };
    b.min.y = b.max.y - (b.max.y - b.min.y) * 0.4; // the knob / handle end only (the arms of the quadrant overlap)
    cp._hitBox(b, ctl, { pad: 0.004 });
    if (piv) cp.anims.push(() => { piv.rotation.x = range(get()); });
  };
  const QUAD = [0.62, 0.79]; // pit (y, z) of the thrust lever / flap / speedbrake pivot (quadrant centre)
  const thr = () => S().engine?.throttle ?? c.throttle ?? 0;
  const setThr = (v) => { cp.at.on = false; set('engine.throttle', clamp(v, 0, 1)); };
  lever('quadone', QUAD, () => `Gaz kolu 1: %${Math.round(thr() * 100)}`, 'Thrust levers', thr, setThr, (v) => -v * 0.7);
  lever('quadtwo', QUAD, () => `Gaz kolu 2: %${Math.round(thr() * 100)}`, 'Thrust levers', thr, setThr, (v) => -v * 0.7);
  const sbGet = () => (cp.sbArmed && (c.speedbrake || 0) < 0.01 ? 0.08 : c.speedbrake || 0);
  lever('sbarm', QUAD, () => `Speedbrake: ${cp.sbArmed && !c.speedbrake ? 'ARMED' : c.speedbrake >= 0.99 ? 'UP' : c.speedbrake > 0.01 ? 'FLIGHT DETENT' : 'DOWN'}`, 'Speedbrake', sbGet,
    (v) => { cp.sbArmed = false; c.speedbrake = v < 0.04 ? 0 : v < 0.75 ? 0.5 : 1; },
    (v) => v * 0.6,
    { click: () => { if (!c.speedbrake && !cp.sbArmed) cp.sbArmed = true; else if (cp.sbArmed) { cp.sbArmed = false; c.speedbrake = 0.5; } else if (c.speedbrake < 0.99) c.speedbrake = 1; else c.speedbrake = 0; cp._click(); } });
  const notches = fm.spec.flapNotches;
  const flapIdx = () => notches.reduce((b, n, i) => (Math.abs(n - c.flaps) < Math.abs(notches[b] - c.flaps) ? i : b), 0);
  const flapName = () => fm.spec.flapNames?.[flapIdx()] ?? '';
  lever('flaparm', QUAD, () => `Flap kolu: ${flapName()} (tıkla: üst yarı yukarı / alt yarı aşağı)`, 'Flaps',
    () => flapIdx() / (notches.length - 1), (v) => { c.flaps = notches[clamp(Math.round(v * (notches.length - 1)), 0, notches.length - 1)]; },
    (v) => v * 0.75,
    { step: 1 / (notches.length - 1), click: (p) => { const i = clamp(flapIdx() + (p.y > 0 ? -1 : 1), 0, notches.length - 1); c.flaps = notches[i]; cp._click(); } });
  hitOn(box('pedestal', /^parkbrake_[01]$/), { label: () => `Park freni: ${c.parkingBrake ? 'SET' : 'OFF'}`, guide: 'Parking brake', get: () => !!c.parkingBrake, click: () => { c.parkingBrake = !c.parkingBrake; cp._click(); } }, { pad: 0.01 });
  for (let i = 0; i < 2; i++) {
    const objs = new RegExp(`^cutoffNo${i + 1}_[01]$`), key = `engine${i + 1}.fuel`;
    const get = () => !!S()[`engine${i + 1}`]?.fuel;
    const b = box('pedestal', objs);
    if (!b) continue;
    const piv = cp._fgPivot(objs, [0.56, 0.905]);
    cp._hitBox(b, { label: () => `Start kolu ${i + 1}: ${get() ? 'IDLE' : 'CUTOFF'}`, guide: `Fuel cutoff ${i + 1}`, click: () => { set(key, !get()); cp._click(); } }, { pad: 0.012 });
    if (piv) cp.anims.push(() => { piv.rotation.x = get() ? 0 : 0.5; });
  }
  hitOn(box('pedestal', /^trimwheel(lh|rh)$/), { label: () => `Stabilizer trim: ${((c.trim || 0) * 100).toFixed(0)}`, guide: 'Elevator trim', cursor: 'ns-resize', wheel: (d) => { c.trim = clamp((c.trim || 0) + d * 0.02, -1, 1); }, drag: (dy) => { c.trim = clamp((c.trim || 0) - dy * 0.002, -1, 1); } });
  // like MSFS (and the old deck): click the yoke hub to hide / show both yokes (FG select sim/yokes-visible)
  for (const side of ['yokecapt', 'yokefo']) hitOn(box(side, 'checklist'), { label: () => (cp.yokesHidden ? 'Yoke: göster' : 'Yoke: gizle'), click: () => { cp.yokesHidden = !cp.yokesHidden; cp._click(); } }, { pad: 0.02 });
  P.addRW('controls/lighting/panel',() => (S().lights?.panel ?? 0.6));
  btn('pedestal', 'AFDSbrt', 'Panel ışık parlaklığı', () => set('lights.panel', ((S().lights?.panel ?? 0.6) + 0.25) % 1.25));

  // ---------------------------------------------------------------------------------------------- overhead lights / engine start (hand-made in the old deck)
  const L = () => S().lights || {};
  const light = (k) => [() => !!L()[k], (v) => set('lights.' + k, v)];
  const lsw = (obj, prop, label, k, guide) => { P.addRW(prop, () => +!!L()[k]); toggle(OVH, obj, label, ...light(k), { guide }); };
  lsw(/^thumbler landing lights\.00[45]$/, 'controls/lighting/landing-lights', 'LANDING lights', 'landing', 'Landing lights');
  P.addRW('controls/lighting/RB-light', () => +!!L().taxi);
  toggle(OVH, /^thumbler long\.06[56]$/, 'RUNWAY TURNOFF', ...light('taxi'));
  lsw('thumbler long.067', 'controls/lighting/Taxi-light', 'TAXI light', 'taxi', 'Taxi light');
  P.addRW('controls/lighting/logo-lights', () => +!!cp.logo);
  toggle(OVH, 'thumbler long.060', 'LOGO light', () => !!cp.logo, (v) => { cp.logo = v; });
  P.addRW('controls/lighting/strobe', () => (cp.posLights === 2 ? 1 : cp.posLights === 1 ? 0.5 : 0));
  hitOn(box(OVH, 'thumbler long.061'), { label: () => `POSITION: ${['OFF', 'STEADY', 'STROBE & STEADY'][cp.posLights]}`, guide: ['Nav lights', 'Strobe'],
    click: () => { cp.posLights = (cp.posLights + 1) % 3; set('lights.nav', cp.posLights > 0); set('lights.strobe', cp.posLights === 2); cp._click(); } });
  lsw('thumbler long.062', 'controls/lighting/beacon', 'ANTI COLLISION (beacon)', 'beacon', 'Beacon');
  P.addRW('controls/lighting/wing', () => +!!cp.wingLt);
  toggle(OVH, 'thumbler long.063', 'WING lights', () => !!cp.wingLt, (v) => { cp.wingLt = v; });
  P.addRW('controls/lighting/wheel', () => +!!cp.wwLt);
  toggle(OVH, 'thumbler long.064', 'WHEEL WELL lights', () => !!cp.wwLt, (v) => { cp.wwLt = v; });
  for (let i = 0; i < 2; i++) {
    const objs = i ? /^thumbler big\.0(13|25)$/ : /^thumbler big\.0(14|24)$/;
    // FG starter knob: GRD = -1 (factor -40 deg), back to OFF / AUTO when the engine runs
    P.addRW(`controls/engines/engine[${i}]/starter`, () => ((cp._startT?.[i] || 0) > performance.now() ? 1 : 0));
    hitOn(box(OVH, objs), { label: `ENGINE START ${i + 1} (tıkla: GRD)`, guide: `Engine ${i + 1} start`, click: () => {
      press(`engine${i + 1}.start`); set(`engine${i + 1}.ign`, true); (cp._startT ??= [0, 0])[i] = performance.now() + 6000; cp._click();
    } });
  }
  P.addRW('sim/input/selected/SelectedEngine738', () => (S().engine1?.ign ? 0 : -1));
  toggle(OVH, 'thumbler long.069', 'IGNITION', () => !!S().engine1?.ign, (v) => { set('engine1.ign', v); set('engine2.ign', v); });

  // ---------------------------------------------------------------------------------------------- NAMES bindings
  const byName = new Map(cp.NAMES.filter((n) => n.name).map((n) => [n.name, n]));
  const local = (key, init = false) => ({ init, get: (q) => ((q.ovh ??= {})[key] ?? init), set: (q, v) => { (q.ovh ??= {})[key] = v; } });
  // the old deck's hand-made overhead bindings (b737Cockpit._build) for the switches b737Names.js does not list
  const sysT = (path, guide, on = 'ON', off = 'OFF') => ({ type: 'toggle', guide, on, off, get: () => !!path.split('.').reduce((o, k) => o?.[k], S()), set: (q, v) => set(path, v) });
  const pumps = { type: 'toggle', get: () => cp.pumps !== false, set: (q, v) => { cp.pumps = v; } };
  const EXTRA = {
    'GEN 1': sysT('electrical.gen1', 'Gen 1'), 'GEN 2': sysT('electrical.gen2', 'Gen 2'),
    CROSSFEED: sysT('fuel.crossfeed', 'Crossfeed', 'OPEN', 'CLOSED'),
    'FUEL PUMP 1 AFT': pumps, 'FUEL PUMP 1 FWD': pumps, 'FUEL PUMP 2 FWD': pumps, 'FUEL PUMP 2 AFT': pumps,
  };
  P.addRW('controls/OH/batt-cover', () => +!!S().electrical?.battery);
  used.add(...cp.fgNodes.filter((n) => n.userData.obj === 'thumbler cover small.002'));
  for (const [name, inst, where, prop] of NAME_MAP) {
    const n = (EXTRA[name] && { name, ...EXTRA[name] }) || byName.get(name) || { name, ...local('fg:' + name, /HEAT|PUMP|GEN [12]$/.test(name)), on: 'ON', off: 'OFF', type: /TEST|CALL|CUTOFF|INTV|ışığı$|EICAS|reset|telsiz|paneli/.test(name) ? 'button' : undefined };
    const b = Array.isArray(where) ? new THREE.Box3().setFromCenterAndSize(pit2b(where), new THREE.Vector3(0.022, 0.026, 0.026)) : box(inst, where);
    if (!b) { (cp.unmapped ??= []).push(name); continue; }
    const ctl = namesCtl(cp, n);
    if (!ctl) continue;
    if (GUIDE_ALIAS[name]) ctl.guide = [ctl.guide, ...GUIDE_ALIAS[name]].filter(Boolean);
    cp._hitBox(b, ctl);
    if (prop) P.addRW(prop, () => { const v = ctl.value(); return typeof v === 'boolean' ? +v : v; });
  }
  // ---------------------------------------------------------------------------------------------- remaining FG picks
  // CDU keys / screens / seats / door / annunciators: FG action names, local effect
  const rest = new Map();
  for (const n of cp.fgNodes) {
    if (used.has(n)) continue;
    const fg = n.userData.fg || [];
    const pk = fg.find((a) => a.t === 'pick' || a.t === 'knob');
    if (!pk) continue;
    const key = `${n.userData.inst}|${n.userData.obj.replace(/\.\d+$/, '')}`;
    (rest.get(key) || rest.set(key, []).get(key)).push(n);
  }
  for (const [key, nodes] of rest) {
    const [inst, obj] = key.split('|');
    const b = new THREE.Box3();
    for (const n of nodes) { const bb = cp.fgBoxes.get(n); if (bb) b.union(bb); used.add(n); }
    if (b.isEmpty() || b.getSize(new THREE.Vector3()).length() > 0.5) continue;
    const label = fgLabel(inst, obj, nodes[0].userData.fg);
    if (!label) continue;
    const props = [...new Set(nodes.flatMap((n) => (n.userData.fg || []).filter((a) => a.t === 'rotate' && a.p).map((a) => a.p)))];
    const st = { v: 0 };
    for (const p of props) P.addRW(p, () => st.v);
    cp._hitBox(b, { label: () => (props.length ? `${label}: ${st.v ? 'ON' : 'OFF'}` : label), click: () => { st.v = st.v ? 0 : 1; if (/^CDU/.test(inst)) cp.cduKey?.(inst, obj); cp._click(); } });
  }
  cp.fgUsed = used;
}

// a b737Names.js entry -> control (same semantics as b737Auto.js: toggle / knob with positions / endless rotary / button)
function namesCtl(cp, n) {
  if (n.type === 'skip') return null;
  const name = n.name;
  if (n.step) {
    return { label: () => `${name}: ${n.text(cp)}`, guide: n.guide, cursor: 'ew-resize', value: () => 0,
      wheel: (d, e) => n.step(cp, d * (e?.shiftKey ? 10 : 1)), click: (p) => { n.step(cp, p.x > 0 ? 1 : -1); cp._click(); }, drag: (dy) => { if (dy) n.step(cp, dy < 0 ? 1 : -1); } };
  }
  if (n.positions) {
    const get = () => (n.get ? n.get(cp) : 0), setV = (v) => n.set?.(cp, clamp(v, 0, n.positions.length - 1));
    if (n.init != null && n.get(cp) === undefined) setV(n.init);
    return { label: () => `${name}: ${n.positions[get()] ?? ''}`, guide: n.guide, cursor: 'ew-resize', value: get,
      click: (p) => { setV(get() + (p.x > 0 ? 1 : -1)); cp._click(); }, wheel: (d) => setV(get() + d) };
  }
  if (n.type === 'button' && !n.get) {
    return { label: name, guide: n.guide, value: () => 0, click: () => { n.press?.(cp); cp._click(); } };
  }
  const get = () => !!(n.get ? n.get(cp) : false);
  return { label: () => `${name}: ${get() ? n.on || 'ON' : n.off || 'OFF'}`, guide: n.guide, value: get, get,
    click: () => { if (n.press) n.press(cp); else n.set?.(cp, !get()); cp._click(); } };
}

// readable label for a left-over FG pick
function fgLabel(inst, obj) {
  if (/^CDU[12]$/.test(inst)) {
    const side = inst === 'CDU1' ? 'kaptan' : 'yardımcı';
    const k = obj.replace(/^Btn\./, '').replace(/^Btn/, '');
    if (/^Off$/.test(obj)) return null;
    return `CDU (${side}): ${k.toUpperCase()}`;
  }
  if (/^(PFD|ND|EICAS)/.test(inst)) return null; // the DU faces: the live displays sit there
  if (/^seat/.test(inst)) return `Koltuk (${inst === 'seatcapt' ? 'kaptan' : 'yardımcı'}): ${obj === 'Rotate' ? 'sırtlık' : 'kol dayama'}`;
  if (inst === 'cockpit' && /door/i.test(obj)) return 'Kokpit kapısı';
  if (inst === 'cockpit' && /Tiller/.test(obj)) return 'Tiller (burun tekeri yönlendirme)';
  if (/^yoke/.test(inst)) return /plane/.test(obj) ? 'Yoke: stabilizer trim düğmesi' : /apdisengage/.test(obj) ? 'Yoke: A/P disconnect' : null;
  if (inst === 'STANDBY-AH') return /Baro/.test(obj) ? 'ISFD: baro' : 'ISFD: parlaklık';
  if (inst === 'flightdesk' || inst === 'overhead' || inst === 'pedestal' || /efis/.test(inst)) return `${obj.replace(/[._]/g, ' ')}`;
  return null;
}

// live display layout on the FG DU faces: [name, centre (body), size, tilt, canvas px]
export function fgScreens(cp) {
  const out = [];
  const face = (inst, obj, name, px, inset = 0.003) => {
    const n = cp.fgNodes.find((k) => k.userData.inst === inst && k.userData.obj === obj);
    const b = n && cp.fgBoxes.get(n);
    if (!b) return;
    // plane normal from the mesh (area weighted), group frame
    const nrm = new THREE.Vector3();
    n.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry, pos = g.attributes.position, idx = g.index;
      const m = cp.fgMats.get(o);
      const a = new THREE.Vector3(), bb = new THREE.Vector3(), cc = new THREE.Vector3();
      const cnt = idx ? idx.count : pos.count;
      for (let i = 0; i < cnt; i += 3) {
        const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(m); bb.fromBufferAttribute(pos, i1).applyMatrix4(m); cc.fromBufferAttribute(pos, i2).applyMatrix4(m);
        nrm.add(bb.sub(a).cross(cc.sub(a)));
      }
    });
    if (nrm.z < 0) nrm.negate();
    nrm.normalize();
    const s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const tilt = -Math.atan2(nrm.y, nrm.z);
    // in front of the face plane (the box centre lies on it for a flat face) and of the FG bezel lip
    c.addScaledVector(nrm, 0.003);
    const w = s.x - inset * 2, h = Math.hypot(s.y, s.z) - inset * 2;
    c.addScaledVector(nrm, 0.0025);
    out.push([name, c.toArray(), [w, h], tilt, px]);
  };
  face('PFD1', 'pfdScreen', 'pfdL', 512);
  face('ND1', 'ndScreenL', 'ndL', 512);
  face('EICAS', 'upperEICASScreen', 'eicas', 512);
  face('ND2', 'ndScreenR', 'ndR', 512);
  face('PFD2', 'pfdScreen', 'pfdR', 512);
  face('EICAS2', 'lowerEICASScreen', 'lower', 512);
  face('STANDBY-AH', 'AI', 'isfd', 256, 0.001);
  face('STANDBY-VOR', 'Face', 'rmi', 256, 0.001);
  face('CDU1', 'Off', 'cduL', 384, 0.012);
  face('CDU2', 'Off', 'cduR', 384, 0.012);
  return { screens: out, mcp: false };
}
export { DEG };
