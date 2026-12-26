// FlightGear properties of the fighter cockpits, fed from the simulator (jetpit.js). Three sources for a name:
//   live     functions of the state c that tick() works out once a frame (COMMON below + the ones of the aircraft)
//   liveRe   [[/regex/, (c, match) => value], ...] for whole families (warning lights)
//   store    everything else: switches and knobs without a job in the simulation keep their own position here
const DEG = Math.PI / 180, FT = 3.28084, clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// i: engine number of names that come once per engine
const ENG = {
  n2: (c, i) => c.n2[i], n1: (c, i) => c.n1[i], 'egt-degC': (c, i) => c.egt[i], 'egt-degf': (c, i) => c.egt[i] * 1.8 + 32, 'egt-norm': (c, i) => clamp(c.egt[i] / 1000, 0, 1.2), 'fuel-flow_pph': (c, i) => c.ff[i], 'fuel-flow-pph': (c, i) => c.ff[i], 'fuel-flow-gph': (c, i) => c.ff[i] / 6.7,
  'oil-pressure-psi': (c, i) => c.oil[i], 'nozzle-pos-norm': (c) => c.nozzle, 'nozzle-pos-norm-damped': (c) => c.nozzle, running: (c, i) => (c.n2[i] > 55 ? 1 : 0), rpm: (c, i) => c.n2[i], 'epr': (c, i) => 1 + c.n2[i] / 80,
};
const COMMON = {
  'instrumentation/airspeed-indicator/indicated-speed-kt': (c) => c.ias, 'instrumentation/airspeed-indicator/indicated-mach': (c) => c.mach, 'velocities/airspeed-kt': (c) => c.ias, 'velocities/mach': (c) => c.mach, 'instrumentation/airspeed-indicator/true-speed-kt': (c) => c.tas,
  'instrumentation/altimeter/indicated-altitude-ft': (c) => c.alt, 'instrumentation/altimeter/setting-inhg': (c) => 29.92 + c.qnh, 'instrumentation/altimeter/setting-hpa': (c) => 1013 + c.qnh * 33.86, 'position/altitude-ft': (c) => c.alt, 'position/altitude-agl-ft': (c) => c.agl, 'position/gear-agl-ft': (c) => c.agl, 'instrumentation/radar-altimeter/radar-altitude-ft': (c) => c.agl,
  'instrumentation/attitude-indicator/indicated-pitch-deg': (c) => c.pitch, 'instrumentation/attitude-indicator/indicated-roll-deg': (c) => c.roll, 'orientation/pitch-deg': (c) => c.pitch, 'orientation/roll-deg': (c) => c.roll, 'orientation/heading-deg': (c) => c.hdg, 'orientation/heading-magnetic-deg': (c) => c.hdg, 'orientation/alpha-indicated-deg': (c) => c.alpha, 'orientation/alpha-deg': (c) => c.alpha, 'orientation/side-slip-deg': (c) => c.slip,
  'instrumentation/heading-indicator-fg/indicated-heading-deg': (c) => c.hdg, 'instrumentation/heading-indicator/indicated-heading-deg': (c) => c.hdg, 'instrumentation/magnetic-compass/indicated-heading-deg': (c) => c.hdg, 'instrumentation/gps/indicated-vertical-speed': (c) => c.vs, 'instrumentation/vertical-speed-indicator/indicated-speed-fpm': (c) => c.vs,
  'instrumentation/slip-skid-ball/indicated-slip-skid': (c) => c.ball, 'instrumentation/turn-indicator/indicated-turn-rate': (c) => c.turn / 3, 'accelerations/pilot-gdamped': (c) => c.nz, 'accelerations/pilot-g': (c) => c.nz, 'accelerations/nlf': (c) => c.nz,
  'instrumentation/clock/indicated-sec': (c) => c.clock, 'instrumentation/clock/elapsed-sec': (c) => c.t, 'instrumentation/clock/indicated-hour': (c) => c.clock / 3600, 'instrumentation/clock/indicated-min': (c) => (c.clock / 60) % 60,
  'consumables/fuel/total-fuel-lbs': (c) => c.fuel, 'consumables/fuel/total-fuel-kg': (c) => c.fuel / 2.20462, 'consumables/fuel/total-fuel-norm': (c) => c.fuel / c.fuelMax,
  'controls/flight/aileron': (c) => c.stick.roll, 'controls/flight/elevator': (c) => -c.stick.pitch, 'controls/flight/rudder': (c) => c.stick.yaw, 'controls/gear/gear-down': (c) => (c.gearHandle ? 1 : 0), 'gear/gear/position-norm': (c) => c.gear, 'gear/gear[1]/position-norm': (c) => c.gear, 'gear/gear[2]/position-norm': (c) => c.gear, 'gear/gear/wow': (c) => c.wow, 'gear/gear[1]/wow': (c) => c.wow, 'gear/gear[2]/wow': (c) => c.wow,
  'surface-positions/flap-pos-norm': (c) => c.flap, 'surface-positions/speedbrake-pos-norm': (c) => c.sb, 'gear/tailhook/position-norm': (c) => c.hook, 'canopy/position-norm': (c) => c.canopy, 'controls/flight/flaps': (c) => c.flap,
  'instrumentation/tacan/in-range': (c) => c.wp.on, 'instrumentation/tacan/indicated-distance-nm': (c) => c.wp.dist, 'instrumentation/tacan/indicated-bearing-true-deg': (c) => c.wp.brg, 'instrumentation/tacan/indicated-mag-bearing-deg': (c) => c.wp.brg,
};

