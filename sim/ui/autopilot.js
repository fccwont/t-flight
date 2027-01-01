// Autopilot window (KAP140 front panel) + approach assistant that flies any runway end step by step:
// direct to the final approach area → capture the extended centerline → capture a 3° glidepath (flaps and speed
// scheduled, throttle managed) → hand over at 200 ft, or with "autoland" flare, touch down, keep the centerline
// and brake to a stop.
const DEG = Math.PI / 180, FT = 3.28084, NM = 1852, KT = 1.94384;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const $ = (id) => document.getElementById(id);

const PHASE_TR = {
  DIRECT: 'Final bölgesine yöneliyor', LOC: 'Pist ekseni yakalanıyor', GS: 'Süzülüş yolunda (3°)',
  FLARE: 'Flare', ROLLOUT: 'Pistte yavaşlıyor', DONE: 'Tamamlandı',
};

// Runways a jet may use (paved, ≥ 1500 m); everything is fine for the Cessna.
export const JET_MIN_RUNWAY = 1500;
export const runwayOk = (spec, r) => !spec?.jet || (r.surface !== 'grass' && r.length >= (spec.minRunway || JET_MIN_RUNWAY));

// Approach schedule per aircraft. The C172 numbers are the original hand-tuned ones (keep them exact: the
// closed-loop tests in sim/ui/test/approach.test.mjs depend on them). The jet profile takes its speeds from
// spec.vSpeeds (Learjet 35A: 160 kt flaps 8 → 140 kt flaps 20 → Vref+5 flaps 40), lowers the gear at glidepath
// capture, uses the speedbrake only to lose excess speed before the glidepath and models slow turbine spool-up
// with a softer, more integral throttle law.
export function approachProfile(spec) {
  if (!spec?.jet) {
    return {
      jet: false, gearH: 1.3, directNm: 5, locFlapNm: 8, gsNm: 10, finalNm: 1.6, flapDeg: 30,
      ias: { direct: 90, loc: 80, gs: 75, final: 65 }, flaps: { loc: 1 / 3, gs: 2 / 3, final: 1 },
      vsDirect: [-800, 700], vsGs: [-1100, 300], flareAgl: 7, brakeBelow: 50, brake: 0.7, locK: [0.03, 0.045], trackIWin: Infinity,
      thr: { base: 0.45, kp: 0.025, ki: 0.004, iMin: -0.3, iMax: 0.6, min: 0.05, max: 1 },
      vs: { kp: 0.006, ki: 0.0012, iMin: -6, iMax: 10, min: -8, max: 12 },
    };
  }
  const v = spec.vSpeeds || {}, n = spec.flapNotches || [0, 0.2, 0.5, 1];
  const vref = v.vref ?? 125;
  const tires = Math.max(...(spec.gear || [{ pos: [0, -1.5, 0] }]).map((g) => -g.pos[1]));
  return {
    jet: true, gearH: tires, directNm: 7, locFlapNm: 10, gsNm: 12, finalNm: 3.2, flapDeg: spec.flapMaxDeg ?? 40,
    ias: { direct: 160, loc: 160, gs: 140, ...(spec.approachIas || {}), final: vref + 5 },
    flaps: spec.approachFlaps || { loc: n[1] ?? 0.2, gs: n[2] ?? 0.5, final: n[n.length - 1] ?? 1 },
    vsDirect: [-1800, 1500], vsGs: [-1400, 300], flareAgl: 9, brakeBelow: 120, brake: 0.65,
    reverse: { above: 60, power: 0.7 }, // rollout: thrust reversers (reverse lever) down to 60 kt
    // intercept angle per metre off the centerline (far / inside 2 NM): twice the airspeed needs a firmer law to be
    // established by 200 ft
    locK: [0.05, 0.07],
    trackIWin: 5, // track-error integrator only near the desired track (no wind-up in the long intercept turn)
    // flare: commanded sink rate shrinks with height (≈ −460 fpm at 30 ft → −100 fpm at touchdown)
    flareVs: (agl) => -(100 + agl * FT * 12),
    thr: { base: 0.5, kp: 0.02, ki: 0.003, iMin: -0.45, iMax: 0.45, min: 0, max: 0.95 },
    // ~2× the airspeed of the Cessna → the same pitch change gives ~2× the vertical speed: halve the VS gains
    vs: { kp: 0.0032, ki: 0.0006, iMin: -5, iMax: 9, min: -6, max: 10 },
    ...(spec.approachTune || {}), // (light twins on the jet path)
  };
}

