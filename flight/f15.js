// McDonnell Douglas F-15C Eagle flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js:
// gives window.FS.F15. Flown through sim/f22/fcs.js (stands for the hydro-mechanical controls + CAS), engines in
// sim/f22/engine.js (2x F100-PW-220).
//
// Real aircraft: length 19.43 m, span 13.05 m, height 5.63 m, wing 56.5 m^2 (LE sweep 45 deg, AR 3.0), empty (MSIP) 13380 kg,
// internal fuel 6100 kg, MTOW 30845 kg, F100-PW-220 64.9 kN dry / 105.7 kN with afterburner, Mach 2.5, +9 / -3 g.
// Masses, inertia, wing data and thrust as in the JSBSim files of the FlightGear F-15 (GPL-2.0-or-later, Richard Harrison).
//
// Geometry from the outside model (assets/models/f15.glb): body = model - (0, 0.15, 1.35). Legs hanging free: nose tire
// bottom at model y -2.06, mains -2.15; they give way by up to 0.3 m (sim/f22/fighter.js moves them with fm.gearState).
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.F15 = {
    name: 'F-15C Eagle',
    jet: true,
    // empty 13380 + pilot 100 + 4 AIM-9 (350) + 4 AIM-7 (920) + rails, pylons, gun ammunition 450 + fuel 4500 kg
    mass: 19700,
    emptyMass: 13380, mtow: 30845, maxFuel: 6100, fuelRef: 4500,
    inertia: [245000, 280000, 46000], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-0.71, -0.08, 6.0], maxThrust: 105700 },
      { name: 'right', pos: [0.71, -0.08, 6.0], maxThrust: 105700 },
    ],
    engineData: {
      count: 2, idle: 3200, mil: 64900, max: 105700,
      ramDry: [[0, 1], [0.4, 0.95], [0.9, 1.04], [1.2, 1.1], [1.6, 1.12], [2.5, 0.95]],
      ramAB: [[0, 1], [0.4, 1.0], [0.9, 1.2], [1.2, 1.42], [1.6, 1.74], [2.0, 2.05], [2.5, 2.25]],
      t2Limit: 420,
      apuName: 'JFS',
    },
    fcs: { alphaMax: 30, onSpeed: 11, gMax: 9, gMin: -3, pMax: 230, lift: 3.8, gainPitch: 0.62 }, // (more gain overshoots to 11 g)
    maxRPM: 2700,
    flapNotches: [0, 1], flapMaxDeg: 30, flapTime: 2.2,
    // cm: flap lift sits far back on the wing; with less the nose comes up by itself on the wheels (see su35.js)
    flapEffect: { cl: 0.34, stall: 0, cm: 0.06, cd: 0.03 },
    // the big plate on the back
    speedbrake: { cd: 0.19, liftDump: 0, cm: 0, time: 1.6 },
    gearTransit: 5, gearRetractRise: 0.7,
    gearCdA: 0.8, doorCdA: 0.3, gearDragPos: [0, -1.3, 0],
    stabTrim: 0,
    mach: { mcr: 0.88, tuck: 0, stall: 3, wave: { mdd: 0.89, mPeak: 1.05, peak: 0.028, sup: 0.55 } },
    downwashAR: 5.5,
    munk: [15, 17],
    ref: { area: 56.5, chord: 4.86, span: 13.05 },
    rateDamp: [-3.4, -0.13, -0.06],
    groundEffect: { h: 1.9, span: 12.5, k: 0.3 }, // k: +0.05 .. 0.1 lift coefficient at touchdown, measured in flight (NASA TM-4604)
    steer: { deg: 30, v0: 4, v1: 42, g: 0.25 },
    vSpeeds: { vs: 118, vref: 142, vr: 140, vlo: 250, vle: 250, vmo: 800, mmo: 2.5 },
    restHeight: 2.14,
    pilotEye: [0.0095, 1.252, -6.35], // (the head-up display of the model stands 9.5 mm to the right)
    surfaces: [
      // [0] and [2] = inner panels (fm.alpha): flaps. Outer panels: ailerons.
      { name: 'wingLI', part: 'leftWingInner', pos: [-2.4, 0.4, -1.05], side: -1, area: 17.5, chord: 6.0, AR: 3.0, cl0: 0.03, cm0: -0.008, cd0: 0.0058, stall: 33, incidence: 0, dihedral: -1, sweep: 45, flap: true, aileron: 0.25 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-4.9, 0.32, 0.4], side: -1, area: 10.7, chord: 3.3, AR: 3.0, cl0: 0.03, cm0: -0.008, cd0: 0.0058, stall: 31, incidence: 0, dihedral: -1, sweep: 45, aileron: 1.3 },
      { name: 'wingRI', part: 'rightWingInner', pos: [2.4, 0.4, -1.05], side: 1, area: 17.5, chord: 6.0, AR: 3.0, cl0: 0.03, cm0: -0.008, cd0: 0.0058, stall: 33, incidence: 0, dihedral: -1, sweep: 45, flap: true, aileron: -0.25 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [4.9, 0.32, 0.4], side: 1, area: 10.7, chord: 3.3, AR: 3.0, cl0: 0.03, cm0: -0.008, cd0: 0.0058, stall: 31, incidence: 0, dihedral: -1, sweep: 45, aileron: -1.3 },
      { name: 'hstabL', part: 'hstab', pos: [-2.8, -0.1, 6.2], side: 0, area: 5.6, chord: 2.6, AR: 2.1, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 50, elevator: 1.25, downwash: 0.45, aileron: 1.5 },
      { name: 'hstabR', part: 'hstab', pos: [2.8, -0.1, 6.2], side: 0, area: 5.6, chord: 2.6, AR: 2.1, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 50, elevator: 1.25, downwash: 0.45, aileron: -1.5 },
      { name: 'vstab', part: 'vstab', pos: [0, 1.75, 5.7], side: 0, vertical: true, area: 11.7, chord: 2.9, AR: 1.4, cl0: 0, cm0: 0, cd0: 0.006, stall: 26, incidence: 0, sweep: 37, rudder: 0.75, spoiler: true },
    ],
    fuselageCdA: [9, 13, 0.7],
    fuselagePos: [0, 0, -1.0],
    gear: [
      { name: 'nose', pos: [0, -2.21, -4.63], k: 250000, c: 22000, steer: true, radius: 0.27, wheelI: 0.7,
        oleo: { tireK: 1.9e6, preload: 11500, stroke: 0.3, gamma: 1.3, cc: [16000, 30000], cr: [38000, 26000], kBottom: 8e6 },
        limit: [420000, 640000], rise: 0.15, fStatic: 24000, stub: [0, -0.5, -4.8] },
      { name: 'left', pos: [-1.56, -2.3, 0.65], k: 700000, c: 52000, brake: true, radius: 0.42, wheelI: 5.5, brakeTorque: 19000,
        oleo: { tireK: 3.6e6, preload: 38000, stroke: 0.3, gamma: 1.3, cc: [30000, 46000], cr: [78000, 42000], kBottom: 1.6e7 },
        limit: [720000, 1080000], rise: 0.2, fStatic: 85000, stub: [-1.4, -0.7, 0.65] },
      { name: 'right', pos: [1.56, -2.3, 0.65], k: 700000, c: 52000, brake: true, radius: 0.42, wheelI: 5.5, brakeTorque: 19000,
        oleo: { tireK: 3.6e6, preload: 38000, stroke: 0.3, gamma: 1.3, cc: [30000, 46000], cr: [78000, 42000], kBottom: 1.6e7 },
        limit: [720000, 1080000], rise: 0.2, fStatic: 85000, stub: [1.4, -0.7, 0.65] },
    ],
    tireFnMax: 1.8e6,
    fuselageCap: [4e6, 2e8],
    fireImpact: 3e6,
    wingLoad: [9.4, -4.4, 13.5, -6.6], // half-wing lift / half reference weight; 9 g service limit at 19.7 t, x1.5 ultimate (body and stabilators carry a part)
    parts: {
      leftWingInner: { mass: 700, pivot: [-1.5, 0.4, 1.0], centroid: [-2.7, 0.38, 1.0], bounds: [[-4.0, 0.1, -1.9], [-1.5, 0.75, 4.4]], cap: 180000, fcap: 3.6e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 380, pivot: [-4.0, 0.35, 2.4], centroid: [-5.1, 0.3, 2.9], bounds: [[-6.5, -0.1, 0.5], [-4.0, 0.6, 4.5]], cap: 90000, fcap: 1.8e6 },
      rightWingInner: { mass: 700, pivot: [1.5, 0.4, 1.0], centroid: [2.7, 0.38, 1.0], bounds: [[1.5, 0.1, -1.9], [4.0, 0.75, 4.4]], cap: 180000, fcap: 3.6e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 380, pivot: [4.0, 0.35, 2.4], centroid: [5.1, 0.3, 2.9], bounds: [[4.0, -0.1, 0.5], [6.5, 0.6, 4.5]], cap: 90000, fcap: 1.8e6 },
      hstab: { mass: 320, pivot: [0, -0.1, 6.4], centroid: [0, -0.1, 6.9], bounds: [[-4.4, -0.3, 4.9], [4.4, 0.05, 8.6]], cap: 65000, fcap: 1.1e6 },
      vstab: { mass: 300, pivot: [0, 0.7, 5.6], centroid: [0, 1.9, 6.3], bounds: [[-2.0, 0.6, 3.9], [2.0, 3.8, 7.4]], cap: 65000, fcap: 1.1e6 },
    },
    hull: [
      ['noseTip', 0, -0.25, -11.1, 'fuselage', 0.6], ['radome', 0, -0.62, -9.3, 'fuselage', 0.6],
      ['bellyF', 0, -0.72, -3.6, 'fuselage', 0.1], ['bellyM', 0, -0.78, 0.4, 'fuselage', 0.1], ['bellyA', 0, -0.76, 3.5, 'fuselage', 0.1],
      ['canopy', 0, 1.6, -5.4, 'fuselage', 0.3], ['spine', 0, 1.1, -2.0, 'fuselage', 0.3], ['spineA', 0, 0.75, 2.5, 'fuselage', 0.2],
      ['noseStub', 0, -0.5, -4.8, 'noseGear', 1.0],
      ...mirror([
        ['intakeL', -1.6, -0.75, -4.0, 'fuselage', 0.3], ['bellyL', -1.2, -0.78, 1.0, 'fuselage', 0.1],
        ['tailNozzleL', -0.71, -0.66, 5.9, 'fuselage', 0.2], ['tailBoomL', -1.75, -0.2, 7.9, 'fuselage', 0.2],
        ['wingLRoot', -1.7, 0.2, -1.4, 'leftWingInner', 0.3], ['wingLMid', -3.6, 0.3, 1.2, 'leftWingInner', 0.3],
        ['wingLTE', -3.2, 0.3, 3.8, 'leftWingInner', 0.2],
        ['tipL', -6.25, 0.25, 2.9, 'leftWingOuter', 0.5], ['tipLA', -6.25, 0.25, 4.1, 'leftWingOuter', 0.3],
        ['hstabL', -4.1, -0.1, 7.9, 'hstab', 0.3], ['finTipL', -1.75, 3.45, 6.6, 'vstab', 0.5],
        ['leftStub', -1.4, -0.7, 0.65, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, -0.1, -8.7, 2.0, 0.6, 1.4, 0.3, 0.02, 'fuselage'],
      ['cockpit', 0, 0.3, -6.2, 4.2, 0.8, 2.8, 0.15, 0.03, 'fuselage'],
      ['fusF', 0, -0.1, -2.6, 14, 0.9, 6.5, 0.15, 0.012, 'fuselage'],
      ['fusA', 0, -0.1, 1.8, 16, 0.9, 6.5, 0.1, 0.012, 'fuselage'],
      ['tail', 0, -0.05, 5.2, 6, 0.7, 4.0, 0.06, 0.01, 'fuselage'],
      ...mirror([
        ['wingLI', -2.7, 0.35, 1.0, 3.0, 0.2, 14, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -5.1, 0.3, 2.9, 1.0, 0.12, 8, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
    hook: { pivot: [0, -0.2, 4.8], length: 1.7, down: [0, -1.7, 5.6] }, // emergency hook for arrested landings on land
  };
})();