export class FGState {
  constructor({ live = {}, liveRe = [], defaults = {} }) {
    this.L = { ...COMMON, ...live }; this.R = liveRe; this.s = { ...defaults }; this.D = defaults;
    this.c = { t: 0, ias: 0, tas: 0, mach: 0, alt: 0, agl: 0, pitch: 0, roll: 0, hdg: 0, vs: 0, alpha: 0, slip: 0, ball: 0, turn: 0, nz: 1, qnh: 0, clock: 0, fuel: 0, fuelMax: 1, n1: [0, 0], n2: [0, 0], egt: [15, 15], ff: [0, 0], oil: [0, 0], nozzle: 1, stick: { pitch: 0, roll: 0, yaw: 0 }, wp: { brg: 0, dist: 0, on: 0 }, gear: 1, gearHandle: 1, wow: 1, flap: 0, sb: 0, hook: 0, canopy: 0, power: 0, gen: 0, throttle: 0, ctl: {}, store: this.s, warn: [], gMax: 1, gMin: 1 };
  }
  // (rig.bind)
  bind(n) {
    let f = this.L[n]; if (f) return () => f(this.c); const e = /^engines\/engine(?:\[(\d)\])?\/(.+)$/.exec(n); if (e && ENG[e[2]]) { const g = ENG[e[2]], i = +(e[1] || 0); return () => g(this.c, i); }
    for (const [re, g] of this.R) { const m = re.exec(n); if (m) return () => g(this.c, m); } if (!(n in this.s)) this.s[n] = 0; return () => this.s[n];
  }
  isLive(n) { return !!this.L[n] || this.R.some(([re]) => re.test(n)); }

  // s: state of the frame (acState in main.js); target { x, z }: the place TACAN and pointers show
  tick(dt, s, fm, target) {
    const c = this.c, d = s.cockpit, e = d?.eng, k = (T) => 1 - Math.exp(-dt / T); c.t = s.simTime || 0; c.power = s.power ? 1 : 0; c.night = !!s.night; c.throttle = s.throttle ?? 0; c.ctl = s.ctlState || {}; c.wow = s.onGround ? 1 : 0; c.gear = s.gearPos ?? 1; c.flap = s.flap || 0; c.sb = s.sb || 0; c.hook = s.hookPos || 0; c.canopy = s.canopy || 0; c.gearHandle = c.ctl.gearHandle ?? 1;
    const st = s.stick || {}; for (const a of ['pitch', 'roll', 'yaw']) c.stick[a] += (clamp(st[a] || 0, -1, 1) - c.stick[a]) * k(0.05); c.ab = s.abLit ? s.ab : 0; c.fcs = s.fcs || {};
    if (!d) return c; const r = d.r || {}; c.d = d; c.warn = d.warn || [];
    c.ias = Math.max(0, d.cas || 0); c.mach = r.mach || 0; c.tas = r.tas || 0; c.alt = fm.pos[1] * FT; c.agl = d.ra ?? Math.max(0, r.agl ?? c.alt); c.pitch = r.pitch || 0; c.roll = r.bank || 0; c.hdg = ((r.heading || 0) + 360) % 360; c.vs = r.vsi || 0; c.alpha = Math.max(-5, c.fcs.alpha ?? 0); c.slip = c.fcs.beta ?? 0;
    c.nz += ((c.fcs.nzF ?? 1) - c.nz) * k(0.12); c.gMax = Math.max(c.gMax, c.nz); c.gMin = Math.min(c.gMin, c.nz); c.turn += ((r.turnRate || 0) - c.turn) * k(0.3); c.ball += (clamp(-(r.slip || 0) * 5, -1, 1) - c.ball) * k(0.25);
    c.clock = (((d.time ?? 12) * 3600 + c.t) % 86400 + 86400) % 86400;
    if (e) { c.gen = e.gen ? 1 : 0; c.fuel = e.fuel * 2.20462; c.fuelMax = (fm.spec.maxFuel || 6000) * 2.20462; c.nozzle = e.nozzle ?? 0; for (let i = 0; i < e.n; i++) { const q = e.e[i], on = q.state === 'run' || q.state === 'light', hot = clamp((q.n2 - 60) / 40, 0, 1); c.n2[i] = q.n2; c.n1[i] = clamp(q.n2 * 1.55 - 58, q.n2 > 15 ? q.n2 * 0.35 : 0, 104); c.egt[i] += ((on ? (e.ftit ?? 500) : q.n2 > 5 ? 60 : 18) - c.egt[i]) * k(1.2); c.ff[i] = on ? ((e.fuelFlow || 0) / Math.max(1, e.e.filter((x) => x.state === 'run' || x.state === 'light').length)) * 2.20462 * 3600 : 0; c.oil[i] += ((q.n2 > 8 ? 18 + q.n2 * 0.42 : 0) - c.oil[i]) * k(0.8); c.hot = hot; } }
    if (target) { const dx = target.x - fm.pos[0], dz = target.z - fm.pos[2]; c.wp.brg = ((Math.atan2(dx, -dz) / DEG) + 360) % 360; c.wp.dist = Math.hypot(dx, dz) / 1852; c.wp.on = c.power; } else c.wp.on = 0;
    return c;
  }
}
