// General Dynamics / Lockheed Martin F-16C Block 50 Fighting Falcon flight-model spec for FS.FlightModel (flight/fdm.js).
// Classic script, load after fdm.js: gives window.FS.F16. Flown through sim/f22/fcs.js (fly-by-wire: g and angle of attack
// limited), engine in sim/f22/engine.js (1x F110-GE-129).
//
// Real aircraft: length 15.06 m, span 9.14 m (9.45 m over the launchers), height 5.09 m, wing 27.87 m^2 (LE sweep 40 deg, AR 3.0),
// empty 8573 kg, internal fuel 3249 kg, MTOW 19187 kg, F110-GE-129 76.3 kN dry / 131.2 kN with afterburner, Mach 2.05,
// +9 / -3 g, angle of attack limited to 25 deg, approach 135 .. 150 kt at 11 .. 13 deg, 510 rounds of 20 mm.
// Masses, inertia and areas checked against the JSBSim file of the FlightGear F-16 (GPL-2.0, github.com/NikolaiVChr/f16).
//
// Geometry from the outside model (assets/models/f16.glb): body = model - (0, -0.15, 0.1). Legs hanging free: nose tire
// bottom at model y -1.92, mains -1.80; they give way by up to 0.25 m (sim/f22/fighter.js moves them with fm.gearState).
(function () {
  const FS = window.FS || (window.FS = {});
  const mirror = (rows) => rows.flatMap((r) => [r, [r[0].replace('L', 'R'), -r[1], ...r.slice(2).map((v) => (typeof v === 'string' ? v.replace('left', 'right') : v))]]);

  FS.F16 = {
    name: 'F-16C Fighting Falcon',
    jet: true,
    // empty 8573 + pilot 100 + 4 AIM-120 (610) + 2 AIM-9X (170) + launchers, pylons, centre tank, pod, gun ammunition 750 + fuel 2700 kg
    mass: 12900,
    emptyMass: 8573, mtow: 19187, maxFuel: 4130, fuelRef: 2700, // (3249 kg inside, 880 kg in the centre tank)
    inertia: [72000, 82000, 13500], // pitch, yaw, roll (kg m^2)
    engines: [{ name: 'centre', pos: [0, 0.12, 4.4], maxThrust: 131200 }],
    engineData: {
      count: 1, idle: 3600, mil: 76300, max: 131200,
      // fixed intake: best up to about Mach 1.6
      ramDry: [[0, 1], [0.4, 0.96], [0.9, 1.04], [1.2, 1.08], [1.6, 1.02], [2.05, 0.8]],
      ramAB: [[0, 1], [0.4, 1.02], [0.9, 1.22], [1.2, 1.4], [1.6, 1.68], [2.0, 1.78], [2.2, 1.6]],
      t2Limit: 400,
      apuName: 'JFS',
    },
    fcs: { alphaMax: 25, onSpeed: 12, gMax: 9, gMin: -3, pMax: 290, lift: 3.9, gainPitch: 0.62 },
    maxRPM: 2700,
    // flaperons 20 deg down with the gear handle; the leading edge follows the angle of attack by itself (sim/f22/f16aircraft.js)
    flapNotches: [0, 1], flapMaxDeg: 20, flapTime: 2,
    flapEffect: { cl: 0.3, stall: 0, cm: 0.06, cd: 0.03 },
    // split plates on both sides of the nozzle, 60 deg
    speedbrake: { cd: 0.13, liftDump: 0, cm: 0, time: 2 },
    gearTransit: 4.5, gearRetractRise: 0.6,
    gearCdA: 0.6, doorCdA: 0.22, gearDragPos: [0, -1.0, 0],
    stabTrim: 0,
    mach: { mcr: 0.88, tuck: 0, stall: 3, wave: { mdd: 0.9, mPeak: 1.08, peak: 0.032, sup: 0.5 } },
    downwashAR: 5.5,
    munk: [8, 9.5],
    ref: { area: 27.87, chord: 3.45, span: 9.14 },
    rateDamp: [-3.4, -0.13, -0.06],
    groundEffect: { h: 1.45, span: 9, k: 0.3 }, // k: see f15.js
    steer: { deg: 32, v0: 4, v1: 40, g: 0.25 },
    vSpeeds: { vs: 115, vref: 141, vr: 145, vlo: 300, vle: 300, vmo: 800, mmo: 2.05 },
    restHeight: 1.53,
    pilotEye: [0, 1.008, -4.145], // (6 cm behind the one of the source: the real 0.7 m to the displays)
    surfaces: [
      // [0] and [2] = inner panels (fm.alpha): flaps. Outer panels: roll control (the flaperons work over the inner half, the tail helps).
      { name: 'wingLI', part: 'leftWingInner', pos: [-1.7, 0.2, -0.78], side: -1, area: 8.7, chord: 3.9, AR: 3.1, cl0: 0.02, cm0: -0.006, cd0: 0.0056, stall: 34, incidence: 0, dihedral: 0, sweep: 40, flap: true, aileron: 0.45 },
      { name: 'wingLO', part: 'leftWingOuter', pos: [-3.45, 0.2, 0.25], side: -1, area: 5.2, chord: 2.0, AR: 3.1, cl0: 0.02, cm0: -0.006, cd0: 0.0056, stall: 32, incidence: 0, dihedral: 0, sweep: 40, aileron: 1.2 },
      { name: 'wingRI', part: 'rightWingInner', pos: [1.7, 0.2, -0.78], side: 1, area: 8.7, chord: 3.9, AR: 3.1, cl0: 0.02, cm0: -0.006, cd0: 0.0056, stall: 34, incidence: 0, dihedral: 0, sweep: 40, flap: true, aileron: -0.45 },
      { name: 'wingRO', part: 'rightWingOuter', pos: [3.45, 0.2, 0.25], side: 1, area: 5.2, chord: 2.0, AR: 3.1, cl0: 0.02, cm0: -0.006, cd0: 0.0056, stall: 32, incidence: 0, dihedral: 0, sweep: 40, aileron: -1.2 },
      { name: 'hstabL', part: 'hstab', pos: [-1.9, 0.05, 4.5], side: 0, area: 2.95, chord: 1.8, AR: 2.1, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 40, elevator: 1.25, downwash: 0.45, aileron: 1.3 },
      { name: 'hstabR', part: 'hstab', pos: [1.9, 0.05, 4.5], side: 0, area: 2.95, chord: 1.8, AR: 2.1, cl0: 0, cm0: 0, cd0: 0.006, stall: 28, incidence: 0, sweep: 40, elevator: 1.25, downwash: 0.45, aileron: -1.3 },
      { name: 'vstab', part: 'vstab', pos: [0, 1.75, 4.3], side: 0, vertical: true, area: 6.6, chord: 2.2, AR: 1.3, cl0: 0, cm0: 0, cd0: 0.006, stall: 26, incidence: 0, sweep: 45, rudder: 0.7, spoiler: true }, // (fin 5.1 m^2 and the two small ones below)
    ],
    fuselageCdA: [5.2, 8, 0.42],
    fuselagePos: [0, 0, -0.7],
    gear: [
      { name: 'nose', pos: [0, -1.767, -3.12], k: 150000, c: 14000, steer: true, radius: 0.23, wheelI: 0.45,
        oleo: { tireK: 1.35e6, preload: 7400, stroke: 0.25, gamma: 1.3, cc: [10000, 19000], cr: [24000, 17000], kBottom: 5.5e6 },
        limit: [290000, 440000], rise: 0.15, fStatic: 19000, stub: [0, -0.5, -3.1] },
      { name: 'left', pos: [-1.22, -1.65, 0.46], k: 460000, c: 35000, brake: true, radius: 0.3, wheelI: 2.6, brakeTorque: 8200,
        oleo: { tireK: 2.6e6, preload: 24500, stroke: 0.25, gamma: 1.3, cc: [20000, 30000], cr: [51000, 28000], kBottom: 1.15e7 },
        limit: [490000, 735000], rise: 0.2, fStatic: 54000, stub: [-0.6, -0.55, 0.3] },
      { name: 'right', pos: [1.22, -1.65, 0.46], k: 460000, c: 35000, brake: true, radius: 0.3, wheelI: 2.6, brakeTorque: 8200,
        oleo: { tireK: 2.6e6, preload: 24500, stroke: 0.25, gamma: 1.3, cc: [20000, 30000], cr: [51000, 28000], kBottom: 1.15e7 },
        limit: [490000, 735000], rise: 0.2, fStatic: 54000, stub: [0.6, -0.55, 0.3] },
    ],
    tireFnMax: 1.25e6,
    fuselageCap: [2.9e6, 1.4e8],
    fireImpact: 2.2e6,
    wingLoad: [9.4, -4.4, 13.5, -6.6], // half-wing lift / half reference weight; 9 g service limit at 12.9 t, x1.5 ultimate (body and stabilators carry a part)
    parts: {
      leftWingInner: { mass: 380, pivot: [-1.1, 0.2, 0.5], centroid: [-2.0, 0.2, 0.6], bounds: [[-2.9, 0.0, -1.55], [-1.1, 0.4, 2.15]], cap: 125000, fcap: 2.5e6, child: 'leftWingOuter' },
      leftWingOuter: { mass: 190, pivot: [-2.9, 0.2, 1.0], centroid: [-3.8, 0.2, 1.4], bounds: [[-4.8, 0.0, 0.0], [-2.9, 0.35, 2.4]], cap: 62000, fcap: 1.25e6 },
      rightWingInner: { mass: 380, pivot: [1.1, 0.2, 0.5], centroid: [2.0, 0.2, 0.6], bounds: [[1.1, 0.0, -1.55], [2.9, 0.4, 2.15]], cap: 125000, fcap: 2.5e6, child: 'rightWingOuter' },
      rightWingOuter: { mass: 190, pivot: [2.9, 0.2, 1.0], centroid: [3.8, 0.2, 1.4], bounds: [[2.9, 0.0, 0.0], [4.8, 0.35, 2.4]], cap: 62000, fcap: 1.25e6 },
      hstab: { mass: 190, pivot: [0, 0.15, 4.4], centroid: [0, 0.05, 4.7], bounds: [[-2.9, -0.15, 3.05], [2.9, 0.3, 5.6]], cap: 45000, fcap: 7.8e5 },
      vstab: { mass: 170, pivot: [0, 1.0, 4.0], centroid: [0, 2.0, 4.4], bounds: [[-0.15, 0.9, 2.3], [0.15, 3.4, 5.85]], cap: 45000, fcap: 7.8e5 },
    },
    hull: [
      ['noseTip', 0, -0.02, -8.45, 'fuselage', 0.6], ['radome', 0, -0.1, -7.5, 'fuselage', 0.6],
      ['bellyF', 0, -0.4, -4.2, 'fuselage', 0.1], ['intake', 0, -0.68, -3.5, 'fuselage', 0.3], ['bellyM', 0, -0.72, 0.0, 'fuselage', 0.1], ['bellyA', 0, -0.55, 3.0, 'fuselage', 0.1],
      ['canopy', 0, 1.25, -4.1, 'fuselage', 0.3], ['spine', 0, 0.95, -1.8, 'fuselage', 0.3], ['spineA', 0, 0.9, 1.5, 'fuselage', 0.2],
      ['tailNozzle', 0, -0.28, 5.15, 'fuselage', 0.2], ['finTip', 0, 3.34, 5.5, 'vstab', 0.5],
      ['noseStub', 0, -0.5, -3.1, 'noseGear', 1.0],
      ...mirror([
        ['ventralL', -0.62, -1.08, 2.2, 'fuselage', 0.15],
        ['wingLRoot', -1.35, 0.2, -1.45, 'leftWingInner', 0.3], ['wingLMid', -2.5, 0.2, 0.2, 'leftWingInner', 0.3],
        ['wingLTE', -2.3, 0.22, 2.05, 'leftWingInner', 0.2],
        ['tipL', -4.75, 0.15, 0.1, 'leftWingOuter', 0.5], ['tipLA', -4.75, 0.15, 2.3, 'leftWingOuter', 0.3],
        ['hstabL', -2.8, -0.1, 5.3, 'hstab', 0.3],
        ['leftStub', -0.6, -0.55, 0.3, 'leftGear', 0.5],
      ]),
    ],
    floats: [
      ['nose', 0, 0.05, -6.6, 1.1, 0.5, 1.1, 0.25, 0.02, 'fuselage'],
      ['cockpit', 0, 0.35, -4.3, 2.4, 0.7, 2.0, 0.15, 0.03, 'fuselage'],
      ['fusF', 0, 0.0, -1.6, 7.5, 0.8, 4.4, 0.15, 0.012, 'fuselage'],
      ['fusA', 0, 0.05, 1.6, 7.5, 0.8, 4.2, 0.1, 0.012, 'fuselage'],
      ['tail', 0, 0.1, 4.2, 3.0, 0.6, 2.6, 0.06, 0.01, 'fuselage'],
      ...mirror([
        ['wingLI', -2.0, 0.2, 0.6, 1.3, 0.14, 7.5, 0.15, 0.004, 'leftWingInner'],
        ['wingLO', -3.8, 0.2, 1.4, 0.45, 0.08, 4, 0.1, 0.004, 'leftWingOuter'],
      ]),
    ],
    hook: { pivot: [0, -0.45, 2.5], length: 1.5, down: [0, -1.6, 3.6] }, // emergency hook for arrested landings on land
  };
})();
