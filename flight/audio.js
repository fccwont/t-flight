// Synthesized sound: engine + prop buzz, wind, stall horn, tire chirps. Starts on the first user gesture.
(function () {
  const FS = window.FS;

  class Audio {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    start() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      this.master = ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(ctx.destination);

      // Engine: two detuned sawtooths through a lowpass
      this.engFilter = ctx.createBiquadFilter();
      this.engFilter.type = 'lowpass';
      this.engFilter.frequency.value = 400;
      this.engGain = ctx.createGain();
      this.engGain.gain.value = 0;
      this.engFilter.connect(this.engGain).connect(this.master);
      this.osc = [0, 7].map((detune) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = detune;
        o.connect(this.engFilter);
        o.start();
        return o;
      });
      // Prop blade-pass buzz
      this.prop = ctx.createOscillator();
      this.prop.type = 'square';
      this.propGain = ctx.createGain();
      this.propGain.gain.value = 0;
      const pf = ctx.createBiquadFilter();
      pf.type = 'lowpass';
      pf.frequency.value = 260;
      this.prop.connect(pf).connect(this.propGain).connect(this.master);
      this.prop.start();

      // Noise for wind / rumble / screech
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.Q.value = 0.6;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      noise.connect(this.windFilter).connect(this.windGain).connect(this.master);
      const rumbleF = ctx.createBiquadFilter();
      rumbleF.type = 'lowpass';
      rumbleF.frequency.value = 180;
      this.rumbleGain = ctx.createGain();
      this.rumbleGain.gain.value = 0;
      noise.connect(rumbleF).connect(this.rumbleGain).connect(this.master);
      noise.start();

      // Stall horn
      this.horn = ctx.createOscillator();
      this.horn.type = 'triangle';
      this.horn.frequency.value = 1750;
      this.hornGain = ctx.createGain();
      this.hornGain.gain.value = 0;
      this.horn.connect(this.hornGain).connect(this.master);
      this.horn.start();
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    }

    // One-shot filtered noise burst (tire chirp, crash).
    burst(duration, freq, volume) {
      if (!this.ctx) return;
      const ctx = this.ctx, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = this.noiseBuf;
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = 1.5;
      g.gain.setValueAtTime(volume, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      src.connect(f).connect(g).connect(this.master);
      src.start();
      src.stop(ctx.currentTime + duration);
    }

    update(s) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime, k = 0.08;
      const firing = (s.rpm / 60) * 2; // 4-cylinder: 2 power pulses per revolution
      for (const o of this.osc) o.frequency.setTargetAtTime(firing, t, k);
      this.engFilter.frequency.setTargetAtTime(250 + s.power * 900 + s.rpm * 0.1, t, k);
      const engVol = s.crashed ? 0 : 0.12 + s.power * 0.22;
      this.engGain.gain.setTargetAtTime(engVol * s.inside, t, k);
      this.prop.frequency.setTargetAtTime((s.rpm / 60) * 2, t, k);
      this.propGain.gain.setTargetAtTime(s.crashed ? 0 : (0.04 + s.power * 0.08) * (s.inside ? 0.7 : 1.4), t, k);
      this.windFilter.frequency.setTargetAtTime(300 + s.ias * 12, t, k);
      this.windGain.gain.setTargetAtTime(Math.min(0.5, (s.ias / 120) ** 2 * 0.35), t, k);
      this.rumbleGain.gain.setTargetAtTime(s.onGround ? Math.min(0.35, s.gs / 60) : 0, t, k);
      const beep = s.stall && !s.crashed ? 0.08 : 0;
      this.hornGain.gain.setTargetAtTime(beep, t, 0.03);
    }
  }

  FS.Audio = Audio;
})();
