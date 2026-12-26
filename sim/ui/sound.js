// Synthesized aircraft sound. Piston (C172): 4-cylinder engine (firing harmonics + exhaust noise), starter whine,
// prop, wind, tire rumble, airframe buffet, stall horn, flap motor, gyro whine, switch clicks, touchdown chirps.
// Jet (Learjet 35A, `new Sound({ jet: true })`): per-engine turbine whine (N2) and fan tone (N1), thrust roar,
// starter spool-up, reverser roar, hydraulic gear motor + lock thump, gear warning horn, overspeed clacker,
// stick shaker; wind / rumble / clicks / impacts / scrapes shared.
const clamp01 = (x) => Math.max(0, Math.min(1, x));
export class Sound {
  constructor({ jet = false } = {}) {
    this.ctx = null;
    this.volume = 0.6;
    this.muted = false;
    this.jet = jet;
  }

  start() {
    if (this.ctx) return this.ctx.resume();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    // Cabin = everything muffled a bit; external = brighter
    this.cabin = ctx.createBiquadFilter();
    this.cabin.type = 'lowpass';
    this.cabin.frequency.value = 2500;
    this.cabin.connect(this.master).connect(ctx.destination);

    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b = 0.97 * b + 0.03 * w; // pinkish
      d[i] = w * 0.5 + b * 3;
    }
    this.noiseBuf = noiseBuf;
    const noise = () => {
      const s = ctx.createBufferSource();
      s.buffer = noiseBuf;
      s.loop = true;
      s.start(0, Math.random() * 2);
      return s;
    };
    const gain = (v = 0) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const filter = (type, f, q = 1) => {
      const x = ctx.createBiquadFilter();
      x.type = type;
      x.frequency.value = f;
      x.Q.value = q;
      return x;
    };

    if (this.jet) this._startJet(ctx, noise, gain, filter);
    else {
      // Engine: firing frequency harmonics with a waveshaper for grit, amplitude-modulated exhaust noise
      this.engBus = gain(0);
      this.engFilter = filter('lowpass', 600, 0.7);
      this.engBus.connect(this.engFilter).connect(this.cabin);
      this.engOsc = [1, 2, 3, 0.5].map((h, i) => {
        const o = ctx.createOscillator();
        o.type = i === 3 ? 'sine' : 'sawtooth';
        const g = gain([0.5, 0.25, 0.12, 0.6][i]);
        o.connect(g).connect(this.engBus);
        o.start();
        return { o, h };
      });
      this.exhaust = gain(0);
      const exF = filter('bandpass', 300, 0.8);
      this.exhaustAM = gain(0.5);
      noise().connect(exF).connect(this.exhaustAM).connect(this.exhaust).connect(this.cabin);
      this.exLfo = ctx.createOscillator();
      this.exLfo.type = 'square';
      const lfoDepth = gain(0.5);
      this.exLfo.connect(lfoDepth).connect(this.exhaustAM.gain);
      this.exLfo.start();

      // Propeller blade-pass
      this.prop = ctx.createOscillator();
      this.prop.type = 'triangle';
      this.propGain = gain(0);
      this.prop.connect(filter('lowpass', 400)).connect(this.propGain).connect(this.cabin);
      this.prop.start();

      // Starter motor whine + cranking chug
      this.starter = ctx.createOscillator();
      this.starter.type = 'sawtooth';
      this.starterGain = gain(0);
      this.starter.connect(filter('bandpass', 900, 2)).connect(this.starterGain).connect(this.cabin);
      this.starter.start();
    }

    // Wind, rumble
    this.wind = gain(0);
    this.windF = filter('bandpass', 600, 0.5);
    this.windMod = gain(1); // sideslip, gear, flaps and spoilers in the airflow (feel())
    noise().connect(this.windF).connect(this.wind).connect(this.windMod).connect(this.cabin);
    this.rumble = gain(0); this.rumbleF = filter('lowpass', 120);
    noise().connect(this.rumbleF).connect(this.rumble).connect(this.cabin);

