// Engines + start systems for the jets (F-22A: 2x F119 with afterburner; B-2A: 4x F118; A400M: 4x TP400 as thrust
// sources; data in spec.engineData). Drives fm.jetThrust (per engine) and fm.massDelta. One throttle for all, plus an optional per-engine lever offset (split[i]).
// Throttle lever 0..1: 0 = idle, MIL at 0.78 (the AB detent), 0.80..1.0 = afterburner (5 zones on the HUD).
// Thrust: idle..MIL from each engine's core speed (N2 70..100 %), lapse density^lapse (dry) / ^0.72 (AB) x ram
// recovery (table vs Mach, spec.engineData.ramDry / ramAB) x a compressor-inlet temperature (T2) limiter.
// Start systems (cold & dark): battery -> APU / JFS (F-22: jet fuel starter, ~8 s to speed; needs the battery)
// -> each engine cranked by APU air to ~22 % N2, light-off, accelerates to idle (~70 %) on its own. Generators come
// on line with a running engine; electrical power = battery or a generator. The quick start (Ctrl+E) runs the whole
// sequence automatically. Spool idle -> MIL ~4 s, AB light-off ~1.5 s. Fuel: TSFC ~0.76 dry / ~1.95 AB lb/lbf/h.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerpTable = (t, x) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) { const [x0, y0] = t[i - 1], [x1, y1] = t[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  return t[t.length - 1][1];
};
export const MIL = 0.78, AB_START = 0.8;
const APU_TIME = 8; // s from start to on speed
const CRANK = 22; // % N2 at light-off

export class Engines {
  constructor(fm) {
    this.fm = fm;
    const d = fm.spec.engineData;
    this.n = d.count;
    this.hasAB = d.ab !== false; // B-2 (F118) / A400M: no afterburner
    this.sfc = d.sfc ?? 2.15e-5; // kg/s per N dry
    this.T_IDLE = d.idle; this.T_MIL = d.mil; this.T_MAX = d.max;
    this.ramDry = d.ramDry; this.ramAB = d.ramAB; this.t2Limit = d.t2Limit || 355;
    this.lapse = d.lapse ?? 0.75; // dry thrust ~ density^lapse (A400M turboprops: flat-rated, milder)
    this.order = d.startOrder || [...Array(this.n).keys()].reverse(); // auto start sequence (F-22: right engine first)
    this.reset(true);
  }

  reset(running, fuel = this.fm.spec.fuelRef) {
    // e[i].state: 'off' | 'crank' (APU air, no fuel) | 'light' (lit, accelerating to idle) | 'run'
    this.e = Array.from({ length: this.n }, () => ({ n2: running ? 70 : 0, state: running ? 'run' : 'off', thrust: 0 }));
    this.battery = running;
    this.apu = 'off'; this.apuT = 0; // 'off' | 'start' | 'on'
    this.auto = false;
    this.ab = 0;
    this.abLit = false;
    this.nozzle = running ? 0.85 : 0;
    this.ftit = running ? 520 : 20;
    this.fuel = fuel;
    this.fuelFlow = 0;
    this.thrust = 0; // total, N
    this.oil = running ? 40 : 0;
    this.events = [];
    this.split = new Array(this.n).fill(0); // per-engine lever offset from the common throttle (B-2: four separate levers)
  }
  // lever position of engine i (common throttle + its own offset)
  lever(i, throttle) { return clamp(throttle + (this.split?.[i] || 0), 0, 1); }

  // ---- state for the rest of the sim ----
  get n2() { return this.e.reduce((s, e) => s + e.n2, 0) / this.n; }
  set n2(v) { for (const e of this.e) e.n2 = v; }
  get running() { return this.e.some((e) => e.state === 'run'); }
  get allRunning() { return this.e.every((e) => e.state === 'run'); }
  get jfs() { return this.apu !== 'off'; } // starter running (F-22 name: JFS)
  get gen() { return this.e.some((e) => e.state === 'run' && e.n2 > 60); }
  get power() { return this.battery || this.gen; }

