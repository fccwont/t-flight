// Everything that moves or lights up in the King Air 350 cabin (assets/models/b350_pit.glb) asks here for its value. The names
// are given by tools/gltf/pack_b350pit.mjs:
//   b350/sw/<id> switch 0..1 (0.5 = middle), b350/kn/<id> knob (degrees clockwise), b350/press/<id> push button,
//   b350/lev/<lever>, b350/g/<gauge>, b350/lamp/<legend>, b350/fd/<flight director legend>, b350/rmi/<needle>.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// where a lever stands on the quadrant, in parts of its modelled travel (0 = as modelled, forward = positive): measured so that it
// points at its placard. [state value, position]; power: -1 full reverse, 0 IDLE, 1 full power
const TRAVEL = { thr: [[-1, -0.24], [0, 0.057], [1, 1]], prop: [[0, -0.16], [0.12, 0.135], [1, 1.18]], cond: [[0, -0.2], [0.4, 0.111], [0.9, 1.173], [1, 1.2]] };
export const leverPos = (kind, v) => { const T = TRAVEL[kind]; let i = 1; while (i < T.length - 1 && v > T[i][0]) i++; const [a, b] = [T[i - 1], T[i]]; return a[1] + ((b[1] - a[1]) * (clamp(v, T[0][0], T.at(-1)[0]) - a[0])) / (b[0] - a[0]); };