    // Stall horn (reed whistle), flap motor, gyro whine
    if (!this.jet) {
      this.horn = ctx.createOscillator();
      this.horn.type = 'square';
      this.horn.frequency.value = 1650;
      this.hornGain = gain(0);
      this.horn.connect(filter('bandpass', 1650, 4)).connect(this.hornGain).connect(this.master);
      this.horn.start();
    }
    this.flapMotor = ctx.createOscillator();
    this.flapMotor.type = 'sawtooth';
    this.flapMotor.frequency.value = this.jet ? 330 : 140; // jet: hydraulic flap actuator whine
    this.flapGain = gain(0);
    this.flapMotor.connect(filter('lowpass', this.jet ? 900 : 500)).connect(this.flapGain).connect(this.cabin);
    this.flapMotor.start();
    if (this.jet) return;
    this.gyro = ctx.createOscillator();
    this.gyro.type = 'sine';
    this.gyro.frequency.value = 0;
    this.gyroGain = gain(0);
    this.gyro.connect(this.gyroGain).connect(this.cabin);
    this.gyro.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : this.volume;
  }

  // Short filtered noise burst: tire chirp, clicks, crash.
  burst(duration, freq, volume, q = 1.5) {
    if (!this.ctx) return;
    const ctx = this.ctx, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noiseBuf;
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.setValueAtTime(volume, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0005, ctx.currentTime + duration);
    src.connect(f).connect(g).connect(this.master);
    src.start(0, Math.random());
    src.stop(ctx.currentTime + duration + 0.05);
  }

  click() {
    this.burst(0.04, 3000, 0.25, 3);
  }

  // Structural impact: low thump + metallic crunch, scaled by severity 0..1.
  impact(sev) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(35, t + 0.35);
    g.gain.setValueAtTime(0.5 + sev * 0.8, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.5);
    this.burst(0.25 + sev * 0.6, 700 + Math.random() * 500, 0.3 + sev * 0.7, 0.8);
    if (sev > 0.3) this.burst(0.4 + sev * 0.5, 2400 + Math.random() * 1500, 0.15 + sev * 0.35, 2.5);
  }

  // Water entry: long low rush.
  splash(sev) {
    this.burst(0.8 + sev * 1.5, 400, 0.4 + sev * 0.6, 0.5);
    this.burst(0.5 + sev, 1500, 0.2 + sev * 0.3, 0.7);
  }

  // Continuous metal-on-ground scraping (0..1) and tire squeal (0..1).
  setScrape(metal, tire) {
    if (!this.ctx) return;
    if (!this.scrape) {
      const ctx = this.ctx;
      const mk = (type, f, q) => {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        src.loop = true;
        const flt = ctx.createBiquadFilter();
        flt.type = type;
        flt.frequency.value = f;
        flt.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(flt).connect(g).connect(this.master);
        src.start(0, Math.random());
        return { g, flt };
      };
      this.scrape = mk('bandpass', 1800, 1.2);
      this.squeal = mk('bandpass', 2600, 9);
    }
    const t = this.ctx.currentTime;
    this.scrape.g.gain.setTargetAtTime(Math.min(0.5, metal * 0.5), t, 0.04);
    this.scrape.flt.frequency.setTargetAtTime(1200 + metal * 2000 + Math.random() * 400, t, 0.05);
    this.squeal.g.gain.setTargetAtTime(Math.min(0.12, tire * 0.12), t, 0.03);
  }

  // What the airframe does to the ear: shudder near the stall and behind open spoilers, thuds in rough air, tyres that rumble with
  // speed and surface, a louder slipstream in a sideslip or with gear, flaps and spoilers out.
  // s: { buffet 0..1.6, shake (g), beta (rad), gs kt, onGround, paved, inside, drag 0..1 }
  feel(s) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (!this.fl) {
      const mk = (type, f, q) => { const src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain(), am = ctx.createGain(); src.buffer = this.noiseBuf; src.loop = true; flt.type = type; flt.frequency.value = f; flt.Q.value = q; g.gain.value = 0; am.gain.value = 0.6; src.connect(flt).connect(am).connect(g).connect(this.cabin); src.start(0, Math.random()); return { g, flt, am }; };
      this.fl = { body: mk('lowpass', 85, 0.9), rattle: mk('bandpass', 320, 1.1), lfo: ctx.createOscillator(), depth: ctx.createGain() };
      const { lfo, depth, body, rattle } = this.fl; lfo.frequency.value = 11; depth.gain.value = 0.4; lfo.connect(depth); depth.connect(body.am.gain); depth.connect(rattle.am.gain); lfo.start();
    }
    const f = this.fl, on = s.crashed ? 0 : s.inside ? 1 : 0.45, air = s.onGround ? 0 : 1, b = air * Math.min(1.2, s.buffet), thud = Math.min(0.5, Math.max(0, s.shake - 0.05));
    f.lfo.frequency.setTargetAtTime(9 + 4 * b + Math.random() * 2, t, 0.1);
    f.body.g.gain.setTargetAtTime(on * (b * 1.3 + air * thud * 1.6), t, 0.05);
    f.rattle.g.gain.setTargetAtTime(on * (b * 0.16 + thud * 0.22), t, 0.05);
    this.windMod.gain.setTargetAtTime(Math.min(2, 1 + 2.2 * Math.abs(s.beta) + 0.7 * s.drag), t, 0.12);
    this.rumbleF.frequency.setTargetAtTime((s.paved ? 70 : 50) + s.gs * (s.paved ? 1.1 : 0.7), t, 0.1);
    if (s.onGround && !s.crashed) this.rumble.gain.setTargetAtTime(Math.min(0.75, (s.gs / 110) * (s.paved ? 0.34 : 0.6) + Math.min(0.3, s.shake) * 1.1) * (s.gs > 1 ? 1 : 0), t, 0.05);
  }

  // One wheel meets the ground: vs = its sink rate (m/s, > 0), kt = ground speed, big = airliner. Tyre chirp, then the leg taking the load.
  wheel(vs, kt, big) {
    if (!this.ctx || vs < 0.15) return;
    const ctx = this.ctx, t = ctx.currentTime, k = Math.min(1, vs / 3.2), o = ctx.createOscillator(), g = ctx.createGain();
    if (kt > 15) this.burst(0.08 + 0.12 * k, (big ? 950 : 1500) * (0.9 + Math.random() * 0.2), (0.07 + 0.3 * k) * Math.min(1, kt / 60), 2.2);
    o.type = 'sine'; o.frequency.setValueAtTime(big ? 62 : 88, t); o.frequency.exponentialRampToValueAtTime(big ? 32 : 45, t + 0.22);
    g.gain.setValueAtTime(0.12 + 0.75 * k, t); g.gain.exponentialRampToValueAtTime(0.001, t + (big ? 0.42 : 0.3));
    o.connect(g).connect(this.cabin); o.start(t); o.stop(t + 0.45);
    if (k > 0.3) this.burst(0.16 + 0.1 * k, big ? 340 : 520, 0.32 * k, 0.9);
  }

  // ---------- jet ----------
  _startJet(ctx, noise, gain, filter) {
    const osc = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };
    // per engine: N2 compressor whine, N1 fan tone + low buzz, broadband roar (noise, lowpass opens with N1)
    this.jetEng = [-0.35, 0.35].map((pan) => {
      const out = ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1);
      if (out.pan) out.pan.value = pan;
      out.connect(this.cabin);
      const whine = osc('sine', 0), whineG = gain(0);
      whine.connect(filter('bandpass', 2400, 0.7)).connect(whineG).connect(out);
      const fan = osc('triangle', 0), fanG = gain(0);
      fan.connect(fanG).connect(out);
      const buzz = osc('sawtooth', 0), buzzG = gain(0);
      buzz.connect(filter('lowpass', 260, 0.8)).connect(buzzG).connect(out);
      const roarF = filter('lowpass', 400, 0.6), roarG = gain(0);
      noise().connect(roarF).connect(roarG).connect(out);
      return { out, whine, whineG, fan, fanG, buzz, buzzG, roarF, roarG };
    });
    // starter-generator spool-up (rising whine + air hiss)
    this.jStarter = osc('sawtooth', 120);
    this.jStarterG = gain(0);
    this.jStarter.connect(filter('bandpass', 1100, 1.5)).connect(this.jStarterG).connect(this.cabin);
    this.jStarterHiss = gain(0);
    noise().connect(filter('highpass', 2500, 0.7)).connect(this.jStarterHiss).connect(this.cabin);
    // thrust reverser roar
    this.revF = filter('bandpass', 450, 0.6);
    this.revG = gain(0);
    noise().connect(this.revF).connect(this.revG).connect(this.cabin);
    // hydraulic gear motor
    this.gearMotor = osc('sawtooth', 380);
    this.gearMotorG = gain(0);
    this.gearMotor.connect(filter('lowpass', 900, 1)).connect(this.gearMotorG).connect(this.cabin);
    // gear warning horn (steady), overspeed clacker (square edges → clicks), stick shaker (low mechanical rattle)
    this.gearHorn = osc('square', 520);
    this.gearHornG = gain(0);
    this.gearHorn.connect(filter('bandpass', 1000, 2)).connect(this.gearHornG).connect(this.master);
    this.clacker = osc('square', 9);
    this.clackerG = gain(0);
    this.clacker.connect(filter('highpass', 1800, 0.9)).connect(this.clackerG).connect(this.master);
    this.shaker = osc('square', 19);
    this.shakerG = gain(0);
    this.shaker.connect(filter('lowpass', 180, 0.9)).connect(this.shakerG).connect(this.cabin);
    this._gearPrev = null;
    this._gearMoving = false;
  }

  // Gear lock thump (also usable for doors).
  thump(v = 0.5) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(75, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.2);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.cabin);
    o.start(t);
    o.stop(t + 0.35);
    this.burst(0.12, 500, v * 0.4, 1.2);
  }

  // s: { n1: [%, %], n2: [%, %], reverse (0/1), starter, running, ias, gs, onGround, stall, flapsMoving,
  //      gearPos (0 up..1 down), gearWarn, overspeed, inside, crashed }
  _updateJet(s) {
    const t = this.ctx.currentTime, k = 0.08, dead = s.crashed;
    const n1 = s.n1 || [0, 0], n2 = s.n2 || [0, 0], inside = s.inside;
    let n1max = 0;
    this.jetEng.forEach((e, i) => {
      const a = Math.max(0, +n1[i] || 0), b = Math.max(0, +n2[i] || 0);
      n1max = Math.max(n1max, a);
      e.whine.frequency.setTargetAtTime(60 + b * 30, t, k);
      e.fan.frequency.setTargetAtTime(40 + a * 17, t, k);
      e.buzz.frequency.setTargetAtTime(18 + a * 1.3, t, k);
      const spool = clamp01(b / 55), thr = clamp01(a / 100) ** 2.5;
      e.whineG.gain.setTargetAtTime(dead ? 0 : spool * (inside ? 0.022 : 0.04), t, k);
      e.fanG.gain.setTargetAtTime(dead ? 0 : clamp01(a / 30) * (inside ? 0.012 : 0.03), t, k);
      e.buzzG.gain.setTargetAtTime(dead ? 0 : clamp01(a / 25) * (0.03 + thr * 0.06), t, k);
      e.roarF.frequency.setTargetAtTime(220 + a * 28, t, k);
      e.roarG.gain.setTargetAtTime(dead ? 0 : spool * 0.025 + thr * (inside ? 0.14 : 0.3), t, k);
    });
    const n2avg = ((+n2[0] || 0) + (+n2[1] || 0)) / 2;
    this.jStarter.frequency.setTargetAtTime(110 + n2avg * 22, t, k);
    this.jStarterG.gain.setTargetAtTime(s.starter && !dead ? 0.05 : 0, t, 0.1);
    this.jStarterHiss.gain.setTargetAtTime(s.starter && !dead ? 0.03 : 0, t, 0.2);
    const rev = s.reverse && !dead ? 1 : 0;
    this.revF.frequency.setTargetAtTime(350 + n1max * 6, t, k);
    this.revG.gain.setTargetAtTime(rev * (0.04 + clamp01(n1max / 100) ** 2 * 0.45), t, 0.15);
    // gear: motor while the gear travels, thump when it reaches a lock
    const gp = s.gearPos ?? 1;
    const moving = this._gearPrev !== null && Math.abs(gp - this._gearPrev) > 1e-6;
    if (this._gearMoving && !moving && (gp > 0.98 || gp < 0.02)) this.thump(gp > 0.5 ? 0.55 : 0.4);
    this._gearMoving = moving;
    this._gearPrev = gp;
    this.gearMotorG.gain.setTargetAtTime(moving && !dead ? 0.035 : 0, t, 0.08);
    this.gearHornG.gain.setTargetAtTime(s.gearWarn && !dead ? 0.05 : 0, t, 0.02);
    this.clackerG.gain.setTargetAtTime(s.overspeed && !dead ? 0.35 : 0, t, 0.02);
    this.shakerG.gain.setTargetAtTime(s.stall && !dead ? 0.22 : 0, t, 0.03);
    // shared: wind (jet speeds), rumble, flap actuator, cabin muffling
    this.windF.frequency.setTargetAtTime(250 + s.ias * 7, t, k);
    this.wind.gain.setTargetAtTime(Math.min(0.4, (s.ias / 260) ** 2 * 0.3) * (inside ? 0.6 : 1.2), t, k);
    if (!s.onGround || dead) this.rumble.gain.setTargetAtTime(0, t, k); // (rolling: feel())
    this.flapGain.gain.setTargetAtTime(s.flapsMoving ? 0.035 : 0, t, 0.05);
    this.cabin.frequency.setTargetAtTime(inside ? 1900 : 7000, t, 0.1);
  }

  // s: { rpm, power (0..1), running, starter, ias, gs, onGround, stall, flapsMoving, gyro (0..1), inside, crashed }
  update(s) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.jet) return this._updateJet(s);
    const t = this.ctx.currentTime, k = 0.06;
    const fire = Math.max(1, (s.rpm / 60) * 2); // 4 cylinders: 2 firings per rev
    for (const { o, h } of this.engOsc) o.frequency.setTargetAtTime(fire * h, t, k);
    this.exLfo.frequency.setTargetAtTime(fire, t, k);
    const run = s.running && !s.crashed;
    const engVol = run ? 0.1 + s.power * 0.22 : 0;
    this.engBus.gain.setTargetAtTime(engVol, t, k);
    this.engFilter.frequency.setTargetAtTime(300 + s.power * 1400 + s.rpm * 0.15, t, k);
    this.exhaust.gain.setTargetAtTime(run ? 0.05 + s.power * 0.18 : 0, t, k);
    this.prop.frequency.setTargetAtTime((s.rpm / 60) * 2, t, k);
    this.propGain.gain.setTargetAtTime(s.rpm > 100 && !s.crashed ? Math.min(0.15, s.rpm / 18000) * (s.inside ? 0.6 : 1.3) : 0, t, k);
    this.starter.frequency.setTargetAtTime(220 + s.rpm * 0.5, t, k);
    this.starterGain.gain.setTargetAtTime(s.starter ? 0.12 : 0, t, 0.03);
    this.windF.frequency.setTargetAtTime(250 + s.ias * 10, t, k);
    this.wind.gain.setTargetAtTime(Math.min(0.4, (s.ias / 130) ** 2 * 0.3) * (s.inside ? 0.7 : 1.2), t, k);
    if (!s.onGround || s.crashed) this.rumble.gain.setTargetAtTime(0, t, k); // (rolling: feel())
    this.hornGain.gain.setTargetAtTime(s.stall && !s.crashed ? 0.07 : 0, t, 0.02);
    this.flapGain.gain.setTargetAtTime(s.flapsMoving ? 0.05 : 0, t, 0.05);
    this.gyro.frequency.setTargetAtTime(2200 + s.gyro * 1800, t, 0.5);
    this.gyroGain.gain.setTargetAtTime(s.inside && s.gyro > 0.05 ? 0.004 * s.gyro : 0, t, 0.5);
    this.cabin.frequency.setTargetAtTime(s.inside ? 1800 : 6000, t, 0.1);
  }
}
