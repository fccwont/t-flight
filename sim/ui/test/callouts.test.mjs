// node sim/ui/test/callouts.test.mjs : flies simple profiles through sim/ui/callouts.js with a silent audio stub
import { Callouts } from '../callouts.js';
const DUR = { 'pull-up': 1.09, 'sink-rate': 0.93 };
function run(name, { dt = 1 / 60, T, f, airbus = false, spec = { vSpeeds: { v1: 140 } } }, want, not = []) {
  const ctx = { currentTime: 0, state: 'running', createGain: () => ({ gain: {}, connect: () => ({}) }), createBufferSource() { return { connect: (g) => g, start() { ctx.live = this; this.end = ctx.currentTime + this.buffer.d; }, stop() { this.end = 0; } }; } };
  const c = new Callouts({ ctx, master: {}, muted: false }, { spec, airbus }), log = (c.voice.log = []);
  c.voice.load = () => {}; c.voice.buf = { get: (n) => ({ d: DUR[n] || 0.7 }), has: () => true };
  for (let t = 0; t < T; t += dt) { ctx.currentTime = t; if (ctx.live && t >= ctx.live.end) { const l = ctx.live; ctx.live = null; l.onended?.(); } c.update(dt, { vsi: 0, ias: 140, bank: 0, gearDown: true, flap: 1, onGround: false, stall: false, power: true, throttle: 0.4, gs: null, ...f(t) }); }
  let k = 0; for (const l of log) if (l === want[k]) k++;
  const bad = not.filter((n) => log.includes(n)), ok = k === want.length && !bad.length;
  console.log(ok ? 'ok  ' : 'FAIL', name, '→', log.join(' ')); if (!ok) process.exitCode = 1;
}
const desc = (h0, fpm, o = {}) => (t) => { const h = Math.max(0, h0 - (fpm / 60) * t); return { agl: h, alt: h, vsi: h > 0 ? -fpm : 0, onGround: h <= 0, ...o }; };
const W = ['sink-rate', 'pull-up', 'terrain', 'dont-sink', 'too-low-gear', 'too-low-flaps', 'too-low-terrain', 'glideslope', 'bank-angle', 'stall', 'v1'];
run('normal approach', { T: 260, f: desc(2700, 700) }, ['2500', '1000', '500', '400', '300', '200', '100', '50', '40', '30', '20', '10'], [...W, 'retard']);
run('ILS, Airbus', { T: 130, airbus: true, f: desc(1200, 700, { gs: 0 }) }, ['1000', '500', '400', '300', 'minimum', '100', '50', '20', 'retard'], W);
run('gear up', { T: 60, f: desc(1200, 800, { gearDown: false, flap: 0.3 }) }, ['too-low-gear']);
run('no flaps', { T: 85, f: desc(1200, 800, { flap: 0 }) }, ['too-low-flaps']);
run('steep', { T: 24, f: desc(1800, 3000) }, ['sink-rate', 'pull-up']);
run('dive', { T: 12, f: desc(2400, 5000) }, ['pull-up']);
run('low on the glide path', { T: 60, f: desc(1100, 700, { gs: 0.8 }) }, ['glideslope']);
run('mountain ahead', { T: 14, f: (t) => ({ agl: 2300 - 60 * t * 3, alt: 6000, vsi: 0, gearDown: false, flap: 0, ias: 250 }) }, ['terrain', 'pull-up']);
run('take-off', { T: 120, f: (t) => (t < 40 ? { agl: 0, alt: 0, onGround: true, ias: t * 4, throttle: 1 } : { agl: (t - 40) * 35, alt: (t - 40) * 35, vsi: 2100, ias: 170, gearDown: t < 46, flap: 0.3, throttle: 1 }) }, ['v1'], W.slice(0, -1));
run('sinks after take-off', { T: 60, f: (t) => { const h = t < 15 ? t * 30 : 450 - (t - 15) * 12; return { agl: h, alt: h, vsi: t < 15 ? 1800 : -720, ias: 170, gearDown: false, flap: 0.3, throttle: 1 }; } }, ['dont-sink'], ['too-low-gear']);
run('steep turn', { T: 20, f: (t) => ({ agl: 3000, alt: 3000, bank: Math.min(50, t * 5) }) }, ['bank-angle']);
run('stall', { T: 6, f: () => ({ agl: 3000, alt: 3000, stall: true }) }, ['stall', 'stall']);
