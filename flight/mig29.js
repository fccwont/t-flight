// Mikoyan MiG-29 (9-12, "Fulcrum-A") flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after
// fdm.js: gives window.FS.MIG29. Flown through sim/f22/fcs.js (stands for the SAU-451 and the SOS-3M angle of attack
// limiter), engines in sim/f22/engine.js (2x RD-33).
//
// Real aircraft: length 17.32 m, span 11.36 m, height 4.73 m, wing 38 m^2 (LE sweep 42 deg, AR 3.4), empty 10900 kg,
// internal fuel 3500 kg, MTOW 18000 kg, RD-33 49.4 kN dry / 81.4 kN with afterburner, Mach 2.25, 1500 km/h at sea level,
// 9 g, SOS-3M 26 deg, climb 330 m/s, take-off roll about 250 m, landing 600-700 m with the chute.
//
// Geometry from the outside model (assets/models/mig29.glb): body = model - (0, -0.15, 1.45). Legs hanging free: tire
// bottoms at model y -2.18 (nose) and -2.17; they give way by up to 0.3 m (sim/f22/fighter.js moves them with fm.gearState).
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.MIG29 = {
    name: 'MiG-29 (9-12)',
    jet: true,
    // empty 10900 + pilot 100 + 2 R-27R (506) + 4 R-73 (420) + rails 336 + gun ammunition 75 + fuel 3500 kg
    mass: 15840,
    emptyMass: 10900, mtow: 18000, maxFuel: 3500, fuelRef: 3500,
    inertia: [172000, 192000, 29000], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-0.845, -0.25, 4.7], maxThrust: 81400 },
      { name: 'right', pos: [0.845, -0.25, 4.7], maxThrust: 81400 },
    ],
    engineData: {
      count: 2, idle: 1900, mil: 49400, max: 81400,
      ramDry: [[0, 1], [0.4, 0.97], [0.9, 1.08], [1.2, 1.14], [1.6, 1.22], [2.0, 1.25], [2.3, 1.18]],
      ramAB: [[0, 1], [0.4, 1.04], [0.9, 1.34], [1.2, 1.45], [1.6, 2.0], [2.0, 2.75], [2.3, 3.0]],
      t2Limit: 440, // (movable ramps)
      apuName: 'GTDE-117', // turbine starter in the accessory gearbox
    },
    fcs: { alphaMax: 26, onSpeed: 11.5, gMax: 9, gMin: -3, pMax: 250, lift: 4.0, gainPitch: 0.65 },
    maxRPM: 2700,
    // manoeuvre flaps in front (20 deg) and plain flaps (25 deg) come with the gear handle
    flapNotches: [0, 1], flapMaxDeg: 25, flapTime: 2.5,
    // cm: flap lift sits far back on the wing; with less the nose comes up by itself on the wheels (see su35.js)
    flapEffect: { cl: 0.34, stall: 0, cm: 0.07, cd: 0.055 },
    // plates above and below between the engines; with the wheels on the ground the same lever lets out the brake chute (sim/f22/mig29aircraft.js)
    speedbrake: { cd: 0.16, liftDump: 0, cm: 0, time: 1.2 },
    gearTransit: 5.5, gearRetractRise: 0.7,
    gearCdA: 0.9, doorCdA: 0.3, gearDragPos: [0, -1.2, 0],
    stabTrim: 0,
    mach: { mcr: 0.87, tuck: 0, stall: 3, wave: { mdd: 0.87, mPeak: 1.12, peak: 0.036, sup: 0.36 } },
    downwashAR: 5.5,
    munk: [11, 13],
    ref: { area: 38, chord: 3.77, span: 11.36 },
    rateDamp: [-3.4, -0.13, -0.06],
    groundEffect: { h: 1.7, span: 11, k: 0.3 }, // k: see f15.js
    steer: { deg: 31, v0: 4, v1: 40, g: 0.25 },
    vSpeeds: { vs: 116, vref: 138, vr: 120, vlo: 270, vle: 270, vmo: 810, mmo: 2.25 },
    restHeight: 1.89,
    pilotEye: [0, 1.2, -4.74],
    surfaces: [
      // [0] and [2] = inner panels (fm.alpha): flaps. Outer panels: ailerons.
      { name: 'wingLI', part: 'leftWingInner', pos: [-2.1, 0.1, -0.85], side: -1, area: 12.2, chord: 4.6, AR: 3.4, cl0: 0.03, cm0: -0.008, cd0: 0.0058, stall: 33, incidence: 0, dihedral: -2, sweep: 42, flap: true, aileron: 0.25 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-4.3, 0.02, 0.4], side: -1, area: 6.8, chord: 2.6, AR: 3.4, cl0: 0.03, cm0: -0.008, cd0: 0.0058, stall: 31, incidence: 0, dihedral: -2, sweep: 42, aileron: 1.3 },
      { name: 'wingRI', part: 'rightWingInner', pos: [2.1, 0.1, -0.85], side: 1, area: 12.2, chord: 4.6, AR: 3.4, cl0: 0.03, cm0: -0.008, cd0: 0.0058, stall: 33, incidence: 0, dihedral: -2, sweep: 42, flap: true, aileron: -0.25 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [4.3, 0.02, 0.4], side: 1, area: 6.8, chord: 2.6, AR: 3.4, cl0: 0.03, cm0: -0.008, cd0: 0.0058, stall: 31, incidence: 0, dihedral: -2, sweep: 42, aileron: -1.3 },
      { name: 'hstabL', part: 'hstab', pos: [-2.6, -0.06, 5.2], side: 0, area: 3.6, chord: 2.0, AR: 2.1, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 50, elevator: 1.3, downwash: 0.45, aileron: 1.4 },
      { name: 'hstabR', part: 'hstab', pos: [2.6, -0.06, 5.2], side: 0, area: 3.6, chord: 2.0, AR: 2.1, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 50, elevator: 1.3, downwash: 0.45, aileron: -1.4 },
      { name: 'vstab', part: 'vstab', pos: [0, 1.45, 4.5], side: 0, vertical: true, area: 9.6, chord: 2.4, AR: 1.4, cl0: 0, cm0: 0, cd0: 0.006, stall: 26, incidence: 0, sweep: 47, rudder: 0.75, spoiler: true },
    ],
    fuselageCdA: [7, 10, 0.52],
    fuselagePos: [0, 0, -0.8],
    gear: [
      { name: 'nose', pos: [0, -2.03, -3.06], k: 200000, c: 18000, steer: true, radius: 0.285, wheelI: 0.8,
        oleo: { tireK: 1.7e6, preload: 9500, stroke: 0.3, gamma: 1.3, cc: [13000, 24000], cr: [30000, 21000], kBottom: 7e6 },
        limit: [360000, 540000], rise: 0.15, fStatic: 24000, stub: [0, -0.35, -3.3] },
      { name: 'left', pos: [-1.67, -2.02, 0.63], k: 560000, c: 42000, brake: true, radius: 0.42, wheelI: 5.0, brakeTorque: 9000,
        oleo: { tireK: 3.2e6, preload: 30000, stroke: 0.3, gamma: 1.3, cc: [24000, 37000], cr: [62000, 34000], kBottom: 1.4e7 },
        limit: [600000, 900000], rise: 0.2, fStatic: 66000, stub: [-1.35, -0.4, 0.8] },
      { name: 'right', pos: [1.67, -2.02, 0.63], k: 560000, c: 42000, brake: true, radius: 0.42, wheelI: 5.0, brakeTorque: 9000,
        oleo: { tireK: 3.2e6, preload: 30000, stroke: 0.3, gamma: 1.3, cc: [24000, 37000], cr: [62000, 34000], kBottom: 1.4e7 },
        limit: [600000, 900000], rise: 0.2, fStatic: 66000, stub: [1.35, -0.4, 0.8] },
    ],
    tireFnMax: 1.5e6,
    fuselageCap: [3.4e6, 1.6e8],
    fireImpact: 2.5e6,
    wingLoad: [9.4, -4.4, 13.5, -6.6], // half-wing lift / half reference weight; 9 g service limit at 15.8 t, x1.5 ultimate (body and stabilators carry a part)
    parts: {
      leftWingInner: { mass: 520, pivot: [-1.6, 0.15, 1.2], centroid: [-2.6, 0.1, 1.2], bounds: [[-3.65, -0.12, -0.9], [-1.6, 0.4, 3.4]], cap: 150000, fcap: 3e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 270, pivot: [-3.65, 0.05, 2.0], centroid: [-4.6, 0.0, 2.4], bounds: [[-5.75, -0.2, 0.9], [-3.65, 0.25, 3.7]], cap: 75000, fcap: 1.5e6 },
      rightWingInner: { mass: 520, pivot: [1.6, 0.15, 1.2], centroid: [2.6, 0.1, 1.2], bounds: [[1.6, -0.12, -0.9], [3.65, 0.4, 3.4]], cap: 150000, fcap: 3e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 270, pivot: [3.65, 0.05, 2.0], centroid: [4.6, 0.0, 2.4], bounds: [[3.65, -0.2, 0.9], [5.75, 0.25, 3.7]], cap: 75000, fcap: 1.5e6 },
      hstab: { mass: 240, pivot: [0, -0.05, 4.9], centroid: [0, -0.06, 5.6], bounds: [[-3.85, -0.2, 3.7], [3.85, 0.06, 7.05]], cap: 52000, fcap: 9e5 },
      vstab: { mass: 240, pivot: [0, 0.55, 4.2], centroid: [0, 1.5, 4.7], bounds: [[-1.9, 0.5, 2.9], [1.9, 2.8, 5.85]], cap: 52000, fcap: 9e5 },
    },
    hull: [
      ['noseTip', 0, 0.0, -9.1, 'fuselage', 0.6], ['radome', 0, -0.26, -7.4, 'fuselage', 0.6],
      ['bellyF', 0, -0.3, -4.6, 'fuselage', 0.1], ['bellyM', 0, -0.35, 0.2, 'fuselage', 0.1], ['bellyA', 0, -0.3, 4.4, 'fuselage', 0.1],
      ['canopy', 0, 1.46, -4.6, 'fuselage', 0.3], ['spine', 0, 1.2, -2.2, 'fuselage', 0.3], ['spineA', 0, 0.6, 2.2, 'fuselage', 0.2],
      ['noseStub', 0, -0.35, -3.3, 'noseGear', 1.0],
      ...mirror([
        ['intakeL', -0.8, -0.93, -2.9, 'fuselage', 0.3], ['bellyL', -0.85, -0.95, 1.0, 'fuselage', 0.1],
        ['tailNozzleL', -0.845, -0.78, 5.4, 'fuselage', 0.2], ['tailBoomL', -1.7, 0.0, 5.7, 'fuselage', 0.2],
        ['wingLRoot', -1.7, 0.1, -0.6, 'leftWingInner', 0.3], ['wingLMid', -3.2, 0.05, 1.3, 'leftWingInner', 0.3],
        ['wingLTE', -2.8, 0.05, 3.1, 'leftWingInner', 0.2],
        ['tipL', -5.68, -0.1, 2.4, 'leftWingOuter', 0.5], ['tipLA', -5.68, -0.1, 3.3, 'leftWingOuter', 0.3],
        ['hstabL', -3.75, -0.12, 6.6, 'hstab', 0.3], ['finTipL', -1.82, 2.72, 5.2, 'vstab', 0.5],
        ['leftStub', -1.35, -0.4, 0.8, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, 0.1, -7.2, 1.4, 0.5, 1.3, 0.25, 0.02, 'fuselage'],
      ['cockpit', 0, 0.4, -4.8, 3.0, 0.7, 2.4, 0.15, 0.03, 'fuselage'],
      ['fusF', 0, 0.0, -1.8, 10, 0.8, 5.6, 0.15, 0.012, 'fuselage'],
      ['fusA', 0, 0.0, 1.6, 11, 0.8, 5.6, 0.1, 0.012, 'fuselage'],
      ['tail', 0, 0.0, 4.4, 4.5, 0.6, 3.6, 0.06, 0.01, 'fuselage'],
      ...mirror([
        ['wingLI', -2.6, 0.1, 1.2, 1.9, 0.18, 10, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -4.6, 0.0, 2.4, 0.7, 0.1, 5.5, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
  };
})();