// Jet air starts (main.js): find the pitch attitude (lift = weight on the start flight path), the stabilizer trim
// (no pitching moment) and the thrust lever (no along-path acceleration) with short trial steps of the flight model,
// so the aircraft starts stabilised hands-off in any configuration (clean cruise, flaps 20 / 40 + gear on final).
// place(pitchDeg) must put fm back into the start state (fm.reset + flaps / gear / speedbrake). Uses only the public
// systems API (sys.set('engine.throttle'), sys.update spools the engines to the new lever with fm held still).
export function trimAirStart({ fm, sys, env, place, pitch0 = 2, rounds = 3 }) {
  const c = fm.controls, h = 1 / 240, N = 24, T = N * h;
  const mass = (fm.spec.mass || 7000) + (fm.massDelta || 0);
  const thrust = () => (fm.jetThrust || []).reduce((a, b) => a + (+b || 0), 0);
  const spool = (lever) => {
    sys.set('engine.throttle', lever);
    for (let k = 0; k < 32; k++) sys.update(0.25, env);
    return thrust();
  };
  const trial = (pitch, trim) => {
    place(pitch);
    c.trim = trim;
    c.pitch = 0;
    const v0y = fm.vel[1], s0 = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]);
    for (let i = 0; i < N; i++) fm.step(h, env);
    return { az: (fm.vel[1] - v0y) / T, ax: (Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]) - s0) / T, q: fm.w[0] };
  };
  const bisect = (lo, hi, f, n = 14) => {
    for (let k = 0; k < n; k++) {
      const m = (lo + hi) / 2;
      if (f(m) > 0) hi = m;
      else lo = m;
    }
    return (lo + hi) / 2;
  };
  const fuel0 = sys.state.fuel?.totalLbs; // spooling the engines burns a little fuel: put it back afterwards
  let pitch = pitch0, trim = clamp(c.trim || 0, -1, 1);
  place(pitch);
  sys.update(1e-3, env); // (JetSystems applies its own level-flight lever here unless one was set: a good first guess)
  let lever = clamp(c.throttle || 0, 0, 1);
  for (let round = 0; round < rounds; round++) {
    pitch = bisect(-6, 14, (p) => trial(p, trim).az);
    trim = bisect(-1, 1, (t) => trial(pitch, t).q);
    const want = thrust() - mass * trial(pitch, trim).ax;
    const span = round ? 0.15 : 0.5;
    lever = bisect(clamp(lever - span, 0, 1), clamp(lever + span, 0, 1), (L) => spool(L) - want, round ? 8 : 10);
    spool(lever);
  }
  pitch = bisect(-6, 14, (p) => trial(p, trim).az);
  trim = bisect(-1, 1, (t) => trial(pitch, t).q);
  if (fuel0 != null && Math.abs((sys.state.fuel?.totalLbs ?? fuel0) - fuel0) > 0.01) sys.set('fuel.totalLbs', fuel0);
  place(pitch);
  c.trim = trim;
  c.pitch = 0;
  return { pitch, trim, lever };
}

export class ApproachAssist {
  constructor({ fm, sys, world, env, message }) {
    Object.assign(this, { fm, sys, world, env, message });
    this.active = false;
    // idle: levers back below this height in the flare (m) · roll: bank → ailerons · pitch: nose attitude → elevator, trim: how
    // fast the trim follows
    this.P = { idle: Infinity, ...approachProfile(fm.spec) };
    this.P.roll = { kp: 0.04, kd: 0.012, ...this.P.roll };
    this.P.pitch = { kp: 0.07, kd: 0.02, ki: 0.03, trim: 0.25, ...this.P.pitch };
  }