export class B350Props {
  constructor({ sys, fm, world, anim, ac }) {
    Object.assign(this, { sys, fm, world, anim, ac, r: {}, t: 0, unknown: [] });
    this.alerts = { warn: false, caut: false, seen: null };
    const fn = new Map();
    this.gauge = this._gauges(); this.lamp = this._lamps(); this.fd = this._fd();
    this.get = (p) => { let f = fn.get(p); if (!f) fn.set(p, (f = this._find(p.replace(/^\/?b350\//, '')))); return f(); };
  }

  update(r, dt) {
    this.r = r || this.r; this.t += dt; const W = this.warnings = {}, L = this.lamp;
    // master warning / caution: flash when a new light comes on, until pressed
    for (const k of WARN) W[k] = L[k]() ? 1 : 0; for (const k of CAUT) W[k] = L['adv_' + k]() ? 1 : 0;
    const A = this.alerts, was = A.seen; A.seen = this.on ? W : null; if (!this.on || this.anim.test) { A.warn = A.caut = false; return; }
    if (was) { if (WARN.some((k) => W[k] && !was[k])) A.warn = 12; if (CAUT.some((k) => W[k] && !was[k])) A.caut = 8; }
    for (const k of ['warn', 'caut']) A[k] = A[k] > dt && (k === 'warn' ? WARN : CAUT).some((q) => W[q]) ? A[k] - dt : 0;
  }

  get on() { return !!this.sys.powered; }

  _find(p) {
    const A = this.anim, i = p.indexOf('/'), g = i < 0 ? p : p.slice(0, i), k = p.slice(i + 1), n = +k.at(-1);
    if (g === 'sw' || g === 'kn' || g === 'press') { const T = A[g]; return () => T[k] ?? 0; }
    if (g === 'lev') { const L = A.lev[k.slice(0, -1)]; return () => L[n]; }
    if (g === 'g' && this.gauge[k]) return this.gauge[k];
    if (g === 'lamp' && this.lamp[k]) return () => +!!(this.lamp[k]() || (A.test && this.on && k !== 'alertoff'));
    if (g === 'fd' && this.fd[k]) return () => +!!(this.sys.avionicsPowered && (this.fd[k]() || A.test));
    if (g === 'rmi') return this._rmi(k);
    if (g === 'door') return () => this.ac?._P2?.['b350/door'] ?? 0; // (as the exterior turns it)
    if (g in OWN) return () => A[OWN[g]] ?? 0;
    this.unknown.push(p); return () => 0;
  }

  _gauges() {
    const R = () => this.r, st = () => this.sys.state, pw = () => +this.on, G = {}, A = this.anim;
    for (const i of [0, 1]) {
      const at = (k) => () => this.r[k]?.[i] ?? 0;
      Object.assign(G, {
        ['load' + i]: () => at('genAmps')() / 300, ['itt' + i]: at('itt'), ['trq' + i]: at('torqueFt'), ['rpm' + i]: at('rpmEach'), ['ng' + i]: at('ng'), ['ff' + i]: at('fuelFlowPph'), ['oilp' + i]: at('oilPressEach'),
        ['oilt' + i]: () => (this.on ? at('oilTempC')() : -20),
        ['fuel' + i]: () => { const t = R().fuelTanks; if (!t || !this.on) return 0; const aux = (A.sw.FQaux || 0) > 0.5; return i ? (aux ? t.tipR : t.wingR) : aux ? t.tipL : t.wingL; },
      });
    }
    const S = () => { const t = this.world?.env?.time; return (t != null ? ((t % 24) + 24) % 24 : (Date.now() / 3600000) % 24) * 3600; };
    return Object.assign(G, {
      volts: () => R().volts || 0, amps: () => clamp(R().amps || 0, -60, 60), acvolts: () => ((R().volts || 0) > 20 ? 115 : 0), propamp: () => R().propAmps || 0, flap: () => pw() * (this.fm.flap || 0) * 35,
      vmo: () => { const m = R().mach || 0; return Math.min(this.sys.v?.vmo ?? 263, m > 0.2 ? (0.58 / m) * (R().ias || 0) : 999); }, ias: () => R().ias || 0, vsi: () => clamp(R().vsi || 0, -4000, 4000), alt: () => R().altitude || 0,
      hdg: () => R().heading || 0, mag: () => (((R().compass ?? R().heading ?? 0) % 360) + 360) % 360, clock: S, fl: () => (st().ap.altTarget || 0) / 100, slip: () => clamp(-(R().slip || 0) * 4.5, -1, 1),
      pitch: () => clamp(R().pitch || 0, -80, 80), bank: () => R().bank || 0, cabfpm: () => R().cabinVs || 0, cabalt: () => R().cabinAlt || 0, cabdiff: () => R().cabinDiff || 0,
      suction: () => R().suction || 0, pneu: () => Math.max(...(R().ng || [0]).map((n) => clamp(n / 55, 0, 1))) * 17, oxy: () => 1750, cabtemp: () => clamp(((R().oat ?? 15) * 1.8 + 32) * 0.25 + 54, 40, 100),
    });
  }

  _lamps() {
    const R = () => this.r, st = () => this.sys.state, E = (i) => this.sys.eng[i] || {}, W = (f) => () => this.on && !!f(), w = (k) => () => !!this.r.warn?.[k], a = (k) => () => !!this.r.annunciators?.[k], no = () => false;
    const gear = () => this.fm.gearPos ?? 1, dn = (i) => W(() => (R().gear?.posEach?.[i] ?? gear()) > 0.98), noGen = () => !R().genOnline?.[0] && !R().genOnline?.[1] && !st().electrical.ext && !this.anim.manTie, boot = (x, y) => W(() => st().ice.surface && this.sys.boot >= x && this.sys.boot < y);
    const L = {
      LFP_lo: W(() => E(0).ng < 45 && !st().engine1.pump), RFP_lo: W(() => E(1).ng < 45 && !st().engine2.pump), LOP_lo: W(() => (R().oilPressEach?.[0] ?? 0) < 60), ROP_lo: W(() => (R().oilPressEach?.[1] ?? 0) < 60),
      CALT_hi: W(() => (R().cabinAlt || 0) > 12500), CDIFF_hi: W(() => (R().cabinDiff || 0) > 6.9), CBN_door: w('12'), CRG_door: no, LENV_fail: no, RENV_fail: no, LAC_bus: W(() => (R().volts || 0) < 20), RAC_bus: W(() => (R().volts || 0) < 20),
      LAIR_fail: no, RAIR_fail: no, AP_fail: no, APtrim_fail: no, ARMlites: no, Mstr_Warning: () => this.alerts.warn > 0 && this.t % 0.7 < 0.42, Mstr_Ctn: () => this.alerts.caut > 0 && this.t % 0.7 < 0.42,
      Nosegear_lamp: dn(0), LHgear_lamp: dn(1), RHgear_lamp: dn(2), test: no, alertoff: () => !this.sys.avionicsPowered,
      alert: () => { const d = Math.abs((st().ap.altTarget || 0) - (R().altitude || 0)); return !!this.sys.avionicsPowered && !this.fm.onGround && d > 250 && d < 1000 && !this.anim.alertOff; },
    };
    const adv = {
      lgen: w('01'), rgen: w('05'), lfuel: a('lowFuelL'), rfuel: a('lowFuelR'), stallheat: W(() => !st().ice.stall), batt: w('23'), propgnd: w('03'), lfw: no, rfw: no, lcol: W(() => (R().fuelLeftLbs ?? 999) < 60), rcol: W(() => (R().fuelRightLbs ?? 999) < 60),
      ltie: W(noGen), rtie: W(noGen), btie: no, licefail: w('02'), ricefail: w('04'), lbkov: no, rbkov: no, hyd: no, skid: no, annpwr: no, lloop: no, rloop: no, lpitot: W(() => !st().ice.pitotL), rpitot: W(() => !st().ice.pitotR), xfrfail: no, steerfail: no, mansteer: no,
      lnoaux: W(() => !st().fuel.auxL && (R().fuelTanks?.tipL || 0) > 5), rnoaux: W(() => !st().fuel.auxR && (R().fuelTanks?.tipR || 0) > 5), afoff: W(() => !st().engine.autofeather && gear() > 0.98), lenv: w('52'), renv: w('54'), trimoff: no, afxdis: no,
      taxi: W(() => (st().lights.taxi || st().lights.landing) && gear() < 0.5), inbd: boot(0, 5), outbd: boot(5, 9), tail: boot(9, 13), ydfail: no, rdr: () => !!this.sys.avionicsPowered && this.anim.mfd?.mode === 2, ext: w('14'), rudboost: no,
      lauto: w('31'), rauto: w('35'), lign: w('51'), rign: w('55'), xfer: w('33'), steer: no, lice: w('41'), rice: w('45'), lbk: w('42'), rbk: w('42'), manties: W(() => this.anim.manTie),
    };
    for (const k in adv) L['adv_' + k] = adv[k];
    return L;
  }

  // flight director / autopilot mode lights beside the mode selectors
  _fd() {
    const ap = () => this.r.ap || {}, lat = (...m) => () => !!ap().on && m.includes(ap().lateral), ver = (...m) => () => !!ap().on && m.includes(ap().vertical), arm = (m) => () => !!ap().armed?.includes(m), no = () => false;
    return {
      trim: no, trimctn: no, trimfail: no, hdg: lat('HDG'), nav: lat('NAV'), navarm: arm('NAV'), dr: no, appr: lat('APR'), apprarm: arm('APR'), bc: lat('REV'), clm: no, bank: no, sr: no, apfail: no, yaw: () => !!ap().on, yawdis: no,
      alt: ver('ALT'), vs: ver('VS'), gs: ver('GS'), gsarm: arm('GS'), ias: no, ga: no, ap: () => !!ap().on, apdis: () => !!ap().disconnectAlert, a: () => !!ap().on, e: () => !!ap().on, r: () => !!ap().on, t: () => !!ap().on,
    };
  }

  // the two RMIs: single needle = receiver 1, double = receiver 2, each on VOR or ADF (anim.rmi[pilot][needle])
  _rmi(k) {
    if (k === 'flag') return () => +!this.sys.avionicsPowered;
    let m = /^([12])(vor|adf)([12])$/.exec(k); if (m) { const [, side, src, n] = m; return () => +((this.anim.rmi[side - 1][n - 1] ? 'adf' : 'vor') === src); }
    m = /^(vor|adf)([12])$/.exec(k); const nav = m[2] === '2' ? 'nav2' : 'nav1';
    if (m[1] === 'adf') return () => { const a = this.r.adf; return a?.valid ? a.bearing || 0 : 90; }; // (relative already)
    return () => { const n = this.r[nav]; return n?.valid && n.radial != null && !n.isLoc ? n.radial + 180 - (this.r.heading || 0) : 90; }; // (parked at 3 o'clock without a signal)
  }
}
const OWN = { 'gear-lever': 'gear', pb: 'pbIn', 'yoke-roll': 'roll', 'yoke-pitch': 'pitch', rudder: 'yaw', 'flap-lever': 'flapLev', 'flap-pos': 'flapPos', 'trim-pitch': 'trimP', 'trim-roll': 'trimR', 'trim-yaw': 'trimY' };
const WARN = ['LFP_lo', 'RFP_lo', 'LOP_lo', 'ROP_lo', 'CALT_hi', 'CDIFF_hi', 'CBN_door', 'LAC_bus', 'RAC_bus'];
const CAUT = ['lgen', 'rgen', 'lfuel', 'rfuel', 'lcol', 'rcol', 'licefail', 'ricefail', 'lpitot', 'rpitot', 'stallheat', 'lnoaux', 'rnoaux'];
