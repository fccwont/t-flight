// McDonnell Douglas F/A-18C Hornet flight-model spec for FS.FlightModel (flight/fdm.js), as the Blue Angels fly it. Classic script, load after
// fdm.js: gives window.FS.F18. Flown through sim/f22/fcs.js, engines in sim/f22/engine.js (2x F404-GE-400).
//
// Real aircraft: length 17.07 m, span 11.43 m, height 4.66 m, wing 400 ft^2 = 37.16 m^2 (LE sweep 26.7 deg, AR 3.5) with leading-edge
// extensions that carry the lift on to 35 deg angle of attack, empty 10455 kg, internal fuel 4930 kg, MTOW 23540 kg, F404-GE-400 47.1 kN dry /
// 71.2 kN with afterburner, Mach 1.8, +7.5 / -3 g. Inertia of the clean aircraft as published by NASA (F/A-18 HARV baseline). The team's
// aircraft carry the tank for the smoke oil in place of the gun.
//
// Geometry from the outside model (assets/models/f18.glb): body = model - (0, 0.05, 1.55). Tyres of the hanging legs: nose at model y -1.77,
// mains -1.78; they give way by up to 0.1 / 0.2 m.
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.F18 = {
    name: 'F/A-18C Hornet',
    jet: true,
    // empty 10455 + pilot 100 + smoke oil, ballast 345 + fuel 3600 kg
    mass: 14500,
    emptyMass: 10455, mtow: 23540, maxFuel: 4930, fuelRef: 3600,
    inertia: [205100, 230400, 31200], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-0.475, 0.03, 5.6], maxThrust: 71200 },
      { name: 'right', pos: [0.475, 0.03, 5.6], maxThrust: 71200 },
    ],
    engineData: {
      count: 2, idle: 1900, mil: 47100, max: 71200,
      ramDry: [[0, 1], [0.4, 0.95], [0.9, 0.99], [1.2, 1.0], [1.6, 0.92], [1.9, 0.78]],
      ramAB: [[0, 1], [0.4, 1.0], [0.9, 1.16], [1.2, 1.3], [1.6, 1.42], [1.9, 1.36]],
      t2Limit: 390,
      apuName: 'APU',
    },
    fcs: { alphaMax: 33, onSpeed: 8.1, gMax: 7.5, gMin: -3, pMax: 225, lift: 4.1, gainPitch: 0.75 },
    maxRPM: 2700,
    flapNotches: [0, 1], flapMaxDeg: 45, flapTime: 2.6,
    // flaps and drooped ailerons 45 deg, leading edge 17 deg; nose-down moment: with the stick centred after touchdown the jet stays on its wheels
    flapEffect: { cl: 1.0, stall: 0, cm: 0.29, cd: 0.085 },
    // the plate on the back between the fins, 60 deg
    speedbrake: { cd: 0.16, liftDump: 0, cm: 0, time: 1.6 },
    gearTransit: 6, gearRetractRise: 0.7,
    gearCdA: 0.75, doorCdA: 0.25, gearDragPos: [0, -1.1, 0],
    stabTrim: 0,
    mach: { mcr: 0.86, tuck: 0, stall: 3, wave: { mdd: 0.88, mPeak: 1.08, peak: 0.032, sup: 0.62 } },
    downwashAR: 5.5,
    munk: [11, 12],
    ref: { area: 37.16, chord: 3.51, span: 11.43 },
    rateDamp: [-3.6, -0.13, -0.06],
    groundEffect: { h: 1.6, span: 11, k: 0.35 },
    steer: { deg: 55, v0: 4, v1: 40, g: 0.3 },
    vSpeeds: { vs: 105, vref: 137, vr: 128, vlo: 250, vle: 250, vmo: 750, mmo: 1.8 },
    restHeight: 1.72,
    pilotEye: [0, 1.205, -5.07],
    surfaces: [
      // [0] and [2] = inner panels with the leading-edge extensions (fm.alpha): flaps. Outer panels: ailerons, which droop with the flaps.
      { name: 'wingLI', part: 'leftWingInner', pos: [-2.25, 0.25, -0.62], side: -1, area: 11.8, chord: 4.0, AR: 3.5, cl0: 0.02, cm0: -0.006, cd0: 0.0062, stall: 36, incidence: 0, dihedral: -3, sweep: 26, flap: true, aileron: 0.2 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-4.45, 0.15, 0.42], side: -1, area: 6.78, chord: 2.4, AR: 3.5, cl0: 0.02, cm0: -0.006, cd0: 0.0062, stall: 32, incidence: 0, dihedral: -3, sweep: 26, aileron: 1.2 },
      { name: 'wingRI', part: 'rightWingInner', pos: [2.25, 0.25, -0.62], side: 1, area: 11.8, chord: 4.0, AR: 3.5, cl0: 0.02, cm0: -0.006, cd0: 0.0062, stall: 36, incidence: 0, dihedral: -3, sweep: 26, flap: true, aileron: -0.2 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [4.45, 0.15, 0.42], side: 1, area: 6.78, chord: 2.4, AR: 3.5, cl0: 0.02, cm0: -0.006, cd0: 0.0062, stall: 32, incidence: 0, dihedral: -3, sweep: 26, aileron: -1.2 },
      { name: 'hstabL', part: 'hstab', pos: [-2.15, 0.0, 5.05], side: 0, area: 4.09, chord: 1.9, AR: 2.4, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 47, elevator: 1.3, downwash: 0.45, aileron: 1.3 },
      { name: 'hstabR', part: 'hstab', pos: [2.15, 0.0, 5.05], side: 0, area: 4.09, chord: 1.9, AR: 2.4, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 47, elevator: 1.3, downwash: 0.45, aileron: -1.3 },
      // two fins, canted 20 deg outwards
      { name: 'vstab', part: 'vstab', pos: [0, 1.45, 3.35], side: 0, vertical: true, area: 9.6, chord: 2.2, AR: 1.3, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 41, rudder: 0.85, spoiler: true },
    ],
    fuselageCdA: [7, 9, 0.52],
    fuselagePos: [0, 0, -1.0],
    gear: [
      // legs made for catapult shots and traps, as those of the F-14
      { name: 'nose', pos: [0, -1.82, -4.69], k: 200000, c: 18000, steer: true, radius: 0.29, wheelI: 0.6,
        oleo: { tireK: 2.0e6, preload: 11000, stroke: 0.3, gamma: 1.3, cc: [24000, 36000], cr: [48000, 28000], kBottom: 1.0e7 },
        limit: [1600000, 2200000], rise: 0.1, fStatic: 20000, stub: [0, -0.45, -4.6] },
      { name: 'left', pos: [-1.645, -1.83, 0.76], k: 500000, c: 36000, brake: true, radius: 0.4, wheelI: 3.6, brakeTorque: 15500,
        oleo: { tireK: 3.0e6, preload: 43000, stroke: 0.42, gamma: 1.3, cc: [13000, 10000], cr: [52000, 28000], kBottom: 8e6 },
        limit: [720000, 1050000], rise: 0.17, fStatic: 61000, stub: [-1.2, -0.6, 0.4] },
      { name: 'right', pos: [1.645, -1.83, 0.76], k: 500000, c: 36000, brake: true, radius: 0.4, wheelI: 3.6, brakeTorque: 15500,
        oleo: { tireK: 3.0e6, preload: 43000, stroke: 0.42, gamma: 1.3, cc: [13000, 10000], cr: [52000, 28000], kBottom: 8e6 },
        limit: [720000, 1050000], rise: 0.17, fStatic: 61000, stub: [1.2, -0.6, 0.4] },
    ],
    tireFnMax: 1.8e6,
    fuselageCap: [3.6e6, 1.8e8],
    fireImpact: 2.6e6,
    wingLoad: [8.0, -3.6, 11.8, -5.4], // half-wing lift / half reference weight: 7.5 g service limit, x1.5 ultimate
    parts: {
      leftWingInner: { mass: 480, pivot: [-1.35, 0.3, 0.6], centroid: [-2.6, 0.28, 0.6], bounds: [[-4.25, 0.0, -1.5], [-1.35, 0.55, 2.7]], cap: 150000, fcap: 2.8e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 230, pivot: [-4.25, 0.12, 1.1], centroid: [-5.0, 0.12, 1.3], bounds: [[-6.05, -0.1, 0.4], [-4.25, 0.35, 2.4]], cap: 80000, fcap: 1.5e6 },
      rightWingInner: { mass: 480, pivot: [1.35, 0.3, 0.6], centroid: [2.6, 0.28, 0.6], bounds: [[1.35, 0.0, -1.5], [4.25, 0.55, 2.7]], cap: 150000, fcap: 2.8e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 230, pivot: [4.25, 0.12, 1.1], centroid: [5.0, 0.12, 1.3], bounds: [[4.25, -0.1, 0.4], [6.05, 0.35, 2.4]], cap: 80000, fcap: 1.5e6 },
      hstab: { mass: 240, pivot: [0, 0.0, 5.1], centroid: [0, 0.0, 5.6], bounds: [[-3.45, -0.2, 3.6], [3.45, 0.2, 7.0]], cap: 55000, fcap: 9e5 },
      vstab: { mass: 260, pivot: [0, 0.5, 3.4], centroid: [0, 1.5, 3.7], bounds: [[-1.95, 0.45, 1.7], [1.95, 2.8, 5.0]], cap: 60000, fcap: 1.0e6 },
    },
    hull: [
      ['noseTip', 0, -0.05, -10.05, 'fuselage', 0.6], ['radome', 0, -0.45, -8.7, 'fuselage', 0.6],
      ['bellyF', 0, -0.72, -5.6, 'fuselage', 0.1], ['bellyM', 0, -0.8, -0.5, 'fuselage', 0.1], ['bellyA', 0, -0.78, 4.4, 'fuselage', 0.1],
      ['canopy', 0, 1.42, -4.75, 'fuselage', 0.3], ['spine', 0, 1.1, -2.2, 'fuselage', 0.3], ['spineA', 0, 0.75, 2.2, 'fuselage', 0.2],
      ['noseStub', 0, -0.45, -4.6, 'noseGear', 1.0],
      ...mirror([
        ['intakeL', -1.2, -0.5, -2.0, 'fuselage', 0.3], ['bellyL', -1.0, -0.76, 1.0, 'fuselage', 0.1],
        ['tailNozzleL', -0.475, -0.36, 5.9, 'fuselage', 0.2],
        ['wingLRoot', -1.45, 0.3, -1.35, 'leftWingInner', 0.3], ['wingLMid', -3.0, 0.27, 0.1, 'leftWingInner', 0.3],
        ['wingLTE', -2.6, 0.25, 2.55, 'leftWingInner', 0.2],
        ['tipL', -5.98, 0.05, 0.6, 'leftWingOuter', 0.5], ['tipLA', -5.98, 0.05, 2.0, 'leftWingOuter', 0.3],
        ['hstabL', -3.36, -0.1, 6.6, 'hstab', 0.3], ['finTipL', -1.84, 2.7, 4.4, 'vstab', 0.5],
        ['leftStub', -1.2, -0.6, 0.4, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, -0.1, -7.8, 1.6, 0.5, 1.2, 0.3, 0.02, 'fuselage'],
      ['cockpit', 0, 0.2, -5.2, 3.2, 0.7, 2.4, 0.15, 0.03, 'fuselage'],
      ['fusF', 0, -0.1, -2.2, 9.5, 0.8, 5.2, 0.15, 0.012, 'fuselage'],
      ['fusA', 0, -0.1, 1.6, 11, 0.8, 5.2, 0.1, 0.012, 'fuselage'],
      ['tail', 0, -0.05, 4.6, 4.2, 0.6, 3.2, 0.06, 0.01, 'fuselage'],
      ...mirror([
        ['wingLI', -2.6, 0.27, 0.6, 2.0, 0.18, 9.5, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -5.0, 0.12, 1.3, 0.7, 0.1, 5, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
    // carrier ops (sim/f22/carrier.js): tail hook between the engines, launch bar on the nose leg
    hook: { pivot: [0, -0.63, 4.95], length: 1.95, down: [0, -2.2, 6.1] },
    launchBar: [0, -1.5, -5.25],
  };
})();
