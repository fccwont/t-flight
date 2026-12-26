// Controls of the FlyByWire A380X flight deck (a380xCockpit.js) on the A380 systems of a380Deck.js.
// The systems, labels, values and checklist guide ids are the ones of A380Deck: every pushbutton / knob of the new deck
// is tied to the deck object and the property its FlightGear twin had (MAP). Own additions: guards that must be opened
// first, standby fuel pumps, ADIRS mode knobs, probe / window heat, display brightness and lighting knobs, master
// warning / caution lights, chronometer, T.O CONFIG, pitch / rudder trim. Everything without a function in our systems
// says so in its label ("simüle edilmiyor").
import { A380Deck, TLA } from './a380Deck.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ON = (b) => (b ? 'ON' : 'OFF');
const n4 = [1, 2, 3, 4];
const EL = 'controls/electric/contact/', FU = 'controls/fuel/', LT = 'controls/lighting/', PR = 'controls/pressurization/', AI = 'controls/anti-ice/', HY = 'controls/hydraulics/';
// [part, deck object (name / value / guide), property to toggle, lamp: off = OFF legend while off, on = ON legend, ...]
const MAP = [
  ['PUSH_OVHD_ELEC_BAT1', 'btn.elec.bat.1', EL + 'batt_1', 'off'], ['PUSH_OVHD_ELEC_BAT2', 'btn.elec.bat.2', EL + 'batt_2', 'off'],
  ['PUSH_OVHD_ELEC_BATESS', 'btn.elec.bat.ess', EL + 'ess_bat', 'off'], ['PUSH_OVHD_ELEC_BATAPU', 'btn.elec.bat.apu', EL + 'apu_bat', 'off'],
  ...n4.map((i) => [`PUSH_OVHD_ELEC_EXTPWR${i > 1 ? i : ''}`, `btn.elec.ext.${i}`, `${EL}external_${i}`, 'on']),
  ...n4.map((i) => [`PUSH_OVHD_ELEC_GEN${i}`, `btn.elec.gen.${i}`, `${EL}engine_${i}`, 'off']),
  ['PUSH_OVHD_ELEC_APUGEN', 'btn.elec.gen.apu.a', EL + 'apu_gen-a', 'off'], ['PUSH_OVHD_ELEC_APUGEN2', 'btn.elec.gen.apu.b', EL + 'apu_gen-b', 'off'],
  ['PUSH_OVHD_ELEC_BUSTIE', 'btn.elec.bustie', EL + 'bus_tie', 'off'], ['PUSH_OVHD_ELEC_ACESSFEED', 'btn.elec.acessfeed', EL + 'ac_ess_feed', 'off'],
  ['PUSH_OVHD_ELEC_GALYCAB', 'btn.elec.galley', EL + 'galley', 'off'], ['PUSH_OVHD_ELEC_PAX', 'btn.elec.paxsystem', EL + 'pax_sys', 'off'],
  ['PUSH_OVHD_ELEC_ELMU', 'btn.elec.elmu', EL + 'elmu', 'off'], ['PUSH_OVHD_ELEC_COMMERCIAL', 'Cube.774', EL + 'commercial', 'off'], ['PUSH_OVHD_ELEC_COMMERCIAL2', 'Cube.774', EL + 'commercial', 'off'],
  ['PUSH_OVHD_APU_MASTERSW', 'btn.apu.master', 'controls/APU/master-switch', 'on'], ['PUSH_OVHD_APU_START', 'btn.apu.start', 'controls/APU/start', ''],
  ['PUSH_OVHD_ANTIICE_WING', 'btn.antiice.wing', AI + 'wing-heat', 'on'], ...n4.map((i) => [`PUSH_OVHD_ANTIICE_ENG${i}`, `btn.antiice.eng.${i}`, `${AI}engine[${i - 1}]/inlet-heat`, 'on']),
  ...n4.map((i) => [`PUSH_OVHD_AIRCOND_ENG${i}BLEED`, `btn.engbleed.${i}`, `${PR}engine[${i - 1}]/bleed-on`, 'off']), ['PUSH_OVHD_AIRCOND_APUBLEED', 'btn.apubleed', PR + 'apu/bleed-on', 'on'],
  ['PUSH_OVHD_AIRCOND_PACK1', 'btn.pack.1', PR + 'pack[0]/pack-on', 'off'], ['PUSH_OVHD_AIRCOND_PACK2', 'btn.pack.2', PR + 'pack[1]/pack-on', 'off'],
  ['PUSH_OVHD_AIRCOND_HOTAIR', 'btn.hotair.1', PR + 'pack[0]/hotair-on', 'off'], ['PUSH_OVHD_AIRCOND_HOTAIR2', 'btn.hotair.2', PR + 'pack[1]/hotair-on', 'off'],
  ...n4.map((i) => [`PUSH_OVHD_ENGMANSTART_${i}`, `eng.manstart.${i}`, `controls/engines/engine[${i - 1}]/starter`, 'on']),
  ...n4.map((i) => [`PUSH_OVHD_FUEL_FEEDTK${i}_MAIN`, `btn.fuel.feedtk.${i}.main`, `consumables/fuel/tank[${i - 1}]/selected`, 'off']),
  ...n4.map((i) => [`PUSH_OVHD_FUEL_XFEED${i > 1 ? i : ''}`, `btn.fuel.crossfeed.${i}`, `${FU}crossfeed/pump-${i}`, 'on']),
  ['PUSH_OVHD_FUEL_LOUTR_PMP', 'btn.fuel.outer.l.pump', FU + 'l-outer-tk/pump', 'off'], ['PUSH_OVHD_FUEL_ROUTR_PMP', 'btn.fuel.outer.r.pump', FU + 'r-outer-tk/pump', 'off'],
  ...['L', 'R'].flatMap((s) => ['MID', 'INR'].flatMap((t) => ['FWD', 'AFT'].map((p) => [`PUSH_OVHD_FUEL_${s}${t}TK_${p}`, `btn.fuel.${t.toLowerCase()}.${s.toLowerCase()}.${p.toLowerCase()}.pump`, `${FU}${s.toLowerCase()}-${t.toLowerCase()}-tk/pump-${p.toLowerCase()}`, 'off']))),
  ['PUSH_OVHD_FUEL_TRIMTK_L', 'btn.fuel.trim.l', FU + 'trim-tk/pump-l', 'off'], ['PUSH_OVHD_FUEL_TRIMTK_R', 'btn.fuel.trim.r', FU + 'trim-tk/pump-r', 'off'],
  ['PUSH_OVHD_FUEL_INRTK_XFR', 'btn.fuel.inr.xfr', FU + 'xfr/inr-tks', 'on'], ['PUSH_OVHD_FUEL_MIDTK_XFR', 'btn.fuel.mid.xfr', FU + 'xfr/mid-tks', 'on'], ['PUSH_OVHD_FUEL_OUTRTK_XFR', 'btn.fuel.outer.xfr', FU + 'xfr/outer-tks', 'on'],
  ['PUSH_OVHD_JETTISON_ARM', 'btn.fueljettison.arm', FU + 'jettison/arm', 'on'], ['PUSH_OVHD_JETTISON_ACTIVE', 'btn.fueljettison.active', FU + 'jettison/active', 'on'],
  ...n4.flatMap((i) => [[`PUSH_OVHD_HYD_ENG${i}PUMP`, `btn.hyd.eng.${i}.a`, `${HY}engine[${i - 1}]/pump-a`, 'off'], [`PUSH_OVHD_HYD_ENG${i}PUMPB`, `btn.hyd.eng.${i}.b`, `${HY}engine[${i - 1}]/pump-b`, 'off']]),
  // exterior lights / signs: [.., .., .., '', key while OFF, key while ON] of the switch animation (ON = the upper,
  // aft end; the source animations run either way)
  ['SWITCH_OVHD_EXTLT_STROBE', 'sw.strobe', LT + 'strobe', '', 0, 1], ['SWITCH_OVHD_EXTLT_BEACON', 'sw.beacon', LT + 'beacon', '', 0, 1], ['SWITCH_OVHD_EXTLT_NAVLOGO', 'sw.nav', LT + 'nav', '', 0, 1],
  ['SWITCH_OVHD_EXTLT_WING', 'sw.wing', LT + 'wing-lights', '', 0, 1], ['SWITCH_OVHD_EXTLT_LANDL', 'sw.land', LT + 'landing-lights[0]', '', 1, 0], ['SWITCH_OVHD_EXTLT_LOGO', 'sw.logo', LT + 'logo', '', 0, 1],
  ['SWITCH_OVHD_EXTLT_RWY', 'sw.rwy', LT + 'rwy', '', 0, 1], ['SWITCH_OVHD_EXTLT_NOSE', 'sw.nose', LT + 'nose', '', 1, 0.5],
  ['SWITCH_OVHD_INTLT_SEATBELT', 'sw.seatbelt', 'controls/signs/seatbelt', '', 0, 1], ['SWITCH_OVHD_INTLT_NOSMOKING', 'sw.nosmoking', 'controls/signs/no-smoking', '', 0, 1],
  ['SWITCH_OVHD_INTLT_STORM', 'sw.storm', LT + 'internal/storm', '', 1, 0], ['SWITCH_OVHD_INTLT_ANNLT', 'sw.annlt', LT + 'internal/annlt', '', 0.5, 0], ['SWITCH_OVHD_INTLT_STBYCOMPAS', 'sw.stbycompass', LT + 'internal/stbycompass', '', 0, 1],
  ...n4.map((i) => [`SWITCH_ENGINES_ENG${i}`, `sw.eng.${i}.master`, `controls/engines/engine[${i - 1}]/cutoff`, '']),
  ['ENG_START', 'knob.engstart'], ['KNOB_SWITCHING_BRK', 'knob.autobrk'], ['PUSH_RTO_ARM', 'btn.autobrk', 'hydraulics/brakes/autobrake-rto', 'on'], ['Plane.131', 'lever.gear'],
  ['PUSH_FCU_AP1', 'ap1'], ['PUSH_FCU_AP2', 'ap2'], ['PUSH_FCU_ATHR', 'a-thr'], ['PUSH_FCU_FD', 'fd'], ['PUSH_FCU_LOC', 'loc'], ['PUSH_FCU_APPR', 'gs'], ['PUSH_FCU_ALT', 'alt'], ['PUSH_FCU_SPDMACH', 'spd-mach'], ['PUSH_FCU_HDGTRK', 'vs-fpa'],
  ['KNOB_FCU_SPEED', 'spd-sel'], ['KNOB_FCU_HDG', 'hdg-sel'], ['KNOB_FCU_ALT', 'alt-sel'], ['KNOB_FCU_UPDN', 'vs-sel'], ['KNOB_FCU_SELECTOR_ALT', 'alt-sel-mode'],
  ...[['CS', 'l', ''], ['FO', 'r', '[1]']].flatMap(([s, k, ix]) => [
    [`KNOB_EFIS_${s}_RANGE`, `efis.${k}.rangeknob`], [`KNOB_EFIS_${s}_ROSE`, `efis.${k}.modeknob`], [`KNOB_EFIS_${s}_BARO1`, `efis.${k}.baro.knob`], [`KNOB_EFIS_${s}_BARO2`, 'efis.l.baro.mode', `instrumentation/efis${ix}/baro-mode`],
    ...['CSTR', 'WPT', 'VORD', 'NDB', 'ARPT', 'TAXI', 'WX', 'TERR', 'TRAF', 'LS'].map((b) => [`PUSH_EFIS_${s}_${b}`, `efis.${k}.${b.toLowerCase()}`, `instrumentation/efis${ix}/inputs/${b.toLowerCase()}`, 'bar']),
    [`PUSH_EFIS_${s}_VV`, `efis.${k}.w`, `instrumentation/efis${ix}/inputs/vv`, 'bar']]),
];
// ECAM control panel: [part, deck object, SD page (lamp), Nasal of the FlightGear key]
const SDP = [['ENG', 'sd.eng', 'eng', 'engine'], ['APU', 'sd.apu', 'apu', 'apu'], ['BLEED', 'sd.bleed', 'bleed', 'bleed'], ['COND', 'sd.cond', 'cond', 'cond'], ['PRESS', 'ed.press', 'press', 'cab_press'], ['DOOR', 'sd.door', 'door', 'door'],
  ['ELAC', 'sd.elac', 'elec', 'elec_ac'], ['ELDC', 'sd.eldc', 'elecdc', 'elec_dc'], ['FUEL', 'sd.fuel', 'fuel', 'fuel'], ['WHEEL', 'sd.wheel', 'wheel', 'wheel'], ['HYD', 'sd.hyd', 'hyd', 'hyd'], ['FCTL', 'sd.fctl', 'fctl', 'fctl']];