  // a: airport, ri: runway index, end: 0|1
  start(a, ri, end, autoland) {
    const p = this.world.runwayStart(a, ri, end, 0);
    const name = a.runways[ri].ends[end];
    this.rw = { a, name, th: p.pos, crs: p.heading, len: a.runways[ri].length };
    this.autoland = autoland;
    this.active = true;
    this.phase = 'DIRECT';
    this.thrI = 0;
    this.pitchI = null; // (the nose is taken over as it is)
    this.elevI = 0;
    this.trackI = 0;
    if (this.P.jet) {
      this.gearDown = (this.fm.controls.gear ?? 1) >= 0.5;
      this._speedbrake(0);
      if (this.sys.state.engine?.reverse) this.sys.set('engine.reverse', 0);
    }
    if (this.sys.readouts(this.env).ap?.on) this.sys.press('ap.AP'); // KAP140 off, we fly
    this.message(`Yaklaşma: ${a.id} pist ${name}${autoland ? ' · otomatik iniş' : ''}`, 3);
  }

  stop(reason) {
    if (!this.active) return;
    this.active = false;
    this.phase = 'OFF';
    const c = this.fm.controls;
    c.pitch = c.roll = c.yaw = 0;
    c.brake = 0;
    if (this.P.jet) {
      if (!this.fm.onGround) this._speedbrake(0);
      this._reverse(0);
    }
    if (reason) this.message(reason, 3.5, 'big');
  }

  // Jet only: gear handle (both the control and the systems' handle state, which mirror each other).
  _gear(down) {
    const c = this.fm.controls, v = down ? 1 : 0;
    if (c.gear === v && this.sys.state.gear?.handle === (down ? 'DOWN' : 'UP')) return;
    c.gear = v;
    try { this.sys.set('gear.handle', down ? 'DOWN' : 'UP'); } catch { /* systems without a gear handle */ }
  }
  _speedbrake(v) {
    if (this.fm.controls.speedbrake !== v) this.fm.controls.speedbrake = v;
  }
  _reverse(v) {
    if ((+this.sys.state.engine?.reverse || 0) !== v) this.sys.set('engine.reverse', v);
  }

  _setPhase(p, msg) {
    if (this.phase === p) return;
    this.phase = p;
    if (msg) this.message(msg, 2.5);
  }

  // Geometry relative to the runway: along = distance before the threshold, xt = metres right of centerline.
  geo() {
    const fm = this.fm, { th, crs } = this.rw, h = crs * DEG;
    const dir = [Math.sin(h), -Math.cos(h)], right = [Math.cos(h), Math.sin(h)];
    const dx = fm.pos[0] - th[0], dz = fm.pos[2] - th[2];
    const along = -(dx * dir[0] + dz * dir[1]), xt = dx * right[0] + dz * right[1];
    const gsAlt = th[1] + 15 + Math.tan(3 * DEG) * Math.max(0, along);
    const agl = fm.pos[1] - this.P.gearH - this.world.groundAt(fm.pos[0], fm.pos[2]).height;
    const vx = fm.vel[0], vz = fm.vel[2], gs = Math.hypot(vx, vz);
    const track = gs > 3 ? Math.atan2(vx, -vz) / DEG : null;
    return { dir, right, along, xt, gsAlt, agl, gs, track };
  }

  // Heavier than it may land: faster, as the lift needs it, but not faster than the flaps bear.
  speeds() {
    const fm = this.fm, S = fm.spec, v = this.P.ias;
    const more = S.mlw ? Math.sqrt(Math.max(1, (S.mass + (fm.massDelta || 0)) / S.mlw)) : 1;
    if (more < 1.01) return v;
    const bear = S.vSpeeds?.vfe?.length ? S.vSpeeds.vfe.at(-1) - 5 : Infinity;
    return { direct: v.direct * more, loc: v.loc * more, gs: Math.min(v.gs * more, Math.max(bear, v.gs)), final: Math.min(v.final * more, Math.max(bear, v.final)) };
  }

