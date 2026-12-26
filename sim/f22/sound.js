// Jet sound (WebAudio, all synthesised): turbofan core whine + low roar, afterburner rumble/crackle, airflow, tire
// rumble, gear / speedbrake motors, catapult shot, arresting-wire trap, touchdown chirp, impacts, and the warning
// voice (recordings: pull up, bingo, missile ...) plus AoA / stall tones. Cockpit view = muffled.
import { Voice } from '../ui/callouts.js';

const clamp01 = (x) => Math.max(0, Math.min(1, x));

function noiseBuffer(ctx, seconds = 2, brown = false) {
  const n = ctx.sampleRate * seconds, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
  }
  return b;
}

export class JetSound {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this.muted = false;
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.cabin = ctx.createBiquadFilter();
    this.cabin.type = 'lowpass';
    this.cabin.frequency.value = 8000;
    this.cabin.connect(this.master);
    this.master.connect(ctx.destination);
    const white = noiseBuffer(ctx, 2), brown = noiseBuffer(ctx, 3, true);
    const src = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const chain = (node, ...rest) => { let n = node; for (const r of rest) { n.connect(r); n = r; } return n; };
    // core whine: two detuned saws through a band-pass
    this.whineG = ctx.createGain(); this.whineG.gain.value = 0;
    this.whineF = ctx.createBiquadFilter(); this.whineF.type = 'bandpass'; this.whineF.Q.value = 6;
    this.whine = [ctx.createOscillator(), ctx.createOscillator()];
    this.whine.forEach((o, i) => { o.type = 'sawtooth'; o.detune.value = i ? 9 : -9; o.connect(this.whineF); o.start(); });
    chain(this.whineF, this.whineG, this.cabin);
    // jet roar: brown noise low-passed
    this.roarF = ctx.createBiquadFilter(); this.roarF.type = 'lowpass'; this.roarF.frequency.value = 400;
    this.roarG = ctx.createGain(); this.roarG.gain.value = 0;
    chain(src(brown), this.roarF, this.roarG, this.cabin);
    // hiss (intake / exhaust), white noise high band
    this.hissF = ctx.createBiquadFilter(); this.hissF.type = 'highpass'; this.hissF.frequency.value = 2500;
    this.hissG = ctx.createGain(); this.hissG.gain.value = 0;
    chain(src(white), this.hissF, this.hissG, this.cabin);
    // afterburner: deep rumble + crackle (noise amplitude-modulated by a fast random LFO)
    this.abF = ctx.createBiquadFilter(); this.abF.type = 'lowpass'; this.abF.frequency.value = 260; this.abF.Q.value = 0.7;
    this.abG = ctx.createGain(); this.abG.gain.value = 0;
    chain(src(brown), this.abF, this.abG, this.cabin);
    this.crF = ctx.createBiquadFilter(); this.crF.type = 'bandpass'; this.crF.frequency.value = 900; this.crF.Q.value = 0.8;
    this.crAM = ctx.createGain(); this.crAM.gain.value = 0;
    this.crG = ctx.createGain(); this.crG.gain.value = 0;
    const crLfo = src(noiseBuffer(ctx, 1));
    const crLfoF = ctx.createBiquadFilter(); crLfoF.type = 'lowpass'; crLfoF.frequency.value = 40;
    const crLfoG = ctx.createGain(); crLfoG.gain.value = 1.0;
    chain(crLfo, crLfoF, crLfoG); crLfoG.connect(this.crAM.gain);
    chain(src(white), this.crF, this.crAM, this.crG, this.cabin);
    // airflow
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.Q.value = 0.6;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    chain(src(white), this.windF, this.windG, this.cabin);
    // tire / deck rumble
    this.rumF = ctx.createBiquadFilter(); this.rumF.type = 'lowpass'; this.rumF.frequency.value = 120;
    this.rumG = ctx.createGain(); this.rumG.gain.value = 0;
    chain(src(brown), this.rumF, this.rumG, this.cabin);
    // motors (gear, speedbrake, hook)
    this.motor = ctx.createOscillator(); this.motor.type = 'square'; this.motor.frequency.value = 95;
    this.motorF = ctx.createBiquadFilter(); this.motorF.type = 'lowpass'; this.motorF.frequency.value = 500;
    this.motorG = ctx.createGain(); this.motorG.gain.value = 0;
    chain(this.motor, this.motorF, this.motorG, this.cabin); this.motor.start();
    // tones: AoA (gear down: low = beeping fast, on-speed steady, slow = slow beeps), stall horn
    this.tone = ctx.createOscillator(); this.tone.type = 'sine'; this.tone.frequency.value = 1000;
    this.toneG = ctx.createGain(); this.toneG.gain.value = 0;
    chain(this.tone, this.toneG, this.master); this.tone.start();
    this._buf = { white, brown };
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : this.volume;
  }

  // one-shot noise burst through a filter (thumps, catapult, wire)
  burst(dur, freq, vol, type = 'lowpass', q = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this._buf.brown;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.cabin);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  thump(v = 0.5) { this.burst(0.35, 90, v * 1.2); this.burst(0.12, 400, v * 0.4); }
  click() { this.burst(0.04, 2500, 0.15, 'bandpass', 2); }
  chirp(v) { if (!this.ctx) return; this.burst(0.25, 1800, v * 0.5, 'bandpass', 3); }
  impact(sev) { this.burst(0.6 + sev, 140, 0.5 + sev); this.burst(0.3, 900, 0.3 * sev, 'bandpass', 0.6); }
  catapult() {
    // shuttle + launch: rising whoosh and a deep shot
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this._buf.white;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2200, t + 2.2);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
    s.connect(f); f.connect(g); g.connect(this.cabin);
    s.start(t); s.stop(t + 3);
    this.thump(0.9);
  }
  trap() {
    // wire engagement: heavy hit, then the purchase cable paying out (falling whine)
    if (!this.ctx) return;
    this.thump(1);
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(40, t + 2.4);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    o.connect(f); f.connect(g); g.connect(this.cabin);
    o.start(t); o.stop(t + 2.7);
  }

  // warning voice: F-16 recordings (assets/sounds/voice/betty), rate limited per phrase
  say(name, every = 3) {
    if (!this.ctx) return;
    this.betty ||= new Voice(this, new URL('../../assets/sounds/voice/betty/', import.meta.url).href);
    this.betty.say(name, name === 'pullup' ? 3 : name === 'missile' ? 2 : 1, every);
  }

  // s: { n2, thrust01, ab (0..1), running, ias, gs, onGround, inside, gearMoving, sbMoving, crashed, aoaTone: 0 | 'fast' | 'steady' | 'slow', stall }
  update(s) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, k = 0.08, dead = s.crashed, inside = s.inside;
    const n2 = dead ? 0 : s.n2;
    const f = 380 + n2 * 38;
    this.whine.forEach((o) => o.frequency.setTargetAtTime(f, t, 0.15));
    this.whineF.frequency.setTargetAtTime(f * 1.2, t, 0.15);
    this.whineG.gain.setTargetAtTime(dead ? 0 : clamp01(n2 / 60) * (inside ? 0.012 : 0.03), t, k);
    const thr = clamp01(s.thrust01);
    this.roarF.frequency.setTargetAtTime(180 + thr * 900, t, k);
    this.roarG.gain.setTargetAtTime(dead ? 0 : (clamp01(n2 / 70) * 0.12 + thr * 0.55) * (inside ? 0.5 : 1), t, k);
    this.hissG.gain.setTargetAtTime(dead ? 0 : (0.01 + thr * 0.05) * (inside ? 0.3 : 1), t, k);
    const ab = dead ? 0 : s.ab;
    this.abF.frequency.setTargetAtTime(160 + ab * 260, t, k);
    this.abG.gain.setTargetAtTime(ab * (inside ? 0.45 : 1.1), t, 0.12);
    this.crG.gain.setTargetAtTime(ab * (inside ? 0.06 : 0.2), t, 0.12);
    this.windF.frequency.setTargetAtTime(300 + s.ias * 5, t, k);
    this.windG.gain.setTargetAtTime(Math.min(0.5, (s.ias / 450) ** 2 * 0.35) * (inside ? 0.6 : 1), t, k);
    this.rumG.gain.setTargetAtTime(s.onGround && !dead ? Math.min(0.35, s.gs / 60) : 0, t, k);
    this.motorG.gain.setTargetAtTime((s.gearMoving ? 0.03 : 0) + (s.sbMoving ? 0.02 : 0), t, 0.05);
    this.cabin.frequency.setTargetAtTime(inside ? 2200 : 9000, t, 0.1);
    // AoA tones with the gear down (like the F-16: 1600 Hz fast beeps = slow/high AoA, steady = on speed, 400 Hz slow beeps = fast)
    let tg = 0, tf = 1000;
    const ph = (t * 1000) % 1000;
    if (s.stall) { tg = ph % 250 < 125 ? 0.08 : 0; tf = 1600; }
    else if (s.aoaTone === 'slow') { tg = ph % 250 < 120 ? 0.035 : 0; tf = 1600; }
    else if (s.aoaTone === 'steady') { tg = 0.025; tf = 1000; }
    else if (s.aoaTone === 'fast') { tg = ph % 500 < 150 ? 0.03 : 0; tf = 400; }
    this.tone.frequency.setTargetAtTime(tf, t, 0.01);
    this.toneG.gain.setTargetAtTime(tg, t, 0.01);
  }
}