const ECP = [['ALL', 'sd', 'ecam.recall()'], ['CLR_LH', 'ecam.clear', 'ecam.clear()'], ['CLR_RH', 'ecam.clear', 'ecam.clear()'], ['RCLLAST', 'ecam.rcl_last', 'ecam.rcl_last()'], ['RCL', 'ecam.rcl_last', 'ecam.rcl_last()'],
  ['CL', 'cl', 'CHECKLIST'], ['CHECK_LH', 'check.l', 'CHECKLIST'], ['CHECK_RH', 'check.r', 'CHECKLIST']];
// guard over a pushbutton
const GUARD = { PUSH_OVHD_ELEC_ACESSFEED: 'LOCK_OVHD_ELEC_ACESSFEED', PUSH_OVHD_FUEL_INRTK_XFR: 'LOCK_OVHD_FUEL_INRTK_XFR', PUSH_OVHD_FUEL_MIDTK_XFR: 'LOCK_OVHD_FUEL_MIDTK_XFR', PUSH_OVHD_FUEL_OUTRTK_XFR: 'LOCK_OVHD_FUEL_OUTRTK_XFR',
  PUSH_OVHD_JETTISON_ARM: 'LOCK_OVHD_JETTISON_ARM', PUSH_OVHD_JETTISON_ACTIVE: 'LOCK_OVHD_JETTISON_ACTIVE', ...Object.fromEntries(n4.flatMap((i) => [[`PUSH_OVHD_ENGMANSTART_${i}`, `LOCK_OVHD_ENGMANSTART_${i}`], [`PUSH_OVHD_HYD_ENG${i}_AB`, `LOCK_OVHD_HYD_ENG${i}_AB`]])) };
