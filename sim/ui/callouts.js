// Cockpit voices from real recordings (assets/sounds/voice): radio altitude callouts, GPWS modes 1-6, stall, V1, retard
// and TCAS. Voice = the player (one voice at a time, more urgent ones interrupt), Callouts = when to say what.
const DIR = new URL('../../assets/sounds/voice/', import.meta.url).href;

export class Voice {
  constructor(sound, dir = DIR) { this.sound = sound; this.dir = dir; this.buf = new Map(); this.cur = null; this.last = {}; }

  load(names) {
    const ctx = this.sound.ctx; if (!ctx) return;
    for (const n of names) if (!this.buf.has(n)) {
      this.buf.set(n, null);
      fetch(`${this.dir}${n}.wav`).then((r) => { if (!r.ok) throw r.status; return r.arrayBuffer(); }).then((b) => ctx.decodeAudioData(b)).then((b) => this.buf.set(n, b)).catch((e) => console.warn('voice', n, e));
    }
  }

  get busy() { return !!this.cur; }

  // prio: a higher number interrupts a lower one; every = shortest time (s) between two starts of the same phrase
  say(name, prio = 1, every = 0) {
    const ctx = this.sound.ctx, now = ctx?.currentTime;
    if (!ctx || ctx.state !== 'running' || this.sound.muted) return false;
    const b = this.buf.get(name); if (!b) { this.load([name]); return false; }
    if (this.last[name] != null && now - this.last[name] < every) return false;
    if (this.cur) { if (this.cur.prio >= prio) return false; this.stop(); }
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; g.gain.value = 0.9;
    s.connect(g).connect(this.sound.master); s.start();
    const c = (this.cur = { s, prio, name }); s.onended = () => { if (this.cur === c) this.cur = null; };
    this.last[name] = now; this.log?.push(name);
    return true;
  }

  stop() { const c = this.cur; this.cur = null; try { c?.s.stop(); } catch { /* ended */ } }
}

const HEIGHTS = [2500, 1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10, 5];
const FILES = [...HEIGHTS.map(String), 'minimum', 'retard', 'sink-rate', 'pull-up', 'terrain', 'dont-sink', 'too-low-gear', 'too-low-flaps', 'too-low-terrain', 'glideslope', 'bank-angle', 'stall', 'v1',
  'tcas_traffic', 'tcas_climb', 'tcas_descend', 'tcas_clear'];

export class Callouts {
  // spec: flight model spec (vSpeeds, flapHornAt), airbus: "retard" in the flare
  constructor(sound, { spec = {}, airbus = false } = {}) {
    this.voice = new Voice(sound); this.spec = spec; this.airbus = airbus; this.reset();
  }

  reset() { this.h = null; this.rate = 0; this.closing = 0; this.peak = 0; this.armed = false; this.lost = 0; this.top = null; this.v1 = false; this.q = null; this.t = 0; this.bank = 0; this.voice.stop(); }

  // state of sim/world/traffic.js (null | 'TA' | 'climb' | 'descend'); after an advisory to climb / descend: "clear of conflict"
  tcas(T) {
    const V = this.voice; if (!V.sound.ctx) return;
    if (T.clear) { T.clear = false; this.ra = 0; this.clr = true; }
    if (this.clr && V.say('tcas_clear', 5.2)) this.clr = false;
    if (T.state !== this.tc) { this.tc = T.state; this.ta = T.state === 'TA' ? 2 : 0; this.ra = T.state === 'climb' || T.state === 'descend' ? 4 : 0; }
    if (this.ta > 0 && V.say('tcas_traffic', 5.2, 0.85)) this.ta--;
    if (this.ra > 0 && V.say('tcas_' + T.state, 7.5, 0.8)) this.ra--;
  }