  // Called every frame after the pilot's controls were read (we override them).
  update(dt, r) {
    if (!this.active || dt <= 0) return;
    const fm = this.fm, c = fm.controls, g = this.geo(), { th, crs } = this.rw, P = this.P;
    if (fm.crashed) return this.stop();
    const hdg = r.trueHeading ?? r.heading, pitch = r.truePitch ?? r.pitch, bank = r.trueBank ?? r.bank;
    const vsFpm = fm.vel[1] * 196.85, alt = fm.pos[1];
    const ias = this.speeds();
    let bankCmd = 0, vsCmd = 0, iasT = ias.direct, flaps = 0, thrOverride = null, pitchHold = null, yaw = 0, brake = 0;
    const tail = fm.spec.gear[0].pos[2] > 0; // a tail wheel

    // ---------- lateral ----------
    let desiredTrack;
    if (this.phase === 'DIRECT') {
      // head for a point 5 NM (jet: 7 NM) out on the extended centerline; join the centerline earlier if well placed
      const W = [th[0] - g.dir[0] * P.directNm * NM, th[2] - g.dir[1] * P.directNm * NM];
      desiredTrack = Math.atan2(W[0] - fm.pos[0], -(W[1] - fm.pos[2])) / DEG;
      const dW = Math.hypot(W[0] - fm.pos[0], W[1] - fm.pos[2]);
      const converging = Math.abs(wrap180(hdg - crs)) < 100;
      if (dW < 1200 || (g.along > 2.5 * NM && Math.abs(g.xt) < 2.5 * NM && converging)) this._setPhase('LOC', 'Pist ekseni (final kursu) yakalanıyor');
    }
    if (this.phase === 'LOC' || this.phase === 'GS') {
      // intercept law: the further off the centerline, the steeper the intercept angle (max 35°)
      const k = g.along < 2 * NM ? P.locK[1] : P.locK[0];
      desiredTrack = crs - clamp(g.xt * k, -35, 35);
      if (g.along < -300 && !fm.onGround && this.phase !== 'FLARE') return this.stop('Yaklaşma kaçırıldı — pist geçildi. Kontrol sende.');
    }
    if (desiredTrack !== undefined) {
      const trackNow = g.track ?? hdg;
      const err = wrap180(desiredTrack - trackNow);
      if (Math.abs(err) < P.trackIWin) this.trackI = clamp(this.trackI + err * dt * 0.02, -8, 8);
      const maxBank = g.agl < 150 ? 10 : 25;
      bankCmd = clamp(err * 1.6 + this.trackI, -maxBank, maxBank);
    }

    // ---------- vertical & configuration ----------
    // cruise/intercept altitude: 2000 ft above the field, and at least 1000 ft above terrain ahead
    let safe = th[1] + 2000 / FT;
    for (const d of [0, 1500, 3000]) {
      const t = this.world.terrainHeight(fm.pos[0] + Math.sin(hdg * DEG) * d, fm.pos[2] - Math.cos(hdg * DEG) * d);
      safe = Math.max(safe, t + 1000 / FT);
    }
    if (this.phase === 'DIRECT' || this.phase === 'LOC') {
      vsCmd = clamp((safe - alt) * FT * 2.5, P.vsDirect[0], P.vsDirect[1]);
      flaps = g.along < P.locFlapNm * NM && this.phase === 'LOC' ? P.flaps.loc : 0;
      iasT = flaps ? ias.loc : ias.direct;
      if (this.phase === 'LOC' && g.along < P.gsNm * NM && Math.abs(g.xt) < 600 && alt >= g.gsAlt - 15)
        this._setPhase('GS', P.jet ? 'Süzülüş yolu yakalandı — iniş takımı aşağı, flap 20' : 'Süzülüş yolu yakalandı — alçalma başladı, flap 20');
    }
    if (this.phase === 'GS') {
      const base = -g.gs * Math.tan(3 * DEG) * 196.85;
      vsCmd = clamp(base + clamp((g.gsAlt - alt) * FT * 4, -500, 500), P.vsGs[0], P.vsGs[1]);
      const fin = g.along < P.finalNm * NM;
      flaps = fin ? P.flaps.final : P.flaps.gs;
      iasT = fin ? ias.final : ias.gs;
      if (g.agl < 200 / FT) {
        if (!this.autoland) return this.stop('MİNİMUMS (200 ft) — kontrol sende, iniş senin!');
        if (Math.abs(g.xt) > 25) return this.stop('Eksen dışında — otomatik iniş iptal, kontrol sende');
      }
      if (this.autoland && g.agl < P.flareAgl) this._setPhase('FLARE', 'Flare');
    }
    if (this.phase === 'FLARE') {
      flaps = P.flaps.final;
      iasT = ias.final;
      if (g.agl < P.idle) thrOverride = 0;
      if (P.jet) vsCmd = P.flareVs(Math.max(0, g.agl)); // sink-rate flare through the normal VS → pitch loop
      else pitchHold = clamp(3 + (7 - g.agl) * 0.6, 3, 7);
      // wing-low: bank into the crosswind to stop the sideways drift while the rudder aligns the nose
      const vr = this.fm.vel[0] * g.right[0] + this.fm.vel[2] * g.right[1];
      bankCmd = clamp(-(g.xt * 0.4 + vr * 2.2), -8, 8);
      yaw = clamp(wrap180(crs - hdg) * 0.06, -0.6, 0.6); // de-crab
      if (fm.onGround) this._setPhase('ROLLOUT', 'Yere temas — pistte yavaşlıyor');
    }
    if (this.phase === 'ROLLOUT') {
      flaps = P.flaps.final;
      thrOverride = 0;
      pitchHold = pitch;
      // (a tail wheel wants quick feet)
      yaw = clamp(wrap180(crs - hdg) * 0.08 - g.xt * 0.03 + (tail ? (fm.w[1] / DEG) * 0.08 : 0), -1, 1);
      bankCmd = 0;
      brake = r.ias < P.brakeBelow ? P.brake : 0;
      const need = (g.gs * g.gs) / (2 * Math.max(60, this.rw.len + g.along - 200)); // m/s² to stand before the end of the runway
      if (need > 1.6 && r.ias < 190) brake = Math.max(brake, clamp(need / 3, 0.5, 1));
      if (g.gs < 1.5) {
        c.parkingBrake = true;
        c.flaps = 0;
        if (P.jet) { this._speedbrake(0); this._reverse(0); }
        this.phase = 'DONE';
        return this.stop('İniş tamamlandı. Park freni çekildi.');
      }
    }

    // ---------- jet: gear & speedbrake ----------
    if (P.jet) {
      // gear down at glidepath capture (or whenever low), and never retracted by the assistant
      if (this.phase === 'GS' || this.phase === 'FLARE' || this.phase === 'ROLLOUT' || g.agl < 1000 / FT) this.gearDown = true;
      if (this.gearDown) this._gear(true);
      // speedbrake: only to bleed off excess speed before the glidepath; retracted on the glidepath,
      // deployed again on the runway (lift dump)
      if (this.phase === 'ROLLOUT') {
        this._speedbrake(1);
        this._reverse(fm.onGround && r.ias > P.reverse.above ? P.reverse.power : 0);
      } else if (this.phase === 'DIRECT' || this.phase === 'LOC') {
        if (r.ias > iasT + 15) this._speedbrake(1);
        else if (r.ias < iasT + 4) this._speedbrake(0);
      } else this._speedbrake(0);
    }

    // ---------- inner loops ----------
    // roll: bank error → ailerons, damped by roll rate (fm.w[2] > 0 = rolling left)
    const p = -fm.w[2] / DEG;
    let roll = clamp((bankCmd - bank) * P.roll.kp - p * P.roll.kd, -0.7, 0.7);
    // pitch: vertical speed → pitch attitude → elevator (with auto-trim, like a servo with trim follow-up)
    let pitchCmd;
    const V = P.vs;
    if (pitchHold !== null) pitchCmd = pitchHold;
    else {
      this.pitchI ??= pitch;
      this.pitchI = clamp(this.pitchI + (vsCmd - vsFpm) * V.ki * dt, V.iMin, V.iMax);
      pitchCmd = clamp(this.pitchI + (vsCmd - vsFpm) * V.kp, V.min, V.max);
    }
    const q = fm.w[0] / DEG;
    this.elevI = clamp(this.elevI + (pitchCmd - pitch) * P.pitch.ki * dt, -0.5, 0.5);
    let elev = (pitchCmd - pitch) * P.pitch.kp - q * P.pitch.kd + this.elevI;
    if (this.phase === 'ROLLOUT') {
      if (tail) elev = 0.9 * smooth(P.ias.final, P.ias.final * 0.6, r.ias) - c.trim; // the stick back holds the tail wheel down
      else if (!P.jet || fm.gearState[0].contact) elev = 0;
      else {
        // the nose comes down slowly (a long delta falls on its nose wheel and bends the leg)
        const miss = -clamp(0.25 * (pitch + 3), 0.8, 2) - q;
        this.elevI = clamp(this.elevI + miss * 0.15 * dt, -0.8, 0.8);
        elev = miss * 0.12 + this.elevI;
      }
    }
    const total = clamp(elev + c.trim, -1, 1);
    c.trim = clamp(c.trim + clamp(total - c.trim, -1, 1) * P.pitch.trim * dt, -1, 1);
    c.pitch = clamp(total - c.trim, -1, 1);
    c.roll = fm.onGround ? 0 : roll;
    c.yaw = yaw;
    c.brake = brake;
    // speed: throttle PI
    if (thrOverride !== null) c.throttle = thrOverride;
    else {
      const e = iasT - r.ias, T = P.thr;
      this.thrI = clamp(this.thrI + e * T.ki * dt, T.iMin, T.iMax);
      c.throttle = clamp(T.base + e * T.kp + this.thrI, T.min, T.max);
    }
    this.sys.set('engine.throttle', c.throttle);
    if (Math.abs(c.flaps - flaps) > 0.01) c.flaps = flaps;
    this.status = { ...g, iasT, flaps, bankCmd, vsCmd };
  }
}

