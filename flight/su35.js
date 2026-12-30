// Sukhoi Su-35S flight-model spec for FS.FlightModel (flight/fdm.js). Classic script, load after fdm.js: gives
// window.FS.SU35. Flown through sim/f22/fcs.js (stands for the KSU-35 fly-by-wire system), engines in sim/f22/engine.js
// (2x AL-41F1S). Thrust vectoring: pitch in main.js (spec.tvc), roll and yaw in sim/f22/su35aircraft.js.
//
// Real aircraft: length 21.9 m, span 14.75 m (15.3 m with the wing tip stations), height 5.9 m, wing 62 m^2 (LE sweep 42 deg,
// AR 3.5), empty about 19000 kg, internal fuel 11500 kg, normal take-off mass 25300 kg, max. 34500 kg, AL-41F1S 86.3 kN dry /
// 142 kN with afterburner (special mode), nozzles +-15 deg in planes canted 32 deg outwards, Mach 2.25, 1400 km/h at sea level,
// climb 280 m/s, ceiling 18000 m, +9 g.
//
// Geometry from the outside model (assets/models/su35.glb): body = model - (0, -0.05, 13.0). Legs hanging free: nose tires
// bottom at model y -2.30, mains -2.52 (sim/f22/fighter.js moves them with fm.gearState).
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.SU35 = {
    name: 'Su-35S',
    jet: true,
    // empty 19000 + pilot 100 + 6 missiles and rails (1150) + gun ammunition 90 + fuel 6500 kg
    mass: 26840,
    emptyMass: 19000, mtow: 34500, maxFuel: 11500, fuelRef: 6500,
    inertia: [315000, 370000, 88000], // pitch, yaw, roll (kg m^2)
    engines: [
      { name: 'left', pos: [-1.27, -0.06, 5.2], maxThrust: 142000 },
      { name: 'right', pos: [1.27, -0.06, 5.2], maxThrust: 142000 },
    ],
    engineData: {
      count: 2, idle: 4000, mil: 86300, max: 142000,
      ramDry: [[0, 1], [0.4, 0.96], [0.9, 1.06], [1.2, 1.13], [1.6, 1.16], [2.3, 1.0]],
      ramAB: [[0, 1], [0.4, 1.0], [0.9, 1.16], [1.2, 1.2], [1.6, 1.5], [2.0, 1.95], [2.3, 2.2]],
      t2Limit: 425,
      apuName: 'VSU', // the TA14-130-35 auxiliary power unit
    },
    tvc: { deg: 15, arm: 5.9, cant: 32 },
    fcs: { alphaMax: 33, onSpeed: 11, gMax: 9, gMin: -3, pMax: 290, lift: 3.9, gainPitch: 0.72, gainRoll: 1.1 },
    maxRPM: 2700,
    // flaperons over most of the trailing edge and the leading-edge flaps come with the gear handle
    flapNotches: [0, 1], flapMaxDeg: 35, flapTime: 2.0,
    // cm: the lift of the lowered flaperons sits far back on the wing. With less, the stabilators have to hold the nose down in
    // the air; on the wheels, where the stick moves them directly, the nose then comes up by itself and the jet hops off again.
    flapEffect: { cl: 0.42, stall: 0, cm: 0.12, cd: 0.03 },
    // no plate on the back as the Su-27 has: both rudders move apart
    speedbrake: { cd: 0.17, liftDump: 0, cm: 0, time: 1.0 },
    gearTransit: 6, gearRetractRise: 0.7,
    gearCdA: 0.95, doorCdA: 0.35, gearDragPos: [0, -1.4, 0],
    stabTrim: 0,
    mach: { mcr: 0.88, tuck: 0, stall: 3, wave: { mdd: 0.89, mPeak: 1.12, peak: 0.021, sup: 0.62 } },
    downwashAR: 5.5,
    munk: [17, 19],
    ref: { area: 62, chord: 4.69, span: 14.75 },
    rateDamp: [-3.5, -0.13, -0.06],
    groundEffect: { h: 2.1, span: 14.4, k: 0.3 }, // k: about +0.1 lift coefficient at touchdown, as measured on the F-15 (NASA TM-4604)
    steer: { deg: 30, v0: 4, v1: 42, g: 0.25 },
    vSpeeds: { vs: 115, vref: 140, vr: 125, vlo: 270, vle: 270, vmo: 756, mmo: 2.25 }, // vmo: 1400 km/h
    restHeight: 2.25,
    pilotEye: [0, 1.47, -7.58],
    surfaces: [
      // [0] and [2] = inner panels (fm.alpha): flaperons (flap + roll). Outer panels: roll as well (the flaperon reaches far out).
      { name: 'wingLI', part: 'leftWingInner', pos: [-2.6, 0.38, -1.35], side: -1, area: 20, chord: 5.4, AR: 3.5, cl0: 0.03, cm0: -0.008, cd0: 0.0056, stall: 36, incidence: 0, dihedral: 0, sweep: 42, flap: true, aileron: 0.8 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-5.5, 0.4, 0.85], side: -1, area: 11, chord: 3.1, AR: 3.5, cl0: 0.03, cm0: -0.008, cd0: 0.0056, stall: 34, incidence: 0, dihedral: 0, sweep: 42, aileron: 1.0 },
      { name: 'wingRI', part: 'rightWingInner', pos: [2.6, 0.38, -1.35], side: 1, area: 20, chord: 5.4, AR: 3.5, cl0: 0.03, cm0: -0.008, cd0: 0.0056, stall: 36, incidence: 0, dihedral: 0, sweep: 42, flap: true, aileron: -0.8 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [5.5, 0.4, 0.85], side: 1, area: 11, chord: 3.1, AR: 3.5, cl0: 0.03, cm0: -0.008, cd0: 0.0056, stall: 34, incidence: 0, dihedral: 0, sweep: 42, aileron: -1.0 },
      { name: 'hstabL', part: 'hstab', pos: [-3.3, -0.15, 5.4], side: 0, area: 6.1, chord: 2.5, AR: 2.3, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 45, elevator: 1.25, downwash: 0.45, aileron: 1.4 },
      { name: 'hstabR', part: 'hstab', pos: [3.3, -0.15, 5.4], side: 0, area: 6.1, chord: 2.5, AR: 2.3, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 45, elevator: 1.25, downwash: 0.45, aileron: -1.4 },
      { name: 'vstab', part: 'vstab', pos: [0, 1.7, 4.2], side: 0, vertical: true, area: 14.5, chord: 2.9, AR: 1.4, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 40, rudder: 0.85, spoiler: true },
    ],
    fuselageCdA: [10, 15, 0.72],
    fuselagePos: [0, 0, -1.0],
    gear: [
      { name: 'nose', pos: [0, -2.25, -5.2], k: 280000, c: 26000, steer: true, radius: 0.33, wheelI: 1.6,
        oleo: { tireK: 2.2e6, preload: 26500, stroke: 0.36, gamma: 1.3, cc: [15000, 28000], cr: [52000, 32000], kBottom: 1e7 },
        limit: [700000, 1000000], rise: 0.15, fStatic: 37000, stub: [0, -0.4, -5.3] },
      { name: 'left', pos: [-2.18, -2.47, 0.64], k: 900000, c: 66000, brake: true, radius: 0.52, wheelI: 11, brakeTorque: 30000,
        oleo: { tireK: 4.5e6, preload: 42000, stroke: 0.36, gamma: 1.3, cc: [34000, 57000], cr: [92000, 48000], kBottom: 2e7 },
        limit: [980000, 1450000], rise: 0.2, fStatic: 114000, stub: [-1.9, -0.6, 0.7] },
      { name: 'right', pos: [2.18, -2.47, 0.64], k: 900000, c: 66000, brake: true, radius: 0.52, wheelI: 11, brakeTorque: 30000,
        oleo: { tireK: 4.5e6, preload: 42000, stroke: 0.36, gamma: 1.3, cc: [34000, 57000], cr: [92000, 48000], kBottom: 2e7 },
        limit: [980000, 1450000], rise: 0.2, fStatic: 114000, stub: [1.9, -0.6, 0.7] },
    ],
    tireFnMax: 2.4e6,
    fuselageCap: [4.6e6, 2.3e8],
    fireImpact: 3.4e6,
    wingLoad: [9.4, -4.4, 13.5, -6.6], // lift of half a wing / half the reference weight: a 9 g pull reaches about 9
    parts: {
      leftWingInner: { mass: 900, pivot: [-2.3, 0.4, 0.8], centroid: [-3.5, 0.38, 0.9], bounds: [[-4.9, 0.1, -2.5], [-2.3, 0.75, 3.6]], cap: 200000, fcap: 4e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 480, pivot: [-4.9, 0.4, 1.8], centroid: [-6.1, 0.4, 2.4], bounds: [[-7.9, -0.1, -0.2], [-4.9, 0.7, 4.3]], cap: 100000, fcap: 2e6 },
      rightWingInner: { mass: 900, pivot: [2.3, 0.4, 0.8], centroid: [3.5, 0.38, 0.9], bounds: [[2.3, 0.1, -2.5], [4.9, 0.75, 3.6]], cap: 200000, fcap: 4e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 480, pivot: [4.9, 0.4, 1.8], centroid: [6.1, 0.4, 2.4], bounds: [[4.9, -0.1, -0.2], [7.9, 0.7, 4.3]], cap: 100000, fcap: 2e6 },
      hstab: { mass: 420, pivot: [0, -0.15, 4.6], centroid: [0, -0.2, 5.7], bounds: [[-5.1, -0.45, 3.5], [5.1, 0.05, 7.4]], cap: 70000, fcap: 1.2e6 },
      vstab: { mass: 380, pivot: [0, 0.7, 3.0], centroid: [0, 1.9, 4.0], bounds: [[-2.45, 0.55, 1.6], [2.45, 4.0, 5.5]], cap: 70000, fcap: 1.2e6 },
    },
    hull: [
      ['noseTip', 0, 0.02, -12.95, 'fuselage', 0.6], ['radome', 0, -0.32, -11.0, 'fuselage', 0.6],
      ['bellyF', 0, -0.05, -5.0, 'fuselage', 0.1], ['bellyM', 0, -0.5, -1.0, 'fuselage', 0.1], ['bellyA', 0, -0.5, 4.8, 'fuselage', 0.1],
      ['canopy', 0, 1.75, -7.4, 'fuselage', 0.3], ['spine', 0, 1.2, -3.4, 'fuselage', 0.3], ['spineA', 0, 0.75, 1.5, 'fuselage', 0.2], ['sting', 0, 0.05, 8.3, 'fuselage', 0.2],
      ['noseStub', 0, -0.4, -5.3, 'noseGear', 1.0],
      ...mirror([
        ['intakeL', -1.3, -1.32, -1.2, 'fuselage', 0.3], ['bellyL', -1.27, -1.36, 1.0, 'fuselage', 0.1],
        ['tailNozzleL', -1.27, -0.68, 6.2, 'fuselage', 0.2], ['tailBoomL', -2.2, -0.2, 6.0, 'fuselage', 0.2],
        ['wingLRoot', -2.4, 0.3, -1.8, 'leftWingInner', 0.3], ['wingLMid', -4.6, 0.35, 0.6, 'leftWingInner', 0.3],
        ['wingLTE', -4.2, 0.3, 3.2, 'leftWingInner', 0.2],
        ['tipL', -7.5, 0.3, 1.9, 'leftWingOuter', 0.5], ['tipLA', -7.5, 0.3, 4.0, 'leftWingOuter', 0.3],
        ['hstabL', -4.9, -0.25, 6.8, 'hstab', 0.3], ['finTipL', -2.2, 3.6, 4.9, 'vstab', 0.5],
        ['leftStub', -1.9, -0.6, 0.7, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, 0, -10.6, 2.4, 0.7, 1.6, 0.3, 0.02, 'fuselage'],
      ['cockpit', 0, 0.4, -7.2, 5.0, 0.9, 3.2, 0.15, 0.03, 'fuselage'],
      ['fusF', 0, 0.2, -3.4, 14, 0.9, 7.0, 0.15, 0.012, 'fuselage'],
      ['fusA', 0, -0.4, 1.6, 20, 1.0, 9.0, 0.1, 0.012, 'fuselage'],
      ['tail', 0, -0.1, 5.4, 9, 0.8, 5.5, 0.06, 0.01, 'fuselage'],
      ...mirror([
        ['wingLI', -3.4, 0.38, 0.9, 3.8, 0.2, 15, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -6.0, 0.4, 2.4, 1.3, 0.12, 9, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
    hook: { pivot: [0, -0.4, 5.0], length: 1.8, down: [0, -2.0, 5.9] }, // emergency hook for arrested landings on land
  };
})();