  // s: { agl (ft, wheels), alt (ft), vsi (ft/min), ias, bank (deg), gearDown, flap (0..1), onGround, stall, power, throttle, gs (glideslope deviation, +1 = full scale below) | null }
  update(dt, s) {
    const V = this.voice; if (!V.sound.ctx) return;
    if (!this.loaded) { this.loaded = true; V.load(FILES); }
    if (!s.power) { V.stop(); this.h = s.agl; return; }
    this.t += dt;
    const h = s.agl, prev = this.h ?? h; this.h = h;
    if (Math.abs(h - prev) > 400) { this.reset(); this.h = h; this.armed = h > 700; return; } // moved to another place
    // ---- on the ground: V1 on the take-off roll
    if (s.onGround) {
      const v1 = this.spec.vSpeeds?.v1;
      if (s.ias < 60) this.v1 = false;
      if (v1 && !this.v1 && s.throttle > 0.6 && s.ias >= v1 - 2) { this.v1 = true; V.say('v1', 3); }
      if (this.airbus && s.throttle > 0.1 && this.armed && s.ias > 60) V.say('retard', 2, 1.4);
      if (s.ias < 60) this.armed = false;
      this.top = null; this.peak = 0; this.rate = 0; this.closing = 0;
      return;
    }
    if (dt > 0) this.closing += ((prev - h) / dt * 60 - this.closing) * Math.min(1, dt / 1.2); // ft/min towards the ground
    if (h > 700) this.armed = true;
    const down = -s.vsi, flapsOk = s.flap >= (this.spec.flapHornAt ?? 0.6), landing = s.gearDown && flapsOk;
    // ---- warnings, most urgent first
    if (s.stall && h > 20) V.say('stall', 9, 1.5);
    const sink = h > 10 && h < 2450 && down > 964 && h < -572 + 0.6035 * down;
    if (h > 10 && h < 2450 && down > 1482 && h < (down < 1710 ? -1620 + 1.1133 * down : -400 + 0.4 * down)) V.say('pull-up', 8, 1.3);
    else if (h > 30 && this.closing > 2000 && this.closing > down + 700 && h < Math.min(landing ? 700 : 1650, -1579 + 0.7895 * this.closing)) { // rising ground
      this.hot = (this.hot || 0) + dt; V.say(this.hot > 1.6 && !landing ? 'pull-up' : 'terrain', this.hot > 1.6 && !landing ? 8 : 7, 1.3);
    } else {
      this.hot = 0;
      if (sink) V.say('sink-rate', 6, 1.6);
      // height lost after take-off (before 1500 ft has been reached once)
      if (this.top == null || s.alt > this.top) this.top = s.alt;
      if (!this.armed && !landing && h > 30 && h < 700 && this.top - s.alt > 5.4 + 0.092 * h && down > 100) V.say('dont-sink', 5, 5);
      // too low without the landing configuration
      if (this.armed && down > 50) {
        if (!s.gearDown && h < 500 && s.ias < 190) V.say('too-low-gear', 5, 4);
        else if (!s.gearDown && h < Math.min(1000, 8.333 * s.ias - 1083)) V.say('too-low-terrain', 5, 4);
        else if (s.gearDown && !flapsOk && h < 245) V.say(s.ias < 159 ? 'too-low-flaps' : 'too-low-terrain', 5, 4);
      }
      if (s.gs != null && s.gearDown && h > 30 && h < 1000 && s.gs > 0.65) V.say('glideslope', 3, s.gs > 0.95 ? 1.8 : 4);
      const b = Math.abs(s.bank), lim = h < 30 ? 10 : h < 150 ? 10 + (h - 30) / 4.8 : 35;
      if (h > 5 && b > lim) { if (b > this.bank * 1.2 || !this.bank) { if (V.say('bank-angle', 4, 2)) this.bank = b; } } else this.bank = 0;
    }
    // ---- radio altitude callouts on the way down (the last one passed wins)
    if (down > 0) for (const c of HEIGHTS) if (prev > c && h <= c && this.armed) this.q = [c === 200 && s.gs != null && s.gearDown ? 'minimum' : String(c), this.t];
    if (this.q) { if (this.t - this.q[1] > 0.8 || V.say(this.q[0], 5.5)) this.q = null; }
    if (this.airbus && h < 14 && this.armed && s.throttle > 0.1 && down > 0) V.say('retard', 2, 1.4);
  }
}
