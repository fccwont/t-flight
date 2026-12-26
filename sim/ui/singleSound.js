// Sound of the light singles (Cirrus SR22, Piper Super Cub): the piston voice of sound.js with the right number of
// cylinders (firing pulses per revolution = cylinders / 2) and propeller blades. s as in Sound.update.
import { Sound } from './sound.js';

export class SingleSound extends Sound {
  constructor({ cylinders = 4, blades = 2 } = {}) { super({ jet: false }); this.pulses = cylinders / 2; this.blades = blades; }
  update(s) {
    super.update(s);
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, rps = s.rpm / 60, f = Math.max(1, rps * this.pulses);
    for (const { o, h } of this.engOsc) o.frequency.setTargetAtTime(f * h, t, 0.06);
    this.exLfo.frequency.setTargetAtTime(f, t, 0.06); this.prop.frequency.setTargetAtTime(rps * this.blades, t, 0.06);
  }
}
