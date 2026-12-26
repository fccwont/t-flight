// Grob G 115E Tutor T.1 flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: FS.G115.
//
// Published figures: Textron Lycoming AEIO-360-B1F 180 hp / 2700 rpm, Hoffmann HO-V343K three-blade constant-speed propeller
// 1.83 m, span 10.0 m, length 7.54 m, height 2.4 m (wing 12.21 m^2), empty 685 kg, MTOW 990 kg, fuel 143 L usable (placard),
// Vne 185, Vno 150, Va 130, Vfe 125 take-off flap / 110 beyond, +6 / -3 g flap up, max level 135 kt, cruise 124 kt at 75 %,
// stall 52 kt landing flap, climb 1050 ft/min.
// Estimated here: clean stall, vy / vx / glide, inertias, CG, control powers, roll rate, gear spring rates.
//
// Geometry = assets/models/g115.glb in the FlightGear frame (x aft, y right, z up): body = (y, z - CGZ, x - CGX).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = -1.28, CGZ = -0.28;
  const B = (y, z, x) => [y, z - CGZ, x - CGX];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const W = (side, inner) => ({
    name: `wing${side < 0 ? 'L' : 'R'}${inner ? 'I' : 'O'}`, part: `${side < 0 ? 'left' : 'right'}Wing${inner ? 'Inner' : 'Outer'}`, side,
    pos: inner ? [side * 1.55, -0.24, -0.06] : [side * 3.85, -0.03, -0.08], area: inner ? 3.85 : 2.25, chord: inner ? 1.32 : 1.1, AR: 8.19,
    cl0: 0.2, cm0: -0.02, cd0: 0.0078, stall: inner ? 11.6 : 13.2, incidence: inner ? 1.6 : 0.2, dihedral: 5, sweep: 0,
    ...(inner ? { flap: true } : { aileron: -side * 1.0 }),
  });

  FS.G115 = {
    name: 'Grob G 115E Tutor', jet: true, turboprop: { torque: 0.2, pFactor: 0.05, inertia: 1.1 }, propDiameter: 1.83, propHub: B(0, -0.177, -3.68),
    mass: 960, emptyMass: 685, mtow: 990, mlw: 990, maxFuel: 103, fuelRef: 85,
    inertia: [1500, 2250, 1080], // pitch, yaw, roll (kg m^2)
    engines: [{ name: 'engine', pos: B(0, -0.177, -3.5), maxThrust: 3300,
      piston: { hp: 180, rpmMax: 2700, gov: [1800, 2300, 2700], idleMap: 11, ffMax: 94, phiFull: 1.4, cp0: 0.052, J0: 0.95, jExp: 2.7, eta0: 0.72, eta1: 0.86, etaV: 62, etaExp: 1.0, windCda: 0.24, oilMax: 80, crank: 115 } }],
    thrustLapse: () => 1, // the shaft-power model already contains altitude and speed
    maxRPM: 2700, volts: 28, lowFuelGal: 5,
    propLever: true, fuelBoth: true, noAutopilot: true, stick: true, aerobatic: true,
    flapNotches: [0, 0.375, 1], flapMaxDeg: 40, flapTime: 5, flapNames: ['UP', 'T/O', 'LDG'],
    approachFlaps: { loc: 0.375, gs: 0.375, final: 1 }, approachIas: { direct: 85, loc: 80, gs: 70 },
    approachTune: { flareAgl: 8, brakeBelow: 40, brake: 0.45, vs: { kp: 0.012, ki: 0.003, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(35 + h * 26) },
    flapEffect: { cl: 0.95, stall: 0.9, cm: 0.38, cd: 0.08, curve: true },
    noSpeedbrake: true, noReverse: true, fixedGear: true,
    gearCdA: 0.13, gearDragPos: [0, -0.85, -0.2],
    stabTrim: 5,
    mach: { mcr: 0.6, tuck: 0, stall: 2 },
    downwashAR: 8.19, munk: [1.2, 1.5],
    ref: { area: 12.21, chord: 1.24, span: 10.0 }, cd0Est: 0.038,
    rateDamp: [-4, -0.05, 0],
    groundEffect: { h: 1.0, span: 8.8, tail: 0.35 },
    steer: { deg: 24, v0: 3, v1: 26 },
    stallWarnMargin: 1.3,
    spin: { rate: 2.6, alpha: 36, ias: 38 }, // rad/s about the flight path, deg, m/s
    vSpeeds: { vs0: 52, vs: 58, vref: 68, vapp: 70, v1: 55, vr: 58, v2: 70, vy: 80, vx: 65, vmo: 185, vno: 150, mmo: 0.45, vle: 185, vlo: 185, vfe: [125, 125, 110], vg: 75, va: 130 },
    startTrim: { takeoff: 0.1, approach: 0.15, cruise: 0 },
    air: { alt: 5000, ias: 115 },
    minRunway: 450,
    restHeight: 1.118,
    pilotEye: B(0.28, 0.27, -1.13),
    modelFrame: { cgx: CGX, cgz: CGZ },
    surfaces: [
      W(-1, true), W(-1, false), W(1, true), W(1, false),
      { name: 'hstab', part: 'hstab', pos: [0, 0.28, 4.05], side: 0, area: 2.6, chord: 0.76, AR: 4.4, cl0: 0, cm0: 0, cd0: 0.0088, stall: 17, incidence: -0.6, sweep: 4, elevator: 0.72, downwash: 0.72, propwash: 0.45 },
      { name: 'vstab', part: 'vstab', pos: [0, 0.8, 4.35], side: 0, vertical: true, area: 1.5, chord: 1.0, AR: 1.8, cl0: 0, cm0: 0, cd0: 0.0088, stall: 21, incidence: 0, sweep: 28, rudder: 0.75, propwash: 0.55 },
    ],
    fuselageCdA: [1.9, 1.9, 0.18], fuselagePos: [0, 0.05, 0.1],
    // tyre bottoms with the legs unloaded; the static sag puts them on the model's parked pose
    gear: [
      { name: 'nose', pos: [0, -1.118 - 0.07, -2.789 - CGX], k: 24000, c: 2400, steer: true, radius: 0.163, wheelI: 0.07,
        oleo: { tireK: 1.4e5, preload: 750, stroke: 0.17, gamma: 1.3, cc: [700, 1300], cr: [2000, 1300], kBottom: 7e5 }, limit: [17000, 25000], rise: 0.08, fStatic: 1330, stub: B(0, -0.65, -2.7) },
      { name: 'left', pos: [-1.281, -1.118 - 0.09, -1.03 - CGX], k: 42000, c: 3600, brake: true, radius: 0.16, wheelI: 0.14, brakeTorque: 210,
        oleo: { tireK: 2.2e5, preload: 1900, stroke: 0.2, gamma: 1.3, cc: [1000, 1900], cr: [2800, 1700], kBottom: 1e6 }, limit: [30000, 45000], rise: 0.1, fStatic: 4040, stub: B(-0.75, -0.6, -1.0) },
      { name: 'right', pos: [1.281, -1.118 - 0.09, -1.03 - CGX], k: 42000, c: 3600, brake: true, radius: 0.16, wheelI: 0.14, brakeTorque: 210,
        oleo: { tireK: 2.2e5, preload: 1900, stroke: 0.2, gamma: 1.3, cc: [1000, 1900], cr: [2800, 1700], kBottom: 1e6 }, limit: [30000, 45000], rise: 0.1, fStatic: 4040, stub: B(0.75, -0.6, -1.0) },
    ],
    tireFnMax: 1.2e5,
    fuselageCap: [2.1e5, 1e7], fireImpact: 2.1e5,
    wingLoad: [7.0, -4.0, 9.4, -5.2], // +6 / -3 g limit, x1.5 ultimate
    parts: {
      leftWingInner: { mass: 58, pivot: B(-0.55, -0.6, -1.0), centroid: B(-1.8, -0.47, -1.0), bounds: [B(-3.33, -0.72, -1.7), B(-0.55, -0.36, -0.27)], cap: 12500, fcap: 2.1e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 26, pivot: B(-3.33, -0.38, -1.1), centroid: B(-4.1, -0.32, -1.1), bounds: [B(-4.99, -0.42, -1.77), B(-3.33, -0.2, -0.57)], cap: 6200, fcap: 1.05e5 },
      rightWingInner: { mass: 58, pivot: B(0.55, -0.6, -1.0), centroid: B(1.8, -0.47, -1.0), bounds: [B(0.55, -0.72, -1.7), B(3.33, -0.36, -0.27)], cap: 12500, fcap: 2.1e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 26, pivot: B(3.33, -0.38, -1.1), centroid: B(4.1, -0.32, -1.1), bounds: [B(3.33, -0.42, -1.77), B(4.99, -0.2, -0.57)], cap: 6200, fcap: 1.05e5 },
      hstab: { mass: 12, pivot: B(0, 0, 2.9), centroid: B(0, 0, 2.95), bounds: [B(-1.71, -0.07, 2.53), B(1.71, 0.06, 3.46)], cap: 3200, fcap: 5.5e4 },
      vstab: { mass: 13, pivot: B(0, 0.1, 3.1), centroid: B(0, 0.6, 3.3), bounds: [B(-0.1, 0.05, 2.5), B(0.1, 1.41, 3.9)], cap: 4000, fcap: 6.5e4 },
    },
    hull: [
      ['noseTip', ...B(0, -0.177, -3.9), 'fuselage', 0.5], ['noseChin', ...B(0, -0.72, -3.2), 'fuselage', 0.6], ['bellyF', ...B(0, -0.82, -2.3), 'fuselage', 0.15],
      ['bellyM', ...B(0, -0.81, -1.0), 'fuselage', 0.1], ['bellyA', ...B(0, -0.62, 0.4), 'fuselage', 0.1], ['tailSkid', ...B(0, -0.4, 3.3), 'fuselage', 0.2], ['tailEnd', ...B(0, -0.35, 3.6), 'fuselage', 0.2],
      ['roofCockpit', ...B(0, 0.5, -1.4), 'fuselage', 0.3], ['roofA', ...B(0, 0.4, -0.5), 'fuselage', 0.3], ['finTop', ...B(0, 1.4, 3.6), 'vstab', 0.5], ['noseStub', ...B(0, -0.75, -2.7), 'noseGear', 1.0],
      ...mirror([
        ['sideFL', ...B(-0.53, -0.1, -1.6), 'fuselage', 0.2], ['sideAL', ...B(-0.36, -0.1, 0.2), 'fuselage', 0.2],
        ['wingLRootLE', ...B(-0.8, -0.66, -1.65), 'leftWingInner', 0.4], ['wingLMidLE', ...B(-3.3, -0.42, -1.7), 'leftWingInner', 0.4], ['wingLMidTE', ...B(-3.3, -0.39, -0.6), 'leftWingInner', 0.2],
        ['wingLTipLE', ...B(-4.9, -0.28, -1.6), 'leftWingOuter', 0.4], ['wingLTipTE', ...B(-4.9, -0.26, -0.9), 'leftWingOuter', 0.3],
        ['hstabL', ...B(-1.7, 0, 3.0), 'hstab', 0.3], ['leftStub', ...B(-0.75, -0.7, -1.0), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(0, -0.3, -2.8), 0.6, 0.35, 0.7, 0.2, 0.012, 'fuselage'], ['cabinF', ...B(0, -0.2, -1.7), 1.3, 0.55, 1.3, 0.15, 0.012, 'fuselage'],
      ['cabinA', ...B(0, -0.2, -0.5), 1.2, 0.55, 1.3, 0.1, 0.012, 'fuselage'], ['aft', ...B(0, -0.2, 1.2), 0.4, 0.3, 0.8, 0.05, 0.01, 'fuselage'], ['tailcone', ...B(0, -0.1, 2.8), 0.1, 0.18, 0.4, 0.03, 0.01, 'fuselage'],
      ['hstab', ...B(0, 0, 2.95), 0.07, 0.05, 1.7, 0.04, 0.02, 'hstab'],
      ...mirror([['wingLI', ...B(-1.9, -0.48, -1.0), 0.48, 0.1, 2.8, 0.1, 0.004, 'leftWingInner'], ['wingLO', ...B(-4.1, -0.32, -1.1), 0.18, 0.07, 1.7, 0.08, 0.004, 'leftWingOuter']]),
    ],
  };
})();