  // ---- switches ----
  setBattery(on) {
    this.battery = on;
    if (!on && !this.gen && this.apu !== 'off') this.apu = 'off';
    return on ? 'AKÜ AÇIK' : 'AKÜ KAPALI';
  }
  toggleApu() {
    if (this.apu !== 'off') { this.apu = 'off'; return `${this.apuName} KAPALI`; }
    if (!this.power) return `${this.apuName}: elektrik yok — önce AKÜ`;
    if (this.fuel <= 1) return 'Yakıt yok';
    this.apu = 'start'; this.apuT = 0;
    return `${this.apuName} çalıştırılıyor…`;
  }
  get apuName() { return this.fm.spec.engineData.apuName || 'APU'; }
  // engine start switch i: crank (needs APU air) / shut down
  toggleEngine(i) {
    const e = this.e[i];
    if (!e) return '';
    const name = this.engName(i);
    if (e.state !== 'off') { e.state = 'off'; return `${name} KAPATILDI`; }
    if (this.fm.damage.engine === 'seized' || this.fm.damage.engine === 'fire') return `${name} arızalı`;
    if (!this.power) return `${name}: elektrik yok — önce AKÜ`;
    if (this.apu !== 'on') return `${name}: marş havası yok — önce ${this.apuName}`;
    if (this.fuel <= 1) return 'Yakıt yok';
    e.state = 'crank';
    return `${name} marş…`;
  }
  engName(i) { return this.n === 1 ? 'MOTOR' : this.n === 2 ? (i === 0 ? 'SOL MOTOR' : 'SAĞ MOTOR') : `MOTOR ${i + 1}`; }

  // quick start / shutdown (Ctrl+E / Shift+E): automatic battery -> APU -> engines in order
  toggle() {
    if (this.running || this.auto || this.e.some((e) => e.state !== 'off')) { this.shutdown(); return 'off'; }
    if (this.fuel <= 1) return 'nofuel';
    this.auto = true;
    this.battery = true;
    if (this.apu === 'off') { this.apu = 'start'; this.apuT = 0; }
    return 'start';
  }
  shutdown() {
    for (const e of this.e) e.state = 'off';
    this.apu = 'off';
    this.auto = false;
  }