// ---------- window ----------
export class AutopilotWindow {
  constructor({ sys, fm, world, env, assist, sound }) {
    Object.assign(this, { sys, fm, world, env, assist, sound });
    const ends = [];
    // (the jet only gets runways it can use: paved, ≥ 1500 m)
    world.airports.forEach((a) => a.runways.forEach((r, ri) => runwayOk(fm.spec, r) && r.ends.forEach((n, end) => ends.push({ a, ri, end, label: `${a.id} · pist ${n} (${r.surface === 'grass' ? 'çim' : Math.round(r.length) + ' m'})` }))));
    this.ends = ends;
    $('apwin-body').innerHTML = `
      <div class="ap-lcd" id="ap-lcd">AP OFF</div>
      <div class="ap-btns">
        ${['AP', 'HDG', 'NAV', 'APR', 'REV', 'ALT', 'UP', 'DN', 'ARM'].map((b) => `<button data-ap="${b}">${b}</button>`).join('')}
      </div>
      <div class="ap-row"><span>Heading bug</span><button data-adj="hdg:-10">«</button><button data-adj="hdg:-1">‹</button><b id="ap-hdg">000°</b><button data-adj="hdg:1">›</button><button data-adj="hdg:10">»</button><button data-adj="hdg:sync" title="Mevcut başa eşitle">⟲</button></div>
      <div class="ap-row"><span>İrtifa hedefi</span><button data-adj="alt:-1000">«</button><button data-adj="alt:-100">‹</button><b id="ap-alt">3000 ft</b><button data-adj="alt:100">›</button><button data-adj="alt:1000">»</button><button data-adj="alt:sync" title="Mevcut irtifaya eşitle">⟲</button></div>
      <div class="ap-row vs"><span>Dikey hız</span><button data-adj="vs:-100">‹</button><b id="ap-vs">0 fpm</b><button data-adj="vs:100">›</button></div>
      <p class="ap-hint">AP: kanatları düz tutar + dikey hız · HDG: heading bug'ı izler · ALT: irtifayı tutar · ARM: hedef irtifada otomatik ALT · NAV: VOR · APR: ILS (yerelleştirici + süzülüş)</p>
      <h4>Yaklaşma asistanı (pist hizalama)</h4>
      <select id="ap-rwy"></select>
      <label class="ap-chk"><input type="checkbox" id="ap-autoland" /> Otomatik iniş (flare, yere koyma, fren)</label>
      <div class="ap-row2"><button class="btn primary" id="ap-go">Yaklaşmayı başlat</button><button class="btn" id="ap-stop">İptal</button></div>
      <div id="ap-status" class="ap-status"></div>`;
    const sel = $('ap-rwy');
    ends.forEach((e, i) => sel.add(new Option(e.label, i)));
    $('apwin-body').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      sound?.click();
      const st = sys.state;
      if (b.dataset.ap) {
        if (b.dataset.ap === 'AP' && assist.active) assist.stop('Yaklaşma asistanı kapatıldı');
        sys.press('ap.' + b.dataset.ap);
      } else if (b.dataset.adj) {
        const [k, v] = b.dataset.adj.split(':');
        const r = sys.readouts(env);
        if (k === 'hdg') sys.set('ap.hdgBug', v === 'sync' ? Math.round(r.heading) : (((st.ap.hdgBug + +v) % 360) + 360) % 360);
        if (k === 'alt') sys.set('ap.altTarget', v === 'sync' ? Math.round(r.altitude / 100) * 100 : st.ap.altTarget + +v);
        if (k === 'vs') sys.set('ap.vsTarget', st.ap.vsTarget + +v);
      }
    });
    $('ap-go').onclick = () => {
      const e = ends[+sel.value];
      assist.start(e.a, e.ri, e.end, $('ap-autoland').checked);
    };
    $('ap-stop').onclick = () => assist.stop('Yaklaşma asistanı kapatıldı');
    this._t = 1;
  }

  // Preselect the runway end most aligned with the wind / closest when opening.
  preselect() {
    const fm = this.fm;
    let best = 0, bd = Infinity;
    this.ends.forEach((e, i) => {
      const p = this.world.runwayStart(e.a, e.ri, e.end, 0).pos;
      const d = Math.hypot(p[0] - fm.pos[0], p[2] - fm.pos[2]);
      if (d < bd) { bd = d; best = i; }
    });
    $('ap-rwy').value = best;
  }

  update(dt, r, visible) {
    if (!visible || (this._t += dt) < 0.15) return;
    this._t = 0;
    const st = this.sys.state, ap = r.ap || {};
    const lcd = ap.powered === false ? '' : ap.on ? (ap.display || `${ap.lateral} ${ap.vertical}`) : 'AP OFF';
    $('ap-lcd').textContent = lcd || '— güç yok —';
    $('ap-lcd').classList.toggle('on', !!ap.on);
    for (const b of document.querySelectorAll('[data-ap]')) {
      const m = b.dataset.ap;
      b.classList.toggle('on', !!ap.on && (m === 'AP' || ap.lateral === m || ap.vertical === m || (ap.armed || []).includes(m) || (m === 'ARM' && (ap.armed || []).includes('ALT'))));
    }
    $('ap-hdg').textContent = String(Math.round(st.ap.hdgBug) % 360).padStart(3, '0') + '°';
    $('ap-alt').textContent = `${st.ap.altTarget} ft`;
    $('ap-vs').textContent = `${st.ap.vsTarget > 0 ? '+' : ''}${st.ap.vsTarget} fpm`;
    const A = this.assist;
    if (!A.active) { $('ap-status').innerHTML = A.phase === 'DONE' ? 'Son yaklaşma: iniş tamamlandı.' : '<span class="dim">Kapalı</span>'; return; }
    const s = A.status || {};
    const dev = (s.gsAlt != null) ? Math.round((this.fm.pos[1] - s.gsAlt) * FT) : 0;
    $('ap-status').innerHTML =
      `<b>${PHASE_TR[A.phase] || A.phase}</b> · ${A.rw.a.id} ${A.rw.name}<br>` +
      `Piste ${((s.along || 0) / NM).toFixed(1)} NM · eksenden ${Math.abs(Math.round(s.xt || 0))} m ${(s.xt || 0) > 0 ? 'sağda' : 'solda'}<br>` +
      (A.phase === 'GS' ? `Süzülüş yolu ${dev > 0 ? '+' : ''}${dev} ft · ` : '') +
      `Hedef ${s.iasT ?? '-'} kt · flap ${Math.round((s.flaps || 0) * A.P.flapDeg)}°` +
      (A.P.jet ? ` · takım ${(this.fm.controls.gear ?? 1) >= 0.5 ? 'aşağı' : 'yukarı'}${this.fm.controls.speedbrake > 0.05 ? ' · spoiler' : ''}` : '') +
      ` · ${Math.round((s.agl || 0) * FT)} ft AGL`;
  }
}

export { KT };
