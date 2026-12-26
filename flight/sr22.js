// Cirrus SR22 (G3, normally aspirated) flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after
// fdm.js: FS.SR22.
//
// Pilot's Operating Handbook figures at 1542 kg (3400 lb): Continental IO-550-N 310 hp / 2700 rpm, 3-blade constant-speed
// propeller 78 in, span 11.68 m, length 7.92 m, height 2.71 m, wing 13.5 m^2, 92 US gal usable, Vne 200 / Vno 177 / Va 133 KIAS,
// Vfe 119 (50 %) / 104 (100 %), stall 70 clean / 60 full flap (KCAS), Vx 78, Vy 101, best glide 88, climb 1304 ft/min at sea level,
// cruise ~183 KTAS at 75-80 %, ceiling 17,500 ft, take-off roll 313 m (flap 50 %), landing roll 348 m; CAPS shown to 133 KIAS.
// Estimated here: inertias, CG height, control powers, gear spring rates.
//
// Geometry = assets/models/sr22.glb in the FlightGear frame (x aft, y right, z up): body = (y, z - CGZ, x - CGX).
(function () {
  const FS = window.FS || (window.FS = {});
  const CGX = -1.21, CGZ = -0.25;
  const B = (y, z, x) => [y, z - CGZ, x - CGX];
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R').replace('left', 'right'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);
  const W = (side, inner) => ({
    name: `wing${side < 0 ? 'L' : 'R'}${inner ? 'I' : 'O'}`, part: `${side < 0 ? 'left' : 'right'}Wing${inner ? 'Inner' : 'Outer'}`, side,
    pos: inner ? [side * 1.75, -0.28, -0.03] : [side * 4.45, -0.08, -0.02], area: inner ? 4.4 : 2.2, chord: inner ? 1.4 : 1.0, AR: 10.1,
    cl0: 0.24, cm0: -0.03, cd0: 0.0068, stall: inner ? 11.1 : 13.6, incidence: inner ? 1.5 : -0.4, dihedral: 4.5, sweep: 1,
    ...(inner ? { flap: true } : { aileron: -side * 1.4 }),
  });

  FS.SR22 = {
    name: 'Cirrus SR22', jet: true, turboprop: { torque: 0.2, pFactor: 0.05, inertia: 1.9 }, propDiameter: 1.98, propHub: B(0, -0.115, -3.58),
    mass: 1500, emptyMass: 1009, mtow: 1542, mlw: 1542, maxFuel: 250, fuelRef: 190,
    inertia: [2500, 4100, 2300], // pitch, yaw, roll (kg m^2)
    engines: [{ name: 'engine', pos: B(0, -0.115, -3.5), maxThrust: 5200,
      piston: { hp: 310, rpmMax: 2700, gov: [2350, 2500, 2700], idleMap: 11.5, ffMax: 162, phiFull: 1.4, cp0: 0.046, J0: 0.9, jExp: 2.5, eta0: 0.62, eta1: 0.875, etaV: 88, etaExp: 2.1, windCda: 0.26, oilMax: 58, crank: 100 } }],
    thrustLapse: () => 1, // the shaft-power model already contains altitude and speed
    maxRPM: 2700, alt2: true, volts: 28, lowFuelGal: 14,
    caps: { cda: 325 }, // 55 ft canopy, ~1700 ft/min at gross weight
    flapNotches: [0, 0.5, 1], flapMaxDeg: 32, flapTime: 5.5, flapNames: ['UP', '%50', '%100'],
    approachFlaps: { loc: 0.5, gs: 0.5, final: 1 }, approachIas: { direct: 110, loc: 100, gs: 85 },
    approachTune: { flareAgl: 10, brakeBelow: 60, brake: 0.5, vs: { kp: 0.012, ki: 0.003, iMin: -6, iMax: 10, min: -8, max: 11 }, flareVs: (h) => -(35 + h * 26) },
    flapEffect: { cl: 1.02, stall: 1.2, cm: 0.36, cd: 0.075, curve: true },
    noSpeedbrake: true, noReverse: true, fixedGear: true,
    gearCdA: 0.062, gearDragPos: [0, -0.8, -0.2],
    stabTrim: 5,
    mach: { mcr: 0.6, tuck: 0, stall: 2 },
    downwashAR: 10.1, munk: [1.3, 1.6],
    ref: { area: 13.5, chord: 1.21, span: 11.68 }, cd0Est: 0.026,
    rateDamp: [-5, -0.05, 0],
    groundEffect: { h: 1.1, span: 9.5, tail: 0.35 },
    steer: { deg: 22, v0: 3, v1: 28 },
    stallWarnMargin: 1.2,
    vSpeeds: { vs0: 60, vs: 70, vref: 78, vapp: 85, v1: 70, vr: 70, v2: 80, vy: 101, vx: 78, vmo: 200, vno: 177, mmo: 0.5, vle: 200, vlo: 200, vfe: [119, 119, 104], vg: 88, va: 133 },
    startTrim: { takeoff: 0.15, approach: 0.15, cruise: -0.1 },
    air: { alt: 8000, ias: 155 },
    minRunway: 500,
    restHeight: 1.109,
    pilotEye: B(-0.355, 0.465, -1.2),
    modelFrame: { cgx: CGX, cgz: CGZ },
    surfaces: [
      W(-1, true), W(-1, false), W(1, true), W(1, false),
      { name: 'hstab', part: 'hstab', pos: [0, 0.15, 4.2], side: 0, area: 2.95, chord: 0.76, AR: 5.0, cl0: 0, cm0: 0, cd0: 0.0085, stall: 17, incidence: -1.1, sweep: 4, elevator: 0.75, downwash: 0.7, propwash: 0.35 },
      { name: 'vstab', part: 'vstab', pos: [0, 0.75, 4.55], side: 0, vertical: true, area: 1.85, chord: 1.05, AR: 1.8, cl0: 0, cm0: 0, cd0: 0.0085, stall: 21, incidence: 0, sweep: 30, rudder: 0.6, propwash: 0.45 },
    ],
    fuselageCdA: [2.0, 2.2, 0.118], fuselagePos: [0, 0.05, 0.1],
    // tyre bottoms with the legs unloaded; the static sag puts them on the model's parked pose
    gear: [
      { name: 'nose', pos: [0, -1.109 - 0.082, -3.176 - CGX], k: 30000, c: 3000, steer: true, radius: 0.18, wheelI: 0.09,
        oleo: { tireK: 1.6e5, preload: 1000, stroke: 0.18, gamma: 1.3, cc: [900, 1700], cr: [2700, 1700], kBottom: 8e5 }, limit: [22000, 32000], rise: 0.08, fStatic: 1900, stub: B(0, -0.6, -2.9) },
      { name: 'left', pos: [-1.817, -1.109 - 0.102, -0.925 - CGX], k: 60000, c: 5000, brake: true, radius: 0.2, wheelI: 0.3, brakeTorque: 360,
        oleo: { tireK: 2.6e5, preload: 3000, stroke: 0.2, gamma: 1.3, cc: [1500, 2800], cr: [4200, 2500], kBottom: 1.2e6 }, limit: [42000, 62000], rise: 0.1, fStatic: 6600, stub: B(-1.3, -0.55, -0.94) },
      { name: 'right', pos: [1.817, -1.109 - 0.102, -0.925 - CGX], k: 60000, c: 5000, brake: true, radius: 0.2, wheelI: 0.3, brakeTorque: 360,
        oleo: { tireK: 2.6e5, preload: 3000, stroke: 0.2, gamma: 1.3, cc: [1500, 2800], cr: [4200, 2500], kBottom: 1.2e6 }, limit: [42000, 62000], rise: 0.1, fStatic: 6600, stub: B(1.3, -0.55, -0.94) },
    ],
    tireFnMax: 1.6e5,
    fuselageCap: [2.8e5, 1.4e7], fireImpact: 2.8e5,
    wingLoad: [4.6, -2.2, 6.4, -3.0], // +3.8 / -1.9 g limit
    parts: {
      leftWingInner: { mass: 95, pivot: B(-0.65, -0.6, -0.95), centroid: B(-2.0, -0.5, -0.9), bounds: [B(-3.6, -0.75, -1.7), B(-0.65, -0.25, -0.1)], cap: 15000, fcap: 2.6e5, child: 'leftWingOuter' },
      leftWingOuter: { mass: 45, pivot: B(-3.6, -0.35, -0.95), centroid: B(-4.6, -0.28, -0.95), bounds: [B(-5.84, -0.35, -1.5), B(-3.6, -0.1, -0.4)], cap: 7500, fcap: 1.3e5 },
      rightWingInner: { mass: 95, pivot: B(0.65, -0.6, -0.95), centroid: B(2.0, -0.5, -0.9), bounds: [B(0.65, -0.75, -1.7), B(3.6, -0.25, -0.1)], cap: 15000, fcap: 2.6e5, child: 'rightWingOuter' },
      rightWingOuter: { mass: 45, pivot: B(3.6, -0.35, -0.95), centroid: B(4.6, -0.28, -0.95), bounds: [B(3.6, -0.35, -1.5), B(5.84, -0.1, -0.4)], cap: 7500, fcap: 1.3e5 },
      hstab: { mass: 17, pivot: B(0, -0.1, 2.8), centroid: B(0, -0.1, 2.9), bounds: [B(-1.96, -0.2, 2.4), B(1.96, 0, 3.27)], cap: 4000, fcap: 7e4 },
      vstab: { mass: 17, pivot: B(0, 0.1, 3.1), centroid: B(0, 0.6, 3.3), bounds: [B(-0.1, 0.0, 2.3), B(0.1, 1.35, 3.95)], cap: 5000, fcap: 8e4 },
    },
    hull: [
      ['noseTip', ...B(0, -0.115, -3.95), 'fuselage', 0.5], ['noseChin', ...B(0, -0.5, -3.3), 'fuselage', 0.6], ['bellyF', ...B(0, -0.68, -2.2), 'fuselage', 0.15],
      ['bellyM', ...B(0, -0.72, -0.8), 'fuselage', 0.1], ['bellyA', ...B(0, -0.6, 0.6), 'fuselage', 0.1], ['tailSkid', ...B(0, -0.42, 3.1), 'fuselage', 0.2], ['tailEnd', ...B(0, -0.35, 3.7), 'fuselage', 0.2],
      ['roofCockpit', ...B(0, 0.7, -1.4), 'fuselage', 0.3], ['roofA', ...B(0, 0.62, 0.2), 'fuselage', 0.3], ['finTop', ...B(0, 1.34, 3.7), 'vstab', 0.5], ['noseStub', ...B(0, -0.65, -2.9), 'noseGear', 1.0],
      ...mirror([
        ['sideFL', ...B(-0.62, 0, -1.8), 'fuselage', 0.2], ['sideAL', ...B(-0.5, 0, 0.6), 'fuselage', 0.2],
        ['wingLRootLE', ...B(-0.8, -0.7, -1.6), 'leftWingInner', 0.4], ['wingLMidLE', ...B(-3.55, -0.38, -1.5), 'leftWingInner', 0.4], ['wingLMidTE', ...B(-3.55, -0.36, -0.35), 'leftWingInner', 0.2],
        ['wingLTipLE', ...B(-5.7, -0.15, -1.35), 'leftWingOuter', 0.4], ['wingLTipTE', ...B(-5.7, -0.12, -0.65), 'leftWingOuter', 0.3],
        ['hstabL', ...B(-1.94, -0.1, 3.0), 'hstab', 0.3], ['leftStub', ...B(-1.3, -0.6, -0.94), 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', ...B(0, -0.15, -2.8), 0.7, 0.35, 0.7, 0.2, 0.012, 'fuselage'], ['cabinF', ...B(0, 0, -1.4), 1.9, 0.6, 1.6, 0.15, 0.012, 'fuselage'],
      ['cabinA', ...B(0, 0, 0.0), 1.7, 0.6, 1.6, 0.1, 0.012, 'fuselage'], ['aft', ...B(0, -0.05, 1.6), 0.5, 0.35, 0.8, 0.05, 0.01, 'fuselage'], ['tailcone', ...B(0, -0.15, 3.0), 0.12, 0.2, 0.4, 0.03, 0.01, 'fuselage'],
      ['hstab', ...B(0, -0.1, 2.9), 0.08, 0.05, 1.9, 0.04, 0.02, 'hstab'],
      ...mirror([['wingLI', ...B(-2.1, -0.5, -0.9), 0.55, 0.11, 3.4, 0.1, 0.004, 'leftWingInner'], ['wingLO', ...B(-4.6, -0.28, -0.95), 0.2, 0.07, 2.2, 0.08, 0.004, 'leftWingOuter']]),
    ],
  };
})();