// thrust lever detents -> key of the source lever animation (idle .. TOGA on the quadrant marks)
export const LEVER = [[TLA.REV, 0], [TLA.IDLE, 0], [TLA.CL, 0.6], [TLA.FLX, 0.8], [TLA.TOGA, 1]];
const RANGES = [10, 20, 40, 80, 160, 320, 640], ROSE = ['LS', 'VOR', 'NAV', 'ARC', 'PLAN'];
const DU = [['KNOB_EFIS_CS_PFD', 'pfdL', 'PFD parlaklığı (kaptan)'], ['KNOB_EFIS_CS_ND', 'ndL', 'ND parlaklığı (kaptan)'], ['KNOB_EFIS_CS_MFD', 'mfdL', 'MFD parlaklığı (kaptan)'], ['KNOB_EFIS_FO_PFD', 'pfdR', 'PFD parlaklığı (yardımcı)'],
  ['KNOB_EFIS_FO_ND', 'ndR', 'ND parlaklığı (yardımcı)'], ['KNOB_EFIS_FO_MFD', 'mfdR', 'MFD parlaklığı (yardımcı)'], ['KNOB_EFIS_EWD', 'ewd', 'EWD parlaklığı'], ['KNOB_EFIS_SD', 'sd', 'SD parlaklığı']];
const LAMPS = [['LIGHTING_Knob_Panel', 'integ', 'Panel yazı ışığı (INTEG LT)'], ['LIGHTING_Knob_Glareshield', 'main', 'Ana panel ışığı (MAIN PNL FLOOD)'], ['LIGHTING_Knob_Pedestal', 'ped', 'Pedestal ışığı (PED FLOOD)'], ['LIGHTING_Knob_Ambient', 'amb', 'Ortam ışığı (AMBIENT)']];
// readable names of the controls that have no function in our systems
const pretty = (n) => n.replace(/^(PUSH_KNOB|PUSH|KNOB|SWITCH|HANDLING_Switch|LEVER)_/, '').replace(/^OVHD_/, '').replace(/\.\d+$/, '').replace(/^GLARESHIELD_/, '').replace(/(^|_)(CS|CPT)(?=_)/, '$1CAPT').replace(/(^|_)FO(?=_)/, '$1F/O').replace(/_/g, ' ').trim();
const NONE = { SWITCH_RMP_1_INTRAD: 'RMP 1', SWITCH_RMP_2_INTRAD: 'RMP 2', SWITCH_RMP_3_INTRAD: 'RMP 3', KNOB_SWITCHING_1: 'ATT HDG seçici', KNOB_SWITCHING_2: 'AIR DATA seçici', KNOB_SWITCHING_3: 'FMS seçici', SWITCH_GRVTY: 'L/G GRVTY', SWITCH_AUTOBKR_ASKID: 'A-SKID',
  SWITCH_DOOR_LOCK: 'CKPT DOOR', HANDLING_Switch_Wiper_left: 'Silecek (kaptan)', HANDLING_Switch_Wiper_right: 'Silecek (yardımcı)' };

