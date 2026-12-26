// Sound of a piston twin (Cessna 402C): the piston engine voice of sound.js once per engine, tuned for a six-cylinder
// geared to a 3-blade propeller (firing 3 per rev), so unsynchronised engines beat against each other, plus electric
// gear motor + lock thump, gear warning horn. Wind, rumble, stall horn, flap motor, clicks and impacts are shared.
import { Sound } from './sound.js';

const c01 = (x) => Math.max(0, Math.min(1, x));
export class TwinSound extends Sound {
  constructor() { super({ jet: false }); }

  start() {
    if (this.ctx) return this.ctx.resume();
    super.start();
    const ctx = this.ctx;
    if (!ctx) return;
    const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const filt = (type, f, q = 1) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };
    const osc = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };
    this.tw = [-0.4, 0.4].map((pan) => {
      const out = ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1);
      if (out.pan) out.pan.value = pan;
      out.connect(this.cabin);
      const bus = gain(0), lp = filt('lowpass', 500, 0.7);
      bus.connect(lp).connect(out);
      const os = [[0.5, 0.5, 'sine'], [1, 0.42, 'sawtooth'], [2, 0.2, 'sawtooth'], [3, 0.1, 'sawtooth']].map(([h, a, type]) => { const o = osc(type, 0); o.connect(gain(a)).connect(bus); return { o, h }; });
      const am = gain(0.55), ex = gain(0), src = ctx.createBufferSource(), lfo = osc('square', 1), depth = gain(0.45);
      src.buffer = this.noiseBuf; src.loop = true; src.start(0, Math.random() * 2);
      src.connect(filt('bandpass', 260, 0.8)).connect(am).connect(ex).connect(out);
      lfo.connect(depth).connect(am.gain);
      const prop = osc('triangle', 0), pg = gain(0); // blade passing, 3 blades
      prop.connect(filt('lowpass', 420)).connect(pg).connect(out);
      return { bus, lp, os, ex, lfo, prop, pg };
    });
    this.gearMotor = osc('sawtooth', 210); this.gearMotorG = gain(0);
    this.gearMotor.connect(filt('lowpass', 700)).connect(this.gearMotorG).connect(this.cabin);
    this.gearHorn = osc('square', 420); this.gearHornG = gain(0);
    this.gearHorn.connect(filt('bandpass', 900, 2)).connect(this.gearHornG).connect(this.master);
  }

  // s: as Sound.update (piston) + rpmEach, powerEach (0..1), gearPos, gearWarn
  update(s) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    super.update({ ...s, running: false, rpm: s.starter ? 90 : 0, ias: s.ias * 0.62 }); // shared voices only (engine voices below)
    if (!this.tw) return;
    const t = this.ctx.currentTime, k = 0.07, dead = s.crashed;
    this.tw.forEach((e, i) => {
      const rpm = Math.max(0, s.rpmEach?.[i] || 0), p = c01(s.powerEach?.[i] || 0), on = !dead && rpm > 450 ? 1 : 0, f = Math.max(1, (rpm / 60) * 3);
      for (const { o, h } of e.os) o.frequency.setTargetAtTime(f * h, t, k);
      e.lfo.frequency.setTargetAtTime(f, t, k);
      e.bus.gain.setTargetAtTime(on * (0.05 + p * 0.13), t, k);
      e.lp.frequency.setTargetAtTime(240 + p * 900 + rpm * 0.12, t, k);
      e.ex.gain.setTargetAtTime(on * (0.03 + p * 0.1), t, k);
      e.prop.frequency.setTargetAtTime(f, t, k);
      e.pg.gain.setTargetAtTime(!dead && rpm > 100 ? Math.min(0.1, rpm / 27000) * (s.inside ? 0.7 : 1.4) : 0, t, k);
    });
    const gp = s.gearPos ?? 1, mov = this._gp !== undefined && Math.abs(gp - this._gp) > 1e-6;
    if (this._gm && !mov && (gp > 0.98 || gp < 0.02)) this.thump(gp > 0.5 ? 0.4 : 0.3);
    this._gm = mov; this._gp = gp;
    this.gearMotorG.gain.setTargetAtTime(mov && !dead ? 0.035 : 0, t, 0.08);
    this.gearHornG.gain.setTargetAtTime(s.gearWarn && !dead && Math.floor(t * 2.5) % 2 ? 0.05 : 0, t, 0.02);
  }
}
