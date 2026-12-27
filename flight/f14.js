// Grumman F-14B Tomcat flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: gives
// window.FS.F14. Flown through sim/f22/fcs.js, engines in sim/f22/engine.js (2x F110-GE-400).
//
// Real aircraft: length 19.10 m, span 19.55 m (20 deg) / 11.65 m (68 deg), height 4.88 m, wing 565 ft^2 = 52.49 m^2,
// empty 19100 kg, internal fuel 7350 kg, MTOW 33720 kg, F110-GE-400 74.7 kN dry / 120.5 kN with afterburner, Mach 2.34,
// 7.5 g (6.5 g in fleet service). Masses, inertia, lift / drag curves (AFWAL-TR-80-3141, NASA TM-X-62306), flap increments
// and the wing sweep programme are those of the JSBSim files of the FlightGear F-14B (GPL-2.0-or-later, Richard Harrison).
//
// Geometry from the outside model (assets/models/f14.glb): body = model - (0, -1.0, 1.4). Legs hanging free: nose tire bottom
// at model y -3.23, mains -3.29; they give way by up to 0.34 / 0.3 m.
//
// Swing wing: fdm.js knows fixed surfaces only, but it reads position, aspect ratio, sweep, zero-lift coefficient and drag of
// fm.surfaces every step. FS.F14.attach(fm) moves the wing (fm.sweep, degrees) and writes these values before every step:
// lift curve and drag polar for the present sweep, angle of attack and Mach number, centre of lift, spoiler power.
(function () {
  const FS = window.FS || (window.FS = {}), DEG = Math.PI / 180;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const lerp = (T, x) => { if (x <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, y] = T[i - 1], [b, z] = T[i]; return y + ((z - y) * (x - a)) / (b - a); } return T[T.length - 1][1]; };

  // ---- whole aircraft at 22 deg sweep, low speed, tail neutral (angle of attack in deg)
  const CL = [[0, 0.0776], [5, 0.5813], [10, 1.0129], [15, 1.2789], [20, 1.6032], [25, 1.7744], [30, 1.9271], [35, 1.9301], [40, 1.7718], [45, 1.669], [55, 1.4274]];
  // share of that lift left at 50 / 58 / 68 deg (68: carried on)
  const F50 = [[0, 0.791], [10, 0.829], [15, 0.94], [20, 0.961], [25, 0.965], [30, 1]], F58 = [[0, 0.654], [10, 0.701], [15, 0.84], [20, 0.911], [25, 0.95], [30, 0.955]], F68 = [[0, 0.55], [10, 0.6], [15, 0.72], [20, 0.82], [25, 0.88], [30, 0.9]];
  // drag due to lift = CL tan(alpha) x ETA(alpha)
  const ETA = [[0, 0.5], [2, 0.5], [5, 0.65], [10, 0.8], [15, 0.937], [20, 0.95], [30, 0.98]];
  // spoiler power with the sweep (locked down from 57 deg on)
  const SPL = [[22, 1], [35, 0.88], [45, 0.76], [55, 0.62], [57.5, 0]];
  const share = (L, a) => { const x = [1, lerp(F50, a), lerp(F58, a), lerp(F68, a)], s = [22, 50, 58, 68]; if (L <= 22) return 1; for (let i = 1; i < 4; i++) if (L <= s[i]) return x[i - 1] + ((x[i] - x[i - 1]) * (L - s[i - 1])) / (s[i] - s[i - 1]); return x[3]; };

  const SREF = 52.49, AP = 34, AB = 28; // reference area; panels, body + gloves (both sides together)
  // body and gloves alone (own area): nearly linear, vortex lift up to 35 deg
  const CLB = [[0, 0], [5, 0.22], [10, 0.5], [15, 0.82], [20, 1.16], [25, 1.45], [30, 1.66], [35, 1.72], [45, 1.5], [60, 1.1]];
  const PIV = [2.615, -0.153], AC20 = [5.6, 0.83]; // wing pivot; centre of lift of a panel at 20 deg (x, z)

  // CADC wing programme: degrees for Mach and altitude (ft)
  function program(M, h) { const m1 = 0.711 - 0.079 * clamp((h - 14000) / 6000, 0, 1); return M <= 0.448 ? 20 : M <= m1 ? 20 + (M - 0.448) / (m1 - 0.448) : M < 0.913 ? 21 + (47 * (M - m1)) / (0.913 - m1) : 68; }

  function slopeK(AR, sw, M) { // the compressibility factor of fdm.js
    const t2 = Math.tan(sw * DEG) ** 2, b2 = Math.max(1 - M * M, 0.1); let k = (2 + Math.sqrt(AR * AR * (1 + t2) + 4)) / (2 + Math.sqrt(AR * AR * (b2 + t2) + 4));
    if (M > 1) k = Math.min(k, 4 / Math.sqrt(Math.max(M * M - 1, 0.05)) / ((2 * Math.PI * AR) / (AR + 2))); return k;
  }

  function wing(fm, dt) {
    const w = fm.f14, M = fm.mach || 0, air = !fm.onGround, h = fm.pos[1] * 3.28084, v = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]);
    // ---- where the wing is to go: programme; pilot's lever only further aft; flaps or wheels out: forward; parked with engines off: oversweep (75 deg)
    // flap handle of the cockpit (null = with the wheels); blown back above 285 kt
    if (fm.gearPos !== w.gp0) { if (fm.gearPos === 0 || fm.gearPos === 1) fm.flapMan = null; w.gp0 = fm.gearPos; } if (fm.flapMan != null) fm.controls.flaps = fm.flapMan && v * Math.sqrt(Math.exp(-h / 34000)) < 146 ? 1 : 0;
    let to = program(M, h); if (fm.sweepMan != null && air) to = Math.max(to, clamp(fm.sweepMan, 20, 68)); if (fm.flap > 0.05 || fm.gearPos > 0.05) to = 20;
    const park = !air && v < 1 && fm.engineRunning === false; if (air || v > 3) w.fold = undefined; if (w.fold ?? park) to = 75; if (w.force != null) to = w.force;
    if (w.snap) { w.sweep = to; w.snap = false; } else if (fm.hydraulics !== false || !air) w.sweep += clamp(to - w.sweep, -9 * dt, 9 * dt);
    const L = (fm.sweep = w.sweep), LA = Math.min(L, 68); fm.sweepCmd = to;
    // manoeuvre flaps and slats: out with the angle of attack below about M 0.85, wing forward of 50 deg
    const a0 = fm.alpha / DEG || 0, man = air && !(fm.flap > 0.05) && LA < 50 ? smooth(7, 11, a0) * (1 - smooth(0.78, 0.88, M)) : 0; w.man += clamp(man - w.man, -0.8 * dt, 0.8 * dt); fm.manFlap = w.man;
    // ---- panel: centre of lift moves aft and inboard (half of the pure rotation: gloves and body take over lift)
    const r = (LA - 20) * DEG, dx = AC20[0] - PIV[0], dz = AC20[1] - PIV[1], px = PIV[0] + dx * Math.cos(r) - dz * Math.sin(r), pz = PIV[1] + dz * Math.cos(r) + dx * Math.sin(r), z = AC20[1] + (pz - AC20[1]) * 0.5;
    const ar = 8.2 * Math.cos(r) ** 2.2, k = slopeK(ar, LA, M), s0 = (2 * Math.PI * ar) / (ar + 2), kb = slopeK(2.5, 60, M), sb = (2 * Math.PI * 2.5) / 4.5, spl = lerp(SPL, LA), cd0p = 0.0068 + 0.0008 * w.man;
    for (const s of w.P) {
      const a = clamp(s.alpha || 0, -0.9, 0.9), A = Math.abs(a) / DEG, sg = a < 0 ? -1 : 1, tot = lerp(CL, A) * share(LA, A) * SREF, body = lerp(CLB, A) * AB, tail = w.tail * A * (1 - 0.3 * smooth(10, 25, A));
      let c = (tot - body - tail) / AP; if (sg < 0) c = -0.85 * c + 0.12; // inverted: cambered the wrong way
      const km = k + (1 - k) * smooth(9, 20, A); c = c * km + 0.13 * w.man * sg;
      s.pos[0] = s.side * px; s.pos[2] = z; s.AR = ar; s.sweep = LA; s.cl0 = c - s0 * k * a; s.stall = 44; s.aileron = -s.side * 0.95 * spl;
      const cl = s.cl || 0, di = Math.abs(c * Math.tan(a)) * lerp(ETA, A) * (1 - 0.22 * w.man); s.cd0 = cd0p + di - (cl * cl) / (Math.PI * 0.78 * ar) + (fm.flap > 0.01 ? 0.03 * fm.flap : 0);
    }
    for (const s of w.B) {
      const a = clamp(s.alpha || 0, -0.9, 0.9), A = Math.abs(a) / DEG, sg = a < 0 ? -1 : 1, km = kb + (1 - kb) * smooth(9, 20, A), c = sg * lerp(CLB, A) * km; s.cl0 = c - sb * kb * a; s.stall = 50;
      const cl = s.cl || 0; s.cd0 = 0.0048 + Math.abs(c * Math.tan(a)) * lerp(ETA, A) * (1 - 0.15 * w.man) - (cl * cl) / (Math.PI * 0.78 * 2.5);
    }
    // wing left forward at high speed: wave drag of the thick forward wing
    fm.extraCdA = SREF * 0.05 * smooth(0.8, 1.02, M) * clamp((60 - LA) / 40, 0, 1);
  }

  function attach(fm) {
    if (fm.f14) return fm; const S = fm.surfaces; for (const s of S) s.pos = [...s.pos];
    fm.f14 = { sweep: 20, man: 0, snap: true, force: null, tail: FS.F14.tailLift, P: S.filter((s) => s.f14 === 'panel'), B: S.filter((s) => s.f14 === 'body') }; fm.sweep = 20; fm.sweepMan = null; fm.flapMan = null; fm.manFlap = 0;
    const step = fm.step, reset = fm.reset; fm.step = function (dt, env) { wing(this, dt); return step.call(this, dt, env); }; fm.reset = function (...a) { const r = reset.apply(this, a); this.f14.snap = true; this.f14.man = 0; this.f14.fold = undefined; this.flapMan = null; this.sweepMan = null; return r; };
    // Shift+W: in the air swept back / automatic, standing still folded for the hangar deck (75 deg) / open. Returns the message
    fm.wingKey = function () {
      const w = this.f14, v = Math.hypot(this.vel[0], this.vel[1], this.vel[2]);
      if (this.onGround) { if (v > 2) return 'Kanatlar yerde yalnız dururken katlanır'; w.fold = !(w.fold ?? this.engineRunning === false); return w.fold ? 'Kanatlar katlanıyor (75°, park)' : 'Kanatlar açılıyor (20°)'; }
      if (this.flap > 0.05 || this.gearPos > 0.05) return 'Takım veya flap açıkken kanatlar açık kalır';
      this.sweepMan = this.sweepMan == null ? 68 : null; return this.sweepMan == null ? 'Kanat açısı OTOMATİK' : 'Kanatlar GERİDE (68°)';
    };
    return fm;
  }

  FS.F14 = {
    name: 'F-14B Tomcat',
    jet: true, attach, sweepProgram: program, tailLift: 0.72,
    // empty 19100 + crew 200 + 2 IR + 6 radar missiles, pallets, pylons, gun ammunition 2700 + fuel 4500 kg
    mass: 26500,
    emptyMass: 19100, mtow: 33720, maxFuel: 7350, fuelRef: 4500,
    inertia: [305900, 386400, 79900], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-1.485, -0.2, 5.6], maxThrust: 120500 },
      { name: 'right', pos: [1.485, -0.2, 5.6], maxThrust: 120500 },
    ],
    engineData: {
      count: 2, idle: 3600, mil: 74700, max: 120500,
      ramDry: [[0, 1], [0.4, 0.96], [0.9, 1.05], [1.2, 1.1], [1.6, 1.12], [2.4, 0.95]],
      ramAB: [[0, 1], [0.4, 1.0], [0.9, 1.17], [1.2, 1.36], [1.6, 1.7], [2.0, 2.24], [2.4, 2.85]],
      t2Limit: 456,
      apuName: 'MARŞ HAVASI', // no starter turbine on board: air from the deck cart
    },
    fcs: { alphaMax: 27, onSpeed: 10.5, gMax: 7.5, gMin: -2.4, pMax: 180, lift: 4.2, gainPitch: 1.5 },
    maxRPM: 2700,
    flapNotches: [0, 1], flapMaxDeg: 35, flapTime: 4.5,
    // slats 17 deg, main and auxiliary flaps 35 deg
    flapEffect: { cl: 0.99, stall: 0, cm: 0.02, cd: 0.14 },
    // plates above and below the tail between the nozzles, 60 deg
    speedbrake: { cd: 0.26, liftDump: 0, cm: 0, time: 2.0 },
    gearTransit: 7, gearRetractRise: 0.7,
    gearCdA: 0.95, doorCdA: 0.35, gearDragPos: [0, -1.3, 0],
    stabTrim: 0,
    mach: { mcr: 0.9, tuck: 0, stall: 0, wave: { mdd: 0.9, mPeak: 1.12, peak: 0.031, sup: 0.26 } },
    downwashAR: 5.5,
    munk: [15, 18],
    ref: { area: SREF, chord: 2.99, span: 19.5 },
    rateDamp: [-9, -0.06, -0.022],
    groundEffect: { h: 1.7, span: 17 },
    steer: { deg: 55, v0: 4, v1: 40, g: 0.35 }, // (wide gear: 0.35 g tracked best in _dbg/jets/roll.mjs)
    vSpeeds: { vs: 108, vref: 130, vr: 135, vlo: 280, vle: 280, vmo: 780, mmo: 2.34 },
    restHeight: 2.13,
    pilotEye: [0, 1.35, -6.7],
    surfaces: [
      // [0] and [2] = wing panels (fm.alpha): flaps, spoilers as roll surfaces. 'body': gloves + the flat body between the engines
      { name: 'wingLI', f14: 'panel', part: 'leftWingOuter', pos: [-5.6, 0.36, 0.83], side: -1, area: AP / 2, chord: 2.7, AR: 8.2, cl0: 0.08, cm0: 0, cd0: 0.007, stall: 44, incidence: 0, dihedral: 1.5, sweep: 20, flap: true, aileron: 0.95 },
      { name: 'wingLO', f14: 'body', part: 'leftWingInner', pos: [-1.7, 0.0, -2.3], side: -1, area: AB / 2, chord: 7.0, AR: 2.5, cl0: 0, cm0: 0, cd0: 0.005, stall: 50, incidence: 0, dihedral: 0, sweep: 60 },
      { name: 'wingRI', f14: 'panel', part: 'rightWingOuter', pos: [5.6, 0.36, 0.83], side: 1, area: AP / 2, chord: 2.7, AR: 8.2, cl0: 0.08, cm0: 0, cd0: 0.007, stall: 44, incidence: 0, dihedral: 1.5, sweep: 20, flap: true, aileron: -0.95 },
      { name: 'wingRO', f14: 'body', part: 'rightWingInner', pos: [1.7, 0.0, -2.3], side: 1, area: AB / 2, chord: 7.0, AR: 2.5, cl0: 0, cm0: 0, cd0: 0.005, stall: 50, incidence: 0, dihedral: 0, sweep: 60 },
      { name: 'hstabL', part: 'hstab', pos: [-3.2, -0.2, 5.75], side: 0, area: 6.5, chord: 2.5, AR: 2.4, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 51, elevator: 1.3, downwash: 0.45, aileron: 1.5 },
      { name: 'hstabR', part: 'hstab', pos: [3.2, -0.2, 5.75], side: 0, area: 6.5, chord: 2.5, AR: 2.4, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 51, elevator: 1.3, downwash: 0.45, aileron: -1.5 },
      // two fins + ventral fins
      { name: 'vstab', part: 'vstab', pos: [0, 1.5, 5.8], side: 0, vertical: true, area: 12.5, chord: 2.6, AR: 1.4, cl0: 0, cm0: 0, cd0: 0.006, stall: 26, incidence: 0, sweep: 47, rudder: 0.8, spoiler: true },
    ],
    fuselageCdA: [10, 8, 0.74],
    fuselagePos: [0, 0, -1.0],
    gear: [
      // nose strut made for catapult shots and traps (as the F-22 of this game)
      { name: 'nose', pos: [0, -2.23, -5.975], k: 300000, c: 30000, steer: true, radius: 0.285, wheelI: 0.9,
        oleo: { tireK: 2.6e6, preload: 19000, stroke: 0.34, gamma: 1.3, cc: [42000, 60000], cr: [80000, 45000], kBottom: 1.4e7 },
        limit: [2600000, 3600000], rise: 0.15, fStatic: 37000, stub: [0, -1.0, -6.0] },
      { name: 'left', pos: [-2.465, -2.29, 0.955], k: 900000, c: 66000, brake: true, radius: 0.455, wheelI: 7, brakeTorque: 27000,
        oleo: { tireK: 4.5e6, preload: 80000, stroke: 0.52, gamma: 1.3, cc: [22000, 17000], cr: [92000, 48000], kBottom: 1.2e7 },
        limit: [1150000, 1700000], rise: 0.2, fStatic: 112000, stub: [-2.3, -0.9, 0.955] },
      { name: 'right', pos: [2.465, -2.29, 0.955], k: 900000, c: 66000, brake: true, radius: 0.455, wheelI: 7, brakeTorque: 27000,
        oleo: { tireK: 4.5e6, preload: 80000, stroke: 0.52, gamma: 1.3, cc: [22000, 17000], cr: [92000, 48000], kBottom: 1.2e7 },
        limit: [1150000, 1700000], rise: 0.2, fStatic: 112000, stub: [2.3, -0.9, 0.955] },
    ],
    tireFnMax: 2.6e6,
    fuselageCap: [5e6, 2.5e8],
    fireImpact: 3.6e6,
    wingLoad: [8.6, -4.0, 11.5, -5.5],
    parts: {
      leftWingInner: { mass: 1000, pivot: [-1.6, 0.2, -0.2], centroid: [-2.4, 0.3, -0.6], bounds: [[-3.4, -0.2, -3.6], [-1.6, 0.6, 2.6]], cap: 260000, fcap: 5e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 1100, pivot: [-2.6, 0.36, -0.15], centroid: [-5.2, 0.4, 1.3], bounds: [[-9.7, 0.2, -0.6], [-2.4, 0.7, 4.0]], cap: 200000, fcap: 3.6e6 },
      rightWingInner: { mass: 1000, pivot: [1.6, 0.2, -0.2], centroid: [2.4, 0.3, -0.6], bounds: [[1.6, -0.2, -3.6], [3.4, 0.6, 2.6]], cap: 260000, fcap: 5e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 1100, pivot: [2.6, 0.36, -0.15], centroid: [5.2, 0.4, 1.3], bounds: [[2.4, 0.2, -0.6], [9.7, 0.7, 4.0]], cap: 200000, fcap: 3.6e6 },
      hstab: { mass: 420, pivot: [0, -0.1, 5.0], centroid: [0, -0.2, 6.0], bounds: [[-5.0, -0.4, 3.5], [5.0, 0.0, 7.7]], cap: 75000, fcap: 1.3e6 },
      vstab: { mass: 380, pivot: [0, 0.5, 5.0], centroid: [0, 1.6, 6.2], bounds: [[-1.8, 0.4, 3.1], [1.8, 3.0, 7.8]], cap: 75000, fcap: 1.3e6 },
    },
    hull: [
      ['noseTip', 0, 0.15, -11.3, 'fuselage', 0.6], ['radome', 0, -0.42, -9.2, 'fuselage', 0.6], ['chin', 0, -0.68, -9.0, 'fuselage', 0.4],
      ['bellyF', 0, -0.75, -5.0, 'fuselage', 0.1], ['bellyM', 0, -0.6, 0.0, 'fuselage', 0.1], ['bellyA', 0, -0.5, 4.5, 'fuselage', 0.1],
      ['canopy', 0, 1.7, -5.8, 'fuselage', 0.3], ['spine', 0, 1.35, -3.2, 'fuselage', 0.3], ['spineA', 0, 0.75, 2.5, 'fuselage', 0.2],
      ['noseStub', 0, -1.0, -6.0, 'noseGear', 1.0],
      ...mirror([
        ['intakeL', -1.75, -0.98, -4.2, 'fuselage', 0.3], ['bellyL', -1.5, -1.02, 0.5, 'fuselage', 0.1],
        ['ventralL', -1.43, -1.44, 4.6, 'fuselage', 0.4], ['tailNozzleL', -1.485, -0.86, 6.9, 'fuselage', 0.2],
        ['wingLRoot', -3.2, 0.25, -1.4, 'leftWingInner', 0.3], ['wingLMid', -5.6, 0.32, 1.0, 'leftWingOuter', 0.3],
        ['tipL', -9.4, 0.4, 2.0, 'leftWingOuter', 0.5], ['tipLA', -9.4, 0.4, 2.9, 'leftWingOuter', 0.3],
        ['hstabL', -4.9, -0.3, 7.2, 'hstab', 0.3], ['finTipL', -1.7, 2.95, 7.4, 'vstab', 0.5],
        ['leftStub', -2.3, -0.9, 0.955, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, -0.1, -9.0, 2.2, 0.6, 1.4, 0.3, 0.02, 'fuselage'],
      ['cockpit', 0, 0.3, -6.4, 5.0, 0.8, 3.2, 0.15, 0.03, 'fuselage'],
      ['fusF', 0, -0.2, -2.6, 15, 0.9, 7.0, 0.15, 0.012, 'fuselage'],
      ['fusA', 0, -0.2, 1.8, 17, 0.9, 7.0, 0.1, 0.012, 'fuselage'],
      ['tail', 0, -0.15, 5.2, 7, 0.7, 4.0, 0.06, 0.01, 'fuselage'],
      ...mirror([
        ['wingLI', -2.6, 0.3, -0.4, 3.0, 0.2, 12, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -6.0, 0.36, 1.2, 2.2, 0.15, 14, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
    // carrier ops (sim/f22/carrier.js): tail hook between the nozzles, launch bar on the nose leg
    hook: { pivot: [0, -0.49, 5.28], length: 2.27, down: [0, -2.3, 6.64] },
    launchBar: [0, -1.75, -6.55],
  };
})();