export class A380XDeck extends A380Deck {
  reset(mode = 'cold') {
    super.reset(mode);
    const on = mode !== 'cold';
    Object.assign(this.s, { stby: [on, on, on, on], probe: false, ir: [1, 1, 1], ack: { w: '', c: '' }, chrono: [{ t: 0, m: 0 }, { t: 0, m: 0 }] });
    this.guards = {};
  }

  // ------------------------------------------------------------------------------------------- hit zones
  bind() {
    const cp = this.cp, pit = cp.pit, P = cp.props, s = this.s, c = this.fm.controls, used = new Set();
    cp.fgNodes = [];
    const hit = (name, ctl, o) => { used.add(name); const h = cp.hitPart(name, ctl, o); if (!h) console.warn('A380X: no part', name); return h; };
    // press animation of a pushbutton
    const press = (name, fn) => (p, e = {}) => { cp.press(name); return fn?.(p, e); };
    const guarded = (name, ctl) => {
      const g = GUARD[name]; if (!g || !pit.byName.has(g)) return ctl;
      used.add(g);
      const lb = ctl.label, ck = ctl.click;
      return { ...ctl, label: () => (this.guards[g] ? `${typeof lb === 'function' ? lb() : lb} · Shift+tık: kapağı kapat` : `${typeof lb === 'function' ? lb() : lb} — kapaklı (tık: kapağı aç)`),
        click: (p, e = {}) => { if (!this.guards[g] || e.shiftKey) { this.guards[g] = !this.guards[g]; pit.pose(g, this.guards[g] ? 1 : 0); cp._click(); return; } ck(p, e); }, wheel: undefined };
    };
    this.lampMap = [];
    for (const [name, obj, prop, lamp, kOff, kOn] of MAP) {
      const acts = prop ? [{ b: [{ cmd: 'property-toggle', p: prop }] }] : [], node = { userData: { inst: 'a380x', obj, fg: [{ act: acts }] } };
      if (prop) P.markLive(prop);
      cp.fgNodes.push(node);
      const ctl = this._ctl({ inst: 'a380x', obj, nodes: [node], acts });
      if (!ctl) continue;
      if (/^PUSH_/.test(name)) { const ck = ctl.click; ctl.click = press(name, ck); }
      if (/^KNOB_FCU_(SPEED|HDG|ALT|UPDN)$/.test(name)) { const ck = ctl.click; ctl.click = press('PUSH_' + name, ck); }
      // (a knob inside a ring selector stays narrow, the ring keeps a rim to click)
      hit(name, guarded(name, ctl), /BARO2|SELECTOR_ALT/.test(name) ? { pad: 0.01 } : /BARO1|FCU_ALT/.test(name) ? { pad: 0 } : /^SWITCH_OVHD/.test(name) ? { pad: /LANDL/.test(name) ? -0.007 : 0.003, follow: true } : /^(SWITCH|KNOB|ENG_START)/.test(name) ? { pad: 0.003 } : { pad: 0.002 });
      if (lamp) this.lampMap.push([name, prop, lamp]);
      if (kOff != null) cp.anims.push(() => pit.pose(name, +P.get(prop) > 0 ? kOn : kOff));
    }
    const nasal = (name, obj, script, label) => { const acts = [{ b: [{ cmd: 'nasal', script }] }], node = { userData: { inst: 'a380x', obj, fg: [{ act: acts }] } }; const ctl = this._ctl({ inst: 'a380x', obj, nodes: [node], acts }); if (ctl) { ctl.click = press(name, ctl.click); ctl.wheel = undefined; if (label) ctl.label = label; hit(name, ctl); } };
    for (const [k, obj, page, sc] of SDP) nasal(`PUSH_ECAM_${k}`, obj, `ecam.sd.load("${sc}")`, () => `ECP: ${({ ELAC: 'EL/AC', ELDC: 'EL/DC', FCTL: 'F/CTL' })[k] || k}${cp.sdPage === page ? ' (açık)' : ''}`);
    for (const [k, obj, sc] of ECP) nasal(`PUSH_ECAM_${k}`, obj, sc);
    const own = (name, ctl, o) => hit(name, /^PUSH_/.test(name) ? { ...ctl, click: press(name, ctl.click) } : ctl, o);
    own('PUSH_ECAM_TOCONF', { label: 'ECP: T.O CONFIG (kalkış ayarı denetimi)', click: () => {
      const bad = [], fn = this.fm.spec.flapNotches, f = c.flaps || 0;
      if (f < fn[1] - 0.005 || f > fn[3] + 0.01) bad.push('FLAPS'); if (c.parkingBrake) bad.push('PARK BRK'); if ((c.speedbrake || 0) > 0.05) bad.push('SPD BRK'); if (this.eng.some((e) => !e.run)) bad.push('ENG');
      this.msg = bad.length ? `T.O CONFIG: ${bad.join(', ')}` : 'T.O CONFIG NORMAL'; cp._click(); } });
    // ---- levers
    const lever = { label: () => `Thrust levers: ${this.thrLimit()}${this.thrLimit() === 'MAN' ? ` %${Math.round(s.tla * 100)}` : ''} (A/THR ${this.athrActive() ? 'ACTIVE' : cp.at.arm ? 'ARMED' : 'OFF'}) — tık: sonraki kademe · Shift+tık: geri · tekerlek / sürükle`,
      guide: ['Thrust levers', 'TOGA', 'Thrust CL'], cursor: 'ns-resize', click: (p, e = {}) => { this.stepTla(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => this.setTla(s.tla + d * 0.04), drag: (dy) => this.setTla(s.tla - dy * 0.004) };
    for (const i of [2, 1, 3, 4]) hit(`LEVER_THROTTLE_${i}`, lever, { follow: true });
    for (const i of [2, 3]) hit(`LEVER_THROTTLE_${i}_REVERSE`, { label: () => `Reverse kolu ${i}: ${s.tla < -0.01 ? 'AÇIK' : 'KAPALI'} (yalnız yerde)`, cursor: 'ns-resize', click: () => { this.setTla(s.tla < -0.01 ? TLA.IDLE : TLA.REV); cp._click(); } }, { follow: true });
    for (const i of [1, 2]) own(`ATHR_DISCONNECT_ENG${i}`, { label: () => `A/THR ayırma düğmesi: ${this.athrActive() ? 'ACTIVE' : cp.at.arm ? 'ARMED' : 'OFF'}`, click: () => { cp.at.arm = false; cp.at.on = false; s.fcu.athr = false; cp._click(); } }, { follow: true, pad: 0.008 });
    hit('LEVER_FLAPS', { label: () => `Flap kolu: ${this.fm.spec.flapNames[cp.flapIdx()]} — tık: aşağı · Shift+tık: yukarı`, guide: 'Flaps', cursor: 'ns-resize', click: (p, e = {}) => { this.flaps(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => this.flaps(d > 0 ? -1 : 1) }, { follow: true });
    hit('LEVER_SPEEDBRAKE', { label: () => `Speedbrake kolu: ${cp.sbArmed && !(c.speedbrake > 0.01) ? 'ARMED' : (c.speedbrake || 0) > 0.01 ? `%${Math.round(c.speedbrake * 100)}` : 'RET'} — tık: ARM / ½ / FULL · Shift+tık: geri`, guide: 'Speedbrake', cursor: 'ns-resize',
      click: (p, e = {}) => { this.speedbrake(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => this.speedbrake(d > 0 ? -1 : 1) }, { follow: true });
    hit('LEVER_PARKINGBRAKE', { label: () => `Park freni: ${c.parkingBrake ? 'ON' : 'OFF'}`, guide: 'Parking brake', click: () => { c.parkingBrake = !c.parkingBrake; cp._click(); } }, { pad: 0.008 });
    used.add('LEVER_PARKINGBRAKE_WHITE_MIKE');
    const tr = (d) => { c.trim = clamp((c.trim || 0) + d * 0.02, -1, 1); };
    hit('SWITCH_TRIM_PITCH', { label: () => `Pitch trim: ${((c.trim || 0) * 100).toFixed(0)}% (tekerlek · tık: burun yukarı · Shift: aşağı)`, cursor: 'ns-resize', click: (p, e = {}) => { tr(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => tr(d) }, { pad: 0.006 });
    const rt = (d) => { c.rudderTrim = clamp((c.rudderTrim || 0) + d * 0.05, -1, 1); };
    hit('KNOB_RUDDERTRIM', { label: () => `Rudder trim: ${((c.rudderTrim || 0) * 100).toFixed(0)}% (tekerlek · tık: sağ · Shift: sol)`, cursor: 'ew-resize', click: (p, e = {}) => { rt(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => rt(d) });
    // ---- transponder / TCAS on the SURV panel
    const XM = ['OFF', 'SBY', 'ON', 'ALT'], sys = this.sys, xm = (d) => this._set('xpdr.mode', XM[clamp(XM.indexOf(sys.state.xpdr?.mode ?? 'SBY') + d, 0, 3)]);
    const xp = { label: () => `XPDR / TCAS: ${({ OFF: 'OFF', SBY: 'STBY', ON: 'XPDR', ALT: 'TA/RA' })[sys.state.xpdr?.mode] ?? '?'} · ${sys.state.xpdr?.code ?? ''} (tık: sonraki · Shift: geri)`, guide: 'Transponder mode', cursor: 'ew-resize', click: (p, e = {}) => { xm(e.shiftKey ? -1 : 1); cp._click(); }, wheel: (d) => xm(d > 0 ? 1 : -1) };
    own('PUSH_SURV_XPDR_TCAS_SYS1', xp);
    // ---- standby fuel pumps, probe heat, ADIRS, engine pump disconnect
    for (const i of n4) own(`PUSH_OVHD_FUEL_FEEDTK${i}_STBY`, { label: () => `FEED TK ${i} STBY PUMP: ${ON(s.stby[i - 1])}`, click: () => { s.stby[i - 1] = !s.stby[i - 1]; cp._click(); } });
    own('PUSH_OVHD_PROBESWINDOW', { label: () => `PROBE / WINDOW HEAT: ${s.probe ? 'ON' : 'AUTO'}`, click: () => { s.probe = !s.probe; cp._click(); } });
    for (const i of [0, 1, 2]) {
      const set = (d) => { s.ir[i] = clamp(s.ir[i] + d, 0, 2); };
      hit(`KNOB_OVHD_ADIRS_${i + 1}`, { label: () => `ADIRS IR ${i + 1}: ${['OFF', 'NAV', 'ATT'][s.ir[i]]}${s.ir[i] ? (s.irs[i] === 2 ? ' · hizalı' : ' · hizalanıyor') : ''}`, cursor: 'ew-resize', click: (p, e = {}) => { if (e.shiftKey) set(-1); else s.ir[i] = (s.ir[i] + 1) % 3; cp._click(); }, wheel: (d) => set(d > 0 ? 1 : -1) }, { pad: 0.006 });
      cp.anims.push(() => pit.pose(`KNOB_OVHD_ADIRS_${i + 1}`, s.ir[i] / 2));
    }
    for (const i of n4) own(`PUSH_OVHD_HYD_ENG${i}_AB`, guarded(`PUSH_OVHD_HYD_ENG${i}_AB`, { label: () => `ENG ${i} PUMP DISC: ${s.hydDisc[i - 1] ? 'DISC' : 'NORM'}`, click: () => { s.hydDisc[i - 1] = !s.hydDisc[i - 1]; cp._click(); } }));
    // ---- glareshield: master warning / caution, chronometer
    for (const [k, i] of [['CS', 0], ['FO', 1]]) {
      own(`PUSH_GLARESHIELD_${k}_MASTERWARN`, { label: () => `MASTER WARN${this.warn ? ': ' + this.warn : ''} (tık: onayla)`, click: () => { s.ack.w = this.warn; cp._click(); } });
      own(`PUSH_GLARESHIELD_${k}_MASTERCAUT`, { label: () => `MASTER CAUT${this.caut ? ': ' + this.caut : ''} (tık: onayla)`, click: () => { s.ack.c = this.caut; cp._click(); } });
      own(`PUSH_GLARESHIELD_${k}_CHRONO`, { label: () => `CHRONO: ${['başlat', 'durdur', 'sıfırla'][s.chrono[0].m]} (panel saatinde)`, click: () => { const h = s.chrono[0]; h.m = (h.m + 1) % 3; if (h.m === 0) h.t = 0; cp._click(); } });
      for (const [b, v, t] of [['VOR', 1, 'VOR'], ['ADF', -1, 'ADF']]) { own(`PUSH_EFIS_${k}_${b}`, { label: () => `${t} iğnesi${i ? ' (yardımcı)' : ''}: ${ON(s.efis[i].lh === v)}`, click: () => { s.efis[i].lh = s.efis[i].lh === v ? 0 : v; cp._click(); } }); this.lampMap.push([`PUSH_EFIS_${k}_${b}`, () => s.efis[i].lh === v, 'bar']); }
      // tiller, sidesticks: they move with the controls
      hit(k === 'CS' ? 'HANDLE_LEFT_YOKE' : 'HANDLE_RIGHT_YOKE', { label: () => 'Burun tekerleği kolu (yerde rudder ile döner)', cursor: '' });
      hit(k === 'CS' ? 'YOKE_LEFT_DUMMY' : 'YOKE_RIGHT_DUMMY', { label: () => 'Sidestick (kumandanla hareket eder)', cursor: '' });
    }
    own('PUSH_CHRONO_CHR', { label: () => `Panel saati CHR: ${['başlat', 'durdur', 'sıfırla'][s.chrono[0].m]}`, click: () => { const h = s.chrono[0]; h.m = (h.m + 1) % 3; if (h.m === 0) h.t = 0; cp._click(); } });
    own('PUSH_CHRONO_RST', { label: 'Panel saati RST: kronometreyi sıfırla', click: () => { Object.assign(s.chrono[0], { t: 0, m: 0 }); cp._click(); } });
    // ---- brightness of the display units, cockpit lighting
    const dim = (obj, k, name, part) => ({ label: () => `${name}: %${Math.round(obj[k] * 100)} (tekerlek)`, cursor: 'ew-resize', click: (p, e = {}) => { obj[k] = e.shiftKey ? 0 : obj[k] > 0.95 ? 0.3 : 1; cp._click(); }, wheel: (d) => { obj[k] = clamp(Math.round((obj[k] + d * 0.1) * 10) / 10, 0, 1); }, part });
    for (const [part, k, name] of DU) { hit(part, dim(cp.duBright, k, name), { pad: 0.004 }); if (pit.byName.has(part + '_SMALL_AXIS')) hit(part + '_SMALL_AXIS', dim(cp.duBright, k, name), { pad: 0 }); cp.anims.push(() => pit.pose(part, cp.duBright[k])); }
    for (const [part, k, name] of LAMPS) { hit(part, dim(cp.knobLt, k, name), { pad: 0.004 }); cp.anims.push(() => pit.pose(part, cp.knobLt[k])); }
    // ---- standby instrument, live screens without a push of their own
    cp.hitScreen('isis', { label: () => 'ISIS (yedek gösterge) — tık: BARO STD / QNH', click: () => { this._press('altimeter.std'); cp._click(); } });
    cp.hitScreen('sd', { label: () => `ECAM SD: ${(cp.sdPage || 'eng').toUpperCase()} (tık: sonraki sayfa)`, guide: 'ECAM SD', click: () => { this.nasal('ecam.recall()'); cp._click(); } });
    for (const n of ['mfdL', 'mfdR']) cp.hitScreen(n, { label: () => `MFD: ${cp.mfdPage === 'chkl' ? 'C/L' : 'FMS'} (tık: F-PLN / C/L)`, click: () => { cp.mfdPage = cp.mfdPage === 'chkl' ? 'fpln' : 'chkl'; cp._click(); } });
    // ---- everything else: pressable, honestly labelled
    const seen = new Set(); // (some controls are split into several meshes with one animation: one zone)
    for (const p of pit.parts) {
      if (!p || used.has(p.n) || !p.box || /^(LOCK_|PEDALS_|YOKE_|PUSH_KNOB_|SWITCH_LAPTOP|PUSH_OVHD_AP\.|PUSH_OVHD_PA|KNOB_CHRONO|PRINTER)/.test(p.n)) continue;
      const b = p.box, big = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]); if (big > 0.12) continue;
      const key = p.ch.keys().next().value || p.n; if (seen.has(key)) continue; seen.add(key);
      const name = NONE[p.n] || pretty(/^PUSH_/.test(key) ? key : p.n), push = /^PUSH_/.test(p.n);
      if (/^OVHD_?$|^APU START$/.test(name) && p.n !== 'PUSH_OVHD_APU_START') continue;
      cp.hitPart(p.n, { label: `${name} (simüle edilmiyor)`, cursor: 'help', click: push ? () => { cp.press(p.n); cp._click(); } : undefined }, { pad: push ? 0.001 : 0 });
    }
    cp.fgZones = cp.hits.length;
  }

  // small screens on the battery bus; the large ones as on the FlightGear deck
  duOn(n) { return /^(bat|rtpi|clock|rmp1|isis)/.test(n) ? !!this.cp._r?.powered : super.duOn(n); }

  // ------------------------------------------------------------------------------------------- lamps + moving parts
  lamps(pw) {
    const cp = this.cp, pit = cp.pit, P = cp.props, s = this.s, sys = this.sys, ap = sys.ap, t = performance.now(), test = pw && s.lt.annlt, L = (n, on) => pit.lamp(n, (pw && on) || test ? 1 : 0), bar = L;
    for (const [n, prop, kind] of this.lampMap) {
      const v = typeof prop === 'function' ? prop() : +P.get(prop) > 0;
      if (kind === 'bar') bar(n, v); else L(n + '_SEQ2', kind === 'off' ? !v : v);
    }
    // upper legends
    for (const i of n4) {
      const k = i - 1, e = this.eng[k];
      L(`PUSH_OVHD_ELEC_EXTPWR${i > 1 ? i : ''}_SEQ1`, this.extAvail() && !s.el[`external_${i}`]);
      L(`PUSH_OVHD_ELEC_GEN${i}_SEQ1`, s.el[`engine_${i}`] && !this.genOn(k));
      L(`PUSH_OVHD_FUEL_XFEED${i > 1 ? i : ''}_SEQ1`, s.xfeed[k]);
      L(`PUSH_OVHD_FUEL_FEEDTK${i}_STBY_SEQ2`, !s.stby[k]);
      L(`PUSH_OVHD_HYD_ENG${i}PUMP_SEQ1`, s.hyd[k][0] && !e.run); L(`PUSH_OVHD_HYD_ENG${i}PUMPB_SEQ1`, s.hyd[k][1] && !e.run);
      L(`PUSH_OVHD_HYD_ENG${i}_AB_SEQ2`, s.hydDisc[k]);
      L(`PUSH_ENGINES_${i}_SEQ2`, s.master[k] && !e.run && !e.starting);
    }
    L('PUSH_OVHD_APU_START_SEQ1', s.apu >= 1); L('PUSH_OVHD_APU_START_SEQ2', s.apuStart);
    L('PUSH_OVHD_PROBESWINDOW_SEQ2', s.probe);
    for (let i = 0; i < 3; i++) L(`PUSH_OVHD_ADIRS_IR${i + 1}_SEQ2`, s.ir[i] === 0);
    if (s.jett.active) L('PUSH_OVHD_JETTISON_ACTIVE_SEQ1', true); else L('PUSH_OVHD_JETTISON_ACTIVE_SEQ1', false);
    // landing gear: green triangles down and locked, red UNLKD in transit
    const g = this.fm.gearPos ?? 1;
    for (const i of [1, 2, 3]) { L(`PUSH_AUTOBKR_LDGGEAR_${i}_SEQ2`, g > 0.99); L(`PUSH_AUTOBKR_LDGGEAR_${i}_SEQ1`, g > 0.01 && g < 0.99); }
    L('PUSH_RTO_ARM_SEQ2', s.rto);
    // FCU / EFIS bars
    bar('PUSH_FCU_AP1', s.fcu.ap1 && ap.on); bar('PUSH_FCU_AP2', s.fcu.ap2 && ap.on); bar('PUSH_FCU_ATHR', cp.at.arm); bar('PUSH_FCU_FD', cp.fd[0]);
    bar('PUSH_FCU_LOC', !!(ap.armLat || ap.lateral === 'NAV' || ap.lateral === 'APR')); bar('PUSH_FCU_APPR', !!(ap.armGs || ap.vertical === 'GS')); bar('PUSH_FCU_ALT', !!(ap.on && ap.vertical === 'ALT'));
    for (const n of ['TRUEMAG', 'SPDMACH', 'HDGTRK', 'METER']) bar('PUSH_FCU_' + n, false);
    for (const [k, i] of [['CS', 0], ['FO', 1]]) {
      for (const n of ['PFD', 'RECONF', 'BLANK']) bar(`PUSH_EFIS_${k}_${n}`, false);
      const r = RANGES.indexOf(cp.ndRange[i]), m = (cp.ndMode ?? [2, 2])[i];
      RANGES.forEach((v, j) => L(`EFIS_${k}_RANGE_${v}_SEQ1`, j === r)); L(`EFIS_${k}_RANGE_ZOOM_SEQ1`, false);
      ROSE.forEach((v, j) => L(`EFIS_${k}_ROSE_${v}_SEQ1`, j === m));
    }
    for (const [k, , page] of SDP) L(`PUSH_ECAM_${k}_SEQ2`, cp.sdPage === page);
    const x = sys.state.xpdr?.mode; L('PUSH_SURV_XPDR_TCAS_SYS1_SEQ1', x === 'ON' || x === 'ALT'); L('PUSH_SURV_TCAS_TAONLY_SEQ1', false);
    // master warning (flashing) / caution: lit until acknowledged
    if (t - (this._casT || 0) > 400) {
      this._casT = t; const l = pw && cp._r ? this.cas(cp._r) : [];
      this.warn = l.filter((q) => q[1] === 'w').map((q) => q[0]).join(', '); this.caut = l.filter((q) => q[1] === 'c').map((q) => q[0]).join(', ');
      if (!this.warn) s.ack.w = ''; if (!this.caut) s.ack.c = '';
    }
    const w = this.warn && this.warn !== s.ack.w && t % 700 < 420, a = this.caut && this.caut !== s.ack.c;
    for (const k of ['CS', 'FO']) { L(`PUSH_GLARESHIELD_${k}_MASTERWARN_SEQ1`, w); L(`PUSH_GLARESHIELD_${k}_MASTERCAUT_SEQ1`, a); }
  }

  poseLevers() {
    const cp = this.cp, pit = cp.pit, s = this.s, c = this.fm.controls, mcp = cp.mcp, fm = this.fm;
    let k = 0; for (let i = 1; i < LEVER.length; i++) if (s.tla <= LEVER[i][0] || i === LEVER.length - 1) { const [a, x] = LEVER[i - 1], [b, y] = LEVER[i]; k = x + (y - x) * clamp((s.tla - a) / (b - a), 0, 1); break; }
    const rv = clamp(-s.tla / 0.25, 0, 1);
    for (const i of n4) pit.pose(`throttle_lever_${i}`, k);
    for (const i of [2, 3]) pit.pose(`LEVER_THROTTLE_${i}_REVERSE`, rv);
    const N = fm.spec.flapNotches; pit.pose('flaps_lever', cp.flapIdx() / Math.max(1, N.length - 1));
    const sb = clamp(c.speedbrake || 0, 0, 1); pit.pose('lever_speed_brake', sb > 0.01 ? 0.42 + 0.58 * sb : cp.sbArmed ? 0 : 0.25);
    pit.pose('lever_landing_gear', cp.ease('gear', (c.gear ?? 1) >= 0.5 ? 1 : 0, 3)); pit.pose('lever_parking_brake', cp.ease('pb', c.parkingBrake ? 1 : 0, 4));
    for (const i of n4) pit.pose(`SWITCH_ENGINES_ENG${i}`, cp.ease('m' + i, s.master[i - 1] ? 1 : 0, 5));
    pit.pose('KNOB_ENGINES_MODE', (s.ign + 1) / 2); pit.pose('KNOB_SWITCHING_BRK', s.abSet / 5);
    const fr = (x) => ((x % 1) + 1) % 1;
    pit.pose('KNOB_FCU_SPEED', fr(mcp.spd / 24)); pit.pose('KNOB_FCU_HDG', fr(mcp.hdg / 24)); pit.pose('KNOB_FCU_ALT', fr(-mcp.alt / 2400)); pit.pose('KNOB_FCU_UPDN', fr(mcp.vs / 2400)); pit.pose('KNOB_FCU_SELECTOR_ALT', s.fcu.altStep === 100 ? 0 : 1);
    const b = this.sys.state.altimeter?.baro ?? 29.92;
    for (const [q, i] of [['CS', 0], ['FO', 1]]) { pit.pose(`KNOB_EFIS_${q}_RANGE`, (RANGES.indexOf(cp.ndRange[i]) + 1) / 9); pit.pose(`KNOB_EFIS_${q}_ROSE`, (cp.ndMode ?? [2, 2])[i] / 4); pit.pose(`KNOB_EFIS_${q}_BARO1`, fr(-b / 0.24)); pit.pose(`KNOB_EFIS_${q}_BARO2`, s.efis[i].hpa ? 1 : 0); }
    // sidesticks, pedals, tiller
    const pit0 = clamp(c.pitch ?? 0, -1, 1), rol = clamp(c.roll ?? 0, -1, 1), rud = clamp(fm.surf?.rudder ?? c.yaw ?? 0, -1, 1), br = clamp(c.brake || 0, 0, 1);
    for (const i of [1, 2]) { pit.pose(`yoke_lever_stick${i}_l_r`, 0.5 + 0.5 * rol); pit.pose(`yoke_lever_stick_fore${i}_aft`, 0.5 + 0.5 * pit0); }
    for (const a of ['pedals_lever_l_r', 'pedals_lever2_l_r']) pit.pose(a, 0.5 + 0.42 * rud);
    for (const a of ['HANDLING_RudderPedals_brake_l', 'HANDLING_RudderPedals_brake_r']) pit.pose(a, br);
    const st = fm.onGround ? clamp((fm._steer || 0) / 1.2, -1, 1) : 0; pit.pose('HANDLE_LEFT_YOKE', 0.5 + 0.5 * st); pit.pose('HANDLE_RIGHT_YOKE', 0.5 + 0.5 * st);
    pit.pose('SWITCH_TRIM_PITCH', 0.5); pit.pose('KNOB_RUDDERTRIM', 0.5);
  }

  cas(r) { const l = super.cas(r); return l.filter((m) => { const k = /^FUEL FEED TK (\d) PUMPS OFF/.exec(m[0]); return !(k && this.s.stby[+k[1] - 1]); }); } // a running standby pump feeds the engine

  update(dt, r) {
    super.update(dt, r);
    if (!(dt > 0)) return;
    const s = this.s;
    for (let i = 0; i < 3; i++) if (s.ir[i] === 0) { s.irs[i] = 0; s.irsT[i] = 0; }
    if (s.probe && r.powered && !this.sys.state.pitotHeat) this._set('pitotHeat', true);
    const h = s.chrono[0]; if (h.m === 1) h.t += dt;
  }
}
