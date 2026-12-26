// Sound of a single turboprop (Grob G 120TP): the turbine voice of sound.js turned down and pitched up (small free-turbine
// engine), plus the voice that dominates the real aircraft - the five-blade propeller at blade-passing frequency (169 Hz at
// 2030 rpm) with harmonics that grow with torque. Two propellers (King Air 350, { props: 2, blades: 4, npMax: 1700 }): one voice
// per side, so propellers that are not in step beat against each other. Stall warning = horn instead of the jet's stick shaker.
import { Sound } from './sound.js';

const c01 = (x) => Math.max(0, Math.min(1, x));
export class TurbopropSound extends Sound {
  constructor({ props = 1, blades = 5, npMax = 2030 } = {}) { super({ jet: true }); Object.assign(this, { props, blades, npMax }); }

  start() {
    if (this.ctx) return this.ctx.resume();
    super.start();
    const ctx = this.ctx; if (!ctx) return;
    const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const filt = (type, f, q = 1) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };
    const osc = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };
    this.tps = Array.from({ length: this.props }, (_, n) => {
    const out = this.props > 1 && ctx.createStereoPanner ? ctx.createStereoPanner() : null; if (out) { out.pan.value = n ? 0.4 : -0.4; out.connect(this.cabin); }
    const lp = filt('lowpass', 500, 0.6), bus = gain(0); bus.connect(lp).connect(out || this.cabin);
    const os = [[1, 0.6, 'triangle'], [2, 0.26, 'sawtooth'], [3, 0.1, 'sawtooth'], [0.2, 0.22, 'sine']].map(([h, a, type]) => { const o = osc(type, 0); o.connect(gain(a)).connect(bus); return { o, h }; });
    // air thrown back over the cabin, chopped by the blades
    const src = ctx.createBufferSource(), am = gain(0.6), wash = gain(0), lfo = osc('sine', 1), depth = gain(0.4); src.buffer = this.noiseBuf; src.loop = true; src.start(0, Math.random() * 2);
    src.connect(filt('bandpass', 420, 0.5)).connect(am).connect(wash).connect(out || this.cabin); lfo.connect(depth).connect(am.gain);
    return { lp, bus, os, wash, lfo };
    });
    this.stallHorn = osc('square', 680); this.stallHornG = gain(0); this.stallHorn.connect(filt('bandpass', 1100, 2)).connect(this.stallHornG).connect(this.master);
  }

  // s: the jet fields + np (prop rpm), torque (%)
  update(s) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ng = +s.n1?.[0] || 0; super.update({ ...s, n1: [ng * 0.42, 0], n2: [ng * 1.25, 0], stall: false }); // whine on, fan and jet roar mostly gone
    if (!this.tps) return;
    const V = this.props > 1 ? 0.72 : 1;
    this.tps.forEach((tp, i) => {
    const t = this.ctx.currentTime, k = 0.07, np = Math.max(0, +(this.props > 1 ? s.npEach?.[i] : s.np) || 0), q = c01((+(this.props > 1 ? s.torqueEach?.[i] : s.torque) || 0) / 100), on = !s.crashed && np > 60 ? 1 : 0, f = Math.max(1, (np / 60) * this.blades), n = c01(np / this.npMax);
    for (const { o, h } of tp.os) o.frequency.setTargetAtTime(f * h, t, k);
    tp.lfo.frequency.setTargetAtTime(Math.min(f, 60), t, k);
    tp.bus.gain.setTargetAtTime(V * on * n * n * (0.035 + q * 0.15) * (s.inside ? 1 : 1.5), t, k);
    tp.lp.frequency.setTargetAtTime(260 + q * 700, t, k);
    tp.wash.gain.setTargetAtTime(V * on * (0.012 + n * n * (0.03 + q * 0.09)) * (s.inside ? 0.8 : 1.4), t, k);
    });
    this.stallHornG.gain.setTargetAtTime(s.stall && !s.crashed ? 0.05 : 0, this.ctx.currentTime, 0.02);
  }
}