  update(dt, throttle, mach, rho, tempK) {
    const fm = this.fm;
    const dead = fm.damage.engine === 'seized' || fm.damage.engine === 'fire' || fm.crashed;
    if (dead || this.fuel <= 0) { for (const e of this.e) e.state = 'off'; this.apu = 'off'; this.auto = false; }
    // APU / JFS
    if (this.apu === 'start') { this.apuT += dt; if (!this.power) this.apu = 'off'; else if (this.apuT >= APU_TIME) { this.apu = 'on'; this.events.push(`${this.apuName} hazır`); } }
    // automatic sequence: crank the next engine once the previous one is lit; APU off when all run
    if (this.auto && this.apu === 'on') {
      const busy = this.e.some((e) => e.state === 'crank' || (e.state === 'light' && e.n2 < 35));
      if (!busy) {
        const next = this.order.find((i) => this.e[i].state === 'off');
        if (next !== undefined) this.e[next].state = 'crank';
        else if (this.allRunning) { this.apu = 'off'; this.auto = false; }
      }
    }
    const thr = clamp(throttle, 0, 1);
    const dry = this.hasAB ? Math.min(thr, MIL) / MIL : thr; // no AB: the whole lever is idle..MIL
    const sigma = rho / 1.225;
    const t2 = tempK * (1 + 0.2 * mach * mach);
    const t2lim = t2 > this.t2Limit ? (this.t2Limit / t2) ** 2 : 1;
    const ramD = lerpTable(this.ramDry, mach), ramA = lerpTable(this.ramAB, mach);
    const abWant = this.hasAB && thr > AB_START - 0.005 && this.running && this.n2 > 96 ? (thr - AB_START) / (1 - AB_START) : -1;
    if (abWant >= 0) {
      if (!this.abLit) { this.abLit = true; this.ab = Math.max(this.ab, 0.02); }
      this.ab += clamp(abWant - this.ab, -2 * dt, 0.9 * dt);
    } else {
      this.ab = Math.max(0, this.ab - 2.5 * dt);
      if (this.ab <= 0) this.abLit = false;
    }
    let total = 0, ffDry = 0, nRun = 0;
    fm.jetThrust = fm.jetThrust?.length === this.n ? fm.jetThrust : new Array(this.n).fill(0);
    for (let i = 0; i < this.n; i++) {
      const e = this.e[i];
      if (e.state === 'crank' && this.apu !== 'on') e.state = 'off'; // lost the starter air
      let tgt, rate;
      const dryI = this.split?.[i] ? (this.hasAB ? Math.min(this.lever(i, thr), MIL) / MIL : this.lever(i, thr)) : dry;
      if (e.state === 'run') { tgt = 70 + 30 * dryI ** 0.9; rate = tgt > e.n2 ? 4 + 9 * clamp((e.n2 - 70) / 30, 0, 1) : 11; }
      else if (e.state === 'crank') { tgt = CRANK + 3; rate = 2.6; if (e.n2 >= CRANK) { e.state = 'light'; this.events.push(`${this.engName(i)} ateşlendi`); } }
      else if (e.state === 'light') { tgt = 70; rate = 4.2; if (e.n2 >= 68) { e.state = 'run'; this.events.push(`${this.engName(i)} rölantide`); } }
      else { tgt = mach > 0.05 ? Math.min(15, 4 + mach * 12) : 0; rate = 1.6; } // windmilling in flight
      e.n2 = clamp(e.n2 + clamp(tgt - e.n2, -rate * dt, rate * dt), 0, 101);
      const lit = e.state === 'run' || e.state === 'light';
      const core = lit ? clamp((e.n2 - 60) / 40, 0, 1) : 0;
      const tDry = lit && e.n2 > 60
        ? (this.T_IDLE + (this.T_MIL - this.T_IDLE) * (core ** 2.6 - 0.25 ** 2.6) / (1 - 0.25 ** 2.6)) * sigma ** this.lapse * ramD * t2lim
        : 0;
      const tAb = this.abLit && e.state === 'run' ? (this.T_MAX - this.T_MIL) * (0.12 + 0.88 * this.ab) * sigma ** 0.72 * ramA * t2lim : 0;
      const ram = !lit ? -800 * sigma * mach * mach : 0; // windmilling drag
      e.thrust = Math.max(tDry, 0) + tAb + ram;
      fm.jetThrust[i] = e.thrust;
      total += e.thrust;
      if (lit) { ffDry += Math.max(0.15, tDry * this.sfc) + tAb * 5.5e-5; nRun++; }
    }
    this.thrust = total;
    this.perEngine = total / this.n;
    this.fuelFlow = ffDry + (this.apu !== 'off' ? 0.03 : 0); // kg/s
    this.fuel = Math.max(0, this.fuel - this.fuelFlow * dt);
    fm.massDelta = this.fuel - fm.spec.fuelRef + (fm.payloadDelta || 0); // payloadDelta: cargo dropped (A400M)
    fm.engineRunning = this.running;
    const n2 = this.n2;
    this.nozzle += ((this.abLit ? 0.35 + 0.65 * this.ab : n2 < 80 ? 0.85 : 0.2) - this.nozzle) * Math.min(1, dt * 2);
    const ftitT = nRun ? 480 + 320 * clamp((n2 - 70) / 30, 0, 1) ** 1.5 + this.ab * 60 : 20 + n2 * 6;
    this.ftit += (ftitT - this.ftit) * Math.min(1, dt * 0.8);
    this.oil += ((nRun ? 25 + n2 * 0.25 : n2 * 0.3) - this.oil) * Math.min(1, dt);
    fm.rpm = n2 * 27;
    fm.n1 = n2;
  }
}
