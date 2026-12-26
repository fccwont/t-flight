// Mudry / Apex CAP 10 C flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: FS.CAP10.
//
// Published figures (CAP 10 B flight manual, same airframe; BEA report on F-GRRA for the C): Lycoming AEIO-360-B2F 180 hp /
// 2700 rpm, fixed-pitch Hoffmann HO29HM-180-170 (1.80 m), static 2250 rpm, climb 2350 rpm; span 8.06 m, wing 10.85 m^2, length
// 7.0 m, empty 558 kg, 780 kg aerobatic / 830 kg utility, fuel 72 L front + 78 L rear. Vne 340, Vno 300, Va 235, Vfe 160 km/h,
// +6 / -4.5 g; stall 94 km/h clean, 85 full flap (idle, 760 kg); level 270 km/h at 2700 rpm; climb 5.1 m/s at 830 kg and 160
// km/h; take-off run 350 m, 450 m to 15 m, landing roll 360 m; roll rate 180 deg/s (CAP 10 C); spin about 1.8 s and 300-400 ft a turn.
// Estimated here: inertias, CG height, control powers, gear spring rates.
//
// Taildragger: gear[0] is the steerable tail wheel (spec.steer.deg negative: it turns against the rudder), at rest the nose
// stands restPitch up. Geometry = assets/models/cap10.glb in the FlightGear frame (x aft, y right, z up): body = (y, z - CGZ, x - CGX).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = -0.065, CGZ = -0.1;
  const B = (y, z, x) => [y, z - CGZ, x - CGX];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const W = (side, inner) => ({
    name: `wing${side < 0 ? 'L' : 'R'}${inner ? 'I' : 'O'}`, part: `${side < 0 ? 'left' : 'right'}Wing${inner ? 'Inner' : 'Outer'}`, side,
    pos: inner ? [side * 1.05, -0.26, 0.03] : [side * 2.85, -0.09, 0.035], area: inner ? 2.95 : 2.475, chord: inner ? 1.52 : 1.22, AR: 5.96,
    cl0: 0.1, cm0: -0.008, cd0: 0.0088, stall: inner ? 14.4 : 15.6, incidence: 0.4, dihedral: 5, sweep: 0,
    ...(inner ? { flap: true } : { aileron: -side * 1.52 }),
  });
  const main = (name, s) => ({ name, pos: [s * 0.984, -1.149 - CGZ, -0.452 - CGX], k: 46000, c: 3200, brake: true, radius: 0.2, wheelI: 0.16, brakeTorque: 230,
    oleo: { tireK: 2.2e5, preload: 1985, stroke: 0.2, gamma: 1.3, cc: [750, 1350], cr: [2300, 1400], kBottom: 9e5 }, limit: [38000, 54000], rise: 0.1, fStatic: 3440, stub: B(s * 0.8, -0.45, -0.3) });

  FS.CAP10 = {
    name: 'CAP 10 C', jet: true, turboprop: { torque: 0.16, pFactor: 0.045, inertia: 0.8 }, propDiameter: 1.8, propHub: B(0, 0.015, -1.897),
    mass: 760, emptyMass: 558, mtow: 830, mlw: 800, maxFuel: 108, fuelRef: 52, // reference: two on board, front tank full
    inertia: [880, 1330, 620], // pitch, yaw, roll (kg m^2)
    engines: [{ name: 'engine', pos: B(0, 0.015, -1.7), maxThrust: 3100,
      piston: { hp: 180, rpmMax: 2700, D: 1.8, idleMap: 11, ffMax: 90, phiFull: 1.4, cp0: 0.0905, J0: 1.245, jExp: 4.2, eta0: 0.5, eta1: 0.825, etaV: 62, etaExp: 0.72, windCda: 0.26, oilMax: 80, crank: 120 } }],
    thrustLapse: () => 1, // the shaft-power model already contains altitude and speed
    maxRPM: 2700, volts: 14, lowFuelGal: 2.64,
    noAutopilot: true, stick: true, aerobatic: true, taildragger: true, mechGauges: true,
    fuelTanks: [114.1, 123.6], // lb: front 72 L, rear 78 L
    flapNotches: [0, 0.375, 1], flapMaxDeg: 40, flapTime: 4, flapNames: ['UP', 'T/O', 'LDG'],
    approachFlaps: { loc: 0.375, gs: 0.375, final: 1 }, approachIas: { direct: 82, loc: 78, gs: 68 },
    approachTune: { flareAgl: 7, brakeBelow: 30, brake: 0.36, vs: { kp: 0.012, ki: 0.003, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(35 + h * 26) },
    flapEffect: { cl: 1.15, stall: 1.6, cm: 0.24, cd: 0.085, curve: true },
    noSpeedbrake: true, noReverse: true, fixedGear: true,
    gearCdA: 0.09, gearDragPos: [0, -0.75, -0.3],
    stabTrim: 4.5,
    mach: { mcr: 0.6, tuck: 0, stall: 2 },
    downwashAR: 5.96, munk: [1.1, 1.4],
    ref: { area: 10.85, chord: 1.5, span: 8.06 }, cd0Est: 0.036,
    rateDamp: [-3, -0.05, 0],
    groundEffect: { h: 1.0, span: 7.6, tail: 0.35 },
    steer: { deg: -24, v0: 3, v1: 26 },
    stallWarnMargin: 1.3,
    spin: { rate: 3.15, alpha: 33, ias: 66 }, // rad/s about the flight path, deg, m/s
    vSpeeds: { vs0: 46, vs: 51, vref: 62, vapp: 66, v1: 52, vr: 59, v2: 65, vy: 86, vx: 70, vmo: 184, vno: 162, mmo: 0.45, vle: 184, vlo: 184, vfe: [86, 86, 86], vg: 78, va: 127 },
    startTrim: { takeoff: 0.05, approach: 0.15, cruise: 0 },
    air: { alt: 5000, ias: 125 },
    minRunway: 450,
    restHeight: 0.9, restPitch: 9.3,
    pilotEye: B(-0.24, 0.43, 0.27),
    modelFrame: { cgx: CGX, cgz: CGZ },
    surfaces: [
      W(-1, true), W(-1, false), W(1, true), W(1, false),
      { name: 'hstab', part: 'hstab', pos: [0, 0.276, 3.47], side: 0, area: 1.86, chord: 0.7, AR: 4.5, cl0: 0, cm0: 0, cd0: 0.0088, stall: 18, incidence: -0.6, sweep: 6, elevator: 0.86, downwash: 0.72, propwash: 0.5 },
      { name: 'vstab', part: 'vstab', pos: [0, 0.66, 3.7], side: 0, vertical: true, area: 1.316, chord: 1.0, AR: 1.7, cl0: 0, cm0: 0, cd0: 0.0088, stall: 22, incidence: 0, sweep: 24, rudder: 0.85, propwash: 0.6 },
    ],
    fuselageCdA: [2.0, 1.9, 0.172], fuselagePos: [0, 0.05, 0.1],
    // tyre bottoms with the legs unloaded (= the pose of the model); the static sag is about 7 cm
    gear: [
      { name: 'nose', pos: [0, -0.402 - CGZ, 3.891 - CGX], k: 22000, c: 700, steer: true, radius: 0.07, wheelI: 0.004,
        spring: { k: 22000, k3: 5e5, c: 620, hyst: 0.22 }, limit: [9500, 14500], rise: 0.05, fStatic: 970, stub: B(0, -0.25, 3.8) },
      main('left', -1), main('right', 1),
    ],
    tireFnMax: 1.1e5,
    fuselageCap: [1.9e5, 9e6], fireImpact: 2.0e5,
    wingLoad: [7.4, -5.6, 9.4, -7.2], // limit +6 / -4.5 g at 780 kg, x1.5 ultimate
    parts: {
      leftWingInner: { mass: 44, pivot: B(-0.55, -0.4, -0.05), centroid: B(-1.25, -0.36, 0.2), bounds: [B(-2.0, -0.45, -0.44), B(-0.55, -0.26, 1.1)], cap: 11500, fcap: 1.95e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 26, pivot: B(-2.0, -0.28, -0.05), centroid: B(-2.9, -0.19, 0.25), bounds: [B(-4.04, -0.33, -0.44), B(-2.0, -0.04, 1.08)], cap: 6400, fcap: 1.1e5 },
      rightWingInner: { mass: 44, pivot: B(0.55, -0.4, -0.05), centroid: B(1.25, -0.36, 0.2), bounds: [B(0.55, -0.45, -0.44), B(2.0, -0.26, 1.1)], cap: 11500, fcap: 1.95e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 26, pivot: B(2.0, -0.28, -0.05), centroid: B(2.9, -0.19, 0.25), bounds: [B(2.0, -0.33, -0.44), B(4.04, -0.04, 1.08)], cap: 6400, fcap: 1.1e5 },
      hstab: { mass: 11, pivot: B(0, 0.17, 3.3), centroid: B(0, 0.17, 3.6), bounds: [B(-1.43, 0.13, 3.15), B(1.43, 0.21, 4.18)], cap: 3000, fcap: 5e4 },
      vstab: { mass: 10, pivot: B(0, 0.25, 3.5), centroid: B(0, 0.6, 3.9), bounds: [B(-0.07, -0.28, 2.9), B(0.07, 1.15, 4.77)], cap: 3400, fcap: 5.6e4 },
    },
    hull: [
      ['noseTip', ...B(0, 0.015, -2.2), 'fuselage', 0.5], ['noseChin', ...B(0, -0.404, -1.411), 'fuselage', 0.6], ['bellyF', ...B(0, -0.461, -0.548), 'fuselage', 0.15],
      ['bellyA', ...B(0, -0.426, 1.2), 'fuselage', 0.1], ['tailBefore', ...B(0, -0.289, 3.734), 'fuselage', 0.2], ['tailEnd', ...B(0, -0.28, 4.3), 'vstab', 0.2],
      ['roofCockpit', ...B(0, 0.6, 0.1), 'fuselage', 0.3], ['roofA', ...B(0, 0.44, 1.2), 'fuselage', 0.3], ['finTop', ...B(0, 1.147, 3.78), 'vstab', 0.5], ['noseStub', ...B(0, -0.25, 3.8), 'noseGear', 1.0],
      ...mirror([
        ['sideFL', ...B(-0.421, -0.397, -1.411), 'fuselage', 0.2], ['sideAL', ...B(-0.463, -0.461, -0.549), 'fuselage', 0.2],
        ['wingLRootLE', ...B(-0.512, -0.406, -0.416), 'leftWingInner', 0.4], ['wingLMid', ...B(-1.868, -0.331, -0.056), 'leftWingInner', 0.4], ['wingLMidTE', ...B(-1.95, -0.32, 1.05), 'leftWingInner', 0.2],
        ['wingLTip', ...B(-3.93, -0.104, 0.064), 'leftWingOuter', 0.4], ['wingLTipTE', ...B(-3.55, -0.258, 0.6), 'leftWingOuter', 0.3],
        ['hstabL', ...B(-1.36, 0.134, 3.48), 'hstab', 0.3], ['leftStub', ...B(-0.85, -0.5, -0.3), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(0, -0.05, -1.2), 0.45, 0.35, 0.8, 0.2, 0.012, 'fuselage'], ['cabinF', ...B(0, -0.15, -0.2), 1.0, 0.5, 1.2, 0.15, 0.012, 'fuselage'],
      ['cabinA', ...B(0, -0.1, 0.9), 0.9, 0.5, 1.2, 0.1, 0.012, 'fuselage'], ['aft', ...B(0, 0, 2.1), 0.35, 0.3, 1.0, 0.05, 0.01, 'fuselage'], ['tailcone', ...B(0, 0.05, 3.3), 0.08, 0.16, 0.5, 0.03, 0.01, 'fuselage'],
      ['hstab', ...B(0, 0.17, 3.6), 0.06, 0.04, 1.4, 0.04, 0.02, 'hstab'],
      ...mirror([['wingLI', ...B(-1.3, -0.36, 0.2), 0.42, 0.1, 1.5, 0.1, 0.004, 'leftWingInner'], ['wingLO', ...B(-2.9, -0.2, 0.2), 0.25, 0.08, 2.0, 0.08, 0.004, 'leftWingOuter']]),
    ],
  };
})();
